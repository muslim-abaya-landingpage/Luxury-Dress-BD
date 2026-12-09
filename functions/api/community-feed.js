/**
 * GET /api/community-feed — latest approved customer reviews (with or without photos) for /community.
 * Read from Apps Script (GetCommunityFeed) and kept in Cloudflare's cache for 10 minutes.
 * Reply: {ok, posts:[{productId, productName, name, rating, comment, photos, verifiedPurchase, date}]}.
 */
const APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbxZv7KU0JMY90576HoRF8wtHmEgW2ggkTxAoQKjO6on1cactlDgJDhoRLndCh3kK_hz/exec';
const TTL = 600;
const PHOTO_RE = /^https:\/\/images\.muslimabaya\.com\/reviews\/\d{4}\/[a-f0-9-]{36}\.webp$/;

function clean(post) {
  if (!post || typeof post !== 'object') return null;
  const photos = (Array.isArray(post.photos) ? post.photos : []).filter((u) => PHOTO_RE.test(String(u || ''))).slice(0, 3);
  const comment = String(post.comment || '').slice(0, 600);
  if (!comment && !photos.length) return null;
  return {
    productId: String(post.productId || '').slice(0, 120),
    productName: String(post.productName || '').slice(0, 160),
    name: String(post.name || '').slice(0, 60),
    rating: Math.max(0, Math.min(5, Number(post.rating) || 0)),
    comment,
    photos,
    verifiedPurchase: post.verifiedPurchase === true,
    date: String(post.date || '').slice(0, 30),
  };
}

export async function handleCommunityFeed(request, env, deps = {}) {
  const fetchImpl = deps.fetch || fetch;
  const cache = deps.cache !== undefined ? deps.cache : (typeof caches !== 'undefined' ? caches.default : null);
  const key = new Request(new URL('/api/community-feed', request.url).toString());
  if (cache) { const hit = await cache.match(key); if (hit) return hit; }
  let data = { ok: false, posts: [] };
  try {
    const r = await fetchImpl(APPS_SCRIPT_URL + '?RecordType=GetCommunityFeed', { redirect: 'follow' });
    const j = await r.json();
    if (j && j.ok && Array.isArray(j.posts)) data = { ok: true, posts: j.posts.map(clean).filter(Boolean).slice(0, 60) };
  } catch (e) {}
  const res = new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': data.ok ? 'public, max-age=' + TTL : 'no-store' } });
  if (cache && data.ok) { try { await cache.put(key, res.clone()); } catch (e) {} }
  return res;
}

export const onRequestGet = ({ request, env }) => handleCommunityFeed(request, env);
