import { expect, test } from '@playwright/test';
import { placeById } from '../../src/builders/places';
import { handleDaily, type DailyWorld } from '../../src/simulator/forecast';
import { handleGet, handleSearch, matchesPrefix } from '../../src/simulator/geocoding';
import { localDate, timezoneAbbreviation, utcOffsetSeconds } from '../../src/simulator/time';
import type { HandlerResult, SimPlace } from '../../src/simulator/types';
import { resolveDay } from '../../src/simulator/weather';

/**
 * The simulator's rules as pure functions: no HTTP, no clock (time is passed in), so every case
 * is exact and instant. Each rule here was observed on the real Open-Meteo first.
 */

const CHAMONIX = placeById(3027301);
const NEWQUAY = placeById(2641589);
const NEWQUAY_AIRPORT = placeById(6296578);
const APIA = placeById(4035413);

const params = (query: Record<string, string>) => new URLSearchParams(query);
const worldOf = (...places: SimPlace[]): DailyWorld => ({
  placeNear: (latitude, longitude) =>
    places.find(
      (place) =>
        Math.abs(place.record.latitude - latitude) <= 0.01 &&
        Math.abs(place.record.longitude - longitude) <= 0.01,
    ),
  weatherOn: () => resolveDay({}),
});
const at = (place: SimPlace) => ({
  latitude: String(place.record.latitude),
  longitude: String(place.record.longitude),
});
function answerOf(result: HandlerResult): { status: number; json: Record<string, unknown> } {
  if (result.kind !== 'answer') throw new Error(`Expected an answer, got gap: ${result.reason}`);
  return { status: result.status, json: result.json as Record<string, unknown> };
}

test.describe('place name matching (prefix of the whole name)', () => {
  const cases: [name: string, query: string, matches: boolean][] = [
    ['London', 'Lond', true],
    ['London', '  LONDON  ', true],
    ['London', 'ondon', false], // not a substring search
    ['São Paulo', 'sao paulo', true], // accents ignored
    ['Lodz', 'Łódź', true], // ł counts as l, both ways
    ['Łódź', 'Lodz', true],
    ['L’Aquila', "L'Aquila", true], // both apostrophes
    ["Val d'Isère", "Val-d'Isère", true], // hyphen and space alike
    ["Val d'Isère", 'Val d Isere', false], // the apostrophe still matters
    ['100 Mile House', 'Mile House', false], // not word-prefix
  ];
  for (const [name, query, matches] of cases) {
    test(`"${query}" ${matches ? 'matches' : 'does not match'} "${name}"`, () => {
      expect(matchesPrefix(name, query)).toBe(matches);
    });
  }
});

test.describe('geocoding search', () => {
  test('keeps the programmed (relevance) order and applies count', () => {
    const { json } = answerOf(
      handleSearch(params({ name: 'Newquay', count: '1' }), [NEWQUAY, NEWQUAY_AIRPORT]),
    );
    expect((json.results as { id: number }[]).map((result) => result.id)).toEqual([2641589]);
  });

  test('no match has no results key at all', () => {
    const { status, json } = answerOf(handleSearch(params({ name: 'Lodnon' }), [NEWQUAY]));
    expect(status).toBe(200);
    expect(json).not.toHaveProperty('results');
  });

  test('a 1-character name (after trimming) finds nothing', () => {
    expect(answerOf(handleSearch(params({ name: '  N  ' }), [NEWQUAY])).json).not.toHaveProperty(
      'results',
    );
  });

  test('an unknown id is a 400 with Open-Meteo’s text, not a 404', () => {
    expect(answerOf(handleGet(params({ id: '999999999' }), [NEWQUAY]))).toEqual({
      status: 400,
      json: { error: true, reason: 'Location ID not found.' },
    });
  });

  test('a language other than English is a gap, not a silent English answer', () => {
    expect(handleSearch(params({ name: 'London', language: 'fr' }), [NEWQUAY]).kind).toBe('gap');
  });
});

test.describe('time zones (fixed instants, so no dependence on when the test runs)', () => {
  test.describe('offsets and Open-Meteo abbreviations', () => {
    const cases: [zone: string, instant: string, offset: number, abbreviation: string][] = [
      ['Pacific/Apia', '2026-12-15T12:00:00Z', 46_800, 'GMT+13'],
      ['Pacific/Pago_Pago', '2026-12-15T12:00:00Z', -39_600, 'GMT-11'],
      ['Asia/Kolkata', '2026-12-15T12:00:00Z', 19_800, 'GMT+5:30'],
      ['Europe/London', '2026-12-15T12:00:00Z', 0, 'GMT'],
      ['Europe/Paris', '2026-07-15T12:00:00Z', 7_200, 'GMT+2'], // summer time
    ];
    for (const [zone, instant, offset, abbreviation] of cases) {
      test(`${zone} at ${instant}: ${abbreviation}`, () => {
        expect(utcOffsetSeconds(zone, new Date(instant))).toBe(offset);
        expect(timezoneAbbreviation(offset)).toBe(abbreviation);
      });
    }
  });

  test('Apia and Pago Pago are on different dates from UTC at complementary hours', () => {
    const morning = new Date('2026-12-15T05:00:00Z');
    const evening = new Date('2026-12-15T20:00:00Z');
    expect(localDate('Pacific/Pago_Pago', morning)).toBe('2026-12-14'); // behind UTC
    expect(localDate('Pacific/Apia', morning)).toBe('2026-12-15');
    expect(localDate('Pacific/Pago_Pago', evening)).toBe('2026-12-15');
    expect(localDate('Pacific/Apia', evening)).toBe('2026-12-16'); // ahead of UTC
  });
});

test.describe('daily forecast', () => {
  const now = new Date('2026-12-15T12:00:00Z'); // Apia is already on 16 Dec

  test('no timezone means GMT dates; auto means the place’s own dates', () => {
    const gmt = answerOf(
      handleDaily('forecast', params({ ...at(APIA), daily: 'weather_code' }), worldOf(APIA), {
        now,
      }),
    );
    const local = answerOf(
      handleDaily(
        'forecast',
        params({ ...at(APIA), daily: 'weather_code', timezone: 'auto' }),
        worldOf(APIA),
        { now },
      ),
    );
    expect(gmt.json.timezone).toBe('GMT');
    expect((gmt.json.daily as { time: string[] }).time[0]).toBe('2026-12-15');
    expect(local.json.timezone).toBe('Pacific/Apia');
    expect((local.json.daily as { time: string[] }).time[0]).toBe('2026-12-16');
  });

  test('forecast_days defaults to 7', () => {
    const { json } = answerOf(
      handleDaily(
        'forecast',
        params({ ...at(CHAMONIX), daily: 'weather_code' }),
        worldOf(CHAMONIX),
        { now },
      ),
    );
    expect((json.daily as { time: string[] }).time).toHaveLength(7);
  });

  const errors: [label: string, query: Record<string, string>, reason: string][] = [
    [
      'forecast_days 17',
      { daily: 'weather_code', forecast_days: '17' },
      'Forecast days is invalid. Allowed range 0 to 16. Given 17.',
    ],
    [
      'an unknown time zone',
      { daily: 'weather_code', timezone: 'Mars/Olympus' },
      'Invalid timezone',
    ],
  ];
  for (const [label, query, reason] of errors) {
    test(`${label} is a 400 with Open-Meteo’s text`, () => {
      expect(
        answerOf(
          handleDaily('forecast', params({ ...at(CHAMONIX), ...query }), worldOf(CHAMONIX), {
            now,
          }),
        ),
      ).toEqual({
        status: 400,
        json: { error: true, reason },
      });
    });
  }

  test('latitude out of range is a 400 with Open-Meteo’s text', () => {
    expect(
      answerOf(
        handleDaily('forecast', params({ latitude: '95', longitude: '0' }), worldOf(), { now }),
      ).json,
    ).toEqual({
      error: true,
      reason: 'Latitude must be in range of -90 to 90°. Given: 95.0.',
    });
  });

  const gaps: [label: string, query: Record<string, string>][] = [
    ['hourly data', { hourly: 'temperature_2m' }],
    ['an unmodelled variable', { daily: 'sunrise' }],
    ['Fahrenheit', { daily: 'weather_code', temperature_unit: 'fahrenheit' }],
  ];
  for (const [label, query] of gaps) {
    test(`${label} is a simulator gap, never a made-up answer`, () => {
      expect(
        handleDaily('forecast', params({ ...at(CHAMONIX), ...query }), worldOf(CHAMONIX), { now })
          .kind,
      ).toBe('gap');
    });
  }

  test('marine data inland is null on every day', () => {
    const { json } = answerOf(
      handleDaily(
        'marine',
        params({ ...at(CHAMONIX), daily: 'wave_height_max' }),
        worldOf(CHAMONIX),
        { now },
      ),
    );
    expect((json.daily as { wave_height_max: unknown[] }).wave_height_max).toEqual(
      Array(7).fill(null),
    );
  });

  test('a place nobody programmed is a gap, not invented weather', () => {
    expect(
      handleDaily('forecast', params({ ...at(CHAMONIX), daily: 'weather_code' }), worldOf(), {
        now,
      }).kind,
    ).toBe('gap');
  });
});
