/**
 * Order from a chat. When the shop sends a customer the final summary (name, phone, address, product, total), the same
 * text becomes a Pending order in the order sheet. Nothing extra is sent to the customer.
 *
 * Ways in:
 *  - a reply from the admin inbox, Telegram, a staff phone's Reply, or Meta Business Suite → chatOrderFromSent_
 *  - a summary copied to the API number (01947-186391) from a staff phone → chatOrderFromStaff_
 *
 * It is made only when everything is written and the total is exactly products + delivery − discount (settle() in
 * admin-order-paste.js). Otherwise nothing is saved and the owner is told what to correct. A phone that already has an
 * order from the last 48 hours is never given a second one. Status stays Pending: a person confirms it, so no Meta
 * Purchase and no courier booking happens from here.
 *
 * Off / on: write "AUTO ORDER OFF" or "AUTO ORDER ON" to the API number from a staff phone.
 */
var CHAT_ORDER_OFF_KEY_ = 'CHAT_ORDER_OFF';
var CHAT_ORDER_AGAIN_MS_ = 48 * 3600000;
var CHAT_ORDER_OWN_PHONES_ = ['01971642683', '01551642683', '01947186391'];
var CHAT_ORDER_CATALOG_KEY_ = 'chat_order_catalog_v2';

function chatOrderOff_() {
  try { return PropertiesService.getScriptProperties().getProperty(CHAT_ORDER_OFF_KEY_) === 'true'; } catch (e) { return false; }
}

/** The shop's products as the reader needs them: name, code, prices, sizes and colours. */
function chatOrderCatalog_() {
  var cache = CacheService.getScriptCache(), hit = cache.get(CHAT_ORDER_CATALOG_KEY_);
  if (hit) { try { return JSON.parse(hit); } catch (parseErr) {} }
  var res = UrlFetchApp.fetch('https://muslimabaya.com/category-products.js?chat_order=' + Date.now(), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('CATALOG_FETCH_' + res.getResponseCode());
  // Our own published file; it only sets window.CATEGORY_PRODUCTS and similar (see waFetchCatalogProducts_).
  var all = (new Function('window', res.getContentText() + '\nreturn window;')({}) || {}).CATEGORY_PRODUCTS || {}, out = [];
  Object.keys(all).forEach(function (cat) {
    (all[cat] || []).forEach(function (p) {
      if (!p || !p.id || !p.name || p.status === 'trash') return;
      var seen = {}, colours = (Array.isArray(p.colorVariants) ? p.colorVariants : []).map(function (v) { return String(v && (v.colorLabel || v.color) || '').replace(/\s+/g, ' ').trim(); })
        .filter(function (c) { return c && !seen[c] && (seen[c] = true); });
      out.push({ cat: cat, p: { id: String(p.id), name: String(p.name), price: p.price, priceByType: p.priceByType || null, sizes: p.lengthSizes || p.sizes || [], colours: colours,
        bodySizes: p.lengthSizes ? [] : p.bodySizes || [], dressLengths: p.dressLengths || [], sleeveSizes: p.sleeveSizes || [], palazzoLengths: p.palazzoLengths || [] } });
    });
  });
  if (!out.length) throw new Error('CATALOG_EMPTY');
  try { cache.put(CHAT_ORDER_CATALOG_KEY_, JSON.stringify(out), 300); } catch (putErr) {}
  return out;
}

/** A message the shop sent to a customer. Returns null (not a summary) or { ok, message, orderId }. Never throws. */
function chatOrderFromSent_(pageId, text, by) {
  try {
    var t = String(text || '');
    // Cheap test first: ordinary replies stop here. A summary has a phone number and a total.
    if (t.length < 30 || chatOrderOff_() || !/(?:মোট|total|bill|বিল)/i.test(t) || !/[01০১][\d০-৯\s\-]{9,}/.test(t)) return null;
    var res = chatOrderMake_(t, pageId === WA_CHANNEL_ID_ ? 'WhatsApp' : 'Facebook', by, true);
    if (res) { try { sendTelegramText_(res.message); } catch (tgErr) {} }
    return res;
  } catch (err) { return chatOrderFailed_(err); }
}

/** A summary (or the on/off word) written to the API number from a staff phone. Returns null when it is neither. */
function chatOrderFromStaff_(text, by) {
  try {
    var t = String(text || '').trim(), sw = /^auto\s*order\s*(on|off)$/i.exec(t);
    if (sw) {
      var off = sw[1].toLowerCase() === 'off';
      PropertiesService.getScriptProperties().setProperty(CHAT_ORDER_OFF_KEY_, off ? 'true' : 'false');
      return { ok: true, message: off ? '⏸️ চ্যাট থেকে অটো অর্ডার বন্ধ করা হয়েছে। চালু করতে লিখুন: AUTO ORDER ON' : '▶️ চ্যাট থেকে অটো অর্ডার চালু হয়েছে।' };
    }
    if (t.length < 30 || chatOrderOff_() || !/[01০১][\d০-৯\s\-]{9,}/.test(t)) return null;
    var res = chatOrderMake_(t, 'WhatsApp', by, false);
    if (res && res.ok) { try { sendTelegramText_(res.message); } catch (tgErr) {} }
    return res;
  } catch (err) { return chatOrderFailed_(err); }
}

function chatOrderFailed_(err) {
  var why = String(err && err.message || err).slice(0, 160);
  try { recordAutomationLog_('CHAT_ORDER', false, 0, 0, why); } catch (logErr) {}
  var res = { ok: false, message: '⚠️ অর্ডারটি নিজে থেকে তোলা হয়েছে কি না নিশ্চিত নয় (' + why + ')। অর্ডার তালিকা দেখে নিন, না থাকলে Create Order পেজে মেসেজটি পেস্ট করুন।' };
  try { sendTelegramText_(res.message); } catch (tgErr) {}
  return res;
}

/** strict: a message to a customer counts as a summary only with a total, a phone, and a name label or a product. */
function chatOrderMake_(text, source, by, strict) {
  var catalog = chatOrderCatalog_();
  var r = MaOrderPaste.parse(text, {
    catalog: catalog, ownPhones: CHAT_ORDER_OWN_PHONES_, places: MaOrderPaste.buildPlaces(CHAT_ORDER_PLACES_.districts, CHAT_ORDER_PLACES_.upazilas, CHAT_ORDER_PLACES_.upazilaEn),
    coloursOf: function (p) { return p.colours.map(function (c) { return { label: c }; }); }
  });
  if (r.siteOrder || !r.phone || (!r.address && !r.items.length)) return null; // about an order that exists, or no summary
  if (strict && (!r.total || !r.address)) return null;
  var who = (r.name || 'ক্রেতা') + ' · ' + r.phone;
  var s = MaOrderPaste.settle(r, catalog, opsDeliverySettings_());
  if (s.problems.length) {
    return { ok: false, message: '⚠️ অর্ডার তোলা হয়নি: ' + who + '\n• ' + s.problems.join('\n• ') + '\n\nঠিক করে পুরো হিসাবটা 01947-186391-এ লিখে পাঠান, বা Create Order পেজে পেস্ট করুন:\nhttps://muslimabaya.com/admin-order-new' };
  }

  var cache = CacheService.getScriptCache(), busy = 'chat_order_' + r.phone, lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (cache.get(busy)) return { ok: false, message: 'ℹ️ ' + who + ': এই নম্বরের অর্ডার এইমাত্র তোলা হচ্ছে, দ্বিতীয়বার তোলা হয়নি।' };
    var old = chatOrderRecent_(r.phone);
    if (old) return { ok: false, message: 'ℹ️ দ্বিতীয় অর্ডার তোলা হয়নি: ' + who + '\nএই নম্বরে গত ৪৮ ঘণ্টায় অর্ডার আছে: ' + old.id + ' (' + old.status + ', ৳' + old.total + ')। নতুন হিসাব ৳' + s.total + '। দরকার হলে অর্ডারটি এডিট করুন:\nhttps://muslimabaya.com/admin-order?id=' + encodeURIComponent(old.id) };
    cache.put(busy, '1', 120);
  } finally { lock.releaseLock(); }

  var items = s.items.map(function (it) {
    var c = catalog[it.index], tag = it.colour ? ' [Color: ' + it.colour + ']' : '';
    return { id: c.p.id, name: c.p.name.replace(/\s+/g, ' ').trim().slice(0, 150 - tag.length).trim() + tag, type: it.type || '', size: it.size || '', stockSize: MaOrderPaste.stockSize(c.p, it.size) || undefined, category: c.cat, price: it.price, qty: it.qty };
  });
  var note = ['চ্যাটে পাঠানো হিসাব থেকে নিজে তোলা'].concat(r.doubts, r.rest.length ? ['মেসেজে লেখা: ' + r.rest.join('; ')] : []).join(' | ').slice(0, 300);
  var made = admOrderCreate_({ parameter: {
    Name: r.name.slice(0, 80), Phone: r.phone, Address: r.address, District: r.district, ItemsJSON: JSON.stringify(items),
    Charge: s.charge, Discount: s.discount, Advance: s.advance, Status: 'Pending', Source: source, AdminNote: note,
    CourierNote: r.phone2 ? 'বিকল্প নম্বর: ' + r.phone2 : ''
  } }, by);
  if (!made || !made.ok) {
    try { cache.remove(busy); } catch (rmErr) {}
    return { ok: false, message: '⚠️ অর্ডার তোলা হয়নি: ' + who + '\n• ' + String((made && (made.message || made.error)) || 'অজানা সমস্যা') };
  }
  return { ok: true, orderId: made.orderId, message: '✅ চ্যাট থেকে অর্ডার তোলা হয়েছে (Pending): ' + made.orderId + '\n' + who + '\n' + r.address + (r.district ? '' : '\n⚠️ জেলা বোঝা যায়নি') + '\n' +
    items.map(function (it) { return '• ' + it.name + [it.type, it.size].filter(Boolean).map(function (x) { return ' · ' + x; }).join('') + ' × ' + it.qty + ' = ৳' + it.price * it.qty; }).join('\n') +
    '\nডেলিভারি ৳' + s.charge + (s.discount ? ' · ছাড় ৳' + s.discount : '') + ' · মোট ৳' + made.total + (s.advance ? ' · অগ্রিম ৳' + s.advance : '') +
    '\n\nদেখে Confirm করে কুরিয়ারে পাঠান:\nhttps://muslimabaya.com/admin-order?id=' + encodeURIComponent(made.orderId) };
}

/** The newest order of this phone from the last 48 hours that is not cancelled, else null. */
function chatOrderRecent_(phone) {
  var rows = admReadHistory_(admGetSheet_());
  for (var i = rows.length - 1; i >= 0; i--) {
    if (normalizePhone_(rows[i][2]) !== phone || !String(rows[i][8] || '').trim()) continue;
    var status = String(rows[i][9] || 'Pending');
    if (/cancel|fake|trash|return|বাতিল/i.test(status)) continue;
    var at = orderTimeMs_(rows[i][0]);
    if (!at || Date.now() - at < CHAT_ORDER_AGAIN_MS_) return { id: String(rows[i][8]), status: status, total: Number(String(rows[i][7]).replace(/[^\d.]/g, '')) || 0 };
  }
  return null;
}
