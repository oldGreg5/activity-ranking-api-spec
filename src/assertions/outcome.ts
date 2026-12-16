import { expect } from '@playwright/test';
import { describeOutcome } from '../client/api-client';
import type { components } from '../contract/api-types.generated';
import type { World } from '../world';

/**
 * Helpers for Then steps. Two rules make the red state meaningful:
 *   1. Then steps use `expect.soft`, so every Then step in a scenario runs and reports, not only
 *      the first one that fails.
 *   2. Every message says what was EXPECTED, in business terms, then what actually happened:
 *      "Expected SKIING today to be at least good, but no response was received (…)".
 */

export type Schemas = components['schemas'];
export type Rankings = Schemas['ActivityRankingsResponse'];
export type ActivityRanking = Schemas['ActivityRanking'];
export type Activity = Schemas['Activity'];
export type Suitability = Schemas['Suitability'];
export type Location = Schemas['Location'];

/** Either the value a Then step needs, or why it is not there. */
export type Got<T> = { ok: true; value: T } | { ok: false; why: string };

export function softly(ok: boolean, message: string): void {
  expect.soft(ok, message).toBe(true);
}

/** "the API answered HTTP 502 (application/problem+json, code UPSTREAM_ERROR)" and the like. */
export function whatHappened(world: World): string {
  const outcome = world.outcome;
  if (outcome?.kind === 'response') {
    const code = (outcome.body as { code?: unknown } | undefined)?.code;
    const type = outcome.headers['content-type'];
    const details = [type, typeof code === 'string' ? `code ${code}` : undefined].filter(Boolean);
    return `the API answered HTTP ${outcome.status}${details.length ? ` (${details.join(', ')})` : ''}`;
  }
  return describeOutcome(outcome);
}

/** The body of a response with this status, or why there is none. */
export function bodyWithStatus(world: World, status: number): Got<unknown> {
  const outcome = world.outcome;
  if (outcome?.kind !== 'response' || outcome.status !== status) {
    return { ok: false, why: whatHappened(world) };
  }
  if (outcome.body === undefined) {
    return { ok: false, why: `the HTTP ${status} body was not JSON: ${outcome.text.slice(0, 80)}` };
  }
  return { ok: true, value: outcome.body };
}

export function rankingsOf(world: World): Got<Rankings> {
  const body = bodyWithStatus(world, 200);
  if (!body.ok) return body;
  const days = (body.value as { days?: unknown }).days;
  if (!Array.isArray(days)) return { ok: false, why: 'the 200 response has no "days" list' };
  return { ok: true, value: body.value as Rankings };
}

export function searchResultsOf(world: World): Got<Location[]> {
  const body = bodyWithStatus(world, 200);
  if (!body.ok) return body;
  const results = (body.value as { results?: unknown }).results;
  if (!Array.isArray(results)) return { ok: false, why: 'the 200 response has no "results" list' };
  return { ok: true, value: results as Location[] };
}

/** The ranking of one activity on day n (1 = today), or why there is none. */
export function rankingOn(
  rankings: Rankings,
  activity: Activity,
  day: number,
): Got<ActivityRanking> {
  const dayRankings = rankings.days[day - 1];
  if (!dayRankings) return { ok: false, why: `the response has no day ${day}` };
  const ranking = dayRankings.rankings.find((candidate) => candidate.activity === activity);
  if (!ranking)
    return { ok: false, why: `day ${day} (${dayRankings.date}) has no ${activity} ranking` };
  return { ok: true, value: ranking };
}

export const ACTIVITY_ORDER: readonly Activity[] = [
  'SKIING',
  'SURFING',
  'OUTDOOR_SIGHTSEEING',
  'INDOOR_SIGHTSEEING',
];

/** Best first. `unknown` is not on this scale (degraded mode). */
export const BANDS: readonly Suitability[] = ['excellent', 'good', 'fair', 'poor', 'unsuitable'];

export function dayLabel(day: number): string {
  return day === 1 ? 'today' : `on day ${day}`;
}
