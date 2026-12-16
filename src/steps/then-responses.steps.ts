import { expect } from '@playwright/test';
import { createBdd, type DataTable } from 'playwright-bdd';
import {
  bodyWithStatus,
  searchResultsOf,
  softly,
  whatHappened,
  type Location,
} from '../assertions/outcome';
import { createResponseValidator } from '../contract/validator';
import { test, UPSTREAM_TIMEOUT_MS } from '../fixtures';
import type { World } from '../world';
import './parameters';

/**
 * THEN steps about responses as a whole: search results, errors, the contract, timing.
 * Every assertion is soft and says what was expected, then what happened.
 */

const { Then } = createBdd(test);
const validateResponse = createResponseValidator();

const project = (location: Location) => ({
  name: location.name,
  country: location.country,
  region: location.region ?? '',
});

// ---- search ------------------------------------------------------------------------------------

Then('the matches are:', ({ world }, table: DataTable) => {
  const expected = table.hashes();
  const results = searchResultsOf(world);
  if (!results.ok) {
    softly(false, `Expected the matches ${JSON.stringify(expected)}, but ${results.why}`);
    return;
  }
  expect
    .soft(results.value.map(project), 'Expected exactly these matches, in this order')
    .toEqual(expected);
});

Then('the matches include {string}', ({ world }, name: string) => {
  const results = searchResultsOf(world);
  softly(
    results.ok && results.value.some((location) => location.name === name),
    `Expected the matches to include "${name}", but ${
      results.ok ? `got ${JSON.stringify(results.value.map((l) => l.name))}` : results.why
    }`,
  );
});

Then('there are no matches', ({ world }) => {
  const results = searchResultsOf(world);
  softly(
    results.ok && results.value.length === 0,
    `Expected a 200 with no matches, but ${
      results.ok ? `got ${results.value.length} match(es)` : results.why
    }`,
  );
});

Then('there are {int} matches', ({ world }, count: number) => {
  const results = searchResultsOf(world);
  softly(
    results.ok && results.value.length === count,
    `Expected ${count} matches, but ${results.ok ? `got ${results.value.length}` : results.why}`,
  );
});

Then('every match shows its country, region, coordinates and time zone', ({ world }) => {
  const results = searchResultsOf(world);
  if (!results.ok || results.value.length === 0) {
    softly(
      false,
      `Expected matches with full details, but ${results.ok ? 'got none' : results.why}`,
    );
    return;
  }
  for (const location of results.value) {
    softly(
      Boolean(location.country && location.region && location.timezone) &&
        Number.isFinite(location.latitude) &&
        Number.isFinite(location.longitude),
      `Expected ${location.name} to show country, region, coordinates and time zone, but got ` +
        JSON.stringify(location),
    );
  }
});

Then('no two matches have the same display name', ({ world }) => {
  const results = searchResultsOf(world);
  const names = results.ok ? results.value.map((location) => location.displayName) : [];
  softly(
    results.ok && names.length > 1 && new Set(names).size === names.length,
    `Expected distinct display names, but ${results.ok ? `got ${JSON.stringify(names)}` : results.why}`,
  );
});

Then('the search is accepted', ({ world }) => {
  const results = searchResultsOf(world);
  softly(
    results.ok,
    `Expected the search to be accepted (HTTP 200), but ${results.ok ? '' : results.why}`,
  );
});

// ---- rankings by name --------------------------------------------------------------------------

Then(
  'I get the {int}-day activity rankings for {string}',
  ({ world }, days: number, name: string) => {
    const body = bodyWithStatus(world, 200);
    const rankings = body.ok
      ? (body.value as { location?: { id?: number; name?: string }; days?: unknown[] })
      : undefined;
    const expectedId = world.placeNamed(name).record.id;
    softly(
      rankings?.location?.id === expectedId && rankings.days?.length === days,
      `Expected ${days}-day rankings for ${name} (id ${expectedId}), but ${
        body.ok
          ? `got ${String(rankings?.days?.length)} days for ${String(rankings?.location?.name)} (id ${String(rankings?.location?.id)})`
          : body.why
      }`,
    );
  },
);

Then('I am asked to choose between:', ({ world }, table: DataTable) => {
  const expected = table.hashes();
  const body = bodyWithStatus(world, 300);
  if (!body.ok) {
    softly(
      false,
      `Expected 300 Multiple Choices with ${expected.length} candidates, but ${body.why}`,
    );
    return;
  }
  const candidates = (body.value as { candidates?: { location: Location }[] }).candidates ?? [];
  expect
    .soft(
      candidates.map((candidate) => project(candidate.location)),
      'Expected exactly these candidates, in this order',
    )
    .toEqual(expected);
});

Then('each choice links to its own activity rankings', ({ world }) => {
  const body = bodyWithStatus(world, 300);
  const candidates = body.ok
    ? ((body.value as { candidates?: { location: Location; rankingsUrl: string }[] }).candidates ??
      [])
    : [];
  softly(
    body.ok && candidates.length > 0,
    `Expected candidates with links, but ${body.ok ? 'got none' : body.why}`,
  );
  for (const { location, rankingsUrl } of candidates) {
    softly(
      rankingsUrl.endsWith(`/v1/locations/${location.id}/activity-rankings`),
      `Expected ${location.displayName} to link to /v1/locations/${location.id}/activity-rankings, but it links to ${rankingsUrl}`,
    );
  }
});

// ---- errors ------------------------------------------------------------------------------------

function expectProblem(world: World, status: number, code: string, intent: string): unknown {
  const outcome = world.outcome;
  const body = bodyWithStatus(world, status);
  const problem = body.ok ? (body.value as { code?: unknown; status?: unknown }) : undefined;
  const type = outcome?.kind === 'response' ? (outcome.headers['content-type'] ?? '') : '';
  softly(
    problem?.code === code &&
      problem.status === status &&
      type.startsWith('application/problem+json'),
    `Expected ${intent}: HTTP ${status}, application/problem+json, code ${code}, but ${whatHappened(world)}`,
  );
  return problem;
}

Then(
  'the response is a {int} problem with code {code}',
  ({ world }, status: number, code: string) => {
    expectProblem(world, status, code, 'a problem response');
  },
);

Then(
  'the request is rejected as invalid, naming the {string} parameter',
  ({ world }, parameter: string) => {
    const problem = expectProblem(
      world,
      400,
      'INVALID_PARAMETER',
      `"${parameter}" to be rejected`,
    ) as { invalidParams?: { name: string }[] } | undefined;
    if (problem) {
      softly(
        (problem.invalidParams ?? []).some((invalid) => invalid.name === parameter),
        `Expected invalidParams to name "${parameter}", but got ${JSON.stringify(problem.invalidParams)}`,
      );
    }
  },
);

Then('the response says when to retry', ({ world }) => {
  const outcome = world.outcome;
  const retryAfter = outcome?.kind === 'response' ? outcome.headers['retry-after'] : undefined;
  softly(
    retryAfter !== undefined && /^[1-9]\d*$/.test(retryAfter),
    `Expected a Retry-After header in whole seconds, but ${
      outcome?.kind === 'response'
        ? `got ${String(retryAfter)} with ${whatHappened(world)}`
        : whatHappened(world)
    }`,
  );
});

Then(
  'the response arrived within the configured upstream timeout plus {int} second',
  ({ world }, seconds: number) => {
    const outcome = world.outcome;
    const limit = UPSTREAM_TIMEOUT_MS + seconds * 1000;
    softly(
      outcome?.kind === 'response' && outcome.durationMs <= limit,
      `Expected an answer within ${limit} ms (UPSTREAM_TIMEOUT_MS ${UPSTREAM_TIMEOUT_MS} + ${seconds} s), but ${
        outcome?.kind === 'response'
          ? `it took ${Math.round(outcome.durationMs)} ms`
          : whatHappened(world)
      }`,
    );
  },
);

Then('the response matches the API contract', ({ world }) => {
  const outcome = world.outcome;
  if (outcome?.kind !== 'response') {
    softly(false, `Expected a response that matches the API contract, but ${whatHappened(world)}`);
    return;
  }
  const result = validateResponse({
    method: outcome.request.method,
    path: outcome.request.path,
    status: outcome.status,
    contentType: outcome.headers['content-type'],
    body: outcome.body,
  });
  softly(
    result.valid,
    `Expected the response to match contract/openapi.yaml, but:\n  ${result.errors.slice(0, 10).join('\n  ')}`,
  );
});

// ---- attribution -------------------------------------------------------------------------------

Then(
  /^the (weather|place) data is credited to (Open-Meteo|GeoNames)$/,
  ({ world }, data: string, source: string) => {
    const body = bodyWithStatus(world, 200);
    const attributions = body.ok
      ? ((body.value as { attributions?: { text: string; url: string }[] }).attributions ?? [])
      : [];
    const domain = source === 'Open-Meteo' ? 'open-meteo.com' : 'geonames.org';
    softly(
      attributions.some((attribution) => attribution.url.includes(domain)),
      `Expected the ${data} data to be credited to ${source} (a link to ${domain}), but ${
        body.ok ? `the attributions are ${JSON.stringify(attributions)}` : body.why
      }`,
    );
  },
);
