import { test as base } from 'playwright-bdd';
import { ActivityRankingApi } from './client/api-client';
import { startReferenceApi, type RunningApi } from './reference-api/server';
import { OpenMeteoSimulator } from './simulator/open-meteo-simulator';
import { World } from './world';

/**
 * Playwright fixtures for the Gherkin scenarios.
 *
 * A fixture is a value a test asks for by name (`async ({ simulator }) => …`). Playwright builds it
 * before the test and tears it down after. Its scope says how often:
 *   - worker scope: once per worker process (we run one worker), shared by every test;
 *   - test scope (the default): fresh for each test.
 * Fixtures are lazy: built only if a test asks for them, unless marked `auto`.
 */

/** The port the API under test is configured to call (GEOCODING/FORECAST/MARINE_BASE_URL). */
export const SIMULATOR_PORT = Number(process.env.OPEN_METEO_SIMULATOR_PORT ?? 8089);
/** Must match the API's own UPSTREAM_TIMEOUT_MS (a testability requirement). */
export const UPSTREAM_TIMEOUT_MS = Number(process.env.UPSTREAM_TIMEOUT_MS ?? 2000);

export interface WorkerOptions {
  /**
   * Project option. true: start the REFERENCE implementation in this worker and run the
   * scenarios against it (project `reference`), to prove the steps can pass and can tell right
   * from wrong. false (default): run against the real API at API_BASE_URL.
   */
  referenceApi: boolean;
}

interface WorkerFixtures extends WorkerOptions {
  /** One simulator for the whole run: the API under test is configured with its fixed port. */
  simulator: OpenMeteoSimulator;
  /** The API under test: started (reference) or health-checked (real). Never fails the run. */
  apiUnderTest: void;
}

interface TestFixtures {
  /** Resets the simulator before every test and fails the test if the simulator hit a gap. */
  freshSimulator: void;
  /** What this scenario set up and observed. */
  world: World;
  /** The Activity Ranking API client (base URL from playwright.config.ts). */
  api: ActivityRankingApi;
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  referenceApi: [false, { scope: 'worker', option: true }],

  simulator: [
    // `{}` is Playwright's syntax for "this fixture needs no other fixtures".
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const simulator = await OpenMeteoSimulator.start(SIMULATOR_PORT);
      await use(simulator);
      await simulator.stop();
    },
    { scope: 'worker' },
  ],

  apiUnderTest: [
    async ({ referenceApi, simulator, playwright }, use, workerInfo) => {
      const baseURL = workerInfo.project.use.baseURL ?? 'http://127.0.0.1:3000';
      let reference: RunningApi | undefined;
      if (referenceApi) {
        reference = await startReferenceApi({
          port: Number(new URL(baseURL).port),
          openMeteoBaseUrl: simulator.url,
          upstreamTimeoutMs: UPSTREAM_TIMEOUT_MS,
          mutant: process.env.REFERENCE_API_MUTANT,
        });
      } else {
        // Checked once per worker, and it never fails the run: an absent API is the expected
        // spec-first red state, and every Then step will say what it expected.
        const context = await playwright.request.newContext({ baseURL });
        const health = await context
          .get('/health', { timeout: 2_000, failOnStatusCode: false })
          .then((response) => `HTTP ${response.status()}`)
          .catch((error: unknown) =>
            error instanceof Error ? error.message.split('\n')[0] : 'error',
          );
        await context.dispose();
        // Playwright starts a new worker after each failing file: say it once, from the first.
        if (health !== 'HTTP 200' && workerInfo.workerIndex === 0) {
          console.log(
            `\nActivity Ranking API not reachable at ${baseURL} (${health}).\n` +
              'This is the expected spec-first red state: the scenarios below describe an API ' +
              'that does not exist yet, and each failing Then step says what it expects.\n',
          );
        }
      }
      await use();
      await reference?.stop();
    },
    { scope: 'worker', auto: true },
  ],

  freshSimulator: [
    async ({ simulator }, use, testInfo) => {
      // Must be `auto`: a lazy reset would first run when a step asked for it, which could be
      // AFTER the Background had programmed the simulator, wiping it (found in the spike).
      simulator.reset();
      await use();
      // Teardown: everything after `use` runs once the test body has finished.
      const gaps = simulator.gaps;
      if (gaps.length > 0) {
        await testInfo.attach('simulator-gaps.json', {
          body: JSON.stringify(gaps, null, 2),
          contentType: 'application/json',
        });
        throw new Error(
          `The Open-Meteo simulator was asked for something it does not model:\n` +
            gaps.map((gap) => `  - ${gap.reason}\n    ${gap.url}`).join('\n') +
            '\nExtend the simulator (with a fidelity test), or change the request.',
        );
      }
    },
    { auto: true },
  ],

  // eslint-disable-next-line no-empty-pattern
  world: async ({}, use) => {
    await use(new World());
  },

  api: async ({ request }, use) => {
    await use(new ActivityRankingApi(request));
  },
});
