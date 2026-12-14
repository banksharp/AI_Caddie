# Applied migrations (production, project gnfokeidwbmzgykmwluz)

Newest first. Record each migration when it is applied, with how it was checked.

| Migration | Applied | How | Verified |
|---|---|---|---|
| 007_ai_cost_limits.sql | 2026-12-14 | `supabase db push --remote` (CLI 3.6.0; dry run first showed only 007) | ai_usage: RLS on, 0 policies, no anon/authenticated grants, 0 rows; consume_ai_request: execute for service_role only (anon/authenticated false); profiles_clubs_valid present (NOT VALID); 0 existing profiles break the clubs rule. |
| 006_courses_gps.sql | 2026-12-09 | `supabase db push --linked` | RLS on for all 4 new tables; policies present; authenticated: SELECT on courses/course_holes, S/I/U/D on user_hole_pins, nothing on course_search_cells; anon: nothing; claim_course_fetch/replace_course_holes service_role only; search_courses_by_name authenticated only; rounds.course_id/loop_keys/finished_at added; pg_trgm in `extensions`. |
| 001–005 | before 2026-10 | earlier sessions | `migration list` shows local = remote |
