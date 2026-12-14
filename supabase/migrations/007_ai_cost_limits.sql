-- Cap what one account can spend on the AI endpoints.
--
-- 1. profiles.clubs is client-writable (migration 003) and goes into every AI prompt, so a
--    huge map made every request expensive. It must now be a JSON object of at most 30 clubs,
--    names up to 40 characters, yards a number from 0 to 500. Added NOT VALID so existing rows
--    are not checked (the migration can't fail on old data); every new write is checked.
-- 2. A per-user daily request count, used by the AI edge functions through
--    consume_ai_request() (service_role only). Clients can't read or change it.
--
-- Safe with the code already in production: nothing reads ai_usage until the new edge
-- functions are deployed, and the app only writes clubs it builds from its own club list.

create or replace function public.valid_club_map(clubs jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select clubs is null or (
    jsonb_typeof(clubs) = 'object'
    and (select count(*) from jsonb_object_keys(clubs)) <= 30
    and not exists (
      select 1 from jsonb_each(clubs) as c(name, yards)
      where length(c.name) > 40
        or jsonb_typeof(c.yards) <> 'number'
        or (c.yards)::text::numeric < 0
        or (c.yards)::text::numeric > 500
    )
  )
$$;

alter table public.profiles
  add constraint profiles_clubs_valid check (public.valid_club_map(clubs)) not valid;

create table public.ai_usage (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  requests int not null default 0,
  primary key (user_id, day)
);

alter table public.ai_usage enable row level security;
-- No policies and no client privileges: only service_role (which bypasses RLS) touches it.
revoke all on public.ai_usage from anon, authenticated;

-- Counts one AI request for p_user today (UTC). Returns false, without counting, once the
-- user has made p_daily_limit requests today.
create or replace function public.consume_ai_request(p_user uuid, p_daily_limit int)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  used int;
begin
  insert into public.ai_usage as u (user_id, day, requests)
  values (p_user, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, day) do update
    set requests = u.requests + 1
    where u.requests < p_daily_limit
  returning u.requests into used;
  return used is not null;
end;
$$;

revoke execute on function public.consume_ai_request(uuid, int) from public, anon, authenticated;
grant execute on function public.consume_ai_request(uuid, int) to service_role;
