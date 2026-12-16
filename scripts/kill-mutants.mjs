// Mutation check for the step definitions ("testing the tests").
//
// Runs the @stubbed scenarios against the reference implementation once per MUTANT: a deliberate,
// realistic bug switched on with REFERENCE_API_MUTANT. A mutant is KILLED when at least one
// scenario fails, and the scenario we expect to catch it is among the failures. A mutant that
// survives means the suite cannot see that bug: a hole in the spec or in a step definition.
//
// Usage: npm run test:mutants            (all mutants)
//        npm run test:mutants six-days   (one mutant)

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** Mutant → a scenario title (or part of one) that must fail. Documents what catches what. */
const EXPECTED_KILLER = {
  'utc-dates': 'days start today in',
  'marine-in-gmt': 'Surf conditions land on the same local day',
  'marine-in-gmt-joined-by-date': 'Surf conditions land on the same local day',
  'six-days': 'Every day ranks every activity',
  'indoor-always-first': 'favour sightseeing outdoors',
  'no-place-filter': 'Only populated places are offered',
  'marine-failure-fails-request': 'A marine forecast failure affects only surfing',
  'no-length-check': 'is rejected before Open-Meteo is called',
  'thunderstorm-ignored': 'A thunderstorm makes skiing unsuitable',
  'retry-after-missing': 'says when to retry',
  'guess-first-match': 'asks the traveller to choose',
};

// The mutants the reference implementation offers, read from its source so the two lists
// cannot drift apart silently.
const source = readFileSync(new URL('../src/reference-api/server.ts', import.meta.url), 'utf8');
const block = source.slice(
  source.indexOf('export const MUTANTS = {'),
  source.indexOf('} as const;'),
);
const offered = [...block.matchAll(/^\s+'([a-z-]+)':/gm)].map((match) => match[1]);
const unlisted = offered.filter((name) => !(name in EXPECTED_KILLER));
const stale = Object.keys(EXPECTED_KILLER).filter((name) => !offered.includes(name));
if (unlisted.length > 0 || stale.length > 0) {
  console.error(
    `Mutant lists differ. Without an expected killer: ${unlisted}. Not offered: ${stale}`,
  );
  process.exit(2);
}

const chosen = process.argv.slice(2);
const mutants = chosen.length > 0 ? chosen : offered;
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

/** Titles of the scenarios that failed, from Playwright's JSON report. */
function failedTitles(report) {
  const failed = [];
  const walk = (suite, path) => {
    for (const spec of suite.specs ?? []) {
      if (spec.tests.some((test) => test.status === 'unexpected')) {
        failed.push([...path, spec.title].join(' › '));
      }
    }
    for (const child of suite.suites ?? []) walk(child, [...path, child.title]);
  };
  for (const suite of report.suites ?? []) walk(suite, []);
  return failed;
}

let survivors = 0;
for (const mutant of mutants) {
  const run = spawnSync(npx, ['playwright', 'test', '--project=reference', '--reporter=json'], {
    env: { ...process.env, REFERENCE_API_MUTANT: mutant },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: process.platform === 'win32',
  });
  let failed;
  try {
    failed = failedTitles(JSON.parse(run.stdout));
  } catch {
    console.error(`${mutant}: could not read the report\n${run.stderr}`);
    process.exit(2);
  }
  const expected = EXPECTED_KILLER[mutant];
  const caughtAsExpected = failed.some((title) => title.includes(expected));
  if (failed.length > 0 && caughtAsExpected) {
    console.log(
      `KILLED    ${mutant}: ${failed.length} scenario(s) failed, including "${expected}"`,
    );
  } else {
    survivors++;
    console.log(
      failed.length === 0
        ? `SURVIVED  ${mutant}: no scenario failed`
        : `SURVIVED? ${mutant}: ${failed.length} failed, but not the expected "${expected}"`,
    );
  }
  for (const title of failed) console.log(`            - ${title.split(' › ').slice(-1)[0]}`);
}
console.log(`\n${mutants.length - survivors}/${mutants.length} mutants killed`);
process.exit(survivors > 0 ? 1 : 0);
