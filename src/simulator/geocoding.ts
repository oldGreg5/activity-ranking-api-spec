import { answer, gap, upstreamError, type HandlerResult, type SimPlace } from './types';

/**
 * Open-Meteo geocoding, as observed on 13–17 Dec 2026:
 *  - `name` is trimmed; under 2 characters returns no results;
 *  - matching is a prefix of the WHOLE name (`Mile House` does not find "100 Mile House"),
 *    ignoring case and accents (ł counts as l: "Łódź" finds "Lodz"), treating both apostrophes
 *    (' and ’) and hyphen/space alike;
 *  - results keep the upstream relevance order (here: the order places were programmed);
 *  - `count` defaults to 10, must be 1–100;
 *  - no match → 200 with NO `results` key at all;
 *  - `/v1/get?id=` of an unknown id → 400 "Location ID not found." (not 404).
 *
 * Not modelled (and so not promised): the extra matches upstream sometimes adds, e.g. `ork` →
 * Cork, probably through alternate names. A nightly drift check watches that behaviour.
 */

/** Simulated processing time. Real values vary; tests never depend on them. */
const GENERATION_TIME_MS = 0.5;

export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '') // drop accents: "São" → "Sao"
    .toLowerCase()
    .replace(/ł/g, 'l') // no accent mark to drop: "Łódź" → "lodz", as Open-Meteo matches it
    .replace(/[’‘`´]/g, "'") // curly and other apostrophes → '
    .replace(/-/g, ' ') // "Val-d'Isère" matches "Val d'Isère"
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesPrefix(placeName: string, query: string): boolean {
  return fold(placeName).startsWith(fold(query));
}

function unsupported(params: URLSearchParams): string | undefined {
  const language = params.get('language');
  if (language !== null && language !== 'en') return `language=${language} (only English names)`;
  const format = params.get('format');
  if (format !== null && format !== 'json') return `format=${format} (only JSON)`;
  if (params.has('countryCode')) return 'countryCode filtering';
  return undefined;
}

export function handleSearch(params: URLSearchParams, places: readonly SimPlace[]): HandlerResult {
  const notModelled = unsupported(params);
  if (notModelled) return gap(`geocoding /v1/search with ${notModelled} is not modelled`);

  const rawName = params.get('name');
  if (rawName === null) {
    return upstreamError(
      "No value found (expected type 'String') at path 'name'. No String was found at 'name'.",
    );
  }

  const rawCount = params.get('count');
  const count = rawCount === null ? 10 : Number(rawCount);
  if (!Number.isInteger(count))
    return gap(`geocoding count=${rawCount} (not an integer) is not modelled`);
  if (count < 1 || count > 100) return upstreamError('Parameter count must be between 1 and 100.');

  const name = rawName.trim();
  const results =
    name.length < 2
      ? []
      : places
          .filter((place) => matchesPrefix(place.record.name, name))
          .slice(0, count)
          .map((place) => place.record);

  return answer(
    200,
    results.length > 0
      ? { results, generationtime_ms: GENERATION_TIME_MS }
      : { generationtime_ms: GENERATION_TIME_MS },
  );
}

export function handleGet(params: URLSearchParams, places: readonly SimPlace[]): HandlerResult {
  const rawId = params.get('id');
  if (rawId === null || !/^\d+$/.test(rawId)) {
    return gap(`geocoding /v1/get with id=${String(rawId)} is not modelled`);
  }
  const place = places.find((candidate) => candidate.record.id === Number(rawId));
  return place ? answer(200, place.record) : upstreamError('Location ID not found.');
}
