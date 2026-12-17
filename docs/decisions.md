# Decisions and assumptions

The ticket leaves the API contract and the Open-Meteo handling open, so these were decided
**before** writing the scenarios. Each entry gives the decision, why, the main alternative
rejected, and the evidence. Where a decision is really a product question, it says so: those
scenarios are tagged `@assumption @Q<n>` so they are easy to find, discuss and change.

Facts marked **(verified)** were checked against the live Open-Meteo APIs on 11–14 Dec 2026.

| #                                           | Topic             | Decision in one line                                               |
| ------------------------------------------- | ----------------- | ------------------------------------------------------------------ |
| [Q1](#q1-two-resources-search-and-rankings) | Endpoints         | Search and rankings are separate resources                         |
| [Q2](#q2-rankings-by-name-200--300--404)    | Rankings by name  | One match 200, several 300, none 404                               |
| [Q3](#q3-what-is-ranked)                    | What is ranked    | Every activity scored every day; activities ranked within each day |
| [Q4](#q4-suitability-measure)               | Suitability       | Score 0–100 plus a band                                            |
| [Q5](#q5-reasons)                           | Reasons           | `{code, message}`, at least one per ranking                        |
| [Q6](#q6-timezone-of-dates)                 | Dates             | Local to the location                                              |
| [Q7](#q7-which-seven-days)                  | Window            | Today (local) plus 6 days                                          |
| [Q8](#q8-surfing-inland)                    | Surfing inland    | Unsuitable, `NO_MARINE_DATA`                                       |
| [Q9](#q9-skiing-scope)                      | Skiing            | Weather only; known limitation                                     |
| [Q10](#q10-ties-and-order)                  | Ties              | Deterministic order                                                |
| [Q11](#q11-units)                           | Units             | Metric, inside messages                                            |
| [Q12](#q12-upstream-failures)               | Upstream failures | 502 / 504 / 503; marine-only failure degrades                      |
| [Q13](#q13-thunderstorm-safety-cap)         | Safety            | Thunderstorms cap outdoor activities                               |
| [Q14](#q14-input-validation)                | Input             | Trim, 2–100 chars, no control chars; everything else is data       |
| [Q15](#q15-caching)                         | Caching           | Allowed, but switchable off for tests                              |
| [Q16](#q16-what-counts-as-a-city-or-town)   | Places            | Populated places only                                              |
| [Q17](#q17-partial-matching-and-order)      | Partial names     | Name prefix, upstream order, limit 5 (max 10)                      |
| [Q18](#q18-licensing-and-attribution)       | Licensing         | Configurable upstream and key; attributions in responses           |
| [Q19](#q19-indoor-sightseeing-is-relative)  | Indoor            | Scored relative to outdoor conditions                              |
| [Q20](#q20-error-format)                    | Errors            | RFC 9457 Problem Details                                           |
| [Q21](#q21-rate-limits)                     | Rate limits       | Cache, debounce, 2-char minimum                                    |

---

### Q1. Two resources: search and rankings

- **Decision:** `GET /v1/locations?query=` for search (typeahead) and
  `GET /v1/locations/{id}/activity-rankings` for rankings. Plus `GET /v1/activity-rankings?city=`
  for AC1's "accepts a city name" (Q2).
- **Why:** typeahead fires on every keystroke and must not trigger weather fetches. One endpoint
  that returns either matches or rankings would give clients two unrelated 200 shapes.
  Lookup by id is implementable: Open-Meteo resolves ids via `/v1/get?id=` **(verified)**.
- **Rejected:** a single `GET /rankings?city=` that guesses the place. "London" has 10 matches
  **(verified)**; guessing silently gives a user in Ontario the weather for England.

### Q2. Rankings by name: 200 / 300 / 404

- **Decision:** the name is matched like search (Q16, Q17). Exactly one match → **200** with
  rankings. Several → **300 Multiple Choices** listing the candidates, each with a
  `rankingsUrl`. None → **404**.
- **Why:** RFC 9110 §15.4.1 defines 300 for exactly this: several representations, the client
  chooses. No preferred choice, so no `Location` header. 300 is not a redirect status in the
  Fetch standard, so browsers hand it to the caller instead of following it.
- **Rejected:** 409 Conflict (means a conflict with the resource's state, which this is not).
  Acceptable alternative if the team avoids 3xx: **422** with the candidates in the problem body.
- **Evidence:** Chamonix → 1 match; Newquay → 1 after filtering the airport; London → 10
  **(verified)**.

### Q3. What is ranked

- **Decision:** every (day, activity) pair gets a `score` and `suitability`. Each day lists all
  4 activities with `rank` 1–4.
- **Why:** the ticket's "rank each day for each activity" reads both ways ("which activity is best
  today?" and "which day is best for skiing?"). Per-day ranks answer the first; per-day scores let
  a client answer the second in one line.
- **Rejected:** a `bestDayByActivity` field: a requirement nobody asked for.

### Q4. Suitability measure

- **Decision:** `score` is an integer 0–100. `suitability` is its band: excellent 80–100,
  good 60–79, fair 40–59, poor 20–39, unsuitable 0–19 (plus `unknown`, Q12).
- **Why:** a number to sort by, a label to show. **The tests assert bands and relative order,
  never exact scores**, so the scoring formula stays the developers' choice.

### Q5. Reasons

- **Decision:** `reasons: [{code, message}]`, at least one per ranking. The code names the weather
  condition (`HEAVY_SNOWFALL`); the message explains its effect on this activity, with units
  ("High snowfall expected (30 cm)").
- **Why:** stable codes for tests, analytics and translation; messages for people. Tests assert
  codes, never English wording.
- **Client rule:** display `message`; tolerate unknown codes. New codes may be added in a minor
  version. _The code list is provisional until the scenarios are frozen._

### Q6. Timezone of dates

- **Decision:** dates are calendar dates in the **location's** timezone; the response includes
  `timezone`.
- **Why:** "Saturday" means Saturday where you are going. Open-Meteo's forecast **and** marine
  APIs both default to GMT when `timezone` is omitted **(verified)**: at 18:57 UTC on 13 Dec,
  Auckland's first day was 13 Dec in GMT but 14 Dec in local time. Both upstream calls must use
  the same local days, or surf data lands on the wrong day.

### Q7. Which seven days

- **Decision:** today in the location's timezone plus the next 6 days, consecutive, ascending.
- **Why:** matches Open-Meteo's default `forecast_days=7` **(verified)** and what users expect.

### Q8. Surfing inland

- **Decision:** surfing is always present; inland it is `unsuitable` with `NO_MARINE_DATA`.
- **Why:** a consistent 4 × 7 grid is simpler for the front end. Open-Meteo returns 200 with
  `null` marine values inland **(verified)**.
- **Note:** estuaries return small waves (Bristol 0.26–0.42 m **(verified)**), so "has marine
  data" is not "surf beach". The small-wave rule handles it.

### Q9. Skiing scope

- **Decision:** skiing is judged on weather only (snowfall, snow cover, temperature, wind, rain).
- **Known limitation:** no resort, lift or terrain data, and the weather is for the town's
  elevation, not the slopes. Out of the ticket's scope; stated openly.

### Q10. Ties and order

- **Decision:** rank by score, highest first. Ties keep the fixed order SKIING, SURFING,
  OUTDOOR_SIGHTSEEING, INDOOR_SIGHTSEEING. An `unknown` activity (Q12) ranks last.
- **Why:** the same input always gives the same output: stable UI, stable tests.

### Q11. Units

- **Decision:** metric. Values appear inside reason messages with their units. Snow depth is
  given in **cm** in our messages.
- **Why:** Open-Meteo reports snowfall in **cm** but snow depth in **m** **(verified)**: an easy
  bug. Clients never see that inconsistency.

### Q12. Upstream failures

- **Decision:**
  - Open-Meteo 5xx, or malformed or incomplete data (e.g. 5 days instead of 7) → **502**
  - no answer within `UPSTREAM_TIMEOUT_MS` → **504**
  - Open-Meteo 429 → **503** with `Retry-After`
  - **only the marine API** failing → **200 in degraded mode**: surfing has
    `suitability: "unknown"`, `score: null`, reason `MARINE_DATA_UNAVAILABLE`
- **Why:** never a misleading 200. But one upstream's outage should not hide three unrelated
  activities. The contract enforces "unknown ⇔ null score" in the schema.
- **Rejected:** failing the whole request when marine fails: simpler contract, worse product.
  _A product question:_ `@assumption @Q12`.

### Q13. Thunderstorm safety cap

- **Decision:** a thunderstorm (WMO weather codes **95, 96, 99**) makes skiing, surfing and outdoor
  sightseeing `unsuitable`, whatever else the weather does.
- **Why:** safety. _A business rule to confirm with the product owner:_ `@assumption @Q13`.

### Q14. Input validation

- **Decision:** trim whitespace; then 2–100 characters; reject control characters. **Everything
  else is data**: digits, apostrophes (both `'` and `’`), hyphens, any script.
- **Why:** real place names break character whitelists: `100 Mile House`, `L’Aquila` (the
  canonical name uses U+2019) **(verified)**. Injection-looking input simply finds nothing
  upstream **(verified)**. Safety comes from encoding, not from blocking characters.
- **Rejected:** a letters-and-spaces whitelist (rejects real towns and iPhone apostrophes).

### Q15. Caching

- **Decision:** the API may cache upstream data, but caching must be switchable off
  (`CACHE_TTL_SECONDS=0`) in test environments.
- **Why:** otherwise one scenario's weather leaks into the next.

### Q16. What counts as a city or town

- **Decision:** populated places only (GeoNames feature class P), excluding historical,
  abandoned and destroyed places.
- **Why:** Open-Meteo also returns airports, heliports and parks: "Newquay" returns
  "Newquay Cornwall Airport" **(verified)**. Ski villages are kept: Val Thorens is `PPLL`
  **(verified)**. _A product question:_ `@assumption @Q16`.
- **Country names:** GeoNames leaves `country` out for some territories: all three Pago Pago
  records carry only `country_code: "AS"` **(verified, found in Phase 3)**. `country` is required
  in our contract, so the API derives a missing name from `countryCode` (the English short name
  of the ISO 3166-1 code, e.g. `Intl.DisplayNames` → "American Samoa"). The Q16 scenario's
  "American Samoa" exercises this.

### Q17. Partial matching and order

- **Decision:** "partial" means a **prefix of the place name**, as upstream matches it: `Lond`
  matches London and Londrina. We promise only that: a place whose name starts with the query can
  be found. Upstream also returns some places whose name does not start with the query (probably
  through alternate names); we pass those through but never promise them, and we never promise
  that a misspelling finds, or misses, a place. Upstream relevance order is preserved. `limit`
  defaults to 5, maximum 10.
- **Why:** upstream behaviour **(verified 13 and 15 Dec)**:
  - it is a prefix of the **whole name**, not of any word: `Mile House` finds only "Mile House"
    (GB), not "100 Mile House"; `ondon` finds Ondon (MM), not London;
  - there is some undocumented extra matching: `ork` returns **Cork** first; `New Yo` returns
    New York, but also York and Florence;
  - badly misspelt names find nothing: `Lodnon`;
  - case and accents are ignored, and `ł` counts as `l`: `Łódź` finds the city first, whose
    English name is `Lodz` **(verified 17 Dec)**. The simulator matches the same way, and a
    recorded case (`geocoding-search-lodz`) holds it to the real answer.

  The order is **not** population: London, Ontario (422k) comes before Londrina (581k)
  **(verified)**, so we never promise "biggest first". Upstream returns 10 by default
  **(verified)**; 5 suits a dropdown.

- **Names are in English.** The contract has no `language` parameter, so the API asks Open-Meteo
  without one, which means English **(verified)**: the city of Łódź is returned as `Lodz`
  (region "Łódź Voivodeship"), while `language=pl` would return `Łódź`. Localised names would
  need a `language` parameter in the contract, passed through to Open-Meteo; the simulator
  answers any other language with 501, so adding one means modelling it in the simulator first.

### Q18. Licensing and attribution

- **Decision:** the Open-Meteo base URLs and an optional API key are configuration; the key is
  never logged or returned. Responses include `attributions` for Open-Meteo (weather) and
  GeoNames (locations).
- **Why:** Open-Meteo's free API is for **non-commercial** use only; commercial use needs the
  paid endpoint and a key. The data is **CC BY 4.0**, so attribution is mandatory, and the
  location data comes from GeoNames, also CC BY **(verified on open-meteo.com: terms, pricing,
  licence)**. _A legal and product question as much as an engineering one:_ `@assumption @Q18`.

### Q19. Indoor sightseeing is relative

- **Decision:** indoor sightseeing's suitability measures "how good a day to be indoors": it
  rises as outdoor conditions worsen.
- **Why:** an absolute measure (museums are always open) would put indoor first every day,
  which tells the user nothing. _A product question:_ `@assumption @Q19`.

### Q20. Error format

- **Decision:** RFC 9457 Problem Details (`application/problem+json`) with a stable `code`
  and, for validation errors, `invalidParams`. The 300 body is a candidate list, not an error.
- **Why:** use the standard rather than invent a shape; `code` lets clients branch without
  parsing text.

### Q21. Rate limits

- **Decision:** the API caches upstream responses; the front end debounces typeahead; queries
  need at least 2 characters.
- **Why:** Open-Meteo allows 600 requests a minute on the free tier **(verified, response
  headers)**. Keystroke-level traffic would use that up quickly.

---

## What the implementation must provide (testability requirements)

1. Configurable upstream base URLs: `GEOCODING_BASE_URL`, `FORECAST_BASE_URL`,
   `MARINE_BASE_URL`, and an optional `OPEN_METEO_API_KEY` (Q18).
2. Caching can be turned off: `CACHE_TTL_SECONDS=0` (Q15).
3. Configurable upstream timeout: `UPSTREAM_TIMEOUT_MS` (e.g. 2000 in tests), so the timeout
   scenario runs fast (Q12).
4. `GET /health` returns 200 when ready.
5. The tests find the API via `API_BASE_URL` (default `http://127.0.0.1:3000`).
6. For the `@stubbed` scenarios, the API runs with all three base URLs pointing at the Open-Meteo
   simulator: `GEOCODING_BASE_URL=FORECAST_BASE_URL=MARINE_BASE_URL=http://127.0.0.1:8089`
   (the port can be changed with `OPEN_METEO_SIMULATOR_PORT`, read by both sides). The base URL
   is the origin only: the API appends Open-Meteo's own paths (`/v1/search`, `/v1/forecast`, …).
