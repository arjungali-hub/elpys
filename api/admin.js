// Vercel serverless function — /api/admin
//
// Required environment variables (set in Vercel project settings):
//   SUPABASE_URL              e.g. https://xxxx.supabase.co/rest/v1/
//   SUPABASE_SERVICE_ROLE_KEY  the service_role secret from Supabase → Settings → API
//   ADMIN_PASSWORD             any secret string you choose

const { checkAdminPassword, adminSessionCookie } = require('../lib/adminAuth');
const { geocodeAddress }     = require('../lib/geocode');
const { gateReasons, humanIrsCheck, VERIFY_ACTION_REASONS } = require('../lib/verificationGate');
const { nameKey }            = require('../lib/nameMatch');
const { orderCategories, cleanCardDescription } = require('../lib/listingFields');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

// Same upload path and same validation as /api/submit (see that file's own
// comment): the admin edit form's photo fields upload straight to Supabase
// Storage from the browser too, so what reaches here is only ever a URL.
const STORAGE_IMAGE_PREFIX = SUPABASE_URL
  ? SUPABASE_URL.replace(/rest\/v1\/?$/, 'storage/v1/object/public/opportunity-images/uploads/')
  : null;
const IMAGE_FILENAME_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$/;
const MAX_GALLERY_IMAGES = 8;
const REJECT_REASON_MAX = 500;

function isValidImageUrl(url) {
  if (!STORAGE_IMAGE_PREFIX || typeof url !== 'string') return false;
  return url.startsWith(STORAGE_IMAGE_PREFIX) && IMAGE_FILENAME_RE.test(url.slice(STORAGE_IMAGE_PREFIX.length));
}

// Today's date in Pacific time as YYYY-MM-DD, for dated admin_notes lines
// (the same calendar the site uses for event dates).
function pacificDateIso() {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch (_) { return new Date().toISOString().slice(0, 10); }
}

// Site switches: features that are built but stay off the public site until
// someone turns them on at /admin-features. Stored in the site_features table
// (supabase/migrations/20261218000000_site_features.sql), one row per key,
// read by the public pages through supabase-client.js fetchSiteFeatures()
// (keys must match its SITE_FEATURE_KEYS). Only keys listed here can be
// changed; the label and description are what the admin page shows.
const SITE_FEATURES = [
  { key: 'search_bar',       label: 'Search bar',
    description: 'A search box above the filters on the homepage. Matches listing names, categories, descriptions and places as you type.' },
  { key: 'map_pin_clusters', label: 'Map pin clusters',
    description: 'On the map page, pins that overlap merge into one numbered bubble; clicking it zooms in and splits it.' },
];
const SITE_FEATURE_KEYS = new Set(SITE_FEATURES.map(f => f.key));

function supabaseHeaders(extra) {
  return Object.assign({
    apikey:        SUPABASE_KEY,
    Authorization: 'Bearer ' + SUPABASE_KEY,
  }, extra);
}

// Every switch in SITE_FEATURES, in that order, with its stored state.
function siteFeatureList(rows) {
  const byKey = new Map((rows || []).filter(r => r && typeof r.key === 'string').map(r => [r.key, r]));
  return SITE_FEATURES.map(f => {
    const row = byKey.get(f.key);
    return {
      key: f.key, label: f.label, description: f.description,
      enabled: !!(row && row.enabled === true),
      updated_at: (row && row.updated_at) || null,
      stored: !!row,
    };
  });
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-admin-password');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const denied = checkAdminPassword(req, req.headers['x-admin-password']);
  if (denied) return res.status(denied.status).json(denied.body);

  // Refreshed on every successful call (not just the inline login), so an
  // active admin session keeps middleware.js letting the page through — see
  // adminSessionCookie's own comment in lib/adminAuth.js.
  const cookie = adminSessionCookie();
  if (cookie) res.setHeader('Set-Cookie', cookie);

  // ── GET — return pending + published (+ unpublished, rejected, feedback) ────
  if (req.method === 'GET') {
    // A paused or unreachable Supabase project makes fetch reject outright,
    // which is the case this whole path exists for — unhandled, it produced a
    // bodyless 500 and the panel had nothing to show.
    let pendingRes, publishedRes, feedbackRes, rejectedRes, unpublishedRes, featuresRes;
    try {
      [pendingRes, publishedRes, feedbackRes, rejectedRes, unpublishedRes, featuresRes] = await Promise.all([
        fetch(SUPABASE_URL + 'Opportunities?status=eq.pending&select=*&order=created_at.asc',  { headers: supabaseHeaders() }),
        fetch(SUPABASE_URL + 'Opportunities?status=eq.published&select=*&order=name.asc', { headers: supabaseHeaders() }),
        fetch(SUPABASE_URL + 'Feedback?select=*&order=created_at.desc&limit=200', { headers: supabaseHeaders() }),
        // Read-only record on the Approve page of why each was turned down.
        fetch(SUPABASE_URL + 'Opportunities?status=eq.rejected&select=id,name,org_domain,website,created_at,rejected_at,rejection_reason&order=rejected_at.desc.nullslast&limit=200',
              { headers: supabaseHeaders() }),
        // Listings taken down by hand (status 'unpublished'). Not waiting for
        // approval, so never part of the pending queue above; shown in their
        // own section on /admin-approve, and opened on /admin-review. Full
        // rows, because admin-review shows and edits them.
        fetch(SUPABASE_URL + 'Opportunities?status=eq.unpublished&select=*&order=name.asc&limit=500',
              { headers: supabaseHeaders() }),
        // The site switches, for the /admin-features view. A side panel like
        // feedback: if this one request fails on its own it must not take the
        // queue down with it, hence its own catch.
        fetch(SUPABASE_URL + 'site_features?select=key,enabled,updated_at', { headers: supabaseHeaders() })
          .catch(err => { console.error('Admin GET could not load site_features:', err); return null; }),
      ]);
    } catch (err) {
      console.error('Admin GET could not reach Supabase:', err && err.stack ? err.stack : err);
      return res.status(502).json({
        error:   'Could not reach the database.',
        message: 'The Supabase project may be paused. Check the project status and try again.',
      });
    }
    // A failed query answers with a PostgREST error object, not an array. That
    // used to be handed straight to the panel, which then threw on .forEach and
    // rendered nothing, with no indication of why.
    async function rows(response, label) {
      const text = await response.text().catch(() => '');
      let parsed = null;
      try { parsed = JSON.parse(text); } catch (_) { /* keep raw */ }
      if (!response.ok || !Array.isArray(parsed)) {
        console.error('Admin GET failed for', label + ':', response.status, text.slice(0, 500));
        return { ok: false, status: response.status, message: (parsed && parsed.message) || null };
      }
      return { ok: true, rows: parsed };
    }

    const [pending, published, feedback, rejected, unpublished, featureRows] = await Promise.all([
      rows(pendingRes,     'pending'),
      rows(publishedRes,   'published'),
      rows(feedbackRes,    'feedback'),
      rows(rejectedRes,    'rejected'),
      rows(unpublishedRes, 'unpublished'),
      featuresRes ? rows(featuresRes, 'site_features') : { ok: false, status: 0, message: null },
    ]);

    // Feedback and the rejected list are side panels — losing either should
    // not blank the queue the admin actually came for. The two opportunity lists are the page.
    if (!pending.ok || !published.ok) {
      const bad = !pending.ok ? pending : published;
      return res.status(502).json({
        error:   'Could not load opportunities from the database.',
        message: bad.message || ('Supabase answered HTTP ' + bad.status + '.'),
      });
    }

    // Each pending row gets name_matches: the other listings (any status)
    // with the same name, so /admin-approve and /admin-review can put a note
    // on top of it. /submit no longer tells the visitor about a pending,
    // unpublished or rejected listing with that name (lib/nameMatch.js), so
    // this is where it shows up. Worked out here rather than stored, so it
    // also covers rows added by SQL and stays right after deletes. Built from
    // the lists already loaded above (rejected: the latest 200).
    const sameName = new Map();
    function addAll(list, status) {
      (list || []).forEach(r => {
        const key = nameKey(r.name);
        if (!key) return;
        if (!sameName.has(key)) sameName.set(key, []);
        sameName.get(key).push({
          id: r.id, status, name: r.name, created_at: r.created_at || null,
          rejected_at: r.rejected_at || null, rejection_reason: r.rejection_reason || null,
        });
      });
    }
    addAll(pending.rows, 'pending');
    addAll(published.rows, 'published');
    if (unpublished.ok) addAll(unpublished.rows, 'unpublished');
    if (rejected.ok) addAll(rejected.rows, 'rejected');
    pending.rows.forEach(r => {
      r.name_matches = (sameName.get(nameKey(r.name)) || []).filter(m => String(m.id) !== String(r.id));
    });

    return res.status(200).json({
      pending:   pending.rows,
      published: published.rows,
      feedback:  feedback.ok ? feedback.rows : [],
      rejected:  rejected.ok ? rejected.rows : [],
      // null (not []) when the query failed, so the page can say it couldn't
      // load rather than show "no unpublished listings".
      unpublished: unpublished.ok ? unpublished.rows : null,
      // Every known switch with its stored state; a key with no row counts as
      // off, the same way the public pages read it. null when the table
      // couldn't be read (e.g. not created yet), so the page can say so
      // rather than show switches it can't change.
      features: featureRows.ok ? siteFeatureList(featureRows.rows) : null,
    });
  }

  // ── POST — act on a row ─────────────────────────────────────────────────────
  if (req.method === 'POST') {
    const { action, id } = req.body || {};

    // Turn one site switch on or off. Keyed by feature, not by a listing id,
    // so it comes before the id check below. The change is live on the
    // public site as soon as this returns (pages read the table on load).
    if (action === 'set-feature') {
      const { key, enabled } = req.body;
      if (typeof key !== 'string' || !SITE_FEATURE_KEYS.has(key)) {
        return res.status(400).json({ error: 'Unknown feature.' });
      }
      if (typeof enabled !== 'boolean') {
        return res.status(400).json({ error: 'enabled must be true or false.' });
      }
      let r;
      try {
        r = await fetch(
          SUPABASE_URL + 'site_features?key=eq.' + encodeURIComponent(key),
          {
            method: 'PATCH',
            headers: supabaseHeaders({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
            body: JSON.stringify({ enabled, updated_at: new Date().toISOString() }),
          }
        );
      } catch (err) {
        console.error('Admin set-feature could not reach Supabase:', err);
        return res.status(502).json({ error: 'Could not reach the database.' });
      }
      const text = await r.text().catch(() => '');
      let parsed = null;
      try { parsed = JSON.parse(text); } catch (_) { /* leave raw */ }
      if (!r.ok) {
        console.error('Admin set-feature failed:', r.status, text.slice(0, 500));
        return res.status(r.status).json({
          error:   'Save failed.',
          message: (parsed && parsed.message) || text.slice(0, 500) || null,
        });
      }
      // PATCH answers 200 with [] when no row matched, which would look like
      // success while the public site stays unchanged.
      if (!Array.isArray(parsed) || parsed.length === 0) {
        return res.status(404).json({
          error: 'Nothing was saved: the switches table has no row for ' + key + '.',
        });
      }
      const row = parsed[0];
      return res.status(200).json({
        ok: true,
        feature: siteFeatureList([row]).find(f => f.key === key),
      });
    }

    if (!id) return res.status(400).json({ error: 'Missing id' });

    // PATCH with return=minimal answers 204 even when the filter matched no
    // rows, so a write that changed nothing looked identical to a successful
    // one. Ask for the rows back and treat an empty result as a failure.
    async function patchRow(body) {
      const r = await fetch(
        SUPABASE_URL + 'Opportunities?id=eq.' + encodeURIComponent(id),
        {
          method: 'PATCH',
          headers: supabaseHeaders({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
          body: JSON.stringify(body),
        }
      );
      const text = await r.text().catch(() => '');
      let parsed = null;
      try { parsed = JSON.parse(text); } catch (_) { /* leave raw */ }

      if (!r.ok) {
        console.error('Admin PATCH failed:', r.status, text);
        return {
          ok: false, status: r.status,
          payload: {
            error:   'Save failed.',
            message: (parsed && parsed.message) || text.slice(0, 500) || null,
            details: (parsed && parsed.details) || null,
            hint:    (parsed && parsed.hint)    || null,
            code:    (parsed && parsed.code)    || null,
          },
        };
      }
      if (!Array.isArray(parsed) || parsed.length === 0) {
        console.error('Admin PATCH matched no rows for id', id);
        return {
          ok: false, status: 404,
          payload: { error: 'Nothing was saved — no opportunity matched id ' + id + '.' },
        };
      }
      return { ok: true, row: parsed[0] };
    }

    // approve and verify both have to gate against the row that is actually
    // stored, not fields a request happens to include — trusting the request
    // body is how a stale tab or a hand-rolled request could publish an
    // unresearched org, and it is also how approve broke in the first place
    // (see mergeVerification below).
    async function fetchRow() {
      const r = await fetch(
        SUPABASE_URL + 'Opportunities?id=eq.' + encodeURIComponent(id) + '&select=*',
        { headers: supabaseHeaders() }
      );
      if (!r.ok) return null;
      const rows = await r.json().catch(() => null);
      return Array.isArray(rows) && rows[0] ? rows[0] : null;
    }

    // PATCH replaces a jsonb column wholesale — PostgREST has no partial
    // jsonb-merge semantics. The panel only ever sends verification.checks
    // (a human's own attestation: "I looked, none of the exclusions apply").
    // irs_revocation_check and wa_charity are a different claim — machine-
    // checkable facts a research pass wrote — and sending req.body.verification
    // straight through to patchRow silently deleted them, which is exactly
    // what the database trigger (the real gate) then rejected the write for.
    // Merge here instead: keep every existing top-level key of the stored
    // verification object, and set or replace only `checks` from the request.
    // Do not simplify this back to `verification: req.body.verification` —
    // that regression is what this function exists to prevent.
    function mergeVerification(storedVerification, requestVerification) {
      const stored = (storedVerification && typeof storedVerification === 'object' && !Array.isArray(storedVerification))
        ? storedVerification : {};
      const merged = Object.assign({}, stored);
      if (requestVerification && typeof requestVerification === 'object' && Array.isArray(requestVerification.checks)) {
        merged.checks = requestVerification.checks;
      }
      return merged;
    }

    if (action === 'approve') {
      const { lat, lng, slug } = req.body;
      if (!slug || lat == null || lng == null) {
        return res.status(400).json({ error: 'slug, lat, and lng are required to approve' });
      }

      const row = await fetchRow();
      if (!row) return res.status(404).json({ error: 'No opportunity matched id ' + id + '.' });

      // org_tier, org_domain, ein, wa_charity_number and verified_at are
      // deliberately read from the stored row, not the request body — a
      // hand-rolled request can claim anything about the org, but it can't
      // rewrite what a prior 'update' call actually persisted. Correct those
      // fields via 'update' first, then approve.
      const mergedVerification = mergeVerification(row.verification, req.body.verification);
      const reasons = gateReasons(Object.assign({}, row, { verification: mergedVerification }));
      if (reasons.length) {
        return res.status(422).json({
          error: 'Cannot publish',
          reasons,
          message: reasons.map(r => r.message).join(' '),
        });
      }

      const out = await patchRow({
        status: 'published',
        slug: slug.trim(),
        lat: parseFloat(lat),
        lng: parseFloat(lng),
        published_at: new Date().toISOString(),
        verification: mergedVerification,
      });
      if (!out.ok) return res.status(out.status).json(out.payload);
      return res.status(200).json({ ok: true });
    }

    // Stamps verified_at — the one place it is ever set, and only once the
    // row already stands on its own against the machine-checkable conditions
    // (1-3 and 6-8; not 4/5, which are about verified_at itself — an action
    // whose whole job is to set it can't be gated on it already being set).
    // No automated task calls this; it is a human clicking "Mark verified".
    if (action === 'verify') {
      const row = await fetchRow();
      if (!row) return res.status(404).json({ error: 'No opportunity matched id ' + id + '.' });

      // The panel sends its checklist along, so it is saved now rather than
      // only at approve (merged the same way approve merges it), and a
      // ticked "not automatically revoked" box with an irs.gov source can
      // supply condition 8 — see humanIrsCheck in lib/verificationGate.js.
      const sentChecks = req.body.verification && Array.isArray(req.body.verification.checks)
        ? req.body.verification.checks : null;
      let verification = row.verification;
      if (sentChecks) {
        verification = mergeVerification(row.verification, { checks: sentChecks });
        const irs = row.org_tier === 'charity' ? humanIrsCheck(sentChecks, row.verification) : null;
        if (irs) verification.irs_revocation_check = irs;
      }

      const reasons = gateReasons(Object.assign({}, row, { verification }))
        .filter(r => VERIFY_ACTION_REASONS.indexOf(r.reason) !== -1);
      if (reasons.length) {
        return res.status(422).json({
          error: 'Cannot mark verified',
          reasons,
          message: reasons.map(r => r.message).join(' '),
        });
      }

      const patch = { verified_at: new Date().toISOString() };
      if (sentChecks) patch.verification = verification;
      const out = await patchRow(patch);
      if (!out.ok) return res.status(out.status).json(out.payload);
      return res.status(200).json({ ok: true, verified_at: out.row.verified_at, verification: out.row.verification });
    }

    if (action === 'update') {
      // verification and verified_at are deliberately absent: verified_at is
      // only ever set by the verify action above, and verification is only
      // ever changed via approve's merge (for checks) or the weekly research
      // task (for irs_revocation_check/wa_charity) — a free-text field here
      // would let either be overwritten wholesale without going through
      // either of those paths.
      const EDITABLE = ['name','description','long_description','category','age_display','age_min',
                        'when','schedule','where','address','lat','lng','signup_link','signup_steps','section',
                        'card_note','signup_label','slug','admin_notes',
                        'website','contact_email','contact_phone','opportunity_type','event_date',
                        'org_tier','org_legal_name','ein','wa_charity_number','org_domain',
                        'cover_image_url','gallery_image_urls','photo_credit','cover_thumb_url'];
      const updates = {};
      for (const key of EDITABLE) {
        if (req.body[key] !== undefined) updates[key] = req.body[key];
      }
      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: 'No fields to update' });
      }

      // Same card-description limit as /submit, so an edit can't put back a
      // description that runs past the card's two lines.
      if (updates.description !== undefined) {
        const d = cleanCardDescription(updates.description);
        if (d.error) return res.status(400).json({ error: d.error });
        updates.description = d.value;
      }
      // Main category first, the others after it alphabetically (the panel
      // already sends that order; this keeps any other caller in line).
      if (updates.category !== undefined) {
        const cats = orderCategories(updates.category);
        if (!cats.length) return res.status(400).json({ error: 'Pick at least one category.' });
        updates.category = cats.join(', ');
      }

      // cover_image_url/gallery_image_urls: null/empty clears them (removing a
      // photo in the panel), otherwise each URL must be exactly what the
      // panel's own upload can produce — not an arbitrary external image.
      if (updates.cover_image_url != null && !isValidImageUrl(updates.cover_image_url)) {
        return res.status(400).json({ error: 'Invalid cover photo.' });
      }
      // The card-size copy follows the same rule as the cover, and goes with
      // it: a removed cover clears it, and a cover changed without a new copy
      // clears it too, so a card never shows the previous photo.
      if (updates.cover_thumb_url != null && !isValidImageUrl(updates.cover_thumb_url)) {
        return res.status(400).json({ error: 'Invalid cover photo.' });
      }
      if (updates.cover_image_url !== undefined && (updates.cover_image_url === null || updates.cover_thumb_url === undefined)) {
        updates.cover_thumb_url = updates.cover_image_url === null ? null : (updates.cover_thumb_url || null);
      }
      if (updates.photo_credit !== undefined) {
        const c = updates.photo_credit == null ? '' : String(updates.photo_credit).replace(/\s+/g, ' ').trim();
        if (c.length > 200) return res.status(400).json({ error: 'Photo credit is limited to 200 characters.' });
        updates.photo_credit = c || null;
      }
      if (updates.gallery_image_urls !== undefined) {
        const g = updates.gallery_image_urls;
        if (!Array.isArray(g) || g.length > MAX_GALLERY_IMAGES || !g.every(isValidImageUrl)) {
          return res.status(400).json({ error: 'Invalid gallery photos (up to ' + MAX_GALLERY_IMAGES + ', each from a real upload).' });
        }
      }

      // An edited address needs new coordinates, or the map pin keeps pointing
      // at the old place. The panel sets regeocode only when the address field
      // actually changed AND the admin did not hand-edit lat/lng in the same
      // save — a blind re-geocode would silently undo a corrected pin.
      let geocoded = null;
      if (req.body.regeocode) {
        // `updates.address !== undefined` rather than a truthiness check: the
        // panel asks for a re-geocode whenever the address field changed, and
        // clearing it to blank is a change. A truthy guard skipped the lookup
        // and saved the empty address beside the old coordinates, reporting a
        // plain success — the exact wrong-pin-on-the-map case this exists to
        // prevent.
        if (updates.address === undefined) {
          return res.status(400).json({ error: 'Cannot re-geocode without an address.' });
        }
        if (!String(updates.address).trim()) {
          return res.status(422).json({
            error: 'Saved nothing — an address is required to place the pin.',
            geocodeError: 'No address provided.',
            address: updates.address,
          });
        }

        geocoded = await geocodeAddress(updates.address);
        if (geocoded.error) {
          // Refuse rather than save the old coordinates against a new address:
          // that combination looks correct in the panel and is wrong on the map.
          console.warn('Re-geocode failed for', JSON.stringify(updates.address), '-', geocoded.error);
          return res.status(422).json({
            error: 'Saved nothing — could not locate that address.',
            geocodeError: geocoded.error,
            address: updates.address,
          });
        }
        updates.lat = geocoded.lat;
        updates.lng = geocoded.lng;
      }

      const out = await patchRow(updates);
      if (!out.ok) return res.status(out.status).json(out.payload);
      return res.status(200).json({
        ok: true,
        saved: Object.keys(updates),
        // Returned so the panel can show the new pin and fill the coordinate
        // boxes without a reload.
        geocoded: geocoded ? { lat: geocoded.lat, lng: geocoded.lng } : null,
      });
    }

    // Unpublished -> pending, and nothing else. An unpublished listing is one
    // Krish took down by hand; this puts it back in the approval queue, where
    // he approves it the normal way. The status filter on the PATCH makes the
    // move atomic: a row that isn't 'unpublished' at that moment is never
    // touched, so this can't move a published, pending or rejected row, and
    // it can never set 'published' (the value is fixed here). The only other
    // field written is admin_notes, which gets one dated line appended.
    if (action === 'move-to-pending') {
      const row = await fetchRow();
      if (!row) return res.status(404).json({ error: 'No opportunity matched id ' + id + '.' });
      if (row.status !== 'unpublished') {
        return res.status(409).json({
          error: 'Only an unpublished listing can be moved to pending. This one is "' + row.status + '".',
        });
      }
      const line = pacificDateIso() + ': moved from unpublished back to pending from the admin';
      const notes = row.admin_notes && String(row.admin_notes).trim()
        ? String(row.admin_notes).replace(/\s+$/, '') + ' || ' + line
        : line;
      const r = await fetch(
        SUPABASE_URL + 'Opportunities?id=eq.' + encodeURIComponent(id) + '&status=eq.unpublished',
        {
          method: 'PATCH',
          headers: supabaseHeaders({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
          body: JSON.stringify({ status: 'pending', admin_notes: notes }),
        }
      );
      const text = await r.text().catch(() => '');
      let changed = null;
      try { changed = JSON.parse(text); } catch (_) { /* leave null */ }
      if (!r.ok) {
        console.error('move-to-pending PATCH failed:', r.status, text.slice(0, 500));
        return res.status(r.status).json({ error: 'Save failed.', message: (changed && changed.message) || null });
      }
      if (!Array.isArray(changed) || changed.length !== 1) {
        return res.status(409).json({ error: 'Nothing was changed: the listing is no longer unpublished. Reload the page.' });
      }
      return res.status(200).json({ ok: true, id: changed[0].id, status: changed[0].status });
    }

    // Take a live listing down: published -> unpublished (Krish, 2026-12-14).
    // It used to set 'pending' and clear published_at, which dropped it back
    // into the approval queue. Now it lands in the Unpublished section on
    // /admin-approve, and only "Move to pending" takes it back to the queue.
    // published_at is kept: approve stamps a fresh one on re-approval anyway,
    // so the digest still sees a re-approved listing as new. Guarded on
    // status=published like move-to-pending, and adds a dated admin_notes
    // line (which is also where the Unpublished section reads the date).
    if (action === 'unpublish') {
      const row = await fetchRow();
      if (!row) return res.status(404).json({ error: 'No opportunity matched id ' + id + '.' });
      if (row.status !== 'published') {
        return res.status(409).json({
          error: 'Only a published listing can be unpublished. This one is "' + row.status + '".',
        });
      }
      const line = pacificDateIso() + ': unpublished from the admin';
      const notes = row.admin_notes && String(row.admin_notes).trim()
        ? String(row.admin_notes).replace(/\s+$/, '') + ' || ' + line
        : line;
      const r = await fetch(
        SUPABASE_URL + 'Opportunities?id=eq.' + encodeURIComponent(id) + '&status=eq.published',
        {
          method: 'PATCH',
          headers: supabaseHeaders({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
          body: JSON.stringify({ status: 'unpublished', admin_notes: notes }),
        }
      );
      const text = await r.text().catch(() => '');
      let changed = null;
      try { changed = JSON.parse(text); } catch (_) { /* leave null */ }
      if (!r.ok) {
        console.error('unpublish PATCH failed:', r.status, text.slice(0, 500));
        return res.status(r.status).json({ error: 'Save failed.', message: (changed && changed.message) || null });
      }
      if (!Array.isArray(changed) || changed.length !== 1) {
        return res.status(409).json({ error: 'Nothing was changed: the listing is no longer published. Reload the page.' });
      }
      return res.status(200).json({ ok: true, id: changed[0].id, status: changed[0].status });
    }

    // Permanently delete an unpublished listing (Krish, 2026-12-15), from the
    // Unpublished section on /admin-approve or from /admin-review. Unpublished
    // only: the DELETE itself is filtered on status=eq.unpublished, so a row
    // that is pending, published or rejected, or that changed status in
    // between, is never touched (409, nothing deleted). Its data_review_flags
    // rows go with it (ON DELETE CASCADE on data_review_flags.opportunity_id).
    // Its photos stay in Storage until the weekly "Delete unused photos" job
    // (api/cleanup-photos.js), the same as every other delete. Separate from
    // the older 'delete' below, which the published card and "Delete past
    // events" use and which has no status check.
    if (action === 'delete-unpublished') {
      const row = await fetchRow();
      if (!row) return res.status(404).json({ error: 'No opportunity matched id ' + id + '.' });
      if (row.status !== 'unpublished') {
        return res.status(409).json({
          error: 'Only an unpublished listing can be deleted here. This one is "' + row.status + '".',
        });
      }
      const r = await fetch(
        SUPABASE_URL + 'Opportunities?id=eq.' + encodeURIComponent(id) + '&status=eq.unpublished',
        { method: 'DELETE', headers: supabaseHeaders({ Prefer: 'return=representation' }) }
      );
      const text = await r.text().catch(() => '');
      let gone = null;
      try { gone = JSON.parse(text); } catch (_) { /* leave null */ }
      if (!r.ok) {
        console.error('delete-unpublished failed:', r.status, text.slice(0, 500));
        return res.status(r.status).json({ error: 'Delete failed.', message: (gone && gone.message) || null });
      }
      if (!Array.isArray(gone) || gone.length !== 1) {
        return res.status(409).json({ error: 'Nothing was deleted: the listing is no longer unpublished. Reload the page.' });
      }
      console.log('delete-unpublished: deleted id', gone[0].id, JSON.stringify(gone[0].name));
      return res.status(200).json({ ok: true, id: gone[0].id });
    }

    // Soft delete: a rejected submission is exactly the record of an org that
    // FAILED the accountability check — deleting it hard-deletes the finding
    // along with it, and nothing then stops the same org being resubmitted
    // and approved by someone who never saw why it was rejected the first
    // time (this is what happened to row 97 / tBUG). status='rejected' is
    // excluded from every public read path already: the anon RLS policy on
    // Opportunities only grants SELECT where status = 'published', and
    // supabase-client.js's own query filters on status=eq.published too — a
    // rejected row is invisible to the public site and absent from the
    // pending queue (which filters status=eq.pending) with no query changes
    // needed anywhere.
    if (action === 'reject') {
      // Shown to admins on /admin-approve's Rejected list. Capped like the
      // other free text here (photo credit); admin-review.html's box has the
      // same maxlength and requires a few characters.
      const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() || null : null;
      if (reason && reason.length > REJECT_REASON_MAX) {
        return res.status(400).json({ error: 'The reject reason is limited to ' + REJECT_REASON_MAX + ' characters.' });
      }
      const out = await patchRow({
        status: 'rejected',
        rejected_at: new Date().toISOString(),
        rejection_reason: reason,
      });
      if (!out.ok) return res.status(out.status).json(out.payload);
      return res.status(200).json({ ok: true });
    }

    // 'delete' stays a hard delete — it is the deliberate "permanently gone"
    // action on an already-published listing (its own confirm dialog says
    // "permanently"), not the failed-the-check case reject exists to
    // preserve a record of.
    if (action === 'delete') {
      const r = await fetch(
        SUPABASE_URL + 'Opportunities?id=eq.' + encodeURIComponent(id),
        { method: 'DELETE', headers: supabaseHeaders() }
      );
      return res.status(r.ok ? 200 : r.status).json({ ok: r.ok });
    }

    if (action === 'delete-feedback') {
      const r = await fetch(
        SUPABASE_URL + 'Feedback?id=eq.' + encodeURIComponent(id),
        { method: 'DELETE', headers: supabaseHeaders() }
      );
      return res.status(r.ok ? 200 : r.status).json({ ok: r.ok });
    }

    return res.status(400).json({ error: 'Unknown action.' });
  }

  return res.status(405).json({ error: 'Method not allowed' });
};

module.exports.SITE_FEATURES = SITE_FEATURES;
