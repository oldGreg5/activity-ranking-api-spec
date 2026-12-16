# Activity Ranking API: spec-first BDD suite

> **Status: in progress.** The contract and decisions are drafted; the scenarios and test harness
> are being written.

A spec-first test suite for an API that ranks skiing, surfing, outdoor sightseeing and indoor
sightseeing for the next 7 days at a city or town, using the Open-Meteo forecast.
The API does not exist yet: the suite defines it, and **fails meaningfully** until it is built.

- Contract: [`contract/openapi.yaml`](contract/openapi.yaml) (OpenAPI 3.1)
- Decisions and assumptions: [`docs/decisions.md`](docs/decisions.md)

## Quick start

Requires Node.js 22.19 or later. No browsers are needed.

```bash
npm ci
npm run check
```
