// The owner's Meta Test Event Code applies only to the owner's own device and switches itself off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMetaTestCode, metaTestEventCodeFor, META_TEST_CODE_MS } from '../../cloudflare-worker/worker.js';

const now = 1_800_000_000_000;
const saved = JSON.stringify({ code: 'TEST12345', until: now + META_TEST_CODE_MS });
const env = (value, extra = {}) => ({ ...extra, DB: { prepare: () => ({ bind: () => ({ first: async () => (value ? { value } : null) }) }) } });
const req = (cookie) => new Request('https://muslimabaya.com/_ma/e', { headers: cookie ? { Cookie: cookie } : {} });

test('an active code is used only for a browser marked as the owner device', async () => {
  assert.equal(await metaTestEventCodeFor(req('ma_own_device=1; _fbp=x'), env(saved), now), 'TEST12345');
  assert.equal(await metaTestEventCodeFor(req('_fbp=x'), env(saved), now), '', 'customers keep sending real events');
});

test('the code switches itself off after 2 hours and rejects bad values', async () => {
  assert.equal(META_TEST_CODE_MS, 2 * 60 * 60 * 1000);
  assert.equal(await metaTestEventCodeFor(req('ma_own_device=1'), env(saved), now + META_TEST_CODE_MS + 1), '');
  assert.equal(parseMetaTestCode(JSON.stringify({ code: 'bad code!', until: now + 1000 }), now), null);
  assert.equal(parseMetaTestCode('', now), null);
});

test('the worker env code still wins for everyone (old manual way)', async () => {
  assert.equal(await metaTestEventCodeFor(req(''), env('', { META_TEST_EVENT_CODE: 'ENV1' }), now), 'ENV1');
});

import { validVisitorId, newVisitorId } from '../../cloudflare-worker/worker.js';
import { readFileSync } from 'node:fs';

test('visitor ID: same format as the site (cart-utils visitorId), used as external_id when the page sent none', () => {
  const id = newVisitorId();
  assert.match(id, /^v\.[0-9a-f]{24}$/);
  assert.equal(validVisitorId(id), id);
  assert.equal(validVisitorId('v.BAD!'), '');
  const src = readFileSync(new URL('../../cloudflare-worker/worker.js', import.meta.url), 'utf8');
  assert.equal((src.match(/hashField\(u\.external_id \|\| validVisitorId\(cookies\._ma_vid\)/g) || []).length, 2, 'Meta and TikTok both fall back');
  assert.match(src, /path === '\/gtm\.js' && !validVisitorId\(cookies\['_ma_vid'\]\)/, 'cookie is created before any tag fires');
  const cart = readFileSync(new URL('../../cart-utils.js', import.meta.url), 'utf8');
  assert.match(cart, /_ma_vid=\(\[A-Za-z0-9\.\]\{8,64\}\)/, 'the site adopts the cookie the worker made');
});
