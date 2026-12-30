// Supabase connection — replace with your real project URL and anon key
const SUPABASE_URL     = 'https://ukrykzmehvghedrvmkjj.supabase.co/rest/v1/';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVrcnlrem1laHZnaGVkcnZta2pqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODMzODc4NzgsImV4cCI6MjA5ODk2Mzg3OH0.J1J4p3lTbQKMc3GvWVlBxAZZV1jGYPIU4Jj_ePLndgM';

// ── Shared helpers ───────────────────────────────────────────────────────────

// Every page builds its cards by string-concatenating database values into
// HTML, so anything that reaches a template has to come through here first.
// Listings are admin-approved, but "approved" means a human read the text and
// thought it looked fine — not that they checked it for quote characters.
// Escaping the single quote too keeps it safe inside single-quoted attributes.
function escHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

// URLs get a second check: escaping stops an attribute breakout, but
// `javascript:` needs no quotes to be dangerous. Anything that isn't a plain
// web or mail link, or a same-site path, becomes '#'.
//
// Written as reject-then-allow rather than one permissive pattern. The site
// uses extensionless URLs, so internal links no longer end in .html and the
// allowlist can't key on that — and a naive "allow bare words" rule would wave
// `javascript:alert(1)` straight through, since `javascript` is a bare word.
// So anything carrying a scheme we don't explicitly want is rejected FIRST,
// and only then is what remains accepted as a path.
function safeUrl(value) {
  const url = String(value == null ? '' : value).trim();

  // Explicitly allowed schemes.
  if (/^(https?:\/\/|mailto:)/i.test(url)) return escHtml(url);

  // `//evil.example` is protocol-relative: it loads from another origin
  // entirely, despite looking like a same-site path.
  if (/^\/\//.test(url)) return '#';

  // Any other scheme — javascript:, data:, vbscript:, file: — is refused.
  // A colon after a leading run of scheme-legal characters is a scheme.
  if (/^[a-z][a-z0-9+.\-]*:/i.test(url)) return '#';

  // What's left must look like a path: "/about", "/bellevue-farmers-market".
  // The character classes exclude whitespace and control characters, so
  // "java\nscript:alert(1)" cannot sneak through by breaking up the scheme.
  if (/^[\w\-./]+(\?[^\s<>"']*)?(#[^\s<>"']*)?$/.test(url)) return escHtml(url);

  return '#';
}

// ── Fetch + cache ────────────────────────────────────────────────────────────

// Exactly the columns the public client renders — nothing more.
//
// This used to be `select=*`, which meant the anon key could pull EVERY column
// of every published row straight from the REST endpoint, `admin_notes`
// included. The site never renders that field, so it was invisible in the UI,
// but the submission form offers it as a private note to the reviewer — the
// natural place for someone to type a phone number. It is excluded here on
// purpose: do not go back to `select=*`.
//
// `contact_info` is deliberately absent despite _transformRow reading it: it
// is not a real column and never has been, so the read has always been
// undefined. Naming it here would make PostgREST reject the whole request and
// blank every page.
//
// Also excluded, simply because the public client never touches them: `id`,
// `status`, `created_at`, `published_at`, `admin_notes`. `status`,
// `opportunity_type` and `event_date` are used in the query's filters, which
// work regardless of the select list — the latter two stay because the
// renderer reads them as well.
const PUBLIC_COLUMNS = [
  'name', 'description', 'long_description', 'category',
  'age_display', 'age_min', 'age_condition', 'age_filter',
  'when', 'where', 'address', 'lat', 'lng', 'approx',
  'signup_link', 'signup_label', 'signup_steps', 'section', 'slug',
  'live_url', 'card_note', 'website', 'contact_email', 'contact_phone',
  'schedule', 'opportunity_type', 'event_date',
  'cover_image_url', 'gallery_image_urls', 'photo_credit', 'cover_thumb_url',
].join(',');

// Caches the in-flight PROMISE, not the resolved rows.
//
// Caching the result only helps callers that arrive after the first fetch has
// finished. The homepage has two that arrive in the same tick — renderCards()
// and renderAllMiniMap(), both fired from the one DOMContentLoaded handler — so
// both saw a null cache and both issued the request. Every homepage visit made
// two identical 37KB queries instead of one, for the whole life of this file.
// Confirmed against production, not theorised: two entries in
// performance.getEntriesByType('resource') for the REST endpoint.
//
// A rejected promise must not be cached, or one failed load would poison every
// later retry for the life of the page — hence the reset in the catch.
let _oppPromise = null;

async function fetchOpportunities() {
  if (_oppPromise) return _oppPromise;
  _oppPromise = _fetchOpportunitiesUncached().catch(err => {
    _oppPromise = null;
    throw err;
  });
  return _oppPromise;
}

// One listing by slug, asked fresh: same filters and columns as the full list,
// on its own URL and with `cache: 'no-store'`, so a stored copy of the full
// list can't answer it. (No cache-busting query parameter: PostgREST reads any
// unknown parameter as a column filter and rejects the request.) Resolves to the transformed row, or null when
// the database says there is no such live listing. Rejects on a network or
// HTTP error, so a caller can tell "not there" apart from "couldn't ask".
//
// The listing page calls this before it declares a slug "not found" (and adds
// noindex). The full list is one URL shared by every page for a whole day,
// which makes it exactly the kind of request a crawler's renderer keeps a copy
// of. Google's renderer read "Opportunity not found" + noindex on two live,
// published listings (crawled 2026-12-16, both published the evening before)
// while a live test of the same URLs passed: a list that was missing a row it
// should have had. A second, uncacheable question costs one small request on
// a page that is about to say "not found" anyway, and only then.
async function fetchOpportunityBySlug(slug) {
  const res = await fetch(
    SUPABASE_URL + 'Opportunities?status=eq.published&select=' + PUBLIC_COLUMNS +
    '&slug=eq.' + encodeURIComponent(slug) +
    '&or=(opportunity_type.eq.recurring,event_date.gte.' + _todayIso() + ')' +
    '&limit=1',
    {
      cache: 'no-store',
      headers: {
        apikey:        SUPABASE_ANON_KEY,
        Authorization: 'Bearer ' + SUPABASE_ANON_KEY
      }
    }
  );
  if (!res.ok) throw new Error('Could not load opportunity (' + res.status + ')');
  const rows = await res.json();
  return Array.isArray(rows) && rows.length ? _transformRow(rows[0]) : null;
}

async function _fetchOpportunitiesUncached() {

  // "recurring rows, OR one-time rows whose date hasn't passed" — a published
  // one-time row with a past date is expected to stay in the database and
  // simply stop being served here.
  const todayIso = _todayIso();
  const res = await fetch(
    SUPABASE_URL + 'Opportunities?status=eq.published&select=' + PUBLIC_COLUMNS + '&order=name.asc' +
    '&or=(opportunity_type.eq.recurring,event_date.gte.' + todayIso + ')',
    {
      headers: {
        apikey:        SUPABASE_ANON_KEY,
        Authorization: 'Bearer ' + SUPABASE_ANON_KEY
      }
    }
  );

  if (!res.ok) throw new Error('Could not load opportunities (' + res.status + ')');

  const rows = await res.json();
  return rows.map(_transformRow);
}

// ── Site features (admin on/off switches) ────────────────────────────────────
//
// Finished features that are switched off until Krish turns them on at
// /admin-features. The switches live in the site_features table (one row per
// feature, `enabled` true or false; see
// supabase/migrations/20261218000000_site_features.sql), which anyone can
// read and only api/admin.js can change.
//
// FAILS CLOSED, always: a missing table, a network error, a slow answer, a
// row that's absent or anything other than `enabled: true` all mean OFF. So
// with every switch off - and in every failure - the site behaves exactly as
// it did before these features existed. This never rejects.
//
// Keys are the same strings as api/admin.js's SITE_FEATURES.
const SITE_FEATURE_KEYS = ['search_bar', 'map_pin_clusters'];
const SITE_FEATURES_TIMEOUT_MS = 2500;
let _featuresPromise = null;

function _allFeaturesOff() {
  const off = {};
  SITE_FEATURE_KEYS.forEach(k => { off[k] = false; });
  return off;
}

// Preview-only override, for trying a feature on a Vercel preview without
// touching the switches (which the live site reads too): add
// ?features=search_bar,map_pin_clusters to a preview address. Ignored on the
// real site - www.elpysvolunteering.com, and elpys.vercel.app (which only
// redirects there) - so a visitor can't turn anything on.
function _previewFeatureOverride() {
  try {
    const host = location.hostname;
    const isPreview = (host.endsWith('.vercel.app') && host !== 'elpys.vercel.app') ||
                      host === 'localhost' || host === '127.0.0.1';
    if (!isPreview) return null;
    const raw = new URLSearchParams(location.search).get('features');
    if (raw === null) return null;
    const on = raw.split(',').map(s => s.trim());
    const flags = _allFeaturesOff();
    SITE_FEATURE_KEYS.forEach(k => { flags[k] = on.includes(k); });
    return flags;
  } catch (_) { return null; }
}

async function _fetchSiteFeaturesUncached() {
  const override = _previewFeatureOverride();
  if (override) return override;

  const flags = _allFeaturesOff();
  let timer = null;
  try {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    if (ctrl) timer = setTimeout(() => ctrl.abort(), SITE_FEATURES_TIMEOUT_MS);
    const res = await fetch(SUPABASE_URL + 'site_features?select=key,enabled', {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY },
      signal: ctrl ? ctrl.signal : undefined,
    });
    if (!res.ok) return flags;
    const rows = await res.json();
    if (!Array.isArray(rows)) return flags;
    rows.forEach(r => {
      if (r && SITE_FEATURE_KEYS.includes(r.key)) flags[r.key] = r.enabled === true;
    });
    return flags;
  } catch (_) {
    return _allFeaturesOff();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Resolves to { search_bar: bool, map_pin_clusters: bool }. One request per
// page, shared by every caller (same in-flight-promise cache as
// fetchOpportunities).
function fetchSiteFeatures() {
  if (!_featuresPromise) _featuresPromise = _fetchSiteFeaturesUncached();
  return _featuresPromise;
}

// The Bellevue calendar day as YYYY-MM-DD - must match
// api/sitemap.js's todayIso() exactly (middleware.js uses its list), or a card
// shows for a listing whose own URL 404s. Pinned to Pacific rather than the viewer's clock
// so a visitor in another timezone sees the same set the server serves.
function _todayIso() {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date());
  } catch (_) {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }
}

// Maps a Supabase row to the shape expected by map.html, mini-map.js,
// and the dynamic card renderer in index.html.
//
// Columns used beyond your listed schema:
//   slug         — kebab-case page name, e.g. "food-lifeline"
//                  (falls back to auto-derived from name if absent)
//   approx       — boolean; true when coordinates are a general area, not a fixed address
//   live_url     — event-calendar link shown for approx entries in the map sidebar
//   age_condition — range string like "10-15"; triggers yellow phrase highlight
//   age_filter   — raw data-age value ("all", "14+", "16-17", "varies")
//                  (falls back to age_min + "+" if absent)
//   card_note    — optional note shown below signup steps on the main-page card
//   signup_label — button label, e.g. "Browse events →" (defaults to "Sign up →")
// Longest card description, in characters: what fits in the card's two lines
// on the narrowest card the site draws. lib/listingFields.js explains the
// number and enforces it on the server; submit.html and admin-review.html
// limit typing to it.
const CARD_DESCRIPTION_MAX = 60;

// A category value ("environment, community", "food·community", or an
// array) as a list: the first entry kept first as the main category, the
// others sorted alphabetically after it, duplicates (any case) dropped. Case
// is kept as stored. api/submit.js and admin-review.html store categories in
// this same order.
function orderCategories(value) {
  const list = (Array.isArray(value) ? value : String(value == null ? '' : value).split(/\s*[·,]\s*/))
    .map(c => String(c).trim())
    .filter(Boolean);
  if (!list.length) return [];
  const main = list[0];
  const seen = new Set([main.toLowerCase()]);
  const rest = [];
  list.slice(1).forEach(c => {
    const k = c.toLowerCase();
    if (!seen.has(k)) { seen.add(k); rest.push(c); }
  });
  return [main].concat(rest.sort());
}

function _transformRow(row) {
  const slug = row.slug || _nameToSlug(row.name);

  // Normalize category: split on · or ,, rejoin with ·. The first stored
  // category is the listing's main one (picked first on /submit since
  // 2026-12-30): it stays first, so it leads the card's pill and picks the
  // fallback picture. The rest are sorted alphabetically after it.
  const normalizedCategory = orderCategories(row.category).join(' · ');

  // data-tags: lowercase, · replaced by space, for filter matching
  const tags = normalizedCategory.toLowerCase().replace(/\s*·\s*/g, ' ').trim();

  // data-age: prefer explicit age_filter column, fall back to age_min
  let dataAge = 'all';
  if (row.age_filter) {
    dataAge = row.age_filter;
  } else if (row.age_min) {
    dataAge = row.age_min + '+';
  }

  // Wrap the parenthetical part of age_display in the highlight span when a
  // condition range is set, so the yellow-highlight feature keeps working.
  // _ageHtml is the one field rendered without escaping at the call site,
  // precisely because it carries this span — so the escaping happens here,
  // before the markup is added.
  let ageHtml = escHtml(row.age_display || 'All ages');
  if (row.age_condition) {
    ageHtml = ageHtml.replace(/\(([^)]+)\)/, '(<span class="age-cond-phrase">$1</span>)');
  }

  return {
    // ── Fields used by map.html and mini-map.js ──────────────────────────
    name:    row.name,
    tag:     normalizedCategory,
    slug:    slug,
    link:    '/' + slug,
    address: row.address    || '',
    lat:     parseFloat(row.lat),
    lng:     parseFloat(row.lng),
    approx:  row.approx     || false,
    liveUrl: row.live_url   || null,
    desc:       row.description        || '',
    _detailDesc: row.long_description || row.description || '',

    // ── Fields used only by the index.html card renderer ─────────────────
    _tags:         tags,
    _dataAge:      dataAge,
    _ageCondition: row.age_condition  || null,
    _ageHtml:      ageHtml,
    _when:         row.when           || '',
    _opportunityType: row.opportunity_type || 'recurring',
    _eventDate:       row.event_date       || null,
    _schedule:     row.schedule ? _scheduleFromStructured(row.schedule) : _parseSchedule(row.when),
    _slots:        row.schedule ? _slotsFromStructured(row.schedule) : _slotsFromCoarse(_parseSchedule(row.when)),
    _where:        row.where          || '',
    _signupLink:   row.signup_link    || '#',
    _signupLabel:  row.signup_label   || 'Sign up →',
    _steps:        (() => {
                     const v = row.signup_steps;
                     if (!v) return [];
                     if (Array.isArray(v)) return v.map(s => String(s).trim()).filter(Boolean);
                     const s = String(v).trim();
                     // Some early rows stored a JSON array in the text column;
                     // render those as steps rather than as one line of JSON.
                     if (s.charAt(0) === '[' && s.charAt(s.length - 1) === ']') {
                       try {
                         const parsed = JSON.parse(s);
                         if (Array.isArray(parsed)) return parsed.map(x => String(x).trim()).filter(Boolean);
                       } catch (e) { /* not JSON — fall through */ }
                     }
                     return s.split('|').map(x => x.trim()).filter(Boolean);
                   })(),
    _section:      (row.section       || 'online').toLowerCase(),
    _note:         row.card_note      || null,
    _contactInfo:  row.contact_info   || null,
    _website:      row.website        || null,
    _contactEmail: row.contact_email  || null,
    _contactPhone: row.contact_phone  || null,
    _coverImageUrl:  row.cover_image_url || null,
    _coverThumbUrl:  row.cover_thumb_url || null,
    _galleryImageUrls: Array.isArray(row.gallery_image_urls) ? row.gallery_image_urls : [],
    _photoCredit:  row.photo_credit   || null,
  };
}

function _parseSchedule(when) {
  const w = (when || '').toLowerCase();
  const days = [];
  const times = [];

  if (/monday|tuesday|wednesday|thursday|friday|\bweekday|\bmon\b|\btue\b|\bwed\b|\bthu\b|\bfri\b/.test(w))
    days.push('weekdays');
  if (/saturday|sunday|\bweekend|\bsat\b|\bsun\b/.test(w))
    days.push('weekends');
  if (!days.length) { days.push('weekdays'); days.push('weekends'); }

  if (/\bmorning\b|\b(8|9|10|11)\s*am\b/.test(w)) times.push('morning');
  if (/\bafternoon\b|\bnoon\b|\b(12|1|2|3|4)\s*pm\b/.test(w)) times.push('afternoon');
  if (/\bevening\b|\b(5|6|7|8|9|10|11)\s*pm\b/.test(w)) times.push('evening');

  // Handle "X–Ypm" ranges: detect the start time's slot too
  const ranges = w.match(/\b(\d{1,2})\s*[–\-]\s*\d{1,2}\s*pm\b/g) || [];
  ranges.forEach(function(r) {
    const s = parseInt(r);
    if (s >= 8 && s <= 11 && times.indexOf('morning') === -1)                     times.push('morning');
    else if ((s === 12 || (s >= 1 && s <= 4)) && times.indexOf('afternoon') === -1) times.push('afternoon');
    else if (s >= 5 && s <= 9 && times.indexOf('evening') === -1)                  times.push('evening');
  });

  if (!times.length) { times.push('morning'); times.push('afternoon'); times.push('evening'); }

  return { days: days, times: times };
}

// Derives the {days, times} shape used by the timing filter from the
// structured per-day-of-week schedule set on the submit form, e.g.
// { monday: ['morning'], saturday: ['afternoon','evening'] }.
// This is authoritative (submitter-picked), unlike _parseSchedule's
// free-text guessing, so no "if empty, assume all" padding is applied —
// an explicitly unselected day/slot means "not offered then."
function _scheduleFromStructured(schedule) {
  const WEEKDAY_KEYS = ['monday','tuesday','wednesday','thursday','friday'];
  const WEEKEND_KEYS = ['saturday','sunday'];

  const days = [];
  if (WEEKDAY_KEYS.some(d => (schedule[d] || []).length)) days.push('weekdays');
  if (WEEKEND_KEYS.some(d => (schedule[d] || []).length)) days.push('weekends');

  const timesSet = new Set();
  Object.keys(schedule).forEach(day => {
    (schedule[day] || []).forEach(slot => timesSet.add(slot));
  });

  return { days: days, times: Array.from(timesSet) };
}

// Every day-and-time a recurring listing runs, as "monday-morning" style
// tokens, for the homepage's Day + Time of day filter. The structured
// schedule is per day, so "Saturday + Morning" only matches listings that
// really run on Saturday mornings, not ones that run Saturdays and, on some
// other day, mornings.
const WEEK_DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
function _slotsFromStructured(schedule) {
  const out = [];
  WEEK_DAYS.forEach(day => (schedule[day] || []).forEach(slot => out.push(day + '-' + slot)));
  return out;
}
// Listings with only a free-text "when" get the coarse guess expanded to
// every matching day, so they behave as they did under the old filter.
function _slotsFromCoarse(sched) {
  const out = [];
  WEEK_DAYS.forEach((day, i) => {
    if (!sched.days.includes(i < 5 ? 'weekdays' : 'weekends')) return;
    sched.times.forEach(slot => out.push(day + '-' + slot));
  });
  return out;
}

// Formats a "YYYY-MM-DD" event_date for display, e.g. "Sat, Sep 20, 2026".
// Parses the pieces manually rather than `new Date(iso)` — the latter treats
// a bare date string as UTC midnight, which can print as the previous day in
// timezones behind UTC (all of the continental US).
function formatEventDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function _nameToSlug(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function opportunitySlug(opp) {
  return opp.slug;
}

// ── Map marker icon ──────────────────────────────────────────────────────────
// Inline SVG so the fill is an exact hex color.

const MARKER_COLOR = '#FF2A00';
const MARKER_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 25 41">' +
    '<path d="M12.5 0C5.6 0 0 5.6 0 12.5c0 9.4 12.5 28.5 12.5 28.5S25 21.9 25 12.5C25 5.6 19.4 0 12.5 0z" fill="' + MARKER_COLOR + '" stroke="#ffffff" stroke-width="1.5"/>' +
    '<circle cx="12.5" cy="12.5" r="5" fill="#ffffff" opacity="0.9"/>' +
  '</svg>';
const MARKER_ICON_URL = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(MARKER_SVG);

function makeMarkerIcon(height, withShadow) {
  const width = Math.round(height * 25 / 41);
  const options = {
    iconUrl:     MARKER_ICON_URL,
    iconSize:    [width, height],
    iconAnchor:  [Math.round(width / 2), height],
    popupAnchor: [0, -height]
  };
  if (withShadow) {
    options.shadowUrl  = 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png';
    options.shadowSize = [height, height];
  }
  return L.icon(options);
}

// ── Photo upload (submission form + admin edit) ─────────────────────────────
//
// Uploads go straight from the browser to Supabase Storage, using the same
// public anon key already embedded above for reads — not through a Vercel
// function. A single 5MB photo already exceeds Vercel's serverless function
// request body limit (~4.5MB, unconfigurable, applies to every plan), so
// proxying the bytes through /api/submit or /api/admin was never viable for
// this feature. Only the resulting public URL — a short string — travels
// through the normal JSON payload those endpoints already accept. Size and
// MIME type are enforced again independently, server-side, by the bucket's
// own file_size_limit/allowed_mime_types (see the migration) — this
// client-side check is for fast feedback, not the actual gate.
const STORAGE_ROOT = SUPABASE_URL.replace(/rest\/v1\/$/, '');
const IMAGE_BUCKET = 'opportunity-images';
const ALLOWED_IMAGE_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_GALLERY_IMAGES = 8;

function _uuidV4() {
  if (window.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, ch => {
    const r = Math.random() * 16 | 0;
    const v = ch === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

// ── Photo metadata stripping ────────────────────────────────────────────────
//
// Photos used to be stored byte-for-byte, so a phone photo published its GPS
// position (and camera model, timestamps, editing software) to anyone who
// downloaded it. This rewrites the file's container — JPEG segments, PNG
// chunks, WebP chunks — dropping every metadata block, without decoding or
// re-encoding the pixels: no quality loss, and the image data is copied
// through verbatim. Kept: what decoding and colour need (JPEG APP0 JFIF, APP2
// ICC_PROFILE, APP14 Adobe; PNG iCCP/gAMA/etc.; WebP ICCP), plus, only when a
// photo relies on it to display upright, a new minimal EXIF block holding
// nothing but the Orientation tag. Anything unexpected throws, and the caller
// refuses the upload rather than falling back to the original file.
//
// Pure (bytes in, bytes out, no DOM) so the same code can be run under Node
// to clean files already in the bucket.
function stripImageMetadata(bytes, mime) {
  const fail = why => { const e = new Error('Unreadable image: ' + why); e.unreadableImage = true; throw e; };
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);

  // Orientation from an Exif TIFF block (no "Exif\0\0" prefix). 1 when absent
  // or out of range, so "not 1" always means a real rotation/flip.
  function orientationOf(t) {
    if (t.length < 8) return 1;
    const le = t[0] === 0x49 && t[1] === 0x49;
    if (!le && !(t[0] === 0x4D && t[1] === 0x4D)) return 1;
    const r16 = o => le ? t[o] | t[o + 1] << 8 : t[o] << 8 | t[o + 1];
    const r32 = o => le ? (t[o] | t[o + 1] << 8 | t[o + 2] << 16 | t[o + 3] << 24) >>> 0
                        : (t[o] << 24 | t[o + 1] << 16 | t[o + 2] << 8 | t[o + 3]) >>> 0;
    if (r16(2) !== 42) return 1;
    const ifd = r32(4);
    if (ifd + 2 > t.length) return 1;
    const n = r16(ifd);
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      if (e + 12 > t.length) return 1;
      if (r16(e) === 0x0112 && r16(e + 2) === 3) {
        const v = r16(e + 8);
        return v >= 1 && v <= 8 ? v : 1;
      }
    }
    return 1;
  }
  // Minimal big-endian TIFF: IFD0 with one entry, Orientation (SHORT).
  function orientationTiff(v) {
    return new Uint8Array([0x4D, 0x4D, 0x00, 0x2A, 0x00, 0x00, 0x00, 0x08,
                           0x00, 0x01, 0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01,
                           0x00, v, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
  }
  const EXIF_HEADER = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"
  const startsWith = (a, off, sig) => sig.every((b, i) => a[off + i] === b);
  const ascii = s => Array.from(s, c => c.charCodeAt(0));
  function concat(parts) {
    let len = 0; parts.forEach(p => { len += p.length; });
    const out = new Uint8Array(len); let o = 0;
    parts.forEach(p => { out.set(p, o); o += p.length; });
    return out;
  }

  if (mime === 'image/jpeg') {
    if (u8[0] !== 0xFF || u8[1] !== 0xD8) fail('not a JPEG');
    const out = [u8.subarray(0, 2)];
    let orientation = 1, orientationSlot = -1, pos = 2, sawEOI = false;
    const KEEP_APP = { 0xE0: true, 0xEE: true }; // APP0 JFIF, APP14 Adobe
    const ICC = ascii('ICC_PROFILE\0');
    while (pos < u8.length) {
      if (u8[pos] !== 0xFF) fail('bad marker at ' + pos);
      let m = u8[pos + 1];
      if (m === 0xFF) { pos++; continue; }                 // fill byte
      if (m === 0xD9) { out.push(u8.subarray(pos, pos + 2)); sawEOI = true; break; }
      if (m === 0x01 || m === 0xD8 || (m >= 0xD0 && m <= 0xD7)) fail('stray marker');
      if (pos + 4 > u8.length) fail('truncated segment');
      const len = u8[pos + 2] << 8 | u8[pos + 3];
      if (len < 2 || pos + 2 + len > u8.length) fail('bad segment length');
      const seg = u8.subarray(pos, pos + 2 + len);
      const body = pos + 4;
      if (m >= 0xE0 && m <= 0xEF) {
        const isIcc = m === 0xE2 && startsWith(u8, body, ICC);
        if (m === 0xE1 && startsWith(u8, body, EXIF_HEADER) && orientationSlot === -1) {
          orientation = orientationOf(u8.subarray(body + 6, pos + 2 + len));
          orientationSlot = out.length;                      // same place as the original
          out.push(new Uint8Array(0));
        }
        if (KEEP_APP[m] || isIcc) out.push(seg);             // everything else dropped
      } else if (m === 0xFE) {
        // COM: dropped
      } else {
        out.push(seg);
      }
      pos += 2 + len;
      if (m === 0xDA) {
        // Entropy-coded data runs to the next marker that isn't byte stuffing
        // (FF00) or a restart (FFD0-D7). Copied verbatim. A progressive JPEG
        // has more segments and scans after this; the loop picks them up.
        const start = pos;
        while (pos < u8.length) {
          if (u8[pos] === 0xFF) {
            const n = u8[pos + 1];
            if (n === 0x00 || (n >= 0xD0 && n <= 0xD7)) { pos += 2; continue; }
            if (n === 0xFF) { pos++; continue; }
            break;
          }
          pos++;
        }
        if (pos >= u8.length) fail('scan data never ends');
        out.push(u8.subarray(start, pos));
      }
    }
    // Anything after EOI (phones append depth maps and HDR gain maps there,
    // each with its own Exif block) is dropped with the rest.
    if (!sawEOI) fail('no end-of-image marker');
    if (orientation !== 1) {
      const tiff = orientationTiff(orientation);
      const len = 2 + EXIF_HEADER.length + tiff.length;
      out[orientationSlot] = concat([new Uint8Array([0xFF, 0xE1, len >> 8, len & 0xFF]),
                                     new Uint8Array(EXIF_HEADER), tiff]);
    }
    return concat(out);
  }

  if (mime === 'image/png') {
    const SIG = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
    if (!startsWith(u8, 0, SIG)) fail('not a PNG');
    const DROP = { eXIf: true, tEXt: true, iTXt: true, zTXt: true, tIME: true };
    const out = [u8.subarray(0, 8)];
    let pos = 8, sawIEND = false;
    while (pos + 12 <= u8.length) {
      const len = (u8[pos] << 24 | u8[pos + 1] << 16 | u8[pos + 2] << 8 | u8[pos + 3]) >>> 0;
      const type = String.fromCharCode(u8[pos + 4], u8[pos + 5], u8[pos + 6], u8[pos + 7]);
      if (!/^[A-Za-z]{4}$/.test(type) || pos + 12 + len > u8.length) fail('bad PNG chunk');
      const chunk = u8.subarray(pos, pos + 12 + len);
      if (type === 'eXIf') {
        const o = orientationOf(u8.subarray(pos + 8, pos + 8 + len));
        if (o !== 1) out.push(pngChunk('eXIf', orientationTiff(o)));
      } else if (!DROP[type]) {
        out.push(chunk);
      }
      pos += 12 + len;
      if (type === 'IEND') { sawIEND = true; break; }
    }
    if (!sawIEND) fail('no IEND chunk');
    return concat(out);
  }

  if (mime === 'image/webp') {
    if (!startsWith(u8, 0, ascii('RIFF')) || !startsWith(u8, 8, ascii('WEBP'))) fail('not a WebP');
    const riffLen = (u8[4] | u8[5] << 8 | u8[6] << 16 | u8[7] << 24) >>> 0;
    if (riffLen + 8 > u8.length || riffLen < 4) fail('bad RIFF size');
    const end = riffLen + 8;
    const out = [];
    let pos = 12, vp8xIndex = -1, orientation = 1;
    while (pos + 8 <= end) {
      const fourcc = String.fromCharCode(u8[pos], u8[pos + 1], u8[pos + 2], u8[pos + 3]);
      const len = (u8[pos + 4] | u8[pos + 5] << 8 | u8[pos + 6] << 16 | u8[pos + 7] << 24) >>> 0;
      const padded = len + (len & 1);
      if (pos + 8 + len > end) fail('bad WebP chunk');
      const chunk = u8.slice(pos, Math.min(pos + 8 + padded, end));
      if (fourcc === 'EXIF') {
        let t = u8.subarray(pos + 8, pos + 8 + len);
        if (startsWith(t, 0, EXIF_HEADER)) t = t.subarray(6);  // some writers add the JPEG prefix
        orientation = orientationOf(t);
      } else if (fourcc !== 'XMP ') {
        if (fourcc === 'VP8X') vp8xIndex = out.length;
        out.push(chunk);
      }
      pos += 8 + padded;
    }
    if (vp8xIndex !== -1) {
      const flags = out[vp8xIndex];
      flags[8] &= ~(0x08 | 0x04);                              // EXIF and XMP flags
      if (orientation !== 1) flags[8] |= 0x08;
    }
    if (orientation !== 1 && vp8xIndex !== -1) {
      // Chunk order: VP8X, ICCP, ANIM, image, then EXIF, XMP at the end.
      const tiff = orientationTiff(orientation);
      const hdr = new Uint8Array([0x45, 0x58, 0x49, 0x46, tiff.length, 0, 0, 0]);
      out.push(concat([hdr, tiff]));
    }
    const body = concat(out);
    const size = body.length + 4;
    return concat([new Uint8Array([0x52, 0x49, 0x46, 0x46, size & 0xFF, size >> 8 & 0xFF, size >> 16 & 0xFF, size >>> 24]),
                   new Uint8Array(ascii('WEBP')), body]);
  }

  fail('unsupported type ' + mime);

  function pngChunk(type, data) {
    const t = new Uint8Array(ascii(type));
    const len = data.length;
    const crcInput = concat([t, data]);
    let c = 0xFFFFFFFF;
    for (let i = 0; i < crcInput.length; i++) {
      c ^= crcInput[i];
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
    }
    c = (c ^ 0xFFFFFFFF) >>> 0;
    return concat([new Uint8Array([len >>> 24, len >> 16 & 0xFF, len >> 8 & 0xFF, len & 0xFF]), t, data,
                   new Uint8Array([c >>> 24, c >> 16 & 0xFF, c >> 8 & 0xFF, c & 0xFF])]);
  }
}
// ── end photo metadata stripping ──

// ── Upload sizing ──────────────────────────────────────────────────────────
// Card thumbnails: the widest the homepage card photo ever renders is 590px
// (a 640px-wide screen, one column, just before the two-column breakpoint;
// measured across every viewport from 320 to 2560px on 2026-10-04). Doubled
// for high-density screens and rounded up: 1200x750, the centre 16:10 of the
// photo (smaller photos are cropped but not enlarged). Full photos are capped
// at 2000px on the longest side.
const THUMB_W = 1200, THUMB_H = 750, THUMB_QUALITY = 0.82;
const FULL_MAX_SIDE = 2000, FULL_QUALITY = 0.88;
// Every object path is a fresh UUID and uploads never overwrite (no upsert,
// and anon has no UPDATE policy), so a file's bytes can never change under a
// cached copy: cache for a year.
const UPLOAD_CACHE_CONTROL = 'max-age=31536000';

// Decodes the already-scrubbed bytes into an <img>. Through a data: URL, not
// blob:, because the site's CSP img-src allows data: and not blob: - a blob:
// image would fail on the live site only. An <img> applies the EXIF
// Orientation tag the scrub keeps, and so does drawing it onto a canvas, so a
// rotated phone photo comes out upright in every copy made from it.
function _decodeImage(bytes, mime) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read failed'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('decode failed'));
      img.src = reader.result;
    };
    reader.readAsDataURL(new Blob([bytes], { type: mime }));
  });
}

// A canvas re-encode: a fresh JPEG carrying no metadata at all. White
// underneath, so a transparent PNG doesn't turn black.
// src (optional) is the part of the image to draw: [x, y, width, height].
function _encodeJpeg(img, w, h, quality, src) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  if (src) ctx.drawImage(img, src[0], src[1], src[2], src[3], 0, 0, w, h);
  else ctx.drawImage(img, 0, 0, w, h);
  return new Promise((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/jpeg', quality);
  });
}

async function _putImage(blob, ext, mime) {
  const path = 'uploads/' + _uuidV4() + '.' + ext;
  const res = await fetch(STORAGE_ROOT + 'storage/v1/object/' + IMAGE_BUCKET + '/' + path, {
    method:  'POST',
    headers: {
      apikey:          SUPABASE_ANON_KEY,
      Authorization:   'Bearer ' + SUPABASE_ANON_KEY,
      'Content-Type':  mime,
      'cache-control': UPLOAD_CACHE_CONTROL,
    },
    body: blob,
  });
  if (!res.ok) {
    console.error('Image upload failed:', res.status, await res.text().catch(() => ''));
    throw new Error('Upload failed. Please try again.');
  }
  return STORAGE_ROOT + 'storage/v1/object/public/' + IMAGE_BUCKET + '/' + path;
}

// Scrubs, size-checks and uploads one photo; with { thumb: true } also makes
// and uploads the card-size copy. Never trusts file.name for the stored path —
// only its declared MIME type, checked against an allowlist, to pick an
// extension. Every message thrown is safe to show the submitter directly. A
// photo that can't be parsed or decoded is refused rather than uploaded as-is.
async function _prepareAndUpload(file, opts) {
  const ext = ALLOWED_IMAGE_EXT[file.type];
  if (!ext) throw new Error('Please choose a JPG, PNG, or WEBP image.');
  if (file.size > MAX_IMAGE_BYTES) throw new Error('That image is larger than 5MB. Please choose a smaller file.');

  let cleaned, img;
  try {
    cleaned = stripImageMetadata(new Uint8Array(await file.arrayBuffer()), file.type);
    img = await _decodeImage(cleaned, file.type);
  } catch (err) {
    console.error('Image read failed:', err);
    throw new Error("We couldn't read that image. Please try a different photo.");
  }
  if (cleaned.length > MAX_IMAGE_BYTES) throw new Error('That image is larger than 5MB. Please choose a smaller file.');

  // naturalWidth/Height are after the Orientation tag is applied.
  const w = img.naturalWidth, h = img.naturalHeight;
  let fullBlob, fullExt = ext, fullMime = file.type;
  if (Math.max(w, h) > FULL_MAX_SIDE) {
    const k = FULL_MAX_SIDE / Math.max(w, h);
    fullBlob = await _encodeJpeg(img, Math.round(w * k), Math.round(h * k), FULL_QUALITY);
    fullExt = 'jpg'; fullMime = 'image/jpeg';
  } else {
    fullBlob = new Blob([cleaned], { type: file.type });   // the scrubbed bytes, untouched
  }
  const url = await _putImage(fullBlob, fullExt, fullMime);
  if (!opts || !opts.thumb) return { url: url, thumbUrl: null };

  // The thumbnail is a convenience: if it can't be made, the card falls back
  // to the full photo, so the upload still succeeds.
  let thumbUrl = null;
  try {
    // Cropped to the card's 16:10 from the centre: exactly the part the
    // card's object-fit: cover shows, so the card looks the same and a
    // portrait photo isn't stored at twice the height anyone sees.
    const cw = Math.min(w, h * THUMB_W / THUMB_H), ch = cw * THUMB_H / THUMB_W;
    const k = Math.min(1, THUMB_W / cw);
    const thumb = await _encodeJpeg(img, Math.max(1, Math.round(cw * k)), Math.max(1, Math.round(ch * k)), THUMB_QUALITY,
                                    [(w - cw) / 2, (h - ch) / 2, cw, ch]);
    thumbUrl = await _putImage(thumb, 'jpg', 'image/jpeg');
  } catch (err) {
    console.error('Cover thumbnail failed; the card will use the full photo:', err);
  }
  return { url: url, thumbUrl: thumbUrl };
}

// Gallery photos (and anything else that needs no thumbnail): returns the URL.
async function uploadOpportunityImage(file) {
  return (await _prepareAndUpload(file, { thumb: false })).url;
}

// Cover photos: returns { url, thumbUrl } — the full photo for the detail
// page and the card-size copy for the homepage (thumbUrl null if it failed).
async function uploadCoverImage(file) {
  return _prepareAndUpload(file, { thumb: true });
}

// ── Categories ───────────────────────────────────────────────────────────────
//
// The categories the homepage's filter buttons show, built from the live
// listings: each listing's categories are split on "·" or ",", keyed by their
// lowercase text, and labelled with the first letter capitalised ("education"
// -> "Education", "mental health" -> "Mental health"); sorted by label.
// Returns [[key, label], ...]. Shared by index.html's filter buttons and the
// interest checkboxes on signup.html and account.html, so all three always
// list the same categories in the same order — including a brand-new one
// typed under "Other" on /submit, the first time a listing with it goes live.
// The saved interest is the label; api/send-digest.js lowercases both sides,
// so it matches the stored category.
function categoryOptions(opportunities) {
  const map = new Map();
  (opportunities || []).forEach(opp => {
    (opp.tag || '').split(/[·,]/).forEach(cat => {
      const trimmed = cat.trim();
      if (!trimmed) return;
      map.set(trimmed.toLowerCase(), trimmed.charAt(0).toUpperCase() + trimmed.slice(1));
    });
  });
  return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
}

// What the interest checkboxes offer when the listings can't be loaded, so
// the pages always work. These were the hard-coded four until 2026-10-04.
const FALLBACK_INTEREST_CATEGORIES = ['Animals', 'Community', 'Environment', 'Food'];

// The interest checkbox labels: the live categories, or the fallback four.
async function interestCategories() {
  try {
    const labels = categoryOptions(await fetchOpportunities()).map(e => e[1]);
    if (labels.length) return labels;
  } catch (err) {
    console.warn('Could not load categories; showing the default interests.', err);
  }
  return FALLBACK_INTEREST_CATEGORIES.slice();
}

// ── Category fallback art ────────────────────────────────────────────────────
//
// Shown in place of a cover photo when a listing has none: an illustrated
// scene for each category in use (environment, community, food, animals) and
// a generic one for anything else. Inline SVG, so no image files to load, and
// never a stock photo: licensing, and a photo would suggest it shows the
// organization when it doesn't. Replaced the single line icons on grey on
// 2026-12-15 (Krish: more colourful, more detailed).
//
// Each scene is drawn on a 400x200 canvas and fills its box the way a cover
// photo does (preserveAspectRatio "slice"). A homepage card (16:10) shows
// x 40-360 of it; the listing page's cover (16:9, about 2.4:1 at full width)
// shows y 17-183. Everything that matters stays inside that middle area, and
// only sky, wall and ground reach the edges.
//
// The second argument (the listing's slug) picks one of three palettes and
// whether the scene is mirrored, so two listings in the same category don't
// show the identical picture side by side, while a listing gets the same
// picture on its card and on its own page. Gradient ids are numbered per call
// because several of these sit on one page. The first category (the listing's
// main one, which _transformRow keeps first) picks the scene.

const FALLBACK_ART_SCENE_FOR = {
  environment: 'environment', outdoors: 'environment', nature: 'environment', parks: 'environment',
  community: 'community',
  food: 'food', hunger: 'food',
  animals: 'animals', pets: 'animals',
};

const FALLBACK_ART_INK = '#2B2420';  // the wordmark's dark brown, for eyes and noses

const FALLBACK_ART_PALETTES = {
  environment: [
    { sky: ['#7CC4FF', '#FFE5C2'], sun: '#FFC14D', glow: '#FFE08A', cloud: '#FFFFFF', bird: '#3A4A6B',
      mtnFar: '#B9BCEB', mtn: '#8E9BD8', snow: '#FFFFFF', hill1: '#8BD3A8', hill2: '#52B788', hill3: '#2D8F5E',
      pine: '#1B5E3B', pineLight: '#4FBF7F', ground: '#3FA36C', trail: '#F0DDB2', can: '#FF6B6B',
      flowers: ['#FF6B6B', '#FFD23F', '#FF8FB1'] },
    { sky: ['#FF8E72', '#FFD59E'], sun: '#FFF3B0', glow: '#FFC37A', cloud: '#FFE3D3', bird: '#5B3A5E',
      mtnFar: '#E0A6C8', mtn: '#9C6FB6', snow: '#FFEFF6', hill1: '#B5CF7E', hill2: '#76A85A', hill3: '#3F7A45',
      pine: '#24493A', pineLight: '#6FA867', ground: '#4D8A4E', trail: '#F6CF94', can: '#3D7DD8',
      flowers: ['#FFE066', '#FF7AA2', '#FFFFFF'] },
    { sky: ['#3DA5F5', '#C6ECFF'], sun: '#FFD93D', glow: '#FFF0A6', cloud: '#FFFFFF', bird: '#2C4058',
      mtnFar: '#ABC6EC', mtn: '#6D8CC8', snow: '#FFFFFF', hill1: '#9BE08F', hill2: '#4CC26A', hill3: '#22974F',
      pine: '#0F6A3A', pineLight: '#5BD07A', ground: '#35A85C', trail: '#F6E6BE', can: '#FF9F1C',
      flowers: ['#FF5D73', '#FFC93C', '#B983FF'] },
  ],
  community: [
    { sky: ['#8FD3FF', '#FFF1D6'], sun: '#FFC24B', glow: '#FFE7A3', cloud: '#FFFFFF',
      houses: ['#FF8C69', '#FFD166', '#6CC3A0', '#7EA8F8', '#F497C4'], roofs: ['#C0504D', '#3D5A80', '#8E5572'],
      win: '#FFF8E1', door: '#3D5A80', grass: '#7BC67E', walk: '#F3E3C3', walkLine: '#E2CBA0',
      tree: '#3E9B5E', treeLight: '#7CD39A', trunk: '#8B5A3C', lamp: '#FFE07A', string: '#7A5C4F',
      flags: ['#FF6B6B', '#FFD23F', '#4ECDC4', '#7E8CF8', '#FF9F43'], balloon: '#FF4F79', box: '#E3A857',
      people: [
        { skin: '#F1C27D', shirt: '#FF6B6B', pants: '#3D5A80', hair: '#4A3222', style: 'short' },
        { skin: '#8D5524', shirt: '#4ECDC4', pants: '#2B2D42', hair: '#1B1B1B', style: 'bun' },
        { skin: '#FFDBAC', shirt: '#FFB703', pants: '#5B4B8A', hair: '#C68B59', style: 'long' },
        { skin: '#C68642', shirt: '#7E8CF8', pants: '#3A3A3A', hair: '#2B1B10', style: 'short' },
        { skin: '#E0AC69', shirt: '#FF8FB1', pants: '#2A9D8F', hair: '#5A3825', style: 'long' } ] },
    { sky: ['#FFB199', '#FFE8C7'], sun: '#FFF4C2', glow: '#FFD08A', cloud: '#FFF1E6',
      houses: ['#5FB4A2', '#F4A261', '#E9C46A', '#9381FF', '#EF6F6C'], roofs: ['#264653', '#9C3D54', '#5E548E'],
      win: '#FFF3C4', door: '#264653', grass: '#8CC084', walk: '#F6DEC0', walkLine: '#E6C49B',
      tree: '#4A9B6E', treeLight: '#8ED1A3', trunk: '#7A4E35', lamp: '#FFE9A8', string: '#6B4E44',
      flags: ['#EF6F6C', '#E9C46A', '#5FB4A2', '#9381FF', '#F4A261'], balloon: '#E63973', box: '#D9A25B',
      people: [
        { skin: '#FFDBAC', shirt: '#2A9D8F', pants: '#264653', hair: '#7B4A2A', style: 'short' },
        { skin: '#C68642', shirt: '#EF6F6C', pants: '#3A3A3A', hair: '#1B1B1B', style: 'long' },
        { skin: '#8D5524', shirt: '#E9C46A', pants: '#5E548E', hair: '#120C08', style: 'bun' },
        { skin: '#F1C27D', shirt: '#9381FF', pants: '#2B2D42', hair: '#D9A066', style: 'long' },
        { skin: '#E0AC69', shirt: '#4ECDC4', pants: '#9C3D54', hair: '#3B2A1E', style: 'short' } ] },
    { sky: ['#6EC3F4', '#E3F6FF'], sun: '#FFD93D', glow: '#FFF3B0', cloud: '#FFFFFF',
      houses: ['#FFADAD', '#A0C4FF', '#FDFFB6', '#CAFFBF', '#FFC6FF'], roofs: ['#E76F51', '#457B9D', '#6D597A'],
      win: '#FFFFFF', door: '#6D597A', grass: '#80C96B', walk: '#EFE6D4', walkLine: '#D9CBB0',
      tree: '#2F9E5B', treeLight: '#74D398', trunk: '#8B5A3C', lamp: '#FFE07A', string: '#6D597A',
      flags: ['#E76F51', '#F4D35E', '#2EC4B6', '#5E60CE', '#FF70A6'], balloon: '#FF5D8F', box: '#E3A857',
      people: [
        { skin: '#E0AC69', shirt: '#5E60CE', pants: '#2B2D42', hair: '#2B1B10', style: 'bun' },
        { skin: '#FFDBAC', shirt: '#E76F51', pants: '#457B9D', hair: '#A0522D', style: 'short' },
        { skin: '#8D5524', shirt: '#2EC4B6', pants: '#3A3A3A', hair: '#1B1B1B', style: 'short' },
        { skin: '#F1C27D', shirt: '#F4D35E', pants: '#6D597A', hair: '#4A3222', style: 'long' },
        { skin: '#C68642', shirt: '#FF70A6', pants: '#2A9D8F', hair: '#1B1B1B', style: 'long' } ] },
  ],
  food: [
    { wall: ['#FFF4E3', '#FFDDB8'], awning: ['#FF6B6B', '#FFFFFF'], cloth: '#FF6B6B', shelf: '#C98B55',
      jars: ['#E63946', '#FFB703', '#8AC926'], lid: '#F4D35E', pot: '#E07A5F', leaf: '#4CAF50', leafDark: '#2E7D32',
      apple: '#E63946', orange: '#FF9F1C', lemon: '#FFD23F', crate: '#E2B07A', crateDark: '#B9844F',
      bag: '#D9A066', bagDark: '#BF8650', bread: '#E8B26A', breadDark: '#B97A35', carrot: '#FF8C1A',
      cans: ['#4ECDC4', '#7E8CF8', '#FFD23F'], heart: '#FF6B6B' },
    { wall: ['#EAF7F2', '#CBEBDF'], awning: ['#2A9D8F', '#FFF6E5'], cloth: '#2A9D8F', shelf: '#B8875A',
      jars: ['#F4A261', '#E76F51', '#9381FF'], lid: '#E9C46A', pot: '#F4A261', leaf: '#52B788', leafDark: '#2D6A4F',
      apple: '#E5383B', orange: '#F4A261', lemon: '#F9DC5C', crate: '#DDAA74', crateDark: '#B07A45',
      bag: '#D8A16A', bagDark: '#BC8550', bread: '#E6AE66', breadDark: '#B5762F', carrot: '#F77F00',
      cans: ['#E76F51', '#E9C46A', '#9381FF'], heart: '#E76F51' },
    { wall: ['#FFF8DC', '#FFE6A6'], awning: ['#3D7DD8', '#FFFFFF'], cloth: '#3D7DD8', shelf: '#C08552',
      jars: ['#D62828', '#FCBF49', '#06D6A0'], lid: '#F77F00', pot: '#D96C4E', leaf: '#43AA8B', leafDark: '#277355',
      apple: '#D62828', orange: '#F77F00', lemon: '#FCBF49', crate: '#E4B17C', crateDark: '#BA8550',
      bag: '#DBA46B', bagDark: '#C08950', bread: '#EAB46E', breadDark: '#BC7C36', carrot: '#FF8C1A',
      cans: ['#06D6A0', '#EF476F', '#118AB2'], heart: '#EF476F' },
  ],
  animals: [
    { sky: ['#9AD8FF', '#FFF0D9'], sun: '#FFC94D', glow: '#FFE8A3', cloud: '#FFFFFF', hill: '#A8DDA0',
      tree: '#4FAE6D', treeLight: '#8ED9A0', trunk: '#8B5A3C', fence: '#FFFFFF', fenceShade: '#DDE3EA',
      grass: '#7DCB72', grassDark: '#5DAF55', flowers: ['#FF6B6B', '#FFD23F', '#FFFFFF'],
      fur: '#D9A066', furDark: '#A86A3D', furLight: '#F6DDB8', collar: '#E63946', tag: '#FFD23F',
      cat: '#8E9AAF', catDark: '#5D6A80', catLight: '#EEF1F6', catEye: '#7BC950',
      heart: '#FF5C8A', ball: '#D4E157', bowl: '#3D7DD8', butterfly: '#B983FF' },
    { sky: ['#FFB4A2', '#FFEBD2'], sun: '#FFF1B8', glow: '#FFCF8F', cloud: '#FFF1E6', hill: '#B9D98F',
      tree: '#5C9E5A', treeLight: '#9BCF86', trunk: '#7A4E35', fence: '#FFF8F0', fenceShade: '#E9DCCD',
      grass: '#8CC57A', grassDark: '#6DA95E', flowers: ['#FFFFFF', '#FFD23F', '#FF8FB1'],
      fur: '#3A3A44', furDark: '#26262E', furLight: '#F4F1EC', eyeRing: '#F4F1EC', collar: '#2A9D8F', tag: '#FFD23F',
      cat: '#F4A259', catDark: '#CF7428', catLight: '#FFE7CC', catEye: '#9BD24A',
      heart: '#E63973', ball: '#FF6B6B', bowl: '#9381FF', butterfly: '#4ECDC4' },
    { sky: ['#7FC8F8', '#EAF8FF'], sun: '#FFD93D', glow: '#FFF3B0', cloud: '#FFFFFF', hill: '#9FD99A',
      tree: '#38A169', treeLight: '#7ED6A0', trunk: '#8B5A3C', fence: '#FFFFFF', fenceShade: '#D9E1EA',
      grass: '#74C46C', grassDark: '#55A850', flowers: ['#B983FF', '#FFD23F', '#FF6B6B'],
      fur: '#8B5E3C', furDark: '#5E3B22', furLight: '#E8C9A3', collar: '#FFB703', tag: '#E63946',
      cat: '#4A4A58', catDark: '#2E2E38', catLight: '#F2F2F2', catEye: '#FFD23F',
      heart: '#FF5D73', ball: '#4ECDC4', bowl: '#E76F51', butterfly: '#FF9F1C' },
  ],
  generic: [
    { bg: ['#FFE9D6', '#FFD0E0'], blobs: ['#FFB38A', '#FF8FB1', '#FFD166'], star: '#D9662F',
      confetti: ['#FF6B6B', '#FFD23F', '#4ECDC4', '#7E8CF8', '#FF9F43', '#2A9D8F'] },
    { bg: ['#E3F2FF', '#ECE3FF'], blobs: ['#9AD0FF', '#C7B5FF', '#8EE3C8'], star: '#E8935F',
      confetti: ['#5E60CE', '#FF70A6', '#2EC4B6', '#FFD23F', '#FF9F43', '#4361EE'] },
    { bg: ['#E8FFF1', '#FFF4D2'], blobs: ['#9BE3B4', '#FFE08A', '#FFB5A7'], star: '#F2A03D',
      confetti: ['#2A9D8F', '#E76F51', '#E9C46A', '#9381FF', '#EF476F', '#06D6A0'] },
  ],
};

// ── Drawing helpers (numbers rounded to 0.1 to keep the markup small) ──

function _faNum(v) { return typeof v === 'number' ? String(Math.round(v * 10) / 10) : v; }

function _faEl(tag, attrs) {
  let s = '<' + tag;
  for (const k in attrs) {
    if (attrs[k] != null) s += ' ' + k + '="' + _faNum(attrs[k]) + '"';
  }
  return s + '/>';
}

// Path data from a list of commands and numbers: _faD('M', 1, 2, 'L', 3, 4).
function _faD() { return Array.prototype.map.call(arguments, _faNum).join(' '); }

function _faHash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function _faGrad(id, c1, c2, diagonal) {
  return '<linearGradient id="' + id + '" x1="0" y1="0" x2="' + (diagonal ? 1 : 0) + '" y2="1">' +
    '<stop offset="0" stop-color="' + c1 + '"/><stop offset="1" stop-color="' + c2 + '"/></linearGradient>';
}

// The outer halo is white, not the glow colour: yellow over a blue sky mixes
// to a muddy grey-green.
function _faSun(x, y, r, core, glow) {
  return _faEl('circle', { cx: x, cy: y, r: r * 2.1, fill: '#FFFFFF', opacity: 0.22 }) +
    _faEl('circle', { cx: x, cy: y, r: r * 1.4, fill: glow }) +
    _faEl('circle', { cx: x, cy: y, r: r, fill: core });
}

function _faCloud(x, y, k, fill) {
  return '<g fill="' + fill + '" opacity="0.95">' +
    _faEl('ellipse', { cx: x, cy: y, rx: 30 * k, ry: 8 * k }) +
    _faEl('circle', { cx: x - 13 * k, cy: y - 4 * k, r: 10 * k }) +
    _faEl('circle', { cx: x + 3 * k, cy: y - 9 * k, r: 13 * k }) +
    _faEl('circle', { cx: x + 18 * k, cy: y - 3 * k, r: 8 * k }) + '</g>';
}

function _faBird(x, y, k, color) {
  return _faEl('path', { d: _faD('M', x - 6 * k, y - 2 * k, 'q', 3 * k, -3 * k, 6 * k, 2 * k, 'q', 3 * k, -5 * k, 6 * k, -2 * k),
    fill: 'none', stroke: color, 'stroke-width': 1.6 * k, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
}

function _faHeart(cx, cy, r, fill, opacity) {
  return _faEl('path', { d: _faD('M', cx, cy + r * 0.95,
    'C', cx - r * 1.5, cy + r * 0.05, cx - r * 0.85, cy - r * 1.05, cx, cy - r * 0.4,
    'C', cx + r * 0.85, cy - r * 1.05, cx + r * 1.5, cy + r * 0.05, cx, cy + r * 0.95, 'Z'), fill: fill, opacity: opacity });
}

function _faSparkle(x, y, r, fill, opacity) {
  const c = r * 0.16;
  return _faEl('path', { d: _faD('M', x, y - r, 'Q', x + c, y - c, x + r, y, 'Q', x + c, y + c, x, y + r,
    'Q', x - c, y + c, x - r, y, 'Q', x - c, y - c, x, y - r, 'Z'), fill: fill, opacity: opacity });
}

// Evergreen: three stacked tiers, lit from the right.
function _faPine(x, base, h, dark, light) {
  const trunkH = h * 0.14, top = base - h, cb = base - trunkH, ch = cb - top;
  let s = _faEl('rect', { x: x - h * 0.045, y: cb - 1, width: h * 0.09, height: trunkH + 1, fill: '#6B4A2F' });
  [[0.42, 1, 0.4], [0.2, 0.74, 0.31], [0, 0.46, 0.22]].forEach(function (t) {
    const ay = top + ch * t[0], by = top + ch * t[1], hw = h * t[2];
    s += _faEl('path', { d: _faD('M', x, ay, 'L', x + hw, by, 'L', x - hw, by, 'Z'), fill: dark });
    s += _faEl('path', { d: _faD('M', x, ay, 'L', x + hw, by, 'L', x, by, 'Z'), fill: light, opacity: 0.5 });
  });
  return s;
}

// Leafy tree: a trunk and a cloud of round canopy.
function _faRoundTree(x, base, h, trunk, c1, c2) {
  const r = h * 0.27;
  return _faEl('rect', { x: x - h * 0.045, y: base - h * 0.45, width: h * 0.09, height: h * 0.45, rx: h * 0.03, fill: trunk }) +
    _faEl('circle', { cx: x - r * 0.85, cy: base - h * 0.52, r: r * 0.9, fill: c1 }) +
    _faEl('circle', { cx: x + r * 0.85, cy: base - h * 0.54, r: r * 0.95, fill: c1 }) +
    _faEl('circle', { cx: x, cy: base - h + r * 1.1, r: r * 1.1, fill: c1 }) +
    _faEl('circle', { cx: x + r * 0.35, cy: base - h + r * 1.0, r: r * 0.6, fill: c2, opacity: 0.7 }) +
    _faEl('circle', { cx: x + r * 1.05, cy: base - h * 0.6, r: r * 0.45, fill: c2, opacity: 0.6 });
}

function _faFlower(x, y, k, petal) {
  let s = '';
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * 2 / 5;
    s += _faEl('circle', { cx: x + Math.cos(a) * 2.2 * k, cy: y + Math.sin(a) * 2.2 * k, r: 1.8 * k, fill: petal });
  }
  return s + _faEl('circle', { cx: x, cy: y, r: 1.3 * k, fill: '#FFB703' });
}

// A person about 54k tall standing on `base`. pose sets where the hands go.
function _faPerson(x, base, k, c, pose) {
  const headY = base - 46 * k, shY = base - 34 * k;
  const hands = {
    down:   [[-11, -15], [11, -15]],
    wave:   [[-11, -15], [14, -57]],
    reach:  [[-11, -15], [16, -27]],
    reachL: [[-16, -27], [11, -15]],
    cheer:  [[-14, -57], [14, -57]],
  }[pose] || [[-11, -15], [11, -15]];
  let s = '';
  if (c.style === 'long') s += _faEl('rect', { x: x - 8.6 * k, y: headY - 6 * k, width: 17.2 * k, height: 17 * k, rx: 7 * k, fill: c.hair });
  if (c.style === 'bun') s += _faEl('circle', { cx: x + 0.5 * k, cy: headY - 8.6 * k, r: 3.8 * k, fill: c.hair });
  s += _faEl('path', { d: _faD('M', x - 3.6 * k, base - 18 * k, 'V', base - 2 * k, 'M', x + 3.6 * k, base - 18 * k, 'V', base - 2 * k),
    stroke: c.pants, 'stroke-width': 5.6 * k, 'stroke-linecap': 'round', fill: 'none' });
  s += _faEl('ellipse', { cx: x - 4.4 * k, cy: base - 1.6 * k, rx: 3.6 * k, ry: 2 * k, fill: '#2B2D42' });
  s += _faEl('ellipse', { cx: x + 4.4 * k, cy: base - 1.6 * k, rx: 3.6 * k, ry: 2 * k, fill: '#2B2D42' });
  hands.forEach(function (hd, i) {
    const sx = x + (i ? 6.5 : -6.5) * k, hx = x + hd[0] * k, hy = base + hd[1] * k;
    s += _faEl('path', { d: _faD('M', sx, shY, 'L', hx, hy), stroke: c.shirt, 'stroke-width': 4.6 * k, 'stroke-linecap': 'round', fill: 'none' });
    s += _faEl('circle', { cx: hx, cy: hy, r: 2.7 * k, fill: c.skin });
  });
  s += _faEl('rect', { x: x - 8.5 * k, y: base - 38 * k, width: 17 * k, height: 22 * k, rx: 6.5 * k, fill: c.shirt });
  s += _faEl('circle', { cx: x, cy: headY, r: 7.6 * k, fill: c.skin });
  s += _faEl('path', { d: _faD('M', x - 7.9 * k, headY + 1.5 * k, 'A', 7.9 * k, 7.9 * k, 0, 0, 1, x + 7.9 * k, headY + 1.5 * k,
    'Q', x + 2 * k, headY - 4.5 * k, x - 7.9 * k, headY + 1.5 * k, 'Z'), fill: c.hair });
  s += _faEl('circle', { cx: x - 2.7 * k, cy: headY + 1.8 * k, r: 0.95 * k, fill: FALLBACK_ART_INK });
  s += _faEl('circle', { cx: x + 2.7 * k, cy: headY + 1.8 * k, r: 0.95 * k, fill: FALLBACK_ART_INK });
  s += _faEl('circle', { cx: x - 4.6 * k, cy: headY + 3.8 * k, r: 1.4 * k, fill: '#FF6F61', opacity: 0.3 });
  s += _faEl('circle', { cx: x + 4.6 * k, cy: headY + 3.8 * k, r: 1.4 * k, fill: '#FF6F61', opacity: 0.3 });
  s += _faEl('path', { d: _faD('M', x - 2.2 * k, headY + 4.3 * k, 'Q', x, headY + 6.2 * k, x + 2.2 * k, headY + 4.3 * k),
    stroke: FALLBACK_ART_INK, 'stroke-width': 0.9 * k, 'stroke-linecap': 'round', fill: 'none' });
  return s;
}

// A house with a pitched roof, or (flat) a taller building with rows of windows.
function _faBuilding(x, w, h, base, body, roof, win, door, flat) {
  const top = base - h;
  let s = _faEl('rect', { x: x, y: top, width: w, height: h, fill: body });
  const pane = function (wx, wy, ww, wh) {
    return _faEl('rect', { x: wx, y: wy, width: ww, height: wh, rx: 1.5, fill: win }) +
      _faEl('path', { d: _faD('M', wx + ww / 2, wy, 'V', wy + wh, 'M', wx, wy + wh / 2, 'H', wx + ww), stroke: body, 'stroke-width': 1.2, opacity: 0.6 });
  };
  if (flat) {
    s += _faEl('rect', { x: x - 2, y: top - 4, width: w + 4, height: 5, rx: 1, fill: roof });
    const cols = Math.max(2, Math.floor(w / 17)), gap = w / cols;
    for (let row = top + 8; row + 12 < base - 20; row += 17) {
      for (let c = 0; c < cols; c++) s += pane(x + c * gap + (gap - 9) / 2, row, 9, 11);
    }
    s += _faEl('rect', { x: x + w / 2 - 6, y: base - 18, width: 12, height: 18, rx: 2, fill: door });
    s += _faEl('rect', { x: x + w / 2 - 9, y: base - 21, width: 18, height: 4, rx: 1.5, fill: roof });
  } else {
    s += _faEl('path', { d: _faD('M', x - 4, top + 1, 'L', x + w / 2, top - w * 0.42, 'L', x + w + 4, top + 1, 'Z'), fill: roof });
    s += _faEl('circle', { cx: x + w / 2, cy: top - w * 0.15, r: w * 0.07, fill: win });
    s += pane(x + w * 0.12, base - h * 0.82, w * 0.24, h * 0.28);
    s += pane(x + w * 0.64, base - h * 0.82, w * 0.24, h * 0.28);
    s += _faEl('rect', { x: x + w * 0.4, y: base - h * 0.46, width: w * 0.2, height: h * 0.46, rx: 2, fill: door });
    s += _faEl('circle', { cx: x + w * 0.56, cy: base - h * 0.22, r: 1, fill: win });
  }
  return s;
}

function _faApple(x, y, r, fill, leaf) {
  return _faEl('circle', { cx: x, cy: y, r: r, fill: fill }) +
    _faEl('path', { d: _faD('M', x, y - r + 1.5, 'q', 0.8, -3.5, 2.8, -4.8), stroke: '#6B4A2F', 'stroke-width': 1.4, 'stroke-linecap': 'round', fill: 'none' }) +
    _faEl('ellipse', { cx: x + 4, cy: y - r - 2, rx: 3.2, ry: 1.6, fill: leaf, transform: 'rotate(-30 ' + _faNum(x + 4) + ' ' + _faNum(y - r - 2) + ')' }) +
    _faEl('ellipse', { cx: x - r * 0.38, cy: y - r * 0.35, rx: r * 0.26, ry: r * 0.17, fill: '#FFFFFF', opacity: 0.45,
      transform: 'rotate(-40 ' + _faNum(x - r * 0.38) + ' ' + _faNum(y - r * 0.35) + ')' });
}

function _faCitrus(x, y, r, fill) {
  return _faEl('circle', { cx: x, cy: y, r: r, fill: fill }) +
    _faEl('circle', { cx: x + r * 0.15, cy: y - r * 0.62, r: r * 0.1, fill: '#000000', opacity: 0.2 }) +
    _faEl('circle', { cx: x - r * 0.35, cy: y - r * 0.3, r: r * 0.22, fill: '#FFFFFF', opacity: 0.4 });
}

function _faJar(x, base, w, h, fill, lid) {
  return _faEl('rect', { x: x, y: base - h, width: w, height: h, rx: 3, fill: fill }) +
    _faEl('rect', { x: x - 1, y: base - h - 4, width: w + 2, height: 5, rx: 1.5, fill: lid }) +
    _faEl('rect', { x: x + 3, y: base - h * 0.62, width: w - 6, height: h * 0.3, rx: 1, fill: '#FFFFFF', opacity: 0.8 }) +
    _faEl('rect', { x: x + 2, y: base - h + 2, width: 2, height: h - 4, rx: 1, fill: '#FFFFFF', opacity: 0.35 });
}

function _faCan(x, base, w, h, label) {
  return _faEl('rect', { x: x, y: base - h, width: w, height: h, rx: 2, fill: '#C9D1DB' }) +
    _faEl('rect', { x: x, y: base - h * 0.8, width: w, height: h * 0.6, fill: label }) +
    _faEl('rect', { x: x, y: base - h, width: w, height: 3, rx: 1.5, fill: '#E8EDF2' }) +
    _faEl('rect', { x: x + w * 0.16, y: base - h + 3, width: 2.4, height: h - 6, fill: '#FFFFFF', opacity: 0.4 });
}

// ── Scenes ──

const FALLBACK_ART_SCENES = {
  // Hills, evergreens and a mountain, with a sapling just planted.
  environment: function (p, id) {
    let s = '<defs>' + _faGrad(id + 'sky', p.sky[0], p.sky[1]) + _faGrad(id + 'hill', p.hill2, p.hill3) + '</defs>';
    s += _faEl('rect', { width: 400, height: 200, fill: 'url(#' + id + 'sky)' });
    s += _faSun(300, 58, 16, p.sun, p.glow);
    s += _faCloud(110, 52, 0.9, p.cloud) + _faCloud(232, 34, 0.62, p.cloud) + _faCloud(350, 88, 0.5, p.cloud);
    s += _faBird(162, 50, 1, p.bird) + _faBird(178, 58, 0.8, p.bird) + _faBird(150, 62, 0.65, p.bird);
    s += _faEl('path', { d: 'M0 140 L58 98 L98 118 L150 86 L190 112 L250 92 L300 112 L352 82 L400 116 V160 H0 Z', fill: p.mtnFar });
    s += _faEl('path', { d: 'M108 146 L206 50 L304 146 Z', fill: p.mtn });
    s += _faEl('path', { d: 'M206 50 L304 146 L236 146 Z', fill: '#1B1B3A', opacity: 0.12 });
    s += _faEl('path', { d: 'M206 50 L228 72 L220 69 L213 78 L205 70 L197 77 L190 71 L184 72 Z', fill: p.snow });
    s += _faEl('path', { d: 'M0 130 C60 114 120 122 170 132 S280 118 330 124 S380 120 400 116 V200 H0 Z', fill: p.hill1 });
    [[48, 133, 26], [66, 136, 20], [330, 128, 28], [348, 126, 22], [364, 124, 18]].forEach(function (t) {
      s += _faPine(t[0], t[1], t[2], p.pine, p.pineLight);
    });
    s += _faEl('path', { d: 'M0 152 C70 136 140 142 200 152 S330 140 400 148 V200 H0 Z', fill: 'url(#' + id + 'hill)' });
    [[84, 154, 46], [106, 152, 36], [288, 150, 42], [312, 153, 56], [338, 150, 38]].forEach(function (t) {
      s += _faPine(t[0], t[1], t[2], p.pine, p.pineLight);
    });
    s += _faEl('path', { d: 'M0 174 C80 162 150 170 200 177 S330 164 400 171 V200 H0 Z', fill: p.ground });
    s += _faEl('path', { d: 'M176 200 C186 186 214 182 208 172 C204 165 214 160 226 156 L232 157 C222 162 216 167 222 173 C232 184 214 190 226 200 Z', fill: p.trail, opacity: 0.9 });
    // the sapling, its mound and the watering can
    s += _faEl('ellipse', { cx: 134, cy: 181, rx: 15, ry: 4.5, fill: '#8B5A3C' });
    s += _faEl('path', { d: 'M134 180 V163', stroke: p.hill3, 'stroke-width': 2.4, 'stroke-linecap': 'round', fill: 'none' });
    s += _faEl('path', { d: 'M134 170 C128 171 121 167 120 161 C127 161 132 164 134 170 Z', fill: p.hill2 });
    s += _faEl('path', { d: 'M134 166 C140 167 146 162 147 156 C140 156 135 160 134 166 Z', fill: p.pineLight });
    // watering can, tipped towards the sapling: handle at the back, long
    // spout from low on the front ending in a sprinkler head
    s += '<g transform="rotate(-16 178 170)">' +
      _faEl('path', { d: 'M187 162 C199 160 200 178 188 177', stroke: p.can, 'stroke-width': 3.2, 'stroke-linecap': 'round', fill: 'none' }) +
      _faEl('path', { d: 'M168 170 L168 177 L152 160 L149.5 157.5 Z', fill: p.can }) +
      _faEl('ellipse', { cx: 149.5, cy: 157.5, rx: 4.8, ry: 2.2, fill: p.can, transform: 'rotate(-48 149.5 157.5)' }) +
      _faEl('path', { d: 'M167 160 H189 L190 181 Q178 183.5 166 181 Z', fill: p.can }) +
      _faEl('ellipse', { cx: 178, cy: 160, rx: 11, ry: 2.6, fill: '#000000', opacity: 0.18 }) +
      _faEl('rect', { x: 166.6, y: 167, width: 23, height: 3.2, fill: '#FFFFFF', opacity: 0.4 }) +
      _faEl('rect', { x: 170, y: 162.5, width: 2.4, height: 17, rx: 1.2, fill: '#FFFFFF', opacity: 0.3 }) + '</g>';
    [[143, 166], [139, 171], [145, 173], [141, 177]].forEach(function (d) {
      s += _faEl('ellipse', { cx: d[0], cy: d[1], rx: 1.1, ry: 1.9, fill: '#5BB8F5' });
    });
    [[58, 184], [72, 188], [262, 186], [282, 180], [330, 183], [344, 189], [96, 180]].forEach(function (f, i) {
      s += _faFlower(f[0], f[1], 1, p.flowers[i % p.flowers.length]);
    });
    return s;
  },

  // A street of houses under bunting, neighbours carrying a box together.
  community: function (p, id) {
    let s = '<defs>' + _faGrad(id + 'sky', p.sky[0], p.sky[1]) + '</defs>';
    s += _faEl('rect', { width: 400, height: 200, fill: 'url(#' + id + 'sky)' });
    s += _faSun(336, 40, 13, p.sun, p.glow);
    s += _faCloud(96, 34, 0.75, p.cloud) + _faCloud(248, 26, 0.55, p.cloud);
    const H = p.houses, R = p.roofs;
    s += _faBuilding(14, 58, 48, 140, H[0], R[0], p.win, p.door, false);
    s += _faBuilding(76, 50, 80, 140, H[1], R[1], p.win, p.door, true);
    s += _faBuilding(130, 56, 54, 140, H[2], R[2], p.win, p.door, false);
    s += _faBuilding(190, 44, 64, 140, H[3], R[0], p.win, p.door, true);
    s += _faBuilding(238, 60, 50, 140, H[4], R[1], p.win, p.door, false);
    s += _faBuilding(302, 52, 86, 140, H[0], R[2], p.win, p.door, true);
    s += _faBuilding(358, 50, 46, 140, H[2], R[0], p.win, p.door, false);
    s += _faRoundTree(46, 148, 74, p.trunk, p.tree, p.treeLight);
    s += _faRoundTree(374, 148, 64, p.trunk, p.tree, p.treeLight);
    // bunting
    s += _faEl('path', { d: 'M20 54 Q200 96 380 54', stroke: p.string, 'stroke-width': 1.2, fill: 'none' });
    for (let i = 0; i < 14; i++) {
      const t = (i + 0.5) / 14, u = 1 - t;
      const bx = u * u * 20 + 2 * u * t * 200 + t * t * 380, by = u * u * 54 + 2 * u * t * 96 + t * t * 54;
      s += _faEl('path', { d: _faD('M', bx - 6, by, 'L', bx + 6, by, 'L', bx, by + 12, 'Z'), fill: p.flags[i % p.flags.length] });
    }
    // ground: lawn, then paving
    s += _faEl('rect', { y: 140, width: 400, height: 16, fill: p.grass });
    s += _faEl('rect', { y: 154, width: 400, height: 46, fill: p.walk });
    s += _faEl('path', { d: 'M0 172 H400 M40 154 V172 M120 154 V172 M200 154 V172 M280 154 V172 M360 154 V172 M80 172 V200 M160 172 V200 M240 172 V200 M320 172 V200',
      stroke: p.walkLine, 'stroke-width': 1.2, fill: 'none' });
    // street lamp
    s += _faEl('rect', { x: 81, y: 104, width: 3, height: 52, fill: '#4A4E69' });
    s += _faEl('circle', { cx: 82.5, cy: 102, r: 9, fill: p.lamp, opacity: 0.35 });
    s += _faEl('circle', { cx: 82.5, cy: 102, r: 4.5, fill: p.lamp });
    s += _faEl('rect', { x: 78, y: 96, width: 9, height: 3, rx: 1, fill: '#4A4E69' });
    // bench
    s += _faEl('rect', { x: 318, y: 146, width: 34, height: 4, rx: 1.5, fill: '#8B5A3C' }) +
      _faEl('rect', { x: 318, y: 139, width: 34, height: 3.5, rx: 1.5, fill: '#8B5A3C' }) +
      _faEl('path', { d: 'M322 150 V157 M348 150 V157', stroke: '#4A4E69', 'stroke-width': 2, fill: 'none' });
    // people
    const P = p.people;
    s += _faEl('ellipse', { cx: 200, cy: 181, rx: 120, ry: 4, fill: '#000000', opacity: 0.06 });
    s += _faPerson(112, 180, 1, P[0], 'wave');
    s += _faPerson(160, 180, 1, P[1], 'reach');
    s += _faPerson(214, 180, 1, P[2], 'reachL');
    s += _faPerson(262, 180, 1, P[3], 'down');
    s += _faPerson(292, 180, 0.72, P[4], 'wave');
    // the box they carry, with produce peeking out
    s += _faEl('circle', { cx: 181, cy: 143, r: 5, fill: '#E63946' }) + _faEl('circle', { cx: 191, cy: 142, r: 5, fill: '#FF9F1C' }) +
      _faEl('ellipse', { cx: 197, cy: 141, rx: 3, ry: 7, fill: '#4CAF50', transform: 'rotate(20 197 141)' });
    s += _faEl('rect', { x: 172, y: 144, width: 32, height: 17, rx: 2, fill: p.box }) +
      _faEl('rect', { x: 172, y: 144, width: 32, height: 3, fill: '#000000', opacity: 0.1 }) +
      _faEl('rect', { x: 185, y: 144, width: 6, height: 17, fill: '#FFFFFF', opacity: 0.35 });
    s += _faEl('circle', { cx: 175, cy: 153, r: 2.7, fill: P[1].skin }) + _faEl('circle', { cx: 201, cy: 153, r: 2.7, fill: P[2].skin });
    // heart balloon held by the child
    s += _faEl('path', { d: 'M302 140 C305 126 312 118 316 108', stroke: p.string, 'stroke-width': 0.9, fill: 'none' });
    s += _faHeart(316, 98, 11, p.balloon);
    s += _faEl('ellipse', { cx: 311, cy: 93, rx: 2.4, ry: 1.5, fill: '#FFFFFF', opacity: 0.55, transform: 'rotate(-35 311 93)' });
    return s;
  },

  // A market stall: striped awning, a crate of fruit, a full grocery bag.
  food: function (p, id) {
    let s = '<defs>' + _faGrad(id + 'wall', p.wall[0], p.wall[1]) +
      '<pattern id="' + id + 'cloth" width="16" height="16" patternUnits="userSpaceOnUse">' +
      _faEl('rect', { width: 16, height: 16, fill: '#FFFFFF' }) +
      _faEl('rect', { width: 8, height: 16, fill: p.cloth, opacity: 0.42 }) +
      _faEl('rect', { width: 16, height: 8, fill: p.cloth, opacity: 0.42 }) + '</pattern></defs>';
    s += _faEl('rect', { width: 400, height: 200, fill: 'url(#' + id + 'wall)' });
    // back shelf
    s += _faEl('rect', { x: 64, y: 74, width: 272, height: 5, rx: 1.5, fill: p.shelf }) +
      _faEl('rect', { x: 84, y: 79, width: 4, height: 8, fill: p.shelf }) + _faEl('rect', { x: 312, y: 79, width: 4, height: 8, fill: p.shelf });
    s += _faJar(84, 74, 18, 22, p.jars[0], p.lid) + _faJar(107, 74, 14, 17, p.jars[1], p.lid) + _faJar(126, 74, 13, 20, p.jars[2], p.lid);
    s += _faJar(322, 74, 14, 19, p.jars[1], p.lid);
    s += _faEl('ellipse', { cx: 290, cy: 58, rx: 3.4, ry: 7, fill: p.leaf, transform: 'rotate(-32 290 58)' }) +
      _faEl('ellipse', { cx: 297, cy: 55, rx: 3.6, ry: 8, fill: p.leafDark }) +
      _faEl('ellipse', { cx: 304, cy: 58, rx: 3.4, ry: 7, fill: p.leaf, transform: 'rotate(32 304 58)' }) +
      _faEl('path', { d: 'M287 74 L307 74 L310 64 L284 64 Z', fill: p.pot }) +
      _faEl('rect', { x: 282, y: 61.5, width: 30, height: 4.5, rx: 1.5, fill: p.pot });
    // wall panelling, then the awning: half-round scallops under the
    // stripes, with a soft shadow on the wall below them
    s += _faEl('path', { d: 'M40 46 V140 M80 46 V140 M120 46 V140 M160 46 V140 M200 46 V140 M240 46 V140 M280 46 V140 M320 46 V140 M360 46 V140',
      stroke: '#000000', 'stroke-width': 1, opacity: 0.04 });
    for (let i = 0; i < 16; i++) s += _faEl('circle', { cx: i * 25 + 12.5, cy: 38, r: 12.5, fill: '#000000', opacity: 0.06 });
    for (let i = 0; i < 16; i++) s += _faEl('circle', { cx: i * 25 + 12.5, cy: 34, r: 12.5, fill: p.awning[i % 2] });
    for (let i = 0; i < 16; i++) s += _faEl('rect', { x: i * 25, width: 25, height: 34, fill: p.awning[i % 2] });
    // table with a gingham cloth
    s += _faEl('rect', { y: 140, width: 400, height: 60, fill: 'url(#' + id + 'cloth)' });
    s += _faEl('rect', { y: 148, width: 400, height: 3, fill: p.cloth, opacity: 0.55 });
    s += _faEl('ellipse', { cx: 108, cy: 143, rx: 54, ry: 3, fill: '#000000', opacity: 0.1 }) +
      _faEl('ellipse', { cx: 201, cy: 143, rx: 36, ry: 3, fill: '#000000', opacity: 0.1 }) +
      _faEl('ellipse', { cx: 300, cy: 143, rx: 56, ry: 3, fill: '#000000', opacity: 0.1 });
    // crate of fruit
    [[72, 112, 'a'], [90, 108, 'o'], [108, 111, 'a'], [126, 107, 'l'], [144, 112, 'a'],
     [81, 99, 'o'], [99, 96, 'a'], [117, 97, 'o'], [135, 99, 'a']].forEach(function (f) {
      s += f[2] === 'a' ? _faApple(f[0], f[1], 9.5, p.apple, p.leaf) : _faCitrus(f[0], f[1], 9, f[2] === 'o' ? p.orange : p.lemon);
    });
    s += _faEl('rect', { x: 58, y: 114, width: 100, height: 13, rx: 2, fill: p.crate }) +
      _faEl('rect', { x: 58, y: 129, width: 100, height: 13, rx: 2, fill: p.crate }) +
      _faEl('rect', { x: 55, y: 110, width: 7, height: 32, rx: 1.5, fill: p.crateDark }) +
      _faEl('rect', { x: 154, y: 110, width: 7, height: 32, rx: 1.5, fill: p.crateDark }) +
      _faEl('path', { d: 'M66 120.5 H150 M66 135.5 H150', stroke: p.crateDark, 'stroke-width': 0.8, opacity: 0.5 });
    // grocery bag: greens, carrot tops and a baguette behind its front
    s += _faEl('ellipse', { cx: 182, cy: 76, rx: 5, ry: 15, fill: p.leafDark, transform: 'rotate(-35 182 76)' }) +
      _faEl('ellipse', { cx: 190, cy: 72, rx: 5, ry: 16, fill: p.leaf, transform: 'rotate(-12 190 72)' }) +
      _faEl('ellipse', { cx: 178, cy: 84, rx: 4.5, ry: 12, fill: p.leaf, transform: 'rotate(-62 178 84)' });
    s += _faEl('path', { d: 'M206 88 L203 70 M207 88 L209 68 M208 88 L215 72', stroke: p.leaf, 'stroke-width': 2.2, 'stroke-linecap': 'round', fill: 'none' }) +
      _faEl('ellipse', { cx: 207, cy: 89, rx: 5.5, ry: 3.5, fill: p.carrot });
    s += '<g transform="rotate(-58 222 70)">' +
      _faEl('rect', { x: 187, y: 63.5, width: 70, height: 13, rx: 6.5, fill: p.bread }) +
      _faEl('path', { d: 'M222 66 l7 8 M234 66 l7 8 M246 66 l6 7', stroke: p.breadDark, 'stroke-width': 1.6, 'stroke-linecap': 'round', fill: 'none' }) + '</g>';
    s += _faEl('path', { d: 'M170 142 L232 142 L228 86 L174 86 Z', fill: p.bag }) +
      _faEl('path', { d: 'M173 86 L229 86 L229.6 95 L172.4 95 Z', fill: p.bagDark }) +
      _faEl('path', { d: 'M221 95 L229.6 95 L232 142 L223 142 Z', fill: '#000000', opacity: 0.1 });
    s += _faHeart(200, 118, 8, p.heart);
    // cans and a loaf
    s += _faCan(248, 142, 22, 24, p.cans[0]) + _faCan(272, 142, 22, 24, p.cans[1]) + _faCan(260, 118, 22, 24, p.cans[2]);
    s += _faEl('path', { d: 'M300 142 C298 126 312 118 326 118 C342 118 354 126 352 142 Z', fill: p.bread }) +
      _faEl('path', { d: 'M314 128 l6 -5 M324 128 l6 -5 M334 128 l6 -5', stroke: p.breadDark, 'stroke-width': 1.8, 'stroke-linecap': 'round', fill: 'none' });
    return s;
  },

  // A dog and a cat in a garden, with a heart between them.
  animals: function (p, id) {
    let s = '<defs>' + _faGrad(id + 'sky', p.sky[0], p.sky[1]) + '</defs>';
    s += _faEl('rect', { width: 400, height: 200, fill: 'url(#' + id + 'sky)' });
    s += _faSun(76, 46, 14, p.sun, p.glow);
    s += _faCloud(170, 36, 0.7, p.cloud) + _faCloud(322, 46, 0.8, p.cloud);
    s += _faEl('path', { d: 'M0 112 C80 92 150 104 210 110 S330 92 400 104 V150 H0 Z', fill: p.hill });
    s += _faRoundTree(64, 118, 64, p.trunk, p.tree, p.treeLight);
    s += _faRoundTree(344, 114, 58, p.trunk, p.tree, p.treeLight);
    // picket fence
    for (let x = 2; x < 400; x += 18) {
      s += _faEl('path', { d: _faD('M', x, 140, 'V', 107, 'L', x + 5, 100, 'L', x + 10, 107, 'V', 140, 'Z'), fill: p.fence }) +
        _faEl('rect', { x: x + 7, y: 107, width: 3, height: 33, fill: p.fenceShade });
    }
    s += _faEl('rect', { y: 114, width: 400, height: 5, fill: p.fence }) + _faEl('rect', { y: 130, width: 400, height: 5, fill: p.fence }) +
      _faEl('rect', { y: 118, width: 400, height: 1.2, fill: p.fenceShade }) + _faEl('rect', { y: 134, width: 400, height: 1.2, fill: p.fenceShade });
    // lawn
    s += _faEl('rect', { y: 140, width: 400, height: 60, fill: p.grass });
    s += _faEl('path', { d: 'M30 160 l2 -6 l2 6 M120 192 l2 -6 l2 6 M276 156 l2 -6 l2 6 M366 170 l2 -6 l2 6 M226 194 l2 -6 l2 6',
      stroke: p.grassDark, 'stroke-width': 1.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', fill: 'none' });
    [[46, 150], [356, 152], [300, 192], [70, 190]].forEach(function (f, i) { s += _faFlower(f[0], f[1], 1, p.flowers[i % p.flowers.length]); });
    s += _faEl('ellipse', { cx: 206, cy: 181, rx: 82, ry: 6, fill: '#000000', opacity: 0.08 });
    // paw prints
    [[52, 178], [64, 170]].forEach(function (pp) {
      s += '<g fill="' + p.grassDark + '">' + _faEl('ellipse', { cx: pp[0], cy: pp[1], rx: 3, ry: 2.6 }) +
        _faEl('circle', { cx: pp[0] - 3, cy: pp[1] - 3.6, r: 1.1 }) + _faEl('circle', { cx: pp[0], cy: pp[1] - 4.6, r: 1.1 }) +
        _faEl('circle', { cx: pp[0] + 3, cy: pp[1] - 3.6, r: 1.1 }) + '</g>';
    });
    // water bowl and ball
    s += _faEl('path', { d: 'M82 171 H114 L109 181 H87 Z', fill: p.bowl }) + _faEl('ellipse', { cx: 98, cy: 171, rx: 16, ry: 3, fill: '#8FD3FF' });
    s += _faEl('circle', { cx: 318, cy: 174, r: 8, fill: p.ball }) +
      _faEl('path', { d: 'M311 170 C315 173 321 173 325 170 M311 178 C315 175 321 175 325 178', stroke: '#FFFFFF', 'stroke-width': 1.4, fill: 'none', opacity: 0.85 });
    // the dog, sitting, facing right
    s += _faEl('path', { d: 'M136 164 C124 160 118 148 122 138', stroke: p.fur, 'stroke-width': 7, 'stroke-linecap': 'round', fill: 'none' }) +
      _faEl('ellipse', { cx: 154, cy: 154, rx: 24, ry: 26, fill: p.fur }) +
      _faEl('ellipse', { cx: 142, cy: 166, rx: 15, ry: 12, fill: p.furDark }) +
      _faEl('ellipse', { cx: 150, cy: 178, rx: 9, ry: 4, fill: p.furLight }) +
      _faEl('ellipse', { cx: 166, cy: 146, rx: 12, ry: 18, fill: p.furLight }) +
      _faEl('rect', { x: 160, y: 148, width: 8, height: 32, rx: 4, fill: p.fur }) +
      _faEl('rect', { x: 171, y: 148, width: 8, height: 32, rx: 4, fill: p.fur }) +
      _faEl('ellipse', { cx: 164, cy: 179, rx: 6, ry: 3.5, fill: p.furLight }) +
      _faEl('ellipse', { cx: 175, cy: 179, rx: 6, ry: 3.5, fill: p.furLight }) +
      _faEl('ellipse', { cx: 184, cy: 111, rx: 6, ry: 12, fill: p.furDark, transform: 'rotate(-25 184 111)' }) +
      _faEl('circle', { cx: 170, cy: 116, r: 17, fill: p.fur }) +
      _faEl('ellipse', { cx: 157, cy: 121, rx: 7, ry: 14, fill: p.furDark, transform: 'rotate(22 157 121)' }) +
      _faEl('ellipse', { cx: 184, cy: 122, rx: 11, ry: 8, fill: p.furLight }) +
      _faEl('ellipse', { cx: 193, cy: 118, rx: 4, ry: 3, fill: FALLBACK_ART_INK }) +
      _faEl('ellipse', { cx: 189, cy: 130, rx: 3, ry: 3.6, fill: '#FF7A8A' }) +
      _faEl('path', { d: 'M184 126 Q189 130 194 125', stroke: FALLBACK_ART_INK, 'stroke-width': 1.3, 'stroke-linecap': 'round', fill: 'none' }) +
      (p.eyeRing ? _faEl('circle', { cx: 176, cy: 110, r: 3.6, fill: p.eyeRing }) : '') +
      _faEl('circle', { cx: 176, cy: 110, r: 2.5, fill: FALLBACK_ART_INK }) + _faEl('circle', { cx: 176.9, cy: 109.1, r: 0.8, fill: '#FFFFFF' }) +
      _faEl('path', { d: 'M156 133 Q170 141 184 132', stroke: p.collar, 'stroke-width': 5, 'stroke-linecap': 'round', fill: 'none' }) +
      _faEl('circle', { cx: 171, cy: 141, r: 3.2, fill: p.tag });
    // the cat, sitting, facing left
    s += _faEl('path', { d: 'M262 176 C292 178 294 146 280 136', stroke: p.cat, 'stroke-width': 6, 'stroke-linecap': 'round', fill: 'none' }) +
      _faEl('ellipse', { cx: 256, cy: 156, rx: 19, ry: 24, fill: p.cat }) +
      _faEl('ellipse', { cx: 266, cy: 168, rx: 12, ry: 11, fill: p.catDark, opacity: 0.35 }) +
      _faEl('path', { d: 'M266 146 q6 4 4 10 M270 158 q5 4 2 10', stroke: p.catDark, 'stroke-width': 2.2, 'stroke-linecap': 'round', fill: 'none' }) +
      _faEl('ellipse', { cx: 246, cy: 150, rx: 9, ry: 14, fill: p.catLight }) +
      _faEl('rect', { x: 238, y: 150, width: 7, height: 30, rx: 3.5, fill: p.cat }) +
      _faEl('rect', { x: 248, y: 150, width: 7, height: 30, rx: 3.5, fill: p.cat }) +
      _faEl('ellipse', { cx: 241.5, cy: 179, rx: 5, ry: 3, fill: p.catLight }) +
      _faEl('ellipse', { cx: 251.5, cy: 179, rx: 5, ry: 3, fill: p.catLight }) +
      _faEl('path', { d: 'M232 118 L235 98 L246 110 Z M247 110 L257 98 L260 118 Z', fill: p.cat }) +
      _faEl('path', { d: 'M235.5 114 L237 103 L242.5 110 Z M250.5 109.5 L255.5 103 L256.8 113 Z', fill: '#F7A8B8' }) +
      _faEl('circle', { cx: 246, cy: 124, r: 15, fill: p.cat }) +
      _faEl('path', { d: 'M240 110 l1.5 5 M246 109 v5 M252 110 l-1.5 5', stroke: p.catDark, 'stroke-width': 1.6, 'stroke-linecap': 'round', fill: 'none' }) +
      _faEl('ellipse', { cx: 240, cy: 124, rx: 2.8, ry: 3.3, fill: p.catEye }) + _faEl('ellipse', { cx: 251, cy: 124, rx: 2.8, ry: 3.3, fill: p.catEye }) +
      _faEl('ellipse', { cx: 240, cy: 124, rx: 0.9, ry: 2.6, fill: FALLBACK_ART_INK }) + _faEl('ellipse', { cx: 251, cy: 124, rx: 0.9, ry: 2.6, fill: FALLBACK_ART_INK }) +
      _faEl('path', { d: 'M243 130 H248 L245.5 133 Z', fill: '#F48FB1' }) +
      _faEl('path', { d: 'M245.5 133 q-2 3 -4.5 1.5 M245.5 133 q2 3 4.5 1.5', stroke: FALLBACK_ART_INK, 'stroke-width': 1, 'stroke-linecap': 'round', fill: 'none' }) +
      _faEl('path', { d: 'M237 131 L223 128 M237 133.5 L223 135 M254 131 L268 128 M254 133.5 L268 135', stroke: p.catDark, 'stroke-width': 0.9, opacity: 0.7, fill: 'none' });
    // hearts and a butterfly
    s += _faHeart(208, 78, 12, p.heart) + _faHeart(228, 58, 6, p.heart, 0.75) + _faHeart(190, 56, 4.5, p.heart, 0.6);
    s += _faEl('ellipse', { cx: 296, cy: 74, rx: 5, ry: 7, fill: p.butterfly, transform: 'rotate(-30 296 74)' }) +
      _faEl('ellipse', { cx: 304, cy: 74, rx: 5, ry: 7, fill: p.butterfly, transform: 'rotate(30 304 74)' }) +
      _faEl('ellipse', { cx: 297, cy: 82, rx: 3.5, ry: 4.5, fill: p.butterfly, opacity: 0.8 }) +
      _faEl('ellipse', { cx: 303, cy: 82, rx: 3.5, ry: 4.5, fill: p.butterfly, opacity: 0.8 }) +
      _faEl('path', { d: 'M300 70 V86', stroke: FALLBACK_ART_INK, 'stroke-width': 1.4, 'stroke-linecap': 'round' });
    return s;
  },

  // Anything else: soft colour, rings and the wordmark's sparkle.
  generic: function (p, id) {
    let s = '<defs>' + _faGrad(id + 'bg', p.bg[0], p.bg[1], true) + '</defs>';
    s += _faEl('rect', { width: 400, height: 200, fill: 'url(#' + id + 'bg)' });
    s += _faEl('ellipse', { cx: 112, cy: 70, rx: 84, ry: 50, fill: p.blobs[0], opacity: 0.5, transform: 'rotate(-18 112 70)' }) +
      _faEl('ellipse', { cx: 300, cy: 140, rx: 92, ry: 54, fill: p.blobs[1], opacity: 0.45, transform: 'rotate(14 300 140)' }) +
      _faEl('ellipse', { cx: 240, cy: 40, rx: 62, ry: 34, fill: p.blobs[2], opacity: 0.45 }) +
      _faEl('ellipse', { cx: 96, cy: 168, rx: 56, ry: 30, fill: p.blobs[2], opacity: 0.4 });
    s += _faEl('circle', { cx: 200, cy: 100, r: 64, fill: 'none', stroke: '#FFFFFF', 'stroke-width': 2, opacity: 0.6 }) +
      _faEl('circle', { cx: 200, cy: 100, r: 47, fill: 'none', stroke: '#FFFFFF', 'stroke-width': 2.4, 'stroke-dasharray': '1 7', 'stroke-linecap': 'round', opacity: 0.8 }) +
      _faEl('circle', { cx: 200, cy: 100, r: 30, fill: '#FFFFFF', opacity: 0.45 });
    s += _faSparkle(200, 100, 34, p.star) + _faSparkle(200, 100, 11, '#FFFFFF', 0.75);
    s += _faSparkle(126, 58, 11, p.confetti[1]) + _faSparkle(284, 60, 9, p.confetti[3]) +
      _faSparkle(298, 148, 12, p.confetti[0]) + _faSparkle(110, 146, 8, p.confetti[2]);
    [[70, 40, 'r', 0, 20], [150, 30, 'c', 1], [330, 36, 'r', 2, -30], [352, 92, 'c', 3], [60, 108, 'r', 4, 45],
     [162, 168, 'c', 5], [250, 176, 'r', 0, -15], [340, 172, 'c', 1], [92, 84, 's', 2], [316, 110, 's', 4],
     [236, 142, 'c', 3], [176, 64, 'r', 5, 60], [48, 170, 'c', 0], [356, 140, 'r', 2, 10]].forEach(function (c) {
      const color = p.confetti[c[3]];
      if (c[2] === 'c') s += _faEl('circle', { cx: c[0], cy: c[1], r: 3, fill: color });
      else if (c[2] === 'r') s += _faEl('rect', { x: c[0] - 4, y: c[1] - 2, width: 8, height: 4, rx: 1, fill: color, transform: 'rotate(' + c[4] + ' ' + c[0] + ' ' + c[1] + ')' });
      else s += _faEl('path', { d: _faD('M', c[0] - 7, c[1], 'q', 3.5, -5, 7, 0, 't', 7, 0), stroke: color, 'stroke-width': 2, 'stroke-linecap': 'round', fill: 'none' });
    });
    return s;
  },
};

let _faCount = 0;

// tagString is the already-normalized "community · food" shape (see
// _transformRow's `tag`), or the raw comma/·-joined category column. seed is
// the listing's slug; without one, the tag decides the palette.
function categoryFallbackIconHtml(tagString, seed) {
  const firstTag = String(tagString || '').toLowerCase().split(/[·,]/)[0].trim();
  const scene = FALLBACK_ART_SCENE_FOR[firstTag] || 'generic';
  const h = _faHash(String(seed != null && seed !== '' ? seed : (tagString || '')));
  const palettes = FALLBACK_ART_PALETTES[scene];
  const id = 'fa' + (++_faCount) + '-';
  let body = FALLBACK_ART_SCENES[scene](palettes[h % palettes.length], id);
  if ((h >>> 4) & 1) body = '<g transform="matrix(-1 0 0 1 400 0)">' + body + '</g>';
  return '<svg viewBox="0 0 400 200" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" role="img" aria-hidden="true" focusable="false" style="display:block">' +
    body + '</svg>';
}
