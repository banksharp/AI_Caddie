# Handoff: GPS rounds

Status as of 2026-12-15. Update this file when the status changes.

## Done and live

- Security and subscription fixes, Green book login/create-account design, Club Sense
  rebrand, faster Profile tab: merged to `main` (PRs #1–#9) and deployed where server-side.
- Version 1.2.0 with the new login screen builds from `main` (see CLAUDE.md). The user
  has release notes and an updated App Store description for it.

## Built, not deployed: branch `gps-rounds` (open PR into `main`)

GPS course map, live yardage and "Ask Club Sense" shot advice in the Round tab, plus
iPad width caps on all screens. Contracts and product decisions: `docs/gps-contracts.md`.

Verified on the branch (2026-12-09):
- **App:** `cd mobile && npm run lint && npm test` passes 440 tests with 100%
  line/branch/function/statement coverage, enforced in `jest.config.js`. `npx expo export
  --platform ios` bundles the whole app.
- **Server:** `supabase/scripts/test.sh` passes, with 100% coverage of the edge functions
  plus RLS tests for every table. `deno lint` and `deno check` pass.
- **CI:** `.github/workflows/ci.yml` runs all of the above on every push and PR.
- **Not yet:** nothing has run on a device or against the real AI model. There are no
  end-to-end (Detox/Maestro) tests yet.

Migration 006 is applied in production (`docs/applied-migrations.md`), and `course-search`,
`course-detail` and `shot-recommendation` are deployed. The deployed copies predate the
`handler.ts` split; their behaviour is the same, so a redeploy can wait for the next change.

Checked against live OpenStreetMap data on 2026-10-01 (provider code run locally with Deno,
no database): nearby search around Pebble Beach (20 courses), and hole parsing for Pebble
Beach, Torrey Pines North and South, Chambers Bay, St Andrews Old Course (18 holes each,
plausible yardages) and TPC Sawgrass (Stadium and Valley, 18 each). Bethpage has greens but
no hole lines in OSM, so it comes back `partial` and relies on tap-to-set pins. That run
led to these fixes (committed to `gps-rounds` on 2026-12-09; bugs recorded in `docs/bug-log.md`):
- Name search: an Overpass name regex timed out every time and Nominatim missed well-known
  courses, so name search now uses Photon (`_shared/photon.ts`), with Nominatim as fallback.
- Overpass: both mirrors (kumi.systems, private.coffee) hung without answering and the main
  server sometimes returns 429/504, so the main server now gets two tries before the mirrors.
- Parser: a hole line must lie inside the course boundary along its whole length (holes of
  the neighbouring St Andrews courses were being pulled into the Old Course), and holes named
  like "Stadium 7" are grouped by that name before falling back to grouping by position.
- Course picker: a facility with several full courses asks "Which course?" (pick one).

Both place gaps from that run are fixed on the branch (2026-12-09), but not deployed yet:
- A search result without a city no longer blanks a saved one.
- Courses with no town get one from Nominatim reverse geocoding after the reply
  (`_shared/coursePlaces.ts`: background, at most 10 a search, about 1 a second, saved once).
Deployed 2026-12-09.
The tee chosen for a hole can be a neighbouring hole's tee (affects `tee` only; hole length
comes from the hole line).

Server pieces:
- `supabase/migrations/006_courses_gps.sql`: courses, course_holes, course_search_cells,
  user_hole_pins, rounds.course_id/loop_keys/finished_at, search_courses_by_name,
  claim_course_fetch, replace_course_holes. pg_trgm is not installed yet in production;
  the migration creates it in the `extensions` schema.
- Functions `course-search`, `course-detail` (OpenStreetMap via Overpass/Photon/Nominatim,
  cached; a course fetch took 2–17 s in the live run, up to ~60 s when Overpass is busy),
  `shot-recommendation` (Pro; Claude, picks clubs from the user's bag). Shared code in
  `_shared/{auth,geo,overpass,photon,nominatim,osmGolf,courseProvider}.ts`
  and additions to `_shared/ai.ts`.

App pieces:
- Dependencies: react-native-maps 1.20.1 (runs through the New Architecture interop layer;
  markers kept simple), expo-location ~19.0.8 (when-in-use only), AsyncStorage 2.2.0, jest.
- `mobile/src/geo/` distance + hole detection, `mobile/src/location/` GPS hooks,
  `mobile/src/courseApi.js`, `mobile/src/round/` (session + offline queue),
  `mobile/src/components/round/*` (course picker, map, yardage, hazards, green setup,
  shot advice card, score entry, scorecard), `mobile/src/settings.js` (Tournament mode),
  `mobile/app/(tabs)/round.js` rewritten. Course search sends coordinates rounded to
  2 decimals. Privacy pages have a Location section.

## Review fixes (2026-12-14, merged into `gps-rounds`)

Six issues from a code review, fixed test-first (entries dated 2026-12-14 in `docs/bug-log.md`):
refunded/ended subscriptions refused by verify, no fallback to another purchase's chain, email
links sign in (PKCE), purchases finished only after the server accepts them, per-account AI
limits (migration 007, 150 requests/day), and no fixed password in the migration script.

Waiting on production steps (each needs the owner's OK first):
1. Done 2026-12-14: `007_ai_cost_limits.sql` applied and verified. Done 2026-12-15:
   redeployed `club-recommendation` (v17), `course-strategy` (v17), `shot-recommendation` (v5),
   `subscription-verify` (v24) and `subscription-sync` (v16) from `gps-rounds` 2376589, each
   keeping its JWT setting; each answers OPTIONS 200 and a POST without a login 401.
2. Done 2026-12-14: no account still has the old fixed password (0 of 17); nothing to reset.
3. The app changes (PKCE links, purchase finishing, clubs clamp) ship in the next store build.

## Device-test fixes (2026-12-15, merged into `gps-rounds`)

From the owner's dev-build test (entries dated 2026-12-15 in `docs/bug-log.md`):
- PR #15: the keyboard no longer covers the hole form (map folds away, Done bar, drag down).
- PR #16: tap anywhere on the map to measure from your location; Set green is now a mode you
  choose instead of opening by itself.
- Greens from the map: mapped greens without hole lines are used automatically (nearest
  unused, confirm with "Use this green") or by tapping an outline; `course-detail` re-checks
  empty answers after 3 days. `course-detail` deployed 2026-12-15 (v7, JWT on), so the stale
  empty answers for Pines Crossing and Pebble Beach (2026-12-10) are re-fetched on next open.

## Test location (2026-12-18, branch `test-location`)

For trying GPS rounds away from a course in a development build: Profile → On the course →
**Test location** (only shown when `__DEV__` is true, so never in App Store builds). When it's
on, the round's GPS and "Courses near me" use a chosen spot: long-press the map, or use the
Tee / Fairway / Green buttons in the round. Code: `mobile/src/location/testLocation.js`,
`mobile/src/components/round/TestLocationBar.js`.

## Production, 2026-12-18

- `shot-recommendation` redeployed (v7, JWT on) with the tapped-target wording (PR #21); OPTIONS 200, POST without a login 401.
- Pebble Beach (course id 1) was still `none` with 0 holes: Overpass answered Supabase with 406 and the mirrors were never tried (bug log 2026-12-18). Fixed in PR #23; `course-detail` (v9) and `course-search` (v9) redeployed 2026-12-18, JWT on, OPTIONS 200 / POST without a login 401. Confirmed on device: Pebble Beach now loads all 18 holes with hazards, and Tee / Fairway / Green and the hole numbers work.

## Next steps

1. PR #11 (paywall price) is merged to `main` and merged into `gps-rounds`, with tests at 100%.
   `course-search` (place fixes) and `legal-pages` (redirect) were deployed 2026-12-09 and
   checked live. Device test (2026-12-09): Photon and Nominatim return 403 to Supabase's servers,
   so name search and town lookups use Geoapify (`GEOAPIFY_API_KEY` secret is set, free plan
   3,000 credits/day, about 4 per name search). LocationIQ keys were rejected and that path was
   removed (its secret can be unset). Empty nearby cells are no longer trusted. Deployed
   2026-12-09. Overpass (nearby search and course maps) was overloaded all day: watch it. Next: review and merge PR #10.
2. Development build, in the user's own Terminal:
   `cd mobile && npx eas-cli build --platform ios --profile development`.
   Maps and location are new native modules, so a dev build is needed.
3. Decided 2026-12-09:
   - Retry stays a plain reload, without `refresh: true`. It only shows while a map is loading
     or after a failed fetch. The server already re-fetches a failed course after its cooldown,
     and honours `refresh` only for maps 7+ days old, so forcing it would change nothing.
   - `legal-pages` now redirects (302) to the GitHub Pages copies, the URLs App Store Connect
     lists. The stale `supabase/legal-pages/` copies are deleted. Deployed 2026-12-09. The privacy page's Location section goes live when PR #10 merges,
     since Pages serves `main`.
4. Add a few end-to-end tests (Maestro or Detox) for sign-in, subscribe and a GPS round
   once a dev build exists.
5. On-device testing (listed by the round UI engineer): map camera zoom/rotation, tap-to-measure
   vs marker taps, OSM label vs Apple legal label, polygons/circles under the New Architecture,
   location permission flow (denied → Settings → back), airplane mode mid-round, kill/resume,
   offline green setup, two-nines courses, a two-course facility (TPC Sawgrass), name search,
   slow first course fetch, keyboard on small iPhones,
   AI advice as subscriber vs not, Tournament mode. Compare yardages with a rangefinder.
6. Before release: App Store privacy label → Coarse Location, not linked, app functionality;
   bump the app version; add a GPS section to the App Store description.
