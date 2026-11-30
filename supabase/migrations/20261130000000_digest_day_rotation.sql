-- Seven-day digest rotation (2026-11-30).
--
-- Resend's free plan allows 100 emails a day in total, so instead of
-- everyone getting the weekly digest on Monday, each subscriber gets a fixed
-- digest day and the cron (api/send-digest.js) runs every day for that day's
-- group, at most 90 emails a day.
--
-- Days are UTC weekdays numbered like JavaScript's getUTCDay():
-- 0 = Sunday, 1 = Monday ... 6 = Saturday.
--
-- Run once, by hand, in the Supabase SQL editor. Safe to re-run.

alter table public.profiles
  add column if not exists digest_day smallint,
  add column if not exists digest_sent_through timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_digest_day_check' and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_digest_day_check check (digest_day between 0 and 6);
  end if;
end $$;

comment on column public.profiles.digest_day is
  'UTC weekday (0 = Sunday, 6 = Saturday) this person''s weekly digest goes out on. Set by api/send-digest.js, never by the person.';
comment on column public.profiles.digest_sent_through is
  'Everything published up to this moment has already been covered by this person''s digest (sent, or checked and had no matches). Set by api/send-digest.js.';

-- Everyone who exists now keeps their Monday digest.
update public.profiles set digest_day = 1 where digest_day is null;

-- The "Users can update own profile" policy lets a signed-in person update
-- ANY column of their own row (table-level UPDATE grant, no column list).
-- Moving yourself onto a full day would break the daily cap, so these two
-- columns may only be changed by the service role (api/send-digest.js) or
-- by hand in the SQL editor. The account page's own saves (interests,
-- availability, unsubscribed) never touch them, so they keep working.
create or replace function public.profiles_protect_digest_columns()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  if coalesce(auth.role(), '') in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.digest_day := null;
      new.digest_sent_through := null;
    elsif new.digest_day is distinct from old.digest_day
       or new.digest_sent_through is distinct from old.digest_sent_through then
      raise exception 'digest_day and digest_sent_through are managed by Elpys'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists profiles_protect_digest_columns on public.profiles;
create trigger profiles_protect_digest_columns
  before insert or update on public.profiles
  for each row execute function public.profiles_protect_digest_columns();
