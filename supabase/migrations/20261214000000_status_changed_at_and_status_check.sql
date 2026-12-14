-- 2026-12-14: when a listing's status last changed, retention counted from
-- it for pending rows, and a CHECK on the four status values. Approved by
-- Krish the same day.
--
-- Why: enforce_retention deleted pending rows whose created_at was more than
-- 12 months old. A listing that was live for a year and then went back to
-- pending (via "Move to pending" from the Unpublished section) would be
-- deleted at the next 1st of the month, before anyone looked at it. Rows 91
-- and 100 (created 2026-07-07) would hit that from July 2027.
--
-- status_changed_at is stamped by a trigger on every change of status (and on
-- insert). Existing rows are backfilled to created_at, so retention behaves
-- exactly as before for everything already in the table. Admin-only column:
-- anon has column-level SELECT grants on Opportunities, and none is added
-- here, so it never reaches the public site.

alter table public."Opportunities"
  add column if not exists status_changed_at timestamptz;

update public."Opportunities"
   set status_changed_at = created_at
 where status_changed_at is null;

alter table public."Opportunities"
  alter column status_changed_at set default now();

comment on column public."Opportunities".status_changed_at is
  'When status last changed (set by the opportunities_stamp_status_change trigger). Rows that existed on 2026-12-14 were backfilled to created_at. enforce_retention counts 12 months for pending rows from here.';

create or replace function public.opportunities_stamp_status_change()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  if tg_op = 'INSERT' then
    new.status_changed_at := coalesce(new.status_changed_at, now());
  elsif new.status is distinct from old.status then
    new.status_changed_at := now();
  end if;
  return new;
end;
$function$;

drop trigger if exists opportunities_stamp_status_change on public."Opportunities";
create trigger opportunities_stamp_status_change
  before insert or update on public."Opportunities"
  for each row execute function public.opportunities_stamp_status_change();

-- Same function as before (20260930000000_retention_covers_rejected.sql),
-- except a pending row's 12 months now run from when it became pending.
create or replace function public.enforce_retention()
returns table(feedback_deleted integer, submissions_deleted integer)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  fb integer := 0;
  sub integer := 0;
begin
  delete from public."Feedback"
   where created_at < now() - interval '12 months';
  get diagnostics fb = row_count;

  delete from public."Opportunities"
   where (status = 'pending'
          and coalesce(status_changed_at, created_at) < now() - interval '12 months')
      or (status = 'rejected'
          and coalesce(rejected_at, created_at) < now() - interval '12 months');
  get diagnostics sub = row_count;

  raise notice 'enforce_retention: % feedback, % submissions deleted', fb, sub;
  return query select fb, sub;
end;
$function$;

-- Only the four statuses the site uses. Every row already has one of them.
-- pending = waiting for approval, published = live, unpublished = taken
-- down by hand, rejected = turned down (kept as the record of why).
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'opportunities_status_check' and conrelid = 'public."Opportunities"'::regclass
  ) then
    alter table public."Opportunities"
      add constraint opportunities_status_check
      check (status in ('pending', 'published', 'rejected', 'unpublished'));
  end if;
end $$;
