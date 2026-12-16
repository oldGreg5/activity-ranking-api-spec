import { createBdd } from 'playwright-bdd';
import {
  ACTIVITY_ORDER,
  BANDS,
  dayLabel,
  rankingOn,
  rankingsOf,
  softly,
  whatHappened,
  type Activity,
  type ActivityRanking,
  type Rankings,
  type Suitability,
} from '../assertions/outcome';
import { test } from '../fixtures';
import type { JournalEntry } from '../simulator/open-meteo-simulator';
import { addDays, localDate } from '../simulator/time';
import type { SimPlace } from '../simulator/types';
import type { World } from '../world';
import './parameters';

/** THEN steps about the rankings: the grid, local dates, Open-Meteo requests, and the rules. */

const { Then } = createBdd(test);

/** Runs `check` with the rankings, or fails softly with why there are none. */
function withRankings(world: World, intent: string, check: (rankings: Rankings) => void): void {
  const rankings = rankingsOf(world);
  if (!rankings.ok) {
    softly(false, `Expected ${intent}, but ${rankings.why}`);
    return;
  }
  check(rankings.value);
}

const sevenDays = (first: string) => Array.from({ length: 7 }, (_, i) => addDays(first, i));

// ---- the grid ----------------------------------------------------------------------------------

Then(
  'every day ranks all four activities from {int} to {int}',
  ({ world }, from: number, to: number) => {
    withRankings(world, 'every day to rank all four activities', (rankings) => {
      softly(rankings.days.length === 7, `Expected 7 days, but got ${rankings.days.length}`);
      for (const day of rankings.days) {
        const activities = [...day.rankings.map((r) => r.activity)].sort();
        const ranks = day.rankings.map((r) => r.rank).sort();
        softly(
          JSON.stringify(activities) === JSON.stringify([...ACTIVITY_ORDER].sort()) &&
            JSON.stringify(ranks) === JSON.stringify([1, 2, 3, 4]) &&
            from === 1 &&
            to === 4,
          `Expected ${day.date} to rank each of ${ACTIVITY_ORDER.join(', ')} exactly once, ${from} to ${to}, ` +
            `but got ${JSON.stringify(day.rankings.map((r) => [r.rank, r.activity]))}`,
        );
      }
    });
  },
);

Then(
  'every ranking states its date, activity, suitability and at least one reason',
  ({ world }) => {
    withRankings(world, 'every ranking to be complete', (rankings) => {
      for (const day of rankings.days) {
        softly(
          /^\d{4}-\d{2}-\d{2}$/.test(day.date),
          `Expected a calendar date, but got "${day.date}"`,
        );
        for (const ranking of day.rankings) {
          softly(
            ACTIVITY_ORDER.includes(ranking.activity) &&
              [...BANDS, 'unknown'].includes(ranking.suitability) &&
              ranking.reasons.length > 0 &&
              ranking.reasons.every((reason) => reason.code && reason.message),
            `Expected ${ranking.activity} on ${day.date} to have an activity, a suitability and ` +
              `at least one reason with a code and a message, but got ${JSON.stringify(ranking)}`,
          );
        }
      }
    });
  },
);

/** Rank order: score, highest first; `unknown` (null score) last; ties in the fixed order. */
function inExpectedOrder(
  a: ActivityRanking,
  b: ActivityRanking,
  order: readonly Activity[],
): boolean {
  if (a.score === null)
    return b.score === null && order.indexOf(a.activity) < order.indexOf(b.activity);
  if (b.score === null) return true;
  if (a.score !== b.score) return a.score > b.score;
  return order.indexOf(a.activity) < order.indexOf(b.activity);
}

function byRank(rankings: readonly ActivityRanking[]): ActivityRanking[] {
  return [...rankings].sort((a, b) => a.rank - b.rank);
}

Then('on every day the ranks follow the scores, highest first', ({ world }) => {
  withRankings(world, 'ranks that follow the scores', (rankings) => {
    for (const day of rankings.days) {
      const ordered = byRank(day.rankings);
      for (let i = 1; i < ordered.length; i++) {
        const [higher, lower] = [ordered[i - 1], ordered[i]];
        if (!higher || !lower) continue;
        softly(
          lower.score === null || (higher.score !== null && higher.score >= lower.score),
          `Expected rank ${higher.rank} (${higher.activity}, score ${String(higher.score)}) to score at ` +
            `least as high as rank ${lower.rank} (${lower.activity}, score ${String(lower.score)}) on ${day.date}`,
        );
      }
    }
  });
});

Then(
  'on every day tied scores keep the order {activity}, {activity}, {activity}, {activity}',
  ({ world }, a: Activity, b: Activity, c: Activity, d: Activity) => {
    const order = [a, b, c, d];
    withRankings(world, 'ties in a fixed order', (rankings) => {
      for (const day of rankings.days) {
        const ordered = byRank(day.rankings);
        for (let i = 1; i < ordered.length; i++) {
          const [first, second] = [ordered[i - 1], ordered[i]];
          if (!first || !second || first.score !== second.score) continue; // only ties matter here
          softly(
            inExpectedOrder(first, second, order),
            `Expected tied ${first.activity} and ${second.activity} (score ${String(first.score)}) on ` +
              `${day.date} in the order ${order.join(', ')}, but they are the other way round`,
          );
        }
      }
    });
  },
);

// ---- dates -------------------------------------------------------------------------------------

function expectSevenLocalDays(world: World, days: number, zone: string, rankings: Rankings): void {
  const dates = rankings.days.map((day) => day.date);
  // "today" is taken before and after the request: either side of midnight is accepted.
  const candidates = [world.sentAt, world.answeredAt]
    .filter((at): at is Date => at !== undefined)
    .map((at) => localDate(zone, at));
  softly(
    candidates.some(
      (today) => JSON.stringify(dates) === JSON.stringify(sevenDays(today).slice(0, days)),
    ),
    `Expected ${days} consecutive days starting today in ${zone} (${candidates[0] ?? '?'}), but got ${JSON.stringify(dates)}`,
  );
  softly(
    rankings.timezone === zone,
    `Expected the response's timezone to be ${zone}, but got ${rankings.timezone}`,
  );
}

Then(
  'the rankings cover {int} consecutive days starting today in the {string} time zone',
  ({ world }, days: number, zone: string) => {
    withRankings(world, `${days} days starting today in ${zone}`, (rankings) =>
      expectSevenLocalDays(world, days, zone, rankings),
    );
  },
);

Then(
  "the rankings cover {int} consecutive days starting today in the place's own time zone",
  ({ world }, days: number) => {
    withRankings(world, `${days} days starting today in the place's time zone`, (rankings) =>
      expectSevenLocalDays(world, days, rankings.location.timezone, rankings),
    );
  },
);

// ---- what Open-Meteo was asked (the simulator's request journal) --------------------------------

/**
 * "Nothing was asked" is vacuously true when the API never answered, so these steps first
 * require a response: in the red state they fail with "cannot be confirmed", instead of
 * passing and suggesting the behaviour works.
 */
function requireAnswer(world: World, intent: string): boolean {
  const answered = world.outcome?.kind === 'response';
  softly(answered, `Expected ${intent}, which cannot be confirmed: ${whatHappened(world)}`);
  return answered;
}

Then('Open-Meteo was not asked anything', ({ world, simulator }) => {
  if (!requireAnswer(world, 'the API to answer without calling Open-Meteo')) return;
  softly(
    simulator.journal.length === 0,
    `Expected Open-Meteo not to be called, but it was asked: ${simulator.journal.map((e) => e.path).join(', ')}`,
  );
});

Then("Open-Meteo's forecast was not asked anything", ({ world, simulator }) => {
  if (!requireAnswer(world, 'the API to answer without fetching weather')) return;
  softly(
    simulator.requestsTo('forecast').length === 0,
    `Expected no weather to be fetched, but the forecast was asked ${simulator.requestsTo('forecast').length} time(s)`,
  );
});

Then("Open-Meteo's place search was asked for exactly that text", ({ world, simulator }) => {
  const sent = (world.sentText ?? '').trim();
  const asked = simulator.requestsTo('geocoding').map((entry) => entry.params.name);
  softly(
    asked.includes(sent),
    `Expected Open-Meteo's place search to be asked for ${JSON.stringify(sent)}, but ${
      asked.length > 0
        ? `it was asked for ${JSON.stringify(asked)}`
        : `it was not asked (${whatHappened(world)})`
    }`,
  );
});

/** The dates a daily request covers, worked out with Open-Meteo's own defaults. */
function datesCovered(entry: JournalEntry, place: SimPlace): string[] {
  const zone = entry.params.timezone;
  const effectiveZone =
    zone === undefined || zone === 'GMT' ? 'UTC' : zone === 'auto' ? place.record.timezone : zone;
  const count = Number(entry.params.forecast_days ?? 7);
  const first = localDate(effectiveZone, new Date(entry.at));
  return Array.from({ length: count }, (_, i) => addDays(first, i));
}

function expectAskedFor(
  world: World,
  journal: readonly JournalEntry[],
  what: string,
  name: string,
  days: number,
): void {
  const place = world.placeNamed(name);
  const { latitude, longitude, timezone } = place.record;
  const near = journal.filter(
    (entry) =>
      Math.abs(Number(entry.params.latitude) - latitude) <= 0.01 &&
      Math.abs(Number(entry.params.longitude) - longitude) <= 0.01,
  );
  const wanted = sevenDays(localDate(timezone, world.sentAt ?? new Date())).slice(0, days);
  softly(
    near.some((entry) => wanted.every((date) => datesCovered(entry, place).includes(date))),
    `Expected Open-Meteo's ${what} to be asked for ${name} (${latitude}, ${longitude}) covering ` +
      `${wanted[0] ?? '?'} to ${wanted.at(-1) ?? '?'} (local), but ${
        journal.length === 0
          ? `it was not asked (${whatHappened(world)})`
          : `it was asked: ${journal.map((entry) => entry.url).join(' ; ')}`
      }`,
  );
}

Then(
  "Open-Meteo's forecast was asked for the weather at {string} covering the {int} days",
  ({ world, simulator }, name: string, days: number) => {
    expectAskedFor(world, simulator.requestsTo('forecast'), 'forecast', name, days);
  },
);

Then(
  "Open-Meteo's marine forecast was asked for the sea at {string} covering the same {int} days",
  ({ world, simulator }, name: string, days: number) => {
    expectAskedFor(world, simulator.requestsTo('marine'), 'marine forecast', name, days);
  },
);

// ---- the rules (AC4): bands, reasons, relative order, metamorphic pairs --------------------------

function forEachDay(
  world: World,
  activity: Activity,
  days: number[],
  intent: (day: number) => string,
  check: (ranking: ActivityRanking, day: number) => { ok: boolean; got: string },
): void {
  for (const day of days) {
    const expectation = `Expected ${activity} ${dayLabel(day)}${world.statedWeather(day)} ${intent(day)}`;
    const rankings = rankingsOf(world);
    const ranking = rankings.ok ? rankingOn(rankings.value, activity, day) : rankings;
    if (!ranking.ok) {
      softly(false, `${expectation}, but ${ranking.why}`);
      continue;
    }
    const { ok, got } = check(ranking.value, day);
    softly(ok, `${expectation}, but ${got}`);
  }
}

const bandIndex = (band: Suitability) => BANDS.indexOf(band);
const describeRanking = (r: ActivityRanking) =>
  `it is ${r.suitability} (score ${String(r.score)}, reasons ${r.reasons.map((reason) => reason.code).join(', ')})`;

Then(
  '{activity} is at least {band} {day}',
  ({ world }, activity: Activity, band: Suitability, days: number[]) => {
    forEachDay(
      world,
      activity,
      days,
      () => `to be at least ${band}`,
      (r) => ({
        ok: bandIndex(r.suitability) !== -1 && bandIndex(r.suitability) <= bandIndex(band),
        got: describeRanking(r),
      }),
    );
  },
);

Then(
  '{activity} is at most {band} {day}',
  ({ world }, activity: Activity, band: Suitability, days: number[]) => {
    forEachDay(
      world,
      activity,
      days,
      () => `to be at most ${band}`,
      (r) => ({
        ok: bandIndex(r.suitability) !== -1 && bandIndex(r.suitability) >= bandIndex(band),
        got: describeRanking(r),
      }),
    );
  },
);

Then(
  '{activity} is {band} {day}',
  ({ world }, activity: Activity, band: Suitability, days: number[]) => {
    forEachDay(
      world,
      activity,
      days,
      () => `to be ${band}`,
      (r) => ({
        ok: r.suitability === band,
        got: describeRanking(r),
      }),
    );
  },
);

Then(
  '{activity} is explained by {code} {day}',
  ({ world }, activity: Activity, code: string, days: number[]) => {
    forEachDay(
      world,
      activity,
      days,
      () => `to be explained by ${code}`,
      (r) => ({
        ok: r.reasons.some((reason) => reason.code === code),
        got: describeRanking(r),
      }),
    );
  },
);

Then('{activity} has no score {day}', ({ world }, activity: Activity, days: number[]) => {
  forEachDay(
    world,
    activity,
    days,
    () => 'to have no score (null)',
    (r) => ({
      ok: r.score === null,
      got: describeRanking(r),
    }),
  );
});

Then(
  '{activity}, {activity} and {activity} still have a score {day}',
  ({ world }, a: Activity, b: Activity, c: Activity, days: number[]) => {
    for (const activity of [a, b, c]) {
      forEachDay(
        world,
        activity,
        days,
        () => 'to still have a score',
        (r) => ({
          ok: r.score !== null && r.suitability !== 'unknown',
          got: describeRanking(r),
        }),
      );
    }
  },
);

Then('{activity} ranks first {day}', ({ world }, activity: Activity, days: number[]) => {
  forEachDay(
    world,
    activity,
    days,
    () => 'to rank first',
    (r) => ({ ok: r.rank === 1, got: `it ranks ${r.rank}` }),
  );
});

Then('{activity} ranks last {day}', ({ world }, activity: Activity, days: number[]) => {
  forEachDay(
    world,
    activity,
    days,
    () => 'to rank last (4)',
    (r) => ({ ok: r.rank === 4, got: `it ranks ${r.rank}` }),
  );
});

Then(
  '{activity} ranks above {activity} {day}',
  ({ world }, higher: Activity, lower: Activity, days: number[]) => {
    forEachDay(
      world,
      higher,
      days,
      () => `to rank above ${lower}`,
      (r, day) => {
        const rankings = rankingsOf(world);
        const other = rankings.ok ? rankingOn(rankings.value, lower, day) : rankings;
        return other.ok
          ? {
              ok: r.rank < other.value.rank,
              got: `${higher} ranks ${r.rank} and ${lower} ranks ${other.value.rank}`,
            }
          : { ok: false, got: other.why };
      },
    );
  },
);

/** Metamorphic pairs: compare one activity's score on two days that differ in one fact. */
function compareDays(
  world: World,
  activity: Activity,
  later: number,
  earlier: number,
  relation: string,
  holds: (laterScore: number, earlierScore: number) => boolean,
): void {
  const intent = `Expected ${activity} to score ${relation} on day ${later}${world.statedWeather(later)} as on day ${earlier}${world.statedWeather(earlier)}`;
  const rankings = rankingsOf(world);
  const a = rankings.ok ? rankingOn(rankings.value, activity, later) : rankings;
  const b = rankings.ok ? rankingOn(rankings.value, activity, earlier) : rankings;
  if (!a.ok || !b.ok) {
    softly(false, `${intent}, but ${!a.ok ? a.why : !b.ok ? b.why : ''}`);
    return;
  }
  softly(
    a.value.score !== null && b.value.score !== null && holds(a.value.score, b.value.score),
    `${intent}, but day ${later} scores ${String(a.value.score)} and day ${earlier} scores ${String(b.value.score)}`,
  );
}

Then(
  '{activity} scores at least as high on day {int} as on day {int}',
  ({ world }, activity: Activity, later: number, earlier: number) => {
    compareDays(world, activity, later, earlier, 'at least as high', (x, y) => x >= y);
  },
);

Then(
  '{activity} scores no higher on day {int} than on day {int}',
  ({ world }, activity: Activity, later: number, earlier: number) => {
    compareDays(world, activity, later, earlier, 'no higher', (x, y) => x <= y);
  },
);

Then('{activity} scores highest on day {int}', ({ world }, activity: Activity, best: number) => {
  withRankings(world, `${activity} to score highest on day ${best}`, (rankings) => {
    const scores = rankings.days.map(
      (day) => day.rankings.find((r) => r.activity === activity)?.score ?? null,
    );
    const top = scores[best - 1];
    softly(
      top !== null &&
        top !== undefined &&
        scores.every((score, i) => i === best - 1 || score === null || score < top),
      `Expected ${activity} to score highest on day ${best}${world.statedWeather(best)}, but the scores by day are ${JSON.stringify(scores)}`,
    );
  });
});
