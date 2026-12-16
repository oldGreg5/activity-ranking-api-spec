import type { DayWeather } from './weather';

/**
 * The Open-Meteo daily variables the simulator serves, with the units Open-Meteo reports
 * (recorded 15 Dec 2026). Anything not listed here is a simulator gap: the simulator answers 501
 * rather than invent data, because it cannot tell an unmodelled variable from an invalid one.
 *
 * Unit traps reproduced on purpose: snowfall is in **cm**, snow depth in **m**, sunshine in **s**.
 *
 * Deliberately NOT modelled: `swell_wave_peak_period_max`. Real Open-Meteo returns it for only
 * 3 days at Newquay and for no day at all at Apia (unit "undefined"), so it is regional, not
 * global. Asking for it is a simulator gap: a loud 501, which is the right signal.
 */

export interface DailyVariable {
  unit: string;
  value: (day: DayWeather) => number;
}

const round = (value: number, places = 2): number => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

/** Open-Meteo: 7 cm of snow ≈ 10 mm of water. precipitation = rain + showers + snow water. */
const snowWaterMm = (day: DayWeather) => (day.freshSnowCm * 10) / 7;
const precipitationMm = (day: DayWeather) => day.rainMm + snowWaterMm(day);

export const FORECAST_DAILY: Readonly<Record<string, DailyVariable>> = {
  weather_code: { unit: 'wmo code', value: (d) => d.weatherCode },
  temperature_2m_max: { unit: '°C', value: (d) => round(d.temperatureC + 2, 1) },
  temperature_2m_min: { unit: '°C', value: (d) => round(d.temperatureC - 2, 1) },
  temperature_2m_mean: { unit: '°C', value: (d) => round(d.temperatureC, 1) },
  apparent_temperature_max: { unit: '°C', value: (d) => round(d.temperatureC + 1, 1) },
  apparent_temperature_min: { unit: '°C', value: (d) => round(d.temperatureC - 3, 1) },
  precipitation_sum: { unit: 'mm', value: (d) => round(precipitationMm(d)) },
  rain_sum: { unit: 'mm', value: (d) => round(d.rainMm) },
  showers_sum: { unit: 'mm', value: () => 0 },
  snowfall_sum: { unit: 'cm', value: (d) => round(d.freshSnowCm) },
  precipitation_hours: {
    unit: 'h',
    value: (d) =>
      precipitationMm(d) > 0 ? Math.min(24, Math.ceil(precipitationMm(d) / 2) + 2) : 0,
  },
  precipitation_probability_max: { unit: '%', value: (d) => (precipitationMm(d) > 0 ? 90 : 5) },
  wind_speed_10m_max: { unit: 'km/h', value: (d) => round(d.windKmh, 1) },
  wind_gusts_10m_max: { unit: 'km/h', value: (d) => round(d.windKmh * 1.6, 1) },
  wind_direction_10m_dominant: { unit: '°', value: () => 240 },
  sunshine_duration: { unit: 's', value: (d) => round(d.sunshineHours * 3600) },
  daylight_duration: { unit: 's', value: () => 9 * 3600 },
  cloud_cover_mean: { unit: '%', value: (d) => d.cloudCoverPct },
  uv_index_max: { unit: '', value: (d) => (d.sunshineHours >= 5 ? 3 : 1) },
  snow_depth_max: { unit: 'm', value: (d) => round(d.snowCoverCm / 100) },
  visibility_mean: { unit: 'm', value: (d) => d.visibilityM },
};

export const MARINE_DAILY: Readonly<Record<string, DailyVariable>> = {
  wave_height_max: { unit: 'm', value: (d) => round(d.waveHeightM) },
  wave_period_max: { unit: 's', value: (d) => round(d.wavePeriodS) },
  wave_direction_dominant: { unit: '°', value: () => 270 },
  swell_wave_height_max: { unit: 'm', value: (d) => round(d.waveHeightM * 0.8) },
  swell_wave_period_max: { unit: 's', value: (d) => round(d.wavePeriodS) },
  swell_wave_direction_dominant: { unit: '°', value: () => 270 },
  wind_wave_height_max: { unit: 'm', value: (d) => round(d.waveHeightM * 0.3) },
  wind_wave_period_max: { unit: 's', value: (d) => round(d.wavePeriodS * 0.5) },
  wind_wave_direction_dominant: { unit: '°', value: () => 250 },
};
