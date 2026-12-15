// Best-effort sliding-window rate limit, in memory (per isolate; resets on cold start).

export function createRateLimiter(opts: { limit: number; windowMs: number; maxKeys: number; now?: () => number }) {
  const now = opts.now ?? Date.now;
  const hits = new Map<string, number[]>();
  return {
    /** Records a hit for `key` and returns true when it is over the limit (the hit is not counted). */
    limited(key: string): boolean {
      const t = now();
      const recent = (hits.get(key) ?? []).filter((x) => t - x < opts.windowMs);
      if (recent.length >= opts.limit) {
        hits.set(key, recent);
        return true;
      }
      recent.push(t);
      hits.set(key, recent);
      if (hits.size > opts.maxKeys) {
        for (const [k, v] of hits) if (!v.some((x) => t - x < opts.windowMs)) hits.delete(k);
      }
      return false;
    },
    size: () => hits.size,
  };
}
