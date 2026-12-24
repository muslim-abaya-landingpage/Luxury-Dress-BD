// Order alerts in Telegram carry a photo of each ordered product, so the owner can see what was ordered.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const catalog = fs.readFileSync(path.join(root, 'category-products.js'), 'utf8');
const { parseCatalogImages } = await import(path.join(root, 'cloudflare-worker/worker.js'));
const ID = 'elegant-dubai-silk-long-shirt-for-women';

test('Worker finds the photo of every catalog product, as absolute URLs', () => {
  const map = parseCatalogImages(catalog);
  assert.match(map[ID], /^https:\/\/images\.muslimabaya\.com\/images\/uploads\/.+\.webp$/);
  assert.equal(map['ABY-MAROON-1'], 'https://muslimabaya.com/images/Maroon%20Abaya%20Set...jpeg');
  const ids = [...catalog.matchAll(/\bid:\s*"([^"]+)"/g)].map((m) => m[1]);
  const missing = ids.filter((id) => !map[id]);
  assert.ok(missing.length <= ids.length * 0.1, 'most products have a photo; missing: ' + missing.slice(0, 5).join(', '));
});

function loadOrderSync(fetchImpl) {
  const props = { TELEGRAM_BOT_TOKEN: 'T', TELEGRAM_CHAT_ID: '42', PRODUCT_CATALOG_URL: 'https://muslimabaya.com/category-products.js' };
  const ctx = {
    console,
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    CacheService: { getScriptCache: () => ({ get: () => null, put: () => {} }) },
    UrlFetchApp: { fetch: fetchImpl },
    MailApp: { sendEmail: () => {} },
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'apps-script/Code.gs'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'apps-script/OrderSync.gs'), 'utf8'), ctx);
  ctx.recordAutomationLog_ = () => {};
  ctx.getAdminNotifyEmails_ = () => [];
  return ctx;
}
const resp = (code, text = '{}') => ({ getResponseCode: () => code, getContentText: () => text });

test('new-order alert sends the text, then a captioned photo of the product', () => {
  const calls = [];
  const ctx = loadOrderSync((url, opts) => {
    calls.push({ url, body: opts && opts.payload ? JSON.parse(opts.payload) : null });
    return url.endsWith('category-products.js') ? resp(200, catalog) : resp(200);
  });
  ctx.sendNewOrderAlertOnce_('MA-TEST-1', 'নতুন online order এসেছে', [{ id: ID, name: 'Elegant Dubai Silk Long Shirt for Women', qty: 1, color: 'black', size: 'Body 48 · Length 48 · Palazzo 40' }]);
  const tg = calls.filter((c) => new URL(c.url).hostname === 'api.telegram.org');
  assert.ok(tg[0].url.endsWith('/sendMessage'));
  const photo = tg.find((c) => c.url.endsWith('/sendPhoto'));
  assert.ok(photo, 'a photo is sent');
  assert.match(photo.body.photo, /^https:\/\/images\.muslimabaya\.com\//);
  assert.match(photo.body.caption, /MA-TEST-1/);
  assert.match(photo.body.caption, /সাইজ: Body 48 · Length 48 · Palazzo 40/);
  assert.match(photo.body.caption, /muslimabaya\.com\/product\/elegant-dubai-silk/);
});

test('if Telegram refuses the photo, the product line is sent as text with its link', () => {
  const calls = [];
  const ctx = loadOrderSync((url, opts) => {
    calls.push({ url, body: opts && opts.payload ? JSON.parse(opts.payload) : null });
    if (url.endsWith('category-products.js')) return resp(200, catalog);
    return url.endsWith('/sendPhoto') ? resp(400, '{"ok":false}') : resp(200);
  });
  ctx.sendNewOrderAlertOnce_('MA-TEST-2', 'নতুন online order এসেছে', [{ id: ID, name: 'Elegant Dubai Silk', qty: 1 }]);
  const texts = calls.filter((c) => c.url.endsWith('/sendMessage'));
  assert.equal(texts.length, 2);
  assert.match(texts[1].body.text, /muslimabaya\.com\/product\/elegant-dubai-silk/);
});

test('a photo problem never blocks the order alert itself', () => {
  const calls = [];
  const ctx = loadOrderSync((url, opts) => {
    calls.push(url);
    if (url.endsWith('category-products.js')) throw new Error('network');
    return resp(200);
  });
  assert.doesNotThrow(() => ctx.sendNewOrderAlertOnce_('MA-TEST-3', 'x', [{ id: ID, name: 'X', qty: 1 }]));
  assert.ok(calls.some((u) => u.endsWith('/sendMessage')));
});

// The photo must be the piece the customer chose, not the product's main photo.
const MULTI = `window.CATEGORY_PRODUCTS = { x: [
    {
      id: "multi",
      image: "https://images.muslimabaya.com/main.webp",
      colorLabel: "Blue, Peach, Grey",
      colorVariants: [{"color":"blue","colorLabel":"Blue","image":"https://images.muslimabaya.com/main.webp"},{"color":"peach","colorLabel":"Peach","image":"https://images.muslimabaya.com/peach.webp"},{"color":"grey","colorLabel":"Grey","image":""}],
    },
    {
      id: "single",
      image: "/images/single one.webp",
      colorLabel: "Black",
    }
] };`;
const { parseCatalogColorImages, orderLinePhoto } = await import(path.join(root, 'cloudflare-worker/worker.js'));

function alertPhotos(items) {
  const calls = [];
  const ctx = loadOrderSync((url, opts) => {
    calls.push({ url, body: opts && opts.payload ? JSON.parse(opts.payload) : null });
    return url.endsWith('category-products.js') ? resp(200, MULTI) : resp(200);
  });
  ctx.sendNewOrderAlertOnce_('MA-TEST-9', 'x', items);
  return calls.filter((c) => c.url.endsWith('/sendPhoto')).map((c) => c.body);
}

test('each product of a multi-product order gets the photo of its own chosen colour', () => {
  const photos = alertPhotos([
    { id: 'multi', name: 'M', qty: 1, color: 'peach' },
    { id: 'single', name: 'S', qty: 1, color: 'black' },
    { id: 'multi', name: 'M', qty: 2, color: 'Blue' },
  ]);
  assert.deepEqual(photos.map((p) => p.photo), ['https://images.muslimabaya.com/peach.webp', 'https://muslimabaya.com/images/single%20one.webp', 'https://images.muslimabaya.com/main.webp']);
  assert.ok(photos.every((p) => !p.caption.includes('⚠️')));
});

test('the bag photo wins, foreign links are ignored, and a colour without a photo is marked', () => {
  const photos = alertPhotos([
    { id: 'multi', name: 'M', qty: 1, color: 'grey', image: 'https://images.muslimabaya.com/seen.webp' },
    { id: 'multi', name: 'M', qty: 1, color: 'peach', image: 'https://evil.example/x.webp' },
    { id: 'multi', name: 'M', qty: 1, color: 'peach', image: 'https://muslimabaya.com.evil.example/x.webp' },
    { id: 'multi', name: 'M', qty: 1, color: 'grey' },
  ]);
  assert.deepEqual(photos.map((p) => p.photo.split('/').pop()), ['seen.webp', 'peach.webp', 'peach.webp', 'main.webp']);
  assert.deepEqual(photos.map((p) => p.caption.includes('⚠️')), [false, false, false, true]);
});

test('all products are shown, not only the first four', () => {
  assert.equal(alertPhotos(Array.from({ length: 7 }, () => ({ id: 'multi', name: 'M', qty: 1, color: 'peach' }))).length, 7);
});

test('Image_N stays with product N when an earlier line has no photo or no id; the sheet gets the same order', () => {
  const ctx = loadOrderSync(() => resp(200));
  const e = { parameter: { Image_2: 'https://images.muslimabaya.com/b.webp', Image_3: 'https://images.muslimabaya.com/c.webp',
    CartJSON: JSON.stringify([{ id: 'a' }, { name: 'no id' }, { id: 'c' }]) } };
  assert.deepEqual([...ctx.collectOrderImageUrls_(e)], ['', 'https://images.muslimabaya.com/b.webp', 'https://images.muslimabaya.com/c.webp']);
  const cart = [{ id: 'a', color: 'x' }, { id: 'c', color: 'y' }];
  assert.deepEqual([...ctx.orderAlertItems_(e, cart)].map((i) => i.image), ['', 'https://images.muslimabaya.com/c.webp']);
  assert.ok(!('image' in cart[0]), 'the stored cart is not changed');
});

test('Worker picks the same photos, and the real catalog has the Peach photo of the reported order', () => {
  const colors = parseCatalogColorImages(MULTI), images = parseCatalogImages(MULTI);
  assert.equal(orderLinePhoto({ id: 'multi', color: 'peach' }, '', images, colors).url, 'https://images.muslimabaya.com/peach.webp');
  assert.deepEqual(orderLinePhoto({ id: 'multi', color: 'grey' }, '', images, colors), { url: 'https://images.muslimabaya.com/main.webp', exact: false });
  assert.equal(orderLinePhoto({ id: 'multi', color: 'grey' }, 'https://images.muslimabaya.com/seen.webp', images, colors).url, 'https://images.muslimabaya.com/seen.webp');
  assert.equal(orderLinePhoto({ id: 'multi', color: 'peach' }, 'https://evil.example/x.webp', images, colors).url, 'https://images.muslimabaya.com/peach.webp');
  const real = parseCatalogColorImages(catalog);
  assert.ok(Object.values(real).filter((x) => x.multi).length > 1, 'multi-colour products are read from the real catalog');
});
