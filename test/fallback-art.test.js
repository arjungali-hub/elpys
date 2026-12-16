// The illustrated pictures shown when a listing has no photo
// (categoryFallbackIconHtml in supabase-client.js). Loads the file in a
// sandbox with no browser; nothing here touches the network or the database.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console, URL, Intl, Math, Date, JSON };
vm.createContext(ctx);
vm.runInContext(
  fs.readFileSync(path.join(__dirname, '..', 'supabase-client.js'), 'utf8') +
  '\nthis.art = categoryFallbackIconHtml; this.SCENES = FALLBACK_ART_SCENES; this.PALETTES = FALLBACK_ART_PALETTES;',
  ctx
);
const { art, SCENES, PALETTES } = ctx;

// Gradient ids are numbered per call, so compare pictures with them blanked.
const same = (svg) => svg.replace(/fa\d+-/g, 'faX-');

// Opening and closing tags must pair up, or the browser drops the picture.
function assertWellFormed(svg, label) {
  const stack = [];
  const re = /<(\/?)([a-zA-Z]+)\b[^>]*?(\/?)>/g;
  let m;
  while ((m = re.exec(svg))) {
    if (m[3]) continue;                        // self-closing
    if (!m[1]) stack.push(m[2]);
    else assert.strictEqual(stack.pop(), m[2], label + ': </' + m[2] + '> closes the wrong tag');
  }
  assert.deepStrictEqual(stack, [], label + ': unclosed tags');
}

const CATEGORIES = ['environment', 'community', 'food', 'animals', 'education'];

test('each category gives one complete picture that fills its box', () => {
  for (const tag of CATEGORIES) {
    const svg = art(tag, 'some-listing');
    assert.ok(svg.startsWith('<svg viewBox="0 0 400 200"'), tag);
    assert.ok(svg.includes('preserveAspectRatio="xMidYMid slice"'), tag + ': must crop like a photo, not letterbox');
    assert.ok(svg.includes('aria-hidden="true"'), tag + ': decorative, so screen readers skip it');
    assert.ok(svg.endsWith('</svg>'), tag);
    assert.strictEqual(svg.match(/<svg\b/g).length, 1, tag);
    assertWellFormed(svg, tag);
  }
});

test('the categories get different pictures', () => {
  const seen = new Set(CATEGORIES.map((t) => same(art(t, 'x'))));
  assert.strictEqual(seen.size, CATEGORIES.length);
});

test('the first category picks the picture, and other spellings of a category map to it', () => {
  const env = same(art('environment', 'a'));
  for (const tag of ['Environment', 'outdoors', 'nature', 'parks', 'environment · outdoors', 'environment,outdoors', ' environment ']) {
    assert.strictEqual(same(art(tag, 'a')), env, tag);
  }
  assert.strictEqual(same(art('pets', 'a')), same(art('animals', 'a')));
  assert.strictEqual(same(art('hunger', 'a')), same(art('food', 'a')));
  assert.strictEqual(same(art('animals · environment', 'a')), same(art('animals', 'a')));
  assert.strictEqual(same(art('community · food', 'a')), same(art('community', 'a')));
});

test('an unknown or missing category gets the generic picture', () => {
  const generic = same(art('education', 'a'));
  for (const tag of ['', null, undefined, 'tutoring · animals', 'arts']) {
    assert.strictEqual(same(art(tag, 'a')), generic, String(tag));
  }
});

test('a listing always gets the same picture, and listings in one category vary', () => {
  assert.strictEqual(same(art('environment', 'hopelink')), same(art('environment', 'hopelink')));
  const slugs = Array.from({ length: 40 }, (_, i) => 'listing-' + i);
  const variants = new Set(slugs.map((s) => same(art('environment', s))));
  assert.strictEqual(variants.size, 6, '3 colour sets x mirrored or not');
  // with no slug, the tag decides, so it's still stable
  assert.strictEqual(same(art('food')), same(art('food', '')));
});

test('gradient ids never clash between pictures on one page, and every reference resolves', () => {
  const page = CATEGORIES.map((t) => art(t, 'p')).concat(CATEGORIES.map((t) => art(t, 'p')));
  const ids = page.join('').match(/\bid="[^"]+"/g);
  assert.strictEqual(new Set(ids).size, ids.length, 'duplicate id across pictures');
  for (const svg of page) {
    const defined = new Set((svg.match(/\bid="([^"]+)"/g) || []).map((s) => s.slice(4, -1)));
    for (const ref of svg.match(/url\(#([^)]+)\)/g) || []) {
      assert.ok(defined.has(ref.slice(5, -1)), ref + ' is not defined in the same picture');
    }
  }
});

test('every colour set of every scene draws without gaps', () => {
  for (const scene of Object.keys(SCENES)) {
    assert.strictEqual(PALETTES[scene].length, 3, scene);
    PALETTES[scene].forEach((p, i) => {
      const body = SCENES[scene](p, 't' + i + '-');
      const label = scene + ' colour set ' + (i + 1);
      assert.doesNotMatch(body, /undefined|NaN|null|Infinity/, label + ': a colour or number is missing');
      assertWellFormed('<svg>' + body + '</svg>', label);
    });
  }
});

test('no words, scripts, outside links or place names in the pictures', () => {
  for (const tag of CATEGORIES) {
    for (const slug of ['a', 'b', 'c', 'd']) {
      const svg = art(tag, slug);
      assert.doesNotMatch(svg, /<(text|script|image|foreignObject|a)\b/i, tag);
      assert.doesNotMatch(svg, /\bon[a-z]+=|href=|https?:/i, tag);
      assert.doesNotMatch(svg, /bellevue/i, tag);
    }
  }
});

test('each picture stays small enough for a page of cards', () => {
  for (const tag of CATEGORIES) {
    const kb = Buffer.byteLength(art(tag, 'x')) / 1024;
    assert.ok(kb < 24, tag + ' is ' + kb.toFixed(1) + ' KB');
  }
});
