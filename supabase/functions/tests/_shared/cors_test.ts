import { assertEquals } from 'jsr:@std/assert@1';
import { corsHeaders } from '../../_shared/cors.ts';

Deno.test('cors headers allow the app origin-free calls with auth headers', () => {
  assertEquals(corsHeaders['Access-Control-Allow-Origin'], '*');
  assertEquals(corsHeaders['Access-Control-Allow-Headers'].includes('authorization'), true);
});
