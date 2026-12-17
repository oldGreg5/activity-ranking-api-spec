# Level 0: the story in one minute

## The problem

A team will build an **Activity Ranking API**. You give it a city or town; it tells you, for each
of the next 7 days, how good the day is for **skiing, surfing, outdoor sightseeing and indoor
sightseeing**, and why. It gets the weather from a free public service, **Open-Meteo**.

The API **does not exist yet**. This repository was written **first**, before any API code.

## What the repository is

A **specification you can run**. It says, in plain English (**Gherkin**), what the API must do:

```gherkin
Scenario: Heavy fresh snow at freezing temperatures is good for skiing
  Given "Chamonix" is an inland town
  And the forecast for today is:
    | fresh snow  | 30 cm  |
    | temperature | -4 °C  |
    | snow cover  | 120 cm |
  When I request the activity rankings for "Chamonix"
  Then skiing is at least good today
  And skiing is explained by HEAVY_SNOWFALL today
```

Behind each English line there is TypeScript code that actually does it: sets up the weather,
calls the API, checks the answer.

## Why it fails, and why that is good

Today the suite fails: there is no API to call. A plain failure ("connection refused") would
tell a developer nothing. So every failure is written as a requirement:

> Expected SKIING today (given: fresh snow 30 cm, temperature -4 °C, snow cover 120 cm) to be at
> least good, but no response was received (connect ECONNREFUSED 127.0.0.1:3000)

A developer can read the failing report as a to-do list. As they build the API, the red turns
green, one scenario at a time. That is the **meaningful red state**.

## Two analogies

**A driving test written before the car is built.** The examiner's checklist ("stops at a red
light", "signals before turning") exists before the car. A car that does not exist fails every
item, and each failure names what the car must do. The checklist is the specification.

**A flight simulator for the weather.** You cannot make it snow in Chamonix on demand. So the
suite runs a **simulator** that pretends to be Open-Meteo and answers with exactly the weather a
scenario describes. To trust a flight simulator you compare it with real flights: this simulator
is compared with real, recorded Open-Meteo answers on every change, and with the live service
every night.

## How we know the tests themselves are right

A failing test proves nothing on its own: a broken test fails too. So the suite is checked from
both sides:

```mermaid
flowchart LR
    S["The scenarios<br/>(the specification)"]
    N["No API<br/>(today)"] -->|"all 66 fail, each<br/>for the right reason"| S
    R["A small, correct<br/>reference API<br/>(test-only)"] -->|"all 66 pass"| S
    M["The reference API<br/>with a planted bug<br/>(11 different bugs)"] -->|"each bug makes at least<br/>one scenario fail"| S
```

- Against **no API**: everything is red, and a gate checks it is red for the right reason.
- Against a **correct reference implementation** (written only to test the tests): everything is
  green, so the scenarios can be satisfied.
- Against that implementation with **11 realistic bugs planted** one at a time (wrong time zone,
  6 days instead of 7, thunderstorms ignored, …): each bug is caught.

## What you will find inside

| Thing             | Where                    | One line                                                                                                                              |
| ----------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| The contract      | `contract/openapi.yaml`  | The exact shape of every request and response                                                                                         |
| The decisions     | `docs/decisions.md`      | 21 questions the ticket left open, each answered with evidence                                                                        |
| The scenarios     | `features/*.feature`     | 44 scenarios in plain English, traced to the [acceptance criteria](../acceptance-criteria.md)                                         |
| The steps         | `src/steps/`             | The code behind each English line                                                                                                     |
| The simulator     | `src/simulator/`         | A fake Open-Meteo that behaves like the real one                                                                                      |
| The recordings    | `recordings/open-meteo/` | Real Open-Meteo answers. The simulator must match them (fidelity, every PR); real Open-Meteo is re-checked against them daily (drift) |
| The reference API | `src/reference-api/`     | Test-only: proves the tests can pass, and catch bugs                                                                                  |
| CI                | `.github/workflows/`     | What runs on every change, and what runs every night                                                                                  |

**Next:** [Level 1, the big picture](1-the-big-picture.md).
