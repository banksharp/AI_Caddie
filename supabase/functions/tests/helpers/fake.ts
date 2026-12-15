// Fake network for handler tests. Importing this module replaces globalThis.fetch with a
// dispatcher, so the real supabase-js, Anthropic SDK and App Store calls in the code under test
// hit `route()` instead of the internet. Unrouted requests fail the test loudly.

export const SUPABASE_URL = 'http://supabase.test';

Deno.env.set('SUPABASE_URL', SUPABASE_URL);
Deno.env.set('SUPABASE_ANON_KEY', 'anon-key');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service-key');
Deno.env.set('ANTHROPIC_API_KEY', 'test-key');

export interface Req {
  method: string;
  url: URL;
  /** Path with the Supabase prefix removed, e.g. '/rest/v1/profiles'. */
  path: string;
  headers: Headers;
  body: unknown;
}

export type Route = (r: Req) => Response | undefined | Promise<Response | undefined>;

let route: Route = () => undefined;
export const calls: Req[] = [];

/** Sets the routes for the next requests and clears the call log. */
export function serve(r: Route) {
  route = r;
  calls.length = 0;
}

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const text = request.body ? await request.text() : '';
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch { /* keep text */ }
  const r: Req = {
    method: request.method,
    url,
    path: url.origin === SUPABASE_URL ? url.pathname : url.origin + url.pathname,
    headers: request.headers,
    body,
  };
  calls.push(r);
  const res = await route(r);
  if (!res) throw new Error(`unrouted request: ${r.method} ${url.href}`);
  return res;
}) as typeof fetch;

export const json = (body: unknown, status = 200) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

export const USER_ID = '11111111-2222-3333-4444-555555555555';

/** Supabase auth: the token 'good' is USER_ID, 'user-<id>' is that id; anything else is rejected. */
export const authRoute: Route = (r) => {
  if (r.path !== '/auth/v1/user') return undefined;
  const token = r.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
  const id = token === 'good' ? USER_ID : token.startsWith('user-') ? token.slice(5) : null;
  return id
    ? json({ id, aud: 'authenticated', role: 'authenticated', email: 'u@test.dev' })
    : json({ code: 401, msg: 'invalid JWT' }, 401);
};

/** Tries each route in order. */
export const routes = (...rs: Route[]): Route => async (r) => {
  for (const x of rs) {
    const res = await x(r);
    if (res) return res;
  }
  return undefined;
};

/** Matches `METHOD /path` exactly (e.g. 'GET /rest/v1/profiles'). */
export const on = (key: string, fn: (r: Req) => Response | Promise<Response>): Route => (r) =>
  `${r.method} ${r.path}` === key ? fn(r) : undefined;

/** A PostgREST error response. */
export const pgError = (message: string, code = 'XX000', status = 400) =>
  json({ code, message, details: null, hint: null }, status);

/** Builds a request to a handler. */
export function request(body?: unknown, opts: { auth?: string | null; method?: string; headers?: Record<string, string>; raw?: string; url?: string } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...opts.headers };
  const auth = opts.auth === undefined ? 'good' : opts.auth;
  if (auth) headers.Authorization = `Bearer ${auth}`;
  const method = opts.method ?? 'POST';
  return new Request(opts.url ?? 'http://fn.test/', {
    method,
    headers,
    body: method === 'GET' || method === 'OPTIONS' ? undefined : opts.raw ?? JSON.stringify(body ?? {}),
  });
}

export async function read(res: Response) {
  const text = await res.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch { /* text */ }
  return { status: res.status, body: body as Record<string, unknown> & unknown[] };
}

/** Runs fn with console.error/warn/log silenced (handlers log expected failures). */
export async function quiet<T>(fn: () => Promise<T>): Promise<T> {
  const saved = [console.error, console.warn, console.log];
  console.error = console.warn = console.log = () => {};
  try {
    return await fn();
  } finally {
    [console.error, console.warn, console.log] = saved;
  }
}

/** The caller's profile row (single-object read), or a not-found error when null. */
export const profileRoute = (profile: Record<string, unknown> | null): Route =>
  on('GET /rest/v1/profiles', () => (profile ? json(profile) : pgError('no rows', 'PGRST116', 406)));

/** consume_ai_request RPC (daily AI quota): true = allowed, false = over the limit, or a raw response. */
export const aiQuotaRoute = (result: boolean | Response = true): Route =>
  on('POST /rest/v1/rpc/consume_ai_request', () => (result instanceof Response ? result : json(result)));

export const future = () => new Date(Date.now() + 86_400_000).toISOString();
export const subscriber = (clubs: Record<string, unknown> = { Driver: 250, '7-Iron': 155, PW: 120 }) =>
  ({ id: USER_ID, clubs, subscription_expires_at: future() });

/** Anthropic Messages API returning `text` with the given stop reason. */
export const anthropicRoute = (text: string, stopReason = 'end_turn'): Route =>
  on('POST https://api.anthropic.com/v1/messages', () =>
    json({
      id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-5',
      content: text ? [{ type: 'text', text }] : [], stop_reason: stopReason,
      usage: { input_tokens: 1, output_tokens: 1 },
    }));
