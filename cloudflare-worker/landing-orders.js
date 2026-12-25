/**
 * Which landing page and which ad an order came from (table landing_orders, migrations/d1/0009). Kept next to the
 * order, never inside it: the fields are taken out of the order before it is stored or sent to the Apps Script.
 * Nothing here may stop an order, so every failure is only logged.
 */
const AD_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'campaign_id', 'adset_id', 'ad_id', 'fbclid'];
const PAGE_RE = /^lp_[0-9a-f]{18}$/;
const SHOP_HOST = 'shop.muslimabaya.com';

const text = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
function cleanAd(source) {
  const ad = {};
  for (const k of AD_KEYS) ad[k] = text(source && typeof source[k] === 'string' ? source[k] : '', k === 'fbclid' ? 400 : 150);
  return ad;
}

/** {pairs without the LandingPage field, landing: {page, ad} or null}. */
export function takeLanding(pairs) {
  const raw = (pairs.find((p) => p[0] === 'LandingPage') || [])[1];
  if (raw === undefined) return { pairs, landing: null };
  const rest = pairs.filter((p) => p[0] !== 'LandingPage');
  try {
    const v = JSON.parse(String(raw).slice(0, 3000));
    if (v && PAGE_RE.test(v.page)) return { pairs: rest, landing: { page: v.page, ad: cleanAd(v.ad) } };
  } catch (e) {}
  return { pairs: rest, landing: null };
}

/** An order from shop.muslimabaya.com; its ad details are in the page address the order carries. Else null. */
export function shopLanding(host, eventSourceUrl) {
  if (String(host || '').toLowerCase() !== SHOP_HOST) return null;
  let ad = {};
  try { ad = Object.fromEntries(new URL(String(eventSourceUrl || '')).searchParams); } catch (e) {}
  return { page: 'shop', ad: cleanAd(ad) };
}

export async function saveLandingOrder(db, eventId, landing, { productId, total, now }) {
  if (!landing) return;
  try {
    await db.prepare('INSERT OR IGNORE INTO landing_orders (event_id, page_id, product_id, created_at, total, ' + AD_KEYS.join(', ') + ') VALUES (?, ?, ?, ?, ?' + ', ?'.repeat(AD_KEYS.length) + ')')
      .bind(eventId, landing.page, text(productId, 120), now, Math.round(Number(String(total).replace(/[^\d.]/g, '')) || 0), ...AD_KEYS.map((k) => landing.ad[k])).run();
  } catch (e) { console.log('landing_order_store_error', String(e).slice(0, 160)); }
}

/** Runs with the Worker's schedule, before old order_inbox rows are removed: refused orders are not counted. */
export async function markRejectedLandingOrders(db) {
  try {
    await db.prepare("UPDATE landing_orders SET rejected = 1 WHERE rejected = 0 AND event_id IN (SELECT event_id FROM order_inbox WHERE status = 'rejected')").run();
  } catch (e) { console.log('landing_order_mark_error', String(e).slice(0, 160)); }
}

/** Product ID of the first cart line. */
export function firstProductId(cartJson) {
  try { return String((JSON.parse(cartJson)[0] || {}).id || ''); } catch (e) { return ''; }
}
