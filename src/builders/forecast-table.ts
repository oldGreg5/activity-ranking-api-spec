import { categoryOf, type WeatherFacts } from '../simulator/weather';

/**
 * Turns a Gherkin weather table into simulator facts:
 *
 *   | fresh snow  | 30 cm |
 *   | temperature | -4 °C |
 *
 * Strict on purpose: an unknown key, a wrong unit or a repeated key is a mistake in the spec,
 * and it fails the Given step (harness broken), never silently becomes "unremarkable".
 */

type NumericFact = Exclude<keyof WeatherFacts, 'weather'>;

const NUMERIC_KEYS: Record<string, { fact: NumericFact; unit: string }> = {
  temperature: { fact: 'temperatureC', unit: '°C' },
  'fresh snow': { fact: 'freshSnowCm', unit: 'cm' },
  'snow cover': { fact: 'snowCoverCm', unit: 'cm' },
  rain: { fact: 'rainMm', unit: 'mm' },
  wind: { fact: 'windKmh', unit: 'km/h' },
  waves: { fact: 'waveHeightM', unit: 'm' },
  'wave period': { fact: 'wavePeriodS', unit: 's' },
};

/** Plain names for common WMO codes. Anything else: write it as "label (WMO n)". */
const NAMED_WEATHER: Record<string, number> = {
  'clear skies': 0,
  'mainly clear': 1,
  'partly cloudy': 2,
  cloudy: 3,
  overcast: 3,
  fog: 45,
  drizzle: 53,
  'light rain': 61,
  rain: 63,
  'heavy rain': 65,
  'light snow': 71,
  snow: 73,
  'heavy snow': 75,
  thunderstorm: 95,
};

export function parseWeather(label: string): { code: number; label: string } {
  const explicit = /^(.+?)\s*\(WMO (\d+)\)$/.exec(label);
  const code = explicit ? Number(explicit[2]) : NAMED_WEATHER[label];
  if (code === undefined) {
    throw new Error(
      `Unknown weather "${label}". Use one of: ${Object.keys(NAMED_WEATHER).join(', ')}, ` +
        'or "description (WMO n)".',
    );
  }
  categoryOf(code); // throws for a code Open-Meteo does not use
  return { code, label };
}

export function parseQuantity(text: string, unit: string): number {
  const match = /^(-?\d+(?:\.\d+)?)\s*(\S+)$/.exec(text.trim());
  if (!match || match[2] !== unit) throw new Error(`Expected a value in ${unit}, got "${text}"`);
  return Number(match[1]);
}

/** Rows as `[key, value]` pairs (a two-column Gherkin table without a header). */
export function parseForecastTable(rows: readonly (readonly string[])[]): WeatherFacts {
  const facts: WeatherFacts = {};
  const seen = new Set<string>();
  for (const row of rows) {
    const [key, value, ...rest] = row.map((cell) => cell.trim());
    if (key === undefined || value === undefined || rest.length > 0) {
      throw new Error(
        `A weather row needs exactly two cells: | key | value |, got | ${row.join(' | ')} |`,
      );
    }
    if (seen.has(key)) throw new Error(`Weather "${key}" is stated twice`);
    seen.add(key);

    if (key === 'weather') {
      facts.weather = parseWeather(value);
      continue;
    }
    const numeric = NUMERIC_KEYS[key];
    if (!numeric) {
      throw new Error(
        `Unknown weather "${key}". Known: weather, ${Object.keys(NUMERIC_KEYS).join(', ')}`,
      );
    }
    facts[numeric.fact] = parseQuantity(value, numeric.unit);
  }
  return facts;
}
