/**
 * The request checks shared by the owner-only landing page APIs: same-site POST with a JSON body, the admin
 * login (admin-verify.js), then run(payload, {db, now, actor, catalog}). Errors come back as {ok:false, error}.
 */
import { verifyAdminSession } from '../admin-verify.js';
import { loadCatalog } from './catalog.js';

const MAX_BODY = 64 * 1024;

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

export async function ownerApi(request, env, deps, { run, userErrors }) {
  if (request.method !== 'POST') return json({ ok: false, error: 'METHOD' }, 405);
  const here = new URL(request.url).origin;
  const origin = request.headers.get('Origin');
  if (origin && origin !== here) return json({ ok: false, error: 'ORIGIN' }, 403);
  if (!env || !env.ORDERS_DB) return json({ ok: false, error: 'NOT_CONFIGURED' }, 503);
  let payload;
  try {
    const body = await request.text();
    if (body.length > MAX_BODY) return json({ ok: false, error: 'TOO_LARGE' }, 413);
    payload = JSON.parse(body);
  } catch (e) { return json({ ok: false, error: 'BAD_REQUEST' }, 400); }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return json({ ok: false, error: 'BAD_REQUEST' }, 400);
  const token = String(payload.Token || '').trim();
  if (!token) return json({ ok: false, error: 'NOT_LOGGED_IN' }, 401);

  const who = await verifyAdminSession(token, env, deps.fetch);
  if (!who || !who.ok) return who && who.error === 'AUTH_UNAVAILABLE' ? json({ ok: false, error: 'AUTH_UNAVAILABLE' }, 503) : json({ ok: false, error: 'NOT_LOGGED_IN' }, 401);
  if (!who.isOwner) return json({ ok: false, error: 'OWNER_ONLY' }, 403);

  try {
    const out = await run(payload, {
      db: env.ORDERS_DB, now: deps.now ? deps.now() : Date.now(),
      actor: String(who.email || who.phone || 'owner').slice(0, 80),
      catalog: () => loadCatalog(env, here, deps),
    });
    return json(Object.assign({ ok: true }, out));
  } catch (e) {
    const code = String((e && e.code) || '');
    if (userErrors[code]) return json({ ok: false, error: code, detail: e.detail }, userErrors[code]);
    const message = String((e && e.message) || '');
    if (/no such table/i.test(message)) return json({ ok: false, error: 'NOT_MIGRATED' }, 503);
    if (/^(CATALOG_UNAVAILABLE|NOT_FOUND|BAD_LITERAL)/.test(message)) return json({ ok: false, error: 'CATALOG_UNAVAILABLE' }, 503);
    return json({ ok: false, error: 'SAVE_FAILED' }, 503);
  }
}
