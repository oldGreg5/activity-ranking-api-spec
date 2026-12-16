/**
 * The simulator's weather model.
 *
 * A scenario states only the facts that matter to it ("30 cm of fresh snow at -4 °C"). Everything
 * else comes from an UNREMARKABLE day. `resolveDay` then fills in the companions a real forecast
 * would have, so the data stays coherent: a "heavy rain" day has rain in it, a day with 20 mm of
 * rain is not "clear skies", and so on. Coherent data matters because an implementation may read
 * the weather code, the rain amount, or both, and must see the same story either way.
 */

/** What a scenario may state about a day. Units are the ones the Gherkin uses. */
export interface WeatherFacts {
  weather?: { code: number; label: string };
  temperatureC?: number;
  freshSnowCm?: number;
  snowCoverCm?: number;
  rainMm?: number;
  windKmh?: number;
  waveHeightM?: number;
  wavePeriodS?: number;
}

/** A fully resolved day. Every Open-Meteo daily variable the simulator serves is derived from it. */
export interface DayWeather {
  weatherCode: number;
  /** Daily mean. The daily max and min are 2 °C either side. */
  temperatureC: number;
  freshSnowCm: number;
  snowCoverCm: number;
  rainMm: number;
  windKmh: number;
  cloudCoverPct: number;
  sunshineHours: number;
  visibilityM: number;
  /** Used only for coastal places; inland places get `null` marine data, as Open-Meteo does. */
  waveHeightM: number;
  wavePeriodS: number;
}

/** Mild, dry, cloudy, light wind, no snow, a small swell: nothing that favours any activity. */
export const UNREMARKABLE_DAY: Readonly<DayWeather> = Object.freeze({
  weatherCode: 3,
  temperatureC: 12,
  freshSnowCm: 0,
  snowCoverCm: 0,
  rainMm: 0,
  windKmh: 10,
  cloudCoverPct: 85,
  sunshineHours: 1,
  visibilityM: 24_000,
  waveHeightM: 0.8,
  wavePeriodS: 7,
});

type Category = 'clear' | 'partly-cloudy' | 'overcast' | 'fog' | 'rain' | 'snow' | 'thunderstorm';

/** WMO weather interpretation codes, as used by Open-Meteo's `weather_code`. */
export function categoryOf(code: number): Category {
  if (code === 0 || code === 1) return 'clear';
  if (code === 2) return 'partly-cloudy';
  if (code === 3) return 'overcast';
  if (code === 45 || code === 48) return 'fog';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code === 95 || code === 96 || code === 99) return 'thunderstorm';
  throw new Error(`${code} is not a WMO weather code that Open-Meteo uses`);
}

/** Typical amount for a precipitation code, used only when the scenario does not state one. */
const TYPICAL_RAIN_MM: Record<number, number> = {
  51: 0.5,
  53: 1,
  55: 2,
  56: 1,
  57: 2,
  61: 2,
  63: 8,
  65: 20,
  66: 2,
  67: 10,
  80: 2,
  81: 8,
  82: 25,
};
const TYPICAL_SNOW_CM: Record<number, number> = { 71: 2, 73: 8, 75: 20, 77: 1, 85: 5, 86: 15 };

/** The code a forecast would carry for a day with this much precipitation and no stated weather. */
function inferredCode(freshSnowCm: number, rainMm: number): number {
  if (freshSnowCm > 0) return freshSnowCm < 2 ? 71 : freshSnowCm < 8 ? 73 : 75;
  if (rainMm > 0) return rainMm < 2.5 ? 61 : rainMm < 10 ? 63 : 65;
  return UNREMARKABLE_DAY.weatherCode;
}

export function resolveDay(facts: WeatherFacts): DayWeather {
  const stated = <K extends keyof DayWeather>(key: K, value: DayWeather[K] | undefined) =>
    value === undefined ? {} : { [key]: value };
  const day: DayWeather = {
    ...UNREMARKABLE_DAY,
    ...stated('temperatureC', facts.temperatureC),
    ...stated('freshSnowCm', facts.freshSnowCm),
    ...stated('snowCoverCm', facts.snowCoverCm),
    ...stated('rainMm', facts.rainMm),
    ...stated('windKmh', facts.windKmh),
    ...stated('waveHeightM', facts.waveHeightM),
    ...stated('wavePeriodS', facts.wavePeriodS),
  };

  const code = facts.weather?.code ?? inferredCode(day.freshSnowCm, day.rainMm);
  day.weatherCode = code;

  // Companions: only fill what the scenario did not state.
  switch (categoryOf(code)) {
    case 'clear':
      Object.assign(day, { cloudCoverPct: 5, sunshineHours: 7 });
      break;
    case 'partly-cloudy':
      Object.assign(day, { cloudCoverPct: 40, sunshineHours: 4 });
      break;
    case 'overcast':
      break; // the unremarkable day is already overcast
    case 'fog':
      Object.assign(day, { cloudCoverPct: 100, sunshineHours: 0, visibilityM: 200 });
      break;
    case 'rain':
      Object.assign(day, { cloudCoverPct: 100, sunshineHours: 0.5 });
      if (facts.rainMm === undefined) day.rainMm = TYPICAL_RAIN_MM[code] ?? 5;
      break;
    case 'snow':
      Object.assign(day, { cloudCoverPct: 100, sunshineHours: 0 });
      if (facts.freshSnowCm === undefined) day.freshSnowCm = TYPICAL_SNOW_CM[code] ?? 5;
      break;
    case 'thunderstorm':
      Object.assign(day, { cloudCoverPct: 100, sunshineHours: 0 });
      if (facts.rainMm === undefined) day.rainMm = 10;
      if (facts.windKmh === undefined) day.windKmh = 40;
      break;
  }
  return day;
}
