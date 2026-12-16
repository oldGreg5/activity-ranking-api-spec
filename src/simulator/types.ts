/** One Open-Meteo geocoding record, as `/v1/search` and `/v1/get` return it. */
export interface GeocodingRecord {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  feature_code: string;
  timezone: string;
  elevation?: number;
  country_code?: string;
  country?: string;
  admin1?: string;
  population?: number;
  [field: string]: unknown;
}

/** A place the simulator knows. `coastal` decides whether the marine API has data for it. */
export interface SimPlace {
  record: GeocodingRecord;
  coastal: boolean;
}

export type Service = 'geocoding' | 'forecast' | 'marine';

/**
 * What a pure handler decides. `gap` means "real Open-Meteo would answer, but the simulator does
 * not model this": it becomes a 501 and is recorded, so the test that caused it fails loudly.
 */
export type HandlerResult =
  { kind: 'answer'; status: number; json: unknown } | { kind: 'gap'; reason: string };

export const answer = (status: number, json: unknown): HandlerResult => ({
  kind: 'answer',
  status,
  json,
});
export const gap = (reason: string): HandlerResult => ({ kind: 'gap', reason });
/** Open-Meteo's error body, e.g. {"error":true,"reason":"Invalid timezone"} with HTTP 400. */
export const upstreamError = (reason: string): HandlerResult =>
  answer(400, { error: true, reason });
