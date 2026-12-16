import { defineParameterType } from 'playwright-bdd';
import type { Activity, Suitability } from '../assertions/outcome';

/**
 * Custom parameter types: the Gherkin words that steps share. They turn the business word into
 * the contract value, so "outdoor sightseeing" in a scenario becomes OUTDOOR_SIGHTSEEING in code.
 * Without them, "skiing is at least good today" and "surfing is at most poor today" would need
 * separate step definitions.
 */

const ACTIVITIES: Record<string, Activity> = {
  skiing: 'SKIING',
  surfing: 'SURFING',
  'outdoor sightseeing': 'OUTDOOR_SIGHTSEEING',
  'indoor sightseeing': 'INDOOR_SIGHTSEEING',
};

defineParameterType({
  name: 'activity',
  regexp: /skiing|surfing|outdoor sightseeing|indoor sightseeing/,
  transformer: (words: string): Activity => {
    const activity = ACTIVITIES[words];
    if (!activity) throw new Error(`Unknown activity "${words}"`);
    return activity;
  },
});

defineParameterType({
  name: 'band',
  regexp: /excellent|good|fair|poor|unsuitable|unknown/,
  transformer: (word: string) => word as Suitability,
});

/** "today" → day 1; "day 3" → day 3; "every day" → days 1–7. */
defineParameterType({
  name: 'day',
  regexp: /today|every day|day \d+/,
  transformer: (words: string): number[] => {
    if (words === 'today') return [1];
    if (words === 'every day') return [1, 2, 3, 4, 5, 6, 7];
    return [Number(words.slice('day '.length))];
  },
});

/** A stable code from the contract: a reason code or a problem code. */
defineParameterType({
  name: 'code',
  regexp: /[A-Z][A-Z_]+/,
  transformer: (code: string) => code,
});
