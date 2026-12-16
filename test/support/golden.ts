import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import {
  localDate,
  timezoneAbbreviation,
  utcOffsetSeconds,
  addDays,
} from '../../src/simulator/time';

/**
 * Golden files: real Open-Meteo answers, recorded once, compared many times.
 *
 * A raw answer can't be compared as it is: the weather changes every hour, dates move every day,
 * and summer time changes offsets. `normalise` keeps everything that describes BEHAVIOUR (keys,
 * units, error texts, which values are null, array lengths, ids and names, order) and replaces
 * what is volatile with a type placeholder. Volatile but checkable things (today's date, the
 * offset of a time zone) are checked separately by `expectDatesAndOffset`.
 */

export const RECORDINGS_DIR = join(__dirname, '..', '..', 'recordings', 'open-meteo');

export interface Golden {
  case: string;
  recordedAt: string;
  request: { url: string };
  response: { status: number; body: unknown };
}

export function readGolden(id: string): Golden {
  return JSON.parse(readFileSync(join(RECORDINGS_DIR, `${id}.json`), 'utf-8')) as Golden;
}

export function writeGolden(golden: Golden): void {
  writeFileSync(
    join(RECORDINGS_DIR, `${golden.case}.json`),
    `${JSON.stringify(golden, null, 2)}\n`,
    'utf-8',
  );
}

const VOLATILE_TOP_LEVEL = new Set([
  'generationtime_ms',
  'latitude',
  'longitude',
  'elevation',
  'utc_offset_seconds',
  'timezone_abbreviation',
]);
/** Geocoding record fields that identify a place. Everything else in a record is volatile. */
const STABLE_RECORD_FIELDS = new Set([
  'id',
  'name',
  'feature_code',
  'country_code',
  'timezone',
  'country',
  'admin1',
]);

const placeholder = (value: unknown): unknown =>
  value === null ? null : Array.isArray(value) ? value.map(placeholder) : `<${typeof value}>`;

function normaliseRecord(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [
      key,
      STABLE_RECORD_FIELDS.has(key) ? value : placeholder(value),
    ]),
  );
}

export function normalise(body: unknown): unknown {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return body;
  const object = body as Record<string, unknown>;
  if ('feature_code' in object) return normaliseRecord(object); // a /v1/get record
  return Object.fromEntries(
    Object.entries(object).map(([key, value]) => {
      if (VOLATILE_TOP_LEVEL.has(key)) return [key, placeholder(value)];
      if (key === 'results' && Array.isArray(value)) {
        return [key, value.map((item) => normaliseRecord(item as Record<string, unknown>))];
      }
      if (key === 'daily' && value !== null && typeof value === 'object') {
        // Keep the keys, the lengths and which values are null; drop the weather itself.
        return [
          key,
          Object.fromEntries(
            Object.entries(value as Record<string, unknown>).map(([name, series]) => [
              name,
              placeholder(series),
            ]),
          ),
        ];
      }
      return [key, value];
    }),
  );
}

/**
 * For a daily answer: the first date is today in the answer's time zone (either side of a
 * midnight that passes during the request), the dates are consecutive, and the offset and its
 * abbreviation match the zone right now.
 */
export function expectDatesAndOffset(body: unknown, before: Date, after: Date): void {
  const answer = body as {
    timezone?: string;
    utc_offset_seconds?: number;
    timezone_abbreviation?: string;
    daily?: { time?: string[] };
  };
  const zone = answer.timezone === 'GMT' ? 'UTC' : (answer.timezone ?? 'UTC');
  const offset = utcOffsetSeconds(zone, after);
  expect(answer.utc_offset_seconds, `utc_offset_seconds for ${zone}`).toBe(offset);
  expect(answer.timezone_abbreviation, `timezone_abbreviation for ${zone}`).toBe(
    timezoneAbbreviation(offset),
  );
  const time = answer.daily?.time;
  if (!time || time.length === 0) return;
  expect([localDate(zone, before), localDate(zone, after)], `first date in ${zone}`).toContain(
    time[0],
  );
  time.forEach((date, index) => {
    if (index > 0)
      expect(date, `date ${index + 1} follows date ${index}`).toBe(
        addDays(time[index - 1] ?? '', 1),
      );
  });
}
