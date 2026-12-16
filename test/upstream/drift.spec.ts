import { expect, test, type APIRequestContext, type APIResponse } from '@playwright/test';
import { expectDatesAndOffset, normalise, readGolden } from '../support/golden';
import { REAL_BASE_URL, UPSTREAM_CASES, caseUrl } from '../support/open-meteo-cases';

/**
 * Drift check (project `drift`, nightly): is the REAL Open-Meteo still the one we recorded?
 *
 * A failure here is an alert, not a bug in our code: Open-Meteo changed (or had a blip; the
 * project allows one retry). The fix is to re-record, read the diff, and update the simulator
 * if its behaviour changed. The fidelity tests then hold the simulator to the new recording.
 */

/** Well inside the 30 s test timeout, so a hang is reported as what it is. */
const UPSTREAM_TIMEOUT_MS = 10_000;

/**
 * GET from the real Open-Meteo. If it does not answer in time, fail with a message that says so:
 * that is an outage or a network problem, not a behaviour change, and the alert says to rerun.
 * (Without this, the test timeout fires first and reports only "Request context disposed".)
 */
async function getReal(
  request: APIRequestContext,
  url: string,
  params?: Record<string, string | number>,
): Promise<APIResponse> {
  try {
    return await request.get(url, {
      params,
      failOnStatusCode: false,
      timeout: UPSTREAM_TIMEOUT_MS,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message.split('\n')[0] : String(error);
    throw new Error(
      `Open-Meteo did not answer within ${UPSTREAM_TIMEOUT_MS / 1000} s: an outage or network ` +
        `problem, not a behaviour change. Rerun before re-recording.\n  ${url}\n  (${reason})`,
      { cause: error },
    );
  }
}

for (const upstreamCase of UPSTREAM_CASES) {
  test(`Open-Meteo still behaves as recorded: ${upstreamCase.id}`, async ({ request }) => {
    test.info().annotations.push({ type: 'behaviour', description: upstreamCase.behaviour });
    const golden = readGolden(upstreamCase.id);
    const before = new Date();
    const response = await getReal(
      request,
      caseUrl(REAL_BASE_URL[upstreamCase.service], upstreamCase),
    );
    const after = new Date();
    const body: unknown = await response.json();

    expect(response.status(), 'HTTP status').toBe(golden.response.status);
    expect(normalise(body), 'normalised body').toEqual(normalise(golden.response.body));
    if (response.ok() && upstreamCase.service !== 'geocoding')
      expectDatesAndOffset(body, before, after);
  });
}

/** Behaviour the simulator deliberately does NOT copy, watched so we know if it changes. */
test.describe('matching behaviour the simulator does not model', () => {
  const search = async (request: APIRequestContext, name: string): Promise<string[]> => {
    const response = await getReal(request, `${REAL_BASE_URL.geocoding}/v1/search`, {
      name,
      count: 5,
    });
    const body = (await response.json()) as { results?: { name: string }[] };
    return (body.results ?? []).map((result) => result.name);
  };

  test('"ork" still returns Cork first (extra matching beyond a name prefix)', async ({
    request,
  }) => {
    expect((await search(request, 'ork'))[0]).toBe('Cork');
  });

  test('"Mile House" still does not find "100 Mile House" (a prefix of the whole name, not of a word)', async ({
    request,
  }) => {
    expect(await search(request, 'Mile House')).not.toContain('100 Mile House');
  });
});
