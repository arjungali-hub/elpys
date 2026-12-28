// Serves a listing page (/<slug>) with the listing already in the HTML.
//
// Not a function of its own: vercel.json's catch-all rewrite sends /<slug> to
// /api/sitemap?listing=<slug>, whose handler passes it here (the Hobby plan's
// 12-function cap, see lib/checkpoint.js). middleware.js still runs first and
// still 404s slugs that aren't live; this file is what answers the ones that are.
//
// Why: opportunities-detail.html used to arrive empty and fetch its listing
// from Supabase in the browser. Googlebot renders that JavaScript, but its
// renderer doesn't always get a good answer from that request. Search Console
// reported live, published listings as "Excluded by 'noindex' tag" (crawled
// 2026-12-16) and then as "Soft 404" (/sophia-way and
// /kirkland-second-saturday-park-volunteers, crawled 2026-12-21), while a live
// test of the same URLs rendered the listing every time. Google's indexing
// renderer keeps its own copies of a page's scripts and requests, and when one
// of them is stale or fails, the page shows "not found" / "could not be
// loaded" and Google files a real listing as empty. Putting the row in the
// HTML removes that request from the page entirely: the page renders from what
// arrived with it.
//
// What it does to the template:
//  - <title>, description, og/twitter title + description, canonical and
//    og:url for this listing, so they're right before any script runs (and
//    for link previews, which never run scripts).
//  - The row itself as <script id="listing-data" type="application/json">.
//    opportunities-detail.html renders from it and only falls back to the
//    old browser-side fetch when it's missing.
//  - ?v=<commit> on the page's own scripts and stylesheet, so a renderer that
//    cached last week's supabase-client.js can't pair it with this week's page
//    (Google recommends content fingerprinting for exactly this).
//
// Fails open. If Supabase can't be reached, the plain template is served, as
// before this file existed, and the page does its own fetch. That answer is a
// 503, which browsers show like any other page. It has to be: Vercel's CDN only
// goes on serving its last good copy when a refresh fails with a 5xx. A 200 here
// made it drop that copy, so every visitor waited out the timeout. It also tells
// Google to come back later instead of filing a listing as empty. A slug Supabase
// says isn't live gets the real 404 page (middleware.js normally catches those
// first; this is the backstop when its slug list was unavailable).

const fs = require('fs');
const path = require('path');
const { SITE_URL } = require('./siteUrl');

// MUST match PUBLIC_COLUMNS in supabase-client.js (test/listing-page.test.js
// checks). Same reasons for what's left out: see the comment there.
const PUBLIC_COLUMNS = [
  'name', 'description', 'long_description', 'category',
  'age_display', 'age_min', 'age_condition', 'age_filter',
  'when', 'where', 'address', 'lat', 'lng', 'approx',
  'signup_link', 'signup_label', 'signup_steps', 'section', 'slug',
  'live_url', 'card_note', 'website', 'contact_email', 'contact_phone',
  'schedule', 'opportunity_type', 'event_date',
  'cover_image_url', 'gallery_image_urls', 'photo_credit', 'cover_thumb_url',
].join(',');

// Short on purpose: past this the visitor gets the plain page (which fetches
// for itself) rather than a longer wait. The function runs in iad1 and the
// database is in us-east-2, so a normal answer takes tens of milliseconds.
const FETCH_TIMEOUT_MS = 1500;
// After a failed lookup, how long this instance answers straight away without
// trying again, so an outage doesn't cost every visitor the full timeout.
const PAUSE_MS = 30 * 1000;
const outage = { until: 0 };

// The page's own files that get ?v=. Anything not listed (CDN scripts, fonts,
// logos) is left exactly as written.
const VERSIONED_FILES = [
  'styles.css', 'analytics.js', 'supabase-client.js', 'beta-banner.js',
  'mini-map.js', 'supabase-auth.js', 'loading.js', 'api-fetch.js',
];

// The Bellevue calendar day - must match api/sitemap.js's todayIso()
// (which middleware.js's list comes from) and supabase-client.js's _todayIso().
function pacificToday(now) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(now || new Date());
  } catch (_) {
    return new Date((now ? now.getTime() : Date.now()) - 8 * 3600 * 1000).toISOString().slice(0, 10);
  }
}

// Same question middleware.js and api/sitemap.js ask ("is this listing live
// right now?"), for one slug.
function rowUrl(base, slug, today) {
  const b = base.endsWith('/') ? base : base + '/';
  const rest = b.endsWith('/rest/v1/') ? b : b + 'rest/v1/';
  return rest + 'Opportunities'
    + '?status=eq.published'
    + '&slug=eq.' + encodeURIComponent(slug)
    + '&or=(opportunity_type.eq.recurring,event_date.gte.' + today + ')'
    + '&select=' + PUBLIC_COLUMNS
    + '&limit=1';
}

// Resolves the row, or null when there's no live listing by that slug.
// Rejects when the database couldn't be asked.
async function fetchRow(slug, opts) {
  const o = opts || {};
  const base = o.supabaseUrl || process.env.SUPABASE_URL;
  const key = o.supabaseKey || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error('Supabase env vars missing');
  const doFetch = o.fetch || fetch;
  if (process.env.VERCEL_ENV === 'preview') { // TEMP drill
    const m = Math.floor(Date.now() / 60000) % 10;
    if (m === 2 || m === 3) await new Promise((_, no) => setTimeout(() => no(new Error('drill: timed out')), 1500));
    if (m === 4 || m === 5) throw new Error('drill: Supabase down');
  }
  const r = await doFetch(rowUrl(base, slug, pacificToday(o.now)), {
    headers: { apikey: key, Authorization: 'Bearer ' + key },
    signal: timeoutSignal(o.timeoutMs || FETCH_TIMEOUT_MS),
  });
  if (!r.ok) throw new Error('Supabase returned ' + r.status);
  const rows = await r.json();
  return Array.isArray(rows) && rows.length && rows[0] && rows[0].slug === slug ? rows[0] : null;
}

function timeoutSignal(ms) {
  try {
    if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) return AbortSignal.timeout(ms);
  } catch (_) { /* fall through */ }
  return undefined;
}

function escAttr(value) {
  return String(value).replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

// JSON that is safe inside a <script> element: no "</script>", no "<!--",
// and the two line separators JavaScript used to choke on.
function jsonForScript(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

// The same trim setListingMeta() in opportunities-detail.html applies, so the
// server and the page agree and nothing changes when the script runs.
function metaDescription(row) {
  let desc = String(row.description || '').replace(/\s+/g, ' ').trim();
  if (desc.length > 160) desc = desc.slice(0, 157).replace(/\s+\S*$/, '') + '…';
  return desc || 'A verified volunteer opportunity for teens.';
}

// Each replacement must find its target exactly once; a template edit that
// moves one is a test failure, not a silently half-filled page.
function replaceOnce(html, pattern, replacement, label) {
  let hits = 0;
  const out = html.replace(pattern, (...m) => {
    hits++;
    return typeof replacement === 'function' ? replacement(...m) : replacement;
  });
  if (hits !== 1) throw new Error('listing page template: expected one ' + label + ', found ' + hits);
  return out;
}

function versionAssets(html, version) {
  if (!version) return html;
  const names = VERSIONED_FILES.map(f => f.replace(/[.]/g, '\\.')).join('|');
  const re = new RegExp('((?:src|href)=")(' + names + ')(")', 'g');
  return html.replace(re, '$1$2?v=' + encodeURIComponent(version) + '$3');
}

function renderListing(template, row, opts) {
  const o = opts || {};
  const url = SITE_URL + '/' + encodeURIComponent(row.slug);
  const title = escAttr(String(row.name || 'Volunteer opportunity') + ' — Elpys');
  const desc = escAttr(metaDescription(row));

  let html = template;
  html = replaceOnce(html, /<title>[^<]*<\/title>/g, '<title>' + title + '</title>', '<title>');
  html = replaceOnce(html, /<meta name="description" content="[^"]*">/g,
    '<meta name="description" content="' + desc + '">\n' +
    '  <link rel="canonical" href="' + escAttr(url) + '">', 'meta description');
  html = replaceOnce(html, /<meta property="og:title" content="[^"]*">/g,
    '<meta property="og:title" content="' + title + '">\n' +
    '  <meta property="og:url" content="' + escAttr(url) + '">', 'og:title');
  html = replaceOnce(html, /<meta property="og:description" content="[^"]*">/g,
    '<meta property="og:description" content="' + desc + '">', 'og:description');
  html = replaceOnce(html, /<meta name="twitter:title" content="[^"]*">/g,
    '<meta name="twitter:title" content="' + title + '">', 'twitter:title');
  html = replaceOnce(html, /<meta name="twitter:description" content="[^"]*">/g,
    '<meta name="twitter:description" content="' + desc + '">', 'twitter:description');
  // Before supabase-client.js, so the <head> script after it can read it.
  html = replaceOnce(html, /<script src="supabase-client\.js"><\/script>/g,
    '<script id="listing-data" type="application/json">' + jsonForScript(row) + '</script>\n' +
    '  <script src="supabase-client.js"></script>', 'supabase-client.js script');
  return versionAssets(html, o.version);
}

let templateCache = null;
let notFoundCache = null;
function readSiteFile(name) {
  return fs.readFileSync(path.join(process.cwd(), name), 'utf8');
}

function assetVersion() {
  const sha = process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || '';
  return sha ? sha.slice(0, 12) : '';
}

function validSlug(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 200 && !/[\/\\\s<>"']/.test(value);
}

async function handler(req, res, deps) {
  const d = deps || {};
  const slug = req.query && req.query.listing;
  const read = d.readSiteFile || readSiteFile;
  const template = d.template || templateCache || (templateCache = read('opportunities-detail.html'));
  const version = d.version !== undefined ? d.version : assetVersion();

  res.setHeader('Content-Type', 'text/html; charset=utf-8');

  const sendTemplate = (status, reason) => {
    // The page as it was before this file: it fetches its own listing.
    console.error('listing page: serving the plain template —', reason);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(status).send(versionAssets(template, version));
  };

  if (!validSlug(slug)) {
    const notFound = d.notFound || notFoundCache || (notFoundCache = read('404.html'));
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
    return res.status(404).send(notFound);
  }

  const pause = d.outage || outage;
  if (Date.now() < pause.until) return sendTemplate(503, 'a lookup failed moments ago');
  let row;
  try {
    row = await fetchRow(slug, d);
  } catch (err) {
    pause.until = Date.now() + PAUSE_MS;
    return sendTemplate(503, (err && err.message) || String(err));
  }

  if (!row) {
    const notFound = d.notFound || notFoundCache || (notFoundCache = read('404.html'));
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
    return res.status(404).send(notFound);
  }

  let html;
  try {
    html = renderListing(template, row, { version });
  } catch (err) {
    // A bug in this file or the template, not an outage: it would not pass on
    // its own, so it must not turn every listing into a 503.
    return sendTemplate(200, (err && err.message) || String(err));
  }
  // A minute at the CDN, then served stale for up to ten while it refreshes,
  // and for up to a day if a refresh fails (Vercel's CDN honours all three on
  // function responses). Most visits never wait on the database. An edit shows
  // within about ten minutes at worst. An unpublished listing doesn't depend on
  // this at all: middleware.js runs before the cache on every request and 404s
  // it as soon as its own slug list has caught up.
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=600, stale-if-error=86400');
  return res.status(200).send(html);
}

module.exports = handler;
module.exports.renderListing = renderListing;
module.exports.fetchRow = fetchRow;
module.exports.rowUrl = rowUrl;
module.exports.versionAssets = versionAssets;
module.exports.jsonForScript = jsonForScript;
module.exports.metaDescription = metaDescription;
module.exports.PUBLIC_COLUMNS = PUBLIC_COLUMNS;
