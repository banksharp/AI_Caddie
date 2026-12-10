// Legal pages live in docs/*.html, served by GitHub Pages from `main`. App Store Connect lists
// https://banksharp.github.io/AI_Caddie/privacy.html. This function used to serve its own copies,
// which fell out of date (no Location section); old links now redirect to the real pages.

const PAGES_URL = 'https://banksharp.github.io/AI_Caddie';
const PAGE = /\/(privacy|terms|support)\/?$/;

export function handler(req: Request): Response {
  const page = new URL(req.url).pathname.match(PAGE)?.[1];
  if (!page) return new Response('Not found', { status: 404 });
  return new Response(null, { status: 302, headers: { location: `${PAGES_URL}/${page}.html` } });
}
