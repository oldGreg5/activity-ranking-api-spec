# Level 1: the big picture

## The whole repository as a mind map

```mermaid
%%{init: {"theme": "base", "themeVariables": {"fontSize": "15px", "primaryColor": "#ffffff", "primaryTextColor": "#111111", "primaryBorderColor": "#111111", "lineColor": "#8a919c", "textColor": "#111111", "cScale0": "#dbe7ff", "cScaleLabel0": "#111111", "cScalePeer0": "#0a5cff", "cScale1": "#d6f0e0", "cScaleLabel1": "#111111", "cScalePeer1": "#00a05a", "cScale2": "#fff0c2", "cScaleLabel2": "#111111", "cScalePeer2": "#c98a00", "cScale3": "#fde0de", "cScaleLabel3": "#111111", "cScalePeer3": "#e6261f", "cScale4": "#e9e2ff", "cScaleLabel4": "#111111", "cScalePeer4": "#7a4dff", "cScale5": "#e4e7eb", "cScaleLabel5": "#111111", "cScalePeer5": "#6b7280", "cScale6": "#dbe7ff", "cScaleLabel6": "#111111", "cScalePeer6": "#0a5cff", "cScale7": "#d6f0e0", "cScaleLabel7": "#111111", "cScalePeer7": "#00a05a", "cScale8": "#fff0c2", "cScaleLabel8": "#111111", "cScalePeer8": "#c98a00", "cScale9": "#fde0de", "cScaleLabel9": "#111111", "cScalePeer9": "#e6261f", "cScale10": "#e9e2ff", "cScaleLabel10": "#111111", "cScalePeer10": "#7a4dff", "cScale11": "#e4e7eb", "cScaleLabel11": "#111111", "cScalePeer11": "#6b7280"}}}%%
mindmap
  root((Activity Ranking API<br/>spec-first suite))
    What the API must do
      Contract: openapi.yaml
      Decisions Q1–Q21
      44 Gherkin scenarios
        Search by name AC1 AC2
        Rankings by name
        Response shape AC3 AC5
        Ranking rules AC4
        Upstream failures
        Live smoke
    How the scenarios run
      playwright-bdd turns Gherkin into tests
      Steps: Given, When, Then
      Fixtures: simulator, world, api
      API client that never throws
    The fake Open-Meteo
      Simulator on one port
      Weather model
      Faults on demand
      Request journal
    Keeping the fake honest
      Recordings of real answers
      Fidelity tests on every change
      Drift check every night
    Testing the tests
      Unit tests of the harness
      Reference implementation
      11 planted bugs
      Spec-status gate
    CI
      Gates block a merge
      Alerts open an issue
```

## The moving parts, and how they connect

```mermaid
flowchart TB
    subgraph SPEC["What the API must do"]
        F["features/*.feature<br/>44 scenarios in Gherkin"]
        C["contract/openapi.yaml<br/>request and response shapes"]
        D["docs/decisions.md<br/>Q1–Q21, with evidence"]
    end

    subgraph HARNESS["The test harness (TypeScript)"]
        G["bddgen<br/>turns each scenario into a Playwright test"]
        ST["src/steps<br/>Given · When · Then"]
        CL["src/client<br/>calls the API, never throws"]
        V["src/contract/validator.ts<br/>checks responses against the contract"]
    end

    subgraph WORLD["The world the API lives in"]
        API["The API under test<br/>(not built yet: port 3000)"]
        SIM["Open-Meteo simulator<br/>(Mockttp, port 8089)"]
        OM["The real Open-Meteo<br/>(internet)"]
    end

    subgraph TRUST["Keeping everything honest"]
        REC["recordings/open-meteo<br/>real answers, saved"]
        REF["src/reference-api<br/>test-only correct API + 11 planted bugs"]
        GATE["scripts/spec-status.mjs<br/>red for the right reason?"]
    end

    F --> G --> ST
    C --> V
    D -.->|"explains"| F
    ST -->|"Given: programs"| SIM
    ST -->|"When: calls"| CL --> API
    ST -->|"Then: checks"| V
    API -->|"asks for weather"| SIM
    OM -->|"recorded once"| REC
    REC -->|"fidelity: simulator must match"| SIM
    OM -->|"drift: still matches?"| REC
    REF -.->|"stands in for the API<br/>to test the tests"| API
    GATE -->|"reads the report of"| ST
```

Read the diagram in four sentences:

1. **The specification** (top left) is three files: the scenarios, the contract and the decisions
   behind them.
2. **The harness** turns each scenario into a test. **Given** steps program the simulator,
   **When** steps call the API, **Then** steps check what came back.
3. **The API** asks the **simulator** for weather instead of the real Open-Meteo. The API is
   configured with the simulator's address; it does not know it is being tested.
4. **Trust** comes from outside the scenarios: recordings keep the simulator honest, the reference
   API proves the steps work, and the gate proves the red is the right red.

## Why each part exists: one question each

Every part answers a question that a sceptical reviewer would ask.

| Part                           | The question it answers                                      | Without it                                                                |
| ------------------------------ | ------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Contract                       | "What exactly does the API return?"                          | Every developer invents a shape; tests and front end disagree             |
| Decisions                      | "Why 300 and not 409? Why local dates?"                      | Choices look arbitrary; nobody knows which are product questions          |
| Scenarios                      | "What must the API do, in words a product owner can read?"   | Requirements live in people's heads                                       |
| Steps                          | "How is each English line actually checked?"                 | The scenarios are just documentation                                      |
| Simulator                      | "How do you make it snow 30 cm in Chamonix on demand?"       | Tests depend on today's real weather: useless and flaky                   |
| Recordings and fidelity        | "How do you know the simulator behaves like Open-Meteo?"     | The simulator slowly becomes fiction; tests pass against a fake that lies |
| Drift check                    | "How would you notice Open-Meteo changing?"                  | Recordings go stale silently                                              |
| Reference API and planted bugs | "How do you know your tests are right when there is no API?" | A broken step fails forever and nobody can tell                           |
| Spec-status gate               | "Your suite is red. Is it the right red?"                    | A broken Given hides in a sea of expected failures                        |
| CI                             | "What runs, when, and what blocks a merge?"                  | Checks are optional, so they rot                                          |

## The test projects: same runner, different jobs

Everything runs on **Playwright Test**. A Playwright **project** is a named group of tests with
its own settings. This repo has seven:

| Project     | Runs                           | Against                                      | Expected                                           | When                                             |
| ----------- | ------------------------------ | -------------------------------------------- | -------------------------------------------------- | ------------------------------------------------ |
| `unit`      | 74 tests of the harness itself | Nothing external                             | Green                                              | Every change (CI)                                |
| `fidelity`  | 21 cases                       | The simulator vs recorded real answers       | Green                                              | Every change (CI)                                |
| `spec`      | 66 `@stubbed` scenarios        | The API under test + simulator               | **Red** until the API exists, for the right reason | Every change (CI, gated by the spec-status gate) |
| `reference` | The same 66 scenarios          | The test-only reference API + simulator      | Green; red with a planted bug                      | Every change (CI)                                |
| `live`      | 2 `@live` scenarios            | The API under test + the **real** Open-Meteo | Green once the API exists                          | By hand                                          |
| `drift`     | 23 checks                      | The **real** Open-Meteo vs the recordings    | Green; red means Open-Meteo changed                | Nightly (CI, alerts only)                        |
| `record`    | 21 cases                       | The **real** Open-Meteo                      | Writes new recordings                              | By hand, when re-recording                       |

## Gates and alerts

```mermaid
flowchart LR
    PR["A pull request<br/>or a push to main"] --> CI["ci.yml"]
    CI --> J1["checks<br/>lint · types · steps exist<br/>unit + fidelity"]
    CI --> J2["tests-of-tests<br/>reference green<br/>11/11 bugs caught"]
    CI --> J3["spec<br/>run vs the API (may be red)<br/>then the spec-status gate"]
    J1 & J2 & J3 --> MERGE{"All green?<br/>merge allowed"}
    NIGHT["Every night<br/>04:23 UTC"] --> DR["upstream-drift.yml<br/>real Open-Meteo vs recordings"]
    DR -->|"fails"| ISSUE["Opens or comments on<br/>one GitHub issue"]
    DR -.->|"never blocks"| MERGE
```

**Deterministic checks gate; checks that depend on a third party only alert.** If the nightly
drift check could block merges, an Open-Meteo outage would stop the whole team from working.

## How it was built, in order

Spec first: each phase builds on the one before.

```mermaid
flowchart LR
    P0["Phase 0<br/>Contract (OpenAPI 3.1)<br/>21 decisions with live evidence<br/>Tooling and lint"]
    P1["Phase 1<br/>44 Gherkin scenarios<br/>Traceability tags AC1–AC5<br/>Spec frozen"]
    P2["Phase 2<br/>Open-Meteo simulator<br/>Recordings and fidelity tests<br/>Drift checks"]
    P3["Phase 3<br/>55 step definitions<br/>Meaningful red state<br/>Reference API and planted bugs"]
    P4["Phase 4<br/>CI workflows<br/>Spec-status gate<br/>Drift alerts"]
    P0 --> P1 --> P2 --> P3 --> P4
    classDef p0 fill:#dbe7ff,stroke:#0a5cff,color:#111111
    classDef p1 fill:#d6f0e0,stroke:#00a05a,color:#111111
    classDef p2 fill:#fff0c2,stroke:#c98a00,color:#111111
    classDef p3 fill:#fde0de,stroke:#e6261f,color:#111111
    classDef p4 fill:#e9e2ff,stroke:#7a4dff,color:#111111
    class P0 p0
    class P1 p1
    class P2 p2
    class P3 p3
    class P4 p4
```

The order matters. **The contract and decisions came first** because the scenarios cannot say
"returns 300" until someone has decided it returns 300. **The scenarios were frozen before any
step code**, so the code had to serve the specification, not the other way round.

**Next:** [Level 2, one scenario end to end](2-one-scenario-end-to-end.md).
