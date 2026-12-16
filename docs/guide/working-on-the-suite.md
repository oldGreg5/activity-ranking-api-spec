# Working on the suite

**You own the suite day to day:** you run it, read its failures, add scenarios and steps, and
extend the simulator when the API needs something new. This page is hands-on. Read Levels 0–2
first.

- [1. Commands you will use every day](#1-commands-you-will-use-every-day)
- [2. Reading the results](#2-reading-the-results)
- [3. Recipes](#3-recipes)
- [4. Debugging: symptom → cause → fix](#4-debugging-symptom--cause--fix)
- [5. Rules that keep the suite trustworthy](#5-rules-that-keep-the-suite-trustworthy)
- [6. Exercises (with answers)](#6-exercises-with-answers)

---

## 1. Commands you will use every day

Requires Node.js 22.19+ (`.nvmrc`). No browsers.

| Command                        | What it does                                                                     | Expected today                             |
| ------------------------------ | -------------------------------------------------------------------------------- | ------------------------------------------ |
| `npm ci`                       | Install exactly the locked dependencies                                          | —                                          |
| `npm run check`                | Lint (ESLint, Prettier, gplint, Redocly), types, `bddgen`, unit + fidelity tests | Green                                      |
| `npm run test:spec`            | The 66 `@stubbed` scenarios against the API at `API_BASE_URL`                    | **Red** (no API yet), for the right reason |
| `node scripts/spec-status.mjs` | After a spec run: is the red the right red? Table per AC                         | Exit 0                                     |
| `npm run test:reference`       | The same scenarios against the test-only reference API                           | Green                                      |
| `npm run test:mutants`         | Each of the 11 planted bugs must be caught                                       | 11/11 killed                               |
| `npm run test:drift`           | Real Open-Meteo vs the recordings (internet)                                     | Green, unless Open-Meteo changed           |
| `npm run record:open-meteo`    | Re-record the golden files from the real Open-Meteo                              | Only when re-recording on purpose          |
| `npm run test:live`            | `@live` scenarios: the real API with the real Open-Meteo                         | Once the API exists                        |
| `npx bddgen export`            | List all 55 step patterns                                                        | —                                          |

Useful flags (Playwright):

- `-g "Heavy fresh snow"`: run scenarios whose title matches.
- `--project=reference`: the same scenarios against the reference API.
- `--no-deps`: skip the `unit` and `fidelity` projects the `spec` project depends on.
- `--repeat-each=20`: run each test 20 times (flake hunting).
- `REFERENCE_API_MUTANT=six-days npx playwright test --project=reference`: one planted bug.

Never pass `--reporter` when you need the reports: it **replaces** the reporters configured in
`playwright.config.ts`, and the Cucumber JSON (which the gate reads) is then stale.

## 2. Reading the results

| Output          | Where                                                                   | Use it for                                                         |
| --------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Console         | the terminal                                                            | Quick look: one line per scenario, the `Expected … but …` messages |
| Playwright HTML | `reports/playwright/` (`npx playwright show-report reports/playwright`) | Each step, its duration, attachments such as `simulator-gaps.json` |
| Cucumber HTML   | `reports/cucumber/index.html`                                           | The business view: features, scenarios, steps in Gherkin           |
| Cucumber JSON   | `reports/cucumber/report.json`                                          | Read by the spec-status gate                                       |
| JUnit XML       | `reports/junit.xml`                                                     | For CI dashboards                                                  |
| CI job summary  | GitHub → the run → Summary                                              | The per-AC table from the gate                                     |
| CI artifact     | GitHub → the run → `spec-reports`                                       | All of the above from CI                                           |

**How to read a failure message.** Every Then failure has four parts:

```
Expected SKIING today (given: fresh snow 30 cm, temperature -4 °C) to be at least good, but it is fair (score 52, reasons LIGHT_SNOWFALL)
└── what ──┘ └ when ┘ └──────────── what the scenario set up ────┘ └─ requirement ─┘     └────────────── what actually happened ─────────────┘
```

If a message does **not** start with `Expected`, it is not an unmet requirement: it is a harness
problem (see section 4).

## 3. Recipes

### Recipe 1: add a scenario that uses existing steps

1. Pick the feature file and the `Rule:` it belongs to.
2. Write it declaratively, with examples far from any threshold.
3. Tag it: `@AC<n>` if it proves an acceptance criterion, `@Q<n>` if it pins a decision,
   `@assumption` if it is really a product question.
4. `npx bddgen`: it fails if a line matches no step, or more than one.
5. `npx playwright test --project=reference -g "<your title>"`: must be **green** (or you have
   found a disagreement with the reference implementation; decide which is right).
6. `npx playwright test --project=spec --no-deps -g "<your title>"`: must be **red for the right
   reason** today.

### Recipe 2: add a step definition

Only when no existing pattern fits (`npx bddgen export` lists them). The template for a Then:

```ts
Then(
  '{activity} is never {band} {day}',
  ({ world }, activity: Activity, band: Suitability, days: number[]) => {
    forEachDay(
      world,
      activity,
      days,
      () => `never to be ${band}`,
      (r) => ({
        ok: r.suitability !== band,
        got: describeRanking(r),
      }),
    );
  },
);
```

Checklist:

- [ ] The first parameter is a **destructuring pattern** (`({ world })`, or `({})` for none):
      bddgen reads it to know which fixtures to pass.
- [ ] Reuse parameter types (`{activity}`, `{band}`, `{day}`, `{code}`) instead of regexes.
- [ ] A **Given** only programs the simulator or the world; a **When** only calls the client and
      records; a **Then** only judges.
- [ ] Assert with `softly(ok, message)` (soft), never a bare `expect(…)`: the gate rejects
      messages that do not start with `Expected`.
- [ ] The message says **what was expected** in business words, then **what happened**.
- [ ] If the step checks for the _absence_ of something, guard against a vacuous pass: require
      an answer first (`requireAnswer`).
- [ ] Prove it both ways: green against `reference`, and red against a mutant that breaks it.

### Recipe 3: add a place

1. Get the real record: `https://geocoding-api.open-meteo.com/v1/get?id=<GeoNames id>`.
2. Add it to `recordings/open-meteo/places.json` exactly as returned.
3. If it is on the coast, add its id to `COASTAL_IDS` in `src/builders/places.ts`.
4. `npm run check`: the unit test that scans the feature files confirms every place named in a
   scenario exists, with the coast and time zone the scenario claims.

### Recipe 4: teach the simulator something new

Example: the API team decides to use Open-Meteo's `hourly` data. Today that is a **gap** (501).

1. **Record the truth first.** Add a case to `test/support/open-meteo-cases.ts` describing the
   real request and the behaviour it pins, then `npm run record:open-meteo`.
2. Run fidelity: `npx playwright test --project=fidelity`. The new case fails (the simulator
   says 501). Good: that is your failing test.
3. Implement it in `src/simulator/` until fidelity is green.
4. Remove the parameter from `NOT_MODELLED` in `src/simulator/forecast.ts`.
5. Drift now watches the new case every night automatically.

**Never** make the simulator answer something it has not been checked against: that is how a
simulator turns into fiction.

### Recipe 5: plant a new bug (mutant)

When you suspect a gap in the specification ("would we notice if the API did X wrong?"):

1. Add the bug to `MUTANTS` in `src/reference-api/server.ts` and switch it on with
   `has('<name>')` where the behaviour lives.
2. Add the scenario expected to catch it to `EXPECTED_KILLER` in `scripts/kill-mutants.mjs`
   (the script refuses to run if the two lists differ).
3. `npm run test:mutants <name>`.
   - **KILLED**: the suite already protects against this bug.
   - **SURVIVED**: either the scenarios have a hole (write the missing scenario or step), or
     your mutant never changed behaviour (fix the mutant). Find out which before acting.

## 4. Debugging: symptom → cause → fix

| Symptom                                                              | Likely cause                                                           | Fix                                                                                       |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `bddgen`: "Missing step definitions"                                 | A scenario line matches no pattern (often a typo)                      | Fix the wording, or add a step (Recipe 2)                                                 |
| `bddgen`: "Multiple definitions matched"                             | Two patterns match the same line                                       | Make one pattern more specific                                                            |
| `bddgen`: "First argument must use the object destructuring pattern" | A step written as `(_ctx, x) =>`                                       | Use `({}, x) =>` or `({ world }, x) =>`                                                   |
| A **Given** fails: "Newquay is on the coast"                         | The scenario contradicts real data                                     | Fix the scenario (or the place)                                                           |
| "The Open-Meteo simulator was asked for something it does not model" | The API sent a parameter or path the simulator does not support        | Read `simulator-gaps.json`; extend the simulator (Recipe 4) or question the API's request |
| `TypeError` inside a Then                                            | A bug in a step (often assuming a field exists)                        | Fix the step; use the `Got<T>` helpers instead of reaching into the body                  |
| "Expected … but no response was received (ECONNREFUSED)"             | No API at `API_BASE_URL`                                               | Expected today. Later: start the API, check the port                                      |
| "Simulator already knows place …"                                    | The simulator was not reset between tests                              | `freshSimulator` must stay `{ auto: true }`                                               |
| Port 8089 already in use                                             | Another run, or something else on that port                            | Stop it, or set `OPEN_METEO_SIMULATOR_PORT` for **both** the tests and the API            |
| The gate says "partial or stale report"                              | The run crashed, used `-g`, or `--reporter` replaced the JSON reporter | Rerun the full project without `--reporter`                                               |
| A test passes but should not (suspicious green)                      | A missing `await`, or a vacuous check                                  | ESLint `no-floating-promises` catches the first; plant a mutant for the second            |
| Drift: "Open-Meteo did not answer within 10 s"                       | Outage or network problem                                              | Rerun; it is not a behaviour change                                                       |
| Drift: normalised body differs                                       | Open-Meteo really changed                                              | Re-record, read the diff, update the simulator until fidelity is green                    |
| Works locally, fails in CI                                           | A generated or ignored file exists only on your machine                | Try a clean clone: `git clone` into a temp folder, `npm ci`, `npm run check`              |

## 5. Rules that keep the suite trustworthy

1. **When steps record; Then steps judge.** A When that throws hides every requirement after it.
2. **Soft assertions with intent messages**, always.
3. **Never assert exact scores or English wording.** Bands, relative order, reason **codes**.
4. **Never use the runner's clock for "today".** Use the place's time zone, and accept either
   side of midnight (`sentAt` / `answeredAt`).
5. **The simulator fails loudly.** Never make it guess.
6. **Never edit `.features-gen/`.** It is regenerated on every run.
7. **One worker.** The simulator has one port, and the API under test is configured with it.
8. **Prove a new check both ways**: it passes against the reference, and it fails against a bug.

---

## 6. Exercises (with answers)

Do them in order. Each takes 5–20 minutes.

### Exercise 1: read the red state

Run `npm run test:spec`, then `node scripts/spec-status.mjs`. Find the failure messages for the
scenario "A rate-limited forecast becomes a 503 that says when to retry". How many Then steps
failed, and why is that more useful than one failure?

<details><summary>Show answer</summary>

Two Then steps fail: the 503 problem check and the Retry-After check, both ending with "but no
response was received (… ECONNREFUSED …)". Because they are soft assertions, both are reported,
so a developer sees **both** requirements (the status and code, and the header), not only the
first.
</details>

### Exercise 2: the When step

Open the Cucumber HTML report for any scenario. What status does the **When** step have, and
why is that deliberate?

<details><summary>Show answer</summary>

**Passed.** The When step's job is to send the request and record whatever happened, including
"nobody answered". If it failed, every Then step after it would be skipped, and the report would
lose the requirements.
</details>

### Exercise 3: write a scenario

Add this to `features/ranking_rules.feature`, under the outdoor/indoor `Rule:`, and make it
green against the reference and red (for the right reason) against the missing API:

> Fog makes indoor sightseeing the better choice.

<details><summary>Show answer</summary>

```gherkin
@assumption @Q19
Scenario: Fog favours sightseeing indoors
  Given the forecast for today is:
    | weather | fog |
  When I request the activity rankings for "Chamonix"
  Then indoor sightseeing ranks above outdoor sightseeing today
```

The Rule's Background already sets up the place. `fog` is a known weather word
(`src/builders/forecast-table.ts`). All three lines match existing steps, so no new code. Run
`npx bddgen`, then `--project=reference -g "Fog favours"` (green) and `--project=spec --no-deps
-g "Fog favours"` (red: "Expected INDOOR_SIGHTSEEING today … to rank above OUTDOOR_SIGHTSEEING,
but no response was received"). Discussion point: is fog alone "far from the threshold"? It is
tagged `@assumption @Q19` because it depends on the product's view of indoor sightseeing.
</details>

### Exercise 4: break the harness on purpose

Change `freshSimulator`'s `{ auto: true }` to `{ auto: false }` in `src/fixtures.ts` and run
`npm run test:reference`. What happens, and why? (Undo it afterwards.)

<details><summary>Show answer</summary>

Many scenarios fail with "Simulator already knows place 3027301 (Chamonix)". No step asks for
`freshSimulator` by name, and fixtures are lazy, so without `auto` it never runs: the simulator
is never reset, and the second scenario that adds Chamonix finds it already there. That error is
deliberate (adding a place twice throws), so the mistake surfaces immediately instead of leaking
weather between scenarios.
</details>

### Exercise 5: run a mutant

`npm run test:mutants guess-first-match`. Which scenario kills it? Read that scenario and explain
what bug it protects against, in one sentence a product owner would understand.

<details><summary>Show answer</summary>

"A name that matches several places asks the traveller to choose". Protects against: "someone in
London, Ontario asks for London and silently gets the weather for London, England".
</details>

### Exercise 6: find a gap

Without running anything: which part of the suite would fail, and with what message, if the API
started asking Open-Meteo for `hourly=temperature_2m`?

<details><summary>Show answer</summary>

The simulator answers **501** and records a gap ("forecast: parameter hourly=… is not
modelled"); the `freshSimulator` teardown fails the scenario with "The Open-Meteo simulator was
asked for something it does not model", and attaches `simulator-gaps.json`. The spec-status gate
counts it as red for the **wrong** reason. The fix is Recipe 4 (record, fidelity, implement), or
a conversation about why the API needs hourly data.
</details>

### Exercise 7: explain the time-zone trick

Why do two scenarios use Apia and Pago Pago, and not, say, London and Sydney?

<details><summary>Show answer</summary>

Apia is UTC+13 and Pago Pago UTC−11: at any hour of the day at least one of them is on a
different calendar date from UTC. A bug that uses UTC dates (or the server's date) is therefore
caught whenever the suite runs. With London (UTC+0 in winter) the bug is invisible; with Sydney
it is caught only during part of the day, which makes a flaky test.
</details>

### Exercise 8: a clean-clone check

Why can `npm run check` pass on your machine and fail in CI, and how do you find out before
pushing?

<details><summary>Show answer</summary>

Your machine has files git does not publish (generated types, `.features-gen/`, `node_modules`).
A step that silently depends on one passes locally and fails on a fresh runner (this really
happened: ESLint ran before the types were generated). Check with a clean clone in a temporary
folder: `git clone . /tmp/x && cd /tmp/x && npm ci && npm run check`.
</details>
