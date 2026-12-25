/**
 * Answer a WhatsApp customer from anywhere. The customer always sees the shop's API number.
 *
 *  - Telegram: every new WhatsApp message is alerted by the bot; a Reply to that alert reaches the Worker
 *    (/_ma/tg-hook), which posts it here (handleWaTelegramReply_) and it is sent to the customer.
 *  - Staff phone (WA_STAFF_PHONE_): gets a copy of every customer message from the API number; a Reply (swipe) to
 *    the copy is sent to that customer. WhatsApp allows free messages only for 24 hours after the staff phone last
 *    wrote to the API number, so outside that time no copy is sent and the Telegram alert says how to turn it on.
 *
 * Sheet "WaReplyMap" remembers which alert or copy belongs to which customer.
 */
var WA_STAFF_PHONE_ = '8801971642683';
var WA_RELAY_SHEET_ = 'WaReplyMap';
var WA_RELAY_KEEP_ = 1500;
var WA_STAFF_LAST_IN_KEY_ = 'WA_STAFF_LAST_IN';
var WA_STAFF_WINDOW_MS_ = 24 * 3600000 - 5 * 60000;

function waRelaySheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(WA_RELAY_SHEET_);
  if (!sh) {
    sh = ss.insertSheet(WA_RELAY_SHEET_);
    sh.appendRow(['Time', 'Key', 'CustomerId']);
    try { sh.hideSheet(); } catch (e) {}
  }
  return sh;
}

function waRelayRemember_(key, customerId) {
  if (!key || !customerId) return;
  var sh = waRelaySheet_();
  // The leading apostrophe keeps a long number as text.
  sh.appendRow([new Date(), String(key), "'" + String(customerId)]);
  var last = sh.getLastRow();
  if (last > WA_RELAY_KEEP_ + 300) sh.deleteRows(2, last - 1 - WA_RELAY_KEEP_);
}

function waRelayFind_(key) {
  var values = waRelaySheet_().getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (String(values[i][1]) === String(key)) return String(values[i][2] || '').replace(/^'/, '');
  }
  return '';
}

function waIsStaffPhone_(waId) {
  var d = String(waId || '').replace(/\D/g, '');
  return d.length >= 10 && d.slice(-10) === WA_STAFF_PHONE_.slice(-10);
}

function waStaffWindowOpen_() {
  var at = Number(PropertiesService.getScriptProperties().getProperty(WA_STAFF_LAST_IN_KEY_) || 0);
  return at > 0 && Date.now() - at < WA_STAFF_WINDOW_MS_;
}

/** The customer is already on WhatsApp: the bot must not send them to another number. */
function waOwnChannelText_(text) {
  return String(text || '')
    .replace(/^WhatsApp: 01971642683\n/gm, '')
    .replace(/WhatsApp করুন: 01971642683/g, 'এখানেই লিখুন');
}

/** One new customer message → Telegram alert and staff-phone copy. One failing never stops the other. */
function waRelayAnnounce_(customerId, name, label, message) {
  var open = false;
  try { open = waStaffWindowOpen_(); } catch (e) {}
  try {
    var tg = whatsappNotifyOwner_(customerId, name, label, message, open);
    if (tg && tg.ok && tg.messageId) waRelayRemember_('tg:' + tg.messageId, customerId);
  } catch (tgErr) {}
  if (!open) return;
  try {
    var copy = sendWhatsAppText_(WA_STAFF_PHONE_, '💬 ' + (name ? name + ' · ' : '') + '+' + String(customerId).replace(/\D/g, '') + '\n\n' +
      whatsappMessageLabel_(label) + '\n\n↩️ উত্তর দিতে এই মেসেজটা টেনে Reply করুন');
    if (copy && copy.ok) waRelayRemember_('wa:' + copy.messageId, customerId);
  } catch (waErr) {}
}

/** Sends one staff answer and stores it in the inbox. */
function waRelaySend_(customerId, text, by) {
  var body = String(text || '').trim();
  if (!body) return { ok: false, message: 'লেখা পাওয়া যায়নি।' };
  if (body.length > 2000) return { ok: false, message: 'মেসেজ ২০০০ অক্ষরের বেশি হতে পারবে না।' };
  var sent = sendWhatsAppText_(customerId, body);
  if (!sent || !sent.ok) return { ok: false, message: String((sent && (sent.message || sent.error)) || 'WhatsApp-এ পাঠানো যায়নি।').slice(0, 240) };
  // Already with the customer: a storing problem must not look like a failed send.
  try { msgrRecordMessage_(WA_CHANNEL_ID_, customerId, 'out', body, sent.messageId || '', by, ''); } catch (recErr) {}
  return { ok: true, messageId: sent.messageId || '' };
}

/** Messages from the staff phone are never customer chats. Returns true when the message was from it. */
function waRelayHandleStaff_(message) {
  var from = String(message && message.from || '');
  if (!waIsStaffPhone_(from)) return false;
  var mid = String(message.id || '');
  var cache = CacheService.getScriptCache();
  if (mid && cache.get('wa_staff_' + mid)) return true; // the same event again
  if (mid) cache.put('wa_staff_' + mid, '1', 21600);
  PropertiesService.getScriptProperties().setProperty(WA_STAFF_LAST_IN_KEY_, String(Date.now()));
  if (message.type === 'reaction') return true;
  var quoted = String((message.context && message.context.id) || '');
  if (!quoted) {
    sendWhatsAppText_(from, '✅ আগামী ২৪ ঘণ্টা গ্রাহকের মেসেজের কপি এই নম্বরে আসবে।\n\nগ্রাহককে উত্তর দিতে তার মেসেজটা টেনে Reply করে লিখুন। এই মেসেজটা কোনো গ্রাহকের কাছে যায়নি।');
    return true;
  }
  var customer = waRelayFind_('wa:' + quoted);
  if (!customer) {
    sendWhatsAppText_(from, '⚠️ উত্তরটা কারও কাছে যায়নি: যে মেসেজে Reply করেছেন, সেটা কোন গ্রাহকের তা পাওয়া যায়নি। ইনবক্স থেকে দিন: https://muslimabaya.com/admin-inbox');
    return true;
  }
  if (message.type !== 'text') {
    sendWhatsAppText_(from, '⚠️ এখান থেকে শুধু লেখা উত্তর গ্রাহকের কাছে যায়। এটা পাঠানো হয়নি।');
    return true;
  }
  var res = waRelaySend_(customer, message.text && message.text.body, 'WhatsApp 01971642683');
  if (res.ok && mid) { try { waRelayRemember_('wa:' + mid, customer); } catch (mapErr) {} }
  var note = sendWhatsAppText_(from, res.ok ? '✅ +' + customer.replace(/\D/g, '') + ' নম্বরে পাঠানো হয়েছে' : '❌ পাঠানো যায়নি: ' + res.message);
  if (res.ok && note && note.ok) { try { waRelayRemember_('wa:' + note.messageId, customer); } catch (mapErr2) {} }
  return true;
}

/**
 * The Worker posts an owner's Telegram Reply here. Signed with the bot token, which only the Worker and this script
 * hold, and valid for ten minutes.
 */
function handleWaTelegramReply_(e) {
  var out = function (o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); };
  var raw = String(param_(e, 'Payload') || '');
  var token = String(PropertiesService.getScriptProperties().getProperty('TELEGRAM_BOT_TOKEN') || '');
  if (!raw || raw.length > 20000 || !token || !hmacSha256Matches_('wa-tg-reply|' + raw, token, param_(e, 'Signature'))) return out({ ok: false, error: 'FORBIDDEN' });
  var p = {};
  try { p = JSON.parse(raw) || {}; } catch (err) { return out({ ok: false, error: 'BAD_JSON' }); }
  if (!(Math.abs(Date.now() - Number(p.at)) < 600000)) return out({ ok: false, error: 'EXPIRED' });
  var cache = CacheService.getScriptCache(), once = 'wa_tg_' + String(p.messageId || '');
  if (cache.get(once)) return out({ ok: false, error: 'DUPLICATE' });
  var customer = waRelayFind_('tg:' + String(p.replyTo || ''));
  if (!customer) return out({ ok: false, error: 'NOT_FOUND' });
  cache.put(once, '1', 21600);
  var res = waRelaySend_(customer, p.text, 'Telegram');
  if (!res.ok) return out({ ok: false, error: 'SEND_FAILED', message: res.message });
  try { waRelayRemember_('tg:' + String(p.messageId || ''), customer); } catch (mapErr) {}
  return out({ ok: true, to: '+' + customer.replace(/\D/g, '') });
}
