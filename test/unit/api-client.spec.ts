import { expect, test } from '@playwright/test';
import { getLocal } from 'mockttp';
import { ActivityRankingApi, describeOutcome } from '../../src/client/api-client';

/**
 * The client must never throw: it records a response or a transport error. That is what lets a
 * When step "succeed" against an API that is not running, so the Then steps report the red state.
 */

test('nothing listening: a transport error is recorded, not thrown', async ({ playwright }) => {
  const server = getLocal();
  await server.start();
  const url = `http://127.0.0.1:${server.port}`;
  await server.stop(); // the port is now closed

  const context = await playwright.request.newContext({ baseURL: url });
  const outcome = await new ActivityRankingApi(context).rankingsByCity('Chamonix');
  await context.dispose();

  expect(outcome.kind).toBe('transport-error');
  expect(describeOutcome(outcome)).toMatch(/^no response was received \(.*ECONNREFUSED/);
});

test('a 300 is recorded as it is, never followed as a redirect', async ({ playwright }) => {
  const server = getLocal();
  await server.start();
  await server.forGet('/v1/activity-rankings').thenReply(300, JSON.stringify({ candidates: [] }), {
    'content-type': 'application/json',
    location: '/v1/somewhere-else',
  });
  const context = await playwright.request.newContext({
    baseURL: `http://127.0.0.1:${server.port}`,
  });
  const outcome = await new ActivityRankingApi(context).rankingsByCity('London');
  await context.dispose();
  await server.stop();

  expect(outcome.kind === 'response' && outcome.status).toBe(300);
  expect(outcome.kind === 'response' && outcome.body).toEqual({ candidates: [] });
});

test('an omitted parameter is not sent at all; text is sent exactly', async ({ playwright }) => {
  const server = getLocal();
  await server.start();
  const endpoint = await server.forGet('/v1/locations').thenReply(200, 'not json');
  const context = await playwright.request.newContext({
    baseURL: `http://127.0.0.1:${server.port}`,
  });
  const api = new ActivityRankingApi(context);

  const withoutQuery = await api.searchLocations({});
  await api.searchLocations({ query: 'L’Aquila <b>\u0007', limit: 3 });
  const seen = await endpoint.getSeenRequests();
  await context.dispose();
  await server.stop();

  expect(withoutQuery.kind === 'response' && withoutQuery.body).toBeUndefined(); // not JSON
  expect(withoutQuery.kind === 'response' && withoutQuery.text).toBe('not json');
  expect(new URL(seen[0]?.url ?? '').searchParams.has('query')).toBe(false);
  expect(new URL(seen[1]?.url ?? '').searchParams.get('query')).toBe('L’Aquila <b>\u0007');
  expect(new URL(seen[1]?.url ?? '').searchParams.get('limit')).toBe('3');
});
