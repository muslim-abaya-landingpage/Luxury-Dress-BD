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
