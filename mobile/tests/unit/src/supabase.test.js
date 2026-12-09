// The real client module (setup.js mocks it for every other test).
jest.unmock('../../../src/supabase');
jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn(() => ({ client: true })) }));

const SecureStore = require('expo-secure-store');
const { createClient } = require('@supabase/supabase-js');
const { supabase } = require('../../../src/supabase');

const createCall = createClient.mock.calls[0]; // captured before clearMocks runs

it('creates the client for the production project with SecureStore-backed sessions', async () => {
  expect(supabase).toEqual({ client: true });
  const [url, key, opts] = createCall;
  expect(url).toBe('https://gnfokeidwbmzgykmwluz.supabase.co');
  expect(JSON.parse(atob(key.split('.')[1]))).toMatchObject({ ref: 'gnfokeidwbmzgykmwluz', role: 'anon' });
  expect(opts.auth).toMatchObject({ autoRefreshToken: true, persistSession: true, detectSessionInUrl: false });
  await opts.auth.storage.getItem('k');
  await opts.auth.storage.setItem('k', 'v');
  await opts.auth.storage.removeItem('k');
  expect(SecureStore.getItemAsync).toHaveBeenCalledWith('k');
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith('k', 'v');
  expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('k');
});
