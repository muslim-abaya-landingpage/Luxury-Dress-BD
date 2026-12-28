// Messenger gets the same "bot replies with product photos / auto-creates an order" abilities the
// WhatsApp channel already has (WhatsAppCatalogBot.gs), via phAnswer_ (ProductHelp.gs) and
// msgrBuildSmartReply_ (WhatsAppCatalogBot.gs) — Messenger's Send API has no inline image+caption
// message type, so products are sent as photo cards with buttons instead.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const helpGs = fs.readFileSync(path.join(__dirname, '../../apps-script/CustomerHelp.gs'), 'utf8');
const productGs = fs.readFileSync(path.join(__dirname, '../../apps-script/ProductHelp.gs'), 'utf8');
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
  const sent = [], store = {};
  const ctx = Object.assign({
    JSON, String, Math, Number, Array, Object, RegExp, Error, isFinite, parseInt, encodeURIComponent, encodeURI, decodeURI, Date, liveStockOverrides_: () => ({}), msgrPageName_: () => 'Page', msgrRefreshFromSystemToken_: () => '',
    lookupOrderStatusForMessenger_: () => [], msgrChatOrderId_: () => '', opsDeliverySettings_: () => ({ dhaka: 80, outside: 150, freeQty: 3 }), messengerGreetingText_: () => 'স্বাগতম',
    msgrPageToken_: (p) => (p === 'P1' ? 'tok123' : ''),
    UrlFetchApp: { fetch: (url, o) => {
      sent.push(JSON.parse(o.payload));
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ message_id: 'mid.' + sent.length }) };
    } },
    CacheService: { getScriptCache: () => ({ get: (k) => (k in store ? store[k] : null), put: (k, v) => { store[k] = v; }, remove: (k) => { delete store[k]; } }) },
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
  vm.runInContext(helpGs, ctx);
  vm.runInContext(productGs, ctx);
  ctx.phNoteSend_ = () => {};
  ['waSearchableText_', 'waQueryTokens_', 'waHayWords_', 'waMatchCatalogProducts_', 'waProductUrl_', 'waFormatPrice_',
    'waBuildCatalogReplyText_', 'waRememberInterest_', 'waRecallInterest_', 'msgrBuildSmartReply_']
    .forEach((n) => vm.runInContext(fnFrom(botGs, n), ctx));
  return { ctx, sent };
}

const BLACK = { id: 'ABY-1', name: 'Premium Black Abaya', price: 1800, image: '/images/black abaya.jpg', category: 'abaya', fabric: 'Dubai Cherry', sizes: ['50', '52', '54'], stock: '' };
const BUTTERFLY = { id: 'ABY-2', name: 'Butterfly Abaya Set', price: 1350, priceByType: { 'Abaya Only': 799, 'Full Set': 1350, 'Hijab+Niqab': 500 }, image: 'https://images.muslimabaya.com/b.webp', category: 'abaya', fabric: 'Dubai Cherry', sizes: ['52'], stock: 12 };
const CATALOG = [BLACK, BUTTERFLY,
  { id: 'ABY-3', name: 'Butterfly Abaya Set - Back', price: 1350, category: 'abaya', stock: '' },
  { id: 'ABY-4', name: 'Sold Out Abaya', price: 900, category: 'abaya', stock: 0 },
  { id: 'TP-1', name: 'China Popcorn Two-Piece', price: 1000, image: '/images/p.jpg', category: 'premium-two-piece', fabric: 'Popcorn', sizes: ['46', '48'], stock: 18 }];
const cards = (m) => m.message.attachment.payload.elements;

test('"বোরকা এর দাম কি?" gets a row of cards: only that category, in stock, no second photo of a design', () => {
  const { ctx, sent } = setup({ waFetchCatalogProducts_: () => CATALOG });
  const r = ctx.msgrBuildSmartReply_('P1', 'U1', 'বোরকা এর দাম কি?');
  assert.equal(r.specific, true); assert.equal(r.productInterest, true); assert.equal(r.imagesSent, 2);
  assert.equal(sent.length, 1);
  assert.deepEqual(cards(sent[0]).map((e) => e.title), ['Premium Black Abaya', 'Butterfly Abaya Set']);
  assert.equal(cards(sent[0])[0].subtitle, '৳1800 · Dubai Cherry · সাইজ 50-54');
  assert.match(cards(sent[0])[1].subtitle, /^৳799 - ৳1350 /, 'the price of the hijab alone is not the "from" price');
  assert.equal(cards(sent[0])[0].image_url, 'https://muslimabaya.com/images/black%20abaya.jpg');
  assert.deepEqual(cards(sent[0])[0].buttons.map((b) => b.payload || b.url), ['prod_ABY-1', 'https://muslimabaya.com/product/ABY-1']);
  assert.equal(sent[0].message.metadata, 'ma_bot');
  // Asked again at once: no second row of the same cards.
  ctx.msgrBuildSmartReply_('P1', 'U1', 'বোরকার দাম'); assert.equal(sent.length, 1);
});

test('a named design is described in full, and "কটন?" / "সাইজ কত?" after it is about that design', () => {
  const { ctx, sent } = setup({ waFetchCatalogProducts_: () => CATALOG });
  const r = ctx.msgrBuildSmartReply_('P1', 'U1', 'popcorn price koto');
  assert.match(r.text, /China Popcorn[\s\S]*৳1000[\s\S]*Popcorn[\s\S]*46, 48[\s\S]*ঢাকা ৳80[\s\S]*কোন সাইজ/);
  assert.equal(sent.length, 1);
  for (const q of ['কটন?', 'সাইজ কত?', 'লং কতো', 'Ata nibo']) assert.match(ctx.msgrBuildSmartReply_('P1', 'U1', q).text, /China Popcorn/, q);
  assert.equal(sent.length, 1);
  assert.match(ctx.phPickedText_('P1', 'U1', 'prod_ABY-2'), /Full Set: ৳1350/);
  assert.match(ctx.msgrBuildSmartReply_('P1', 'U1', 'কাপড় কেমন').text, /Butterfly/);
  assert.match(ctx.phPickedText_('P1', 'U1', 'prod_gone'), /এখন নেই/);
});

test('the owner\'s live stock switch decides over the catalog', () => {
  const { ctx } = setup({ liveStockOverrides_: () => ({ 'ABY-1': false, 'ABY-4': true }) });
  assert.deepEqual(Array.from(ctx.phAvailable_(CATALOG), (p) => p.id), ['ABY-2', 'ABY-4', 'TP-1']);
});

test('a photo Meta cannot read does not lose the answer: same cards without photos', () => {
  const { ctx, sent } = setup({ waFetchCatalogProducts_: () => CATALOG });
  ctx.UrlFetchApp.fetch = (url, o) => { const p = JSON.parse(o.payload); sent.push(p); const bad = cards(p).some((e) => e.image_url);
    return { getResponseCode: () => (bad ? 400 : 200), getContentText: () => JSON.stringify(bad ? { error: { code: 100, message: 'bad image' } } : { message_id: 'm' }) }; };
  assert.equal(ctx.msgrBuildSmartReply_('P1', 'U1', 'বোরকা এর দাম কি?').imagesSent, 2);
  assert.equal(sent.length, 2); assert.equal(cards(sent[1])[0].image_url, undefined);
});

test('a refused send: the answer falls back to text, the reason is kept without the token, a dead token is renewed once', () => {
  const notes = []; let renewals = 0;
  const { ctx, sent } = setup({ waFetchCatalogProducts_: () => CATALOG, msgrRefreshFromSystemToken_: () => { renewals++; return 'হয়নি'; } });
  ctx.phNoteSend_ = (p, out) => notes.push(out);
  ctx.UrlFetchApp.fetch = () => { sent.push(1); return { getResponseCode: () => 400, getContentText: () => JSON.stringify({ error: { code: 190, message: 'expired tok123' } }) }; };
  const r = ctx.msgrBuildSmartReply_('P1', 'U1', 'বোরকা এর দাম কি?');
  assert.match(r.text, /Premium Black Abaya\nদাম: ৳1800/);
  assert.equal(renewals, 1); assert.match(notes[0].error, /#190/); assert.doesNotMatch(notes[0].error, /tok123/);
  ctx.msgrBuildSmartReply_('P1', 'U2', 'দাম কত'); assert.equal(renewals, 1);
  assert.equal(ctx.msgrPostMessage_('P2', 'U1', {}).code, 'NO_TOKEN');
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

test('from an ad: "price" is answered with that ad\'s design; "other designs" and another category are not', () => {
  const { ctx, sent } = setup({ waFetchCatalogProducts_: () => CATALOG, inboxAdProducts_: (page, psid, stock) => stock.filter((p) => p.id === 'TP-1') });
  const out = ctx.msgrBuildSmartReply_('P1', 'U-ad', 'price');
  assert.match(out.text, /China Popcorn Two-Piece/); assert.match(out.text, /1000/);
  assert.equal(cards(sent[0]).length, 1);
  assert.doesNotMatch(ctx.msgrBuildSmartReply_('P1', 'U-ad2', 'আরও ডিজাইনের দাম কত').text, /^🛍️ China/);
  assert.doesNotMatch(ctx.msgrBuildSmartReply_('P1', 'U-ad3', 'বোরকার দাম কত').text, /China/);
  assert.match(ctx.phPhotoText_('P1', 'U-ad4'), /বিজ্ঞাপন থেকে এসেছেন[\s\S]*China Popcorn/);
});
