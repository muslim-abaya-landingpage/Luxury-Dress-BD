/**
 * POST /api/inbox-photo — a photo the admin inbox sends to a customer (Messenger / WhatsApp).
 * Any signed-in admin or staff account (the inbox's own rule). The browser shrinks the photo to a
 * JPEG first; this stores it in R2 under inbox/YYYYMM/<hash>.jpg and returns its public URL, which
 * Apps Script (InboxPhoto) hands to Meta. Only JPEG, at most 1.5 MB.
 * With kind "audio" the same path takes a voice message: MP3 made by admin-inbox-voice.js, same size limit (InboxVoice).
 */
import { verifyAdminSession } from '../_lib/admin-verify.js';

const MAX_BODY = 2_200_000;
const MAX_IMAGE_BYTES = 1_572_864;
const CDN_BASE = 'https://images.muslimabaya.com/';

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function decode(base64) {
  if (typeof base64 !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 !== 0) throw Error('BAD_IMAGE');
  const raw = atob(base64);
  if (!raw.length || raw.length > MAX_IMAGE_BYTES) throw Error('IMAGE_TOO_LARGE');
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export function decodeJpeg(base64) {
  const bytes = decode(base64);
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw Error('BAD_IMAGE_TYPE');
  return bytes;
}

/** MPEG audio, layer III: frame sync 0xFFE and layer bits 01. */
export function decodeMp3(base64) {
  const bytes = decode(base64);
  if (bytes.length < 100 || bytes[0] !== 0xff || (bytes[1] & 0xe6) !== 0xe2) throw Error('BAD_AUDIO_TYPE');
  return bytes;
}

export function inboxPhotoKey(hashHex, nowMs, ext = 'jpg') {
  const d = new Date(nowMs);
  const ym = String(d.getUTCFullYear()) + String(d.getUTCMonth() + 1).padStart(2, '0');
  return 'inbox/' + ym + '/' + hashHex.slice(0, 24) + '.' + ext;
}

export async function handleInboxPhoto(request, env, deps = {}) {
  const fetchImpl = deps.fetch || fetch;
  const now = deps.now ? deps.now() : Date.now();
  if (request.method !== 'POST') return json({ ok: false, error: 'METHOD' }, 405);
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return json({ ok: false, error: 'ORIGIN' }, 403);
  if (!env || !env.PRODUCT_IMAGES) return json({ ok: false, error: 'NOT_CONFIGURED' }, 503);
  if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY) return json({ ok: false, error: 'TOO_LARGE' }, 413);

  let payload;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return json({ ok: false, error: 'TOO_LARGE' }, 413);
    payload = JSON.parse(text);
  } catch (e) { return json({ ok: false, error: 'BAD_REQUEST' }, 400); }
  const token = String(payload && payload.Token || '').trim();
  if (!token) return json({ ok: false, error: 'NO_TOKEN' }, 401);

  const session = deps.verify ? await deps.verify(token, env) : await verifyAdminSession(token, env, fetchImpl, 'inbox.reply');
  if (!session || session.ok !== true) {
    const error = (session && session.error) || 'NOT_LOGGED_IN';
    return json({ ok: false, error }, error === 'AUTH_UNAVAILABLE' ? 503 : 401);
  }

  const audio = payload.kind === 'audio';
  let bytes;
  try { bytes = audio ? decodeMp3(payload.content) : decodeJpeg(payload.content); }
  catch (e) { return json({ ok: false, error: String(e.message || 'BAD_IMAGE') }, 400); }

  try {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const hash = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
    const key = inboxPhotoKey(hash, now, audio ? 'mp3' : 'jpg');
    await env.PRODUCT_IMAGES.put(key, bytes, {
      httpMetadata: { contentType: audio ? 'audio/mpeg' : 'image/jpeg', cacheControl: 'public, max-age=31536000, immutable' },
      customMetadata: { source: 'inbox' },
    });
    return json({ ok: true, key, url: CDN_BASE + key, bytes: bytes.byteLength });
  } catch (e) { return json({ ok: false, error: 'R2_WRITE_FAILED' }, 503); }
}

export const onRequestPost = ({ request, env }) => handleInboxPhoto(request, env);
