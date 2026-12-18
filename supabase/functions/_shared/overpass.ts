// Overpass API client with endpoint fallback, per-request timeout, and retry with backoff.
// Public Overpass instances are shared, rate-limited infrastructure: keep queries small,
// cache results (courses are fetched once and stored in Postgres), and back off on 429.

export const USER_AGENT = 'ClubSense/1.2 (clubsensesupport@gmail.com)';

export const DEFAULT_OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const BACKOFF_MS = [500, 1500, 4000];
const MAX_ATTEMPTS = 4;

export class OverpassError extends Error {
  constructor(message: string, readonly status: number | null, readonly retryable: boolean) {
    super(message);
    this.name = 'OverpassError';
  }
}

export interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
  bounds?: { minlat: number; minlon: number; maxlat: number; maxlon: number };
  center?: { lat: number; lon: number };
  geometry?: ({ lat: number; lon: number } | null)[];
  nodes?: number[];
  members?: {
    type: 'node' | 'way' | 'relation';
    ref: number;
    role: string;
    lat?: number;
    lon?: number;
    geometry?: ({ lat: number; lon: number } | null)[];
  }[];
}

export interface OverpassOptions {
  /** Per-request timeout. Default 30s. */
  timeoutMs?: number;
  /** Total time budget across retries. Default 60s. */
  budgetMs?: number;
  /** Overrides the endpoint list (else env OVERPASS_ENDPOINTS, else defaults). */
  endpoints?: string[];
  /** For tests. */
  fetch?: typeof fetch;
  /** For tests: backoff schedule in ms. */
  backoffMs?: number[];
}

export function getOverpassEndpoints(): string[] {
  const list = (Deno.env.get('OVERPASS_ENDPOINTS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return list.length ? list : DEFAULT_OVERPASS_ENDPOINTS;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs an Overpass QL query and returns its `elements`. Throws OverpassError. */
export async function overpassQuery(ql: string, opts: OverpassOptions = {}): Promise<OverpassElement[]> {
  const endpoints = opts.endpoints ?? getOverpassEndpoints();
  const timeoutMs = opts.timeoutMs ?? 30_000;
  const budgetMs = opts.budgetMs ?? 60_000;
  const backoff = opts.backoffMs ?? BACKOFF_MS;
  const doFetch = opts.fetch ?? fetch;
  const started = Date.now();
  let lastError: OverpassError = new OverpassError('Overpass unavailable', null, true);

  // Servers that refused us (403/406...: e.g. overpass-api.de answering Supabase's IPs with 406).
  // Retrying them is pointless, but the other servers may well answer.
  const refused = new Set<string>();
  let slot = 0;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const remaining = budgetMs - (Date.now() - started);
    if (remaining <= 0) break;
    // The first endpoint gets two tries before the mirrors: its 429/504s are usually brief, while
    // a mirror that is down hangs until the timeout and can use up the rest of the budget.
    const pick = (k: number) => endpoints[Math.max(0, k - 1) % endpoints.length];
    while (refused.has(pick(slot)) && refused.size < endpoints.length) slot++;
    if (refused.size >= endpoints.length) break;
    const endpoint = pick(slot++);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, remaining));
    try {
      const res = await doFetch(endpoint, {
        method: 'POST',
        headers: {
          'User-Agent': USER_AGENT,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: 'data=' + encodeURIComponent(ql),
        signal: controller.signal,
      });
      if (res.ok) {
        const json = await res.json() as { elements?: OverpassElement[]; remark?: string };
        // Overpass reports server-side timeouts / memory limits as HTTP 200 with a remark. A remark
        // with no elements means the query didn't run properly, not that nothing is there.
        const empty = !json.elements?.length;
        if (json.remark && /runtime error/i.test(json.remark)) {
          lastError = new OverpassError(`Overpass runtime error: ${json.remark.slice(0, 200)}`, 200, true);
        } else if (json.remark && empty) {
          lastError = new OverpassError(`Overpass remark: ${json.remark.slice(0, 200)}`, 200, true);
        } else {
          return Array.isArray(json.elements) ? json.elements : [];
        }
      } else {
        const text = (await res.text().catch(() => '')).slice(0, 200);
        if (res.status === 429 || res.status >= 500) {
          lastError = new OverpassError(`Overpass HTTP ${res.status}`, res.status, true);
        } else if (res.status === 400) {
          // 400 = bad query: retrying elsewhere won't help.
          throw new OverpassError(`Overpass HTTP ${res.status}: ${text}`, res.status, false);
        } else {
          // Any other 4xx: this server won't serve us; the mirrors may.
          refused.add(endpoint);
          lastError = new OverpassError(`Overpass HTTP ${res.status} from ${new URL(endpoint).host}: ${text}`, res.status, true);
        }
      }
    } catch (err) {
      // Only non-retryable OverpassErrors are thrown inside the try; retryable ones are recorded.
      if (err instanceof OverpassError) throw err;
      if (controller.signal.aborted) {
        lastError = new OverpassError('Overpass request timed out', null, true);
      } else {
        lastError = new OverpassError(`Overpass network error: ${(err as Error).message}`, null, true);
      }
    } finally {
      clearTimeout(timer);
    }

    if (attempt < MAX_ATTEMPTS - 1) {
      const base = backoff[Math.min(attempt, backoff.length - 1)] ?? 0;
      const delay = base * (0.75 + Math.random() * 0.5); // +-25% jitter
      if (Date.now() - started + delay >= budgetMs) break;
      await sleep(delay);
    }
  }
  throw lastError;
}

/** Escapes a value for use inside a double-quoted Overpass QL string. */
export function qlString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n\t]/g, ' ');
}

/** Escapes regex metacharacters (POSIX ERE, as used by Overpass `~`). */
export function regexEscape(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
