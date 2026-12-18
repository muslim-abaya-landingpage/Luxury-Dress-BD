// Guards the confirmed-order Purchase that Apps Script sends to Meta (Conversions API).
// Meta can only credit a sale to an ad when the Purchase carries the same identifiers as the
// visit: the browser's click and cookie IDs (fbc, fbp), its IP and user agent, the visitor ID
// (external_id, which every browser and Worker event already sends) and the hashed contact.
// These tests run the real Apps Script code and fail if any of those keys stops being sent,
// and if a refused Purchase stops alerting the owner.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const root = path.join(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const code = read('apps-script/Code.gs');
const sc = read('apps-script/ServerConversions.gs');

function load() {
  const sent = [];
  const telegrams = [];
  const cache = {};
  const props = { FB_ACCESS_TOKEN: 'test-token', FB_PIXEL_ID: '1141629002088045' };
  let nextResponse = { code: 200, body: '{"events_received":1,"fbtrace_id":"T"}' };
  const ctx = {
    console,
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = v; } }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] || null, put: (k, v) => { cache[k] = v; } }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (_a, s) => Array.from(crypto.createHash('sha256').update(String(s), 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
      formatDate: () => '2026-12-18 12:00:00'
    },
    UrlFetchApp: {
      fetch: (url, opts) => {
        if (/api\.telegram\.org/.test(url)) { telegrams.push(JSON.parse(opts.payload).text); return { getResponseCode: () => 200, getContentText: () => '{}' }; }
        sent.push({ url, body: JSON.parse(opts.payload) });
        const r = nextResponse;
        return { getResponseCode: () => r.code, getContentText: () => r.body };
      }
    },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => null, insertSheet: () => ({ getRange: () => ({ setValues() {} }), setFrozenRows() {}, appendRow() {} }) }) }
  };
  vm.createContext(ctx);
  // Only function declarations and top-level vars are needed; run the files as Apps Script does.
  vm.runInContext(code + '\n' + sc + '\n' + read('apps-script/OrderSync.gs'), ctx, { filename: 'apps-script' });
  props.TELEGRAM_BOT_TOKEN = 't'; props.TELEGRAM_CHAT_ID = 'c';
  return { ctx, sent, telegrams, setResponse: (r) => { nextResponse = r; } };
}

const sha = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

test('a website Purchase carries every match key Meta uses to credit the ad', () => {
  const { ctx, sent } = load();
  const res = ctx.sendToFacebookCAPI({
    Name: 'Rahima Khatun', Phone: '01712345678', Email: 'r@example.com',
    FBC: 'fb.1.1797000000000.AbCdEf', FBP: 'fb.1.1797000000000.123456789',
    Total: '1710', ClientIP: '103.4.5.6', ClientUserAgent: 'Mozilla/5.0 (Linux; Android 14)',
    ExternalID: 'v.0123456789abcdef01234567'
  }, 'purchase_MA-1');
  assert.equal(res.ok, true);
  const ev = sent[0].body.data[0];
  assert.equal(ev.event_name, 'Purchase');
  assert.equal(ev.action_source, 'website');
  const u = ev.user_data;
  assert.equal(u.fbc, 'fb.1.1797000000000.AbCdEf');
  assert.equal(u.fbp, 'fb.1.1797000000000.123456789');
  assert.equal(u.client_ip_address, '103.4.5.6');
  assert.equal(u.client_user_agent, 'Mozilla/5.0 (Linux; Android 14)');
  assert.deepEqual(u.external_id, [sha('v.0123456789abcdef01234567')]);
  for (const k of ['ph', 'em', 'fn', 'ln']) assert.ok(Array.isArray(u[k]) && /^[0-9a-f]{64}$/.test(u[k][0]), k);
});

test('the visitor ID saved with the order is the one the Purchase sends (same as browser events)', () => {
  const { ctx } = load();
  assert.equal(ctx.cleanTrackingExternalId_(' V.0123456789ABCDEF01234567 '), 'v.0123456789abcdef01234567');
  // Never a phone number, email or anything else as external_id.
  for (const bad of ['01712345678', 'r@example.com', 'v.short', '', null, 'v.0123<script>']) assert.equal(ctx.cleanTrackingExternalId_(bad), '', String(bad));
  assert.match(code, /saveOnlineOrderTrackingClient_\(sheet, newRow, param_\(e, 'ClientIP'\), param_\(e, 'ClientUserAgent'\),\s*\{[^}]*\}, param_\(e, 'ExternalID'\)\)/);
  assert.match(code, /if \(cleanExt\) info\.x = cleanExt;/);
  assert.match(code, /if \(client\.x\) data\.ExternalID = client\.x;/);
  assert.match(sc, /ExternalID: typeof cleanTrackingExternalId_ === 'function' \? cleanTrackingExternalId_\(info\.x\) : ''/);
});

test('a Purchase that Meta refuses alerts the owner on Telegram, at most once every 3 hours', () => {
  const { ctx, telegrams, setResponse } = load();
  setResponse({ code: 400, body: '{"error":{"message":"Missing Permission"}}' });
  assert.equal(ctx.capiPurchaseFailureAlert_('MA-1', 'META_HTTP_400', 'Missing Permission'), true);
  assert.equal(ctx.capiPurchaseFailureAlert_('MA-2', 'META_HTTP_400', 'Missing Permission'), false);
  assert.equal(telegrams.length, 1);
  assert.match(telegrams[0], /MA-1/);
  assert.match(telegrams[0], /META_HTTP_400/);
  assert.match(code, /if \(!metaSent\) capiPurchaseFailureAlert_\(orderId, metaCode, meta && meta\.message\);/);
});
