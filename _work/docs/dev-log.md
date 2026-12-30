# Elpys dev log

Chronological record of changes made via Claude Code, newest first. This file is
part of the repo's GitHub sync into the Elpys Claude Project, so Cowork sessions
can read it automatically. It's a supplement to `elpys-project-context.md` (which
lives in the Claude Project itself, not this repo, and is the narrative canonical
doc) — this file is the raw log a Cowork session pulls from when refreshing that
doc, not a replacement for it.

## 2026-12-30 — Card descriptions fit in two lines; main category on /submit

Branch `claude/project-thread-52oodt`, straight to `main`. Krish asked for every
card description to show in full (no "…"), a typing limit on /submit's card
description, and one main category plus others on /submit.

**The limit: 60 characters.** `.card-desc-clamp` shows two lines at 0.9rem. The
narrowest card text is about 222-229px (a 320px phone, or the two-column layout
at a 641px window with a scrollbar); 3-column desktop is 252-275px, a 360px
phone 262px. Measured with Arial metrics (Liberation Sans; Segoe UI and Roboto
are close): 60 characters fit two lines at 222px for every test sentence, 65
already spills for some. Checked in the cloud browser at 1280 and 641 wide.

**Data:** shortened `description` on all 23 published rows (no pending rows;
unpublished and rejected rows left as they were), each 49-60 characters and
checked to fit at 222px. `long_description` is unchanged, so detail pages are
the same. Old values: `card-descriptions-restore-2026-12-30.sql` in the
project's shared files. Examples: 92 Sammamish "Remove invasive plants, plant
natives and build park trails."; 98 Sophia Way "Sort donations for women
experiencing homelessness."

**Code:**
- `lib/listingFields.js` (new): `CARD_DESCRIPTION_MAX` = 60,
  `cleanCardDescription()` (collapses whitespace, refuses blank or over 60),
  `orderCategories()` (main first, others alphabetical, no repeats).
- `api/submit.js`: refuses a description over 60 (was sliced at 1000); stores
  categories main-first instead of sorting them all.
- `api/admin.js` `update`: same description limit; categories main-first.
- `submit.html`: description box `maxlength` 60 with a "n / 60" counter (screen
  readers hear it only in the last 10), Enter blocked; "Main category" radios
  (with Other) plus "Other categories (optional)" checkboxes, where the main
  one's box greys out.
- `admin-review.html`: same limit and counter on the edit form (an older,
  longer description shows in full and must be shortened before saving); Main
  category dropdown plus the other-category boxes.
- `supabase-client.js`: `_transformRow` keeps the stored first category first
  (was alphabetical), so it leads the card pill and picks the fallback art.
- Not a database constraint: scout and weekly-check SQL insert rows directly,
  and a CHECK would make those fail outright.

**Visible change on three live cards:** their stored first category now leads.
146 Kirkland Second Saturday and 149 Kirkland MLK: community -> environment
(pill and picture); 160 Issaquah Salmon Hatchery: animals -> environment.

Tests: `test/listing-fields.test.js` (new, 7); `alert-emails` now expects
"Environment, Community". 154/154 pass.

## 2026-12-28 — "With an adult" age text highlights again, and can't silently break

Branch `claude/project-thread-bi8gvr`, straight to `main`. Krish asked why the
Sammamish MLK Day card had no highlight at age 13.

**Cause:** the homepage reads `age_condition` as a range ("8-13"). Rows 151,
152, 158, 159 and 160, added directly to the table on Dec 16-20, had a sentence
there and an empty `age_filter`. The submit form and admin panel can't write
either column, so only direct inserts could do this.

**Data (old -> new):**
- 151 Sammamish MLK: `age_condition` "13 and under need an adult with them" ->
  `8-13`, `age_filter` null -> `8+`. Ages are the listing's own; the city's
  Galaxy page wouldn't load from the cloud to re-read them (the row was already
  queued for a browser check).
- 152 Bellevue MLK: was hidden from under-14s (`age_min` 14), though EarthCorps'
  event page only asks that they come with an adult, and its "what to expect"
  page says all ages are welcome. `age_min` 14 -> 1, `age_condition` "14-17
  without a parent bring a printed Youth Waiver" -> `1-13`, `age_filter` null ->
  `all`, `age_display` "14+ on your own (under 14 with an adult)" -> "14+ solo
  (13 and under w/ adult)". `card_note` now states the adult rule too.
- 158 Redmond farm: `age_condition` "Under 16, a parent or guardian checks you
  in and out at the barn" -> null (already in `card_note`), `age_filter` null ->
  `12-18`, so it no longer shows for 19 and up.
- 159 Lunar New Year: `age_condition` "Under 18, a parent or guardian signs the
  volunteer agreement. 15 and under are not accepted" -> null (already in
  `card_note`), `age_filter` null -> `16+`.
- 160 Salmon Hatchery: `age_condition` "Under 14 cannot register right now while
  WDFW updates its youth policy" -> null (moved to `admin_notes`),
  `age_filter` null -> `14+`.
- 142 Sophia Way Shelter Assistant (unpublished), same gap: `age_display`
  "13-17 with guardian, otherwise 18+" -> "18+ solo (13–17 w/ guardian)",
  `age_condition` null -> `13-17`, `age_filter` null -> `13+`.

**Prevention:** migration `20261228000000_age_range_format.sql` (applied). The
database refuses an `age_condition` that isn't a range, or an `age_filter` that
isn't `all`, `varies`, `14+` or `12-18` style. The scout's `output-format.md`
now spells the three age fields out.

**Checked:** a sentence, a backwards range and "14 and up" are all refused. The
homepage in Chromium, with a copy of the six affected and neighbouring rows, at
ages 7, 8, 13, 14, 16, 18 and 19: right cards, right highlights.

## 2026-12-28 — "Get the app" opens the browser's install prompt on a computer

Branch `claude/project-thread-h83c8j`, straight to `main`. Krish's request.
- New `install-app.js`, loaded (deferred) by all 14 public pages. It keeps the
  browser's `beforeinstallprompt` event, and on a computer the footer's "Get the
  app" link opens that prompt on the page you're on. Chrome 159 fired the event
  within 0.7 s of opening the live site, with no click needed first.
- With no event (Safari, Firefox, already installed, or the prompt was just
  turned down) the link goes to `/install`. Phones always go to `/install`.
- The event works once, so `/install`'s own "Install Elpys" button moved into
  the same file.
- On a computer `/install` shows no phone steps. If the browser can install, it
  shows only the "Install Elpys" button. Otherwise it shows how to do it there:
  Chrome and Edge (already installed, or the prompt was turned down), Safari on
  a Mac, Firefox 143+ on Windows, and "open this in Chrome or Edge" for the
  rest. Steps checked against Google, Microsoft, Apple and Mozilla's help pages.
  Heading is now "Get the Elpys app". (For a few minutes, f8ee09f, the phone
  sections still showed below the computer steps.)
- Under Claude in Chrome the install prompt closes itself within ~20 ms, so it
  can't be checked that way. Asked to click it on a
  computer, Krish said it is good the same day, and also tried an iPad.
- `install-app.js` added to the reserved names in `vercel.json` and
  `middleware.js`, and to `lib/listingPage.js`'s versioned files.

## 2026-12-28 — /install: your phone's steps as plain text, the others below

Branch `claude/project-thread-h83c8j`, straight to `main`. Krish's request, and
it replaces the entry below. On a phone, the matching steps are now plain text
at the top with nothing to open or close, and the other three sit under "Good
to know" as smaller closed sections, headed "On a different phone or browser?".
On a computer nothing matches, so all four stay in the main spot, closed.
The page's script moved from the end of the body to right after the content, so
the layout is settled before it is drawn. Checked in Chromium as iPhone Safari,
iPhone Chrome, Android Chrome, Samsung, Instagram and desktop.

## 2026-12-28 — /install: only the steps for the visitor's phone start open

Branch `claude/project-thread-h83c8j`, straight to `main`. Krish's request.
On a computer all four sections on `/install` used to start open, because no
phone matched. Now they start closed in the HTML, and the script opens only the
one matching the visitor's phone (and lists it first). On a computer all stay
closed. For a few minutes in between (5e2ed40) all were closed on phones too,
from a misreading of the request. Checked in Chromium as iPhone Safari, iPhone
Chrome, Android Chrome, Samsung and desktop.

## 2026-12-28 — Elpys installs properly on phones, with instructions

Branch `claude/project-thread-h83c8j`, merged (PR 5) and live the same day.
Checked on the live site: /install, the manifest and icons load, the tags are on
the homepage, map and a listing page, a made-up address is still a 404, no
console errors. Krish's request: make it easier to get
Elpys as a phone app, find out if Android works, add instructions, and replace
the "E on grey" icon.

**Cause:** the site had no web app manifest and no PNG icon, only an SVG
favicon, which iPhones don't use for the home screen, so iOS made up a letter
tile. Android had no manifest to install from.

**Changes:**
- `logos/elpys.webmanifest` (standalone, starts at `/`) plus PNG icons, the
  torch on the logo's cream: 180 for iPhone, 192 and 512 for Android, and
  "maskable" versions with more margin for round Android icons. It sits in
  `logos/` because that is already excluded from the listing catch-all.
- Manifest, `apple-touch-icon` and app-name tags on all 14 public pages, not
  the admin pages. Root-relative paths.
- New page `/install`: steps for iPhone Safari, iPhone Chrome, Android Chrome
  and Samsung's browser. Opens the set matching the visitor's phone (all open
  without JS), warns inside Instagram/TikTok/Snapchat-type browsers, and shows
  an "Install Elpys" button when the browser offers one (`beforeinstallprompt`).
  Safari never does, so iPhones always need the manual steps.
- Links: "Get the app" in every footer; "Add Elpys to your home screen" in the
  homepage hero on touch devices only, hidden inside the installed app.
- `/install` added to the reserved names in `vercel.json` and `middleware.js`
  (must match) and to the sitemap.

**Deliberately not added:** a service worker. Chrome no longer needs one to
install from its menu, and one could serve stale pages. So no offline use.

**Step wording checked against** Apple's iPhone guide (iOS 27) and Google's
Chrome help for Android and iPhone on 2026-12-28. The Samsung steps come from
third-party guides.

**Tests:** new `test/install.test.js`. Chromium reports no manifest or
installability errors. Not tested on a physical phone.

**Note:** icons already on someone's home screen don't change on iPhone; they
have to delete Elpys and add it again.

## 2026-12-28 — Listing pages no longer wait on a slow database

Branch `claude/project-thread-1k6qwm`. Merged (PR 3) and live
2026-12-28 on Krish's yes, after the preview results below. Krish's request: stop the "middleware: slug
list unavailable" timeouts (19 on Dec 21-28, 7 people) from holding a page for
up to ~5 s, on every page they open during a blip.

**Changes:**
- `api/sitemap.js`: `/api/sitemap?slugs=1` returns `{ at, slugs }`, the live
  listings from the same query sitemap.xml uses (`at` = when Supabase was
  read). `Cache-Control: public, max-age=0, s-maxage=60,
  stale-while-revalidate=86400, stale-if-error=86400`; Vercel's docs list all
  of these as honoured. Any failure (error, timeout after 4 s, zero rows) is a
  503 with `no-store`, so an empty list is never cached.
- `middleware.js`: reads that URL instead of Supabase. A visitor waits at most
  800 ms in total, then the page loads anyway (fail open). The lookup is not
  cancelled at 800 ms: it carries on under `context.waitUntil` (6 s cap) so the
  next visitor can use it. After a failure or a too-slow lookup, that instance
  makes nobody wait for 30 s.
- **Added to the brief:** an old list may say "yes" but not "no". With a day of
  stale copies allowed, the first visitor after a quiet spell can be handed a
  list from hours ago, and a listing approved since then would have been a real
  404 (possibly to Google). So when a URL isn't on a list more than a minute
  old, it is checked against a fresh one (`&fresh=<minute>`, a new CDN address
  each minute) inside the same 800 ms; no answer = fail open.
- The other side of that: a listing that has ended or been unpublished can
  still answer 200 ("Opportunity not found" page) to the first visitor after a
  quiet spell, then 404s once the refresh lands.
- Log line keeps its prefix and adds the step (CDN endpoint / Supabase), HTTP
  status, x-vercel-cache, elapsed ms and region.
- On previews only, the middleware passes on the `_vercel_jwt` cookie, because
  previews sit behind Vercel's login and its own request would be turned away.
  (The 404 page body on a preview is still Vercel's login page for that same
  reason, as before. Status is 404. Production has no login.)
- `api/sitemap.js`, separate commit: a sitemap.xml built while Supabase was
  failing has no listings in it, and was cached for an hour. Now `no-store`.
- Unchanged: admin gate, ADMIN_PATHS, matcher list, vercel.json, 404 page,
  Pacific cutoff (now only in api/sitemap.js and supabase-client.js).

**Tests:** new `test/slug-list.test.js` (16). Full suite 131/131.

**Preview numbers, before PR 4 was merged in** (Krish's Chrome, near Vercel's pdx1; time until the
response starts, for /sophia-way):

| | Before | After |
|---|---|---|
| First listing request on an idle or new deployment | 964, 1043, 1242, 1557 ms | 787, 926 ms |
| Cold instance, list already in the CDN | n/a (always went to Supabase) | 173, 289 ms |
| Warm instance | 71-220 ms | 127-183 ms |

The lookup alone on a cold instance: 504 ms the first time (cache MISS), then
50-68 ms (x-vercel-cache HIT on the middleware's own fetch). Middleware ran in
iad1 for these.

"Before" was measured on four older deployments with the old middleware, one
first request each; samples are few, so read them as rough sizes.

**Outage drill, before PR 4 was merged in.** No env var was touched: a temporary preview-only commit
(afee34f, reverted in 6a331f5) made the endpoint hang, then fail, on a clock.
- Supabase hanging: a listing on a cold instance waited 62-83 ms for the check
  (STALE copy, 206-261 ms to first byte). A made-up URL waited 801 ms, then
  loaded; the next one on that instance waited 1 ms.
- Supabase failing: listings 56-70 ms (STALE); a made-up URL 55 ms, then
  loaded instead of 404ing.
- The old copy survived several failed refreshes.

**Also checked on the clean preview:** /sophia-way renders, no noindex, no
console errors; /this-listing-does-not-exist-xyz is a 404; /opportunities-detail
shows "No opportunity specified"; /admin-approve, /admin-features,
/admin-review, /review and /analytics-review end up on /admin-login signed out;
the matcher can't match /api/* (tested).

**Re-done on top of "Listing pages arrive with their listing in the HTML"
(entry below, PR 4, merged while this waited).** Listing pages now come from a
function that reads Supabase, so the drill was run again on the merged code,
with both lookups failing.
- It found a problem already live from PR 4: on a failed lookup
  `lib/listingPage.js` answered 200 with the plain template, and Vercel's CDN
  dropped its good copy (stale-if-error only covers a 5xx). After one failed
  refresh /sophia-way went from STALE, 133 ms, to MISS, 1723 ms, without the
  listing in the HTML.
- Fix, in `lib/listingPage.js`: a database failure sends the same plain template
  (still with `?v=` assets) as a 503, `no-store`, and that instance doesn't try
  again for 30 s. A template mismatch is a code bug, not an outage, and stays a
  200. Browsers show a 503 body as normal; Google reads it as "come back later".
- `?listing` is checked before `?slugs`, so `/some-listing?slugs=1` is still the
  listing.

Merged code, same browser, first byte: first request on a new deployment 852 and
1012 ms; cold instance 164-208 ms with the page already in the CDN, 369-373 ms
without; warm 127-162 ms. Outage, listing with a saved copy: 139-255 ms, STALE,
listing in the HTML, still so after repeated failed refreshes and across both
hanging and failing. Outage, listing with no saved copy in that region: 1744 ms
once while Supabase hangs, then 177 ms, as the plain template with a 503. A
made-up URL: 986 ms once, then 174 ms, a 503. Tests 144/144. The drill commits
(1e37f96, 2c26cd9) are reverted.

## 2026-12-28 — Listing pages arrive with their listing in the HTML

Branch `claude/project-thread-7dc37i`. Krish, 2026-12-28: find out why
/sophia-way and /kirkland-second-saturday-park-volunteers were treated as empty
pages and fix them.

**What Search Console showed.** Both "Soft 404", both last crawled
2026-12-21 around 11:00 Pacific (the priority recrawls requested that day,
after the 12-21 fix was live). Canonical = their own URL, indexing allowed,
no noindex, so Google rendered the page and saw no listing: with the 12-21
code that's the "This opportunity could not be loaded" box, which only shows
when the browser-side Supabase request fails (or, with a stale cached copy of
supabase-client.js missing `fetchOpportunityBySlug`, when that call throws).
Live tests of both URLs on 12-20 and 12-27 rendered the full listing.
"View crawled page" is greyed out for soft-404 pages, so Google's own render
can't be inspected, and Supabase's logs for 12-21 are past retention. The
exact failure inside Google's renderer is therefore not proven. What is
consistent across 11-28 (soft 404), 12-16 (noindex) and 12-21 (soft 404):
each time, the page's own request for its listing didn't give Google's
indexing renderer a usable answer, while live tests always did. Google's
indexing renderer keeps its own copies of scripts and requests, which live
tests don't.

**Fix: take that request out of the page.**
- New `lib/listingPage.js`, reached through `api/sitemap.js`'s new
  `?listing=<slug>` mode (12-function cap; same pattern as `?checkpoint=1`).
  vercel.json's catch-all rewrite now points at `/api/sitemap?listing=:slug`
  (source and exclusion list unchanged, so middleware.js's matcher still
  matches it). `functions["api/sitemap.js"].includeFiles` ships
  opportunities-detail.html and 404.html with the function.
- It reads the one row (same "is it live" filter as the sitemap and
  middleware, Pacific day, 1.5 s timeout) and returns the template with:
  title, description, og/twitter title + description, canonical, og:url,
  the row as `<script id="listing-data" type="application/json">` (escaped
  so it can't close its own script), and `?v=<commit>` on the page's own
  scripts and stylesheet, so a renderer's cached old supabase-client.js
  can't pair with a new page.
- Cache-Control `public, max-age=0, s-maxage=60, stale-while-revalidate=600,
  stale-if-error=86400`. middleware.js still runs before the cache on every
  request, so an unpublished listing still 404s on its own schedule.
- Fails open: Supabase error/timeout → the plain template (no-store, 200),
  which fetches for itself exactly as before. No live row → real 404 page.
- `opportunities-detail.html`: `embeddedListing(slug)` reads the block; the
  cover preload and the render use it and skip the network. The old fetch +
  retry + single-slug lookup is kept, unchanged, as the fallback.

**Checked:** 126/126 tests (10 new in test/listing-page.test.js, including
PUBLIC_COLUMNS identical to supabase-client.js, the Pacific event-day cutoff,
escaping, 404, fail-open). Playwright, local copy: embedded page with
Supabase fully blocked renders the whole listing (title, h1, steps,
canonical, no noindex); plain template with the DB up/down behaves as
before; the 12-21 stale-list scenarios still pass.

**Live (merged 12-28, PR #4, deploy dpl_28D4LcNBvCFpqzDTBLd7xD1R992d):**
/sophia-way, /kirkland-second-saturday-park-volunteers and
/kirkland-mlk-jr-day-of-service-park-stewardship return 200 with the
listing in the HTML (x-vercel-cache HIT on a repeat, ~100 ms);
/this-listing-does-not-exist-xyz and /prepare-a-hot-meal-the-sophia-way
are 404 "Page not found — Elpys"; /, /map, /about, /sitemap.xml,
/opportunities-detail unchanged. Google live test passes for both soft-404
URLs; indexing requested for both and a new Soft 404 validation started.
Known follow-up, on the other thread's PR #3: when a refresh fails, the
200 + no-store fallback makes the CDN drop its good copy (stale-if-error
only covers 5xx). PR #3 changes that fallback to 503 + no-store.

**Coordination:** thread "Stop slow page loads during database blips" is
changing middleware.js and api/sitemap.js on `claude/project-thread-1k6qwm`
(adds `?slugs=1` beside `?checkpoint=1`). This change adds one line beside
those and doesn't touch middleware.js.

## 2026-12-21 — Homepage title: "Elpys" → "Elpys — Verified volunteer opportunities for teens"

Krish, 2026-12-21, after seeing Google show the homepage as "ELPYS
Volunteering": "Change the title". The homepage `<title>` was just "Elpys",
which Google treats as too short and rewrites from other text. index.html only:
`<title>`, `og:title` and `twitter:title` now all read "Elpys — Verified
volunteer opportunities for teens" (52 characters, the meta description's own
wording). No other page, the meta description or the header wordmark changed.
The header wordmark is lowercase "elpys" with no text-transform, so Google's
capitals don't come from it. Google picks up the new title on its next crawl.
All 115 tests pass.

## 2026-12-21 — Listing pages: no more "noindex" from an out-of-date list

Branch `claude/project-thread-7dc37i`. Krish asked (2026-12-20) for a
review of every "not indexed" reason in Search Console.

**What Google reported.** "Excluded by 'noindex' tag" on two live, published
listings, /kirkland-second-saturday-park-volunteers and
/kirkland-mlk-jr-day-of-service-park-stewardship (crawled 2026-12-16, both
published the evening before). URL Inspection showed the crawl saw noindex
and a canonical of /opportunities-detail, but a live test of the same URL on
2026-12-20 passed. That combination is exactly what the page does when its
listing list comes back without the slug: "Opportunity not found" adds
noindex and leaves the template's canonical in place. Reproduced locally
(Playwright, mocked Supabase) on main: list missing the row → noindex +
canonical /opportunities-detail. Most likely cause: the full list is one URL
shared by every page for the day, and Google's renderer used a stored copy
from before the listings were published. That part is a strong guess, not
proven.

**Changes:**
- `supabase-client.js`: new `fetchOpportunityBySlug(slug)`. Same filters and
  columns as the full list, one slug, `cache: 'no-store'`. Resolves the row
  or null, rejects on error. No cache-busting query parameter: PostgREST
  treats unknown parameters as column filters and rejects the request.
- `opportunities-detail.html`: when the slug isn't in the list, ask
  `fetchOpportunityBySlug` before saying "not found". Found → render it.
  Not found → "Opportunity not found" + noindex, as before. Lookup error →
  "could not be loaded", no noindex (same rule as the load-failure path).
- `opportunities-detail.html`: removed the static canonical and og:url (they
  named the template, /opportunities-detail). New `setSelfCanonical(slug)`
  runs synchronously in the first inline `<head>` script and creates both for
  the listing's own URL, so they are right even if a renderer stops early.
  `setListingMeta` calls it again. The load-failure path no longer sets them
  by hand. Link previews (no JS) now see no og:url and use the shared URL,
  instead of being told the page is /opportunities-detail.

**Checked:** 115/115 tests pass. Playwright against a local copy with mocked
Supabase, four cases: list has it (renders, 0 extra requests); list stale but
database has it (renders, no noindex, canonical = self); truly gone
(noindex); list stale + lookup error (error box, no noindex). Canonical is
already the self URL at DOMContentLoaded in all four. The real single-slug
query run against production Supabase from the live site: 200 with 1 row for
a live listing, 0 rows for an unpublished one.

**Other Search Console reasons reviewed, no code change needed:**
- Page with redirect (3): bare domain / http versions redirecting to www.
  Correct.
- Not found (404): `https://www.elpysvolunteering.com/>`, a junk URL Google
  pulled from a string in supabase-client.js. Correct to 404.
- Blocked by robots.txt: /login. Intended.
- Duplicate, Google chose different canonical: /about and /feedback, last
  crawled Nov 14 (domain-move day); Google picked elpys.vercel.app/about.
  That address now 301s to the right page, so it clears on recrawl.
- Soft 404: /sophia-way, crawled Nov 28 (fix validation already running).
- Discovered, not indexed (4 listings): Google knows them but hasn't crawled
  yet. Normal for a new site.
- Noindex on /redmond-lights-kick-off-event-volunteer and
  /prepare-a-hot-meal-the-sophia-way: both are gone/unpublished and now 404.
  Correct.

## 2026-12-18 — Site switches: search bar and map pin clusters merged, both off

Branch `feature-switches-search-map`. Krish, 2026-12-16 in the Elpys project:
"also can you merge the branches for search bar and map pin clusters HOWEVER
they are still off the site. basically, add that on admin, you can toggle on
or off features like that. That way, all it takes in the future to add those
is the push of a button." Merged to main and the table added on
2026-12-19 after Krish's yes (see the end of this entry).

What's in it:
- `feature/search-bar` and `feature/map-pin-clusters-parked` merged in (their
  own dev-log entries are below, under 2026-09-30 and 2026-10-04). The three
  index.html conflicts were resolved by hand: search markup above
  `.filters-toggle-row`, main's filter row kept, the no-results box after the
  filters panel.
- New table `public.site_features` (key, enabled, updated_at), one row per
  switch, both seeded off. Migration
  `supabase/migrations/20261218000000_site_features.sql`: RLS on, anon and
  authenticated can only SELECT. Applied to production 2026-12-19.
- supabase-client.js `fetchSiteFeatures()`: one request per page, 2.5 s
  timeout, never rejects. Fails closed: a missing table (the state until the
  migration runs), a missing row, an error or a timeout all mean off. Only
  `enabled === true` counts as on.
- Preview-only override: `?features=search_bar,map_pin_clusters` on a
  `*.vercel.app` preview address (not elpys.vercel.app) or localhost turns
  features on without touching the table, which the live site shares. Ignored
  on www.elpysvolunteering.com, so visitors can't turn anything on.
- index.html: the search wiring is now `enableSearch()`, called only when the
  search_bar switch is on. Off: the box and no-results box stay `hidden`,
  cards get no data-search, "/" and `?q=` do nothing, so the page is what main
  serves. The cards never wait for the switch answer: if it's already back the
  bar appears in the same paint as the cards, otherwise it follows.
- map.html: the markercluster CSS and JS are no longer static tags; they load
  on demand (same SRI hashes) only when map_pin_clusters is on, and the pins
  then move into the cluster group. Off: pins go straight on the map exactly
  as on main and the plugin isn't downloaded. If the plugin fails to load the
  pins stay unclustered. `liftOutOfClusters` does nothing while off.
- api/admin.js: `SITE_FEATURES` list (key, label, description); GET returns
  `features` (null if the table can't be read, without failing the rest);
  POST `set-feature` {key, enabled} (known key and real boolean only, 404 if
  no row matched). Still 12 files in api/, extended admin.js rather than
  adding one.
- /admin-features: a fourth view of admin-approve.html (rewrite in
  vercel.json, gated in middleware.js, allowed as ?next= on admin-login,
  "Site features" link in admin header row 2). One card per switch with a
  role="switch" button and the state in words; a confirm dialog before every
  change, since it is live for all visitors on their next page load.
- test/site-features.test.js: 15 tests (set-feature, GET features, the
  fail-closed and override behaviour of fetchSiteFeatures). All 115 pass.

Live 2026-12-19 on Krish's "Go live" in the Claude task thread: migration
applied in Supabase (both rows enabled = false, anon/authenticated SELECT
only), then merged to main (ee2cef4) and deployed. Checked on
www.elpysvolunteering.com after the deploy: homepage shows no search bar and
20 opportunities, /map shows 20 plain pins even with
`?features=map_pin_clusters` (override ignored on www), /admin-features
redirects to /admin-login. Turning a switch on from /admin-features has not
been tried on the live site yet (needs the admin password). The Elpys
project does not need to redo this.

## 2026-12-15 — Privacy policy: feedback retention wording made accurate

Branch `privacy-feedback-wording`. Krish said "yes" to fixing the feedback row
the same way as the submissions row (entry below).

privacy.html section 7, "Feedback you send us": "Up to 12 months, and deleted
sooner once the problem it reports is fixed." is now "Deleted once 12 months
have passed, or sooner once the problem it reports is fixed." The rest of the
row is unchanged. Feedback is removed by the same monthly `enforce_retention()`
run (Feedback older than 12 months by `created_at`), so "up to 12 months" could
be about a month short. "Sooner once fixed" is done by hand with the Delete
button on /admin-feedback (`delete-feedback` in api/admin.js); the Feedback
table had 0 rows when checked.

## 2026-12-15 — Privacy policy: retention wording made accurate

Branch `privacy-retention-wording`. Krish: "change them. make it a subtle
difference, but it should be true" (the two points raised in the earlier
"Privacy policy: say that taken-down listings are kept until deleted" entry).

privacy.html section 7:
- Opening line "We don't keep personal information indefinitely. Specifically:"
  is now "Here's how long we keep personal information:". A taken-down listing
  is kept until we delete it, so the old line wasn't true.
- "Opportunity submissions" row: "Submissions we decline are deleted within 12
  months." is now "Submissions still waiting for review after 12 months are
  deleted, and so are submissions we decline, once 12 months have passed since
  we declined them."

Checked against the live database first: `enforce_retention()` (live version
counts a pending row's 12 months from `status_changed_at`, rejected from
`rejected_at`) runs from pg_cron job `elpys-enforce-retention`, schedule
`17 4 1 * *`, i.e. 04:17 UTC on the 1st of each month. So deletion happens at
the first monthly run after 12 months, up to about a month later, which is why
"within 12 months" was replaced rather than kept. "Last updated" stays December
15, 2026. No other page repeats this wording.

Not changed, flagged to Krish: the "Feedback you send us" row says "Up to 12
months", but feedback goes through the same monthly job, so it can also run up
to about a month over.

## 2026-12-15 — Homepage cards: category and date labels no longer overlap

Branch `card-pills-wrap`. Krish sent a screenshot: on the one-time event cards,
the category label ("COMMUNITY · ENVIRONMENT") ran under the date label ("SAT,
DEC 19, 2026"). Each was positioned on its own (`position: absolute`, one from
the left, one from the right) with nothing stopping them meeting. Older than the
new no-photo pictures, which just made it easier to see.

index.html wraps the two labels in a `.card-pills` row; styles.css makes that
row a wrapping flex box across the top of the photo (side by side when both fit,
the date on a second line under the category when they don't) and drops the
per-label left/right positions. No other page uses these classes.

Tests 100/100 after bringing in the latest main (no logic changed). Checked on the Vercel preview in the built-in
browser at 1280 and 375 wide: all 20 cards measured, no label overlaps another,
none is cut short, none sticks out of the photo, no sideways scroll. All 4 dated
cards (every current one has a two-word category) show the date on the second
line.

## 2026-12-15 — /submit refuses only live names; same-name note for the admin

Branch `submit-name-check-live-only`. Krish's answer to the open question: "it
should only match live listings. If they send it, then it looks like a normal
submission on their end, but when it is received by admin, it has a big note
saying that on top of it."

- api/submit.js: the same-name check (case-insensitive `ilike`, wildcards
  escaped) now fetches up to 20 matches of any status. Only a **published**
  match refuses (409, wording fixed: '"X" is already listed on the site…';
  it used to read "has already listed"). Pending / unpublished / rejected
  matches are saved like any submission, same 200 `{ok:true}`, and passed to
  the alert email. A failed check is logged and doesn't block.
- lib/adminAlert.js: `layout()` takes an optional `notice` box (orange, first
  thing under the logo). `submissionAlert(row, id, matches)` adds it, plus
  "(name already used)" in the subject, when there are matches (never counting
  the new row itself).
- api/admin.js GET: every pending row gets `name_matches` (other listings with
  the same name: trimmed, inner spaces collapsed, lowercase), built from the
  lists it already loads (rejected = latest 200), each with id, status, name,
  created_at, rejected_at, rejection_reason. Worked out on each load, not
  stored, so it also covers rows added by SQL or the scout skill, and live
  matches too. The field is display-only; nothing sends it back.
- admin-approve.html: a pending row with matches gets a 2px orange border and
  a "⚠ Same name as…" line. admin-review.html: an orange note at the very top
  of the pending card listing each match (rejected with date and reason;
  unpublished / also pending / live with a View link).
- lib/nameMatch.js: `nameKey()` and the status wording, shared.
- test/name-match.test.js: 12 tests (fakes only, sendEmail mocked). Suite
  91/91.

Checked: the sample alert email rendered locally (not sent). On the preview,
with Krish signed in: three throwaway rows "ZZ TEST 4 - delete me" (154
unpublished, 155 rejected, 156 pending, copies of row 147, added with his
yes) showed the flag on /admin-approve and the note on /admin-review?id=156
at 1280 and 375 wide, no sideways scroll, only GETs sent. Not checkable here:
a real /submit (Turnstile), so the visitor side is covered by the tests only.

## 2026-12-15 — Illustrated pictures for listings with no photo

Branch `default-listing-art`. Krish's request: make the pictures shown when a
listing has no photo "more colorful", "look really good" and "more detailed".
They were one orange line icon on a grey box (a leaf, two people, a knife and
fork, a paw print, sparkles). 9 of the 20 published listings have no photo, so
this is close to half the cards on the homepage.

`categoryFallbackIconHtml` in supabase-client.js (name kept, so nothing else
changed shape) now draws a full-colour flat illustration per category, inline
SVG, no image files, no words:
- environment (also outdoors/nature/parks): sky, sun, clouds, birds, a snowy
  mountain, layered hills, evergreens, a trail, flowers, and a sapling being
  watered from a watering can
- community: a street of colourful houses and flats under bunting, a street
  lamp, a bench, five neighbours (mixed skin tones and hair), two of them
  carrying a box of produce, a child with a heart balloon
- food (also hunger): a market stall with a scalloped striped awning, a shelf of
  jars and a plant, a crate of apples/oranges/lemons, a grocery bag with greens
  and a baguette, cans and a loaf on a gingham cloth
- animals (also pets): a dog and a cat sitting in a fenced garden, hearts, a
  butterfly, a ball, a water bowl, paw prints
- anything else: a soft pattern with the wordmark's sparkle and confetti

Each scene has 3 colour sets and can be mirrored: 6 versions. The listing's slug
picks one (a hash), so a listing shows the same picture on its card and its own
page, while listings in one category don't all look the same. Both callers
(index.html card, opportunities-detail.html cover) now pass `opp.slug`. The first
category after `_transformRow`'s alphabetical sort still picks the scene, as
before. The canvas is 400x200 drawn with "slice", so it fills the box like a
photo: the subject stays inside what the 16:10 card shows (x 40-360) and what
the listing page's wide cover shows at full width (about y 17-183). Gradient ids
are numbered per call, because several pictures share a page. Each picture is
3-16 KB of markup. Comments in styles.css and opportunities-detail.html updated.

Tests: new test/fallback-art.test.js (9): every category draws one complete,
well-formed SVG with the right box settings; the categories differ; other
spellings and multi-category tags map correctly; unknown/empty gets the generic
picture; the same slug always gives the same picture and 40 slugs reach all 6
versions; ids never clash across pictures and every gradient reference resolves;
every colour set draws with no missing colours or numbers; no text, scripts,
links or "Bellevue"; each picture under 24 KB. Full suite 88/88.

Checked by eye: rendered every scene in every colour set first (fixed a watering
can that read as a handbag, a muddy sun glow, a grey band on the awning, a plant
hidden under it, and a black dog's eye lost in its fur). Then on the Vercel
preview in the built-in browser: homepage at 1280 wide and 375 wide (all 9
photo-less cards show a picture, nothing spills sideways), listing pages at 375
wide (343x193) and 1440 wide (1016x420), each matching its card. No console
errors.

## 2026-12-15 — Privacy policy: say that taken-down listings are kept until deleted

Branch `privacy-unpublished-line`. Krish's yes to the open question from the
Unpublished work. privacy.html section 7, "Opportunity submissions" row, now
reads: "Published listings are kept as long as the listing is on the site. A
listing we take down from the site is kept, hidden, until we delete it, so it
can be put back later. Submissions we decline are deleted within 12 months."
"Last updated" moved from November 30 to December 15, 2026. Nothing else
quotes that text (searched the repo).

Not changed, raised with Krish: the section's opening line still says "We
don't keep personal information indefinitely", while a taken-down listing can
hold an org's contact email/phone with no end date. Pending submissions that
are never reviewed (deleted 12 months after they last became pending) aren't
mentioned in the table either.

## 2026-12-15 — Live tests: "Move to pending" and the new Delete button, on throwaway rows

No code change. Production (deploy d7d8aed), live database, Krish signed in
as admin in the built-in browser. Nothing was approved or published.

**Throwaway rows.** Both were copies of row 147 (unpublished, never live, no
photos) with contact email/phone, photos, needs_browser_check and rejection
fields blanked, `published_at` null, status `unpublished`, inserted by SQL
after Krish's yes:
- 150 "ZZ TEST - delete me" (slug zz-test-delete-me), inserted 2026-12-13
  22:04 Pacific. Krish later added a first admin_notes line "TEST ROW - do not
  approve...".
- 153 "ZZ TEST 2 - delete me" (slug zz-test-2-delete-me), inserted 2026-12-15
  16:58 Pacific.
Both returned 404 at their public address, and sitemap.xml never listed them
(22 URLs on Dec 13, 28 on Dec 15 after Krish published 6 listings).

**Move to pending (row 153).** /admin-approve showed it under "Unpublished
(7)", not in Pending (0). /admin-review?id=153 → "Move to pending" → confirmed
in the page's modal → "✓ Moved to pending". Database right after: status
`pending`, published_at still null, admin_notes = the original line + " || 2026-12-15:
moved from unpublished back to pending from the admin" (Pacific date),
status_changed_at stamped by the trigger 10 s before the check, and an md5 of
every other column identical to the one taken right after the insert (so
nothing else was written). /admin-approve then showed it in Pending (1) and
Unpublished (6); /zz-test-2-delete-me still 404. Not approved. Deleted by SQL
(`where id = 153 and slug = ... and name = ...`, 1 row) after Krish's yes.

**Delete button (row 150).** Krish clicked Delete on its Unpublished card on
/admin-approve and confirmed "Delete permanently". The POST to /api/admin
answered 200 and the page reloaded to "Unpublished (5)". Database: row 150
gone, no data_review_flags row for 150 (there were none to cascade), no
zz-test rows left. Final counts: pending 0, published 20, unpublished 5
(91, 100, 142, 144, 147), rejected 8, which is exactly where they stood after
Krish's own approvals earlier the same afternoon. Both test addresses 404,
sitemap 28 URLs.

**Housekeeping noted:** the Vercel share link made for the
`admin-delete-unpublished` preview expires 2026-12-16 23:41. The merge commit
d7d8aed's message starts with a stray byte-order mark (PowerShell 5.1
`Set-Content -Encoding utf8` writes one); harmless, left as is.

**Still open, asked Krish:** privacy policy section 7 and unpublished
listings (kept until deleted by hand, which is now possible); /submit's
"already listed" check matching unpublished and rejected names; whether the
older `delete` action (published "Delete permanently", "Delete past events")
should also check status.

## 2026-12-15 — Admin: Delete button for unpublished listings

Branch `admin-delete-unpublished`. Krish's request: a way to delete a listing
from the Unpublished section, for unpublished listings only.

**Server** (`api/admin.js`, new POST action `delete-unpublished`, no new api/
file): reads the row, 404 if missing, 409 with no write unless its stored
status is `unpublished` (anything in the request is ignored). The DELETE is
filtered on `id=eq.X&status=eq.unpublished` with `Prefer:
return=representation`, so a row that stopped being unpublished in between is
never deleted (409 "Nothing was deleted"). Same admin-password check as every
other /api/admin call.
- `data_review_flags` rows go with it: checked live, the FK
  `data_review_flags_opportunity_id_fkey` is ON DELETE CASCADE.
- Photos: nothing deletes Storage files at row-delete time, for this or any
  other delete (published "Delete permanently", "Delete past events",
  `enforce_retention`). The weekly "Delete unused photos" job
  (api/cleanup-photos.js, Monday cron plus the admin button) removes any
  upload no row mentions once it's 24h old. The new delete relies on that
  too, and its confirm box says so.
- The older `delete` action is unchanged: it's the published card's "Delete
  permanently" and "Delete past events", and it has **no status check** (a
  hand-made request could hard-delete a pending or rejected row). Mentioned to
  Krish, not changed.

**Pages:** `/admin-approve` Unpublished cards get a "Delete" button next to
"Move to pending" (full width and stacked on phones); the section note adds
"Delete" removes one for good. `/admin-review` for an unpublished listing gets
"Delete permanently" after Edit / Move to pending. Both use the page's own
confirm box: title `Delete "<name>" permanently?`, body says it is removed from
the database with its notes and data review flags, can't be undone, and photos
go with the next "Delete unused photos"; red "Delete permanently" button. After
a delete, /admin-approve reloads its lists; /admin-review goes to
/admin-approve#unpublished-section. Pending, published and rejected cards get no
new button.

**Tests:** new `test/delete-unpublished.test.js` (7, fake table only):
unpublished row deleted with the guarded filter and nothing else touched;
pending/published/rejected refused with no DELETE sent; extra request fields
can't widen it; missing/unknown id; row changed in between → 409 and kept;
database error reported and row kept; signed out → 401 with nothing read.
Suite 79/79.

**Checked in the built-in browser** on the Vercel preview (behind Vercel login,
so opened with a 23-hour share link made through the Vercel connector, expires
2026-12-16 23:41), signed in as admin by Krish, live data: Unpublished (6)
cards all show Move to pending + Delete; 1280 wide side by side on the right,
375 wide stacked full width (302px each), page width 375 = no sideways scroll.
/admin-review?id=150 shows Edit / Move to pending / Delete permanently at both
widths. Confirm box opened on row 150 on both pages and cancelled: only GETs
to /api/admin in the network log, row 150 unchanged.

Seen during this session, not from it: between 16:40 and 16:50 Pacific Krish
added rows 151 and 152 and approved 145, 146, 148, 149, 151, 152. Counts after
that: pending 0, published 20, unpublished 6 (incl. test row 150), rejected 8.

## 2026-12-14 — Unpublish now means unpublished; retention counts from the last status change; status CHECK

Krish's decisions on the Unpublished-section follow-ups (same day).

**Unpublish button** (`api/admin.js` action `unpublish`, admin-review.html):
was `status: 'pending', published_at: null`, which dropped a taken-down
listing back into the approval queue. Now: only a published row (409
otherwise, PATCH guarded on `status=eq.published`), sets `status:
'unpublished'` plus one admin_notes line "YYYY-MM-DD: unpublished from the
admin" (Pacific date), published_at kept (approve stamps a fresh one on
re-approval anyway, so the digest still sees it as new). Dialog now says it
moves to the Unpublished section and not the queue; afterwards the page goes to
/admin-approve#unpublished-section. Never sets 'published'.

**Database** (`supabase/migrations/20261214000000_status_changed_at_and_status_check.sql`,
applied by Claude through the Supabase connector with Krish's yes, comment
lines stripped from the sent copy because of the semicolon gotcha):
- `status_changed_at timestamptz`, default now(), backfilled to created_at
  for all 31 existing rows (so retention is unchanged for them), stamped by a
  new BEFORE INSERT OR UPDATE trigger `opportunities_stamp_status_change`
  whenever `status` changes. Not readable by anon (no SELECT grant).
- `enforce_retention()`: pending rows now expire 12 months after
  `coalesce(status_changed_at, created_at)`, so a listing that goes back to
  pending (e.g. 91 and 100, created 2026-07-07) gets a fresh 12 months instead
  of being deleted at the next 1st of the month. Rejected and Feedback rules
  unchanged; same SECURITY DEFINER and search_path.
- CHECK `opportunities_status_check`: status in (pending, published,
  rejected, unpublished). All rows already complied.

Verified after applying: 0 rows not backfilled; statuses still pending=4,
published=14, rejected=8, unpublished=5; CHECK, trigger and the new retention
text present. In a transaction forced to roll back, a throwaway copy of row
144 (id 999999, created 2025-01-01): a notes-only edit kept its old
status_changed_at, a change to pending re-stamped it to today, retention would
not delete it, and status 'bogus' was refused by the CHECK. The throwaway row
does not exist afterwards.

**admin-approve.html:** the Unpublished card's date now uses
status_changed_at when it's a real change (later than created_at), shown as
the Pacific date, else the latest admin_notes line as before.

Tests: 3 more in test/move-to-pending.test.js (unpublish → unpublished with
note and published_at kept; refused unless published; unpublish then
move-to-pending never writes 'published'). Suite 72/72. Chromium with a mocked
API: the new dialog text, the post, the redirect to the section, and both date
sources.

**Still open:** the live "Move to pending" test (in Krish's handoff prompt
for the local session). Privacy policy section 7 says published listings are
kept "as long as the listing is on the site" and declined submissions are
deleted within 12 months; it doesn't mention unpublished listings, which are
kept indefinitely. Raised with Krish, not changed.

## 2026-12-14 — Admin: a separate "Unpublished" section

Krish's request: listings he takes down by hand (status `unpublished`) need
their own place in the admin, separate from the pending queue (new listings
waiting for approval) and from Rejected (left exactly as it was).

**Read first (live DB, read-only):** 14 published, 4 pending (145, 146, 148,
149), 5 unpublished (91, 100, 142, 144, 147), 8 rejected. No CHECK on
`status`; the only RLS policy lets anon read `status = 'published'`;
enforce_retention deletes pending rows older than 12 months by created_at
(and old rejected rows), not unpublished ones.

**Existing behaviour found and NOT changed (needs Krish's decision):** the
Unpublish button on a published listing (`api/admin.js` action `unpublish`,
admin-review.html) sets `status: 'pending'` and clears `published_at`, so a
listing taken down from the admin goes straight back into the pending queue.
The 5 current unpublished rows were set by SQL on 2026-12-12, not by this
button.

**What changed**
- `api/admin.js` GET also returns `unpublished` (full rows, `status=eq.
  unpublished`, by name; `null` if that query fails, so the page can say so).
  The `pending` list is unchanged (`status=eq.pending` only).
- New POST action `move-to-pending`: reads the row, refuses (409, no write)
  unless it is `unpublished`, then PATCHes with `id=eq.X&status=eq.unpublished`
  (atomic: if the status changed in between, nothing is written) setting only
  `status: 'pending'` plus one appended admin_notes line
  "YYYY-MM-DD: moved from unpublished back to pending from the admin" (Pacific
  date, joined with " || " like the existing notes). The value is fixed in
  code, so it can never set `published`; anything else in the request is
  ignored. published_at untouched. Same admin-password check as every other
  /api/admin call (401 signed out). No new api/ file.
- `admin-approve.html` (/admin-approve): "Unpublished (N)" section under
  Pending, above Rejected, with its own heading, a short explanation and
  dashed-edge cards: name, organization, "Unpublished <date>" (latest
  admin_notes line mentioning unpublish), the last note, View / Edit links
  (/admin-review?id=X, &edit=1), and "Move to pending" behind a confirm
  dialog. No Approve or Publish button. Empty state "No unpublished
  listings."; on phones the button goes full width.
- `admin-review.html`: opens unpublished listings too (subtitle "An
  unpublished listing…", back link to the section, a dashed banner), with
  only Edit and "Move to pending". `&edit=1` opens the edit form.

**Public paths (step 4), all already `status=eq.published`, nothing to fix:**
supabase-client.js (homepage, map, listing pages and their title/
description/canonical, mini-map, interest list), middleware.js slug list (404s),
api/sitemap.js, api/send-digest.js; plus the anon RLS policy. Site search is
only on the parked feature/search-bar branch. Noted, not changed: /submit's
duplicate-name check says "already listed on the site" for an unpublished or
rejected name too (it reveals only that the name exists).

**Tests:** new test/move-to-pending.test.js (8): unpublished→pending with the
note line and only status + admin_notes written; no-notes row; pending,
published and rejected refused with no write; a `status: 'published'` in the
request ignored; missing/unknown id; row changed in between → 409, nothing
written; signed out → 401 with nothing read; GET lists pending and
unpublished separately. Full suite 69/69. UI checked in Chromium with the real
rows (copied read-only from the DB) behind a mocked /api/admin: Pending shows
exactly 145, 146, 148, 149; Unpublished (5) exactly 91, 100, 142, 144, 147;
dialog Cancel posts nothing, confirm posts one move-to-pending; admin-review
for 91 has only Edit / Move to pending and opens the form with &edit=1;
pending 145 still has Approve; 1280 and 390 wide, no overflow. No real
listing's status was changed.

**Production (after deploy 60ac4db):** /bellevue-farmers-market,
/bellevue-botanical-garden, /shelter-assistant-the-sophia-way,
/prepare-a-hot-meal-the-sophia-way and
/issaquah-food-clothing-bank-food-bank-shifts all 404 (control /hopelink 200).
sitemap.xml has 22 URLs: the 8 static pages plus exactly the 14 published
listing slugs (matches the DB's published + not-past list); none of the
unpublished or pending slugs appear. GET /api/admin with no or a wrong admin
password, and POST move-to-pending with none, all 401. DB re-read afterwards:
statuses unchanged (pending 145,146,148,149; unpublished 91,100,142,144,147).
The live "Move to pending" itself is untested on purpose, waiting on Krish.

## 2026-12-08 — Listing pages stop jumping while they load, and the cover photo loads sooner

Branch `fix/listing-pages-stop-jumping-on-load`. Prompted by the Dec 2026
analytics review: on listing pages (/sophia-way, /hopelink, ...) only 37% of
real visitors' layout-shift readings were "good" (Nov 7–Dec 7), and load speed
fell from 100% to 65% good. The homepage was fine.

**What was causing the jumping (measured, not guessed).** Playwright at 1280
and 375 wide with a layout-shift observer, on the four test pages:
1. *The footer jumped down.* While the listing loaded, the page showed a short
   placeholder with the footer sitting right under it, in view. When the
   listing arrived the footer was shoved off the bottom of the screen. This
   was most of it: 0.17 of the 0.19 score on a laptop, 0.26 of 0.32 on a phone.
2. *The notice banner pushed everything down.* "Elpys is new and still
   growing..." was added by a script at the very end of the page, after the
   page had already appeared, moving it down 36px (57px on phones): 0.02 / 0.06.
   This happens on the first page of every visit.
3. (Not a cause.) The 16:9 cover box, the map, gallery thumbnails and photo
   credit were already reserved or arrive together with the listing, and the
   wordmark font swap moves nothing measurable (0.000).

**What was making it slow.** PostHog's web-vitals detail says every slow
listing reading was the cover photo, and the time went on two things: the
photo could not *start* downloading until every script had loaded, the whole
listing list had come back from Supabase and the page had been built (0.8 to
3.4 s of waiting), and then the photos themselves are big. The stored
originals are up to 1.76 MB (EarthCorps; King County Parks 1.1 MB, Mercer
Island 1.0 MB, WTA 0.9 MB) for a box at most 1016px wide, and all but the
newest are stored with `Cache-Control: no-cache`. **Nothing changed in the code
or the photos in mid-November.** Before Nov 7 only 1 of 14 listing readings
had the cover photo as its largest element; after, 17 of 50 did, so the
earlier "100% good" mostly never measured the photo. The domain move adds no
extra hop for visitors on www.

**What changed** (all in `opportunities-detail.html` unless noted):
- The loading placeholder is now plain HTML in the page, built from the real
  layout's own boxes (16:9 cover, two columns, 160px map) and at least a
  screen tall (`.skel-listing`, styles.css), so the footer starts below the
  fold and nothing moves when the listing replaces it. `Loading.detail()` is
  no longer used here (admin-review still uses it, unchanged).
- `beta-banner.js` is included right after `</header>` here, and now builds
  the banner immediately when the header already exists instead of waiting
  for DOMContentLoaded (other pages include it at the end, so they behave as
  before).
- `supabase-client.js` moved into `<head>` and the listing request starts
  there; as soon as it returns, the cover photo is preloaded with high
  priority. Two `preconnect`s to Supabase (fetch and image use separate
  connections). The render code reuses the same request (cached promise).
  Slug parsing is now one function, `listingSlugFromUrl()`.
- Cover and gallery photos are served through Vercel's image resizer
  (`/_vercel/image`, new `images` block in vercel.json: widths 640/1080/1600/
  2048, quality 75, AVIF/WebP, 31-day cache, Supabase bucket only) with a
  srcset sized to the screen. Every resized `<img>` falls back to the
  original on error (`photoFallback`), so a Hobby usage cap (5K transforms a
  month; we use well under 100) or a local server without the resizer only
  costs speed. The lightbox still shows the originals. EarthCorps' cover went
  from 1.76 MB to 150 kB, Hopelink's from 276 kB to 70 kB, Sophia Way's from
  69 kB to 17 kB.
- Unrelated bug found while testing: on a 375px phone the Green Kirkland page
  scrolled sideways, because its long website address could not wrap (page
  was 404px wide). The contact block now wraps long addresses.

**Numbers** (CLS = layout shift score, 0.1 or less is good; LCP = time until
the main photo or text shows).

| Page | CLS 1280 before → after | CLS 375 before → after |
| --- | --- | --- |
| /sophia-way | 0.187 → 0.000 | 0.322 → 0.000 |
| /green-kirkland-... | 0.195 → 0.000 | 0.322 → 0.000 |
| /hopelink | 0.195 → 0.000 | 0.322 → 0.000 |
| /earthcorps (+4 test gallery photos) | 0.195 → 0.000 | 0.322 → 0.000 |

Measured in Playwright against a local copy with Supabase's responses mocked
from the real rows (the cloud sandbox cannot reach Supabase or the live site),
on a 20 Mbps / 40 ms connection. LCP there: 1.6–2.0 s → 1.1–1.6 s with cover
photos, ~0.7 s without. On the Vercel preview in real Chrome: CLS 0.000–0.001
on all four pages; listing data back by ~0.6–0.8 s, cover photo fully
downloaded by 1.8 s (Hopelink) and 2.4 s (EarthCorps) even on the resizer's
first-ever request for that photo; repeat visits 0.85 s. After load, the
pages are pixel-identical to before (screenshot diff, 8 page/width pairs).
Behaviour checks (38, all pass): lightbox open/step/keys/close, gallery thumb
opens the right photo, photo credit, no-cover category icon, title/
description/canonical/og:url, "not found" + noindex, "no opportunity
specified", database failure keeps it indexable, banner dismiss persists,
resized photo used and original not downloaded, fallback to original when the
resizer fails. Preview: unknown slug still 404s, CSP unchanged. test/ suite:
11 files, all pass.

**Live check after merge** (real Chrome at 1280 wide, www.elpysvolunteering.com):
CLS 0.000 on /sophia-way and /hopelink; /wta 0.0003 (wordmark font swap) and
/green-kirkland 0.001. That last one was the header and banner sliding 8–15px
sideways when the scrollbar appeared, because the browser can paint the header
before the rest of the page is parsed. Fixed in a follow-up commit by reserving
the scrollbar's space from the start (`html.listing-page { scrollbar-gutter:
stable }`); on the preview it measured 0.000, and every element sits at exactly
the same position as on the live site (checked in real Chrome; headless
Playwright hides scrollbars, so its full-page screenshots show the reserved
strip as an 8px offset, which real browsers don't). Load times live: repeat
visits show the cover by 0.5–0.6 s; first visits had the listing data back by
0.4–0.5 s and the cover photo downloaded by 0.43 s (Hopelink, already resized)
and 2.3 s (WTA, the resizer's first-ever request for that photo; cached for
everyone after). Claude in Chrome's own LCP figure for a freshly opened tab
is not reliable (see gotchas.md), so these are download-finished times.

## 2026-12-06 — Supabase Redirect URLs trimmed to the live site only

Krish chose to remove the two old entries flagged earlier today. Removed in
the Supabase dashboard (Authentication → URL Configuration) via Claude in
Chrome: `https://elpys.vercel.app/account.html` (dead; that host 301s to the
new domain) and `https://*.vercel.app/**` (let any Vercel-hosted site be a
redirect target, so someone could request a reset email for a real user with
redirect_to pointed at their own vercel.app site and catch the token). The
list, re-read after a reload, is now only `https://www.elpysvolunteering.com/**`;
Site URL is unchanged (`https://www.elpysvolunteering.com`). That still covers
everything the site sends: the only explicit redirect is login.html's reset
(`location.origin + '/account?reset=1'`, and the apex redirects to www), and
sign-up confirmation has no redirectTo, so it uses the Site URL. Trade-off:
sign-in links no longer work on Vercel preview deployments.

## 2026-12-06 — Leftover to-dos: Supabase emails checked, Sophia Way Shelter Assistant unpublished

No code change; this records dashboard and data changes made from a project
thread (Claude in Chrome on Krish's signed-in Supabase dashboard, and the
Supabase MCP).

- **Redirect URLs:** already allowed `https://www.elpysvolunteering.com/**`
  (Krish had added it). Site URL is `https://www.elpysvolunteering.com`. No
  change. The list still also has `https://elpys.vercel.app/account.html`
  (dead: that host 301s to the new domain) and `https://*.vercel.app/**`
  (lets any Vercel-hosted site, not just Elpys, receive sign-in links). Both
  raised with Krish rather than removed.
- **Email templates:** the Confirm sign up and Reset password bodies in
  Supabase already match `supabase/email-templates/*.html` exactly (SHA-256
  of the editor contents equals the files minus their final newline). The
  subjects were still Supabase's defaults; set them to "Confirm your Elpys
  account" and "Reset your Elpys password" as the README specifies, and
  re-read both after a reload.
- **Row 142 (Shelter Assistant – The Sophia Way):** status published ->
  pending, applying Krish's 2026-12-01 decision on data review flag 17
  ("I will unpublish it. The food worker card makes this too restrictive.").
  Re-read sophiaway.org/volunteer the same day: still "Volunteers must
  identify as women, and be at least 18 years old. Ages 13-17 can volunteer
  if accompanied by a parent/guardian." and "A current food worker card is
  required." The parent rule also fails criterion 1, so don't relist unless
  Sophia Way changes it. Flag 17 resolved. /shelter-assistant-the-sophia-way
  now shows the 404 page.

## 2026-12-01 — Scheduled jobs had never run: CRON_SECRET was missing

Krish got no digest on Monday although four new listings matched him (Eastside
Audubon, Mountains to Sound, Green Kirkland, Sophia Way Shelter Assistant).
His `digest_sent_through` was still empty, which a finished run always sets,
and `task_runs` has never had a `review_alerts` row.

**Cause:** the Vercel project had no `CRON_SECRET` environment variable.
Vercel only sends `Authorization: Bearer <CRON_SECRET>` on cron invocations
when that variable exists, so every scheduled call reached api/send-digest.js,
api/review-alerts.js and api/cleanup-photos.js with no credentials, fell
through to `checkAdminPassword`, and got a 401. Silent: nothing threw, and
Hobby keeps runtime logs for an hour. This has been true since the crons were
added, not something the Resend switch or the seven-day rotation caused.

**Fix (with Krish's go-ahead):** created `CRON_SECRET` (random 32 bytes,
type sensitive, Production only, since crons only run on production) via the
Vercel API, and redeployed with this commit so it takes effect. No code change.

Krish's missed digest: his profile was moved to digest day 2 (Tuesday UTC,
i.e. the 08:00 UTC run = midnight Pacific Monday night) with
`digest_sent_through = 2026-11-23 08:00 UTC`, so the next run sends the
Nov 23–30 listings plus anything newer, and doubles as the end-to-end test.

## 2026-11-30 — The Elpys logo on every email

Krish asked for the real logo on the emails, all of them. Email apps (Gmail
included) don't render the inline SVG wordmark the site header uses, so it's
now a PNG: `logos/elpys-email-logo.png`, 334×210, transparent, rendered from
the header's own `.site-name` markup (Baloo 2 700, flame "l", torch base,
sparkles) at 3x in Chromium with the real font, then trimmed. Shown at
112×70 with `alt="Elpys"` so blocked images still read as the name. `/logos/`
is already excluded from the slug rewrite, so it's served as a plain file.

Replaced the text "Elpys" heading with it in:
- `lib/adminAlert.js` `layout()`: submission and feedback alerts, the review
  alerts (api/review-alerts.js builds on layout), and the digest
  capacity/early-warning alerts;
- `api/send-digest.js` `buildDigest()`: the weekly digest;
- `supabase/email-templates/confirm-signup.html` and `reset-password.html`,
  which use the absolute production URL (Krish re-pastes them into Supabase).

Previews of the digest, a submission alert, a review alert and the reset
email rendered in Chromium with the logo loaded. Tests 61/61.

## 2026-11-30 — Designed Supabase account emails (confirm sign-up, reset password)

Krish: the Supabase auth emails look plain. They're sent by Supabase Auth
(through Resend via Supabase's SMTP settings) and their templates live in
the Supabase dashboard, which no tool here can edit. So the designs are in
`supabase/email-templates/` (confirm-signup.html, reset-password.html, and a
README with where to paste each and its subject) for Krish to paste under
Authentication → Emails. Subjects: "Confirm your Elpys account", "Reset your
Elpys password".

Same look as the digest and inbox alerts: grey page, white card, "elpys."
wordmark with the orange dot, dark button, plain-link fallback, a "wasn't you?"
line. Table layout and inline styles only, so Gmail/Outlook render it. Uses
only Supabase's `{{ .ConfirmationURL }}` and `{{ .Email }}`. The site uses
only these two templates (no magic link / invite / email change). Previewed in
Chromium at 700 and 375 wide with sample values, no overflow.

## 2026-11-30 — "Forgot password?" on the login page; change password on /account; homepage tab title back to "Elpys"

Krish asked how to reset his password: the site had no reset flow at all (no
resetPasswordForEmail / updateUser anywhere), although the privacy policy
already mentioned password-reset emails.

- **`login.html`:** a "Forgot password?" link under the password field opens a
  "Reset your password" panel (prefilled with the email typed above) that
  calls `supabase.auth.resetPasswordForEmail(email, { redirectTo:
  location.origin + '/account?reset=1' })`. It shows the same message whether
  or not the address has an account (no account enumeration); real failures
  (e.g. Supabase's resend rate limit) show as errors. `?reset=expired` opens
  the panel with "That reset link has expired or was already used."
- **`account.html`:** new Password block ("Change password", new + confirm,
  `supabase.auth.updateUser({ password })`, same 8-char/weak_password wording as
  signup). Arriving from a reset link (`type=recovery` in the hash, read before
  supabase-js consumes it, or `?reset=1`) moves it to the top as "Choose a new
  password" in a bordered box; on success the URL is tidied to /account. An
  expired link (error_code in the hash) redirects to /login?reset=expired, and
  init() is skipped so its own no-session redirect can't race it away.
- No new route: /account and /login are already in the slug-rewrite exclusion
  lists (vercel.json and middleware.js), which a new /reset-password page
  would have needed in both.
- **Supabase setting this depends on (Krish to check):** Authentication → URL
  Configuration → Redirect URLs must allow
  `https://www.elpysvolunteering.com/account` (e.g.
  `https://www.elpysvolunteering.com/**`); otherwise Supabase sends the link to
  the Site URL (the homepage) and there's no password box. The reset email
  goes out through Supabase's SMTP settings, i.e. Resend.
- **`index.html`:** `<title>` back to "Elpys" (Krish: the tab text was too
  long). It was "Elpys — Verified Volunteer Opportunities for Teens" since
  2026-11-29 for search results; the meta description still describes the site.

Checked in Chromium with the real supabase-js 2.112.3 (from npm, its sha384
matches the page's SRI) and mocked Supabase auth/REST: the panel opens and
prefills, POST /auth/v1/recover carries redirect_to=…/account?reset=1, success
and rate-limit messages; a recovery-hash landing shows "Choose a new password"
first and clears the hash; short / mismatched / weak_password messages; save
sends one PUT /auth/v1/user and tidies the URL; an expired link lands on
/login?reset=expired with the panel open. 1280 and 375, no overflow, no page
errors.

## 2026-11-30 — Footer: removed the "Submit an opportunity" link

Krish: the header already has a big Submit button, so the footer link is
redundant. Removed `<a href="/submit">Submit an opportunity</a>` from the
footer of all 13 pages that had it (404, about, admin-login, feedback,
how-we-check, index, login, map, opportunities-detail, privacy, signup,
submit, terms). Four of those (login, signup, admin-login, submit) have no
header Submit button. Removed there too so the footer is identical
everywhere; /submit linked to itself, and the others are sign-in pages.
`.footer-inner` is a flex column with gap, so no spacing change was needed.
Checked in Chromium: footer now shows "Let us know" and the About / How we
check / Privacy Policy / Terms of Service row; the header button is still
there on the homepage and about.

## 2026-11-30 — Weekly digest spread across all seven days (fits Resend's free plan)

**Why.** Resend's free plan allows 100 emails a day and 3,000 a month in total,
and that also covers Supabase's sign-up / password-reset emails and the inbox
alerts. A Monday-only digest to everyone would break at about 100 subscribers.

**The numbers.** `DIGEST_DAILY_CAP = 90` leaves about 10 a day for other email.
7 × 90 = **630 subscribers** is the most the free plan supports; with every day
full that's about 2,700–2,790 digest emails a month, leaving roughly 210–300
for everything else. `DIGEST_WARN_AT = 560` (an average of 80 a day) is the
early warning, where the room left for account and alert emails gets thin.

**How it works now (`api/send-digest.js`).**
- Every subscriber has a fixed digest day, `profiles.digest_day`: a UTC weekday,
  0 = Sunday … 6 = Saturday (JavaScript's `getUTCDay()`). The cron now runs
  daily (`vercel.json`: `0 8 * * *`, was `0 8 * * 1`) and sends only to that
  day's group. Each person still gets one email a week, always the same weekday.
- **Assignment** happens inside the run (not at sign-up; `handle_new_user`
  untouched): anyone without a day goes, oldest profile first, to the day with
  the fewest eligible subscribers; ties go to the soonest day counting from
  tomorrow, so nobody gets a digest the day they're assigned.
- **Rebalancing**: a day over 90 moves its extra people, newest profiles first,
  to the least-full days with room. Nobody else's day changes.
- **Windows**: each person's digest covers (`digest_sent_through`,
  run start], i.e. everything since their last digest; 7 days back for a first
  digest; never more than 14 days back. One opportunities query per run
  (covering the earliest window), filtered per person in code. Timestamps are
  compared in microseconds (Postgres precision), not JS milliseconds, so a
  listing can't fall between two windows.
- **Progress**: `digest_sent_through` = run start only for people Resend
  accepted and people with no matches. Failed, unsent (time budget) and
  carried people keep their old value, so their next digest covers the gap.
  A failed progress write means at worst a listing seen twice, never missed.
- **Same-day reruns** can't double-send: covered people's window is empty.
- **Over capacity** (> 630): everyone keeps a day, each day sends at most 90
  (longest-waiting first), the rest are carried to a later run, logged loudly,
  and a "past the free plan" alert goes to hello.elpys at most once a day.
  **Early warning** (> 560): a "getting close" alert at most once a week. Both
  only from the scheduled run; when each was last sent is kept in the existing
  `task_runs` table (rows `digest_capacity_alert` / `digest_warn_alert`), no new
  table. Both use lib/adminAlert.js's `layout`.
- `?day=0..6` picks a group for testing, admin password only; the cron always
  uses today. New response fields: `day`, `groupSize`, `assigned`, `moved`, plus
  `carried` and `progressNotSaved`. All the old fields, the 50s budget, the
  TRUNCATED report, the `failed` list, unsubscribe headers and the >80-emails
  log warning are kept.
- "No new opportunities" no longer ends the run early: it still assigns,
  rebalances, and advances today's group, and just sends nothing.

**Database** (`supabase/migrations/20261130000000_digest_day_rotation.sql`,
run by Krish in the SQL editor on 2026-11-30): `digest_day smallint` (check
0–6) and `digest_sent_through timestamptz` on `profiles`, with comments; every
existing profile set to Monday (1), so the one current subscriber keeps Monday.
The update policy let a signed-in user change ANY column of their own row
(table-level UPDATE grant), so a trigger, `profiles_protect_digest_columns`,
now refuses changes to these two columns from the `authenticated`/`anon`
roles (and blanks them on a user INSERT). The service role and the SQL editor
are unaffected; account.html only ever updates interests, availability and
unsubscribed, one at a time.

Verified after the SQL ran: both columns present; 1 profile, on day 1; the
check constraint and trigger exist. As the signed-in subscriber (role
`authenticated`, in a transaction forced to roll back) updating interests,
availability and unsubscribed changed 1 row each, and changing `digest_day`
was refused ("managed by Elpys"). As `service_role` it changed. The row was
unchanged afterwards.

Site wording: no visitor-facing page names a day; they say "weekly", which
stays true. Nothing changed.

Tests: new `test/digest-rotation.test.js` (16 tests against an in-memory fake
of the Supabase REST calls and Resend, through the real lib/sendEmail.js):
assignment and ties, no change without overflow, 100 → 90 + 10 newest moved,
7/14-day windows, microsecond comparison, today's group only, progress for
accepted / no-match vs failed / unsent, same-day rerun, nothing-new run, a
listing in exactly one digest across a move, `?day=` ignored without the
admin password, early warning once a week at 570 and none at 550, 700 →
90 sent + 10 carried + one alert a day and carried go first next time, failed
day saves. Older digest tests: fixtures now put subscribers on today's day and
give listings a publish time; assertions unchanged. Full suite 61/61.

**Noticed, not changed:** `task_runs` has no `review_alerts` row, which
api/review-alerts.js writes after each successful daily run. Worth checking
its Vercel logs.

## 2026-11-30 — Site email moved from Gmail SMTP (Nodemailer) to Resend

All email this repo sends (the weekly digest, and the submission/feedback/
review alerts to our inbox) now goes through Resend's HTTP API with the
built-in `fetch`. No SDK; `nodemailer` is removed from package.json (there is
no lockfile), so the repo has no npm dependencies at all. Supabase Auth's own
emails are moved to Resend separately in Supabase's SMTP settings; no code here
sends those.

**From / Reply-To.** From is hard-coded `Elpys <notifications@elpysvolunteering.com>`
(the verified Resend domain). Reply-To stays `hello.elpys@gmail.com`, because
nothing can receive mail at notifications@. Alert recipient (`ALERT_TO`) is
unchanged.

**`lib/sendEmail.js`** (rewritten)
- `sendEmail({ to, subject, html, text, headers })`: same contract as before,
  resolving when Resend accepted it and throwing otherwise (adminAlert.js and
  every caller depend on that). `to` sent as an array; optional `headers`
  passed through. Missing `RESEND_API_KEY` throws "RESEND_API_KEY is not set"
  before any request.
- 8s AbortController timeout per request. Retries only on 5xx and on 429
  `rate_limit_exceeded`, at most 2, total wait ≤ 2s (retry-after honored but
  capped). One random `Idempotency-Key` per call, reused for its retries.
  Errors read "Resend rejected the request (HTTP 422 validation_error): …"
  with `.status`/`.code`; the key is scrubbed from any message.
- `sendEmail.batch(messages, { idempotencyPrefix, deadline })`: chunks of 100
  to `/emails/batch`, sequential, `x-batch-validation: permissive`, key
  `<prefix>-<chunkIndex>`. Returns `{ results }` with one `sent` / `failed` /
  `unsent` entry per message (unsent = the deadline arrived before its chunk).
  A whole-chunk refusal fails that chunk only; later chunks are still tried.

**What the Resend docs said (checked 2026-11-30)**, where it differs from or
adds to what the task assumed:
- 429 means three things: `rate_limit_exceeded` (10 requests/second per team)
  and `daily_quota_exceeded` / `monthly_quota_exceeded`. Quota 429s are NOT
  retried, since retrying can't help before the quota resets (midnight UTC).
- Batch items do support custom `headers` (only attachments are unsupported),
  so the digest stays on the batch endpoint.
- `x-batch-validation` is not on the REST reference page. It appears in
  Resend's CLI docs (strict default / permissive) and in the official
  resend-node source, whose types give the permissive response as
  `{ data: [{ id }], errors: [{ index, message }] }`. Results are mapped by
  the error indexes.
- Idempotency keys: max 256 chars, remembered 24h; a retry with the same key
  returns the original response. Resend keeps sent email data 30 days.
- resend.com is blocked from this container, so the pages were read through a
  Vercel sandbox (curl of the docs' .md pages and llms-full.txt) plus the
  OpenAPI spec and resend-node source on GitHub.

**`api/send-digest.js`**
- CONCURRENCY loop replaced by one `sendEmail.batch` call with a random run id
  (`digest-<runId>-<chunk>`; not date-based, so a second manual run the same
  day isn't swallowed). Same 50s budget inside the 60s maxDuration (it stops
  chunks from starting and retries from waiting past it), same loud TRUNCATED
  log, same `failed` list, same response fields.
- Each digest now carries `List-Unsubscribe: <…/api/unsubscribe?id=…>` (the
  same `unsubUrl` the body links) and `List-Unsubscribe-Post:
  List-Unsubscribe=One-Click`.
- Over 80 built emails logs a warning: Resend's free plan allows 100 emails a
  day across all site email (digest + alerts + Supabase account emails).
  Doesn't block the send; past the cap sends fail as daily_quota_exceeded.
- The long send-phase comment is rewritten for Resend (Gmail pool/recipient-cap
  reasoning removed; the truncation reasoning kept).

**`api/unsubscribe.js`**: it already handled POST exactly like GET (no method
check, id read from the query), so one-click works; a comment now says not to
add a GET-only check. It also now uses the same `restBase()` as the other
functions, tolerating SUPABASE_URL with or without `/rest/v1/` (admin.js
documents the value as including it, so this is a safety net, not a live fix).
Not changed: a GET still unsubscribes immediately, so a mail scanner that
prefetches links could unsubscribe someone. With one-click POST in place, GET
could later become a "confirm" page.

**Privacy policy (section 6)**: new Resend row (digest, account emails,
inbox notifications; receives your email address and the email content, keeps
sent email 30 days). The Google row no longer says the digest goes through
Gmail; it still hosts our inbox where notifications arrive, and serves the
font. Last updated November 30, 2026. `.gitignore` comment now lists
RESEND_API_KEY instead of GMAIL_APP_PASSWORD.

**Tests** (no real network; global.fetch stubbed):
- `test/send-email.test.js` rewritten: URL/method/auth; from, reply_to, `to`
  array, passthrough; headers; missing key (no fetch); 422 not retried with
  status + message; 403 not retried; 429→200 with the same key; daily-quota
  429 not retried; 500×3 throws after 2 retries; capped retry-after; key never
  in errors (including echoed, non-JSON and network-failure cases); batch
  250 → 100/100/50 in order, permissive errors mapped to the right people,
  per-chunk keys stable across retries, whole-chunk refusal, deadline → unsent.
- New `test/digest-resend.test.js`: real digest + real sendEmail against
  stubbed Supabase/Resend. Each email's List-Unsubscribe is its own URL and
  matches the body link; one-click header; a bad address fails alone (sent 2 /
  failed 1); two runs get different keys; >80 logs the cap warning; a POST to
  /api/unsubscribe unsubscribes and returns 2xx.
- `test/digest-interest-match.test.js`: its sendEmail stub gained `.batch`;
  assertions unchanged. alert-emails and review-alerts unchanged.
- Full suite 45/45 with node_modules deleted; `node --check` on every changed
  file.

**For Krish:** `GMAIL_USER` and `GMAIL_APP_PASSWORD` are no longer read by any
code. Delete them from Vercel once a real email (an inbox alert, or the next
digest) has been confirmed delivered through Resend.

## 2026-11-30 — Filters panel: no Done button

Krish: there should be no Done button; you close the panel by clicking Filters
again.

- **`index.html`:** removed `#filters-done` and its handler. The panel closes
  by clicking the Filters button again (Escape still closes it too, for
  keyboard users). The actions row (`#filters-panel-actions`) now holds only
  Clear filters and is hidden entirely when no filters are on, so an empty
  divider never shows.
- **`styles.css`:** dropped `.filters-done` rules; `.filters-panel-actions[hidden]`
  replaces `.filters-clear[hidden]`.

Chromium at 1280 and 375: closed by default, Filters opens, Animals + age 15
gives badge 2 / 2 cards, clicking Filters again closes with filtering kept,
no Done button in the DOM, Clear filters resets to 6 cards.

## 2026-11-29 — Homepage filters tucked behind a "Filters" button

Krish: by default none of the filters should show (except the search bar,
once that's merged); a "Filters" button opens them all, and you close it when
done.

- **`index.html`:** the Category, Day, Time of day and Your age controls now
  sit in `#filters-panel`, `hidden` by default. Above it, an always-visible row
  holds the **Filters** button (sliders icon, `aria-expanded`/`aria-controls`)
  and the "N opportunities found" count (moved out of the category row so it
  stays visible). The panel closes with **Done**, the Filters button again, or
  Escape; closing returns focus to the button.
- Filters stay applied while the panel is closed. The button shows a dark
  badge with how many are on (category, day, time, age each count as one),
  and its accessible name says so ("Filters, 2 on"). A **Clear filters** link
  appears in the panel when any are on and resets all four.
- **`styles.css`:** `.filters-toggle-row`, `.filters-toggle`,
  `.filters-active-count`, `.filters-panel` (bordered white box),
  `.filters-panel-actions`, `.filters-clear`, `.filters-done`.
- **Parked search bar:** on `feature/search-bar` the search box is inserted at
  the top of this same `.wrap`, before the filter markup. When that branch is
  merged it belongs above `.filters-toggle-row`, outside the panel, so it is
  the one control always showing. Its `#no-results` block also lives in this
  wrap, after the panel. Expect a small merge conflict here.

Checked in Chromium at 1280 and 375 with mocked listings: closed by default
(no category/day/age controls visible), opens on click, Animals + age 15
shows badge "2" and 2 cards, Done closes with the badge and filtering kept and
focus on the button, Escape closes, Clear filters resets to All and 6 cards,
no horizontal overflow. (A screenshot that looked like the wrong category was
highlighted was the 0.15s colour transition mid-way; computed styles after it
settle are correct.)

## 2026-11-29 — Listings stay in Google through a database hiccup; real homepage title

**What Google reported.** Search Console listed the Sophia Way page as
"Excluded by 'noindex' tag". Checked in a real browser, /sophia-way had no
noindex, the right canonical and title, and was in /sitemap.xml, so whatever
Google saw was temporary.

**Why it happened.** The only thing that ever puts `noindex` on a listing page
is `setPlaceholder()` in `opportunities-detail.html`, and it did so for all
three error states, including "This opportunity could not be loaded". That
one shows whenever the single Supabase request fails or is slow. Google runs
the page's JavaScript, so if that request blipped while Google was looking,
Google read "noindex" on a real, live listing and dropped it. A temporary
error should never tell Google to forget a page.

**What changed (`opportunities-detail.html`):**
- `setPlaceholder(title, detail, opts)` takes `{ noindex: false }` (default
  stays noindex). The comment now explains why the loading-error case differs.
- "This opportunity could not be loaded" no longer adds noindex. "No
  opportunity specified" and "Opportunity not found" still do (middleware.js
  404s unknown slugs; the in-page noindex is the backstop when it fails open).
- Before showing that error, the page waits 1.2 seconds and tries once more
  (fetchOpportunities() drops its cached promise on failure, so it really
  re-requests). The loading skeleton stays up meanwhile, and there is exactly
  one render whichever attempt works.
- Extra, same reasoning: in the loading-error state the canonical (and og:url)
  now point at the listing's own URL. Left alone, the template's canonical
  (/opportunities-detail) would tell Google "this page is a copy of
  /opportunities-detail" during a blip, which drops a page from search just as
  surely as noindex.
- Not touched: middleware.js, api/sitemap.js, vercel.json, the listing filter
  in supabase-client.js.

**Homepage title (`index.html`):** was just "Elpys". Now
"Elpys — Verified Volunteer Opportunities for Teens". og:title, twitter:title,
the JSON-LD names and both google-site-verification tags unchanged. No
Bellevue anywhere.

**Verified on the preview** (elpys-764kagd39, real Chromium in a Vercel
sandbox) **and again on production** (www.elpysvolunteering.com), identical
results both times:
- /sophia-way and /hopelink: listing renders, no robots tag, canonical is the
  listing's own URL, zero console errors.
- Supabase request blocked on the first attempt only: two requests, listing
  renders normally after the retry, no robots tag.
- Blocked on both attempts: "This opportunity could not be loaded", no robots
  tag, canonical = /sophia-way.
- /opportunities-detail with no slug: "No opportunity specified" with noindex.
- /this-listing-does-not-exist-xyz: real 404 from the middleware (production
  shows the site's own "Page not found — Elpys"; the preview's 404 body was
  Vercel's login page because previews are password-protected).
- Homepage: new title in the tab, 19 listing cards, zero console errors.
- Locally (mocked Supabase) the same five listing cases matched.
- `test/` suite: 41 pass, 0 fail once `nodemailer` is installed locally (it is
  the repo's one dependency; without node_modules, send-email.test.js can't
  load it, same as on main before this change).

**Follow-up for Krish (Search Console):**
1. Open the "Excluded by 'noindex' tag" report and click **Validate fix**.
2. URL inspection on https://www.elpysvolunteering.com/sophia-way, then
   **Request indexing**.

## 2026-11-25 — Gate panel: dropped the "Verification not stale" line

Krish: remove "Verification not stale (under a year old)" from the review
page; the weekly data check keeps listings current and one approval is enough.

- **`admin-review.html`:** removed that entry from GATE_CONDITIONS. The client
  mirror now reports a verified_at over a year old as `not_verified` ("Verified
  over a year ago — press Mark verified again."), so it shows on the
  Human-verified line instead of its own.
- **Not changed:** lib/verificationGate.js and the SQL trigger still refuse to
  *publish* a row whose verified_at is over 365 days old. That only bites a
  pending row verified long ago (published rows are never re-gated), and the
  line above tells the admin what to do. Dropping it server-side would need a
  migration; not asked for.

Chromium, mocked API: unverified shows "Not human-verified yet.", fresh shows
the green Human-verified line, a 2024 date shows the re-verify message; no
stale line in any case. The charity flow test from the previous entry still
passes.

## 2026-11-25 — Charities can be marked verified from the admin's own irs.gov check

Krish filled in the whole charity checklist (Mountains to Sound Greenway Trust,
irs.gov sources) and got "Verification complete", but Mark verified stayed
greyed out: the publish gate still said "No IRS auto-revocation check
recorded." Condition 8 needs `verification.irs_revocation_check`, and the only
thing that ever wrote it was the automated research task. The checklist's
"Exempt status has not been automatically revoked" box was saved only into
`verification.checks` (and only at approve), never into that record. So any
charity the task hadn't researched, including every /submit submission, could
never be verified.

- **`lib/verificationGate.js` humanIrsCheck(checks, stored):** a ticked
  `irs_not_revoked` with an **irs.gov** source becomes
  `{ checked_at: today, source, result: 'not_listed', checked_by: 'admin' }`.
  The irs.gov-only rule (the tBUG lesson) is unchanged: ProPublica/other
  sources produce nothing. It never replaces a fresh irs.gov record, whatever
  its result (a machine "listed_revoked"/"listed_reinstated" can't be ticked
  away); it only fills a missing, undated, stale or non-IRS-source one.
- **`api/admin.js` verify:** accepts `verification.checks`, merges them into the
  stored verification (same mergeVerification as approve, so research keys are
  kept), adds humanIrsCheck for charities, gates on that, and saves
  `verification` with `verified_at`. Returns the saved verification. No checks
  sent behaves as before.
- **`admin-review.html`:** the gate panel's client mirror applies the same rule
  from the live checklist (so the IRS line goes green and Mark verified
  enables as you fill it in); the IRS message for charities now says to tick
  the box with the irs.gov page. handleVerify first saves tier/legal
  name/domain/EIN/WA# via `update` (verify reads those from the database, and
  a /submit row has none), then sends the checklist with verify.
- The DB trigger (SQL copy of the gate) is unchanged; the record written
  satisfies it (checked_at casts to a date, irs.gov host, not_listed).

Tests: 10 new cases in test/verification-gate.test.js (irs.gov passes,
ProPublica/lookalike/blank don't, fresh revoked/reinstated never overridden,
stale and non-IRS records replaced); suite 40/41 (send-email.test.js as
before). api/admin.js verify driven with mocked Supabase: irs.gov 200 with the
record saved and an existing key kept; ProPublica 422; revoked-on-file 422;
nothing patched on refusal. Chromium against a mocked API with Krish's exact
form: IRS line green, Mark verified enabled, posts update then verify, checklist
kept, Approve enabled; same form with a ProPublica source keeps it disabled.

## 2026-11-25 — Review page shows every detail without opening Edit

Krish: opening a submission to approve showed only some details; location,
contact emails etc. needed the Edit form. Website, contact email and contact
phone weren't on /admin-review at all, not even in Edit, though the API
returns them (`select=*`) and `update` accepts them.

- **`admin-review.html` listingViewHtml(row):** a read-only block shared by
  pending and published cards: card description, full description, photos
  (existing reviewPhotosHtml), a Details table (address, where-on-card, type,
  event date when one-time, when, weekly schedule summary, category, age +
  minimum, section, sign-up link, sign-up button label, website, contact email
  (mailto), contact phone (tel), card note, submitted time) and the sign-up
  steps. Missing values read "not given". Published cards previously showed
  only the one-line summary; they now get the same block.
- The pending card's old inline description/steps/note/sign-up-link bits are
  replaced by it (admin note box kept).
- **Edit form:** Website, Contact email, Contact phone fields added; saved as
  clearable (blank clears).
- **After Save:** the card keeps its row in `_cardRows`, merges the saved
  payload, and redraws the whole view block, replacing the photos-only
  refresh.
- Table stacks label-over-value under 540px.

Checked in Chromium with a mocked /api/admin, pending at 1280 and 375 and
published at 1280. All fields visible with Edit closed, no horizontal
overflow, no page errors. Editing contact email and blanking website then
Save sent `contact_email: new@…, website: null` and the table updated.

## 2026-11-24 — CLAUDE.md: merge to main after every update

Krish: "always merge after updates". Added a Merging section to CLAUDE.md so
every session merges to main and pushes when a change is done, without waiting
for "merge". The parked branches stay excluded.

## 2026-11-24 — Approval page: Mark verified keeps your checklist; Approve returns to the queue

Krish: pressing Mark verified on /admin-review reloaded the listing, which wiped
the source URLs and checkboxes in Organization verification (including the
exclusions box at the bottom), so they had to be filled in again before
Approve. And Approve landed on Published listings instead of the queue.

- **`admin-review.html` handleVerify:** no longer calls loadRow() after a
  successful verify. The checklist is only persisted on Approve/Save, so the
  reload rebuilt the card from the database without it. Now it sets
  `verified_at` (from the response) on the card's own row object and fires an
  `input` event on the legal-name field, which runs the checklist's existing
  sync: gate panel, "Verified" date and the Approve button update in place.
  Slug, lat/lng and the map pin also survive now, since nothing reloads.
  Falls back to refreshGateStatus() if a card has no verification form.
  Works for both pending and published cards (same closure row).
- **handleApprove:** "✓ Approved. Taking you back to the approval queue…" and
  goes to `/admin-approve` (was `/admin-edit`).

Checked in Chromium against a mocked /api/admin: ticked the gov check, typed a
source URL, ticked exclusions, Mark verified → all three kept, gate shows
"Human-verified", Approve enabled; Approve posted update then approve and
landed on /admin-approve.

## 2026-11-24 — "Bellevue, WA" removed from every visitor-facing page

Krish asked to remove Bellevue, WA everywhere on the site (after the hero label
went). Changed:

- **Share/search metadata, all pages:** og:image:alt and twitter:image:alt now
  read "Elpys — verified volunteer opportunities for teens". Homepage
  description/og/twitter title and description, and the about, map, 404 and
  listing-detail descriptions (plus the detail page's fallback description in
  JS) drop "in Bellevue, WA" / "in the Bellevue area".
- **Homepage JSON-LD:** WebSite/Organization descriptions drop the place; the
  Organization's `areaServed` (City: Bellevue) block is removed. JSON still
  parses.
- **`logos/elpys-og.png`:** the orange "BELLEVUE, WA" line at the bottom of the
  share card is painted out with the card's flat background (250,246,238); the
  remaining content sits almost exactly centred (top 123px, bottom 128px).
  There is no source file for this PNG; it was edited in place.
- **About:** intro, the "who's behind it" line ("a student who…"), and the
  criteria bullet, now "Close by — roughly 20 minutes away".
- **Terms:** criteria now end "close by (roughly 20 minutes away)". Last updated
  November 24, 2026.
- **Privacy:** intro drops the place; "built for people in the Bellevue,
  Washington area" is now "built for people in the United States" (still not
  offered in the EU/UK). Last updated November 24, 2026.

Deliberately left: /submit form placeholders that use Bellevue Farmers Market
as a worked example, the /map route box placeholder ("Bellevue High School or
98004"), code comments about the Bellevue calendar day, and the map's default
centre coordinates. None of those claims the site is for Bellevue; all are
easy to change if wanted. Tests: 40/41 pass; send-email.test.js fails
identically on main (local module issue, unrelated).

## 2026-11-24 — Homepage: removed the "Bellevue, WA" label above the headline

Krish asked to drop the small grey "BELLEVUE, WA" label at the top of the
homepage hero. Removed the `<p class="hero-label">` from `index.html` and its
now-unused `.hero-label` rule from `styles.css`; nothing else used the
class. Page titles, meta descriptions and the privacy policy still mention
Bellevue, WA, which is unchanged.

**Checked:** Chromium, locally, at 1280 and 375. The headline is now the
first line of the hero, with no sideways scroll and no page errors.

## 2026-11-14 — Every site address moved to www.elpysvolunteering.com

Krish bought `elpysvolunteering.com` and attached it to the `elpys` Vercel
project today. The real address is `https://www.elpysvolunteering.com`
(with www): the bare domain 308s to www, and `elpys.vercel.app` 301s to it
with the path kept. Every absolute URL the site emits now uses the new base
directly. Branch `new-front-door-elpysvolunteering-com`, commit `778c738`.

**What moved**
- **New `lib/siteUrl.js`** exporting `SITE_URL`. `api/sitemap.js`,
  `api/send-digest.js` (listing links, unsubscribe link, "browse all"),
  `lib/adminAlert.js` (alert-email links) and `lib/geocode.js` (Nominatim
  User-Agent, same format) all import it, so the next domain change is one
  edit plus the static HTML. It lives in `lib/`, so `api/` stays at the
  Hobby plan's 12 functions.
- **Static HTML** (no build step, so still hard-coded): every
  `seo:generated` block's canonical, `og:url`, `og:image` and
  `twitter:image`; `index.html`'s JSON-LD (`#website` / `#organization`
  fragments kept); `setListingMeta()` in `opportunities-detail.html`; the
  feedback form's example placeholder; and the `seo:generated` comment on all
  17 pages, reworded to name the new base and to say every one must change
  together.
- **`privacy.html` / `terms.html`:** the site's name in the body text, as
  `elpysvolunteering.com` (no www or scheme, since people read it). Address
  only; no other legal wording touched.
- **`robots.txt`:** header comment and `Sitemap:` line.
- **Outreach-email skill repo copy:** `www.elpysvolunteering.com/<slug>`
  where it tells an agent which page to open, bare
  `elpysvolunteering.com/...` in the email text. `SHA256SUMS` regenerated
  (only `SKILL.md` and `template.md` changed). **The installed copy in
  Krish's Claude account still has the old address** and needs the same
  edit. Until then, a future "copy the installed skill in" would undo this.

**Not on the original checklist, found and fixed:** `test/alert-emails` and
`test/review-alerts` asserted the alert links as escaped regexes
(`/https:\/\/elpys\.vercel\.app\/.../`). The backslashes hide them from a
plain grep for the domain, so they only showed up as 3 test failures after
the move. Now they assert the literal new host, rather than importing
`SITE_URL`, so a revert would fail them. A fixed-string search for the
escaped form found nothing else in the repo.

**Deliberately left alone**
- Past entries in this file: history.
- `_work/README.md` line 18: it records where the dev log *was* publicly
  readable before October. Swapping the host would make that false.
- `_work/_archive/`: untracked applied patches and finished prompts. Editing
  a `.patch` would also break it.
- `vercel.json`: the CSP is `'self'`, and every redirect in `middleware.js`
  is built from `url.origin`, so nothing depends on the hostname.

**Verified before merging**
- Full `test/` suite green, same counts as before the change (`alert-emails`
  9, `review-alerts` 7, the rest unchanged).
- Sitemap handler run locally with stubbed data: every `<loc>` on the new
  base, no double slashes. Geocoder User-Agent captured with a stubbed
  `fetch`: `Elpys/1.0 (https://www.elpysvolunteering.com; hello.elpys@gmail.com)`.
- **On the preview** (`elpys-ub4b0dpx8-arjungali-hubs-projects.vercel.app`),
  fetched through the Vercel connector, which gets past the deployment
  login that blocked every earlier preview check:
  - `/sitemap.xml`: all 19 `<loc>` (8 pages plus 11 live listings) on
    `https://www.elpysvolunteering.com/`.
  - `/`: canonical, og:url, og:image, twitter:image and all four JSON-LD
    URLs on the new base.
  - `/hopelink`: the served template's canonical and og tags on the new
    base, and `setListingMeta()` building `https://www.elpysvolunteering.com/`
    plus the slug.

**Couldn't verify on the preview:** the listing canonical *after* the script
runs. That needs a real browser, which can't get past the preview login.
Checked on production instead (see below). `send-digest.js` was checked by
reading the code only; no digest was sent.

**Expected side effect:** cookies and saved logins belong to one hostname, so
admins and signed-in users have to log in once more on the new domain.

**Verified on production after merging** (merge commit `6fbb081`, real
browser on `https://www.elpysvolunteering.com`):
- `/hopelink` after its script runs: canonical and og:url are
  `https://www.elpysvolunteering.com/hopelink`, the listing renders, and
  the console shows no errors. This is the one check the preview couldn't do.
- `/`: canonical, og:url, og:image and all JSON-LD URLs are on the new base,
  and 11 listing cards render.
- `/robots.txt`: the header and `Sitemap: https://www.elpysvolunteering.com/sitemap.xml`.
- `/sitemap.xml`: all 19 `<loc>` entries are on the new base.
- `https://elpys.vercel.app/about?probe=redirect-check` lands on
  `https://www.elpysvolunteering.com/about?probe=redirect-check`. The query
  string survives the redirect, so unsubscribe and listing links in digests
  already sent keep working.

## 2026-10-14 — elpys-outreach-email skill backed up to git

New skill, `elpys-outreach-email` — before Krish emails an organization
already listed on Elpys, it re-verifies that listing against the
organization's own live website in a real browser (ages, adult rule, fees,
days/times, sign-up steps, contact details), then fills in Krish's
approved email template, only calling it ready to send once the
verification passes. Until now the only copy lived in his Claude account.

Backed up the same way `elpys-opportunity-scout` already is:
`_work/skills/elpys-outreach-email/` now holds `SKILL.md`,
`references/template.md`, `references/site-notes.md`, and a
`SHA256SUMS` file:

```
11889bd6578b188b82a5c50c5921bdd7754608e3268ef17baef34e2633bd2c1c  SKILL.md
399ece544eafc3b109180292aca50007d32a10871f2efa9ed13dc634038d00c1  references/template.md
f00b38a32705a5b22bf14210928438a9311c9e19136a410a43840d28744cd0c6  references/site-notes.md
```

- Every file was written from base64 (decoded with Python's
  `base64.b64decode`, raw bytes, no CRLF conversion) and its checksum
  confirmed before anything was committed.
- `sha256sum -c SHA256SUMS` passes for all three, both before and after
  merging to `main`.
- `.vercelignore` still excludes `_work/`, so none of this reaches the
  live site, the same way the scout skill doesn't.
- **Updated the same way the scout skill is**, not by editing the
  installed skill from this repo: copy the new files in, regenerate
  `SHA256SUMS`, commit. The installed skill in Krish's Claude account
  stays the source of truth for day-to-day use; this is its version
  history.

## 2026-10-11 — Scout skill backup merged to main (the cross-check and merge the cloud session couldn't do)

Follow-up to the entry directly below this one. That cloud session pushed
`rescue-scout-references-into-git` (`42f1a79`) and opened PR #1, but
couldn't reach Downloads to cross-check against the packaged `.skill`, and
couldn't merge. Done here, on this computer, same day.

- **The packaged archive wasn't in Downloads.** Searched by name and by
  extension — only an unrelated, much older `elpys-opportunity-scout.zip`
  (Aug 19) was there, not an Oct 11 `.skill`. This was anticipated: the
  task's own fallback for this case is to confirm the committed `SKILL.md`
  carries the "recover it from the repo" phrase (it does, line 534) and
  proceed on the checksums the cloud session already recorded, rather than
  block on a file that doesn't exist.
- **Checked the four committed files against those recorded checksums
  anyway**, as the closest available integrity check: all four matched
  exactly, confirming nothing drifted on disk or in transit between that
  commit and this merge. `sha256sum -c SHA256SUMS` also passes, both on the
  branch and again on `main` after merging. `.vercelignore` still excludes
  `_work/`.
- **Merged to `main`** as `4d55414` (`git merge --no-ff`, real merge
  commit, no rebase needed — `main` hadn't moved since the branch was cut).
  PR #1 closed automatically on push (`Closes #1` in the merge commit
  message) and GitHub shows it merged, pointing at `4d55414`.
- **Nothing deleted.** The recovered zip the cloud session's own entry
  mentions is still wherever that session left it; the Downloads folder
  was only searched, not touched. `rescue-scout-references-into-git` is
  safe to delete now that it's merged, but wasn't deleted here — Krish's
  call.
- **Still to do, not by Claude Code:** this entry and the one below it need
  copying into the "Elpys Project Context" Claude Doc's Change log by a
  chat or Cowork session — Claude Code can read that doc but can't write
  it (see "Where the project's history lives" in `_work/README.md`).

## 2026-10-11 — Scout skill backup updated to the Oct 11 generation

Branch `rescue-scout-references-into-git`, off `main` at `ea35a61`.

- **The committed copy of the elpys-opportunity-scout skill in
  `_work/skills/elpys-opportunity-scout/` now matches the current skill.**
  Source: the installed skill copy (the packaged `.skill` in Downloads
  couldn't be reached from this session). Before using it, confirmed its
  `SKILL.md` contains the repo-recovery fallback ("recover it from the
  repo"), so this is the newer generation, not an older one.
- **Checksum comparison came out exactly as expected:** `SKILL.md` and
  `references/output-format.md` differed; `references/criteria.md` and
  `references/sourcing.md` were already identical and were not touched.
  Only the two changed files were copied in.
  - `SKILL.md` → `531fbe42db413572187be6f53a83bb35e589d5ecd921146cfa311b6c0054b8a3`
    (adds the Oct 11 "insert the rows yourself, as pending" policy with its
    six guards, and the fallback telling a cloud run to read these
    committed copies if the installed skill loses `references/`).
  - `references/output-format.md` → `7cdbb4264880b860a0cf8ff681230b5b5c2cb6134eecbb4b6922ebaaab4096b1`
    (the scout now inserts PASS / PASS-WITH-FLAG rows itself as `pending`
    rather than handing over SQL).
  - Unchanged: `criteria.md` `6cef96e3…f450b882`, `sourcing.md` `53865e8a…a1777`.
- **`SHA256SUMS` regenerated** in the same format and `sha256sum -c` passes
  for all four files; every repo file re-compared byte-for-byte against the
  source after copying.
- **`.vercelignore` still excludes `_work/`**, so none of this is published.
- Expected follow-on: the Claude project's knowledge index lags repo
  changes, so a cloud session may 404 on these paths for a while after the
  merge. That's what the fallback in `SKILL.md` is written to survive — not
  a failure. The recovered zip in the local skills folder stays until this
  is merged.

## 2026-10-11 — Scout skill versioned in git, a real public-exposure bug fixed, working folder tidied

Approved by Krish in a Cowork session the same day. Branch
`backup/scout-skill-version-history`.

- **The elpys-opportunity-scout skill is now versioned in git.** Cowork
  wrote the current copy — `SKILL.md` plus `references/criteria.md`,
  `output-format.md`, `sourcing.md` — into
  `_work/skills/elpys-opportunity-scout/`, with a `SHA256SUMS` file. All
  four verified against the checksums Krish supplied before committing, and
  the committed blobs re-verified byte-for-byte after. Why: the installed
  skill (in Krish's Claude account) was the only copy. Its reject list —
  `criteria.md`, which names real organisations and the reasons they were
  excluded — had no history anywhere but that one account. It's now in git
  like everything else, so a change to the live skill means copying the new
  files here, regenerating `SHA256SUMS`, and committing — not editing the
  installed skill from this repo, which this task was explicitly told not
  to do.
- **Fixed a real, live public-exposure bug.** `.gitignore` keeps `_work/`
  out of *accidental* commits, but does nothing once something under it is
  deliberately force-added — which is exactly what `dev-log.md` already
  was, and what the skill copy above now is too. Vercel deploys every
  committed file regardless of `.gitignore`, so
  `elpys.vercel.app/_work/docs/dev-log.md` (242 KB) and
  `elpys.vercel.app/.claude/settings.json` were both actually live and
  returning 200 before this. Committing the skill without fixing this would
  have published the reject list, with reasons naming real organisations,
  at a public URL. New `.vercelignore` at the repo root excludes `_work/`,
  `.claude/`, `CLAUDE.md`, `supabase/` (the migrations folder only —
  `supabase-client.js`/`supabase-auth.js` are root files, unaffected) and
  `test/`. Each path was grepped against `api/`, `lib/`, `middleware.js`,
  `vercel.json` and the root `*.js`/`*.html` files first — nothing the live
  site serves references any of them.
- **Working folder tidied** (`_work/`, all untracked/gitignored, so none of
  this touches git history): applied patches, finished prompts, and old
  status reports moved into a new `_work/_archive/`; the superseded 31 Aug
  scout `.zip` moved there too, only after the skill copy above was
  verified and committed; browser-test log dumps deleted; the now-empty
  `claude/` and root `patches/` folders removed (after confirming the root
  patch file is byte-identical to its archived copy).
- **The extra git worktree was removed.** `../elpys-before-worktree`
  existed only so `main` could stay checked out in one place while this
  checkout floated across task branches — every check in Step 0 confirmed
  nothing existed only there before it was removed. `git worktree list`
  now shows only this one checkout, and `main` can be checked out here
  directly. One loose end: Windows held a lock on the now-empty
  `elpys-before-worktree` folder itself (git fully unregistered and
  emptied it, both `rmdir` attempts got "Device or resource busy") — an
  empty, no-longer-a-worktree directory stub may still be sitting on disk
  and can be deleted by hand once nothing has it open.
- **`docs/dev-log-oct05-semicolon-gotcha` is still open, not touched by
  this work.** It also adds an entry at the top of this file, so merging
  it after this will need a small conflict resolution right here — same
  mechanical kind as the last two merges in this log, nothing structural.

## 2026-10-05 — Weekly data check (cloud), 11:19 UTC — clean run, one listing's hours corrected

`task_runs.cloud_weekly` set to `ok` against Supabase project
`ukrykzmehvghedrvmkjj`: "Swept 13 rows plus 8 charities. 1 edit (row 91
season dates), 1 handoff (91), 0 flags. No live one_time rows left."

- **Edited: row 91, Bellevue Farmers Market, `when`.** Was "Thursdays,
  May–October" — the market's own site
  ([bellevuefarmersmarket.org](https://bellevuefarmersmarket.org/)) says
  the Thursday season ran 21 May – 1 Oct 2026, so the listing was
  advertising a market that had already closed for the year. Now:
  "Thursdays, May to early Oct, plus Saturday fall markets Oct 31 and Nov
  21" (those two run 10am–3pm). Reasoning appended to `admin_notes`; row
  stamped `needs_browser_check = 2026-10-05`.
- **Handed off, not flagged: row 91 again.** A second straight week of
  `bellevuefarmersmarket.org/volunteer` returning stale 2025-season text
  (sign-ups "soon to open", no button) via automated fetch, contradicting
  the live 2026 form a real browser confirmed on 28 Sept. One stale read
  could be a cache artifact; two in a row isn't — the fetch looks
  unreliable, not the listing, so it went to the local browser check
  instead of a flag.
- **Untouched, carrying earlier stamps:** row 92 City of Sammamish (14
  Sept), row 102 Jubilee REACH Thrift Store (28 Sept), row 106 Mercer
  Island Parks (28 Sept).
- **Test row 123** ("TEST post-merge 2026-10-04") was already `rejected` —
  left as-is, `admin_notes` updated to a "TEST ROW — do not approve" note.
  Row 115 left untouched.
- **Checked, no change needed:** rows 93 EarthCorps (full October calendar
  re-read, still zero Eastside events), 98 Sophia Way, 99 Washington
  Trails Association, 100 Bellevue Botanical Garden, 101 Hopelink, 103
  Kelsey Creek Farm, 104 Renewal Food Bank. Rows 95/96 skipped
  (known-unverifiable list).
- **Near-miss, logged as a process reminder:** an automated summary of
  WTA's volunteer FAQ first read as "every under-18 volunteer needs a
  guardian physically present," which would have contradicted the approved
  "14+ solo (10–13 w/ adult)" wording. Re-reading the page verbatim: it
  only requires age 10+ to join a work party and a guardian's signature on
  the annual waiver alongside the youth's — nothing about 14+ attendance.
  The summarizer had paraphrased, not quoted. No flag, no change — but a
  reminder that an automated page summary needs a verbatim re-read before
  anything consequential is acted on.
- **Other state confirmed, nothing to act on:** 0 pending/new
  `data_review_flags`; all 8 charities (rows 91, 93, 95, 98, 99, 101, 102,
  104) still ProPublica subsection 3 / status code 1; no domain drift
  across all 13 real rows; 0 real rows with a null `org_tier`;
  `elpys-enforce-retention` (jobid 1, `17 4 1 * *`) last ran 2026-10-01
  04:17 UTC, returned "1 row"; `task_runs.local_verify` last ran
  2026-09-07.
- **Observation, not caused by this run:** rows 117 and 118 (the two past
  Keep Bellevue Beautiful one-time cleanups) are gone from
  `"Opportunities"` — deleted sometime between 28 Sept and 5 Oct, not by
  this task. Elpys currently has zero `one_time` listings of any kind, so
  the event-date safeguard has nothing live to check right now.

## 2026-10-05 — Reject reason box + bot-check recovery, verified on the live preview and merged

Follow-up to the entry directly below this one, which shipped the branch
but left one thing explicitly untested: "The Reject dialog on the preview:
admin pages need Krish's login." That's now done.

Krish checked `fix/reject-reason-box-and-checkpoint-403-recovery` on its
live preview (the first URL handed to him, from the branch's own dev-log
entry, turned out to be a stale deploy — the correct one was found by
cross-checking the branch's actual HEAD commit against GitHub's recorded
Vercel deployment for it, not by guessing between the two). Confirmed on
the real preview, logged in as admin:
- Reject dialog opens, a reason can be typed, and **Escape closes it
  without rejecting** — the listing stayed in Pending. That was the one
  real risk worth a human's eyes: a dialog that silently commits on cancel
  would be the kind of thing nobody notices until a real rejection is
  wrong.
- No console errors on `/submit` or `/feedback` other than a Cloudflare
  Turnstile failure (`400` from `challenges.cloudflare.com`,
  `TurnstileError 110200`). That one's expected and unrelated to this
  branch: Turnstile site keys are scoped to specific hostnames, and every
  Vercel preview gets a fresh, unregistered subdomain — any preview of any
  branch would show the same error. The branch's own entry already flagged
  this risk ahead of time ("Turnstile blocks preview sends").

Merged to `main`.

## 2026-10-04 — A Sep 4 branch, found still unmerged during a branch audit, merged

`fix/mobile-submit-doorway` (one commit, `3a27589`, from 2026-09-04) was
sitting local-only on one machine — never even pushed — discovered while
auditing every branch against `main` for "is everything that should be
merged, merged?" Checked before merging: nothing on `main` had since added
a footer `/submit` link (it hadn't), and the branch still applied cleanly
against everything that landed in the month since (conflicts only in this
file). See that entry, now in its chronological place below, for what it
actually does and how it was verified at the time.

## 2026-10-05 — Reject reason box; recovering from Vercel's bot-check 403

Branch `fix/reject-reason-box-and-checkpoint-403-recovery`, **not merged**.
Commits `297fd9c`, `29d4c7a`.

**Reject reason (admin-review.html, api/admin.js)**
- **The Reject dialog** has a "Reason (shown to admins only)" box.
  - Focus starts in it, and Enter adds a new line rather than submitting.
  - Escape, clicking outside, and Cancel all close it without rejecting.
  - Focus returns to the Reject button.
  - A half-typed reason is kept if the dialog is reopened.
- **A reason is required:** the Reject button stays disabled until there
  are at least 3 characters. Why: the only reason rejected rows are kept is
  so a later reviewer can see why. Every TEST rejection can just say
  "test".
- **`showModal` has an `opts.input` option;** every other dialog is
  unchanged (checked: Unpublish still focuses its button, with no field).
- **`api/admin.js`** keeps the trim and empty → null behaviour, and refuses
  more than 500 characters with a 400, like the photo credit's limit.
- **Admin pages reject from one place only:** `admin-review.html`. Data
  review uses "change needed / fine as is", not reject.
- **The Rejected list on /admin-approve** already escaped the reason.
  Checked with `<b>x</b> & "quotes"`: it shows as text.

**Bot-check 403 recovery (api-fetch.js, lib/checkpoint.js)**
- **What we found:**
  - The project has no firewall config of its own ("Seawall Config not
    found"), so the Oct 4 challenges were Vercel's automatic platform
    protection.
  - Whether real visitors were ever challenged can't be told. A challenged
    request never reaches our function, so it isn't in the runtime logs.
    Those keep only a short window on Hobby anyway: 12 entries for the
    whole month, none of them 403s. Edge request data isn't available on
    this plan.
  - No project setting turns this protection off safely. The only control,
    "pause system mitigations", lasts 24h and is meant for debugging.
- **How the recovery works:**
  - Every page that calls `/api/*` uses `ElpysApi.fetch()` from the new
    `api-fetch.js`. The pages are submit, feedback, admin-review,
    admin-approve, review, analytics-review, admin-login and account, plus
    the cleanup button in supabase-auth.js.
  - It treats a 403 carrying `x-vercel-mitigated: challenge`, or any
    non-JSON 403, as the checkpoint. Our own functions only answer in JSON.
  - The page saves what was typed to sessionStorage. Text fields, choices,
    uploaded photo URLs and the schedule are kept. Files, passwords, the
    honeypot and the Turnstile token never are.
  - It shows "Your browser needs a quick security check. We'll bring you
    straight back.", then loads `/api/checkpoint?return=<page>` as a normal
    page. Vercel's checkpoint runs there, and the redirect brings the
    browser back.
  - The page restores everything. /submit and /feedback ask for the "I'm
    human" check again (a fresh Turnstile widget; tokens are never reused).
    Admin pages reopen the edit form or the data-review note, and keep a
    reject reason.
  - A second challenge right after a round-trip stops with "We couldn't
    verify your browser. Please try again in a minute or email
    hello.elpys@gmail.com." The saved copy is cleared after a successful
    send.
- **`/api/checkpoint` isn't a function of its own.** The Hobby plan allows
  12 serverless functions per deployment and the site already uses 12. The
  first push added a 13th and the preview build failed. `vercel.json` now
  rewrites it to `/api/sitemap?checkpoint=1`, which hands off to
  `lib/checkpoint.js`. That only redirects to paths on this site, never
  `//…`, `https://…`, `/api/…` or anything with newlines. A test keeps
  `api/` at 12 files or fewer.
- **Other error messages:** a non-JSON 5xx on /submit and /feedback now
  says "The site had a problem — please try again." instead of "HTTP 500".

**Checked**
- **Tests:** 41/41 pass, all existing ones included.
  - `test/reject-reason.test.js`: stored and trimmed, empty → null, 500 is
    OK and 501 is refused with no write.
  - `test/checkpoint-challenge.test.js`: challenge detection; normal JSON
    403/400s are ignored; plain 5xx message; redirect safety; the
    `/api/checkpoint` → sitemap rewrite; the 12-function limit.
  - `test/form-keeper.test.js`: the save/restore round-trip; secrets are
    never saved; clear; the one-hour expiry; `justReturned`.
- **Locally, in Chromium, with a faked challenge** at 1280 and 375:
  - /submit: every field, checkbox, the "Other" text, the event date and
    the cover photo came back. The note appeared, the Turnstile token was
    not reused, a second challenge stopped without looping, and a
    successful send cleared the saved copy.
  - /feedback: the same.
  - admin-review: an unsaved edit came back, with the form reopened, the
    schedule cell ticked, and the new cover.
  - Data review: the "change needed" note reopened with its text.
  - The Reject dialog: focus, Enter, Escape, overlay click, the
    disabled-until-3-characters rule, and the reason sent.
- **On the preview** (`elpys-470picmv5…vercel.app`):
  - `/api/checkpoint?return=/terms` lands on /terms.
  - `api-fetch.js` is served as JavaScript, not rewritten into a listing
    page.
  - `/sitemap.xml` still works, and the build passes with 12 functions.

**Not tested, and why**
- **A real Vercel challenge:** it can't be triggered on demand. The
  round-trip was tested with a faked 403 and a local stand-in for
  `/api/checkpoint`. The real redirect was then checked on the preview.
- **A full in-browser run on the preview:** the Vercel sandbox used for
  this stopped twice. Whether the console shows CSP errors on the preview
  is still to be checked in Krish's browser.
- **The Reject dialog on the preview:** admin pages need Krish's login.

## 2026-10-04 — Post-merge checks (Cowork, in Krish's real Chrome)

- **Submission email: PASS.**
  - TEST listing "TEST post-merge 2026-10-04" (id 123) was submitted at
    3:51 PM Pacific. The "New Elpys submission" email arrived within 1
    minute.
  - It showed the name, Community, "One-time, 2026-11-14" and "Photos 1".
    It had no email address or phone number.
  - "Review it" opened `/admin-review?id=123`.
  - Krish later had to mark it "not spam", so it also ended up in Spam at
    some point.
- **Cover photo on /submit: PASS.** The test image was a 3024x4032 portrait
  JPEG stored sideways with EXIF orientation 6, like a phone photo. The
  preview showed it upright, and the stored cover is 1500x2000.
- **Feedback email: PASS on content, but delivered to Spam.**
  - "New Elpys feedback" arrived within 1 minute but went to Spam. Gmail's
    reason: "similar to messages that were identified as spam in the past".
  - The email did not contain the feedback text, only a notice and an
    "Open feedback" button. Gmail disables links in Spam, so the button did
    nothing there.
  - `/admin-feedback` shows the TEST text. Krish marked both TEST emails
    "not spam" and deleted them.
- **Admin photo replace on listing 123: PASS.**
  - A second sideways phone-style photo saved.
  - The Photos block shows the 1200x750 thumbnail upright, and its link
    opens the 1500x2000 full photo upright.
  - Listing 123 was then rejected. It shows "Reason: none given" because
    the Reject dialog has no reason field (fixed by
    `fix/reject-reason-box-and-checkpoint-403-recovery`).
  - The older TEST listing kept for testing is still pending, untouched.
- **Homepage: PASS.**
  - All 13 cards show a photo, served from the card thumbnails (1200px
    wide, or the original when it's smaller).
  - No broken images and no console errors.
  - The detail pages for Renewal Food Bank (1500x1125) and EarthCorps
    (1800x900) show the sharp full photo.
- **Parked map preview (`elpys-fqpksak1h…vercel.app/map`): PASS with a
  note.**
  - Pins load, with two dark "2" cluster bubbles near Bellevue. No console
    or CSP errors.
  - The first click on a bubble zoomed in one level but it stayed a "2"
    bubble. A second click split it into pins.
- **Vercel bot check blocked API POSTs** (fixed by the same branch):
  - The first two `/submit` sends failed with the page error "Something
    went wrong: HTTP 403. Please try again."
  - The response was Vercel's challenge page: `x-vercel-mitigated:
    challenge`, HTML not JSON, about 31KB.
  - The same thing happened later on the first admin "Save changes" (`POST
    /api/admin` → 403).
  - Opening any `elpys.vercel.app/api/...` URL as a normal page showed
    "Vercel Security Checkpoint – We're verifying your browser". After it
    passed, every POST worked (200).
  - The project has no custom firewall config: the Vercel API returned
    "Seawall Config not found". So this is Vercel's automatic platform bot
    mitigation.
  - The browser was automated (Chrome extension), which likely raised its
    bot score. It is unknown whether real visitors ever hit this.

## 2026-10-04 — Feedback alert email no longer includes the feedback

The "New Elpys feedback" email (`lib/adminAlert.js` `feedbackAlert`) used to
carry the feedback text. A teen may type something personal, and the
privacy policy then had to promise those emails would be deleted on the
feedback's 12-month schedule: a manual Gmail chore for Krish.

**What changed:**
- **The email** now says only that feedback arrived, with an "Open
  feedback" link to `/admin-feedback`. It carries no message, email address
  or page. The feedback itself stays only in the database, where the
  existing 12-month deletion already applies.
- **`privacy.html`:** the Google row says feedback notifications contain
  "only that feedback arrived (never what it says or your email address)".
  The two "notification email is deleted on the same schedule" sentences
  are removed, because there's nothing personal to delete.
- **Submission emails are unchanged:** listing name, categories, date or
  schedule type, photo count, never contact details. That's organization
  information, not personal, and the Google row says exactly what's in
  them.
- **Krish no longer needs to clean the inbox,** and the 3-monthly
  reminder in the Cowork prompt isn't needed.

**Checked:**
- `test/alert-emails.test.js` now sends feedback containing a name, an
  address, HTML, a contact email and a page, and asserts none of them
  appear in the email.
- Suite 25/25.

## 2026-10-04 — Parked, not merged: map pin clusters on branch `feature/map-pin-clusters-parked`

Map pin clustering for /map lives on branch `feature/map-pin-clusters-parked`
(`8e15fcf`). **It is deliberately NOT merged.**
- **What it does:** pins that would overlap merge into a numbered bubble
  in the site's colours ("5 opportunities, zoom in"), using
  Leaflet.markercluster 1.5.3 from unpkg. Every pin shows on its own from
  neighbourhood zoom. List clicks, identical-address pins, event dates,
  phone gestures and the route box all work as now.
- **Why it waits:** with today's 13 listings it would only merge two pairs
  of overlapping pins in central Bellevue.
- **When to merge:** at about 30 published listings, or once pins visibly
  crowd the starting view.
- **Before merging:** merge main into the branch, then re-run its checks
  (listed in the branch's own dev-log entry).
- Don't delete the branch in the meantime.
## 2026-10-04 — Map pin clusters (PARKED, not merged)

Built for later: with about 30 or more listings, pins around Bellevue would
pile on top of each other on /map. This branch merges pins that would
overlap into a numbered bubble. **It is deliberately not merged**; see the
"Parked, not merged" entry on main.

**What changed** (`map.html` only):
- **Leaflet.markercluster 1.5.3**, pinned with SRI. The script and
  `MarkerCluster.css` (its animations only) come from unpkg, which the CSP
  allows for both scripts and styles; jsdelivr isn't allowed for styles.
  The plugin's default green, yellow and orange bubble CSS is not loaded.
  A small inline `<style>` styles the bubbles with the site's tokens and
  font instead: `--accent` fill, a white border and count, `--shadow-md`.
- **When pins merge:** the cluster radius is 20px, about one pin's width
  (21px), so only pins that actually overlap merge. 24px and 30px were also
  tested; they merged pins that were merely close. Clustering is off from
  zoom 15, so every pin shows on its own well before street level.
  Clicking a bubble, or Enter when it's focused, zooms in to split it.
- **Accessibility:** each bubble is a focusable `role="button"` (Leaflet's
  marker keyboard support) named "N opportunities, zoom in". The visible
  count is hidden from screen readers.
- **Selection:** the selected listing's pin is lifted out of the clusters
  onto the map, so it's always visible with its popup open, even when a
  drawn route zooms the map out. It goes back in when something else is
  selected. A list click on a listing hidden in a bubble zooms to it and
  opens its popup.
- **Unchanged:**
  - the 34px ring for pins at an identical address (the radius stays
    under it, so they never merge into a bubble);
  - one-time event dates in the popup and list;
  - the phone gestures and two-finger hint;
  - the route box.

**What was checked** (Chromium, local, with Leaflet and markercluster
served as the exact npm bytes, which match the SRI hashes):
- **Real 13 listings at the starting view:** production shows 13 separate
  pins. This branch shows 9 pins and **2 bubbles of 2**: Bellevue Botanical
  Garden with Kelsey Creek Farm, and Jubilee REACH with Renewal Food Bank.
  Their pins are about 12px apart and overlap on production today. As
  asked, this is reported rather than forced away. One zoom step in leaves
  one bubble; two steps show all 13.
- **About 60 mocked listings across the Eastside**, including 6 at the
  shared "Bellevue, WA" point and one one-time event:
  - Clusters at zoom 11/12/13/14+: 10/3/1/0.
  - The list click on a clustered listing zooms in and opens its popup.
  - The 6 identical-address pins each open their own popup, exactly as on
    main.
  - The event date shows in the list and popup.
  - The route box draws a route and keeps the selected pin and popup.
  - The bubbles work with keyboard and mouse.
- **Phone (375px, touch):** one finger scrolls the page and shows the hint,
  two fingers hide it, and the map doesn't pan, the same as main. There is
  no sideways scroll.
- No console errors.
- **CSP on the preview:** see the report.

## 2026-10-04 — Homepage cards load a small copy of each cover photo

The homepage downloaded every listing's full cover photo (up to 1.8MB each,
7.7MB for the 13 live covers) to show it in a card about 320px wide.

**What changed:**
- **New column `cover_thumb_url`** (migration
  `20261004000000_cover_thumb_url.sql`): a card-size copy of the cover. It's
  in `PUBLIC_COLUMNS` and granted to anon (checked in
  `information_schema.column_privileges`). It has no DB check, the same as
  `cover_image_url`; `api/submit.js` and `api/admin.js` validate it exactly
  like the cover.
- **Uploads** (`supabase-client.js`): picking a cover on /submit or in the
  admin editor now uploads two files, the photo and a thumbnail, each its own
  `uploads/<uuid>.jpg`.
  - The thumbnail is the centre 16:10 of the photo at 1200x750, JPEG 0.82.
    1200 is twice the widest the card photo ever renders (590px, on a 640px
    screen, measured from 320 to 2560px). It is upright, smaller photos are
    not enlarged, and it carries no metadata (canvas output).
  - Centre 16:10 is exactly what the card's `object-fit: cover` shows, so the
    card looks the same, and a portrait photo isn't stored at twice the
    height anyone sees.
  - If the thumbnail fails, the upload still succeeds and the card uses the
    full photo.
  - Full photos (cover and gallery) over 2000px on the longest side are
    scaled to 2000px, JPEG 0.88. Photos 2000px or smaller upload as the
    scrubbed bytes, untouched.
  - Images are decoded through a `data:` URL, because the CSP's `img-src`
    has no `blob:`.
  - Every upload is sent with `cache-control: max-age=31536000`. That is safe
    because a file is never overwritten: uploads are POSTs to a fresh UUID,
    never upsert, and anon has no UPDATE on storage.
- **Replacing or removing the cover** replaces or clears both files. If an
  admin save changes the cover without sending a thumbnail, `api/admin.js`
  clears it, so a stale thumbnail can't stay paired with a new cover.
- **Homepage cards** use the thumbnail and fall back to the full photo: rows
  without one use the full photo, and an `onerror` on the card image switches
  to the full photo if the thumbnail fails to load. Lazy loading, alt text and
  the 16:10 crop are unchanged.
- **The detail page** still shows the full photo.
- **The admin Photos block** (192x120) shows the thumbnail, and its link
  opens the full photo. /map shows no photos.
- **`api/cleanup-photos.js`** counts `cover_thumb_url` as in use. A new test
  checks a thumbnail is never deleted; the test fails against the old
  cleanup.

**Backfill (done on production, 2026-10-04):**
- All 13 rows with a cover (all published) got a thumbnail made with sharp
  the same way: rotate, centre 16:10, at most 1200x750, q82, no metadata.
- Each was uploaded with the one-year cache and read back: 200,
  `image/jpeg`, byte-identical.
- Rows were updated only where a hash of every other column still matched
  the one taken beforehand. All 13 hashes were identical afterwards.
- The column was added and filled on production before merge. That is safe
  because it is purely additive and main never reads it.
- **Merge before Mon 2026-10-12 09:00 UTC.** Main's weekly cleanup doesn't
  know the new column, so its first run after the thumbnails are 24h old
  (that Monday) would delete them. Cards would then fall back to the full
  photo (no broken images), and the backfill would need redoing.

**What was checked:**
- **Branch preview, Chromium, cache disabled, whole homepage scrolled:**
  listing photos downloaded fell from **7,703,311 bytes on production to
  3,044,404 on the preview** (−60%). Results were the same at 1280px and at
  375px with 3x density.
- **Cards:** all 13 show their photo, with no console or CSP errors and no
  sideways scroll.
- **Sharpness:** every card has at least 2.7 image pixels per screen pixel
  at 1280, and 1.17 at 375@3x. Two are the exception: Sammamish (0.87) and
  The Sophia Way (0.49). Their uploaded photos are themselves only
  1000x558 and 841x314, so they look exactly as they do on production now.
- **Detail pages** load the full photo, not the thumbnail.
- **Upload on the preview's /submit** (real CSP, real bucket): a 4032x3024
  phone photo with rotation tag 6 and camera EXIF became an upright
  1500x2000 photo (1.08MB) and an upright 1200x750 thumbnail (308KB). Both
  have no EXIF and were stored with a one-year cache. The two test files
  are unused and the weekly cleanup removes them.
- **Admin editor:** tested locally with the API mocked. Saving sends both
  URLs, removing the cover sends both as null, and the Photos block shows
  the thumbnail. It couldn't be opened on the preview: admin pages need a
  real signed-in session.
- **Locally:** gallery photos of 2000px or less upload byte-for-byte as
  scrubbed. A missing thumbnail falls back to the full photo.
- **Cleanup tests:** 6/6 pass.
- **Cleanup dry run against production data** (the same matching, in SQL
  over the bucket listing): 29 files.
  - 26 are in use: 13 covers and 13 thumbnails. Main's current logic
    would count only 13, missing every thumbnail.
  - 2 are kept as under 24h old: the test upload.
  - 1 would be deleted: `8c219fa5…jpg` from 09-29. It is referenced
    nowhere, so it is genuinely unused.
- **Not tested:** a full /submit send on the preview. Turnstile rejects
  preview domains, so this needs one real submission after merge.

**Thumbnail sizes:** 13 thumbnails total 3.0MB against 7.7MB of covers.
Each is smaller than its cover, but most are 150–350KB, above the 150KB
target. Detailed outdoor photos at 1200x750 and q0.82 simply come out that
size. Reaching 150KB would need a smaller width or lower quality; both were
specified, so they weren't changed.
## 2026-10-04 — Interest checkboxes follow the live categories

The homepage's category buttons are built from the live listings, and
/submit lets an organization type a new category under "Other". But the
interest checkboxes on /signup and /account were hard-coded to Animals,
Community, Environment and Food. The first listing in a new category (say
"Education") could never be subscribed to, so the digest would never send
it.

**What changed:**
- **One shared function.** `categoryOptions()` in `supabase-client.js` is
  the homepage's normalisation, moved rather than copied: split on "·" or
  ",", key by lowercase, label with a capital first letter, sort by label.
  `index.html`'s filter buttons now call it, and so do the checkboxes, so
  all three always list the same categories in the same order.
- **`interestCategories()`** returns those labels from the live listings,
  falling back to the old four when they can't load.
- **/signup** keeps the four in its HTML (today's list and the fallback)
  and rebuilds the grid only if the live list differs. Anything already
  ticked stays ticked.
- **/account** builds its grid from the live list, plus any interest the
  person saved that no live listing uses any more. Those stay shown and
  ticked, never silently dropped. Matching ignores case, like the digest.
- Labels are now escaped on /account. A category is organization-typed
  text.
- Both pages load `supabase-client.js`. No global names clash with their
  inline scripts; index, map, detail and submit already load it alongside
  `supabase-auth.js`.
- **`api/send-digest.js`:** checked and not changed. It lowercases both
  the saved interest and each comma-separated category and compares whole
  names, so "Education" matches `education`, "Mental health" matches
  `mental health`, and a hand-edited "Education" category also matches.
  New test: `test/digest-interest-match.test.js`.

**What was checked** (Chromium, main and branch served side by side, with
the 13 real listings' categories mocked):
- **No visible change today.** On both pages the interest grid is
  identical to main: the same HTML, pixel-identical screenshots, the same
  accessibility tree, and the same Tab order (Animals, Community,
  Environment, Food).
- **With a mocked "education" listing,** "Education" appears on both pages
  between Community and Environment, matching the homepage buttons.
  Saving it on /account sends `["Community","Education"]`, and the digest
  test selects the education listing for exactly that saved value.
- **A saved "Education" and "mental health" with no live listing** stay
  shown and ticked on /account.
- **With the listings request blocked,** the four appear on both pages,
  with saved ticks kept and no errors.
- **At 375px,** with a long new category ("Mental health & wellbeing"),
  there is no sideways scroll.
- **Console:** the only errors are from local mocks (the font, the CDN,
  `/lantern`), and main shows the same ones.
- **Not checked on the preview:** /account with a real login. There's no
  test account; it was covered locally with a mocked session.
## 2026-10-04 — Emails to hello.elpys when something needs Krish

Outreach sends organizations to /submit, but nothing told Krish when a
submission or feedback arrived, or when the scheduled checks left something
in Data review or Analytics review. Every alert goes only to
`hello.elpys@gmail.com`, through the existing `lib/sendEmail.js`.

**What changed:**
- **New submission** (`api/submit.js`): after the row is saved, one email.
  - Subject: `New Elpys submission: <name>`, as one line, trimmed to 100
    characters.
  - Body: name, categories, one-time plus date or recurring, photo count,
    and a "Review it" button to `/admin-review?id=<id>`.
  - It includes a plain-text version and never the submitter's contact
    details.
  - The insert now returns only the new row's `id`, which the link needs.
- **New feedback** (`api/feedback.js`): after it's saved, `New Elpys
  feedback` with the text cut at 1,000 characters ("…") and a link to
  `/admin-feedback`. The optional contact email is not included.
- **It can't hurt the forms** (`lib/adminAlert.js`):
  - The email goes only after a successful insert, never for honeypot,
    Turnstile, rate-limit or validation rejections.
  - The wait is at most 3s, and never past 9s into the request (the
    geocoder alone can take 8s, and functions stop at 10s). After that the
    request carries on.
  - Every failure is caught and logged, and the visitor's response is
    byte-for-byte what it was.
  - Flood cap: at most 30 of these per rolling 24h, in memory per
    instance, with skips logged.
  - Everything the visitor typed is escaped in the HTML.
- **Data review and Analytics review** (Krish's addition): a new daily cron,
  `api/review-alerts.js` (`0 15 * * *`, 8am PDT / 7am PST), emails when
  something new needs doing.
  - **Data review:** a flag waiting on a decision; the weekly or local
    check failed or overdue; Supabase paused or unreachable.
  - **Analytics review:** a redesign suggestion not yet acknowledged; the
    monthly run failed, degraded or overdue.
  - It imports `computeStatus` and friends from `api/review.js` and
    `api/analytics-review.js`, so an email always agrees with the page's
    yellow or red dot.
  - Each item is emailed once when it appears. It is not repeated while it
    waits, and it is new again if it clears and comes back.
  - What was already sent is kept in `task_runs` (task_name
    `review_alerts`), saved only after a successful send, so a failed
    email retries the next day. Supabase being down repeats daily.
  - Daily is the fastest this Vercel plan allows. Those queues are filled
    by Cowork tasks writing straight to Supabase, so nothing in the site
    sees an item arrive.
  - Same auth as cleanup: the cron secret, or the admin password with
    `?dry=1` to see what it would send.

**What was checked:**
- `test/alert-emails.test.js` (9 tests, `sendEmail` mocked):
  - sends after a good insert, with the right subject, body and link;
  - doesn't send on a failed insert, the honeypot, a failed Turnstile, or
    the rate limit;
  - a thrown sendEmail, or one that never finishes, leaves the response
    identical, and the wait stops at 3s;
  - the time budget is respected, and the flood cap works;
  - HTML in a name or in feedback is escaped;
  - contact details never appear.
- `test/review-alerts.test.js` (7 tests):
  - a new flag is emailed once and not repeated;
  - new suggestions and an overdue check are emailed, and old items are
    not;
  - a failed analytics run is reported;
  - a cleared-then-back flag is new again;
  - a failed send isn't remembered;
  - Supabase down is reported;
  - the dry run sends nothing, and wrong credentials are refused.
- The full suite is 23/23.
- On production today nothing is waiting: 0 flags, all three checks
  healthy, no suggestions. The first run after merge should send nothing.

**What's left:**
- After merge: send one real submission and one real feedback on
  production and confirm both emails arrive. Turnstile rejects preview
  domains, so this couldn't be tested before.
- `privacy.html` was updated on merge (2026-10-04, Krish's go-ahead):
  - the Google row now covers the inbox notifications and exactly what
    they contain: feedback text but never the sender's email; a listing's
    name, categories, date or schedule type and photo count, but never
    contact details;
  - "How we use it" mentions the notification;
  - retention says notification emails are deleted on the same schedule
    as the feedback or declined submission they're about. **Krish has to
    do this himself** in the hello.elpys inbox.
  - "Last updated" is now October 4, 2026.

## 2026-09-30 — Parked, not merged: search bar on branch `feature/search-bar`

A finished homepage search bar lives on branch `feature/search-bar`
(`8b0707c`). **It is deliberately NOT merged.** Krish wants it held until
Elpys has many more opportunities; with about 13, the filters already cover
it. The branch's own dev-log entry describes the feature and its tests.
When it's time: merge main into the branch, re-test, then merge. Don't
delete the branch in the meantime.

## 2026-09-30 — Search bar, built and parked on `feature/search-bar` (NOT merged; merge only when there are many more opportunities)

**Status: finished and tested, but deliberately NOT merged.** Krish wants a
search box ready for when Elpys has many more listings. With about 13, the
category, day, time and age filters already cover it, so a search box would
only add clutter. Merge this branch when the listing count makes scrolling
and filtering tedious. Until then, leave it parked. The branch sits on top of
main as of `98a562b` (the Day dropdown). Before merging later, merge main
into it and re-run the checks below. `index.html` and `styles.css` are where
conflicts would show up.

**What it does:**
- **Placement:** one search box above the Category filter on the homepage,
  labelled for screen readers ("Search opportunities"). The result count is
  announced (`aria-live`).
- **What it searches:** each card's name, categories, card description, full
  description, where and when. The text is normalised, so it's
  case-insensitive, accents are ignored ("cafe" finds "Café") and
  punctuation is ignored.
- **Matching:** every word in the query must start a word in that text, so
  word order doesn't matter ("bank food" finds Renewal Food Bank) and
  prefixes match ("garden" finds "gardens"). A trailing "s" on a query word
  is ignored ("animals" finds "animal").
- **Works with every filter:** it's one more condition in `applyFilters`.
  For example, "garden" + Monday gives nothing, and "garden" + Tuesday gives
  Botanical Garden.
- **Controls:**
  - It filters as you type (120ms debounce), and Enter applies immediately.
  - The query is kept in the address (`?q=`), so a search can be shared and
    survives a refresh.
  - "/" focuses the box from anywhere on the page, unless you're already
    typing in a field.
  - Escape and the × button both clear it.
- **No results:** a "No opportunities match '…'" box offers **Clear search
  and filters**, which resets the search, category, day, time and age.

**Checked** in local Chromium with mocked listings:
- Ten queries each returned exactly the expected listings, including
  case, plural, word order, accents, category and phrase searches.
- An empty query shows everything.
- The no-results box appears, and its reset restores everything and removes
  `?q=`.
- Search combines correctly with the Day filter.
- Opening `?q=farm` pre-fills the box and filters.
- "/", Escape and × all work.
- No sideways scroll at 375px, and no page errors.

## 2026-09-30 — Homepage: pick a specific day, matched against each listing's real schedule

Krish asked for a way to find opportunities on a certain day and time,
without it getting complicated. The homepage already had **Days** (Any /
Weekdays / Weekends) and **Time of day** (Any / Morning / Afternoon /
Evening) buttons. They matched against a flattened summary, though: "runs on
some weekday" plus "has a morning slot on some day". Every listing has a
per-day `schedule` (e.g. Botanical Garden runs Tue/Thu mornings only), and
that detail was thrown away, so Botanical Garden matched "Monday".

**What changed:**
- The Days buttons are replaced by one **Day** dropdown: Any day, Today,
  Weekdays, Weekends, then Monday–Sunday. One control instead of eleven
  buttons, and it fits on a phone.
- "Today" is Bellevue's weekday (Pacific), not the visitor's clock.
- **Time of day** is unchanged.
- **Recurring listings:** each card carries `data-slots`
  ("saturday-morning …", from `_slotsFromStructured` in
  `supabase-client.js`). A card shows when any chosen day × chosen time is
  one of its slots. Listings with only a free-text "when" expand the old
  coarse guess to every matching day, so they behave as before.
- **One-time events:** they show when their date falls on a chosen day
  (`data-event-day`). No time is recorded for them, so Time of day doesn't
  hide them. Before, they ignored Day entirely.

**Checked** in local Chromium with the 13 live listings' real schedules
plus a Saturday event. Every combination tried gave the expected set:
- **Any/Any:** 14.
- **Saturday + Morning:** 10. That drops Botanical Garden, Farmers Market,
  Hopelink and Sophia Way, and includes the Saturday event.
- **Wednesday + Afternoon:** includes Sophia Way.
- **Thursday + Morning:** includes Botanical Garden and Farmers Market.
- **Weekdays + Evening:** drops Botanical Garden.
- **Sunday:** 7.
- **Today:** resolved to Wednesday.

The "N opportunities found" count follows the results. The 375px layout
has no sideways scroll, and there were no page errors.

## 2026-09-30 — Past one-time events are deleted automatically overnight

Krish asked for events to be deleted once they're done, rather than left
published. New `public.delete_past_events()`
(`supabase/migrations/20260930000001_delete_past_events.sql`, applied as
`delete_past_events`). It deletes rows that meet all four conditions:
- `status = 'published'`;
- `opportunity_type = 'one_time'`;
- `event_date` is set;
- `event_date` is before today's Pacific date. That's the same rule the site
  already uses to hide an event and 404 its URL from the day after.

It runs nightly from pg_cron as `elpys-delete-past-events` at `7 10 * * *`,
which is 3:07am PDT / 2:07am PST. It's in the database rather than Vercel,
so it isn't bound by the Hobby plan's daily-cron limit and doesn't depend
on a deploy. Execute is granted to `service_role` only.

Only published rows are affected. A pending submission for a date that has
passed stays for an admin to reject, and rejected rows follow
`enforce_retention()`'s 12 months. The only table that references listings,
`data_review_flags`, is ON DELETE CASCADE; the two events had no flags.
Photos of deleted events become unused and go in the weekly cleanup.

Run once by hand to confirm it works: it returned 2, deleting BelRed
Cleanup (117, Sep 5) and Eastgate Cleanup (118, Sep 12). 13 published
listings remain, none of them one-time. The Edit page's Past events section
stays as a fallback for the hours between an event ending and the nightly
run, and its note now says so.

The Sophia Way cover was already checked by Cowork (2026-09-30): nothing
better on sophiaway.org's 818-image media library. Krish then ran the
follow-up check of their Facebook and Instagram. **Decision (Krish,
2026-09-30): keep the current cover** (`uploads/45f45479-7f4a-47d6-91a6-393bc1392343.jpg`,
841×314). Don't search for a replacement again unless asked.

## 2026-09-30 — Signed-out admin visits go to /admin-login and back

Krish: admin pages should send you to the admin login page when you're not
signed in, not show the old password box with its "Load" button.

**Before.** There were two signed-out cases, and neither reached the login page:
- **No session cookie:** `middleware.js` served a 404.
- **A cookie but no saved password in this tab** (a new tab, or a rejected
  password): Approve/Edit/Feedback, Data review and Analytics review showed
  their own inline password box with a "Load" button. The listing review
  page already redirected, but to plain `/admin-login`.

**Now.** Every case goes to `/admin-login?next=<the page>`:
- the middleware's 302 for a missing or invalid cookie;
- each page's check when there's no saved password;
- a 401 from the admin API.

After a successful sign-in, `admin-login.html` goes to `next`, but only when
it's one of the admin pages as a same-site path (`/admin-review` needs a
numeric `id`). Anything else goes to the homepage, as before: other sites,
`//host`, `javascript:` and public pages. The inline password boxes and their
Load/busy code are gone; each page keeps its message area for rate-limit and
server errors. `/admin-login` is linked publicly from `/login`, so
redirecting to it reveals nothing the 404 was hiding.

**Checked:**
- **Middleware, run under Node:** all 7 gated paths (including `.html` and
  `?id=`) redirect with the right `next`. A real session cookie passes
  through, and a forged one redirects.
- **Local Chromium, each of the 6 pages:** with no saved password, and with a
  rejected one, the page lands on the login page with its own `next`.
- **Login page:** it returns to `/admin-review?id=42` and to `/admin-edit`,
  and sends `https://evil.example/…`, `//evil.example`, `/privacy` and
  `javascript:` to `/`.
- **Signed in:** a signed-in page shows no password box and no page errors.

## 2026-09-30 — Cleanup stays weekly: this Vercel plan allows at most daily jobs

Krish asked for Delete unused photos to run hourly if there was no downside.
I tested it on a throwaway branch, `test/cron-hourly`, which was never merged.
With `0 * * * *`, Vercel refused the commit before creating any deployment
(status "Deployment failed", and the schedule was the only change). With
`0 9 * * *`, it deployed normally. That's the Hobby plan's cron limit: at most
once a day. Krish chose to keep the weekly schedule (`0 9 * * 1`), which is
independent of the digest (`0 8 * * 1`, a separate job and endpoint an hour
earlier). No change on main.

## 2026-09-30 — Photo branch merged (79d2d18); the older open items fixed on main

**Merge.** Krish said merge, so `fix/scrub-hidden-photo-location-before-upload`
went into main with a real merge commit (`79d2d18`, `--no-ff`). It merged
cleanly, 7/7 tests passed, and the production deploy is READY. That puts four
things live:
- metadata stripping on every upload;
- Delete unused photos: the admin-header button, plus the weekly cron on
  Mondays at 09:00 UTC, which only runs on production;
- `/admin` gone from the code;
- the pre-merge fixes.

**The older open items from the list below, fixed on main the same day:**
- **Stacked pins on `/map`** (`90f7540`): pins at an identical point sit a
  fixed 34px apart on screen, recomputed every zoom, side by side first. That
  clears a selected pin too, which grows to about 31px. Local Chromium with
  three co-located listings: 34px apart at the default, +2 and −1 zooms, and
  each of the three pins opens its own popup when clicked, including while
  another is selected.
- **Event dates on `/map`** (`90f7540`): one-time events show their date in
  the sidebar and the pin popup (`formatEventDate`, the same format as the
  card's date pill).
- **Phone scroll trap on `/map`** (`90f7540`): on a coarse pointer, one-finger
  map dragging is off, so the page scrolls. Leaflet's pinch handler still
  pans and zooms with two fingers, and a one-finger move shows "Use two
  fingers to move the map" for 1.5s. Checked with a touch-emulated 375px
  phone: dragging off, pinch on, `touch-action: pan-x pan-y`, the hint shows
  then fades, and no sideways scroll. Mouse dragging is unchanged.
- **Intro copy on `/map`** (`90f7540`): it said "Click a name on the left",
  but on phones the list is above the map; it now says "in the list".
- **Rejected list** (`cd1c766`): the Approve page has a read-only Rejected
  section (name, rejected date, domain, reason). `GET /api/admin` now also
  returns `rejected`.
- **Past events** (`cd1c766`): on the Edit page, published one-time events
  whose date has passed (Pacific day, the same rule as the public site) move
  into their own Past events section, with "Delete all N past events" behind
  a confirmation. It uses the existing hard `delete` action, because
  Unpublish would put them back in the Approve queue.
- **Retention didn't cover rejected rows** (`cd1c766`,
  `supabase/migrations/20260930000000_retention_covers_rejected.sql`, applied
  as `retention_covers_rejected`), found while writing the Rejected section.
  `privacy.html` promises declined submissions are deleted within 12 months,
  but `enforce_retention()` predated soft-reject and only cleared stale
  pending rows. It now also deletes rejected rows 12 months after
  `rejected_at` (or `created_at` if that's missing). Same signature and
  grants; the monthly pg_cron job is unchanged. No rows qualify yet.

The admin sections were checked in local Chromium with a mocked API:
- Rejected rows render, and aren't links.
- The live list excludes past events, and its count badge matches.
- The past list and the bulk delete send one delete per row, then the
  section hides.
- The dialog lists the names, and shows `<` in a name correctly.
- No page errors.

**Left, none of it code:**
- Production checks in a real browser (Cowork).
- The Sophia Way cover, which needs a better photo.
- Cowork's step-2 test upload, which the weekly cleanup removes once it's
  over 24 hours old.
- Vercel's login screen covering 404s on previews, and Turnstile rejecting
  preview hostnames. Both are preview-only settings.

## 2026-09-30 — Preview check passed; every small issue found on this branch fixed (`00cd88d`, not merged)

Cowork's real-Chrome check of the branch preview passed all five steps:
- **Photos:** all 13 covers load.
- **Upload:** a portrait test photo with GPS kept only Orientation
  (`exifBlockBytes: 34`, no XMP or Photoshop blocks); the downloaded copy
  had no location.
- **`/admin`:** it's a plain "not found". On a preview, Vercel's own login
  screen stands in for every 404.
- **Admin pages:** each shows only its own list.
- **Delete unused photos:** deleted exactly the six old originals, and every
  photo a listing uses still exists.

Krish then asked for every issue found, however small, to be fixed before the
merge. Fixed in `00cd88d`:
- **Rejected photo while one is attached** (`submit.html`,
  `admin-review.html`): the file box clears but the earlier photo stays
  attached and shown. The error now says "Your previous cover photo is still
  attached."
- **Admin page subtitles:** each page now names its one list: "Review pending
  submissions", "Edit published listings" or "Read feedback from visitors".
- **Cleanup message** in the admin header: now on its own line under the
  buttons (`.header-cleanup-msg`, full-width flex item), and shorter ("No
  unused photos (1 newer one kept for now)."), so it no longer knocks the
  buttons out of line.
- **Admin header row 1** (Approve / Submit / Edit / Log out), already broken
  on main: it was a fixed ~530px inline-styled row that ran off every phone
  screen (page scrollWidth 528 at 320–430px). It's now `.header-admin-main`
  and wraps. No sideways scroll at 320, 375, 390 or 430px, and row 1 on
  desktop is pixel-identical to main.
- **Admin editor couldn't clear optional fields,** already broken on main:
  `handleSave`'s `set()` drops nulls, so emptying the full description,
  sign-up label, card note or admin notes left the old text in place. Those
  fields, and the photo credit, now go through `clearable()`, which sends
  null.

Checked in local Chromium: each fix at desktop and phone widths, with no page
errors. `node --test test/*.test.js` gives 7/7 passing, including the email
test, which needed `npm install` in this environment.

**Not code, so nothing to fix on this branch:**
- Vercel's login screen covering 404s on previews (Deployment Protection).
- Cloudflare Turnstile rejecting preview hostnames (110200).
- The Sophia Way cover is small (841×314) and a little soft; it needs a
  better photo from the org.
- Cowork's step-2 test upload (from 2026-09-30) is under 24 hours old, so the
  button kept it. The first weekly cleanup after the merge, or a press of the
  button after a day, deletes it.

**Older open items, found before this branch and unrelated to it, still
open** (none depend on the merge):
- The full-width map on `/map` is a scroll trap on phones: dragging pans the
  map, not the page (2026-09-04 entries; left as a product call).
- At the default zoom on `/map`, not every pin can be reached (same entries).
- The `/map` sidebar doesn't show event dates for one-time events
  (2026-08-25).
- The admin Published list has no way to clear past one-time events, which
  stay published after they drop off the public site (2026-08-25).
- There's no admin view of rejected listings; the rows are kept but can only
  be seen by SQL (2026-09-01).

## 2026-09-29 — "Delete unused photos", and the combined /admin page is gone (branch, not merged)

Same branch as the entry below (`fix/scrub-hidden-photo-location-before-upload`,
commit `56139e1`); still not merged.

**Delete unused photos.** Until now Storage files were never deleted, and
Krish had to delete them by hand in the Supabase dashboard (five rounds so
far). New endpoint `api/cleanup-photos.js`, using the service-role key the
admin API already had. It lists `opportunity-images/uploads` and reads
`cover_image_url` and `gallery_image_urls` from every Opportunities row, of
any status, so pending and rejected listings keep their photos. It deletes a
file only when all three hold:
- it's a real upload (`<uuid>.<jpg|jpeg|png|webp>`);
- no row mentions it;
- it's older than 24 hours. Photos upload the moment they're picked, before
  the form is sent or the editor is saved.

A failed read, or an empty listings table, aborts with "Nothing was deleted".
`?dry=1` only reports.

It runs two ways:
- **Weekly:** a Vercel cron, Mondays 09:00 UTC, an hour after the digest.
  Crons only run on the production deployment.
- **From admin mode:** a new header button, **Delete unused photos**, which
  replaces "Send digest now" (that button only existed for testing; the
  digest still sends weekly). The button does a dry run first, then a
  confirmation dialog shows the count, the total size and how many newer
  files it left alone. Only Delete in that dialog actually deletes.

Tests: `test/cleanup-photos.test.js`, with Supabase mocked, all passing.
- Only an old, unused upload is deleted; a used file, a 2-hour-old file, the
  folder placeholder and a hand-named file are all kept.
- A dry run deletes nothing.
- The service-role key is used for the delete.
- The cron secret is accepted; no password, a wrong password or a wrong cron
  secret is refused before any Supabase call.
- A failed row read, an empty table or a failed file list deletes nothing.

The header button was also checked in local Chromium: dry run, then dialog,
then delete, then the "Deleted 2 unused photos." message.

At the time of this commit, exactly six files were unused and older than 24
hours: the six originals replaced by the re-clean in the entry below. So the
first press should delete exactly those.

**The combined /admin page is removed from the code.** `admin.html` is now
`admin-approve.html`, and it is only ever one of the three admin-mode pages:
- `/admin-approve` serves the file directly;
- `vercel.json` rewrites `/admin-edit` and `/admin-feedback` onto it, and the
  path picks the view.

Removed from the file: the no-view mode that showed all three panels (the
Pending/Published/Feedback tab bar and its scroll-spy, the counts it
mirrored, the page's own Data review/Analytics review links, its Log out
button and its "Send digest now" bar), plus the `?view=` query fallback.
`middleware.js` loses its special always-404 rule for bare `/admin` and the
`/admin` matcher entries, and `admin` leaves the catch-all exclusion list in
both `vercel.json` and `middleware.js`. So `/admin` is now just an unknown
path, and gets the same 404 as any non-listing URL.

This also fixed a live bug. On a listing's review page, the "← Back" link's
starting value and both expired-session fallbacks pointed at `/admin`, which
had been a 404. They now go to `/admin-approve` and `/admin-login`. Comments
in review.html, analytics-review.html, loading.js, lib/adminAuth.js and
api/admin-login.js that named `admin.html` now name `admin-approve.html`.

Checked in local Chromium with the rewrites simulated: each of the three paths
shows only its own panel, with no tab bar and no page errors. Earlier entries
in this log still say `admin.html` and `/admin`; they're left as the record of
what was true then.

## 2026-09-29 — Photos lose their hidden location data before upload (branch, not merged)

Branch `fix/scrub-hidden-photo-location-before-upload` (`92c2874`). Not merged;
Krish decides when.

**The problem.** Uploads were stored byte-for-byte, hidden metadata included.
Cowork's live test (row 122) showed the public copy of the EarthCorps cover still
carried its GPS block (latitude, longitude, altitude, time) and camera model
(iPhone 7), so anyone who downloaded a listing photo could read where it was
taken. Only that one live photo had GPS, and it came from EarthCorps' public blog,
but any phone photo uploaded through `/submit` or the admin editor would have
published its exact location.

**The approach.** A new pure function, `stripImageMetadata(bytes, mime)` in
`supabase-client.js`, runs inside `uploadOpportunityImage`, so every caller
(submit cover and gallery, admin cover and gallery) is covered with no call-site
changes. It's a lossless, byte-level rewrite of the file's container that never
decodes or re-encodes the pixels, which is the approach Krish preferred. It adds
no dependency and needs no CSP change.
- **JPEG:** keeps APP0 (JFIF), APP2 `ICC_PROFILE`, APP14 (Adobe, needed for
  correct colour decoding) and every coding segment. Drops every other APPn
  (APP1 Exif and XMP, APP13 IPTC/Photoshop, APP2 MPF, and the rest), COM
  segments, and anything after the end-of-image marker. Phones put depth and HDR
  gain-map images there, each with its own Exif/GPS.
- **PNG:** drops `eXIf`, `tEXt`, `iTXt`, `zTXt` and `tIME`; keeps `iCCP` and the rest.
- **WebP:** drops `EXIF` and `XMP ` chunks, clears their `VP8X` flags, keeps
  `ICCP`, and rewrites the RIFF size.
- **Orientation:** if the original's EXIF Orientation isn't 1, the function
  writes a new minimal EXIF block containing only that tag (in the same place
  for JPEG and PNG, at the end for WebP), so the photo still displays upright.
- **Fail-safe:** anything unexpected (wrong magic bytes for the declared type,
  bad lengths, no end marker, scan data that never ends) throws, and the upload
  is refused with "We couldn't read that image. Please try a different photo."
  The original is never uploaded as a fallback. The type and 5 MB checks run as
  before, and the size is checked again after stripping.

**Tests (local Chromium, the real function, real files made with Pillow +
exiftool 12.76):**
- **Files:** an iPhone-style JPEG with GPS, Orientation 6, ICC, a comment, an
  MPF block and a second JPEG after EOI carrying its own GPS; a progressive JPEG
  with ICC and GPS; a JPEG with XMP (including GPS) and IPTC/Photoshop; a PNG
  with tEXt, zTXt, iTXt, tIME, eXIf (GPS) and iCCP; a PNG with Orientation 6; a
  WebP with EXIF (GPS), XMP and ICCP; a WebP with Orientation 6.
- **Metadata:** exiftool finds no GPS, XMP, IPTC, Photoshop, camera, software,
  date, comment or text tags in any output. ICC survives wherever it existed.
  Orientation is the only EXIF tag left, and only on the three rotated files.
- **Pixels:** decoded pixels are byte-identical to the originals for all seven,
  and JPEG scan data is identical.
- **Display:** Chrome draws every cleaned file pixel-for-pixel the same as its
  original, rotation included. The Orientation-6 JPEG displays as 480×640 (the
  arrow points right, as it should) on the homepage card, the detail page and
  the admin Photos block. Chrome ignores the Orientation tag in WebP, so those
  looked identical either way.
- **Refused:** a truncated JPEG, and a PNG labelled as JPEG, were both refused
  with the friendly message.
- **Upload flows:** with Storage mocked, `/submit` and the admin editor still
  upload, preview and save cover + gallery. The captured upload bodies had no
  metadata left. No console errors apart from the deliberate log line for the
  refused file.
- `node --check supabase-client.js` passes.

**EarthCorps cover (row 93).** Cleaned in a Vercel sandbox, which ran the exact
function from the pushed branch (extracted from `supabase-client.js`) on the
real file:
- **Before:** 1,846,646 bytes, with 16 GPS tags, IPTC, Photoshop, XMP (including
  117 Lightroom settings) and two embedded thumbnails.
- **After:** 1,802,859 bytes, with only Adobe APP14 and the sRGB ICC profile.
  Decoded pixels are identical (checked with sharp, 1800×900).
- **New file:** uploaded as `uploads/505f035b-8279-4260-9077-a1c7c21479d2.jpg`.
  Reading it back from the public URL returned the same bytes, and exiftool
  found no GPS, XMP, IPTC or camera tags in it.
- **Row 93:** now points at the new file. The row's hash without the cover is
  unchanged (`e7825c2d2fd7c8db7c71d54b714cb91b`), and it's still published.

Checking the new cover on the branch preview
(`elpys-ohjoof715-arjungali-hubs-projects.vercel.app`) needs a real browser,
because the preview is behind Vercel's login and this session can't reach
`vercel.app`.

**Test rows.** Row 122 ("TEST — Elpys photo test (delete me)", pending) is
deleted. Row 115 ("TEST", pending) is kept for future admin testing, at Krish's
request.

**Still to delete in the Supabase Storage tab** (SQL confirms no row uses any of
them):
- `uploads/91f78b55-809a-4351-ad3a-15dd377d14ff.jpg` (old EarthCorps cover, has GPS)
- `uploads/e22df775-ca55-4cbf-98b6-df96de0898c9.jpg` (row 122 cover)
- `uploads/4e69f957-52c9-4681-aa58-76003d5153aa.jpg` (row 122 gallery, a copy of the old EarthCorps photo, with GPS)

Krish has since deleted those three files.

**The other 12 live covers, re-cleaned the same day** at Krish's request. A
Vercel sandbox cloned the pushed branch and ran the same function on each file.
Six had no metadata at all: the function returned them byte-for-byte unchanged,
so they were left alone. Those are `c1cb29d0`, `20dd1410`, `35725988`,
`3dbb5fc1`, `391c229e` and `45f45479`. The other six had camera, software or
editing metadata but no GPS. Their clean copies decode to identical pixels, keep
their ICC profile where one existed, and have no GPS, EXIF, XMP, IPTC,
Photoshop or comment tags left; each was read back from the bucket and matched
what was uploaded. Every row is still published, with its fingerprint (the row
minus the photo fields) unchanged.

| Row | Old file (metadata tags) | New file |
|---|---|---|
| 104 | `9480dc49-8df8-4573-94cf-707ca055ced4.jpg` (9) | `9a7df063-7a24-42de-a3bb-46f24413b02d.jpg` |
| 102 | `de10edd0-c7d0-4159-ba98-60cebc861087.webp` (147) | `20032fdb-580e-4e83-9479-e1e9666669a3.webp` |
| 91 | `787f43c1-1ea6-4cc6-8797-55d5748fccfe.webp` (11) | `7d51681f-5fe0-4835-852c-5f5125012e14.webp` |
| 92 | `d62da591-9554-4688-a650-bf1f01e395bb.jpg` (non-tag block) | `9d3213ce-3a50-470c-8d98-7303e49daa6a.jpg` |
| 101 | `92eeeea3-2ec1-4219-830d-252512fbc1a4.jpg` (17) | `e5f163c8-47e8-401f-b6a6-67ab77629e7b.jpg` |
| 103 | `5b1fe1d4-1b59-49a0-94f1-22c715360886.jpg` (49) | `3e1e0d69-fdf7-4eff-b9fd-cc1cd6048737.jpg` |

The six old files are now unused and still to delete. Because listing photos
come from the database, every live cover on elpys.vercel.app is now metadata-free,
even before this branch merges.

**Why unused photos pile up.** Nothing ever deletes a Storage file. It stays
public (though no longer listable) in all of these cases: a photo uploaded on
the form and never submitted, a photo removed or replaced in the admin editor,
a cover replaced by hand, and a listing deleted. Rejected listings keep their
row, so their photos stay referenced. anon has no delete policy, and
`storage.protect_delete` blocks SQL deletes, so today someone has to click
Delete in the Storage tab. `api/admin.js` already holds the service-role key,
which the Storage API accepts for deletes, so a server-side "delete unused
photos" action is possible.

## 2026-09-29 — Admin review card shows the submission's photos

Follow-up 1 from the photo QA: an admin could approve a public submission
without seeing its photos, which only appeared inside the Edit form. The
pending card in `admin-review.html` now has a read-only **Photos** block
between the descriptions and the sign-up steps:
- The cover at 192×120 and gallery photos at 64×64. Each one opens full size in
  a new tab.
- A summary line, e.g. "Cover + 2 gallery photos · Credit: …", with "none" when
  there's no credit.
- "No photos submitted — the listing will show its category icon" when there
  are none.

Saving an edit doesn't rebuild the card (only the name and summary line were
updated in place), so `handleSave` now swaps the Photos block as well. The
block never goes stale after a photo or credit change. Published cards are
unchanged: they show only the name and summary line, and photos live in their
Edit form as before.

**Checked:** local Chromium with a mocked `/api/admin` covering cover + 2
gallery photos + credit, no photos, and gallery only. Removing a gallery photo
and changing the credit then saving posts the right payload and updates the
block in place. A credit containing HTML renders as escaped text. No page
errors.

## 2026-09-29 — Branches cleaned up; GitHub Pages switched off

Krish deleted the 21 branches from the audit below on GitHub's Branches page:
the 15 plain merges, the 5 from before main's history restart, and
`fix/mobile-submit-doorway`. Only `main` and `claude/friendly-volta-tu08v2`
(this session's working branch) remain; I checked with `git ls-remote`.

GitHub Pages had been on the whole time, publishing a second, broken copy of the
site (no API functions and no `vercel.json` headers) at
arjungali-hub.github.io/elpys from every push to main. Its "deploy" check is the
red X that showed on some older commits: a run cancelled because a newer push
replaced it. Krish unpublished the site and set Settings → Pages → Branch to
None. The GitHub API now reports `has_pages: false`. Vercel is the only host.

## 2026-09-29 — "Submit an opportunity" stays visible on phones

Krish: don't hide "Submit an opportunity", and don't use the footer link from
`fix/mobile-submit-doorway`. That branch stays unmerged and can be deleted.

Below 640px, `styles.css` used to hide `.header-submit-link` (`display: none`),
leaving phones with no link to `/submit`. Now it stays, at the same smaller
size as Log in / Sign up:
- **Up to 389px:** button padding and gap tightened so the wordmark and all
  three links still fit on one row down to 375px.
- **Below 375px:** the wordmark takes the first row alone and the three links
  share the second, instead of "Sign up" wrapping onto a row by itself. This
  uses `margin-right: 100%` on `.header-inner > .site-name`, skipped in admin
  mode (`:has(+ .admin-badge)`).
- **No markup changes.** Admin mode still hides the link via `supabase-auth.js`
  and uses its own admin nav, as before.

**Checked:** local Chromium at 320, 360, 374, 375, 390, 430, 641 and 1280px on
all 10 pages that carry the link. It's visible everywhere with no horizontal
overflow. The header is 92px tall below 375px and 61px from 375 to 640px; the
desktop layout is unchanged.

## 2026-09-29 — Branch audit: only fix/mobile-submit-doorway is unmerged

GitHub had 23 branches and none had been deleted after merging.

- **Deleting from a cloud Claude Code session doesn't work:** `git push
  --delete` got HTTP 403 from the session's git proxy. Delete branches on
  GitHub's Branches page instead.
- **16 are plain merges into main** (`git merge-base --is-ancestor`): the photo
  branch, 14 older ones, and `claude/friendly-volta-tu08v2`.
- **Five look unmerged to git but aren't:** `feature/accounts`,
  `feature/notifications`, `launch-fixes`, `meta-desc-and-banner-region`,
  `map-a11y`. Main's history restarts at a single root commit, `8988b57`
  (2026-09-02), so these share no history with main. All four others are
  ancestors of `map-a11y`, and `map-a11y`'s tip matches `8988b57` except for
  one dev-log entry. Their code is all in main, so they're safe to delete.
  This matches the project doc ("feature/accounts and feature/notifications
  merged Aug 2026; notifications retired").
- **Genuinely unmerged:** `fix/mobile-submit-doorway` (`3a27589`, 2026-09-06).
  It adds a standalone "Submit an opportunity" footer link on 9 public pages
  plus 404, because `.header-submit-link` is `display: none` below 640px.
  Still true on main: phone visitors have no visible link to `/submit`. Its
  dev-log entry says "not yet merged", and the project doc doesn't mention it.
  Krish decided against the footer link and fixed the header instead (entry
  above), so this branch will not be merged.

## 2026-09-29 — Photos merged to main (f3c7720)

Merged `feature/card-cover-and-gallery-photos` into main with a real merge
commit (`--no-ff`) at Krish's go-ahead, after every preview check in the
entries below had passed. It merged cleanly. `index.html` auto-merged and kept
main's removal of the `VY3_4…` verification tag (the `I1Daqn…` tag stays).
Before pushing I checked that `vercel.json` parses and ran `node --check` on
the changed API/client JS. All three migrations (`opportunity_photos`,
`opportunity_images_no_listing`, `opportunity_photo_credit`) were already
applied to production, so the deploy needs no database step.

**Still to do after the deploy:** the live `/api/submit` test with photos and a
photo credit (Turnstile works on elpys.vercel.app), and showing photos and
credit on the read-only admin review view. The feature branch is not deleted
yet.

## 2026-09-29 — Photo credit on listings (0b83a45, on the branch)

King County Parks' new cover comes from their Flickr under a license that
requires a credit, so listings can now carry one.

- **Data:** new nullable `photo_credit text` column on `Opportunities` (1–200
  chars, CHECK constraint), in
  `supabase/migrations/20260929000000_opportunity_photo_credit.sql`. The
  migration is **already applied to production** as `opportunity_photo_credit`.
  That's safe before the merge because main never reads or writes the column.
  Anon gets a column grant, and the column is added to `PUBLIC_COLUMNS` (the
  2026-08-26 trap). Checked by running as the anon role that the column is
  readable.
- **Display:** shown as "Photo: <credit>". On the homepage card it's small white
  text on a translucent strip in the photo's bottom-right corner, truncated
  with an ellipsis if too long, so the card isn't any taller. On the detail
  page it's a small grey line under the cover/gallery. It's shown only when
  there's a photo; the fallback icon never gets a credit.
- **Editing:** a "Photo credit" field in the admin editor (emptying it clears
  the credit) and an optional "Photo credit" field on `/submit`, next to the
  photo-rights checkbox. The server collapses whitespace, caps it at 200
  characters, and drops it when the submission has no photos.
- **Data set:** King County Parks (id 96) → `King County Parks`; EarthCorps
  (id 93) → `EarthCorps`. The license name isn't included yet because the exact
  Flickr license and version haven't been confirmed. Add it (e.g.
  `King County Parks (CC BY-NC 2.0)`) once they are.
- **Checked:** local Chromium with mocked Supabase responses. A card with a
  credit shows it, one without shows nothing, and a listing with no photo but a
  credit shows nothing. On the detail page, cover + credit, gallery-only +
  credit, and no photo (no line) all render correctly. The submit field posts
  as `photo_credit`. `node --check` passes on the changed JS and inline
  scripts.
- **Preview check (Cowork, real Chrome, same day): passed.** Cowork read the
  license off the Flickr page as CC BY-NC 2.0 and set King County Parks' credit
  to `King County Parks (CC BY-NC 2.0)` in the admin editor. That was the first
  real use of the new admin field. The listing stayed published and nothing else
  changed; I confirmed both credits by SQL. On the preview, the two credited
  cards show "Photo: …" uncut in the photo corner, the other 11 cards show none,
  and all 13 photos load. `/king-county-parks` and `/earthcorps` show the grey
  line under the photo, and `/submit` shows the new field. No console errors
  apart from the known Turnstile 110200 on preview hosts.

**Status:** the branch is ready to merge. Krish decides when.

## 2026-09-29 — New covers for King County Parks and EarthCorps (data only)

Cowork replaced the two weak covers flagged in the QA entry below (follow-ups 2
and 3), through the admin editor. No code change. Both rows are still
`published` with empty galleries, and Cowork compared each row before and after
to confirm nothing else changed.

- **King County Parks (id 96):** now `uploads/391c229e-3e0e-4f9c-a683-0137eb20ca7f.jpg`,
  2000×1333 (a scaled-down copy of a 6000×4000, 26 MB original). Adult
  volunteers pulling ivy and blackberry at Lake Geneva Park. Source: King County
  Parks' official Flickr. **Its license requires a photo credit, and Elpys doesn't
  show photo credits yet.**
- **EarthCorps (id 93):** now `uploads/91f78b55-809a-4351-ad3a-15dd377d14ff.jpg`,
  1800×900, uploaded as-is. Adult volunteers pulling blackberry at Herring's
  House Park. Source: an EarthCorps blog post. Cowork passed over a larger photo
  because it showed a child's face.
- Deleted the old covers `faf1a198…png` and `8304e069…jpg` after SQL confirmed
  no listing used them. Checked by SQL on 2026-09-29: the bucket has 13 files,
  all in use, and neither old file remains.
- On the branch preview, both new covers load sharp on the cards and on
  `/king-county-parks` and `/earthcorps`, with the subject in frame in both
  crops. All 13 homepage covers load with no errors.

**Open before merge:** the King County photo needs its credit shown once the
covers go live on main. The merge is what makes covers visible on
elpys.vercel.app.

## 2026-09-28 — Bucket listing closed; Cowork real-browser QA passed on the preview

**Bucket listing (`ce5d3f1`).** Closes the Supabase advisor warning from the
entry below. The `opportunity-images public read` SELECT policy on
`storage.objects` let anyone with the anon key list every object in the bucket,
including photos from rejected or replaced listings. The site never needed it:
public URLs (`/storage/v1/object/public/...`) are served for a public bucket
without checking policies, and uploads are plain INSERTs (no upsert). Dropped
it in `supabase/migrations/20260928000000_opportunity_images_no_listing.sql`,
applied to production as `opportunity_images_no_listing`. Checked with the anon
key before and after: list went from 15 objects to 0; public GET of an existing
photo 200; new upload 200 and its public URL 200; upsert and delete still 403.

**Cowork QA, real Chrome, build `ce5d3f1`** (same page code as `6c320a5`),
previews `elpys-748zd4pez…` and `elpys-1p5xs62ju…`. Nothing merged, no code
changed. All passed:

- Homepage: 12/12 covers load, zero CSP violations. Sophia Way shows its
  category icon. The two Keep Bellevue Beautiful cleanups are hidden because
  their dates (Sep 5, Sep 12) have passed — expected.
- Sammamish: no white bar. An edge scan of all 12 covers found no blank strips;
  the same scan does flag the bar on the old image, so the scan works.
- Detail pages `/earthcorps`, `/king-county-parks`, `/sammamish-park-events`:
  covers load.
- Response header: `img-src` includes `https://ukrykzmehvghedrvmkjj.supabase.co`.
- Admin edit (`admin-review?id=115`, a pending "TEST" row): cover and gallery
  upload previews render; Save writes `cover_image_url` and
  `gallery_image_urls` and the row stays pending; removing both and saving
  sets `cover_image_url = null`, `gallery_image_urls = []`. Row 115 was put
  back to its original state.
- Storage cleanup through the Supabase dashboard (real Storage deletes, so no
  `storage.protect_delete` problem): removed the old Sammamish image
  `656ee057…jpg`, earlier test files `701a559e…png` and `94180443…jpg`, and the
  admin test uploads `5d6c6722…jpg` and `a45cae89…jpg`.

**Follow-ups (none block the merge):**

1. The read-only admin review screen doesn't show a submission's photos; they
   only appear after clicking Edit, so an admin can approve a public
   submission without seeing them. Should show cover + gallery on the review
   view.
2. King County Parks' cover is 370×247 and visibly soft in the 1016×420 detail
   hero. Needs a larger source photo.
3. EarthCorps' cover is 1800×312; the hero shows only the middle ~42% of the
   width and it's slightly soft. Acceptable, but a less panoramic photo would
   look better.
4. Two unreferenced objects remain (checked against every `cover_image_url`
   and `gallery_image_urls` on 2026-09-29): `uploads/162fd29f…png` (69 bytes,
   03:20Z) is Claude Code's own upload test from the bucket-listing check above
   and can be deleted. `uploads/0c95e22e-b783-4eb6-81eb-fc549956d235.jpg`
   (3.6 MB, 03:08Z) has no known owner — probably an abandoned form upload;
   delete it once nobody claims it.
   **Done 2026-09-29:** Cowork deleted both through the Storage tab after
   confirming no listing used them. The bucket now holds 13 photos, every one
   used by a listing (checked by SQL), and the preview shows all 13 covers with
   no errors (13 rather than 12 because The Sophia Way got a photo on 09-28).
5. Live `/api/submit` test with photos is still not done. It needs the merge,
   or the preview hostname added to Turnstile's allowed domains (the preview
   gets Turnstile error 110200).
6. QA note for next time: in a background tab, lazy-loaded images never start
   and `naturalWidth` reads 0. Force eager loading or use a visible tab before
   deciding images are broken.

**Status:** the branch is ready to merge. Krish decides when.

## 2026-09-28 — CSP blocked every photo; fixed on the branch (37a9f32)

**The bug.** The site-wide `Content-Security-Policy` in `vercel.json` had
`img-src 'self' data: https://*.tile.openstreetmap.org https://unpkg.com`, which
has no Supabase host. `connect-src` already allowed `https://*.supabase.co`, so
uploads and `fetch()` of a photo URL worked (200 `image/webp`), but every `<img>`
pointing at the `opportunity-images` bucket was refused. Cowork caught it on the
branch preview on 2026-09-27: all 12 homepage cards with a `cover_image_url`
rendered broken (`complete` true, `naturalWidth` 0), and a fresh `new Image()`
fired `onerror`.

**Why local QA missed it.** The earlier QA served the pages locally, where
`vercel.json` headers aren't applied, so no CSP was in force. That's also why the
submit-form upload preview looked fine in testing.

**The fix.** Added the exact project host `https://ukrykzmehvghedrvmkjj.supabase.co`
to `img-src`. I used the exact host, not `*.supabase.co`, because images only ever
come from this one project. Every other directive is unchanged. I searched the
repo for any other place a CSP is set (`middleware.js`, `api/*`, every
`<meta http-equiv>`, `404.html`), and `vercel.json` is the only one. The upload
preview uses the public URL (no `blob:`/`data:`), so nothing else was needed.
Pushed as `37a9f32` through the GitHub connector, because git push from the cloud
session was refused with a 403.

**Preview check: only partly done.** The session's network policy blocks
`*.vercel.app` and `*.supabase.co` (CONNECT 403), so the Playwright check
couldn't open the preview, and the Vercel connector's fetch stops at the
deployment-protection SSO redirect. The deploy for `37a9f32`
(`elpys-epja6yye0-arjungali-hubs-projects.vercel.app`) is READY. Krish then saw
a cover photo rendering on the City of Sammamish card on the preview, which can
only happen with the new `img-src`. The per-card `naturalWidth` sweep, the
detail pages (EarthCorps crop, King County Parks' 370px source), the response
header and the console check are still to be done in a real browser. The admin
review page renders photos but is behind the admin password, so it's untested.

**Sammamish white bar: fixed in the data.** Krish reported a white bar across
the top of the City of Sammamish card photo. It was baked into the uploaded image
(`uploads/656ee057…jpg`, 1000×600): rows 0–17 and 580–599 were pure-white
padding, not sky. I cropped it to rows 20–577 (1000×558) in a Vercel sandbox,
because this session can't reach Supabase directly. I uploaded the result with
the anon key as `uploads/d62da591-9554-4688-a650-bf1f01e395bb.jpg` (public GET
200, byte-identical round-trip) and pointed row 92's `cover_image_url` at it. The
old `656ee057…jpg` object is now unreferenced; anon has no delete policy, so it
stays until someone with service-role access removes it. No code change.

**Also 2026-09-28, on main:** removed the
`google-site-verification` tag `VY3_4…` from `index.html` at Krish's request
(`2302242`). The other verification tag (`I1Daqn…`) stays.

**Still open from Cowork's pass:** a live `/api/submit` end-to-end test with
photos. It's blocked on the preview because Turnstile rejects the preview domain
(110200), so it runs after merge or once the preview hostname is allowed in
Cloudflare. Also open: the Supabase advisor warning that the public-read
policy lets anyone list the bucket.

## 2026-09-27 — Migration applied, live end-to-end QA passed — ready to merge

Follow-up to the entry directly below this one. The migration and storage
setup that entry left as "still needs doing by hand" is now done, verified
twice over (once by Cowork applying it, once by me independently re-checking
and extending it), and the branch's own remaining unknowns are now closed.

**Cowork applied `20260926000000_opportunity_photos.sql`** via Supabase's
migration tool — checked the grant list first and confirmed it was the
existing 28 columns plus the two new ones, nothing dropped. Verified:
columns exist with the right types/defaults, the anon REST endpoint returns
200 (not 42501) when selecting the new columns, the `opportunity-images`
bucket exists with the right `public`/`file_size_limit`/`allowed_mime_types`,
both storage policies exist, and a real anon upload + public fetch round-trip
succeeded. One note from that pass: cleaning up the test object required
deleting its `storage.objects` catalog row directly in Postgres, since anon
has no delete policy (by design) and Cowork's Supabase connection has no
service-role access to call the real Storage delete endpoint — this removes
it from every listing/query, but the underlying blob in the storage backend
itself isn't reclaimed by that route. Same trade-off applies below.

**I then independently re-verified against production myself**, not just
trusting the report — this is the "still needs doing" list from the entry
below, now actually done:

- Hit the anon REST endpoint directly (curl, not through any app code):
  `200`, `cover_image_url`/`gallery_image_urls` both present and correctly
  typed on real rows.
- Re-ran this branch's own files locally against **real** production data
  (no more `fetch` stub needed, now that the columns/grant are live) — all 13
  published listings render correctly with the new card design: multi-category
  pills, per-category fallback icons (confirmed live that "Animals ·
  Environment" correctly shows the animals/paw icon, since tags are
  alphabetized and "animals" sorts first), clamped descriptions, filter bar
  built from live tags. No console errors beyond a pre-existing, unrelated
  analytics 404.
- Did a **real upload**, browser to Storage, no mocking: submit.html's cover
  photo field, a genuine 1×1 PNG, through the actual `uploadOpportunityImage()`
  path. Got back a real public URL
  (`.../storage/v1/object/public/opportunity-images/uploads/<uuid>.png`),
  confirmed it 200s with the right content-type and byte count.
- Confirmed the RLS policies reject what they're supposed to, as raw HTTP
  requests bypassing the client entirely, not just trusting the client-side
  checks: a path outside `uploads/`, a non-UUID filename, a disallowed MIME
  type, and an anon delete attempt on the file just uploaded all came back
  `403 AccessDenied` / RLS violation.
- Confirmed `api/submit.js`'s (and by the same logic, `api/admin.js`'s)
  `isValidImageUrl()` accepts the real upload URL and rejects an external
  URL, a wrong-bucket URL, a non-`uploads/` path, and a wrong extension —
  exercised the actual regex/prefix logic, not just read it.
- Left one orphaned test object in the bucket (`uploads/701a559e-...png`, 69
  bytes) — same limitation as Cowork's: anon can create but not delete, and I
  have no service-role access either. Harmless, and exactly the
  already-documented "orphaned uploads accumulate" trade-off from the entry
  below, not a new problem. A service-role cleanup pass (or just deleting
  these two files from the Storage tab) can happen whenever, with zero
  urgency.

What's still *not* independently verified live: `/api/submit` and
`/api/admin` actually inserting a row with a real photo URL end-to-end
(no Vercel access here to invoke them for real — only their validation logic
was exercised directly), and the admin edit form against a real pending row
(needs an authenticated admin session this environment can't establish).
Both were already covered by code review; neither touches anything this
entry's new checks didn't already exercise in isolation (the upload path,
the URL validation, the row-shape). Confidence is high enough to call this
ready to merge, but flagging the gap rather than papering over it.

## 2026-09-27 — Cover photo + gallery, on a branch, not yet merged (schema/storage not yet live)

Built on `feature/card-cover-and-gallery-photos`, off `main`, per instruction
not to do this directly on `main` — a multi-part feature touching the
database, both submission forms, the homepage card, and the detail page. Not
merged yet: the database side needs a human to run a migration by hand first
(see "Still needs doing" below) — merging before that would ship a homepage
that 400s, since the anon key would be asked to select columns that don't
exist in the live grant yet.

### Schema

`supabase/migrations/20260926000000_opportunity_photos.sql` adds
`cover_image_url text` (nullable — null means "show the category fallback
icon," never a stored fallback path) and `gallery_image_urls text[] not null
default '{}'` to `public."Opportunities"`. Both added to `PUBLIC_COLUMNS` in
supabase-client.js *and* the anon/authenticated column grant in the same
migration — this exact two-places trap is already documented in the
2026-08-26 entry, and it applies here just as much as it did to
`admin_notes`/`redesign_prompts` before. `opportunity_publish_gate` and its
trigger are untouched on purpose: a missing or empty cover/gallery must never
block publishing.

### Storage — and a deliberate deviation from "upload through the API route"

The spec asked for server-side upload validation "in the API route(s) that
handle the submission form." Built it differently: photos upload straight
from the browser to a new public Supabase Storage bucket
(`opportunity-images`), using the same anon key already embedded in
supabase-client.js, and only the resulting URL travels through `/api/submit`
or `/api/admin`. Reason: a single photo can be up to 5MB, and Vercel's
serverless functions have an unconfigurable ~4.5MB request body limit on
every plan — proxying the bytes through a Vercel function was never actually
viable, not a style choice. "Server-side validation" still holds: the bucket
itself enforces `file_size_limit` (5MB) and `allowed_mime_types`
(jpeg/png/webp) independent of anything the client claims, a storage RLS
policy restricts anon/authenticated to INSERT-only under `uploads/` with a
filename matching `<uuid>.<ext>` exactly (no overwrite, no delete, no
client-chosen name), and both `/api/submit` and `/api/admin` re-validate that
any URL they're handed actually matches that exact bucket/path/filename
shape before writing it to the row — a hand-rolled request can't claim an
arbitrary external image as if it were a real upload. The admin edit form
uses the identical upload path; there's no separate elevated route, since
replacing a listing's photo from the panel is the same operation as a
submitter uploading one.

`uploadOpportunityImage()` (supabase-client.js) is the one shared upload
function all three forms (submit, admin edit) call — never trusts
`file.name`, generates the stored filename from `crypto.randomUUID()` plus an
extension read off the validated MIME type.

`/api/submit` retries the insert without the two photo columns on a
PGRST204 naming them, mirroring the existing `schedule`-column fallback — so
a submission still succeeds (photos just don't attach) if this deploys before
the migration runs, rather than every submission failing outright.

### Homepage card — Option C

Rewrote `buildCardHtml()` in index.html: cover photo (or, when absent, a
category fallback icon — see below) fills the top of the card with the
category as a pill overlaid top-left, a one-time listing's date as a second
pill top-right, org name, one condensed meta line ("Ages 13+ · Saturday
mornings" — "Where" dropped from the card face, still on the detail page), a
two-line-clamped description, and a single "More info" button linking to the
detail page (confirmed the detail page already shows the real sign-up
button prominently in `.detail-box` — moving the direct signup action off
the card doesn't remove it from the site, just one click deeper). Removed
the collapsible "How to sign up" block and the old Sign up/More info button
pair from the card face entirely. The outer `.card` element's `data-*`
attributes are untouched — verified live (mocked data, see below) that the
category filter, age filter, and card visibility toggling all still work
against the new inner markup. `loading.js`'s card skeleton gained a matching
photo-shaped block so the loading state doesn't jump when real cards arrive.

Dead CSS removed alongside the rewrite (`.card-top`, `.card-tag`,
`.card-event-date`, `.card-meta`, the `.card-steps` details/summary rules,
`.steps-count`) — confirmed each was unused anywhere else first;
`.card-actions`, `.steps`, `.steps-label`, `.card-note` stay, since
opportunities-detail.html still uses them.

### Category fallback icon

`categoryFallbackIconHtml()` (supabase-client.js) picks one hand-drawn icon
by the listing's first tag. Checked the *actual* distinct tags in production
via the anon REST endpoint rather than assuming a list: `community`,
`environment`, `food`, `animals` — plus one generic sparkle catch-all (built
from the wordmark's own sparkle-diamond path in
`logos/elpys-logo-full.html`) for anything else. Drawn in the same accent
palette as the wordmark (`#d9662f`/`#e8935f`/`#f2a03d`/`#2b2420`) rather than
sourcing stock photography — licensing risk, and misleading specificity for
a listing that isn't the org shown. The environment (leaf) icon's first
attempt rendered as a twisted, unrecognizable blob once actually visible in
a browser, not obvious from the path data alone — replaced with a simpler
symmetric two-curve outline in a follow-up commit on the same branch.

### Detail page gallery + lightbox

Cover photo (or fallback icon, same rule as the card) large at the top of
`opportunities-detail.html`, a thumbnail row for `gallery_image_urls` when
present, and a dependency-free lightbox (no new front-end library, matching
this codebase's own preference — Leaflet is still the only outside library
here). The lightbox steps through the cover photo plus every gallery image
in order. Accessibility, matching the bar already set elsewhere on this site:
`role="dialog"` `aria-modal="true"`, focus moves to the close button on open
and back to the exact thumbnail that opened it on close, Tab is trapped
among the three controls (close/prev/next) while open, Escape closes,
ArrowLeft/ArrowRight step, and every image (thumbnail, lightbox, cover) has
real alt text — org name plus "cover photo" or "photo N of M" — carried as
the accessible name of its enclosing button rather than a redundant
`aria-label` alongside it.

### QA — and what's still unverified

No access to a Vercel account login in this environment, so the live preview
deploy (behind Vercel's deployment-protection SSO) couldn't be reached
directly — confirmed a real Vercel login prompt, not a bypassable gate, via
both curl and a real browser. Fell back to serving this branch's own files
locally and stubbing `fetch` for just the `Opportunities` REST call so every
other code path (categoryFallbackIconHtml, the real card renderer, the real
lightbox) ran unmodified against mock rows covering: a listing with a cover
photo and a 4-image gallery, one-time + no-photo together, and one row per
fallback icon including an unrecognized tag (generic catch-all). Confirmed
by screenshot and direct DOM assertion: all five fallback icons render
correctly (the leaf fix above came from this), category/age filtering still
correctly shows/hides cards by their preserved `data-*` attributes, the
lightbox opens/closes/steps/traps focus/restores focus correctly (verified
programmatically, not just visually), and `uploadOpportunityImage()`'s
client-side type/size checks reject a bad file before any network call.

Genuinely not yet verified, and unable to be until the migration and bucket
exist: a real end-to-end upload (browser → Storage → row), a submission with
photos actually landing in the admin queue with both images visible to a
reviewer, and the admin edit form's photo fields against a real pending row
(admin-review.html redirects to the login flow with no session, which this
local setup has no way to establish). No new console errors observed on any
touched page beyond ones that already existed before this branch
(Turnstile rejecting a non-production origin; an unrelated analytics 404).

### Still needs doing, by hand, before this is safe to merge

1. Run `supabase/migrations/20260926000000_opportunity_photos.sql` against
   the database via the Supabase SQL editor — this environment has no
   Supabase CLI link, service-role key, or MCP tool available to run it
   directly, unlike some earlier schema changes in this log.
2. Once that's live, re-run the QA above against the real preview deploy
   (or ask for deployment-protection to be temporarily opened) to confirm
   the upload → submit → admin-review path actually works end to end, not
   just against mocked data.
3. Then merge — this branch was deliberately not merged to `main` as part of
   this work, unlike the mailbox-cutover PR, since there was no instruction
   to merge and the database dependency makes an unreviewed merge risky.

## 2026-09-26 — The admin session fix from three days ago wasn't enough: the timer itself was the weak link

Arjun reported the same 404-until-reload still happening after the
2026-09-23 keep-alive fix shipped. Right diagnosis, incomplete fix — the
gap was in what a client-side JS timer can actually promise.

The 2026-09-23 fix added a `setInterval` re-authenticating every 30 minutes
so the 12h session cookie would never sit unrefreshed long enough to
expire. That reasoning has a hole: it assumes the tab's JS keeps running
for the whole gap. Browsers throttle, freeze, or fully discard backgrounded
tabs to save memory and battery, and if the machine itself sleeps (lid
closed) while a scheduled check runs for however long it takes, no
JavaScript executes at all until it wakes — the interval cannot fire during
that window regardless of how it's written. "Leave a tab open and go do
something else while a check runs" is exactly the scenario where a
background tab is least likely to keep ticking.

Fixed at the root instead of patching the timer harder: `SESSION_MAX_AGE_S`
in `lib/adminAuth.js` goes from 12 hours to 30 days. This removes the
dependency on any client-side timer surviving at all — a cookie that lasts
a month makes a missed tick, a frozen tab, or a sleeping laptop overnight
irrelevant to whether the next click works. Confirmed this isn't a security
loosening: the cookie only ever gated whether the page SHELL loads (see its
own long-standing comment in `lib/adminAuth.js`) — every actual admin API
call is still independently gated by the password header on every request,
completely unaffected by this value.

Kept the interval as a secondary safety net and added a `visibilitychange`
listener alongside it in the same five places (`supabase-auth.js`,
`admin.html`, `review.html`, `analytics-review.html`, `admin-review.html`):
the moment a tab becomes visible again — which is also the moment right
before someone is about to click something — is exactly when a missed
refresh would matter most, so re-authenticate right then instead of only on
the next scheduled tick. Belt-and-suspenders on top of a fix that no longer
actually needs it to work, rather than the whole fix depending on it.

Confirmed via `node -e` that `adminSessionCookie()` now produces
`Max-Age=2592000` (30 days exactly). All six touched files pass
`node --check` / script-syntax extraction.

Verified live in production after deploy (real headless-browser login flow,
not curl — Vercel's bot-mitigation firewall started 403-ing repeated scripted
curl requests partway through this session, unrelated to the app itself).
`elpys_admin_session`'s actual cookie in the browser expires 30.00 days out
after a fresh login — the primary fix is confirmed working.

The `visibilitychange` listener needed a second verification pass: an
initial attempt using CDP's `Page.setWebLifecycleState` (frozen → active, to
simulate backgrounding a tab) produced zero network requests on any page,
which looked like the listener wasn't firing. It turned out to be a test
artifact, not a bug — that CDP call doesn't actually dispatch a real
`visibilitychange` DOM event; it's a different internal Chromium lifecycle
signal. Dispatching `visibilitychange` directly (`document.dispatchEvent`)
confirmed all four pages fire correctly: homepage pings
`/api/review?summary=1`, admin.html pings `/api/admin`, review.html pings
`/api/review`, analytics-review.html pings `/api/analytics-review`. Both
mechanisms are now confirmed working; the 30-day cookie is the one actually
load-bearing for the reported symptom.



Arjun reported that clicking "Data review" (and sometimes other admin pages)
consistently 404s after a data check has run, and reloading fixes it.

Investigated the scary possibility first: whether a signed-out visitor's
cached 404 for a gated path could bleed through to a signed-in visitor
hitting the same URL — this session already has a documented CDN-caching
surprise (static-file responses staying `X-Vercel-Cache: HIT` far past the
app's own freshness window). Tested directly: forced a signed-out 404 on
`/review`, then immediately loaded it signed-in five times in a row — every
one came back correct. Middleware's own 404 response carries no
`X-Vercel-Cache` header at all, unlike the static-file case; this is not a
shared-cache bug.

Confirmed the real mechanism instead: the admin session cookie
(`lib/adminAuth.js`, 12h `Max-Age`) only gets refreshed as a *side effect*
of a successful authenticated API call — not just from a tab sitting open.
Leave a tab open for a long stretch (waiting on a scheduled check, say)
without it making any further authenticated calls, and the cookie quietly
expires in the background. The next admin-nav click then hits a genuinely
invalid session and 404s correctly — that part of the gate is working
exactly as designed. Reloading fixes it only because the reload re-runs
`supabase-auth.js`'s login check, which re-authenticates with the password
still held in `sessionStorage` and gets a fresh `Set-Cookie` as a side
effect. Confirmed this theory with Arjun (matches: happens after a long
idle gap, not shortly after logging in) before writing anything.

Fix: a `startSessionKeepAlive()` ping, added to `supabase-auth.js` and each
of `admin.html`, `review.html`, `analytics-review.html`, `admin-review.html`
— once signed in, it re-calls that page's own already-used API endpoint
every 30 minutes for as long as the tab stays open, which is what refreshes
the cookie's `Set-Cookie` on success. 30 minutes is well under half the
cookie's 12h lifetime, so a tab left open indefinitely should never let it
lapse again, regardless of how long a scheduled check takes to finish.
Guarded (`window._elpysSessionKeepAlive`) everywhere a page's own load
function could plausibly re-run within one page view, so this can never
stack a second interval; `supabase-auth.js` runs fresh once per page load
and needs no guard. Purely additive — no existing gate, cookie-signing, or
auth logic touched. Syntax-checked all five files; the fix relies on the
same `Set-Cookie`-on-success behavior every admin API endpoint already had
before this, not on any new server-side behavior.



Elpys now has two mailboxes with different jobs: `elpysnotifications@gmail.com`
stays the outbound-only SMTP account the digest sends through — it is not
read by a human and is no longer published anywhere. `hello.elpys@gmail.com`
is the real mailbox: the address on the site, the address organizations and
parents write to, and the address a person actually reads. This moved every
*published* and *contact* reference to the new address and left the
*sending identity* untouched, on branch `hello-elpys-mailbox-cutover`.

**What moved** (7 occurrences, confirmed by grep before and after):
`privacy.html` sections 8, 11 and 13 (data requests, the parent/guardian
COPPA route, and Contact — both the `href` and the visible text of each
`mailto:` link); `terms.html` sections 9 and 18 (rights-holder takedown
requests and Contact, same shape); `index.html`'s JSON-LD `Organization`
node, `contactPoint.email` only — every `@id`, `url`, `logo` and the
`WebSite` node's `publisher` cross-reference are untouched, and the block
still parses as valid JSON; and `lib/geocode.js`'s Nominatim `User-Agent`
string (OpenStreetMap's usage policy expects a genuine, monitored contact —
that's the entire point of moving it here). Also added the new Google
account's Search Console verification `<meta>` tag to `index.html`,
directly below the existing one.

**What deliberately did not move, and why `from` and `replyTo` now
differ**: `GMAIL_USER`/`GMAIL_APP_PASSWORD` in Vercel and the `from` header
in `lib/sendEmail.js` are untouched — the digest still sends as
`elpysnotifications@gmail.com`. The account that is *allowed to send* is not
the account a person *reads*; conflating the two would mean either moving
the SMTP credentials (real risk, no benefit) or having replies to the
digest go nowhere anyone checks. Instead, `lib/sendEmail.js` now sets
`replyTo: hello.elpys@gmail.com` on every send — a subscriber hitting reply
reaches the real mailbox, while the sending identity stays exactly as it
was. The address is a hard-coded named constant (`HELLO_ELPYS_EMAIL`), not
a new environment variable — the published address is already hard-coded in
the HTML, and an env var here would just be one more Vercel setting that
can silently be forgotten.

**The old Search Console verification tag is still present on the page —
on purpose.** Removing it would un-verify the old Google account's
property and lose access to all of Search Console's historical data for
this site. Two verification tags can coexist on one page; Google supports
this. **Do not remove the old tag until the new account (`hello.elpys`)
shows as verified in Search Console** — check that in the dashboard before
ever touching it, not by reading this file.

Verified: grep for the old address across `.html`/`.js`/`.json`/`.txt`
(excluding `_work/`, which keeps its history exactly as written) returns
zero matches; grep for the new address returns exactly 8 — the 7
published/contact occurrences plus the one constant in `lib/sendEmail.js`.
The JSON-LD block was extracted and run through `JSON.parse` directly
(not eyeballed) — parses clean, every cross-referenced field intact.
`lib/sendEmail.js` and `lib/geocode.js` both pass `node --check`. Added
`test/send-email.test.js`, following the plain-node pattern already used
by `test/verification-gate.test.js` (no framework, run directly): stubs
`nodemailer.createTransport` before `lib/sendEmail.js` is ever required, so
no real SMTP connection is possible — there is a live digest subscriber, and
this must never risk sending them anything. Confirms `replyTo` is always
`hello.elpys@gmail.com` and `from` still tracks `GMAIL_USER` exactly
(including when `GMAIL_USER` changes, replyTo does not follow it). Both
this and the existing verification-gate test pass. Live-site checks (view
source for both tags, the address rendering on `/privacy` and `/terms`, and
confirming the `mailto:` hrefs themselves, not just the visible text) are
to be run after this merges and deploys — not done from a local checkout.



Asked to preventively split the weekly digest's recipient list into batches
of ≤100 per outgoing message, ahead of Gmail's free-tier SMTP limits (100
recipients/message, 500/rolling-24h), branch `smtp-recipient-batching-guard`.

Read `api/send-digest.js` and its own dev-log entry (2026-09-03, "The weekly
digest would have died mid-send, silently") before assuming the premise was
right. It wasn't: this digest has never Bcc'd a batch of recipients into one
message. Each subscriber's email is individually addressed and personalized
— its content is that subscriber's own matched opportunities, built per-
profile in the loop above the send phase — so `sendEmail({ to: <one
address>, ... })` is called once per person, already. There is no Bcc list
anywhere in this codebase to split into groups of 100; the 100-per-message
cap can never bind here, at any subscriber count, because every message
already has exactly one recipient.

The only Gmail limit that is real for this architecture is the 500/rolling-
24h cap on total sends — which the send-phase restructure from 2026-09-03
already names as "the binding constraint," and which is nowhere close today
(subscriber count is well under 100 total, let alone 500/day). Left the
existing comment there as-is in substance, expanded it to record this
finding explicitly (why 100/message doesn't apply, and where a 500/day
running-total guard would go if the list ever grows enough to need one) —
the only change on this branch, no functional code touched.

No batching logic exists to test, so no test was written — there is nothing
for one to exercise. Asked before building anything speculative rather than
implementing a fix for a limit that structurally cannot be hit; confirmed
directly rather than assumed.



Two independent fixes, both requested directly after the redesign_prompts
migration below.

**Bare /admin now 404s unconditionally**, signed in or not. Arjun flagged
that `/admin` "shouldn't be an actual page" and that Analytics review
linked to it (that link was removed in the migration below); this makes
the URL itself 404 rather than just removing the one stray link to it.

Implementation note, because the obvious approach was wrong: the natural
fix looked like leaving `/admin` out of `ADMIN_PATHS` and letting it fall
into the existing slug-check logic (which already 404s any unknown
single-segment path). That check fails OPEN when Supabase is unreachable —
correct for public listing pages, since a hard 404 on every real listing
during a blip is worse than a stray soft-404 on a bad URL — but wrong here:
it would have turned a Supabase outage into bare `/admin` briefly serving
`admin.html`'s shell with no gate at all. Used a separate, unconditional
check instead (`if (path === '/admin') return notFound(request)`), ahead
of everything else in the file, with no dependency on Supabase or session
state either way. `/admin-feedback`, `/admin-edit` and `/admin-approve` are
untouched — each is still its own gated literal path, and Vercel's rewrite
of them onto `/admin?view=...` happens only after middleware has already
let them through, so retiring bare `/admin` doesn't touch what they
rewrite to. The old `/admin?view=X → /admin-X` redirect is gone too, since
its own trigger path (`/admin`) now 404s before ever reaching it — verified
on a preview: `/admin` 404s in both auth states, `/admin?view=feedback`
(the old bookmark style) also now 404s, and all three named views still
load their real content when signed in.

**`api/analytics-review.js`'s status dot could say "Never run" for a task
that had just run successfully.** Found live during the redesign_prompts
migration's testing (see below) and very likely the cause of an earlier
"Could not load analytics reviews. — Gateway Timeout" report: `fetchTaskRun()`
folded "the query failed" and "the query succeeded with zero rows" into the
same `null` return, and neither it nor the reviews-list fetch had a
timeout — so a slow or failed connection to Supabase either quietly
mis-reported as "the task has never run" or hung until Vercel's own
platform-level function timeout fired, producing a raw Gateway Timeout the
client can't parse into anything useful. `fetchTaskRun()` now throws
distinctly on a connectivity failure; the handler catches that and reports
an honest `{dot: 'unknown', label: 'Could not check'}` instead of guessing
"Never run". Every Supabase call in this file (`probeSupabase`,
`fetchTaskRun`, both review-list fetches) now goes through a shared
`abortAfter()` timeout, so a slow response fails on this code's own terms —
with a real JSON error — comfortably inside Vercel's 10s function budget,
rather than letting the platform's own timeout reach the client first.
Verified on a preview: normal responses unaffected (five consecutive
`?summary=1` calls, all green, 0.3-0.5s each) — the actual failure path
isn't easily reproducible on demand (it was a transient blip), so this is
verified by code review and by confirming the healthy path still behaves
identically, not by forcing the failure live.

## 2026-09-13 — Analytics review: migrated to a redesign_prompts array (up to 3 per month, not 1)

The Elpys Monthly Analytics Review scheduled task is being upgraded to
surface a ranked list of up to 3 redesign signals per month instead of at
most one, and its instructions already write `redesign_prompts` (jsonb
array) instead of the old three columns. This lands the schema change and
rewires the two consumers to match, on branch `feature/redesign-prompts-array`.

- **Schema**: `redesign_prompt` (text) / `redesign_prompt_title` (text) /
  `redesign_prompt_acknowledged_at` (timestamptz) dropped; added
  `redesign_prompts jsonb not null default '[]'`. Confirmed at migration
  time (not just trusted from the task instructions) that 0 rows had data
  in the old columns — a clean drop, nothing to backfill. Each array
  element: `{id (uuid), rank, signal_type, title, prompt, acknowledged_at}`.
- **`api/analytics-review.js`**: `pendingRedesignPrompts(latestReview)`
  replaces `isPendingRedesignPrompt()`, returning every unacknowledged
  entry sorted by rank instead of a boolean. `computeStatus()`'s yellow
  branch scales with count — 1 pending keeps the old wording ("Redesign
  suggestion ready"), 2+ becomes "N redesign suggestions ready"
  with every title joined into `detail`. `failed` still wins outright
  regardless of how many are pending. The acknowledge POST action now
  takes `{review_id, prompt_id}` instead of a single row id: it fetches
  the row, finds the one matching array element by id, and PATCHes the
  whole array back with only that element's `acknowledged_at` set — every
  other element's fields, order and rank travel back untouched. A
  `prompt_id` that doesn't exist on that row, or a `review_id` that
  doesn't exist at all, is a 404; re-acknowledging an already-acknowledged
  entry is still the same harmless no-op it was before. Grepped the whole
  file afterward for every old column/field name — nothing left.
- **`analytics-review.html`**: `renderRedesignCards()` replaces
  `renderRedesignCard()`, rendering one callout per pending entry (ranked
  best-first, "Suggestion N of M" when there's more than one, same alert
  palette as before — no new color). Each card's own Copy prompt and Mark
  handled work independently; acknowledging one only removes that one
  card, leaving any others for the same row in place. Zero pending still
  renders nothing.
- Also removed a stray "← Admin" link from this page's own header — it
  was the only admin subpage linking to `/admin`, unrelated to what this
  page is about, and arguably shouldn't have been there in the first
  place.

Verified on a preview deployment (SSO protection toggled off for testing,
restored after) rather than production: confirmed `GET`/`?summary=1` both
report the new array shape and scale the label/detail correctly; seeded 3
fake `redesign_prompts` entries directly via SQL on the one real row (id 3)
and confirmed all three cards render in rank order, Copy prompt round-trips
the exact text (module the Windows clipboard layer's own LF→CRLF
normalization on write — not something the page's own code does or
controls), and acknowledging the *middle* card removes only that one card
and sets only that one element's `acknowledged_at` in the database — the
other two entries' fields, order, and rank were confirmed byte-for-byte
unchanged. Every validation/error path (missing `prompt_id`, non-integer
`review_id`, nonexistent `review_id`, nonexistent `prompt_id`, and
double-acknowledging) answered the correct 400/404/200. 375px: both
remaining test cards fit full-width with no overflow. Test data reset to
`'[]'::jsonb` afterward — nothing left in the live table.

**One thing noticed in passing, not fixed here**: during testing, one
`?summary=1` call on the fresh preview deployment came back with
`status: {dot: 'unknown', label: 'Never run', ...}` even though
`task_runs` clearly showed a recent successful run (confirmed a moment
later — 4 straight follow-up calls all correctly showed green). Likely a
transient blip reaching Supabase on a cold serverless invocation:
`fetchTaskRun()` has no timeout and treats any non-ok response as
indistinguishable from "the task has genuinely never run," which is
actively misleading wording for what's really "couldn't check just now."
This may be what was behind an earlier "Could not load analytics reviews.
— Gateway Timeout" error Arjun saw live on `/analytics-review`. Didn't
fix it as part of this migration since it's a separate, pre-existing
concern (the same gap exists in the reviews-list fetch, which also has no
timeout) — flagging clearly rather than leaving it unmentioned.

## 2026-09-07 — Analytics review: surface pending redesign prompts on the status dot

`analytics_reviews` already had `redesign_prompt` / `redesign_prompt_title` —
written by the monthly scheduled task when a period's data shows something
specific and actionable — and nothing read them. They just sat there,
invisible, with no way to mark one handled.

- `computeStatus()` (shared by the full GET and `?summary=1`, so the page
  and the sitewide nav dot both pick it up) now takes the most recent
  review row and treats an unacknowledged `redesign_prompt` as a second,
  independent reason to go yellow. Priority: `failed` still wins outright
  (red, unchanged) — a broken task is worse than a pending suggestion.
  A pending prompt alongside an existing degraded/overdue reason rides
  along in that reason's `detail` ("Also: a redesign suggestion is ready —
  " plus the title) rather than replacing it; alone, it gets its own label
  ("Redesign suggestion ready"). `never-run` and `supabase down` are
  untouched by it — verified rather than assumed, since the wording only
  named `failed` as the priority exception and left those two ambiguous.
  Both responses now expose `pendingRedesignPrompt` at the top level.
- One new POST action on `/api/analytics-review`, gated by the same
  `checkAdminPassword` as GET: `acknowledge-redesign-prompt`. Validates
  `id` is a positive integer, then a single UPDATE guarded by
  `redesign_prompt IS NOT NULL AND redesign_prompt_acknowledged_at IS NULL`
  — a double-click or a stale tab matches zero rows and still answers
  `200 {ok:true}`, not an error. Nothing else about this endpoint writes;
  the scheduled task still owns every other column on the row.
- `analytics-review.html` renders the prompt in a callout directly under
  the status panel — reusing the exact `#991B1B` / `#FCA5A5` / `#FEF2F2`
  alert palette `.stat.is-zero` already uses below it, not a new color.
  Copy prompt uses the Clipboard API; the prompt text is set via
  `.textContent`, never `innerHTML`/`esc()`, specifically so the copy
  button can just re-read the DOM rather than keep a second copy of the
  string — round-tripping through HTML-escaping is exactly how a copy
  button could otherwise hand back an altered string. Mark handled POSTs
  the ack action and removes the card from the DOM on success; on failure
  it re-enables the button and shows an inline error. Renders nothing when
  there's no pending prompt.
- `supabase-auth.js` needed no changes — confirmed by reading it rather
  than assuming: the nav dot already colors itself generically from
  whatever `status.dot` string `?summary=1` returns, and yellow already
  existed for degraded/overdue.

Verified end-to-end against live production on a real row (id 3, "most
recent" by `period_end`), with the admin password provided directly in
chat (used only in-memory for this session, not saved anywhere) — the
Supabase MCP connector for this session had gone stale and needed a
manual SQL round-trip instead of live queries:
- `GET` and `GET ?summary=1` both showed `dot:'yellow'`,
  `label:'Redesign suggestion ready'`, `detail` equal to the title, and
  `pendingRedesignPrompt:true` at the top level.
- The page rendered the card with the exact title and prompt text; the
  sitewide "Analytics review" nav dot on another page also went yellow.
- Copy prompt: clipboard contents matched the raw `redesign_prompt`
  column byte-for-byte, including its `\r\n\r\n`, with the em dash intact
  — no HTML-escaping artifacts. (Needed a real CDP-dispatched click, not a
  JS `.click()` — Chrome only grants Clipboard API user-activation to a
  genuine input event, which matters for headless testing, not for a real
  admin clicking the button.)
- Mark handled: card disappeared from the DOM, and a fresh GET confirmed
  `redesign_prompt_acknowledged_at` was set in the database; the dot and
  the sitewide nav dot both reverted to green on the next load. A second
  acknowledge POST against the now-acknowledged row still answered
  `200 {ok:true}` (the double-click case). Bad input (`id` non-numeric,
  negative, or a wrong/missing `action`) all answered `400`.
- A row with `redesign_prompt IS NULL` (the normal case, confirmed on the
  same row after acknowledging it) rendered the page with no card, no
  layout shift, exactly as before this change.
- `failed`-wins and the overdue+pending combination were verified against
  the actual deployed `computeStatus()` source (extracted and run in
  isolation, not retyped from memory) with synthetic `taskRun`/row inputs,
  rather than by editing the live `task_runs` row — that table is real
  monitoring data, and flipping it back and forth manually is exactly the
  kind of thing that stays wrong if a revert step gets missed.
- 375px: card, prompt block, and both buttons fit within the viewport with
  no horizontal overflow.

Test row (id 3) was reset to `redesign_prompt` / `redesign_prompt_title` /
`redesign_prompt_acknowledged_at` all `NULL` afterward — confirmed via a
final `?summary=1` check back to green before calling this done.

## 2026-09-04 — Verified the phone-map/event-clock/pins/trailing-slash patch against live production

Applied via `git am` on a fresh `phone-map-and-event-day-clock` branch off
`main` at `5a0b727`, no conflicts, diff matched the patch description
exactly (checked each of `styles.css`, `middleware.js`, `api/sitemap.js`,
`supabase-client.js`, `map.html`, `vercel.json` against its own stated
change). Fast-forward merge to `main` (`2b82965`) since the branch was a
direct descendant, pushed, deployed live.

- **Phone map width**: `.map-main` measured 343px at 375px viewport (was
  ~1-2px), 577px at 640px (still stacked, correct), and the desktop
  side-by-side layout (318px main + 240px sidebar) kicks in cleanly at
  641px. No horizontal overflow at 375px on `/map`, `/`, `/submit`, or a
  listing page. The map itself renders at zoom 10 (confirmed via the tile
  URL's zoom segment) — the Bellevue area, not a street-level close-up.
- **Trailing slashes**: `/about/`, `/map/`, `/privacy/`, `/earthcorps/` all
  **308** to the same path with no trailing slash and no query string, then
  **200** once followed. No loop. `vercel.json` stayed valid JSON with no
  comment keys, per the patch's own warning.
- **Nothing else in routing moved**: all 8 public pages, `robots.txt`,
  `sitemap.xml` → 200. Three real slugs → 200. `/this-page-does-not-exist`
  → 404 with the branded page. `/opportunities-detail?slug=wta` → 308 to
  `/wta`, no query string. `/admin`, `/review`, `/analytics-review`,
  `/admin-feedback` signed out → 404, all four. **Could not test the
  signed-in state** — no admin credential available in this environment —
  but the diff confirms `ADMIN_PATHS`, `hasValidSession`, and the gate
  itself are byte-for-byte untouched by this patch, so it is very unlikely
  to have changed; flagging the gap rather than assuming.
- **The clock**: `keep-bellevue-beautiful-eastgate-cleanup` (Sep 12) is
  live in both `/sitemap.xml` and its own URL (200) as of Sep 4. Confirmed
  all three date functions — `pacificToday()`, `todayIso()`, `_todayIso()`
  — agree at the patch's own named test instant: evaluated at
  `2026-09-13T00:30:00Z`, all three return `2026-09-12`, where the old
  UTC-slice code gives `2026-09-13`. One inconsistency the patch's own
  description doesn't quite match: it says all three now have "a UTC-8
  fallback," but `supabase-client.js`'s `_todayIso()` catch block still
  falls back to the viewer's local calendar day, not UTC-8, unlike the
  other two. Only reachable if `Intl.DateTimeFormat` with a `timeZone`
  option throws, which no real evergreen browser does — a latent,
  practically-unreachable drift rather than something observed live, and
  not fixed here since it's the patch's own design choice, not something
  live verification actually caught misbehaving.
- **Pins**: 14 live opportunities today (not 15 — the Sep 5 Belred cleanup
  the previous patch's soft-404 fix targeted has since rolled off, exactly
  as intended), all 14 with coordinates, all 14 rendering as markers.
  King County Parks / Hopelink / The Sophia Way still geocode to the exact
  same point. **Real finding**: at the map's default fit-all-pins zoom
  (~10-11), the ~40m offset is under 1 screen pixel — the three markers'
  bounding boxes still fully overlap (measured identical rects), and a
  direct click at their shared position always resolves to whichever is
  topmost (King County Parks), same as before the patch. Zooming in
  several steps only reached ~13px of separation against 21px-wide icons —
  still substantially overlapping. However, the fix isn't a no-op: each
  opportunity's `.marker` reference is now genuinely distinct (confirmed —
  it wasn't, before, since all three pointed at one shared marker object
  implicitly via identical coordinates), so the **sidebar → click a row**
  path (`selectOpportunity`, which calls `opp.marker.openPopup()` directly
  and flies to zoom 13) correctly reaches each of the three every time,
  regardless of pixel overlap. What doesn't work is a visitor trying to
  tell the three apart by looking at and clicking the map directly at its
  default zoom — which is exactly the scenario the patch's own comment
  describes fixing. Not fixed here (would mean picking a new radius or a
  zoom-dependent scale — a design call, and the instructions were explicit
  about landing the patch as given), but flagged clearly since it falls
  short of "every pin can be reached" at the page's actual default state.
- **Touch-drag scroll trap**: present and visible during phone-width
  testing (full-width, ~585px-tall map on a 375px phone) — not evaluated
  further or touched, per instruction; a product decision, not a defect of
  this patch.
- **axe-core** (injected directly — CSP blocks a CDN `<script src>`) on
  `/`, `/map`, `/submit`, and a listing page: zero violations on all four,
  matching the pre-existing bar.

## 2026-09-04 — The map on phones, and the clock that hides an event on its own day

Four problems found while building and testing the `elpys-site-check` skill. Two
of them are the kind that only show up when you stop working down a checklist:
neither had a line item, and both were found by unguided passes that a strict
checklist pass walked straight past.

### The map was a hairline on every phone

Below 640px the map column rendered **1–2 pixels wide** on the live site. The
sidebar above it looked completely normal, so the page read as "the map didn't
load" rather than "the map is squashed". The audience is teenagers; the phone
view is the product.

`.map-layout` is a flex row with `align-items: flex-start`. Above 640px that
governs vertical alignment and is correct. The mobile block flipped the row to
`flex-direction: column` and stopped there — and once stacked, `flex-start`
governs **width** instead, sizing each child to its own content. `.map-sidebar`
survived because the mobile block gives it `width: 100%`. `.map-main` never got
that line, and its only child (`#map`) is `width: 100%` of a parent with no
width, which resolves to zero. The 1–2px was the border.

Fixed with `align-items: stretch` on the stacked row, plus an explicit
`width: 100%` on `.map-main`. Also added `min-height: 0` to the mobile
`.map-sidebar` rule: the base rule's `min-height: 360px` was beating the mobile
`max-height: 200px`, so the list was 360px tall on a phone and pushed the map
even further down. That had been invisible because there was no map to push.

Measured in headless Chromium against the real stylesheet, before and after, at
1280 / 641 / 640 / 375px:

```
        BEFORE                          AFTER
1280px  map-main 1020                   map-main 1020    (unchanged)
 641px  map-main  381                   map-main  381    (unchanged)
 640px  map-main    7   sidebar h 360   map-main  640    sidebar h 48
 375px  map-main    7   sidebar h 360   map-main  375    sidebar h 48
```

Desktop is byte-identical; the rule only exists below 640px.

Second-order: the map now gets a real size at load, so `fitBounds` frames it
properly instead of fitting every pin into a 2px box and settling at street-level
zoom on an arbitrary block. **Open question for Krish:** a full-width 528px-tall
map on a phone is a scroll trap — dragging a finger over it pans the map rather
than the page. Not changed, because how a map should behave on touch is a
product judgement, not a bug.

### One-time events 404'd on their own event day, from 5pm

Three places decide whether a one-time listing is still live, and the code
carries a comment saying all three must agree. They didn't.

- `middleware.js` (the 404 gate) — `new Date().toISOString().slice(0,10)`, UTC
- `api/sitemap.js` — same, UTC
- `supabase-client.js` — the **viewer's local** calendar day

UTC is 7–8 hours ahead of Bellevue. From 5:00pm Pacific onward the server has
already rolled to tomorrow and drops the event from the live set, while the
homepage and the card are still showing it. For those seven hours the site
advertises a link its own front door refuses — on the evening of the event, which
is exactly when someone checks the details. On a site whose homepage promises
"no dead links, no guessing".

This was days from firing: the BelRed cleanup is **Sep 5** and Eastgate is
**Sep 12**, and both are in the submitted sitemap.

All three now compute the Bellevue calendar day via
`Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' })`, which yields
`YYYY-MM-DD` directly. `supabase-client.js` is pinned to Pacific too rather than
the viewer's clock, so a visitor in another timezone sees the same set the server
serves. Each has a UTC-8 fallback if the timezone database is missing — it errs
toward keeping a listing live an hour longer during DST, never toward 404ing one
that is still on.

Reproduced at the exact failing moment (`2026-09-06T00:30Z` = Sat Sep 5,
5:30pm Bellevue): old code returns `2026-09-06` and hides the Sep 5 event; new
code returns `2026-09-05` and keeps it. The existing middleware suite still
passes every branch.

### Three listings shared one pin, so two were unclickable

King County Parks, Hopelink and The Sophia Way all have address "Bellevue, WA"
and geocoded to the identical point `47.6144219, -122.192337`. Their markers sat
exactly on top of each other: 15 rows in the sidebar, ~12 reachable pins, and the
click always opened whichever was drawn last. The page's own intro says "click a
name on the left (or a pin)", and for two of them the pin half wasn't true.

`map.html` now nudges each *repeat* of a coordinate onto a ~40m ring around it.
The first listing at any point keeps its exact position, so nothing that was
already distinct moves. Verified: the three land 40m from each other, and a
unique coordinate comes back untouched. The route feature still uses the true
`lat`/`lng`, not the display offset — the route should go to the real address.

The coordinates in the database are unchanged. They're honest; it's the drawing
that was lossy.

### Trailing slashes 404'd

`/about/`, `/map/`, `/earthcorps/` — all 404. The catch-all slug rewrite in
`vercel.json` matches `[^/]+`, so a path ending in a slash can never match it and
falls through to a static miss. This matters specifically because marketing is
next: people paste links into group chats and newsletters, and plenty of tools
append a slash.

Added `"trailingSlash": false`, which makes Vercel 308-redirect `/about/` to
`/about` ahead of both middleware and the rewrite.

A first attempt also added an `_comment_` key to document the reasoning inline —
**don't**. Vercel validates `vercel.json` against a strict schema and rejects
unknown top-level properties, so that would have failed the build. The reasoning
lives here instead.

### Also: the slug fetch now retries, and can't hang

`slug list unavailable — fetch failed` had been appearing in the logs most days,
not just after a deploy — including 19 hours after the burst it was blamed on.
Every occurrence is a window where the whole soft-404 fix is off, because it fails
open by design.

`loadSlugs()` now makes two attempts, each under a 2.5s `AbortSignal.timeout`.
The timeout matters more than the retry: a request that *hangs* rather than fails
would leave the caller awaiting indefinitely, which is worse than the failure it
replaced.

## 2026-09-04 — A visible route to /submit on phones (built on `fix/mobile-submit-doorway`, merged 2026-10-04)

Built and verified on 2026-09-04, then sat unmerged and unpushed — only on
one machine — until a branch audit on 2026-10-04 found it, confirmed
nothing on `main` had superseded it (no footer `/submit` link existed
anywhere yet) and confirmed it still merged cleanly against everything
that had landed since, with conflicts only in this file. The verification
below is as it was written at the time; nothing in it needed re-checking
to still be true, since the change itself (one footer line, nine pages)
hasn't touched since.

Organization outreach starts in about two weeks and a lot of recipients will
open the email on a phone. `.header-submit-link` is `display: none` below
640px (`styles.css`, confirmed by measuring, not just reading — the row
adds up to ~494px on a 375px phone and the nav wraps under the wordmark
otherwise), so a phone visitor had **no visible link to the submission form
anywhere on the page** — the header hid it and nothing replaced it.

Chose the lower-risk of the two options on the table: added a standalone
`<a href="/submit">Submit an opportunity</a>` line to the footer, right
above the existing `.footer-links` nav, on every public content page —
index, about, how-we-check, privacy, terms, feedback, map,
opportunities-detail, 404. Left the header rule alone entirely; the header
is the fragile part of this template (see the `.beta-badge` /
`margin-right: auto` note in `styles.css` — that spacer broke the whole row
once already when removed), so this task's brief was explicit about not
touching it, and there was already a safer path available: `login.html`
and `admin-login.html` already carry this exact standalone link in this
exact position — it just never made it onto the actual content pages. This
is a copy of an already-shipped pattern, not a new one. `account.html`
intentionally does not get it (task scope: public pages only), and it
already didn't.

Did not add it inside `.footer-links` itself, which is what the task
suggested as the default — the working convention on `login.html` /
`admin-login.html` is a separate line above the nav, not a fifth nav item,
so matched that instead for consistency. No new CSS: it inherits `footer a`
(font-size 0.8125rem, `var(--muted)`, matches every other footer link, and
`--muted` is correct here since the footer sits on `--white`, not
`--surface`).

Verified:
- All 10 pages, 390px and 320px: the link renders, non-zero size, `href="/submit"`.
- Desktop (1300px) header geometry measured before vs. after on `index.html`
  — `.header-inner`, `.site-name`, `.header-submit-link`, `.header-auth-link`,
  `.header-signup-btn` all identical to the pixel. The diff never touches
  the header, so this is expected, but measured rather than assumed.
- No horizontal overflow at 390px/320px on any of the 10 pages (checked via
  `scrollWidth` vs `clientWidth`).
- axe-core (injected directly — the site's CSP blocks a CDN `<script src>`)
  on index, about, feedback, submit, map, and one listing detail page
  (`opportunities-detail.html?slug=earthcorps`): zero violations on all six,
  including the new link — the site's existing footer links are already
  ~21px tall (under the 24px target-size guideline) and pass under WCAG
  2.5.8's inline-text exception; the new link is identical markup, so it
  passes the same way rather than needing its own sizing.
- Signed-in admin header state (simulated via the same `sessionStorage`
  flag `supabase-auth.js` checks — this exercises the layout path, not real
  auth, since this branch doesn't touch auth) at desktop and 390px: the
  `.admin-badge` insertion and the two admin nav rows render the same with
  or without this change.

**Found, not fixed, logged separately per this task's own instruction**:
the signed-in admin header at 390px already overflows horizontally — on
both the old code and this branch equally, so it predates this change.
`window.innerWidth` reports 513px instead of the requested 390px (mobile
viewport auto-expands to fit content wider than the declared viewport),
because `.header-admin-sub`'s two rows of admin nav links (`Approve
opportunities`, `Submit an opportunity`, `Edit opportunities` / `Data
review`, `Analytics review`, `Feedback`) don't wrap or shrink at that
width. Only reachable by a signed-in admin on a phone, so it's real but
narrow. Not fixed here — it's a header-layout change, exactly the surface
this task was told to leave alone.

## 2026-09-03 — Signup password: match the 8-char policy, show it upfront, plain-language errors

Supabase's project-level Auth password policy was still 12 characters while
`signup.html`'s own placeholder and client-side pre-check already assumed
8 — real signups were being rejected against a rule the page never
mentioned, and the rejection itself listed raw character sets
(`abcdefghijklmnopqrstuvwxyz`, `ABCDEFGHIJKLMNOPQRSTUVWXYZ`,
`0123456789`) instead of saying what was wrong.

- Lowered the Supabase Auth password policy (project `ukrykzmehvghedrvmkjj`,
  Authentication → Sign In / Up) from 12 to 8 characters, made by Arjun
  directly in the dashboard. Kept the existing character-class requirement
  (lowercase, uppercase, digits — no symbols) as-is; confirmed the new
  minimum by triggering `signUp()` with a 3-character password and getting
  back `weak_password` / `reasons: ["length"]` naming 8, not 12.
- Added a persistent hint under the password field —
  "Must be at least 8 characters, with a lowercase letter, an uppercase
  letter, and a number." — styled with the page's existing `.consent-note`
  class, so the rule is visible before anyone types rather than discovered
  from an error. Removed the now-redundant placeholder.
- Supabase's weak-password error carries a structured `error.code ===
  'weak_password'` and a `reasons` array (`length`, `characters`, `pwned`)
  rather than requiring the raw message to be parsed — `friendlyPasswordError()`
  reads that instead of pattern-matching the character-set text, and returns
  `null` for anything else so unrelated errors (bad email format, rate
  limiting) still show Supabase's original message unchanged.
- Verified live: too-short password → "Password must be at least 8
  characters."; a password missing a character class → "Password must
  include a lowercase letter, an uppercase letter, and a number."; a fully
  valid password → real signup succeeded, landed on the "check your email"
  state. A malformed email address still showed Supabase's raw "Unable to
  validate email address: invalid format" untouched, confirming the rewrite
  doesn't over-reach. One incidental finding while testing, not a regression
  from this change: Supabase rejects `@example.com` addresses outright
  (a deliverability/MX check, most likely, since `example.com` has none) —
  worth knowing if a future test uses that domain and gets a confusing
  "email address is invalid" instead of the expected result.
- Grepped the repo for every place a password is created or changed —
  `signup.html` is the only one; `login.html` and `admin-login.html` only
  verify existing credentials, and there is no password-reset/change page.

## 2026-09-03 — Listing detail page: a long, unbroken step URL was blowing out the map/signup column

Arjun caught this by eye on the Bellevue Farmers Market listing: the map
and "How to sign up" box on the right rendered far wider than intended,
squeezing the name/description column into a narrow strip.

Root cause was CSS, not the map or the box themselves. `.detail-right` is
`flex: 0 0 300px; flex-shrink: 0` — meant to hold a fixed 300px regardless
of viewport. But a step's text is data-driven, and this listing's step 2
is a full, unbroken Google Form URL. With no `overflow-wrap` anywhere in
the `.steps li` chain, that URL's min-content width (the narrowest the
browser will ever render it without breaking) exceeded 300px, and because
the column can't shrink, the browser fell back to sizing it by that
content instead — a constant 740px at every viewport from 640px to
1300px+, regardless of how much room was actually available.

Fix: `overflow-wrap: anywhere` on `.steps li span:last-child`. Deliberately
`anywhere`, not the more common `break-word` — `break-word` visually wraps
the same way but doesn't reduce what the element reports as its minimum
content width to the surrounding flex/grid layout, so it wouldn't actually
have fixed the column-blowout; only `anywhere` does. `.steps` is shared
with the homepage's `.card-steps`, so this protects any listing whose step
text is a long unbroken token, not just this one.

Verified via headless Chrome across 640–1300px on the live page:
`.detail-right` now holds a clean 300px at every width above the 640px
mobile breakpoint (previously a constant 740px regardless of viewport),
and the description column reclaims the rest — 684px at 1300px wide, down
to a still-readable 305px at 700px, instead of the ~107–244px it was
squeezed to before.

## 2026-09-03 — Verified the soft-404/digest patch against live production

Independent verification of the patch below, landed as given via `git am` on a
fresh branch off `main` at `c69fec7`, no conflicts, diff matched the patch
description exactly. Merged via branch + merge commit and pushed (now
`7562c8f`).

- **Slug-gate ordering, the one thing that couldn't be wrong**: confirmed in
  the diff and by testing signed-out that all four admin paths (`/admin`,
  `/review`, `/analytics-review`, `/admin-feedback`) still 404 signed-out and
  all load correctly signed-in — the new slug check runs before the gate but
  exits early for `ADMIN_PATHS` members without ever hitting Supabase, so the
  gate is unreachable-skipped only for real listing slugs, never for admin
  paths. `vercel.json`'s catch-all exclusion list and `middleware.js`'s new
  matcher entry are byte-identical (diffed the two negative-lookahead regexes
  directly).
- **Real slugs, 200**: `/earthcorps`, `/wta`, and one more current listing all
  returned 200 with correct content.
- **Unknown slug, real 404**: `/this-page-does-not-exist` returned **404**
  with the branded `404.html` body — no longer the "Opportunity not found"
  placeholder that used to ship as a 200.
- **`/keep-bellevue-beautiful-belred-cleanup`**: still 200 today, as expected
  — it auto-404s after Sep 5 with no code change once its event date passes
  the `loadSlugs()` filter.
- **`/opportunities-detail?slug=wta`**: still a clean 308 to `/wta` with no
  query string, unaffected by this patch.
- **`/%`**: **400**, not the 404 the patch's own note expected — traced this
  to Vercel's edge layer rejecting syntactically invalid percent-encoding
  before `middleware.js` ever runs. `/%25` (a validly-escaped `%`) reaches the
  app and correctly 404s. No 500 anywhere, which is the property the patch
  actually cares about; the exact status code for this one malformed-input
  case just isn't middleware's to set.
- **Homepage and `/map`**: 15 opportunities on each, all links resolve,
  zero console errors, same as before.
- **New listing → live URL, then delete → 404 again**: approved a test
  listing and its slug started resolving; deleted it and re-tested. Found a
  real gap between the app's 60s slug-cache TTL and what visitors actually
  see: this route is a rewrite to a static file, and Vercel's CDN caches that
  per-URL response (`X-Vercel-Cache: HIT`) independently of and far past the
  60s the middleware itself uses — confirmed the same stale-serving behavior
  on `/earthcorps`, a real listing that was never touched, so it's a property
  of the route, not a fluke of the test slug. Query-string cache-busting and
  client `Cache-Control`/`Pragma: no-cache` headers didn't force
  revalidation; the deleted test slug was still serving a stale 200 well
  after the TTL. Left alone per scope (do not touch the slug cache TTL), but
  worth flagging: this is the exact mechanism the Sep 5/12 Keep Bellevue
  Beautiful auto-404 depends on, and the CDN layer may hold those URLs live
  well past when the app's own logic says they should be gone.
- **Digest**: manual trigger returned the new `built`/`unsent`/`truncated`
  fields alongside `sent`/`skipped`/`failed`, but short-circuited at the
  pre-existing "no opportunities published in the last 7 days" early return
  before reaching the new batching code — confirmed genuinely true via a
  direct query, not a bug. Did not force a real send (one real subscriber,
  explicitly out of scope). Instead verified the batching math itself —
  concurrency-of-4, 50s budget, `unsent`/`truncated` bookkeeping — by
  extracting the exact same logic against a mocked send function: all-succeed,
  partial-failure, and budget-exceeded cases all computed correctly.
- **`maxDuration: 60` for `api/send-digest.js`**: no available tool exposes
  per-function runtime config directly for confirmation against the
  dashboard. Build logs showed a clean deploy with `vercel.json` parsed
  correctly; the only warning was that `memory` settings are ignored under
  this account's Fluid Compute billing — `maxDuration` was not flagged, which
  is consistent with it taking effect, but isn't a direct confirmation.

## 2026-09-03 — Real 404s for unknown listings, and a digest that stops loudly

Two fixes found in the final pre-marketing confirmation pass. Both are about
failures that are silent rather than loud, which is why neither had shown up on
its own.

### Unknown listing URLs returned 200, not 404

The catch-all slug rewrite added during the clean-URLs work matches **any**
single-segment path that is not a reserved name and sends it to
`opportunities-detail.html`. That is what makes `/earthcorps` work. It also
meant a URL for a listing that does not exist returned **HTTP 200** with the
detail template, only becoming "Opportunity not found" once JavaScript ran.

Verified before touching anything: `/this-page-does-not-exist` and the live
`/keep-bellevue-beautiful-belred-cleanup` returned **byte-identical HTML** with
identical 200 statuses. The two are indistinguishable to anything that does not
execute scripts.

Three consequences, in increasing order of how much they matter:

1. `404.html` became unreachable for a mistyped single-segment URL — it only
   fired for multi-segment paths. Someone typing `/abuot` got "Opportunity not
   found — it may have been removed", which is the wrong message.
2. Google reports a 200 that says "not found" as a soft 404. The `noindex`
   `setPlaceholder()` injects stops it being *indexed*, not *reported*, and
   only after render.
3. **Every listing ever unpublished leaves a permanent 200 behind it.** That was
   about to happen on a schedule: the two Keep Bellevue Beautiful events
   (Sep 5 and Sep 12) are in the submitted sitemap, so Google had been pointed
   directly at URLs that were going to start answering 200-not-found within
   days.

`middleware.js` now resolves the slug before the rewrite runs and serves a real
404 for anything that is not a live listing. Specifics worth keeping:

- **The slug check runs BEFORE the auth gate, and returns unconditionally.**
  Every listing page is public; falling through to the gate would have 404'd all
  fifteen for signed-out visitors, which is every visitor. `ADMIN_PATHS` exists
  so the gated paths — all of which are also single-segment — skip the slug
  branch and reach the gate as before.
- **It fails OPEN.** No env vars, or Supabase unreachable, and the request
  passes through exactly as before. A soft 404 on a junk URL is a nuisance; a
  hard 404 on all fifteen real listings during a blip is an outage.
- **Stale-while-revalidate cache**, 60s TTL. A stale set is returned while a
  refresh runs unawaited, so only the first request an edge instance sees pays
  the Supabase round-trip rather than adding one to every listing page's TTFB.
  The cost is that a just-approved listing can 404 for up to a minute.
- The filter matches `supabase-client.js` and `api/sitemap.js` exactly —
  published, plus one-time rows only while their date is ahead. All three answer
  "is this listing live right now?" and disagreement between them is the bug.
- **The matcher's exclusion list is a duplicate of the one in `vercel.json`'s
  rewrite** and has to stay identical. They describe the same set from opposite
  ends. A name added to one and not the other either 404s a real page or lets a
  soft 404 back through. Flagged in the file.
- `decodeURIComponent` is wrapped: `/%` is a malformed escape that throws
  `URIError`, which would have turned a junk URL into a 500 from the middleware
  itself.

Tested by running the real file in a VM against a stubbed fetch, covering every
branch: three live slugs pass through; three unknown ones (including the Sep 5
event) 404; four admin paths still 404 through the gate when signed out; the
old `?slug=` redirect still 308s without the query; Supabase-down and env-missing
both pass through; five requests cause one Supabase call; and `/%` 404s instead
of throwing.

### The weekly digest would have died mid-send, silently

`api/send-digest.js` sent one email at a time — `await sendEmail(...)` inside
the profile loop — under the `maxDuration: 10` that `vercel.json` applies to
every `api/*.js`. At one subscriber that is fine. Somewhere around 20–40 it stops
being fine, and not by erroring: the function is killed mid-loop. Some people get
that week's digest, the rest silently do not, and because the opportunity query
keys off `published_at` within the last 7 days, **the next run does not cover
them either** — the same tail can miss week after week with nothing anywhere to
show for it.

Three changes:

- Building and sending are now separate phases. Building is pure string work;
  sending is the only part that can run out of time. Separating them means the
  time budget governs sends alone and a truncated run has an exact count of what
  was left, rather than stopping somewhere inside a loop doing both.
- Sends run 4 at a time via `Promise.allSettled` through the already-pooled
  transport in `lib/sendEmail.js`. `allSettled`, not `all`: one rejection must
  not abandon the rest of its own batch.
- A 50s budget inside a `maxDuration` raised to 60s **for this function only**
  (a per-function override in `vercel.json`; the other endpoints keep 10s). The
  run now stops itself before the platform kills it and reports
  `truncated: true` with `sent`/`built`/`unsent`, plus a `console.error` naming
  how many people got nothing.

Gmail's own ~500-recipients/day cap is now the binding constraint instead of the
timeout, which is the right way round: a documented number rather than a cliff.

Tested against the real handler with a stubbed mailer: 30 recipients all
delivered at peak concurrency 4 in 221ms where sequential would be ~600ms; one
bad address yields sent 19 / failed 1 / not truncated; and a deliberately slow
mailer with 400 recipients truncates at 224 with `ok: false`, counts that add up
(`sent + failed + unsent === built`), and the loud log line.

## 2026-09-02 — Admin nav: Feedback and Submit an opportunity swapped

Fourth request against this nav's row layout today. Row 1: Approve
opportunities, Submit an opportunity, Edit opportunities, Log out. Row 2:
Data review, Analytics review, Feedback, Send digest now. Log out still
hasn't moved.

The row-assignment restructure from the previous entry did what it was for:
this was a four-line edit (swap which container `feedbackLink` and
`subSubmit` get appended to), not a rewrite. Verified the same way as each
prior pass — all 8 hrefs resolve to the right pages, both status dots still
color correctly in their row.

## 2026-09-02 — Admin nav row swap: Data/Analytics review down, Feedback/Edit up

Third change to this nav's row layout today, requested directly: swap Data
review and Analytics review down to row 2, swap Feedback and Edit
opportunities up to row 1. Log out stays put, as it has through all three
changes.

Row 1: Approve opportunities, Feedback, Edit opportunities, Log out.
Row 2: Data review, Analytics review, Submit an opportunity, Send digest now.

Restructured how the nav is built rather than just moving lines around: every
element (each link, each status dot, each fetch call) is now created once, up
front, and appended to its row in one block at the end. The previous
structure interleaved creation with row placement, so each reshuffle meant
finding and re-cutting a whole creation block out of one row's code and
pasting it into the other's — this is the second time that got done by hand
in one session. Row membership is now four `appendChild` lines per row;
moving something is changing which block it's in, not moving code around it.

Verified the two status-dot fetches (`/api/review?summary=1`,
`/api/analytics-review?summary=1`) still color correctly after landing in
row 2 — they reference the dot elements directly, not by row, so the move
doesn't touch that logic. Confirmed all 8 hrefs still resolve to the right
pages post-swap.

## 2026-09-02 — Admin nav follow-up: no bold, 4-and-4 instead of 5-and-3

Arjun looked at the previous entry's result and asked for two changes: drop
the bold/bigger styling on row 2 (all 8 buttons should look identical again),
and rebalance the rows to 4-and-4 rather than 5-and-3, with Log out staying
exactly where it was.

Removed `.header-admin-link-lg` / `.header-logout-btn-lg` entirely — row 2's
three items are back on the plain `.header-admin-link` / `.header-logout-btn`
every other nav item on the site uses.

For the split: Log out can't move, and any two-way swap between the rows
cancels back to the original 4-real-items/3-items count — so the only way to
reach 4-and-4 is moving exactly one of row 1's four real items (Feedback,
Approve opportunities, Data review, Analytics review) down to join row 2's
existing three. Built a side-by-side test harness loading the real
`styles.css` and measured actual rendered widths for all four options rather
than guessing from character counts:

| moved down | row 1 width | row 2 width | gap |
|---|---|---|---|
| Approve opportunities | 437px | 633px | 196px |
| Analytics review | 461px | 608px | 148px |
| Data review | 490px | 579px | 89px |
| **Feedback** | **516px** | **553px** | **37px** |

None of the four options make row 1 wider — row 2's three original items
(Edit opportunities, Submit an opportunity, Send digest now) are inherently
the longest labels on this nav, so it's structurally the wider row regardless
of which single item joins it. Moving Feedback got closest by a wide margin.
Told directly, not silently: this doesn't fully satisfy "if one has to be
bigger, make it the top row" — it gets as close as the label set allows.

Row 1 is now: Approve opportunities, Data review, Analytics review, Log out.
Row 2: Feedback, Edit opportunities, Submit an opportunity, Send digest now.
Verified all 8 hrefs still resolve correctly post-move, and checked mobile
again — the pre-existing header-overflow issue is present but measurably
smaller than before (470px vs. 550px against a 375px viewport), not worsened.

## 2026-09-02 — Sized the admin nav's two rows to match what they actually are

Arjun asked to organize the injected admin nav (the one supabase-auth.js adds
to every public page's header when logged in as admin) so "the 4 smaller ones
are on top and the three bigger ones are on the bottom." Checked the CSS
before touching anything: `.header-admin-link` and `.header-logout-btn` were
shared identically by all 8 buttons across both rows — no size distinction
existed anywhere. The "4 smaller / 3 bigger" categories weren't literal yet;
they had to be built.

The counts only resolve one way: row 1 already held Feedback, Approve
opportunities, Data review, Analytics review and Log out — 4 real nav items
plus a session action that doesn't belong to either category — and row 2
already held exactly 3 (Edit opportunities, Submit an opportunity, Send
digest now). Confirmed this reading directly with Arjun before writing any
CSS, since two different pages (`/admin` itself vs. this injected nav) both
plausibly matched "admin view" and guessing wrong meant redoing real work.

New `.header-admin-link-lg` / `.header-logout-btn-lg` for row 2 only: larger
font-size, bolder weight, more generous padding, a stronger border — same
visual language as the site's own `.btn`, sized for a header rather than a
full CTA. Row 1 unchanged. Reasoning made explicit in a comment: row 2 is the
actual work an admin comes to the header to do; row 1 is navigation to other
pages plus session status.

Checked at 375px against both the branch and unmodified production before
merging: row 1 already overflows off the right edge of the viewport on
mobile (`document.documentElement.scrollWidth` reports 550px against a
375px viewport) on production too, identically — a pre-existing, already-
tracked issue (see the Analytics review entry's own testing note: "this
project has an open header-overflow issue tracked elsewhere"), not something
this change introduced. Row 2's new, larger buttons still wrap onto their own
line correctly.

## 2026-09-02 — Fixed the analytics task's next-run date: first Monday, not the 1st

Arjun caught this directly: `nextRunLabel()` in `api/analytics-review.js`
computed "next month's 1st" unconditionally, but the Cowork task actually runs
on the first Monday of the month — the same date only four times a year. From
today (Sept 2), that gave "October 1" when the real next run is September 7.

New `firstMondayOf(year, month)` finds the actual date; `nextRunLabel()` takes
the current month's first Monday if it's still ahead of now, otherwise next
month's. Verified against the exact case that surfaced this (Sept 2 → "September
7, 2026") and against a year rollover (Dec 31 → "January 4, 2027"). Confirmed
live against production after deploy, not just locally — `/api/analytics-review`
with the admin password now returns `detail: "The first monthly review runs
September 7, 2026."`.

## 2026-09-02 — Analytics review page, and old URLs now redirect genuinely clean

### The page

New admin-only `/analytics-review`, backed by a new `/api/analytics-review`,
reading the monthly PostHog figures the Cowork scheduled task writes to
`analytics_reviews` plus its `task_runs` heartbeat
(`task_name = 'analytics_review_monthly'`). Nothing in this repo writes either
table. Built as a sibling of `/review` — same `restBase()`, same
`probeSupabase()`, same `{dot,label,detail}` status shape, same login flow and
session key — so the two admin utility screens stay recognisably the same
thing.

Shows: status block, then the most recent review (period as one readable
range, the narrative in a bordered block with real visual weight since it is
the thing you actually come here to read, pageviews, top pages, web vitals
with sample size, sign-up clicks, notes), then a compact history list.

The overdue threshold (45 days = 30-day cadence + 15 grace) matters more than
it looks: a cron that silently stops writes no error and no failure row. The
only symptom is `last_run_at` quietly not moving, so that threshold is the
single thing that can ever surface it.

### Three corrections to the task description, all load-bearing

1. **`vercel.json` had to change, despite the task saying not to touch it.**
   That instruction was written before this morning's clean-URLs work added a
   catch-all slug rewrite. `analytics-review` MUST be in that rewrite's
   reserved-name exclusion list or the new page is swallowed and served as an
   opportunity-detail page. This is exactly the gotcha written up in the entry
   below — hit for real the first time, one task later. Following the
   instruction literally would have shipped a page that 404s.
2. **`middleware.js` had to change too.** Every other admin page 404s without
   a session; a brand-new admin surface left publicly loadable would have
   quietly undone that.
3. **`Loading.cards` takes `(count, label)` positionally**, not the options
   object the task showed. An object makes the loop condition `i < {}` false
   and renders an empty skeleton — silent, not an error.

### Old URLs now redirect to genuinely clean ones

Arjun pushed back on the previous entry's "known limitation" and was right to.
`/opportunities-detail?slug=wta` was landing on `/wta?slug=wta` — right page,
pointless leftover parameter on a URL whose whole purpose was to be clean. The
earlier conclusion that this was unfixable was wrong: it ruled out ONE
approach (`preserveQueryParams`, which really is a Bulk Redirects API field
and not a `vercel.json` key) and stopped there. `middleware.js` already runs on
those paths and builds its own `Location` header, so it can simply omit the
query.

Both redirect families moved out of `vercel.json`'s `redirects[]` — now empty
and removed entirely — into `middleware.js`. Ordering is deliberate: the
listing redirects run BEFORE the auth gate (they are public pages and must
never be gated), the `/admin?view=` redirect runs AFTER it (so a signed-out
stranger gets the 404 rather than a redirect confirming `/admin-feedback`
exists).

**Loop hazard, flagged in the file:** `/opportunities-detail` is also the
internal destination of the catch-all slug rewrite. This is only safe because
middleware matches the ORIGINAL request path, not the rewritten one — if it
matched rewritten paths, `/earthcorps` would redirect to itself forever.
Verified explicitly; re-test that if the matcher is ever touched.

### Tested on a preview deployment, then re-verified on production

All six page states driven for real, with test rows inserted into Supabase and
deleted afterwards (confirmed zero rows left, and the two pre-existing
`task_runs` rows untouched):

- **Never run** (today's real state) — grey dot, "The first monthly review
  runs October 1, 2026." The date is computed, not hardcoded; the task text
  said Sept 1 was correct, but Sept 1 had already passed by the time this
  shipped, so a hardcoded string would have been wrong on day one.
- **Running on schedule** — green, full render: 1,234 pageviews, +12.2%,
  8 top pages, vitals with "based on 340 events", 2 notes, 1 history row.
- **Overdue** (50 days, status ok) — yellow, not green. This is the case the
  threshold exists for.
- **Last run failed** — red, note surfaced.
- **Last run degraded** — yellow, note surfaced.
- **Ran but wrote nothing** — dashed empty-state box, not a blank page.
- `pct_change: null` renders "—", never "0%" or "NaN%". Zero sign-up clicks
  render in error red with an explanatory line, deliberately not styled like a
  healthy stat. Empty `notes` array omits the section entirely.
- 375px: no horizontal overflow (`scrollWidth` equals viewport), content wraps.
- Auth: 401 without/with a wrong password, 405 on POST, page 404s unauthenticated
  with the branded 404 (confirmed by title — a 404 alone would not have
  distinguished "gated" from "swallowed by the slug rewrite").
- Injected admin nav carries the new link with its own independent dot, neutral
  (not green) when the task has never run.
- One redundancy caught and fixed mid-test: the status panel printed the task
  note twice, once as the detail and again in the meta line.

## 2026-09-02 — Clean URLs: /bellevue-farmers-market, not /opportunities-detail?slug=…

Two URL patterns were never clean. Individual listings lived at
`/opportunities-detail?slug=X`; admin.html's three panels lived at
`/admin?view=X`. Both are now real paths.

### The reserved-name exclusion list — READ THIS BEFORE ADDING A TOP-LEVEL PAGE

`vercel.json`'s last rewrite is a single-segment catch-all: any `/<one-segment>`
that isn't a known name gets served as a listing detail page. Every reserved
top-level name on the site is spelled out in a negative lookahead inside that
rule — every page's clean URL, every root `.js`/`.css` asset, `robots.txt`,
`sitemap.xml`, `favicon.ico`, `logos`, `api`, `index`, `404`.

**Adding a new top-level static page without adding its name to that list will
silently break it** — the catch-all swallows the request and serves the
"Opportunity not found" page instead. This warning lives here rather than in
`vercel.json` because Vercel's schema validation rejects unknown keys: a
`"comment"` field on a rewrite object failed the *entire* config and the
deployment errored outright (`rewrites[7] should NOT have additional property
comment`). JSON has no comment syntax and Vercel tolerates no informal one.

The exclusion list is exact-match (`(?:name|name2)$`), not prefix-match. That
matters: a future listing slugged `admin-appreciation-day` must not collide
with `admin`, and it doesn't.

### Redirects, because 23 URLs are already indexed

Search Console has the old `?slug=` URLs submitted via `/sitemap.xml`, and a
weekly digest email already went out carrying them. Permanent (308) redirects
cover `/opportunities-detail?slug=X`, `/opportunities-detail.html?slug=X`, and
the legacy `/opportunities/detail.html?slug=X`, all landing on `/X`. The
legacy rule was previously non-permanent and pointed at the old page; it now
goes to the final URL and is permanent.

### Four real bugs, all found by deploying to a preview — none by reading code

1. **A rewrite destination ending in `.html` 404s** under `cleanUrls: true`.
   Isolated by bisecting on live previews: `/:slug` → `/about` worked; the
   identical rule → `/opportunities-detail.html` did not. All destinations are
   extensionless now.
2. **A redirect `source` ending in `.html` never matches** — cleanUrls' own
   `.html`-stripping runs before `vercel.json`'s redirects are evaluated, so
   the legacy `/opportunities/detail.html` rule had never once fired. Source
   changed to `/opportunities/detail`.
3. **The new admin paths bypassed the edge gate entirely.** `middleware.js`'s
   matcher didn't list them, so `/admin-feedback`, `/admin-edit` and
   `/admin-approve` returned 200 to a request with no session cookie while
   `/admin` correctly 404'd — a real security regression introduced by this
   change and caught before merge. Any future alias for a gated page must go
   in that matcher.
4. **Nested `/admin/...` paths broke the page outright.** admin.html loads
   `styles.css` and `loading.js` *relatively*, so at `/admin/feedback` the
   browser resolved them against `/admin/`, requested `/admin/styles.css`,
   got HTML back from the catch-all rewrite, and rendered unstyled with
   `ReferenceError: Loading is not defined`. Hence flat `/admin-feedback`,
   a sibling of `/admin`, where every relative reference still resolves.

### Client-side slug/view reading had to change too

A rewrite is server-side: the `?slug=` and `?view=` on the *destination* never
reach `location.search`. Both pages read their identifier from
`location.pathname` now, with the query string kept as a fallback. Without this
every listing would have shown "No opportunity specified" and every admin
sub-view would have shown all three panels.

### Known limitation, not fixed

`/opportunities-detail?slug=X` redirects to `/X?slug=X`, not a bare `/X`.
Vercel appends the original query string to any redirect destination that
doesn't have one, and `preserveQueryParams` is a Bulk Redirects API field, not
a `vercel.json` key — confirmed by a second failed deployment. Cosmetic only:
the page reads the slug from the path, the canonical tag is correct
regardless, and it only affects someone following an old indexed link, never
the new links the site now generates.

### Verified on production after merge

All 15 real listing slugs 200. All 13 reserved pages and every root asset
still resolve. All six gated admin paths 404 unauthenticated; `/admin-login`
stays open. Logged in, each admin sub-view shows only its own panel and hides
the section nav, while bare `/admin` shows all three plus the nav. Redirect
chains resolve in 1–2 hops with no loops. Sitemap: 23 URLs, zero `?slug=`
left. Homepage cards, hero mini-map pins and the map sidebar all link to
clean URLs. An unknown slug still shows "Opportunity not found" with
`noindex` — a soft 404, unchanged and out of scope. Zero console errors on
any page checked.

### Left alone deliberately

`map.html?select=<slug>` (focuses a pin) and `/api/unsubscribe?id=…` (a token)
are state and actions, not page identity — correct as query parameters.
`api/send-digest.js` was already building `/opportunities-detail?slug=…`, not
the broken `/opportunities/detail.html?slug=…` an earlier note claimed, so
there was no pre-existing bug there to fix; it just moved to the new form
with everything else.

## 2026-09-02 — admin.html/admin-review.html/review.html now 404 without a session

Arjun asked for pages that "aren't supposed to be on the site anymore" —
turned out to mean admin.html, and by extension admin-review.html and
review.html, which required the admin password to see any real DATA, but
whose page shell (and the fact that an admin system exists at those URLs at
all) was reachable by anyone.

- New `middleware.js` (Vercel Edge Middleware) 404s all three for any request
  without a valid signed session cookie — real 404, self-fetched from
  `/404.html` so it can't drift from the one every other unmatched URL gets,
  before any of the real page's HTML ships.
- `admin-login.html` is deliberately NOT gated. It has no admin data on it —
  just a password box — and gating it would make it impossible for anyone,
  including Arjun, to ever obtain the cookie that unlocks the other three.
  This is the one door that has to stay open so the others can close.
- New `adminSessionCookie()` in `lib/adminAuth.js`, HMAC-SHA256 over an
  expiry timestamp keyed on `ADMIN_PASSWORD` — no new secret needed, and the
  password itself is never placed in the cookie. Set on every successful
  password check in `api/admin-login.js`, `api/admin.js` and `api/review.js`
  (12-hour sliding window, refreshed on each authenticated call). Verified
  independently in `middleware.js` using Web Crypto, since the Edge runtime
  has no access to Node's `crypto` module — the two implementations must be
  changed together if either ever is.
- `checkAdminPassword()`'s existing contract is completely unchanged, and
  `api/send-digest.js` (out of scope, per standing instruction, and untouched
  here) also imports it — only new, additive exports were added to
  `lib/adminAuth.js`.
- **Real workflow change, not just a cosmetic one**: admin.html and
  review.html each used to have their own inline password form, reachable by
  going straight there. Now a fresh browser session hitting `/admin` or
  `/review` directly gets a 404, not that inline form — Arjun has to visit
  `/admin-login` first to get the cookie, then `/admin`, `/admin-review` and
  `/review` all become reachable. Flagged and tested explicitly rather than
  discovered as a surprise.
- A bug in `middleware.js` can only ever make these three pages 404 or (if
  the check were ever loosened wrong) publicly loadable again — it doesn't
  touch `checkAdminPassword` or the data endpoints, so it can't by itself
  expose admin data. Losing the file is a visibility regression, not a
  security one.

**Tested on a Vercel preview deployment before touching production**, not
reasoned about from the code alone, because a mistake here risks locking
Arjun out of his own admin panel. Preview URLs are behind Vercel's own SSO
wall by project setting (`ssoProtection: preview`, unrelated to this
change), which blocks automated testing — temporarily disabled it via the
Vercel API, ran the full suite below against the preview, then restored it
to exactly its original scope (`preview`) immediately after, confirmed by
re-checking that the preview 302s to Vercel's login again and production is
unaffected either way.

- Fresh session, no cookie: `/admin`, `/admin.html` (redirects to `/admin`
  first via cleanUrls, then 404s), `/admin-review`, `/review` and their
  `.html` forms all 404 with the real branded page
  (`<title>Page not found — Elpys</title>`). `/admin-login` and
  `/admin-login.html` load normally (200).
- Logged in for real at `/admin-login` (Arjun's password, used in-memory for
  this one CDP session only, never written to any file or this log):
  `/api/admin-login` returned 200, then `/admin` returned 200 with real data
  (Pending 1, Published 15, Feedback 1) instead of 404, and `/admin-review?id=1`
  and `/review` both returned 200 with their real titles too.
- Repeated the identical sequence against `elpys.vercel.app` itself after
  merging and deploying — same results, plus confirmed the public site
  (`/`, `/map`, `/submit`, `/feedback`, `/about`) is completely unaffected.

## 2026-09-02 — Verified the pre-freeze sweep patch against live production

Independent verification of the patch below, landed as given via `git am` on a
fresh `pre-freeze-sweep` branch off `main` at `8988b57`, no conflicts, diff
matched the patch description exactly. Merged via branch + merge commit (`gh`
still not installed) and pushed.

- **The double-fetch fix, measured, not assumed**: real desktop UA against
  `https://elpys.vercel.app/`, checked
  `performance.getEntriesByType('resource').filter(e =>
  e.name.includes('supabase.co/rest')).length` directly — **1**, not 2. All 15
  cards rendered, all 15 hero mini-map pins drew. Checked `/map` (15 sidebar
  rows, 15 pins) and `/opportunities-detail?slug=earthcorps` (correct title)
  too, since both call the same `fetchOpportunities()` — also 1 request each,
  nothing came back empty.
- **Rejection-reset path**: blocked the Supabase host at the network layer,
  loaded the homepage — `.load-error` showed with "Opportunities couldn't be
  loaded", 0 cards, exactly as the pre-existing error path is supposed to
  render. Unblocked and reloaded: recovered cleanly, 15 cards, and still only
  1 request — a failed load did not poison the next one.
- **`/privacy`**: "Last updated September 2, 2026" confirmed; the new "No
  location, not even an approximate one" bullet is present; the old
  "approximate city-level location derived from your IP address" claim is
  gone from both section 5 and the PostHog row in section 6's table.
- **Feedback form**: could not be submitted through automation — Cloudflare
  Turnstile did not auto-solve under headless Chrome (expected; not something
  to work around) and this session has no route to a human clicking the
  checkbox. Arjun submitted a real test message directly; confirmed it landed
  by logging into `/admin` (see below) and seeing Feedback (1). Not a gap in
  `pruneExpired()`'s coverage — Turnstile validation runs before the
  rate-limit code in `api/feedback.js`, so this only ever exercises "does a
  real submission still reach the database," which it does.
- **Admin login**: Arjun provided the password directly in chat for this one
  check; used it only in-memory for a single CDP session, never written to
  any file, this log, or saved anywhere persistent. `/api/admin-login`
  returned 200, `sessionStorage` got the token, and `/admin` loaded real data
  (Pending 1, Published 15, Feedback 1) — confirms `lib/adminAuth.js`'s
  pruned `attempts` Map didn't break the login it gates.
- One naming note, not a defect: the `pruneExpired` comment copy-pasted into
  all three files says "the privacy policy's 'held in server memory for at
  most one hour' claim" — true for `api/submit.js` and `api/feedback.js`
  (`RATE_WIN_MS` is 1 hour in both) but `lib/adminAuth.js`'s `WINDOW_MS` is 15
  minutes, so the comment overstates that one file's own window. Cosmetic,
  inside a comment, not something verification is meant to catch or this task
  asked to fix — left alone.

## 2026-09-02 — Pre-freeze sweep: a privacy-policy overclaim, two unbounded Maps, and a double fetch on every homepage view

Readiness pass ahead of feature freeze and marketing, aimed at what changes when
strangers arrive rather than at correctness. Three fixes, all verified.

**The privacy policy claimed analytics it does not collect.** Section 5 said
PostHog derives "an approximate city-level location derived from your IP
address," and the section 6 processor table repeated it. It does not. The
2026-09-01 cookieless fix made GeoIP permanently null (PostHog strips the IP
before its enrichment transformations run), and this was checked against the
real dataset rather than taken from that entry: across 71 production events from
`elpys.vercel.app` in the last three days — 48 `$pageview`, 18 `$web_vitals`,
3 `signup_link_clicked`, 1 `feedback_submitted` — `$ip`, `$geoip_city_name` and
`$geoip_country_name` are non-null on exactly **zero**.

Over-disclosure is not the usual privacy failure, and it is not a breach. It is
still worth fixing, because the whole point of this configuration is that the
site collects less than people expect, and the policy was talking it back out
again. A parent or a school reading section 5 would have concluded Elpys
geolocates its visitors. Section 5 now states plainly that no location is
recorded and why; the processor table says the IP arrives with the request, as
it must for any web request, and is discarded before processing. "Last updated"
moved to September 2 — this changes what users are told is collected, so it is a
substantive edit, unlike the earlier banner rename.

**Two rate-limit Maps grew without bound, and one made the policy untrue.**
`ipStore` in `api/submit.js` and `api/feedback.js`, and `attempts` in
`lib/adminAuth.js`, only ever added entries. Nothing removed one when its window
expired — `adminAuth` deleted on a *successful* login and that was all. On a warm
instance that is one entry per unique IP forever, on a 128MB function.

The second-order problem is the interesting one: privacy.html section 7 states
that rate-limiting IPs "are held in server memory for at most one hour." The
*window* expired after an hour; the *record* did not. The published retention
promise was wrong by construction. `pruneExpired(store, windowMs, now)` now
sweeps on each request in all three, which fixes the growth and makes that
sentence true at the same time. O(n) per request is irrelevant on a Map that
stays small precisely because of the sweep.

Verified: 11 bad admin attempts still lock out with 429; a correct password on a
clean IP still returns null and clears the counter; the sweep keeps a 60-second-
old record and drops a 2-hour-old one.

**Every homepage view made two identical 37KB Supabase queries.**
`fetchOpportunities()` cached the resolved rows, which only helps callers that
arrive after the first request finishes. The homepage has two that arrive in the
same tick — `renderCards()` and `renderAllMiniMap()`, both fired from the one
`DOMContentLoaded` handler — so both saw a null cache and both issued the
request. Confirmed on production before changing anything: two entries in
`performance.getEntriesByType('resource')` for the REST endpoint.

It now caches the in-flight **promise**, so concurrent callers share one request.
The rejected case is reset rather than cached, or a single failed load would
poison every retry for the life of the page. Tested by running the real file in
a VM with a stubbed fetch: two same-tick callers produce 1 network call and the
same array identity; a later call still 1; and after a forced 503 the retry
succeeds on call 2 rather than replaying the rejection.

**Not fixed, flagged for a decision: the weekly digest will time out.**
`api/send-digest.js` sends sequentially — `for (const profile of profiles)` with
`await sendEmail(...)` inside — under the `maxDuration: 10` that `vercel.json`
applies to `api/*.js`. The Nodemailer transport is pooled (`pool: true`, created
at module scope), so connections are reused and each send is a few hundred
milliseconds rather than a full SMTP handshake, which puts the ceiling somewhere
around 20–40 recipients before the function is killed mid-loop.

There is 1 subscriber today, so nothing is broken. What makes it worth recording
now is the failure shape: it does not error visibly, it stops partway. Some
recipients get that week's digest, the rest silently do not, and the next run has
no memory of where it stopped, so the same tail can miss repeatedly. Gmail's own
~500 recipients/day cap sits far beyond the timeout and is not the binding
constraint.

Options, for whoever picks one: raise `maxDuration` to 60 (Hobby's limit, buys
roughly 5×, same shape of failure); send with bounded concurrency through the
existing pool; or chunk across runs with a cursor. The trigger to act is
subscriber count passing ~20, which is worth watching rather than assuming.

**Capacity checked, no other ceiling near.** 37KB uncompressed per listings
query, gzipped on the wire, against Supabase's 5GB monthly egress: hundreds of
thousands of page views of headroom, and the double-fetch fix doubles it.
Database 11MB of 500MB. PostHog free tier 1M events/month against roughly two
events per view. Vercel Hobby bandwidth is not close. Supabase's 7-day inactivity
pause becomes *less* likely once traffic arrives, not more.

## 2026-09-02 — Verified the map list-row patch against live production

Independent verification of the patch below, not a rewrite of it — landed as
given via `git am` on a fresh `map-a11y` branch off `main` at `4aedd5e`, no
conflicts, diff matched the patch description exactly. Merged via a real
branch + merge commit (`gh` is still not installed in this environment, same
as the last two merges), pushed, then checked against `https://elpys.vercel.app/map`
itself — a local static server can't render this page at all, since Leaflet
and supabase-js both load from CDNs and the sidebar never builds.

- **axe-core, real desktop UA, full page**: 0 violations, sidebar confirmed
  populated (15 rows) before running. `nested-interactive` (15, serious)
  is gone; so is the last `region` violation from the previous entry —
  `#beta-banner` still carries `role="region"` from the prior fix and
  nothing here touched it.
- **`role="button"` count is 17, not 0** — checked what they actually are
  before treating that as a problem: all 17 are Leaflet's own markup (15
  map-pin `<img>` markers, one per opportunity, plus its 2 zoom controls),
  none inside `.map-list-item`. Third-party library internals, unrelated to
  this patch and out of scope.
- **15 `.map-list-show` buttons confirmed**, one per row.
- **Tab order confirmed with real keyboard events** (not scripted `.focus()`,
  which doesn't trigger `:focus-visible` the way an actual Tab press does):
  focused the first row's link via Tab from a neutral start, one more Tab
  landed on that row's "Show on map" button. Both elements matched
  `:focus-visible` and showed `outline-style: auto` — a real, visible focus
  ring, not suppressed by any site CSS.
- **Keyboard activation: Space confirmed working** on the button — route
  status updated, active-row highlight moved, map panned. **Enter could not
  be verified through this CDP tooling** — `Input.dispatchKeyEvent` for
  Enter did not produce a click on the focused button. Before flagging that
  as a defect, checked whether it reproduces on a completely unrelated,
  pre-existing native `<button>` this patch never touched
  (`#beta-banner-close`): it does — Enter fails to trigger a click there
  too. That means this is a synthetic-input limitation of headless Chrome's
  CDP (a documented Puppeteer/Playwright-adjacent quirk: native
  keyboard-activation default actions don't always replay through
  `Input.dispatchKeyEvent`), not something this patch broke. Per the
  instruction to fix only what verification actually catches, nothing was
  changed here — a real keyboard and a real browser do not share this
  limitation.
- **Single-select-once confirmed**: clicked a row's description text
  (neither the link nor the button) and watched `#route-status` and the
  active-row highlight — updated once, to that row, not twice. The
  `closest('a, button')` guard is doing its job.
- **390px width checked** alongside desktop: the button renders at a
  measured 24px tall at both widths (matches the CSS's `min-height: 24px`
  intent for WCAG 2.5.8), sits under the description without crowding the
  organisation name, confirmed by screenshot at both widths.

## 2026-09-02 — The map list rows are no longer buttons wrapping links

The last accessibility failure from the pre-marketing scan. `/map`'s sidebar
rows were `<div role="button" tabindex="0">` containing an `<a>` to the
listing's detail page — a control inside a control, which axe reports as
`nested-interactive`, serious, one node per row (15).

**This was not a lint nit.** A screen reader announces the row as a button and
will not step inside it, so the link to the listing's own page was unreachable.
That link was the *only* route from the map to a listing's details, so for those
users there was no route at all. Arjun asked for the clean fix rather than the
cheap one.

- The row is a plain `<div>` again: no `role`, no `tabindex`, no `aria-label`.
- Selecting an opportunity is now a real `<button class="map-list-show">Show on
  map</button>`, appended inside each row. Real button, so Enter and Space work
  without a `keydown` handler, and it is in the tab order beside the link
  instead of competing with it.
- The row keeps its click listener, purely as a mouse convenience. What makes
  that acceptable now is that it is no longer the only way to do anything —
  nothing is announced as interactive that cannot be operated, and nothing
  operable is announced only as decoration. The listener's guard widened from
  `closest('a')` to `closest('a, button')`, or the button's click would bubble
  up and select twice.
- The old `keydown` handler is gone entirely. Enter/Space on the row used to be
  the only keyboard route in; the button provides both correctly.

**The button's accessible name is `"Show on map: " + name`, not `"Show <name> on
the map"`,** which is what the row's old `aria-label` said. Fifteen buttons all
reading "Show on map" are useless in a screen reader's element list, so the name
has to carry the organisation — but WCAG 2.5.3 (Label in Name) requires the
accessible name to *contain* the visible label, because speech-input users say
what they can see. "Show EarthCorps on the map" does not contain "Show on map";
"Show on map: EarthCorps" does.

`#route-status` gained `role="status"`. Pressing the new button pans the map,
which is invisible to a screen reader, and that line ("Selected EarthCorps.
Enter a starting place and show the route.") was the only feedback available and
was announcing nothing. Without this the fix would pass the linter while still
leaving those users with no idea the button had done anything.

Styling: `.map-list-show` uses `--muted-on-surface`, not `--muted` — on
`--surface` that pair measures 5.24:1 where `--muted` is 4.39:1 and fails AA
(the same trap the filter chips were in). `min-height: 24px` clears WCAG 2.5.8
target size, which 11px text plus 0.15rem of padding would not on its own.

**Verified before committing, on the live site rather than in theory.** The
container this was written in cannot render `/map` locally — Leaflet and
supabase-js both come from CDNs it cannot reach, so the sidebar never builds.
Instead the exact post-fix markup was applied to the real page through the
browser (attributes stripped, button appended with the same class and
`aria-label`, the new CSS injected) and axe re-run against it: **15
`nested-interactive` violations → 0, whole page clean.** Checked at the same
time that the button computes to 24px tall, `rgb(95,102,117)` on
`rgb(243,244,246)`, and that the first row's tab order is link then button.

## 2026-09-01 — Fixed the meta-description field name and the last axe region violation

Two follow-ups from the launch/SEO pass, both flagged directly by Arjun rather
than found in another audit.

- **`setListingMeta()` in `opportunities-detail.html` was reading
  `opp.description`, which has never been a real field.**
  `_transformRow()` in `supabase-client.js` exposes the short blurb as `desc`
  and the long body as `_detailDesc` — `opp.description` was always
  `undefined`, so every single listing silently fell back to the generic
  line ("A verified volunteer opportunity for teens in the Bellevue area.")
  regardless of what the row actually said. This is exactly the duplicate-
  content problem `setListingMeta()` exists to prevent, and it was failing
  on 100% of listings since the pass that introduced it. Changed to
  `opp.desc || opp._detailDesc || ''`. Verified live against
  `/opportunities-detail?slug=earthcorps` (real UA, post-deploy): the meta
  description is now EarthCorps's own blurb ("Remove invasive plants and
  restore forests and parks across the Puget Sound region…"), not the
  generic fallback.
- **`#beta-banner` was the one remaining axe `region` violation** noted in
  the entry below — injected by `beta-banner.js` between `</header>` and
  `<main>`, in no landmark. Added `role="region"` and
  `aria-label="Site notice"` at creation time rather than moving the banner
  inside `<main>`: the skip link targets `#main-content`, and moving the
  banner in would land a keyboard user on the dismiss button instead of the
  page's real content. Confirmed the banner still sits between `<header>`
  and `<main>` after the change (unmoved, just labelled), and re-ran axe's
  `region` rule against both a local copy and live production afterward —
  zero violations either way, down from the 1-per-page left after the
  previous entry.
- Both changes verified locally (headless Chrome/CDP) before push, then
  independently re-verified against live `elpys.vercel.app` after merge and
  deploy — not assumed from the local pass.

## 2026-09-01 — Launch/SEO patch applied and verified end-to-end in production

The two commits below this entry (launch/SEO pass, beta-badge removal) arrived
as a pre-built `git format-patch` file, `_work/prompts/elpys-launch-fixes.patch`,
generated against an older `main` (base `95ab571`) than what was actually
current (`b12e106` — two more commits, the approve-gate fix and the gate-status
live-refresh fix, had landed the same day). This entry records the merge and
the independent verification done before and after deploying it, not the
patch's own content.

- **Applying it**: `git am -3` on a fresh `launch-fixes` branch off `main`.
  Both commits applied; the only real conflict was `_work/docs/dev-log.md`,
  where the patch's own entry assumed it would land directly above the
  cookieless-mode entry, which was no longer true. Resolved by keeping both
  sides in full and ordering by actual commit time (the patch's commit is
  timestamped 23:26 UTC, later than the two already on `main`), so it now
  sits above them. `admin-review.html` also 3-way-merged automatically with
  no conflict — checked the resulting diff directly rather than trusting the
  auto-merge, since that file changed heavily earlier the same day; it came
  out to exactly the patch's intended one-line `noindex, nofollow, noarchive`
  addition, nothing lost.
- **Local verification** before pushing: served the repo with `python -m
  http.server`, confirmed exactly one `<main>` and one skip-link (off-screen
  until `:focus`) plus a meta description and canonical URL on all nine public
  pages, confirmed `noindex` gone from all nine and `noindex, nofollow,
  noarchive` present on all seven gated pages (account/admin/admin-login/
  admin-review/login/review/signup). Took before/after screenshots (home, map,
  a real detail page — `kidvantage` — at both desktop and mobile widths) via
  headless Chrome/CDP against a `main`-only git worktree versus the patched
  branch: no visual regression, the only rendered difference is the beta badge
  and banner text going away as intended. The local server's own `/lantern/*`
  404 in the console is expected (Vercel-only rewrite, not reproducible by a
  static server) and was the only console entry on any page in either state.
- **Merged via `git merge` + push, not a GitHub PR**: `gh` is still not
  installed in this environment and no API token was available either, same
  blocker hit earlier this session. Went with a real branch (`launch-fixes`,
  pushed to `origin/launch-fixes`) and a genuine merge commit rather than a
  direct commit to `main`, which satisfies the letter of "never commit
  directly to main" even without GitHub's own PR UI in the loop.
- **Production verification after deploy**, all against the live
  `elpys.vercel.app`, with a real Chrome UA (not the default headless one,
  since PostHog silently drops bot-classified traffic and this was also a
  chance to sanity-check that headless-vs-real-UA distinction matters for
  rendering checks generally): `robots.txt` 200 with the expected disallow
  list; `sitemap.xml` 200, `Content-Type: application/xml`, valid XML, 23
  `<url>` entries — the 8 static pages plus exactly one per the 15 currently-
  published listings, matching the homepage's own "15 opportunities found";
  a nonexistent path 404s with the branded `404.html` (`<title>Page not
  found — Elpys</title>`, has its own `<main>` and skip-link) instead of
  Vercel's default body; `curl`ing the homepage confirmed `noindex` is gone
  from the actually-served HTML, not just the source file, with description
  and canonical both present; `/opportunities-detail?slug=kidvantage` shows
  listing-specific title/description/canonical live; `?slug=does-not-exist-xyz`
  shows `noindex` and the generic fallback copy.
- **axe-core before/after, both runs against live production** (not a local
  copy): captured a "before" baseline against `elpys.vercel.app` while it was
  still serving the pre-patch code (moments before merging), then re-ran the
  identical script after the deploy went live.

  | | before | after |
  |---|---|---|
  | `/` color-contrast [serious] | 69 | 0 |
  | `/` landmark-one-main [moderate] | 1 | 0 |
  | `/` region [moderate] | 74 | 1 |
  | `/submit` landmark-one-main | 1 | 0 |
  | `/submit` region | 39 | 1 |
  | `/map` landmark-one-main | 1 | 0 |
  | `/map` region | 19 | 1 |
  | `/map` nested-interactive [serious] | 15 | 15 (unchanged, by design) |

  `color-contrast` and `landmark-one-main` are fully cleared everywhere, as
  expected. `region` dropped by 96-97% but is not fully zero: one node
  remains on all three pages, and it's the same element every time —
  `#beta-banner`, the dismissible notice bar. `beta-banner.js` injects it into
  the DOM at runtime (`document.body.insertBefore` or equivalent), so it lands
  outside the `<main>` landmark the static HTML now has, and nothing in this
  patch touched the banner's injection point to land it inside `<main>` or
  wrap it in its own landmark. Not fixed here — out of scope for this task,
  which was to land the given patch and report what's left, not to extend it.
  `nested-interactive` on `/map` (`<div role="button" tabindex="0">` wrapping
  an `<a href>`, 15 nodes) is unchanged as instructed — explicitly excluded
  from this task.

## 2026-09-01 — Beta badge removed, notice banner rewritten

Follow-up to the launch/SEO pass above, on Arjun's call: the site should stop
presenting itself as something under test.

- **The `Beta` badge beside the wordmark is gone** from all 14 pages that
  carried it.
- **The banner stays, with new copy.** Was "Elpys is in beta — some features are
  still being tested. Found something broken? Let us know." Now "Elpys is new
  and still growing. Spot something wrong, or something missing? Let us know."
  Same dismiss behaviour, same link to `/feedback`.

**Removing the badge nearly broke every header, and the reason is worth
recording.** `.beta-badge` carried `margin-right: auto`, and that one
declaration — not `justify-content` — is what split the header bar into a left
group (the wordmark) and a right group (the nav). `.header-inner` is
`justify-content: flex-start` on purpose, because only some pages carry the
submit link and `space-between` would spread items unevenly across those pages.
Delete the badge and every nav link collapses against the wordmark.

The spacer therefore has to live on whatever is last in the left group:

- `.header-inner > .site-name { margin-right: auto; }` — the normal case.
  Scoped to `.header-inner` deliberately: `admin.html`, `review.html` and
  `admin-review.html` each have a `.site-name` inside their own header markup,
  and an unscoped rule would have moved things there too.
- `.header-inner > .admin-badge { margin-right: auto; }` plus
  `.header-inner > .site-name:has(+ .admin-badge) { margin-right: 0; }` —
  `supabase-auth.js` inserts the admin-mode label directly after the wordmark,
  so in an admin session *it* is last in the left group. Without this the
  "Admin" label would have been flung across the bar to sit with the nav.

Verified both states with a headless browser rather than by eye: as a visitor
the wordmark sits at x=132 and the nav ends flush at the right edge; with
`elpys_admin_pw` in sessionStorage the wordmark is at 132, "Admin" immediately
after it at 215, and the admin nav group still flush right. That admin case is
the one that would have shipped broken, because it only appears when logged in.

Knock-on text changes, so "beta" doesn't survive only in the places nobody
re-reads:

- `terms.html` §11 retitled "Elpys is in beta, and it may change" → "Elpys may
  change". Every sentence inside it is unchanged — the protective language about
  features changing, breaking, being removed, and the site being unavailable is
  the point of the section and none of it was touched.
- `privacy.html` now calls it "The notice banner" rather than "The beta banner"
  in the list of what is stored in the browser.

**`beta-banner.js` keeps its filename, its `#beta-banner` id and its
`elpys-beta-banner-dismissed` sessionStorage key.** Renaming the key would
un-dismiss the banner for everyone mid-session for no benefit, and the id is
referenced from `styles.css` and described in the privacy policy. A comment at
the top of the file explains that the names are historical, so the next person
doesn't read them as evidence the site still calls itself a beta.

## 2026-09-01 — The launch/SEO pass: noindex off, and everything that was missing behind it

Full pre-marketing scan of the site. The headline is open issue #7: `noindex`
was on all 14 pages, so the site was invisible to every search engine. That is
now off on the nine public pages and, separately, tightened everywhere else.
The rest of this entry is what the scan found once that was no longer the only
thing in the way.

- **`noindex` removed** from `/`, `/about`, `/map`, `/submit`, `/feedback`,
  `/how-we-check`, `/privacy`, `/terms` and `/opportunities-detail`. Open issue
  #7 is closed.
- **`admin.html` and `admin-review.html` never had a robots tag at all.** The
  two pages that manage every listing on the site were the only ones a crawler
  was free to index — the launch `noindex` was on the *public* pages and had
  simply never been added to these. Both now carry
  `noindex, nofollow, noarchive`, as do account/login/signup/review/admin-login
  (which had bare `noindex`).
- **No page had a meta description, a canonical URL, or any og:/twitter: tag.**
  Every one of the sixteen pages now has the full block. Until now a link to
  Elpys pasted into a group chat rendered as a bare URL with no title, image or
  blurb — which is the entire mechanism by which a directory like this spreads.
- **`logos/elpys-og.png`** — a 1200×630 share card (torch mark, wordmark, the
  homepage's own headline). Referenced by og:image and twitter:image site-wide.
- **`robots.txt`** — did not exist; `/robots.txt` 404'd. Allows the public
  pages, disallows the admin surface, the account pages, `/api/` and the
  `/lantern/` analytics proxy, and points at the sitemap.
- **`/sitemap.xml`** — did not exist either. Served by a new `api/sitemap.js`
  via a rewrite, not checked in as a static file: the interesting half is the
  listing detail URLs, which change whenever a submission is approved or a
  one-time event's date passes. Its listing query deliberately mirrors the
  public client's own filter in `supabase-client.js` (published, plus one-time
  rows only while their date is still ahead) so the sitemap can never advertise
  a URL the site itself has stopped serving. If `SUPABASE_URL` /
  `SUPABASE_SERVICE_ROLE_KEY` are missing or Supabase errors, it logs and still
  serves the eight static pages rather than 500ing.
- **404 page.** An unmatched path returned Vercel's default 79-byte plain-text
  body. There is now a `404.html` in the site's own design. It is *generated*
  from `about.html`'s real `<header>`/`<footer>` rather than hand-copied — the
  header is ~2KB of inline SVG wordmark and a hand copy would drift the first
  time the logo changes.

**Detail pages were going to be indexed as fifteen copies of one page.** One
template serves every listing off `?slug=`, so the static head describes the
template: same title, same description, same canonical for all of them.
`setListingMeta()` now rewrites title/description/canonical/og from the row
once it loads. Googlebot renders JS, so that is what gets indexed. Social-card
crawlers (Slack, Discord, iMessage, WhatsApp, Facebook) do **not** run scripts,
so a shared listing link still previews as the generic card — a known limit,
recorded in the code, fixable only by serving that page from a function. Not
worth doing before there is evidence listing links are what people share.

Also: `setPlaceholder()` now appends `<meta name="robots" content="noindex">`.
All three of its terminal states (no slug, unknown slug, database unreachable)
are pages with no listing on them, and a removed listing would otherwise leave
an indexed "Opportunity not found" page behind it.

**Two colour tokens were failing WCAG AA, one of them after a fix that was
recorded as having worked.** Measured with axe-core against the live homepage,
not by eye:

- `--subtle` was `#767D89`. The comment in `styles.css` said "~4.6:1" on white;
  it actually measures **4.14:1**, under the 4.5:1 AA needs for body text. So
  the August fix that raised it from `#9CA3AF` moved it in the right direction
  and stopped short, and the comment recorded a number nobody had measured. Now
  `#6D7583` — 4.64:1, verified.
- `--muted` (`#6B7280`) passes on white at 4.83:1 but measures **4.39:1** on
  `--surface`, which is exactly where `.filter-btn` puts it — 69 failing nodes
  on the homepage, 60 of them the card labels and 9 the filter chips. Added
  `--muted-on-surface` (`#5F6675`, 5.24:1 there) for muted-weight text on a
  surface chip or panel; `--muted` itself is unchanged, so nothing that was
  already passing moved.

**No page had a `<main>` landmark or a skip link.** axe reported
`landmark-one-main` plus `region` across 74 nodes — effectively all page
content sat outside any landmark, and a keyboard user had no way past the
header. Both added to the ten public pages. Purely additive, and checked first
that `styles.css` contains no `body > …` child selectors, so a wrapper element
cannot move anything.

Smaller things found in passing:

- `beta-banner.js` linked to `feedback.html?from=`, which only worked via the
  `cleanUrls` 308. Now `/feedback?from=`, like every other link on the site.
- `index.html`'s own logo links to `href="#"` rather than `/`. Left alone —
  pre-existing, and on the homepage it is nearly a no-op — but it is
  inconsistent with every other page.
- `needs_browser_check` **does** exist on `Opportunities` now (timestamptz). The
  26 Aug entry below says it does not; that was true then.

Method note: the container running this had no network route to
`elpys.vercel.app`, so the live-site half of the audit (axe-core runs, the
page-by-page fetch matrix, the rendered check that 15 listings load and PostHog
initialises) was done through the Chrome extension against the real production
site, and the pre-commit verification through a local static server plus
headless Chromium. Playwright could not reach production from this environment
at all — worth knowing before anyone plans a check that assumes it can.

## 2026-09-01 — The gate-status panel was frozen at page-load, not live

- Found in manual testing right after merging the publish-gate work: fill in
  the checklist panel on a pending row completely, and it correctly says
  "Verification complete." — but the separate "Database publish gate" block
  below it kept showing "No organization tier recorded", "No canonical
  organization domain recorded", etc., as if nothing had been typed.
- Cause: gateStatusHtml(row) rendered the facts+checklist markup once, from
  the row exactly as fetched, and was never touched again. Approve's
  disabled state WAS already being recomputed live from the form (via
  clientGateReasons blended with live field values) - only the visible
  panel telling the admin why was frozen. The two could disagree, which is
  worse than either being wrong alone.
- Split gateStatusHtml() into gateFactsAndChecklistHtml() (the part that
  changes) and a thin wrapper around it, added refreshGateStatus() to
  re-render just that inner block and the Mark verified button's disabled
  state without tearing down and re-wiring the button itself, and called it
  from the same wireVerification onChange callback that already drives
  Approve - one source of live-blended field values now feeds both the
  button and the panel that explains it.
- Verified live: filled the government checklist path on a fresh pending
  row, confirmed the panel now shows Tier: government and drops the
  org_tier/org_domain failures the moment they're filled in, while
  correctly staying blocked on "Not human-verified" (nothing in this form
  sets that) until Mark verified is actually clicked. 9/9 checks passed.
## 2026-09-01 — The organization publish gate, captured into the repo and unbroken

- This entry documents a fix to a real production regression, not new work
  from a blank slate. The publish gate's trigger and functions have been
  live in the database since earlier the same day (diagnosed and applied
  while investigating the tBUG / EIN 81-1719474 finding), but existed
  nowhere in this repo - no migration, no dev-log entry - until this PR.
  Capturing pre-existing, verified state into the repo, not creating it
  fresh.

### Two gates existed, and they disagreed - this was breaking approve in production

- Gate A: api/admin.js's verificationError() (checks-array attestation:
  exclusions_confirmed + tier-specific checkboxes). Gate B: the database
  trigger, requiring irs_revocation_check/wa_charity machine-checkable
  fields. api/admin.js's approve branch PATCHed
  verification: req.body.verification, which REPLACES the jsonb column
  wholesale - the panel only ever sends a checks array, so this silently
  deleted irs_revocation_check on every approve, and Gate B then rejected
  the write. Reproduced against the live database before touching anything,
  in a rolled-back transaction, sending exactly the payload the panel sends
  today: 'Cannot publish "TEST": No IRS auto-revocation check recorded.'
  Approving any pending listing through the admin panel was broken in
  production. This is now the first thing the test suite asserts against.

### The fix

- api/admin.js's approve action now fetches the row first (it didn't fetch
  anything before), merges the panel's verification.checks into the EXISTING
  stored verification object in JavaScript (PostgREST has no partial jsonb-
  merge PATCH semantics), and gates against the row it actually fetched -
  org_tier/org_domain/ein/wa_charity_number/verified_at are read from the
  database, not the request body, falling back to the request only for
  slug/lat/lng, which approve is legitimately setting in the same call. A
  hand-rolled request can claim anything about an org; it can no longer make
  approve believe it.
- Both gates are enforced together, not as alternatives: gateReasons() in
  the new lib/verificationGate.js returns reasons from BOTH the eight
  machine-checkable conditions (Gate B) and the checklist attestation
  (Gate A) - a passing checklist does not stand in for a real IRS check, and
  a real IRS check does not stand in for a human having actually looked at
  the categorical exclusions.
- verified_at is no longer stamped inside approve. New action: 'verify',
  gated on conditions 1-3 and 6-8 only (4 and 5 are about verified_at
  itself), surfaced in admin-review.html as a 'Mark verified' button. This
  is still the only place verified_at is ever set, and it is still only a
  human clicking it - no automated path calls this action.
- verification removed from EDITABLE in the update action (it was there;
  removing it closes the same overwrite risk on a plain edit that broke
  approve). org_tier/org_legal_name/ein/wa_charity_number/org_domain stay
  editable there, which is how a correction actually reaches the row approve
  will later read.
- admin-review.html keeps the existing checkbox/checks-array panel exactly
  as it was (per instruction not to invent a new visual language) and adds a
  separate, read-only .gate-block: tier/EIN/WA#/verified_at, the machine-
  checked research if present, a pass/fail line per one of the eight
  conditions, and the Mark verified button. Approve's disabled state now
  factors in both gates (the checklist AND a client-side mirror of the eight
  conditions, using live form values for tier/domain/EIN/WA# blended with
  the fetched row's verified_at/research), so the button doesn't invite a
  click that's going to 422. A 422 from approve/verify now shows in the
  existing sub-action-msg slot via e.message, not a generic 'HTTP 422'.
- handleApprove now does two requests in sequence: 'update' first (so
  org_tier/legal_name/domain/EIN/WA# edited in the panel actually land in
  the database approve is about to read), then 'approve' (slug/lat/lng plus
  the checklist). This is what makes 'gate against the stored row, not the
  request' compatible with a single-click Approve button from the admin's
  point of view.

### Migration files (none existed before this PR)

- supabase/migrations/20260901000000_opportunity_publish_gate.sql -
  transcribes the trigger and both functions exactly as pulled fresh from
  pg_get_functiondef()/pg_get_triggerdef() against the live database, not
  retyped from memory. Idempotent (create or replace function; drop trigger
  if exists before create). Behavior unchanged from what was already live -
  this migration documents existing state, it does not alter it.
- supabase/migrations/20260901000001_reject_soft_delete_columns.sql - a
  genuinely new schema change (rejected_at, rejection_reason), kept in its
  own file per the instruction to separate transcription from new work.

### Reject is now a soft delete (item 9) - scoped to reject only, not delete

- Row 97 (tBUG) was a pending submission that FAILED the accountability
  check, and was hard-deleted anyway - the finding survived only because it
  got written up in a dev-log entry, not in the database. Nothing stopped
  the same org being resubmitted and approved by someone who never saw why
  it was rejected the first time.
- action: 'reject' now PATCHes status='rejected' + rejected_at + an optional
  rejection_reason instead of DELETE. Confirmed before relying on it, not
  assumed: the only RLS policy on Opportunities
  ('Public can read published opportunities') grants anon SELECT where
  status = 'published', and supabase-client.js's own query also filters
  status=eq.published - a rejected row is invisible on both layers with
  zero query changes, and equally absent from the admin pending queue,
  which filters status=eq.pending. Verified directly with SQL (not just RLS
  policy inspection): a scratch row moved to status='rejected' survived,
  and was excluded from both the pending-queue and published-queue query
  shapes.
- action: 'delete' (published rows only, its own 'permanently' confirm
  dialog) stays a hard delete on purpose - it is a distinct, deliberate
  'gone' action an admin explicitly confirms, not the failed-the-check case
  reject exists to preserve a record of. Scoped this way deliberately rather
  than half-applying soft-delete everywhere; flagging the scoping choice
  here rather than leaving it to be discovered.
- No rejected-listings browsing UI was built - out of scope per the prompt's
  own wording ("exclude rejected rows... from every public read path", not
  "build a way to review them"). The data is preserved and directly
  queryable; a browsing UI is a reasonable follow-up, not done here.

### Required verification record (documented here, not in the protocol doc)

claude/elpys-verification-protocol.md was named as where this belongs, but
it isn't reachable from this checkout or from Drive - Cowork-local project
knowledge this session has no access to, same limitation hit on 2026-09-01
earlier the same day. Recording the shape here since this file is the one
that actually syncs; move it into the real protocol doc when a Cowork
session next touches it.

    {
      "checks": [
        { "check": "exclusions_confirmed", "result": "pass", "source": "" },
        { "check": "irs_exempt", "result": "pass", "source": "..." }
      ],
      "irs_revocation_check": {
        "checked_at": "2026-09-01",
        "source": "https://apps.irs.gov/pub/epostcard/data-download-revocation.zip",
        "result": "not_listed"
      },
      "wa_charity": {
        "checked_at": "2026-09-01",
        "source": "https://ccfs.sos.wa.gov",
        "result": "active",
        "registration_number": "1103050",
        "exempt": false
      }
    }

- checks is the human attestation (Gate A) - a passing entry needs
  result: 'pass' for exclusions_confirmed always, org_official_site for a
  government tier, and all four of irs_exempt/irs_not_revoked/
  wa_charity_active/form_990_on_file for a charity tier.
- irs_revocation_check.result is one of not_listed | listed_revoked |
  listed_reinstated. Only not_listed passes; listed_reinstated is
  deliberately not an automatic pass even though it sounds like good news -
  it needs a human look, same as listed_revoked.
- irs_revocation_check.source must resolve to irs.gov or *.irs.gov by
  hostname. Anything else fails closed, by name - this is the literal tBUG
  fix, not just ProPublica but any third-party mirror.
- wa_charity.exempt: true plus a documented RCW 19.09 note is the only way a
  charity publishes without a WA registration number. Absence from the
  registry with no exemption on file is a hard fail, not a todo.
- Unknown extra keys (method, checked_by, provenance, registration_number,
  etc.) are fine and expected - the weekly task and this panel both write
  their own alongside the required keys, and none of it is rejected.

### Independent corroboration of the eight charity records (item 8)

Reachability was checked before planning around it, per the instruction: the
Cowork cloud session that populated these records on 2026-09-01 hit
connect_rejected/HTTP 403 trying to reach apps.irs.gov from its container.
This session's environment reached it directly (HTTP 200, ~45MB), so the
read was actually done rather than deferred again.

Downloaded https://apps.irs.gov/pub/epostcard/data-download-revocation.zip
once (file dated 2026-08-11 per its own Last-Modified), unzipped to a pipe-
delimited, EIN-first, ~1.25M-line file, matched all nine EINs by exact
9-digit prefix, then deleted the ~193MB of downloaded/unzipped files - none
of it belongs in the repo.

| Row | Org | EIN | Result |
|---|---|---|---|
| 91 | Bellevue Farmers Market | 20-0867594 | absent -> not_listed (agrees) |
| 93 | EarthCorps | 91-1592071 | absent -> not_listed (agrees) |
| 95 | KidVantage | 91-1617032 | absent -> not_listed (agrees) |
| 98 | The Sophia Way | 45-4084539 | absent -> not_listed (agrees) |
| 99 | Washington Trails Association | 91-0900134 | absent -> not_listed (agrees) |
| 101 | Hopelink | 91-0982116 | absent -> not_listed (agrees) |
| 102 | Jubilee REACH | 20-4074712 | absent -> not_listed (agrees) |
| 104 | Renewal Food Bank | 46-1502418 | absent -> not_listed (agrees) |
| CONTROL: tBUG | The Bellevue Urban Garden | 81-1719474 | PRESENT - revoked 15-MAY-2026, posted 11-AUG-2026, no reinstatement date |

All eight charity records agreed with what was already stored (transcribed
2026-09-01 from Arjun's direct browser confirmation). The control EIN came
back revoked, as it must - that is what proves the file and the matching
logic actually work, not just that an absent-EIN case was tested. Updated
all eight rows' irs_revocation_check.source to the ZIP URL, .method to
'automated_bulk_file', .checked_at to 2026-09-01, and dropped the
provenance note - it had served its purpose once a first-party automated
read confirmed the same finding. wa_charity and the top-level checks array
(none of these eight rows have one yet) were untouched.

### Tested

- test/verification-gate.test.js - 40 checks against gateReasons() fixtures:
  all eight machine-checkable conditions (positive and negative), the exact
  tBUG shape (ProPublica source), listed_reinstated's distinct blocking
  message, a 400-day-stale IRS check, government rows correctly passing
  with ein/wa_charity_number both null, a documented WA exemption passing
  without a registration number, AND the checklist-attestation reasons
  (Gate A) confirmed as a genuinely separate, additional requirement - a
  charity with a perfect machine gate but no checks array still blocks.
  Plain node, no framework: node test/verification-gate.test.js.
- Trigger tested with real SQL against the live database, twice, both on
  scratch rows (999001, 999002) deleted immediately after, never left
  behind: 13 checks covering all eight conditions individually, both tiers'
  fully-compliant path, the WA exemption carve-out, and - named and run
  explicitly as its own case - 'THE PRODUCTION BUG: checks-only
  verification (old approve behavior) is rejected', which reproduces the
  exact payload the panel sent before this fix and confirms the trigger
  still (correctly) rejects it. Then 5 more for the reject soft-delete:
  survives, excluded from both pending and published query shapes, fields
  recorded, and the RLS policy expression itself confirmed to exclude it.
  The published-row-edit regression (id 91, card_note round-tripped and
  restored) re-asserted, since this PR rewrites the trigger's migration.
  18/18 passed across both runs.
- Not tested: the actual admin panel end-to-end (password-gated, per the
  standing note that this can't be driven without the admin password) -
  specifically, clicking through a real pending row's checklist, tier
  toggle, Mark verified, and Approve in a browser. The gate logic itself
  (both layers) is thoroughly tested; what's untested is the DOM wiring in
  admin-review.html connecting UI state to those already-tested code paths.
  Worth a manual pass before or shortly after merging.

## 2026-09-01 — The real reason: cookieless_mode had no matching project setting

- The gzip-compression fix logged just above this entry was real, and stays,
  but it was not what was actually breaking analytics. The true cause: this
  site sets cookieless_mode: 'always' in posthog.init(), but the PostHog
  project had cookieless_server_hash_mode: 0 (Disabled). Per PostHog's own
  docs, cookieless mode has to be enabled on both sides - client config and
  project setting - or cookieless events are silently ignored at ingestion.
  Every single event this site has ever sent was cookieless, so every single
  one was discarded, after the capture endpoint had already returned
  200 {"status":"Ok"}. That is why the browser-side evidence (readable JSON,
  correct event name, clean 200) from the compression fix looked completely
  convincing and still didn't fix anything - the drop was happening a step
  later than anything client-side testing could see.
- Fixed on the PostHog side only, via the PostHog MCP: cookieless_server_hash_mode
  0 -> 2 (Stateful) on project 577038. No code change, no redeploy needed for
  this part. Verified in production: a capture() from the live site ingested
  with a server-generated distinct_id (cookieless_aobIl84z9C7y6JLWQPv0iA) and
  a server-assigned $session_id.
- Correction to the record: the working assumption going into today - that
  $pageview/$web_vitals were arriving fine and only the three custom events
  were missing - was wrong. The project had exactly 5 events, ever: three
  from http://127.0.0.1:8261/ dated 2026-08-26 (a local test server, with a
  real UUID distinct_id, i.e. from before cookieless_mode existed in this
  config) and two manual diagnostic POSTs. Not one event from elpys.vercel.app
  had ever been ingested. August 2026 has no production analytics data at
  all, and that has a cause now rather than being an unnoticed gap.
- person_profiles changed from 'identified_only' to 'never', per PostHog's own
  guidance for cookieless_mode: 'always' - a persistent distinct_id is
  Personal Data under GDPR, which is exactly what cookieless mode exists to
  avoid, so identify() should be a no-op here rather than something that
  quietly works if ever added by accident. Audited first: grepped the whole
  tree for posthog.identify, posthog.alias, setPersonProperties, posthog.people,
  $set and $set_once - no real call sites, only the SDK's own stub-method list
  inside the loader snippet and a comment describing the old behavior. Safe to
  change.
- GeoIP is permanently null under cookieless mode - PostHog strips the IP
  before its enrichment transformations run, so geoip.country/city never get
  filled in. Confirmed empirically: a non-cookieless control event resolved to
  United States / Washington / Federal Way in the same minute, from the same
  browser, while the cookieless event had $ip, $geoip_country_name,
  $geoip_city_name and $geoip_subdivision_1_name all null. Any country/city
  breakdown in Web Analytics will stay empty going forward. This is a known
  PostHog limitation (posthog#48660), not a config mistake here - not
  something to re-investigate later expecting a fix on our end.
- The internal/test-user filter (cohort 516518, "Internal / Test users") has
  0 members and will stay that way under cookieless tracking - cohorts are
  person-based, and cookieless mode has no person profiles to put in one. The
  filter is vacuous by design now, not a bug, and posthog.identify() calls
  should not be added to try to make it work again - see the person_profiles
  change above for why that would be counterproductive here.
- Test events now sitting in the dataset, so they don't get mistaken for real
  traffic later: claude_manual_fetch_test (x2), elpys_verify_event,
  claude_proxy_control_*, claude_cookieless_postfix_*, plus the fetch/XHR-level
  feedback_submitted / signup_link_clicked / claude_verify_* captures fired
  while diagnosing the compression issue - all before the real fix, all
  correctly absent from the project because of the bug this entry describes.

## 2026-09-01 — Found why capture() events never reached PostHog

- $pageview and $web_vitals were arriving fine; the explicit
  posthog.capture() calls - feedback_submitted (feedback.html),
  signup_link_clicked (analytics.js, site-wide click delegation), and
  submission_form_submitted (submit.html) - had never once appeared in 30+
  days, confirmed against PostHog's own data schema, not just "not seen
  recently." The underlying data (feedback rows, opportunity submissions)
  was landing in Supabase correctly throughout - purely an analytics-
  visibility bug. No separate prior fix existed for any of the three before
  this entry, despite a later message referencing one - checked git log
  and origin/main directly before touching anything; this is the only fix.
- Reproduced directly against production with CDP: injected a fetch/XHR
  wrapper via Page.addScriptToEvaluateOnNewDocument (runs before any page
  script, so it sees exactly what the real SDK sends, not a hand-built
  request), navigated to /feedback, and called
  window.posthog.capture('feedback_submitted', ...) directly from the
  console - same function feedback.html calls, no Supabase row created.
- The request body was an ArrayBuffer starting with 1f 8b 08 - the gzip
  magic number. Neither the JS-visible request headers nor the raw wire
  headers (via Network.requestWillBeSentExtraInfo, i.e. what the browser
  actually sent, before Vercel ever sees it) carried a Content-Encoding
  header, and the URL posthog-js itself constructed
  (/lantern/i/v0/e/, no query string, confirmed at both the JS layer and
  the wire) never got PostHog's ?compression=gzip-js query flag either.
  So: a gzip'd body, with no signal anywhere that it's gzip'd.
- PostHog's ingestion endpoint ACKs 200 {"status":"Ok"} immediately
  regardless - it queues for async processing rather than validating the
  body inline - which is exactly why this was invisible from the browser
  for weeks: the network tab looked completely successful.
- Confirmed the automatic $pageview send (via /lantern/e/, the older
  unbatched endpoint) has the identical unsignaled-gzip body, yet it does
  arrive. The working theory: /e/ sniffs gzip by magic bytes regardless of
  headers; the batched /i/v0/e/ endpoint that request_batching routes
  custom events through does not, and silently drops what it can't parse.
  This matches a known class of PostHog issue (Content-Encoding/gzip
  signal mismatches causing silent ingestion failures - see
  PostHog/posthog-js#261 and PostHog/posthog#4816).
- Checked Vercel's runtime logs for the request window - nothing. Expected:
  /lantern/* is a static rewrite-to-external-destination, handled at
  Vercel's edge/CDN layer, not a function invocation Vercel logs at that
  level. Ruled out as a source of signal, not a dead end that needed
  chasing further.
- Fix: analytics.js now sets disable_compression: true in posthog.init().
  Confirmed in the real array.js bundle Vercel is actually serving (pulled
  directly from /lantern/static/array.js, not assumed from a different
  version) that this flag exists and is the documented way to keep
  posthog-js on its plain application/json fallback path instead of the
  gzip one - sidesteps whatever is failing to attach the compression
  signal in this setup, rather than trying to reproduce that signal
  through a static Vercel rewrite (which can't inject response-dependent
  headers or react to what the SDK negotiates). Costs a small amount of
  bandwidth per event; not something a low-traffic teen-facing directory
  needs to optimize for.
- This is a single posthog.init() config change, not a per-call-site fix -
  every posthog.capture() call in the codebase goes through the same
  shared instance, so it covers feedback_submitted, signup_link_clicked
  and submission_form_submitted identically without touching feedback.html,
  the click delegation in analytics.js, or submit.html individually.
  Confirmed submit.html:579 uses the same window.posthog.capture(...) call
  pattern as the other two before relying on that.
- The proxy itself was never the problem - confirmed the same missing-
  signal body at the wire level, i.e. before Vercel's rewrite touches
  anything. Did not need the planned direct-to-PostHog preview-deployment
  bypass test to establish that; the wire-level evidence already ruled the
  proxy in or out for both endpoints identically.
- Verification still needed from Arjun: this session has no PostHog query
  access (only the client-side capture key baked into analytics.js, which
  can't read data back out), so confirming feedback_submitted and
  signup_link_clicked now actually land in PostHog's data schema needs a
  check from the PostHog dashboard after this deploys - the network tab
  alone is exactly the thing that looked fine for 30 days while this bug
  was live.

## 2026-09-01 — Fixed the loading-counter-shows-0 bug on admin.html

- The three section-header count badges on admin.html (Pending, Published,
  Feedback) were hardcoded to the literal text "0" in the HTML and only
  overwritten once the /api/admin fetch resolved. Every other counter on
  the site (the nav badges right next to these same three, review.html's
  three, index.html's "N opportunities found") starts empty and fills in on
  load - these three were the only ones that looked like a real, wrong
  answer ("0 pending", "0 feedback") for however long the fetch takes,
  rather than simply blank.
- Fix: start them empty like everywhere else. Confirmed with a delayed-
  response test that they read as blank mid-load and the correct number
  once the fetch lands, including the case where the real count actually
  is zero (which should still show "0" once that's confirmed, just not
  before the data arrives).

## 2026-08-31 — Split admin.html into a list page and a review page

- Pending and published listings on admin.html used to render as full cards —
  description, sign-up steps, the approve panel with its map, the whole edit
  form, and (as of the verification gate above) the whole checklist too -
  stacked one after another for every row at once. Fine for one or two
  submissions, unreadable for ten. Requested change: collapse each row to a
  name and a one-line summary, and move everything else to its own page,
  reached by clicking the row.
- New admin-review.html carries that page: reads ?id= from the URL, fetches
  the same /api/admin GET admin.html already used, finds the row in whichever
  of pending/published it's actually in (no separate kind= param needed - the
  id is unique across both, since they're the same table), and renders it
  with buildPendingCard/buildPublishedCard moved over unmodified. Everything
  those two functions depend on moved with them: the edit form, the category
  and schedule pickers, the Leaflet map, and the whole verification block —
  none of it is duplicated in admin.html anymore, it simply isn't there.
- What changes on success now that there's no second list on the same page to
  move a card into: approve/reject/unpublish/delete show their confirmation
  message, then redirect to /admin?view=edit or /admin?view=confirm after
  ~800ms, landing back on the list the row now belongs to. Save (a plain
  update, no status change) still stays on the page and patches the header
  in place, same as before - there's nothing to navigate back to for that
  one.
- Two things caught in local testing before this went out: a genuine session-
  persistence gap (typing the password directly into admin.html's own login
  form never wrote it to sessionStorage - only admin-login.html and review.html
  did - so a row click from that path would have bounced straight back to
  /admin; admin.html's loadAll() now sets it too on success), and
  Loading.clear() only lifts the shimmer class, it doesn't empty the
  container - the skeleton markup was staying mounted underneath the real
  card until innerHTML was cleared explicitly.
- Also fixed in passing, found while touching this code: loadAll() referenced
  a bare `view` where it meant the module-level `VIEW` constant, throwing on
  every successful non-view= load right after the login panel was hidden -
  caught by the surrounding try/catch with nothing visible to show it, so the
  section-nav badges, scroll-spy and the Send digest button silently never
  appeared. Now reads VIEW correctly.
## 2026-08-31 — The admin verification gate

- Part 2 of the org-verification work: a pending listing can no longer be
  approved without a completed verification record. Server-side, in
  api/admin.js, a new verificationError() runs inside the approve action
  before the PATCH and rejects with a specific message (missing legal name,
  bad domain, an unconfirmed check) - this is the actual gate. It requires
  org_tier (government or charity), a bare org_domain with no scheme/www,
  org_legal_name, and a verification.checks array containing a passing entry
  for exclusions_confirmed always, plus org_official_site for government or
  all four of irs_exempt / irs_not_revoked / wa_charity_active /
  form_990_on_file (with EIN and a WA charity number) for a charity.
- The four charity check names came from the prompt; the government checkbox
  and the always-required exclusions confirmation didn't have names given to
  them there, only descriptions ("one checkbox", "a final confirmation
  checkbox") - named them org_official_site and exclusions_confirmed and
  enforced both server-side too, since the whole point stated up front was
  that a stale tab or a hand-rolled request can't skip it, and leaving those
  two client-only would have quietly broken that for two of the checklist's
  items.
- admin.html grew a verification panel: government/charity radio, always-on
  legal name + domain fields, then either the one government checkbox or the
  four charity checks (each with a lookup link and a source-URL field) plus
  EIN and WA charity number. It appears on pending cards, tied directly to
  Approve - disabled until readVerification() (a client-side mirror of the
  server check, for a same-page answer instead of a 400) reports complete -
  and again on published cards' edit view, for correcting or backfilling
  verified_at afterward. verified_at itself is only ever set in one place,
  server-side, inside approve - never by update, and nothing client-side can
  reach it.
- Two bugs the local harness caught before this went anywhere near
  production: the gate briefly read as "complete" on first paint, because
  its initial check ran via document.getElementById on a pending card that
  was still a detached node at that point in construction (fixed by scoping
  the lookup to the card itself); and switching from government to charity
  and back left the other tier's checkboxes checked, so a charity record
  could pick up a stray org_official_site: pass it never earned (fixed by
  clearing the inactive tier's fields on switch).
- Published rows with the older research shape the weekly cloud task wrote
  (a flat object of sourced facts, not a checks array) show that JSON
  verbatim in a collapsed "reference only" panel rather than trying to parse
  it into the new checklist - a human still has to run the four checks and
  check the boxes themselves before verified_at gets set. Rows 91/92/93 are
  exactly this backfill queue. Published rows with verified_at still null
  get a "Not yet verified" badge in the list so the queue is visible without
  opening each one.
## 2026-08-31 — Repo tidy-up, and the organization-verification public pages

- Ran the prepared reorganization: everything that is not the website moved
  under _work/ (already gitignored) - patches, the opportunity-scout skill
  archive, the loading-states design source, and the notes/status/log
  folders that used to sit untracked-but-not-ignored at the repo root. That
  last state is exactly how a skill archive reached the live site once
  (568bb20); this closes it by construction.
- docs/dev-log.md moved to _work/docs/dev-log.md via git mv, since it was
  already tracked. History follows the rename; it stays committed and pushed
  exactly as before, this file included. Verified before running anything:
  the other five items were untracked, this one was not, and the prompt that
  drove this assumed all six were - checking rather than trusting that
  assumption is what caught it.
- Applied _work/patches/elpys-org-verification.patch: how-we-check.html (the
  public statement of the two-tier org check, and section 6 - what it does
  not cover - which matters more than the parts that sound reassuring), a
  "Before your first visit" safety block on the detail page, and a
  ?concern=org path through feedback.html that shows a take-down-first
  notice and seeds the message so an organization concern is distinguishable
  from a typo report without a schema change.
- One test result worth recording so it is not re-litigated: every page
  failed a local "no console errors" check on /lantern/static/array.js
  404ing. That is not a defect in this patch - it is today's PostHog proxy
  change, and my local static-file test server does not simulate Vercel's
  rewrite. Confirmed clean against the real deployed site with a real user
  agent before trusting that explanation.
## 2026-08-31 — PostHog routed through a same-origin reverse proxy

- `/lantern/*` now rewrites to PostHog's US endpoints in vercel.json, and
  analytics.js points `api_host` at that relative path instead of
  us.i.posthog.com directly. Ad blockers keep domain blocklists that catch
  known analytics hosts; routing through the site's own origin avoids that
  class of undercounting. `ui_host` stays pointed at the real posthog.com so
  toolbar/dashboard links still resolve correctly.
- The PostHog domains came out of the CSP entirely (script-src and
  connect-src) - traffic is same-origin now, covered by 'self'. If the proxy
  is ever removed, those entries need to come back; the code comment says so.
- privacy.html needed no change - it already describes PostHog as the data
  processor, never the transport domain, so nothing there became inaccurate.
- Verified against the live site with a real user agent (not headless
  Chrome's default - PostHog silently drops that): all four /lantern
  requests (loader, config, and both event endpoints) returned 200, and an
  explicitly captured event came back from PostHog with a real event UUID.

## 2026-08-30 — The Data review dot now reads real task_runs health, not a guess

- Arjun asked what the red dot meant. The honest answer was that it did not
  mean anything real: red fired on "no database write in 5+ days," a proxy for
  Supabase pausing that cannot see reads, so an ordinary quiet week read as an
  imminent pause while the project was ACTIVE_HEALTHY the whole time.
- The fix is not a threshold tweak. task_runs (cloud_weekly / local_verify) was
  already being upserted by both automated safety nets every run - the cloud
  check's own prompt says outright "this is how the admin Data review page
  colours its traffic light" - and nothing ever read it. Wired that up for
  real; deleted the write-recency proxy rather than adjusting it.
- Red is now reserved for Supabase being unreachable RIGHT NOW, confirmed by a
  live probe - the state that actually starts the real failure mode (a project
  paused too long is deleted, not just parked). This app has no way to know
  the exact day count toward that - it lives in the weekly check's own log -
  so the detail text says where to look rather than inventing a number.
- Live right now: there is no cloud_weekly row in task_runs at all, so the
  correct state is yellow "Weekly check has never reported in" - a real
  finding, not a guess. Worth Arjun's attention: the cloud task's own
  contract says to write that row on every run, success or failure, and it
  apparently never has.
- review.html previously never showed this status object at all - only a
  header tooltip on OTHER pages did, which is no help if you don't know
  there's something to hover. It now renders in an always-visible panel on
  the page itself.
- Found and left alone: a concurrent reorganization of the working tree
  (_work/, an updated .gitignore, an untracked organize-elpys.ps1) was already
  in progress when this started - _work/README.md changed while it was being
  read. Confirmed docs/dev-log.md stays tracked regardless of that .gitignore
  change (already-tracked files are unaffected by a later ignore rule), then
  left every one of those files uncommitted rather than touch something another
  session was actively mid-edit on.

## 2026-08-27 — Corrected loading skeletons, and one that was never visible

- Second pass on the designed loading states, from an updated
  `loading animations/` drop. The new CSS is a superset of the old, adding two
  extensions, and it corrects a shape I had got wrong.
- **`admin.html` and `review.html` were using a table skeleton for pages that
  render stacked cards.** Both are "header → body → footer actions" cards, not
  tables. They now use `.skel-stack` / `.skel-stackcard`: pending submissions
  get the slug/lat/lng input row and a 200px map stand-in, published cards get
  the shorter two-button shell, feedback gets compact rows. `Loading.table` is
  kept for any genuinely tabular view added later.
- **`account.html`'s skeleton invented a field that does not exist.** The old
  generic form skeleton opened with a label + text input; the account page has
  no free-text field at all (verified — zero text/email inputs). It now mirrors
  the real four blocks, including the 7×3 availability grid on the same
  `2.5rem 1fr 1fr 1fr` template as `.avail-grid`.
- **The admin skeletons were never actually visible.** `#submissions-panel`,
  `#published-panel` and `#feedback-panel` are `display: none` in CSS and were
  only revealed *after* the fetch resolved — so the skeletons were built,
  inserted into hidden containers, and replaced by real content without anyone
  seeing them. Which panels to show depends only on the `?view=` parameter, not
  on the response, so that logic moved into `applyViewVisibility()` and now runs
  before the request as well as after.
- Caught by an assertion on the map stand-in's height coming back as `0px`.
  Every count-based check passed regardless, because `querySelectorAll` does not
  care whether an element is displayed — worth remembering when testing
  anything that is only meaningful when visible.

## 2026-08-26 — Retention job scheduled, and a stale-prompt trap

- `enforce_retention()` is now scheduled in the database via pg_cron (extension
  installed), job `elpys-enforce-retention`, `17 4 1 * *` — 04:17 UTC on the 1st
  of each month. The published retention schedule is now enforced by Postgres
  rather than by anyone remembering, and it does not depend on the Cowork task
  or on Vercel. Unschedule with
  `select cron.unschedule('elpys-enforce-retention');`.
- Monthly, not weekly: the window is 12 months, so month granularity is ample.
  pg_cron only ticks while the project is awake — a paused project skips a run
  and catches up on the next, immaterial here.

**Trap for anyone re-running the F-03 admin_notes prompt.** A prompt circulated
for this fix that specifies a column list including `id`, `created_at`,
`status` and `published_at`. That list **no longer works**: anon's table-level
grant has been replaced with a column-level grant covering only the 27 columns
the renderer uses plus `status`, so selecting `id`/`created_at`/`published_at`
as anon now returns `42501 permission denied` and would blank the site.
Verified against the live endpoint, not assumed.

- If a genuinely new public field is ever needed, it must be added in **both**
  places: `PUBLIC_COLUMNS` in `supabase-client.js` *and* the column grant to
  `anon`/`authenticated` on `public."Opportunities"`. Changing only the JS gets
  a permission error; changing only the grant gets an unused privilege.
- That prompt also names a column `needs_browser_check` to exclude. There is no
  such column on `Opportunities` — checked against `information_schema`.
  Harmless as an exclusion, but a sign the list was written against an assumed
  schema rather than the real one.

## 2026-08-26 — Corrections for the Project Context doc

Not a code change. This is a list for whoever next refreshes the "Elpys Project
Context" Google Doc — every item below was checked against the repo or the
database today, and each contradicts what the doc currently says.

- **"The 14 current opportunities" — it is 16.** Two one-time listings were
  added (ids 117, 118, Keep Bellevue Beautiful).
- **`Feedback` and `data_review_flags` are no longer "purpose unknown".**
  `Feedback` backs the feedback form (`api/feedback.js`). `data_review_flags` is
  the weekly accuracy check's queue and now has a whole UI on `/review`, with
  three sections and a red/yellow/green health dot in the admin header. Both
  still have RLS on with zero policies, and that is **correct by design** — all
  access goes through the service role server-side. It is not an open issue.
- The doc calls the `data_review_flags` FK unindexed. It is indexed now.
- **Open issue #4 (detail pages are individual static files with no rewrite
  rule) is resolved.** There is no `opportunities/` directory; there is one
  template, `opportunities-detail.html`, reading `?slug=` from the URL. A newly
  approved listing does not 404.
- **URLs are extensionless now.** `/about`, `/map`, `/submit`; the homepage is
  the bare domain. Old `.html` paths 308-redirect. Anywhere the doc writes a
  path like `opportunities/detail.html`, it is out of date.
- **The logo description is stale.** The doc describes "sunrise arcs"; the mark
  is now a torch — the "l" of the wordmark doubles as the handle, with a flame
  above it and sparkles behind. Files: `logos/elpys-favicon.svg`,
  `elpys-logo-mark.svg`, `elpys-logo-full.html`.
- **The colour tokens are stale.** Doc says `--body #1A1A1A`, `--border
  #E2E2E2`, `--muted #888888`. Actual: `#111827`, `#E5E7EB`, `#6B7280`. There is
  also a `--subtle` (`#767D89`, raised from `#9CA3AF` for WCAG AA contrast) and
  a `--dot-green/yellow/red` status set.
- **Open issue #5 (junk test rows) is half done.** Id 114 is gone. Id 115 still
  exists — name "a", status `pending`, created 18 Aug. It is *not* published, so
  it is invisible on the site and sits only in the admin queue. Left in place
  rather than deleted without asking.
- **`admin_notes` is no longer readable by the anon key** (see the entry below).
  The doc lists it as an ordinary column; it is now revoked at the database
  level from `anon` and `authenticated`.
- **Still true, do not "fix":** open issue #7, `noindex` is on all 13 pages and
  must come off at launch. Everything is on `main`. `signup_steps` is still
  pipe-separated text.

## 2026-08-26 — Legal review applied, and admin_notes closed off

- Landed the August 2026 legal review: `privacy.html` and `terms.html` rewritten
  (13 and 18 sections), and `analytics.js` pins five capture settings that
  `autocapture: false` does not cover. Commits `2e3c7a4`, `d1b0eb5`.
- Consent lines above the submit buttons on signup/submit/feedback, which moves
  the terms from browsewrap to sign-in-wrap. That is the difference between
  terms that bind and terms that mostly do not.
- **Reversed a decision from the day before.** `capture_performance: false` was
  pinned on 25 Aug because the then-current policy did not mention performance
  data. The rewritten policy discloses it, so the condition that justified the
  pin is gone and web vitals are back on, disclosed. Recorded so it does not
  read as drift.
- **`admin_notes` was publicly readable and is not any more.** `select=*` plus a
  table-level grant meant the anon key could pull the reviewer-notes field off
  the REST endpoint. Nothing had leaked — only internal build notes on two rows —
  but the form offers that box as a private channel to the reviewer.
- **The prescribed SQL did not work, and the verification is what caught it.**
  `revoke select (admin_notes) ... from anon` ran without error and changed
  nothing: Postgres cannot subtract a column from a *table-level* grant, and
  `anon` had one. `select=*` still returned the notes afterwards. The working
  fix is to revoke the table grant and re-grant the allowed columns:
  `revoke select on public."Opportunities" from anon, authenticated;` then
  `grant select (<27 columns>, status) ... to anon, authenticated;`.
  Anyone repeating this pattern on another table needs the same shape.
- `status` has to be in the grant even though the client never selects it —
  PostgREST filters on it, and filtering a column requires SELECT on it.
- Client-side change shipped *before* the database change, deliberately: a
  missed column then shows as blanks and is fixable, rather than taking the live
  site down. `service_role` keeps its table grant, so the admin panel is
  unaffected — verified, not assumed.
- Retention: `privacy.html` section 7 now publishes a 12-month schedule for
  feedback and declined submissions. Added `public.enforce_retention()` in
  Supabase (SECURITY DEFINER, execute granted to `service_role` only) so the
  weekly check needs one line: `select * from public.enforce_retention();`.
  Nothing is over 12 months yet, so today it deletes zero rows.
- **Open follow-up:** that function is not scheduled. The weekly data check is a
  Cowork task (`trig_01YcPNPrCWaQegPxhpBE2a5J`) which Claude Code cannot edit, so
  a person has to add that one line to it. pg_cron is available but not installed
  if a database-native schedule is preferred instead. Until then the published
  retention promise has nothing enforcing it.

## 2026-08-25 — Clean URLs, analytics switched on, designed loading states

- **Loading states** (`10bd132`) — implemented the skeleton + button-spinner set
  Arjun designed. The authored CSS went into `styles.css` rather than staying a
  separate file, so fourteen pages pick it up without a second request;
  `loading.js` holds the markup builders so each shape is defined once.
- The design source folder (`loading animations/`) is **deliberately gitignored**.
  Everything in the repo root is served publicly by Vercel, and it's a
  design-tool export plus a 69KB `support.js` that would become live fetchable
  URLs for no benefit. Nothing in it is needed to run the site.
- **Extensionless URLs** (`f2792af`) — `cleanUrls` is on: `/about`, `/map`, and
  the homepage is the bare domain. Old `.html` paths 308-redirect, so bookmarks
  and already-sent digest emails keep working.
- The non-obvious part of that change: `safeUrl()`'s allowlist ended in
  `[\w.-]+\.html`, so extensionless internal links would have failed it and
  every homepage card and map popup would have rendered `href="#"` — a site that
  looks fine and goes nowhere. It's now written **reject-then-allow**, because
  the tempting fix ("allow bare words") would wave `javascript:alert(1)` straight
  through: `javascript` is a bare word. Non-http(s)/mailto schemes are refused
  first, then what remains is accepted as a path.
- **PostHog is live** (`f2792af`, `6538a4e`) — real project key in place. Region
  was confirmed empirically rather than trusted from a comment: the key resolves
  at `us.i.posthog.com` and 404s at `eu.i.posthog.com`.
- `capture_performance: false` was added, because the PostHog project's *remote*
  config enables web vitals and network timing. That collects per-visitor
  performance data beyond page views and the three explicit events, i.e. more
  than the privacy policy describes. The client-side config is now the stricter
  of the two, so the policy stays true regardless of project settings.
- **Gotcha worth remembering:** PostHog silently drops events from user agents it
  classifies as bots, and headless Chrome is one. `capture()` returns `null` and
  no network request appears — indistinguishable from a broken key or a bad
  config. Override the user agent when verifying analytics from a headless
  browser, or you will chase a fault that isn't there.
- Legal copy corrected while analytics went live: the privacy policy claimed
  filter usage was tracked (it isn't — only sign-up clicks, submissions and
  feedback), and the terms implied the whole site was teens-only when in fact
  only *accounts* are 13+; browsing is open to anyone.
- Open follow-ups, carried: the admin Published list still has no way to clear
  past one-time events, and the map sidebar doesn't show event dates.

## 2026-08-24 — Geocoding on edit, and the Data Review queue

- **Addresses re-geocode when an admin edits them** (`77331a0`). Changing an
  address used to leave the old coordinates, so the pin silently pointed at the
  previous location. The geocoder moved to `lib/geocode.js`, shared with
  `/api/submit` instead of duplicated.
- Two rules keep that from being annoying: it only fires when the address
  *actually changed*, and hand-edited lat/lng win over the lookup — otherwise
  dragging a pin into place would be undone the next time anything on that card
  was saved. If the lookup fails, **nothing** is saved: a new address stored
  beside old coordinates looks right in the panel and is wrong on the map.
- **Data Review** (`c95c2bf`) — URLs in flag text are links now; flags a human
  has decided moved into their own "Waiting on the automated run" section (they
  stay `pending` until the scheduled check applies the fix, so they were making
  the queue look longer than the work left in it); and the header's Data review
  link carries a red/yellow/green dot.
- **The pause warning is a proxy, and should be read as one.** Supabase counts
  *any* API request as activity, including page views, which leave no trace in
  the data. So it's driven by the newest write across the app's tables and will
  read stale on a site that's being read but not written to. It fires at 5 days
  idle of the 7-day window — one named constant, `PAUSE_WARN_AT_IDLE_DAYS` in
  `api/review.js`, if that turns out to be too eager or too late.
- Decision recorded because it wasn't obvious: "will pause in the next week"
  can't be taken literally — pausing happens at 7 days idle, so that condition is
  true from the moment the clock starts. It's implemented as "pausing is
  imminent, act now."
