/**
 * Answer a WhatsApp customer from anywhere. The customer always sees the shop's API number.
 *
 *  - Telegram: every new WhatsApp message is alerted by the bot; a Reply to that alert reaches the Worker
 *    (/_ma/tg-hook), which posts it here (handleWaTelegramReply_) and it is sent to the customer.
 *  - Staff phones (WA_STAFF_PHONES_): each gets a copy of every customer message from the API number; a Reply (swipe)
 *    to the copy is sent to that customer. WhatsApp allows free messages only for 24 hours after a staff phone last
 *    wrote to the API number, so outside that time that phone gets no copy and the Telegram alert says how to turn
 *    it on. The owner's commands (APPROVE, NOTE, REMIND …) keep working from the owner's phone.
 *
 * Sheet "WaReplyMap" remembers which alert or copy belongs to which customer.
 */
var WA_STAFF_PHONES_ = ['8801971642683', '8801551642683'];
var WA_RELAY_SHEET_ = 'WaReplyMap';
var WA_RELAY_KEEP_ = 1500;
var WA_STAFF_LAST_IN_KEY_ = 'WA_STAFF_LAST_IN_'; // + phone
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

/** The staff phone this WhatsApp id belongs to, else ''. */
function waStaffPhone_(waId) {
  var d = String(waId || '').replace(/\D/g, '');
  return WA_STAFF_PHONES_.filter(function (p) { return d.length >= 10 && d.slice(-10) === p.slice(-10); })[0] || '';
}

function waStaffWindowOpen_(phone) {
  var at = Number(PropertiesService.getScriptProperties().getProperty(WA_STAFF_LAST_IN_KEY_ + phone) || 0);
  return at > 0 && Date.now() - at < WA_STAFF_WINDOW_MS_;
}

/** The customer is already on WhatsApp: the bot must not send them to another number. */
function waOwnChannelText_(text) {
  return String(text || '')
    .replace(/^WhatsApp: 01971642683\n/gm, '')
    .replace(/WhatsApp করুন: 01971642683/g, 'এখানেই লিখুন');
}

/** One new customer message → Telegram alert and staff-phone copies. One failing never stops the others. */
var WA_MEDIA_MAX_ = 5 * 1024 * 1024; // WhatsApp's own limit for a photo

/** The file a customer sent, as a blob, or null. Meta's link works only with the token and for a few minutes. */
function waMediaBlob_(message) {
  var media = message && message[message.type];
  if (!media || !media.id || !/^(image|audio|video|document)$/.test(message.type)) return null;
  var auth = { headers: { Authorization: 'Bearer ' + String(PropertiesService.getScriptProperties().getProperty('WHATSAPP_ACCESS_TOKEN') || '').trim() }, muteHttpExceptions: true };
  try {
    var info = JSON.parse(UrlFetchApp.fetch('https://graph.facebook.com/v23.0/' + encodeURIComponent(media.id), auth).getContentText() || '{}');
    if (!info.url || Number(info.file_size) > WA_MEDIA_MAX_) return null;
    var res = UrlFetchApp.fetch(info.url, auth);
    if (res.getResponseCode() !== 200) return null;
    var type = String(info.mime_type || '').split(';')[0] || 'application/octet-stream';
    return res.getBlob().setContentType(type).setName('whatsapp-' + message.type + '.' + (type.split('/')[1] || 'bin').replace('jpeg', 'jpg'));
  } catch (e) { return null; }
}

/** Telegram alert; a photo, voice message or file goes with it. Falls back to the text alone. */
function telegramOwnerMessage_(message, text) {
  var blob = message && message.waBlob, method = { image: 'sendPhoto', audio: 'sendVoice' }[message && message.type] || 'sendDocument';
  if (blob) {
    try {
      var props = PropertiesService.getScriptProperties(), form = { chat_id: String(props.getProperty('TELEGRAM_CHAT_ID') || ''), caption: text.slice(0, 1000) };
      form[{ sendPhoto: 'photo', sendVoice: 'voice', sendDocument: 'document' }[method]] = blob;
      var res = UrlFetchApp.fetch('https://api.telegram.org/bot' + encodeURIComponent(String(props.getProperty('TELEGRAM_BOT_TOKEN') || '')) + '/' + method, { method: 'post', payload: form, muteHttpExceptions: true });
      var out = JSON.parse(res.getContentText() || '{}');
      if (out.ok) return { ok: true, messageId: String((out.result || {}).message_id || '') };
    } catch (e) {}
  }
  return sendTelegramText_(text);
}

/** A copy for one staff phone, with the photo when there is one. */
function waSendCopy_(phone, text, mediaId) {
  if (mediaId) {
    var sent = waPostMessage_(phone, { type: 'image', image: { id: mediaId, caption: text.slice(0, 1000) } });
    if (sent.ok || sent.unsure) return sent;
  }
  return sendWhatsAppText_(phone, text);
}

function waUploadPhoto_(blob) {
  var props = PropertiesService.getScriptProperties();
  try {
    var res = UrlFetchApp.fetch('https://graph.facebook.com/v23.0/' + encodeURIComponent(String(props.getProperty('WHATSAPP_PHONE_NUMBER_ID') || '').trim()) + '/media', { method: 'post',
      headers: { Authorization: 'Bearer ' + String(props.getProperty('WHATSAPP_ACCESS_TOKEN') || '').trim() }, payload: { messaging_product: 'whatsapp', type: blob.getContentType(), file: blob }, muteHttpExceptions: true });
    return String(JSON.parse(res.getContentText() || '{}').id || '');
  } catch (e) { return ''; }
}

function waRelayAnnounce_(customerId, name, label, message) {
  var open = [];
  try { open = WA_STAFF_PHONES_.filter(waStaffWindowOpen_); } catch (e) {}
  var closed = WA_STAFF_PHONES_.filter(function (p) { return open.indexOf(p) === -1; }).map(function (p) { return p.slice(2); });
  var blob = waMediaBlob_(message);
  if (blob) message.waBlob = blob;
  try {
    var tg = whatsappNotifyOwner_(customerId, name, label, message, closed);
    if (tg && tg.ok && tg.messageId) waRelayRemember_('tg:' + tg.messageId, customerId);
  } catch (tgErr) {}
  var mediaId = blob && message.type === 'image' && open.length ? waUploadPhoto_(blob) : '';
  open.forEach(function (phone) {
    try {
      var copy = waSendCopy_(phone, '💬 ' + (name ? name + ' · ' : '') + '+' + String(customerId).replace(/\D/g, '') + '\n\n' +
        whatsappMessageLabel_(label) + '\n\n↩️ উত্তর দিতে এই মেসেজটা টেনে Reply করুন', mediaId);
      if (copy && copy.ok) waRelayRemember_('wa:' + copy.messageId, customerId);
    } catch (waErr) {}
  });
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

/** The owner's APPROVE/REJECT (CourierApproval.gs) and NOTE/REMIND/NOTES/DONE (WhatsAppAssistant.gs); '' if none. */
function waOwnerCommand_(from, text) {
  var reply = '';
  try { reply = courierApprovalHandleInboundIfOwner_(from, text); } catch (ownerErr) {}
  if (!reply) { try { reply = waAssistantHandleInboundIfOwner_(from, text); } catch (waOwnerErr) {} }
  return reply;
}

/** Messages from a staff phone are never customer chats. Returns true when the message was from one. */
function waRelayHandleStaff_(message) {
  var from = String(message && message.from || '');
  var phone = waStaffPhone_(from);
  if (!phone) return false;
  var mid = String(message.id || '');
  var cache = CacheService.getScriptCache();
  if (mid && cache.get('wa_staff_' + mid)) return true; // the same event again
  if (mid) cache.put('wa_staff_' + mid, '1', 21600);
  PropertiesService.getScriptProperties().setProperty(WA_STAFF_LAST_IN_KEY_ + phone, String(Date.now()));
  if (message.type === 'reaction') return true;
  var quoted = String((message.context && message.context.id) || '');
  var customer = quoted ? waRelayFind_('wa:' + quoted) : '';
  if (!customer && message.type === 'text') {
    var command = waOwnerCommand_(from, message.text && message.text.body);
    if (command) { sendWhatsAppText_(from, command); return true; }
  }
  if (!quoted) {
    sendWhatsAppText_(from, '✅ আগামী ২৪ ঘণ্টা গ্রাহকের মেসেজের কপি এই নম্বরে আসবে।\n\nগ্রাহককে উত্তর দিতে তার মেসেজটা টেনে Reply করে লিখুন। এই মেসেজটা কোনো গ্রাহকের কাছে যায়নি।');
    return true;
  }
  if (!customer) {
    sendWhatsAppText_(from, '⚠️ উত্তরটা কারও কাছে যায়নি: যে মেসেজে Reply করেছেন, সেটা কোন গ্রাহকের তা পাওয়া যায়নি। ইনবক্স থেকে দিন: https://muslimabaya.com/admin-inbox');
    return true;
  }
  if (message.type !== 'text') {
    sendWhatsAppText_(from, '⚠️ এখান থেকে শুধু লেখা উত্তর গ্রাহকের কাছে যায়। এটা পাঠানো হয়নি।');
    return true;
  }
  var res = waRelaySend_(customer, message.text && message.text.body, 'WhatsApp ' + phone.slice(2));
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
