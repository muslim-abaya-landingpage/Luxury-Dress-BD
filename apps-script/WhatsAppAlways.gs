/**
 * WhatsApp alerts to the staff phones: free now, "always" (paid) later with one switch.
 *
 * Free (default): WhatsApp lets us write to a staff phone only for 24 hours after that phone last wrote. Before that
 * time ends the phone gets one message with a button; a tap keeps the copies coming. Meta gives each number 1,000
 * free messages a month; near the end of them the staff copies stop, so customers still get their answers.
 * Always (WA_ALWAYS_ON): when a phone's 24 hours are over, a new order goes as Meta's approved template, which Meta
 * charges for. It needs a card in Meta's Billing Hub. Never on unless the owner turns it on.
 * Telegram alerts do not depend on any of this.
 */
var WA_ALWAYS_KEY_ = 'WA_ALWAYS_ON';
var WA_COUNT_KEY_ = 'WA_SENT_COUNT';
var WA_FREE_MONTHLY_ = 1000;
var WA_FREE_RESERVE_ = 200;  // kept for answers to customers
var WA_TEMPLATE_ = 'ma_order_alert';
var WA_TEMPLATE_LANG_ = 'bn';

function waAlwaysOn_() {
  try { return PropertiesService.getScriptProperties().getProperty(WA_ALWAYS_KEY_) === 'true'; } catch (e) { return false; }
}

// ---- how many messages this month ----

function waCount_() {
  var month = Utilities.formatDate(new Date(), 'Asia/Dhaka', 'yyyy-MM'), c = {};
  try { c = JSON.parse(PropertiesService.getScriptProperties().getProperty(WA_COUNT_KEY_) || '{}') || {}; } catch (e) {}
  return c.month === month ? { month: month, free: Number(c.free) || 0, paid: Number(c.paid) || 0 } : { month: month, free: 0, paid: 0 };
}

/** Counts one accepted message. Our own count, close to Meta's bill but not it. Never throws. */
function waCountSent_(paid) {
  try {
    var c = waCount_();
    c[paid ? 'paid' : 'free']++;
    PropertiesService.getScriptProperties().setProperty(WA_COUNT_KEY_, JSON.stringify(c));
    if (!paid && !waAlwaysOn_() && c.free === WA_FREE_MONTHLY_ - WA_FREE_RESERVE_) {
      sendTelegramText_('ℹ️ এ মাসের ' + WA_FREE_MONTHLY_ + 'টি ফ্রি WhatsApp মেসেজের ' + c.free + 'টি শেষ। বাকিগুলো গ্রাহকের উত্তরের জন্য রাখা হলো, তাই আপনার WhatsApp নম্বরে কপি আগামী মাস পর্যন্ত বন্ধ। Telegram-এ সব আগের মতো আসবে।');
    }
  } catch (e) {}
}

/** Free mode only: true when the rest of the free messages is kept for customers. */
function waFreeUsedUp_() {
  try { return !waAlwaysOn_() && waCount_().free >= WA_FREE_MONTHLY_ - WA_FREE_RESERVE_; } catch (e) { return false; }
}

// ---- free: one tap keeps it on ----

/** Every 15 minutes (orderSyncTriggerHandler): asks once, by day, before a phone's 24 hours end. */
function waKeepOpenCheck_(nowMs) {
  var now = nowMs || Date.now(), hour = Number(Utilities.formatDate(new Date(now), 'Asia/Dhaka', 'H')), asked = 0;
  if (hour < 8 || hour >= 23) return 0;
  var props = PropertiesService.getScriptProperties();
  waOpenStaff_().forEach(function (phone) {
    var last = props.getProperty(WA_STAFF_LAST_IN_KEY_ + phone), key = 'WA_STAFF_ASKED_' + phone;
    var left = Number(last) + WA_STAFF_WINDOW_MS_ - now;
    // In the evening also when it would end during the night or early morning.
    if (left > (hour >= 20 ? 14 : 4) * 3600000 || props.getProperty(key) === last) return;
    props.setProperty(key, last);
    waPostMessage_(phone, { type: 'interactive', interactive: { type: 'button',
      body: { text: '⏰ এই নম্বরে অর্ডারের খবর আসা একটু পরে বন্ধ হয়ে যাবে।\n\nচালু রাখতে নিচের বোতামে একবার চাপুন। কোনো টাকা লাগবে না।' },
      action: { buttons: [{ type: 'reply', reply: { id: 'staff_on', title: '✅ চালু রাখুন' } }] } } });
    asked++;
  });
  return asked;
}

/** A staff phone tapped our button. The tap itself opened the 24 hours. */
function waStaffTapped_(from, quoted) {
  var order = '';
  try { order = quoted ? String(CacheService.getScriptCache().get('wa_order_' + quoted) || '') : ''; } catch (e) {}
  sendWhatsAppText_(from, (order ? order + '\n\n' : '') + '✅ চালু আছে। আগামী ২৪ ঘণ্টা অর্ডার ও গ্রাহকের মেসেজ এই নম্বরে আসবে।');
}

// ---- always: the paid template ----

function waTemplateRequest_() {
  return { name: WA_TEMPLATE_, language: WA_TEMPLATE_LANG_, category: 'UTILITY', components: [
    { type: 'BODY', text: 'আপনার দোকানে একটি অর্ডার এসেছে।\n\nঅর্ডার নম্বর: {{1}}\nগ্রাহক: {{2}}\nপণ্য: {{3}}\nমোট: {{4}} টাকা\n\nপুরো তথ্য দেখতে নিচের বোতামে চাপুন।',
      example: { body_text: [['MA-20261225-1234', 'আয়েশা, 01700000000', 'মেরুন আবায়া সেট, সাইজ ৫২', '1280']] } },
    { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'বিস্তারিত দেখুন' }] }] };
}

function waTemplateAccess_() {
  var props = PropertiesService.getScriptProperties();
  return { token: String(props.getProperty('WHATSAPP_ACCESS_TOKEN') || '').trim(), waba: String(props.getProperty('WHATSAPP_BUSINESS_ACCOUNT_ID') || '').trim() };
}

/** APPROVED, PENDING, REJECTED, …; NONE when it was never made; UNKNOWN when Meta did not answer. */
function waTemplateStatus_(name) {
  name = name || WA_TEMPLATE_;
  var a = waTemplateAccess_();
  if (!a.token || !a.waba) return { status: 'UNKNOWN' };
  try {
    var res = whatsappSetupGraphGet_(encodeURIComponent(a.waba) + '/message_templates?name=' + name + '&fields=name,status,language,category,rejected_reason', a.token);
    if (res.code !== 200) return { status: 'UNKNOWN', message: whatsappSetupSafeError_(res.body, a.token, '') };
    var t = (res.body.data || []).filter(function (x) { return x.name === name && x.language === WA_TEMPLATE_LANG_; })[0];
    return t ? { status: String(t.status || 'UNKNOWN'), category: String(t.category || '') } : { status: 'NONE' };
  } catch (e) { return { status: 'UNKNOWN' }; }
}

/** Sends the template to Meta for approval. Free; nothing is sent to anyone. */
function waTemplateCreate_() {
  var a = waTemplateAccess_();
  if (!a.token || !a.waba) return { ok: false, message: 'আগে সেটআপ পেজে WhatsApp credentials দিন।' };
  if (waTemplateStatus_().status !== 'NONE') return { ok: true };
  var res = UrlFetchApp.fetch('https://graph.facebook.com/v23.0/' + encodeURIComponent(a.waba) + '/message_templates', { method: 'post', contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + a.token }, payload: JSON.stringify(waTemplateRequest_()), muteHttpExceptions: true });
  var body = {};
  try { body = JSON.parse(res.getContentText() || '{}'); } catch (e) {}
  return body.id ? { ok: true } : { ok: false, message: 'Meta নেয়নি: ' + whatsappSetupSafeError_(body, a.token, '') };
}

/** One line, as Meta wants a template value: no line breaks, never empty. */
function waTemplateValue_(text, max) {
  return String(text || '').replace(/\s+/g, ' ').trim().slice(0, max) || '-';
}

/** The new-order alert as a paid template to phones whose 24 hours are over; returns how many Meta accepted. */
function waSendOrderTemplate_(message) {
  if (!waAlwaysOn_()) return 0;
  var line = function (label) { var m = new RegExp('^' + label + ':\\s*(.*)$', 'm').exec(String(message || '')); return m ? m[1] : ''; };
  var values = [waTemplateValue_(line('Order ID'), 60), waTemplateValue_([line('Customer'), line('Phone')].filter(String).join(', '), 120),
    waTemplateValue_([line('পণ্য'), line('সাইজ')].filter(String).join(' · '), 300), waTemplateValue_(line('Total').replace('৳', ''), 20)];
  var open = waOpenStaff_();
  return WA_STAFF_PHONES_.filter(function (phone) {
    if (open.indexOf(phone) !== -1) return false;
    var sent = waPostMessage_(phone, { type: 'template', template: { name: WA_TEMPLATE_, language: { code: WA_TEMPLATE_LANG_ },
      components: [{ type: 'body', parameters: values.map(function (v) { return { type: 'text', text: v }; }) }] } });
    if (sent.ok) { try { CacheService.getScriptCache().put('wa_order_' + sent.messageId, String(message).slice(0, 1500), 21600); } catch (e) {} }
    return sent.ok || sent.unsure;
  }).length;
}

/** Meta reports later that a message could not be delivered for want of a card: tell the owner, once a day. */
function waPaymentProblem_(statuses) {
  try {
    var bad = (statuses || []).some(function (s) { return s && s.status === 'failed' && (s.errors || []).some(function (x) { return Number(x && x.code) === 131042; }); });
    var cache = CacheService.getScriptCache();
    if (!bad || cache.get('wa_pay_problem')) return;
    cache.put('wa_pay_problem', '1', 21600);
    sendTelegramText_('⚠️ WhatsApp মেসেজ যায়নি: Meta অ্যাকাউন্টে টাকা দেওয়ার কার্ড নেই বা কাজ করছে না।\n\nঠিক করুন: https://business.facebook.com/billing_hub\nTelegram-এ সব খবর আগের মতো আসবে।');
  } catch (e) {}
}

// ---- admin page ----

function waAlwaysState_() {
  var props = PropertiesService.getScriptProperties(), count = waCount_();
  return {
    always: waAlwaysOn_(), freeUsedUp: waFreeUsedUp_(), sent: count.free, paid: count.paid, freeLimit: WA_FREE_MONTHLY_, copyLimit: WA_FREE_MONTHLY_ - WA_FREE_RESERVE_,
    template: waTemplateStatus_(),
    phones: WA_STAFF_PHONES_.map(function (p) {
      var until = Number(props.getProperty(WA_STAFF_LAST_IN_KEY_ + p) || 0) + WA_STAFF_WINDOW_MS_;
      return { phone: p.slice(2), openUntil: until > Date.now() ? until : 0 };
    })
  };
}

/** Owner only (checked by waAssistantAdminHandle_). */
function waAlwaysAdmin_(type, on) {
  if (type === 'AdminWaTemplateCreate') {
    var made = waTemplateCreate_();
    if (!made.ok) return { ok: false, error: 'TEMPLATE_FAILED', message: made.message };
  } else if (on) {
    if (waTemplateStatus_().status !== 'APPROVED') return { ok: false, error: 'TEMPLATE_NOT_READY', message: 'Meta এখনো মেসেজের নমুনাটা অনুমোদন দেয়নি। আগে ধাপ ১ শেষ করুন।' };
    PropertiesService.getScriptProperties().setProperty(WA_ALWAYS_KEY_, 'true');
  } else {
    PropertiesService.getScriptProperties().setProperty(WA_ALWAYS_KEY_, 'false');
  }
  return { ok: true, whatsapp: waAlwaysState_() };
}
