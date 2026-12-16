import { createServer, type ServerResponse } from 'node:http';
import { rank, scoreDay, type DayInput } from './scoring';

/**
 * REFERENCE IMPLEMENTATION of the Activity Ranking API: NOT the product.
 *
 * It exists only to test the tests (Playwright project `reference`):
 *   - the scenarios must all PASS against it, which proves the step definitions, the simulator
 *     wiring and the contract checks are correct, not merely failing;
 *   - each MUTANT (a deliberate, realistic bug, chosen with REFERENCE_API_MUTANT) must make at
 *     least one scenario FAIL, which proves the suite can tell right from wrong.
 * The real red state is against the real API, which does not exist yet.
 */

export const MUTANTS = {
  'utc-dates': 'asks Open-Meteo without a time zone: GMT dates, not local ones',
  'marine-in-gmt': 'asks the marine API without a time zone, then lines the days up by position',
  'marine-in-gmt-joined-by-date':
    'asks the marine API without a time zone, then joins the days by date: one end of the week has no sea data',
  'six-days': 'returns 6 days instead of 7',
  'indoor-always-first': 'scores indoor sightseeing 100 every day',
  'no-place-filter': 'offers airports and parks as places',
  'marine-failure-fails-request': 'answers 502 when only the marine API fails',
  'no-length-check': 'accepts 1- and 101-character names',
  'thunderstorm-ignored': 'ignores thunderstorms',
  'retry-after-missing': 'answers a rate-limited upstream with 503 but no Retry-After',
  'guess-first-match': 'answers an ambiguous name with the first match instead of 300',
} as const;
export type Mutant = keyof typeof MUTANTS;

export interface ReferenceApiOptions {
  port: number;
  openMeteoBaseUrl: string;
  upstreamTimeoutMs: number;
  mutant?: string;
}

export interface RunningApi {
  url: string;
  stop(): Promise<void>;
}

const REGION_NAMES = new Intl.DisplayNames(['en'], { type: 'region' });
const ATTRIBUTIONS = [
  { text: 'Weather data by Open-Meteo.com', url: 'https://open-meteo.com/', licence: 'CC BY 4.0' },
  { text: 'Location data by GeoNames', url: 'https://www.geonames.org/', licence: 'CC BY 4.0' },
];
const FORECAST_DAILY =
  'weather_code,temperature_2m_max,temperature_2m_mean,rain_sum,snowfall_sum,snow_depth_max,wind_speed_10m_max';
const MARINE_DAILY = 'wave_height_max,wave_period_max';

class UpstreamFailure extends Error {
  constructor(readonly kind: 'error' | 'timeout' | 'rate-limited') {
    super(kind);
  }
}
class InvalidParameter extends Error {
  constructor(
    readonly parameter: string,
    readonly reason: string,
  ) {
    super(reason);
  }
}

interface GeoRecord {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  elevation?: number;
  feature_code: string;
  country_code?: string;
  country?: string;
  admin1?: string;
  timezone: string;
  population?: number;
}

export async function startReferenceApi(options: ReferenceApiOptions): Promise<RunningApi> {
  const mutant = options.mutant as Mutant | undefined;
  if (mutant && !(mutant in MUTANTS)) throw new Error(`Unknown mutant "${mutant}"`);
  const has = (name: Mutant) => mutant === name;

  async function upstream(
    path: string,
    params: Record<string, string>,
  ): Promise<{ status: number; body: unknown }> {
    const url = `${options.openMeteoBaseUrl}${path}?${new URLSearchParams(params).toString()}`;
    let response: Response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(options.upstreamTimeoutMs) });
    } catch (error) {
      throw new UpstreamFailure(
        error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'error',
      );
    }
    if (response.status === 429) throw new UpstreamFailure('rate-limited');
    const text = await response.text();
    try {
      return { status: response.status, body: JSON.parse(text) as unknown };
    } catch {
      throw new UpstreamFailure('error');
    }
  }

  const isPopulated = (code: string) =>
    has('no-place-filter') ||
    (/^PPL/.test(code) && !['PPLH', 'PPLQ', 'PPLW', 'PPLCH'].includes(code));

  const toLocation = (record: GeoRecord) => ({
    id: record.id,
    name: record.name,
    ...(record.admin1 ? { region: record.admin1 } : {}),
    country:
      record.country ?? (record.country_code ? REGION_NAMES.of(record.country_code) : '') ?? '',
    countryCode: record.country_code ?? '',
    displayName: [record.name, record.admin1, record.country].filter(Boolean).join(', '),
    latitude: record.latitude,
    longitude: record.longitude,
    ...(record.elevation !== undefined ? { elevation: record.elevation } : {}),
    timezone: record.timezone,
    ...(record.population !== undefined ? { population: record.population } : {}),
  });

  /** Q14: trim; 2–100 characters; no control characters. Everything else is data. */
  function validName(parameter: string, raw: string | null): string {
    if (raw === null) throw new InvalidParameter(parameter, 'is required');
    const text = raw.trim();
    if (!has('no-length-check') && (text.length < 2 || text.length > 100)) {
      throw new InvalidParameter(parameter, 'must be 2 to 100 characters after trimming');
    }
    if (/\p{Cc}/u.test(text))
      throw new InvalidParameter(parameter, 'must not contain control characters');
    return text;
  }

  async function search(name: string): Promise<ReturnType<typeof toLocation>[]> {
    const { status, body } = await upstream('/v1/search', { name, count: '20' });
    if (status !== 200) throw new UpstreamFailure('error');
    const results = ((body as { results?: GeoRecord[] }).results ?? []).filter((r) =>
      isPopulated(r.feature_code),
    );
    return results.map(toLocation);
  }

  async function rankingsFor(location: ReturnType<typeof toLocation>) {
    const at = { latitude: String(location.latitude), longitude: String(location.longitude) };
    const localTime: Record<string, string> = has('utc-dates') ? {} : { timezone: 'auto' };
    const marineTime: Record<string, string> =
      has('utc-dates') || has('marine-in-gmt') || has('marine-in-gmt-joined-by-date')
        ? {}
        : { timezone: 'auto' };
    const [forecast, marine] = await Promise.all([
      upstream('/v1/forecast', { ...at, daily: FORECAST_DAILY, ...localTime }),
      // A marine failure of any kind (no answer, 429, a 5xx, a broken body) is not fatal: it
      // degrades surfing to `unknown` (Q12). So it becomes `undefined`, never a thrown error.
      upstream('/v1/marine', { ...at, daily: MARINE_DAILY, ...marineTime }).catch(() => undefined),
    ]);
    if (forecast.status !== 200) throw new UpstreamFailure('error');
    if (has('marine-failure-fails-request') && marine?.status !== 200) {
      throw new UpstreamFailure('error');
    }
    const answer = forecast.body as {
      timezone?: string;
      daily?: Record<string, (number | null)[] | string[]>;
    };
    const daily = answer.daily ?? {};
    const time = (daily.time ?? []) as string[];
    if (time.length !== 7) throw new UpstreamFailure('error'); // incomplete data is a 502 (Q12)
    const marineDaily =
      marine?.status === 200
        ? ((marine.body as { daily?: Record<string, (number | null)[]> }).daily ?? undefined)
        : undefined;
    // Correct: both requests ask for local time, so day i is day i in both. The date-join
    // mutant looks the date up instead, so a date outside the marine week has no sea data.
    const marineDates = (marineDaily?.time ?? []) as unknown as string[];
    const marineIndex = (date: string, i: number) =>
      has('marine-in-gmt-joined-by-date') ? marineDates.indexOf(date) : i;
    const series = (name: string, i: number) =>
      Number((daily[name] as (number | null)[] | undefined)?.[i] ?? 0);

    const days = time.slice(0, has('six-days') ? 6 : 7).map((date, i) => {
      const input: DayInput = {
        weatherCode: series('weather_code', i),
        temperatureMax: series('temperature_2m_max', i),
        temperatureMean: series('temperature_2m_mean', i),
        rainMm: series('rain_sum', i),
        snowfallCm: series('snowfall_sum', i),
        snowDepthM: series('snow_depth_max', i),
        windMaxKmh: series('wind_speed_10m_max', i),
        // Lined up by position: correct only if both requests used the same (local) days.
        waves: marineDaily
          ? {
              heightM: marineDaily.wave_height_max?.[marineIndex(date, i)] ?? null,
              periodS: marineDaily.wave_period_max?.[marineIndex(date, i)] ?? null,
            }
          : undefined,
      };
      return {
        date,
        rankings: rank(
          scoreDay(input, {
            ignoreThunderstorms: has('thunderstorm-ignored'),
            indoorAlwaysFirst: has('indoor-always-first'),
          }),
        ),
      };
    });
    return {
      location,
      timezone: answer.timezone ?? location.timezone,
      generatedAt: new Date().toISOString(),
      days,
      attributions: ATTRIBUTIONS,
    };
  }

  async function route(url: URL, res: ServerResponse): Promise<void> {
    if (url.pathname === '/health') return send(res, 200, { status: 'ok' });

    if (url.pathname === '/v1/locations') {
      const query = validName('query', url.searchParams.get('query'));
      const rawLimit = url.searchParams.get('limit');
      const limit = rawLimit === null ? 5 : Number(rawLimit);
      if (!/^\d+$/.test(rawLimit ?? '5') || limit < 1 || limit > 10) {
        throw new InvalidParameter('limit', 'must be a whole number from 1 to 10');
      }
      return send(res, 200, {
        query,
        results: (await search(query)).slice(0, limit),
        attributions: ATTRIBUTIONS,
      });
    }

    const byId = /^\/v1\/locations\/([^/]+)\/activity-rankings$/.exec(url.pathname);
    if (byId) {
      if (!/^\d+$/.test(byId[1] ?? ''))
        throw new InvalidParameter('id', 'must be a positive whole number');
      const { status, body } = await upstream('/v1/get', { id: byId[1] ?? '' });
      if (status === 400 && (body as { reason?: string }).reason === 'Location ID not found.') {
        return problem(res, 404, 'LOCATION_NOT_FOUND', 'Location not found');
      }
      if (status !== 200) throw new UpstreamFailure('error');
      return send(res, 200, await rankingsFor(toLocation(body as GeoRecord)));
    }

    if (url.pathname === '/v1/activity-rankings') {
      const city = validName('city', url.searchParams.get('city'));
      const matches = await search(city);
      const [first] = matches;
      if (!first) return problem(res, 404, 'LOCATION_NOT_FOUND', 'No city or town has that name');
      if (matches.length === 1 || has('guess-first-match'))
        return send(res, 200, await rankingsFor(first));
      return send(res, 300, {
        query: city,
        candidates: matches.slice(0, 10).map((location) => ({
          location,
          rankingsUrl: `/v1/locations/${location.id}/activity-rankings`,
        })),
        attributions: ATTRIBUTIONS,
      });
    }

    res.writeHead(404).end();
  }

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://reference');
    route(url, res).catch((error: unknown) => {
      if (error instanceof InvalidParameter) {
        return problem(res, 400, 'INVALID_PARAMETER', 'Invalid request', [
          { name: error.parameter, reason: error.reason },
        ]);
      }
      if (error instanceof UpstreamFailure) {
        if (error.kind === 'timeout')
          return problem(
            res,
            504,
            'UPSTREAM_TIMEOUT',
            'The weather service did not answer in time',
          );
        if (error.kind === 'rate-limited') {
          return problem(
            res,
            503,
            'UPSTREAM_RATE_LIMITED',
            'The weather service is busy',
            undefined,
            has('retry-after-missing') ? {} : { 'retry-after': '60' },
          );
        }
        return problem(res, 502, 'UPSTREAM_ERROR', 'The weather service failed');
      }
      res.writeHead(500).end(String(error));
    });
  });
  await new Promise<void>((resolve) => server.listen(options.port, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${options.port}`,
    stop: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections(); // keep-alive connections would otherwise hold close() open
        server.close(() => resolve());
      }),
  };
}

function send(res: ServerResponse, status: number, body: unknown, type = 'application/json'): void {
  res.writeHead(status, { 'content-type': type }).end(JSON.stringify(body));
}

function problem(
  res: ServerResponse,
  status: number,
  code: string,
  title: string,
  invalidParams?: { name: string; reason: string }[],
  headers: Record<string, string> = {},
): void {
  res.writeHead(status, { 'content-type': 'application/problem+json', ...headers }).end(
    JSON.stringify({
      type: 'about:blank',
      title,
      status,
      code,
      ...(invalidParams ? { invalidParams } : {}),
    }),
  );
}
