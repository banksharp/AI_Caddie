// The real client module (setup.js mocks it for every other test).
jest.unmock('../../../src/supabase');
jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn(() => ({ client: true })) }));

const { chunkedSecureStore } = require('../../../src/chunkedSecureStore');
const { createClient } = require('@supabase/supabase-js');
const { supabase } = require('../../../src/supabase');

const createCall = createClient.mock.calls[0]; // captured before clearMocks runs

it('creates the client for the production project with Keychain-backed sessions', () => {
  expect(supabase).toEqual({ client: true });
  const [url, key, opts] = createCall;
  expect(url).toBe('https://gnfokeidwbmzgykmwluz.supabase.co');
  expect(JSON.parse(atob(key.split('.')[1]))).toMatchObject({ ref: 'gnfokeidwbmzgykmwluz', role: 'anon' });
  expect(opts.auth).toMatchObject({ autoRefreshToken: true, persistSession: true, detectSessionInUrl: false });
  // Email links must come back as ?code= (handled by AuthContext), not #access_token= (implicit flow).
  expect(opts.auth.flowType).toBe('pkce');
  expect(opts.auth.storage).toBe(chunkedSecureStore);
});
