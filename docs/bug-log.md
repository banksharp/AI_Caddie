# Bug log

Mistakes found in this project, newest first, so they aren't made again.
Read this before starting work. Add an entry for every bug found.

## 2026-12-18: Pebble Beach never re-downloaded: one server's 406 stopped every retry
- **What happened:** in production Pebble Beach stayed `hole_data_status = 'none'` with 0 holes from the 2026-12-10 busy-Overpass answer. The 3-day re-check did run on every open (`fetch_started_at` 2026-12-18 14:03), but each try failed with `fetch_error` "Overpass HTTP 406 Not Acceptable", and the old empty answer was kept. Checked read-only in the dashboard.
- **Cause:** `overpassQuery` treated every 4xx except 429 as "bad query" and gave up at once, so when overpass-api.de refused Supabase's servers with 406, the two mirrors (both answering 200 from here) were never tried.
- **Fix:** only 400 is a bad query. Any other 4xx marks that server as refusing us and moves on to the next one; the error names the server. Deployed 2026-12-18 (`course-detail` v9, `course-search` v9); confirmed on device: Pebble Beach downloaded 18 holes with hazards. Resolved.
- **Test:** `supabase/functions/tests/_shared/overpass_test.ts` ("a server that refuses us (403/406) is skipped …", "when every server refuses, the error names the last one"). Treating all 4xx as fatal again fails both.
- **Lesson:** classify HTTP errors by what retrying elsewhere can fix: a bad request fails everywhere, a refusal is per server. Repeated theme: Photon and Nominatim also refused Supabase's IPs (2026-12-09).

## 2026-12-18: Pebble Beach hole 1 pointed at hole 10's green; Tee and Fairway did nothing
- **What happened:** device test with Test location at Pebble Beach: on hole 1 the app put the golfer on hole 10, only "Green" worked in the Test location bar on hole 1, and on the other holes no button went anywhere.
- **Cause:** checked against real data first: the server parser gives 18 correct holes for Pebble Beach (OSM relation 3741806, run locally 2026-12-18; every hole has a tee and a green, hole 1 by the clubhouse). Two app causes: (1) on 2026-12-15 the course had no map data (the stale empty answer), so greens were set by hand, and a hand-set pin always replaced the mapped green, so hole 1 kept the hole-10 green that was tapped for it; (2) the map's blue dot is the phone's real GPS, so a Test location jump was not drawn anywhere: going to the tee looked like nothing happened. Holes with no tee (or no map data at all) silently disabled the buttons. Not verified: what production holds for Pebble Beach now (needs a signed-in read). If the bar still shows "isn't on the course map" there, the server still has no hole data for it (see below).
- **Fix:** `buildHoleModels` ignores a pin without a tee on a hole the map has a tee and green for (Set green saves the hole's tee with every pin, so a tee-less pin is a stand-in from before the map); the map draws "You (test location)"; the bar says why a spot is missing.
- **Test:** `tests/unit/src/courseApi.test.js` ("a green set by hand before the course map arrived …"), `tests/unit/app/(tabs)/round.test.js` ("Pebble Beach with a green set by hand …", "shows where you are pretending to stand"), `tests/unit/src/components/round/TestLocationBar.test.js` ("says why a spot is missing"), fixture `tests/fixtures/pebbleBeach.js` (real parser output). Removed the guard: 2 tests fail; removed the map spot: 1 fails.
- **Lesson:** data a user enters as a stand-in for missing data must give way when the real data arrives. A pretend location must be drawn by the app itself, not left to the native location dot.

## 2026-12-18: Ask Club Sense ignored the spot tapped on the map
- **What happened:** on device (Test location at Pebble Beach), tapping a spot on the map showed its yardage, but "Ask Club Sense" still advised for the distance to the green centre. Reported by the owner.
- **Cause:** the measured target lived only inside `HoleMapView`; the round screen passed `ShotAdviceCard` the green distances alone, and the request had no way to say "to this spot".
- **Fix:** `HoleMapView` reports the target (`onTargetChange`); the round screen measures it from the golfer (or the tee before a GPS fix) and passes `targetYds`; the card says "to your target" / "to the green", sends the target distance as `distance_to_pin_yds` with `aim_point: 'map_target'` and `distance_to_green_yds`, and asks again when the target changes. `shot-recommendation` words the prompt for a tapped spot (needs a redeploy; until then the old server still gets the right yardage).
- **Test:** `tests/unit/src/components/round/ShotAdviceCard.test.js` ("a target tapped on the map"), `tests/unit/app/(tabs)/round.test.js` ("a target tapped on the map is what Ask Club Sense advises for", "no GPS fix: …"), `HoleMapView.test.js` ("reports the tapped target …"), `supabase/functions/tests/shot-recommendation/prompt_test.ts` ("a tapped target is the shot …"). Removed the target from the payload and confirmed tests fail.
- **Lesson:** when the UI shows a number the user chose, check every feature that should use it gets that number, not the default.

## 2026-12-18: A scripted edit silently changed nothing
- **What happened:** while adding Test location, a Python find-and-replace meant to add the test-location check to `getOneShotLocation.js` matched no text (the comment had been retyped from memory), so the file was left unchanged without any error. Mistake made by Claude.
- **Cause:** `str.replace` does nothing when the text isn't found.
- **Fix:** made the edit with the Edit tool, which fails when the text isn't found.
- **Test:** `tests/unit/src/location/getOneShotLocation.test.js` ("Test location on: …") failed until the edit was really made.
- **Lesson:** scripted replacements must `assert old in s` first, or use the Edit tool; always run the red test again after the change.

## 2026-12-15: Course with mapped greens made you set every green by hand
- **What happened:** on device (PR #10 dev build), Courses near me found Pines Crossing (Auburn, AL), but every hole asked you to tap its green.
- **Cause:** two things. (1) Its cached map was the empty "none" answer from 2026-12-10, when busy Overpass replied with nothing (the entry below); "none" was kept 30 days. (2) Even with fresh data the course has 15 green outlines in OpenStreetMap but no `golf=hole` lines, so nothing says which green is which hole: the server returns them as `unassigned_greens`, and the app ignored those. Checked against the real OSM data (read-only, via the OSM API, since all public Overpass servers were down or erroring): the server parser gives `partial`, 0 holes, 15 unassigned greens.
- **Fix:** `course-detail` re-checks a "none" answer after 3 days (was 30); deployed 2026-12-15 (v7). The app outlines the mapped greens; at the course a hole without a green uses the nearest mapped green no other hole uses, right away, with "Use this green" / "Pick another" (`src/geo/greenMatch.js`, `MapGreenBar`); in Set green a tap on or near an outline snaps to that green; a saved green keeps its outline for exact front/back (`buildHoleModels`).
- **Test:** `supabase/functions/tests/course-detail/handler_test.ts` ("an empty answer is checked again after 3 days"), `tests/unit/src/geo/greenMatch.test.js`, `tests/unit/app/(tabs)/round.test.js` ("greens on the map but no holes"), `courseApi.test.js` (outline on pins), `MapGreenBar.test.js`. Mutation checks: ignoring used greens and removing the snap each fail 2 tests.
- **Lesson:** when the server returns data the app doesn't use, check whether that's what the user is missing. Also: an empty answer from a shared service should expire fast.

## 2026-12-15: Tapping the map couldn't measure on a hole without a green
- **What happened:** on device, every tap on a hole with no green set the green ("Tap the middle of the green"), so there was no way to measure to a point. Measuring elsewhere only started from you when the app thought you were at the course, otherwise from the tee.
- **Cause:** a hole with no green opened green placement automatically, and placement uses the same tap. The measuring origin was the "at this course" position, not your actual location.
- **Fix:** placing a green is a mode you choose ("Set green for hole N", Cancel to leave), so taps measure by default. Measuring starts from your location wherever you are (miles past 1,000 yds), and from the tee only without a location.
- **Test:** `tests/unit/app/(tabs)/round.test.js` ("a hole without a green: taps measure …", "measuring uses your location even when you are not at the course"), `HoleMapView.test.js` ("measures from your location even away from the course …"). Put back the old origin and confirmed 3 tests fail. Green-setting tests now press "Set green" first (the deliberate change); "Later" became "Cancel".
- **Lesson:** don't give one gesture two meanings by default; make the rarer action an explicit mode.

## 2026-12-15: Keyboard covered the hole form and couldn't be closed
- **What happened:** on device (PR #10 dev build), typing strokes on the GPS Round screen brought up a number pad that covered the whole form below the map, with no way to close it.
- **Cause:** the map takes 55% of the screen, so the keyboard covered all of the scroll area under it (iOS can only scroll a focused field into the part of the scroll view left visible). The number pad has no return key, and nothing else closed the keyboard.
- **Fix:** the map folds away while the keyboard is open (`src/useKeyboardVisible.js`); a Done bar sits above the keyboard (`src/components/KeyboardDoneBar.js`, on both score fields); dragging the form down or tapping the map closes it.
- **Test:** `tests/unit/app/(tabs)/round.test.js` ("keyboard" block), `tests/unit/src/components/KeyboardDoneBar.test.js`, `tests/unit/src/useKeyboardVisible.test.js`, `ScoreEntryCard.test.js`, `HoleMapView.test.js`. Removed the map fold and confirmed the test fails. The real keyboard can't be shown in Jest, so it still needs checking on a device.
- **Lesson:** every number-pad field needs a way to close the keyboard, and a form under a fixed-height panel must be checked with the keyboard up.

## 2026-12-14: Finishing a round could lose queued scores or bring the round back
- **What happened:** in the GPS Round tab (PR #10, found in review, not seen on a device), Finish said queued scores "will be sent first" and then "Your round has been saved!", but (a) `finish()` didn't check the queue was empty after flushing, so scores that still failed were dropped once `finishRound` succeeded; (b) if a background retry was already running, `flush()` returned at once and Finish went ahead before it ended; (c) that retry could then write the cleared round back to storage, so a finished round reappeared on the next launch.
- **Cause:** `flush()` returned nothing and didn't let a second caller wait; `flushPendingSaves` treated "cleared meanwhile" like "read failed" and wrote the round back.
- **Fix:** `flush()` returns the number still unsent and joins a running flush; `finish()` refuses while scores are unsent (the screen then offers "Finish anyway"); a cleared round stays cleared.
- **Test:** `tests/unit/src/round/useRoundSession.test.js` ("finish waits for a flush already in progress …", "finish refuses while scores are still unsent …"), `tests/unit/src/round/roundStore.test.js` ("a round cleared meanwhile (finished) stays cleared"). Removed the guard and confirmed the test fails. The "concurrent flushes run once" test now awaits the second flush instead of expecting it to return at once (the deliberate behaviour change); it still checks the save is sent once.
- **Lesson:** an operation that promises "X happens first" must check X happened, not just that it was attempted.

## 2026-12-14: Migration script gave every migrated user the same password
- **What happened:** `scripts/migrate-to-supabase.mjs` (the one-time Render → Supabase move) created every migrated account with the fixed password `TempPassword123!` and a confirmed email. The script is in the repo, so anyone who knew a migrated user's email could sign in as them, unless they had changed their password since.
- **Cause:** a placeholder password was used instead of forcing a reset.
- **Fix:** the script now sets a random password and sends a reset email. Production checked 2026-12-14 (read-only, with the owner's OK): 0 of 17 accounts still had the old password (the check was confirmed to match a fresh hash of it, and every account has a password hash), so no reset was needed. Resolved.
- **Test:** `supabase/tests/repo/no_fixed_passwords_test.ts` fails on any literal `password: '…'` outside the test suites (run by `supabase/scripts/test.sh`). Confirmed it failed before the fix.
- **Lesson:** account-creating scripts use random passwords plus a reset email, never a shared one.

## 2026-12-14: subscription-verify gave access to refunded or ended subscriptions
- **What happened:** verify took the latest expiry date but ignored Apple's status (2 expired, 5 revoked) and the transaction's `revocationDate`. A refunded subscription whose period hadn't ended could be verified again (Restore, or calling the function) and regained access until the old expiry. `subscription-sync` already handled status but not `revocationDate`.
- **Cause:** the rule was written inline in sync (PR #9) and not shared with verify.
- **Fix:** `subscriptionEnded()` in `_shared/apple.ts`, used by both functions. Deployed to production 2026-12-15 (subscription-verify v24, subscription-sync v16).
- **Test:** `tests/subscription-verify/handler_test.ts` ("a refunded or ended subscription is refused …"), `tests/subscription-sync/handler_test.ts` ("a revoked latest transaction …"), `tests/_shared/apple_test.ts` (subscriptionEnded). Broke the check and confirmed the test fails.
- **Lesson:** one shared function for entitlement rules; a rule copied into two endpoints drifts.

## 2026-12-14: A lone subscription chain for another purchase could decide access
- **What happened:** `getSubscriptionState` used the chain whose `originalTransactionId` matched the stored one, but when Apple returned exactly one chain it used that chain even if its id was different, which the comment right above it said must not happen.
- **Cause:** the single-item fallback was kept when exact matching was added.
- **Fix:** the fallback only applies to an item with no `originalTransactionId` at all.
- **Test:** `tests/_shared/apple_test.ts` ("a lone chain for a different purchase does not decide access"). Confirmed it fails with the old fallback.
- **Lesson:** when a comment states an invariant, check every branch below it keeps it.

## 2026-12-14: Email confirmation link never signed the user in
- **What happened:** after tapping the link in the confirmation email, the app stayed on Verify Email, signed out.
- **Cause:** `AuthContext` only handles `?code=` (PKCE), but the client used supabase-js's default flow, `implicit` (`GoTrueClient.js` DEFAULT_OPTIONS in 2.98.0), whose links carry `#access_token=`. Also, a failed code exchange was ignored, and the callback screen could route before the exchange finished.
- **Fix:** `flowType: 'pkce'` in `src/supabase.js`; exchange errors become `authLinkError` `link_failed` (Verify Email explains it); `linkPending` keeps the callback screen waiting.
- **Test:** `tests/unit/src/supabase.test.js` (flowType), `tests/unit/src/AuthContext.test.js` (failed exchange, linkPending), `tests/unit/app/auth/callback.test.js` (waits), `tests/unit/app/verify-email.test.js`. Removed the wait and confirmed the test fails. Not yet checked on a device: the link only works on the phone that signed up (PKCE keeps its verifier there).
- **Lesson:** read the library's defaults before writing a handler for its output.

## 2026-12-14: No per-account limit on AI spend
- **What happened:** clients can write any JSON to `profiles.clubs`, which goes into every AI prompt, so a subscriber could store a huge map and make each request expensive. There was also no limit on how many AI requests an account could make.
- **Cause:** no server-side validation of client-writable data that feeds a paid API.
- **Fix:** migration 007: a check on new `clubs` writes (≤ 30 clubs, names ≤ 40 chars, 0–500 yd) and `ai_usage` + `consume_ai_request()` (service_role only). The AI gate in `_shared/ai.ts` refuses an oversized map (400) and allows 150 AI requests per account per UTC day (429). The Clubs screen clamps yards to 0–500. Migration 007 applied in production 2026-12-14 (`docs/applied-migrations.md`). The AI functions were redeployed 2026-12-15, so the limits are enforced in production.
- **Test:** `supabase/tests/db/ai_usage_test.ts`, `supabase/tests/db/profiles_test.ts` (clubs check), `tests/_shared/ai_test.ts` (size, quota, 429/503), `tests/unit/app/(tabs)/clubs.test.js` (clamp). Broke the quota and size checks and confirmed the tests fail.
- **Lesson:** validate every client-writable column that ends up in a paid API call, and cap paid calls per account.

## 2026-12-14: App finished Apple purchases before the server confirmed them
- **What happened:** the paywall called `finishTransaction` and only then `subscription-verify`. If verify failed (network, server error), the user had paid, StoreKit considered the purchase done, and the app showed no access until they found Restore.
- **Cause:** the finish was inside `connectAndPurchase`, before the server call.
- **Fix:** the purchase is finished after verify succeeds; a failed verify leaves it unfinished.
- **Test:** `tests/unit/src/PaywallScreen.test.js` (call order; "server rejects: … left unfinished").
- **Lesson:** finish a transaction only after it has been delivered (here: recorded by the server).

## 2026-12-10: Busy Overpass saved "no hole data" for Pebble Beach; Courses near me found nothing
- **What happened:** on device, Pebble Beach (fully mapped in OpenStreetMap: 18 holes, 22 greens) opened with tap-to-set greens, and Courses near me found 0 courses. Both rows were stored as successful empty answers (`hole_data_status = 'none'`, a search cell with no course ids), with no error recorded.
- **Cause:** the public Overpass server was overloaded (map queries timed out at 30 s twice from here) and sometimes answers with no elements instead of an error. An empty answer was trusted. Also, name search results (Geoapify/Photon) have no bbox and the upsert overwrote any saved bbox with null, so map queries fell back to a 1.2 km circle.
- **Fix:** a map reply that is missing the course element it asked for by id is now a retryable error, not "none". Map queries get 45 s per try and 100 s overall. Courses near me uses Geoapify Places first, then Overpass. The upsert keeps a saved bbox when the new result has none.
- **Test:** `tests/_shared/courseProvider_test.ts` ("a reply without the requested course is a failed fetch", "searchNearby with a Geoapify key ..."), `tests/_shared/geoapify_test.ts` (golfCoursesNear), `tests/course-search/handler_test.ts` ("keeps the outline already saved"). Broke the guard briefly and confirmed the test fails.
- **Lesson:** never treat an empty reply from a shared public service as "nothing here" when the request names something that must exist. Check the reply contains it. Repeated pattern: the empty-cell entry of 2026-12-09 was the same mistake on the search side.

## 2026-12-09: LocationIQ keys rejected; name search moved to Geoapify
- **What happened:** the LocationIQ fix for name search never worked. Two freshly created `pk.` tokens, 35 characters with no hidden characters, both got `{"error":"Invalid key"}`, even from the user's own Terminal.
- **Cause:** unknown, on LocationIQ's side (verified email, no restrictions).
- **Fix:** removed the LocationIQ path. `_shared/geoapify.ts` uses Geoapify when `GEOAPIFY_API_KEY` is set. It geocodes the name, then lists `sport.golf_course` places within 3 km of up to 3 distinct spots, because neither endpoint alone gives golf-only results with OSM ids worldwide (checked against the live API). Names that match the query come first. Town lookups use Geoapify's reverse geocoding. The app credits "Powered by Geoapify".
- **Test:** `tests/_shared/geoapify_test.ts`, plus the Geoapify tests in `tests/_shared/courseProvider_test.ts`. Also checked live: Pebble Beach, Torrey Pines, the St Andrews Old Course and Bethpage all return the right OSM ids and towns.
- **Lesson:** before building on a provider, check a real key and real responses from it. Adding "golf" to a query that already says "course" sent the geocoder to the wrong town (guarded by a test).

## 2026-12-09: Name search "busy" in production: Photon and Nominatim refuse Supabase's servers
- **What happened:** on the first device test, every name search (e.g. "Pebble Beach") showed "Course search is busy". The logs show `Photon HTTP 403` and then `Nominatim HTTP 403` on every request.
- **Cause:** both free public services block Supabase's shared server IP addresses. The same request with the same User-Agent works from a home connection, which is where the name search had been checked. The place lookups (reverse geocoding) hit the same block.
- **Fix:** `_shared/nominatim.ts` switches to LocationIQ (hosted Nominatim, same API, keyed) when the `LOCATIONIQ_API_KEY` secret is set. The app credits LocationIQ under the search results, as its free plan requires.
- **Test:** `tests/_shared/nominatim_test.ts` ("with LOCATIONIQ_API_KEY set..."), plus a CoursePicker credits test.
- **Lesson:** test calls to outside services from the deployed server, not from a laptop. Free public geocoders often block cloud IPs.

## 2026-12-09: An empty nearby search was cached for 30 days
- **What happened:** "Courses near me" returned no courses, and the server stored that empty result for the golfer's grid cell, so the next 30 days of nearby searches there would show nothing. The courses table was empty at the time.
- **Cause:** a fresh cell was trusted whatever it held. Overpass was overloaded that day (the main server at capacity, both mirrors returning "database missing"), and an empty reply was taken as "no golf here".
- **Fix:** a cell with no course ids is never treated as fresh. Overpass replies with a remark and no elements count as failures and are retried.
- **Test:** `tests/course-search/handler_test.ts` ("a cached cell with no courses is not trusted"), plus `tests/_shared/overpass_test.ts` ("an empty result with any remark...").
- **Lesson:** don't cache a negative result from an unreliable source for long.

## 2026-12-09: Sign-in session over SecureStore's 2 KB limit
- **What happened:** the dev build warned "Value being stored in SecureStore is larger than 2048 bytes". Expo says a future SDK may throw, which would sign everyone out.
- **Cause:** Supabase saves the whole session (tokens plus user) as one Keychain value.
- **Fix:** `src/chunkedSecureStore.js` splits it into pieces of at most 600 characters (under 2048 bytes) in the Keychain, and still reads sessions saved the old way.
- **Test:** `tests/unit/src/chunkedSecureStore.test.js`.
- **Lesson:** keep SecureStore values small. Use it for tokens, not whole objects.

## 2026-12-09: A later nearby search erased a course's city
- **What happened:** a course found by name search showed "San Diego, CA". After a "Courses near me" search covered the same course, the city was blank.
- **Cause:** `course-search` upserted provider results as they came back. Overpass (nearby) results rarely carry `addr:city`, so the upsert wrote `city = null` over the saved value.
- **Fix:** before the upsert, `upsertCourses` reads the saved rows and keeps their city, region and country where the new result has none. A non-empty new value still wins.
- **Test:** `supabase/functions/tests/course-search/handler_test.ts` ("a search result without a place keeps the place already saved"). Removing the merge fails it.
- **Lesson:** an upsert from a source with optional fields must not overwrite known values with nulls.

## 2026-12-09: Courses from "Courses near me" had no town under the name
- **What happened:** most results from the nearby search showed only a distance, with no place to tell similarly named courses apart.
- **Cause:** OpenStreetMap golf courses seldom have `addr:city` tags, and the nearby search used only those tags.
- **Fix:** `_shared/coursePlaces.ts` looks up missing towns with Nominatim reverse geocoding after the reply (`EdgeRuntime.waitUntil`). It does at most 10 per search, one at a time, about 1 a second (Nominatim's policy), and saves each result only where the city is still blank. The first search shows the course without a town; later searches show it.
- **Test:** `tests/_shared/coursePlaces_test.ts`, plus three course-search handler tests (lookup and save, failures, waitUntil). Removing the blank-only guard fails one.
- **Lesson:** check which tags the data source actually fills before relying on them. Photon was down while this was built, so don't add a hard dependency on a single free geocoder.

## 2026-12-09: Unpinned supabase-js import: CI ran a newer version than local tests
- **What happened:** the first CI run failed `delete-account: deletes only the caller` (500 instead of 204), though it passed locally.
- **Cause:** the functions imported `https://esm.sh/@supabase/supabase-js@2`, which resolves to the newest 2.x wherever it's downloaded. CI got 2.120.0, where `auth.admin.deleteUser` first sends `GET /admin/users/{id}`, and the test's fake server didn't route that request. Local Deno had an older copy cached. Deploys have the same problem: each `functions deploy` bundles whatever 2.x is newest that day.
- **Fix:** pinned to `@supabase/supabase-js@2.120.0` in `_shared/supabase.ts` and `_shared/auth.ts`. The delete-account test now routes the lookup, and covers the lookup failing.
- **Test:** `supabase/functions/tests/structure_test.ts` ("remote imports in function code are pinned to an exact version") fails on any `esm.sh`/`npm:`/`jsr:` import in function code without an exact x.y.z version.
- **Lesson:** pin remote imports exactly. Reproduce CI-only failures with `deno test --reload=https://esm.sh` before guessing.

## 2026-12-09: App tests timed out on the CI runner
- **What happened:** the first CoursePicker test hit Jest's 5 s default timeout on GitHub Actions (its file took 13.8 s, cold and with coverage on). Locally it takes under a second.
- **Cause:** shared CI runners are several times slower than a laptop.
- **Fix:** `testTimeout: 20000` in `mobile/jest.config.js`. The assertions are unchanged.
- **Test:** the CI run itself.
- **Lesson:** set a CI-safe Jest timeout when adding a suite, rather than relying on the default.

## 2026-12-09: Generated coverage report committed to git (my mistake)
- **What happened:** commit `af4e6ea` added 58 files under `mobile/coverage/`, and every test run then showed them as changed.
- **Cause:** I ran `jest --coverage` and committed with a broad `git add`. `.gitignore` had no entry for the folder.
- **Fix:** `git rm -r --cached mobile/coverage` and added `mobile/coverage/` to `.gitignore`.
- **Test:** `.gitignore` now covers it, so `git status` stays clean after `npm test`.
- **Lesson:** check `git status` for generated folders before committing, and ignore a tool's output folder when adding the tool.

## 2026-12-09: A round left open on the phone came back forever
- **What happened:** `useRoundSession` is meant to drop a locally stored round that is more than 24 hours old with nothing left to sync. It never did, so a round someone forgot to finish reopened on every launch.
- **Cause:** `roundStore.loadActiveRound()` rebuilt the stored object field by field and left out `startedAt`. The age check (`local.startedAt && …`) was therefore always false.
- **Fix:** `loadActiveRound` keeps `startedAt`.
- **Test:** `mobile/tests/unit/src/round/roundStore.test.js` ("round-trips and fills defaults") and `useRoundSession.test.js` ("drops a local round older than 24 hours"). Both fail when `startedAt` is dropped (checked by breaking it).
- **Lesson:** when a loader copies fields one by one, test the round trip with every field set, not just the defaults.

## 2026-12-09: History and resume showed the wrong +/- when some holes had no par
- **What happened:** `formatRound` in `mobile/src/api.js` (used by History and by resuming from the server) subtracted the total par from strokes on *every* hole. Holes saved without a par made the score look worse than it was (e.g. +4 instead of +1).
- **Cause:** the strokes sum wasn't filtered the same way as the par sum. `useRoundSession` already used the right rule, so the live round and History disagreed.
- **Fix:** only holes with a par count toward +/- in both places.
- **Test:** `mobile/tests/unit/src/api.test.js` ("getActiveRound returns the newest unfinished round…").
- **Lesson:** when two places compute the same total, test them against the same example.

## 2026-12-09: Icon-only buttons had no accessibility label
- **What happened:** VoiceOver had nothing useful to read for the hole-suggestion close button, the map's clear-measurement button, the sign-out header button, the History delete buttons, or several loading spinners.
- **Cause:** icon-only `TouchableOpacity`s with no `accessibilityLabel`.
- **Fix:** added labels ("Dismiss suggestion", "Clear measurement", "Sign out", "Delete round at …", "Loading", "Searching", "Purchasing", "Asking Club Sense").
- **Test:** the app tests find these controls by label (`getByLabelText`), so removing a label fails a test.
- **Lesson:** find controls in tests by label, the way a person using VoiceOver would. An icon-only button that a test can't find by label is an accessibility bug.

## 2026-12-09: Jest test-isolation gotchas while building the app suite (my mistakes)
- **What happened:** several app tests passed or failed for the wrong reason:
  - a `/^Hole 1/` regex also matched "Hole 19";
  - a persistent `mockImplementation` leaked into later tests, while `clearMocks` only clears call history;
  - a failed test left an unused `mockResolvedValueOnce` that the next test then picked up;
  - `settings.js` keeps the Tournament-mode flag in module state across tests;
  - `jest.isolateModules` with React Native loaded a second React ("Cannot read properties of null (reading 'useReducer')").
- **Cause:** shared state between tests, and over-broad matchers.
- **Fix:**
  - exact text matches;
  - `mockImplementationOnce` for one-off behaviour;
  - `setTournamentMode(false)` in `beforeEach`;
  - a separate test file (`PaywallScreen.noIap.test.js`) where `isolateModules` couldn't work. It's still usable for plain modules (`settings.test.js`) when the testing library is loaded from `@testing-library/react-native/pure` inside the same isolated registry.
- **Test:** the suite itself. Each case was re-run on its own and in the full run.
- **Lesson:**
  - match text exactly;
  - reset module-level state in `beforeEach`;
  - don't use `isolateModules` around React Native components.

## 2026-12-09: `npx expo install eslint` picked ESLint 10 and put the config in dependencies
- **What happened:** ESLint failed with "Cannot find module 'typescript'", and `eslint-config-expo` was listed under `dependencies`.
- **Cause:** ESLint isn't in Expo's bundled-version list, so `expo install` took the latest release. `eslint-config-expo`'s TypeScript plugin also needs `typescript`.
- **Fix:** `npm install --save-dev eslint@^9 eslint-config-expo@~10.0.0 typescript@~5.9.2`.
- **Test:** CI runs `npm ci` and then `npm run lint` (`eslint . --max-warnings 0`).
- **Lesson:** check where `expo install` put a package and which version it chose for anything Expo doesn't pin.

## 2026-12-09: Server coverage looked like 84% but most code was never tested
- **What happened:** `deno coverage` reported 84% for the edge functions, but none of the 11 function entry points, `apple.ts` or `auth.ts` had any tests. Deno only counts files that a test imports.
- **Cause:** the functions called `Deno.serve` at import time, so tests couldn't import them, and nothing checked for missing test files.
- **Fix:** each function's logic moved to `handler.ts` (exported `handler`), with `index.ts` reduced to the 2-line entrypoint. Tests now exist for every file, and coverage is 100% for lines, branches and functions.
- **Test:** `supabase/functions/tests/structure_test.ts` fails when a source file has no mirrored test, an `index.ts` holds logic, or a table has no DB test. `supabase/scripts/check-coverage.ts` fails below the thresholds.
- **Lesson:** a coverage number only means something when every source file is loaded. Guard it with a structure test.

## 2026-12-09: My test changed a shared environment variable for later test files (my mistake)
- **What happened:** a `getOverpassEndpoints` test deleted `OVERPASS_ENDPOINTS`, which other test files set when they load. All Deno test files share one process.
- **Cause:** a test mutated global state without restoring it.
- **Fix:** the test saves and restores the variable in `finally`.
- **Test:** the full suite (`supabase/scripts/test.sh`) runs every file in one process, so a leak shows up as failures in later files.
- **Lesson:** tests that touch `Deno.env`, `globalThis.fetch` or the clock must restore them.

## 2026-12-09: supabase-js hides network failures as "not signed in"
- **What happened:** a test that made the network throw expected a 500, but got 401.
- **Cause:** `auth.getUser()` catches fetch errors and returns `{ user: null, error }`, so handlers answer 401 when Supabase Auth is unreachable.
- **Fix:** none needed in code. The test reaches the catch path another way.
- **Test:** `functions/tests/delete-account/handler_test.ts`.
- **Lesson:** a burst of 401s in production can mean Supabase Auth is down, not that users are signed out.

## 2026-12-09: Supabase CLI temp folder showed up as untracked
- **What happened:** `supabase/.temp/linked-project.json` (written by `supabase link`) appeared in `git status`.
- **Cause:** `.gitignore` did not cover the CLI's local state folder.
- **Fix:** added `supabase/.temp/` to `.gitignore`.
- **Test:** none (git config, not code).
- **Lesson:** keep tool state folders out of the repo. Check `git status` before committing.

## 2026-10-01: Facility with two full courses was offered as "nines"
- **What happened:** TPC Sawgrass (Stadium + Valley, 18 holes each) showed "Which nines? Pick one or two", so a user could combine two 18-hole courses.
- **Cause:** the course picker assumed every multi-loop course was made of nines.
- **Fix:** `CoursePicker.js` detects loops with holes above 9 and asks "Which course?" with a single choice.
- **Test:** none automated (component has no test harness yet). Checked by bundling; still needs a device check.
- **Lesson:** don't assume a loop is a nine. Check the real course layouts (27-hole, 36-hole facilities).

## 2026-10-01: Interleaved courses were mixed up by position clustering
- **What happened:** at TPC Sawgrass, Stadium and Valley holes were assigned to the wrong loop.
- **Cause:** duplicate hole numbers were grouped only by k-means on position. The two courses interleave, so position can't separate them.
- **Fix:** `osmGolf.ts` groups by course name in hole names ("Stadium 7") first, and falls back to position.
- **Test:** `osmGolf_test.ts`, "duplicate hole numbers are split by course name in the hole names".
- **Lesson:** use explicit OSM data (names/tags) before falling back to geometric guesses.

## 2026-10-01: Neighbouring course's holes pulled into the St Andrews Old Course
- **What happened:** the Old Course came back with holes from adjoining courses.
- **Cause:** the boundary filter tested only the hole line's midpoint, and some neighbouring holes have their midpoint inside this boundary.
- **Fix:** a hole line must lie inside the boundary (with buffer) along its whole length.
- **Test:** `osmGolf_test.ts`, "a neighbouring course's hole that crosses the boundary is left out".
- **Lesson:** test parsers against adjoining real-world courses, not just isolated synthetic ones.

## 2026-10-01: Name search timed out or missed well-known courses
- **What happened:** with a location, name search always timed out. Without one, Nominatim missed courses like Torrey Pines.
- **Cause:** an Overpass case-insensitive name regex over a 150 km radius is too heavy for the public servers. Nominatim's free-text search doesn't match partial names well.
- **Fix:** name search now uses Photon (`_shared/photon.ts`), with Nominatim (query "<name> golf course") as the fallback.
- **Test:** `provider_test.ts` photon and nominatim tests. The Photon-fails-then-Nominatim fallback path in `OsmProvider.searchByName` has no test yet.
- **Lesson:** a design passing unit tests against fake fetches isn't enough. Run new external-API code against the live service before shipping.

## 2026-10-01: Overpass mirrors hung and used up the request budget
- **What happened:** course fetches took ~60 s or failed.
- **Cause:** endpoint rotation moved to the mirrors after one 429/504 from the main server. Both mirrors hung until timeout.
- **Fix:** the main server gets two tries before the mirrors (`overpass.ts`).
- **Test:** `provider_test.ts`, "overpass: retries the first endpoint, then the mirrors…".
- **Lesson:** public mirrors can't be trusted. Order fallbacks by observed reliability.
