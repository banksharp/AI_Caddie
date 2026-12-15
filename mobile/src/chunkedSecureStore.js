// Session storage for Supabase Auth in the iOS Keychain (expo-secure-store), split into pieces.
// A session (tokens + user) is over 2 KB, and SecureStore warns that larger values may not be
// stored and may throw in a future SDK. Pieces are `<key>.0..n-1`, with the count in `<key>.n`.
import * as SecureStore from 'expo-secure-store';

// 600 UTF-16 characters are at most 1800 bytes in UTF-8, under the 2048-byte limit.
export const CHUNK_CHARS = 600;

const countKey = (key) => `${key}.n`;
const pieceKey = (key, i) => `${key}.${i}`;

async function savedCount(key) {
  return Number(await SecureStore.getItemAsync(countKey(key))) || 0;
}

async function deletePieces(key, from, to) {
  for (let i = from; i < to; i++) await SecureStore.deleteItemAsync(pieceKey(key, i));
}

export const chunkedSecureStore = {
  async getItem(key) {
    const n = await SecureStore.getItemAsync(countKey(key));
    // No count: a session saved before pieces existed (or nothing at all).
    if (n === null) return SecureStore.getItemAsync(key);
    const pieces = [];
    for (let i = 0; i < Number(n); i++) {
      const piece = await SecureStore.getItemAsync(pieceKey(key, i));
      if (piece === null) return null;
      pieces.push(piece);
    }
    return pieces.join('');
  },

  async setItem(key, value) {
    const old = await savedCount(key);
    const pieces = [];
    for (let i = 0; i < value.length; i += CHUNK_CHARS) pieces.push(value.slice(i, i + CHUNK_CHARS));
    if (pieces.length === 0) pieces.push('');
    for (const [i, piece] of pieces.entries()) await SecureStore.setItemAsync(pieceKey(key, i), piece);
    await SecureStore.setItemAsync(countKey(key), String(pieces.length));
    await deletePieces(key, pieces.length, old);
    await SecureStore.deleteItemAsync(key);
  },

  async removeItem(key) {
    await deletePieces(key, 0, await savedCount(key));
    await SecureStore.deleteItemAsync(countKey(key));
    await SecureStore.deleteItemAsync(key);
  },
};
