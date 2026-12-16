import { getLocal, type CompletedRequest, type Mockttp } from 'mockttp';
import { handleDaily, type DailyWorld } from './forecast';
import { handleGet, handleSearch } from './geocoding';
import { daysBetween, localDate } from './time';
import type { HandlerResult, Service, SimPlace } from './types';
import { resolveDay, type DayWeather, type WeatherFacts } from './weather';

/**
 * A behaviour-faithful stand-in for the three Open-Meteo APIs the Activity Ranking API uses.
 *
 * One HTTP server serves all three, because their paths do not collide: /v1/search and /v1/get
 * (geocoding), /v1/forecast and /v1/marine. So the API under test is configured with
 *   GEOCODING_BASE_URL = FORECAST_BASE_URL = MARINE_BASE_URL = simulator.url
 *
 * It is a simulator, not a stub: it applies Open-Meteo's real rules (defaults, time zones,
 * validation, error texts) to the data a scenario programs, so a correct implementation gets
 * correct answers however it phrases its requests. What it does not model, it refuses loudly:
 * HTTP 501 plus a recorded gap, which the test fixture turns into a failure.
 */

export type Fault =
  | { kind: 'server-error' }
  | { kind: 'malformed-body' }
  | { kind: 'fewer-days'; days: number }
  | { kind: 'no-response' }
  | { kind: 'rate-limited' }
  | { kind: 'connection-reset' };

export interface JournalEntry {
  service: Service | 'unknown';
  method: string;
  path: string;
  /** Query parameters, decoded. A repeated parameter keeps its first value. */
  params: Record<string, string>;
  url: string;
  at: string;
}

export interface SimulatorGap {
  url: string;
  reason: string;
}

/** Open-Meteo's documented message for its per-minute limit. Not recorded live: we never hit it. */
export const RATE_LIMIT_REASON =
  'Minutely API request limit exceeded. Please try again in one minute.';

const JSON_TYPE = 'application/json; charset=utf-8';
/** A held ("no response") request is released after this long, or at reset/stop, whichever is first. */
const MAX_HOLD_MS = 120_000;

const SERVICE_BY_PATH: Record<string, Service> = {
  '/v1/search': 'geocoding',
  '/v1/get': 'geocoding',
  '/v1/forecast': 'forecast',
  '/v1/marine': 'marine',
};

type Reply =
  { statusCode: number; headers: Record<string, string>; body: string } | 'close' | 'reset';

export class OpenMeteoSimulator {
  private places: SimPlace[] = [];
  private everyDay = new Map<number, WeatherFacts>();
  private byDay = new Map<number, Map<number, WeatherFacts>>();
  private faults = new Map<Service, Fault>();
  private journalEntries: JournalEntry[] = [];
  private gapList: SimulatorGap[] = [];
  private held = new Set<() => void>();

  private constructor(private readonly server: Mockttp) {}

  /** Starts on the given port, or on a free one when no port is given. */
  static async start(port?: number): Promise<OpenMeteoSimulator> {
    const server = getLocal();
    await server.start(port);
    const simulator = new OpenMeteoSimulator(server);
    for (const path of Object.keys(SERVICE_BY_PATH)) {
      await server.forGet(path).thenCallback((request) => simulator.handle(request));
    }
    await server.forUnmatchedRequest().thenCallback((request) => simulator.handle(request));
    return simulator;
  }

  /** 127.0.0.1, not localhost: localhost may resolve to IPv6 ::1 first. */
  get url(): string {
    return `http://127.0.0.1:${this.server.port}`;
  }

  async stop(): Promise<void> {
    this.releaseHeldRequests();
    await this.server.stop();
  }

  /** Forget everything a scenario programmed or observed. Runs before every test. */
  reset(): void {
    this.releaseHeldRequests();
    this.places = [];
    this.everyDay.clear();
    this.byDay.clear();
    this.faults.clear();
    this.journalEntries = [];
    this.gapList = [];
  }

  // ---- programming (Given steps) -------------------------------------------------------------

  /** Adds a place. Search results keep the order places were added: upstream relevance order. */
  addPlace(place: SimPlace): void {
    if (this.places.some((known) => known.record.id === place.record.id)) {
      throw new Error(`Simulator already knows place ${place.record.id} (${place.record.name})`);
    }
    this.places.push(place);
  }

  /**
   * Programs weather for a place. `day` 1 is today in the place's own time zone; 'every' applies
   * to every date. Day facts are layered over every-day facts, which are layered over an
   * unremarkable day.
   */
  setWeather(placeId: number, day: number | 'every', facts: WeatherFacts): void {
    if (!this.places.some((place) => place.record.id === placeId)) {
      throw new Error(`Program place ${placeId} before its weather`);
    }
    if (day === 'every') {
      this.everyDay.set(placeId, { ...this.everyDay.get(placeId), ...facts });
      return;
    }
    if (!Number.isInteger(day) || day < 1 || day > 16) throw new Error(`No forecast day ${day}`);
    const days = this.byDay.get(placeId) ?? new Map<number, WeatherFacts>();
    days.set(day, { ...days.get(day), ...facts });
    this.byDay.set(placeId, days);
  }

  setFault(service: Service, fault: Fault): void {
    if (fault.kind === 'fewer-days' && service === 'geocoding') {
      throw new Error('"fewer days" only applies to the forecast and marine services');
    }
    this.faults.set(service, fault);
  }

  // ---- observation (Then steps and fixtures) --------------------------------------------------

  get journal(): readonly JournalEntry[] {
    return [...this.journalEntries];
  }

  requestsTo(service: Service): readonly JournalEntry[] {
    return this.journalEntries.filter((entry) => entry.service === service);
  }

  get gaps(): readonly SimulatorGap[] {
    return [...this.gapList];
  }

  /** The weather the simulator serves for a place on a date (also handy in unit tests). */
  weatherOn(place: SimPlace, isoDate: string): DayWeather {
    const id = place.record.id;
    const day = daysBetween(localDate(place.record.timezone), isoDate) + 1;
    return resolveDay({ ...this.everyDay.get(id), ...this.byDay.get(id)?.get(day) });
  }

  // ---- HTTP ----------------------------------------------------------------------------------

  private async handle(request: CompletedRequest): Promise<Reply> {
    const url = new URL(request.url);
    const service = SERVICE_BY_PATH[url.pathname];
    this.journalEntries.push({
      service: service ?? 'unknown',
      method: request.method,
      path: url.pathname,
      params: Object.fromEntries(url.searchParams),
      url: request.url,
      at: new Date().toISOString(),
    });

    if (!service || request.method !== 'GET') {
      return this.reply(request.url, {
        kind: 'gap',
        reason: `${request.method} ${url.pathname} is not an Open-Meteo endpoint the simulator models`,
      });
    }

    const fault = this.faults.get(service);
    if (fault && fault.kind !== 'fewer-days')
      return this.faultReply(fault, service, url.searchParams);

    const daysOverride = fault?.kind === 'fewer-days' ? fault.days : undefined;
    return this.reply(
      request.url,
      this.route(url.pathname, service, url.searchParams, daysOverride),
    );
  }

  private route(
    path: string,
    service: Service,
    params: URLSearchParams,
    daysOverride?: number,
  ): HandlerResult {
    if (path === '/v1/search') return handleSearch(params, this.places);
    if (path === '/v1/get') return handleGet(params, this.places);
    const world: DailyWorld = {
      placeNear: (latitude, longitude) =>
        this.places.find(
          (place) =>
            Math.abs(place.record.latitude - latitude) <= 0.01 &&
            Math.abs(place.record.longitude - longitude) <= 0.01,
        ),
      weatherOn: (place, date) => this.weatherOn(place, date),
    };
    return handleDaily(service === 'marine' ? 'marine' : 'forecast', params, world, {
      daysOverride,
    });
  }

  private reply(url: string, result: HandlerResult): Reply {
    if (result.kind === 'gap') {
      this.gapList.push({ url, reason: result.reason });
      return json(501, { error: true, reason: `Simulator gap: ${result.reason}` });
    }
    return json(result.status, result.json);
  }

  private async faultReply(
    fault: Fault,
    service: Service,
    params: URLSearchParams,
  ): Promise<Reply> {
    switch (fault.kind) {
      case 'server-error':
        // Open-Meteo's real 5xx body is unknown (never observed); the status is what matters.
        return json(500, { error: true, reason: 'Internal Server Error (simulated)' });
      case 'rate-limited':
        return json(429, { error: true, reason: RATE_LIMIT_REASON });
      case 'connection-reset':
        return 'reset';
      case 'no-response':
        await this.hold();
        return 'close';
      case 'malformed-body': {
        // A real answer cut in half: valid start, invalid JSON.
        const path = service === 'geocoding' ? '/v1/search' : `/v1/${service}`;
        const whole = this.reply('', this.route(path, service, params));
        const text = typeof whole === 'string' ? '{"generationtime_ms":0.5' : whole.body;
        return {
          statusCode: 200,
          headers: { 'content-type': JSON_TYPE },
          body: text.slice(0, Math.max(1, Math.floor(text.length / 2))),
        };
      }
      case 'fewer-days':
        throw new Error('handled by the normal route');
    }
  }

  private hold(): Promise<void> {
    return new Promise((resolve) => {
      const release = () => {
        clearTimeout(timer);
        this.held.delete(release);
        resolve();
      };
      const timer = setTimeout(release, MAX_HOLD_MS);
      this.held.add(release);
    });
  }

  private releaseHeldRequests(): void {
    for (const release of [...this.held]) release();
  }
}

function json(statusCode: number, body: unknown): Reply {
  return { statusCode, headers: { 'content-type': JSON_TYPE }, body: JSON.stringify(body) };
}
