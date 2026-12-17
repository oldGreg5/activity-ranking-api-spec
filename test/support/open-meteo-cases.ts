import { placeById } from '../../src/builders/places';
import { FORECAST_DAILY, MARINE_DAILY } from '../../src/simulator/daily-variables';
import type { Service } from '../../src/simulator/types';

/**
 * One list of Open-Meteo requests, used three ways:
 *   record   (npm run record:open-meteo) sends them to the REAL Open-Meteo and saves the answers
 *            in recordings/open-meteo/<id>.json (the golden files);
 *   fidelity (every PR)    sends them to the SIMULATOR and compares with the golden files;
 *   drift    (nightly)     sends them to the REAL Open-Meteo and compares with the golden files.
 * So the simulator and Open-Meteo are held to the same recorded truth, and neither can drift
 * from it unnoticed.
 */

export const REAL_BASE_URL: Record<Service, string> = {
  geocoding: 'https://geocoding-api.open-meteo.com',
  forecast: 'https://api.open-meteo.com',
  marine: 'https://marine-api.open-meteo.com',
};

export interface UpstreamCase {
  /** Also the golden file name. */
  id: string;
  service: Service;
  path: '/v1/search' | '/v1/get' | '/v1/forecast' | '/v1/marine';
  query: Record<string, string>;
  /** Catalogue place ids the simulator must know for this request, in relevance order. */
  places: number[];
  /**
   * 'same': the simulator must answer exactly like the recording (after normalising).
   * 'gap': a documented limitation: the simulator answers 501 and records a gap.
   */
  simulator: 'same' | 'gap';
  /** The Open-Meteo behaviour this case pins down. */
  behaviour: string;
}

const CHAMONIX = placeById(3027301).record;
const NEWQUAY = placeById(2641589).record;
const at = (record: { latitude: number; longitude: number }) => ({
  latitude: String(record.latitude),
  longitude: String(record.longitude),
});

export const UPSTREAM_CASES: readonly UpstreamCase[] = [
  {
    id: 'geocoding-search-chamonix',
    service: 'geocoding',
    path: '/v1/search',
    query: { name: 'Chamonix' },
    places: [3027301],
    simulator: 'same',
    behaviour: 'a full name finds the place; default count; full record fields',
  },
  {
    id: 'geocoding-search-newquay',
    service: 'geocoding',
    path: '/v1/search',
    query: { name: 'Newquay' },
    places: [2641589, 6296578],
    simulator: 'same',
    behaviour: 'non-places (the airport) are returned too, after the town',
  },
  {
    id: 'geocoding-search-newquay-count-1',
    service: 'geocoding',
    path: '/v1/search',
    query: { name: 'Newquay', count: '1' },
    places: [2641589, 6296578],
    simulator: 'same',
    behaviour: '`count` limits the results, keeping the first ones',
  },
  {
    id: 'geocoding-search-untrimmed-uppercase',
    service: 'geocoding',
    path: '/v1/search',
    query: { name: '  NEWQUAY  ' },
    places: [2641589, 6296578],
    simulator: 'same',
    behaviour: 'the name is trimmed and matched case-insensitively',
  },
  {
    id: 'geocoding-search-lodz',
    service: 'geocoding',
    path: '/v1/search',
    query: { name: 'Łódź', count: '2' },
    places: [3093133, 3093132],
    simulator: 'same',
    behaviour: 'ł matches l: "Łódź" finds the city (English name "Lodz") first, then the village',
  },
  {
    id: 'geocoding-search-no-match',
    service: 'geocoding',
    path: '/v1/search',
    query: { name: 'Lodnon' },
    places: [2643743],
    simulator: 'same',
    behaviour: 'no match: 200 with no `results` key at all',
  },
  {
    id: 'geocoding-search-one-character',
    service: 'geocoding',
    path: '/v1/search',
    query: { name: 'N' },
    places: [2641589],
    simulator: 'same',
    behaviour: 'under 2 characters: no results',
  },
  {
    id: 'geocoding-search-missing-name',
    service: 'geocoding',
    path: '/v1/search',
    query: {},
    places: [],
    simulator: 'same',
    behaviour: 'missing `name`: 400 with Open-Meteo’s message',
  },
  {
    id: 'geocoding-search-count-101',
    service: 'geocoding',
    path: '/v1/search',
    query: { name: 'Chamonix', count: '101' },
    places: [3027301],
    simulator: 'same',
    behaviour: '`count` above 100: 400',
  },
  {
    id: 'geocoding-get-chamonix',
    service: 'geocoding',
    path: '/v1/get',
    query: { id: '3027301' },
    places: [3027301],
    simulator: 'same',
    behaviour: 'lookup by id returns the bare record',
  },
  {
    id: 'geocoding-get-unknown-id',
    service: 'geocoding',
    path: '/v1/get',
    query: { id: '999999999' },
    places: [3027301],
    simulator: 'same',
    behaviour: 'unknown id: 400 "Location ID not found." (not 404)',
  },
  {
    id: 'forecast-chamonix-local-time',
    service: 'forecast',
    path: '/v1/forecast',
    query: { ...at(CHAMONIX), daily: Object.keys(FORECAST_DAILY).join(','), timezone: 'auto' },
    places: [3027301],
    simulator: 'same',
    behaviour: 'every modelled daily variable with its unit; `auto` uses the place’s zone',
  },
  {
    id: 'forecast-chamonix-default-gmt',
    service: 'forecast',
    path: '/v1/forecast',
    query: { ...at(CHAMONIX), daily: 'weather_code,snowfall_sum' },
    places: [3027301],
    simulator: 'same',
    behaviour: 'no `timezone`: dates are GMT; `forecast_days` defaults to 7',
  },
  {
    id: 'forecast-no-daily',
    service: 'forecast',
    path: '/v1/forecast',
    query: { ...at(CHAMONIX), forecast_days: '1' },
    places: [3027301],
    simulator: 'same',
    behaviour: 'no `daily`: no daily block',
  },
  {
    id: 'forecast-days-17',
    service: 'forecast',
    path: '/v1/forecast',
    query: { ...at(CHAMONIX), daily: 'weather_code', forecast_days: '17' },
    places: [3027301],
    simulator: 'same',
    behaviour: '`forecast_days` above 16: 400 with Open-Meteo’s message',
  },
  {
    id: 'forecast-invalid-timezone',
    service: 'forecast',
    path: '/v1/forecast',
    query: { ...at(CHAMONIX), daily: 'weather_code', timezone: 'Mars/Olympus' },
    places: [3027301],
    simulator: 'same',
    behaviour: 'unknown time zone: 400',
  },
  {
    id: 'forecast-latitude-95',
    service: 'forecast',
    path: '/v1/forecast',
    query: { latitude: '95', longitude: '0', daily: 'weather_code' },
    places: [],
    simulator: 'same',
    behaviour: 'latitude out of range: 400',
  },
  {
    id: 'forecast-unknown-variable',
    service: 'forecast',
    path: '/v1/forecast',
    query: { ...at(CHAMONIX), daily: 'foo_bar' },
    places: [3027301],
    simulator: 'gap',
    behaviour:
      'Open-Meteo: 400 for an invalid variable. The simulator cannot tell invalid from ' +
      'unmodelled, so it refuses loudly instead (501 + gap)',
  },
  {
    id: 'marine-newquay-local-time',
    service: 'marine',
    path: '/v1/marine',
    query: { ...at(NEWQUAY), daily: Object.keys(MARINE_DAILY).join(','), timezone: 'auto' },
    places: [2641589],
    simulator: 'same',
    behaviour: 'every modelled marine variable with its unit, at the coast',
  },
  {
    id: 'marine-chamonix-inland',
    service: 'marine',
    path: '/v1/marine',
    query: { ...at(CHAMONIX), daily: 'wave_height_max,wave_period_max', timezone: 'auto' },
    places: [3027301],
    simulator: 'same',
    behaviour: 'inland: 200 with every value null',
  },
  {
    id: 'marine-newquay-default-gmt',
    service: 'marine',
    path: '/v1/marine',
    query: { ...at(NEWQUAY), daily: 'wave_height_max' },
    places: [2641589],
    simulator: 'same',
    behaviour: 'marine also defaults to GMT dates',
  },
  {
    id: 'marine-days-17',
    service: 'marine',
    path: '/v1/marine',
    query: { ...at(NEWQUAY), daily: 'wave_height_max', forecast_days: '17' },
    places: [2641589],
    simulator: 'same',
    behaviour: 'marine `forecast_days` above 16: 400',
  },
];

export function caseUrl(base: string, upstreamCase: UpstreamCase): string {
  const query = new URLSearchParams(upstreamCase.query).toString();
  return `${base}${upstreamCase.path}${query ? `?${query}` : ''}`;
}
