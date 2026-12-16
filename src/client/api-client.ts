import type { APIRequestContext } from '@playwright/test';

/**
 * A thin client for the Activity Ranking API that RECORDS what happened and never throws.
 *
 * This is what keeps the red state meaningful: a When step that calls an API which is not
 * running records "no response was received (connect ECONNREFUSED …)" and carries on, so every
 * Then step still runs and says what it expected. Only Then steps fail.
 */

export interface RequestInfo {
  method: 'GET';
  path: string;
  params: Record<string, string>;
}

export type Outcome =
  | {
      kind: 'response';
      request: RequestInfo;
      status: number;
      headers: Record<string, string>;
      /** Parsed JSON when the body is JSON, otherwise undefined. */
      body: unknown;
      text: string;
      durationMs: number;
    }
  | {
      kind: 'transport-error';
      request: RequestInfo;
      /** First line of the error, e.g. "connect ECONNREFUSED 127.0.0.1:3000". */
      message: string;
      durationMs: number;
    };

/** Long enough for the API's own upstream timeout to fire first (504 scenario). */
const DEFAULT_TIMEOUT_MS = 15_000;

export class ActivityRankingApi {
  constructor(
    private readonly request: APIRequestContext,
    private readonly timeoutMs = DEFAULT_TIMEOUT_MS,
  ) {}

  health(): Promise<Outcome> {
    return this.get('/health', {});
  }

  /** Omit `query` to send no query parameter at all (the "no query" validation case). */
  searchLocations(options: { query?: string; limit?: number }): Promise<Outcome> {
    return this.get('/v1/locations', compact({ query: options.query, limit: options.limit }));
  }

  rankingsById(id: number): Promise<Outcome> {
    return this.get(`/v1/locations/${id}/activity-rankings`, {});
  }

  rankingsByCity(city?: string): Promise<Outcome> {
    return this.get('/v1/activity-rankings', compact({ city }));
  }

  private async get(path: string, params: Record<string, string>): Promise<Outcome> {
    const request: RequestInfo = { method: 'GET', path, params };
    const started = performance.now();
    try {
      const response = await this.request.get(path, {
        params,
        timeout: this.timeoutMs,
        failOnStatusCode: false,
        // 300 Multiple Choices is an answer to inspect, never a redirect to follow.
        maxRedirects: 0,
      });
      const text = await response.text();
      return {
        kind: 'response',
        request,
        status: response.status(),
        headers: response.headers(),
        body: parseJson(text),
        text,
        durationMs: performance.now() - started,
      };
    } catch (error) {
      return {
        kind: 'transport-error',
        request,
        message: (error instanceof Error ? error.message : String(error)).split('\n')[0] ?? '',
        durationMs: performance.now() - started,
      };
    }
  }
}

/** One phrase describing an outcome, for "Expected …, but <describeOutcome>" messages. */
export function describeOutcome(outcome: Outcome | undefined): string {
  if (!outcome) return 'no request was made';
  if (outcome.kind === 'transport-error') return `no response was received (${outcome.message})`;
  const type = outcome.headers['content-type'];
  return `the API answered HTTP ${outcome.status}${type ? ` (${type})` : ''}`;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function compact(values: Record<string, string | number | undefined>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) result[key] = String(value);
  }
  return result;
}
