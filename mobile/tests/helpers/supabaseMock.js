// Fake Supabase client for unit tests (wired in by tests/setup.js).
// - Table queries: onQuery(({ table, ops }) => ({ data, error })) decides each result; `queries`
//   records every query as { table, ops: [[method, ...args], ...] }.
// - Auth and functions are jest.fn()s; reset() restores the defaults before every test.

const METHODS = ['select', 'insert', 'update', 'upsert', 'delete', 'eq', 'neq', 'is', 'gte', 'lte', 'order', 'limit', 'single', 'maybeSingle'];

let handler;
const queries = [];

function from(table) {
  const q = { table, ops: [] };
  queries.push(q);
  const b = {};
  for (const m of METHODS) {
    b[m] = (...args) => {
      q.ops.push([m, ...args]);
      return b;
    };
  }
  b.then = (resolve, reject) => Promise.resolve().then(() => handler(q)).then(resolve, reject);
  return b;
}

const supabase = {
  from: jest.fn(from),
  auth: {},
  functions: {},
};

let session = null;

function reset() {
  handler = () => ({ data: null, error: null });
  queries.length = 0;
  session = { user: { id: 'user-1', email: 'golfer@test.dev', email_confirmed_at: '2026-01-01' } };
  Object.assign(supabase.auth, {
    getSession: jest.fn(async () => ({ data: { session } })),
    onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })),
    signUp: jest.fn(async () => ({ data: { user: { id: 'new' } }, error: null })),
    signInWithPassword: jest.fn(async () => ({ data: { user: session?.user ?? null }, error: null })),
    signOut: jest.fn(async () => ({ error: null })),
    updateUser: jest.fn(async () => ({ data: {}, error: null })),
    resend: jest.fn(async () => ({ error: null })),
    exchangeCodeForSession: jest.fn(async () => ({ data: {}, error: null })),
  });
  supabase.functions.invoke = jest.fn(async () => ({ data: null, error: null }));
}
reset();

/** Sets the locally stored session's user (null = signed out). */
function setUser(user) {
  session = user ? { user } : null;
}

function onQuery(fn) {
  handler = fn;
}

/** An error like supabase-js FunctionsHttpError: `context` is the Response. */
function functionsError(status, body, { name = 'FunctionsHttpError', message = 'Edge Function returned a non-2xx status code' } = {}) {
  const err = new Error(message);
  err.name = name;
  err.context = body === undefined
    ? { status, json: async () => { throw new Error('no body'); } }
    : { status, json: async () => body };
  return err;
}

module.exports = { supabase, reset, setUser, onQuery, queries, functionsError };
