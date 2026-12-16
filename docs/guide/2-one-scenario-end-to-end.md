# Level 2: one scenario, end to end

We follow one scenario from the English text to the final verdict:

```gherkin
Rule: Skiing needs fresh snow and freezing temperatures

  Background:
    Given "Chamonix" is an inland town

  Scenario: Heavy fresh snow at freezing temperatures is good for skiing
    Given the forecast for today is:
      | fresh snow  | 30 cm  |
      | temperature | -4 °C  |
      | snow cover  | 120 cm |
    When I request the activity rankings for "Chamonix"
    Then skiing is at least good today
    And skiing is explained by HEAVY_SNOWFALL today
```

## 1. Before the test: English becomes a Playwright test

`npx bddgen` reads the `.feature` files and writes ordinary Playwright test files into
`.features-gen/` (generated, never edited, never committed). Our scenario becomes, roughly:

```js
test.beforeEach('Background', async ({ Given, simulator, world }) => {
  await Given('"Chamonix" is an inland town', null, { simulator, world });
});

test('Heavy fresh snow at freezing temperatures is good for skiing',
     { tag: ['@stubbed', '@AC4'] }, async ({ Given, When, Then, And, api, simulator, world }) => {
  await Given('the forecast for today is:', { dataTable: … }, { simulator, world });
  await When('I request the activity rankings for "Chamonix"', null, { api, world });
  await Then('skiing is at least good today', null, { world });
  await And('skiing is explained by HEAVY_SNOWFALL today', null, { world });
});
```

Each `Given(…)`, `When(…)`, `Then(…)` call finds the **step definition** whose pattern matches
the text, and runs it. If no definition matches (or two do), `bddgen` refuses to generate: a
typo in a scenario can never silently skip a check.

## 2. The run, step by step

```mermaid
sequenceDiagram
    autonumber
    participant PW as Playwright test
    participant FX as Fixtures
    participant SIM as Simulator<br/>(fake Open-Meteo :8089)
    participant API as API under test<br/>(:3000)
    participant W as World<br/>(this test's notes)

    PW->>FX: start test
    FX->>SIM: reset() (forget the last scenario)
    Note over PW,SIM: GIVEN steps: set up the world, never call the API
    PW->>SIM: addPlace(Chamonix, real GeoNames record)
    PW->>SIM: setWeather(Chamonix, day 1, 30 cm snow, -4 °C, 120 cm cover)
    PW->>W: remember "fresh snow 30 cm, …" for messages
    Note over PW,API: WHEN step: call the API and record what happened
    PW->>API: GET /v1/locations/3027301/activity-rankings
    API->>SIM: GET /v1/get?id=3027301
    API->>SIM: GET /v1/forecast?latitude=…&timezone=auto&daily=…
    API->>SIM: GET /v1/marine?latitude=…&timezone=auto&daily=…
    SIM-->>API: weather as programmed, dated in Chamonix's own time zone
    API-->>PW: 200 + 7 days × 4 activities
    PW->>W: outcome = the response (or the connection error)
    Note over PW,W: THEN steps: judge the recorded outcome
    PW->>W: read outcome: skiing on day 1
    PW->>PW: expect.soft(suitability is good or excellent)
    PW->>PW: expect.soft(reasons include HEAVY_SNOWFALL)
    FX->>SIM: any unmodelled request? (fail the test if so)
```

Three rules make this work:

| Step      | Its only job                                                           | It never…                   |
| --------- | ---------------------------------------------------------------------- | --------------------------- |
| **Given** | Program the simulator; note what was said                              | …calls the API              |
| **When**  | Call the API; record a response **or** a transport error               | …checks anything, or throws |
| **Then**  | Judge the recorded outcome, with a message that says what was expected | …changes anything           |

## 3. Today: there is no API

At step 7 nothing is listening on port 3000. The client catches the error and records it:

```
outcome = { kind: 'transport-error', message: 'connect ECONNREFUSED 127.0.0.1:3000' }
```

The **When** step still passes: its job was to try, and record. Then both **Then** steps fail,
each with its own message:

```
Error: Expected SKIING today (given: fresh snow 30 cm, temperature -4 °C, snow cover 120 cm)
       to be at least good, but no response was received (connect ECONNREFUSED 127.0.0.1:3000)
Error: Expected SKIING today (given: fresh snow 30 cm, temperature -4 °C, snow cover 120 cm)
       to be explained by HEAVY_SNOWFALL, but no response was received (…)
```

### Why the When step must not fail

If the When step threw on "connection refused", the test would stop there. The Then steps would
be **skipped**, and the report would show one useless line ("ECONNREFUSED") instead of the two
requirements above. **The requirements live in the Then steps, so the Then steps must run.**

### Why `expect.soft`

A normal `expect` stops the test at the first failure. `expect.soft` records the failure and
carries on, so a scenario with five Then steps reports all five unmet requirements, not just the
first.

## 4. Right red, wrong red

```mermaid
flowchart TD
    R["A scenario is red"] --> Q1{"Did a Given or When<br/>step fail?"}
    Q1 -->|yes| W1["WRONG reason<br/>the test setup is broken:<br/>fix the test"]
    Q1 -->|no| Q2{"Is every error an<br/>'Expected …' message?"}
    Q2 -->|"no: a TypeError,<br/>a timeout, a simulator gap"| W2["WRONG reason<br/>a bug in the harness:<br/>fix the test"]
    Q2 -->|yes| OK["RIGHT reason<br/>the API does not (yet) do what<br/>the scenario expects: fix the API"]
```

`scripts/spec-status.mjs` applies exactly this decision to every scenario in the run report, and
fails CI on any wrong-reason red. A few real examples:

| Message                                                                                          | Verdict | Who fixes it                                                  |
| ------------------------------------------------------------------------------------------------ | ------- | ------------------------------------------------------------- |
| `Expected SKIING today … to be at least good, but no response was received`                      | Right   | The API developer (build it)                                  |
| `Expected SKIING today … to be at least good, but it is fair (score 52, reasons LIGHT_SNOWFALL)` | Right   | The API developer (scoring)                                   |
| `Given step ""Newquay" is an inland town" failed: Error: Newquay is on the coast`                | Wrong   | The scenario writer (the scenario contradicts real geography) |
| `TypeError: Cannot read properties of undefined (reading 'length')` in a Then step               | Wrong   | The step author                                               |
| `The Open-Meteo simulator was asked for something it does not model`                             | Wrong   | The simulator owner (or the API asks for something odd)       |

## 5. Tomorrow: the API exists

The developer starts the API with its three Open-Meteo addresses pointed at the simulator:

```
GEOCODING_BASE_URL=FORECAST_BASE_URL=MARINE_BASE_URL=http://127.0.0.1:8089
```

Now step 7 gets a real answer, and the same Then steps check its content. The scenario turns
green when the API is right, and stays red, with a precise message, when it is not. **Nothing in
the suite changes**: the same tests that described the API now verify it.

## 6. One more trap this scenario avoids

The scenario says **"at least good"**, not "score 85". The scoring formula is the developers'
choice; the specification fixes only what any sensible formula must do. 30 cm of fresh snow at
-4 °C is far from any threshold, so every sensible formula calls it good. Tests that pin exact
scores break on every reasonable tuning change, and teach the team to ignore red.

**Next:** [Level 3, the parts in depth](3-the-parts-in-depth.md).
