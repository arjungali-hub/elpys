// All of Elpys's own email goes out through Resend's HTTP API
// (https://api.resend.com), using the built-in fetch — no SDK, no dependency.
// RESEND_API_KEY (Vercel, Production + Preview) is a sending-only key
// restricted to elpysvolunteering.com.
//
//   sendEmail({ to, subject, html, text, headers })     one email
//   sendEmail.batch(messages, { idempotencyPrefix, deadline })
//                                                        many personalized emails
//                                                        (the weekly digest)
//
// sendEmail() resolves only once Resend has ACCEPTED the email and throws
// otherwise. lib/adminAlert.js and every caller rely on that: a failed send
// must never resolve quietly.
//
// What Resend's docs say, and what this file does about it (checked
// 2026-11-30 against resend.com/docs and the official resend-node source):
//   - Errors come back as JSON { statusCode, name, message }. 429 is used for
//     three different things: rate_limit_exceeded (10 requests/second per
//     team; worth a short retry) and daily_quota_exceeded /
//     monthly_quota_exceeded (the free plan's 100/day, resetting at midnight
//     UTC; retrying cannot help, so those are not retried). 5xx is retried.
//     Every other 4xx is a real rejection and is thrown at once.
//   - An Idempotency-Key (max 256 chars, remembered 24h) makes a retry return
//     the original response instead of sending again. One random key per
//     sendEmail() call, reused across that call's retries only.
//   - POST /emails/batch takes up to 100 emails; each item supports the same
//     fields as a single send, including custom `headers` (only attachments
//     are unsupported). With `x-batch-validation: permissive` the valid ones
//     are sent and the response is { data: [{ id }], errors: [{ index,
//     message }] }, index being the 0-based position in that request. That
//     response shape is in resend-node's types, not the REST reference page,
//     so results are mapped by the error indexes, not by data's positions.

const crypto = require('crypto');

const RESEND_API = 'https://api.resend.com';

// Hard-coded rather than env vars, like the published address already being
// hard-coded in the HTML: an env var is one more Vercel setting that can be
// forgotten.
//
// FROM is the verified sending domain. Nothing receives mail at
// notifications@, so it is never the address a person should reply to.
const FROM = 'Elpys <notifications@elpysvolunteering.com>';
// The real, read mailbox: the one published everywhere else on the site, and
// the one a subscriber should actually reach if they hit reply.
const HELLO_ELPYS_EMAIL = 'hello.elpys@gmail.com';

const REQUEST_TIMEOUT_MS = 8000;   // backstop; the alert path caps its own wait
const MAX_RETRIES        = 2;
const MAX_RETRY_WAIT_MS  = 2000;   // total sleep across one call's retries
const BATCH_SIZE         = 100;    // Resend's per-request maximum
const NOT_RETRYABLE_429  = ['daily_quota_exceeded', 'monthly_quota_exceeded'];

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function apiKey() {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('RESEND_API_KEY is not set');
  return key;
}

// Never let the key into a message, even if something upstream echoed it.
function scrub(s, key) {
  s = String(s == null ? '' : s);
  return key ? s.split(key).join('[redacted]') : s;
}

function isRetryable(status, body) {
  if (status >= 500) return true;
  if (status === 429) return !(body && NOT_RETRYABLE_429.indexOf(body.name) !== -1);
  return false;
}

// Seconds from a retry-after header, as ms; null when absent or unreadable.
function retryAfterMs(res) {
  const v = res && res.headers && typeof res.headers.get === 'function' ? res.headers.get('retry-after') : null;
  if (v == null || v === '') return null;
  const n = Number(v);
  return isFinite(n) && n >= 0 ? n * 1000 : null;
}

// POSTs JSON to Resend with timeout, bounded retries and an idempotency key.
// Resolves to the parsed JSON body of a 2xx; throws an Error (with .status
// and .code when Resend answered) otherwise. opts.deadline (epoch ms) stops
// retries, and shortens the request timeout, so a caller with its own time
// budget is never pushed past it.
async function postToResend(path, body, idempotencyKey, extraHeaders, opts) {
  opts = opts || {};
  const key = apiKey();
  let waited = 0;

  for (let attempt = 0; ; attempt++) {
    const timeLeft = opts.deadline ? opts.deadline - Date.now() : Infinity;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(1, Math.min(REQUEST_TIMEOUT_MS, timeLeft)));
    let res;
    try {
      res = await fetch(RESEND_API + path, {
        method: 'POST',
        headers: Object.assign({
          Authorization: 'Bearer ' + key,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        }, extraHeaders || {}),
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err) {
      // Network failure or our own timeout. Not retried: only an answer from
      // Resend (429/5xx) is, per the retry rule above.
      const what = err && err.name === 'AbortError' ? 'timed out' : 'failed (' + scrub(err && err.message, key) + ')';
      throw new Error('Resend request ' + what);
    } finally {
      clearTimeout(timer);
    }

    const text = await res.text().catch(() => '');
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (_) { /* not JSON */ }

    if (res.ok) return json || {};

    if (isRetryable(res.status, json) && attempt < MAX_RETRIES) {
      const wanted = retryAfterMs(res);
      const delay = Math.min(wanted == null ? 250 * (attempt + 1) : wanted, MAX_RETRY_WAIT_MS - waited);
      const fitsDeadline = !opts.deadline || Date.now() + delay + 1000 < opts.deadline;
      if (delay >= 0 && waited < MAX_RETRY_WAIT_MS && fitsDeadline) {
        waited += delay;
        await sleep(delay);
        continue;
      }
    }

    const name = json && json.name ? json.name : null;
    const message = json && json.message ? json.message : (text ? text.slice(0, 300) : res.statusText || '');
    const err = new Error(scrub('Resend rejected the request (HTTP ' + res.status + (name ? ' ' + name : '') + '): ' + message, key));
    err.status = res.status;
    if (name) err.code = name;
    throw err;
  }
}

function toPayload({ to, subject, html, text, headers }) {
  const payload = {
    from: FROM,
    to: Array.isArray(to) ? to : [to],
    reply_to: HELLO_ELPYS_EMAIL,
    subject,
    html,
    text,
  };
  if (headers && typeof headers === 'object' && Object.keys(headers).length) payload.headers = headers;
  return payload;
}

async function sendEmail(mail) {
  apiKey();                                   // fail fast, before building anything
  const idempotencyKey = crypto.randomUUID(); // once per call, shared by its retries
  await postToResend('/emails', toPayload(mail), idempotencyKey);
}

// Sends many personalized emails in chunks of up to 100, one request after
// another (Resend's limit is 10 requests/second; sequential stays far under
// it). Permissive validation: one bad address never stops anyone else's.
//
// Returns { results } with one entry per message, in the same order:
//   { status: 'sent', id }      accepted by Resend
//   { status: 'failed', error } rejected (that item, or its whole chunk)
//   { status: 'unsent' }        never attempted: opts.deadline arrived first
//
// opts.idempotencyPrefix: each chunk's key is `<prefix>-<chunkIndex>`, reused
// only for that chunk's retries. Make the prefix unique per run (a random run
// id), never per day, or a second run the same day would be swallowed as a
// duplicate of the first.
async function sendBatch(messages, opts) {
  opts = opts || {};
  apiKey();
  const prefix = opts.idempotencyPrefix || ('batch-' + crypto.randomUUID());
  const results = new Array(messages.length);

  for (let start = 0, chunkIndex = 0; start < messages.length; start += BATCH_SIZE, chunkIndex++) {
    const chunk = messages.slice(start, start + BATCH_SIZE);
    // Leave a second of the budget for the response to be written.
    if (opts.deadline && Date.now() + 1000 >= opts.deadline) {
      for (let i = start; i < messages.length; i++) results[i] = { status: 'unsent' };
      break;
    }
    try {
      const body = await postToResend('/emails/batch', chunk.map(toPayload), prefix + '-' + chunkIndex,
        { 'x-batch-validation': 'permissive' }, { deadline: opts.deadline });
      const errors = Array.isArray(body.errors) ? body.errors : [];
      const failedAt = {};
      errors.forEach(e => {
        if (e && Number.isInteger(e.index) && e.index >= 0 && e.index < chunk.length) {
          failedAt[e.index] = String(e.message || 'Rejected by Resend');
        }
      });
      const ids = Array.isArray(body.data) ? body.data.map(d => d && d.id) : [];
      let next = 0;
      chunk.forEach((_, i) => {
        if (i in failedAt) results[start + i] = { status: 'failed', error: failedAt[i] };
        else results[start + i] = { status: 'sent', id: ids[next++] };
      });
    } catch (err) {
      // The whole request was refused (quota, auth, timeout…): every message
      // in this chunk failed with that reason. Later chunks still get tried.
      const reason = (err && err.message) || String(err);
      chunk.forEach((_, i) => { results[start + i] = { status: 'failed', error: reason }; });
    }
  }
  return { results };
}

module.exports = sendEmail;
module.exports.batch = sendBatch;
module.exports.FROM = FROM;
module.exports.REPLY_TO = HELLO_ELPYS_EMAIL;
