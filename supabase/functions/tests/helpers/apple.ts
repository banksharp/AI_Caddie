// App Store Server API fakes: a real P-256 key in the APPLE_* env, and JWS builders.
import { json, on, type Route } from './fake.ts';

export const PROD = 'https://api.storekit.itunes.apple.com';
export const SANDBOX = 'https://api.storekit-sandbox.itunes.apple.com';

const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', keys.privateKey));
const b64 = btoa(String.fromCharCode(...pkcs8));
/** PEM with literal "\n" sequences, the way the secret is stored in Supabase. */
export const PEM_ESCAPED = `-----BEGIN PRIVATE KEY-----\\n${b64.match(/.{1,64}/g)!.join('\\n')}\\n-----END PRIVATE KEY-----`;
export const publicKey = keys.publicKey;

export function setAppleEnv() {
  Deno.env.set('APPLE_KEY_ID', 'KEY123');
  Deno.env.set('APPLE_ISSUER_ID', 'issuer-1');
  Deno.env.set('APPLE_PRIVATE_KEY', PEM_ESCAPED);
  Deno.env.set('APPLE_BUNDLE_ID', 'com.cAIddie.aicaddie');
}

export function clearAppleEnv() {
  for (const k of ['APPLE_KEY_ID', 'APPLE_ISSUER_ID', 'APPLE_PRIVATE_KEY', 'APPLE_BUNDLE_ID']) Deno.env.delete(k);
}

const b64url = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const jws = (payload: unknown) => `${b64url('{"alg":"ES256"}')}.${b64url(JSON.stringify(payload))}.sig`;

export const DAY = 86_400_000;

/** GET <base>/inApps/v1/<path> in one environment. */
export const appleOn = (base: string, path: string, fn: () => Response): Route => on(`GET ${base}/inApps/v1/${path}`, fn);

/** Subscription statuses body for Get All Subscription Statuses. */
export const statuses = (items: Array<{ otid?: string; status?: number; tx?: unknown; renewal?: unknown }>) =>
  json({
    data: [{
      lastTransactions: items.map((i) => ({
        originalTransactionId: i.otid,
        status: i.status,
        signedTransactionInfo: i.tx === undefined ? undefined : typeof i.tx === 'string' ? i.tx : jws(i.tx),
        signedRenewalInfo: i.renewal === undefined ? undefined : jws(i.renewal),
      })),
    }],
  });
