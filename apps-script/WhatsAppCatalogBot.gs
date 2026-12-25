/**
 * WhatsApp product-recognition bot: on top of the existing WhatsApp webhook relay
 * (handleWhatsAppWebhookRelay_ in Code.gs), this adds:
 *   1. Catalog search — finds products by name/tags/category from a customer's free-text
 *      message, replies with name+price+link, and sends the product photo(s).
 *   2. Automatic order creation — when a message already has enough of a name, phone,
 *      address and product (parseWhatsappOrderText_ in Code.gs, the same parser the admin's
 *      manual-order sidebar uses), the order is created the same way a human admin creates
 *      one (submitWhatsappMiniOrder_ in Code.gs, writing into the "Online Order" sheet),
 *      and the bot replies with the order ID instead of a generic auto-reply.
 *   3. Click-to-WhatsApp ad attribution — captures the `ctwa_clid` Meta attaches to the first
 *      inbound message of a conversation that started from a Click-to-WhatsApp ad, and makes it
 *      available (waRecallCtwaClid_) so the existing Meta Purchase CAPI call
 *      (sendToFacebookCAPI in Code.gs) can tie the eventual order back to that specific ad —
 *      otherwise Meta receives the purchase but cannot credit the ad that actually drove it.
 *
 * Entry point: waBuildSmartReply_(recipient, rawText). Called from handleWhatsAppWebhookRelay_
 * in place of buildMessengerAutoReply_ for the WhatsApp channel only; falls back to that
 * existing generic FAQ reply when neither a catalog match nor an order is found.
 *
 * The same three abilities are also available on native Facebook Messenger (not just WhatsApp)
 * through msgrBuildSmartReply_ below — called from messengerWebhook_ in Code.gs. It reuses this
 * same catalog search, order-auto-create and taught-correction logic; the only channel-specific
 * difference is how a matched product is shown (a WhatsApp image+caption via waSendImage_ here,
 * versus a Messenger photo "product card" via msgrSendProductCard_ in Code.gs, since Messenger's
 * Send API has no inline image+caption message type).
 */

var WA_CATALOG_CACHE_KEY_ = 'wa_catalog_products_v2';
var WA_CATALOG_CACHE_SECONDS_ = 600; // 10 minutes — matches the site's own short catalog cache
var WA_LAST_INTEREST_CACHE_PREFIX_ = 'wa_last_interest_';
var WA_LAST_INTEREST_CACHE_SECONDS_ = 3600; // 1 hour: how long a "what's this product" question stays
                                             // linked so a later "name/address/phone only" message can
                                             // still be turned into an order for that product.
var WA_MAX_MATCHES_ = 3;
var WA_MAX_IMAGES_ = 2; // cap photos sent per incoming message (cost/spam control)

var WA_CTWA_SHEET_NAME_ = 'WaAdClicks';
var WA_CTWA_WINDOW_MS_ = 7 * 24 * 60 * 60 * 1000; // Meta's own Click-to-WhatsApp attribution window

function waCtwaSheet_() {
  return ensureSheet_(WA_CTWA_SHEET_NAME_, ['Phone', 'CtwaClid', 'SourceId', 'CapturedAt']);
}

function waFindCtwaRow_(sheet, phone) {
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0] || '').trim() === phone) return i + 1;
  }
  return -1;
}

/**
 * Stores (or refreshes) a customer's Click-to-WhatsApp ad click ID, from the `referral` object
 * Meta attaches to the first inbound message of a conversation that started from such an ad.
 * Call this from handleWhatsAppWebhookRelay_ for every inbound message that carries one — a later
 * click (a new ad-started conversation with the same customer) replaces the older value, matching
 * how Meta itself attributes the most recent qualifying click.
 */
function waStoreCtwaClid_(rawPhone, ctwaClid, sourceId) {
  var clid = String(ctwaClid || '').trim();
  if (!clid) return;
  var phone = normalizePhone_(rawPhone) || String(rawPhone || '').trim();
  if (!phone) return;
  try {
    var sheet = waCtwaSheet_();
    var row = waFindCtwaRow_(sheet, phone);
    var now = new Date();
    if (row === -1) appendRow_(sheet, [phone, clid, String(sourceId || ''), now]);
    else sheet.getRange(row, 2, 1, 3).setValues([[clid, String(sourceId || ''), now]]);
  } catch (e) {}
}

/**
 * Returns { ctwaClid, sourceId } for a phone number if a Click-to-WhatsApp click was captured
 * within Meta's 7-day attribution window, otherwise null (including when nothing is on file, or
 * the one on file has aged out — an expired click must never be sent to CAPI).
 */
function waRecallCtwaClid_(rawPhone) {
  var phone = normalizePhone_(rawPhone) || String(rawPhone || '').trim();
  if (!phone) return null;
  try {
    var sheet = waCtwaSheet_();
    var row = waFindCtwaRow_(sheet, phone);
    if (row === -1) return null;
    var vals = sheet.getRange(row, 1, 1, 4).getValues()[0];
    var capturedAt = vals[3] instanceof Date ? vals[3].getTime() : new Date(vals[3]).getTime();
    if (!capturedAt || (Date.now() - capturedAt) > WA_CTWA_WINDOW_MS_) return null;
    var clid = String(vals[1] || '').trim();
    if (!clid) return null;
    return { ctwaClid: clid, sourceId: String(vals[2] || '').trim() };
  } catch (e) { return null; }
}

/** Fetches and flattens the live public catalog (same file the website itself serves to browsers). */
function waFetchCatalogProducts_() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get(WA_CATALOG_CACHE_KEY_);
  if (cached) { try { return JSON.parse(cached); } catch (parseErr) {} }

  var res = UrlFetchApp.fetch('https://muslimabaya.com/category-products.js?catalog=1', { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('CATALOG_FETCH_' + res.getResponseCode());
  var src = res.getContentText();

  // The file is our own published static asset: it assigns window.CATEGORY_PRODUCTS,
  // window.CATEGORY_META and window.CATEGORY_NAV as top-level statements. Apps Script has no
  // `window` global, so instead of rewriting one assignment, run the whole file with a parameter
  // literally named "window" — every `window.X = ...` then just sets a property on that object.
  var runner = new Function('window', src + '\nreturn window;');
  var win = runner({});
  var categories = (win || {}).CATEGORY_PRODUCTS || {};

  var flat = [];
  Object.keys(categories).forEach(function (cat) {
    (categories[cat] || []).forEach(function (p) {
      // Skip trashed items, items with no id, and image-only entries (alternate photo views of
      // another product, e.g. a back/side shot) — the storefront excludes those from listings too,
      // and recommending one as if it were its own purchasable design would confuse the customer.
      if (!p || p.status === 'trash' || !p.id || p.isImageView) return;
      flat.push({
        id: String(p.id),
        name: String(p.name || ''),
        price: p.price,
        priceByType: (p.priceByType && typeof p.priceByType === 'object') ? p.priceByType : null,
        image: String(p.image || ''),
        category: cat,
        categoryLabel: String(p.categoryLabel || ''),
        tags: Array.isArray(p.tags) ? p.tags : [],
        sizes: Array.isArray(p.sizes) ? p.sizes : []
      });
    });
  });
  try { cache.put(WA_CATALOG_CACHE_KEY_, JSON.stringify(flat), WA_CATALOG_CACHE_SECONDS_); } catch (cacheErr) {}
  return flat;
}

function waSearchableText_(p) {
  return [p.name, p.categoryLabel].concat(p.tags || []).join(' ').toLowerCase();
}

// Common short filler words (English + Bangla) that show up in ordinary questions (e.g. the
// delivery-charge FAQ) and must never, on their own, count as a product match.
var WA_STOPWORDS_ = {
  'is': 1, 'it': 1, 'a': 1, 'an': 1, 'to': 1, 'of': 1, 'in': 1, 'on': 1, 'at': 1, 'for': 1,
  'and': 1, 'or': 1, 'are': 1, 'was': 1, 'be': 1, 'do': 1, 'does': 1, 'how': 1, 'what': 1,
  'when': 1, 'where': 1, 'why': 1, 'you': 1, 'your': 1, 'the': 1, 'this': 1, 'that': 1,
  'কি': 1, 'কী': 1, 'কত': 1, 'কবে': 1, 'কোথায়': 1, 'আছে': 1, 'করে': 1, 'হয়': 1, 'হবে': 1
};

/** Splits a message into tokens worth matching against (short stopword-ish tokens dropped). */
function waQueryTokens_(text) {
  var cleaned = String(text || '').toLowerCase().replace(/[,.!?।()\/]/g, ' ');
  return cleaned.split(/\s+/).filter(function (t) { return t && t.length >= 2 && !WA_STOPWORDS_[t]; });
}

function waHayWords_(p) {
  return waSearchableText_(p).split(/\s+/).filter(Boolean);
}

/**
 * Returns up to WA_MAX_MATCHES_ products scored by how many query tokens they contain.
 * Matching is whole-word (not substring) so a short word like "is" can never match inside an
 * unrelated catalog word like "Stylish"; a longer token (4+ chars) may still match as a substring
 * of a hay word, so "abaya" still matches a tagged "abayas"-style variant.
 */
function waMatchCatalogProducts_(text, products) {
  var tokens = waQueryTokens_(text);
  if (!tokens.length) return [];
  var scored = products.map(function (p) {
    var words = waHayWords_(p);
    var score = 0;
    tokens.forEach(function (t) {
      if (words.indexOf(t) !== -1) score++;
      else if (t.length >= 4 && words.some(function (w) { return w.indexOf(t) !== -1; })) score++;
    });
    return { p: p, score: score };
  }).filter(function (r) { return r.score > 0; });
  scored.sort(function (a, b) { return b.score - a.score; });
  return scored.slice(0, WA_MAX_MATCHES_).map(function (r) { return r.p; });
}

function waProductUrl_(p) {
  return 'https://muslimabaya.com/product/' + encodeURIComponent(p.id);
}

/** Formats a product's price, showing a range when it has per-type pricing (e.g. "Abaya Only" vs "Full Set"). */
function waFormatPrice_(p) {
  if (p.priceByType) {
    var vals = Object.keys(p.priceByType).map(function (k) { return Number(p.priceByType[k]); }).filter(function (n) { return n > 0; });
    if (vals.length) {
      var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
      return min === max ? ('৳' + min) : ('৳' + min + ' - ৳' + max + ' (টাইপভেদে)');
    }
  }
  return p.price ? '৳' + p.price : 'দাম জানতে যোগাযোগ করুন';
}

function waBuildCatalogReplyText_(matches) {
  var lines = matches.map(function (p) {
    var typesNote = p.priceByType ? ('\nধরন: ' + Object.keys(p.priceByType).join(' / ')) : '';
    return '🛍️ ' + p.name + '\nদাম: ' + waFormatPrice_(p) + typesNote + '\nবিস্তারিত: ' + waProductUrl_(p);
  });
  return lines.join('\n\n') + '\n\nঅর্ডার করতে চাইলে এই মেসেজেই আপনার নাম, সম্পূর্ণ ঠিকানা ও ফোন নম্বর লিখে পাঠান — আমরা অর্ডার নিশ্চিত করে জানিয়ে দেব।';
}

/**
 * Picks the right price for an order: if the customer's text names one of the product's
 * priceByType keys (e.g. "Abaya Only"), use that type's price; otherwise, when the product has
 * per-type pricing but no type was named, quote the cheapest type rather than guess a higher one.
 * Returns { price, type } (type is null when no specific type was identified) or null.
 */
function waPriceForRequest_(matched, text) {
  if (!matched) return null;
  if (matched.priceByType) {
    var lower = String(text || '').toLowerCase();
    var keys = Object.keys(matched.priceByType);
    for (var i = 0; i < keys.length; i++) {
      if (lower.indexOf(keys[i].toLowerCase()) !== -1) {
        return { price: Number(matched.priceByType[keys[i]]), type: keys[i] };
      }
    }
    var vals = keys.map(function (k) { return Number(matched.priceByType[k]); }).filter(function (n) { return n > 0; });
    if (vals.length) return { price: Math.min.apply(null, vals), type: null };
  }
  return matched.price ? { price: Number(matched.price), type: null } : null;
}

function waSendImage_(to, imageUrl, caption) {
  var props = PropertiesService.getScriptProperties();
  var token = String(props.getProperty('WHATSAPP_ACCESS_TOKEN') || '').trim();
  var phoneNumberId = String(props.getProperty('WHATSAPP_PHONE_NUMBER_ID') || '').trim();
  if (!token || !phoneNumberId || !imageUrl) return { ok: false, code: 'MISSING_CONFIG' };
  try {
    var response = UrlFetchApp.fetch('https://graph.facebook.com/v23.0/' + encodeURIComponent(phoneNumberId) + '/messages', {
      method: 'post', contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + token },
      payload: JSON.stringify({
        messaging_product: 'whatsapp', recipient_type: 'individual', to: String(to),
        type: 'image', image: { link: imageUrl, caption: String(caption || '').slice(0, 1000) }
      }),
      muteHttpExceptions: true
    });
    var code = response.getResponseCode(), body = {};
    try { body = JSON.parse(response.getContentText() || '{}'); } catch (parseErr) {}
    var sentId = body.messages && body.messages[0] && body.messages[0].id;
    if (code >= 200 && code < 300 && sentId) return { ok: true, messageId: String(sentId) };
    return { ok: false, code: 'GRAPH_API_ERROR', message: String((body.error || {}).message || ('HTTP ' + code)).slice(0, 220) };
  } catch (err) {
    return { ok: false, code: 'NETWORK_ERROR', message: String(err && err.message || err).slice(0, 220) };
  }
}

function waRememberInterest_(recipient, productName) {
  try { CacheService.getScriptCache().put(WA_LAST_INTEREST_CACHE_PREFIX_ + recipient, productName, WA_LAST_INTEREST_CACHE_SECONDS_); } catch (e) {}
}
function waRecallInterest_(recipient) {
  try { return CacheService.getScriptCache().get(WA_LAST_INTEREST_CACHE_PREFIX_ + recipient) || ''; } catch (e) { return ''; }
}

// ===== Taught corrections ("remember, learn yourself") =====
// When a staff member marks a bot reply wrong in the admin inbox and types the right answer
// (inboxTeachCorrection_ in Code.gs writes the row below), every future question whose words
// overlap enough with the taught keywords gets that answer instead of the usual catalog/FAQ
// reply — taught once, applied automatically after, with no redeploy needed.
var BOT_CORRECTIONS_SHEET_ = 'BotCorrections';
var BOT_CORRECTIONS_CACHE_KEY_ = 'bot_corrections_v1';
var BOT_CORRECTIONS_CACHE_SECONDS_ = 300;

function botCorrectionsSheet_() {
  return ensureSheet_(BOT_CORRECTIONS_SHEET_, ['Keywords', 'CorrectAnswer', 'SourceQuestion', 'Channel', 'AddedBy', 'AddedAt', 'Active']);
}

function botLoadCorrections_() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get(BOT_CORRECTIONS_CACHE_KEY_);
  if (cached) { try { return JSON.parse(cached); } catch (parseErr) {} }
  var rows = botCorrectionsSheet_().getDataRange().getValues();
  var out = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (String(r[6] || '').toLowerCase() === 'no') continue; // Active column (G) — blank/"yes" = active
    var kw = String(r[0] || '').trim();
    var answer = String(r[1] || '').trim();
    if (!kw || !answer) continue;
    var tokens = waQueryTokens_(kw);
    if (!tokens.length) continue;
    out.push({ tokens: tokens, answer: answer });
  }
  try { cache.put(BOT_CORRECTIONS_CACHE_KEY_, JSON.stringify(out), BOT_CORRECTIONS_CACHE_SECONDS_); } catch (cacheErr) {}
  return out;
}

/**
 * Returns the taught answer for this message, or '' when nothing was taught for it (or close
 * enough to it). Requires a strict majority of a correction's taught keywords to appear in the
 * message (e.g. both words of a 2-word correction, 2 of 3 for a 3-word one) — half is not enough,
 * or a 2-word correction like "delivery charge" would also fire on an unrelated "delivery time"
 * question that shares only one of its two words. Corrections are loaded oldest-first
 * (botLoadCorrections_), and ties are broken in favor of the later (more recently taught) one, so
 * retaught corrections for the same question actually take over rather than losing silently to
 * the original.
 */
function botFindCorrection_(text) {
  var tokens = waQueryTokens_(text);
  if (!tokens.length) return '';
  var corrections = [];
  try { corrections = botLoadCorrections_(); } catch (e) { return ''; }
  var best = '', bestScore = 0;
  corrections.forEach(function (c) {
    var score = 0;
    c.tokens.forEach(function (t) { if (tokens.indexOf(t) !== -1) score++; });
    var required = Math.floor(c.tokens.length / 2) + 1; // strict majority: 1/1, 2/2, 2/3, 3/4, …
    if (score > 0 && score >= required && score >= bestScore) { bestScore = score; best = c.answer; }
  });
  return best;
}

/** Looks up the most recent order placed from this phone number, or null if none is on file. */
function waFindLatestOrderByPhone_(phone) {
  var norm = normalizePhone_(phone);
  if (!norm) return null;
  var sheet = SpreadsheetApp.getActive().getSheetByName('Online Order');
  if (!sheet) return null;
  var data;
  try { data = readOnlineOrderRows_(sheet); } catch (e) { return null; }
  for (var i = data.length - 1; i >= 1; i--) {
    var row = data[i];
    if (normalizePhone_(row[2]) === norm) {
      return { orderId: String(row[8] || ''), status: String(row[9] || 'Pending') };
    }
  }
  return null;
}

/**
 * For a returning WhatsApp customer whose message didn't match a catalog product, correction or
 * any FAQ keyword (i.e. the generic reply is all the bot has), recalls their most recent order so
 * the reply greets them with real context ("মনে রাখে") instead of sounding like a first-time one.
 * Returns '' when there's nothing on file, or the lookup itself fails.
 */
function waReturningCustomerNote_(phone) {
  var order = null;
  try { order = waFindLatestOrderByPhone_(phone); } catch (e) {}
  if (!order || !order.orderId) return '';
  return 'আবার যোগাযোগ করার জন্য ধন্যবাদ! আপনার সর্বশেষ অর্ডার (' + order.orderId + ') বর্তমানে "' + custStatusBn_(order.status) + '" অবস্থায় আছে।\n\n';
}

/**
 * Tries to auto-create an order from this message. Only acts when the parser
 * (parseWhatsappOrderText_, Code.gs) already found a phone + address + some product/design line
 * (if the message itself has no product line, the customer's last-asked-about product, if any
 * and recent, fills it in) — so a plain chat message never turns into a spurious order.
 * Returns the confirmation reply text, or '' if no order was created.
 */
function waTryAutoCreateOrder_(recipient, rawText) {
  rawText = custDigits_(rawText); // "০১৭…" and "পরিমাণ: ২" count too
  var parsed;
  try { parsed = parseWhatsappOrderText_(rawText); } catch (e) { return ''; }
  if (!parsed || !parsed.phone || !parsed.address) return '';

  var design = parsed.design;
  if (!design) {
    var recalled = waRecallInterest_(recipient);
    if (!recalled) return '';
    design = recalled;
  }

  var products = [];
  try { products = waFetchCatalogProducts_(); } catch (e) {}
  var matched = waMatchCatalogProducts_(design, products)[0];
  var priceInfo = waPriceForRequest_(matched, rawText + ' ' + design);

  // The order's total includes delivery, as on the website: it is what the courier collects. The shop's own price
  // counts, not an amount the customer typed (that is kept in the note for the confirmation call).
  var qty = parseInt(parsed.qty, 10) || 1;
  var district = custDistrict_(parsed.district, parsed.address);
  var charge = opsDeliveryCharge_(district, qty);
  var typed = Number(parsed.total) || 0;
  var total = priceInfo && priceInfo.price > 0 ? String(priceInfo.price * qty + charge) : parsed.total;
  if (!total || Number(total) <= 0) return ''; // not enough to safely create a priced order

  var name = parsed.name || 'WhatsApp গ্রাহক';
  var orderDesign = matched ? (matched.name + (priceInfo && priceInfo.type ? ' (' + priceInfo.type + ')' : '')) : design;
  var result;
  try {
    result = submitWhatsappMiniOrder({
      name: name,
      phone: parsed.phone,
      district: district,
      address: parsed.address,
      design: orderDesign,
      qty: parsed.qty || '1',
      total: total,
      payment: parsed.payment || 'Cash On Delivery',
      notes: 'WhatsApp bot (auto)' + (typed > 0 && String(typed) !== String(total) ? ' · গ্রাহকের লেখা মোট: ' + typed : ''),
      sendCourierNow: false
    });
  } catch (e) {
    try { recordAutomationLog_('WHATSAPP_BOT_ORDER', false, 0, 0, String(e && e.message || e).slice(0, 200)); } catch (logErr) {}
    return '';
  }
  if (!result || !result.ok) return '';

  try { recordAutomationLog_('WHATSAPP_BOT_ORDER', true, 0, 0, 'order ' + result.orderId); } catch (logErr2) {}
  return '✅ ধন্যবাদ! আপনার অর্ডার নেওয়া হয়েছে।\n\nঅর্ডার আইডি: ' + result.orderId +
    '\nপণ্য: ' + orderDesign + ' × ' + qty +
    '\nমোট: ৳' + total + (priceInfo && priceInfo.price > 0 ? (charge ? ' (ডেলিভারি ৳' + charge + ' সহ)' : ' (ডেলিভারি ফ্রি)') : '') + '\nঠিকানা: ' + parsed.address + '\n\nকোনো ভুল থাকলে এখানেই লিখুন। আমরা শীঘ্রই ফোনে যোগাযোগ করে নিশ্চিত করব।';
}

/** District for the delivery charge: "Dhaka" / "মিরপুর, ঢাকা" → "ঢাকা"; the address counts only when no district is given. */
function custDistrict_(district, address) {
  var d = String(district || '').trim();
  if (/^(ঢাকা|dhaka)(\s*(জেলা|city|সিটি|district))?[.।\s]*$/i.test(d)) return 'ঢাকা';
  if (d) return d;
  return /(ঢাকা|dhaka)[\s.।-]*\d*$/i.test(String(address || '').trim()) ? 'ঢাকা' : '';
}

/**
 * The WhatsApp-channel reply builder: order auto-create, then a staff-taught correction (if one
 * was taught for this question — see botFindCorrection_), then catalog product match (with
 * photos), then the existing generic FAQ reply — personalized with the customer's last order
 * status when they're a returning customer (waReturningCustomerNote_) — as a last resort.
 * Returns { text, imagesSent } — imagesSent is informational only (images are sent inline here
 * since they need the recipient, not just reply text).
 */
function waBuildSmartReply_(recipient, rawText, isReturning) {
  var orderReply = '';
  try { orderReply = waTryAutoCreateOrder_(recipient, rawText); } catch (e) {}
  if (orderReply) return { text: orderReply, imagesSent: 0, specific: true };

  var corrected = '';
  try { corrected = botFindCorrection_(rawText); } catch (e) {}
  if (corrected) return { text: corrected, imagesSent: 0, specific: true };

  var priority = custPriorityReply_(rawText, { phone: recipient });
  if (priority) return { text: priority, imagesSent: 0, specific: true };

  var products = [];
  try { products = waFetchCatalogProducts_(); } catch (e) {}
  var matches = products.length ? waMatchCatalogProducts_(rawText, products) : [];
  if (!matches.length && custTopic_(rawText) === 'price') matches = waMatchCatalogProducts_(waRecallInterest_(recipient), products).slice(0, 1);
  if (matches.length) {
    var imagesSent = 0;
    matches.slice(0, WA_MAX_IMAGES_).forEach(function (p) {
      if (!p.image) return;
      var imageUrl = /^https?:\/\//i.test(p.image) ? p.image : 'https://muslimabaya.com' + (p.image.indexOf('/') === 0 ? '' : '/') + p.image;
      var sent = waSendImage_(recipient, imageUrl, p.name + ' — ' + waFormatPrice_(p));
      if (sent && sent.ok) imagesSent++;
    });
    waRememberInterest_(recipient, matches[0].name);
    return { text: waBuildCatalogReplyText_(matches), imagesSent: imagesSent, specific: true };
  }

  var built = buildMessengerAutoReplyWithMatch_(rawText);
  var fallback = built.text;
  if (isReturning && !built.specific) {
    var note = '';
    try { note = waReturningCustomerNote_(recipient); } catch (e) {}
    if (note) fallback = note + fallback;
  }
  return { text: fallback, imagesSent: 0, specific: built.specific };
}

/**
 * The Facebook-Messenger-channel reply builder — the msgrBuildSmartReply_/sendMessengerText_
 * counterpart of waBuildSmartReply_ above. Same priority order (order auto-create, a taught
 * correction, then catalog product match), but matched products are sent as a Messenger photo
 * "product card" (msgrSendProductCard_ in Code.gs — photo, name, price, an "অর্ডার করুন" button
 * linking to the product page) instead of a bare WhatsApp image+caption, since Messenger's Send
 * API has no inline image+caption message type.
 *
 * Returns { text, imagesSent, specific } — specific carries the same meaning
 * buildMessengerAutoReplyWithMatch_ already gives messengerWebhook_ (false only on that function's
 * final generic catch-all), so the webhook's existing isNew-greeting and returning-customer-note
 * logic (which both key off "specific") needs no change for this richer reply to slot into it.
 *
 * recipientKey namespaces the PSID (msgr:<pageId>:<psid>) before it's handed to
 * waTryAutoCreateOrder_/waRememberInterest_/waRecallInterest_, so a Messenger conversation's
 * "last product I asked about" cache can never collide with a WhatsApp phone number using the
 * same cache keys.
 */
function msgrBuildSmartReply_(pageId, psid, rawText) {
  var recipientKey = 'msgr:' + pageId + ':' + psid;

  var orderReply = '';
  try { orderReply = waTryAutoCreateOrder_(recipientKey, rawText); } catch (e) {}
  if (orderReply) return { text: orderReply, imagesSent: 0, specific: true, orderCreated: true };

  var corrected = '';
  try { corrected = botFindCorrection_(rawText); } catch (e) {}
  if (corrected) return { text: corrected, imagesSent: 0, specific: true };

  var priority = custPriorityReply_(rawText, { orderId: custTopic_(rawText) === 'status' ? msgrChatOrderId_(pageId, psid) : '' });
  if (priority) return { text: priority, imagesSent: 0, specific: true };

  var products = [];
  try { products = waFetchCatalogProducts_(); } catch (e) {}
  var matches = products.length ? waMatchCatalogProducts_(rawText, products) : [];
  if (!matches.length && custTopic_(rawText) === 'price') matches = waMatchCatalogProducts_(waRecallInterest_(recipientKey), products).slice(0, 1);
  if (matches.length) {
    var cardsSent = 0;
    matches.slice(0, WA_MAX_IMAGES_).forEach(function (p) {
      var imageUrl = p.image ? (/^https?:\/\//i.test(p.image) ? p.image : 'https://muslimabaya.com' + (p.image.indexOf('/') === 0 ? '' : '/') + p.image) : '';
      var sent = msgrSendProductCard_(pageId, psid, p.name, waFormatPrice_(p), waProductUrl_(p), imageUrl);
      if (sent && sent.ok) cardsSent++;
    });
    try { waRememberInterest_(recipientKey, matches[0].name); } catch (e) {}
    return { text: waBuildCatalogReplyText_(matches), imagesSent: cardsSent, specific: true, productInterest: true };
  }

  var built = buildMessengerAutoReplyWithMatch_(rawText);
  return { text: built.text, imagesSent: 0, specific: built.specific };
}
