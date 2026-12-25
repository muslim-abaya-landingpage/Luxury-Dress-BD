// SEO Manager: setting validation, the deploy step that applies settings / fills missing page SEO without
// overwriting, automatic product SEO (manual always wins, nothing invented), the owner-only endpoints, the
// scheduled-audit report intake, Google data access, and the live-audit helpers.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');

const root = path.resolve(__dirname, '../..');
const lib = () => import(path.join(root, 'functions/_lib/seo-settings.js'));
const build = () => import(path.join(root, 'scripts/build-seo-settings.mjs'));
const plain = (v) => JSON.parse(JSON.stringify(v));
const owner = { authorize: async (t) => (t === 'tok-owner' ? '' : 'OWNER_ONLY') };
const req = (url, body, headers = {}) => new Request('https://muslimabaya.com' + url, { method: 'POST', headers: Object.assign({ Origin: 'https://muslimabaya.com' }, headers), body: typeof body === 'string' ? body : JSON.stringify(body) });

function catalog() {
  const ctx = { window: {}, console };
  vm.createContext(ctx);
  for (const f of ['product-config.js', 'product-utils.js', 'category-products.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx);
  return ctx.window;
}

test('settings: valid values kept, tags stripped, verification taken from a pasted meta tag', async () => {
  const { sanitizeSettings } = await lib();
  const r = sanitizeSettings({
    global: { googleVerification: '<meta name="google-site-verification" content="abcDEF1234567890_-x" />', ga4PropertyId: 'properties/456789012', defaultImage: 'https://muslimabaya.com/images/x.webp' },
    pages: { '/abaya': { title: '<b>Abaya</b> Collection <script>x</script>', description: 'Desc', robots: 'index, follow' } },
    redirects: [{ from: '/old', to: '/abaya', code: 301 }],
    robots: { disallow: ['/video'] },
    extra: 'dropped',
  });
  assert.equal(r.ok, true, r.errors.join('; '));
  assert.equal(r.settings.global.googleVerification, 'abcDEF1234567890_-x');
  assert.equal(r.settings.global.ga4PropertyId, '456789012');
  assert.equal(r.settings.pages['/abaya'].title, 'Abaya Collection x');
  assert.deepEqual(plain(r.settings.redirects), [{ from: '/old', to: '/abaya', code: 301 }]);
  assert.equal(r.settings.extra, undefined);
});

test('settings: unsafe values are refused with a reason', async () => {
  const { sanitizeSettings } = await lib();
  const bad = sanitizeSettings({
    global: { defaultImage: 'https://evil.example/x.png', googleVerification: 'x"><script>' },
    pages: { '/admin-dashboard': { title: 'x' }, '/abaya': { robots: 'noarchive' } },
    redirects: [{ from: '/checkout', to: '/x' }, { from: '/a', to: 'https://evil.example/' }, { from: '/b', to: '/c' }, { from: '/c', to: '/b' }, { from: '/same', to: '/same' }],
    robots: { disallow: ['/', '/product/', '/abaya', 'no-slash'] },
  });
  assert.equal(bad.ok, false);
  const all = bad.errors.join('\n');
  ['Default share image', 'Google verification', 'cannot be edited here', 'robots must be one of', 'part of the shop', '"To" must be', 'Redirect loop', 'are the same', 'whole site cannot be blocked', 'would hide products', 'is not allowed']
    .forEach((m) => assert.match(all, new RegExp(m.replace(/[.*+?^${}()|[\]\\"]/g, '\\$&')), 'expected error: ' + m));
  assert.equal(bad.settings.redirects.length, 2); // b→c and c→b are kept but reported as a loop; nothing else
  assert.deepEqual(plain(bad.settings.robots.disallow), []);
});

test('deploy step: manual page values replace the automatic ones and lock the page against browser overrides', async () => {
  const { applyPage, headValues } = await build();
  const html = '<html lang="bn"><head><title>Auto</title><meta name="description" content="Auto d"><meta property="og:title" content="Auto"><link rel="canonical" href="https://muslimabaya.com/abaya"></head><body></body></html>';
  const out = applyPage(html, { title: 'Abaya & "Borkha"', description: 'Manual', robots: 'noindex, follow' }, '/abaya', {});
  const h = headValues(out);
  assert.equal(h.title, 'Abaya & "Borkha"');
  assert.equal(h.description, 'Manual');
  assert.equal(h.robots, 'noindex, follow');
  assert.match(out, /<meta property="og:title" content="Abaya &amp; &quot;Borkha&quot;">/);
  assert.match(out, /<html lang="bn" data-seo-managed="full">/);
  assert.equal((out.match(/<title>/g) || []).length, 1);
});

test('deploy step: automatic SEO only fills what is missing and never changes existing tags', async () => {
  const { autoPage, headValues } = await build();
  const missing = autoPage('<html><head><title>Muslim Abaya Size Chart</title></head></html>', '/size-chart');
  const h = headValues(missing.html);
  assert.match(h.description, /^Size Chart — Muslim Abaya/);
  assert.equal(h.canonical, 'https://muslimabaya.com/size-chart');
  const account = headValues(autoPage('<html><head><title>Reset</title></head></html>', '/forgot-password').html);
  assert.equal(account.robots, 'noindex, follow');
  assert.equal(account.canonical, '');
  const complete = '<html><head><title>T</title><meta name="description" content="Mine"><link rel="canonical" href="https://muslimabaya.com/x"></head></html>';
  assert.deepEqual(autoPage(complete, '/x'), { html: complete, added: null });
});

test('deploy step: redirect and robots blocks are replaced, never duplicated', async () => {
  const { managedBlock } = await build();
  const robots = 'User-agent: *\nDisallow: /checkout\n\nSitemap: https://muslimabaya.com/sitemap.xml\n';
  const once = managedBlock(robots, ['Disallow: /video'], 'Sitemap:');
  const twice = managedBlock(once, ['Disallow: /video', 'Disallow: /x'], 'Sitemap:');
  assert.equal((twice.match(/BEGIN SEO Manager/g) || []).length, 1);
  assert.match(twice, /Disallow: \/x\n# END SEO Manager\n\nSitemap:/);
  assert.equal(managedBlock(twice, [], 'Sitemap:').indexOf('SEO Manager'), -1);
});

test('product SEO: automatic text is short, built from the product only; manual text always wins', () => {
  const w = catalog();
  const all = Object.values(w.CATEGORY_PRODUCTS).flat().filter((p) => p && p.name);
  all.forEach((p) => {
    const s = w.maCatalog.productSeo(p);
    assert.ok(s.autoTitle.length <= 60, p.id + ' title ' + s.autoTitle.length);
    assert.ok(s.autoDescription.length <= 161, p.id + ' description ' + s.autoDescription.length);
    assert.match(s.autoTitle, /Muslim Abaya/);
    assert.doesNotMatch(s.autoDescription, /rating|review|★|best seller/i);
    if (p.price > 0) assert.ok(s.autoDescription.indexOf('৳' + p.price) >= 0, p.id + ' price in description');
  });
  // Different names never collapse to the same automatic title (long names are shortened from the middle).
  const byTitle = {};
  all.forEach((p) => { const t = w.maCatalog.productSeo(p).autoTitle; (byTitle[t] = byTitle[t] || new Set()).add(p.name); });
  Object.entries(byTitle).forEach(([t, names]) => assert.equal(names.size, 1, 'same automatic title for different names: ' + t));
  assert.equal(w.maCatalog.productSeo({ name: 'Popcorn Set for Women | Muslim Abaya' }).autoTitle, 'Popcorn Set for Women | Muslim Abaya Bangladesh');
  assert.equal(w.maCatalog.productSeo({ name: 'Premium Tribal Print Cotton One-Piece Maxi Dress - Cherry Red' }).autoTitle, 'Premium Tribal Print … Dress - Cherry Red | Muslim Abaya');
  const manual = w.maCatalog.productSeo({ name: 'X', price: 100, seoTitle: 'My title', seoDescription: 'My description' });
  assert.equal(manual.title, 'My title');
  assert.equal(manual.description, 'My description');
  assert.equal(manual.titleIsManual && manual.descriptionIsManual, true);
});

function fakeGitHub(initial) {
  const files = { 'seo-settings.json': initial ? { sha: 'a'.repeat(40), content: Buffer.from(JSON.stringify(initial)).toString('base64') } : null };
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push([init.method || 'GET', url, init.body ? JSON.parse(init.body) : null]);
    const f = files['seo-settings.json'];
    if ((init.method || 'GET') === 'GET') return f ? new Response(JSON.stringify(f), { status: 200 }) : new Response('{}', { status: 404 });
    const body = JSON.parse(init.body);
    if ((f && body.sha !== f.sha) || (!f && body.sha)) return new Response('{}', { status: 409 });
    files['seo-settings.json'] = { sha: 'b'.repeat(40), content: body.content };
    return new Response(JSON.stringify({ content: { sha: 'b'.repeat(40) }, commit: { sha: 'c'.repeat(40) } }), { status: 200 });
  };
  return { fetchImpl, calls, files };
}

test('/api/seo-settings: owner only, same origin, validated, conflict-safe commit', async () => {
  const { handleSeoSettings } = await import(path.join(root, 'functions/api/seo-settings.js'));
  const gh = fakeGitHub({ version: 1, pages: { '/abaya': { title: 'Old' } } });
  const env = { GITHUB_TOKEN: 'x' };
  const deps = Object.assign({ fetch: gh.fetchImpl }, owner);
  assert.equal((await handleSeoSettings(req('/api/seo-settings', { Token: 'tok-staff', action: 'get' }), env, deps)).status, 403);
  assert.equal((await handleSeoSettings(req('/api/seo-settings', { Token: 'tok-owner', action: 'get' }, { Origin: 'https://evil.example' }), env, deps)).status, 403);
  const got = await (await handleSeoSettings(req('/api/seo-settings', { Token: 'tok-owner', action: 'get' }), env, deps)).json();
  assert.equal(got.settings.pages['/abaya'].title, 'Old');
  const invalid = await handleSeoSettings(req('/api/seo-settings', { Token: 'tok-owner', action: 'save', sha: got.sha, settings: { redirects: [{ from: '/api/x', to: '/' }] } }), env, deps);
  assert.equal(invalid.status, 400);
  assert.equal(gh.calls.filter((c) => c[0] === 'PUT').length, 0);
  const stale = await handleSeoSettings(req('/api/seo-settings', { Token: 'tok-owner', action: 'save', sha: 'f'.repeat(40), settings: {} }), env, deps);
  assert.equal(stale.status, 409);
  const ok = await (await handleSeoSettings(req('/api/seo-settings', { Token: 'tok-owner', action: 'save', sha: got.sha, settings: { pages: { '/abaya': { title: 'New' } } } }), env, deps)).json();
  assert.equal(ok.ok, true);
  const saved = JSON.parse(Buffer.from(gh.files['seo-settings.json'].content, 'base64').toString('utf8'));
  assert.equal(saved.pages['/abaya'].title, 'New');
  const put = gh.calls.find((c) => c[0] === 'PUT');
  assert.match(put[1], /contents\/seo-settings\.json$/);
  assert.equal(put[2].sha, 'a'.repeat(40));
});

function fakeDb() {
  const rows = [];
  return {
    rows,
    prepare(sql) {
      return {
        bind(...a) { this.a = a; return this; },
        async run() { if (/^INSERT/.test(sql)) rows.push({ id: rows.length + 1, created_at: this.a[0], report: this.a[2] }); return {}; },
        async all() { return { results: rows.slice().reverse() }; },
      };
    },
  };
}

test('/api/seo-report: the scheduled audit needs the key; stored reports are trimmed; owner reads them', async () => {
  const { handleSeoReport } = await import(path.join(root, 'functions/api/seo-report.js'));
  const db = fakeDb();
  const env = { SEO_AUDIT_KEY: 'k'.repeat(40), STOCK_DB: db, ASSETS: { fetch: async (r) => new Response(JSON.stringify({ name: new URL(r.url).pathname }), { status: 200 }) } };
  const report = { generatedAt: '2026-11-15T00:00:00Z', summary: { urls: 97 }, issues: [{ level: 'error', type: 'broken-link', url: 'https://muslimabaya.com/x', message: 'm'.repeat(1000), fix: 'f', extra: 'drop' }, { level: 'nope', type: 'x' }] };
  assert.equal((await handleSeoReport(req('/api/seo-report', report, { 'X-SEO-Audit-Key': 'wrong' }), env)).status, 403);
  assert.equal(db.rows.length, 0);
  const stored = await (await handleSeoReport(req('/api/seo-report', report, { 'X-SEO-Audit-Key': 'k'.repeat(40) }), env)).json();
  assert.equal(stored.ok, true);
  const saved = JSON.parse(db.rows[0].report);
  assert.equal(saved.issues.length, 1);
  assert.equal(saved.issues[0].message.length, 400);
  assert.equal(saved.issues[0].extra, undefined);
  assert.equal(saved.summary.errors, 1);
  assert.equal((await handleSeoReport(req('/api/seo-report', { Token: 'tok-staff', action: 'get' }), env, owner)).status, 403);
  const got = await (await handleSeoReport(req('/api/seo-report', { Token: 'tok-owner', action: 'get' }), env, owner)).json();
  assert.equal(got.build.name, '/seo-report.json');
  assert.equal(got.pages.name, '/seo-pages.json');
  assert.equal(got.live[0].summary.errors, 1);
  assert.equal(got.scheduled, true);
});

test('/api/seo-google: read-only Google calls on the server; "not connected" shows the e-mail to add', async () => {
  const { searchConsole, analytics } = await import(path.join(root, 'functions/api/seo-google.js'));
  const denied = async () => new Response('{}', { status: 403 });
  assert.deepEqual(plain(await searchConsole(denied, 't', '', Date.parse('2026-11-15'))), { connected: false, error: 'NO_ACCESS', detail: '', enableUrl: '' });
  assert.deepEqual(plain(await analytics(denied, 't', '')), { connected: false, error: 'NO_PROPERTY_ID' });
  const seen = [];
  const ok = async (url, init) => {
    seen.push([url, init.headers.Authorization]);
    if (/sitemaps$/.test(url)) return new Response(JSON.stringify({ sitemap: [{ path: 'https://muslimabaya.com/sitemap.xml', errors: '0' }] }), { status: 200 });
    const body = JSON.parse(init.body);
    const rows = body.dimensions.length ? [{ keys: ['বোরকা'], clicks: 3, impressions: 40, ctr: 0.075, position: 8.2 }] : [{ clicks: 10, impressions: 200, ctr: 0.05, position: 12 }];
    return new Response(JSON.stringify({ rows }), { status: 200 });
  };
  const g = await searchConsole(ok, 'tok', 'sc-domain:muslimabaya.com', Date.parse('2026-11-15'));
  assert.equal(g.connected, true);
  assert.equal(g.totals.clicks, 10);
  assert.equal(g.queries[0].key, 'বোরকা');
  assert.equal(g.sitemaps[0].errors, 0);
  assert.ok(seen.every((s) => s[1] === 'Bearer tok' && s[0].startsWith('https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Amuslimabaya.com/')));
  const src = fs.readFileSync(path.join(root, 'functions/api/seo-google.js'), 'utf8');
  assert.match(src, /webmasters\.readonly/);
  assert.match(src, /analytics\.readonly/);
  assert.doesNotMatch(src, /auth\/webmasters'|auth\/analytics'/); // never a write scope
});

test('live audit: robots groups for other bots do not count as blocking Google; head parsing', async () => {
  const { blocksSearch, parseHead } = await import(path.join(root, 'scripts/seo-live-audit.mjs'));
  assert.equal(blocksSearch('User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n'), false);
  assert.equal(blocksSearch('User-agent: *\nDisallow: /\n'), true);
  assert.equal(blocksSearch('User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nAllow: /\n'), true);
  const h = parseHead('<title> A &amp; B </title><meta name="description" content="D"><meta name="robots" content="noindex"><link rel="canonical" href="https://muslimabaya.com/a">');
  assert.deepEqual(plain(h), { title: 'A & B', description: 'D', robots: 'noindex', canonical: 'https://muslimabaya.com/a' });
});

test('SEO Manager is wired into the deploy, the admin menu, robots and the scheduled workflow', () => {
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  const order = read('scripts/build-cloudflare.mjs');
  assert.ok(order.indexOf('build-product-seo.mjs') < order.indexOf('build-seo-settings.mjs'));
  assert.ok(order.indexOf('build-home-prerender.mjs') < order.indexOf('build-seo-settings.mjs'));
  assert.ok(order.indexOf('build-seo-settings.mjs') < order.indexOf('build-seo-audit.mjs'));
  assert.match(read('admin-navigation.json'), /"href": "admin-seo.html"/);
  assert.match(read('admin-seo.html'), /data-admin-guard="1"/);
  assert.match(read('admin-seo.html'), /<meta name="robots" content="noindex, nofollow">/);
  assert.match(read('robots.txt'), /^Disallow: \/admin-$/m);
  const wf = read('.github/workflows/seo-audit.yml');
  assert.match(wf, /schedule:/);
  assert.match(wf, /id-token: write/);
  assert.doesNotMatch(wf, /secrets\./);
  assert.match(read('site-seo.js'), /meta\.inStock === false \? "out of stock" : "in stock"/);
});

test('product redirects (SEO Manager): only a missing /product/ page is redirected, only within the site', async () => {
  const mw = await import(path.join(root, 'functions/_middleware.js'));
  const map = { '/product/old-dup': { to: '/product/ABY-BUTTERFLY-14', code: 301 }, '/product/evil': { to: 'https://evil.example/x', code: 301 } };
  const env = { ASSETS: { fetch: async (r) => new URL(r.url).pathname === '/seo-redirects.json' ? new Response(JSON.stringify(map), { status: 200 }) : new Response('missing', { status: 404 }) } };
  const ctx = (p) => ({ request: new Request('https://muslimabaya.com' + p), env, next: async () => new Response('<html data-product-id="x">', { status: p.indexOf('live-one') >= 0 ? 200 : 404 }) });
  const red = await mw.onRequest(ctx('/product/Old-Dup'));
  assert.equal(red.status, 301);
  assert.equal(red.headers.get('Location'), 'https://muslimabaya.com/product/ABY-BUTTERFLY-14');
  assert.equal((await mw.onRequest(ctx('/product/evil'))).status, 404);
  assert.equal((await mw.onRequest(ctx('/product/unknown'))).status, 404);
  assert.equal((await mw.onRequest(ctx('/product/live-one'))).status, 200);
});

test('a product ticked in extra categories does not break the deploy checks (its page belongs to its main category)', () => {
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  assert.match(read('scripts/check-product-seo.mjs'), /if\(p\._extraCategory\)continue;/);
  assert.match(read('scripts/build-seo-audit.mjs'), /!p\._extraCategory\) products\.push/);
  // The storefront really lists such a product twice (main + extra category), with one id.
  const w = catalog();
  vm.runInContext(read('product-links-data.js'), vm.createContext(Object.assign({}, { window: w })));
  const ctx = { window: {}, console }; vm.createContext(ctx);
  for (const f of ['product-config.js', 'product-utils.js']) vm.runInContext(read(f), ctx);
  const cats = ctx.window.maCatalog.normalizeAll({ abaya: [{ id: 'X1', name: 'X', price: 100, image: 'a.webp', extraCategories: ['embroidery'] }], embroidery: [] }, {});
  assert.equal(cats.abaya[0]._extraCategory, undefined);
  assert.equal(cats.embroidery[0]._extraCategory, true);
  assert.equal(cats.embroidery[0].id, 'X1');
});

test('scheduled audit proves itself with a GitHub OIDC token: only this repo, main, seo-audit.yml, our audience', async () => {
  const { verifyGithubOidc, _resetJwksCache } = await import(path.join(root, 'functions/_lib/github-oidc.js'));
  const { handleSeoReport, OIDC } = await import(path.join(root, 'functions/api/seo-report.js'));
  const { subtle } = globalThis.crypto;
  const pair = await subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const other = await subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const pub = await subtle.exportKey('jwk', pair.publicKey);
  const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
  const now = Date.parse('2026-11-15T00:00:00Z'), sec = now / 1000;
  const good = { iss: 'https://token.actions.githubusercontent.com', aud: OIDC.audience, exp: sec + 300, nbf: sec - 10, repository: OIDC.repository, ref: 'refs/heads/main', job_workflow_ref: OIDC.repository + '/.github/workflows/seo-audit.yml@refs/heads/main' };
  const sign = async (claims, key = pair.privateKey, kid = 'k1') => { const h = b64({ alg: 'RS256', kid }), c = b64(claims); const sig = Buffer.from(await subtle.sign('RSASSA-PKCS1-v1_5', key, Buffer.from(h + '.' + c))).toString('base64url'); return h + '.' + c + '.' + sig; };
  const fetchJwks = async (url) => { assert.equal(url, 'https://token.actions.githubusercontent.com/.well-known/jwks'); return new Response(JSON.stringify({ keys: [Object.assign({ kid: 'k1' }, pub)] })); };
  _resetJwksCache();
  assert.equal((await verifyGithubOidc(await sign(good), OIDC, fetchJwks, now)).repository, OIDC.repository);
  const bad = async (claims, key, msg) => assert.rejects(verifyGithubOidc(await sign(claims, key), OIDC, fetchJwks, now), new RegExp(msg));
  await bad(Object.assign({}, good, { repository: 'someone/fork' }), undefined, 'BAD_REPOSITORY');
  await bad(Object.assign({}, good, { ref: 'refs/heads/feature' }), undefined, 'BAD_REF');
  await bad(Object.assign({}, good, { job_workflow_ref: OIDC.repository + '/.github/workflows/other.yml@refs/heads/main' }), undefined, 'BAD_WORKFLOW');
  await bad(Object.assign({}, good, { aud: 'https://evil.example' }), undefined, 'BAD_AUDIENCE');
  await bad(Object.assign({}, good, { exp: sec - 1 }), undefined, 'EXPIRED');
  await bad(good, other.privateKey, 'BAD_SIGNATURE');
  // End to end through the endpoint: stored with a good token, refused with a forged one.
  const db = fakeDb();
  const env = { STOCK_DB: db };
  const deps = { fetch: fetchJwks, now: () => now };
  const report = { generatedAt: '2026-11-15T00:00:00Z', summary: { urls: 1 }, issues: [] };
  const okRes = await handleSeoReport(req('/api/seo-report', report, { Authorization: 'Bearer ' + await sign(good) }), env, deps);
  assert.equal(okRes.status, 200);
  assert.equal(db.rows.length, 1);
  const forged = await handleSeoReport(req('/api/seo-report', report, { Authorization: 'Bearer ' + await sign(good, other.privateKey) }), env, deps);
  assert.equal(forged.status, 403);
  assert.equal(db.rows.length, 1);
});

test('/api/seo-google: a switched-off Google API is reported as API_DISABLED with its enable link', async () => {
  const { searchConsole, analytics } = await import(path.join(root, 'functions/api/seo-google.js'));
  const off = (api) => async () => new Response(JSON.stringify({ error: { code: 403, status: 'PERMISSION_DENIED', message: api + ' has not been used in project 123 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/' + api + '/overview?project=123 then retry.', details: [{ reason: 'SERVICE_DISABLED' }] } }), { status: 403 });
  const g = plain(await searchConsole(off('searchconsole.googleapis.com'), 't', 'https://muslimabaya.com/', Date.parse('2026-11-15')));
  assert.equal(g.error, 'API_DISABLED');
  assert.equal(g.enableUrl, 'https://console.developers.google.com/apis/api/searchconsole.googleapis.com/overview?project=123');
  const a = plain(await analytics(off('analyticsdata.googleapis.com'), 't', '519625321'));
  assert.equal(a.error, 'API_DISABLED');
  assert.match(a.enableUrl, /analyticsdata\.googleapis\.com/);
  const denied = plain(await analytics(async () => new Response(JSON.stringify({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'User does not have sufficient permissions for this property.' } }), { status: 403 }), 't', '519625321'));
  assert.equal(denied.error, 'NO_ACCESS');
  assert.match(denied.detail, /sufficient permissions/);
});

test('category content: intro + FAQ are kept, cleaned and half-filled questions refused', async () => {
  const { sanitizeSettings } = await lib();
  const r = sanitizeSettings({ pages: { '/abaya': { intro: 'Soft <b>Dubai</b> Cherry', faq: [{ q: 'Size?', a: 'See chart' }, { q: 'Only a question', a: '' }, { q: '', a: '' }] } } });
  assert.equal(r.settings.pages['/abaya'].intro, 'Soft Dubai Cherry');
  assert.deepEqual(r.settings.pages['/abaya'].faq, [{ q: 'Size?', a: 'See chart' }]);
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /needs an answer/);
});

test('category content: written visibly into the category HTML, once, with matching FAQPage data', async () => {
  const { applyCategoryContent } = await build();
  const page = '<html><head><title>x</title></head><body class="shop-page" data-shop-category="abaya"><main class="wrap">\n<div id="list"><!--ma-static-list--><noscript>grid</noscript><!--/ma-static-list--></div>\n</main></body></html>';
  const row = { intro: 'Dubai Cherry <script>x</script>', faq: [{ q: 'ডেলিভারি চার্জ কত?', a: 'ঢাকায় ৳80' }] };
  const once = applyCategoryContent(page, row);
  const twice = applyCategoryContent(once, row);
  assert.equal(twice, once);
  assert.match(once, /<section class="ma-cat-intro" id="maCatIntro" data-cat="abaya"><p>Dubai Cherry &lt;script&gt;x&lt;\/script&gt;<\/p><\/section><!--\/ma-cat-intro-->\n<div id="list">/);
  assert.match(once, /<!--\/ma-static-list--><\/div><!--ma-cat-faq-->[\s\S]*<summary>ডেলিভারি চার্জ কত\?<\/summary><p>ঢাকায় ৳80<\/p>/);
  const ld = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(once)[1]);
  assert.equal(ld['@type'], 'FAQPage');
  assert.equal(ld.mainEntity[0].acceptedAnswer.text, 'ঢাকায় ৳80');
  // removing the content in the SEO Manager removes it from the page
  assert.equal(applyCategoryContent(once, {}), page);
  // pages that are not category pages are never touched
  const help = '<html><head></head><body><main><div id="list"></div></main></body></html>';
  assert.equal(applyCategoryContent(help, row), help);
});

test('category content: {min} and {max} become the prices shown on the page now', async () => {
  const { fillPrices } = await build();
  const row = { title: 'T', description: '৳{min} থেকে ৳{max}', faq: [{ q: 'দাম কত?', a: '৳{min}–৳{max}' }, { q: 'সাইজ?', a: 'Size Chart' }] };
  const out = fillPrices(row, '<b>৳1250</b><b>৳999</b><b>৳2385</b>');
  assert.equal(out.description, '৳999 থেকে ৳2,385');
  assert.equal(out.faq[0].a, '৳999–৳2,385');
  assert.equal(row.description, '৳{min} থেকে ৳{max}', 'the saved setting keeps its placeholders');
  // no prices on the page: nothing with a raw placeholder is ever published
  const none = fillPrices(row, '<p></p>');
  assert.equal(none.description, undefined);
  assert.deepEqual(none.faq, [{ q: 'সাইজ?', a: 'Size Chart' }]);
});

test('category content: the shop shows it only for its own category, under the heading', () => {
  const src = fs.readFileSync(path.join(root, 'category-renderer.js'), 'utf8');
  const start = src.indexOf('var maCatContent = null;');
  const fn = src.slice(start, src.indexOf('function softSwitchShopCategory', start));
  const mk = (id, cat) => ({ id, hidden: false, nextSibling: null, getAttribute: (k) => (k === 'data-cat' ? cat : null) });
  const intro = mk('maCatIntro', 'abaya'), faq = mk('maCatFaq', 'abaya');
  const moved = [];
  const top = { nextSibling: 'grid', parentNode: { insertBefore: (el, ref) => { moved.push([el.id, ref]); top.nextSibling = el; } } };
  const ctx = { document: { getElementById: (id) => ({ maCatIntro: intro, maCatFaq: faq })[id] } };
  vm.runInNewContext(fn + '; this.sync = syncCategoryContent;', ctx);
  const main = { lastChild: null, appendChild: (el) => { moved.push([el.id, 'end']); main.lastChild = el; } };
  const listRoot = { querySelector: (s) => (s === '.shop-top' ? top : s === '.shop-main' ? main : null) };
  ctx.sync('abaya', listRoot);
  assert.deepEqual(moved, [['maCatIntro', 'grid'], ['maCatFaq', 'end']]);
  assert.equal(intro.hidden, false); assert.equal(faq.hidden, false);
  ctx.sync('hijab', listRoot);
  assert.equal(intro.hidden, true); assert.equal(faq.hidden, true);
  ctx.sync('abaya', listRoot);
  assert.equal(intro.hidden, false);
});
