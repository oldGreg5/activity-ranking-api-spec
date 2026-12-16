import type { Outcome } from './client/api-client';
import type { SimPlace } from './simulator/types';

/**
 * What one scenario has set up and observed. A fresh World is created for every test (a
 * test-scoped fixture), so nothing leaks from one scenario into the next.
 */
export class World {
  /** Places the Given steps set up, by name (the first one set up wins). */
  readonly places = new Map<string, SimPlace>();
  /** The place the weather Given steps are about: the last one set up. */
  place?: SimPlace;
  /** What the scenario said about the weather, for failure messages: "fresh snow 30 cm, …". */
  readonly stated = new Map<number | 'every', string>();

  /** What the When step observed: a response or a transport error. */
  outcome?: Outcome;
  /** The exact text a search sent (for "asked for exactly that text"). */
  sentText?: string;
  /** When the request was sent and answered: "today" may be either side of midnight. */
  sentAt?: Date;
  answeredAt?: Date;

  remember(place: SimPlace): void {
    if (!this.places.has(place.record.name)) this.places.set(place.record.name, place);
    this.place = place;
  }

  placeNamed(name: string): SimPlace {
    const place = this.places.get(name);
    if (!place) throw new Error(`"${name}" was not set up by a Given step in this scenario`);
    return place;
  }

  currentPlace(): SimPlace {
    if (!this.place) throw new Error('Set up a place (a Given step) before its weather');
    return this.place;
  }

  /** "given: fresh snow 30 cm, temperature -4 °C" for day n, or "" when nothing was stated. */
  statedWeather(day: number): string {
    const parts = [this.stated.get('every'), this.stated.get(day)].filter(Boolean);
    return parts.length > 0 ? ` (given: ${parts.join(', ')})` : '';
  }
}
