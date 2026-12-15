// Injected fetch for modules that take `opts.fetch`: replays responses in order (the last repeats).
export type Call = { url: string; init?: RequestInit };

export function fakeFetch(responses: (() => Response | Promise<Response>)[], calls: Call[]): typeof fetch {
  let i = 0;
  return ((url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const r = responses[Math.min(i++, responses.length - 1)];
    return Promise.resolve(r());
  }) as typeof fetch;
}

export const json = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status });
