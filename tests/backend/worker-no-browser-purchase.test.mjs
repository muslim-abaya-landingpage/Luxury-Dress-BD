// Owner rule: a Purchase reaches Meta only from the order sheet when an order is Confirmed.
// The browser endpoint /_ma/e must never forward a Purchase, even with a valid token.
import test from 'node:test';
import assert from 'node:assert/strict';

const worker = (await import('../../cloudflare-worker/worker.js')).default;

function post(eventName) {
  return new Request('https://muslimabaya.com/_ma/e', {
    method: 'POST',
    headers: { Origin: 'https://muslimabaya.com', 'Content-Type': 'application/json', 'CF-Connecting-IP': '103.4.5.6' },
    body: JSON.stringify({ event_name: eventName, event_id: 'evt_test_1', custom_data: { currency: 'BDT', value: 1500 } })
  });
}

async function run(eventName) {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return new Response('{"events_received":1}', { status: 200 });
  };
  try {
    const db = { prepare: () => ({ bind: () => ({ first: async () => null, all: async () => ({ results: [] }), run: async () => ({}) }) }) };
    const pending = [];
    const res = await worker.fetch(post(eventName), { META_CAPI_TOKEN: 'x'.repeat(60), DB: db }, { waitUntil: (p) => pending.push(p) });
    await Promise.all(pending);
    return { res, meta: calls.filter((u) => new URL(u).hostname === 'graph.facebook.com') };
  } finally {
    globalThis.fetch = realFetch;
  }
}

test('a browser Purchase is answered but never sent to Meta', async () => {
  const { res, meta } = await run('Purchase');
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('X-MA-CAPI'), 'purchase-server-only');
  assert.equal(meta.length, 0);
});

test('other browser events are still forwarded', async () => {
  const { meta } = await run('ViewContent');
  assert.equal(meta.length, 1);
});
