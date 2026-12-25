/**
 * POST /api/landing-admin: Landing Page Manager (owner only). Body: JSON {Token, action, ...}.
 *   list                                     → {pages, products, templates}
 *   get {id}                                 → {page, product}
 *   create {productId, name?, slug?, template?, overrides?}  → {page}
 *   update {id, version, name?, slug?, template?, productId?, overrides?} → {page}
 *   duplicate {id}                           → {page} (a new draft)
 *   publish | unpublish | archive | restore {id} → {page}
 *   delete {id}                              → {}
 *   preview {id?, productId, slug?, overrides?}  → {html} (unsaved edits; nothing is stored)
 * The login is checked against the admin sheet like the other owner APIs (functions/_lib/admin-verify.js).
 */
import { verifyAdminSession } from '../_lib/admin-verify.js';
import { loadCatalog, findProduct } from '../_lib/landing/catalog.js';
import { renderLanding } from '../_lib/landing/page.js';
import * as store from '../_lib/landing/store.js';

const MAX_BODY = 64 * 1024;
const USER_ERRORS = { CONFLICT: 409, SLUG_TAKEN: 409, PAGE_NOT_FOUND: 404, PRODUCT_NOT_FOUND: 400, PRODUCT_NOT_PUBLISHED: 400, BAD_ACTION: 400, BAD_SLUG: 400, BAD_NAME: 400, BAD_IMAGE: 400, BAD_TEMPLATE: 400, BAD_STATUS: 400, TOO_MANY_IMAGES: 400 };

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

const brief = (p) => p && { id: p.id, name: p.name, category: p.categoryLabel || p.category, price: p.price, minPrice: p.minPrice, maxPrice: p.maxPrice, regularPrice: p.regularPrice, image: p.card, images: p.images, published: p.published, inStock: p.inStock };

function productFor(catalog, id) {
  const p = findProduct(catalog, id);
  if (!p) throw store.fail('PRODUCT_NOT_FOUND');
  return p;
}

async function run(p, ctx) {
  const { db, catalog } = ctx;
  switch (p.action) {
    case 'list': {
      const c = await catalog();
      return { pages: await store.listPages(db), products: [...c.byId.values()].map(brief), templates: store.TEMPLATES, former: Object.fromEntries(c.former) };
    }
    case 'get': {
      const page = await store.getPage(db, p.id);
      return { page, product: brief(findProduct(await catalog(), page.productId)) };
    }
    case 'create': {
      const product = productFor(await catalog(), p.productId);
      return { page: await store.createPage(db, { productId: product.id, name: p.name || product.name, slug: p.slug, slugBase: store.slugify(product.name) || product.id, template: p.template, overrides: p.overrides }, ctx) };
    }
    case 'update': {
      const input = { version: p.version, name: p.name, slug: p.slug, template: p.template, overrides: p.overrides };
      if (p.productId !== undefined) input.productId = productFor(await catalog(), p.productId).id;
      return { page: await store.updatePage(db, p.id, input, ctx) };
    }
    case 'duplicate': {
      const from = await store.getPage(db, p.id);
      return { page: await store.createPage(db, { productId: from.productId, name: (from.name.slice(0, store.LIMITS.name - 7) + ' (কপি)'), slugBase: from.slug, template: from.template, overrides: from.overrides }, ctx) };
    }
    case 'publish': {
      const page = await store.getPage(db, p.id);
      if (!productFor(await catalog(), page.productId).published) throw store.fail('PRODUCT_NOT_PUBLISHED');
      return { page: await store.setStatus(db, p.id, 'published', ctx) };
    }
    case 'unpublish':
    case 'restore':
      return { page: await store.setStatus(db, p.id, 'draft', ctx) };
    case 'archive':
      return { page: await store.setStatus(db, p.id, 'archived', ctx) };
    case 'delete':
      await store.setStatus(db, p.id, 'deleted', ctx);
      return {};
    case 'preview': {
      const c = await catalog();
      const product = productFor(c, p.productId);
      const page = { slug: store.slugify(p.slug || product.name) || 'preview', overrides: store.cleanOverrides(p.overrides) };
      return { html: renderLanding({ page, product, catalog: c, preview: true }) };
    }
    default:
      throw store.fail('BAD_ACTION');
  }
}

export async function handleLandingAdmin(request, env, deps = {}) {
  if (request.method !== 'POST') return json({ ok: false, error: 'METHOD' }, 405);
  const here = new URL(request.url).origin;
  const origin = request.headers.get('Origin');
  if (origin && origin !== here) return json({ ok: false, error: 'ORIGIN' }, 403);
  if (!env || !env.ORDERS_DB) return json({ ok: false, error: 'NOT_CONFIGURED' }, 503);
  let payload;
  try {
    const body = await request.text();
    if (body.length > MAX_BODY) return json({ ok: false, error: 'TOO_LARGE' }, 413);
    payload = JSON.parse(body);
  } catch (e) { return json({ ok: false, error: 'BAD_REQUEST' }, 400); }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return json({ ok: false, error: 'BAD_REQUEST' }, 400);
  const token = String(payload.Token || '').trim();
  if (!token) return json({ ok: false, error: 'NOT_LOGGED_IN' }, 401);

  const who = await verifyAdminSession(token, env, deps.fetch);
  if (!who || !who.ok) return who && who.error === 'AUTH_UNAVAILABLE' ? json({ ok: false, error: 'AUTH_UNAVAILABLE' }, 503) : json({ ok: false, error: 'NOT_LOGGED_IN' }, 401);
  if (!who.isOwner) return json({ ok: false, error: 'OWNER_ONLY' }, 403);

  try {
    const out = await run(payload, {
      db: env.ORDERS_DB, now: deps.now ? deps.now() : Date.now(),
      actor: String(who.email || who.phone || 'owner').slice(0, store.LIMITS.actor),
      catalog: () => loadCatalog(env, here, deps),
    });
    return json(Object.assign({ ok: true }, out));
  } catch (e) {
    const code = String((e && e.code) || '');
    if (USER_ERRORS[code]) return json({ ok: false, error: code }, USER_ERRORS[code]);
    const message = String((e && e.message) || '');
    if (/no such table/i.test(message)) return json({ ok: false, error: 'NOT_MIGRATED' }, 503);
    if (/^(CATALOG_UNAVAILABLE|NOT_FOUND|BAD_LITERAL)/.test(message)) return json({ ok: false, error: 'CATALOG_UNAVAILABLE' }, 503);
    return json({ ok: false, error: 'SAVE_FAILED' }, 503);
  }
}

export const onRequestPost = ({ request, env }) => handleLandingAdmin(request, env);
