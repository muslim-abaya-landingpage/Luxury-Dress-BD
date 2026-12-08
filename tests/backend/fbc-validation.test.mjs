import assert from 'node:assert/strict';
import test from 'node:test';
import worker, { resolveMetaFbc, validMetaFbc } from '../../cloudflare-worker/worker.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_AGE_MS = 90 * DAY_MS;
const NOW = Date.UTC(2026, 11, 9, 0, 0, 0);
const CLICK_ID = 'CLICK_ID_123456';
const freshFbc = `fb.1.${NOW - 1000}.${CLICK_ID}`;

test('FBC validation accepts fresh and 90-day boundary values, rejects stale, future, and malformed values', () => {
  assert.equal(validMetaFbc(freshFbc, NOW), freshFbc);
  assert.equal(validMetaFbc(`fb.1.${NOW - MAX_AGE_MS}.${CLICK_ID}`, NOW), `fb.1.${NOW - MAX_AGE_MS}.${CLICK_ID}`);
  assert.equal(validMetaFbc(`fb.1.${NOW - MAX_AGE_MS - 1}.${CLICK_ID}`, NOW), '');
  assert.equal(validMetaFbc(`fb.1.${NOW + 1}.${CLICK_ID}`, NOW), '');
  assert.equal(validMetaFbc(`fb.1.${Math.floor(NOW / 1000)}.${CLICK_ID}`, NOW), '');
  assert.equal(validMetaFbc('not-an-fbc-value', NOW), '');
});

test('FBC resolution preserves the first timestamp for a repeated click ID and timestamps new IDs once', () => {
  assert.equal(resolveMetaFbc(freshFbc, CLICK_ID, NOW), freshFbc);
  assert.equal(resolveMetaFbc(freshFbc, 'NEW_CLICK_ID_123456', NOW), `fb.1.${NOW}.NEW_CLICK_ID_123456`);
  assert.equal(resolveMetaFbc(`fb.1.${NOW - MAX_AGE_MS - 1}.${CLICK_ID}`, '', NOW), '');
  assert.equal(resolveMetaFbc('', 'short', NOW), '');
});

test('root Worker does not renew fresh FBC, clears stale FBC, and refreshes only for a different click ID', async (t) => {
  const originalFetch = globalThis.fetch;
  const runtimeNow = Date.now();
  const runtimeFreshFbc = `fb.1.${runtimeNow - 1000}.${CLICK_ID}`;
  const runtimeStaleFbc = `fb.1.${runtimeNow - MAX_AGE_MS - 1}.${CLICK_ID}`;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => new Response('/* test GTM */', { headers: { 'Content-Type': 'application/javascript' } });

  const requestGtm = async (cookie, query = '') => worker.fetch(
    new Request(`https://muslimabaya.com/gtm.js${query}`, { headers: cookie ? { Cookie: cookie } : {} }),
    {},
    { waitUntil() {} }
  );

  let response = await requestGtm(`_fbc=${runtimeFreshFbc}`);
  assert.equal(response.headers.getSetCookie().filter((value) => value.startsWith('_fbc=')).length, 0);

  response = await requestGtm(`_fbc=${runtimeStaleFbc}`);
  const staleCookies = response.headers.getSetCookie().filter((value) => value.startsWith('_fbc='));
  assert(staleCookies.some((value) => value.startsWith('_fbc=; Max-Age=0;')));
  assert(!staleCookies.some((value) => value.includes(CLICK_ID) && value.includes('Max-Age=7776000')));

  response = await requestGtm(`_fbc=${runtimeFreshFbc}`, `?id=GTM-ML7RL6BR&fbclid=${CLICK_ID}`);
  assert.equal(response.headers.getSetCookie().filter((value) => value.startsWith('_fbc=')).length, 0);

  response = await requestGtm(`_fbc=${runtimeFreshFbc}`, '?id=GTM-ML7RL6BR&fbclid=NEW_CLICK_ID_123456');
  const replaced = response.headers.getSetCookie().filter((value) => value.startsWith('_fbc='));
  assert(replaced.some((value) => /^_fbc=fb\.1\.\d{13}\.NEW_CLICK_ID_123456; Max-Age=7776000;/.test(value)));
});

test('CAPI omits invalid FBC and falls back to a valid body value when the cookie is stale', async (t) => {
  const originalFetch = globalThis.fetch;
  const sentPayloads = [];
  const runtimeNow = Date.now();
  const runtimeFreshFbc = `fb.1.${runtimeNow - 1000}.${CLICK_ID}`;
  const runtimeStaleFbc = `fb.1.${runtimeNow - MAX_AGE_MS - 1}.${CLICK_ID}`;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (url, options) => {
    assert.match(String(url), /graph\.facebook\.com/);
    sentPayloads.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ events_received: 1 }), { headers: { 'Content-Type': 'application/json' } });
  };

  const sendEvent = async (eventId, cookieFbc, bodyFbc) => {
    const headers = { Origin: 'https://muslimabaya.com', 'Content-Type': 'application/json' };
    if (cookieFbc) headers.Cookie = `_fbc=${cookieFbc}`;
    const request = new Request('https://muslimabaya.com/_ma/e', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        event_name: 'PageView',
        event_id: eventId,
        event_source_url: 'https://muslimabaya.com/',
        user_data: bodyFbc ? { fbc: bodyFbc } : {}
      })
    });
    return worker.fetch(request, { META_CAPI_TOKEN: 'test-token', MA_DEBUG: '1' }, { waitUntil() {} });
  };

  let response = await sendEvent('FBC-INVALID', runtimeStaleFbc, 'bad');
  assert.equal(response.status, 200);
  assert(!Object.hasOwn(sentPayloads.at(-1).data[0].user_data, 'fbc'));

  response = await sendEvent('FBC-BODY-FALLBACK', runtimeStaleFbc, runtimeFreshFbc);
  assert.equal(response.status, 200);
  assert.equal(sentPayloads.at(-1).data[0].user_data.fbc, runtimeFreshFbc);
  const eventTime = sentPayloads.at(-1).data[0].event_time;
  assert(Number.isInteger(eventTime) && eventTime > 1_000_000_000 && eventTime <= Math.floor(Date.now() / 1000));
});
