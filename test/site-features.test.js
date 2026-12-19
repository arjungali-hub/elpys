// Site switches (search bar, map pin clusters). Two halves:
//  1. api/admin.js: the 'set-feature' action and the `features` list on GET,
//     against an in-memory fake of the site_features table.
//  2. supabase-client.js fetchSiteFeatures(): what the public pages read. It
//     has to fail closed (everything off) on any problem, and the preview-only
//     ?features= override must never work on the real site.
// Nothing here touches the real database.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

process.env.SUPABASE_URL = 'https://example.supabase.co/rest/v1/';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
process.env.ADMIN_PASSWORD = 'pw';
const handler = require('../api/admin');

// ── 1. api/admin.js ─────────────────────────────────────────────────────────
let table, patches, tableMissing, failPatch, rejectFeatures;
function fresh() {
  table = {
    search_bar:       { key: 'search_bar',       enabled: false, updated_at: '2026-12-18T00:00:00Z' },
    map_pin_clusters: { key: 'map_pin_clusters', enabled: false, updated_at: '2026-12-18T00:00:00Z' },
  };
  patches = [];
  tableMissing = false; failPatch = false; rejectFeatures = false;
}
const json = (status, data) => ({ ok: status < 300, status, text: async () => JSON.stringify(data), json: async () => data });
const missing = () => json(404, { code: 'PGRST205', message: "Could not find the table 'public.site_features' in the schema cache" });

global.fetch = async (url, opts = {}) => {
  const u = new URL(String(url));
  const method = opts.method || 'GET';
  if (u.pathname.endsWith('/Opportunities') || u.pathname.endsWith('/Feedback')) {
    if (method !== 'GET') throw new Error('unexpected ' + method + ' ' + url);
    return json(200, []);
  }
  if (!u.pathname.endsWith('/site_features')) throw new Error('unexpected fetch ' + url);
  if (rejectFeatures) throw new Error('network down');
  if (tableMissing) return missing();
  if (method === 'GET') return json(200, Object.values(table));
  if (method === 'PATCH') {
    const keyEq = (u.searchParams.get('key') || '').replace(/^eq\./, '');
    if (!keyEq) throw new Error('a PATCH without a key filter: ' + url);
    const body = JSON.parse(opts.body);
    patches.push({ key: keyEq, body, prefer: opts.headers && opts.headers.Prefer });
    if (failPatch) return json(500, { message: 'boom' });
    const row = table[keyEq];
    if (!row) return json(200, []);
    Object.assign(row, body);
    return json(200, [row]);
  }
  throw new Error('unexpected ' + method + ' ' + url);
};

function call(req) {
  return new Promise(resolve => {
    const res = { statusCode: 200, setHeader() {}, status(c) { this.statusCode = c; return this; },
                  json(b) { resolve({ status: this.statusCode, body: b }); }, end() { resolve({ status: this.statusCode }); } };
    handler(Object.assign({ method: 'POST', headers: { 'x-admin-password': 'pw', 'x-forwarded-for': '10.5.5.5' }, query: {} }, req), res);
  });
}
const setFeature = body => call({ body: Object.assign({ action: 'set-feature' }, body) });

test('turning a switch on and off saves it, needs no listing id, and asks for the row back', async () => {
  fresh();
  let r = await setFeature({ key: 'search_bar', enabled: true });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.ok, true);
  assert.strictEqual(r.body.feature.key, 'search_bar');
  assert.strictEqual(r.body.feature.enabled, true);
  assert.strictEqual(table.search_bar.enabled, true);
  assert.strictEqual(table.map_pin_clusters.enabled, false, 'the other switch is untouched');
  assert.strictEqual(patches[0].prefer, 'return=representation');
  assert.ok(!Number.isNaN(Date.parse(patches[0].body.updated_at)));
  assert.deepStrictEqual(Object.keys(patches[0].body).sort(), ['enabled', 'updated_at']);

  r = await setFeature({ key: 'search_bar', enabled: false });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(table.search_bar.enabled, false);
});

test('an unknown key is refused without writing', async () => {
  fresh();
  for (const key of ['not_a_feature', '', undefined, 42, 'search_bar&enabled=eq.true']) {
    const r = await setFeature({ key, enabled: true });
    assert.strictEqual(r.status, 400, String(key));
  }
  assert.strictEqual(patches.length, 0);
});

test('enabled must be a real boolean, not "true" or 1', async () => {
  fresh();
  for (const enabled of ['true', 1, null, undefined, 'on']) {
    const r = await setFeature({ key: 'map_pin_clusters', enabled });
    assert.strictEqual(r.status, 400, String(enabled));
  }
  assert.strictEqual(patches.length, 0);
});

test('a key with no row is reported as not saved, not as success', async () => {
  fresh();
  delete table.map_pin_clusters;
  const r = await setFeature({ key: 'map_pin_clusters', enabled: true });
  assert.strictEqual(r.status, 404);
  assert.match(r.body.error, /Nothing was saved/);
});

test('a missing table or a failed write passes the error on', async () => {
  fresh();
  tableMissing = true;
  let r = await setFeature({ key: 'search_bar', enabled: true });
  assert.strictEqual(r.status, 404);
  assert.strictEqual(r.body.error, 'Save failed.');
  tableMissing = false; failPatch = true;
  r = await setFeature({ key: 'search_bar', enabled: true });
  assert.strictEqual(r.status, 500);
  rejectFeatures = true;
  r = await setFeature({ key: 'search_bar', enabled: true });
  assert.strictEqual(r.status, 502);
});

test('set-feature still needs the admin password', async () => {
  fresh();
  const r = await call({ headers: { 'x-admin-password': 'wrong', 'x-forwarded-for': '10.5.5.6' }, body: { action: 'set-feature', key: 'search_bar', enabled: true } });
  assert.notStrictEqual(r.status, 200);
  assert.strictEqual(patches.length, 0);
});

test('other actions still need an id', async () => {
  fresh();
  const r = await call({ body: { action: 'approve' } });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(r.body.error, 'Missing id');
});

test('GET lists every switch in order, with a missing row read as off', async () => {
  fresh();
  table.search_bar.enabled = true;
  delete table.map_pin_clusters;
  const r = await call({ method: 'GET' });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.body.features.map(f => [f.key, f.enabled, f.stored]),
    [['search_bar', true, true], ['map_pin_clusters', false, false]]);
  assert.ok(r.body.features.every(f => f.label && f.description));
});

test('GET still loads the queue when the switches table is missing or unreachable', async () => {
  fresh();
  tableMissing = true;
  let r = await call({ method: 'GET' });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.features, null);
  assert.deepStrictEqual(r.body.pending, []);
  tableMissing = false; rejectFeatures = true;
  r = await call({ method: 'GET' });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.features, null);
});

test('the admin list and the public page read the same keys', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'supabase-client.js'), 'utf8');
  const keys = JSON.parse(src.match(/const SITE_FEATURE_KEYS = (\[[^\]]*\]);/)[1].replace(/'/g, '"'));
  assert.deepStrictEqual(keys, handler.SITE_FEATURES.map(f => f.key));
});

// ── 2. supabase-client.js fetchSiteFeatures() ───────────────────────────────
const clientSrc = fs.readFileSync(path.join(__dirname, '..', 'supabase-client.js'), 'utf8');

// Loads a fresh copy of supabase-client.js with its own location and fetch.
function loadClient({ href, fetchImpl }) {
  const calls = [];
  const sandbox = {
    console, URL, URLSearchParams, AbortController, setTimeout, clearTimeout, Promise, JSON,
    location: new URL(href),
    fetch: (...args) => { calls.push(String(args[0])); return fetchImpl(...args); },
    window: {}, document: { addEventListener() {}, querySelectorAll: () => [], getElementById: () => null },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(clientSrc, sandbox);
  return { fetchSiteFeatures: () => vm.runInContext('fetchSiteFeatures()', sandbox), calls };
}
const LIVE = 'https://www.elpysvolunteering.com/';
const ok = rows => async () => json(200, rows);
const OFF = { search_bar: false, map_pin_clusters: false };

test('reads the switches: only enabled === true counts as on', async () => {
  const c = loadClient({ href: LIVE, fetchImpl: ok([
    { key: 'search_bar', enabled: true }, { key: 'map_pin_clusters', enabled: 'true' }, { key: 'other', enabled: true },
  ]) });
  assert.deepStrictEqual({ ...(await c.fetchSiteFeatures()) }, { search_bar: true, map_pin_clusters: false });
  assert.match(c.calls[0], /\/rest\/v1\/site_features\?select=key,enabled$/);
});

test('fails closed: missing table, bad answer or network error all mean off', async () => {
  for (const fetchImpl of [missing, async () => json(500, { message: 'x' }), ok({ not: 'an array' }), ok(null),
                           async () => { throw new Error('offline'); }]) {
    const c = loadClient({ href: LIVE, fetchImpl });
    assert.deepStrictEqual({ ...(await c.fetchSiteFeatures()) }, OFF);
  }
});

test('one request per page, shared by every caller', async () => {
  const c = loadClient({ href: LIVE, fetchImpl: ok([]) });
  await Promise.all([c.fetchSiteFeatures(), c.fetchSiteFeatures(), c.fetchSiteFeatures()]);
  assert.strictEqual(c.calls.length, 1);
});

test('a hung request gives up and counts as off', async () => {
  const c = loadClient({ href: LIVE, fetchImpl: (url, opts) => new Promise((_, reject) => {
    opts.signal.addEventListener('abort', () => reject(new Error('aborted')));
  }) });
  const started = Date.now();
  assert.deepStrictEqual({ ...(await c.fetchSiteFeatures()) }, OFF);
  assert.ok(Date.now() - started < 4000);
});

test('?features= works on a preview address and never on the real site', async () => {
  const on = ok([{ key: 'search_bar', enabled: false }]);
  const preview = loadClient({ href: 'https://elpys-git-x-team.vercel.app/?features=search_bar', fetchImpl: on });
  assert.deepStrictEqual({ ...(await preview.fetchSiteFeatures()) }, { search_bar: true, map_pin_clusters: false });
  assert.strictEqual(preview.calls.length, 0, 'the override skips the database');

  for (const href of ['https://www.elpysvolunteering.com/?features=search_bar,map_pin_clusters',
                      'https://elpysvolunteering.com/?features=search_bar',
                      'https://elpys.vercel.app/?features=search_bar',
                      'https://evil.vercel.app.example.com/?features=search_bar']) {
    const c = loadClient({ href, fetchImpl: on });
    assert.deepStrictEqual({ ...(await c.fetchSiteFeatures()) }, OFF, href);
    assert.strictEqual(c.calls.length, 1, href);
  }
});
