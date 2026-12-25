// Messenger gets the same "bot replies with product photos / auto-creates an order" abilities the
// WhatsApp channel already has (WhatsAppCatalogBot.gs), via msgrSendProductCard_ (Code.gs) and
// msgrBuildSmartReply_ (WhatsAppCatalogBot.gs) — Messenger's Send API has no inline image+caption
// message type, so a matched product is sent as a photo "product card" with an order button instead.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const codeGs = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');
const helpGs = fs.readFileSync(path.join(__dirname, '../../apps-script/CustomerHelp.gs'), 'utf8');
const botGs = fs.readFileSync(path.join(__dirname, '../../apps-script/WhatsAppCatalogBot.gs'), 'utf8');

// Brace-counting extractor (regex alone breaks on the nested { } in these function bodies).
function fnFrom(source, name) {
  const s = source.indexOf('function ' + name + '(');
  assert.ok(s !== -1, 'function not found: ' + name);
  let depth = 0;
  for (let i = source.indexOf('{', s); i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(s, i + 1);
  }
  throw new Error('unterminated function: ' + name);
}
function varFrom(source, name) {
  const m = source.match(new RegExp('var ' + name + '\\s*=[\\s\\S]*?;\\n'));
  assert.ok(m, 'var not found: ' + name);
  return m[0];
}

function setup(overrides) {
  const sent = [];
  const ctx = Object.assign({
    JSON, String, Math, Number, Array, Object, RegExp, Error, isFinite, parseInt, encodeURIComponent,
    lookupOrderStatusForMessenger_: () => [], msgrChatOrderId_: () => '', opsDeliverySettings_: () => ({ dhaka: 80, outside: 150, freeQty: 3 }), messengerGreetingText_: () => 'স্বাগতম',
    msgrPageToken_: (p) => (p === 'P1' ? 'tok123' : ''),
    UrlFetchApp: { fetch: (url, o) => {
      sent.push(JSON.parse(o.payload));
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ message_id: 'mid.' + sent.length }) };
    } },
    CacheService: { getScriptCache: () => {
      const store = {};
      return { get: (k) => (k in store ? store[k] : null), put: (k, v) => { store[k] = v; } };
    } },
    // Stand-ins for the shared pieces this test isn't exercising directly.
    waFetchCatalogProducts_: () => [],
    waTryAutoCreateOrder_: () => '',
    botFindCorrection_: () => '',
    buildMessengerAutoReplyWithMatch_: () => ({ text: 'generic faq reply', specific: false }),
  }, overrides);
  vm.createContext(ctx);
  [
    varFrom(botGs, 'WA_LAST_INTEREST_CACHE_PREFIX_'),
    varFrom(botGs, 'WA_LAST_INTEREST_CACHE_SECONDS_'),
    varFrom(botGs, 'WA_MAX_MATCHES_'),
    varFrom(botGs, 'WA_MAX_IMAGES_'),
    varFrom(botGs, 'WA_STOPWORDS_'),
  ].forEach((decl) => vm.runInContext(decl, ctx));
  vm.runInContext(fnFrom(codeGs, 'msgrSendProductCard_'), ctx);
  vm.runInContext(helpGs, ctx);
  ['waSearchableText_', 'waQueryTokens_', 'waHayWords_', 'waMatchCatalogProducts_', 'waProductUrl_', 'waFormatPrice_',
    'waBuildCatalogReplyText_', 'waRememberInterest_', 'waRecallInterest_', 'msgrBuildSmartReply_']
    .forEach((n) => vm.runInContext(fnFrom(botGs, n), ctx));
  return { ctx, sent };
}

test('msgrSendProductCard_: sends a Messenger generic-template card with photo, price and order button', () => {
  const { ctx, sent } = setup();
  const r = ctx.msgrSendProductCard_('P1', 'U1', 'Premium Black Abaya', '৳1800', 'https://muslimabaya.com/product/ABY-1', 'https://muslimabaya.com/images/black-abaya.jpg');
  assert.equal(r.ok, true);
  const el = sent[0].message.attachment.payload.elements[0];
  assert.deepEqual(el, {
    title: 'Premium Black Abaya', subtitle: '৳1800',
    default_action: { type: 'web_url', url: 'https://muslimabaya.com/product/ABY-1' },
    buttons: [{ type: 'web_url', url: 'https://muslimabaya.com/product/ABY-1', title: 'অর্ডার করুন' }],
    image_url: 'https://muslimabaya.com/images/black-abaya.jpg',
  });
  // No page token for this page -> refused, nothing sent.
  const before = sent.length;
  assert.equal(ctx.msgrSendProductCard_('P2', 'U1', 'x', '', 'https://muslimabaya.com/product/x', '').ok, false);
  assert.equal(sent.length, before);
});

test('msgrBuildSmartReply_: a catalog match sends a product card per result and returns specific:true', () => {
  const { ctx, sent } = setup({
    waFetchCatalogProducts_: () => [
      { id: 'ABY-1', name: 'Premium Black Abaya', price: 1800, image: '/images/black-abaya.jpg' },
      { id: 'KFT-2', name: 'Royal Blue Kaftan', price: 1500, image: '/images/royal-blue-kaftan.jpg' },
    ],
  });
  const r = ctx.msgrBuildSmartReply_('P1', 'U1', 'Premium Black Abaya দাম কত');
  assert.equal(r.specific, true);
  assert.equal(r.imagesSent, 1);
  assert.match(r.text, /Premium Black Abaya/);
  assert.match(r.text, /https:\/\/muslimabaya\.com\/product\/ABY-1/);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].message.attachment.payload.elements[0].image_url, 'https://muslimabaya.com/images/black-abaya.jpg');
});

test('msgrBuildSmartReply_: no catalog/correction/order match falls back to the plain FAQ reply, specific:false', () => {
  const { ctx, sent } = setup();
  const r = ctx.msgrBuildSmartReply_('P1', 'U1', 'এমনিই হ্যালো বলছি');
  assert.equal(r.text, 'generic faq reply');
  assert.equal(r.imagesSent, 0);
  assert.equal(r.specific, false);
  assert.equal(sent.length, 0);
});

test('msgrBuildSmartReply_: a taught correction short-circuits before any catalog search, specific:true', () => {
  const { ctx, sent } = setup({
    botFindCorrection_: () => 'সংশোধিত উত্তর',
    waFetchCatalogProducts_: () => { throw new Error('should not be reached'); },
  });
  const r = ctx.msgrBuildSmartReply_('P1', 'U1', 'ভুল প্রশ্ন');
  assert.equal(r.text, 'সংশোধিত উত্তর');
  assert.equal(r.imagesSent, 0);
  assert.equal(r.specific, true);
  assert.equal(sent.length, 0);
});

test('msgrBuildSmartReply_: an auto-created order short-circuits before correction/catalog, specific:true', () => {
  const { ctx, sent } = setup({
    waTryAutoCreateOrder_: (recipientKey) => {
      assert.equal(recipientKey, 'msgr:P1:U1', 'namespaces the PSID so it can never collide with a WhatsApp phone number');
      return '✅ অর্ডার আইডি: MA-TEST-1';
    },
    botFindCorrection_: () => { throw new Error('should not be reached'); },
  });
  const r = ctx.msgrBuildSmartReply_('P1', 'U1', 'আমিনা, ফোন 01711112222, ঠিকানা: মিরপুর ঢাকা, কালো আবায়া ১টা');
  assert.equal(r.text, '✅ অর্ডার আইডি: MA-TEST-1');
  assert.equal(r.imagesSent, 0);
  assert.equal(r.specific, true);
  assert.equal(sent.length, 0);
});
