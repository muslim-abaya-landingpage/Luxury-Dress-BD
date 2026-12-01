import { isOwnerCached } from '../_lib/owner-auth.js';
import { isOwnerViaAppsScript } from '../_lib/admin-verify.js';
import { githubClient } from './catalog-save.js';
import { HOME_BENEFITS_FILE, DEFAULT_HOME_BENEFITS, sanitizeHomeBenefits } from '../_lib/home-benefits.js';
import { withGithubToken } from '../_lib/github-app.js';

const MAX_BODY = 16 * 1024;
function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}
const b64 = (text) => { const bytes = new TextEncoder().encode(text); let bin = ''; for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]); return btoa(bin); };
const unb64 = (data) => { const bin = atob(String(data || '').replace(/\s+/g, '')); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new TextDecoder().decode(bytes); };

async function readBenefits(gh) {
  try {
    const file = await gh('GET', 'contents/' + HOME_BENEFITS_FILE + '?ref=main');
    let parsed = {};
    try { parsed = JSON.parse(unb64(file.content)); } catch (e) {}
    const checked = sanitizeHomeBenefits(parsed);
    return { settings: checked.settings, sha: file.sha };
  } catch (e) {
    if (String(e.message) === 'GITHUB_ACCESS_404') return { settings: JSON.parse(JSON.stringify(DEFAULT_HOME_BENEFITS)), sha: '' };
    throw e;
  }
}

async function ownerRequest(request, env, deps = {}) {
  const fetchImpl = deps.fetch || fetch;
  const now = deps.now ? deps.now() : Date.now();
  if (request.method !== 'POST') return { response: json({ ok: false, error: 'METHOD' }, 405) };
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return { response: json({ ok: false, error: 'ORIGIN' }, 403) };
  if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY) return { response: json({ ok: false, error: 'TOO_LARGE' }, 413) };
  let payload;
  try { const text = await request.text(); if (text.length > MAX_BODY) throw Error('big'); payload = JSON.parse(text); }
  catch (e) { return { response: json({ ok: false, error: 'BAD_REQUEST' }, 400) }; }
  const token = String(payload && payload.Token || '').trim();
  if (!token) return { response: json({ ok: false, error: 'NOT_LOGGED_IN' }, 401) };
  try {
    const error = deps.authorize ? await deps.authorize(token, env) : await isOwnerCached(token, now, () => isOwnerViaAppsScript(token, env, fetchImpl));
    if (error === 'NOT_LOGGED_IN') return { response: json({ ok: false, error }, 401) };
    if (error) return { response: json({ ok: false, error }, 403) };
  } catch (e) { return { response: json({ ok: false, error: 'AUTH_UNAVAILABLE' }, 503) }; }
  return { payload, fetchImpl };
}

export async function handleHomeBenefits(request, env, deps = {}) {
  if (!env || !env.GITHUB_TOKEN) return json({ ok: false, error: 'NOT_CONFIGURED' }, 503);
  const req = await ownerRequest(request, env, deps);
  if (req.response) return req.response;
  const { payload, fetchImpl } = req;
  const gh = githubClient(env, fetchImpl);
  try {
    if (payload.action === 'get') return json({ ok: true, ...(await readBenefits(gh)) });
    if (payload.action !== 'save') return json({ ok: false, error: 'UNKNOWN_ACTION' }, 400);
    const checked = sanitizeHomeBenefits(payload.settings);
    if (!checked.ok) return json({ ok: false, error: 'INVALID', errors: checked.errors }, 400);
    const current = await readBenefits(gh);
    if ((current.sha || '') !== String(payload.sha || '')) return json({ ok: false, error: 'HOME_BENEFITS_CONFLICT', message: 'এই কনটেন্ট অন্য কোথাও বদলেছে। রিফ্রেশ করে আবার চেষ্টা করুন।' }, 409);
    const body = { message: 'Admin: update Tasnim homepage benefit cards', content: b64(JSON.stringify(checked.settings, null, 2) + '\n'), branch: 'main' };
    if (current.sha) body.sha = current.sha;
    const saved = await gh('PUT', 'contents/' + HOME_BENEFITS_FILE, body);
    return json({ ok: true, settings: checked.settings, sha: saved.content && saved.content.sha, commit: saved.commit && saved.commit.sha, message: 'সেভ হয়েছে। Cloudflare deploy শেষ হলে হোমপেজে আপডেট দেখা যাবে।' });
  } catch (e) {
    const code = String(e.message || 'FAILED');
    const conflict = code === 'CATALOG_CONFLICT';
    return json({ ok: false, error: conflict ? 'HOME_BENEFITS_CONFLICT' : code }, conflict ? 409 : 502);
  }
}

export const onRequestPost = async ({ request, env }) => handleHomeBenefits(request, await withGithubToken(env));
