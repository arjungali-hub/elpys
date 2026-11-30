// api/send-digest.js end to end through the REAL lib/sendEmail.js, with
// global.fetch stubbed for both Supabase and Resend, so nothing leaves this
// machine. Checks what actually reaches Resend: one batch request, the
// personal List-Unsubscribe headers, a per-run idempotency key, and that a
// bad address fails alone. Also api/unsubscribe.js answering the one-click
// POST those headers point mail apps at.
const test = require('node:test');
const assert = require('node:assert');

process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
process.env.CRON_SECRET = 'cron';
process.env.RESEND_API_KEY = 're_test_not_real';

const future = new Date(Date.now() + 10 * 86400e3).toISOString().slice(0, 10);
const OPPS = [{ id: 1, name: 'Tutoring Club', category: 'education', description: 'd', slug: 'tutoring-club', when: '',
                opportunity_type: 'one_time', event_date: future, published_at: new Date(Date.now() - 86400e3).toISOString() }];
const TODAY = new Date().getUTCDay();   // everyone is in today's group of the rotation
const UUIDS = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'];
const PROFILES = [
  { id: UUIDS[0], email: 'a@example.com', interests: ['Education'], availability: {}, digest_day: TODAY },
  { id: UUIDS[1], email: 'not-an-address', interests: ['Education'], availability: {}, digest_day: TODAY },
  { id: UUIDS[2], email: 'c@example.com', interests: ['Education'], availability: {}, digest_day: TODAY },
];

let resendCalls = [], patches = [];
global.fetch = async (url, opts = {}) => {
  url = String(url);
  const res = (status, data, headers) => ({ ok: status < 300, status, statusText: '', headers: { get: k => (headers || {})[k.toLowerCase()] || null },
    json: async () => data, text: async () => JSON.stringify(data) });
  if (url.startsWith('https://api.resend.com/')) {
    const body = JSON.parse(opts.body);
    resendCalls.push({ url, headers: opts.headers, body });
    const bad = body.map((m, i) => m.to[0].includes('@') ? -1 : i).filter(i => i >= 0);
    return res(200, { data: body.filter((_, i) => bad.indexOf(i) === -1).map((_, i) => ({ id: 'e' + i })),
      errors: bad.map(index => ({ index, message: 'Invalid `to` field.' })) });
  }
  if (url.includes('/Opportunities')) return res(200, OPPS);
  if (url.includes('/profiles') && opts.method === 'PATCH') {
    patches.push({ url, body: JSON.parse(opts.body) });
    return res(200, url.includes(UUIDS[0]) ? [{ id: UUIDS[0] }] : []);
  }
  if (url.includes('/profiles')) return res(200, PROFILES);
  throw new Error('unexpected fetch ' + url);
};

const digest = require('../api/send-digest');
const unsubscribe = require('../api/unsubscribe');

function run(handler, req) {
  return new Promise(resolve => {
    const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.statusCode = c; return this; },
      json(b) { resolve({ status: this.statusCode, body: b }); }, send(b) { resolve({ status: this.statusCode, body: b }); } };
    handler(req, res);
  });
}
const quiet = fn => async () => { const l = console.log, e = console.error; console.log = () => {}; console.error = () => {};
  try { await fn(); } finally { console.log = l; console.error = e; } };

test('every digest carries its own List-Unsubscribe and one-click headers; a bad address fails alone', quiet(async () => {
  resendCalls = [];
  const r = await run(digest, { method: 'GET', headers: { authorization: 'Bearer cron' }, query: {} });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(resendCalls.length, 1);
  const call = resendCalls[0];
  assert.strictEqual(call.url, 'https://api.resend.com/emails/batch');
  assert.strictEqual(call.headers['x-batch-validation'], 'permissive');
  assert.match(call.headers['Idempotency-Key'], /^digest-[0-9a-f-]{36}-0$/);
  assert.strictEqual(call.body.length, 3);
  call.body.forEach((m, i) => {
    const url = 'https://www.elpysvolunteering.com/api/unsubscribe?id=' + PROFILES[i].id;
    assert.strictEqual(m.headers['List-Unsubscribe'], '<' + url + '>');
    assert.strictEqual(m.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
    assert.ok(m.html.includes(url) && m.text.includes(url), 'the body links the same personal URL');
    assert.strictEqual(m.from, 'Elpys <notifications@elpysvolunteering.com>');
    assert.strictEqual(m.reply_to, 'hello.elpys@gmail.com');
  });
  assert.deepStrictEqual(
    { ok: r.body.ok, sent: r.body.sent, failed: r.body.failed, built: r.body.built, unsent: r.body.unsent, truncated: r.body.truncated, totalProfiles: r.body.totalProfiles },
    { ok: true, sent: 2, failed: 1, built: 3, unsent: 0, truncated: false, totalProfiles: 3 });
  assert.match(r.body.message, /1 failed to send/);
}));

test('a second run gets a different idempotency key (never swallowed as a duplicate)', quiet(async () => {
  resendCalls = [];
  await run(digest, { method: 'GET', headers: { authorization: 'Bearer cron' }, query: {} });
  await run(digest, { method: 'GET', headers: { authorization: 'Bearer cron' }, query: {} });
  assert.strictEqual(resendCalls.length, 2);
  assert.notStrictEqual(resendCalls[0].headers['Idempotency-Key'], resendCalls[1].headers['Idempotency-Key']);
}));

test('over 80 built emails logs a daily-cap warning but still sends', async () => {
  resendCalls = [];
  const saved = PROFILES.splice(0, PROFILES.length);
  for (let i = 0; i < 85; i++) PROFILES.push({ id: '44444444-4444-4444-8444-' + String(i).padStart(12, '0'), email: 'u' + i + '@example.com', interests: ['Education'], availability: {}, digest_day: TODAY });
  const warned = [], l = console.log, w = console.warn;
  console.log = () => {}; console.warn = (...a) => warned.push(a.join(' '));
  const r = await run(digest, { method: 'GET', headers: { authorization: 'Bearer cron' }, query: {} });
  console.log = l; console.warn = w;
  PROFILES.splice(0, PROFILES.length, ...saved);
  assert.strictEqual(r.body.sent, 85);
  assert.ok(warned.some(x => /may hit the daily cap/.test(x)), warned.join('\n'));
});

test('one-click: a POST to the unsubscribe URL unsubscribes and returns 2xx', async () => {
  patches = [];
  const r = await run(unsubscribe, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    query: { id: UUIDS[0] }, body: 'List-Unsubscribe=One-Click' });
  assert.ok(r.status >= 200 && r.status < 300, 'status ' + r.status);
  assert.strictEqual(patches.length, 1);
  assert.ok(patches[0].url.includes('id=eq.' + UUIDS[0]));
  assert.deepStrictEqual(patches[0].body, { unsubscribed: true });
});
