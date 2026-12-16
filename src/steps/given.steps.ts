import { createBdd, type DataTable } from 'playwright-bdd';
import { parseForecastTable } from '../builders/forecast-table';
import { placeFromRow, placeNamed, syntheticTowns } from '../builders/places';
import { test } from '../fixtures';
import type { Fault } from '../simulator/open-meteo-simulator';
import type { Service, SimPlace } from '../simulator/types';
import './parameters';

/**
 * GIVEN steps set up the Open-Meteo simulator. They never touch the API under test, so they
 * never fail because the API is missing. One can fail only if the SPEC contradicts reality
 * ("coastal Chamonix") or the harness is broken: a red Given means "fix the test", never
 * "fix the API".
 */

const { Given } = createBdd(test);

function setUp(place: SimPlace, options: { coast?: 'inland' | 'coastal'; zone?: string } = {}) {
  const { name, timezone } = place.record;
  if (options.coast === 'inland' && place.coastal) throw new Error(`${name} is on the coast`);
  if (options.coast === 'coastal' && !place.coastal) throw new Error(`${name} is inland`);
  if (options.zone && timezone !== options.zone) {
    throw new Error(`${name} is in the ${timezone} time zone, not ${options.zone}`);
  }
  return place;
}

Given('{string} is a town', ({ simulator, world }, name: string) => {
  const place = setUp(placeNamed(name));
  simulator.addPlace(place);
  world.remember(place);
});

Given('{string} is an inland town', ({ simulator, world }, name: string) => {
  const place = setUp(placeNamed(name), { coast: 'inland' });
  simulator.addPlace(place);
  world.remember(place);
});

Given('{string} is a coastal town', ({ simulator, world }, name: string) => {
  const place = setUp(placeNamed(name), { coast: 'coastal' });
  simulator.addPlace(place);
  world.remember(place);
});

Given(
  '{string} is a coastal town in the {string} time zone',
  ({ simulator, world }, name: string, zone: string) => {
    const place = setUp(placeNamed(name), { coast: 'coastal', zone });
    simulator.addPlace(place);
    world.remember(place);
  },
);

Given(
  "Open-Meteo's place search knows these places, in this order:",
  ({ simulator, world }, table: DataTable) => {
    for (const row of table.hashes()) {
      const place = placeFromRow(row);
      simulator.addPlace(place);
      world.remember(place);
    }
  },
);

Given(
  "Open-Meteo's place search knows {int} towns whose names start with {string}",
  ({ simulator, world }, count: number, prefix: string) => {
    for (const place of syntheticTowns(prefix, count)) {
      simulator.addPlace(place);
      world.remember(place);
    }
  },
);

// `{}`: this step needs no fixtures (playwright-bdd requires the destructuring pattern).
// eslint-disable-next-line no-empty-pattern
Given('no place has the id {int}', ({}, id: number) => {
  void id;
  // Nothing to set up: the simulator starts every scenario empty, so no id exists. The step
  // makes that precondition visible to the reader.
});

Given('the forecast for {day} is:', ({ simulator, world }, days: number[], table: DataTable) => {
  const place = world.currentPlace();
  const facts = parseForecastTable(table.raw());
  const summary = table
    .raw()
    .map((row) => row.join(' '))
    .join(', ');
  const key = days.length > 1 ? 'every' : (days[0] ?? 1);
  simulator.setWeather(place.record.id, key, facts);
  world.stated.set(key, summary);
});

const SERVICES: Record<string, Service> = {
  forecast: 'forecast',
  'marine forecast': 'marine',
  'place search': 'geocoding',
};

Given(
  /^Open-Meteo's (forecast|marine forecast|place search) (responds with a server error|returns a malformed body|returns only \d+ days|does not respond in time|is rate-limiting requests)$/,
  ({ simulator }, serviceWords: string, failure: string) => {
    const service = SERVICES[serviceWords];
    if (!service) throw new Error(`Unknown Open-Meteo service "${serviceWords}"`);
    const fault: Fault = failure.startsWith('returns only')
      ? { kind: 'fewer-days', days: Number(/\d+/.exec(failure)?.[0]) }
      : failure === 'responds with a server error'
        ? { kind: 'server-error' }
        : failure === 'returns a malformed body'
          ? { kind: 'malformed-body' }
          : failure === 'does not respond in time'
            ? { kind: 'no-response' }
            : { kind: 'rate-limited' };
    simulator.setFault(service, fault);
  },
);

Given('the API is using the real Open-Meteo', () => {
  // A precondition of the @live project, stated so the scenario reads honestly. The tests cannot
  // check how the API is configured; the live run is opt-in for exactly that reason.
});
