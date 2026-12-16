import { expect, test as base } from '@playwright/test';
import { placeById } from '../../src/builders/places';
import { OpenMeteoSimulator, RATE_LIMIT_REASON } from '../../src/simulator/open-meteo-simulator';
import { addDays, localDate } from '../../src/simulator/time';

/** The simulator over real HTTP: programming, faults, the request journal and gaps. */

const test = base.extend<object, { simulator: OpenMeteoSimulator }>({
  simulator: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const simulator = await OpenMeteoSimulator.start(); // a free port
      await use(simulator);
      await simulator.stop();
    },
    { scope: 'worker' },
  ],
});
test.beforeEach(({ simulator }) => simulator.reset());

const CHAMONIX = placeById(3027301);
const NEWQUAY = placeById(2641589);
const at = (id: number) => {
  const { latitude, longitude } = placeById(id).record;
  return { latitude, longitude };
};

interface DailyAnswer {
  timezone: string;
  daily: { time: string[] } & Record<string, (number | null)[]>;
}

test('the journal records which service was asked for what', async ({ simulator, request }) => {
  simulator.addPlace(CHAMONIX);
  await request.get(`${simulator.url}/v1/forecast`, {
    params: { ...at(3027301), daily: 'weather_code' },
  });
  expect(simulator.requestsTo('forecast')).toHaveLength(1);
  expect(simulator.requestsTo('forecast')[0]?.params).toMatchObject({
    daily: 'weather_code',
    latitude: '45.92375',
  });
  expect(simulator.requestsTo('marine')).toHaveLength(0);
});

test('a request the simulator does not model is a 501 and a recorded gap', async ({
  simulator,
  request,
}) => {
  const response = await request.get(`${simulator.url}/v1/air-quality`, {
    failOnStatusCode: false,
  });
  expect(response.status()).toBe(501);
  expect(simulator.gaps).toHaveLength(1);
  expect(simulator.gaps[0]?.reason).toContain('/v1/air-quality');
});

test('weather is programmed per local day, layered over every-day facts', async ({
  simulator,
  request,
}) => {
  simulator.addPlace(CHAMONIX);
  simulator.setWeather(3027301, 'every', { temperatureC: -4 });
  simulator.setWeather(3027301, 1, { freshSnowCm: 10 });
  const response = await request.get(`${simulator.url}/v1/forecast`, {
    params: { ...at(3027301), daily: 'snowfall_sum,temperature_2m_mean', timezone: 'auto' },
  });
  const { daily } = (await response.json()) as DailyAnswer;
  expect(daily.snowfall_sum?.slice(0, 2)).toEqual([10, 0]);
  expect(daily.temperature_2m_mean?.slice(0, 2)).toEqual([-4, -4]);
});

/**
 * The F11 trap. Waves programmed for day 3 belong to a calendar date in the PLACE's zone. A GMT
 * window may start a day earlier or later, so the waves must move with their date, not stay at
 * index 2. Apia and Pago Pago together make this bite at any hour of the day.
 */
for (const id of [4035413, 5881576]) {
  const place = placeById(id);
  test(`programmed waves stay on their local date in ${place.record.name}, whatever zone is asked`, async ({
    simulator,
    request,
  }) => {
    simulator.addPlace(place);
    simulator.setWeather(id, 3, { waveHeightM: 1.5 });
    const day3 = addDays(localDate(place.record.timezone), 2);
    for (const timezone of ['auto', undefined]) {
      const response = await request.get(`${simulator.url}/v1/marine`, {
        params: { ...at(id), daily: 'wave_height_max', ...(timezone ? { timezone } : {}) },
      });
      const { daily } = (await response.json()) as DailyAnswer;
      const index = daily.time.indexOf(day3);
      expect(
        daily.wave_height_max?.[index],
        `waves on ${day3} (timezone=${String(timezone)})`,
      ).toBe(1.5);
      expect(daily.wave_height_max?.filter((height) => height === 1.5)).toHaveLength(1);
    }
  });
}

test.describe('faults', () => {
  test('server error: 500', async ({ simulator, request }) => {
    simulator.addPlace(CHAMONIX);
    simulator.setFault('forecast', { kind: 'server-error' });
    const response = await request.get(`${simulator.url}/v1/forecast`, {
      params: at(3027301),
      failOnStatusCode: false,
    });
    expect(response.status()).toBe(500);
  });

  test('rate limited: 429 with Open-Meteo’s documented message', async ({ simulator, request }) => {
    simulator.setFault('forecast', { kind: 'rate-limited' });
    const response = await request.get(`${simulator.url}/v1/forecast`, {
      params: at(3027301),
      failOnStatusCode: false,
    });
    expect(response.status()).toBe(429);
    expect(await response.json()).toEqual({ error: true, reason: RATE_LIMIT_REASON });
  });

  test('malformed body: 200 that is not valid JSON', async ({ simulator, request }) => {
    simulator.addPlace(CHAMONIX);
    simulator.setFault('forecast', { kind: 'malformed-body' });
    const response = await request.get(`${simulator.url}/v1/forecast`, {
      params: { ...at(3027301), daily: 'weather_code' },
    });
    expect(response.status()).toBe(200);
    const text = await response.text();
    expect(() => JSON.parse(text) as unknown).toThrow();
  });

  test('fewer days: only 5 days, whatever was asked', async ({ simulator, request }) => {
    simulator.addPlace(CHAMONIX);
    simulator.setFault('forecast', { kind: 'fewer-days', days: 5 });
    const response = await request.get(`${simulator.url}/v1/forecast`, {
      params: { ...at(3027301), daily: 'weather_code' },
    });
    expect(((await response.json()) as DailyAnswer).daily.time).toHaveLength(5);
  });

  test('connection reset: the client sees a network error', async ({ simulator, request }) => {
    simulator.setFault('marine', { kind: 'connection-reset' });
    await expect(
      request.get(`${simulator.url}/v1/marine`, { params: at(2641589) }),
    ).rejects.toThrow();
  });

  test('no response: the client times out, and reset releases the held request', async ({
    simulator,
    request,
  }) => {
    simulator.setFault('forecast', { kind: 'no-response' });
    const started = Date.now();
    await expect(
      request.get(`${simulator.url}/v1/forecast`, { params: at(3027301), timeout: 500 }),
    ).rejects.toThrow(/Timeout/);
    expect(Date.now() - started).toBeLessThan(5_000);
    simulator.reset(); // must not leave the request hanging until the server stops
  });

  test('a fault on one service leaves the others working', async ({ simulator, request }) => {
    simulator.addPlace(NEWQUAY);
    simulator.setFault('marine', { kind: 'server-error' });
    const forecast = await request.get(`${simulator.url}/v1/forecast`, {
      params: { ...at(2641589), daily: 'weather_code' },
    });
    expect(forecast.status()).toBe(200);
  });
});

test.describe('programming mistakes fail at once', () => {
  test('the same place twice', ({ simulator }) => {
    simulator.addPlace(CHAMONIX);
    expect(() => simulator.addPlace(CHAMONIX)).toThrow(/already knows place 3027301/);
  });

  test('weather for a place that was never added', ({ simulator }) => {
    expect(() => simulator.setWeather(3027301, 1, { rainMm: 5 })).toThrow(
      /Program place 3027301 before its weather/,
    );
  });

  test('"fewer days" on the place search', ({ simulator }) => {
    expect(() => simulator.setFault('geocoding', { kind: 'fewer-days', days: 5 })).toThrow();
  });
});
