// Card description limit and main-category order (lib/listingFields.js), as
// /api/submit, /api/admin and the browser code (supabase-client.js) apply
// them. The database and email are fakes; nothing here touches either.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

process.env.SUPABASE_URL = 'https://example.supabase.co/rest/v1/';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
process.env.TURNSTILE_SECRET_KEY = 'turnstile-secret';
process.env.ADMIN_PASSWORD = 'pw';

require.cache[path.resolve(__dirname, '../lib/sendEmail.js')] = {
  id: 'sendEmail', filename: path.resolve(__dirname, '../lib/sendEmail.js'), loaded: true,
  exports: async () => {},
};
const { CARD_DESCRIPTION_MAX, orderCategories, cleanCardDescription } = require('../lib/listingFields');
const submit = require('../api/submit');
const admin = require('../api/admin');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const ctx = { console, URL, Intl, Math, Date, JSON };
vm.createContext(ctx);
vm.runInContext(read('supabase-client.js') +
  '\nthis.MAX = CARD_DESCRIPTION_MAX; this.order = orderCategories; this.transform = _transformRow;', ctx);

let inserts, patches;
const json = (status, data) => ({ ok: status < 300, status, json: async () => data, text: async () => JSON.stringify(data),
                                  headers: { get: () => null } });
global.fetch = async (url, opts = {}) => {
  url = String(url);
  const method = opts.method || 'GET';
  if (url.includes('challenges.cloudflare.com')) return json(200, { success: true });
  if (url.includes('/rest/v1/Opportunities?select=id') && method === 'POST') {
    inserts.push(JSON.parse(opts.body));
    return json(201, [{ id: 4242 }]);
  }
  if (url.includes('/rest/v1/Opportunities') && method === 'PATCH') {
    const body = JSON.parse(opts.body);
    patches.push(body);
    return json(200, [Object.assign({ id: 7 }, body)]);
  }
  if (url.includes('/rest/v1/')) return json(200, []);
  return json(500, {});   // geocoder: fails, which submit treats as non-fatal
};

let ipN = 0;
function call(handler, req) {
  return new Promise(resolve => {
    const res = { statusCode: 200, setHeader() {}, status(c) { this.statusCode = c; return this; },
                  json(b) { resolve({ status: this.statusCode, body: b }); }, end() { resolve({ status: this.statusCode }); } };
    handler(Object.assign({ method: 'POST', headers: { 'x-forwarded-for': '10.9.0.' + (++ipN), 'x-admin-password': 'pw' }, query: {} }, req), res);
  });
}
const listing = extra => Object.assign({
  name: 'Lake Hills Cleanup', description: 'Pick up litter in a Bellevue park.', category: 'environment',
  age_display: '13+', when: 'Saturdays', where: 'Lake Hills Park', address: '15000 SE 16th St', section: 'online',
  signup_link: 'https://example.org', signup_steps: 'Sign up | Show up', 'cf-turnstile-response': 'good',
}, extra);
const send = extra => { inserts = []; return call(submit, { body: listing(extra) }); };
const edit = body => { patches = []; return call(admin, { body: Object.assign({ action: 'update', id: 7 }, body) }); };

test('the limit is the same number everywhere', () => {
  assert.strictEqual(CARD_DESCRIPTION_MAX, 60);
  assert.strictEqual(ctx.MAX, CARD_DESCRIPTION_MAX, 'supabase-client.js');
  assert.match(read('submit.html'), new RegExp('id="f-description"[^>]*maxlength="' + CARD_DESCRIPTION_MAX + '"'));
  assert.match(read('submit.html'), new RegExp('0 / ' + CARD_DESCRIPTION_MAX));
});

test('main category stays first, the rest follow alphabetically without repeats', () => {
  const cases = [
    ['environment, community', ['environment', 'community']],
    ['food,community,animals,community', ['food', 'animals', 'community']],
    ['environment · Food', ['environment', 'food']],
    ['community, Community, food', ['community', 'food']],
    ['', []],
    [['education', 'food', 'animals'], ['education', 'animals', 'food']],
  ];
  for (const [input, want] of cases) {
    assert.deepStrictEqual(orderCategories(input), want, JSON.stringify(input));
    assert.deepStrictEqual(Array.from(ctx.order(input)).map(c => c.toLowerCase()), want, 'browser: ' + JSON.stringify(input));
  }
});

test('the card shows the main category first, and it picks the picture', () => {
  const opp = ctx.transform({ name: 'X', slug: 'x', category: 'environment, community' });
  assert.strictEqual(opp.tag, 'environment · community');
  const opp2 = ctx.transform({ name: 'Y', slug: 'y', category: 'environment,animals,outdoors' });
  assert.strictEqual(opp2.tag, 'environment · animals · outdoors');
});

test('card description: blank refused, spaces collapsed, over the limit refused with the count', () => {
  assert.ok(cleanCardDescription('  ').error);
  assert.deepStrictEqual(cleanCardDescription('Pick  up\nlitter. '), { value: 'Pick up litter.' });
  assert.deepStrictEqual(cleanCardDescription('x'.repeat(60)), { value: 'x'.repeat(60) });
  assert.match(cleanCardDescription('x'.repeat(61)).error, /limited to 60 characters .*has 61/);
});

test('/submit saves a short description and the categories main-first', async () => {
  const r = await send({ category: 'food, animals, community' });
  assert.deepStrictEqual(r, { status: 200, body: { ok: true } });
  assert.strictEqual(inserts.length, 1);
  assert.strictEqual(inserts[0].category, 'food, animals, community');
  assert.strictEqual(inserts[0].description, 'Pick up litter in a Bellevue park.');
});

test('/submit refuses a description over the limit and saves nothing', async () => {
  const r = await send({ description: 'Help restore local parks by removing invasive plants and more.' });
  assert.strictEqual(r.status, 400);
  assert.match(r.body.error, /limited to 60 characters/);
  assert.strictEqual(inserts.length, 0);
});

test('admin edit: over-limit description refused, categories put main-first', async () => {
  let r = await edit({ description: 'y'.repeat(61) });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(patches.length, 0);

  r = await edit({ description: ' Short  one. ', category: 'environment, food, community, food' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(patches[0].description, 'Short one.');
  assert.strictEqual(patches[0].category, 'environment, community, food');

  r = await edit({ category: ' , ' });
  assert.strictEqual(r.status, 400);
});
