// api/admin.js's 'move-to-pending' action and the 'unpublished' list in its
// GET, against an in-memory fake of the Opportunities table. The action may
// only take an 'unpublished' row to 'pending' (adding one dated admin_notes
// line), and must refuse everything else without writing. Nothing here
// touches the real database.
const test = require('node:test');
const assert = require('node:assert');

process.env.SUPABASE_URL = 'https://example.supabase.co/rest/v1/';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
process.env.ADMIN_PASSWORD = 'pw';
const handler = require('../api/admin');

let rows, writes;
function fresh() {
  rows = {
    91:  { id: 91,  name: 'Bellevue Farmers Market', status: 'unpublished', admin_notes: 'older note || 2026-12-12: status set to unpublished, on Krish\'s request.', published_at: '2026-07-07T03:59:01Z' },
    144: { id: 144, name: 'Prepare a Hot Meal', status: 'unpublished', admin_notes: null, published_at: null },
    145: { id: 145, name: 'Crossroads Cleanup', status: 'pending', admin_notes: 'n' },
    150: { id: 150, name: 'Live listing', status: 'published', admin_notes: 'n' },
    160: { id: 160, name: 'Turned down', status: 'rejected', admin_notes: 'n' },
  };
  writes = [];
}
const json = (status, data) => ({ ok: status < 300, status, text: async () => JSON.stringify(data), json: async () => data });
global.fetch = async (url, opts = {}) => {
  const u = new URL(String(url));
  const q = u.searchParams;
  const method = opts.method || 'GET';
  if (!u.pathname.endsWith('/Opportunities') && !u.pathname.endsWith('/Feedback')) throw new Error('unexpected fetch ' + url);
  if (u.pathname.endsWith('/Feedback')) return json(200, []);
  const idEq = (q.get('id') || '').replace(/^eq\./, '');
  const statusEq = (q.get('status') || '').replace(/^eq\./, '');
  if (method === 'GET') {
    let out = Object.values(rows);
    if (idEq) out = out.filter(r => String(r.id) === idEq);
    if (statusEq) out = out.filter(r => r.status === statusEq);
    return json(200, out);
  }
  if (method === 'PATCH') {
    const body = JSON.parse(opts.body);
    writes.push({ url: String(url), body });
    const hit = Object.values(rows).filter(r => String(r.id) === idEq && (!statusEq || r.status === statusEq));
    hit.forEach(r => Object.assign(r, body));
    return json(200, hit);
  }
  throw new Error('unexpected ' + method + ' ' + url);
};

function call(req) {
  return new Promise(resolve => {
    const res = { statusCode: 200, setHeader() {}, status(c) { this.statusCode = c; return this; },
                  json(b) { resolve({ status: this.statusCode, body: b }); }, end() { resolve({ status: this.statusCode }); } };
    handler(Object.assign({ method: 'POST', headers: { 'x-admin-password': 'pw', 'x-forwarded-for': '10.2.2.2' }, query: {} }, req), res);
  });
}
const move = (id, extra) => call({ body: Object.assign({ action: 'move-to-pending', id }, extra || {}) });
const pacificToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

test('unpublished -> pending, with one dated note line appended, nothing else changed', async () => {
  fresh();
  const r = await move(91);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(writes.length, 1);
  assert.match(writes[0].url, /id=eq\.91&status=eq\.unpublished$/, 'the PATCH is guarded on status=unpublished');
  assert.deepStrictEqual(Object.keys(writes[0].body).sort(), ['admin_notes', 'status']);
  assert.strictEqual(writes[0].body.status, 'pending');
  assert.strictEqual(rows[91].admin_notes,
    'older note || 2026-12-12: status set to unpublished, on Krish\'s request. || ' + pacificToday() + ': moved from unpublished back to pending from the admin');
  assert.strictEqual(rows[91].published_at, '2026-07-07T03:59:01Z', 'published_at untouched');
});

test('a row with no notes gets just the new line', async () => {
  fresh();
  await move(144);
  assert.strictEqual(rows[144].status, 'pending');
  assert.strictEqual(rows[144].admin_notes, pacificToday() + ': moved from unpublished back to pending from the admin');
});

test('pending, published and rejected rows are refused, with no write', async () => {
  for (const id of [145, 150, 160]) {
    fresh();
    const before = JSON.stringify(rows[id]);
    const r = await move(id);
    assert.strictEqual(r.status, 409, 'id ' + id);
    assert.match(r.body.error, /Only an unpublished listing/);
    assert.strictEqual(writes.length, 0, 'no write for id ' + id);
    assert.strictEqual(JSON.stringify(rows[id]), before);
  }
});

test('a status sent in the request is ignored: it can never set published', async () => {
  fresh();
  await move(91, { status: 'published', published_at: '2030-01-01', admin_notes: 'x' });
  assert.strictEqual(writes[0].body.status, 'pending');
  assert.ok(!('published_at' in writes[0].body));
  assert.strictEqual(rows[91].status, 'pending');
});

test('missing or unknown id is refused', async () => {
  fresh();
  assert.strictEqual((await call({ body: { action: 'move-to-pending' } })).status, 400);
  assert.strictEqual((await move(999)).status, 404);
  assert.strictEqual(writes.length, 0);
});

test('if the row stopped being unpublished in between, nothing is changed and it says so', async () => {
  fresh();
  const realFetch = global.fetch;
  global.fetch = async (url, opts = {}) => {
    if ((opts.method || 'GET') === 'PATCH') rows[91].status = 'published';   // changed under us
    return realFetch(url, opts);
  };
  const r = await move(91);
  global.fetch = realFetch;
  assert.strictEqual(r.status, 409);
  assert.match(r.body.error, /no longer unpublished/);
  assert.strictEqual(rows[91].status, 'published');
});

test('signed out (no or wrong admin password) gets 401 and nothing is read or written', async () => {
  fresh();
  let fetched = 0;
  const realFetch = global.fetch;
  global.fetch = async (...a) => { fetched++; return realFetch(...a); };
  const none  = await call({ headers: { 'x-forwarded-for': '10.3.3.3' }, body: { action: 'move-to-pending', id: 91 } });
  const wrong = await call({ headers: { 'x-admin-password': 'nope', 'x-forwarded-for': '10.3.3.4' }, body: { action: 'move-to-pending', id: 91 } });
  const getNone = await call({ method: 'GET', headers: { 'x-forwarded-for': '10.3.3.5' }, body: undefined });
  global.fetch = realFetch;
  assert.strictEqual(none.status, 401);
  assert.strictEqual(wrong.status, 401);
  assert.strictEqual(getNone.status, 401);
  assert.strictEqual(fetched, 0);
  assert.strictEqual(rows[91].status, 'unpublished');
});

test('GET returns pending and unpublished as separate lists', async () => {
  fresh();
  const r = await call({ method: 'GET', body: undefined });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.body.pending.map(x => x.id), [145]);
  assert.deepStrictEqual(r.body.unpublished.map(x => x.id).sort(), [144, 91]);
  assert.deepStrictEqual(r.body.published.map(x => x.id), [150]);
  assert.deepStrictEqual(r.body.rejected.map(x => x.id), [160]);
});

// The Unpublish button (action 'unpublish') now takes a published listing to
// 'unpublished' instead of 'pending', keeping published_at.
const unpublish = (id, extra) => call({ body: Object.assign({ action: 'unpublish', id }, extra || {}) });

test('unpublish: published -> unpublished, published_at kept, one dated note line', async () => {
  fresh();
  rows[150].published_at = '2026-11-25T04:08:12Z';
  const r = await unpublish(150);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(writes.length, 1);
  assert.match(writes[0].url, /id=eq\.150&status=eq\.published$/);
  assert.deepStrictEqual(Object.keys(writes[0].body).sort(), ['admin_notes', 'status']);
  assert.strictEqual(rows[150].status, 'unpublished');
  assert.strictEqual(rows[150].published_at, '2026-11-25T04:08:12Z');
  assert.strictEqual(rows[150].admin_notes, 'n || ' + pacificToday() + ': unpublished from the admin');
});

test('unpublish refuses anything that is not published, with no write', async () => {
  for (const id of [91, 145, 160]) {
    fresh();
    const r = await unpublish(id);
    assert.strictEqual(r.status, 409, 'id ' + id);
    assert.strictEqual(writes.length, 0);
  }
});

test('unpublish then move-to-pending round trip never touches published', async () => {
  fresh();
  await unpublish(150);
  await move(150);
  assert.strictEqual(rows[150].status, 'pending');
  assert.ok(writes.every(w => w.body.status !== 'published'));
  assert.match(rows[150].admin_notes, /unpublished from the admin \|\| .*: moved from unpublished back to pending from the admin$/);
});
