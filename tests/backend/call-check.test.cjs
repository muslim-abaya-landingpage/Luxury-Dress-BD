// Website orders need a phone check before they are confirmed, booked or reported as a Purchase.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8').replace(/\r\n/g, '\n');
const code = read('apps-script/Code.gs');
const adm = read('apps-script/AdminOrders.gs');
const sc = read('apps-script/ServerConversions.gs');
const pick = (src, name) => { const m = src.match(new RegExp('^function ' + name + '\\([\\s\\S]*?\\n\\}', 'm')); assert.ok(m, name); return m[0]; };

const COLS = 46;
const NEEDED = ['orderNeedsCallCheck_', 'callCheckRequiredResponse_', 'orderNetworkKey_', 'matchEarlierFakeOrders_', 'fakeMatchLine_',
  'readOnlineOrderTrackingInfo_', 'setOnlineOrderTrackingFlags_', 'maybeSendConfirmedPurchaseCapiForRow_', 'autoCourierOnEditTrigger', 'metaTrackingOff_'];
function setup(order) {
  const rows = [Array(COLS).fill(''), Array(COLS).fill('')];
  rows[0][38] = 'Tracking Client';
  Object.assign(rows[1], { 0: '25-12-2026 20:33:07', 1: 'Rina', 2: '01711111111', 4: 80, 5: 'House 1, Dhaka', 7: '1330', 8: 'MA-1', 9: 'Pending',
    38: JSON.stringify({ v: 2, ip: '1.2.3.4' }) }, order || {});
  const calls = [];
  const sheet = {
    rows, getName: () => 'Online Order', getMaxColumns: () => COLS, getLastRow: () => rows.length, getLastColumn: () => COLS,
    getRange: (r, c, nr = 1, nc = 1) => ({
      getValue: () => rows[r - 1][c - 1], setNumberFormat() {},
      getValues: () => rows.slice(r - 1, r - 1 + nr).map((x) => x.slice(c - 1, c - 1 + nc)),
      setValue: (v) => { rows[r - 1][c - 1] = v; },
      setValues: (vs) => vs.forEach((line, i) => line.forEach((v, j) => { rows[r - 1 + i][c - 1 + j] = v; })),
    }),
  };
  const ctx = {
    console, sheet, calls,
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k === 'META_TRACKING' ? ctx.metaTracking || null : null) }) },
    ONLINE_ORDER_TRACKING_CLIENT_COL: 39, ONLINE_ORDER_TRACKING_CLIENT_HEADER: 'Tracking Client',
    onlineOrderColumn_: (_s, c) => c, readOnlineOrderRows_: (s, r, n, cols) => s.rows.slice(r - 1, r - 1 + n).map((x) => x.slice(0, cols)),
    param_: (e, k) => (e.parameter[k] == null ? '' : e.parameter[k]), getParams_: () => ({}),
    verifyAdminSession_: () => ({ ok: true }), normalizePhone_: (p) => String(p), isOwnTestPhone_: (p) => p === '01551642683',
    isPhoneBlocked_: () => false, admGetSheet_: () => sheet, admFindRow_: () => 2, admIsTestOrderRow_: () => false, admIsTestOrderDataRow_: () => false,
    formatCell_: String, admCartItems_: () => [], admItemLines_: (l) => l, appendAutoCourierNote_: (s, r, n) => { rows[r - 1][16] = (rows[r - 1][16] ? rows[r - 1][16] + ' | ' : '') + n; },
    sendToFacebookCAPI: () => { calls.push('meta'); return { ok: true, code: 'OK' }; }, sendToTikTokCAPI: () => { calls.push('tiktok'); return { ok: true, code: 'OK' }; },
    sendGa4ConfirmedPurchaseForRow_: () => { calls.push('ga4'); return { ok: true, code: 'OK' }; },
    waRecallCtwaClid_: () => null, readOnlineOrderTrackingClient_: () => ({}), purchaseContentsFromCartJson_: () => [],
    isAutoCourierEnabled_: () => true, shouldAutoCourierOnConfirmed_: () => true, designTextToSlotItems_: () => [],
    tryAutoCourierForOrder_: () => { calls.push('parcel'); return { ok: true }; },
    courierApprovalGate_: () => ({ gate: 'proceed' }), courierCodAmount_: () => 1330, buildCourierItemDescription_: () => '',
    steadfastPlaceOrder_: () => { calls.push('parcel'); return { consignment: { tracking_code: 'T', consignment_id: '9' } }; },
  };
  const constants = adm.match(/^var ADM_(?:COL_\w+|LAST_COL|STATUSES|RETURN_RECEIVED_MARKERS) = .*$/gm).join('\n');
  vm.runInNewContext([constants, pick(sc, 'isPurchaseStatus_'), ...NEEDED.map((n) => pick(code, n)),
    ...['admHasParam_', 'admNum_', 'admCellText_', 'admMoneyParam_', 'admRowToOrder_', 'admOrderWithCourier_', 'admReturnReceived_', 'adminOrderUpdate_', 'admRunConfirmedHooks_', 'adminSendCourier_', 'admTellShipped_', 'adminSendCourierCore_'].map((n) => pick(adm, n))].join('\n'), ctx);
  ctx.row = rows[1];
  return ctx;
}
const upd = (c, p) => c.adminOrderUpdate_({ parameter: Object.assign({ OrderId: 'MA-1' }, p) });

test('confirming a website order without the phone check changes nothing and sends nothing', () => {
  const c = setup();
  const before = JSON.stringify(c.row);
  const r = upd(c, { Status: 'Confirmed', Name: 'Changed' });
  assert.equal(r.error, 'CALL_VERIFY_REQUIRED');
  assert.equal(JSON.stringify(c.row), before);
  assert.deepEqual(c.calls, []);
});

test('after the phone check the order is confirmed, reported once and booked; it is not asked again', () => {
  const c = setup();
  assert.equal(upd(c, { Status: 'Confirmed', CallVerified: '1' }).ok, true);
  assert.deepEqual(c.calls, ['ga4', 'meta', 'tiktok', 'parcel']);
  assert.ok(JSON.parse(c.row[38]).pv > 0);
  assert.equal(JSON.parse(c.row[38]).ip, '1.2.3.4');
  assert.equal(upd(c, { Status: 'Shipped' }).ok, true);
  assert.equal(c.calls.filter((x) => x === 'meta').length, 1);
});

test('cancel, fake, notes and orders typed by staff need no phone check', () => {
  for (const s of ['Cancelled', 'Fake', 'Pending']) assert.equal(upd(setup(), { Status: s }).ok, true, s);
  assert.equal(upd(setup(), { AdminNote: 'x' }).ok, true);
  const staff = setup({ 38: '' });
  assert.equal(upd(staff, { Status: 'Confirmed' }).ok, true);
  assert.ok(staff.calls.includes('meta'));
});

test('orders already reported before this rule keep working', () => {
  const c = setup({ 9: 'Confirmed', 16: 'CAPI_OK | META_PURCHASE_SENT | TIKTOK_PURCHASE_SENT' });
  assert.equal(upd(c, { Status: 'Shipped' }).ok, true);
  assert.equal(c.calls.includes('meta'), false);
});

test('confirmed directly in the sheet: no Purchase and no parcel until the check; delivery counts as proof', () => {
  const c = setup({ 9: 'Confirmed' });
  c.autoCourierOnEditTrigger({ range: { getSheet: () => c.sheet, getColumn: () => 10, getNumRows: () => 1, getNumColumns: () => 1, getValue: () => 'Confirmed', getRow: () => 2 } });
  assert.deepEqual(c.calls, []);
  assert.match(c.row[16], /CALL_CHECK_WAIT/);
  assert.equal(upd(c, { Status: 'Confirmed', CallVerified: '1' }).ok, true);
  assert.ok(c.calls.includes('meta') && c.calls.includes('parcel'));
  const d = setup({ 9: 'Delivered' });
  assert.equal(d.maybeSendConfirmedPurchaseCapiForRow_(d.sheet, 2).code, 'SENT');
});

test('booking a courier from the admin asks for the same check', () => {
  const c = setup();
  assert.equal(c.adminSendCourier_({ parameter: { OrderId: 'MA-1' } }).error, 'CALL_VERIFY_REQUIRED');
  assert.deepEqual(c.calls, []);
  assert.equal(c.adminSendCourier_({ parameter: { OrderId: 'MA-1', CallVerified: '1' } }).ok, true);
  assert.deepEqual(c.calls, ['parcel']);
  assert.ok(JSON.parse(c.row[38]).pv > 0);
});

test('network key: IPv6 by /64 in either spelling, IPv4 whole', () => {
  const k = setup().orderNetworkKey_;
  assert.equal(k('2001:db8:1:ca1::4d0:92'), k('2001:db8:1:ca1:0:0:4:360'));
  assert.notEqual(k('2001:db8:1:ca1::1'), k('2001:db8:1:ca2::1'));
  assert.equal(k('2001:db8::1'), '2001:db8:0:0');
  assert.equal(k('103.1.2.3'), '103.1.2.3');
  for (const bad of ['', null, '::ffff:1.2.3.4', 'abc']) assert.equal(k(bad), '', String(bad));
});

test('a new order from the network or browser of earlier fakes is marked; normal cancels and own numbers are not', () => {
  const c = setup();
  const row = (id, status, info, note, phone) => { const r = Array(COLS).fill(''); r[2] = phone || '01700000000'; r[8] = id; r[9] = status; r[38] = JSON.stringify(info); r[39] = note || ''; return r; };
  c.sheet.rows.length = 1;
  c.sheet.rows.push(
    row('F1', 'Fake', { ip: '2001:db8:1:ca1::4d0:34' }), row('F2', 'Cancelled', { ip: '2001:db8:1:ca1::4:360' }, '[কারণ: ক্রেতা অর্ডার করেননি (Fraud)]'),
    row('C1', 'Cancelled', { ip: '2001:db8:1:ca1::9' }, '[কারণ: সাইজ মেলেনি]'), row('T1', 'Fake', { ip: '2001:db8:1:ca1::9' }, '', '01551642683'),
    row('N', 'Pending', { v: 2, ip: '2001:db8:1:ca1:0:0:4d0:92', x: 'v.1' }), row('Z', 'Pending', { v: 2, ip: '103.1.1.1', x: 'v.1' }));
  assert.match(c.fakeMatchLine_(c.sheet, 6, 'N'), /একই নেটওয়ার্ক\): F1, F2 —/);
  assert.equal(c.fakeMatchLine_(c.sheet, 7, 'Z'), '');
  c.sheet.rows[5][9] = 'Fake';
  assert.match(c.fakeMatchLine_(c.sheet, 7, 'Z'), /একই ব্রাউজার\): N —/);
});

test('every admin page asks through the shared call() and retries once', () => {
  const api = read('admin-api.js');
  assert.match(api, /res\.error === "CALL_VERIFY_REQUIRED" && params\.CallVerified !== "1"/);
  assert.match(api, /Object\.assign\(\{\}, params, \{ CallVerified: "1" \}\)/);
});

test('Meta switched off: the sale still reaches TikTok, Google and the courier, and Meta gets it after switching on', () => {
  const c = setup();
  c.metaTracking = 'off';
  assert.equal(upd(c, { Status: 'Confirmed', CallVerified: '1' }).ok, true);
  assert.ok(!c.calls.includes('meta'));
  assert.ok(c.calls.includes('tiktok') && c.calls.includes('ga4') && c.calls.includes('parcel'));
  assert.ok(!/CAPI/.test(String(c.row[16])), 'no failure or success note');
  c.calls.length = 0;
  c.metaTracking = 'on';
  c.maybeSendConfirmedPurchaseCapiForRow_(c.sheet, 2);
  assert.equal(c.calls.filter((x) => x === 'meta').length, 1);
});

test('OnlyIfNotSent: an order already with a courier is not cancelled and nothing is written', () => {
  for (const sent of [{ 10: 'T1' }, { 11: '9' }, { 12: 'in_review' }, { 9: 'Shipped' }, { 9: 'Delivered' }]) {
    const c = setup(sent);
    const before = JSON.stringify(c.row);
    assert.equal(upd(c, { Status: 'Cancelled', AdminNote: 'x', OnlyIfNotSent: '1' }).error, 'ORDER_WITH_COURIER');
    assert.equal(JSON.stringify(c.row), before);
  }
  const unsent = setup();
  assert.equal(upd(unsent, { Status: 'Cancelled', OnlyIfNotSent: '1' }).ok, true);
  assert.equal(unsent.row[9], 'Cancelled');
  const returned = setup({ 9: 'Shipped', 10: 'T1' }); // recording a returned parcel still works
  assert.equal(upd(returned, { Status: 'Cancelled' }).ok, true);
  assert.equal(returned.row[9], 'Cancelled');
});

test('No Response is an open status: no phone check, no Purchase, no parcel', () => {
  const c = setup();
  const r = upd(c, { Status: 'No Response' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(c.row[9], 'No Response');
  assert.deepEqual(c.calls, []);
  assert.equal(upd(c, { Status: 'Confirmed' }).error, 'CALL_VERIFY_REQUIRED');
});
