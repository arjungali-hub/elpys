// "Get the app": installs Elpys straight from the page where the browser allows.
//
// Chrome, Edge and Samsung's browser fire `beforeinstallprompt` when Elpys can
// be installed and isn't yet, and hand over an event that opens their install
// prompt. On a computer the footer's "Get the app" link uses it, so the prompt
// opens on the page you're on. Without that event (Safari, Firefox, or Elpys is
// already installed) the link just goes to /install, as it does on phones,
// where that page has the steps. /install's own "Install Elpys" button is
// handled here too, because the event can only be used once.
(function () {
  var deferred = null;
  var onPhone = /Android/.test(navigator.userAgent);   // iPhones never fire the event

  function showButton(visible) {
    var note = document.getElementById('install-prompt');   // only on /install
    if (note) note.hidden = !visible;
  }

  function openPrompt() {
    var event = deferred;
    // One use per event: the browser sends a new one if it will ask again.
    deferred = null;
    showButton(false);
    event.prompt();
  }

  addEventListener('beforeinstallprompt', function (e) {
    // On a phone, away from /install, leave the browser's own install banner be.
    if (onPhone && !document.getElementById('install-prompt')) return;
    e.preventDefault();
    deferred = e;
    showButton(true);
  });

  addEventListener('appinstalled', function () {
    deferred = null;
    showButton(false);
  });

  document.addEventListener('click', function (e) {
    if (!deferred || !e.target.closest) return;
    if (e.target.closest('#install-button')) { openPrompt(); return; }
    // Ctrl/Cmd/Shift-click still means "open the page in a new tab".
    if (onPhone || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    if (e.target.closest('.footer-links a[href="/install"]')) {
      e.preventDefault();
      openPrompt();
    }
  });
})();
