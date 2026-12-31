/**
 * Partial delivery (the customer kept some of the items): the courier only says "partial", not what was kept nor how
 * much was paid. Such an order stays Shipped and is not counted as a sale until staff enter both on
 * Courier → Returned parcels (AdminPartialDeliverySave). Then the order total, quantity, cart and stock follow what was
 * really sold, the order becomes Delivered (or Cancelled when nothing was kept, with only the money really paid as its total), and the order as it was is kept in the "Partial Deliveries" sheet.
 */
var PARTIAL_SHEET_ = 'Partial Deliveries';
var PARTIAL_HEADERS_ = ['Time', 'Order ID', 'Old Total', 'Collected', 'New Total', 'Old Qty', 'Kept Qty', 'Old Status', 'Old CartJSON', 'Kept', 'By', 'State'];

function partialIsCourier_(courierStatus) { return /partial/i.test(String(courierStatus || '')); }

/** Order IDs already settled. */
function partialSettled_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PARTIAL_SHEET_), done = {};
  if (!sh || sh.getLastRow() < 2) return done;
  sh.getRange(2, 1, sh.getLastRow() - 1, 12).getValues().forEach(function (r) { if (String(r[11]) === 'DONE') done[String(r[1]).trim()] = true; });
  return done;
}

/** Order IDs settled with nothing kept: the whole parcel comes back, only the money paid counts. */
function partialRefused_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PARTIAL_SHEET_), out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 12).getValues().forEach(function (r) { if (String(r[11]) === 'DONE' && Number(r[6]) === 0) out[String(r[1]).trim()] = true; });
  return out;
}

function partialCart_(cell) {
  var list = [];
  try { list = JSON.parse(String(cell || '').trim() || '[]'); } catch (err) {}
  return (Array.isArray(list) ? list : []).filter(function (it) { return it && (parseInt(it.qty, 10) || 0) > 0; });
}

/** Lines for the form. */
function partialLines_(cell) {
  return partialCart_(cell).map(function (it) {
    return { name: String(it.name || it.id || '').slice(0, 160), size: String(it.size || '').slice(0, 80), qty: parseInt(it.qty, 10), price: Number(it.price) || 0 };
  });
}

/** Pure: splits a cart by the kept quantities. Throws a CODE when they do not fit. */
function partialSplit_(cart, kept) {
  if (!Array.isArray(kept) || kept.length !== cart.length) throw new Error('INVALID_KEPT');
  var out = { kept: [], returned: [], keptQty: 0, returnedQty: 0 };
  cart.forEach(function (it, i) {
    var all = parseInt(it.qty, 10), k = Number(kept[i]);
    if (Math.floor(k) !== k || k < 0 || k > all) throw new Error('INVALID_KEPT');
    if (k > 0) out.kept.push(Object.assign({}, it, { qty: k }));
    if (all - k > 0) out.returned.push(Object.assign({}, it, { qty: all - k }));
    out.keptQty += k; out.returnedQty += all - k;
  });
  return out;
}

/** Kept items become sold; the others go back to stock (they were reserved for this order). */
function partialStock_(sheet, row, orderId, cart, split) {
  var cell = sheet.getRange(row, onlineOrderColumn_(sheet, 36)), stage = String(cell.getValue() || '').trim().toUpperCase();
  if (!stage || stage === 'LEGACY_SKIPPED') return 'LEGACY';
  if (stage === 'RESERVED') {
    assertStockRequirementsReserved_(reservedStockRequirements_(cart, ensureStockVariantsSheet_().getDataRange().getValues()));
    finalizeSoldStockForOrderItems_(split.kept, orderId, 'partial-delivery');
    if (split.returned.length) releaseStockForOrderItems_(split.returned, orderId, 'partial-delivery');
  } else if (stage === 'SOLD') {
    // Counted as fully sold before this page existed: the usual rule for goods that come back after a sale.
    if (split.returned.length) appendStockLedger_({ productId: '', variant: '', changeType: 'RETURN_REVIEW_NEEDED', reason: 'আংশিক ডেলিভারি — ' + split.returnedQty + ' পিস ফেরত; আগে পুরো অর্ডার SOLD ধরা ছিল, স্টক ম্যানুয়ালি যোগ করুন', orderId: orderId, admin: 'system' });
    return 'REVIEW';
  } else {
    finalizeSoldDirectStockForOrderItems_(split.kept, orderId, 'partial-delivery');
  }
  cell.setValue('SOLD');
  return 'OK';
}

function adminPartialDeliverySave_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var orderId = String(param_(e, 'OrderId') || '').trim();
  var rawAmount = String(param_(e, 'Collected') || '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(rawAmount) || Number(rawAmount) > 1000000) return { ok: false, error: 'INVALID_AMOUNT', message: 'কাস্টমার কত টাকা দিয়েছে, সঠিক সংখ্যা দিন।' };
  var collected = Number(rawAmount), kept;
  try { kept = JSON.parse(String(param_(e, 'Kept') || '[]')); } catch (err) { kept = null; }
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    SpreadsheetApp.flush();
    var sheet = admGetSheet_(), row = admFindRow_(sheet, orderId);
    if (!row) return { ok: false, error: 'NOT_FOUND', message: 'অর্ডার পাওয়া যায়নি।' };
    var vals = readOnlineOrderRows_(sheet, row, 1, ADM_LAST_COL)[0];
    if (!partialIsCourier_(vals[12])) return { ok: false, error: 'NOT_PARTIAL', message: 'কুরিয়ার এই অর্ডারকে আংশিক ডেলিভারি দেখায়নি।' };
    if (/cancel|return|fake/i.test(String(vals[9] || ''))) return { ok: false, error: 'ORDER_CLOSED', message: 'অর্ডারটি বাতিল/Fake করা আছে।' };
    if (partialSettled_()[orderId]) return { ok: false, error: 'ALREADY_SETTLED', message: 'এই অর্ডারের হিসাব আগেই মেলানো হয়েছে।' };
    var oldTotal = admNum_(vals[7]), oldQty = admNum_(vals[3]), advance = admNum_(vals[ADM_COL_ADVANCE - 1]);
    var total = Math.round((collected + advance) * 100) / 100;
    if (total > oldTotal) return { ok: false, error: 'AMOUNT_TOO_HIGH', message: 'টাকা অর্ডারের মোট (৳' + oldTotal + ')-এর বেশি হতে পারে না।' };
    var cart = partialCart_(vals[32]), split;
    try {
      // An old order without a saved cart: only the number of pieces is known.
      split = partialSplit_(cart.length ? cart : [{ qty: Math.max(1, oldQty) }], kept);
    } catch (splitErr) {
      return { ok: false, error: String(splitErr.message), message: 'কোন পণ্য কয়টি রেখেছে, ঠিক করে দিন।' };
    }
    // Written first, so the order as it was is never lost.
    var log = ensureSheet_(PARTIAL_SHEET_, PARTIAL_HEADERS_), by = String(v.name || v.email || v.phone || 'admin');
    var logRow = log.getLastRow() + 1;
    log.getRange(logRow, 1, 1, 12).setValues([[new Date(), orderId, oldTotal, collected, total, oldQty, split.keptQty, String(vals[9] || ''), String(vals[32] || ''), JSON.stringify(kept), admCellText_(by, 80), 'STARTED']]);
    var stock = 'NONE';
    try {
      if (!split.keptQty) {
        // Everything comes back: like any returned parcel, the pieces stay reserved until it is received.
        var stageCell = sheet.getRange(row, onlineOrderColumn_(sheet, 36)), stageBefore = String(stageCell.getValue() || '').trim().toUpperCase();
        if (!admIsTestOrderRow_(sheet, row)) {
          applyStockLifecycleForStatusChangeLocked_(sheet, row, 'Cancelled');
          stock = stageBefore === 'SOLD' ? 'REVIEW' : String(stageCell.getValue() || '').trim().toUpperCase() === 'RESERVED' ? 'HELD' : 'OK';
        }
      } else if (cart.length && !admIsTestOrderRow_(sheet, row)) stock = partialStock_(sheet, row, orderId, cart, split);
    } catch (stockErr) {
      log.getRange(logRow, 12).setValue('FAILED');
      return { ok: false, error: 'STOCK_UPDATE_FAILED', message: 'স্টকের হিসাব মেলেনি, তাই অর্ডারে কিছু বদলানো হয়নি। Stock Ledger মিলিয়ে আবার চেষ্টা করুন।' };
    }
    var note = 'আংশিক ডেলিভারি: রেখেছে ' + split.keptQty + ' পিস, ফেরত ' + split.returnedQty + ' পিস, নেওয়া ৳' + collected + ' (আগে মোট ৳' + oldTotal + ')';
    var oldNote = String(vals[ADM_COL_ADMIN_NOTE - 1] || '').slice(0, 495 - note.length);
    // Nothing kept: the order keeps its cart and quantity, which the stock release needs when the parcel arrives.
    if (split.keptQty) sheet.getRange(row, onlineOrderColumn_(sheet, 4)).setValue(split.keptQty);
    sheet.getRange(row, onlineOrderColumn_(sheet, 8)).setValue(String(total));
    sheet.getRange(row, onlineOrderColumn_(sheet, 10)).setValue(split.keptQty ? 'Delivered' : 'Cancelled');
    if (cart.length && split.keptQty) sheet.getRange(row, onlineOrderColumn_(sheet, 33)).setValue(JSON.stringify(split.kept));
    sheet.getRange(row, onlineOrderColumn_(sheet, ADM_COL_ADMIN_NOTE)).setValue(admCellText_(oldNote ? oldNote + ' | ' + note : note, 500));
    log.getRange(logRow, 12).setValue('DONE');
    SpreadsheetApp.flush();
    return { ok: true, orderId: orderId, total: total, keptQty: split.keptQty, returnedQty: split.returnedQty, stock: stock };
  } finally {
    lock.releaseLock();
  }
}
