/**
 * Products for landing pages, read from the same catalog the shop uses: the newest admin save when it is not
 * deployed yet (D1 live state), otherwise the deployed files. Nothing is stored for the landing page itself.
 */
import { loadState, loadDeployed, isPending, rewriteAssets } from '../live-catalog.js';
import { withRules } from './product-rules.js';
import { readAssignment } from './js-literal.js';

const FILES = { products: 'category-products.js', links: 'product-links-data.js', sections: 'product-catalog-sections.js', config: 'product-config.js' };
const FRESH_MS = 20000; // sale dates and publish dates depend on the clock, so the prepared list is rebuilt often
const EDGE_SECONDS = 60;
let memo = null;
export function _resetCatalogMemo() { memo = null; }

async function assetText(env, origin, path) {
  const res = await env.ASSETS.fetch(new Request(origin + '/' + path));
  if (!res.ok) throw new Error('CATALOG_UNAVAILABLE ' + path);
  return res.text();
}

/** {byId, former, settings, delivery} for the catalog as it is now. Unpublished products are included, marked. */
export async function loadCatalog(env, origin, deps = {}) {
  const now = deps.now ? deps.now() : Date.now();
  const [state, deployed] = await Promise.all([loadState(env, origin, deps), loadDeployed(env, origin)]);
  const live = isPending(state, deployed);
  const key = live ? 'live-' + state.sha : 'deploy-' + deployed.sha;
  if (memo && memo.key === key && now - memo.at < FRESH_MS && now >= memo.at) return memo.catalog;

  // Reading the catalog text is the slow part, so the prepared list is shared at the edge for a minute.
  const cache = deps.cache !== undefined ? deps.cache : (typeof caches !== 'undefined' ? caches.default : null);
  const cacheKey = new Request(origin + '/__landing-catalog/' + (key === 'deploy-' ? 'none' : key));
  if (cache && key !== 'deploy-') {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const catalog = unpack(await hit.json());
        memo = { key, at: now, parsed: null, catalog };
        return catalog;
      }
    } catch (e) {}
  }

  let parsed = memo && memo.key === key ? memo.parsed : null;
  if (!parsed) {
    const read = async (path) => {
      const saved = live && state.files[path];
      return typeof saved === 'string' && saved ? rewriteAssets(saved, state.liveAssets || []) : assetText(env, origin, path);
    };
    const [products, links, sections, config] = await Promise.all([read(FILES.products), read(FILES.links), read(FILES.sections), read(FILES.config)]);
    parsed = {
      products: readAssignment(products, 'CATEGORY_PRODUCTS'),
      links: readAssignment(links, 'PRODUCT_LINKS_DATA'),
      sections: readAssignment(sections, 'CATALOG_SECTIONS'),
      config: readAssignment(config, 'SITE_LINKS'),
    };
  }
  const catalog = buildCatalog(parsed);
  memo = { key, at: now, parsed, catalog };
  if (cache && key !== 'deploy-') {
    try { await cache.put(cacheKey, new Response(JSON.stringify(pack(catalog)), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=' + EDGE_SECONDS } })); } catch (e) {}
  }
  return catalog;
}
const pack = (c) => Object.assign({}, c, { byId: [...c.byId], former: [...c.former] });
const unpack = (c) => Object.assign({}, c, { byId: new Map(c.byId), former: new Map(c.former) });

export function buildCatalog({ products, links, sections, config }) {
  return withRules(config, sections, (rules, win) => {
    const all = rules.normalizeAll(products, links, { includeUnpublished: true });
    const byId = new Map(), former = new Map();
    Object.keys(all).forEach((category) => all[category].forEach((p) => {
      if (p.isImageView || byId.has(String(p.id))) return;
      byId.set(String(p.id), viewOf(p, rules, win));
      (p.formerIds || []).forEach((old) => former.set(String(old), String(p.id)));
    }));
    return { byId, former, delivery: win.maDelivery.settings(), whatsapp: String((config.order && config.order.whatsapp) || '') };
  });
}

/** The product a landing page points to, also after its ID was changed in Product Manager; null when it is gone. */
export function findProduct(catalog, id) {
  id = String(id || '');
  return catalog.byId.get(id) || catalog.byId.get(catalog.former.get(id)) || null;
}

const list = (v) => (Array.isArray(v) ? v.map((x) => String(x == null ? '' : x).trim()).filter(Boolean) : []);
const rootUrl = (u) => (!u || /^(?:https?:)?\//i.test(u) ? u : '/' + String(u).replace(/^\.\//, ''));

/**
 * {size as shown: size text of the order}, by the same rules as catalog-validation-core.js, for the products whose
 * order line needs one size only. Empty for the others (two-piece sets, own measurements, variations by colour or by
 * a global attribute).
 */
function orderSizes(p, win) {
  const out = {};
  if ((p.variations || []).some((v) => v && (v.color || (v.globalAttributes && v.globalAttributes.length))) || (p.globalAttributes || []).some((a) => a && a.variation === true)) return out;
  if ((p.measures && p.measures.length) || win.isTwoPieceProduct(p, p.category)) return out;
  if (!win.isAbayaProduct(p, p.category)) { list(p.sizes).forEach((s) => { out[s] = s; }); return out; }
  const cfg = win.getAbayaSizeConfig(p) || {}, bodies = list(cfg.bodySizes), named = (String(cfg.bodySizeLabel || '').match(/\d+/) || [''])[0];
  const body = !bodies.length || bodies.includes(named) ? named : bodies[bodies.length - 1];
  if (body) list(p.lengthSizes || p.sizes || cfg.lengthSizes).filter((l) => /^\d+$/.test(l)).forEach((l) => { out[l] = 'Body ' + body + ' · Length ' + l; });
  return out;
}

/**
 * Product Manager variations (type and size) applied to one type of the product: {price, regularPrice, inStock, sizes}.
 * The match is the order server's own (opsVariation_ = maCatalog.variationFor), so the price shown is the price accepted.
 * null = nothing to change; {error} = sizes with different prices, which a page with one price cannot show.
 */
function typePlan(p, win, type, price, sizes) {
  if (!p.variations || !p.variations.length || !Object.keys(sizes).length) return null;
  const rows = Object.keys(sizes).map((shown) => {
    const v = win.maCatalog.variationFor(p, { productType: type, color: p.color || '', size: sizes[shown] }) || {};
    const now = v.price > 0 ? v.price : price;
    return { shown, price: now, regular: v.regularPrice > now ? v.regularPrice : 0, off: v.enabled === false, out: v.stockStatus === 'outofstock' };
  }).filter((r) => !r.off);
  const open = rows.filter((r) => !r.out), use = open.length ? open : rows;
  if (!use.length || use.some((r) => r.price !== use[0].price)) return { error: 'NOT_SUPPORTED' };
  return {
    price: use[0].price, regularPrice: use.every((r) => r.regular === use[0].regular) ? use[0].regular : 0,
    inStock: open.length > 0, sizes: Object.fromEntries(use.map((r) => [r.shown, sizes[r.shown]])),
  };
}

/**
 * What a customer has to pick for one piece, for the order form of a landing page: [{label, options: [[shown,
 * text in the order], …]}]. The texts joined with " · " are the size text the product page sends for the same
 * choices. null = this product is ordered on its own page (own measurements, or variations with their own price).
 */
function orderChoices(p, win) {
  if (p.measures && p.measures.length) return null;
  // Variations are fine as long as they change nothing about price or availability.
  const same = (v) => v && v.enabled !== false && v.stockStatus !== 'outofstock' && !v.type && !(v.globalAttributes && Object.keys(v.globalAttributes).length) &&
    (!(v.price > 0) || Number(v.price) === Number(p.price)) && v.saleFrom == null && v.saleTo == null;
  if ((p.globalAttributes || []).some((a) => a && a.variation === true) || !(p.variations || []).every(same)) return null;
  const groups = [];
  const add = (label, values, word) => { values = list(values); if (values.length) groups.push({ label, options: values.map((v) => [v, word ? word + ' ' + v : v]) }); };
  if (win.isAbayaProduct(p, p.category)) {
    const cfg = win.getAbayaSizeConfig(p) || {}, bodies = list(cfg.bodySizes);
    add('বডি', bodies.length ? bodies : (String(cfg.bodySizeLabel || '').match(/\d+/) || []).slice(0, 1), 'Body');
    add('লম্বা', list(p.lengthSizes || p.sizes || cfg.lengthSizes).filter((l) => /^\d+$/.test(l)), 'Length');
    return groups.length === 2 ? groups : null;
  }
  if (win.isTwoPieceProduct(p, p.category)) {
    const cfg = win.getTwoPieceSizeConfig(p) || {};
    const bodies = list(cfg.bodySizes).length ? list(cfg.bodySizes) : list(p.sizes).length ? list(p.sizes) : list([cfg.bodySizeLabel]);
    const bodyOf = (s) => (/^\d+$/.test(s) ? s : (/Body\s+(\d+)/i.exec(s) || ['', cfg.bodySizeLabel])[1]);
    if (!bodies.length || !bodies.every(bodyOf)) return null;
    groups.push({ label: 'বডি', options: bodies.map((s) => [s.replace(/^Body\s+/i, ''), 'Body ' + bodyOf(s)]) });
    add('লম্বা', cfg.dressLengths || [cfg.lengthSizeLabel], 'Length');
    add('হাতা', cfg.sleeveSizes, 'Sleeve');
    add('পালাজ্জো / প্যান্ট', cfg.palazzoLengths, 'Palazzo');
    return groups;
  }
  add('সাইজ', p.sizes);
  return groups.length ? groups : null;
}

function viewOf(p, rules, win) {
  const images = [];
  [p.image].concat(p.images || [], (p.colorVariants || []).map((c) => c.image)).forEach((u) => {
    u = rootUrl(u);
    if (u && images.indexOf(u) < 0) images.push(u);
  });
  const seo = rules.productSeo(p);
  const byType = p.priceByType || {};
  const types = list(p.types).map((name) => ({ name, price: parseInt(byType[name], 10) || p.price }));
  const prices = types.map((t) => t.price)
    .concat((p.variations || []).filter((v) => v.enabled !== false && v.price > 0).map((v) => v.price));
  if (!prices.length) prices.push(p.price);
  const sale = rules.getSaleInfo(p);
  const orderTypes = p.priceByType ? (types.length ? types : Object.keys(byType).map((name) => ({ name, price: parseInt(byType[name], 10) || 0 }))) : []; // with these an order must name its type
  const oneSize = orderSizes(p, win), typePlans = {};
  (orderTypes.length ? orderTypes : [{ name: '', price: p.price }]).forEach((t) => { const plan = typePlan(p, win, t.name, t.price, oneSize); if (plan) typePlans[t.name] = plan; });
  return {
    id: String(p.id), name: String(p.name || ''), category: p.category, categoryLabel: p.categoryLabel || '',
    price: p.price, minPrice: Math.min(...prices), maxPrice: Math.max(...prices), regularPrice: sale ? sale.regular : null, salePercent: sale ? sale.percent : 0,
    types: types.length > 1 ? types : [], orderTypes, typePlans,
    images, card: rootUrl(p.imageCard || p.image || ''),
    colors: p.colorVariants && p.colorVariants.length
      ? p.colorVariants.map((c) => ({ label: String(c.colorLabel || c.color || ''), value: String(c.color || c.colorLabel || ''), image: rootUrl(c.image) })).filter((c) => c.label)
      : p.colorLabel ? [{ label: String(p.colorLabel), value: String(p.color || p.colorLabel), image: '' }] : [],
    sizes: sizeRows(p), orderSizes: oneSize, orderChoices: orderChoices(p, win), fabric: String(p.fabric || ''), brand: String(p.brand || 'Muslim Abaya'),
    summary: htmlToLines(p.shortDescription).join('\n'),
    description: htmlToLines(p.descriptionHtml || p.detailNote).join('\n'),
    seoTitle: seo.title, seoDescription: seo.description,
    published: rules.isPublishedProduct(p) && p.visibility !== 'password', inStock: rules.isInStock(p),
  };
}

function sizeRows(p) {
  const rows = [];
  const add = (label, values) => { values = list(values); if (values.length) rows.push({ label, values }); };
  if (p.bodySizes || p.dressLengths || p.palazzoLengths) {
    add('বডি', p.bodySizes);
    add('লম্বা', p.dressLengths || (p.category === 'abaya' ? p.sizes : null));
    add('পালাজ্জো / প্যান্ট', p.palazzoLengths);
  } else add(p.category === 'abaya' ? 'লম্বা' : 'সাইজ', p.sizes);
  (p.sizeSpecs || []).forEach((s) => add(s.label, [s.value]));
  (p.measures || []).forEach((m) => add(m.name, m.values));
  return rows;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** Text outside the tags, in one pass (nothing can re-form a tag); script and style bodies are skipped. */
function dropTags(html) {
  const [first, ...rest] = String(html || '').split('<');
  let out = first, skipUntil = '';
  for (const part of rest) {
    const end = part.indexOf('>');
    const name = (/^\/?[a-z][a-z0-9]*/i.exec(part) || [''])[0].toLowerCase();
    if (skipUntil) {
      if (name !== skipUntil || end < 0) continue;
      skipUntil = '';
      out += ' ' + part.slice(end + 1);
    } else if (end < 0) out += (/^[\s\d]/.test(part) ? '<' : ' ') + part;
    else {
      if (name === 'script' || name === 'style') { skipUntil = '/' + name; continue; }
      out += (name === 'li' ? '\n• ' : /^(?:br|hr|\/p|\/li|\/div|\/h\d)$/.test(name) ? '\n' : '') + part.slice(end + 1);
    }
  }
  return out;
}
/** Description HTML (or plain text) → plain lines. The page escapes them, so no catalog markup reaches it. */
export function htmlToLines(html) {
  return dropTags(html)
    .replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);/gi, (m, e) => {
      if (e[0] !== '#') return ENTITIES[e.toLowerCase()] || m;
      const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 31 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
    })
    .split('\n').map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => s && s !== '•');
}
