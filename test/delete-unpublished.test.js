// api/admin.js's 'delete-unpublished' action, against an in-memory fake of the
// Opportunities table. It may only delete a row whose status is
// 'unpublished' (the DELETE itself is filtered on status=eq.unpublished), and
// must refuse everything else without deleting. Nothing here touches the real
// database.
const test = require('node:test');
const assert = require('node:assert');

process.env.SUPABASE_URL = 'https://example.supabase.co/rest/v1/';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
process.env.ADMIN_PASSWORD = 'pw';
const handler = require('../api/admin');

let rows, deletes, failDelete;
function fresh() {
  rows = {
    91:  { id: 91,  name: 'Farmers Market', status: 'unpublished', admin_notes: 'n' },
    144: { id: 144, name: 'Prepare a Hot Meal', status: 'unpublished', admin_notes: null },
    145: { id: 145, name: 'Crossroads Cleanup', status: 'pending', admin_notes: 'n' },
    150: { id: 150, name: 'Live listing', status: 'published', admin_notes: 'n' },
    160: { id: 160, name: 'Turned down', status: 'rejected', admin_notes: 'n' },
  };
  deletes = [];
  failDelete = false;
}
const json = (status, data) => ({ ok: status < 300, status, text: async () => JSON.stringify(data), json: async () => data });
global.fetch = async (url, opts = {}) => {
  const u = new URL(String(url));
  const q = u.searchParams;
  const method = opts.method || 'GET';
  if (!u.pathname.endsWith('/Opportunities')) throw new Error('unexpected fetch ' + url);
  const idEq = (q.get('id') || '').replace(/^eq\./, '');
  const statusEq = (q.get('status') || '').replace(/^eq\./, '');
  const match = r => (!idEq || String(r.id) === idEq) && (!statusEq || r.status === statusEq);
  if (method === 'GET') return json(200, Object.values(rows).filter(match));
  if (method === 'DELETE') {
    deletes.push({ url: String(url), prefer: opts.headers && opts.headers.Prefer });
    if (!idEq) throw new Error('a DELETE without an id filter: ' + url);
    if (failDelete) return json(500, { message: 'boom' });
    const hit = Object.values(rows).filter(match);
    hit.forEach(r => delete rows[r.id]);
    return json(200, hit);
  }
  throw new Error('unexpected ' + method + ' ' + url);
};

function call(req) {
  return new Promise(resolve => {
    const res = { statusCode: 200, setHeader() {}, status(c) { this.statusCode = c; return this; },
                  json(b) { resolve({ status: this.statusCode, body: b }); }, end() { resolve({ status: this.statusCode }); } };
    handler(Object.assign({ method: 'POST', headers: { 'x-admin-password': 'pw', 'x-forwarded-for': '10.4.4.4' }, query: {} }, req), res);
  });
}
const del = (id, extra) => call({ body: Object.assign({ action: 'delete-unpublished', id }, extra || {}) });

test('an unpublished listing is deleted, with the DELETE guarded on status=unpublished', async () => {
  fresh();
  const r = await del(91);
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.body, { ok: true, id: 91 });
  assert.strictEqual(deletes.length, 1);
  assert.match(deletes[0].url, /Opportunities\?id=eq\.91&status=eq\.unpublished$/);
  assert.strictEqual(deletes[0].prefer, 'return=representation', 'asks for the deleted row back, so "nothing deleted" is detectable');
  assert.ok(!rows[91], 'row 91 is gone');
  assert.deepStrictEqual(Object.keys(rows).map(Number).sort((a, b) => a - b), [144, 145, 150, 160], 'nothing else touched');
});

test('pending, published and rejected listings are refused, with no delete', async () => {
  for (const id of [145, 150, 160]) {
    fresh();
    const before = JSON.stringify(rows[id]);
    const r = await del(id);
    assert.strictEqual(r.status, 409, 'id ' + id);
    assert.match(r.body.error, /Only an unpublished listing can be deleted/);
    assert.strictEqual(deletes.length, 0, 'no DELETE sent for id ' + id);
    assert.strictEqual(JSON.stringify(rows[id]), before);
  }
});

test('extra fields in the request cannot widen the delete', async () => {
  fresh();
  const r = await del(145, { status: 'unpublished', ids: [91, 144] });
  assert.strictEqual(r.status, 409, 'the stored status decides, not the request');
  assert.strictEqual(deletes.length, 0);
  assert.strictEqual(Object.keys(rows).length, 5);
});

test('missing or unknown id is refused', async () => {
  fresh();
  assert.strictEqual((await call({ body: { action: 'delete-unpublished' } })).status, 400);
  assert.strictEqual((await del(999)).status, 404);
  assert.strictEqual(deletes.length, 0);
  assert.strictEqual(Object.keys(rows).length, 5);
});

test('if the row stopped being unpublished in between, nothing is deleted and it says so', async () => {
  fresh();
  const realFetch = global.fetch;
  global.fetch = async (url, opts = {}) => {
    if ((opts.method || 'GET') === 'DELETE') rows[91].status = 'pending';   // moved to pending under us
    return realFetch(url, opts);
  };
  const r = await del(91);
  global.fetch = realFetch;
  assert.strictEqual(r.status, 409);
  assert.match(r.body.error, /no longer unpublished/);
  assert.ok(rows[91], 'row 91 still exists');
  assert.strictEqual(rows[91].status, 'pending');
});

test('a database error is reported and the row is kept', async () => {
  fresh();
  failDelete = true;
  const r = await del(144);
  assert.strictEqual(r.status, 500);
  assert.strictEqual(r.body.error, 'Delete failed.');
  assert.ok(rows[144]);
});

test('signed out (no or wrong admin password) gets 401 and nothing is read or deleted', async () => {
  fresh();
  let fetched = 0;
  const realFetch = global.fetch;
  global.fetch = async (...a) => { fetched++; return realFetch(...a); };
  const none  = await call({ headers: { 'x-forwarded-for': '10.5.5.5' }, body: { action: 'delete-unpublished', id: 91 } });
  const wrong = await call({ headers: { 'x-admin-password': 'nope', 'x-forwarded-for': '10.5.5.6' }, body: { action: 'delete-unpublished', id: 91 } });
  global.fetch = realFetch;
  assert.strictEqual(none.status, 401);
  assert.strictEqual(wrong.status, 401);
  assert.strictEqual(fetched, 0);
  assert.ok(rows[91]);
});
