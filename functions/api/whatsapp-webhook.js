/**
 * WhatsApp webhook relay: https://muslimabaya.com/api/whatsapp-webhook
 * GET verification is checked by Apps Script (which stores the verify token).
 * POST signature is forwarded unchanged to Apps Script for HMAC validation against its private App Secret.
 */
const APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbxZv7KU0JMY90576HoRF8wtHmEgW2ggkTxAoQKjO6on1cactlDgJDhoRLndCh3kK_hz/exec';
const MAX_BODY = 1024 * 1024;

function text(body, status = 200) {
  return new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}

function signatureHeaderShapeOk(value) {
  return /^sha256=[0-9a-f]{64}$/i.test(String(value || ''));
}

async function forwardToAppsScript(fetchImpl, target, raw, signature) {
  const fields = new URLSearchParams();
  fields.set('RecordType', 'WhatsAppWebhook');
  fields.set('Payload', raw);
  fields.set('Signature', signature);
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetchImpl(target, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: fields.toString(),
        redirect: 'follow'
      });
      const result = (await response.text()).trim();
      if (response.ok && result === 'EVENT_RECEIVED') return;
      lastError = new Error('Apps Script callback did not acknowledge event');
    } catch (error) {
      lastError = error;
    }
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
  }
  console.error('WhatsApp webhook delivery failed after retries:', String(lastError && lastError.message || lastError || 'unknown').slice(0, 160));
}

export async function handleWhatsAppWebhook(request, env = {}, ctx = { waitUntil() {} }, deps = {}) {
  const fetchImpl = deps.fetch || fetch;
  const target = env.APPS_SCRIPT_URL || APPS_SCRIPT_URL;
  const url = new URL(request.url);

  if (request.method === 'GET') {
    if (url.searchParams.get('hub.mode') !== 'subscribe') return text('WhatsApp webhook relay OK');
    const challenge = url.searchParams.get('hub.challenge') || '';
    if (!challenge || challenge.length > 200) return text('bad request', 400);
    const params = new URLSearchParams(url.searchParams);
    params.set('channel', 'whatsapp');
    try {
      const response = await fetchImpl(target + '?' + params.toString(), { redirect: 'follow' });
      const answer = (await response.text()).trim();
      return response.ok && answer === challenge ? text(challenge) : text('forbidden', 403);
    } catch (error) {
      return text('upstream error', 502);
    }
  }

  if (request.method === 'POST') {
    const signature = request.headers.get('X-Hub-Signature-256') || '';
    if (!signatureHeaderShapeOk(signature)) return text('bad signature', 403);
    const bytes = await request.arrayBuffer();
    if (bytes.byteLength > MAX_BODY) return text('too large', 413);
    const raw = new TextDecoder().decode(bytes);
    let body;
    try { body = JSON.parse(raw); } catch (error) { return text('bad json', 400); }
    if (!body || body.object !== 'whatsapp_business_account') return text('ignored');
    const task = forwardToAppsScript(fetchImpl, target, raw, signature);
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(task);
    else await task;
    return text('EVENT_RECEIVED');
  }

  return text('method not allowed', 405);
}

export const onRequest = ({ request, env, waitUntil }) => handleWhatsAppWebhook(request, env, { waitUntil });
