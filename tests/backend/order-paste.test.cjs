// admin-order-paste.js: one pasted WhatsApp message → order fields. All people and numbers here are invented.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path'); const vm = require('node:vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8');
const box = {}; box.window = box; vm.createContext(box);
for (const f of ['checkout-locations-data.js', 'checkout-location-labels.js', 'admin-order-paste.js']) vm.runInContext(read(f), box);
const P = box.MaOrderPaste;
const catalog = [
  { p: { id: 'ABY-BUTTERFLY-13', name: 'Butterfly Abaya Set', price: 1350, priceByType: { 'Abaya Only': 799, 'Full Set': 1350 }, sizes: ['50', '52', '54'] } },
  { p: { id: 'premium-linen-floral-two-piece', name: "Premium Linen Floral Women's Two-Piece Set", price: 760, sizes: ['42 (Free size)'], colorVariants: ['Red', 'Maroon', 'Navy Blue & White'] } },
  { p: { id: 'KURTI-05', name: 'Light Pink Floral Kurti', price: 250, sizes: ['38', '40'] } },
];
const ctx = { catalog, coloursOf: (p) => (p.colorVariants || []).map((label) => ({ label })), places: P.buildPlaces(box.CHECKOUT_DISTRICTS, box.CHECKOUT_UPAZILAS_BY_DISTRICT, box.CHECKOUT_UPAZILA_BN_TO_EN) };
const go = (t) => JSON.parse(JSON.stringify(P.parse(t, ctx)));
const pick = (r) => [r.name, r.phone, r.address, r.district];

test('labelled message, Bangla digits, address over several lines', () => {
  assert.deepEqual(pick(go('নাম: সুমি আক্তার\nমোবাইল: ০১৭১১-১১১১১১\nঠিকানা: বাসা ৫, রোড ৩\nমিরপুর ১০, ঢাকা\nসাইজ ৫২')), ['সুমি আক্তার', '01711111111', 'বাসা ৫, রোড ৩, মিরপুর ১০, ঢাকা', 'ঢাকা']);
  assert.deepEqual(pick(go('নামঃ রহিমা\nঠিকানাঃ গ্রাম পূর্বপাড়া, থানা- দাউদকান্দি, জেলা- কুমিল্লা\nমোবাইলঃ 01811111111')).slice(0, 2).concat(go('জেলাঃ কুমিল্লা 01811111111').district), ['রহিমা', '01811111111', 'কুমিল্লা'].map((x) => x.normalize('NFC')));
});
test('no labels: name, phone and address in any usual order, one line or many', () => {
  assert.deepEqual(pick(go('Sumi Akter, 01711111111, House 5 Road 2, Agrabad, Chittagong')), ['Sumi Akter', '01711111111', 'House 5 Road 2, Agrabad, Chittagong', 'চট্টগ্রাম']);
  assert.equal(go('বাড়ি ১২, রোড ৫, বনশ্রী, ঢাকা\nনাজমা বেগম\n০১৭১১ ১১১ ১১১').name, 'নাজমা বেগম');
  assert.equal(go('Name: Nusrat Mobile: +880 1911-222333 Address: Vill Kapasia, Gazipur, Dhaka').phone, '01911222333');
});
test('copied chat: the "[time] number:" part is removed and gives the phone', () => {
  assert.deepEqual(pick(go('[4:10 PM, 12/30/2026] +880 1711-111111: নাম সুমি\n[4:11 PM, 12/30/2026] +880 1711-111111: ঠিকানা সাভার বাজার রোড, ঢাকা')), ['সুমি', '01711111111', 'সাভার বাজার রোড, ঢাকা', 'ঢাকা']);
});
test('district: division last, road names ignored, unclear places are asked about, never guessed', () => {
  const d = (t) => go('01711111111\n' + t);
  assert.equal(d('House 3, Gazipur, Dhaka').district, box.CHECKOUT_DISTRICTS[1].bn);
  assert.equal(d('মিরপুর, কুষ্টিয়া').district, box.CHECKOUT_DISTRICTS.find((x) => x.en === 'Kushtia').bn);
  assert.equal(d('বাসা ৩, গাবতলী').district, ''); assert.equal(d('বাসা ৩, গাবতলী').doubts.length, 1);
  assert.equal(d('কালীগঞ্জ বাজার').district, '');
  assert.equal(d('House 4 (Outside Dhaka)').zone, 'outside'); assert.equal(d('House 4 (Outside Dhaka)').district, '');
});
test('product by link, SKU or name with size, colour, type and pieces; the price is always the catalogue one', () => {
  const a = go('Butterfly Abaya Set নিব, শুধু আবায়া only, সাইজ ৫২, ২ পিস, দাম ৭০০ টাকা\n01711111111').items[0];
  assert.deepEqual([a.index, a.size, a.qty, a.type, a.price], [0, '52', 2, 'Abaya Only', 799]);
  assert.ok(a.doubts.some((x) => x.includes('700')));
  const b = go('https://muslimabaya.com/product/premium-linen-floral-two-piece?x=1\nকালার: লাল\n01711111111').items[0];
  assert.deepEqual([b.index, b.colour, b.size, b.price], [1, 'Red', '42 (Free size)', 760]);
  assert.equal(go('premium-linen-floral-two-piece 01711111111').items[0].needColour, true);
  const two = go('Butterfly Abaya Set ৫২ ও KURTI-05 ৩৮\n01711111111').items;
  assert.deepEqual(two.map((x) => [x.index, x.size]), [[0, '52'], [2, '38']]);
});
test('no product named: nothing is invented, but the size and pieces are kept for the picker', () => {
  const r = go('Jui\n01711111111\nদিনাজপুর সদর\n2 pcs black 54 size');
  assert.equal(r.items.length, 0); assert.deepEqual([r.loose.size, r.loose.qty], ['54', 2]);
});
test('an address alone is not treated as a full message; claims of advance and website orders are flagged', () => {
  assert.equal(go('মিরপুর ১০, ঢাকা').full, false);
  assert.equal(go('01711111111 অগ্রিম: ২০০').advance, 200);
  assert.equal(go('অর্ডার আইডি: MA-20261230-1234\nমোবাইল: 01711111111').siteOrder, true);
});
test('page rule: shipping is free from the set number of pieces, otherwise by district', () => {
  const m = { module: { exports: {} } }; m.globalThis = m; vm.createContext(m); vm.runInContext(read('admin-order-new.js'), m);
  const N = m.module.exports, D = [{ bn: 'ঢাকা', en: 'Dhaka', fee: 80 }, { bn: 'ফেনী', en: 'Feni', fee: 150 }], set = { freeQty: 3 };
  assert.deepEqual([N.autoCharge('ঢাকা', '', 1, D, set), N.autoCharge('ফেনী', '', 2, D, set), N.autoCharge('ফেনী', '', 3, D, set), N.autoCharge('', 'dhaka', 1, D, set), N.autoCharge('', '', 1, D, { freeQty: 0 })], [80, 150, 0, 80, 150]);
});
test('a name that is also an area (শ্যামলী, বনানী) above the number is the name; a district there is not', () => {
  const tail = '\n01711111111\nSize- 44\nবাসা ৪/১সি, সেনপাড়া\nমিরপুর ১০\nTotal = 980 taka';
  const r = go('শ্যামলী' + tail);
  assert.deepEqual(pick(r), ['শ্যামলী', '01711111111', 'বাসা ৪/১সি, সেনপাড়া, মিরপুর ১০', 'ঢাকা']); assert.equal(r.total, 980);
  assert.equal(go('ফেনী' + tail).name, '');
  assert.equal(go('শ্যামলী\n01711111111').name, '');
});
