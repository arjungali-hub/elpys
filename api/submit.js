// Vercel serverless function — /api/submit
//
// Required environment variables:
//   SUPABASE_URL              (same as admin function)
//   SUPABASE_SERVICE_ROLE_KEY (same as admin function — INSERT uses service role,
//                              so the anon INSERT policy can be dropped entirely)
//   TURNSTILE_SECRET_KEY      Cloudflare Turnstile secret key
//                             (get from dash.cloudflare.com → Turnstile)
//
// The anon key INSERT policy ("Anyone can submit a pending opportunity") should be
// dropped from Supabase after deploying this function:
//   DROP POLICY IF EXISTS "Anyone can submit a pending opportunity" ON "Opportunities";

// Accepts SUPABASE_URL either as the bare project URL or with /rest/v1/ already
// on it — the rest of this file appends table names directly, so a missing
// suffix silently turns every query into a 404.
function restBase(url) {
  if (!url) return null;
  let u = String(url).trim();
  if (!u.endsWith('/')) u += '/';
  if (!/\/rest\/v1\/$/.test(u)) u += 'rest/v1/';
  return u;
}

const SUPABASE_URL      = restBase(process.env.SUPABASE_URL);
const SUPABASE_KEY      = process.env.SUPABASE_SERVICE_ROLE_KEY;

// Photos never travel through this function's own request body — a single
// 5MB image already exceeds Vercel's serverless function body limit — the
// browser uploads straight to Supabase Storage (supabase-client.js,
// uploadOpportunityImage) and only sends the resulting URL here. That URL is
// re-validated against the exact bucket/path shape the client is only ever
// able to produce, so a hand-rolled request can't claim an arbitrary external
// image (or an object outside uploads/) as if it were a real upload.
const STORAGE_IMAGE_PREFIX = SUPABASE_URL
  ? SUPABASE_URL.replace(/rest\/v1\/$/, 'storage/v1/object/public/opportunity-images/uploads/')
  : null;
const IMAGE_FILENAME_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$/;
const MAX_GALLERY_IMAGES = 8;

function isValidImageUrl(url) {
  if (!STORAGE_IMAGE_PREFIX || typeof url !== 'string') return false;
  return url.startsWith(STORAGE_IMAGE_PREFIX) && IMAGE_FILENAME_RE.test(url.slice(STORAGE_IMAGE_PREFIX.length));
}
// Trimmed: a trailing newline or stray space pasted into the Vercel dashboard
// is invisible there but makes Cloudflare answer "invalid-input-secret".
const TURNSTILE_SECRET  = (process.env.TURNSTILE_SECRET_KEY || '').trim();

// Cloudflare's siteverify error codes, translated into what to actually do.
const TURNSTILE_CODE_HELP = {
  'missing-input-secret':   'TURNSTILE_SECRET_KEY is not set on the server.',
  'invalid-input-secret':   'TURNSTILE_SECRET_KEY is not a valid Turnstile secret key (wrong value, or a site key was pasted instead of the secret key).',
  'missing-input-response': 'No CAPTCHA token was sent with the submission.',
  'invalid-input-response': 'The CAPTCHA token is malformed, or it was issued by a different site key than the secret key belongs to.',
  'timeout-or-duplicate':   'The CAPTCHA token was already used or has expired. Tokens are single-use and valid for about 5 minutes, so a retry must use a freshly issued token.',
  'bad-request':            'Cloudflare rejected the verification request as malformed.',
  'invalid-widget-id':      'The widget id in the token does not exist for this secret key.',
  'invalid-parsed-secret':  'The secret key could not be parsed.',
  'internal-error':         'Cloudflare had an internal error verifying the token. Retrying usually works.',
};

// ── In-memory rate limit store ────────────────────────────────────────────────
// Resets on each cold start / deploy. Per-instance, not global across Vercel
// function instances — good enough for low-volume spam deterrence at this scale.
const ipStore = new Map();
const RATE_MAX    = 10;
const RATE_WIN_MS = 60 * 60 * 1000; // 1 hour

// Entries were never removed once their window expired, so this Map grew by one
// entry per unique IP for the whole life of a warm instance — unbounded, on a
// 128MB function. It also made the privacy policy's "held in server memory for
// at most one hour" untrue: the window expired, the record did not. Sweeping on
// each request fixes both. O(n) per request is irrelevant at a size this stays
// small precisely because of the sweep.
function pruneExpired(store, windowMs, now) {
  for (const [key, rec] of store) {
    if (now - rec.windowStart >= windowMs) store.delete(key);
  }
}

function supabaseHeaders(extra) {
  return Object.assign({
    apikey:        SUPABASE_KEY,
    Authorization: 'Bearer ' + SUPABASE_KEY,
  }, extra);
}

// Geocoding lives in lib/geocode.js so /api/admin can reuse it when an
// admin edits an address after the fact.
const { geocodeAddress } = require('../lib/geocode');
const { sendVisitorAlert, submissionAlert } = require('../lib/adminAlert');
const { orderCategories, cleanCardDescription } = require('../lib/listingFields');

// Only http(s) and mailto links are accepted. Escaping stops an attribute
// breakout wherever this is rendered, but `javascript:` needs no quotes at all,
// and the admin panel shows this as a clickable link before approval.
function isSafeLink(url) {
  return /^(https?:\/\/|mailto:)/i.test(String(url || '').trim());
}

// The form's "Contact us first (email or phone)" option invites an email
// address in the sign-up field, and a bare address is neither http(s) nor
// mailto: — so the scheme check rejected exactly what the form asked for.
// Add the scheme rather than refuse the submission.
function normalizeLink(url) {
  const v = String(url || '').trim();
  if (!v || isSafeLink(v)) return v;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return 'mailto:' + v;
  // A bare domain or path ("bellevue.org/volunteer") is a web address with the
  // scheme left off, which is how people usually write them.
  if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(v)) return 'https://' + v;
  return v;
}

module.exports = async function handler(req, res) {
  try {
    return await handleSubmit(req, res);
  } catch (err) {
    console.error('/api/submit unhandled error:', err && err.stack ? err.stack : err);
    // The reason goes to the Vercel logs, not to the submitter — internal
    // error text tends to name tables, columns and configuration.
    return res.status(500).json({ error: 'Submission failed. Please try again.' });
  }
};

async function handleSubmit(req, res) {
  const startedAt = Date.now();
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.error('/api/submit misconfigured: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set');
    return res.status(500).json({ error: 'Submission failed. Please try again.' });
  }

  const body = req.body || {};

  // ── 1. Honeypot ───────────────────────────────────────────────────────────
  // Real users never see or fill this field. If it has a value, silently
  // return success without inserting so bots don't know they were caught.
  if (body.website) {
    return res.status(200).json({ ok: true });
  }

  // ── 2. Turnstile CAPTCHA verification ─────────────────────────────────────
  // Skipped if TURNSTILE_SECRET_KEY is not configured (e.g. local dev).
  if (TURNSTILE_SECRET) {
    const token = body['cf-turnstile-response'];
    if (!token) {
      return res.status(400).json({
        error:  'Please complete the CAPTCHA.',
        reason: 'no-token-in-request',
      });
    }

    let tsRes, tsRaw = '', ts = null;
    try {
      tsRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // remoteip is deliberately omitted: behind a proxy it can disagree with
        // the IP Cloudflare saw when issuing the token and fail verification.
        body: JSON.stringify({ secret: TURNSTILE_SECRET, response: token }),
      });
      tsRaw = await tsRes.text();
      try { ts = JSON.parse(tsRaw); } catch (_) { /* non-JSON — kept in tsRaw */ }
    } catch (err) {
      console.error('Turnstile siteverify request failed:', err && err.stack ? err.stack : err);
      return res.status(502).json({ error: 'Could not reach the CAPTCHA service. Please try again.' });
    }

    if (!ts || ts.success !== true) {
      const codes = (ts && Array.isArray(ts['error-codes'])) ? ts['error-codes'] : [];
      // Log the full picture server-side, including secret *shape* (never the
      // value) so a wrong/blank env var is distinguishable from a bad token.
      console.error('Turnstile verification failed:', JSON.stringify({
        httpStatus:   tsRes ? tsRes.status : null,
        errorCodes:   codes,
        raw:          tsRaw.slice(0, 300),
        tokenLength:  String(token).length,
        secretLength: TURNSTILE_SECRET.length,
        secretPrefix: TURNSTILE_SECRET.slice(0, 3),
      }));

      // The diagnostic detail (error codes, hints, secret shape) stays in the
      // log line above. Sending it to the browser told anyone who asked how the
      // server's Turnstile secret is configured.
      console.error('Turnstile hints:',
        codes.map(c => TURNSTILE_CODE_HELP[c] || ('Unrecognized Cloudflare error code: ' + c)).join(' '));

      // An expired or already-used token is worth naming: retrying works, but
      // only after the widget issues a fresh one.
      const stale = codes.indexOf('timeout-or-duplicate') !== -1;
      return res.status(400).json({
        error: stale
          ? 'That CAPTCHA has expired. Please complete it again and resubmit.'
          : 'CAPTCHA verification failed. Please try again.',
      });
    }
  }

  // ── 3. Rate limiting by IP ────────────────────────────────────────────────
  const ip  = (String(req.headers['x-forwarded-for'] || '')).split(',')[0].trim() || 'unknown';
  const now = Date.now();
  pruneExpired(ipStore, RATE_WIN_MS, now);
  const rec = ipStore.get(ip);
  if (rec && now - rec.windowStart < RATE_WIN_MS) {
    if (rec.count >= RATE_MAX) {
      return res.status(429).json({ error: 'Too many submissions from your connection. Please try again in an hour.' });
    }
    rec.count++;
  } else {
    ipStore.set(ip, { count: 1, windowStart: now });
  }

  // ── 4. Server-side field validation ───────────────────────────────────────
  const REQUIRED = ['name','description','category','age_display','when','where','address','section','signup_link','signup_steps'];
  for (const f of REQUIRED) {
    const v = body[f];
    const empty = !v || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && v.length === 0);
    if (empty) return res.status(400).json({ error: 'Missing required field: ' + f });
  }
  if (!['online','contact'].includes(body.section)) {
    return res.status(400).json({ error: 'Invalid section value.' });
  }
  // A bare email or a scheme-less domain is what people actually type, so
  // those are completed rather than rejected. Anything still without a safe
  // scheme afterwards is refused — this is the value that ends up in an href.
  const signupLink = normalizeLink(body.signup_link);
  if (!isSafeLink(signupLink)) {
    return res.status(400).json({
      error: 'The sign-up link must be a web address (https://…) or an email address.',
    });
  }
  // Optional links get the same treatment — website is rendered as an <a> on
  // the detail page, live_url in the map sidebar.
  const normalizedOptional = {};
  for (const field of ['website_url', 'live_url']) {
    if (!body[field]) continue;
    const v = normalizeLink(body[field]);
    if (!isSafeLink(v)) {
      return res.status(400).json({ error: 'Please give a valid web address for ' + field.replace('_url', '') + '.' });
    }
    normalizedOptional[field] = v;
  }

  // ── 5. Same-name check (case-insensitive) ─────────────────────────────────
  // Refused only when the name is already LIVE (published), which anyone can
  // see on the site anyway. A name matching a pending, unpublished or
  // rejected listing goes through like any other submission, so the visitor
  // learns nothing about listings that aren't public. Those matches are kept
  // for the alert email; the admin pages work them out again on their own
  // (api/admin.js), so a failed check here loses nothing. See lib/nameMatch.js.
  const submittedName = String(body.name).trim();
  // Escape ilike wildcards so the name is treated as a literal string
  const escapedName = submittedName.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
  let nameMatches = [];
  const dupRes = await fetch(
    SUPABASE_URL + 'Opportunities?name=ilike.' + encodeURIComponent(escapedName) + '&select=id,status&order=id.asc&limit=20',
    { headers: supabaseHeaders() }
  );
  if (!dupRes.ok) {
    // Not fatal, but a failure here almost always means the URL or key is
    // wrong, which would otherwise stay silent.
    console.error('Duplicate check failed:', dupRes.status, await dupRes.text().catch(() => ''));
  } else {
    const dups = await dupRes.json().catch(() => null);
    if (Array.isArray(dups)) {
      if (dups.some(d => d.status === 'published')) {
        return res.status(409).json({ error: '"' + submittedName + '" is already listed on the site. If you think this is a mistake, please reach out directly.' });
      }
      nameMatches = dups.map(d => ({ id: d.id, status: d.status }));
    }
  }

  // ── 6. Build sanitized payload ────────────────────────────────────────────
  // signup_steps is a TEXT column storing " | "-separated steps, e.g.
  //   "Register online | Complete the waiver | Show up"
  // Accept an array too, since a cached copy of the old form still posts one —
  // that mismatch is what stored ["a"] as a literal string on an earlier row.
  // Pipes inside a step would corrupt the delimiter, so they become slashes.
  const rawSteps = Array.isArray(body.signup_steps)
    ? body.signup_steps
    : String(body.signup_steps == null ? '' : body.signup_steps).split(/[\n|]/);
  const steps = rawSteps
    .map(s => String(s).replace(/\|/g, '/').trim())
    .filter(Boolean)
    .slice(0, 20);
  if (!steps.length) {
    return res.status(400).json({ error: 'Missing required field: signup_steps' });
  }
  const signupSteps = steps.join(' | ');

  // The card shows the description in two lines; longer text was cut off
  // with "…". The form stops typing at the limit; this refuses anything that
  // gets past it (an old cached copy of the form, or a direct request).
  const cardDesc = cleanCardDescription(body.description);
  if (cardDesc.error) {
    return res.status(400).json({ error: cardDesc.error });
  }

  // category is a TEXT column storing lowercase, comma-separated values, e.g.
  // "environment, community". The first one is the main category the
  // submitter picked (shown first, picks the fallback picture); the others
  // follow alphabetically. Accept "·" as a separator as well, which is how
  // the published rows are rendered and how an old form joined them.
  const category = orderCategories(body.category).join(', ');
  if (!category) {
    return res.status(400).json({ error: 'Missing required field: category' });
  }

  // ── 5b. Opportunity type + event date ─────────────────────────────────────
  const VALID_TYPES = ['recurring', 'one_time'];
  const opportunityType = VALID_TYPES.includes(body.opportunity_type) ? body.opportunity_type : 'recurring';

  let eventDate = null;
  if (opportunityType === 'one_time') {
    const raw = String(body.event_date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || isNaN(new Date(raw + 'T00:00:00Z').getTime())) {
      return res.status(400).json({ error: 'Please provide a valid event date.' });
    }
    // Plain string comparison (both YYYY-MM-DD) so the server's own timezone
    // can't shift what "today" means — reject a date that's already past.
    const todayIso = new Date().toISOString().slice(0, 10);
    if (raw < todayIso) {
      return res.status(400).json({ error: 'Event date must be today or in the future.' });
    }
    eventDate = raw;
  }

  const SCHEDULE_DAYS = ['monday','tuesday','wednesday','thursday','friday','saturday','sunday'];
  const SCHEDULE_SLOTS = ['morning','afternoon','evening'];
  let schedule = null;
  if (body.schedule && typeof body.schedule === 'object' && !Array.isArray(body.schedule)) {
    const clean = {};
    let hasEntry = false;
    for (const day of SCHEDULE_DAYS) {
      const slots = Array.isArray(body.schedule[day])
        ? body.schedule[day].filter(s => SCHEDULE_SLOTS.includes(s))
        : [];
      clean[day] = slots;
      if (slots.length) hasEntry = true;
    }
    if (hasEntry) schedule = clean;
  }

  // ── 5c. Photos (optional — never required to submit or to publish) ───────
  let coverImageUrl = null;
  if (body.cover_image_url) {
    if (!isValidImageUrl(body.cover_image_url)) {
      return res.status(400).json({ error: 'Invalid cover photo.' });
    }
    coverImageUrl = body.cover_image_url;
  }
  // The card-size copy of the cover: held to exactly the same rule as the
  // cover itself (this project's bucket, uploads/<uuid>.<ext>), and only kept
  // alongside a cover — a thumbnail without its cover is dropped.
  let coverThumbUrl = null;
  if (body.cover_thumb_url) {
    if (!isValidImageUrl(body.cover_thumb_url)) {
      return res.status(400).json({ error: 'Invalid cover photo.' });
    }
    if (coverImageUrl) coverThumbUrl = body.cover_thumb_url;
  }
  let galleryImageUrls = [];
  if (body.gallery_image_urls != null) {
    if (!Array.isArray(body.gallery_image_urls) || body.gallery_image_urls.length > MAX_GALLERY_IMAGES) {
      return res.status(400).json({ error: 'You can add up to ' + MAX_GALLERY_IMAGES + ' additional photos.' });
    }
    if (!body.gallery_image_urls.every(isValidImageUrl)) {
      return res.status(400).json({ error: 'Invalid gallery photo.' });
    }
    galleryImageUrls = body.gallery_image_urls;
  }
  // Plain text, rendered escaped. Dropped when there's no photo to credit.
  const photoCredit = (coverImageUrl || galleryImageUrls.length) && body.photo_credit
    ? String(body.photo_credit).replace(/\s+/g, ' ').trim().slice(0, 200) || null
    : null;

  // Geocode before inserting so the pending row already carries coordinates.
  // Deliberately awaited rather than fired off afterwards: the admin needs the
  // pin on the very first look at the card, and a failure here is non-fatal.
  const submittedAddress = String(body.address).trim().slice(0, 300);
  const geocoded = await geocodeAddress(submittedAddress);
  if (geocoded.error) {
    console.warn('Submission stored without coordinates:', JSON.stringify(submittedAddress), '-', geocoded.error);
  }

  const payload = {
    name:               String(body.name).trim().slice(0, 200),
    description:        cardDesc.value,
    long_description:   body.long_description ? String(body.long_description).trim().slice(0, 5000) : null,
    category:           category.slice(0, 100),
    age_display:        String(body.age_display).trim().slice(0, 100),
    age_min:            body.age_min ? (parseInt(body.age_min, 10) || null) : null,
    when:               String(body.when).trim().slice(0, 200),
    opportunity_type:   opportunityType,
    event_date:         eventDate,
    // Defense in depth: force schedule null for one-time rows even if the
    // client somehow sent one (matches the DB's event_date/type CHECK intent).
    schedule:           opportunityType === 'one_time' ? null : schedule,
    where:              String(body.where).trim().slice(0, 200),
    address:            submittedAddress,
    // Best-effort coordinates for the admin's map preview; null when the
    // geocoder couldn't place the address, which the panel flags for manual
    // entry. Either way the admin confirms them before the listing publishes.
    lat:                geocoded.lat,
    lng:                geocoded.lng,
    signup_link:        signupLink.slice(0, 500),
    signup_label:       body.signup_label ? String(body.signup_label).trim().slice(0, 50) : 'Sign up →',
    signup_steps:       signupSteps,
    section:            body.section,
    website:            normalizedOptional.website_url ? normalizedOptional.website_url.slice(0, 300) : null,
    contact_email:      body.contact_email ? String(body.contact_email).trim().slice(0, 200) : null,
    contact_phone:      body.contact_phone ? String(body.contact_phone).trim().slice(0, 50)  : null,
    card_note:          body.card_note   ? String(body.card_note).trim().slice(0, 500)  : null,
    admin_notes:        body.admin_notes ? String(body.admin_notes).trim().slice(0, 1000) : null,
    cover_image_url:    coverImageUrl,
    cover_thumb_url:    coverThumbUrl,
    gallery_image_urls: galleryImageUrls,
    photo_credit:       photoCredit,
    status:             'pending', // always set server-side, never from client
  };

  // ── 7. Insert via service role key ────────────────────────────────────────
  // Returns only the new row's id, for the link in the alert email below.
  async function insertRow(row) {
    const r = await fetch(SUPABASE_URL + 'Opportunities?select=id', {
      method:  'POST',
      headers: supabaseHeaders({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
      body:    JSON.stringify(row),
    });
    if (r.ok) {
      const rows = await r.json().catch(() => null);
      return { ok: true, id: Array.isArray(rows) && rows[0] ? rows[0].id : null };
    }
    const detail = await r.text().catch(() => '');
    let parsed = null;
    try { parsed = JSON.parse(detail); } catch (_) { /* not JSON — fall back to raw text */ }
    return { ok: false, status: r.status, detail, parsed };
  }

  // The row is saved: tell the Elpys inbox (lib/adminAlert.js — capped wait,
  // never throws), then answer exactly as before.
  async function saved(response) {
    await sendVisitorAlert(submissionAlert(payload, result.id, nameMatches), startedAt, 'submission');
    return res.status(200).json(response);
  }

  let result = await insertRow(payload);

  // The submit form's weekly schedule picker posts a `schedule` object, but the
  // Opportunities table has no such column — PostgREST rejects the whole insert
  // (PGRST204) even when the value is null, which failed every submission.
  // Drop it and retry rather than lose the submission; once the column exists
  // the first insert succeeds and this path stops running. To keep the
  // structured schedule (used for availability matching in the weekly digest):
  //   alter table "Opportunities" add column schedule jsonb;
  if (!result.ok && result.parsed && result.parsed.code === 'PGRST204' &&
      /schedule/.test(String(result.parsed.message || ''))) {
    console.warn('Opportunities.schedule column missing — retrying without it. ' +
                 'Add it with: alter table "Opportunities" add column schedule jsonb;');
    const retry = Object.assign({}, payload);
    delete retry.schedule;
    result = await insertRow(retry);
    if (result.ok) return saved({ ok: true, warning: 'schedule-column-missing' });
  }

  // Same trap, for cover_image_url/gallery_image_urls: this deploy can land
  // before the 20260926000000_opportunity_photos.sql migration is actually
  // run against the database (that migration must be applied by hand — see
  // its own header). Drop the photo fields and retry rather than lose the
  // whole submission; the photos themselves are already sitting in Storage
  // and are not re-uploaded here, but they'd be orphaned (never attached to a
  // row) until the columns exist and this listing is resubmitted or edited.
  if (!result.ok && result.parsed && result.parsed.code === 'PGRST204' &&
      /cover_image_url|gallery_image_urls|cover_thumb_url/.test(String(result.parsed.message || ''))) {
    console.warn('Opportunities cover_image_url/gallery_image_urls column(s) missing — retrying without them. ' +
                 'Run supabase/migrations/20260926000000_opportunity_photos.sql against the database.');
    const retry = Object.assign({}, payload);
    delete retry.cover_image_url;
    delete retry.cover_thumb_url;
    delete retry.gallery_image_urls;
    result = await insertRow(retry);
    if (result.ok) return saved({ ok: true, warning: 'photo-columns-missing' });
  }

  if (!result.ok) {
    const p = result.parsed;
    // PostgREST's complaint (message/details/hint/code) is logged in full —
    // it names tables, columns and constraints, so it does not go to the
    // submitter. Check the Vercel function logs when diagnosing a failure.
    console.error('Supabase insert failed:', result.status, JSON.stringify({
      message: (p && p.message) || String(result.detail || '').slice(0, 500) || null,
      details: (p && p.details) || null,
      hint:    (p && p.hint)    || null,
      code:    (p && p.code)    || null,
    }));

    return res.status(500).json({ error: 'Submission failed. Please try again.' });
  }

  return saved({ ok: true });
}
