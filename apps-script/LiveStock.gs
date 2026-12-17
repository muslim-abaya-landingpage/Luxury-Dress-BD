/**
 * Live Stock overrides: a fast, authenticated stock switch separate from GitHub catalog publishing.
 * Deploy this file alongside Code.gs in the SAME Apps Script project.
 * Stock quantities/variant reservations remain managed by the existing inventory workflow.
 */
function liveStockSheet_() {
  return ensureSheet_('LiveStockOverrides', ['Product ID', 'In Stock', 'Updated At', 'Updated By']);
}
function liveStockOverrides_() {
  var sh = liveStockSheet_(), values = sh.getDataRange().getValues(), map = {};
  for (var i = 1; i < values.length; i++) {
    var id = String(values[i][0] || '').trim();
    if (!id) continue;
    map[id] = String(values[i][1]).toLowerCase() === 'true' || values[i][1] === true;
  }
  return map;
}
function adminLiveStockHandle_(type, e) {
  var auth = verifyAdminSession_(param_(e, 'Token'));
  if (!auth.ok) return auth;
  if (type === 'AdminLiveStockList') return {ok:true, items:liveStockOverrides_()};
  if (type !== 'AdminLiveStockSet') return {ok:false, error:'UNKNOWN_TYPE'};
  var ids, available = String(param_(e, 'InStock')).toLowerCase();
  try { ids = JSON.parse(param_(e, 'ProductIds') || '[]'); }
  catch (err) { return {ok:false, error:'INVALID_PRODUCTS'}; }
  if (!Array.isArray(ids) || !ids.length || ids.length > 100 ||
      ids.some(function(id){ return typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,90}$/.test(id); }) ||
      (available !== 'true' && available !== 'false')) return {ok:false,error:'INVALID_STOCK_CHANGE'};
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sh = liveStockSheet_(), values = sh.getDataRange().getValues(), rowById = {};
    for (var i = 1; i < values.length; i++) {
      var key = String(values[i][0] || '').trim();
      if (key) rowById[key] = i + 1;
    }
    var flag = available === 'true', now = new Date();
    ids.forEach(function(id) {
      if (rowById[id]) sh.getRange(rowById[id], 2, 1, 3).setValues([[flag,now,auth.email || 'admin']]);
      else { sh.appendRow([id,flag,now,auth.email || 'admin']); rowById[id] = sh.getLastRow(); }
    });
    return {ok:true, productIds:ids, inStock:flag};
  } finally { lock.releaseLock(); }
}

function assertLiveStockAvailable_(cartItems) {
  var map = liveStockOverrides_();
  // Out of stock in the published catalog (catalog-validation.json soldOut) also stops a new order,
  // unless the admin's live "In stock" switch is on for that product. If the catalog cannot be read
  // here, the price check (opsVerifiedPricing_) still refuses the order on its own.
  var soldOut = {};
  try {
    if (typeof opsCatalog_ === 'function') {
      (opsCatalog_().products || []).forEach(function(p) { if (p && p.soldOut === true) soldOut[String(p.id)] = String(p.name || p.id); });
    }
  } catch (catalogErr) {}
  (cartItems || []).forEach(function(item) {
    var id = String((item && (item.id || item.productId)) || '').trim();
    if (!id) return;
    var live = Object.prototype.hasOwnProperty.call(map, id) ? map[id] : null;
    if (live === false || (live !== true && Object.prototype.hasOwnProperty.call(soldOut, id))) {
      var err = new Error('OUT_OF_STOCK:' + (soldOut[id] || (item && item.name) || id));
      err.isStockError = true;
      throw err;
    }
  });
}

/**
 * Product link renamed in the panel (TP-6 → china-popcorn-...): move its stock rows to the new ID.
 * Pairs: "old>new,old2>new2" (from each product's formerIds). Owner only. Rows already moved are left
 * alone, and a row is never moved onto one that already exists for the new ID (no duplicates), so
 * repeating the call after every publish is safe. Returns {ok, moved}.
 */
function adminStockRenameProducts_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var denied = requireOwnerAdmin_(v);
  if (denied) return denied;
  var ID = /^[A-Za-z0-9][A-Za-z0-9_-]{1,100}$/;
  var pairs = [];
  String(param_(e, 'Pairs') || '').split(',').slice(0, 200).forEach(function (raw) {
    var p = raw.split('>');
    var from = String(p[0] || '').trim(), to = String(p[1] || '').trim();
    if (ID.test(from) && ID.test(to) && from !== to) pairs.push({ from: from, to: to });
  });
  if (!pairs.length) return { ok: true, moved: 0 };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, error: 'BUSY', message: 'ব্যস্ত—আবার চেষ্টা করুন।' };
  var moved = 0;
  try {
    // keyCols: columns that, with the ID, make a row unique (StockVariants: the variant in column D).
    [{ sheet: ensureStockVariantsSheet_(), keyCols: [3] }, { sheet: ensureStockSheet_(), keyCols: [] }, { sheet: liveStockSheet_(), keyCols: [] }]
      .forEach(function (t) {
        var data = t.sheet.getDataRange().getValues();
        var taken = {};
        var keyOf = function (id, row) { return id + '\u0001' + t.keyCols.map(function (c) { return String(row[c] || '').trim(); }).join('\u0001'); };
        for (var i = 1; i < data.length; i++) taken[keyOf(String(data[i][0] || '').trim(), data[i])] = true;
        pairs.forEach(function (pair) {
          for (var r = 1; r < data.length; r++) {
            if (String(data[r][0] || '').trim() !== pair.from) continue;
            var target = keyOf(pair.to, data[r]);
            if (taken[target]) continue;
            t.sheet.getRange(r + 1, 1).setValue(pair.to);
            data[r][0] = pair.to;
            taken[target] = true;
            moved++;
          }
        });
      });
  } finally {
    lock.releaseLock();
  }
  return { ok: true, moved: moved };
}
