// Same-name listings (Krish, 2026-12-15).
//
// /submit only refuses a name that is already LIVE on the site (published).
// A name that matches a pending, unpublished or rejected listing is accepted
// like any other submission, so the visitor learns nothing about listings
// that aren't public. The admin is told instead: the alert email
// (lib/adminAlert.js submissionAlert) and the pending card on /admin-approve
// and /admin-review carry a note naming the other listing(s).
//
// "Same name" is case-insensitive, ignoring spaces at the ends and runs of
// spaces inside. api/submit.js asks the database with name=ilike.<name>
// (wildcards escaped), which is the same test for names stored trimmed, as
// /submit stores them; api/admin.js compares with nameKey() in memory.

function nameKey(name) {
  return String(name == null ? '' : name).trim().replace(/\s+/g, ' ').toLowerCase();
}

// How each status reads in the note.
const STATUS_LABEL = {
  published:   'live on the site',
  pending:     'also waiting for review',
  unpublished: 'unpublished (taken down)',
  rejected:    'rejected',
};

// One plain-text line per matching listing, e.g. "rejected (#102)".
function matchLine(m) {
  return (STATUS_LABEL[m.status] || String(m.status || 'unknown status')) + ' (#' + m.id + ')';
}

module.exports = { nameKey, STATUS_LABEL, matchLine };
