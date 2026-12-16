import { expect, test } from '@playwright/test';
import { REAL_BASE_URL, UPSTREAM_CASES, caseUrl } from '../support/open-meteo-cases';
import { writeGolden } from '../support/golden';

/**
 * npm run record:open-meteo
 *
 * Re-records the golden files from the REAL Open-Meteo. Run it deliberately (when adding a case,
 * or after the drift check reports a real upstream change), review the diff, then commit it.
 * It never runs as part of the normal suite.
 */

for (const upstreamCase of UPSTREAM_CASES) {
  test(`record ${upstreamCase.id}`, async ({ request }) => {
    const url = caseUrl(REAL_BASE_URL[upstreamCase.service], upstreamCase);
    const response = await request.get(url, { failOnStatusCode: false });
    const body: unknown = await response.json();
    expect(response.status(), `Open-Meteo is reachable and answered ${url}`).toBeLessThan(500);
    writeGolden({
      case: upstreamCase.id,
      recordedAt: new Date().toISOString(),
      request: { url },
      response: { status: response.status(), body },
    });
  });
}
