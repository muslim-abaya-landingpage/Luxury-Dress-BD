/**
 * POST /api/community-video — a signed-in customer's short video for /community (Reels).
 * The body is the video file itself; the sign-in token is in the X-Customer-Token header.
 * Stored in the image bucket as reviews/<year>/<uuid>.mp4|webm. It is shown nowhere until the post that uses it is
 * approved in Admin → Community. Limits: 30 MB, MP4/MOV or WebM, 4 videos per customer per day.
 * Reply: {ok, url} | {ok:false, error}.
 */
import { ensureSchema, customerFromToken, underLimit } from '../_lib/community.js';

const MAX_BYTES = 30 * 1024 * 1024;
const CDN = 'https://images.muslimabaya.com/';

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}

/** 'mp4' | 'webm' | '' from the first bytes of the file (the name and the declared type are not trusted). */
export function videoType(b) {
  if (!b || b.length < 16) return '';
  if (String.fromCharCode(b[4], b[5], b[6], b[7]) === 'ftyp') return 'mp4';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm';
  return '';
}

export async function handleCommunityVideo(request, env, deps = {}) {
  const now = deps.now ? deps.now() : Date.now();
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return json({ ok: false, error: 'ORIGIN' }, 403);
  if (!env || !env.PRODUCT_IMAGES || !env.STOCK_DB) return json({ ok: false, error: 'NOT_CONFIGURED' }, 503);
  if (Number(request.headers.get('Content-Length') || 0) > MAX_BYTES) return json({ ok: false, error: 'VIDEO_TOO_LARGE' }, 413);
  try { await ensureSchema(env.STOCK_DB); } catch (e) { return json({ ok: false, error: 'DB_UNAVAILABLE' }, 503); }
  const me = await customerFromToken(env.STOCK_DB, request.headers.get('X-Customer-Token'), deps);
  if (!me) return json({ ok: false, error: 'AUTH_REQUIRED' }, 401);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MAX_BYTES) return json({ ok: false, error: 'VIDEO_TOO_LARGE' }, 413);
  const type = videoType(bytes);
  if (!type) return json({ ok: false, error: 'BAD_VIDEO_TYPE' }, 400);
  if (!(await underLimit(env.STOCK_DB, me.userKey, 'video', now))) return json({ ok: false, error: 'TOO_MANY' }, 429);
  const key = 'reviews/' + new Date(now).getUTCFullYear() + '/' + (deps.uuid ? deps.uuid() : crypto.randomUUID()) + '.' + type;
  try {
    await env.PRODUCT_IMAGES.put(key, bytes, { httpMetadata: { contentType: 'video/' + type, cacheControl: 'public, max-age=31536000, immutable' }, customMetadata: { kind: 'community-video' } });
  } catch (e) { return json({ ok: false, error: 'STORE_FAILED' }, 503); }
  return json({ ok: true, url: CDN + key });
}

export const onRequestPost = ({ request, env }) => handleCommunityVideo(request, env);
