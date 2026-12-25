/**
 * GET /api/shop-landing (public): what shop.muslimabaya.com shows and charges now, read by landing-shop/_worker.js.
 * Everything in it is already visible on that page. A failure answers 503 and that page keeps its last copy.
 */
import { loadCatalog } from '../_lib/landing/catalog.js';
import { json } from '../_lib/landing/owner-api.js';
import { currentContent, resolveContent } from '../_lib/shop/content.js';

export async function handleShopLanding(request, env, deps = {}) {
  try {
    const [saved, catalog] = await Promise.all([currentContent(env.ORDERS_DB), loadCatalog(env, new URL(request.url).origin, deps)]);
    const live = resolveContent(saved.content, catalog);
    if (!live.products.length) return json({ ok: false, error: 'NO_PRODUCT' }, 503);
    return json({ ok: true, version: saved.version, live });
  } catch (e) {
    console.log('shop_landing_error', String(e && e.message).slice(0, 160));
    return json({ ok: false, error: 'UNAVAILABLE' }, 503);
  }
}

export const onRequestGet = ({ request, env }) => handleShopLanding(request, env);
