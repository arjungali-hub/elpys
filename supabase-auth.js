// Shared header auth updater — loaded on every public page after the Supabase SDK.
// Sets header buttons based on session state:
//   Logged out  → Log in + Sign up (static HTML, no change needed)
//   Normal user → My account + Log out
//   Admin       → Feedback + Edit opportunities + Approve opportunities

function showModal(opts) {
  var overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML =
    '<div class="modal-box">' +
      '<button class="modal-close" aria-label="Close">×</button>' +
      '<p class="modal-title">' + opts.title + '</p>' +
      '<p class="modal-body">' + opts.body + '</p>' +
      '<div class="modal-actions">' +
        '<button class="modal-btn-cancel">Cancel</button>' +
        '<button class="modal-btn-action' + (opts.danger ? ' danger' : '') + '">' + opts.confirmText + '</button>' +
      '</div>' +
    '</div>';

  // Escape closes the dialog, and focus returns to whatever opened it.
  // The keydown listener is on document, so close() has to remove it —
  // otherwise every modal ever opened keeps listening for keys.
  var prevFocus = document.activeElement;
  function onKey(e) { if (e.key === 'Escape') close(); }
  function close() {
    document.removeEventListener('keydown', onKey);
    overlay.remove();
    if (prevFocus && prevFocus.focus) prevFocus.focus();
  }
  document.addEventListener('keydown', onKey);
  overlay.querySelector('.modal-close').addEventListener('click', close);
  overlay.querySelector('.modal-btn-cancel').addEventListener('click', close);
  overlay.querySelector('.modal-btn-action').addEventListener('click', function () {
    close();
    opts.onConfirm();
  });
  overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });

  document.body.appendChild(overlay);
  var box = overlay.querySelector('.modal-box');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  // Focus moves into the dialog so a keyboard user is not left tabbing the
  // page behind the overlay.
  (overlay.querySelector('.modal-btn-action') || box).focus();
}

(function () {
  var SUPA_URL  = 'https://ukrykzmehvghedrvmkjj.supabase.co';
  var SUPA_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVrcnlrem1laHZnaGVkcnZta2pqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODMzODc4NzgsImV4cCI6MjA5ODk2Mzg3OH0.J1J4p3lTbQKMc3GvWVlBxAZZV1jGYPIU4Jj_ePLndgM';

  var authEl   = document.getElementById('header-auth-link');
  var signupEl = document.getElementById('header-signup-link');

  // ── Admin session (synchronous sessionStorage check) ─────────────────────
  var adminPw = sessionStorage.getItem('elpys_admin_pw');
  if (adminPw) {
    // Keeps the admin session cookie (lib/adminAuth.js, 30 days) from
    // expiring while this tab sits open on a PUBLIC page — likely where an
    // admin spends the most idle time, e.g. leaving the homepage open while
    // waiting on a scheduled check. The cookie only refreshes as a side
    // effect of a successful admin API call.
    //
    // The interval alone isn't enough: it depends on this tab's JS
    // continuing to run for the whole gap, and browsers throttle, freeze, or
    // fully discard backgrounded tabs to save memory — if the machine itself
    // sleeps while a check runs, no JS executes at all until it wakes, so
    // the interval simply cannot fire during that window. That gap is
    // exactly what made 12h (the old cookie lifetime) bite; the cookie is
    // now 30 days precisely so a missed interval or two no longer matters.
    // The visibilitychange listener is the belt-and-suspenders on top of
    // that: the moment this tab is looked at again is also the moment right
    // before someone clicks something, so refresh right then rather than
    // waiting for the next scheduled tick. Reuses the same summary endpoint
    // the dot below already calls. Runs once per page load — no guard
    // needed, since a fresh load of this script is exactly what should
    // start a fresh interval/listener.
    var pingAdminSession = function () {
      fetch('/api/review?summary=1', { headers: { 'x-admin-password': adminPw } }).catch(function () {});
    };
    setInterval(pingAdminSession, 30 * 60 * 1000);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') pingAdminSession();
    });

    if (authEl)   authEl.style.display   = 'none';
    if (signupEl) signupEl.style.display = 'none';
    var submitEl = document.querySelector('.header-submit-link');
    if (submitEl) submitEl.style.display = 'none';

    var inner = document.querySelector('.header-inner');
    if (inner) {
      // Mode indicator, next to the wordmark so it reads as state rather than
      // as another nav item. It is inserted directly after .site-name, which
      // makes it the last element of the header's left group — styles.css
      // hands the margin-right:auto that splits left from right over to it
      // whenever it is present. (That spacer used to live on .beta-badge,
      // which sat here until the badge was removed at launch.)
      var adminBadge = document.createElement('span');
      adminBadge.className   = 'admin-badge';
      adminBadge.textContent = 'Admin';
      var siteName = inner.querySelector('.site-name');
      if (siteName && siteName.nextSibling) inner.insertBefore(adminBadge, siteName.nextSibling);
      else if (siteName) inner.appendChild(adminBadge);

      // ── Row 1: admin nav links ───────────────────────────────────────────
      var adminGroup = document.createElement('div');
      adminGroup.className = 'header-admin-main';

      function makeAdminLink(text, href) {
        var a = document.createElement('a');
        a.href        = href;
        a.textContent = text;
        a.className   = 'header-admin-link';
        return a;
      }

      // Elements are all created here, before either row decides who gets
      // them — row membership is just which container each one is appended
      // to further down. Kept this way (rather than building inline per row)
      // because that split has moved twice already on request; declaring
      // everything up front means the next reshuffle is a few appendChild
      // lines, not a rewrite.
      var feedbackLink = makeAdminLink('Feedback', '/admin-feedback');
      // On and off switches for features that are built but not shown yet
      // (search bar, map pin clusters). See the features view in
      // admin-approve.html and site_features in api/admin.js.
      var featuresLink = makeAdminLink('Site features', '/admin-features');
      var approveLink  = makeAdminLink('Approve opportunities', '/admin-approve');

      // Data review carries a traffic light so the queue and the database's
      // health are visible without opening the page. Colour comes from the
      // server (/api/review?summary=1), which is the only thing that can see
      // the flag counts and reach Supabase.
      var reviewLink = makeAdminLink('Data review', '/review');
      var reviewDot  = document.createElement('span');
      reviewDot.className = 'status-dot is-unknown';
      reviewDot.setAttribute('aria-hidden', 'true');
      reviewLink.appendChild(reviewDot);

      // Failures leave the dot in its neutral "unknown" state rather than
      // guessing green — a dot that lies about health is worse than no dot.
      fetch('/api/review?summary=1', { headers: { 'x-admin-password': adminPw } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (!d || !d.status) return;
          reviewDot.className = 'status-dot is-' + d.status.dot;
          // A tooltip is easy to miss if you don't already know there's
          // something to hover — this page's own Data review link says the
          // same thing in a panel that's always visible, not just on hover.
          var text = d.status.label + (d.status.detail ? ' — ' + d.status.detail : '') +
            ' (see Data review for details)';
          reviewLink.title = text;
          // Colour alone is not a signal for everyone, so the state is also
          // readable text for a screen reader.
          reviewDot.removeAttribute('aria-hidden');
          reviewDot.setAttribute('role', 'img');
          reviewDot.setAttribute('aria-label', 'Data review status: ' + text);
        })
        .catch(function () { /* dot stays neutral */ });

      // Analytics review carries its own independent traffic light, for the
      // same reason Data review does: the monthly analytics task can stop
      // running silently — no error, no failure row, just a last_run_at that
      // quietly stops moving — and this dot is the only place that surfaces
      // before someone thinks to go looking.
      var analyticsLink = makeAdminLink('Analytics review', '/analytics-review');
      var analyticsDot  = document.createElement('span');
      analyticsDot.className = 'status-dot is-unknown';
      analyticsDot.setAttribute('aria-hidden', 'true');
      analyticsLink.appendChild(analyticsDot);

      fetch('/api/analytics-review?summary=1', { headers: { 'x-admin-password': adminPw } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (!d || !d.status) return;
          analyticsDot.className = 'status-dot is-' + d.status.dot;
          var atext = d.status.label + (d.status.detail ? ' — ' + d.status.detail : '') +
            ' (see Analytics review for details)';
          analyticsLink.title = atext;
          analyticsDot.removeAttribute('aria-hidden');
          analyticsDot.setAttribute('role', 'img');
          analyticsDot.setAttribute('aria-label', 'Analytics review status: ' + atext);
        })
        .catch(function () { /* dot stays neutral */ });

      var adminLogoutBtn = document.createElement('button');
      adminLogoutBtn.textContent = 'Log out';
      adminLogoutBtn.className   = 'header-logout-btn';
      adminLogoutBtn.addEventListener('click', function () {
        sessionStorage.removeItem('elpys_admin_pw');
        location.href = '/';
      });

      var subEdit = document.createElement('a');
      subEdit.href        = '/admin-edit';
      subEdit.textContent = 'Edit opportunities';
      subEdit.className   = 'header-admin-link';

      var subSubmit = document.createElement('a');
      subSubmit.href      = '/submit';
      subSubmit.textContent = 'Submit an opportunity';
      subSubmit.className   = 'header-admin-link';

      // Deletes photos in Storage that no listing uses any more (see
      // api/cleanup-photos.js). Asks the server what it would delete first,
      // then confirms before anything goes. Replaced "Send digest now", which
      // only existed for testing; the digest itself still runs weekly.
      var cleanupMsg = document.createElement('span');
      cleanupMsg.className = 'header-cleanup-msg';

      var cleanupBtn = document.createElement('button');
      cleanupBtn.textContent = 'Delete unused photos';
      cleanupBtn.className   = 'header-logout-btn';

      function callCleanup(dry) {
        // ElpysApi (api-fetch.js) recovers from Vercel's security check; it is
        // loaded on the admin pages this button appears on.
        var send = window.ElpysApi ? window.ElpysApi.fetch : fetch;
        return send('/api/cleanup-photos' + (dry ? '?dry=1' : ''), {
          method: 'POST', headers: { 'x-admin-password': adminPw },
        }).then(function (r) {
          return r.json().catch(function () { return {}; }).then(function (j) {
            if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
            return j;
          });
        });
      }
      function setCleanupMsg(text, color) {
        cleanupMsg.textContent = text;
        cleanupMsg.style.color = color;
      }
      function resetCleanupBtn() {
        cleanupBtn.disabled    = false;
        cleanupBtn.textContent = 'Delete unused photos';
      }

      cleanupBtn.addEventListener('click', function () {
        cleanupBtn.disabled    = true;
        cleanupBtn.textContent = 'Checking…';
        setCleanupMsg('', '#555');
        callCleanup(true).then(function (d) {
          var n = d.wouldDelete.length;
          var recentNote = d.keptRecent
            ? ' ' + d.keptRecent + ' newer photo' + (d.keptRecent === 1 ? ' was' : 's were') +
              ' left alone because ' + (d.keptRecent === 1 ? 'it' : 'they') + ' may still be in use on a form.'
            : '';
          if (!n) {
            setCleanupMsg('No unused photos' + (d.keptRecent ? ' (' + d.keptRecent + ' newer one' + (d.keptRecent === 1 ? '' : 's') + ' kept for now).' : '.'), '#15803D');
            resetCleanupBtn();
            return;
          }
          var kb = d.wouldDelete.reduce(function (t, f) { return t + (f.bytes || 0); }, 0) / 1024;
          resetCleanupBtn();
          showModal({
            title:       'Delete ' + n + ' unused photo' + (n === 1 ? '' : 's') + '?',
            body:        'No listing uses ' + (n === 1 ? 'this photo' : 'these photos') + ' (' +
                         (kb >= 1024 ? (kb / 1024).toFixed(1) + ' MB' : Math.round(kb) + ' KB') +
                         '). Deleting can\'t be undone. Photos on any listing, including pending and ' +
                         'rejected ones, are never touched.' + recentNote,
            confirmText: 'Delete',
            danger:      true,
            onConfirm:   function () {
              cleanupBtn.disabled    = true;
              cleanupBtn.textContent = 'Deleting…';
              callCleanup(false).then(function (r) {
                setCleanupMsg('Deleted ' + r.deleted.length + ' unused photo' + (r.deleted.length === 1 ? '' : 's') + '.', '#15803D');
              }).catch(function (err) {
                setCleanupMsg('Error: ' + err.message, '#991B1B');
              }).then(resetCleanupBtn);
            },
          });
        }).catch(function (err) {
          setCleanupMsg('Error: ' + err.message, '#991B1B');
          resetCleanupBtn();
        });
      });

      // ── Row assignment ────────────────────────────────────────────────
      // Row 1: Approve opportunities, Submit an opportunity, Edit
      // opportunities, Log out. Row 2: Data review, Analytics review,
      // Feedback, Site features, Delete unused photos. Both rows use identical
      // .header-admin-link / .header-logout-btn styling — no size or weight
      // difference between them. Log out is the one element that has stayed
      // in row 1 across every reshuffle of this nav; treat that as fixed
      // unless told otherwise, since it's been called out by name more than
      // once now.
      adminGroup.appendChild(approveLink);
      adminGroup.appendChild(subSubmit);
      adminGroup.appendChild(subEdit);
      adminGroup.appendChild(adminLogoutBtn);
      inner.appendChild(adminGroup);

      var sub = document.createElement('div');
      sub.className = 'header-admin-sub';
      sub.appendChild(reviewLink);
      sub.appendChild(analyticsLink);
      sub.appendChild(feedbackLink);
      sub.appendChild(featuresLink);
      sub.appendChild(cleanupBtn);
      sub.appendChild(cleanupMsg);
      inner.parentElement.appendChild(sub);
    }
    return;
  }

  // ── Normal user session (async Supabase check) ───────────────────────────
  if (!authEl) return;

  authEl.href        = '/login';
  authEl.textContent = 'Log in';

  var client = supabase.createClient(SUPA_URL, SUPA_ANON);
  client.auth.getSession().then(function (result) {
    var session = result.data && result.data.session;
    if (!session) return;

    authEl.href        = '/account';
    authEl.textContent = 'My account';

    var logoutBtn = document.createElement('button');
    logoutBtn.textContent = 'Log out';
    logoutBtn.className   = 'header-logout-btn';
    logoutBtn.addEventListener('click', function () {
      showModal({
        title:       'Log out?',
        body:        'You\'ll be signed out of your account.',
        confirmText: 'Log out',
        onConfirm:   function () {
          client.auth.signOut().then(function () {
            location.href = '/';
          });
        },
      });
    });
    authEl.insertAdjacentElement('afterend', logoutBtn);

    if (signupEl) signupEl.style.display = 'none';
  });
}());
