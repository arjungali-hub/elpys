// Serves /sitemap.xml (see the rewrite in vercel.json).
//
// Generated rather than checked in because the interesting half of the sitemap
// is the listing detail pages, and those change every time a submission is
// approved or a one-time event's date passes. A static file would be wrong
// within a week and nobody would notice.
//
// The listing query deliberately mirrors the public client's own filter in
// supabase-client.js: published rows, plus one-time rows only while their date
// is still in the future. A sitemap should never advertise a URL the site
// itself has stopped showing.
//
// Also serves /api/sitemap?slugs=1: the same live listings as JSON, for
// middleware.js to check listing URLs against. It lives here because the Hobby
// plan allows 12 functions and the site uses all 12, and so that both answers
// come from one query.

const checkpoint = require('../lib/checkpoint');
const listingPage = require('../lib/listingPage');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const { SITE_URL: SITE } = require('../lib/siteUrl');

// Everything that exists whether or not the database answers. `changefreq` and
// `priority` are hints only — Google ignores both — but they cost nothing and
// other crawlers still read them.
const STATIC_PAGES = [
  { loc: '/',              changefreq: 'daily',   priority: '1.0' },
  { loc: '/map',           changefreq: 'daily',   priority: '0.9' },
  { loc: '/about',         changefreq: 'monthly', priority: '0.7' },
  { loc: '/how-we-check',  changefreq: 'monthly', priority: '0.7' },
  { loc: '/submit',        changefreq: 'monthly', priority: '0.6' },
  { loc: '/feedback',      changefreq: 'yearly',  priority: '0.3' },
  { loc: '/privacy',       changefreq: 'yearly',  priority: '0.3' },
  { loc: '/terms',         changefreq: 'yearly',  priority: '0.3' },
];

function xmlEscape(value) {
  return String(value).replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
  }[ch]));
}

// The Bellevue calendar day, not UTC's - must match supabase-client.js's
// _todayIso() exactly.
//
// UTC runs 7-8 hours ahead of Pacific, so a UTC cutoff drops a one-time listing
// from the sitemap and from middleware.js's 404 check while the site is still
// showing its card - the listing 404s from about 5pm on its own event day,
// which is exactly when someone would be checking the details.
function todayIso() {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date());
  } catch (_) {
    // No timezone database. UTC-8 errs toward keeping a listing live an hour
    // longer during DST, never toward 404ing one that is still on.
    return new Date(Date.now() - 8 * 3600 * 1000).toISOString().slice(0, 10);
  }
}

// Throws on any failure, so each caller decides what a failure looks like.
async function fetchSlugs(signal) {
  if (!SUPABASE_URL || !SUPABASE_KEY) throw new Error('env vars missing');

  const base = SUPABASE_URL.endsWith('/') ? SUPABASE_URL : SUPABASE_URL + '/';
  const url = base + 'Opportunities'
    + '?status=eq.published'
    + '&select=slug,published_at'
    + '&or=(opportunity_type.eq.recurring,event_date.gte.' + todayIso() + ')'
    + '&order=slug.asc';

  const r = await fetch(url, {
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY },
    signal
  });
  if (!r.ok) throw new Error('Supabase returned ' + r.status);
  const rows = await r.json();
  if (!Array.isArray(rows)) throw new Error('Supabase returned something other than a list');
  return rows.filter(row => row && row.slug);
}

// { at, slugs }: `at` is when Supabase was read, so middleware.js can tell how
// old a cached copy is.
//
// Fresh for a minute; after that the CDN hands over the old copy at once and
// refreshes it behind the response, for up to a day. stale-if-error does the
// same when the refresh fails. Both depend on a failure being a 5xx: a 200 with
// an empty list would be cached and would 404 every listing on the site, which
// is why no rows at all counts as a failure too.
async function sendSlugs(res) {
  const startedAt = Date.now();
  try {
    // TEMP preview outage drill, reverted before merge: minutes x5-x6 of every
    // ten hang, x7-x9 fail at once.
    if (process.env.VERCEL_ENV === 'preview') {
      const m = Math.floor(Date.now() / 60000) % 10;
      if (m === 2 || m === 3) await new Promise((_, no) => setTimeout(() => no(new Error('drill: timed out')), 4000));
      if (m === 4 || m === 5) throw new Error('drill: Supabase down');
    }
    const slugs = (await fetchSlugs(AbortSignal.timeout(4000))).map(row => row.slug);
    if (!slugs.length) throw new Error('Supabase returned no live listings');
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=86400, stale-if-error=86400');
    return res.status(200).json({ at: startedAt, slugs });
  } catch (err) {
    const error = (err && err.message) || 'unknown error';
    console.error('slug list: ' + error + ' after ' + (Date.now() - startedAt) + ' ms');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({ step: 'supabase', error });
  }
}

module.exports = async function handler(req, res) {
  // /api/checkpoint (vercel.json rewrites it here): the redirect back after
  // Vercel's security check. See lib/checkpoint.js for why it lives here.
  if (req.query && req.query.checkpoint === '1') return checkpoint(req, res);
  // /<slug> (vercel.json's catch-all rewrites it here): a listing page with
  // its listing already in the HTML. See lib/listingPage.js. Before ?slugs, so
  // a query string on a listing's own URL can't turn it into something else.
  if (req.query && typeof req.query.listing === 'string') return listingPage(req, res);
  if (req.query && req.query.slugs === '1') return sendSlugs(res);

  // A failure must not take the sitemap down: the static half is still worth
  // serving.
  let listings = [];
  let complete = false;
  try {
    listings = await fetchSlugs();
    complete = true;
  } catch (err) {
    console.error('sitemap: listing fetch failed', err);
  }

  const today = todayIso();
  const urls = [
    ...STATIC_PAGES.map(p =>
      '  <url>\n' +
      '    <loc>' + SITE + p.loc + '</loc>\n' +
      '    <lastmod>' + today + '</lastmod>\n' +
      '    <changefreq>' + p.changefreq + '</changefreq>\n' +
      '    <priority>' + p.priority + '</priority>\n' +
      '  </url>'
    ),
    ...listings.map(row =>
      '  <url>\n' +
      '    <loc>' + SITE + '/' + xmlEscape(encodeURIComponent(row.slug)) + '</loc>\n' +
      '    <lastmod>' + (row.published_at ? String(row.published_at).slice(0, 10) : today) + '</lastmod>\n' +
      '    <changefreq>weekly</changefreq>\n' +
      '    <priority>0.8</priority>\n' +
      '  </url>'
    ),
  ];

  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.join('\n') + '\n' +
    '</urlset>\n';

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  // An hour of CDN caching: crawlers re-fetch far more often than listings
  // change, and a stale-by-an-hour sitemap costs nothing. One missing every
  // listing does, so that is never kept.
  res.setHeader('Cache-Control', complete ? 'public, max-age=0, s-maxage=3600' : 'no-store');
  return res.status(200).send(xml);
};
