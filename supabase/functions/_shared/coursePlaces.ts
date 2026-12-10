// Fills in the town for cached courses that have none. OpenStreetMap golf courses found by
// "Courses near me" rarely carry an address, so search results showed no place under the name.
// Lookups use Nominatim reverse geocoding, whose policy allows one request a second: they run
// after the response (EdgeRuntime.waitUntil), one at a time, a few per search, and the result is
// saved so each course is looked up once. https://operations.osmfoundation.org/policies/nominatim/

import type { Place } from './courseProvider.ts';

export type { Place };

export interface PlaceRow {
  id: number;
  city: string | null;
  region: string | null;
  center_lat: number;
  center_lng: number;
}

export interface PlaceFillerOptions {
  lookup: (lat: number, lng: number) => Promise<Place | null>;
  save: (row: PlaceRow, place: Place) => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
  /** Pause after each lookup (Nominatim: at most one request a second). */
  gapMs: () => number;
  /** Most lookups started by one search. */
  max?: number;
  /** Size at which the per-isolate "already tried" set is cleared. */
  triedLimit?: number;
}

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function createPlaceFiller(opts: PlaceFillerOptions) {
  const { lookup, save, sleep = delay, gapMs, max = 10, triedLimit = 5000 } = opts;
  // Courses already looked up by this isolate (found or not), so rural courses with no town
  // aren't looked up on every search. Resets on cold start, like the rate limiter.
  const tried = new Set<number>();
  // One queue per isolate, so overlapping searches never call Nominatim in parallel.
  let queue: Promise<void> = Promise.resolve();

  return {
    /** Queues lookups for rows without a city; resolves when the queue is empty. */
    fill(rows: PlaceRow[]): Promise<void> {
      if (tried.size >= triedLimit) tried.clear();
      const todo = rows.filter((r) => r.city === null && !tried.has(r.id)).slice(0, max);
      for (const r of todo) tried.add(r.id);
      queue = queue.then(async () => {
        for (const r of todo) {
          try {
            const place = await lookup(r.center_lat, r.center_lng);
            if (place?.city) await save(r, place);
          } catch (err) {
            console.error('course place lookup failed:', (err as Error).message);
          }
          await sleep(gapMs());
        }
      });
      return queue;
    },
  };
}
