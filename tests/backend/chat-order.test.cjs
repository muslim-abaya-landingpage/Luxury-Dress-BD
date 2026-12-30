// ChatOrder.gs: a summary the shop sends in a chat becomes one Pending order, or a clear reason why not.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path'); const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '../..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

const SHOP = `window.CATEGORY_PRODUCTS = { abaya: [{ id: 'ABY-BUTTERFLY-13', name: 'Butterfly Abaya Set', price: 1350, priceByType: { 'Abaya Only': 799, 'Full Set': 1350 }, sizes: ['50', '52', '54'] }],
  kurti: [{ id: 'KURTI-02', name: 'Elegant Grey Leaf Print Kurti', price: 250, sizes: ['38', '40'] }],
  two: [{ id: 'linen-set', name: 'Premium Linen Floral Set', price: 760, sizes: ['42 (Free size)'], colorVariants: [{ colorLabel: 'Red' }, { colorLabel: 'Maroon' }] }] };`;
function world(rows = []) {
  const cache = {}, props = {}, made = [], tg = [];
  const ctx = { console, WA_CHANNEL_ID_: 'whatsapp',
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] || null, put: (k, v) => { cache[k] = v; }, remove: (k) => { delete cache[k]; } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200, getContentText: () => SHOP }) },
    opsDeliverySettings_: () => ({ dhaka: 80, outside: 150, freeQty: 3 }),
    normalizePhone_: (v) => String(v).replace(/\D/g, '').replace(/^880/, '0'), recordAutomationLog_() {},
    admGetSheet_: () => ({}), admReadHistory_: () => rows, sendTelegramText_: (m) => { tg.push(m); return { ok: true }; },
    admOrderCreate_: (e, by) => { made.push({ ...e.parameter, by }); return { ok: true, orderId: 'MA-20261230-1111', total: 1 }; } };
  vm.createContext(ctx);
  for (const f of ['ChatOrderCore.gs', 'OrderTrack.gs', 'ChatOrder.gs']) vm.runInContext(read('apps-script/' + f), ctx);
  return { ctx, made, tg, sent: (t, page = 'whatsapp') => ctx.chatOrderFromSent_(page, t, 'Admin'), staff: (t) => ctx.chatOrderFromStaff_(t, 'WhatsApp 01551642683') };
}
const summary = (more = 'KURTI-02, সাইজ ৪০, ২ পিস', total = '৫৮০') => 'নাম: সুমি আক্তার\nমোবাইল: 01711111111\nঠিকানা: বাসা ৫, মিরপুর ১০, ঢাকা\nপণ্য: ' + more + '\nমোট: ' + total + ' টাকা';
const stamp = (hoursAgo) => { const d = new Date(Date.now() + 6 * 3600000 - hoursAgo * 3600000).toISOString(); return d.slice(8, 10) + '-' + d.slice(5, 7) + '-' + d.slice(0, 4) + ' ' + d.slice(11, 19); };
const row = (hoursAgo, status) => { const r = Array(13).fill(''); r[0] = stamp(hoursAgo); r[2] = '01711111111'; r[7] = '580'; r[8] = 'MA-1'; r[9] = status; return r; };

test('the generated copy is the same reader as the Create Order page', () => {
  execFileSync(process.execPath, [path.join(root, 'scripts/build-chat-order-core.mjs'), '--check']);
});
test('a complete summary makes one Pending order with the exact money, and tells the owner', () => {
  const w = world(), res = w.sent(summary());
  assert.equal(res.ok, true, res.message); assert.equal(w.made.length, 1); assert.equal(w.tg.length, 1);
  const o = w.made[0];
  assert.deepEqual([o.Name, o.Phone, o.District, o.Charge, o.Discount, o.Advance, o.Status, o.Source], ['সুমি আক্তার', '01711111111', 'ঢাকা', 80, 0, 0, 'Pending', 'WhatsApp']);
  assert.deepEqual(JSON.parse(o.ItemsJSON), [{ id: 'KURTI-02', name: 'Elegant Grey Leaf Print Kurti', type: '', size: '40', category: 'kurti', price: 250, qty: 2 }]);
  assert.equal(w.sent(summary()).ok, false); assert.equal(w.made.length, 1); // sent twice
  const fb = world(); fb.sent(summary(), '381729145014885'); assert.equal(fb.made[0].Source, 'Facebook');
});
test('the total decides the type; discount, advance and a written charge are used', () => {
  const w = world(); assert.ok(w.sent(summary('ABY-BUTTERFLY-13 সাইজ ৫২', '৮৭৯')).ok);
  assert.equal(JSON.parse(w.made[0].ItemsJSON)[0].type, 'Abaya Only');
  const d = world(); const r = d.sent('নাম: রিমা\nমোবাইল: 01711111111\nঠিকানা: গ্রাম রামপুর, ফেনী সদর, ফেনী\nপণ্য: linen-set\nকালার: লাল\nডেলিভারি চার্জ: ১২০\nছাড়: ৬০\nঅগ্রিম: ২০০\nসর্বমোট: ৮২০');
  assert.ok(r.ok, r.message); assert.deepEqual([d.made[0].Charge, d.made[0].Discount, d.made[0].Advance], [120, 60, 200]);
  assert.match(JSON.parse(d.made[0].ItemsJSON)[0].name, /\[Color: Red\]$/);
  const own = world(); assert.ok(own.sent(summary('KURTI-02 সাইজ ৪০\nদাম: ২০০', '২৮০')).ok); assert.equal(JSON.parse(own.made[0].ItemsJSON)[0].price, 200);
});
test('anything unclear makes no order and says what to correct', () => {
  for (const [text, why] of [[summary(undefined, '৬৮০'), /মোট মিলছে না/], [summary('KURTI-02'), /সাইজ লেখা নেই/], [summary('linen-set', '৮৪০'), /রং/], [summary('কালো কুর্তি ৪০'), /কোড/],
    ['মোবাইল: 01711111111\nঠিকানা: বাসা ৫, মিরপুর ১০, ঢাকা\nপণ্য: KURTI-02 সাইজ ৪০\nমোট: ৩৩০', /নাম/]]) {
    const w = world(), r = w.sent(text); assert.equal(r.ok, false); assert.match(r.message, why); assert.equal(w.made.length, 0); assert.equal(w.tg.length, 1);
  }
});
test('ordinary replies, blank forms and messages about an existing order are left alone, silently', () => {
  for (const t of ['জি আপু, KURTI-02 এর দাম ২৫০ টাকা, মোট ৩৩০ টাকা হবে', 'অর্ডার করতে নাম:\nমোবাইল:\nঠিকানা:\nলিখে পাঠান। মোট বিল পরে জানাব। কল: 01971642683', 'অর্ডার আইডি: MA-20261230-1234\n' + summary()]) {
    const w = world(); assert.equal(w.sent(t), null); assert.equal(w.tg.length, 0); assert.equal(w.made.length, 0);
  }
});
test('a phone with an order in the last 48 hours gets no second one; older or cancelled ones do not block', () => {
  const w = world([row(5, 'Pending')]); assert.match(w.sent(summary()).message, /MA-1/); assert.equal(w.made.length, 0);
  assert.ok(world([row(5, 'Cancelled')]).sent(summary()).ok); assert.ok(world([row(60, 'Delivered')]).sent(summary()).ok);
});
test('staff phone: a copied summary is an order, other words are not, and it can be switched off', () => {
  const w = world(); assert.equal(w.staff('hi'), null);
  assert.ok(w.staff('[4:10 PM, 12/30/2026] Muslim Abaya: ' + summary()).ok); assert.equal(w.made[0].Phone, '01711111111');
  const off = world(); off.staff('AUTO ORDER OFF'); assert.equal(off.staff(summary()), null); assert.equal(off.sent(summary()), null); off.staff('auto order on'); assert.ok(off.sent(summary()).ok);
});
test('a failure inside never breaks sending the message', () => {
  const w = world(); w.ctx.UrlFetchApp.fetch = () => { throw new Error('down'); };
  assert.equal(w.sent(summary()).ok, false);
});
