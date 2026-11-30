// Weekly digest — each subscriber gets one email a week, on their own fixed
// weekday, with the new opportunities matching their interests. The cron runs
// DAILY and sends only to that day's group (see "Daily groups" below).
// Triggered by Vercel cron (Authorization: Bearer $CRON_SECRET), or by hand
// with the admin password (x-admin-password header; ?day=0..6 to test a
// specific group).

const crypto = require('crypto');
const sendEmail = require('../lib/sendEmail');
const { layout, ALERT_TO } = require('../lib/adminAlert');
const { checkAdminPassword } = require('../lib/adminAuth');
const { SITE_URL } = require('../lib/siteUrl');

// Matches api/submit.js and api/review.js: tolerates SUPABASE_URL given with or
// without the /rest/v1/ suffix, which would otherwise 404 every query silently.
function restBase(url) {
  if (!url) return null;
  let u = String(url).trim();
  if (!u.endsWith('/')) u += '/';
  if (!/\/rest\/v1\/$/.test(u)) u += 'rest/v1/';
  return u;
}

const SUPABASE_REST = restBase(process.env.SUPABASE_URL); // https://xxx.supabase.co/rest/v1/
const SUPABASE_KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY;
const CRON_SECRET   = process.env.CRON_SECRET;

function supaHeaders(extra) {
  return Object.assign({ apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY }, extra || {});
}

function _parseSchedule(when) {
  const w = (when || '').toLowerCase();
  const days = [], times = [];
  if (/monday|tuesday|wednesday|thursday|friday|\bweekday|\bmon\b|\btue\b|\bwed\b|\bthu\b|\bfri\b/.test(w)) days.push('weekdays');
  if (/saturday|sunday|\bweekend|\bsat\b|\bsun\b/.test(w)) days.push('weekends');
  if (!days.length) { days.push('weekdays'); days.push('weekends'); }
  if (/\bmorning\b|\b(8|9|10|11)\s*am\b/.test(w)) times.push('morning');
  if (/\bafternoon\b|\bnoon\b|\b(12|1|2|3|4)\s*pm\b/.test(w)) times.push('afternoon');
  if (/\bevening\b|\b(5|6|7|8|9|10|11)\s*pm\b/.test(w)) times.push('evening');
  const ranges = w.match(/\b(\d{1,2})\s*[–\-]\s*\d{1,2}\s*pm\b/g) || [];
  ranges.forEach(r => {
    const s = parseInt(r);
    if (s >= 8 && s <= 11 && !times.includes('morning'))   times.push('morning');
    else if ((s === 12 || (s >= 1 && s <= 4)) && !times.includes('afternoon')) times.push('afternoon');
    else if (s >= 5 && s <= 9 && !times.includes('evening')) times.push('evening');
  });
  if (!times.length) { times.push('morning'); times.push('afternoon'); times.push('evening'); }
  return { days, times };
}

const WEEKDAY_KEYS = ['monday','tuesday','wednesday','thursday','friday'];
const WEEKEND_KEYS = ['saturday','sunday'];

function availabilityMatches(schedule, availability) {
  if (!availability || typeof availability !== 'object') return true;
  const hasSlots = Object.values(availability).some(slots => Array.isArray(slots) && slots.length > 0);
  if (!hasSlots) return true;
  return schedule.days.some(oppDay => {
    const keys = oppDay === 'weekdays' ? WEEKDAY_KEYS : WEEKEND_KEYS;
    return keys.some(d => {
      const userSlots = availability[d] || [];
      return schedule.times.some(t => userSlots.includes(t));
    });
  });
}

// ── Daily groups ─────────────────────────────────────────────────────────────
//
// Resend's free plan allows 100 emails a day and 3,000 a month IN TOTAL: this
// digest, the inbox alerts (lib/adminAlert.js, api/review-alerts.js) and
// Supabase's sign-up / password-reset emails all count. A Monday-only digest
// to everyone would break at about 100 subscribers. So every subscriber has a
// fixed digest day (profiles.digest_day), the cron runs every day at 08:00
// UTC, and each run sends only to that day's group.
//
// Days are UTC weekdays numbered like JavaScript's getUTCDay():
// 0 = Sunday, 1 = Monday … 6 = Saturday. Subscribers who existed when this
// shipped were backfilled to 1, so they kept their Monday digest.
//
// DIGEST_DAILY_CAP = 90 leaves about 10 a day for the other email. 7 × 90 =
// 630 subscribers is the most the free plan supports; with every day full
// that is about 2,700–2,790 digest emails a month (30–31 days × 90), leaving
// roughly 210–300 a month for everything else under the 3,000 limit.
// DIGEST_WARN_AT = 560 (an average of 80 a day) is where the spare room for
// sign-up and alert emails gets thin, so Krish hears about it before the cap.
const DIGEST_DAILY_CAP   = 90;
const DAYS               = 7;
const DIGEST_CAPACITY    = DAYS * DIGEST_DAILY_CAP;   // 630
const DIGEST_WARN_AT     = 560;
const FIRST_LOOKBACK_MS  = 7 * 86400 * 1000;          // a first digest covers the last 7 days
const MAX_LOOKBACK_MS    = 14 * 86400 * 1000;         // never more, so a resubscriber isn't flooded
const BUDGET_MS          = 50 * 1000;                 // 60s maxDuration, 10s of headroom
const SUBJECT            = 'New volunteer opportunities this week — Elpys';
const WARN_TASK          = 'digest_warn_alert';       // task_runs rows: when each alert was last sent
const CAPACITY_TASK      = 'digest_capacity_alert';

// Days in the order "soonest first, counting from tomorrow": today comes
// last, so a new subscriber isn't sent a digest the same day they're assigned.
function daysFromTomorrow(today) {
  const out = [];
  for (let i = 1; i <= DAYS; i++) out.push((today + i) % DAYS);
  return out;
}

const createdMs = p => { const t = Date.parse(p.created_at); return isFinite(t) ? t : 0; };
const validDay  = d => Number.isInteger(d) && d >= 0 && d < DAYS;

// Pure: who gets which day this run. Returns
//   { dayOf: Map(id -> day), assigned: [{id, day}], moved: [{id, from, to}], counts }
// 1. Anyone without a day goes, one at a time (oldest profile first), to the
//    day with the fewest eligible subscribers; ties go to the soonest day
//    counting from tomorrow.
// 2. Any day over DIGEST_DAILY_CAP moves its extra people, newest profiles
//    first, to the least-full days that still have room. Nobody else's day
//    ever changes. When every day is full, extras stay where they are.
function planDays(profiles, today) {
  const order = daysFromTomorrow(today);
  const counts = new Array(DAYS).fill(0);
  const dayOf = new Map();
  profiles.forEach(p => { if (validDay(p.digest_day)) { dayOf.set(p.id, p.digest_day); counts[p.digest_day]++; } });

  const leastFull = (filter) => {
    let best = null;
    order.forEach(d => { if ((!filter || filter(d)) && (best === null || counts[d] < counts[best])) best = d; });
    return best;
  };

  const assigned = [];
  profiles.filter(p => !validDay(p.digest_day))
    .sort((a, b) => createdMs(a) - createdMs(b))
    .forEach(p => {
      const d = leastFull();
      dayOf.set(p.id, d); counts[d]++;
      assigned.push({ id: p.id, day: d });
    });

  const moved = [];
  for (let d = 0; d < DAYS; d++) {
    if (counts[d] <= DIGEST_DAILY_CAP) continue;
    const members = profiles.filter(p => dayOf.get(p.id) === d).sort((a, b) => createdMs(b) - createdMs(a));
    for (const p of members) {
      if (counts[d] <= DIGEST_DAILY_CAP) break;
      const to = leastFull(x => x !== d && counts[x] < DIGEST_DAILY_CAP);
      if (to === null) break;                          // every day is full: stays put
      dayOf.set(p.id, to); counts[d]--; counts[to]++;
      const wasNew = assigned.find(a => a.id === p.id);
      if (wasNew) wasNew.day = to; else moved.push({ id: p.id, from: d, to });
    }
  }
  return { dayOf, assigned, moved, counts };
}

// Timestamps compared in whole microseconds. Postgres keeps microseconds and
// JavaScript's Date only milliseconds, so parsing published_at with Date
// would make "published at .123456" equal to a digest_sent_through of .123
// and silently drop it from both digests. Returns null if unreadable.
function toMicros(ts) {
  if (ts instanceof Date) return ts.getTime() * 1000;
  const s = String(ts || '');
  const ms = Date.parse(s);
  if (!isFinite(ms)) return null;
  const frac = s.match(/T\d{2}:\d{2}:\d{2}\.(\d+)/);
  const extra = frac && frac[1].length > 3 ? parseInt(frac[1].slice(3, 6).padEnd(3, '0'), 10) : 0;
  return ms * 1000 + extra;
}

// A subscriber's window is (start, runStartedAt]: everything published since
// their last digest, at most 14 days back; 7 days back for a first digest.
function windowStartMicros(profile, runMicros) {
  const floor = runMicros - MAX_LOOKBACK_MS * 1000;
  const last = profile.digest_sent_through ? toMicros(profile.digest_sent_through) : null;
  if (last === null) return Math.max(runMicros - FIRST_LOOKBACK_MS * 1000, floor);
  return Math.min(Math.max(last, floor), runMicros);
}

function matchesFor(profile, opportunities, todayIso) {
  const interests = (Array.isArray(profile.interests) ? profile.interests : []).map(i => String(i).toLowerCase());
  return opportunities.filter(opp => {
    if (!opp.category) return false;
    const cats = opp.category.split(/[,·]/).map(c => c.trim().toLowerCase()).filter(Boolean);
    if (!interests.some(i => cats.includes(i))) return false;
    if (opp.opportunity_type === 'one_time') {
      // No weekly pattern to match against availability: every interested,
      // subscribed user hears about it. Defensively skip one already past.
      return !opp.event_date || opp.event_date >= todayIso;
    }
    return availabilityMatches(_parseSchedule(opp.when), profile.availability);
  });
}

// PATCH the same body onto many profiles, 100 ids per request. Returns the
// ids whose update failed (logged, never thrown).
async function patchProfiles(ids, body, what) {
  const failedIds = [];
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    try {
      const r = await fetch(SUPABASE_REST + 'profiles?id=in.(' + chunk.join(',') + ')', {
        method: 'PATCH',
        headers: supaHeaders({ 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
        body: JSON.stringify(body),
      });
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text().catch(() => '')).slice(0, 200));
    } catch (err) {
      console.error('Digest: could not save ' + what + ' for ' + chunk.length + ' profile(s):', err.message);
      failedIds.push(...chunk);
    }
  }
  return failedIds;
}

// When an alert was last sent (task_runs.last_run_at), or null.
async function lastSent(task) {
  try {
    const r = await fetch(SUPABASE_REST + 'task_runs?task_name=eq.' + task + '&select=last_run_at', { headers: supaHeaders() });
    if (!r.ok) return null;
    const rows = await r.json();
    return rows && rows[0] ? rows[0].last_run_at : null;
  } catch (_) { return null; }
}

async function markSent(task, note) {
  const now = new Date().toISOString();
  try {
    const r = await fetch(SUPABASE_REST + 'task_runs?on_conflict=task_name', {
      method: 'POST',
      headers: supaHeaders({ 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify({ task_name: task, last_run_at: now, updated_at: now, status: 'ok', note }),
    });
    if (!r.ok) console.error('Digest: could not record ' + task + ' (HTTP ' + r.status + '); it may be sent again.');
  } catch (err) { console.error('Digest: could not record ' + task + ':', err.message); }
}

async function sendCapacityAlert(kind, eligible) {
  const over = kind === 'capacity';
  const heading = over
    ? 'The weekly digest is past what Resend’s free plan can send.'
    : 'The weekly digest is getting close to Resend’s free plan limit.';
  const body = over
    ? 'There are ' + eligible + ' subscribers. The free plan can send the digest to at most ' + DIGEST_CAPACITY +
      ' (90 a day, every day of the week). Each day sends to the first 90 of that day’s group; the rest wait ' +
      'for a later run and miss nothing, but their digest is late.\n\nThe options: upgrade Resend to the Pro plan ' +
      '(no daily limit), or send the digest less often.'
    : 'There are ' + eligible + ' subscribers. The free plan can send the digest to at most ' + DIGEST_CAPACITY +
      ' (90 a day, every day of the week), and the room left for sign-up and alert emails is getting thin.\n\n' +
      'Soon you will need to upgrade Resend to the Pro plan (no daily limit), or send the digest less often.';
  const subject = over ? 'Elpys: weekly digest is over the free email limit' : 'Elpys: weekly digest is nearing the free email limit';
  try {
    await sendEmail({
      to: ALERT_TO, subject,
      html: layout({ heading, rows: [['Subscribers', String(eligible)], ['Free-plan maximum', String(DIGEST_CAPACITY)]], body }),
      text: heading + '\n\nSubscribers: ' + eligible + '\nFree-plan maximum: ' + DIGEST_CAPACITY + '\n\n' + body + '\n',
    });
    return true;
  } catch (err) {
    console.error('Digest: ' + kind + ' alert email failed:', err.message);
    return false;
  }
}

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json');

  // Allow Vercel cron secret OR admin password for manual testing. The admin
  // path goes through the shared constant-time, rate-limited check; the cron
  // secret is compared the same way rather than with ===.
  const authHeader = req.headers.authorization;
  const adminPw    = req.headers['x-admin-password'];

  const cronOk = CRON_SECRET && typeof authHeader === 'string' &&
    crypto.timingSafeEqual(
      crypto.createHash('sha256').update(authHeader).digest(),
      crypto.createHash('sha256').update('Bearer ' + CRON_SECRET).digest()
    );

  if (!cronOk) {
    const denied = checkAdminPassword(req, adminPw);
    if (denied) return res.status(denied.status).json(denied.body);
  }

  const siteUrl      = SITE_URL;
  // One timestamp for the whole run: every window is (start, runStartedAt],
  // and covered subscribers' digest_sent_through becomes exactly this.
  const runStartedAt = new Date();
  const runIso       = runStartedAt.toISOString();
  const runMicros    = toMicros(runStartedAt);
  const todayIso     = runIso.slice(0, 10);

  // The cron always sends today's (UTC) group. ?day=0..6 picks another group,
  // for testing, only on an admin-password request.
  let day = runStartedAt.getUTCDay();
  const qDay = req.query && req.query.day;
  if (!cronOk && qDay !== undefined && /^[0-6]$/.test(String(qDay))) day = Number(qDay);

  // 1. Everyone eligible (same filter as always), with their day and progress.
  const profilesRes = await fetch(
    SUPABASE_REST + 'profiles?unsubscribed=eq.false&interests=not.eq.%7B%7D&email=not.is.null' +
    '&select=id,interests,email,availability,created_at,digest_day,digest_sent_through',
    { headers: supaHeaders() }
  );
  if (!profilesRes.ok) return res.status(500).json({ error: 'Failed to fetch profiles' });
  const profiles = await profilesRes.json();

  if (!profiles.length) {
    return res.status(200).json({ ok: true, day, groupSize: 0, assigned: 0, moved: 0, totalProfiles: 0,
      message: 'No subscribed users — digest skipped.' });
  }

  // 2. Assign days to anyone without one, and rebalance any day over the cap.
  const plan = planDays(profiles, day);
  const changed = {};                                   // target day -> ids
  plan.assigned.forEach(a => { (changed[a.day] = changed[a.day] || []).push(a.id); });
  plan.moved.forEach(m => { (changed[m.to] = changed[m.to] || []).push(m.id); });
  const unsaved = new Set();
  for (const d of Object.keys(changed)) {
    (await patchProfiles(changed[d], { digest_day: Number(d) }, 'digest_day')).forEach(id => unsaved.add(id));
  }
  if (plan.moved.length) console.log('Digest: moved ' + plan.moved.length + ' subscriber(s) off full days:', JSON.stringify(plan.moved));

  // 3. Capacity alerts, from the scheduled run only. Over capacity: at most
  //    once a day. Nearing it: at most once a week. Remembered in task_runs.
  const eligible = profiles.length;
  if (cronOk && eligible > DIGEST_CAPACITY) {
    console.error('Digest OVER CAPACITY: ' + eligible + ' subscribers, the free plan supports ' + DIGEST_CAPACITY +
      '. Each day sends at most ' + DIGEST_DAILY_CAP + '; the rest are carried to a later run.');
    const last = await lastSent(CAPACITY_TASK);
    if (!last || String(last).slice(0, 10) !== todayIso) {
      if (await sendCapacityAlert('capacity', eligible)) await markSent(CAPACITY_TASK, eligible + ' subscribers');
    }
  } else if (cronOk && eligible > DIGEST_WARN_AT) {
    console.warn('Digest: ' + eligible + ' subscribers, past the ' + DIGEST_WARN_AT + ' early-warning mark (maximum ' + DIGEST_CAPACITY + ').');
    const last = await lastSent(WARN_TASK);
    const lastMs = last ? Date.parse(last) : NaN;
    if (!isFinite(lastMs) || runStartedAt.getTime() - lastMs >= 7 * 86400 * 1000) {
      if (await sendCapacityAlert('warning', eligible)) await markSent(WARN_TASK, eligible + ' subscribers');
    }
  }

  // 4. Today's group. Someone whose new day couldn't be saved is left out
  //    this run (their day would be re-decided next run, and could otherwise
  //    land them two digests in one week).
  const group = profiles.filter(p => plan.dayOf.get(p.id) === day && !unsaved.has(p.id));
  const base = { day, groupSize: group.length, assigned: plan.assigned.length, moved: plan.moved.length, totalProfiles: eligible };
  if (!group.length) {
    return res.status(200).json(Object.assign({ ok: true, sent: 0, skipped: 0, failed: 0, built: 0, unsent: 0, truncated: false },
      base, { message: 'Nobody in today’s group (day ' + day + ').' }));
  }

  // 5. Opportunities: one query covering the earliest window anyone in the
  //    group needs, then each person's own window filtered in code.
  const starts = new Map(group.map(p => [p.id, windowStartMicros(p, runMicros)]));
  const earliest = Math.min(...starts.values());
  const earliestIso = new Date(Math.floor(earliest / 1000)).toISOString();
  const oppRes = await fetch(
    SUPABASE_REST + 'Opportunities?status=eq.published' +
    '&published_at=gte.' + encodeURIComponent(earliestIso) + '&published_at=lte.' + encodeURIComponent(runIso) +
    '&select=id,name,description,slug,category,when,opportunity_type,event_date,published_at',
    { headers: supaHeaders() }
  );
  if (!oppRes.ok) return res.status(500).json(Object.assign({ error: 'Failed to fetch opportunities' }, base));
  const allOpps = (await oppRes.json()).map(o => Object.assign({}, o, { _pub: toMicros(o.published_at) }));

  // 6. Build one digest per person with matches. Building is pure string
  //    work; sending is the only part that can run out of time, so keeping
  //    them apart means the budget governs sends alone and a truncated run
  //    has an exact count of what was left.
  let sent = 0, skipped = 0;
  const failed = [];
  const noMatch = [];
  let jobs = [];
  for (const profile of group) {
    const start = starts.get(profile.id);
    const inWindow = allOpps.filter(o => o._pub !== null && o._pub > start && o._pub <= runMicros);
    const matched = matchesFor(profile, inWindow, todayIso);
    if (!matched.length) { skipped++; noMatch.push(profile.id); continue; }
    jobs.push(buildDigest(profile, matched, siteUrl));
  }

  // Over capacity, today's group sends at most DIGEST_DAILY_CAP emails:
  // whoever has waited longest goes first; the rest keep their
  // digest_sent_through and are covered, with nothing missed, next time.
  let carried = 0;
  if (jobs.length > DIGEST_DAILY_CAP) {
    const waited = j => (j.profile.digest_sent_through ? toMicros(j.profile.digest_sent_through) : -1);
    jobs.sort((a, b) => waited(a) - waited(b) || createdMs(a.profile) - createdMs(b.profile));
    carried = jobs.length - DIGEST_DAILY_CAP;
    console.error('Digest: day ' + day + ' has ' + jobs.length + ' emails to send; sending ' + DIGEST_DAILY_CAP +
      ', carrying ' + carried + ' to a later run.');
    jobs = jobs.slice(0, DIGEST_DAILY_CAP);
  }

  // ── Send phase ────────────────────────────────────────────────────────────
  //
  // A plain one-at-a-time send loop used to die, not with an error but by
  // being killed mid-loop: some people got that week's digest, the rest
  // silently did not. Now every digest goes through Resend's batch endpoint
  // (lib/sendEmail.js, sendEmail.batch): up to 100 personalized emails per
  // request. Permissive validation means one bad address fails alone and
  // lands in `failed`. maxDuration is 60s for this function only
  // (vercel.json); the run keeps its own 50s budget and stops itself before
  // the platform would kill it, so a truncated run REPORTS itself instead of
  // vanishing, and its unsent people simply stay due (step 7).
  //
  // Idempotency: one random run id per run (digest-<runId>-<chunk>), so a
  // retried chunk is never delivered twice. Manual reruns can't double-send
  // either, for a different reason: a second run the same day finds everyone
  // already covered with an empty window (since the first run), so it only
  // sends what was published in between.
  if (jobs.length > 80) {
    console.warn('Digest: ' + jobs.length + ' emails to send today. Resend\'s free plan allows 100 per day across ' +
      'ALL site email (digest, alerts, account emails), so this run may hit the daily cap.');
  }

  const sendStartedAt = Date.now();
  let truncated = false;
  const accepted = [];
  if (jobs.length) {
    const { results } = await sendEmail.batch(
      jobs.map(job => ({ to: job.to, subject: SUBJECT, html: job.html, text: job.text, headers: job.headers })),
      { idempotencyPrefix: 'digest-' + crypto.randomUUID(), deadline: sendStartedAt + BUDGET_MS }
    );
    results.forEach((r, n) => {
      if (r && r.status === 'sent') { sent++; accepted.push(jobs[n].profile.id); return; }
      if (r && r.status === 'unsent') { truncated = true; return; }
      const error = (r && r.error) || 'Unknown error';
      console.error('Failed to send to', jobs[n].to, error);
      failed.push({ to: jobs[n].to, error });
    });
  }

  // 7. Progress, only for what actually happened: accepted emails, and
  //    people with nothing new to send. Failed, unsent and carried people keep
  //    their old digest_sent_through, so their next run covers the gap. If
  //    this write fails, the worst case is a listing seen twice, never missed.
  const progressFailed = await patchProfiles(accepted.concat(noMatch), { digest_sent_through: runIso }, 'digest_sent_through');

  if (truncated) {
    // Loud on purpose: nothing threw, so the platform won't report it.
    console.error(
      'Digest TRUNCATED on time budget: sent ' + sent + ' of ' + jobs.length +
      ' built messages in ' + Math.round((Date.now() - sendStartedAt) / 1000) + 's. ' +
      (jobs.length - sent - failed.length) + ' subscriber(s) got nothing today and stay due. ' +
      'Raise maxDuration in vercel.json, or lower DIGEST_DAILY_CAP.'
    );
  }
  if (failed.length) {
    console.error('Digest finished with ' + failed.length + ' failed send(s):', JSON.stringify(failed));
  }

  const unsent = jobs.length - sent - failed.length;
  return res.status(200).json(Object.assign({
    ok: !truncated,
    sent,
    skipped,
    failed: failed.length,
    built: jobs.length,
    unsent,
    truncated,
    carried,
    progressNotSaved: progressFailed.length,
  }, base, {
    message: truncated
      ? 'TRUNCATED on time budget: sent ' + sent + ' of ' + jobs.length + ', ' + unsent + ' subscriber(s) got nothing. See logs.'
      : carried
        ? 'Sent to ' + sent + '; ' + carried + ' carried to a later run (over the free plan’s capacity).'
        : (failed.length
            ? 'Sent to ' + sent + ', skipped ' + skipped + ', ' + failed.length + ' failed to send (see logs).'
            : (!jobs.length ? 'No new matching opportunities for today’s group — nothing sent.' : undefined)),
  }));
};

// One subscriber's digest email.
function buildDigest(profile, matched, siteUrl) {
  const unsubUrl = siteUrl + '/api/unsubscribe?id=' + profile.id;

  const itemsHtml = matched.map(opp => {
    const url = siteUrl + '/' + encodeURIComponent(opp.slug || '');
    const dateLine = (opp.opportunity_type === 'one_time' && opp.event_date)
      ? '<p style="font-size:0.8125rem;font-weight:700;color:#111827;margin:0 0 0.4rem;">' + esc(formatDigestDate(opp.event_date)) + '</p>'
      : '';
    return (
      '<div style="border:1px solid #E5E7EB;border-radius:8px;padding:1rem 1.25rem;margin-bottom:0.75rem;">' +
        '<p style="font-size:1rem;font-weight:700;margin:0 0 0.3rem;color:#1A1A1A;">' + esc(opp.name) + '</p>' +
        dateLine +
        '<p style="font-size:0.875rem;color:#555;line-height:1.5;margin:0 0 0.6rem;">' + esc(opp.description || '') + '</p>' +
        '<a href="' + url + '" style="font-size:0.875rem;font-weight:600;color:#1A1A1A;text-decoration:none;">View opportunity →</a>' +
      '</div>'
    );
  }).join('');

  const html =
    '<!DOCTYPE html><html><body style="font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Helvetica,Arial,sans-serif;' +
    'background:#F7F7F7;margin:0;padding:2rem 1rem;">' +
    '<div style="max-width:540px;margin:0 auto;background:#fff;border-radius:12px;padding:2rem;border:1px solid #E5E7EB;">' +
      // The site's wordmark as a PNG (logos/elpys-email-logo.png, 3x for sharp
      // screens): email apps don't render the site's inline SVG. alt keeps
      // "Elpys" readable where images are blocked.
      '<img src="' + siteUrl + '/logos/elpys-email-logo.png" width="112" height="70" alt="Elpys" ' +
        'style="display:block;border:0;width:112px;height:70px;margin:0 0 0.75rem;">' +
      '<p style="font-size:0.875rem;color:#888;margin:0 0 1.75rem;">New volunteer opportunities matching your interests</p>' +
      itemsHtml +
      '<p style="font-size:0.875rem;color:#444;margin-top:1.5rem;line-height:1.55;">' +
        'Browse all opportunities at <a href="' + siteUrl + '" style="color:#1A1A1A;">' + siteUrl.replace('https://', '') + '</a>.' +
      '</p>' +
      '<hr style="border:none;border-top:1px solid #E5E7EB;margin:1.5rem 0;">' +
      '<p style="font-size:0.75rem;color:#888;margin:0;">' +
        'You\'re receiving this because you have an Elpys account with saved interests. ' +
        '<a href="' + unsubUrl + '" style="color:#888;">Unsubscribe</a>' +
      '</p>' +
    '</div></body></html>';

  const text =
    'New volunteer opportunities on Elpys\n\n' +
    matched.map(opp => {
      const url = siteUrl + '/' + encodeURIComponent(opp.slug || '');
      const datePrefix = (opp.opportunity_type === 'one_time' && opp.event_date) ? formatDigestDate(opp.event_date) + '\n' : '';
      return opp.name + '\n' + datePrefix + (opp.description || '') + '\n' + url;
    }).join('\n\n') +
    '\n\n---\nUnsubscribe: ' + unsubUrl;

  // List-Unsubscribe gives mail apps their own "Unsubscribe" button; the
  // -Post header (RFC 8058) makes it one click: the app POSTs to the same
  // URL, which api/unsubscribe.js handles exactly like the GET link.
  return { profile, to: profile.email, html, text, headers: {
    'List-Unsubscribe': '<' + unsubUrl + '>',
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  } };
}

// This runs in a cron job rather than a viewer's browser, so it formats in UTC
// explicitly instead of borrowing whatever timezone the server happens to be in.
// Separate from supabase-client.js's copy — different process, no shared module.
function formatDigestDate(iso) {
  if (!iso) return '';
  const [y, m, d] = String(iso).split('-').map(Number);
  if (!y || !m || !d) return iso;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

module.exports._internals = { planDays, windowStartMicros, toMicros, daysFromTomorrow, DIGEST_DAILY_CAP, DIGEST_WARN_AT, DIGEST_CAPACITY };
