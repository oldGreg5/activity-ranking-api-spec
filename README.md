# Activity Ranking API: spec-first BDD suite

A specification-first test suite for an API that does not exist yet. Given a city or town, the
API is to rank skiing, surfing, outdoor sightseeing and indoor sightseeing for each of the next
7 days, using the Open-Meteo forecast.

With no implementation, every scenario fails. The suite is built so that **every failure states
a requirement**, for example:

```text
Expected SKIING today (given: fresh snow 30 cm, temperature -4 °C, snow cover 120 cm) to be at
least good, but no response was received (apiRequestContext.get: connect ECONNREFUSED 127.0.0.1:3000)
```

The day the API exists, the same suite becomes its regression pack, unchanged.

| Deliverable         | Where                                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| Gherkin scenarios   | [`features/`](features): 6 files, 44 scenarios, run as 66 tests against a simulator + 2 live smoke tests  |
| Automated tests     | [`src/`](src) (steps, fixtures, simulator, client), [`test/`](test), [`scripts/`](scripts)                |
| API contract        | [`contract/openapi.yaml`](contract/openapi.yaml) (OpenAPI 3.1)                                            |
| Decisions           | [`docs/decisions.md`](docs/decisions.md): 21 open questions answered, with evidence                       |
| Acceptance criteria | [`docs/acceptance-criteria.md`](docs/acceptance-criteria.md): each criterion and the scenarios testing it |
| Guide for newcomers | [`docs/guide/`](docs/guide): the suite explained from the top down                                        |

## Quick start

Requires Node.js 22.19 or later. No browsers are needed.

```bash
npm ci
npm run check            # lint, types, generated tests, 98 harness tests: all green
npm run test:spec        # the 66 scenarios against the missing API: red, by design
node scripts/spec-status.mjs   # is every red scenario red for the right reason? (per criterion)
npm run test:reference   # the same 66 against a test-only reference implementation: green
npm run test:mutants     # 11 planted bugs: each must turn its expected scenario red
```

Reports go to `reports/`: Playwright HTML (`reports/playwright`), Cucumber HTML and JSON
(`reports/cucumber`) and JUnit (`reports/junit.xml`).

To run against the real API once it exists, start it as described in
[the testability requirements](docs/decisions.md#what-the-implementation-must-provide-testability-requirements)
and set `API_BASE_URL`.

## Approach

- **Specification first.** The contract and the decisions came first, then the scenarios, which
  were frozen before any step code was written, so the code serves the specification.
- **Declarative scenarios** in the language of a traveller, not of HTTP. Each carries a
  traceability tag: `@AC1`–`@AC5` for an acceptance criterion, `@Q<n>` for a decision, and
  `@assumption` where the decision is really the product owner's to confirm.
- **A meaningful red state.** When steps call the API and _record_ what happened (a response or a
  transport error); they never fail. Then steps judge it with soft assertions, so a scenario
  reports every requirement it states, not just the first. Every message starts "Expected …"
  and says what actually happened.
- **No exact scores.** Nobody knows the right score for 30 cm of snow at −4 °C, so the scenarios
  assert only what any sensible formula must do: clear cases far from thresholds, suitability
  bands, relative order, reason codes, and metamorphic pairs ("more fresh snow never makes skiing
  worse"). The scoring formula stays the developers' choice.
- **Runner:** [playwright-bdd](https://github.com/vitalets/playwright-bdd) on Playwright Test,
  with TypeScript in strict mode. It uses the standard Gherkin parser and produces Cucumber
  reports, while giving fixtures, projects and one runner for unit tests, scenarios, fidelity
  and drift checks. The feature files stay portable to Cucumber.js.

## The API contract

[`contract/openapi.yaml`](contract/openapi.yaml), linted with Redocly; the tests validate every
response against it with Ajv, and its TypeScript types are generated from it.

| Endpoint                                   | Purpose                                             | Main statuses                                  |
| ------------------------------------------ | --------------------------------------------------- | ---------------------------------------------- |
| `GET /v1/locations?query=&limit=`          | Typeahead search by full or partial name (AC1, AC2) | 200, 400                                       |
| `GET /v1/activity-rankings?city=`          | Rankings for a name (AC1)                           | 200; **300** with candidates if ambiguous; 404 |
| `GET /v1/locations/{id}/activity-rankings` | Rankings for a chosen place (AC3–AC5)               | 200, 404                                       |
| `GET /health`                              | Readiness                                           | 200, 503                                       |

Every ranking response covers 7 local days; each day ranks all four activities from 1 to 4 with a
`score` (0–100), a `suitability` band (excellent, good, fair, poor, unsuitable, or unknown when
the data is missing) and `reasons` (a stable `code` plus a message with units, such as
`HEAVY_SNOWFALL`: "High snowfall expected (30 cm)"). Upstream failures map to 502, 503 with
`Retry-After`, or 504. Errors are RFC 9457 problem details with a stable `code`.

## Assumptions

All 21 are in [`docs/decisions.md`](docs/decisions.md), each with the reason, the rejected
alternative and, where possible, live evidence from Open-Meteo. The ones that shape the API most:

- **An ambiguous name returns 300 Multiple Choices**, listing the candidates with a link to each
  one's rankings, rather than guessing: "London" matches 10 places (Q1, Q2).
- **Dates are local to the place**, and "the next 7 days" means today there plus 6 (Q6, Q7).
  Open-Meteo defaults to GMT, so this is checked with Apia (UTC+13) and Pago Pago (UTC−11).
- **Partial means a prefix of the place name**, in Open-Meteo's relevance order; 5 results by
  default, at most 10 (Q17). Only populated places count, not airports or parks (Q16).
- **Surfing is always listed**; inland it is unsuitable with `NO_MARINE_DATA` (Q8).
- **Input is data:** trimmed, 2–100 characters, no control characters, nothing else rejected,
  because real names include digits and apostrophes ("100 Mile House", "L’Aquila") (Q14).

Product decisions tagged `@assumption`, to confirm with the product owner: a thunderstorm makes
outdoor activities unsuitable (Q13); if only the marine forecast fails, the API still answers,
with surfing `unknown` (Q12); indoor sightseeing is scored relative to the outdoor weather (Q19);
what counts as a town (Q16); and attribution, because Open-Meteo's free tier is
non-commercial and its data is CC BY 4.0 (Q18).

**For the front end:** search never fetches weather, so typeahead stays cheap; the grid is always
7 × 4, so the layout is stable; reasons have codes to translate and messages to show; errors
have codes to branch on and, when rate-limited, say when to retry.

## The Open-Meteo dependency

The scenarios need weather on demand (30 cm of fresh snow today, a thunderstorm, an outage), so
they run against a **simulator of Open-Meteo** ([`src/simulator/`](src/simulator)): a real HTTP
server (Mockttp) on port 8089 that the API under test is configured to call. Each scenario's
Given steps program it with real place records and the weather the scenario states.

- **Why not stubs:** a stub answers one exact request, so a correct API that asks slightly
  differently fails for the wrong reason. The simulator answers any valid request the way
  Open-Meteo would, including its traps: GMT by default, snowfall in cm but snow depth in m.
- **Why not the real service:** its weather cannot be controlled and it can fail on its own,
  so only invariants could be tested. It is used where it is the right tool instead: two
  `@live` smoke tests (`npm run test:live`), recording, and drift.
- **Kept honest:** 22 real Open-Meteo answers are recorded in
  [`recordings/open-meteo/`](recordings/open-meteo). A **fidelity** check sends the same requests
  to the simulator and compares, on every change. A nightly **drift** check compares the real
  Open-Meteo with the recordings and opens a GitHub issue if it has changed.
- **No guessing:** a request the simulator does not model gets a 501, and the test fails with
  the request attached, instead of passing against invented data.

## How we know the tests are right

| Question                      | Evidence                                                                                                                                |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Can the scenarios pass?       | 66/66 green against a small test-only reference implementation ([`src/reference-api/`](src/reference-api))                              |
| Can they catch real bugs?     | 11/11 planted bugs (UTC dates, a missing day, guessing the first London, …) each caught by the scenario expected to catch it            |
| Is today's red the right red? | A gate ([`scripts/spec-status.mjs`](scripts/spec-status.mjs)) fails if any setup step fails or any error is not an "Expected …" message |
| Does the harness itself work? | 76 unit tests and 22 fidelity tests, in `npm run check`                                                                                 |
| Is it stable?                 | The reference run repeated 20 times: 1,320 of 1,320 green                                                                               |

## CI

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every pull request and push to
`main`, in three parallel jobs: lint, types and harness tests; the reference run and the mutants;
and the scenarios against the missing API followed by the gate, which writes a per-criterion
table to the job summary. [`upstream-drift.yml`](.github/workflows/upstream-drift.yml) runs drift
nightly and **alerts rather than blocks**: a third party's outage must not stop merges. Actions
are pinned to commit SHAs with least-privilege permissions.

## Omissions and trade-offs

- **Scores are not specified**, only bands, order and reasons. The formula's boundary tests belong
  with the formula, in the API's own unit tests.
- **The reference implementation was written alongside the steps.** It proves the scenarios can
  pass, but it shares the author's understanding; the real API, built by others, is the
  independent check.
- **The simulator models a subset** of Open-Meteo: daily data and the parameters the scenarios
  need. Anything else fails loudly (501) rather than silently.
- **Place names are in English** (Open-Meteo's default): a traveller who types `Łódź` finds the
  city, listed as `Lodz`. Localised names would need a `language` parameter in the contract
  ([Q17](docs/decisions.md#q17-partial-matching-and-order)).
- **One worker:** one simulator on one port that the API is configured with. Parallel runs would
  need a simulator and an API instance per worker; the suite runs in about a minute without.
- **Drift has an open alert** ([#1](https://github.com/oldGreg5/activity-ranking-api-spec/issues/1)):
  two probe requests hang from GitHub's runners but answer locally. It blocks nothing, which is
  why drift is an alert, not a gate.
- **`@assumption` decisions** are mine, made so the specification could be written; they need
  product confirmation.

## Use of AI

AI (Claude) was used throughout as a pair: drafting, probing the Open-Meteo APIs, and reviewing
its own work adversarially. The rule was that nothing went in on its word: every fact was checked
against the live API, the relevant RFC or a test run, and every check was shown to be able to
fail. Some of its suggestions that evidence overturned: a letters-only rule for town names, 409
for an ambiguous name, When steps that throw (which would have hidden every requirement), and a
time-zone scenario that would have caught a UTC bug only part of the day.

## Stack

Node.js 22 · TypeScript 5.9.3 · @playwright/test 1.66.0 · playwright-bdd 9.2.1 · Mockttp 4.7.0 ·
Ajv 8.20.0 · openapi-typescript 7.13.0 · Redocly CLI 2.91.0 · ESLint 10.17.0 · Prettier 3.10.3 ·
gplint 2.6.2. Exact versions are pinned.
