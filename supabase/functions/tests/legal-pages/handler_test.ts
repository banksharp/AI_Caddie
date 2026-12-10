import { assertEquals } from 'jsr:@std/assert@1';
import { request } from '../helpers/fake.ts';
import { handler } from '../../legal-pages/handler.ts';

// The GitHub Pages copies (docs/*.html) are the only legal pages; App Store Connect lists
// https://banksharp.github.io/AI_Caddie/privacy.html. Old links to this function redirect there.
for (const page of ['privacy', 'terms', 'support']) {
  Deno.test(`legal-pages: /${page} redirects to the GitHub Pages copy`, async () => {
    const res = await handler(request(null, { method: 'GET', url: `http://fn.test/legal-pages/${page}?x=1` }));
    assertEquals(res.status, 302);
    assertEquals(res.headers.get('location'), `https://banksharp.github.io/AI_Caddie/${page}.html`);
    assertEquals(await res.text(), '');
  });
}

Deno.test('legal-pages: anything else is 404', async () => {
  for (const path of ['/legal-pages/other', '/legal-pages', '/legal-pages/privacy-old']) {
    const res = await handler(request(null, { method: 'GET', url: `http://fn.test${path}` }));
    assertEquals([res.status, await res.text()], [404, 'Not found']);
  }
});
