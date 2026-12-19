-- 2026-12-18: site switches. On/off switches for features that are built but
-- stay hidden from visitors until Krish turns one on at /admin-features.
-- Asked for by Krish on 2026-12-16 ("add that on admin, you can toggle on or
-- off features like that"). Not applied to production until he says yes.
--
-- One row per feature. The public pages read it with the anon key through
-- supabase-client.js fetchSiteFeatures(), and treat a missing table, a
-- missing row or any error as "off", so the site looks and behaves exactly as
-- before until a switch is turned on. Only api/admin.js (service role, behind
-- the admin password) can change it.
--
-- Both switches start off.

create table if not exists public.site_features (
  key        text primary key,
  enabled    boolean not null default false,
  updated_at timestamptz not null default now()
);

comment on table public.site_features is
  'On/off switches for site features (search_bar, map_pin_clusters). Read publicly by the site; changed only from /admin-features through api/admin.js. A missing row counts as off.';

alter table public.site_features enable row level security;

-- Visitors may read the switches (the pages need them), nothing else.
revoke all on public.site_features from anon, authenticated;
grant select on public.site_features to anon, authenticated;

drop policy if exists "Anyone can read site switches" on public.site_features;
create policy "Anyone can read site switches"
  on public.site_features
  for select
  to anon, authenticated
  using (true);

insert into public.site_features (key, enabled)
values ('search_bar', false),
       ('map_pin_clusters', false)
on conflict (key) do nothing;
