import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GeocodingRecord, SimPlace } from '../simulator/types';

/**
 * Places the scenarios can name. The records are REAL Open-Meteo geocoding records
 * (recordings/open-meteo/places.json, fetched with /v1/get?id= on 15 Dec 2026), so the simulator
 * serves exactly what Open-Meteo would. A scenario that contradicts the real data (wrong country,
 * "coastal" Chamonix) fails in its Given step: that is a spec mistake, not an API failure.
 */

const RECORDS_FILE = join(__dirname, '..', '..', 'recordings', 'open-meteo', 'places.json');

/** Places with real marine data (verified: Open-Meteo marine returns waves there). */
const COASTAL_IDS: ReadonlySet<number> = new Set([
  2641589, // Newquay
  5881576, // Pago Pago
  4035413, // Apia
]);

function loadRecords(): readonly GeocodingRecord[] {
  const parsed: unknown = JSON.parse(readFileSync(RECORDS_FILE, 'utf-8'));
  if (!Array.isArray(parsed)) throw new Error(`${RECORDS_FILE} must hold an array of records`);
  return parsed.map((item: unknown, index) => {
    const record = item as Partial<GeocodingRecord>;
    for (const field of [
      'id',
      'name',
      'latitude',
      'longitude',
      'feature_code',
      'timezone',
    ] as const) {
      if (record[field] === undefined) throw new Error(`${RECORDS_FILE}[${index}] has no ${field}`);
    }
    return record as GeocodingRecord;
  });
}

const RECORDS = loadRecords();

const toPlace = (record: GeocodingRecord): SimPlace => ({
  record: structuredClone(record),
  coastal: COASTAL_IDS.has(record.id),
});

/** Every catalogue place, in file order. */
export function catalogue(): SimPlace[] {
  return RECORDS.map(toPlace);
}

export function placeById(id: number): SimPlace {
  const record = RECORDS.find((candidate) => candidate.id === id);
  if (!record) throw new Error(`No place with id ${id} in ${RECORDS_FILE}`);
  return toPlace(record);
}

/** The first catalogue place with this exact name (the catalogue lists the best-known first). */
export function placeNamed(name: string): SimPlace {
  const record = RECORDS.find((candidate) => candidate.name === name);
  if (!record) {
    const known = [...new Set(RECORDS.map((r) => r.name))].join(', ');
    throw new Error(`No place named "${name}" in the catalogue. Known: ${known}`);
  }
  return toPlace(record);
}

/** The words scenarios use for GeoNames feature codes. */
const KINDS: Record<string, (featureCode: string) => boolean> = {
  capital: (code) => code === 'PPLC',
  // Any populated place except localities and historical, abandoned or destroyed ones.
  town: (code) => /^PPL(A\d?|C|G|R|S|X|F)?$/.test(code),
  'populated locality': (code) => code === 'PPLL',
  airport: (code) => code === 'AIRP',
  heliport: (code) => code === 'AIRH',
  park: (code) => code === 'PRK',
};

const REGION_NAMES = new Intl.DisplayNames(['en'], { type: 'region' });

/**
 * The country a user sees. GeoNames omits `country` for some territories (Pago Pago has only
 * country_code "AS"), so it comes from the ISO code then, as the API must do (decisions.md Q16).
 */
export function countryName(record: GeocodingRecord): string | undefined {
  return record.country ?? (record.country_code ? REGION_NAMES.of(record.country_code) : undefined);
}

/**
 * A place from a Gherkin table row: name, country, region (optional), kind (optional),
 * population (optional). Every stated column must agree with the real record.
 */
export function placeFromRow(row: Record<string, string | undefined>): SimPlace {
  const { name, country, region, kind, population, ...unknownColumns } = row;
  const extra = Object.keys(unknownColumns);
  if (extra.length > 0) throw new Error(`Unknown place column(s): ${extra.join(', ')}`);
  if (!name || !country) throw new Error('A place row needs at least a name and a country');

  const record = RECORDS.find(
    (candidate) =>
      candidate.name === name &&
      countryName(candidate) === country &&
      (region === undefined || candidate.admin1 === region),
  );
  if (!record) {
    throw new Error(
      `No catalogue place "${name}", ${region ? `${region}, ` : ''}${country}. ` +
        'Add the real record to recordings/open-meteo/places.json.',
    );
  }
  if (kind !== undefined) {
    const matches = KINDS[kind];
    if (!matches)
      throw new Error(`Unknown kind "${kind}". Known: ${Object.keys(KINDS).join(', ')}`);
    if (!matches(record.feature_code)) {
      throw new Error(`"${name}" is ${record.feature_code} in GeoNames, which is not a ${kind}`);
    }
  }
  if (population !== undefined && Number(population) !== record.population) {
    throw new Error(`"${name}" has population ${String(record.population)}, not ${population}`);
  }
  return toPlace(record);
}

/**
 * `count` made-up towns whose names start with `prefix`, for limit scenarios. Ids are far above
 * real GeoNames ids so they can never collide with a catalogue place.
 */
export function syntheticTowns(prefix: string, count: number): SimPlace[] {
  const suffixes = [
    'field',
    'dale',
    'vale',
    'wood',
    'ville',
    'hill',
    'brook',
    'water',
    'port',
    'ton',
    'stead',
    'well',
    'side',
    'mead',
    'ford',
    'bank',
  ];
  if (count > suffixes.length) throw new Error(`At most ${suffixes.length} synthetic towns`);
  return suffixes.slice(0, count).map((suffix, index) => ({
    coastal: false,
    record: {
      id: 900_000_001 + index,
      name: `${prefix}${suffix}`,
      latitude: 40 + index,
      longitude: -90 - index,
      elevation: 200,
      feature_code: 'PPL',
      country_code: 'US',
      timezone: 'America/Chicago',
      country: 'United States',
      admin1: `Synthetic County ${index + 1}`,
    },
  }));
}
