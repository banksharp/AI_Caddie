# Club Sense (formerly AI Caddie / My cAIddie)

iOS golf app: AI club recommendations, hole strategy, round tracking, subscriptions.
App Store listing name "Club Sense - Golf"; home-screen name "Club Sense".

## Stack and layout

- `mobile/`: Expo SDK 54, React Native 0.81, expo-router, expo-dev-client, EAS builds.
  `app/` screens (tabs: index = Caddie, round, clubs, history, profile), `src/` shared code
  (`api.js`, `AuthContext.js`, `SubscriptionContext.js`, `PaywallScreen.js`, `GreenBook.js`).
- `supabase/`: Postgres migrations (`migrations/00N_*.sql`) and Deno edge functions
  (`functions/*/index.ts`, shared code in `functions/_shared/`).
- `docs/`: privacy/terms/support pages served by GitHub Pages from `main`
  (https://banksharp.github.io/AI_Caddie/privacy.html is the URL in App Store Connect). These
  are the only copies: the `legal-pages` edge function just redirects to them.
- GitHub: `banksharp/AI_Caddie`, default branch `main` (local branch is `master`).
- Supabase project ref `gnfokeidwbmzgykmwluz` (dashboard name "My cAIddie").

## Preferences and conventions

- Never add Claude/AI attribution to commits or PRs (also set globally in ~/.claude/settings.json).
- Work on a feature branch, open a PR; the user merges.
- Deploying edge functions and pushing migrations affect production: confirm with the user
  first. The Supabase CLI needs `npx supabase login --token ...`; the user deletes tokens
  after use, so expect to ask for a new one. Run CLI commands from the repo root
  (`--linked` uses supabase/.temp). Use `npx -y supabase@latest`.
- Verify JS with `node -e "require('@babel/core').transformFileSync(f,{presets:['babel-preset-expo']})"`
  from `mobile/`, the whole app with `npx expo export --platform ios --output-dir <tmp>`,
  and edge functions with `npx -y deno check <fn>/index.ts` from `supabase/functions`.
- Don't guess at causes: get real data (DB rows, error text, library source) before fixing.

## Tests (CI: `.github/workflows/ci.yml`)

- App: `cd mobile && npm run lint && npm test`. Jest (jest-expo) with Testing Library, and
  100% coverage thresholds in `jest.config.js`. Tests live in `mobile/tests/unit/`, mirroring
  `app/` and `src/` (expo-router treats every file in `app/` as a route, so tests can't sit
  beside screens). `tests/unit/structure.test.js` fails when a source file has no test.
  Native modules and Supabase are faked in `tests/setup.js` and `tests/helpers/`.
  Find UI by label or text, and give icon-only buttons an `accessibilityLabel`.
- Server: `supabase/scripts/test.sh` (Deno). Edge-function tests are in
  `supabase/functions/tests/` (mirrored, with `structure_test.ts`), and RLS/database tests
  run on PGlite in `supabase/tests/db/`. Each function's logic is in `handler.ts`; `index.ts`
  only calls `Deno.serve(handler)`. Coverage thresholds are 100%.
- When a branch can't happen, simplify the code rather than test it. Never lower a threshold.

## Things that must not change

- iOS bundle ID `com.cAIddie.aicaddie` and product IDs `caiddie_pro_monthly` /
  `caiddie_pro_yearly` (required by the App Store transfer; users never see them).
- Expo slug `my-caiddie` (must match the EAS project; expo.dev can't rename it).
- Link scheme is `clubsense://` (Supabase Auth redirect URLs include
  `clubsense://auth/callback` and the old `ai-caddie://` one).

## Subscriptions (Apple)

- Server-side only: `subscription-verify` (purchase/restore) and `subscription-sync`
  (Profile refresh) call the App Store Server API with an In-App Purchase key from the
  user's own developer account (secrets APPLE_KEY_ID, APPLE_ISSUER_ID, APPLE_PRIVATE_KEY,
  APPLE_BUNDLE_ID). Live API first, sandbox fallback on 404 (`_shared/apple.ts`).
  APPLE_SANDBOX is no longer used.
- Both use the subscription matching the stored `apple_original_transaction_id` and its
  latest status (expired/revoked = no access). Access belongs to the Club Sense login,
  not the Apple ID. Subscription columns on `profiles` are server-write only (migration 003).
- Profile id `11c594ed-…` is the owner's account with a 100-year admin grant.
- TestFlight purchases on the owner's real Apple ID hit a stale expired sandbox entitlement
  from before the app transfer; test purchases with a separate sandbox Apple ID.

## Build and release

```
cd ~/Documents/Caiddie && git checkout master && git pull origin main
cd mobile && npm install
npx eas-cli build --platform ios --profile production
npx eas-cli submit --platform ios --latest
```

Must run in the user's own Terminal (Apple login needs a TTY). Build numbers are managed
by EAS (`appVersionSource: remote`). App version is 1.2.0 in `mobile/app.json`. No
expo-updates, so every app change ships in a store build. A development build
(`--profile development`) plus `npx expo start` gives live reload on a phone.

## GPS rounds (merged to `main` and server-side live 2026-12-18; not yet in a store build)

Course map + GPS yardage + "Ask Club Sense" shot advice in the Round tab. Contracts and
product decisions are in `docs/gps-contracts.md` (read it first). Decisions: free
OpenStreetMap data cached in Postgres, tap-to-set greens when a course has no data,
map/yardage free and AI advice Pro, casual-play label plus a Tournament mode switch.

Work was split across four parallel agents (files per owner):
- Server courses: `supabase/migrations/006_courses_gps.sql`, `_shared/{auth,geo,overpass,photon,nominatim,osmGolf,courseProvider}.ts`,
  `functions/course-search`, `functions/course-detail`, `_shared/__tests__/`.
- AI: `functions/shot-recommendation/`, additions to `_shared/ai.ts`, `mobile/src/shotApi.js`,
  `mobile/src/settings.js` (Tournament mode), `mobile/src/components/round/ShotAdviceCard.js`, a switch in profile.js.
- Platform: `mobile/package.json`/`app.json` (react-native-maps 1.20.1, expo-location,
  AsyncStorage, jest), `mobile/src/geo/*` + tests, `mobile/src/location/*`, privacy pages.
- Round UI: `mobile/app/(tabs)/round.js`, `history.js`, `mobile/src/api.js`, `mobile/src/courseApi.js`,
  `mobile/src/round/*`, `mobile/src/components/round/*`.

See `docs/HANDOFF.md` for the latest status and next steps (next up: choosing a course data
provider so every course is fully mapped). New work branches from `main` and PRs into `main`.
