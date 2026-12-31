/**
 * /api/community — the customer community feed (see functions/_lib/community.js).
 * GET  ?reviews=1&cursor=    outfit reviews and looks with their real totals (/reviews)
 * GET  ?photos=1&cursor=     only posts with a photo (home page strip)
 * GET  ?tab=&q=&media=&cursor=   public feed page; media = any | photo | video (Explore and Reels)
 * GET  ?post=<id>            one post with its comments
 * POST {action, token, ...}  customer actions (create, react, vote, comment, save, unsave, state, saved, mine, notifications)
 * POST {action: 'guest_love', postId, visitor, on}  a love without an account
 * POST {action: 'admin_*', adminToken}  owner moderation (Admin → Community)
 */
import { ensureSchema, listFeed, getPost, guestLove, customerAction, adminAction } from '../_lib/community.js';
import { verifyAdminSession } from '../_lib/admin-verify.js';

function json(body, status = 200, cache = 'no-store') {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache } });
}

export async function handleCommunity(request, env, deps = {}) {
  const db = env && env.STOCK_DB;
  if (!db) return json({ ok: false, error: 'NOT_CONFIGURED' }, 503);
  try { await ensureSchema(db); } catch (e) { return json({ ok: false, error: 'DB_UNAVAILABLE' }, 503); }
  const url = new URL(request.url);
  if (request.method === 'GET') {
    const id = url.searchParams.get('post');
    if (id) {
      const post = await getPost(db, request, id, deps);
      return post ? json({ ok: true, post }, 200, 'public, max-age=15') : json({ ok: false, error: 'NOT_FOUND' }, 404);
    }
    const out = await listFeed(db, request, { tab: url.searchParams.get('tab'), q: url.searchParams.get('q'), cursor: url.searchParams.get('cursor'), photos: url.searchParams.get('photos') === '1', reviews: url.searchParams.get('reviews') === '1', media: url.searchParams.get('media') }, deps);
    return json(Object.assign({ ok: true }, out), 200, 'public, max-age=15');
  }
  if (request.method !== 'POST') return json({ ok: false, error: 'METHOD' }, 405);
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return json({ ok: false, error: 'ORIGIN' }, 403);
  if (Number(request.headers.get('Content-Length') || 0) > 20000) return json({ ok: false, error: 'TOO_LARGE' }, 413);
  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'BAD_JSON' }, 400); }
  if (!body || typeof body !== 'object') return json({ ok: false, error: 'BAD_JSON' }, 400);
  let res;
  if (String(body.action || '').startsWith('admin_')) {
    const v = await verifyAdminSession(body.adminToken, env, deps.fetch);
    if (!v || !v.ok) return json({ ok: false, error: 'ADMIN_REQUIRED' }, 401);
    res = await adminAction(db, body, deps);
  } else if (body.action === 'guest_love') {
    res = await guestLove(db, request, body, deps);
  } else {
    res = await customerAction(db, request, body, deps);
  }
  const status = res.status && typeof res.status === 'number' ? res.status : 200;
  if (typeof res.status === 'number') delete res.status;
  return json(res, status);
}

export const onRequest = ({ request, env }) => handleCommunity(request, env);
