import * as SecureStore from 'expo-secure-store';
import { chunkedSecureStore, CHUNK_CHARS } from '../../../src/chunkedSecureStore';

// In-memory Keychain for these tests.
let keychain;
beforeEach(() => {
  keychain = new Map();
  SecureStore.getItemAsync.mockImplementation(async (k) => (keychain.has(k) ? keychain.get(k) : null));
  SecureStore.setItemAsync.mockImplementation(async (k, v) => { keychain.set(k, v); });
  SecureStore.deleteItemAsync.mockImplementation(async (k) => { keychain.delete(k); });
});

const KEY = 'sb-ref-auth-token';
const session = (chars) => 'x'.repeat(chars);

it('splits a large value into pieces small enough for SecureStore and reads it back', async () => {
  const value = session(CHUNK_CHARS * 2 + 5);
  await chunkedSecureStore.setItem(KEY, value);
  expect([...keychain.keys()].sort()).toEqual([`${KEY}.0`, `${KEY}.1`, `${KEY}.2`, `${KEY}.n`]);
  for (const [k, v] of keychain) if (k !== `${KEY}.n`) expect(v.length).toBeLessThanOrEqual(CHUNK_CHARS);
  // Each piece stays under SecureStore's 2048-byte warning even if every character takes 3 bytes in UTF-8.
  expect(CHUNK_CHARS * 3).toBeLessThan(2048);
  expect(await chunkedSecureStore.getItem(KEY)).toBe(value);
});

it('a shorter value replaces a longer one and leaves no stale pieces', async () => {
  await chunkedSecureStore.setItem(KEY, session(CHUNK_CHARS * 3));
  await chunkedSecureStore.setItem(KEY, 'short');
  expect([...keychain.keys()].sort()).toEqual([`${KEY}.0`, `${KEY}.n`]);
  expect(await chunkedSecureStore.getItem(KEY)).toBe('short');
});

it('an empty value is stored as one empty piece', async () => {
  await chunkedSecureStore.setItem(KEY, '');
  expect(await chunkedSecureStore.getItem(KEY)).toBe('');
});

it('reads a session saved by the old single-value storage, and moves it on the next save', async () => {
  keychain.set(KEY, 'legacy-session');
  expect(await chunkedSecureStore.getItem(KEY)).toBe('legacy-session');
  await chunkedSecureStore.setItem(KEY, 'new-session');
  expect(keychain.has(KEY)).toBe(false);
  expect(await chunkedSecureStore.getItem(KEY)).toBe('new-session');
});

it('nothing saved -> null; a missing piece -> null (signed out rather than a corrupt session)', async () => {
  expect(await chunkedSecureStore.getItem(KEY)).toBeNull();
  await chunkedSecureStore.setItem(KEY, session(CHUNK_CHARS + 1));
  keychain.delete(`${KEY}.1`);
  expect(await chunkedSecureStore.getItem(KEY)).toBeNull();
});

it('removeItem deletes every piece and any old single value', async () => {
  await chunkedSecureStore.setItem(KEY, session(CHUNK_CHARS * 2));
  keychain.set(KEY, 'legacy');
  keychain.set('other', 'kept');
  await chunkedSecureStore.removeItem(KEY);
  expect([...keychain.keys()]).toEqual(['other']);
  await chunkedSecureStore.removeItem(KEY); // nothing saved is fine
});
