/**
 * Order confirmation on WhatsApp, sent by the API number with one click on the order page (admin-order.html):
 * the ordered product's photo, the order's details and two buttons. When the customer answers "হ্যাঁ" (a tap or a
 * typed yes) a thank-you goes back by itself and the owner is told on Telegram.
 *
 * WhatsApp's rule: free text may go only within 24 hours of the customer's own last message to this number. Then the
 * message counts in the 1,000 free ones a month. Otherwise it must be Meta's approved template, which Meta charges
 * for: only when the owner turned WA_CONFIRM_PAID_ON on. Never on by itself.
 *
 * The order's status is not changed by the customer's answer: a person confirms it (that also sends the Meta Purchase).
 */
var WA_CONFIRM_SHEET_ = 'WaOrderConfirm';
var WA_CONFIRM_KEEP_ = 1500;
var WA_CONFIRM_PAID_KEY_ = 'WA_CONFIRM_PAID_ON';
var WA_CONFIRM_TEMPLATE_ = 'ma_order_confirm';
var WA_CONFIRM_DAYS_MS_ = 3 * 24 * 3600000; // a typed "yes" later than this is about something else
var WA_CONFIRM_YES_TITLE_ = '✅ হ্যাঁ, ঠিক আছে';
var WA_CONFIRM_EDIT_TITLE_ = '✏️ বদলাতে চাই';
var WA_CONFIRM_SAMPLE_PHOTO_ = 'https://muslimabaya.com/images/admin/admin-icon-192.png';

function waConfirmPaidOn_() {
  try { return PropertiesService.getScriptProperties().getProperty(WA_CONFIRM_PAID_KEY_) === 'true'; } catch (e) { return false; }
}

// ---- what was sent, and what the customer said ----

function waConfirmSheet_() {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName(WA_CONFIRM_SHEET_);
  if (!sh) {
    sh = ss.insertSheet(WA_CONFIRM_SHEET_);
    sh.appendRow(['Time', 'OrderId', 'Phone', 'Name', 'MessageId', 'Answer']);
    try { sh.hideSheet(); } catch (e) {}
  }
  return sh;
}

function waConfirmRemember_(orderId, waId, name, messageId) {
  var sh = waConfirmSheet_();
  sh.appendRow([new Date(), orderId, "'" + waId, "'" + String(name || '').slice(0, 80), messageId || '', 'waiting']);
  var last = sh.getLastRow();
  if (last > WA_CONFIRM_KEEP_ + 300) sh.deleteRows(2, last - 1 - WA_CONFIRM_KEEP_);
}

/** The newest row that passes, or null. */
function waConfirmFind_(test) {
  var clean = function (v) { return String(v == null ? '' : v).replace(/^'/, ''); };
  var values = waConfirmSheet_().getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    var r = values[i], row = { row: i + 1, at: msgrCellMs_(r[0]), orderId: clean(r[1]), phone: clean(r[2]), name: clean(r[3]), messageId: clean(r[4]), answer: clean(r[5]) };
    if (test(row)) return row;
  }
  return null;
}

// ---- sending ----

function waConfirmPhone_(phone) {
  var d = normalizePhone_(phone);
  return /^01\d{9}$/.test(d) ? '88' + d : '';
}

/** Did this customer write to our number in the last 24 hours? */
function waCustomerOpen_(waId) {
  var rows = msgrContactsSheet_().getDataRange().getValues(), at = msgrFindContactRow_(rows, WA_CHANNEL_ID_, waId);
  return at !== -1 && msgrCellMs_(rows[at - 1][MC.LAST_IN - 1]) + WA_STAFF_WINDOW_MS_ > Date.now();
}

function waConfirmMoney_(n) { return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

/** The template's seven values, in order. Meta allows no line breaks in them. */
function waConfirmValues_(o) {
  return [waTemplateValue_(o.name || 'গ্রাহক', 60), waTemplateValue_(o.orderId, 60),
    waTemplateValue_((o.items || []).join('; '), 600), waTemplateValue_(o.size, 120),
    waConfirmMoney_(o.total), waConfirmMoney_(o.due),
    waTemplateValue_([o.address, o.district && String(o.address).indexOf(o.district) === -1 ? o.district : ''].filter(String).join(', '), 200)];
}

var WA_CONFIRM_BODY_ = 'আসসালামু আলাইকুম {{1}},\nMuslim Abaya থেকে বলছি। আপনার অর্ডারটি পাঠানোর আগে একবার মিলিয়ে নিন:\n\n' +
  'অর্ডার নম্বর: {{2}}\nপণ্য: {{3}}\nসাইজ: {{4}}\nমোট: {{5}} টাকা (ডেলিভারি চার্জসহ)\nডেলিভারির সময় দেবেন: {{6}} টাকা\nঠিকানা: {{7}}\n\n' +
  'সব ঠিক থাকলে নিচের বোতামে চাপুন বা "হ্যাঁ" লিখে জানান।';

function waConfirmText_(values) {
  return WA_CONFIRM_BODY_.replace(/\{\{(\d)\}\}/g, function (m, n) { return values[n - 1]; });
}

/**
 * Photo addresses of the order, ordered colour only. fallback is the page's own find, for orders without product IDs;
 * only photos of our own site are accepted.
 */
function waConfirmPhotos_(order, fallback) {
  var out = [], images = orderAlertProductImages_();
  (order.cartItems || []).slice(0, 5).forEach(function (it) {
    var picked = it ? orderAlertPhotoFor_(it, images) : null;
    if (picked && picked.url && picked.exact && out.indexOf(picked.url) === -1) out.push(picked.url);
  });
  if (!out.length) {
    String(fallback || '').split('\n').slice(0, 5).forEach(function (u) {
      var url = orderAlertStoreImage_(orderAlertAbsoluteImageUrl_(u));
      if (url && out.indexOf(url) === -1) out.push(url);
    });
  }
  return out;
}

function waConfirmRefuse_(error, message) { return { ok: false, error: error, message: message }; }

/** AdminWaConfirmSend: OrderId, Photos (one address a line), Again ('true' = send a second time). */
function waConfirmSend_(e) {
  var got = adminOrderGet_(e); // checks the login and the staff role too
  if (!got.ok) return got;
  var o = got.order, to = waConfirmPhone_(o.phone), props = PropertiesService.getScriptProperties();
  if (!to) return waConfirmRefuse_('BAD_PHONE', 'কাস্টমারের মোবাইল নম্বর ঠিক নেই।');
  if (!props.getProperty('WHATSAPP_ACCESS_TOKEN') || !props.getProperty('WHATSAPP_PHONE_NUMBER_ID')) return waConfirmRefuse_('NOT_SET_UP', 'WhatsApp API সেটআপ করা নেই।');
  var lock = LockService.getScriptLock(), cache = CacheService.getScriptCache(), busyKey = 'wa_confirm_busy_' + o.orderId;
  lock.waitLock(10000);
  try {
    if (cache.get(busyKey)) return waConfirmRefuse_('BUSY', 'এই অর্ডারের মেসেজ এইমাত্র পাঠানো হয়েছে। এক মিনিট পরে আবার চেষ্টা করুন।');
    var before = waConfirmFind_(function (r) { return r.orderId === o.orderId && r.phone === to && r.answer !== 'failed'; });
    if (before && param_(e, 'Again') !== 'true') return waConfirmRefuse_('ALREADY_SENT', 'এই অর্ডারের কনফার্ম মেসেজ আগেই পাঠানো হয়েছে।');
    cache.put(busyKey, '1', 60);
  } finally { lock.releaseLock(); }
  var res;
  try { res = waConfirmDeliver_(o, to, param_(e, 'Photos')); }
  catch (err) { res = waConfirmRefuse_('SEND_FAILED', 'পাঠানো যায়নি: ' + String(err && err.message || err).slice(0, 160)); }
  if (!res.ok && res.error !== 'UNSURE') { try { cache.remove(busyKey); } catch (removeErr) {} }
  return res;
}

function waConfirmDeliver_(o, to, fallbackPhotos) {
  var open = waCustomerOpen_(to), paidOn = waConfirmPaidOn_();
  if (!open && !paidOn) return waConfirmRefuse_('WINDOW_CLOSED', 'কাস্টমার গত ২৪ ঘণ্টায় 01947-186391-এ মেসেজ দেননি, তাই ফ্রিতে পাঠানো যাবে না।');
  if (open && !paidOn && waCount_().free >= WA_FREE_MONTHLY_) return waConfirmRefuse_('FREE_USED_UP', 'এ মাসের ১,০০০ ফ্রি মেসেজ শেষ।');
  // Free message: the same tidy text as the order page's own WhatsApp button. The paid template's words are fixed by Meta.
  var values = waConfirmValues_(o), text = open ? orderMessageText(o, 'সব ঠিক থাকলে নিচের *হ্যাঁ* বোতামে চাপুন, অথবা লিখে জানান।') : waConfirmText_(values), body;
  var photos = waConfirmPhotos_(o, fallbackPhotos).map(waProductPhotoId_).filter(String);
  if (open) {
    // Each further product's photo first, so the details and buttons stay last.
    photos.slice(1).forEach(function (id) { waPostMessage_(to, { type: 'image', image: { id: id } }); });
    // A message with buttons holds 1,024 characters: a longer order goes first as plain text.
    var long = text.length > 1024;
    if (long) {
      var first = waPostMessage_(to, { type: 'text', text: { preview_url: false, body: text.slice(0, 4000) } });
      if (!first.ok && !first.unsure) return waConfirmRefuse_('SEND_FAILED', 'WhatsApp নেয়নি: ' + (first.message || first.code || ''));
    }
    var box = { type: 'button', body: { text: long ? 'উপরে অর্ডার ' + o.orderId + '-এর সব তথ্য দেওয়া আছে। সব কি ঠিক আছে?' : text }, action: { buttons: [
      { type: 'reply', reply: { id: 'cfm_yes:' + o.orderId, title: WA_CONFIRM_YES_TITLE_ } },
      { type: 'reply', reply: { id: 'cfm_edit:' + o.orderId, title: WA_CONFIRM_EDIT_TITLE_ } }] } };
    if (photos.length) box.header = { type: 'image', image: { id: photos[0] } };
    body = { type: 'interactive', interactive: box };
  } else {
    if (!photos.length) return waConfirmRefuse_('NO_PHOTO', 'এই পণ্যের ছবি পাওয়া যায়নি, তাই অটো মেসেজ পাঠানো হয়নি।');
    body = { type: 'template', template: { name: WA_CONFIRM_TEMPLATE_, language: { code: WA_TEMPLATE_LANG_ }, components: [
      { type: 'header', parameters: [{ type: 'image', image: { id: photos[0] } }] },
      { type: 'body', parameters: values.map(function (v) { return { type: 'text', text: v }; }) },
      { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: 'cfm_yes:' + o.orderId }] },
      { type: 'button', sub_type: 'quick_reply', index: '1', parameters: [{ type: 'payload', payload: 'cfm_edit:' + o.orderId }] }] } };
  }
  var sent = waPostMessage_(to, body);
  if (!sent.ok && !sent.unsure) return waConfirmRefuse_('SEND_FAILED', 'WhatsApp নেয়নি: ' + (sent.message || sent.code || ''));
  // The message is out: a problem in our own notes must not make anyone send it again.
  try { waConfirmRemember_(o.orderId, to, o.name, sent.messageId); } catch (sheetErr) {}
  try { msgrRecordMessage_(WA_CHANNEL_ID_, to, 'out', (photos.length ? '📷 ' : '') + text, sent.messageId || '', 'Bot', '', [], o.name); } catch (inboxErr) {}
  if (sent.unsure) return waConfirmRefuse_('UNSURE', 'Meta উত্তর দেয়নি। মেসেজ গিয়ে থাকতে পারে, আবার পাঠানোর আগে ইনবক্স দেখুন।');
  return { ok: true, photo: photos.length > 0, paid: !open };
}

// ---- the invoice PDF ----

/**
 * AdminWaInvoiceSend: OrderId, Pdf (base64, made by the order page). Only within the customer's 24 hours, which their
 * "হ্যাঁ" to the confirmation opens; there is no paid way.
 */
function waInvoiceSend_(e) {
  var got = adminOrderGet_(e); // checks the login and the staff role too
  if (!got.ok) return got;
  var o = got.order, to = waConfirmPhone_(o.phone), props = PropertiesService.getScriptProperties(), raw = String(param_(e, 'Pdf') || '');
  if (!to) return waConfirmRefuse_('BAD_PHONE', 'কাস্টমারের মোবাইল নম্বর ঠিক নেই।');
  if (!props.getProperty('WHATSAPP_ACCESS_TOKEN') || !props.getProperty('WHATSAPP_PHONE_NUMBER_ID')) return waConfirmRefuse_('NOT_SET_UP', 'WhatsApp API সেটআপ করা নেই।');
  if (!/^JVBERi[A-Za-z0-9+\/=]+$/.test(raw) || raw.length > 7000000) return waConfirmRefuse_('BAD_PDF', 'ইনভয়েসের PDF ঠিক নেই বা অনেক বড়।'); // "JVBERi" is "%PDF-"
  if (!waCustomerOpen_(to)) return waConfirmRefuse_('WINDOW_CLOSED', 'কাস্টমার গত ২৪ ঘণ্টায় 01947-186391-এ মেসেজ দেননি।');
  if (!waConfirmPaidOn_() && waCount_().free >= WA_FREE_MONTHLY_) return waConfirmRefuse_('FREE_USED_UP', 'এ মাসের ১,০০০ ফ্রি মেসেজ শেষ।');
  var lock = LockService.getScriptLock(), cache = CacheService.getScriptCache(), busyKey = 'wa_invoice_busy_' + o.orderId;
  lock.waitLock(10000);
  try {
    if (cache.get(busyKey)) return waConfirmRefuse_('BUSY', 'এই অর্ডারের ইনভয়েস এইমাত্র পাঠানো হয়েছে। এক মিনিট পরে আবার চেষ্টা করুন।');
    cache.put(busyKey, '1', 60);
  } finally { lock.releaseLock(); }
  var name = 'Invoice ' + String(o.orderId).replace(/[^A-Za-z0-9_-]/g, '') + '.pdf', caption = 'আপনার অর্ডার ' + o.orderId + '-এর ইনভয়েস। Muslim Abaya থেকে কেনাকাটার জন্য ধন্যবাদ।';
  var id = waUploadPhoto_(Utilities.newBlob(Utilities.base64Decode(raw), 'application/pdf', name));
  var sent = id ? waPostMessage_(to, { type: 'document', document: { id: id, filename: name, caption: caption } }) : { ok: false, message: 'PDF আপলোড হয়নি।' };
  if (!sent.ok && !sent.unsure) {
    try { cache.remove(busyKey); } catch (removeErr) {}
    return waConfirmRefuse_('SEND_FAILED', 'WhatsApp নেয়নি: ' + (sent.message || sent.code || ''));
  }
  try { msgrRecordMessage_(WA_CHANNEL_ID_, to, 'out', '📄 ' + caption, sent.messageId || '', 'Bot', '', [], o.name); } catch (inboxErr) {}
  if (sent.unsure) return waConfirmRefuse_('UNSURE', 'Meta উত্তর দেয়নি। ইনভয়েস গিয়ে থাকতে পারে, আবার পাঠানোর আগে ইনবক্স দেখুন।');
  return { ok: true };
}

// ---- the customer's answer ----

var WA_YES_WORDS_ = ['হ্যাঁ', 'হ্যা', 'হাঁ', 'হা', 'জি', 'জী', 'জ্বি', 'জ্বী', 'ঠিক', 'ওকে', 'কনফার্ম', 'ha', 'haa', 'hae', 'hya', 'hea', 'ji', 'jee', 'yes', 'yess', 'ok', 'okay', 'okey', 'thik', 'tik', 'confirm', 'confirmed'];
var WA_YES_FILLER_ = ['আছে', 'সব', 'আপু', 'ভাই', 'ভাইয়া', 'করুন', 'করেন', 'ধন্যবাদ', 'ache', 'ase', 'sob', 'shob', 'apu', 'vai', 'bhai', 'vaiya', 'koren', 'korun', 'thanks'];

/** A message that says only yes: "Ha", "জি ঠিক আছে আপু". Any other word, or a question, is not a yes. */
function waIsYes_(text) {
  var raw = String(text || '').normalize('NFC').toLowerCase();
  if (/[?؟]/.test(raw)) return false;
  var words = raw.replace(/[^a-z\u0980-\u09ff]+/g, ' ').replace(/[।]/g, ' ').trim().split(/\s+/).filter(String);
  if (/\d|[০-৯]/.test(raw) || !words.length || words.length > 6) return false;
  var list = function (a) { return a.map(function (w) { return w.normalize('NFC'); }); }, yes = list(WA_YES_WORDS_), filler = list(WA_YES_FILLER_);
  return words.some(function (w) { return yes.indexOf(w) !== -1; }) &&
    words.every(function (w) { return yes.indexOf(w) !== -1 || filler.indexOf(w) !== -1; });
}

/** { text } when this message answers a confirmation (empty text = say nothing), else null: the usual bot answers. */
function waConfirmAnswer_(from, message) {
  var i = (message && message.interactive) || {}, id = String((i.button_reply || {}).id || ((message && message.button) || {}).payload || '');
  var tap = /^cfm_(yes|edit):(.+)$/.exec(id), what = '', row = null;
  if (tap) {
    what = tap[1];
    row = waConfirmFind_(function (r) { return r.phone === String(from) && r.orderId === tap[2]; });
    if (!row) return { text: '' };
  } else {
    if (!message || message.type !== 'text' || !waIsYes_((message.text || {}).body) || custHumanActive_(WA_CHANNEL_ID_, from)) return null;
    row = waConfirmFind_(function (r) { return r.phone === String(from) && r.answer !== 'failed'; });
    if (!row || row.answer === 'yes' || row.at + WA_CONFIRM_DAYS_MS_ < Date.now()) return null;
    what = 'yes';
  }
  if (row.answer === what) return { text: '' }; // tapped twice
  waConfirmSheet_().getRange(row.row, 6).setValue(what);
  var link = 'https://muslimabaya.com/admin-order?id=' + encodeURIComponent(row.orderId), who = (row.name ? row.name + ' · ' : '') + '0' + row.phone.slice(3);
  try {
    sendTelegramText_(what === 'yes' ? '✅ কাস্টমার অর্ডার মিলিয়ে "হ্যাঁ" বলেছেন\n' + row.orderId + '\n' + who + '\n\nস্ট্যাটাস Confirmed করুন: ' + link
      : '✏️ কাস্টমার অর্ডারে কিছু বদলাতে চান\n' + row.orderId + '\n' + who + '\n\n' + link);
  } catch (e) {}
  if (what === 'edit') return { text: 'জি অবশ্যই। অর্ডার ' + row.orderId + '-এ কী বদলাতে চান (সাইজ, রং, পরিমাণ বা ঠিকানা) এখানে লিখে জানান। আমাদের টিম দেখে আপনাকে জানাবে।' };
  return { text: 'ধন্যবাদ' + (row.name ? ' ' + row.name : '') + '! 🌸\n\nআপনার সম্মতি পেয়েছি। অর্ডার ' + row.orderId + ' এখন পাঠানোর জন্য প্রস্তুত করা হবে, ইনশাআল্লাহ।\n\n' +
    '🚚 ঢাকায় ২-৩ দিন, ঢাকার বাইরে ৩-৫ দিন সময় লাগে।\n📦 পার্সেল পেয়ে কোনো সমস্যা হলে ২৪ ঘণ্টার মধ্যে এখানেই জানাবেন।\n\nMuslim Abaya-র সাথে থাকার জন্য ধন্যবাদ।' };
}

/** Meta reports later that a confirmation did not arrive (no WhatsApp on that phone, for example). */
function waConfirmFailed_(statuses) {
  (statuses || []).forEach(function (s) {
    if (!s || s.status !== 'failed' || !s.id) return;
    try {
      var row = waConfirmFind_(function (r) { return r.messageId === String(s.id); });
      if (!row || row.answer !== 'waiting') return;
      waConfirmSheet_().getRange(row.row, 6).setValue('failed');
      sendTelegramText_('⚠️ কনফার্ম মেসেজ কাস্টমারের কাছে পৌঁছায়নি\n' + row.orderId + ' · 0' + row.phone.slice(3) + '\nকারণ: ' +
        String(((s.errors || [])[0] || {}).title || 'জানা যায়নি').slice(0, 120) + '\n\nফোনে কথা বলে নিন: https://muslimabaya.com/admin-order?id=' + encodeURIComponent(row.orderId));
    } catch (e) {}
  });
}

// ---- the paid template (admin-whatsapp-assistant.html, owner only) ----

function waConfirmTemplateRequest_(headerHandle) {
  return { name: WA_CONFIRM_TEMPLATE_, language: WA_TEMPLATE_LANG_, category: 'UTILITY', components: [
    { type: 'HEADER', format: 'IMAGE', example: { header_handle: [headerHandle] } },
    { type: 'BODY', text: WA_CONFIRM_BODY_, example: { body_text: [['আয়েশা', 'MA-20261229-1234', 'মেরুন আবায়া সেট', 'Body 46 · Length 52', '2,535', '2,535', 'মিরপুর ১০, ঢাকা']] } },
    { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'হ্যাঁ, ঠিক আছে' }, { type: 'QUICK_REPLY', text: 'বদলাতে চাই' }] }] };
}

/** Meta wants a sample picture with the template: uploaded to the token's own app. Returns its handle. */
function waConfirmSampleHandle_(token) {
  var info = whatsappSetupGraphGet_('debug_token?input_token=' + encodeURIComponent(token), token);
  var appId = String(((info.body || {}).data || {}).app_id || '');
  if (!/^\d+$/.test(appId)) throw new Error('Meta অ্যাপের পরিচয় পাওয়া যায়নি।');
  var photo = UrlFetchApp.fetch(WA_CONFIRM_SAMPLE_PHOTO_, { muteHttpExceptions: true });
  if (photo.getResponseCode() !== 200) throw new Error('নমুনার ছবি পাওয়া যায়নি।');
  var bytes = photo.getBlob().getBytes(), auth = { Authorization: 'OAuth ' + token };
  var start = JSON.parse(UrlFetchApp.fetch('https://graph.facebook.com/v23.0/' + appId + '/uploads?file_name=sample.png&file_length=' + bytes.length + '&file_type=image%2Fpng',
    { method: 'post', headers: auth, muteHttpExceptions: true }).getContentText() || '{}');
  if (!start.id) throw new Error(whatsappSetupSafeError_(start, token, ''));
  var up = JSON.parse(UrlFetchApp.fetch('https://graph.facebook.com/v23.0/' + start.id, { method: 'post', contentType: 'application/octet-stream',
    headers: { Authorization: 'OAuth ' + token, file_offset: '0' }, payload: bytes, muteHttpExceptions: true }).getContentText() || '{}');
  if (!up.h) throw new Error(whatsappSetupSafeError_(up, token, ''));
  return String(up.h);
}

function waConfirmTemplateCreate_() {
  var a = waTemplateAccess_();
  if (!a.token || !a.waba) return { ok: false, message: 'আগে সেটআপ পেজে WhatsApp credentials দিন।' };
  if (waTemplateStatus_(WA_CONFIRM_TEMPLATE_).status !== 'NONE') return { ok: true };
  try {
    var res = UrlFetchApp.fetch('https://graph.facebook.com/v23.0/' + encodeURIComponent(a.waba) + '/message_templates', { method: 'post', contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + a.token }, payload: JSON.stringify(waConfirmTemplateRequest_(waConfirmSampleHandle_(a.token))), muteHttpExceptions: true });
    var body = JSON.parse(res.getContentText() || '{}');
    return body.id ? { ok: true } : { ok: false, message: 'Meta নেয়নি: ' + whatsappSetupSafeError_(body, a.token, '') };
  } catch (err) { return { ok: false, message: String(err && err.message || err).split(a.token).join('[গোপন]').slice(0, 220) }; }
}

function waConfirmState_() { return { paid: waConfirmPaidOn_(), template: waTemplateStatus_(WA_CONFIRM_TEMPLATE_) }; }

/** Owner only (checked by waAssistantAdminHandle_). */
function waConfirmAdmin_(type, on) {
  if (type === 'AdminWaConfirmTemplate') {
    var made = waConfirmTemplateCreate_();
    if (!made.ok) return { ok: false, error: 'TEMPLATE_FAILED', message: made.message };
  } else {
    if (on && waTemplateStatus_(WA_CONFIRM_TEMPLATE_).status !== 'APPROVED') return { ok: false, error: 'TEMPLATE_NOT_READY', message: 'Meta এখনো মেসেজের নমুনাটা অনুমোদন দেয়নি। আগে ধাপ ১ শেষ করুন।' };
    PropertiesService.getScriptProperties().setProperty(WA_CONFIRM_PAID_KEY_, on ? 'true' : 'false');
  }
  return { ok: true, confirm: waConfirmState_() };
}
