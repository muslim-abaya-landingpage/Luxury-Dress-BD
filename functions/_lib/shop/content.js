/**
 * shop.muslimabaya.com, edited in the admin panel. The owner's texts, photos and product choice are kept in D1
 * (shop_landing_versions); price, stock, sizes and delivery charges are read from the catalog, because the order
 * server refuses an order whose price or product is not the catalog's.
 */
import { findProduct } from '../landing/catalog.js';
import { fail } from '../landing/store.js';
import { DEFAULT_CONTENT } from './defaults.js';

const KEEP_VERSIONS = 50;
export const LIMITS = { images: 15, reviews: 30, features: 20, products: 8 };
const TEXTS = {
  brand: { pageTitle: 120, description: 320 },
  hero: { announcement: 120, imageAlt: 160, badge: 40, caption: 160, offerNote: 160, buttonText: 40 },
  sections: { featuresTitle: 120, productsTitle: 120, orderTitle: 120, contactTitle: 120, contactCaption: 160 },
};
const REQUIRED = ['brand.pageTitle', 'hero.buttonText', 'sections.productsTitle', 'sections.orderTitle'];

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const arr = (v) => (Array.isArray(v) ? v : []);
const line = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const same = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');

/** A photo of the shop page itself (images/…, reviews/…) or an https link. It is also used inside CSS url("…"). */
function photo(v) {
  const u = String(v == null ? '' : v).trim();
  if (u.length > 500 || !(/^(?:images|reviews)\/(?!.*\.\.)[\w./-]+$/.test(u) || /^https:\/\/[^\s"'()<>\\]+$/i.test(u))) throw fail('BAD_IMAGE');
  return u;
}
function photos(v, max) {
  const list = [...new Set(arr(v).map(photo))];
  if (list.length > max) throw fail('TOO_MANY_IMAGES');
  return list;
}

/** The owner's form, checked and cut to size. Throws a coded error for what the page cannot work without. */
export function cleanContent(input) {
  const src = obj(input), out = {};
  for (const part of Object.keys(TEXTS)) {
    out[part] = {};
    for (const key of Object.keys(TEXTS[part])) out[part][key] = line(obj(src[part])[key], TEXTS[part][key]);
  }
  for (const name of REQUIRED) { const [part, key] = name.split('.'); if (!out[part][key]) throw fail('MISSING_TEXT'); }

  const phone = String(obj(src.brand).phone || '').replace(/[\s-]/g, '');
  const whatsapp = String(obj(src.order).whatsappNumber || '').replace(/[\s+-]/g, '').replace(/^0(?=1\d{9}$)/, '880');
  if (!/^01\d{9}$/.test(phone) || !/^8801\d{9}$/.test(whatsapp)) throw fail('BAD_PHONE');
  out.brand.phone = phone;
  out.order = { whatsappNumber: whatsapp };

  out.hero.images = photos(obj(src.hero).images, LIMITS.images);
  if (!out.hero.images.length) throw fail('NO_IMAGE');
  const ends = String(obj(src.hero).offerEndsAt || '').trim();
  if (ends && !Number.isFinite(Date.parse(ends))) throw fail('BAD_DATE');
  out.hero.offerEndsAt = ends ? new Date(ends).toISOString() : '';
  out.sections.features = arr(obj(src.sections).features).map((f) => line(f, 200)).filter(Boolean).slice(0, LIMITS.features);
  out.reviews = photos(src.reviews, LIMITS.reviews);

  const products = arr(src.products);
  if (!products.length || products.length > LIMITS.products) throw fail('BAD_PRODUCTS');
  const ids = new Set();
  out.products = products.map((raw) => {
    const p = obj(raw), id = String(p.id || '');
    const item = {
      id, name: line(p.name, 120), details: line(p.details, 160), image: photo(p.image),
      catalogId: line(p.catalogId, 80), productType: line(p.productType, 80), color: line(p.color, 60), askSize: p.askSize !== false,
    };
    if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(id) || ids.has(id) || !item.name || !item.catalogId) throw fail('BAD_PRODUCTS');
    ids.add(id);
    return item;
  });
  return out;
}

/**
 * How the order server wants this product ordered: {price, regularPrice, inStock, productType, orderSizes} with orderSizes =
 * {size shown on the page: size text for the order}, or {error} when the page cannot sell it.
 */
export function orderable(product, type) {
  if (!product || !product.published) return { error: 'PRODUCT_NOT_FOUND' };
  let price = product.price, productType = '';
  if (product.orderTypes.length) {
    const hit = product.orderTypes.find((t) => same(t.name) === same(type));
    if (!hit) return { error: 'TYPE_NOT_FOUND' };
    price = hit.price; productType = hit.name;
  }
  const { orderSizes } = product, plan = (product.typePlans || {})[productType];
  if (plan) {
    if (plan.error) return { error: plan.error };
    return { price: plan.price, regularPrice: plan.regularPrice, inStock: product.inStock && plan.inStock, productType, orderSizes: plan.sizes };
  }
  if (!(price > 0) || !Object.keys(orderSizes).length) return { error: 'NOT_SUPPORTED' };
  return { price, regularPrice: price === product.price && product.regularPrice > price ? product.regularPrice : 0, inStock: product.inStock, productType, orderSizes };
}

/** The content with the catalog's prices, sizes and delivery charges, in the shape landing-shop/config.js uses. */
export function resolveContent(content, catalog) {
  const products = [];
  for (const p of content.products) {
    const product = findProduct(catalog, p.catalogId), o = orderable(product, p.productType);
    if (o.error) continue; // the order server would refuse it, so the page does not offer it
    const sizes = Object.keys(o.orderSizes).sort((a, b) => (parseFloat(a) || 0) - (parseFloat(b) || 0));
    products.push({
      id: p.id, name: p.name, details: p.details, image: p.image, price: o.price, ...(o.regularPrice ? { regularPrice: o.regularPrice } : {}),
      sizes: p.askSize ? sizes : [], inStock: o.inStock, maxQty: 5,
      catalogId: product.id, productType: o.productType, color: p.color,
      // No size to choose (hijab and niqab): the order server still needs one, so the first is sent.
      orderSizes: p.askSize ? o.orderSizes : { '': o.orderSizes[sizes[0]] },
    });
  }
  const d = catalog.delivery;
  return {
    brand: content.brand, hero: content.hero, sections: content.sections, products,
    deliveryAreas: [
      { id: 'outside', label: 'ঢাকা সিটির বাইরে', charge: d.outside, district: 'ঢাকা সিটির বাইরে' },
      { id: 'inside', label: 'ঢাকা সিটির ভিতরে', charge: d.dhaka, district: 'ঢাকা' },
    ],
    reviews: content.reviews.map((image) => ({ image, thumb: image.replace(/^reviews\/(review-\d+\.webp)$/, 'reviews/card/$1'), alt: 'গ্রাহকের রিভিউ' })),
    order: { ...content.order, freeDeliveryQty: d.freeQty },
  };
}

/** The live content: {version, content, savedAt, savedBy}. Version 0 = nothing saved yet, the page's own texts. */
export async function currentContent(db) {
  const row = await db.prepare('SELECT version, content_json, created_at, created_by FROM shop_landing_versions ORDER BY version DESC LIMIT 1').first();
  if (!row) return { version: 0, content: DEFAULT_CONTENT, savedAt: null, savedBy: '' };
  return { version: row.version, content: JSON.parse(row.content_json), savedAt: row.created_at, savedBy: row.created_by };
}

/** Saves as the next version; refused when someone else saved after baseVersion was opened. */
export async function saveContent(db, content, baseVersion, { now, actor }) {
  const base = Number(baseVersion);
  if (!Number.isInteger(base) || base < 0) throw fail('CONFLICT');
  const [done] = await db.batch([
    db.prepare('INSERT INTO shop_landing_versions (version, content_json, created_at, created_by) SELECT ?, ?, ?, ? WHERE (SELECT COALESCE(MAX(version), 0) FROM shop_landing_versions) = ?')
      .bind(base + 1, JSON.stringify(content), now, actor, base),
    db.prepare('DELETE FROM shop_landing_versions WHERE version <= (SELECT MAX(version) FROM shop_landing_versions) - ?').bind(KEEP_VERSIONS),
  ]);
  if (!done.meta.changes) throw fail('CONFLICT');
  return currentContent(db);
}

export async function listVersions(db) {
  const { results } = await db.prepare('SELECT version, created_at, created_by FROM shop_landing_versions ORDER BY version DESC LIMIT ?').bind(KEEP_VERSIONS).all();
  return results.map((r) => ({ version: r.version, savedAt: r.created_at, savedBy: r.created_by }));
}

/** An earlier save; version 0 is the page's own first texts. */
export async function contentOf(db, version) {
  if (Number(version) === 0) return DEFAULT_CONTENT;
  const row = await db.prepare('SELECT content_json FROM shop_landing_versions WHERE version = ?').bind(Number(version) || -1).first();
  if (!row) throw fail('VERSION_NOT_FOUND');
  return JSON.parse(row.content_json);
}
