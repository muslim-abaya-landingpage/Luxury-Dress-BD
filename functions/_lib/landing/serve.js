/** GET /lp/<slug>: a published landing page, rendered from the catalog as it is at this moment. */
import { loadCatalog, findProduct } from './catalog.js';
import { loadDeployed } from '../live-catalog.js';
import { findBySlug } from './store.js';
import { renderLanding, renderUnavailable } from './page.js';

const HEADERS = { 'Content-Type': 'text/html; charset=utf-8', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' };

function reply(request, html, status, extra) {
  return new Response(request.method === 'HEAD' ? null : html, { status, headers: Object.assign({}, HEADERS, extra) });
}
const missing = (request, status = 404) => reply(request, renderUnavailable(), status, { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
const moved = (url, slug) => new Response(null, { status: 301, headers: { Location: url.origin + '/lp/' + slug + url.search, 'Cache-Control': 'public, max-age=300' } });

export async function serveLanding(request, env, deps = {}) {
  const url = new URL(request.url);
  const asked = url.pathname.replace(/^\/lp\/?/, '').replace(/\/+$/, '');
  const slug = asked.toLowerCase();
  if (!env.ORDERS_DB || !/^[a-z0-9-]{2,80}$/.test(slug)) return missing(request);
  let found;
  try { found = await findBySlug(env.ORDERS_DB, slug); } catch (e) {
    return missing(request, /no such table/i.test(String(e && e.message)) ? 404 : 503);
  }
  if (!found) return missing(request);
  if (found.redirect) return moved(url, found.redirect);
  if (url.pathname !== '/lp/' + slug) return moved(url, slug);
  try {
    const catalog = await loadCatalog(env, url.origin, deps);
    const product = findProduct(catalog, found.page.productId);
    if (!product || !product.published) return missing(request);
    // Scripts are cached for a year, so their address changes with every deploy.
    const version = String((await loadDeployed(env, url.origin)).sha || '1').slice(0, 12);
    return reply(request, renderLanding({ page: found.page, product, catalog, params: url.searchParams, version }), 200, { 'Cache-Control': 'no-cache' });
  } catch (e) {
    return missing(request, 503);
  }
}
