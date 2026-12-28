-- 2026-12-28: age_condition and age_filter only accept the formats the site
-- can read.
--
-- Why: the homepage reads age_condition as a range ("8-13") to highlight the
-- "with an adult" text on a card. Five listings added directly to the table
-- on Dec 16-20 had a sentence there instead ("13 and under need an adult with
-- them"), so the highlight silently never appeared. Now the write is refused.

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'opportunities_age_condition_format' and conrelid = 'public."Opportunities"'::regclass
  ) then
    alter table public."Opportunities"
      add constraint opportunities_age_condition_format
      check (age_condition is null or case
        when age_condition ~ '^[0-9]{1,2}-[0-9]{1,2}$'
        then split_part(age_condition, '-', 1)::int <= split_part(age_condition, '-', 2)::int
        else false end);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'opportunities_age_filter_format' and conrelid = 'public."Opportunities"'::regclass
  ) then
    alter table public."Opportunities"
      add constraint opportunities_age_filter_format
      check (age_filter is null or case
        when age_filter in ('all', 'varies') then true
        when age_filter ~ '^[0-9]{1,2}[+]$' then true
        when age_filter ~ '^[0-9]{1,2}-[0-9]{1,2}$'
        then split_part(age_filter, '-', 1)::int <= split_part(age_filter, '-', 2)::int
        else false end);
  end if;
end $$;

comment on column public."Opportunities".age_condition is
  'Ages that need an adult with them, as a plain range like 8-13 (never a sentence). Null when no age does. Highlights the part of age_display in brackets, so age_display needs one, like "14+ solo (8-13 w/ adult)". Waivers and other rules go in card_note.';
comment on column public."Opportunities".age_filter is
  'Every age that can attend, with or without an adult: all, varies, 14+ or 12-18. When null the site uses age_min and up.';
