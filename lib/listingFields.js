// Rules for two listing fields, shared by api/submit.js and api/admin.js so
// the public form and the admin panel can't drift apart.
//
// Card description: the homepage card shows it in two lines (styles.css
// .card-desc-clamp). 60 characters is what fits in two lines on the narrowest
// card the site draws: about 222-229px of text, on a 320px phone or the
// two-column layout at a 641px window. Measured 2026-12-30 with Arial metrics
// (Segoe UI and Roboto are close); 65 already spills onto a third line for
// some sentences there. submit.html and admin-review.html use the same number
// (CARD_DESCRIPTION_MAX in supabase-client.js); test/listing-fields.test.js
// checks they agree.
const CARD_DESCRIPTION_MAX = 60;

// Category: stored lowercase and comma-separated ("environment, community").
// The first entry is the listing's main category: it is shown first on the
// card and picks the fallback picture when there is no cover photo. The others
// follow it alphabetically, without duplicates. Same order as
// orderCategories() in supabase-client.js.
function orderCategories(value) {
  const list = (Array.isArray(value) ? value : String(value == null ? '' : value).split(/\s*[·,]\s*/))
    .map(c => String(c).trim().toLowerCase())
    .filter(Boolean);
  if (!list.length) return [];
  const main = list[0];
  const rest = [...new Set(list.slice(1))].filter(c => c !== main).sort();
  return [main].concat(rest);
}

// Card description as stored: whitespace collapsed to single spaces (the card
// shows it that way anyway). Returns { value } or { error }.
function cleanCardDescription(value) {
  const v = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  if (!v) return { error: 'Missing required field: description' };
  if (v.length > CARD_DESCRIPTION_MAX) {
    return { error: 'The card description is limited to ' + CARD_DESCRIPTION_MAX +
      ' characters so it fits on the listing card (this one has ' + v.length + ').' };
  }
  return { value: v };
}

module.exports = { CARD_DESCRIPTION_MAX, orderCategories, cleanCardDescription };
