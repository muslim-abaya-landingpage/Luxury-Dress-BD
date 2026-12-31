/**
 * Instant live catalog.
 *
 * Product catalog text is committed to GitHub as before (Cloudflare then builds and deploys it).
 * Product photo bytes are uploaded separately to R2; catalog data stores only the public R2 URL.
 * The admin panel also sends the catalog text here (POST /api/live-publish), where it is kept in D1
 * (binding STOCK_DB, table live_catalog) until the deployment is live. The /api/live-img route remains
 * only as a compatibility fallback for older in-flight publications that stored photos in D1.
 *
 * Safety: anything unexpected (no D1, no saved state, a read error) falls back to the deployed static
 * files, i.e. exactly how the site worked before.
 */

export const CATALOG_FILES = ['category-products.js', 'product-links-data.js', 'product-catalog-sections.js', 'product-config.js'];
export const VALIDATION_FILE = 'catalog-validation.json';
export const LIVE_FILES = CATALOG_FILES.concat(VALIDATION_FILE);
export const ASSET_PATH = /^images\/(?:uploads|gallery|main(?:\/cards)?)\/[a-z0-9_-]+\.(webp|jpg|png)$/;
export const MAX_ASSET_BYTES = 1900000; // D1 row limit is 2 MB; larger photos simply wait for the deploy.
import { CARRIER_FILE, loadStorefrontSizeConfig, sizeConfigScript, fingerprint } from './size-carrier.js';

const STATE_TTL_SECONDS = 10; // edge-state TTL: an owner save reaches every visitor within ~10 s, and most
// storefront requests skip the D1 read (the slow, occasionally 0.6-1 s part of serving these files).
// Storefront copies may sit in the visitor's browser for a few seconds, so moving between pages in one visit
// does not fetch the catalog again. Verbatim reads (admin, order price check) and the validation file never do.
const STOREFRONT_CACHE = 'public, max-age=15, must-revalidate';
// Requests that check the exact committed text (admin panel, order price check) get it verbatim.
const VERBATIM_PARAMS = ['catalog', 'catalog_check', 'live', 'publish'];

export async function ensureTables(db) {
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS live_catalog (k TEXT PRIMARY KEY, v TEXT NOT NULL, saved_at INTEGER NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS live_assets (path TEXT PRIMARY KEY, data BLOB NOT NULL, ctype TEXT NOT NULL, saved_at INTEGER NOT NULL)'),
  ]);
}

function stateCacheKey(origin) {
  return new Request(origin + '/__live-catalog-state');
}

/** The last saved state ({sha, savedAt, files, index, assets}) or null. Cached per edge location for a few seconds. */
export async function loadState(env, origin, deps = {}) {
  if (!env || !env.STOCK_DB) return null;
  const cache = deps.cache !== undefined ? deps.cache : (typeof caches !== 'undefined' ? caches.default : null);
  const key = stateCacheKey(origin);
  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) return JSON.parse(await hit.text());
    } catch (e) {}
  }
  let state = null;
  try {
    const row = await env.STOCK_DB.prepare('SELECT v FROM live_catalog WHERE k = ?').bind('state').first();
    state = row && row.v ? JSON.parse(row.v) : null;
  } catch (e) {
    // Table not created yet, or D1 unavailable: behave like before (static files).
    state = null;
  }
  if (cache) {
    try {
      await cache.put(key, new Response(JSON.stringify(state), { headers: { 'Cache-Control': 'max-age=' + STATE_TTL_SECONDS } }));
    } catch (e) {}
  }
  return state;
}

export async function rememberState(origin, state, deps = {}) {
  const cache = deps.cache !== undefined ? deps.cache : (typeof caches !== 'undefined' ? caches.default : null);
  if (!cache) return;
  try {
    await cache.put(stateCacheKey(origin), new Response(JSON.stringify(state), { headers: { 'Cache-Control': 'max-age=' + STATE_TTL_SECONDS } }));
  } catch (e) {}
}

let deployedMemo = null;
/** What the running deployment was built from (written by scripts/build-cloudflare.mjs). */
export async function loadDeployed(env, origin) {
  if (deployedMemo) return deployedMemo;
  let info = { sha: '', commitTime: 0, history: [], ids: null };
  try {
    const res = await env.ASSETS.fetch(new Request(origin + '/live-build.json'));
    if (res.ok) {
      const data = await res.json();
      info.sha = String(data.sha || '');
      info.commitTime = Number(data.commitTime) || 0;
      info.history = Array.isArray(data.history) ? data.history.map(String) : [];
    }
  } catch (e) {}
  deployedMemo = info;
  return info;
}
export function _resetDeployedMemo() { deployedMemo = null; }

/**
 * True while the saved state is newer than the running deployment: its commit is not part of what was
 * deployed, and no later commit has been deployed since it was saved.
 */
export function isPending(state, deployed) {
  if (!state || !/^[a-f0-9]{40}$/.test(String(state.sha || '')) || !state.files) return false;
  if (!deployed) return true;
  if (deployed.sha === state.sha) return false;
  if ((deployed.history || []).indexOf(state.sha) >= 0) return false;
  if (deployed.commitTime && deployed.commitTime * 1000 > Number(state.savedAt || 0)) return false;
  return true;
}

/** New photos are not on the site until the deploy; point the catalog at their D1 copy meanwhile. */
export function rewriteAssets(text, assets) {
  let out = String(text);
  (assets || []).forEach((p) => {
    out = out.split('/' + p).join('/api/live-img/' + p);
    out = out.split('"' + p).join('"/api/live-img/' + p);
    out = out.split("'" + p).join("'/api/live-img/" + p);
  });
  return out;
}

function wantsVerbatim(url) {
  return VERBATIM_PARAMS.some((k) => url.searchParams.has(k));
}

function typeFor(path) {
  return path.endsWith('.json') ? 'application/json; charset=utf-8' : 'application/javascript; charset=utf-8';
}

function storefrontCache(request) {
  const url = new URL(request.url);
  return !wantsVerbatim(url) && !url.pathname.endsWith('/' + VALIDATION_FILE);
}

async function passThrough(request, env) {
  const res = await env.ASSETS.fetch(request);
  // No long browser cache for catalog files: at most a few seconds, then a cheap 304 re-check.
  const out = new Response(res.body, res);
  out.headers.set('Cache-Control', storefrontCache(request) ? STOREFRONT_CACHE : 'no-cache');
  return out;
}

/** GET for one of LIVE_FILES. */
export async function serveLiveFile(request, env, path, deps = {}) {
  const url = new URL(request.url);
  if (path === CARRIER_FILE && !wantsVerbatim(url)) {
    const sizeConfig = await loadStorefrontSizeConfig(env, url.origin, deps);
    if (sizeConfig) return withSizeConfig(request, env, path, deps, sizeConfig);
  }
  return serveCatalogFile(request, env, path, deps);
}

/** product-config.js with the published size configuration appended (functions/_lib/size-carrier.js). */
async function withSizeConfig(request, env, path, deps, sizeConfig) {
  // Fetch the whole file (no conditional headers): a 304 from the static copy could not carry the config.
  const headers = new Headers(request.headers);
  headers.delete('If-None-Match');
  headers.delete('If-Modified-Since');
  const base = await serveCatalogFile(new Request(request.url, { method: 'GET', headers }), env, path, deps);
  if (base.status !== 200) return base;
  const body = (await base.text()) + sizeConfigScript(sizeConfig);
  const etag = '"sz-' + fingerprint(body) + '"';
  const live = base.headers.get('X-MA-Live') === '1';
  const out = { 'Content-Type': typeFor(path), 'Cache-Control': live ? 'no-store' : STOREFRONT_CACHE, ETag: etag, 'X-MA-Size': String(sizeConfig.version) };
  if (live) out['X-MA-Live'] = '1';
  if (request.headers.get('If-None-Match') === etag) return new Response(null, { status: 304, headers: out });
  return new Response(request.method === 'HEAD' ? null : body, { status: 200, headers: out });
}

async function serveCatalogFile(request, env, path, deps) {
  const url = new URL(request.url);
  try {
    const [state, deployed] = await Promise.all([loadState(env, url.origin, deps), loadDeployed(env, url.origin)]);
    if (isPending(state, deployed)) {
      let body = path === VALIDATION_FILE ? state.validation : state.files[path];
      if (typeof body === 'string' && body) {
        const verbatim = path === VALIDATION_FILE || wantsVerbatim(url);
        if (!verbatim) body = rewriteAssets(body, state.liveAssets || []);
        const etag = '"live-' + state.sha.slice(0, 16) + '-' + (verbatim ? 'v' : 'r') + '"';
        const headers = { 'Content-Type': typeFor(path), 'Cache-Control': 'no-store', ETag: etag, 'X-MA-Live': '1' };
        if (request.headers.get('If-None-Match') === etag) return new Response(null, { status: 304, headers });
        return new Response(request.method === 'HEAD' ? null : body, { status: 200, headers });
      }
    }
  } catch (e) {}
  return passThrough(request, env);
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/**
 * A product added in the admin panel has no page file until the deploy. Meanwhile build its page from the
 * category template, the same way scripts/build-product-seo.mjs does (the product itself is rendered in
 * the browser from the live catalog).
 */
export async function serveProductPage(request, env, id, next) {
  const url = new URL(request.url);
  // Fast path: the built product page already exists (almost every request) -> serve it straight away,
  // without reading the live catalog state. Only a product published after the last build needs the
  // state lookup and the on-the-fly page below. (Same result as before, much lower TTFB.)
  let res;
  try { res = await next(); } catch (e) { return next(); }
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(id)) return res;
    const html = res.ok ? await res.clone().text() : '';
    if (html.indexOf('data-product-id="' + id + '"') >= 0) return res;
    const [state, deployed] = await Promise.all([loadState(env, url.origin), loadDeployed(env, url.origin)]);
    const category = state && state.index && state.index[id];
    if (category && isPending(state, deployed) && /^[a-z0-9_-]+$/i.test(category)) {
      const tplRes = await env.ASSETS.fetch(new Request(url.origin + '/abaya'));
      if (tplRes.ok) {
        const name = state.names && state.names[id] || id;
        const title = name + ' | Muslim Abaya Bangladesh';
        const page = (await tplRes.text())
          // The first screen written into /abaya at deploy (scripts/build-category-prerender.mjs) belongs to that page only.
          .replace(/<!--ma-prerender-->[\s\S]*?<!--\/ma-prerender-->/g, '').replace(' data-prerendered="1"', '')
          .replace(/(<html\b[^>]*?) class="category-ready[^"]*"/, '$1')
          .replace(/data-shop-category="abaya"/g, 'data-shop-category="' + esc(category) + '"')
          .replace(/<html\b([^>]*)>/, (m, attrs) => '<html' + attrs.replace(/\s+data-(seo-managed|product-id)="[^"]*"/g, '') + ' data-seo-managed="full" data-product-id="' + esc(id) + '">')
          .replace(/\s*<section class="seo-category-intro"[\s\S]*?<\/section>/, '')
          .replace(/<title>[\s\S]*?<\/title>/, '<title>' + esc(title) + '</title>')
          .replace(/<link rel="canonical"[^>]*>/, '<link rel="canonical" href="https://muslimabaya.com/product/' + encodeURIComponent(id) + '">')
          .replace(/\b(src|href)="(?!https?:|\/|#|data:)([^"\s]+)"/g, '$1="/$2"');
        if (page.indexOf('data-product-id="' + esc(id) + '"') >= 0) {
          return new Response(page, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-MA-Live': '1' } });
        }
      }
    }
  } catch (e) {}
  return res;
}
