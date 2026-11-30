// The seven-day digest rotation in api/send-digest.js, end to end through the
// REAL lib/sendEmail.js against an in-memory fake of the Supabase REST calls
// and of Resend. global.fetch is stubbed: nothing leaves this machine.
//
// Day numbers are UTC weekdays, 0 = Sunday (JavaScript's getUTCDay()).
const test = require('node:test');
const assert = require('node:assert');

process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
process.env.CRON_SECRET = 'cron';
process.env.ADMIN_PASSWORD = 'pw';
process.env.RESEND_API_KEY = 're_test_not_real';

const DAY_MS = 86400e3;
let db, resend;
const uuid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
function freshDb() {
  db = { profiles: [], opps: [], taskRuns: {}, failPatch: false };
  resend = { calls: [], emails: [], failTo: new Set() };
}
function profile(n, extra) {
  return Object.assign({ id: uuid(n), email: 'u' + n + '@example.com', interests: ['Food'], availability: {}, unsubscribed: false,
    created_at: new Date(Date.UTC(2026, 0, 1) + n * 60000).toISOString(), digest_day: null, digest_sent_through: null }, extra || {});
}
function opp(n, publishedAt, extra) {
  return Object.assign({ id: n, name: 'Listing ' + n, description: 'd', slug: 'listing-' + n, category: 'food', when: '',
    opportunity_type: 'recurring', event_date: null, status: 'published', published_at: publishedAt }, extra || {});
}

// PostgREST-ish: only the filters api/send-digest.js uses.
global.fetch = async (url, opts = {}) => {
  url = String(url);
  const method = opts.method || 'GET';
  const res = (status, data) => ({ ok: status < 300, status, statusText: '', headers: { get: () => null },
    json: async () => data, text: async () => (data == null ? '' : JSON.stringify(data)) });

  if (url.startsWith('https://api.resend.com/')) {
    const body = JSON.parse(opts.body);
    resend.calls.push({ url, headers: opts.headers, body });
    if (url.endsWith('/emails')) { resend.emails.push(body); return res(200, { id: 'single' }); }
    const errors = [];
    body.forEach((m, i) => { if (resend.failTo.has(m.to[0])) errors.push({ index: i, message: 'Invalid `to` field.' }); else resend.emails.push(m); });
    return res(200, { data: body.filter((_, i) => !errors.some(e => e.index === i)).map(() => ({ id: 'x' })), errors });
  }
  const u = new URL(url);
  const table = u.pathname.split('/').pop();
  const q = u.searchParams;
  if (table === 'profiles' && method === 'GET') {
    return res(200, db.profiles.filter(p => !p.unsubscribed && p.email && p.interests && p.interests.length).map(p => Object.assign({}, p)));
  }
  if (table === 'profiles' && method === 'PATCH') {
    if (db.failPatch) return res(500, { message: 'down' });
    const ids = q.get('id').replace(/^in\.\(|\)$/g, '').split(',');
    const body = JSON.parse(opts.body);
    db.profiles.forEach(p => { if (ids.indexOf(p.id) !== -1) Object.assign(p, body); });
    return res(204, null);
  }
  if (table === 'Opportunities') {
    const [gte, lte] = q.getAll('published_at').map(v => v.replace(/^(gte|lte)\./, ''));
    return res(200, db.opps.filter(o => o.published_at >= gte && o.published_at <= lte));
  }
  if (table === 'task_runs' && method === 'GET') {
    const name = q.get('task_name').replace(/^eq\./, '');
    return res(200, db.taskRuns[name] ? [db.taskRuns[name]] : []);
  }
  if (table === 'task_runs' && method === 'POST') {
    const row = JSON.parse(opts.body); db.taskRuns[row.task_name] = row; return res(201, null);
  }
  throw new Error('unexpected fetch ' + method + ' ' + url);
};

const handler = require('../api/send-digest');
const { planDays, windowStartMicros, toMicros } = handler._internals;

function run(req) {
  return new Promise(resolve => {
    const res = { statusCode: 200, setHeader() {}, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); } };
    handler(Object.assign({ method: 'GET', headers: { authorization: 'Bearer cron' }, query: {} }, req), res);
  });
}
const cron = () => run({});
const quiet = fn => async () => {
  const l = console.log, e = console.error, w = console.warn;
  console.log = () => {}; console.error = () => {}; console.warn = () => {};
  try { await fn(); } finally { console.log = l; console.error = e; console.warn = w; }
};
const today = () => new Date().getUTCDay();
const digestsTo = email => resend.emails.filter(m => m.to[0] === email && m.subject.startsWith('New volunteer'));

// ── Pure planning ──────────────────────────────────────────────────────────

test('assignment: least-full day, ties go to the soonest day counting from tomorrow (today last)', () => {
  const plan = planDays([profile(1)], 3);            // all empty, today Wednesday
  assert.strictEqual(plan.assigned[0].day, 4);        // Thursday
  const ps = [];
  for (let i = 0; i < 7; i++) ps.push(profile(i));
  const p2 = planDays(ps, 3);
  assert.deepStrictEqual(p2.assigned.map(a => a.day), [4, 5, 6, 0, 1, 2, 3]);   // oldest first, today last
  const p3 = planDays([profile(1, { digest_day: 4 }), profile(2, { digest_day: 5 }), profile(3)], 3);
  assert.strictEqual(p3.assigned[0].day, 6);          // 4 and 5 have one each
});

test('assignment never changes an existing day without overflow', () => {
  const ps = [];
  for (let i = 0; i < 50; i++) ps.push(profile(i, { digest_day: 1 }));
  ps.push(profile(99));
  const plan = planDays(ps, 1);
  assert.strictEqual(plan.moved.length, 0);
  assert.strictEqual(plan.assigned.length, 1);
  ps.slice(0, 50).forEach(p => assert.strictEqual(plan.dayOf.get(p.id), 1));
});

test('rebalancing: 100 on one day keeps 90 and moves the 10 newest to the least-full days', () => {
  const ps = [];
  for (let i = 0; i < 100; i++) ps.push(profile(i, { digest_day: 1 }));
  for (let i = 100; i < 105; i++) ps.push(profile(i, { digest_day: 2 }));   // Tuesday has 5
  const plan = planDays(ps, 1);
  assert.strictEqual(plan.counts[1], 90);
  assert.strictEqual(plan.moved.length, 10);
  assert.deepStrictEqual(plan.moved.map(m => m.id).sort(), ps.slice(90, 100).map(p => p.id).sort());   // the newest
  plan.moved.forEach(m => assert.notStrictEqual(m.to, 2, 'Tuesday (5) is fuller than the empty days'));
  assert.ok(plan.counts.every(c => c <= 90));
});

test('windows: first digest 7 days, never more than 14 days back', () => {
  const now = Date.now(), run = now * 1000;
  assert.strictEqual(windowStartMicros(profile(1), run), run - 7 * DAY_MS * 1000);
  const old = profile(2, { digest_sent_through: new Date(now - 40 * DAY_MS).toISOString() });
  assert.strictEqual(windowStartMicros(old, run), run - 14 * DAY_MS * 1000);
  const recent = profile(3, { digest_sent_through: new Date(now - 3 * DAY_MS).toISOString() });
  assert.strictEqual(windowStartMicros(recent, run), (now - 3 * DAY_MS) * 1000);
});

test('timestamps compare in microseconds, not milliseconds', () => {
  assert.strictEqual(toMicros('2026-11-30T08:00:00.123456+00:00') - toMicros('2026-11-30T08:00:00.123Z'), 456);
  assert.strictEqual(toMicros('2026-11-30T08:00:00Z'), Date.parse('2026-11-30T08:00:00Z') * 1000);
});

// ── Whole runs ─────────────────────────────────────────────────────────────

test('a run assigns, saves the days, and sends only today\'s group', quiet(async () => {
  freshDb();
  db.profiles.push(profile(1, { digest_day: today() }), profile(2, { digest_day: (today() + 1) % 7 }), profile(3));
  db.opps.push(opp(1, new Date(Date.now() - DAY_MS).toISOString()));
  const r = await cron();
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.day, today());
  assert.strictEqual(r.body.groupSize, 1);
  assert.strictEqual(r.body.assigned, 1);
  assert.strictEqual(r.body.moved, 0);
  assert.strictEqual(r.body.sent, 1);
  assert.strictEqual(digestsTo('u1@example.com').length, 1);
  assert.strictEqual(digestsTo('u2@example.com').length, 0);
  assert.ok(Number.isInteger(db.profiles[2].digest_day) && db.profiles[2].digest_day !== today(), 'new subscriber saved, not on today');
}));

test('progress: accepted and no-match advance, failed and unsent don\'t', quiet(async () => {
  freshDb();
  const d = today();
  db.profiles.push(profile(1, { digest_day: d }), profile(2, { digest_day: d }), profile(3, { digest_day: d, interests: ['Animals'] }));
  db.opps.push(opp(1, new Date(Date.now() - DAY_MS).toISOString()));
  resend.failTo.add('u2@example.com');
  const r = await cron();
  assert.strictEqual(r.body.sent, 1);
  assert.strictEqual(r.body.failed, 1);
  assert.strictEqual(r.body.skipped, 1);
  const by = id => db.profiles.find(p => p.id === uuid(id));
  assert.ok(by(1).digest_sent_through, 'accepted advanced');
  assert.strictEqual(by(2).digest_sent_through, null, 'failed did not advance');
  assert.ok(by(3).digest_sent_through, 'no-match advanced');
}));

test('unsent (time budget ran out) does not advance', quiet(async () => {
  freshDb();
  db.profiles.push(profile(1, { digest_day: today() }));
  db.opps.push(opp(1, new Date(Date.now() - DAY_MS).toISOString()));
  const sendEmail = require('../lib/sendEmail');
  const realBatch = sendEmail.batch;
  sendEmail.batch = async (msgs) => ({ results: msgs.map(() => ({ status: 'unsent' })) });
  const r = await cron();
  sendEmail.batch = realBatch;
  assert.strictEqual(r.body.truncated, true);
  assert.strictEqual(r.body.unsent, 1);
  assert.strictEqual(db.profiles[0].digest_sent_through, null);
}));

test('a manual same-day rerun sends nothing to people already covered', quiet(async () => {
  freshDb();
  db.profiles.push(profile(1, { digest_day: today() }));
  db.opps.push(opp(1, new Date(Date.now() - DAY_MS).toISOString()));
  await cron();
  assert.strictEqual(digestsTo('u1@example.com').length, 1);
  const again = await run({ headers: { 'x-admin-password': 'pw' }, query: { day: String(today()) } });
  assert.strictEqual(again.body.sent, 0);
  assert.strictEqual(digestsTo('u1@example.com').length, 1);
}));

test('nothing new published: still assigns, still advances today\'s group, sends nothing', quiet(async () => {
  freshDb();
  db.profiles.push(profile(1, { digest_day: today() }), profile(2));
  const r = await cron();
  assert.strictEqual(r.body.sent, 0);
  assert.strictEqual(r.body.assigned, 1);
  assert.ok(db.profiles[0].digest_sent_through, 'today\'s group advanced');
  assert.match(r.body.message, /nothing sent/);
}));

test('a listing lands in exactly one digest across runs, even after a move to another day', quiet(async () => {
  freshDb();
  const d = today();
  db.profiles.push(profile(1, { digest_day: d, digest_sent_through: new Date(Date.now() - 7 * DAY_MS).toISOString() }));
  db.opps.push(opp(1, new Date(Date.now() - 2 * DAY_MS).toISOString()));
  await cron();
  assert.strictEqual(digestsTo('u1@example.com').length, 1);
  // A new listing arrives, then the subscriber is moved to a different day and
  // that group's run happens (simulated by an admin ?day= run after the move).
  await new Promise(r => setTimeout(r, 5));
  db.opps.push(opp(2, new Date().toISOString()));
  const other = (d + 2) % 7;
  db.profiles[0].digest_day = other;
  await new Promise(r => setTimeout(r, 5));
  await run({ headers: { 'x-admin-password': 'pw' }, query: { day: String(other) } });
  const mails = digestsTo('u1@example.com');
  assert.strictEqual(mails.length, 2);
  assert.match(mails[0].text, /Listing 1/);
  assert.doesNotMatch(mails[0].text, /Listing 2/);
  assert.match(mails[1].text, /Listing 2/);
  assert.doesNotMatch(mails[1].text, /Listing 1/);
}));

test('?day= is ignored without the admin password (the cron always uses today)', quiet(async () => {
  freshDb();
  const r = await run({ query: { day: String((today() + 3) % 7) } });   // cron auth, no admin password
  db.profiles.push(profile(1, { digest_day: today() }));
  const r2 = await run({ query: { day: String((today() + 3) % 7) } });
  assert.strictEqual(r2.body.day, today());
  const noAuth = await run({ headers: {}, query: { day: '0' } });
  assert.strictEqual(noAuth.status, 401);
  void r;
}));

test('early warning: 570 subscribers sends it once a week; 550 sends nothing', quiet(async () => {
  freshDb();
  for (let i = 0; i < 570; i++) db.profiles.push(profile(i, { digest_day: i % 7 }));
  await cron();
  const warns = () => resend.emails.filter(m => /nearing the free email limit/.test(m.subject));
  assert.strictEqual(warns().length, 1);
  assert.strictEqual(warns()[0].to[0], 'hello.elpys@gmail.com');
  assert.match(warns()[0].text, /570/);
  assert.match(warns()[0].text, /630/);
  await cron();
  assert.strictEqual(warns().length, 1, 'not again the same week');
  db.taskRuns.digest_warn_alert.last_run_at = new Date(Date.now() - 8 * DAY_MS).toISOString();
  await cron();
  assert.strictEqual(warns().length, 2, 'again after a week');
  // An admin run never sends it.
  db.taskRuns.digest_warn_alert.last_run_at = new Date(Date.now() - 8 * DAY_MS).toISOString();
  await run({ headers: { 'x-admin-password': 'pw' } });
  assert.strictEqual(warns().length, 2);

  freshDb();
  for (let i = 0; i < 550; i++) db.profiles.push(profile(i, { digest_day: i % 7 }));
  await cron();
  assert.strictEqual(resend.emails.filter(m => /free email limit/.test(m.subject)).length, 0);
}));

test('over capacity (700): today sends at most 90, alert once a day, carried people keep their progress', quiet(async () => {
  freshDb();
  for (let i = 0; i < 700; i++) db.profiles.push(profile(i, { digest_day: i % 7 }));   // 100 per day
  db.opps.push(opp(1, new Date(Date.now() - DAY_MS).toISOString()));
  const r = await cron();
  assert.strictEqual(r.body.groupSize, 100);
  assert.strictEqual(r.body.sent, 90);
  assert.strictEqual(r.body.carried, 10);
  const caps = () => resend.emails.filter(m => /over the free email limit/.test(m.subject));
  assert.strictEqual(caps().length, 1);
  assert.match(caps()[0].text, /700/);
  const group = db.profiles.filter(p => p.digest_day === today());
  assert.strictEqual(group.filter(p => p.digest_sent_through).length, 90);
  assert.strictEqual(group.filter(p => !p.digest_sent_through).length, 10);
  await cron();
  assert.strictEqual(caps().length, 1, 'at most once a day');
  // The 10 carried now go first (they've waited longest).
  assert.strictEqual(group.filter(p => !p.digest_sent_through).length, 0);
}));

test('day saves that fail leave those people out of today\'s group', quiet(async () => {
  freshDb();
  db.failPatch = true;
  db.profiles.push(profile(1, { digest_day: today() }), profile(2));
  const r = await cron();
  assert.strictEqual(r.body.assigned, 1);
  assert.strictEqual(r.body.progressNotSaved, 1);
  assert.strictEqual(db.profiles[1].digest_day, null);
}));

test('every digest still carries the one-click unsubscribe headers', quiet(async () => {
  freshDb();
  db.profiles.push(profile(1, { digest_day: today() }));
  db.opps.push(opp(1, new Date(Date.now() - DAY_MS).toISOString()));
  await cron();
  const m = digestsTo('u1@example.com')[0];
  assert.strictEqual(m.headers['List-Unsubscribe'], '<https://www.elpysvolunteering.com/api/unsubscribe?id=' + uuid(1) + '>');
  assert.strictEqual(m.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
}));
