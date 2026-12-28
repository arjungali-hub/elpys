// Listing pages served with the listing already in the HTML (lib/listingPage.js,
// reached through api/sitemap.js's ?listing= mode). Uses the real
// opportunities-detail.html template and a fake Supabase; nothing here touches
// the network or the database.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const listingPage = require('../lib/listingPage');
const ROOT = path.join(__dirname, '..');
const TEMPLATE = fs.readFileSync(path.join(ROOT, 'opportunities-detail.html'), 'utf8');
const NOT_FOUND = fs.readFileSync(path.join(ROOT, '404.html'), 'utf8');

const ROW = {
  name: 'Kirkland Second Saturday <Park> Volunteers',
  description: 'Weed garden beds & plant flowers. </script><script>alert(1)</script>',
  slug: 'kirkland-second-saturday-park-volunteers',
  category: 'environment, community',
  opportunity_type: 'recurring', event_date: null,
  signup_steps: 'One | Two', gallery_image_urls: [],
};

function fakeRes() {
  const res = { headers: {}, statusCode: 200, body: undefined };
  res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
  res.status = (c) => { res.statusCode = c; return res; };
  res.send = (b) => { res.body = b; return res; };
  return res;
}
const okJson = (data) => async () => ({ ok: true, status: 200, json: async () => data });
const deps = (extra) => Object.assign({
  template: TEMPLATE, notFound: NOT_FOUND, version: 'abc123',
  supabaseUrl: 'https://example.supabase.co', supabaseKey: 'k',
}, extra);

test('PUBLIC_COLUMNS matches supabase-client.js exactly', () => {
  const ctx = { console, URL, Intl, Math, Date, JSON };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'supabase-client.js'), 'utf8') + '\nthis.cols = PUBLIC_COLUMNS;', ctx);
  assert.strictEqual(listingPage.PUBLIC_COLUMNS, ctx.cols);
});

test('live listing: 200, row embedded, head filled in, cached at the CDN', async () => {
  const res = fakeRes();
  await listingPage({ query: { listing: ROW.slug } }, res, deps({ fetch: okJson([ROW]) }));
  assert.strictEqual(res.statusCode, 200);
  assert.match(res.headers['cache-control'], /s-maxage=60/);
  assert.match(res.headers['cache-control'], /stale-if-error/);
  const html = res.body;
  assert.match(html, /<title>Kirkland Second Saturday &lt;Park&gt; Volunteers — Elpys<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.elpysvolunteering\.com\/kirkland-second-saturday-park-volunteers">/);
  assert.match(html, /<meta property="og:url" content="https:\/\/www\.elpysvolunteering\.com\/kirkland-second-saturday-park-volunteers">/);
  assert.strictEqual((html.match(/<link rel="canonical"/g) || []).length, 1);
  assert.strictEqual((html.match(/<meta property="og:url"/g) || []).length, 1);
  // The row can't close its own <script> element.
  const m = html.match(/<script id="listing-data" type="application\/json">([\s\S]*?)<\/script>/);
  assert.ok(m, 'listing-data block present');
  assert.ok(!/<\/script/i.test(m[1]));
  assert.deepStrictEqual(JSON.parse(m[1]), ROW);
  // Before supabase-client.js, so the <head> script can read it.
  assert.ok(html.indexOf('<script id="listing-data"') < html.indexOf('src="supabase-client.js'));
  assert.ok(!/name="robots"\s+content="noindex/.test(html.replace(/\/\/[^\n]*/g, '')));
});

test('own scripts and stylesheet get ?v=, outside ones do not', async () => {
  const res = fakeRes();
  await listingPage({ query: { listing: ROW.slug } }, res, deps({ fetch: okJson([ROW]) }));
  for (const f of ['styles.css', 'supabase-client.js', 'mini-map.js', 'beta-banner.js', 'analytics.js', 'supabase-auth.js']) {
    assert.ok(res.body.includes('"' + f + '?v=abc123"'), f + ' versioned');
    assert.ok(!res.body.includes('"' + f + '"'), f + ' left unversioned somewhere');
  }
  assert.ok(res.body.includes('src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"'));
});

test('no live listing by that slug: the real 404 page', async () => {
  const res = fakeRes();
  await listingPage({ query: { listing: 'gone-listing' } }, res, deps({ fetch: okJson([]) }));
  assert.strictEqual(res.statusCode, 404);
  assert.strictEqual(res.body, NOT_FOUND);
});

test('database error: the plain template as a 503, not cached (the page fetches for itself, the CDN keeps its good copy)', async () => {
  for (const f of [async () => ({ ok: false, status: 503, json: async () => ({}) }), async () => { throw new Error('timeout'); }]) {
    const res = fakeRes();
    const origErr = console.error; console.error = () => {};
    try {
      await listingPage({ query: { listing: ROW.slug } }, res, deps({ fetch: f, outage: { until: 0 } }));
    } finally { console.error = origErr; }
    assert.strictEqual(res.statusCode, 503);
    assert.strictEqual(res.headers['cache-control'], 'no-store');
    assert.ok(!res.body.includes('<script id="listing-data"'));
    assert.ok(res.body.includes('src="supabase-client.js?v=abc123"'));
  }
});

test('after a failed lookup, nobody waits for another one for 30 seconds', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const origErr = console.error; console.error = () => {};
  t.after(() => { console.error = origErr; });
  let up = false, lookups = 0;
  const d = deps({ outage: { until: 0 }, fetch: async () => {
    lookups++;
    if (!up) throw new Error('timeout');
    return { ok: true, status: 200, json: async () => [ROW] };
  } });
  const visit = async () => { const res = fakeRes(); await listingPage({ query: { listing: ROW.slug } }, res, d); return res.statusCode; };
  assert.deepStrictEqual([await visit(), await visit()], [503, 503]);
  assert.strictEqual(lookups, 1);
  up = true;
  t.mock.timers.tick(31_000);
  assert.strictEqual(await visit(), 200);
  assert.strictEqual(lookups, 2);
});

test('a template that no longer fits is served plain as a 200, not as an outage', async () => {
  const origErr = console.error; console.error = () => {};
  const res = fakeRes();
  try {
    await listingPage({ query: { listing: ROW.slug } }, res, deps({ fetch: okJson([ROW]), template: TEMPLATE.replace('<title>Elpys</title>', ''), outage: { until: 0 } }));
  } finally { console.error = origErr; }
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.headers['cache-control'], 'no-store');
});

test('the query asks the same "is it live" question as the sitemap and middleware', () => {
  const url = listingPage.rowUrl('https://x.supabase.co', 'a b', '2027-01-18');
  assert.ok(url.startsWith('https://x.supabase.co/rest/v1/Opportunities?'));
  assert.ok(url.includes('status=eq.published'));
  assert.ok(url.includes('slug=eq.a%20b'));
  assert.ok(url.includes('&or=(opportunity_type.eq.recurring,event_date.gte.2027-01-18)'));
});

test('a one-time event is still live on its own day in Bellevue (Pacific, not UTC)', async () => {
  let asked;
  const f = async (u) => { asked = u; return { ok: true, status: 200, json: async () => [] }; };
  // 2027-01-18 at 5:30pm Pacific is already 2027-01-19 in UTC.
  await listingPage.fetchRow('x', { fetch: f, supabaseUrl: 'https://x.supabase.co', supabaseKey: 'k', now: new Date('2027-01-19T01:30:00Z') });
  assert.ok(asked.includes('event_date.gte.2027-01-18'), asked);
});

test('unsafe slugs never reach the database', async () => {
  let called = false;
  const f = async () => { called = true; return { ok: true, json: async () => [] }; };
  for (const slug of ['', 'a/b', 'a b', '<x>', 'x'.repeat(201)]) {
    const res = fakeRes();
    await listingPage({ query: { listing: slug } }, res, deps({ fetch: f }));
    assert.strictEqual(res.statusCode, 404, JSON.stringify(slug));
  }
  assert.strictEqual(called, false);
});

test('meta description is trimmed the same way the page trims it', () => {
  const long = 'word '.repeat(60);
  const d = listingPage.metaDescription({ description: long });
  assert.ok(d.length <= 160 && d.endsWith('…'));
  assert.strictEqual(listingPage.metaDescription({}), 'A verified volunteer opportunity for teens.');
});

test('a template edit that moves a tag fails loudly instead of half-filling the page', () => {
  assert.throws(() => listingPage.renderListing(TEMPLATE.replace('<title>Elpys</title>', ''), ROW, {}), /expected one <title>/);
});

test('vercel.json sends /<slug> here, and ships the template with the function', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  const catchAll = cfg.rewrites.find(r => r.source.startsWith('/:slug('));
  assert.strictEqual(catchAll.destination, '/api/sitemap?listing=:slug');
  const inc = cfg.functions['api/sitemap.js'].includeFiles;
  assert.ok(inc.includes('opportunities-detail.html') && inc.includes('404.html'));
});
