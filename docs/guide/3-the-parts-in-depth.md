# Level 3: the parts in depth

Each part follows the same pattern: **what it is**, **why it exists**, **how it works**, **what
would go wrong without it**, and **the one sentence** to explain it to someone else.

- [3.1 The contract](#31-the-contract)
- [3.2 The decisions](#32-the-decisions)
- [3.3 The scenarios (Gherkin design)](#33-the-scenarios-gherkin-design)
- [3.4 The runner: playwright-bdd and fixtures](#34-the-runner-playwright-bdd-and-fixtures)
- [3.5 The steps](#35-the-steps)
- [3.6 The API client](#36-the-api-client)
- [3.7 The Open-Meteo simulator](#37-the-open-meteo-simulator)
- [3.8 Recordings, fidelity and drift](#38-recordings-fidelity-and-drift)
- [3.9 Testing the tests](#39-testing-the-tests)
- [3.10 The spec-status gate](#310-the-spec-status-gate)
- [3.11 CI](#311-ci)

---

## 3.1 The contract

**What.** `contract/openapi.yaml`, an **OpenAPI 3.1** document: every endpoint, parameter,
status code and response body, as **JSON Schema**.

| Endpoint                                   | Purpose                               | Statuses                              |
| ------------------------------------------ | ------------------------------------- | ------------------------------------- |
| `GET /health`                              | Is the API ready?                     | 200, 503                              |
| `GET /v1/locations?query=&limit=`          | Typeahead search (AC1, AC2)           | 200, 400, 502, 503, 504               |
| `GET /v1/locations/{id}/activity-rankings` | Rankings for a chosen place (AC3–AC5) | 200, 400, 404, 502, 503, 504          |
| `GET /v1/activity-rankings?city=`          | "Accepts a city name" (AC1)           | 200, **300**, 400, 404, 502, 503, 504 |

**Why.** The scenarios say _what_ must happen; the contract says _exactly what it looks like_.
It is also the agreement with the front end: the same file can generate client types, mocks and
documentation.

**How.**

- Types are **generated** from it (`npm run gen:types` → `src/contract/api-types.generated.ts`),
  so the step code cannot disagree with the contract without a compile error.
- `src/contract/validator.ts` validates real responses with **Ajv**: find the operation by path,
  then the status, then the media type, then the schema. The step "the response matches the API
  contract" uses it.
- Some rules are in the schema itself, for example: _if suitability is `unknown` then score is
  `null`, otherwise score is an integer_. A response can break that rule without breaking any
  scenario's wording; the contract still catches it.
- Errors use **RFC 9457 Problem Details** (`application/problem+json`, with a stable `code`).

**Without it:** every developer invents a response shape; the front end finds out at
integration time.

**One sentence:** _"The contract is the single source of truth for shapes; the scenarios are the
single source of truth for behaviour."_

---

## 3.2 The decisions

**What.** `docs/decisions.md`: 21 questions the ticket left open (Q1–Q21), each with the
decision, why, the main alternative rejected, and evidence (often checked against the live
Open-Meteo, marked **(verified)**).

**Why.** A ticket never says everything. "Accepts a city name": what if there are ten Londons?
"7-day forecast": which 7 days, in which time zone? Each gap is a question; an unanswered
question becomes a bug or an argument later.

**How.** Four examples of the thinking:

| Question                             | Decision                                                               | The evidence that forced it                                                                          |
| ------------------------------------ | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Q2: a name matches several places?   | **300 Multiple Choices** with candidates (not 409, not a guess)        | "London" has 10 matches; guessing gives a user in Ontario the weather for England                    |
| Q6: dates in which time zone?        | The place's own                                                        | Open-Meteo defaults to GMT; Auckland's "first day" differed by a date depending on the parameter     |
| Q12: only the marine forecast fails? | **200 in degraded mode**: surfing `unknown`, the rest still ranked     | One upstream's outage should not hide three unrelated activities                                     |
| Q14: what input is valid?            | Trim, 2–100 characters, no control characters; everything else is data | `100 Mile House` and `L’Aquila` (with U+2019) are real places: a letters-only whitelist rejects them |

Decisions that are really **product questions** are tagged in the scenarios with
`@assumption @Q<n>` (for example the thunderstorm safety cap, Q13). Anyone can list them and
ask a product owner to confirm.

**Without it:** the scenarios encode guesses nobody can see, and every review re-argues them.

**One sentence:** _"Every ambiguity in the ticket became a numbered decision with evidence, and
the product questions are tagged so they are easy to find and overturn."_

---

## 3.3 The scenarios (Gherkin design)

**What.** 44 scenarios in 6 feature files, which generate 68 tests (outlines expand):

| Feature file                | Covers                                                                | Tags                            |
| --------------------------- | --------------------------------------------------------------------- | ------------------------------- |
| `location_search.feature`   | Search by full and partial name; ordering; limits; input rules        | AC1, AC2, Q14, Q16, Q17         |
| `rankings_by_name.feature`  | One match (200), several (300), none (404)                            | AC1, Q2                         |
| `rankings_response.feature` | Fetching 7 days (AC3), the 4 × 7 grid (AC5), local dates, attribution | AC3, AC4, AC5, Q6, Q7, Q10, Q18 |
| `ranking_rules.feature`     | Which weather is good for which activity                              | AC4, Q8, Q13, Q19               |
| `upstream_failures.feature` | Open-Meteo down, slow, broken, rate-limiting                          | Q12, Q21, `@resilience`         |
| `live_smoke.feature`        | Real weather: only what holds for any weather                         | `@live`                         |

**Design rules, and why each matters:**

1. **Declarative, not imperative.** "When I request the activity rankings for Chamonix", not
   "When I send GET to /v1/locations/3027301/…". The scenario survives a URL change; a product
   owner can read it.
2. **Examples far from thresholds.** 30 cm of fresh snow, not 2 cm. The formula is not
   specified, so only clear cases have a single right answer.
3. **Relative and metamorphic checks instead of exact numbers.** "More fresh snow never makes
   skiing worse" compares two days that differ in one fact. That is **metamorphic testing**: you
   do not know the right score, but you know how it must _move_. It solves the **oracle
   problem** (not knowing the expected output) for a formula nobody has written yet.
4. **`Rule:` blocks** group scenarios by business rule ("Skiing needs fresh snow and freezing
   temperatures"), so the feature file reads like the rulebook.
5. **Complementary examples for time.** Apia is UTC+13 and Pago Pago UTC−11. At any hour of the
   day **at least one** of them is on a different date from UTC, so a "used UTC dates" bug is
   caught whenever the suite runs, not only at certain hours.
6. **Traceability tags.** Every scenario names its acceptance criterion (`@AC1`–`@AC5`) or its
   decision (`@Q<n>`). The CI summary counts scenarios per criterion;
   [acceptance-criteria.md](../acceptance-criteria.md) lists them.
7. **Unmentioned weather is unremarkable.** The simulator fills in a mild, dry, cloudy day, so a
   scenario mentions only the facts that matter to it.

**One sentence:** _"Scenarios state what any correct implementation must do, with examples far
from thresholds and relationships instead of exact numbers, so they never fail a correct API."_

---

## 3.4 The runner: playwright-bdd and fixtures

**What.** **playwright-bdd** reads Gherkin and generates **Playwright Test** files
(`npx bddgen`). Playwright then runs them like any other test, with its reports, retries,
projects and fixtures.

**Why this runner** (rather than Cucumber.js): one runner for every kind of test here (unit,
fidelity, scenarios, drift); `expect.soft` for the full red readout; Playwright's fixtures; the
same Gherkin and the same Cucumber reports (HTML and JSON), so the feature files stay portable.

**Fixtures** are values a test asks for by name; Playwright builds them before and tears them
down after. Their **scope** says how often:

```mermaid
flowchart TB
    subgraph WORKER["Worker scope: once per worker process (we run 1 worker)"]
        SIM["simulator<br/>start on :8089 … stop at the end"]
        AUT["apiUnderTest (auto)<br/>health-check the real API once,<br/>or start the reference API"]
    end
    subgraph TEST["Test scope: fresh for every scenario"]
        FS["freshSimulator (auto)<br/>before: reset · after: fail on gaps"]
        WD["world<br/>this scenario's notes and outcome"]
        API["api<br/>the HTTP client"]
    end
    SIM --> FS
    SIM --> AUT
```

- **`auto`** means "build it even if no step asks for it". `freshSimulator` must be `auto`:
  fixtures are lazy, so a reset that waited to be asked for could run _after_ the Background had
  programmed the simulator, and wipe it.
- Code after `await use(…)` in a fixture is **teardown**: it runs when the test has finished.
  That is where the simulator gap check lives.
- **`workers: 1`**: one simulator on one fixed port, because the API under test is configured
  with that port. The suite still runs in seconds.

**One sentence:** _"bddgen turns each scenario into a Playwright test; fixtures give every
scenario a clean simulator and its own notebook, and check afterwards that nothing unmodelled
was asked."_

---

## 3.5 The steps

**What.** 55 step definitions in `src/steps/`: 10 Given, 6 When, 39 Then.

**Parameter types** (`src/steps/parameters.ts`) let one definition serve many lines:

| Gherkin word | Becomes                                                          | Example                                           |
| ------------ | ---------------------------------------------------------------- | ------------------------------------------------- |
| `{activity}` | `SKIING`, `SURFING`, `OUTDOOR_SIGHTSEEING`, `INDOOR_SIGHTSEEING` | "outdoor sightseeing"                             |
| `{band}`     | `excellent` … `unsuitable`, `unknown`                            | "at least good"                                   |
| `{day}`      | a list of day numbers                                            | "today" → [1], "every day" → [1…7], "day 3" → [3] |
| `{code}`     | a contract code                                                  | `HEAVY_SNOWFALL`, `LOCATION_NOT_FOUND`            |

So `{activity} is at least {band} {day}` covers "skiing is at least good today" and "surfing is
at least fair on day 3", and every combination.

**Failure messages** always have the same shape: **Expected** + business intent + what was
given + **but** + what happened. The helper `whatHappened` turns an outcome into words ("the
API answered HTTP 502 (application/problem+json, code UPSTREAM_ERROR)").

**The vacuous-pass guard.** "Open-Meteo was not asked anything" is _true_ when the API does not
exist: an API that never answers never calls anything. So the step first requires an answer,
and otherwise fails with "cannot be confirmed". Proven by experiment: without the guard, 8 steps
pass silently with no API at all.

**The AC3 check reads the simulator's journal.** "Open-Meteo's marine forecast was asked for the
sea at "Apia" covering the same 7 days" looks at what the API actually sent (coordinates,
`timezone`, `forecast_days`) and works out which local dates that request covers, using
Open-Meteo's own defaults. It does not demand a particular parameter, only the right outcome.

**One sentence:** _"Given steps set up, When steps record, Then steps judge with a message that
reads as a requirement; and no step can pass just because the API is missing."_

---

## 3.6 The API client

**What.** `src/client/api-client.ts`: one method per endpoint, returning an **`Outcome`**:
either `{ kind: 'response', status, headers, body, durationMs }` or
`{ kind: 'transport-error', message, durationMs }`.

**Why.** The When step must never throw (see Level 2). The client also:

- never follows redirects (`maxRedirects: 0`): a **300** is an answer to inspect, not a
  redirect;
- never fails on an HTTP error status (`failOnStatusCode: false`): a 404 is an outcome, not a
  crash;
- omits a parameter that was not given, and sends text exactly as written (no trimming), because
  some scenarios test exactly that.

**One sentence:** _"The client turns every possible result, including 'nobody answered', into
data the Then steps can judge."_

---

## 3.7 The Open-Meteo simulator

**What.** `src/simulator/`: a fake Open-Meteo built on **Mockttp** (an HTTP server for tests).
One port (8089) serves all four Open-Meteo paths the API needs: `/v1/search`, `/v1/get`
(geocoding), `/v1/forecast` (weather), `/v1/marine` (sea).

**A simulator, not a stub.** A **stub** returns a canned answer to one exact request. If the
developer asks a slightly different (but valid) question, a stub fails a correct API. A
**simulator** implements the behaviour: it answers _any_ valid question the way Open-Meteo would.

|                                                       | Stub                | Mock                                          | Simulator (this repo)       |
| ----------------------------------------------------- | ------------------- | --------------------------------------------- | --------------------------- |
| Answers                                               | One canned response | One canned response, and checks it was called | Any valid request, computed |
| Fails a correct implementation that asks differently? | Yes                 | Yes                                           | No                          |
| Effort                                                | Minutes             | Minutes                                       | Days                        |
| Needs checking against the real thing?                | Rarely              | Rarely                                        | **Yes: fidelity and drift** |

**How it works:**

```mermaid
flowchart LR
    REQ["HTTP request<br/>from the API"] --> SHELL["Thin HTTP shell<br/>(Mockttp)"]
    SHELL --> J["Journal: record<br/>every request"]
    SHELL --> FAULT{"A fault set<br/>for this service?"}
    FAULT -->|yes| FA["500 · malformed JSON ·<br/>5 days · no answer ·<br/>429 · connection reset"]
    FAULT -->|no| H["Pure handler<br/>(geocoding / forecast)"]
    H --> OK["200 / 400<br/>exactly like Open-Meteo"]
    H --> GAP["Not modelled?<br/>501 + recorded gap<br/>→ the test fails loudly"]
```

- **Places** are real GeoNames records (`recordings/open-meteo/places.json`): Chamonix, Newquay,
  London (three of them), Apia, Pago Pago, Val Thorens, L’Aquila, 100 Mile House, …
- **Weather** comes from a small model: a scenario states a few facts; the simulator fills in
  coherent companions (heavy snow implies a snow weather code; a thunderstorm implies rain and
  wind) and converts units exactly as Open-Meteo does (snowfall in **cm**, snow depth in **m**).
- **Dates** follow the time zone the request asks for (GMT by default, or the place's own with
  `timezone=auto`), so an API that forgets the time zone gets the wrong days, just as it would in
  production.
- **Fail loudly:** a request the simulator does not model (an unknown parameter, `hourly` data)
  gets **501** and is recorded as a **gap**; the test then fails and names it. A simulator that
  guessed would let a broken API pass.
- **Faults** are switched on by Given steps ("Open-Meteo's forecast does not respond in time").
- The **journal** lets Then steps check what the API asked for (AC3).

**One sentence:** _"The simulator behaves like Open-Meteo for any valid request, so tests
control the weather without dictating how the API asks for it; anything it does not model fails
loudly instead of guessing."_

---

## 3.8 Recordings, fidelity and drift

**The problem.** A simulator is only useful if it tells the truth. Who checks the checker?

```mermaid
flowchart LR
    OM["Real Open-Meteo"] -->|"npm run record:open-meteo<br/>(by hand)"| REC["recordings/open-meteo/*.json<br/>22 golden files"]
    REC -->|"fidelity: every change, in CI<br/>simulator must give the same answer"| SIM["Simulator"]
    OM -->|"drift: every night, in CI<br/>still the same as recorded?"| REC
    DRIFT["Drift fails"] -->|"opens / comments on an issue"| HUMAN["A person re-records,<br/>reads the diff,<br/>updates the simulator"]
```

- **One case list** (`test/support/open-meteo-cases.ts`, 22 cases) feeds all three: recording,
  fidelity and drift. A case is a real request with a description of the behaviour it pins
  ("an invalid time zone is a 400 with this message").
- **Golden files** store the real response. Values that change every time
  (`generationtime_ms`, today's dates, the actual temperatures) are **normalised** to their type
  before comparing; dates and offsets are checked separately against the clock.
- **Fidelity** (22 tests, every change): the simulator must give the same normalised answer as
  the recording. Fast, deterministic: a **gate**.
- **Drift** (24 checks, nightly): the real Open-Meteo must still give the recorded answer, plus
  two probes of matching behaviour the simulator deliberately does not copy ("ork" returns Cork
  first). Depends on the internet: an **alert**, never a gate.

**A real example of drift catching something:** on the first GitHub run, the two probes hung for
over 30 seconds from GitHub's network, while answering in 0.2 s from a laptop. Because drift only
alerts, nobody's work was blocked; the alert opened an issue, and the test was improved to say
"Open-Meteo did not answer: an outage or network problem, not a behaviour change".

**One sentence:** _"Recordings are the truth; fidelity keeps the simulator true to them on every
change, and drift keeps them true to Open-Meteo every night."_

---

## 3.9 Testing the tests

A spec-first suite has an awkward problem: **it is supposed to fail**, so how do you know it is
failing _correctly_? Four layers answer it:

```mermaid
flowchart TB
    L1["1 · Unit tests of the harness (76)<br/>builders, simulator rules, client, contract validator"]
    L2["2 · Reference implementation<br/>all 66 scenarios must PASS<br/>→ the steps can be satisfied"]
    L3["3 · Planted bugs (11 mutants)<br/>each must make a chosen scenario FAIL<br/>→ the steps can tell right from wrong"]
    L4["4 · Spec-status gate<br/>with no API, every failure must be<br/>the right kind of failure"]
    L1 --> L2 --> L3 --> L4
```

**The reference implementation** (`src/reference-api/`) is a small, deliberately simple API
written only for this purpose. It is **not the product**: its scoring formula is just one
formula that satisfies the specification.

**Mutation testing.** Each **mutant** is the reference API with one realistic bug switched on
(`REFERENCE_API_MUTANT=<name>`). `npm run test:mutants` runs the scenarios once per mutant and
requires that the scenario expected to catch it actually fails:

| Planted bug                                                        | Caught by                                                                               |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `utc-dates`: asks Open-Meteo without a time zone                   | "The 7 days start today in Apia's / Pago Pago's own time zone"                          |
| `marine-in-gmt`: marine in GMT, days lined up by position          | "Surf conditions land on the same local day"                                            |
| `marine-in-gmt-joined-by-date`: marine in GMT, days joined by date | The same scenario, via its "marine forecast was asked … covering the same 7 days" check |
| `six-days`: returns 6 days                                         | "Every day ranks every activity" (and 6 more)                                           |
| `indoor-always-first`                                              | "Clear skies and a pleasant temperature favour sightseeing outdoors"                    |
| `no-place-filter`: offers airports and parks                       | "Only populated places are offered"                                                     |
| `marine-failure-fails-request`                                     | "A marine forecast failure affects only surfing"                                        |
| `no-length-check`: accepts 1 and 101 characters                    | The four "is rejected before Open-Meteo is called" scenarios                            |
| `thunderstorm-ignored`                                             | All four thunderstorm scenarios                                                         |
| `retry-after-missing`                                              | "A rate-limited forecast becomes a 503 that says when to retry"                         |
| `guess-first-match`: picks the first London                        | "A name that matches several places asks the traveller to choose"                       |

A mutant that **survives** is information: either the specification has a hole (the third
row was added after exactly such a discovery), or the mutant never really changed behaviour.
Both happened during this project; both are worth telling.

**Flake check:** the reference run repeated 20 times: 1,320 out of 1,320 passed.

**One sentence:** _"The suite passes against a correct implementation, catches eleven realistic
bugs, and a gate checks that today's failures are the right failures."_

---

## 3.10 The spec-status gate

**What.** `scripts/spec-status.mjs` reads the Cucumber JSON report of the spec run and decides,
for every scenario: green, red for the right reason, or red for the wrong reason (see the
decision diagram in Level 2). It writes a table per acceptance criterion to the CI job summary:

| Acceptance criterion | Scenarios | Green | Red (right reason) | Red (wrong reason) |
| -------------------- | --------: | ----: | -----------------: | -----------------: |
| @AC1                 |        12 |     0 |                 12 |                  0 |
| @AC2                 |         6 |     0 |                  6 |                  0 |
| @AC3                 |         3 |     0 |                  3 |                  0 |
| @AC4                 |        19 |     0 |                 19 |                  0 |
| @AC5                 |         3 |     0 |                  3 |                  0 |
| **All**              |        66 |     0 |                 66 |                  0 |

It also fails if the report is **missing** or holds **fewer scenarios** than the project lists
(a crashed or partial run must never pass).

**Proven** with six planted faults: a failing Given, a `TypeError` in a Then, a harness error in
teardown, assertions without intent messages, a partial report, no report. All six fail the gate;
a fully green run passes it.

**A detail worth knowing:** when an "every day" step fails on several days, the reporter attaches
the extra failures to a hidden After hook. A rule like "hooks must pass" would raise false
alarms, so the gate reads every error message, wherever it landed.

**One sentence:** _"Red is expected; the gate makes sure it is never red for the wrong reason."_

---

## 3.11 CI

**What.** Two GitHub Actions workflows (see Level 1 for the diagram):

- **`ci.yml`** on every pull request and push to `main`, three jobs, all **gates**:
  `checks` (lint, types, steps exist, unit + fidelity), `tests-of-tests` (reference green, 11/11
  mutants), `spec` (the run against the API is allowed to be red; the spec-status gate after it
  decides; reports are uploaded).
- **`upstream-drift.yml`** nightly, by hand, and when recordings or the simulator change: an
  **alert**, which opens one issue and comments on it on later failures.

**Choices worth defending:**

- Actions pinned to **full commit SHAs** (a tag can be moved to other code; a SHA cannot).
- **Least privilege:** read-only token; only the drift job may write issues.
- `continue-on-error` on the expected-red step, never `|| true`: the red stays visible.
- No browsers installed: this suite only speaks HTTP.
- Reporters are configured once in `playwright.config.ts`; CI never passes `--reporter`, which
  would replace them.
- Rehearsed before the first push, in a clean copy holding only the files git would publish.
  That rehearsal found a real bug: ESLint ran before the contract types were generated, giving
  169 errors in a fresh clone and none on the laptop.

**One sentence:** _"Deterministic checks gate every merge; the only check that depends on the
internet raises an alert instead."_

**Next:** [Level 4, the code walk-through](4-code-walkthrough.md).
