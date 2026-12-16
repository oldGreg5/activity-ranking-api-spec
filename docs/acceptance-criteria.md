# Acceptance criteria and where each one is tested

The feature ticket asks for an API that takes a city or town name and returns, for the next 7
days, a ranking of four activities (skiing, surfing, outdoor sightseeing, indoor sightseeing)
based on the weather. It lists five acceptance criteria. The ticket does not number them; this
repository numbers them **AC1–AC5 in the ticket's order**, and every scenario that tests one
carries its tag (`@AC1` … `@AC5`).

Where the ticket leaves a question open, the answer is a written decision in
[decisions.md](decisions.md) (Q1–Q21). The last column below lists the decisions tagged on each
criterion's scenarios, plus the ones that define its terms.

## The five criteria

| AC  | The ticket asks that the API…                                                                                                                  | How the contract meets it                                                                                                                                                      | Decisions                 |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------- |
| AC1 | accepts a city or town name as input                                                                                                           | `GET /v1/activity-rankings?city=`: one match → 200 with the rankings, several → 300 with the candidates to choose from, none → 404. Also `GET /v1/locations?query=` to search. | Q1, Q2, Q12, Q14, Q16     |
| AC2 | also accepts part of a name and returns a list of possible matches                                                                             | `GET /v1/locations?query=&limit=`: places whose name starts with the query, in Open-Meteo's relevance order, 5 by default, at most 10.                                         | Q1, Q12, Q17              |
| AC3 | gets its 7-day weather from Open-Meteo                                                                                                         | Not visible in the response: the tests read the simulator's journal of what the API asked Open-Meteo (forecast and marine) and check it covered the same 7 local days.         | Q6, Q7                    |
| AC4 | ranks every day for every activity by how suitable the weather is                                                                              | Each day has all four activities with `rank` 1–4, a `score` 0–100 and a `suitability` band. Tests assert bands, order and relationships, never exact scores.                   | Q3, Q4, Q8, Q10, Q13, Q19 |
| AC5 | includes, per day and per activity, the date, the activity name, a measure of suitability and the reasoning (such as "High snowfall expected") | `days[].date` (local), `rankings[].activity`, `suitability` and `score`, and `reasons[]` with a stable `code` and a human `message` with units.                                | Q4, Q5, Q6, Q7            |

## The scenarios behind each criterion

Counts are tests: a Scenario Outline runs once per row of its Examples table. They match the
per-AC table that CI writes to the job summary (`node scripts/spec-status.mjs` prints it
locally after a spec run).

### AC1: a city or town name (13 tests)

| Feature                     | Scenario                                                        | Tests |
| --------------------------- | --------------------------------------------------------------- | ----- |
| `location_search.feature`   | The full name of a town finds that town                         | 1     |
| `location_search.feature`   | Real place names are accepted as typed: `<typed>`               | 6     |
| `rankings_by_name.feature`  | A name that matches one place returns that place's rankings     | 1     |
| `rankings_by_name.feature`  | Places that are not towns do not make a name ambiguous          | 1     |
| `rankings_by_name.feature`  | A name that matches several places asks the traveller to choose | 1     |
| `rankings_by_name.feature`  | A name that matches no place is not found                       | 1     |
| `rankings_by_name.feature`  | An invalid name is rejected before Open-Meteo is called         | 1     |
| `upstream_failures.feature` | A place search failure becomes a 502 (also AC2)                 | 1     |

### AC2: a partial name returns the possible matches (7 tests)

| Feature                     | Scenario                                                                 | Tests |
| --------------------------- | ------------------------------------------------------------------------ | ----- |
| `location_search.feature`   | Part of a name finds every place that starts with it                     | 1     |
| `location_search.feature`   | Places with the same name can be told apart                              | 1     |
| `location_search.feature`   | Matches keep Open-Meteo's relevance order, which is not population order | 1     |
| `location_search.feature`   | A search returns 5 matches unless asked for more                         | 1     |
| `location_search.feature`   | A search returns up to 10 matches when asked                             | 1     |
| `location_search.feature`   | A badly misspelt name finds nothing                                      | 1     |
| `upstream_failures.feature` | A place search failure becomes a 502 (also AC1)                          | 1     |

### AC3: the 7-day weather comes from Open-Meteo (3 tests)

| Feature                     | Scenario                                                                 | Tests |
| --------------------------- | ------------------------------------------------------------------------ | ----- |
| `rankings_response.feature` | The forecast is fetched from Open-Meteo for the chosen place, for 7 days | 1     |
| `rankings_response.feature` | Surf conditions land on the same local day as the weather in `<town>`    | 2     |

### AC4: every day, every activity, ranked by the weather (19 tests)

| Feature                     | Scenario                                                           | Tests |
| --------------------------- | ------------------------------------------------------------------ | ----- |
| `ranking_rules.feature`     | Heavy fresh snow at freezing temperatures is good for skiing       | 1     |
| `ranking_rules.feature`     | Rain and a thaw are bad for skiing                                 | 1     |
| `ranking_rules.feature`     | More fresh snow never makes skiing worse                           | 3     |
| `ranking_rules.feature`     | Moderate waves with a long period are good for surfing             | 1     |
| `ranking_rules.feature`     | A flat sea is poor for surfing                                     | 1     |
| `ranking_rules.feature`     | Dangerously big waves make surfing unsuitable                      | 1     |
| `ranking_rules.feature`     | Surfing is unsuitable every day in a place with no sea             | 1     |
| `ranking_rules.feature`     | Clear skies and a pleasant temperature favour sightseeing outdoors | 1     |
| `ranking_rules.feature`     | Heavy rain favours sightseeing indoors                             | 1     |
| `ranking_rules.feature`     | More rain never makes sightseeing outdoors better                  | 3     |
| `ranking_rules.feature`     | A thunderstorm makes skiing unsuitable even with fresh snow        | 1     |
| `ranking_rules.feature`     | A `<weather>` makes surfing and sightseeing outdoors unsuitable    | 3     |
| `rankings_response.feature` | Ranks follow the scores, and ties keep a fixed order               | 1     |

### AC5: date, activity, suitability and reasoning (3 tests)

| Feature                     | Scenario                                                           | Tests |
| --------------------------- | ------------------------------------------------------------------ | ----- |
| `rankings_response.feature` | Every day ranks every activity, with the details a traveller needs | 1     |
| `rankings_response.feature` | The 7 days start today in `<town>`'s own time zone (`<time zone>`) | 2     |

## Beyond the five criteria

The ticket also says the API must be fit for a real front end. That is where 22 of the 66
stubbed tests come from: they test behaviour the criteria imply but do not state, and they are
traced to the decision that defines it instead of to an AC.

| Area                                                                     | Feature                     | Decisions                 | Tests |
| ------------------------------------------------------------------------ | --------------------------- | ------------------------- | ----- |
| Input rules: length, control characters, unusual but real input, `limit` | `location_search.feature`   | Q14, Q17                  | 12    |
| What counts as a place: no airports or parks; ski villages count         | `location_search.feature`   | Q16                       | 2     |
| Attribution to Open-Meteo and GeoNames                                   | `rankings_response.feature` | Q18                       | 1     |
| Open-Meteo failing: 502, 503 with Retry-After, 504, degraded surfing     | `upstream_failures.feature` | Q12, Q21                  | 6     |
| An unknown place id is not found (404)                                   | `rankings_response.feature` | Q1 (rankings by place id) | 1     |

The two `@live` tests in `live_smoke.feature` run on demand against the real Open-Meteo. They
check only what holds for any weather (the contract, 7 local days, four activities ranked) and
are not counted above.
