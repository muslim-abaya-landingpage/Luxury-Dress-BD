/* Facebook sign-in button: popup, in-app browser return, email re-request, off switch. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const code = fs.readFileSync(path.join(__dirname, '../../facebook-signin.js'), 'utf8');
const tick = () => new Promise((r) => setTimeout(r, 5));

function page(o = {}) {
  const store = o.store || new Map();
  const log = { logins: [], tokens: [], went: [], messages: [], replaced: [] };
  const button = { hidden: true, disabled: true, addEventListener: (_, f) => { button.click = f; } };
  const session = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const g = {
    MA_FACEBOOK_APP_ID: '1', MA_FACEBOOK_LOGIN_ENABLED: o.enabled !== false,
    navigator: { userAgent: o.ua || 'Chrome' }, sessionStorage: session,
    location: { search: o.search || '', pathname: '/signin', replace: (u) => log.went.push(u) },
    history: { replaceState: (a, b, u) => log.replaced.push(u) },
    MaSocialUI: { setProviderState() {}, message: (t) => log.messages.push(t) },
    MaAuth: {
      safeNext: (v, f) => (v && v[0] === '/' ? v : f), errorText: (e) => e.code,
      loginWithFacebook: (t) => { log.tokens.push(t); return o.error ? Promise.reject(Object.assign(new Error(), { code: o.error })) : Promise.resolve({ ok: true }); }
    },
    document: {
      getElementById: (id) => (id === 'maFacebookButton' ? button : id === 'signinForm' ? {} : null),
      createElement: () => ({}), head: { appendChild: () => { log.sdk = true; } }
    }
  };
  g.FB = {
    init() {}, getLoginStatus: (cb) => cb(o.status || {}),
    login: (cb, opts) => { log.logins.push(opts); if (!o.redirects) cb(o.response || { authResponse: { accessToken: 'tok' } }); }
  };
  vm.runInNewContext(code, { window: g, URLSearchParams, String });
  return { g, button, log, store };
}

test('popup sign-in sends the token and goes to the next page', async () => {
  const p = page({ search: '?next=%2Faccount' });
  p.g.fbAsyncInit(); p.button.click(); await tick();
  assert.deepStrictEqual(p.log.tokens, ['tok']);
  assert.deepStrictEqual(p.log.went, ['/account']);
  assert.strictEqual(p.log.replaced.length, 0);
  assert.strictEqual(p.store.size, 0);
});
test('cancelled popup frees the button and signs nobody in', async () => {
  const p = page({ response: { status: 'unknown' } });
  p.g.fbAsyncInit(); p.button.click(); await tick();
  assert.strictEqual(p.button.disabled, false);
  assert.deepStrictEqual(p.log.tokens, []);
});
test('in-app browser: full-page trip to Facebook and back still lands on the next page', async () => {
  const a = page({ ua: 'x FBAN/FB4A FBAV/500', search: '?next=%2Faccount', redirects: true });
  a.g.fbAsyncInit(); a.button.click();
  assert.deepStrictEqual(a.log.replaced, ['/signin']);
  const b = page({ store: a.store, status: { authResponse: { accessToken: 'back' } } });
  b.g.fbAsyncInit(); await tick();
  assert.deepStrictEqual(b.log.tokens, ['back']);
  assert.deepStrictEqual(b.log.went, ['/account']);
  assert.strictEqual(b.store.size, 0);
});
test('an ordinary visit never signs in by itself', async () => {
  const p = page({ status: { authResponse: { accessToken: 'x' } } });
  p.g.fbAsyncInit(); await tick();
  assert.deepStrictEqual(p.log.tokens, []);
});
test('email refused: the next try asks for it again', async () => {
  const p = page({ error: 'FACEBOOK_EMAIL_REQUIRED' });
  p.g.fbAsyncInit(); p.button.click(); await tick(); p.button.click(); await tick();
  assert.strictEqual(p.log.logins[0].auth_type, undefined);
  assert.strictEqual(p.log.logins[1].auth_type, 'rerequest');
});
test('switched off: button hidden and the Facebook SDK is not loaded', () => {
  const p = page({ enabled: false });
  assert.strictEqual(p.button.hidden, true);
  assert.strictEqual(p.log.sdk, undefined);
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
