/**
 * REFERENCE scoring: one simple formula that satisfies the spec. NOT the product's formula: the
 * spec deliberately leaves that to the developers. It exists so the suite can be shown to pass
 * against something correct, and to fail against deliberately wrong variants (mutants).
 */

export type ActivityCode = 'SKIING' | 'SURFING' | 'OUTDOOR_SIGHTSEEING' | 'INDOOR_SIGHTSEEING';

export interface DayInput {
  weatherCode: number;
  temperatureMax: number;
  temperatureMean: number;
  rainMm: number;
  snowfallCm: number;
  snowDepthM: number;
  windMaxKmh: number;
  /** undefined = marine data unavailable (degraded mode); null = no sea here (inland). */
  waves: { heightM: number | null; periodS: number | null } | undefined;
}

export interface Reason {
  code: string;
  message: string;
}
export interface Scored {
  activity: ActivityCode;
  score: number | null;
  reasons: Reason[];
}

export interface ScoringOptions {
  ignoreThunderstorms?: boolean;
  indoorAlwaysFirst?: boolean;
}

const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value)));
const isThunderstorm = (code: number) => code === 95 || code === 96 || code === 99;

function skiing(day: DayInput): Scored {
  let score = 10;
  const reasons: Reason[] = [];
  if (day.snowfallCm >= 20) {
    score += 50;
    reasons.push({
      code: 'HEAVY_SNOWFALL',
      message: `High snowfall expected (${day.snowfallCm} cm)`,
    });
  } else if (day.snowfallCm >= 2) {
    score += 25;
    reasons.push({ code: 'LIGHT_SNOWFALL', message: `Some fresh snow (${day.snowfallCm} cm)` });
  } else {
    reasons.push({ code: 'NO_FRESH_SNOW', message: 'No fresh snow' });
  }
  if (day.snowDepthM >= 0.5) {
    score += 25;
    reasons.push({
      code: 'DEEP_SNOW_COVER',
      message: `Deep snow cover (${Math.round(day.snowDepthM * 100)} cm)`,
    });
  } else if (day.snowDepthM === 0) {
    score -= 10;
    reasons.push({ code: 'NO_SNOW_COVER', message: 'No snow on the ground' });
  }
  if (day.temperatureMax <= 0) {
    score += 20;
    reasons.push({
      code: 'BELOW_FREEZING',
      message: `Below freezing (max ${day.temperatureMax} °C)`,
    });
  } else {
    score -= 20;
    reasons.push({
      code: 'ABOVE_FREEZING',
      message: `Above freezing (max ${day.temperatureMax} °C)`,
    });
  }
  if (day.rainMm > 5) {
    score -= 30;
    reasons.push({ code: 'HEAVY_RAIN', message: `Rain on the snow (${day.rainMm} mm)` });
  }
  return { activity: 'SKIING', score: clamp(score), reasons };
}

function surfing(day: DayInput): Scored {
  if (day.waves === undefined) {
    return {
      activity: 'SURFING',
      score: null,
      reasons: [
        { code: 'MARINE_DATA_UNAVAILABLE', message: 'Sea conditions are unavailable right now' },
      ],
    };
  }
  const { heightM, periodS } = day.waves;
  if (heightM === null || periodS === null) {
    return {
      activity: 'SURFING',
      score: 0,
      reasons: [{ code: 'NO_MARINE_DATA', message: 'No sea here' }],
    };
  }
  if (heightM > 4) {
    return {
      activity: 'SURFING',
      score: 5,
      reasons: [{ code: 'DANGEROUS_WAVES', message: `Dangerous waves (${heightM} m)` }],
    };
  }
  if (heightM < 0.5) {
    return {
      activity: 'SURFING',
      score: 10,
      reasons: [{ code: 'SMALL_WAVES', message: `Waves too small (${heightM} m)` }],
    };
  }
  const score = clamp(
    40 + Math.min(30, (heightM - 0.5) * 30) + (periodS >= 10 ? 25 : periodS >= 7 ? 10 : 0),
  );
  return {
    activity: 'SURFING',
    score,
    reasons: [
      score >= 60
        ? { code: 'GOOD_SWELL', message: `Good swell (${heightM} m, ${periodS} s)` }
        : { code: 'SMALL_WAVES', message: `Small waves (${heightM} m, ${periodS} s)` },
    ],
  };
}

function outdoor(day: DayInput): Scored {
  let score = 50;
  const reasons: Reason[] = [];
  if (day.weatherCode <= 1) {
    score += 25;
    reasons.push({ code: 'CLEAR_SKIES', message: 'Clear skies' });
  } else if (day.weatherCode === 45 || day.weatherCode === 48) {
    score -= 15;
    reasons.push({ code: 'FOG', message: 'Fog' });
  } else if (day.weatherCode <= 3) {
    reasons.push({ code: 'CLOUDY', message: 'Cloudy' });
  }
  if (day.rainMm > 0) {
    score -= Math.min(45, day.rainMm * 2.5);
    reasons.push(
      day.rainMm >= 10
        ? { code: 'HEAVY_RAIN', message: `Heavy rain (${day.rainMm} mm)` }
        : { code: 'LIGHT_RAIN', message: `Some rain (${day.rainMm} mm)` },
    );
  }
  if (day.temperatureMean >= 15 && day.temperatureMean <= 25) {
    score += 15;
    reasons.push({ code: 'PLEASANT_TEMPERATURE', message: `Pleasant (${day.temperatureMean} °C)` });
  } else if (day.temperatureMean < 5) {
    score -= 10;
    reasons.push({ code: 'COLD', message: `Cold (${day.temperatureMean} °C)` });
  } else if (day.temperatureMean > 30) {
    score -= 10;
    reasons.push({ code: 'HOT', message: `Hot (${day.temperatureMean} °C)` });
  }
  if (day.windMaxKmh > 40) {
    score -= 15;
    reasons.push({ code: 'STRONG_WIND', message: `Strong wind (${day.windMaxKmh} km/h)` });
  }
  if (reasons.length === 0) reasons.push({ code: 'CLOUDY', message: 'Unremarkable weather' });
  return { activity: 'OUTDOOR_SIGHTSEEING', score: clamp(score), reasons };
}

/** Q19: indoor sightseeing is "how good a day to be indoors": it rises as outdoors gets worse. */
function indoor(outdoorScore: number): Scored {
  return {
    activity: 'INDOOR_SIGHTSEEING',
    score: Math.max(20, Math.min(90, 100 - outdoorScore)),
    reasons: [
      outdoorScore < 50
        ? { code: 'POOR_OUTDOOR_CONDITIONS', message: 'A good day to be indoors' }
        : { code: 'GOOD_OUTDOOR_CONDITIONS', message: 'Better to be outside today' },
    ],
  };
}

const THUNDERSTORM: Reason = { code: 'THUNDERSTORM', message: 'Thunderstorm: unsafe outdoors' };

export function scoreDay(day: DayInput, options: ScoringOptions = {}): Scored[] {
  const outside = outdoor(day);
  const scored = [skiing(day), surfing(day), outside, indoor(outside.score ?? 0)];
  if (isThunderstorm(day.weatherCode) && !options.ignoreThunderstorms) {
    // Q13: a thunderstorm caps every outdoor activity, whatever else the weather does.
    for (const activity of scored.slice(0, 3)) {
      if (activity.score !== null) activity.score = Math.min(activity.score, 5);
      activity.reasons.unshift(THUNDERSTORM);
    }
    const indoors = scored[3];
    if (indoors) indoors.score = 90;
  }
  if (options.indoorAlwaysFirst && scored[3]) scored[3].score = 100;
  return scored;
}

export function band(score: number | null): string {
  if (score === null) return 'unknown';
  if (score >= 80) return 'excellent';
  if (score >= 60) return 'good';
  if (score >= 40) return 'fair';
  if (score >= 20) return 'poor';
  return 'unsuitable';
}

const ORDER: readonly ActivityCode[] = [
  'SKIING',
  'SURFING',
  'OUTDOOR_SIGHTSEEING',
  'INDOOR_SIGHTSEEING',
];

/** Q10: score, highest first; ties in the fixed order; `unknown` (null) last. */
export function rank(scored: Scored[]) {
  return [...scored]
    .sort((a, b) => {
      if (a.score === null || b.score === null) {
        if (a.score === b.score) return ORDER.indexOf(a.activity) - ORDER.indexOf(b.activity);
        return a.score === null ? 1 : -1;
      }
      return b.score - a.score || ORDER.indexOf(a.activity) - ORDER.indexOf(b.activity);
    })
    .map((item, index) => ({
      rank: index + 1,
      activity: item.activity,
      score: item.score,
      suitability: band(item.score),
      reasons: item.reasons,
    }));
}
