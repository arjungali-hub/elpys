// Same-name listings (lib/nameMatch.js): /submit refuses only a name that is
// already live (published). A name matching a pending, unpublished or rejected
// listing is saved like any other submission, the visitor gets the normal
// answer, and the admin is told instead: a note at the top of the alert email
// and name_matches on each pending row from GET /api/admin. sendEmail and the
// database are fakes; nothing here sends email or touches the real database.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

process.env.SUPABASE_URL = 'https://example.supabase.co/rest/v1/';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
process.env.TURNSTILE_SECRET_KEY = 'turnstile-secret';
process.env.ADMIN_PASSWORD = 'pw';

const sent = [];
require.cache[path.resolve(__dirname, '../lib/sendEmail.js')] = {
  id: 'sendEmail', filename: path.resolve(__dirname, '../lib/sendEmail.js'), loaded: true,
  exports: async (mail) => { sent.push(mail); },
};
const alert = require('../lib/adminAlert');
const submit = require('../api/submit');
const admin = require('../api/admin');
const { nameKey } = require('../lib/nameMatch');

let dupRows, dupFails, dupUrls, inserts, lists;
function reset() {
  sent.length = 0; alert._resetFloodForTests();
  dupRows = []; dupFails = false; dupUrls = []; inserts = [];
  lists = { pending: [], published: [], unpublished: [], rejected: [], unpublishedFails: false };
}
const json = (status, data) => ({ ok: status < 300, status, json: async () => data, text: async () => JSON.stringify(data),
                                  headers: { get: () => null } });
global.fetch = async (url, opts = {}) => {
  url = String(url);
  const method = opts.method || 'GET';
  if (url.includes('challenges.cloudflare.com')) return json(200, { success: JSON.parse(opts.body).response === 'good' });
  if (url.includes('/rest/v1/Opportunities?name=ilike')) {
    dupUrls.push(url);
    return dupFails ? json(500, { message: 'down' }) : json(200, dupRows);
  }
  if (url.includes('/rest/v1/Opportunities?select=id') && method === 'POST') {
    inserts.push(JSON.parse(opts.body));
    return json(201, [{ id: 4242 }]);
  }
  if (url.includes('/rest/v1/Feedback')) return json(200, []);
  const s = (url.match(/status=eq\.(\w+)/) || [])[1];
  if (url.includes('/rest/v1/Opportunities?') && s && method === 'GET') {
    if (s === 'unpublished' && lists.unpublishedFails) return json(500, { message: 'boom' });
    return json(200, lists[s] || []);
  }
  return json(500, {});   // geocoder: fails, which submit treats as non-fatal
};

let ipN = 0;
function call(handler, req) {
  return new Promise(resolve => {
    const res = { statusCode: 200, setHeader() {}, status(c) { this.statusCode = c; return this; },
                  json(b) { resolve({ status: this.statusCode, body: b }); }, end() { resolve({ status: this.statusCode }); } };
    handler(Object.assign({ method: 'POST', headers: { 'x-forwarded-for': '10.7.0.' + (++ipN) }, query: {} }, req), res);
  });
}
const listing = (extra) => Object.assign({
  name: 'Park Cleanup', description: 'Pick up litter', category: 'environment', age_display: '13+',
  when: 'Saturdays', where: 'Crossroads Park', address: '16000 NE 10th St', section: 'online',
  signup_link: 'https://example.org', signup_steps: 'Sign up | Show up', 'cf-turnstile-response': 'good',
}, extra);
const send = (extra) => call(submit, { body: listing(extra) });

test('a name that is already live is refused with a plain message, and nothing is saved or emailed', async () => {
  reset();
  dupRows = [{ id: 92, status: 'published' }];
  const r = await send();
  assert.strictEqual(r.status, 409);
  assert.strictEqual(r.body.error, '"Park Cleanup" is already listed on the site. If you think this is a mistake, please reach out directly.');
  assert.strictEqual(inserts.length, 0);
  assert.strictEqual(sent.length, 0);
});

test('a live match among others still refuses', async () => {
  reset();
  dupRows = [{ id: 91, status: 'unpublished' }, { id: 92, status: 'published' }];
  assert.strictEqual((await send()).status, 409);
  assert.strictEqual(inserts.length, 0);
});

test('a name matching a pending, unpublished or rejected listing is saved like any other, and the visitor is not told', async () => {
  for (const status of ['pending', 'unpublished', 'rejected']) {
    reset();
    dupRows = [{ id: 91, status }];
    const r = await send();
    assert.deepStrictEqual(r, { status: 200, body: { ok: true } }, status + ': the normal answer, nothing extra');
    assert.strictEqual(inserts.length, 1);
    assert.strictEqual(inserts[0].status, 'pending');
    assert.strictEqual(inserts[0].name, 'Park Cleanup');
  }
});

test('the alert email for a matching name has the note first and says so in the subject', async () => {
  reset();
  dupRows = [{ id: 102, status: 'rejected' }, { id: 91, status: 'unpublished' }];
  await send();
  assert.strictEqual(sent.length, 1);
  const m = sent[0];
  assert.strictEqual(m.subject, 'New Elpys submission (name already used): Park Cleanup');
  assert.match(m.html, /Same name as 2 listings already in the database/);
  assert.match(m.html, /rejected \(#102\)/);
  assert.match(m.html, /unpublished \(taken down\) \(#91\)/);
  assert.match(m.html, /saw a normal confirmation and wasn&#39;t told/);
  assert.ok(m.html.indexOf('Same name as') < m.html.indexOf('A new listing was submitted'), 'the note comes before everything else');
  assert.match(m.text, /^SAME NAME AS 2 LISTINGS ALREADY IN THE DATABASE\n• rejected \(#102\)\n• unpublished \(taken down\) \(#91\)\n/);
  assert.match(m.text, /admin-review\?id=4242/);
});

test('no match: the usual subject and no note', async () => {
  reset();
  await send();
  assert.strictEqual(sent[0].subject, 'New Elpys submission: Park Cleanup');
  assert.doesNotMatch(sent[0].html + sent[0].text, /Same name as|SAME NAME AS/i);
});

test('the check asks about every status, with ilike wildcards in the name escaped', async () => {
  reset();
  await send({ name: 'A_b%c' });
  assert.strictEqual(dupUrls.length, 1);
  assert.ok(dupUrls[0].includes('name=ilike.A%5C_b%5C%25c'), dupUrls[0]);
  assert.ok(!/status=/.test(dupUrls[0]), 'no status filter: the code decides');
});

test('if the check itself fails, the submission is still saved, with no note', async () => {
  reset();
  dupFails = true;
  const err = console.error; console.error = () => {};
  const r = await send();
  console.error = err;
  assert.deepStrictEqual(r, { status: 200, body: { ok: true } });
  assert.strictEqual(inserts.length, 1);
  assert.doesNotMatch(sent[0].html, /Same name as/);
});

test('submissionAlert never lists the new row itself as its own match', () => {
  const m = alert.submissionAlert({ name: 'X', category: 'food' }, 7, [{ id: 7, status: 'pending' }]);
  assert.strictEqual(m.subject, 'New Elpys submission: X');
});

test('nameKey ignores case, end spaces and runs of spaces', () => {
  assert.strictEqual(nameKey('  Park   Cleanup '), 'park cleanup');
  assert.strictEqual(nameKey('PARK CLEANUP'), nameKey('park cleanup'));
  assert.notStrictEqual(nameKey('Park Cleanup 2'), nameKey('Park Cleanup'));
  assert.strictEqual(nameKey(null), '');
});

const getAdmin = () => call(admin, { method: 'GET', headers: { 'x-admin-password': 'pw', 'x-forwarded-for': '10.8.0.' + (++ipN) }, body: undefined });

test('GET /api/admin: each pending row lists the other listings with the same name, any status, never itself', async () => {
  reset();
  lists.pending = [
    { id: 145, name: 'Park Cleanup', created_at: '2026-12-07T13:22:52Z' },
    { id: 146, name: ' park   CLEANUP', created_at: '2026-12-08T10:00:00Z' },
    { id: 147, name: 'Unique Thing', created_at: '2026-12-09T10:00:00Z' },
  ];
  lists.published = [{ id: 92, name: 'Something Else' }];
  lists.unpublished = [{ id: 91, name: 'PARK CLEANUP', created_at: '2026-07-07T03:59:01Z' }];
  lists.rejected = [{ id: 102, name: 'Park Cleanup', rejected_at: '2026-10-18T12:00:00Z', rejection_reason: 'No age policy' }];
  const r = await getAdmin();
  assert.strictEqual(r.status, 200);
  const byId = Object.fromEntries(r.body.pending.map(p => [p.id, p]));
  assert.deepStrictEqual(byId[145].name_matches.map(m => m.id + ':' + m.status), ['146:pending', '91:unpublished', '102:rejected']);
  assert.deepStrictEqual(byId[146].name_matches.map(m => m.id), [145, 91, 102]);
  assert.deepStrictEqual(byId[147].name_matches, []);
  const rej = byId[145].name_matches.find(m => m.id === 102);
  assert.strictEqual(rej.rejection_reason, 'No age policy');
  assert.strictEqual(rej.rejected_at, '2026-10-18T12:00:00Z');
  assert.ok(!('name_matches' in r.body.unpublished[0]), 'only pending rows get it');
});

test('GET /api/admin: a live listing with the same name (added outside /submit) is listed too', async () => {
  reset();
  lists.pending = [{ id: 150, name: 'Hopelink' }];
  lists.published = [{ id: 92, name: 'Hopelink' }];
  const r = await getAdmin();
  assert.deepStrictEqual(r.body.pending[0].name_matches.map(m => m.id + ':' + m.status), ['92:published']);
});

test('GET /api/admin: if the unpublished list fails, the rest still loads and matches from what did load', async () => {
  reset();
  lists.pending = [{ id: 145, name: 'Park Cleanup' }];
  lists.rejected = [{ id: 102, name: 'park cleanup' }];
  lists.unpublishedFails = true;
  const err = console.error; console.error = () => {};
  const r = await getAdmin();
  console.error = err;
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.unpublished, null);
  assert.deepStrictEqual(r.body.pending[0].name_matches.map(m => m.id), [102]);
});
