import { assertEquals } from 'jsr:@std/assert@1';
import { createRateLimiter } from '../../_shared/rateLimit.ts';

Deno.test('rate limiter: allows `limit` hits per window per key', () => {
  let now = 0;
  const rl = createRateLimiter({ limit: 2, windowMs: 1000, maxKeys: 100, now: () => now });
  assertEquals([rl.limited('a'), rl.limited('a'), rl.limited('a'), rl.limited('b')], [false, false, true, false]);
  now = 1001;
  assertEquals(rl.limited('a'), false);
});

Deno.test('rate limiter: forgets idle keys once it tracks more than maxKeys', () => {
  let now = 0;
  const rl = createRateLimiter({ limit: 1, windowMs: 1000, maxKeys: 2, now: () => now });
  rl.limited('a');
  rl.limited('b');
  assertEquals(rl.size(), 2);
  now = 2000;
  rl.limited('c'); // 3 keys > 2: a and b are idle and dropped
  assertEquals(rl.size(), 1);
  rl.limited('d');
  rl.limited('e'); // 3 keys, none idle: all kept
  assertEquals(rl.size(), 3);
});

Deno.test('rate limiter: defaults to the real clock', () => {
  const rl = createRateLimiter({ limit: 1, windowMs: 60_000, maxKeys: 10 });
  assertEquals([rl.limited('a'), rl.limited('a')], [false, true]);
});
