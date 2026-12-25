/**
 * POST /api/shop-landing-admin: shop.muslimabaya.com editor (owner only). Body: JSON {Token, action, ...}.
 *   get                       → {version, content, savedAt, savedBy, versions, products, delivery}
 *   save {version, content}   → the same, after saving (live within about a minute)
 *   open {version}            → {content} of an earlier save (0 = the page's first texts); nothing is changed
 */
import { ownerApi } from '../_lib/landing/owner-api.js';
import { fail } from '../_lib/landing/store.js';
import { findProduct } from '../_lib/landing/catalog.js';
import { cleanContent, contentOf, currentContent, listVersions, orderable, saveContent } from '../_lib/shop/content.js';

const USER_ERRORS = { CONFLICT: 409, VERSION_NOT_FOUND: 404, BAD_ACTION: 400, BAD_IMAGE: 400, NO_IMAGE: 400, TOO_MANY_IMAGES: 400, MISSING_TEXT: 400, BAD_PHONE: 400, BAD_DATE: 400, BAD_PRODUCTS: 400, PRODUCT_NOT_FOUND: 400, TYPE_NOT_FOUND: 400, NOT_SUPPORTED: 400 };

/** Catalog products this page can sell, with the price of each type. */
function choices(catalog) {
  const out = [];
  for (const p of catalog.byId.values()) {
    const types = (p.orderTypes.length ? p.orderTypes.map((t) => t.name) : ['']).map((name) => ({ name, ...orderable(p, name) })).filter((t) => !t.error);
    if (types.length) out.push({ id: p.id, name: p.name, image: p.card, images: p.images, inStock: p.inStock, types: types.map((t) => ({ name: t.name, price: t.price, regularPrice: t.regularPrice, sizes: Object.keys(t.orderSizes) })) });
  }
  return out;
}

async function run(p, ctx) {
  const { db } = ctx;
  if (p.action === 'open') return { content: await contentOf(db, p.version) };
  if (p.action !== 'get' && p.action !== 'save') throw fail('BAD_ACTION');
  const catalog = await ctx.catalog();
  let saved;
  if (p.action === 'save') {
    const content = cleanContent(p.content);
    for (const item of content.products) {
      const { error } = orderable(findProduct(catalog, item.catalogId), item.productType);
      if (error) throw Object.assign(fail(error), { detail: item.name });
    }
    saved = await saveContent(db, content, p.version, ctx);
  } else saved = await currentContent(db);
  return { ...saved, versions: await listVersions(db), products: choices(catalog), former: Object.fromEntries(catalog.former), delivery: catalog.delivery };
}

export const handleShopLandingAdmin = (request, env, deps = {}) => ownerApi(request, env, deps, { run, userErrors: USER_ERRORS });
export const onRequestPost = ({ request, env }) => handleShopLandingAdmin(request, env);
