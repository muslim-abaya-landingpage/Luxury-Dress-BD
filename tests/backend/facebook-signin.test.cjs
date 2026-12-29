/* Facebook sign-in: full-page trip to Facebook and back, forged answers, cancel, email re-request, off switch. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const code = fs.readFileSync(path.join(__dirname, '../../facebook-signin.js'), 'utf8');
const tick = () => new Promise((r) => setTimeout(r, 5));

function page(o = {}) {
  const store = o.store || new Map();
  const log = { tokens: [], went: [], opened: [], messages: [] };
  const button = { hidden: true, disabled: true, addEventListener: (_, f) => { button.click = f; } };
  const g = {
    MA_FACEBOOK_APP_ID: '1', MA_FACEBOOK_LOGIN_ENABLED: o.enabled !== false, __maFbReturn: o.answer || '',
    crypto: require('node:crypto').webcrypto, addEventListener() {},
    sessionStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
    location: { origin: 'https://muslimabaya.com', search: o.search || '', pathname: o.path || '/signin', assign: (u) => log.opened.push(new URL(u)), replace: (u) => log.went.push(u) },
    MaSocialUI: { setProviderState() {}, message: (t) => log.messages.push(t) },
    MaAuth: {
      safeNext: (v, f) => (v && v[0] === '/' ? v : f), errorText: (e) => e.code,
      loginWithFacebook: (t) => { log.tokens.push(t); return o.error ? Promise.reject(Object.assign(new Error(), { code: o.error })) : Promise.resolve({ ok: true }); }
    },
    document: { getElementById: (id) => (id === 'maFacebookButton' ? button : id === 'signinForm' ? {} : null) }
  };
  vm.runInNewContext(code, { window: g, URLSearchParams, Uint8Array });
  return { g, button, log, store };
}

test('there and back: the exact registered address, the token used once, then the next page', async () => {
  const a = page({ search: '?next=%2Faccount' });
  a.button.click();
  const q = a.log.opened[0].searchParams;
  assert.strictEqual(q.get('redirect_uri'), 'https://muslimabaya.com/signin');
  assert.strictEqual(q.get('scope'), 'email,public_profile');
  const b = page({ store: a.store, answer: '#access_token=tok&expires_in=9&state=' + q.get('state') });
  await tick();
  assert.deepStrictEqual(b.log.tokens, ['tok']);
  assert.deepStrictEqual(b.log.went, ['/account']);
  assert.strictEqual(b.store.size, 0);
});
test('the sign-up page comes back to /signup', () => {
  const p = page({ path: '/signup' });
  p.button.click();
  assert.strictEqual(p.log.opened[0].searchParams.get('redirect_uri'), 'https://muslimabaya.com/signup');
});
test('an answer this browser did not ask for signs nobody in', async () => {
  const p = page({ answer: '#access_token=evil&state=x' });
  await tick();
  assert.deepStrictEqual(p.log.tokens, []);
  assert.strictEqual(p.button.disabled, false);
});
test('cancelled on Facebook: nobody signed in, the button works again', async () => {
  const a = page(); a.button.click();
  const p = page({ store: a.store, answer: '?error=access_denied&state=' + a.log.opened[0].searchParams.get('state') });
  await tick();
  assert.deepStrictEqual(p.log.tokens, []);
  assert.match(p.log.messages.join(), /cancelled/);
  assert.strictEqual(p.button.disabled, false);
});
test('email refused: the next try asks for it again and keeps the next page', async () => {
  const a = page({ search: '?next=%2Faccount' }); a.button.click();
  const p = page({ store: a.store, error: 'FACEBOOK_EMAIL_REQUIRED', answer: '#access_token=t&state=' + a.log.opened[0].searchParams.get('state') });
  await tick(); p.button.click();
  assert.strictEqual(p.log.opened[0].searchParams.get('auth_type'), 'rerequest');
  assert.strictEqual(JSON.parse(p.store.get('maFacebookTrip')).next, '/account');
});
test('switched off: button hidden', () => {
  assert.strictEqual(page({ enabled: false }).button.hidden, true);
});
test('both pages take the token out of the address before any other script', () => {
  for (const f of ['signin.html', 'signup.html']) {
    const html = fs.readFileSync(path.join(__dirname, '../..', f), 'utf8');
    const first = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(first && html.indexOf('<script') === first.index, f);
    const run = (hash, search) => {
      const w = {}; const seen = [];
      vm.runInNewContext(first[1], { window: w, location: { hash, search, pathname: '/signin' }, history: { replaceState: (a, b, u) => seen.push(u) } });
      return [w.__maFbReturn, seen];
    };
    assert.deepStrictEqual(run('#access_token=t&state=s', ''), ['#access_token=t&state=s', ['/signin']]);
    assert.deepStrictEqual(run('', '?error=access_denied&state=s'), ['?error=access_denied&state=s', ['/signin']]);
    assert.deepStrictEqual(run('', '?next=%2Faccount'), [undefined, []]);
  }
});
test('Facebook name and email never reach the identity the ad pixels read', async () => {
  const src = fs.readFileSync(path.join(__dirname, '../../auth-api.js'), 'utf8');
  const kept = new Map();
  const localStorage = { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  const g = { location: { origin: 'https://muslimabaya.com' }, MA_SITE_API: { url: 'https://x.test' }, getSiteApiUrl: () => 'https://x.test', MA_AUTH_CONFIG: { apiUrl: 'https://x.test' } };
  const reply = { ok: true, token: 't', email: 'a@b.co', name: 'Ayesha', phone: '' };
  const fetch = async () => ({ ok: true, status: 200, json: async () => reply, text: async () => JSON.stringify(reply) });
  g.fetch = fetch; g.localStorage = localStorage;
  vm.runInNewContext(src, { window: g, localStorage, fetch, URL, URLSearchParams, console, setTimeout, clearTimeout, AbortController, document: {} });
  await g.MaAuth.loginWithFacebook('tok');
  for (const step of ['after sign-in', 'after verify']) {
    const c = JSON.parse(kept.get('ma_customer'));
    assert.strictEqual(c.email, '', step);
    assert.strictEqual(c.name, '', step);
    assert.strictEqual(g.MaAuth.getSession().email, 'a@b.co', step);
    await g.MaAuth.verifySession();
  }
  await g.MaAuth.loginWithGoogle('id');
  assert.strictEqual(JSON.parse(kept.get('ma_customer')).email, 'a@b.co');
});
test('the Google/Facebook section shows whenever at least one of them is on', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../auth-social-ui.js'), 'utf8');
  const section = { hidden: false };
  const node = { textContent: '', classList: { remove() {}, add() {}, toggle() {} }, closest: () => section };
  const g = { document: { getElementById: () => node } };
  vm.runInNewContext(src, { window: g });
  assert.strictEqual(section.hidden, true);
  g.MaSocialUI.setProviderState('google', 'ready');
  assert.strictEqual(section.hidden, false);
  g.MaSocialUI.setProviderState('facebook', 'loading');
  assert.strictEqual(section.hidden, false);
  g.MaSocialUI.setProviderState('facebook', 'ready');
  assert.strictEqual(section.hidden, false);
  assert.strictEqual(node.textContent, '');
  g.MaSocialUI.setProviderState('google', 'disabled');
  assert.strictEqual(section.hidden, false);
  g.MaSocialUI.setProviderState('facebook', 'disabled');
  assert.strictEqual(section.hidden, true);
});
