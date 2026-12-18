import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { OverpassError, overpassQuery, qlString, regexEscape } from '../../_shared/overpass.ts';

import { type Call, fakeFetch, json } from '../helpers/fakeFetch.ts';
const opts = { endpoints: ['https://a.test/i', 'https://b.test/i', 'https://c.test/i'], backoffMs: [1, 1, 1] };

Deno.test('overpass: posts data= with User-Agent and returns elements', async () => {
  const calls: Call[] = [];
  const els = await overpassQuery('[out:json];node(1);out;', { ...opts, fetch: fakeFetch([json({ elements: [{ type: 'node', id: 1 }] })], calls) });
  assertEquals(els.length, 1);
  assertEquals(calls[0].url, 'https://a.test/i');
  assertEquals(calls[0].init?.method, 'POST');
  assertEquals(calls[0].init?.body, 'data=' + encodeURIComponent('[out:json];node(1);out;'));
  assertEquals((calls[0].init?.headers as Record<string, string>)['User-Agent'], 'ClubSense/1.2 (clubsensesupport@gmail.com)');
});

Deno.test('overpass: retries the first endpoint, then the mirrors, on 429/5xx and runtime-error remarks', async () => {
  const calls: Call[] = [];
  const els = await overpassQuery('q', {
    ...opts,
    fetch: fakeFetch([
      () => new Response('busy', { status: 429 }),
      () => new Response('oops', { status: 504 }),
      json({ elements: [], remark: 'runtime error: Query timed out in "query" at line 1' }),
      json({ elements: [{ type: 'way', id: 2 }] }),
    ], calls),
  });
  assertEquals(els.map((e) => e.id), [2]);
  assertEquals(calls.map((c) => c.url), ['https://a.test/i', 'https://a.test/i', 'https://b.test/i', 'https://c.test/i']);
});

Deno.test('overpass: 400 fails immediately', async () => {
  const calls: Call[] = [];
  const err = await assertRejects(
    () => overpassQuery('bad', { ...opts, fetch: fakeFetch([() => new Response('parse error', { status: 400 })], calls) }),
    OverpassError,
  );
  assertEquals(err.status, 400);
  assertEquals(calls.length, 1);
});

Deno.test('overpass: a server that refuses us (403/406) is skipped for the mirrors, not retried or fatal', async () => {
  // Production 2026-12-18: overpass-api.de answered Supabase with 406 and the mirrors were never tried.
  const calls: Call[] = [];
  const els = await overpassQuery('q', {
    ...opts,
    fetch: fakeFetch([
      () => new Response('<h1>406 Not Acceptable</h1>', { status: 406 }),
      json({ elements: [{ type: 'way', id: 3 }] }),
    ], calls),
  });
  assertEquals(els.map((e) => e.id), [3]);
  assertEquals(calls.map((c) => c.url), ['https://a.test/i', 'https://b.test/i']);
});

Deno.test('overpass: when every server refuses, the error names the last one', async () => {
  const calls: Call[] = [];
  const err = await assertRejects(
    () => overpassQuery('q', {
      ...opts,
      fetch: fakeFetch([
        () => new Response('no', { status: 406 }),
        () => new Response('no', { status: 403 }),
        () => new Response('no', { status: 406 }),
      ], calls),
    }),
    OverpassError,
    'Overpass HTTP 406 from c.test',
  );
  assertEquals(err.retryable, true);
  assertEquals(calls.map((c) => c.url), ['https://a.test/i', 'https://b.test/i', 'https://c.test/i']);
});

Deno.test('overpass: gives up after 4 attempts', async () => {
  const calls: Call[] = [];
  await assertRejects(
    () => overpassQuery('q', { ...opts, fetch: fakeFetch([() => new Response('', { status: 503 })], calls) }),
    OverpassError,
  );
  assertEquals(calls.length, 4);
});

Deno.test('overpass: timeout aborts and retries', async () => {
  let n = 0;
  const f = ((_url: string, init?: RequestInit) => {
    n++;
    if (n === 1) {
      return new Promise<Response>((_res, rej) => {
        init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
      });
    }
    return Promise.resolve(new Response(JSON.stringify({ elements: [] })));
  }) as typeof fetch;
  const els = await overpassQuery('q', { ...opts, timeoutMs: 20, fetch: f });
  assertEquals(els, []);
  assertEquals(n, 2);
});

Deno.test('QL escaping', () => {
  assertEquals(regexEscape('St. Andrews (Old)'), 'St\\. Andrews \\(Old\\)');
  assertEquals(qlString('a"b\\c'), 'a\\"b\\\\c');
});

import { DEFAULT_OVERPASS_ENDPOINTS, getOverpassEndpoints } from '../../_shared/overpass.ts';

Deno.test('getOverpassEndpoints: comma list from env, else the defaults', () => {
  const saved = Deno.env.get('OVERPASS_ENDPOINTS');
  try {
    endpointsFromEnv();
  } finally {
    if (saved === undefined) Deno.env.delete('OVERPASS_ENDPOINTS');
    else Deno.env.set('OVERPASS_ENDPOINTS', saved);
  }
});

function endpointsFromEnv() {
  Deno.env.set('OVERPASS_ENDPOINTS', ' https://x.test/i , ,https://y.test/i');
  assertEquals(getOverpassEndpoints(), ['https://x.test/i', 'https://y.test/i']);
  Deno.env.set('OVERPASS_ENDPOINTS', ' ');
  assertEquals(getOverpassEndpoints(), DEFAULT_OVERPASS_ENDPOINTS);
  Deno.env.delete('OVERPASS_ENDPOINTS');
  assertEquals(getOverpassEndpoints(), DEFAULT_OVERPASS_ENDPOINTS);
}

Deno.test('overpass: missing elements -> []; network errors are retried and reported', async () => {
  assertEquals(await overpassQuery('q', { ...opts, fetch: fakeFetch([json({})], []) }), []);
  const failing = (() => Promise.reject(new TypeError('connection reset'))) as typeof fetch;
  await assertRejects(() => overpassQuery('q', { ...opts, fetch: failing }), OverpassError, 'Overpass network error: connection reset');
});

Deno.test('overpass: no budget left -> fails without a request; backoff past the budget stops early', async () => {
  const calls: Call[] = [];
  await assertRejects(() => overpassQuery('q', { ...opts, budgetMs: 0, fetch: fakeFetch([json({})], calls) }), OverpassError, 'Overpass unavailable');
  assertEquals(calls.length, 0);
  await assertRejects(() => overpassQuery('q', { ...opts, budgetMs: 50, backoffMs: [10_000], fetch: fakeFetch([json({}, 503)], calls) }), OverpassError, 'Overpass HTTP 503');
  assertEquals(calls.length, 1);
});

Deno.test('overpass: empty backoff schedule retries immediately; unreadable error body still reports the status', async () => {
  const calls: Call[] = [];
  await assertRejects(() => overpassQuery('q', { ...opts, backoffMs: [], fetch: fakeFetch([json({}, 503)], calls) }), OverpassError);
  assertEquals(calls.length, 4);
  const broken = () => new Response(new ReadableStream({ start(c) { c.error(new Error('boom')); } }), { status: 400 });
  await assertRejects(() => overpassQuery('q', { ...opts, fetch: fakeFetch([broken], []) }), OverpassError, 'Overpass HTTP 400: ');
});

Deno.test('overpass: an empty result with any remark is a failure to retry, not "nothing here"', async () => {
  const calls: Call[] = [];
  const els = await overpassQuery('q', {
    ...opts,
    fetch: fakeFetch([
      json({ elements: [], remark: 'runtime remark: Timeout while waiting for a free slot' }),
      json({ elements: [{ type: 'way', id: 3 }] }),
    ], calls),
  });
  assertEquals([els.map((e) => e.id), calls.length], [[3], 2]);
  // Results that come with a non-error remark are still used.
  const withNote = await overpassQuery('q', { ...opts, fetch: fakeFetch([json({ elements: [{ type: 'way', id: 4 }], remark: 'note' })], []) });
  assertEquals(withNote.map((e) => e.id), [4]);
  await assertRejects(
    () => overpassQuery('q', { ...opts, fetch: fakeFetch([json({ elements: [], remark: 'odd' })], []) }),
    OverpassError,
    'Overpass remark: odd',
  );
});
