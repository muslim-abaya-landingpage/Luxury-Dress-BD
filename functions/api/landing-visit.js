/**
 * POST /api/landing-visit (public): one visitor opened a landing page. Sent by landing-order.js and by
 * shop.muslimabaya.com with a random browser ID; no name, phone or IP is kept. Always answers 204.
 */
import { recordVisit } from '../_lib/landing/results.js';

const HOSTS = /^https:\/\/(?:(?:www|shop)\.)?muslimabaya\.com$/;

export async function handleLandingVisit(request, env, deps = {}) {
  const origin = request.headers.get('Origin') || '';
  const headers = { 'Cache-Control': 'no-store', Vary: 'Origin' };
  const bot = /bot|crawl|spider|facebookexternalhit|preview|headless|lighthouse/i.test(request.headers.get('User-Agent') || '');
  if (!HOSTS.test(origin) || bot || !env.ORDERS_DB) return new Response(null, { status: 204, headers });
  headers['Access-Control-Allow-Origin'] = origin;
  try {
    const body = await request.text();
    if (body.length <= 1000) await recordVisit(env.ORDERS_DB, JSON.parse(body), deps.now ? deps.now() : Date.now());
  } catch (e) { console.log('landing_visit_error', String(e && e.message).slice(0, 120)); }
  return new Response(null, { status: 204, headers });
}

export const onRequestPost = ({ request, env }) => handleLandingVisit(request, env);
