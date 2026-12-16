import { defineConfig } from '@playwright/test';
import { defineBddConfig, cucumberReporter } from 'playwright-bdd';
import type { WorkerOptions } from './src/fixtures';

/**
 * One runner, five projects (test tiers):
 *   unit      harness helpers                                     expected GREEN
 *   fidelity  simulator vs recorded real Open-Meteo behaviour     expected GREEN
 *   spec      Gherkin @stubbed scenarios vs the API under test    expected RED until the API exists
 *   live      Gherkin @live smoke vs the API + real Open-Meteo    opt-in
 *   drift     real Open-Meteo vs our recordings                   nightly, alerts only
 *   record    re-records the golden files from real Open-Meteo    manual only
 *   reference the @stubbed scenarios vs a REFERENCE implementation   expected GREEN (tests the tests)
 *
 * Reporters are configured here only. Passing --reporter on the command line
 * replaces ALL of them (including the Cucumber reports).
 */

// bddgen turns features/*.feature into Playwright tests under .features-gen/ (generated, gitignored).
const bddTestDir = defineBddConfig({
  features: 'features/**/*.feature',
  steps: ['src/fixtures.ts', 'src/steps/**/*.ts'],
});

// 127.0.0.1, not localhost: localhost can resolve to IPv6 ::1 first.
const apiBaseUrl = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000';

export default defineConfig<object, WorkerOptions>({
  // One shared simulator port: scenarios run one at a time (the whole suite takes seconds).
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  timeout: 30_000,
  use: { baseURL: apiBaseUrl },
  reporter: [
    [process.env.CI ? 'github' : 'list'],
    ['html', { open: 'never', outputFolder: 'reports/playwright' }],
    ['junit', { outputFile: 'reports/junit.xml' }],
    cucumberReporter('html', { outputFile: 'reports/cucumber/index.html' }),
    cucumberReporter('json', { outputFile: 'reports/cucumber/report.json' }),
  ],
  projects: [
    { name: 'unit', testDir: 'test/unit' },
    { name: 'fidelity', testDir: 'test/fidelity' },
    {
      name: 'spec',
      testDir: bddTestDir,
      grep: /@stubbed/,
      // The red spec run is only meaningful once the harness has proved itself green.
      dependencies: ['unit', 'fidelity'],
    },
    {
      // Tests the tests: the same scenarios against a small reference implementation started in
      // the worker (src/reference-api). Expected GREEN; with REFERENCE_API_MUTANT set, expected RED.
      name: 'reference',
      testDir: bddTestDir,
      grep: /@stubbed/,
      use: { baseURL: 'http://127.0.0.1:3100', referenceApi: true },
    },
    { name: 'live', testDir: bddTestDir, grep: /@live/, retries: 1 },
    { name: 'drift', testDir: 'test/upstream', testIgnore: /record\.spec\.ts/, retries: 1 },
    // Manual only (npm run record:open-meteo): re-records the golden files from real Open-Meteo.
    { name: 'record', testDir: 'test/upstream', testMatch: /record\.spec\.ts/ },
  ],
});
