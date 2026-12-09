# Bug log

Mistakes found in this project, newest first, so they aren't made again.
Read this before starting work. Add an entry for every bug found.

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
