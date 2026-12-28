/**
 * Inbox → more orders from the same messages:
 *   1. Ads: which ad a chat came from (id, title, photo) and which products that ad shows. Staff pick the products once
 *      per ad (tab "InboxAds"); after that the bot and the inbox know what "price?" is about.
 *   2. Orders: an order placed with a phone number the customer wrote in a chat is linked to that chat.
 * The follow-up list itself is msgrNeedsFollowUp_ (Code.gs), so the fast read-only copy can answer it too.
 */
var IS_ADS_SHEET_ = 'InboxAds';
var IS_ADS_HEADERS_ = ['AdId', 'PageId', 'Title', 'Photo', 'ProductIds', 'SetBy', 'FirstSeen', 'LastSeen'];
var IS_MAX_PRODUCTS_ = 8;

// Ad ids are longer than a spreadsheet number can hold exactly, so they are kept as text: "ad:1202…".
function isAdId_(value) {
  var m = /^(?:ad:)?(\d{5,30})$/.exec(String(value || '').trim());
  return m ? m[1] : '';
}

/** Text from outside, safe to store: never a formula. */
function isText_(value, max) {
  return String(value || '').replace(/\s+/g, ' ').replace(/^[\s=+\-@]+/, '').trim().slice(0, max);
}

function isPhotoUrl_(value) {
  var v = String(value || '').trim();
  return /^https:\/\/[^\s"'<>]+$/.test(v) && v.length <= 1500 ? v : '';
}

/** The ad behind a Messenger event (message.referral, or a referral / postback event), else null. */
function msgrAdReferral_(ev) {
  var r = (ev && ((ev.message && ev.message.referral) || ev.referral || (ev.postback && ev.postback.referral))) || null;
  if (!r || (r.source !== 'ADS' && !r.ad_id)) return null;
  var ctx = r.ads_context_data || {};
  return { id: isAdId_(r.ad_id), title: isText_(ctx.ad_title, 200), photo: isPhotoUrl_(ctx.photo_url) || isPhotoUrl_(ctx.video_url), hints: [r.ref, ctx.product_id] };
}

/** The ad behind a WhatsApp message (Click-to-WhatsApp), else null. */
function waAdReferral_(message) {
  var r = message && message.referral;
  if (!r || (r.source_type && r.source_type !== 'ad')) return null;
  return { id: isAdId_(r.source_id), title: isText_(r.headline || r.body, 200), photo: isPhotoUrl_(r.image_url) || isPhotoUrl_(r.thumbnail_url), hints: [] };
}

function isAdsSheet_() { return ensureSheet_(IS_ADS_SHEET_, IS_ADS_HEADERS_); }

function isAdRow_(values, id) {
  for (var i = values.length - 1; i >= 1; i--) if (isAdId_(values[i][0]) === id) return i + 1;
  return -1;
}

function isProductIds_(value) {
  return String(value || '').split(',').map(function (x) { return x.trim(); }).filter(function (x) { return !!x; }).slice(0, IS_MAX_PRODUCTS_);
}

function isAdFromRow_(r) {
  return { id: isAdId_(r[0]), title: String(r[2] || ''), photo: isPhotoUrl_(r[3]), productIds: isProductIds_(r[4]), setBy: String(r[5] || '') };
}

/** Remembers the ad on the chat and in the ad list. A newer ad replaces the older one on the chat. */
function inboxStoreAd_(pageId, psid, ad) {
  if (!ad || !ad.id) return false;
  // Only an exact product id written into the ad itself is trusted without a person.
  var auto = '';
  var hints = (ad.hints || []).map(function (h) { return String(h || '').trim().toLowerCase(); }).filter(function (h) { return !!h; });
  if (hints.length) {
    try {
      var hit = waFetchCatalogProducts_().filter(function (p) { return hints.indexOf(String(p.id).toLowerCase()) !== -1; })[0];
      if (hit) auto = hit.id;
    } catch (catErr) {}
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sh = msgrContactsSheet_(), values = sh.getDataRange().getValues(), rowNum = msgrFindContactRow_(values, pageId, psid);
    if (rowNum !== -1 && isAdId_(values[rowNum - 1][MC.AD - 1]) !== ad.id) {
      sh.getRange(rowNum, MC.AD).setValue('ad:' + ad.id);
      // The product talked about before belongs to the older ad.
      try { CacheService.getScriptCache().remove(WA_LAST_INTEREST_CACHE_PREFIX_ + (pageId === WA_CHANNEL_ID_ ? psid : 'msgr:' + pageId + ':' + psid)); } catch (cErr) {}
    }
    var ads = isAdsSheet_(), rows = ads.getDataRange().getValues(), at = isAdRow_(rows, ad.id), now = new Date();
    if (at === -1) ads.appendRow(['ad:' + ad.id, String(pageId), ad.title, ad.photo, auto, auto ? 'auto' : '', now, now]);
    else {
      if (ad.title && ad.title !== String(rows[at - 1][2] || '')) ads.getRange(at, 3).setValue(ad.title);
      if (ad.photo) ads.getRange(at, 4).setValue(ad.photo); // Meta's photo links expire: keep the newest
      ads.getRange(at, 8).setValue(now);
    }
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
  return true;
}

/** Products of the ad this chat came from, only those in `stock`. */
function inboxAdProducts_(pageId, psid, stock) {
  var values = msgrContactsSheet_().getDataRange().getValues(), rowNum = msgrFindContactRow_(values, pageId, psid);
  var id = rowNum === -1 ? '' : isAdId_(values[rowNum - 1][MC.AD - 1]);
  if (!id) return [];
  var ads = isAdsSheet_().getDataRange().getValues(), at = isAdRow_(ads, id);
  if (at === -1) return [];
  return isProductIds_(ads[at - 1][4]).map(function (pid) { return stock.filter(function (p) { return p.id === pid; })[0]; }).filter(function (p) { return !!p; });
}

/** RecordType InboxAds: every known ad with its products (newest 300). */
function inboxAds_() {
  return { ok: true, ads: isAdsSheet_().getDataRange().getValues().slice(1).slice(-300).map(isAdFromRow_).filter(function (a) { return !!a.id; }) };
}

/** RecordType InboxAdProduct: staff say which products an ad shows (ProductIds, comma separated; empty clears). */
function inboxAdProduct_(e, session) {
  var id = isAdId_(param_(e, 'AdId'));
  if (!id) return { ok: false, error: 'MISSING_FIELDS', message: 'বিজ্ঞাপনের আইডি নেই।' };
  var ids = isProductIds_(param_(e, 'ProductIds'));
  if (ids.length) {
    var known = {};
    waFetchCatalogProducts_().forEach(function (p) { known[p.id] = true; });
    if (ids.some(function (x) { return !Object.prototype.hasOwnProperty.call(known, x); })) return { ok: false, error: 'UNKNOWN_PRODUCT', message: 'পণ্যটি ক্যাটালগে পাওয়া যায়নি। পেজ রিফ্রেশ করে আবার বাছুন।' };
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = isAdsSheet_(), rows = sh.getDataRange().getValues(), at = isAdRow_(rows, id);
    if (at === -1) return { ok: false, error: 'NOT_FOUND', message: 'বিজ্ঞাপনটি পাওয়া যায়নি।' };
    var by = isText_(session.name || session.email || 'Admin', 80);
    sh.getRange(at, 5, 1, 2).setValues([[ids.join(','), ids.length ? by : '']]);
    var row = rows[at - 1]; row[4] = ids.join(','); row[5] = ids.length ? by : '';
    return { ok: true, ad: isAdFromRow_(row) };
  } finally { lock.releaseLock(); }
}

// ---- orders placed with a phone number written in a chat ----

/** Bangladeshi mobile numbers in a message, Bangla digits and separators included: ['017…']. */
function inboxPhonesIn_(text) {
  var plain = String(text || '').replace(/[০-৯]/g, function (d) { return String('০১২৩৪৫৬৭৮৯'.indexOf(d)); });
  var out = [];
  // As written, then with "017 12-345678" joined; joining alone would also glue the number to a price beside it.
  [plain, plain.replace(/(\d)[ \-.]+(?=\d)/g, '$1')].forEach(function (t) {
    var re = /(^|[^\d])(?:\+?88)?(01[3-9]\d{8})(?!\d)/g, m;
    while ((m = re.exec(t))) if (out.indexOf(m[2]) === -1) out.push(m[2]);
  });
  return out;
}

/** What an order's status means for the chat; '' = leave the chat's status. */
function inboxStatusForOrder_(order) {
  if (order.status === 'Cancelled' || order.status === 'Fake') return 'বাতিল';
  if (order.status === 'Delivered' || order.courier === 'delivered') return MSGR_DELIVERED_STATUS;
  return /^(Confirmed|Processing|Shipped)$/.test(order.status) ? MSGR_CONFIRMED_STATUS : '';
}

/**
 * Links orders to chats and keeps the status of linked chats current. Runs with the 15-minute job.
 * Only orders from the day the chat began or later count, one order belongs to one chat, and a chat whose order
 * staff changed by hand is left alone. Nothing is sent to Meta from here: the order itself reports its Purchase.
 */
function inboxLinkOrders_() {
  var byPhone = {}, byId = {};
  admReadHistory_(admGetSheet_()).forEach(function (r) {
    var id = String(r[8] || '').trim(), phone = normalizePhone_(r[2]);
    if (!id) return;
    var o = { id: id, day: dayKeyFromCell_(r[0]), total: admNum_(r[7]), status: String(r[9] || 'Pending').trim(), courier: String(r[12] || '').trim().toLowerCase() };
    byId[id] = o;
    if (/^01\d{9}$/.test(phone) && !isOwnTestPhone_(phone)) (byPhone[phone] = byPhone[phone] || []).push(o);
  });
  var written = {}; // chat → { phone: when it was last written }
  msgrMessagesSheet_().getDataRange().getValues().forEach(function (r, i) {
    if (!i || String(r[3]) !== 'in') return;
    inboxPhonesIn_(r[4]).forEach(function (p) { var k = String(r[1]) + '|' + String(r[2]); (written[k] = written[k] || {})[p] = msgrCellMs_(r[0]); });
  });

  var out = { ok: true, linked: 0, updated: 0 };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = msgrContactsSheet_(), values = sh.getDataRange().getValues(), taken = {}, seen = {}, found = [];
    var open = [MSGR_STATUSES[0], MSGR_STATUSES[1], MSGR_CONFIRMED_STATUS, ''];
    for (var i = 1; i < values.length; i++) { var had = String(values[i][MC.ORDER_ID - 1] || '').trim(); if (had) taken[had] = true; }
    for (var n = 1; n < values.length; n++) {
      var row = values[n], psid = String(row[MC.PSID - 1] || ''), pageId = msgrRowPageId_(row), key = pageId + '|' + psid;
      if (!psid || seen[key]) continue; // a duplicate row of one customer: the first row is the chat
      seen[key] = true;
      var link = String(row[MC.LINK - 1] || ''), status = String(row[MC.STATUS - 1] || ''), orderId = String(row[MC.ORDER_ID - 1] || '').trim();
      if (orderId) {
        var linked = link === 'auto' ? byId[orderId] : null, next = linked ? inboxStatusForOrder_(linked) : '';
        if (next && next !== status && open.indexOf(status) !== -1) { sh.getRange(n + 1, MC.STATUS).setValue(next); out.updated++; }
        continue;
      }
      if (link === 'manual' || status === MSGR_SPAM_STATUS) continue;
      var phones = Object.assign({}, written[key]);
      if (pageId === WA_CHANNEL_ID_) phones[normalizePhone_(psid)] = msgrCellMs_(row[MC.LAST - 1]);
      var began = dayKeyFromCell_(row[MC.FIRST - 1]);
      Object.keys(phones).forEach(function (p) {
        (byPhone[p] || []).forEach(function (o) {
          if (o.day && began && o.day >= began && !taken[o.id] && inboxStatusForOrder_(o) !== 'বাতিল') found.push({ row: n + 1, status: status, at: phones[p], order: o });
        });
      });
    }
    // Newest order first; the chat where the number was written last gets it.
    found.sort(function (a, b) { return a.order.day === b.order.day ? b.at - a.at : (a.order.day < b.order.day ? 1 : -1); });
    var done = {};
    found.forEach(function (f) {
      if (done[f.row] || taken[f.order.id]) return;
      done[f.row] = true; taken[f.order.id] = true;
      sh.getRange(f.row, MC.ORDER_ID, 1, 2).setValues([[f.order.id, f.order.total || '']]);
      sh.getRange(f.row, MC.LINK).setValue('auto');
      var st = inboxStatusForOrder_(f.order);
      if (st && open.indexOf(f.status) !== -1) sh.getRange(f.row, MC.STATUS).setValue(st);
      out.linked++;
    });
    if (out.linked || out.updated) SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
  return out;
}
