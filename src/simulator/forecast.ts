import { FORECAST_DAILY, MARINE_DAILY, type DailyVariable } from './daily-variables';
import {
  addDays,
  isValidTimeZone,
  localDate,
  timezoneAbbreviation,
  utcOffsetSeconds,
} from './time';
import { answer, gap, upstreamError, type HandlerResult, type SimPlace } from './types';
import type { DayWeather } from './weather';

/**
 * Open-Meteo `/v1/forecast` and `/v1/marine` for daily data, as observed on 13–15 Dec 2026:
 *  - only the requested `daily` variables are returned, with `daily_units`; no `daily` → no block;
 *  - `timezone` absent → GMT dates; `auto` → the place's time zone; otherwise as given;
 *    an unknown zone → 400 "Invalid timezone";
 *  - `forecast_days` defaults to 7, valid 0–16, otherwise 400 with the real message;
 *  - marine data for an inland place: 200 with every value `null`;
 *  - unknown query parameters are ignored.
 * Anything else Open-Meteo supports but the simulator does not model is a gap (501).
 */

export interface DailyWorld {
  /** The programmed place within 0.01° of these coordinates, if any. */
  placeNear(latitude: number, longitude: number): SimPlace | undefined;
  /** The weather the scenario programmed for this place on this calendar date. */
  weatherOn(place: SimPlace, isoDate: string): DayWeather;
}

export interface DailyOptions {
  /** Fault injection: return only this many days, whatever was asked. */
  daysOverride?: number;
  now?: Date;
}

const GENERATION_TIME_MS = 0.5;

/** Parameters Open-Meteo supports that the simulator does not model, unless at their default. */
const NOT_MODELLED: Record<string, string | undefined> = {
  hourly: undefined,
  current: undefined,
  minutely_15: undefined,
  start_date: undefined,
  end_date: undefined,
  start_hour: undefined,
  end_hour: undefined,
  past_hours: undefined,
  forecast_hours: undefined,
  models: undefined,
  past_days: '0',
  temperature_unit: 'celsius',
  wind_speed_unit: 'kmh',
  precipitation_unit: 'mm',
  length_unit: 'metric',
  timeformat: 'iso8601',
  format: 'json',
};

/** Swift-style number in Open-Meteo messages: 95 → "95.0". */
const given = (value: number) => (Number.isInteger(value) ? value.toFixed(1) : String(value));

export function handleDaily(
  service: 'forecast' | 'marine',
  params: URLSearchParams,
  world: DailyWorld,
  options: DailyOptions = {},
): HandlerResult {
  for (const [name, allowedValue] of Object.entries(NOT_MODELLED)) {
    const value = params.get(name);
    if (value !== null && value !== allowedValue) {
      return gap(`${service}: parameter ${name}=${value} is not modelled`);
    }
  }

  const rawLatitude = params.get('latitude');
  const rawLongitude = params.get('longitude');
  if (rawLatitude === null || rawLongitude === null) {
    return upstreamError(
      "Parameter 'latitude' and 'longitude' must have the same number of elements",
    );
  }
  if (rawLatitude.includes(',') || rawLongitude.includes(',')) {
    return gap(`${service}: several locations in one request are not modelled`);
  }
  const latitude = Number(rawLatitude);
  const longitude = Number(rawLongitude);
  if (Number.isNaN(latitude) || Number.isNaN(longitude)) {
    return gap(`${service}: non-numeric coordinates are not modelled`);
  }
  if (latitude < -90 || latitude > 90) {
    return upstreamError(`Latitude must be in range of -90 to 90°. Given: ${given(latitude)}.`);
  }
  if (longitude < -180 || longitude > 180) {
    return upstreamError(`Longitude must be in range of -180 to 180°. Given: ${given(longitude)}.`);
  }

  const rawDays = params.get('forecast_days');
  const forecastDays = rawDays === null ? 7 : Number(rawDays);
  if (!Number.isInteger(forecastDays)) {
    return gap(`${service}: forecast_days=${rawDays} (not an integer) is not modelled`);
  }
  if (forecastDays < 0 || forecastDays > 16) {
    return upstreamError(`Forecast days is invalid. Allowed range 0 to 16. Given ${forecastDays}.`);
  }

  const place = world.placeNear(latitude, longitude);
  if (!place) {
    return gap(`${service}: no place programmed within 0.01° of ${latitude},${longitude}`);
  }

  const requestedZone = params.get('timezone');
  const timezone =
    requestedZone === null
      ? 'GMT'
      : requestedZone === 'auto'
        ? place.record.timezone
        : requestedZone;
  if (!isValidTimeZone(timezone)) return upstreamError('Invalid timezone');

  const catalogue: Readonly<Record<string, DailyVariable>> =
    service === 'forecast' ? FORECAST_DAILY : MARINE_DAILY;
  const variables = (params.get('daily') ?? '').split(',').filter((name) => name.length > 0);
  const unknown = variables.filter((name) => !(name in catalogue));
  if (unknown.length > 0) {
    return gap(
      `${service}: daily variable(s) ${unknown.join(', ')} not modelled ` +
        '(or not valid: real Open-Meteo answers 400 for invalid ones)',
    );
  }

  const now = options.now ?? new Date();
  const offset = utcOffsetSeconds(timezone, now);
  const body: Record<string, unknown> = {
    latitude: place.record.latitude,
    longitude: place.record.longitude,
    generationtime_ms: GENERATION_TIME_MS,
    utc_offset_seconds: offset,
    timezone,
    timezone_abbreviation: timezoneAbbreviation(offset),
    elevation: place.record.elevation ?? 0,
  };

  if (variables.length > 0) {
    const first = localDate(timezone, now);
    const time = Array.from({ length: options.daysOverride ?? forecastDays }, (_, i) =>
      addDays(first, i),
    );
    const units: Record<string, string> = { time: 'iso8601' };
    const daily: Record<string, unknown[]> = { time };
    for (const name of variables) {
      const variable = catalogue[name];
      if (!variable) continue; // unreachable: checked above
      units[name] = variable.unit;
      daily[name] = time.map((date) =>
        service === 'marine' && !place.coastal
          ? null
          : variable.value(world.weatherOn(place, date)),
      );
    }
    body.daily_units = units;
    body.daily = daily;
  }

  return answer(200, body);
}
