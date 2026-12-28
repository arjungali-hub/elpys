// Is this URL a live listing? Two halves, run against the real files with a
// fake network:
//  1. api/sitemap.js ?slugs=1: the list, and what it answers when Supabase fails.
//  2. middleware.js: never makes a visitor wait long for that list, never 404s a
//     real listing, still 404s a URL that isn't one.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

process.env.SUPABASE_URL = 'https://example.supabase.co/rest/v1/';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
const sitemap = require('../api/sitemap');

const SITE = 'https://site.test';
const realFetch = global.fetch;
const realError = console.error;
let errors = [];
test.beforeEach(() => { errors = []; console.error = (...a) => { if (/slug list/.test(a[0])) errors.push(a.join(' ')); }; });
test.afterEach(t => { console.error = realError; global.fetch = realFetch; t.mock.timers.reset(); delete process.env.VERCEL_ENV; });

// ── 1. The endpoint ──────────────────────────────────────────────────────────
function call(query) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200, headers: {},
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      status(c) { this.statusCode = c; return this; },
      json(b) { resolve({ status: this.statusCode, headers: this.headers, body: b }); },
      send(b) { resolve({ status: this.statusCode, headers: this.headers, body: b }); },
    };
    sitemap({ query }, res).catch(reject);
  });
}

// Answers the way PostgREST would for the filter it is given.
function fakeSupabase(rows) {
  global.fetch = async url => {
    const q = new URL(url).searchParams;
    const m = q.get('or').match(/^\(opportunity_type\.eq\.recurring,event_date\.gte\.(\d{4}-\d\d-\d\d)\)$/);
    assert.ok(m, 'unexpected filter ' + q.get('or'));
    assert.strictEqual(q.get('status'), 'eq.published');
    return Response.json(rows
      .filter(r => r.status === 'published' && (r.opportunity_type === 'recurring' || r.event_date >= m[1]))
      .map(r => ({ slug: r.slug, published_at: null })));
  };
}
const ROWS = [
  { slug: 'weekly', status: 'published', opportunity_type: 'recurring' },
  { slug: 'one-day', status: 'published', opportunity_type: 'one-time', event_date: '2026-12-19' },
  { slug: 'hidden', status: 'unpublished', opportunity_type: 'recurring' },
];

test('endpoint: returns the live slugs, cacheable, with the time they were read', async () => {
  fakeSupabase([{ ...ROWS[0] }, { ...ROWS[2] }]);
  const before = Date.now();
  const r = await call({ slugs: '1' });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.body.slugs, ['weekly']);
  assert.ok(r.body.at >= before && r.body.at <= Date.now());
  assert.strictEqual(r.headers['cache-control'],
    'public, max-age=0, s-maxage=60, stale-while-revalidate=86400, stale-if-error=86400');
});

test('endpoint: every kind of Supabase failure is a 503 that is never cached', async () => {
  const failures = {
    'an error status': async () => new Response('nope', { status: 500 }),
    'a network failure': async () => { throw new TypeError('fetch failed'); },
    'no rows at all': async () => Response.json([]),
    'not a list': async () => Response.json({ message: 'odd' }),
    'not JSON': async () => new Response('<html>'),
  };
  for (const [name, fake] of Object.entries(failures)) {
    global.fetch = fake;
    const r = await call({ slugs: '1' });
    assert.strictEqual(r.status, 503, name);
    assert.strictEqual(r.headers['cache-control'], 'no-store', name);
    assert.strictEqual(r.body.step, 'supabase', name);
    assert.strictEqual(r.body.slugs, undefined, name);
  }
});

test('sitemap.xml: a failed lookup still serves the fixed pages, but that copy is not cached', async () => {
  fakeSupabase([ROWS[0]]);
  assert.strictEqual((await call({})).headers['cache-control'], 'public, max-age=0, s-maxage=3600');
  global.fetch = async () => { throw new TypeError('fetch failed'); };
  const r = await call({});
  assert.strictEqual(r.status, 200);
  assert.match(r.body, /\/how-we-check</);
  assert.strictEqual(r.headers['cache-control'], 'no-store');
});

test('endpoint and sitemap.xml agree on a one-time listing through its own Pacific event day', async t => {
  const listed = async () => {
    const list = (await call({ slugs: '1' })).body.slugs.includes('one-day');
    const xml = (await call({})).body.includes('/one-day<');
    assert.strictEqual(list, xml, 'the list and sitemap.xml disagree');
    return list;
  };
  fakeSupabase(ROWS);
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-20T01:30:00Z') }); // Dec 19, 5:30pm Pacific
  assert.strictEqual(await listed(), true);
  t.mock.timers.setTime(Date.parse('2026-12-20T07:59:00Z'));                      // Dec 19, 11:59pm
  assert.strictEqual(await listed(), true);
  t.mock.timers.setTime(Date.parse('2026-12-20T08:01:00Z'));                      // Dec 20, 12:01am
  assert.strictEqual(await listed(), false);
});

test('the browser-side filter is the same one', () => {
  const src = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  for (const f of ['api/sitemap.js', 'supabase-client.js']) {
    assert.match(src(f), /status=eq\.published/, f);
    assert.match(src(f), /or=\(opportunity_type\.eq\.recurring,event_date\.gte\.'/, f);
    assert.match(src(f), /timeZone: 'America\/Los_Angeles'/, f);
  }
});

// ── 2. The middleware ────────────────────────────────────────────────────────
let instance = 0;
// A fresh copy of the file is a cold edge instance.
async function coldInstance() {
  const mod = await import('../middleware.js?instance=' + (++instance));
  const background = [];
  return {
    background,
    settle: () => Promise.all(background),
    async visit(pathname, headers) {
      const startedAt = performance.now();
      const res = await mod.default(new Request(SITE + pathname, { headers }), { waitUntil: p => background.push(p) });
      return { status: res ? res.status : 'page', location: res && res.headers.get('location'), ms: performance.now() - startedAt };
    },
  };
}

const list = (slugs, at = Date.now()) => Response.json({ at, slugs }, { headers: { 'x-vercel-cache': 'HIT' } });
// `answer(url, options)` stands in for the CDN. Returns the lookups made.
function fakeCdn(answer) {
  const calls = [];
  global.fetch = async (url, opts = {}) => {
    const u = new URL(url);
    assert.strictEqual(u.origin, SITE, 'the middleware must only call its own site');
    if (u.pathname === '/404.html') return new Response('<h1>404</h1>');
    assert.strictEqual(u.pathname + '?slugs=' + u.searchParams.get('slugs'), '/api/sitemap?slugs=1');
    calls.push({ fresh: u.searchParams.get('fresh'), cookie: opts.headers && opts.headers.cookie });
    return answer(u, opts);
  };
  return calls;
}
const never = (u, opts) => new Promise((_, reject) => {
  opts.signal.addEventListener('abort', () => reject(opts.signal.reason));
});

test('cold instance: a live listing loads, an unknown one is a 404, from one lookup', async () => {
  const calls = fakeCdn(() => list(['weekly', 'caf\u00e9']));
  const site = await coldInstance();
  assert.strictEqual((await site.visit('/weekly')).status, 'page');
  assert.strictEqual((await site.visit('/nope')).status, 404);
  assert.strictEqual((await site.visit('/caf%C3%A9')).status, 'page');
  assert.strictEqual((await site.visit('/%')).status, 404);
  assert.strictEqual(calls.length, 1);
  assert.deepStrictEqual(errors, []);
});

test('cold instance, no answer: the page starts within the budget and the next one does not wait', async () => {
  const calls = fakeCdn(never);
  const site = await coldInstance();
  const first = await site.visit('/weekly');
  assert.strictEqual(first.status, 'page');
  assert.ok(first.ms > 700 && first.ms < 1100, 'waited ' + first.ms + ' ms');
  const second = await site.visit('/nope');
  assert.strictEqual(second.status, 'page', 'fails open');
  assert.ok(second.ms < 50, 'second request waited ' + second.ms + ' ms');
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /^middleware: slug list unavailable \u2014 CDN endpoint step: no answer within the 800 ms budget; \d+ ms; region /);
});

test('an answer that comes too late for one visitor is used for the next', async () => {
  fakeCdn(() => new Promise(r => setTimeout(() => r(list(['weekly'])), 950)));
  const site = await coldInstance();
  assert.strictEqual((await site.visit('/nope')).status, 'page');
  await site.settle();
  assert.strictEqual((await site.visit('/nope')).status, 404);
  assert.strictEqual((await site.visit('/weekly')).status, 'page');
});

test('a failed lookup is not repeated for 30 seconds, then is', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  let up = false;
  const calls = fakeCdn(() => up ? list(['weekly']) : Response.json({ step: 'supabase', error: 'Supabase returned 500' }, { status: 503 }));
  const site = await coldInstance();
  for (const p of ['/weekly', '/nope', '/weekly']) assert.strictEqual((await site.visit(p)).status, 'page');
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /Supabase step: Supabase returned 500 \(HTTP 503/);
  up = true;
  t.mock.timers.tick(29_000);
  assert.strictEqual((await site.visit('/nope')).status, 'page');
  t.mock.timers.tick(2_000);
  assert.strictEqual((await site.visit('/nope')).status, 404);
  assert.strictEqual(calls.length, 2);
});

test('the log line says when the CDN endpoint itself is the problem', async () => {
  for (const answer of [() => new Response('challenge', { status: 403 }), () => new Response('<html>'), () => Response.json({ at: 1, slugs: [] })]) {
    errors = [];
    fakeCdn(answer);
    assert.strictEqual((await (await coldInstance()).visit('/weekly')).status, 'page');
    assert.match(errors[0], /^middleware: slug list unavailable \u2014 CDN endpoint step/);
  }
});

test('list over a minute old: listings do not wait, the refresh runs behind the response', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const calls = fakeCdn(() => list(['weekly']));
  const site = await coldInstance();
  await site.visit('/weekly');
  await site.settle();
  t.mock.timers.tick(61_000);
  let release;
  global.fetch = () => { calls.push({}); return new Promise(r => { release = r; }); };
  assert.strictEqual((await site.visit('/weekly')).status, 'page'); // would hang here if it waited
  assert.strictEqual(calls.length, 2);
  assert.strictEqual(site.background.length, 2, 'refresh handed to waitUntil');
  release(list(['weekly']));
  await site.settle();
});

test('a listing published after the CDN copy was made is not 404ed', async () => {
  const old = Date.now() - 6 * 3600e3;
  const calls = fakeCdn(u => u.searchParams.get('fresh') ? list(['weekly', 'just-approved']) : list(['weekly'], old));
  const site = await coldInstance();
  assert.strictEqual((await site.visit('/just-approved')).status, 'page');
  assert.strictEqual((await site.visit('/nope')).status, 404);
  assert.deepStrictEqual(calls.map(c => !!c.fresh), [false, true]);
});

test('Supabase down, old CDN copy: listings load at once, an unknown URL fails open', async () => {
  const old = Date.now() - 6 * 3600e3;
  fakeCdn(u => u.searchParams.get('fresh')
    ? Response.json({ step: 'supabase', error: 'fetch failed' }, { status: 503 }) : list(['weekly'], old));
  const site = await coldInstance();
  const r = await site.visit('/weekly');
  assert.strictEqual(r.status, 'page');
  assert.ok(r.ms < 100);
  assert.strictEqual((await site.visit('/nope')).status, 'page');
  await site.settle();
});

test('the Vercel login cookie is passed on for previews only, and nothing else ever is', async () => {
  const cookie = '_vercel_jwt=abc; elpys_admin_session=secret';
  const calls = fakeCdn(() => list(['weekly']));
  await (await coldInstance()).visit('/weekly', { cookie });
  process.env.VERCEL_ENV = 'preview';
  await (await coldInstance()).visit('/weekly', { cookie });
  assert.deepStrictEqual(calls.map(c => c.cookie), [undefined, '_vercel_jwt=abc']);
});

test('admin pages and old listing URLs never touch the list', async () => {
  const calls = fakeCdn(() => { throw new Error('should not be called'); });
  const site = await coldInstance();
  for (const p of ['/admin-approve', '/admin-features', '/review']) {
    const r = await site.visit(p);
    assert.strictEqual(r.status, 302);
    assert.strictEqual(r.location, SITE + '/admin-login?next=' + encodeURIComponent(p));
  }
  assert.strictEqual((await site.visit('/opportunities-detail')).status, 'page');
  assert.strictEqual((await site.visit('/opportunities-detail?slug=weekly')).location, SITE + '/weekly');
  assert.strictEqual(calls.length, 0);
});

test('the matcher never matches /api/, and excludes exactly what vercel.json does', async () => {
  const { config } = await import('../middleware.js');
  const catchAll = config.matcher.find(m => m.startsWith('/:slug('));
  const rewrites = JSON.parse(fs.readFileSync(path.join(__dirname, '../vercel.json'), 'utf8')).rewrites;
  assert.ok(rewrites.some(r => r.source === catchAll), 'matcher and vercel.json exclusion lists differ');
  const re = new RegExp('^/(?:' + catchAll.slice('/:slug('.length, -1) + ')$');
  assert.ok(re.test('/weekly'));
  for (const p of ['/api', '/api/sitemap', '/404', '/map', '/logos']) {
    assert.ok(!re.test(p), p);
    assert.ok(!config.matcher.includes(p), p);
  }
});
