// Spec-status gate: is the spec run red FOR THE RIGHT REASON?
//
// A spec-first suite is red until the API exists, so "red" alone says nothing. This reads the
// Cucumber JSON of a spec run and fails (exit 1) if any scenario is red for a reason that is not
// "the API does not (yet) do what the scenario expects":
//   - a Given or When step failed        → the test setup is broken, not the API;
//   - a step was undefined, ambiguous, pending or skipped;
//   - an error is not one of our intent messages ("Error: Expected …"): a TypeError in a step,
//     a timeout, a simulator gap, a bare expect() without a message.
// It also fails (exit 2) if the report is missing, or holds fewer scenarios than the spec project
// lists, so a crashed or partial run can never pass.
//
// It writes a table per acceptance criterion to the GitHub job summary (or to stdout locally).
// Usage: node scripts/spec-status.mjs [--project=spec] [report.json]

import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const project =
  args.find((arg) => arg.startsWith('--project='))?.slice('--project='.length) ?? 'spec';
const reportPath = args.find((arg) => !arg.startsWith('--')) ?? 'reports/cucumber/report.json';

function stop(message) {
  console.error(`spec-status: ${message}`);
  process.exit(2);
}

if (!existsSync(reportPath)) stop(`no report at ${reportPath}: did the ${project} run crash?`);
const features = JSON.parse(readFileSync(reportPath, 'utf8'));

// How many scenarios the project should have run, from Playwright's own listing.
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const listing = spawnSync(
  npx,
  ['playwright', 'test', '--list', `--project=${project}`, '--no-deps', '--reporter=json'],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32' },
);
let expectedCount = 0;
try {
  const countTests = (suite) =>
    (suite.specs ?? []).reduce((n, spec) => n + spec.tests.length, 0) +
    (suite.suites ?? []).reduce((n, child) => n + countTests(child), 0);
  expectedCount = JSON.parse(listing.stdout).suites.reduce((n, s) => n + countTests(s), 0);
} catch {
  stop(`could not list the ${project} project:\n${listing.stderr}`);
}

const ERROR_HEADER = /^\s*(?:[A-Z][A-Za-z]*)?Error(?: \[[^\]]*\])?: .*$/gm;
const INTENT = /^\s*Error: Expected /;
const TIMEOUT = /Test timeout of \d+ms exceeded/;

/** Why a scenario is red for the wrong reason, or [] if every failure is an unmet expectation. */
function wrongReasons(scenario) {
  const reasons = [];
  let phase = 'Given';
  for (const step of scenario.steps ?? []) {
    const keyword = (step.keyword ?? '').trim();
    if (['Given', 'When', 'Then'].includes(keyword)) phase = keyword;
    const label = step.hidden ? `${keyword} hook` : `${phase} step "${step.name}"`;
    const { status, error_message: error = '' } = step.result ?? {};
    if (['undefined', 'ambiguous', 'pending', 'skipped'].includes(status)) {
      reasons.push(`${label} was ${status}`);
    }
    if (status !== 'failed') continue;
    if (!step.hidden && phase !== 'Then') {
      reasons.push(`${label} failed: ${firstLine(error)}`);
      continue; // a failing Given or When is reason enough; its error text adds nothing
    }
    if (TIMEOUT.test(error)) reasons.push(`${label}: the test timed out`);
    for (const header of error.match(ERROR_HEADER) ?? []) {
      if (!INTENT.test(header)) reasons.push(`${label}: ${header.trim().slice(0, 160)}`);
    }
  }
  return [...new Set(reasons)];
}

const firstLine = (text) => text.split('\n')[0].slice(0, 160);
const failed = (scenario) =>
  (scenario.steps ?? []).some((step) => step.result?.status === 'failed');

const rows = new Map(); // tag → counts
const wrong = [];
let total = 0;
for (const feature of features) {
  for (const scenario of feature.elements ?? []) {
    if (scenario.type === 'background') continue;
    total++;
    const reasons = wrongReasons(scenario);
    const outcome = reasons.length > 0 ? 'wrong' : failed(scenario) ? 'red' : 'green';
    if (outcome === 'wrong') wrong.push({ name: `${feature.name} › ${scenario.name}`, reasons });
    const tags = new Set(
      ['all', ...(feature.tags ?? []), ...(scenario.tags ?? [])]
        .map((tag) => (typeof tag === 'string' ? tag : tag.name))
        .filter((tag) => tag === 'all' || /^@AC\d+$/.test(tag)),
    );
    for (const tag of tags) {
      const row = rows.get(tag) ?? { scenarios: 0, green: 0, red: 0, wrong: 0 };
      row.scenarios++;
      row[outcome]++;
      rows.set(tag, row);
    }
  }
}

const order = [...rows.keys()].sort((a, b) =>
  a === 'all' ? 1 : b === 'all' ? -1 : a.localeCompare(b, 'en', { numeric: true }),
);
const lines = [
  `## Spec status (${project})`,
  '',
  wrong.length > 0
    ? `**${wrong.length} scenario(s) are red for the WRONG reason: fix the tests, not the API.**`
    : rows.get('all')?.red
      ? 'Every red scenario is red for the right reason: the API does not (yet) do what it expects.'
      : 'Every scenario passed.',
  '',
  '| Acceptance criterion | Scenarios | Green | Red (right reason) | Red (wrong reason) |',
  '|---|---:|---:|---:|---:|',
  ...order.map((tag) => {
    const r = rows.get(tag);
    return `| ${tag === 'all' ? '**All**' : tag} | ${r.scenarios} | ${r.green} | ${r.red} | ${r.wrong} |`;
  }),
  '',
  'Scenarios can count towards more than one criterion.',
  ...(wrong.length > 0
    ? [
        '',
        '### Red for the wrong reason',
        ...wrong.flatMap((w) => [`- ${w.name}`, ...w.reasons.map((r) => `  - ${r}`)]),
      ]
    : []),
];
const summary = lines.join('\n') + '\n';
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
console.log(summary);

if (total < expectedCount) {
  stop(
    `the report has ${total} scenarios but the ${project} project lists ${expectedCount}: a partial or stale report`,
  );
}
process.exit(wrong.length > 0 ? 1 : 0);
