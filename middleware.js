// Vercel Edge Middleware — runs ahead of static file serving, for every
// request whose path matches `config.matcher` below.
//
// admin-approve.html, admin-review.html and review.html are the admin
// surface. No admin data loads without the password (each has its own inline
// login form backed by lib/adminAuth.js's checkAdminPassword, unchanged by
// this file), but without this the page SHELL — and the fact that an admin
// system exists at these URLs at all — would be visible to anyone. This sends
// an unauthenticated request to /admin-login (which is linked publicly from
// /login anyway) before any of that HTML ships, with ?next= so a successful
// sign-in lands back on the page that was asked for.
//
// /admin-feedback, /admin-edit and /admin-features are vercel.json rewrites onto
// admin-approve.html (the page picks its view from the path), so they need
// the same gate as /admin-approve itself. If a future rewrite adds another
// alias for a gated page, it needs to go in this matcher too, or it silently
// bypasses this whole file.
//
// They are flat (/admin-feedback), not nested (/admin/feedback), for a
// reason that is not cosmetic: admin-approve.html references styles.css and
// loading.js RELATIVELY, so under a nested path the browser resolves them
// against the parent folder and requests e.g. /admin/styles.css — which does
// not exist, gets swallowed by the catch-all slug rewrite, and comes back as
// HTML. The page then loads with no CSS and a "Loading is not defined"
// ReferenceError. Verified on a preview deployment. Keep these flat.
//
// admin-login.html is deliberately NOT in the matcher. It has no admin data
// on it at all, and gating it would make it impossible for anyone —
// including the real admin — to ever obtain the session cookie this
// middleware checks for. It is the one door that has to stay open so the
// others can be closed: log in there first, then the admin pages all become
// reachable.
//
// The cookie is set by api/admin-login.js, api/admin.js and api/review.js on
// a successful password check — see adminSessionCookie() in
// lib/adminAuth.js, which signs it with HMAC-SHA256 using ADMIN_PASSWORD as
// the key. Verified here with the Web Crypto API rather than Node's crypto
// module, because the Edge runtime doesn't have the latter. The two
// implementations must be changed together if either ever is.
//
// A bug in this file can only make these pages unreachable or (if the check
// is ever loosened incorrectly) publicly loadable again — it does not touch
// checkAdminPassword or the data endpoints, so it cannot by itself expose
// admin data. Losing this file entirely is a visibility regression, not a
// security one.

const COOKIE_NAME = 'elpys_admin_session';

function getCookie(request, name) {
  const header = request.headers.get('cookie') || '';
  const parts = header.split(';');
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return null;
}

async function hmacHex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function constantTimeStringEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hasValidSession(request) {
  const secret = process.env.ADMIN_PASSWORD;
  if (!secret) return false;

  const raw = getCookie(request, COOKIE_NAME);
  if (!raw) return false;

  const dot = raw.indexOf('.');
  if (dot === -1) return false;
  const exp = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  if (!/^\d+$/.test(exp)) return false;
  if (Date.now() > Number(exp)) return false;

  const expected = await hmacHex(secret, exp);
  return constantTimeStringEqual(expected, sig);
}

// The gated paths, normalised the same way `path` is below (.html and trailing
// slash stripped). Every one of them is also a single segment, so the slug
// check has to know to leave them alone — without this it would try to resolve
// each as a listing, fail, and 404 the admin surface before the session check
// ever ran.
const ADMIN_PATHS = new Set([
  '/admin-feedback', '/admin-edit', '/admin-features', '/admin-approve',
  '/admin-review', '/review', '/analytics-review',
]);

// ── Real 404s for listing URLs that don't exist ───────────────────────────────
//
// vercel.json's catch-all rewrite sends ANY single-segment path that isn't a
// reserved name to opportunities-detail.html. That is what makes /earthcorps
// work — and it also means a URL for a listing that does not exist returns
// HTTP 200 with the detail template, only becoming "Opportunity not found"
// after JavaScript runs. A 200 that says "not found" is a soft 404: Google
// reports it, 404.html becomes unreachable for a mistyped URL, and — the case
// that actually bites — every listing ever unpublished leaves a permanent 200
// behind it, including the one-time events that drop off the site the day
// after they happen, on URLs the sitemap told Google to crawl.
//
// So: resolve the slug here, before the rewrite, and serve a real 404 for
// anything that isn't a live listing.
//
// The filter itself lives in api/sitemap.js, which serves both sitemap.xml and
// the list used here. It MUST match the one in supabase-client.js — published,
// plus one-time rows only while their (Pacific) date is still ahead. Both
// answer the same question ("is this listing live right now?") and a
// disagreement between them is exactly the bug this is fixing.
//
// The list comes from /api/sitemap?slugs=1 on this same deployment, which
// Vercel's CDN caches, not from Supabase directly. A live trip to Supabase
// from a cold edge instance is 0.5-1s on a good day, and when it went slow the
// visitor used to wait through two 2.5s attempts before the page even started,
// on every request until one got through. (That endpoint is under /api/, which
// `config.matcher` never matches, so this cannot call itself.)
const SLUG_TTL_MS = 60 * 1000;
// The most a visitor ever waits for this check, in total.
const SLUG_BUDGET_MS = 800;
// After a failed or too-slow lookup, how long this instance goes without
// making anyone else wait for one.
const SLUG_PAUSE_MS = 30 * 1000;
// Hard stop for the lookup itself, which outlives the visitor's wait.
const SLUG_FETCH_MS = 6000;

// slugs: Set or null. at: when the list was read from Supabase (not when this
// instance received it). pausedUntil: see SLUG_PAUSE_MS. inflight: one lookup
// per URL, shared by every request waiting on it.
const slugState = { slugs: null, at: 0, pausedUntil: 0, inflight: new Map() };

let DBG = []; // TEMP preview diagnostics, reverted before merge
async function loadSlugs(request, confirm) {
  const url = new URL('/api/sitemap?slugs=1', request.url);
  // A new address each minute, so the CDN cannot answer with an old copy.
  if (confirm) url.searchParams.set('fresh', String(Math.floor(Date.now() / 60000)));

  const headers = {};
  // Previews sit behind Vercel's login, and this request has to get through it
  // too. Production has no such login, so visitors' cookies are not forwarded.
  if (process.env.VERCEL_ENV === 'preview') {
    const login = getCookie(request, '_vercel_jwt');
    if (login) headers.cookie = '_vercel_jwt=' + login;
  }

  const t0 = Date.now(); // TEMP
  const r = await fetch(url, { headers, signal: timeoutSignal(SLUG_FETCH_MS) });
  DBG.push({ confirm, cache: r.headers.get('x-vercel-cache'), id: r.headers.get('x-vercel-id'), age: r.headers.get('age'), status: r.status, ms: Date.now() - t0 }); // TEMP
  const cache = 'cache ' + (r.headers.get('x-vercel-cache') || 'unknown');
  let body = null;
  try { body = await r.json(); } catch (_) { /* not our JSON, handled below */ }
  if (!r.ok) {
    throw new Error((body && body.step === 'supabase' ? 'Supabase step: ' + body.error : 'CDN endpoint step')
      + ' (HTTP ' + r.status + ', ' + cache + ')');
  }
  if (!body || !Array.isArray(body.slugs) || !body.slugs.length || !Number.isFinite(body.at)) {
    throw new Error('CDN endpoint step: not a slug list (HTTP ' + r.status + ', ' + cache + ')');
  }
  return body;
}

// AbortSignal.timeout is present in the edge runtime, but this file also runs in
// the test harness and in older Node, so fall back rather than throw.
function timeoutSignal(ms) {
  try {
    if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) return AbortSignal.timeout(ms);
    const c = new AbortController();
    setTimeout(() => c.abort(), ms);
    return c.signal;
  } catch (_) {
    return undefined;
  }
}

function logUnavailable(reason, startedAt) {
  console.error('middleware: slug list unavailable —', reason
    + '; ' + (Date.now() - startedAt) + ' ms; region ' + (process.env.VERCEL_REGION || 'unknown'));
}

// Starts a lookup, or joins the one already running. Never rejects: resolves
// true once slugState holds the answer, false if the lookup failed. Handed to
// waitUntil so it can finish after the visitor's response has gone.
function refreshSlugs(request, context, confirm) {
  const running = slugState.inflight.get(confirm);
  if (running) return running;

  const startedAt = Date.now();
  const lookup = loadSlugs(request, confirm)
    .then(body => {
      // The two kinds of lookup can finish out of order; keep the newer list.
      if (body.at >= slugState.at) {
        slugState.slugs = new Set(body.slugs);
        slugState.at = body.at;
      }
      slugState.pausedUntil = 0;
      return true;
    })
    .catch(err => {
      slugState.pausedUntil = Date.now() + SLUG_PAUSE_MS;
      logUnavailable((err && err.name === 'TimeoutError' ? 'CDN endpoint step: ' : '') + (err && err.message), startedAt);
      return false;
    })
    .finally(() => { slugState.inflight.delete(confirm); });
  slugState.inflight.set(confirm, lookup);
  if (context && typeof context.waitUntil === 'function') context.waitUntil(lookup);
  return lookup;
}

// Waits for a lookup, but only until `deadline`. Resolves false when the answer
// did not come in time; the lookup carries on and serves later requests.
async function waitForSlugs(lookup, startedAt, deadline) {
  let timer;
  const gaveUp = new Promise(resolve => {
    timer = setTimeout(() => resolve('late'), Math.max(0, deadline - Date.now()));
  });
  const result = await Promise.race([lookup, gaveUp]);
  clearTimeout(timer);
  if (result !== 'late') return result;
  // Several requests can give up on the same lookup; one log line is enough.
  if (Date.now() >= slugState.pausedUntil) {
    slugState.pausedUntil = Date.now() + SLUG_PAUSE_MS;
    logUnavailable('CDN endpoint step: no answer within the ' + SLUG_BUDGET_MS + ' ms budget', startedAt);
  }
  return false;
}

// Is this slug a live listing? true, false, or null when it cannot be known in
// time.
//
// A listing on the list never waits: an old copy is good enough to say yes, and
// a refresh runs behind the response. Saying NO needs a list under a minute
// old. The CDN may hand over a copy up to a day old (that is what keeps the
// site quick while Supabase is down), and a listing approved since then is
// missing from it, so trusting it would 404 a real, just-published page.
async function isLiveSlug(slug, request, context) {
  const startedAt = Date.now();
  const deadline = startedAt + SLUG_BUDGET_MS;
  const isFresh = () => Date.now() - slugState.at < SLUG_TTL_MS;
  const isPaused = () => Date.now() < slugState.pausedUntil;

  if (!slugState.slugs) {
    if (isPaused()) return null;
    if (!(await waitForSlugs(refreshSlugs(request, context, false), startedAt, deadline))) return null;
  }
  if (slugState.slugs.has(slug)) {
    if (!isFresh() && !isPaused()) refreshSlugs(request, context, false);
    return true;
  }
  if (isFresh()) return false;

  if (isPaused()) return null;
  if (!(await waitForSlugs(refreshSlugs(request, context, true), startedAt, deadline))) return null;
  return slugState.slugs.has(slug);
}

export const config = {
  matcher: [
    '/admin-feedback', '/admin-edit', '/admin-features', '/admin-approve', '/admin-approve.html',
    '/admin-review', '/admin-review.html',
    '/review', '/review.html',
    '/analytics-review', '/analytics-review.html',
    // Public — present only for the query-stripping redirect below, never gated.
    '/opportunities-detail', '/opportunities-detail.html',
    '/opportunities/detail', '/opportunities/detail.html',
    // Public — every path the catch-all slug rewrite would swallow, so an
    // unknown listing can be given a real 404 before the rewrite runs.
    //
    // KEEP THIS EXCLUSION LIST IDENTICAL to the one in vercel.json's catch-all
    // rewrite. They describe the same set from opposite ends: that one says
    // "rewrite these to the detail page", this one says "check these are real
    // listings first". A name added to one and not the other either 404s a
    // real page or lets a soft 404 back through.
    '/:slug((?!(?:api|admin-login|admin-review|admin-feedback|admin-edit|admin-features|admin-approve|analytics-review|review|login|signup|submit|feedback|how-we-check|map|opportunities-detail|privacy|terms|about|account|index|404|analytics\\.js|api-fetch\\.js|beta-banner\\.js|loading\\.js|middleware\\.js|mini-map\\.js|supabase-auth\\.js|supabase-client\\.js|styles\\.css|robots\\.txt|sitemap\\.xml|favicon\\.ico|logos)$)[^/]+)',
  ],
};

// Shared by the slug check and the admin gate, so the two 404s are the same
// page. Self-fetched from this deployment rather than duplicated here, so it
// cannot drift from 404.html.
async function notFound(request) {
  const page = await fetch(new URL('/404.html', request.url));
  return new Response(await page.text(), {
    status: 404,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}

export default async function middleware(request, context) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\.html$/, '').replace(/\/$/, '') || '/';

  // ── Public: old listing URLs → clean /<slug>, query dropped ───────────────
  // Deliberately before the auth gate: these are public pages and must never
  // be gated.
  if (path === '/opportunities-detail' || path === '/opportunities/detail') {
    const slug = url.searchParams.get('slug');
    if (slug) {
      return Response.redirect(new URL('/' + encodeURIComponent(slug), url.origin), 308);
    }
    // No slug. The legacy /opportunities/detail path has no page of its own,
    // so send it to the real one; bare /opportunities-detail IS a real page
    // (its own "no opportunity specified" state), so let it through.
    if (path === '/opportunities/detail') {
      return Response.redirect(new URL('/opportunities-detail', url.origin), 308);
    }
    return;
  }

  // ── Public: is this single-segment path a live listing? ───────────────────
  //
  // MUST come before the admin gate. Every listing page is public; falling
  // through to the gate would 404 all fifteen of them for signed-out visitors,
  // which is every visitor. Both branches below return explicitly for that
  // reason — there is no path from here into the gate.
  const segments = path.split('/').filter(Boolean);
  const isAdminPath = ADMIN_PATHS.has(path);
  if (!isAdminPath && segments.length === 1) {
    // decodeURIComponent throws URIError on a malformed escape ("/%"), which
    // would turn a junk URL into a 500 from the middleware itself. A path that
    // cannot even be decoded is not a listing.
    let candidate = null;
    try { candidate = decodeURIComponent(segments[0]); } catch (e) { /* leave null */ }
    if (candidate === null) return notFound(request);

    // Fail OPEN. If the list is unreachable or too slow (null), let the
    // request through to the rewrite exactly as before — a soft 404 on a
    // bad URL is a nuisance, a hard 404 on every real listing during a blip is
    // an outage.
    // TEMP preview diagnostics, reverted before merge
    if (process.env.VERCEL_ENV === 'preview') {
      const mode = request.headers.get('x-debug-slugs');
      if (mode && mode.includes('cold')) { slugState.slugs = null; slugState.at = 0; slugState.pausedUntil = 0; slugState.inflight.clear(); DBG = []; }
      if (mode && mode.includes('state')) {
        const t = Date.now(); const live = await isLiveSlug(candidate, request, context);
        return Response.json({ live, waited: Date.now() - t, listAge: slugState.at && Date.now() - slugState.at, paused: slugState.pausedUntil > Date.now(), region: process.env.VERCEL_REGION || null, lookups: DBG });
      }
    }
    if (await isLiveSlug(candidate, request, context) === false) {
      return notFound(request);
    }
    return;
  }

  // ── Admin surface: gate ───────────────────────────────────────────────────
  if (!(await hasValidSession(request))) {
    const login = new URL('/admin-login', url.origin);
    login.searchParams.set('next', path + url.search);
    return Response.redirect(login, 302);
  }
}
