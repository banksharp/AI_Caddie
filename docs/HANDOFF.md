# Handoff: GPS rounds

Status as of 2026-12-18. Update this file when the status changes. Start with
"Where we are" and "Next steps" at the bottom; the sections in between are history.

## Done and live

- Security and subscription fixes, Green book login/create-account design, Club Sense
  rebrand, faster Profile tab: merged to `main` (PRs #1–#9) and deployed where server-side.
- Version 1.2.0 with the new login screen builds from `main` (see CLAUDE.md). The user
  has release notes and an updated App Store description for it.

## GPS rounds: built 2026-10 to 2026-12, merged to `main` 2026-12-18 (PRs #10, #19, #25)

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

## Where we are (2026-12-18)

- **`main` has everything.** GPS rounds, the review fixes, the device-test fixes, Test location,
  target-based advice, the Pebble Beach fixes and the Overpass fix are all merged (`gps-rounds`
  went into `main` via PR #25; `gps-rounds` and `main` are identical). New work can branch from
  `main` and PR straight into it.
- **Server is live and current:** `shot-recommendation` v7, `course-detail` v9, `course-search` v9
  (all JWT on), migrations 006 and 007 applied.
- **Checked on device (2026-12-18, dev build + Test location):** Pebble Beach loads all 18 holes
  with hazards; hole numbers and Tee / Fairway / Green work; Ask Club Sense uses the tapped
  target's yardage.
- **Not released:** the App Store version is still 1.2.0 without GPS. Every app change ships only
  in the next store build (no expo-updates).
- **Production course cache (2026-12-18):** 9 courses: 1 `ready` (Pebble Beach), 1 `none` from
  2026-12-10 (likely Pines Crossing, which has 15 mapped greens and no hole lines in OSM; it
  re-fetches on its next open and should come back `partial`), 7 `unknown` (found in search,
  never opened; they download on first open).

### Testing on a phone away from the Mac

The dev build on the owner's phone (from 2026-12-15) has every native module needed; JS-only
changes need no new build. From `mobile/`: `npx expo start --tunnel --dev-client` (the tunnel
works on any network; `@expo/ngrok` is installed). Scan the QR (dev-client link
`exp+my-caiddie://expo-development-client/?url=<tunnel url>`) or enter the tunnel URL in the dev
client. Then Profile → Test location to "stand" anywhere on a course. The iOS Simulator needs the
full Xcode app, which the owner chose not to install.

## Course data: making every course fully mapped (researched 2026-12-18)

Goal from the owner: open any course, even a small local one, and have every hole mapped, with
the app knowing which hole you're on. OpenStreetMap alone can't do that: many local courses have
no holes drawn (Pines Crossing has greens only). Options compared from each vendor's own pages
(prices and terms as read 2026-12-18; not negotiated or verified with the vendors):

| | iGolf | GolfKit | golfdata.io | Golf Intelligence |
|---|---|---|---|---|
| Courses | 40,000+ worldwide | 30,000+ (18,000 with holes mapped) | 32,000+ | 34,000+ |
| Map detail | Full: greens F/C/B, tees, fairways, bunkers, water, hole lines | Full: polygons, greens F/C/B, hole numbers, tee-to-green line | Green GPS points + scorecard only | Full: polygons, greens F/C/B, hole outlines |
| Price | Sales only, 30-day trial | Prepaid per call, ~$0.001 per item (about 1–3¢ per course) | $25/mo (50 courses) to $399/mo (10,000); $0.30 one-off | $399/mo minimum with users; credits per golfer per load |
| Store on our server for all users | Unknown (contract) | No: 24 h, same user's session | Yes, while subscribed | No: per device, up to 1 year |
| May go to the AI (Ask Club Sense) | Unknown | Unknown (API terms not read) | Not forbidden | No: terms ban AI providers |

Conclusions:
- Golf Intelligence is ruled out: its terms forbid passing data to an AI, and it is the costliest.
- iGolf is likely the best data (most golf GPS apps use it), but price and terms need a sales
  conversation. Ask: may we store maps server-side for all users, and use them in AI advice?
- GolfKit is cheap and detailed but only allows a 24-hour per-user cache, so each golfer's round
  would re-download the course; its API terms (incl. AI use) are still unread.
- golfdata.io fills exactly what OSM usually lacks at local courses (every green's position, hole
  numbers, scorecard) and may be stored; it has no hazards or fairways.
- Golfbert's site would not load, so it isn't compared.
- A free complement for later: learn unmapped courses from real rounds (where golfers score each
  hole and the greens they confirm), shared anonymously.

Sources: golfintelligence.com (api-pricing, golf-course-gps, golf-courses-for-developers,
terms-of-use), golfkit.dev (home, pricing, terms), golfdata.io (home, pricing, terms, golf-api),
igolf.com (home, developers, solutions/golf-course-data, terms-of-use).

## Next steps

1. **Course data decision (owner).** Recommended: add golfdata.io ($25–79/mo) next to OSM for
   green positions + hole numbers, and ask iGolf for a quote with the two questions above. Before
   paying, the owner checks coverage of their local courses with the free trials (golfdata.io: 10
   free course requests; GolfKit: free starting credit). Claude can't create accounts.
   Then: design how the second source plugs into `_shared/courseProvider.ts` (choose the source
   with the more complete holes per course; keep OSM attribution where OSM is used).
2. **Start downloading a course as soon as it's picked in search** (app-only), so the map is
   usually ready when the round opens; the first download took up to a minute.
3. **Nightly retry job** for courses in `error` or `none` (a scheduled edge function; deploy needs
   the owner's OK).
4. Add a few end-to-end tests (Maestro or Detox) for sign-in, subscribe and a GPS round.
5. On-device testing still to do: map camera zoom/rotation, location permission flow (denied →
   Settings → back), airplane mode mid-round, kill/resume, offline green setup, two-nines courses,
   a two-course facility (TPC Sawgrass), slow first course fetch, keyboard on small iPhones, AI
   advice as subscriber vs not, Tournament mode. Compare yardages with a rangefinder.
6. Before release: App Store privacy label → Coarse Location, not linked, app functionality; bump
   the app version past 1.2.0; add a GPS section to the App Store description; then build and
   submit from the owner's Terminal (see CLAUDE.md).

Earlier decisions still in force: Retry stays a plain reload (no `refresh: true`); `legal-pages`
redirects to the GitHub Pages copies; name search and town lookups use Geoapify because Photon and
Nominatim refuse Supabase's servers (403), and Overpass's main server refuses them too (406), so the
mirrors carry course maps.
