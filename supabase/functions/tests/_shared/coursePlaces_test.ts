import { assertEquals } from 'jsr:@std/assert@1';
import { createPlaceFiller, type Place, type PlaceRow } from '../../_shared/coursePlaces.ts';
import { quiet } from '../helpers/fake.ts';

const row = (id: number, city: string | null = null, region: string | null = null): PlaceRow =>
  ({ id, city, region, center_lat: id, center_lng: -id });

function setup(opts: { places?: Record<number, Place | null | Error>; max?: number; triedLimit?: number } = {}) {
  const log: string[] = [];
  const saved: [number, Place][] = [];
  const filler = createPlaceFiller({
    lookup: (lat) => {
      log.push(`lookup ${lat}`);
      const p = opts.places?.[lat];
      return p instanceof Error ? Promise.reject(p) : Promise.resolve(p === undefined ? { city: `Town${lat}`, region: 'XX', country: 'US' } : p);
    },
    save: (r, place) => {
      saved.push([r.id, place]);
      return Promise.resolve();
    },
    sleep: (ms) => {
      log.push(`sleep ${ms}`);
      return Promise.resolve();
    },
    gapMs: () => 1100,
    max: opts.max,
    triedLimit: opts.triedLimit,
  });
  return { filler, log, saved };
}

Deno.test('place filler: looks up only rows without a city, one at a time with a gap after each', async () => {
  const { filler, log, saved } = setup();
  await filler.fill([row(1), row(2, 'Has City'), row(3)]);
  assertEquals(log, ['lookup 1', 'sleep 1100', 'lookup 3', 'sleep 1100']);
  assertEquals(saved.map(([id]) => id), [1, 3]);
});

Deno.test('place filler: each course is tried once per isolate, and at most `max` per call', async () => {
  const { filler, log } = setup({ max: 2 });
  await filler.fill([row(1), row(2), row(3)]);
  await filler.fill([row(1), row(2), row(3)]);
  assertEquals(log.filter((l) => l.startsWith('lookup')), ['lookup 1', 'lookup 2', 'lookup 3']);
  assertEquals(await filler.fill([row(1)]), undefined);
});

Deno.test('place filler: the tried set is cleared once it passes the limit', async () => {
  const { filler, log } = setup({ triedLimit: 2 });
  await filler.fill([row(1), row(2), row(3)]);
  await filler.fill([row(1)]);
  assertEquals(log.filter((l) => l.startsWith('lookup')), ['lookup 1', 'lookup 2', 'lookup 3', 'lookup 1']);
});

Deno.test('place filler: overlapping calls run in sequence, never in parallel', async () => {
  const order: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const filler = createPlaceFiller({
    lookup: async (lat) => {
      order.push(`start ${lat}`);
      if (lat === 1) await gate;
      order.push(`end ${lat}`);
      return null;
    },
    save: () => Promise.resolve(),
    sleep: () => Promise.resolve(),
    gapMs: () => 0,
  });
  const a = filler.fill([row(1)]);
  const b = filler.fill([row(2)]);
  await Promise.resolve();
  release();
  await Promise.all([a, b]);
  assertEquals(order, ['start 1', 'end 1', 'start 2', 'end 2']);
});

Deno.test('place filler: no city found -> nothing saved; lookup or save errors are logged and skipped', async () => {
  const { filler, saved } = setup({ places: { 1: null, 2: { city: null, region: 'IA', country: 'US' }, 3: new Error('HTTP 429') } });
  const logged: string[] = [];
  const keep = console.error;
  console.error = (...a: unknown[]) => logged.push(a.join(' '));
  try {
    await filler.fill([row(1), row(2), row(3), row(4)]);
  } finally {
    console.error = keep;
  }
  assertEquals(saved.map(([id]) => id), [4]);
  assertEquals(logged, ['course place lookup failed: HTTP 429']);

  const failing = createPlaceFiller({
    lookup: () => Promise.resolve({ city: 'X', region: null, country: null }),
    save: () => Promise.reject(new Error('db down')),
    sleep: () => Promise.resolve(),
    gapMs: () => 0,
  });
  await quiet(() => failing.fill([row(9)]));
});
