// Short "something arrived" emails to the Elpys inbox (hello.elpys@gmail.com):
// a new /submit submission, new feedback, or something new waiting in Data
// review / Analytics review (api/review-alerts.js).
//
// An alert is a convenience and must never cost a visitor their submission:
//   - callers send only AFTER their database write has succeeded;
//   - the wait is capped (WAIT_MS, and never past the function's own time
//     budget — api/*.js runs with maxDuration 10 in vercel.json), after which
//     the caller carries on and the send finishes or fails on its own;
//   - every failure is caught and logged here, never thrown;
//   - at most FLOOD_MAX visitor-triggered alerts per rolling 24 hours, counted
//     in memory per function instance like the rate limiters in api/submit.js
//     and api/feedback.js. Imperfect across instances, which is acceptable:
//     it exists so a bot that gets past Turnstile can't fill the inbox.

const sendEmail = require('./sendEmail');
const { matchLine } = require('./nameMatch');

const ALERT_TO    = 'hello.elpys@gmail.com';
const { SITE_URL: SITE } = require('./siteUrl');
const WAIT_MS     = 3000;
const FLOOD_MAX   = 30;
const FLOOD_WIN   = 24 * 60 * 60 * 1000;

let sentAt = [];   // timestamps of visitor-triggered alerts, this instance

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Subject lines are plain text: no line breaks, and a sensible length.
function subjectLine(s, max) {
  const one = String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  return one.length > max ? one.slice(0, max - 1).trimEnd() + '…' : one;
}

// Same look as the weekly digest email (api/send-digest.js). rows is a list of
// [label, value] pairs, already plain text; they are escaped here. notice is
// an optional { title, lines } box shown first, above everything else.
function layout({ heading, rows, body, button, notice }) {
  const rowsHtml = (rows || []).map(([k, v]) =>
    '<tr><td style="padding:0.3rem 1rem 0.3rem 0;color:#888;vertical-align:top;white-space:nowrap;">' + esc(k) + '</td>' +
    '<td style="padding:0.3rem 0;color:#1A1A1A;">' + esc(v) + '</td></tr>').join('');
  const bodyHtml = body
    ? '<p style="font-size:0.95rem;color:#1A1A1A;line-height:1.55;white-space:pre-wrap;margin:0 0 1.25rem;">' + esc(body) + '</p>'
    : '';
  const noticeHtml = notice
    ? '<div style="background:#FFF7ED;border:2px solid #C2410C;border-radius:8px;padding:0.9rem 1rem;margin:0 0 1.5rem;">' +
        '<p style="font-size:1rem;font-weight:700;color:#7C2D12;margin:0 0 0.35rem;">' + esc(notice.title) + '</p>' +
        (notice.lines || []).map(l => '<p style="font-size:0.9rem;color:#1A1A1A;line-height:1.5;margin:0.2rem 0 0;">' + esc(l) + '</p>').join('') +
      '</div>'
    : '';
  return '<!DOCTYPE html><html><body style="font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Helvetica,Arial,sans-serif;' +
    'background:#F7F7F7;margin:0;padding:2rem 1rem;">' +
    '<div style="max-width:540px;margin:0 auto;background:#fff;border-radius:12px;padding:2rem;border:1px solid #E5E7EB;">' +
      // The site's wordmark as a PNG (logos/elpys-email-logo.png, 3x for sharp
      // screens): email apps don't render the site's inline SVG. alt keeps
      // "Elpys" readable where images are blocked.
      '<img src="' + SITE + '/logos/elpys-email-logo.png" width="112" height="70" alt="Elpys" ' +
        'style="display:block;border:0;width:112px;height:70px;margin:0 0 0.75rem;">' +
      noticeHtml +
      '<p style="font-size:0.875rem;color:#888;margin:0 0 1.5rem;">' + esc(heading) + '</p>' +
      (rowsHtml ? '<table style="font-size:0.95rem;border-collapse:collapse;margin:0 0 1.5rem;">' + rowsHtml + '</table>' : '') +
      bodyHtml +
      (button ? '<a href="' + esc(button.href) + '" style="display:inline-block;background:#1A1A1A;color:#fff;text-decoration:none;' +
        'padding:0.65rem 1.1rem;border-radius:8px;font-size:0.95rem;font-weight:600;">' + esc(button.label) + '</a>' : '') +
    '</div></body></html>';
}

// Waits for p at most ms, then gives up waiting (p keeps running). Resolves
// to true if p finished in time.
function within(p, ms) {
  let timer;
  return Promise.race([
    p.then(() => true),
    new Promise(resolve => { timer = setTimeout(() => resolve(false), ms); }),
  ]).finally(() => clearTimeout(timer));
}

// For visitor-triggered alerts (submit, feedback). startedAt is when the
// request began, so the wait never runs the function past its time budget.
async function sendVisitorAlert(mail, startedAt, label) {
  try {
    const now = Date.now();
    sentAt = sentAt.filter(t => now - t < FLOOD_WIN);
    if (sentAt.length >= FLOOD_MAX) {
      console.warn('Alert email skipped (' + label + '): ' + FLOOD_MAX + ' already sent in the last 24h on this instance.');
      return;
    }
    const budget = Math.min(WAIT_MS, 9000 - (now - (startedAt || now)));
    if (budget < 500) {
      console.warn('Alert email skipped (' + label + '): not enough time left in this request.');
      return;
    }
    sentAt.push(now);
    const sending = sendEmail(Object.assign({ to: ALERT_TO }, mail))
      .catch(err => { console.error('Alert email failed (' + label + '):', err && err.message ? err.message : err); });
    const done = await within(sending, budget);
    if (!done) console.warn('Alert email still sending after ' + budget + 'ms (' + label + '); not waiting for it.');
  } catch (err) {
    console.error('Alert email error (' + label + '):', err && err.message ? err.message : err);
  }
}

// matches: other listings with the same name (pending, unpublished or
// rejected; /submit refuses a published one), as [{ id, status }]. When
// there are any, a note goes first and the subject says so. See
// lib/nameMatch.js.
function submissionAlert(row, id, matches) {
  const name = String(row.name || '').trim() || '(no name)';
  const cats = String(row.category || '').split(/\s*,\s*/).filter(Boolean)
    .map(c => c.replace(/\b\w/g, m => m.toUpperCase())).join(', ') || '—';
  const when = row.opportunity_type === 'one_time'
    ? 'One-time' + (row.event_date ? ', ' + row.event_date : '')
    : 'Recurring';
  const photos = (row.cover_image_url ? 1 : 0) + (Array.isArray(row.gallery_image_urls) ? row.gallery_image_urls.length : 0);
  const link = SITE + '/admin-review' + (id != null ? '?id=' + encodeURIComponent(id) : '');
  const rows = [['Name', name], ['Categories', cats], ['When', when], ['Photos', String(photos)]];
  const same = (Array.isArray(matches) ? matches : []).filter(m => m && m.id != null && String(m.id) !== String(id));
  const notice = same.length ? {
    title: 'Same name as ' + (same.length === 1 ? 'a listing' : same.length + ' listings') + ' already in the database',
    lines: same.map(m => '• ' + matchLine(m))
      .concat(['The person who sent it saw a normal confirmation and wasn\'t told.']),
  } : null;
  return {
    subject: subjectLine('New Elpys submission' + (same.length ? ' (name already used)' : '') + ': ' + subjectLine(name, 80), 100),
    html: layout({ heading: 'A new listing was submitted and is waiting for review.', rows, button: { href: link, label: 'Review it' }, notice }),
    text: (notice ? notice.title.toUpperCase() + '\n' + notice.lines.join('\n') + '\n\n' : '') +
      'A new listing was submitted and is waiting for review.\n\n' +
      rows.map(([k, v]) => k + ': ' + v).join('\n') + '\n\nReview it: ' + link + '\n',
  };
}

// Deliberately says only that feedback arrived: the message itself (which a
// teen may have put something personal in) stays in the database, where the
// privacy policy's 12-month deletion applies, rather than also sitting in a
// Gmail inbox that nothing deletes. Read it on /admin-feedback.
function feedbackAlert() {
  const link = SITE + '/admin-feedback';
  return {
    subject: 'New Elpys feedback',
    html: layout({ heading: 'New feedback was sent through the site. Open the feedback page to read it.',
                   button: { href: link, label: 'Open feedback' } }),
    text: 'New feedback was sent through the site. Open the feedback page to read it:\n' + link + '\n',
  };
}

module.exports = { sendVisitorAlert, submissionAlert, feedbackAlert, layout, esc, subjectLine, within, ALERT_TO, SITE,
  _resetFloodForTests: () => { sentAt = []; } };
