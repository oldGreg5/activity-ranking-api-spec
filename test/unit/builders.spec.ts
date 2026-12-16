import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { parseForecastTable } from '../../src/builders/forecast-table';
import { placeFromRow, placeNamed } from '../../src/builders/places';
import { FORECAST_DAILY } from '../../src/simulator/daily-variables';
import { resolveDay, UNREMARKABLE_DAY } from '../../src/simulator/weather';

/** Builders turn the Gherkin's words into simulator data. They must be strict and coherent. */

test.describe('weather tables', () => {
  test('a table becomes facts in the stated units', () => {
    expect(
      parseForecastTable([
        ['fresh snow', '30 cm'],
        ['temperature', '-4 °C'],
        ['weather', 'thunderstorm with slight hail (WMO 96)'],
      ]),
    ).toEqual({
      freshSnowCm: 30,
      temperatureC: -4,
      weather: { code: 96, label: 'thunderstorm with slight hail (WMO 96)' },
    });
  });

  const mistakes: [label: string, rows: string[][], message: RegExp][] = [
    ['a wrong unit', [['fresh snow', '30 mm']], /Expected a value in cm/],
    ['an unknown key', [['snowfall', '30 cm']], /Unknown weather "snowfall"/],
    [
      'a repeated key',
      [
        ['rain', '5 mm'],
        ['rain', '6 mm'],
      ],
      /stated twice/,
    ],
    ['an unknown weather name', [['weather', 'blizzardy']], /Unknown weather "blizzardy"/],
    ['a WMO code Open-Meteo never uses', [['weather', 'odd (WMO 42)']], /not a WMO weather code/],
  ];
  for (const [label, rows, message] of mistakes) {
    test(`${label} fails the Given step loudly`, () => {
      expect(() => parseForecastTable(rows)).toThrow(message);
    });
  }
});

test.describe('coherent days', () => {
  test('nothing stated is an unremarkable day', () => {
    expect(resolveDay({})).toEqual(UNREMARKABLE_DAY);
  });

  test('"heavy rain" brings rain with it', () => {
    expect(resolveDay({ weather: { code: 65, label: 'heavy rain' } })).toMatchObject({
      weatherCode: 65,
      rainMm: 20,
    });
  });

  test('20 mm of rain is not left as "overcast"', () => {
    expect(resolveDay({ rainMm: 20 }).weatherCode).toBe(65);
  });

  test('30 cm of fresh snow is heavy snowfall', () => {
    expect(resolveDay({ freshSnowCm: 30 }).weatherCode).toBe(75);
  });

  test('a stated amount wins over the typical one', () => {
    expect(resolveDay({ weather: { code: 65, label: 'heavy rain' }, rainMm: 50 }).rainMm).toBe(50);
  });

  test('a thunderstorm is wet, windy and dark', () => {
    expect(resolveDay({ weather: { code: 95, label: 'thunderstorm' } })).toMatchObject({
      weatherCode: 95,
      rainMm: 10,
      windKmh: 40,
      sunshineHours: 0,
    });
  });
});

test.describe('Open-Meteo units and relations (from the recordings)', () => {
  const day = resolveDay({ rainMm: 8.7, freshSnowCm: 0.11, snowCoverCm: 120 });
  const value = (name: string) => FORECAST_DAILY[name]?.value(day);

  test('precipitation = rain + snowfall × 10/7 (real Chamonix: 8.70 + 0.11 cm → 8.85)', () => {
    expect(value('precipitation_sum')).toBeCloseTo(8.86, 2);
  });

  test('snowfall is in cm but snow depth is in m', () => {
    expect(value('snowfall_sum')).toBe(0.11);
    expect(value('snow_depth_max')).toBe(1.2);
    expect(FORECAST_DAILY.snowfall_sum?.unit).toBe('cm');
    expect(FORECAST_DAILY.snow_depth_max?.unit).toBe('m');
  });
});

test.describe('places', () => {
  test('a row that matches the real record gives that record', () => {
    const place = placeFromRow({
      name: 'London',
      country: 'Canada',
      region: 'Ontario',
      kind: 'town',
      population: '422324',
    });
    expect(place.record.id).toBe(6058560);
  });

  test('a record with no country is matched by the name of its country code', () => {
    // Real GeoNames data: Pago Pago has country_code "AS" and no `country` field.
    const place = placeFromRow({ name: 'Pago Pago', country: 'American Samoa', kind: 'capital' });
    expect(place.record.country).toBeUndefined();
    expect(place.record.id).toBe(5881576);
  });

  const contradictions: [label: string, row: Record<string, string>, message: RegExp][] = [
    [
      'the wrong kind',
      { name: 'Newquay Cornwall Airport', country: 'United Kingdom', kind: 'town' },
      /AIRP in GeoNames, which is not a town/,
    ],
    [
      'the wrong population',
      { name: 'Londrina', country: 'Brazil', population: '1' },
      /has population 581382, not 1/,
    ],
    ['an unknown place', { name: 'Atlantis', country: 'Greece' }, /No catalogue place "Atlantis"/],
    [
      'an unknown column',
      { name: 'London', country: 'Canada', mayor: 'x' },
      /Unknown place column\(s\): mayor/,
    ],
  ];
  for (const [label, row, message] of contradictions) {
    test(`a row with ${label} fails the Given step`, () => {
      expect(() => placeFromRow(row)).toThrow(message);
    });
  }

  /**
   * Catches spec/data mismatches now, before any step exists: every place the frozen features
   * name must be in the catalogue, with the coast and time zone the scenario says, and every
   * row of a "place search knows these places" table must agree with the real record.
   */
  test('every place the feature files name exists, with the stated coast and time zone', () => {
    const featuresDir = join(__dirname, '..', '..', 'features');
    const problems: string[] = [];
    for (const file of readdirSync(featuresDir).filter((name) => name.endsWith('.feature'))) {
      for (const scenario of readFileSync(join(featuresDir, file), 'utf-8').split(
        /\n\s*(?=@|Scenario)/,
      )) {
        for (const [, name = '', kind = '', zone] of scenario.matchAll(
          /"([^"]+)" is (a|an inland|a coastal) town(?: in the "([^"]+)" time zone)?/g,
        )) {
          for (const row of expand(scenario, { name, zone })) {
            try {
              const place = placeNamed(row.name);
              if (kind === 'an inland' && place.coastal)
                problems.push(`${file}: ${row.name} is coastal`);
              if (kind === 'a coastal' && !place.coastal)
                problems.push(`${file}: ${row.name} is inland`);
              if (row.zone && place.record.timezone !== row.zone) {
                problems.push(
                  `${file}: ${row.name} is in ${place.record.timezone}, not ${row.zone}`,
                );
              }
            } catch (error) {
              problems.push(`${file}: ${(error as Error).message}`);
            }
          }
        }
        for (const row of placeTables(scenario)) {
          try {
            placeFromRow(row);
          } catch (error) {
            problems.push(`${file}: ${(error as Error).message}`);
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });
});

/** The rows of every "place search knows these places" table in a scenario, by column name. */
function placeTables(scenario: string): Record<string, string>[] {
  const rows: Record<string, string>[] = [];
  for (const [table = ''] of scenario.matchAll(
    /knows these places, in this order:\n((?:\s*\|.*\|\s*\n?)+)/g,
  )) {
    const [header = [], ...body] = table
      .split('\n')
      .slice(1)
      .filter((line) => line.trim().startsWith('|'))
      .map((line) =>
        line
          .trim()
          .slice(1, -1)
          .split('|')
          .map((cell) => cell.trim()),
      );
    for (const cells of body) {
      rows.push(Object.fromEntries(header.map((column, i) => [column, cells[i] ?? ''])));
    }
  }
  return rows;
}

/** Substitutes <placeholders> from a Scenario Outline's Examples table (one result per row). */
function expand(
  scenario: string,
  values: { name: string; zone?: string },
): { name: string; zone?: string }[] {
  if (!values.name.includes('<') && !values.zone?.includes('<')) return [values];
  const table = scenario
    .slice(scenario.indexOf('Examples:'))
    .split('\n')
    .filter((line) => line.trim().startsWith('|'))
    .map((line) =>
      line
        .trim()
        .slice(1, -1)
        .split('|')
        .map((cell) => cell.trim()),
    );
  const [header = [], ...rows] = table;
  const fill = (text: string | undefined, row: string[]) =>
    text?.replace(
      /<([^>]+)>/g,
      (_, column: string) => row[header.indexOf(column)] ?? `<${column}>`,
    );
  return rows.map((row) => ({ name: fill(values.name, row) ?? '', zone: fill(values.zone, row) }));
}
