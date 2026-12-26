// Meta and Google re-fetch the product feeds with If-None-Match. An unchanged file must still answer 200, never 503.
import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../../functions/_middleware.js';

// Like Cloudflare's asset store: 304 when the visitor already has this version.
const ASSETS = { fetch: async (r) => r.headers.get('If-None-Match') === '"v1"'
  ? new Response(null, { status: 304 }) : new Response('feed-body', { status: 200, headers: { ETag: '"v1"' } }) };

for (const file of ['/meta-product-feed.csv', '/google-product-feed.xml']) {
  test(file + ' answers a conditional request with the whole feed', async () => {
    const request = new Request('https://muslimabaya.com' + file, { headers: { 'If-None-Match': '"v1"', 'User-Agent': 'facebookexternalhit/1.1' } });
    const res = await onRequest({ request, env: { ASSETS }, next: () => new Response('next', { status: 500 }) });
    assert.equal(res.status, 200);
    assert.equal(await res.text(), 'feed-body');
  });
}
