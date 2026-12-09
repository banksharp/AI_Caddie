import { assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { request } from '../helpers/fake.ts';
import { handler } from '../../legal-pages/handler.ts';

for (const [path, heading] of [['/legal-pages/privacy', 'Privacy Policy'], ['/legal-pages/terms', 'Terms'], ['/legal-pages/support', 'Support']]) {
  Deno.test(`legal-pages: ${path} serves HTML`, async () => {
    const res = await handler(request(null, { method: 'GET', url: `http://fn.test${path}` }));
    assertEquals(res.status, 200);
    assertEquals(res.headers.get('content-type'), 'text/html; charset=utf-8');
    assertEquals(res.headers.get('x-content-type-options'), 'nosniff');
    assertStringIncludes(await res.text(), heading);
  });
}

Deno.test('legal-pages: anything else is 404', async () => {
  const res = await handler(request(null, { method: 'GET', url: 'http://fn.test/legal-pages/other' }));
  assertEquals([res.status, await res.text()], [404, 'Not found']);
});
