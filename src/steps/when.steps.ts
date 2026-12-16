import { createBdd } from 'playwright-bdd';
import type { Outcome } from '../client/api-client';
import { test } from '../fixtures';
import type { World } from '../world';
import './parameters';

/**
 * WHEN steps call the API under test and RECORD what happened: a response, or a transport error
 * such as ECONNREFUSED. They never assert and never throw. A missing API is not a failure of the
 * When step; it is the outcome the Then steps judge.
 */

const { When } = createBdd(test);

async function record(world: World, call: () => Promise<Outcome>): Promise<void> {
  world.sentAt = new Date();
  world.outcome = await call();
  world.answeredAt = new Date();
}

When('I search for {string}', async ({ api, world }, text: string) => {
  world.sentText = text;
  await record(world, () => api.searchLocations({ query: text }));
});

When(
  'I search for {string} with a limit of {int}',
  async ({ api, world }, text: string, limit: number) => {
    world.sentText = text;
    await record(world, () => api.searchLocations({ query: text, limit }));
  },
);

/** The described invalid (and boundary) queries, spelled out exactly once, here. */
function describedQuery(description: string): string | undefined {
  if (description === 'no query') return undefined;
  if (description === 'a query of only spaces') return '     ';
  if (description === 'a query containing a control character') return 'Lon\u0007don'; // BEL, U+0007
  const length = /^a (\d+)-character query$/.exec(description)?.[1];
  if (length) return 'L'.padEnd(Number(length), 'o');
  throw new Error(`Unknown query description "${description}"`);
}

When(
  /^I search with (no query|a query of only spaces|a query containing a control character|a \d+-character query)$/,
  async ({ api, world }, description: string) => {
    const text = describedQuery(description);
    world.sentText = text;
    await record(world, () => api.searchLocations({ query: text }));
  },
);

When('I request the activity rankings for {string}', async ({ api, world }, name: string) => {
  const id = world.placeNamed(name).record.id;
  await record(world, () => api.rankingsById(id));
});

When(
  'I request the activity rankings for the place with id {int}',
  async ({ api, world }, id: number) => {
    await record(world, () => api.rankingsById(id));
  },
);

When('I request activity rankings by the name {string}', async ({ api, world }, name: string) => {
  world.sentText = name;
  await record(world, () => api.rankingsByCity(name));
});
