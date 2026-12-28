// The installable-app pieces: manifest, icons, and the links to /install.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const pngSize = f => {
  const b = fs.readFileSync(path.join(ROOT, f));
  return b.readUInt32BE(16) + 'x' + b.readUInt32BE(20);
};

const PAGES = ['404', 'about', 'account', 'feedback', 'how-we-check', 'index', 'install', 'login',
  'map', 'opportunities-detail', 'privacy', 'signup', 'submit', 'terms'];

test('the manifest has what Chrome needs to offer an install, and its icons are real', () => {
  const m = JSON.parse(read('logos/elpys.webmanifest'));
  assert.ok(m.name && m.short_name && m.start_url);
  assert.strictEqual(m.display, 'standalone');
  for (const purpose of ['any', 'maskable']) {
    const sizes = m.icons.filter(i => i.purpose === purpose).map(i => i.sizes).sort();
    assert.deepStrictEqual(sizes, ['192x192', '512x512'], purpose);
  }
  for (const icon of m.icons) assert.strictEqual(pngSize(icon.src), icon.sizes, icon.src);
  assert.strictEqual(pngSize('logos/apple-touch-icon.png'), '180x180');
});

test('every public page carries the manifest, the iPhone icon and a link to /install', () => {
  for (const p of PAGES) {
    const html = read(p + '.html');
    // Root-relative, because the 404 page can be served at a nested path.
    assert.ok(html.includes('<link rel="manifest" href="/logos/elpys.webmanifest">'), p);
    assert.ok(html.includes('<link rel="apple-touch-icon" href="/logos/apple-touch-icon.png">'), p);
    assert.ok(html.includes('<a href="/install">Get the app</a>'), p);
    assert.ok(html.includes('<script src="install-app.js" defer></script>'), p);
  }
});

test('/install is a reserved name, so it is not looked up as a listing', () => {
  assert.ok(read('vercel.json').includes('|install|'));
  assert.ok(read('middleware.js').includes('|install|'));
  assert.ok(read('vercel.json').includes('|install-app\\\\.js|'));
  assert.ok(read('middleware.js').includes('|install-app\\\\.js|'));
});
