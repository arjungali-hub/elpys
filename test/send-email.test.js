// Plain-node test, no framework — run with: node test/send-email.test.js
// lib/sendEmail.js against a stubbed global.fetch: nothing here may make a
// real network request (there is a live digest subscriber, and this must not
// risk sending them anything). Covers single sends, retries and idempotency,
// error reporting, and the batch sender the weekly digest uses.

const KEY = 're_test_key_not_real_123456';
process.env.RESEND_API_KEY = KEY;

let calls = [];
let responder = () => ({ status: 200, body: { id: 'email_1' } });
global.fetch = async (url, opts) => {
  const call = { url: String(url), method: opts.method, headers: opts.headers, body: JSON.parse(opts.body) };
  calls.push(call);
  const r = responder(call, calls.length);
  return {
    ok: r.status >= 200 && r.status < 300, status: r.status, statusText: '',
    headers: { get: name => (r.headers || {})[name.toLowerCase()] || null },
    text: async () => (r.raw != null ? r.raw : JSON.stringify(r.body)),
  };
};

const sendEmail = require('../lib/sendEmail');

let fails = 0;
const check = (label, cond, detail) => {
  if (!cond) { fails++; console.log('FAIL ' + label + (detail !== undefined ? '  -> ' + JSON.stringify(detail) : '')); }
  else console.log('ok   ' + label);
};
const reset = (fn) => { calls = []; responder = fn || (() => ({ status: 200, body: { id: 'email_1' } })); };
async function rejects(p) { try { await p; return null; } catch (e) { return e; } }

async function main() {
  console.log('=== a single send: URL, auth, body ===');
  reset();
  await sendEmail({ to: 'subscriber@example.com', subject: 'Test', html: '<p>hi</p>', text: 'hi' });
  const c = calls[0];
  check('one request', calls.length === 1, calls.length);
  check('POST https://api.resend.com/emails', c.url === 'https://api.resend.com/emails' && c.method === 'POST', [c.url, c.method]);
  check('Authorization: Bearer <key>', c.headers.Authorization === 'Bearer ' + KEY);
  check('JSON content type', c.headers['Content-Type'] === 'application/json');
  check('from is the hard-coded notifications address', c.body.from === 'Elpys <notifications@elpysvolunteering.com>', c.body.from);
  check('reply_to is hello.elpys@gmail.com', c.body.reply_to === 'hello.elpys@gmail.com', c.body.reply_to);
  check('to is an array', Array.isArray(c.body.to) && c.body.to.length === 1 && c.body.to[0] === 'subscriber@example.com', c.body.to);
  check('subject/html/text passed through', c.body.subject === 'Test' && c.body.html === '<p>hi</p>' && c.body.text === 'hi');
  check('no headers field when none given', !('headers' in c.body));
  check('an Idempotency-Key is sent', typeof c.headers['Idempotency-Key'] === 'string' && c.headers['Idempotency-Key'].length >= 16);

  console.log('\n=== optional headers pass through; two sends get different keys ===');
  reset();
  await sendEmail({ to: ['a@example.com'], subject: 'S', html: 'h', text: 't', headers: { 'X-Test': '1' } });
  await sendEmail({ to: 'b@example.com', subject: 'S', html: 'h', text: 't' });
  check('headers passed through', calls[0].body.headers && calls[0].body.headers['X-Test'] === '1', calls[0].body.headers);
  check('array `to` kept as is', calls[0].body.to.length === 1 && calls[0].body.to[0] === 'a@example.com');
  check('each call has its own idempotency key', calls[0].headers['Idempotency-Key'] !== calls[1].headers['Idempotency-Key']);

  console.log('\n=== missing RESEND_API_KEY throws without a request ===');
  reset();
  delete process.env.RESEND_API_KEY;
  let e = await rejects(sendEmail({ to: 'x@example.com', subject: 's', html: 'h', text: 't' }));
  process.env.RESEND_API_KEY = KEY;
  check('throws "RESEND_API_KEY is not set"', e && e.message === 'RESEND_API_KEY is not set', e && e.message);
  check('fetch never called', calls.length === 0, calls.length);

  console.log('\n=== 422 throws with status and Resend message, not retried ===');
  reset(() => ({ status: 422, body: { statusCode: 422, name: 'validation_error', message: 'Invalid `to` field.' } }));
  e = await rejects(sendEmail({ to: 'bad', subject: 's', html: 'h', text: 't' }));
  check('throws', !!e);
  check('message has the status', e && /422/.test(e.message), e && e.message);
  check('message has Resend\'s name and message', e && /validation_error/.test(e.message) && /Invalid `to` field\./.test(e.message), e && e.message);
  check('not retried', calls.length === 1, calls.length);
  check('error carries .status and .code', e && e.status === 422 && e.code === 'validation_error');

  console.log('\n=== 401/403 not retried either ===');
  reset(() => ({ status: 403, body: { name: 'invalid_permission', message: 'nope' } }));
  e = await rejects(sendEmail({ to: 'x@example.com', subject: 's', html: 'h', text: 't' }));
  check('403 throws after one request', e && calls.length === 1, calls.length);

  console.log('\n=== 429 then 200 succeeds after one retry, same Idempotency-Key ===');
  reset((call, n) => n === 1 ? { status: 429, body: { name: 'rate_limit_exceeded', message: 'Too many requests' }, headers: { 'retry-after': '0' } } : { status: 200, body: { id: 'ok' } });
  e = await rejects(sendEmail({ to: 'x@example.com', subject: 's', html: 'h', text: 't' }));
  check('resolved', e === null, e && e.message);
  check('two requests', calls.length === 2, calls.length);
  check('same Idempotency-Key on the retry', calls[0].headers['Idempotency-Key'] === calls[1].headers['Idempotency-Key']);

  console.log('\n=== daily quota 429 is not retried ===');
  reset(() => ({ status: 429, body: { name: 'daily_quota_exceeded', message: 'You have exceeded your daily email sending quota.' } }));
  e = await rejects(sendEmail({ to: 'x@example.com', subject: 's', html: 'h', text: 't' }));
  check('throws once, naming the quota', e && calls.length === 1 && /daily_quota_exceeded/.test(e.message), [calls.length, e && e.message]);

  console.log('\n=== 500 three times throws after 2 retries ===');
  reset(() => ({ status: 500, body: { name: 'application_error', message: 'An unexpected error occurred.' } }));
  const t0 = Date.now();
  e = await rejects(sendEmail({ to: 'x@example.com', subject: 's', html: 'h', text: 't' }));
  check('throws', e && /500/.test(e.message), e && e.message);
  check('exactly 3 requests (1 + 2 retries)', calls.length === 3, calls.length);
  check('one key across all three', new Set(calls.map(x => x.headers['Idempotency-Key'])).size === 1);
  check('retry waits stay under ~2s', Date.now() - t0 < 2500, Date.now() - t0);

  console.log('\n=== a huge retry-after is capped ===');
  reset((call, n) => n < 3 ? { status: 503, body: { message: 'down' }, headers: { 'retry-after': '30' } } : { status: 200, body: {} });
  const t1 = Date.now();
  e = await rejects(sendEmail({ to: 'x@example.com', subject: 's', html: 'h', text: 't' }));
  check('total wait under ~2.5s despite retry-after: 30', Date.now() - t1 < 2500, Date.now() - t1);

  console.log('\n=== the API key never appears in an error ===');
  reset(() => ({ status: 400, body: { name: 'validation_error', message: 'bad key ' + KEY } }));
  e = await rejects(sendEmail({ to: 'x@example.com', subject: 's', html: 'h', text: 't' }));
  check('key scrubbed from a message that echoed it', e && e.message.indexOf(KEY) === -1 && /\[redacted\]/.test(e.message), e && e.message);
  reset(() => ({ status: 500, raw: '<html>oops</html>' }));
  e = await rejects(sendEmail({ to: 'x@example.com', subject: 's', html: 'h', text: 't' }));
  check('non-JSON error body still throws, without the key', e && /500/.test(e.message) && e.message.indexOf(KEY) === -1, e && e.message);
  const realFetch = global.fetch;
  global.fetch = async () => { throw new Error('connect ECONNREFUSED'); };
  e = await rejects(sendEmail({ to: 'x@example.com', subject: 's', html: 'h', text: 't' }));
  global.fetch = realFetch;
  check('network failure throws, without the key', e && /failed/.test(e.message) && e.message.indexOf(KEY) === -1, e && e.message);

  console.log('\n=== batch: 250 messages -> 100/100/50, in order ===');
  reset((call) => ({ status: 200, body: { data: call.body.map((_, i) => ({ id: 'id' + i })) } }));
  const msgs = Array.from({ length: 250 }, (_, i) => ({ to: 'u' + i + '@example.com', subject: 'S' + i, html: 'h' + i, text: 't' + i,
    headers: { 'List-Unsubscribe': '<https://x/u' + i + '>' } }));
  let out = await sendEmail.batch(msgs, { idempotencyPrefix: 'digest-run1' });
  check('3 requests', calls.length === 3, calls.length);
  check('to /emails/batch', calls.every(x => x.url === 'https://api.resend.com/emails/batch'));
  check('sizes 100/100/50', calls.map(x => x.body.length).join('/') === '100/100/50', calls.map(x => x.body.length));
  check('order kept', calls[0].body[0].to[0] === 'u0@example.com' && calls[1].body[0].to[0] === 'u100@example.com' && calls[2].body[49].to[0] === 'u249@example.com');
  check('permissive validation header', calls.every(x => x.headers['x-batch-validation'] === 'permissive'));
  check('every item has from/reply_to', calls.every(x => x.body.every(m => m.from === sendEmail.FROM && m.reply_to === 'hello.elpys@gmail.com')));
  check('item headers carried', calls[2].body[49].headers['List-Unsubscribe'] === '<https://x/u249>');
  check('keys digest-run1-0/1/2', calls.map(x => x.headers['Idempotency-Key']).join(',') === 'digest-run1-0,digest-run1-1,digest-run1-2', calls.map(x => x.headers['Idempotency-Key']));
  check('250 results, all sent', out.results.length === 250 && out.results.every(r => r.status === 'sent'));

  console.log('\n=== batch: permissive per-item errors map to the right people ===');
  reset((call) => {
    const isSecond = call.headers['Idempotency-Key'].endsWith('-1');
    const bad = isSecond ? [3] : [0, 57];
    return { status: 200, body: { data: call.body.filter((_, i) => bad.indexOf(i) === -1).map((_, i) => ({ id: 'ok' + i })),
      errors: bad.map(index => ({ index, message: 'Invalid `to` field at ' + index })) } };
  });
  out = await sendEmail.batch(msgs.slice(0, 150), { idempotencyPrefix: 'digest-run2' });
  const failedTo = out.results.map((r, i) => r.status === 'failed' ? msgs[i].to : null).filter(Boolean);
  check('failed = u0, u57, u103', failedTo.join(',') === 'u0@example.com,u57@example.com,u103@example.com', failedTo);
  check('their reasons kept', out.results[103].error === 'Invalid `to` field at 3', out.results[103]);
  check('everyone else sent', out.results.filter(r => r.status === 'sent').length === 147);

  console.log('\n=== batch: a chunk\'s key stays the same across its retries ===');
  reset((call, n) => n === 2 ? { status: 500, body: { message: 'blip' } } : { status: 200, body: { data: call.body.map(() => ({ id: 'x' })) } });
  out = await sendEmail.batch(msgs.slice(0, 150), { idempotencyPrefix: 'digest-run3' });
  check('3 requests: chunk 0, chunk 1 (500), chunk 1 retry', calls.length === 3, calls.length);
  check('keys -0, -1, -1', calls.map(x => x.headers['Idempotency-Key']).join(',') === 'digest-run3-0,digest-run3-1,digest-run3-1', calls.map(x => x.headers['Idempotency-Key']));
  check('all 150 sent', out.results.every(r => r.status === 'sent'));

  console.log('\n=== batch: a whole-chunk refusal fails that chunk only ===');
  reset((call, n) => n === 1 ? { status: 422, body: { name: 'validation_error', message: 'bad chunk' } } : { status: 200, body: { data: call.body.map(() => ({ id: 'x' })) } });
  out = await sendEmail.batch(msgs.slice(0, 150), { idempotencyPrefix: 'digest-run4' });
  check('first 100 failed with the reason', out.results.slice(0, 100).every(r => r.status === 'failed' && /bad chunk/.test(r.error)));
  check('next 50 still sent', out.results.slice(100).every(r => r.status === 'sent'));

  console.log('\n=== batch: past the deadline, the rest is unsent, not attempted ===');
  reset((call) => ({ status: 200, body: { data: call.body.map(() => ({ id: 'x' })) } }));
  out = await sendEmail.batch(msgs.slice(0, 150), { idempotencyPrefix: 'digest-run5', deadline: Date.now() + 500 });
  check('no request made', calls.length === 0, calls.length);
  check('all 150 unsent', out.results.every(r => r.status === 'unsent'));

  console.log('\nFAILURES: ' + fails);
  process.exit(fails ? 1 : 0);
}

main();
