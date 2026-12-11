/**
 * Repairs order dates that Google Sheets swapped (day ↔ month) before the time cell was kept as text.
 * The order sheet read "06-12-2026 02:20:00" (6 Dec) with a month-first locale and stored 12 June.
 *
 * Safe rule: an order ID "MA-yyyyMMdd-nnnn" carries the true order day. A row is fixed only when its
 * time cell is a real date (text cells were never parsed), its day differs from the ID's day, and
 * swapping its day and month gives exactly the ID's day. The fix writes the time back as text
 * "dd-MM-yyyy HH:mm:ss" with the ID's day and the cell's own clock time. Nothing else changes.
 * Owner only. Preview first; Apply recomputes the same list itself (the browser sends no dates).
 */

function odrCandidates_(sheet) {
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var times = sheet.getRange(2, 1, last - 1, 1).getValues();
  // Order ID is logical column I; on sheets with the extra size column H it sits one column further right.
  var ids = sheet.getRange(2, onlineOrderColumn_(sheet, 9), last - 1, 1).getValues();
  var out = [];
  for (var i = 0; i < times.length; i++) {
    var c = odrCheck_(times[i][0], ids[i][0]);
    if (c) { c.row = i + 2; out.push(c); }
  }
  return out;
}

/** One row → { orderId, from, to } when it is a swapped date, else null. Pure; exported for tests. */
function odrCheck_(cell, orderId) {
  if (!(cell instanceof Date) || isNaN(cell.getTime())) return null;
  var m = /^MA-(\d{4})(\d{2})(\d{2})-\d+$/.exec(String(orderId || '').trim());
  if (!m) return null;
  var dhaka = new Date(cell.getTime() + 6 * 3600000); // read the cell as Dhaka time (UTC+6)
  var y = dhaka.getUTCFullYear(), mo = dhaka.getUTCMonth() + 1, d = dhaka.getUTCDate();
  var iy = +m[1], imo = +m[2], id = +m[3];
  if (y === iy && mo === imo && d === id) return null;        // already right
  if (!(y === iy && d === imo && mo === id)) return null;     // not a plain day/month swap: leave it
  function p2(n) { return ('0' + n).slice(-2); }
  var clock = p2(dhaka.getUTCHours()) + ':' + p2(dhaka.getUTCMinutes()) + ':' + p2(dhaka.getUTCSeconds());
  return {
    orderId: String(orderId).trim(),
    from: p2(d) + '-' + p2(mo) + '-' + y,
    to: p2(id) + '-' + p2(imo) + '-' + iy + ' ' + clock
  };
}

function adminOrderDateRepair_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var apply = String(param_(e, 'Apply') || '') === 'yes';
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'BUSY', message: 'অন্য একটি কাজ চলছে, একটু পরে আবার চাপুন।' };
  try {
    var sheet = admGetSheet_();
    var list = odrCandidates_(sheet);
    if (apply) {
      list.forEach(function (c) {
        var cell = sheet.getRange(c.row, 1);
        cell.setNumberFormat('@');
        cell.setValue(c.to);
      });
    }
    return { ok: true, applied: apply, count: list.length,
      rows: list.slice(0, 300).map(function (c) { return { orderId: c.orderId, from: c.from, to: c.to.slice(0, 10) }; }) };
  } finally {
    lock.releaseLock();
  }
}
