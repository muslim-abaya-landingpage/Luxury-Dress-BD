/**
 * POST /api/landing-admin: Landing Page Manager (owner only). Body: JSON {Token, action, ...}.
 *   list                                     → {pages, products, templates}
 *   results {days: 0 (all) | 1 | 7 | 30 | 90} → {results, names} (visitors and orders; results null = tables missing)
 *   get {id}                                 → {page, product}
 *   create {productId, name?, slug?, template?, overrides?}  → {page}
 *   update {id, version, name?, slug?, template?, productId?, overrides?} → {page}
 *   duplicate {id}                           → {page} (a new draft)
 *   publish | unpublish | archive | restore {id} → {page}
 *   delete {id}                              → {}
 *   preview {productId, slug?, template?, overrides?}  → {html} (unsaved edits; nothing is stored)
 * The login is checked against the admin sheet like the other owner APIs (functions/_lib/admin-verify.js).
 */
import { ownerApi } from '../_lib/landing/owner-api.js';
import { findProduct } from '../_lib/landing/catalog.js';
import { renderLanding } from '../_lib/landing/page.js';
import { results } from '../_lib/landing/results.js';
import * as store from '../_lib/landing/store.js';

const USER_ERRORS = { CONFLICT: 409, SLUG_TAKEN: 409, PAGE_NOT_FOUND: 404, PRODUCT_NOT_FOUND: 400, PRODUCT_NOT_PUBLISHED: 400, BAD_ACTION: 400, BAD_SLUG: 400, BAD_NAME: 400, BAD_IMAGE: 400, BAD_TEMPLATE: 400, BAD_STATUS: 400, TOO_MANY_IMAGES: 400 };

const brief = (p) => p && { id: p.id, name: p.name, category: p.categoryLabel || p.category, kind: p.category, price: p.price, minPrice: p.minPrice, maxPrice: p.maxPrice, regularPrice: p.regularPrice, image: p.card, images: p.images, published: p.published, inStock: p.inStock };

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
      return { pages: await store.listPages(db), products: [...c.byId.values()].map(brief), templates: store.TEMPLATES, former: Object.fromEntries(c.former), results: await results(db, 0, ctx.now) };
    }
    case 'results':
      return { results: await results(db, p.days, ctx.now), names: await store.pageNames(db) };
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
      const page = { id: 'preview', template: store.cleanTemplate(p.template || store.TEMPLATES[0].id), slug: store.slugify(p.slug || product.name) || 'preview', overrides: store.cleanOverrides(p.overrides) };
      return { html: renderLanding({ page, product, catalog: c, preview: true }) };
    }
    default:
      throw store.fail('BAD_ACTION');
  }
}

export const handleLandingAdmin = (request, env, deps = {}) => ownerApi(request, env, deps, { run, userErrors: USER_ERRORS });

export const onRequestPost = ({ request, env }) => handleLandingAdmin(request, env);
