/**
 * Admin → বিজ্ঞাপনের অডিয়েন্স (AdminAudienceExport): ready-made customer lists from the shop's OWN orders,
 * downloadable as a Meta "Customer list" CSV (Ads Manager → Audiences → Custom audience → Customer list).
 * Owner only, read only: nothing in the sheet changes. Meta does not let anyone download pixel data, so
 * these lists are built from the order sheet instead.
 *
 * Lists (all by normalised phone number):
 *   buyers     at least one delivered order            → Lookalike source (value = delivered ৳)
 *   repeat     two or more delivered orders            → new-collection ads to loyal customers
 *   all        every customer except the exclude list  → general retargeting
 *   abandoned  started checkout (AbandonedCarts open or already contacted), no order from that phone afterwards
 *   leads      wrote on WhatsApp/Messenger with a known mobile number and never ordered
 *   exclude    any Fake order, a blocked phone, or 2+ cancelled/returned with nothing delivered
 * Months: 0 = all time, otherwise only orders/carts from the last N months count.
 * AdminAudienceCounts returns only the numbers (not logged); AdminAudienceExport returns one list's rows and is
 * recorded in the Activity log (who downloaded which list).
 */
// AdminAudiencePeople: one list with names, order counts and the reason each person is in it (owner only).
// AdminAudienceImport / AdminAudienceImportClear: earlier customers who received a parcel (sheet AudienceImport). They
// count as one delivery in every period, unless the order sheet already has a delivered order from that phone.
var AUDIENCE_IMPORT_MAX_ = 1000;
function audienceImportSheet_() { return ensureSheet_('AudienceImport', ['Phone', 'Name', 'Value', 'AddedAt']); }
function audienceSheetRows_(name, cols) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  return sheet && sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, cols).getValues() : [];
}
function audienceImportRows_() { return audienceSheetRows_('AudienceImport', 4); }

// AdminAudienceOptOut: a customer who asked for no more ads (sheet AudienceOptOut) is left out of every list.
function audienceOptOutSheet_() { return ensureSheet_('AudienceOptOut', ['Phone', 'Name', 'AddedAt']); }

/**
 * People who wrote to the shop, never ordered, and whose mobile number is known: a WhatsApp chat's own number, or the
 * number the customer last wrote in the chat. Messenger gives no phone number, so other Messenger chats can not be in this list.
 */
function audienceLeads_(inRange) {
  var out = [], own = (typeof WA_STAFF_PHONES_ !== 'undefined' ? WA_STAFF_PHONES_ : []).map(normalizePhone_).concat('01947186391'); // the shop's own numbers
  var written = {}; // chat → the number its customer wrote last (rows are oldest first)
  audienceSheetRows_(MSGR_MSG_SHEET, 5).forEach(function (r) {
    if (String(r[3]) !== 'in') return;
    var found = inboxPhonesIn_(r[4]).filter(function (p) { return own.indexOf(p) === -1; });
    if (found.length) written[String(r[1]) + '|' + String(r[2])] = found[found.length - 1];
  });
  audienceSheetRows_(MSGR_SHEET, MC_HEADERS.length).forEach(function (r) {
    var c = msgrContactFromRow_(r);
    if (c.spam || c.orderId || c.status === MSGR_CONFIRMED_STATUS || c.status === MSGR_DELIVERED_STATUS || !inRange(r[MC.LAST - 1])) return;
    var phone = normalizePhone_(c.pageId === WA_CHANNEL_ID_ ? c.psid : written[c.pageId + '|' + c.psid] || '');
    if (!/^01[3-9]\d{8}$/.test(phone) || own.indexOf(phone) !== -1 || (typeof isOwnTestPhone_ === 'function' && isOwnTestPhone_(phone))) return;
    out.push({ phone: phone, name: /^[+\d\s]*$/.test(c.name) ? '' : c.name, value: 0, channel: c.pageName, fromAd: c.fromAd });
  });
  return out;
}

var AUDIENCE_LISTS_ = ['buyers', 'repeat', 'all', 'abandoned', 'leads', 'exclude'];

function audiencePhone880_(phone) {
  var p = normalizePhone_(phone);
  return /^01[3-9]\d{8}$/.test(p) ? '88' + p : '';
}

function audienceSplitName_(name) {
  var parts = String(name || '').replace(/\s+/g, ' ').trim().split(' ');
  return { fn: parts[0] || '', ln: parts.length > 1 ? parts.slice(1).join(' ') : '' };
}

/** Builds every list for the period (0 = all time). Shared by the admin page and the weekly Meta sync. */
function audienceBuildLists_(months) {
  var cutoffKey = '';
  if (months) {
    var c = new Date();
    c.setMonth(c.getMonth() - months);
    cutoffKey = Utilities.formatDate(c, 'GMT+6', 'yyyy-MM-dd');
  }
  var inRange = function (cell) { if (!cutoffKey) return true; var k = dayKeyFromCell_(cell); return !!k && k >= cutoffKey; };

  // One pass over the orders: per phone, counts and delivered value.
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
  var rowCount = sheet ? Math.max(0, sheet.getLastRow() - 1) : 0;
  var rows = rowCount ? readOnlineOrderRows_(sheet, 2, rowCount, 13) : [];
  var blocked = admBlockedMap_();
  var people = {};
  var lastOrderKey = {};
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    var phone = normalizePhone_(r[2]);
    if (!phone) continue;
    var key = dayKeyFromCell_(r[0]) || '';
    if (!lastOrderKey[phone] || key > lastOrderKey[phone]) lastOrderKey[phone] = key;
    var p = people[phone] || (people[phone] = { phone: phone, name: '', orders: 0, delivered: 0, failed: 0, fake: 0, value: 0, everFake: false });
    var bucket = admHistoryBucket_(r[9], r[12]);
    if (bucket === 'fake') p.everFake = true; // a Fake order excludes the phone whatever the date range
    if (!inRange(r[0])) continue;
    if (String(r[1] || '').trim()) p.name = String(r[1]).trim();
    p.orders++;
    if (bucket === 'delivered') { p.delivered++; p.value += Math.max(0, admNum_(r[7])); }
    else if (bucket === 'fake') p.fake++;
    else if (bucket === 'cancelled' || bucket === 'returned') p.failed++;
  }
  var deliveredEver = {};
  for (var d = 0; d < rows.length; d++) if (admHistoryBucket_(rows[d][9], rows[d][12]) === 'delivered') deliveredEver[normalizePhone_(rows[d][2])] = true;
  var imported = 0;
  audienceImportRows_().forEach(function (ir) {
    var ip = normalizePhone_(ir[0]);
    if (!ip) return;
    imported++;
    if (deliveredEver[ip]) return;
    var q = people[ip] || (people[ip] = { phone: ip, name: '', orders: 0, delivered: 0, failed: 0, fake: 0, value: 0, everFake: false });
    if (q.imported) return;
    q.imported = true;
    if (!q.name) q.name = String(ir[1] || '').trim();
    q.orders++; q.delivered++; q.value += Math.max(0, Number(ir[2]) || 0);
  });

  var excludeReason = function (p) {
    if (p.everFake) return 'fake';
    if (Object.prototype.hasOwnProperty.call(blocked, p.phone)) return 'blocked';
    return p.failed >= 2 && p.delivered === 0 ? 'failed' : '';
  };
  var isExcluded = function (p) { return !!excludeReason(p); };

  var counts = { buyers: 0, repeat: 0, all: 0, abandoned: 0, leads: 0, exclude: 0, optout: 0 };
  var picked = { buyers: [], repeat: [], all: [], abandoned: [], leads: [], exclude: [], optout: [] };
  var optout = {};
  audienceSheetRows_('AudienceOptOut', 3).forEach(function (r) {
    var op = normalizePhone_(r[0]);
    if (!op || optout[op]) return;
    optout[op] = true;
    counts.optout++;
    picked.optout.push({ phone: op, name: String(r[1] || (people[op] && people[op].name) || ''), value: 0 });
  });
  Object.keys(people).forEach(function (ph) {
    var p = people[ph];
    if (optout[ph]) return;
    if (isExcluded(p)) { p.reason = excludeReason(p); counts.exclude++; picked.exclude.push(p); return; }
    if (!p.orders) return;
    counts.all++; picked.all.push(p);
    if (p.delivered >= 1) { counts.buyers++; picked.buyers.push(p); }
    if (p.delivered >= 2) { counts.repeat++; picked.repeat.push(p); }
  });

  // Started checkout but no order from that phone on or after that day.
  try {
    var cData = ensureAbandonedCartsSheet_().getDataRange().getValues();
    var seen = {};
    for (var j = 1; j < cData.length; j++) {
      var cr = cData[j];
      var cp = normalizePhone_(cr[0]);
      if (!cp || seen[cp] || optout[cp] || ['open', 'contacted'].indexOf(String(cr[6] || '')) === -1 || !inRange(cr[5] || cr[4])) continue;
      var cartKey = dayKeyFromCell_(cr[5] || cr[4]) || '';
      if (lastOrderKey[cp] && lastOrderKey[cp] >= cartKey) continue;
      var known = people[cp];
      if (known && isExcluded(known)) continue;
      if (Object.prototype.hasOwnProperty.call(blocked, cp)) continue;
      seen[cp] = true;
      counts.abandoned++;
      picked.abandoned.push({ phone: cp, name: String(cr[1] || '').trim(), value: 0, cart: String(cr[2] || '').slice(0, 200), cartValue: Number(cr[3]) || 0, contacted: String(cr[6]) === 'contacted' });
    }
  } catch (err) { counts.abandoned = null; } // unreadable is not the same as nobody

  try {
    var leadSeen = {};
    audienceLeads_(inRange).forEach(function (l) {
      if (leadSeen[l.phone] || optout[l.phone] || people[l.phone] || Object.prototype.hasOwnProperty.call(blocked, l.phone)) return;
      leadSeen[l.phone] = true;
      counts.leads++;
      picked.leads.push(l);
    });
  } catch (leadErr) { counts.leads = null; }

  return { counts: counts, picked: picked, imported: imported };
}

function adminAudienceExport_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var type = String(param_(e, 'RecordType'));
  var list = type === 'AdminAudienceExport' || type === 'AdminAudiencePeople' ? String(param_(e, 'List') || '').trim() : '';
  var months = Math.max(0, Math.min(60, parseInt(param_(e, 'Months'), 10) || 0));
  var built = audienceBuildLists_(months);
  var counts = built.counts, picked = built.picked;
  var out = { ok: true, months: months, counts: counts, imported: built.imported };
  if (AUDIENCE_LISTS_.indexOf(list) === -1 && !(list === 'optout' && type === 'AdminAudiencePeople')) return out; // counts only
  out.list = list;
  if (type === 'AdminAudiencePeople') {
    out.total = picked[list].length;
    out.people = picked[list].slice(0, 500).map(function (p) {
      return { phone: p.phone, name: p.name, orders: p.orders || 0, delivered: p.delivered || 0, failed: p.failed || 0, value: Math.round(p.value || 0),
        reason: p.reason || '', imported: !!p.imported, cart: p.cart || '', cartValue: p.cartValue || 0, contacted: !!p.contacted,
        channel: p.channel || '', fromAd: !!p.fromAd };
    });
    return out;
  }
  out.rows = picked[list].map(function (p) {
    var n = audienceSplitName_(p.name);
    return { phone: audiencePhone880_(p.phone), fn: n.fn, ln: n.ln, country: 'bd', value: list === 'buyers' ? Math.round(p.value) : '' };
  }).filter(function (x) { return x.phone; });
  return out;
}

/** Rows: JSON [{phone, name, value}]. Bad numbers and phones already imported are skipped and counted. */
function adminAudienceImport_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'BUSY', message: 'আরেকটি কাজ চলছে। একটু পরে আবার চেষ্টা করুন।' };
  try {
    var sheet = audienceImportSheet_();
    if (String(param_(e, 'RecordType')) === 'AdminAudienceImportClear') {
      var old = Math.max(0, sheet.getLastRow() - 1);
      if (old) sheet.getRange(2, 1, old, 4).clearContent();
      return { ok: true, removed: old };
    }
    var rows;
    try { rows = JSON.parse(String(param_(e, 'Rows') || '')); } catch (err) { rows = null; }
    if (!Array.isArray(rows) || !rows.length) return { ok: false, error: 'EMPTY', message: 'ফাইলে কোনো নম্বর পাওয়া যায়নি।' };
    if (rows.length > AUDIENCE_IMPORT_MAX_) return { ok: false, error: 'TOO_MANY', message: 'একবারে সর্বোচ্চ ১০০০ জন দিন।' };
    var seen = {}, add = [], invalid = 0, duplicate = 0, now = new Date();
    audienceImportRows_().forEach(function (r) { seen[normalizePhone_(r[0])] = true; });
    rows.forEach(function (r) {
      var phone = normalizePhone_(r && r.phone);
      if (!/^01[3-9]\d{8}$/.test(phone)) { invalid++; return; }
      if (seen[phone]) { duplicate++; return; }
      seen[phone] = true;
      // A leading = + - @ would run as a formula in the sheet.
      add.push([phone, String(r.name || '').replace(/\s+/g, ' ').trim().replace(/^[=+\-@]+/, '').slice(0, 80), Math.max(0, Number(r.value) || 0), now]);
    });
    if (add.length) {
      var at = sheet.getLastRow() + 1;
      sheet.getRange(at, 1, add.length, 1).setNumberFormat('@');
      sheet.getRange(at, 1, add.length, 4).setValues(add);
    }
    return { ok: true, added: add.length, invalid: invalid, duplicate: duplicate };
  } finally { lock.releaseLock(); }
}

/** Off = '1' takes the phone off the no-ads list again. */
function adminAudienceOptOut_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var phone = normalizePhone_(param_(e, 'Phone'));
  if (!/^01[3-9]\d{8}$/.test(phone)) return { ok: false, error: 'INVALID_PHONE', message: 'সঠিক মোবাইল নম্বর দিন।' };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'BUSY', message: 'আরেকটি কাজ চলছে। একটু পরে আবার চেষ্টা করুন।' };
  try {
    var sheet = audienceOptOutSheet_(), rows = audienceSheetRows_('AudienceOptOut', 3), off = String(param_(e, 'Off')) === '1', found = false;
    for (var i = rows.length - 1; i >= 0; i--) {
      if (normalizePhone_(rows[i][0]) !== phone) continue;
      found = true;
      if (off) sheet.deleteRow(i + 2);
    }
    if (!off && !found) {
      var at = sheet.getLastRow() + 1;
      sheet.getRange(at, 1).setNumberFormat('@');
      sheet.getRange(at, 1, 1, 3).setValues([[phone, String(param_(e, 'Name') || '').trim().replace(/^[=+\-@]+/, '').slice(0, 80), new Date()]]);
    }
    return { ok: true, phone: phone, off: off };
  } finally { lock.releaseLock(); }
}
