/**
 * WhatsApp সহকারী — the real version of what the (now removed) "AI ফিচার সেটআপ" marketing
 * catalog described for the 'whatsapp-assistant' card: "নতুন অর্ডার, অভিযোগ, অসম্পূর্ণ অর্ডার,
 * নোট ও রিমাইন্ডার পান।" This file is what actually makes that true, end to end, over the
 * owner's own WhatsApp number (COURIER_APPROVAL_OWNER_PHONE_ / _TO_, from CourierApproval.gs).
 *
 * Capabilities, each independently toggleable from admin-whatsapp-assistant.html:
 * Every owner-facing alert goes out on BOTH channels — WhatsApp and Telegram — never only one,
 * so the owner sees it wherever they happen to be checking.
 *
 *   - নতুন অর্ডার   — sendNewOrderAlertOnce_ (OrderSync.gs) sends Telegram + email already; this
 *                      file adds the WhatsApp copy.
 *   - অসম্পূর্ণ অর্ডার — abandonedCartAlertCheck_ (Code.gs) sends Telegram already; this file adds
 *                      the WhatsApp copy.
 *   - অভিযোগ        — inbound customer WhatsApp/Messenger text is scanned for complaint
 *                      keywords (waAssistantCheckComplaint_, called from handleWhatsAppWebhookRelay_
 *                      and messengerWebhook_); a match is logged to the "Complaints" sheet and
 *                      alerts the owner on WhatsApp AND Telegram.
 *   - নোট ও রিমাইন্ডার — the owner sends "NOTE <text>" or "REMIND <2h|2026-12-10 14:00> <text>"
 *                      from their own WhatsApp number; saved to the "OwnerNotes" sheet. A due
 *                      reminder is sent back to the owner on WhatsApp AND Telegram by
 *                      waAssistantReminderCheck_, called every 15 minutes from
 *                      orderSyncTriggerHandler_ (OrderSync.gs).
 *
 * All owner-only inbound commands are recognized in waAssistantHandleInboundIfOwner_, checked
 * right after courierApprovalHandleInboundIfOwner_ in waOwnerCommand_ (WhatsAppRelay.gs) — same place,
 * same "only this exact phone number, never a customer" guard.
 */

var WA_ASSISTANT_NOTES_SHEET_ = 'OwnerNotes';
var WA_ASSISTANT_COMPLAINTS_SHEET_ = 'Complaints';

// ── Toggles (PropertiesService, same convention as AUTO_COURIER_ON — default ON) ──

function waAssistantToggle_(key) {
  var v = String(PropertiesService.getScriptProperties().getProperty(key) || '').toLowerCase();
  if (!v) return true; // default ON — the owner asked for this to work out of the box
  return v === '1' || v === 'true' || v === 'yes' || v === 'on';
}

function waAssistantSetToggle_(key, on) {
  PropertiesService.getScriptProperties().setProperty(key, on ? 'true' : 'false');
}

function waAssistantEnabled_() { return waAssistantToggle_('WA_ASSISTANT_ON'); }
function waAssistantNewOrderEnabled_() { return waAssistantEnabled_() && waAssistantToggle_('WA_ASSISTANT_NEW_ORDER_ON'); }
function waAssistantAbandonedEnabled_() { return waAssistantEnabled_() && waAssistantToggle_('WA_ASSISTANT_ABANDONED_ON'); }
function waAssistantComplaintEnabled_() { return waAssistantEnabled_() && waAssistantToggle_('WA_ASSISTANT_COMPLAINT_ON'); }
function waAssistantShippedEnabled_() { return waAssistantEnabled_() && waAssistantToggle_('WA_ASSISTANT_SHIPPED_ON'); }
function waAssistantNotesEnabled_() { return waAssistantEnabled_() && waAssistantToggle_('WA_ASSISTANT_NOTES_ON'); }

var WA_ASSISTANT_TOGGLE_KEYS_ = {
  master: 'WA_ASSISTANT_ON',
  newOrder: 'WA_ASSISTANT_NEW_ORDER_ON',
  abandoned: 'WA_ASSISTANT_ABANDONED_ON',
  complaint: 'WA_ASSISTANT_COMPLAINT_ON',
  notes: 'WA_ASSISTANT_NOTES_ON',
  shipped: 'WA_ASSISTANT_SHIPPED_ON'
};

function waAssistantGetToggles_() {
  return {
    master: waAssistantToggle_(WA_ASSISTANT_TOGGLE_KEYS_.master),
    newOrder: waAssistantToggle_(WA_ASSISTANT_TOGGLE_KEYS_.newOrder),
    abandoned: waAssistantToggle_(WA_ASSISTANT_TOGGLE_KEYS_.abandoned),
    complaint: waAssistantToggle_(WA_ASSISTANT_TOGGLE_KEYS_.complaint),
    notes: waAssistantToggle_(WA_ASSISTANT_TOGGLE_KEYS_.notes),
    shipped: waAssistantToggle_(WA_ASSISTANT_TOGGLE_KEYS_.shipped)
  };
}

// ── নতুন অর্ডার ──

/** Called from sendNewOrderAlertOnce_ (OrderSync.gs) alongside its existing email/Telegram sends. */
function waAssistantSendNewOrderAlert_(message, orderId, cartItems) {
  if (!waAssistantNewOrderEnabled_()) return false;
  try {
    var phones = waSendToStaff_('🔔 ' + String(message || ''));
    if (phones.length && cartItems && cartItems.length) {
      try { waSendOrderPhotos_(phones, orderId, cartItems); } catch (photoErr) {}
    }
    // Phones whose 24 hours are over: only when the owner turned the paid messages on (WhatsAppAlways.gs).
    return waSendOrderTemplate_(message) + phones.length > 0;
  } catch (e) {
    return false;
  }
}

// ── অসম্পূর্ণ (পরিত্যক্ত কার্ট) অর্ডার ──

// sendWhatsAppText_ silently truncates anything past 2000 characters — if a batch of carts
// built one long message, the tail (and whichever carts fell in it) would simply never reach
// WhatsApp even though abandonedCartAlertCheck_ already marked every cart in the batch
// 'alerted'. Keep each WhatsApp message safely under that limit by splitting on cart-entry
// boundaries (blank lines) instead of sending one oversized message.
var WA_ASSISTANT_MAX_MESSAGE_CHARS_ = 1800;

function waAssistantSplitForWhatsApp_(message) {
  var text = String(message || '');
  if (text.length <= WA_ASSISTANT_MAX_MESSAGE_CHARS_) return [text];
  var parts = text.split('\n\n');
  var chunks = [];
  var current = '';
  for (var i = 0; i < parts.length; i++) {
    var candidate = current ? current + '\n\n' + parts[i] : parts[i];
    if (candidate.length > WA_ASSISTANT_MAX_MESSAGE_CHARS_ && current) {
      chunks.push(current);
      current = parts[i];
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/** Called from abandonedCartAlertCheck_ (Code.gs) alongside its existing Telegram send. Splits
 * a long batch across several WhatsApp messages so nothing is silently cut off (see above). */
function waAssistantSendAbandonedAlert_(message) {
  if (!waAssistantAbandonedEnabled_()) return false;
  var chunks = waAssistantSplitForWhatsApp_(String(message || ''));
  var anyOk = false;
  for (var i = 0; i < chunks.length; i++) {
    var prefix = chunks.length > 1 ? '🛒 (' + (i + 1) + '/' + chunks.length + ') ' : '🛒 ';
    try {
      if (waSendToStaff_(prefix + chunks[i]).length) anyOk = true;
    } catch (e) {}
  }
  return anyOk;
}

// ── অভিযোগ (Complaint) ──

var WA_ASSISTANT_COMPLAINT_KEYWORDS_ = [
  'অভিযোগ', 'সমস্যা হয়েছে', 'সমস্যা আছে', 'ভুল পণ্য', 'ভুল জিনিস', 'ছিঁড়া', 'ছেঁড়া', 'নষ্ট',
  'ফেরত দিতে চাই', 'ফেরত চাই', 'রিটার্ন', 'রিফান্ড', 'কাজ করছে না', 'পচা', 'অনেক দেরি',
  'এখনো পাইনি', 'পাইনাই', 'বাজে মাল', 'প্রতারণা', 'ঠকিয়েছেন', 'নকল পণ্য',
  'complaint', 'refund', 'defective', 'not working', 'scam', 'cheated', 'broken', 'torn', 'damaged'
];

function waAssistantDetectComplaint_(text) {
  var t = String(text || '').toLowerCase();
  if (!t.trim()) return false;
  for (var i = 0; i < WA_ASSISTANT_COMPLAINT_KEYWORDS_.length; i++) {
    if (t.indexOf(WA_ASSISTANT_COMPLAINT_KEYWORDS_[i].toLowerCase()) !== -1) return true;
  }
  return false;
}

function waAssistantComplaintSheet_() {
  return ensureSheet_(WA_ASSISTANT_COMPLAINTS_SHEET_, ['Time', 'Phone', 'Name', 'Message', 'Status', 'Note']);
}

/**
 * Checked on every inbound customer message (never the owner's own) in handleWhatsAppWebhookRelay_
 * and messengerWebhook_. A keyword match logs a 'new' complaint row and alerts the owner — it never
 * changes what the bot replies to the customer, so the normal auto-reply still goes out as usual.
 */
function waAssistantCheckComplaint_(phone, name, text) {
  if (!waAssistantComplaintEnabled_()) return false;
  if (!waAssistantDetectComplaint_(text)) return false;
  try {
    appendRow_(waAssistantComplaintSheet_(), [new Date(), String(phone || ''), String(name || ''), String(text || '').slice(0, 500), 'new', '']);
  } catch (sheetErr) {
    return false;
  }
  var complaintMsg =
    '⚠️ সম্ভাব্য অভিযোগ এসেছে\n\n' +
    'গ্রাহক: ' + (name || '(নাম নেই)') + ' (' + phone + ')\n' +
    'মেসেজ: ' + String(text || '').slice(0, 300) + '\n\n' +
    'Admin → WhatsApp সহকারী পেজে বিস্তারিত দেখুন।';
  try { waSendToStaff_(complaintMsg); } catch (sendErr) {}
  try { if (typeof sendTelegramText_ === 'function') sendTelegramText_(complaintMsg); } catch (tgErr) {}
  return true;
}

// ── নোট ও রিমাইন্ডার ──

function waAssistantNotesSheet_() {
  return ensureSheet_(WA_ASSISTANT_NOTES_SHEET_, ['CreatedAt', 'Type', 'DueAt', 'Text', 'Status', 'DoneAt']);
}

function waAssistantAddNote_(text) {
  var sheet = waAssistantNotesSheet_();
  appendRow_(sheet, [new Date(), 'note', '', String(text || '').trim(), 'open', '']);
  return sheet.getLastRow();
}

function waAssistantAddReminder_(dueAt, text) {
  var sheet = waAssistantNotesSheet_();
  appendRow_(sheet, [new Date(), 'reminder', dueAt, String(text || '').trim(), 'open', '']);
  return sheet.getLastRow();
}

/** "2h" / "30m" / "3d" → a Date that many units from now, or null if it doesn't parse. */
function waAssistantParseRelativeDue_(value, unit) {
  var n = parseInt(value, 10);
  if (!isFinite(n) || n <= 0) return null;
  var ms = unit === 'm' ? n * 60 * 1000 : unit === 'h' ? n * 60 * 60 * 1000 : n * 24 * 60 * 60 * 1000;
  return new Date(Date.now() + ms);
}

/** "2026-12-10 14:00" → a Date in the shop's own timezone, or null if it doesn't parse or the
 * calendar date/time isn't real (the Date constructor silently rolls e.g. Feb 31 into March, so
 * the constructed value is checked back against what was actually typed before accepting it). */
function waAssistantParseAbsoluteDue_(dateStr, timeStr) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  var t = /^(\d{1,2}):(\d{2})$/.exec(timeStr);
  if (!m || !t) return null;
  var year = Number(m[1]), month = Number(m[2]), day = Number(m[3]), hour = Number(t[1]), minute = Number(t[2]);
  if (hour > 23 || minute > 59) return null;
  var d = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (isNaN(d.getTime())) return null;
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day ||
      d.getHours() !== hour || d.getMinutes() !== minute) return null;
  return d;
}

/** Every row still open, newest first — used by both the NOTES WhatsApp command and the admin panel. */
function waAssistantListOpen_() {
  var sheet = waAssistantNotesSheet_();
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var data = sheet.getRange(2, 1, last - 1, 6).getValues();
  var out = [];
  for (var i = 0; i < data.length; i++) {
    var status = String(data[i][4] || '');
    if (status === 'open' || status === 'sent') {
      out.push({ row: i + 2, createdAt: data[i][0], type: String(data[i][1] || ''), dueAt: data[i][2], text: String(data[i][3] || ''), status: status });
    }
  }
  out.sort(function (a, b) { return b.row - a.row; });
  return out;
}

function waAssistantMarkDone_(row) {
  var sheet = waAssistantNotesSheet_();
  if (row < 2 || row > sheet.getLastRow()) return false;
  sheet.getRange(row, 5, 1, 2).setValues([['done', new Date()]]);
  return true;
}

/** Called every 15 minutes from orderSyncTriggerHandler_ (OrderSync.gs). Sends any reminder whose
 * due time has passed and hasn't been sent yet, then marks it 'sent' so it never repeats. */
function waAssistantReminderCheck_() {
  if (!waAssistantNotesEnabled_()) return { ok: true, sent: 0 };
  var sheet = waAssistantNotesSheet_();
  var last = sheet.getLastRow();
  if (last < 2) return { ok: true, sent: 0 };
  var data = sheet.getRange(2, 1, last - 1, 6).getValues();
  var now = Date.now();
  var sentCount = 0;
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][1] || '') !== 'reminder') continue;
    if (String(data[i][4] || '') !== 'open') continue;
    var due = data[i][2] instanceof Date ? data[i][2].getTime() : Date.parse(data[i][2]);
    if (!isFinite(due) || due > now) continue;
    var row = i + 2;
    var reminderMsg = '⏰ রিমাইন্ডার: ' + String(data[i][3] || '');
    var waOk = false;
    try {
      var res = sendWhatsAppText_(COURIER_APPROVAL_OWNER_TO_, reminderMsg);
      waOk = !!(res && res.ok);
    } catch (e) {}
    var tgOk = false;
    try {
      if (typeof sendTelegramText_ === 'function') {
        var tgRes = sendTelegramText_(reminderMsg);
        tgOk = !!(tgRes && tgRes.ok);
      }
    } catch (tgErr) {}
    if (waOk || tgOk) {
      sheet.getRange(row, 5).setValue('sent');
      sentCount++;
    }
  }
  return { ok: true, sent: sentCount };
}

/**
 * Recognizes the owner's own NOTE / REMIND / NOTES / DONE commands. Returns the reply text to
 * send back, or '' if this message isn't one of these (caller falls through to the normal
 * customer pipeline — checked right after courierApprovalHandleInboundIfOwner_, same guard).
 */
function waAssistantHandleInboundIfOwner_(fromPhoneRaw, rawText) {
  if (normalizePhone_(fromPhoneRaw) !== COURIER_APPROVAL_OWNER_PHONE_) return '';
  if (!waAssistantNotesEnabled_()) return '';
  var text = String(rawText || '').trim();

  var mNote = /^NOTE\s+([\s\S]+)/i.exec(text);
  if (mNote) {
    var row = waAssistantAddNote_(mNote[1]);
    return '📝 নোট সংরক্ষণ হলো (N' + row + ')।';
  }

  var mRemindAbs = /^REMIND\s+(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2})\s+([\s\S]+)/i.exec(text);
  if (mRemindAbs) {
    var dueAbs = waAssistantParseAbsoluteDue_(mRemindAbs[1], mRemindAbs[2]);
    if (!dueAbs) return '⚠️ তারিখ/সময় বুঝতে পারিনি। উদাহরণ: REMIND 2026-12-10 14:00 কাস্টমারকে কল দিতে হবে';
    var rowAbs = waAssistantAddReminder_(dueAbs, mRemindAbs[3]);
    return '⏰ রিমাইন্ডার সেট হলো (N' + rowAbs + ') — ' + Utilities.formatDate(dueAbs, Session.getScriptTimeZone() || 'Asia/Dhaka', 'yyyy-MM-dd HH:mm') + ' এ জানানো হবে।';
  }

  var mRemindRel = /^REMIND\s+(\d+)\s*(m|min|h|hour|d|day)\S*\s+([\s\S]+)/i.exec(text);
  if (mRemindRel) {
    var unit = mRemindRel[2].toLowerCase().charAt(0);
    var dueRel = waAssistantParseRelativeDue_(mRemindRel[1], unit);
    if (!dueRel) return '⚠️ সময় বুঝতে পারিনি। উদাহরণ: REMIND 2h কাস্টমারকে কল দিতে হবে';
    var rowRel = waAssistantAddReminder_(dueRel, mRemindRel[3]);
    return '⏰ রিমাইন্ডার সেট হলো (N' + rowRel + ') — ' + Utilities.formatDate(dueRel, Session.getScriptTimeZone() || 'Asia/Dhaka', 'yyyy-MM-dd HH:mm') + ' এ জানানো হবে।';
  }

  // Started with REMIND but matched neither format above — tell the owner instead of silently
  // dropping it (falling through to NOTE/NOTES/DONE below would never match either).
  if (/^REMIND\b/i.test(text)) {
    return '⚠️ ফরম্যাট বুঝতে পারিনি। উদাহরণ: "REMIND 2h কাস্টমারকে কল দিতে হবে" অথবা "REMIND 2026-12-10 14:00 স্টক চেক করতে হবে"';
  }

  if (/^NOTES?$/i.test(text)) {
    var open = waAssistantListOpen_();
    if (!open.length) return '📋 খোলা কোনো নোট/রিমাইন্ডার নেই।';
    var lines = open.slice(0, 15).map(function (n) {
      return 'N' + n.row + ' [' + (n.type === 'reminder' ? '⏰' : '📝') + (n.status === 'sent' ? '· পাঠানো হয়েছে' : '') + '] ' + n.text;
    });
    return '📋 খোলা নোট/রিমাইন্ডার:\n\n' + lines.join('\n') + '\n\n"DONE N<নম্বর>" লিখে বন্ধ করা যাবে।';
  }

  var mDone = /^DONE\s+N?(\d+)/i.exec(text);
  if (mDone) {
    var ok = waAssistantMarkDone_(parseInt(mDone[1], 10));
    return ok ? '✅ N' + mDone[1] + ' বন্ধ করা হলো।' : '⚠️ N' + mDone[1] + ' খুঁজে পাইনি।';
  }

  return '';
}

// ── Admin panel API (RecordType = AdminWaAssistantGet / AdminWaAssistantSave) ──

function waAssistantAdminHandle_(type, e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var ownerErr = requireOwnerAdmin_(v);
  if (ownerErr) return ownerErr;

  if (type === 'AdminWaAssistantGet') {
    var complaintsSheet = waAssistantComplaintSheet_();
    var cLast = complaintsSheet.getLastRow();
    var complaints = [];
    if (cLast >= 2) {
      var cData = complaintsSheet.getRange(Math.max(2, cLast - 29), 1, Math.min(30, cLast - 1), 6).getValues();
      complaints = cData.map(function (r) {
        return { time: r[0], phone: String(r[1] || ''), name: String(r[2] || ''), message: String(r[3] || ''), status: String(r[4] || ''), note: String(r[5] || '') };
      }).reverse();
    }
    return {
      ok: true,
      toggles: waAssistantGetToggles_(),
      ownerPhone: WA_STAFF_PHONES_.map(function (p) { return p.slice(2); }).join(', '),
      complaints: complaints,
      notes: waAssistantListOpen_(),
      whatsapp: waAlwaysState_(),
      confirm: waConfirmState_()
    };
  }

  if (type === 'AdminWaAssistantSave') {
    var raw = param_(e, 'Toggles');
    var toggles = {};
    try { toggles = JSON.parse(raw || '{}') || {}; } catch (parseErr) { return { ok: false, error: 'BAD_TOGGLES' }; }
    Object.keys(WA_ASSISTANT_TOGGLE_KEYS_).forEach(function (k) {
      if (Object.prototype.hasOwnProperty.call(toggles, k)) {
        waAssistantSetToggle_(WA_ASSISTANT_TOGGLE_KEYS_[k], !!toggles[k]);
      }
    });
    return { ok: true, toggles: waAssistantGetToggles_() };
  }

  if (type === 'AdminWaConfirmSet' || type === 'AdminWaConfirmTemplate') return waConfirmAdmin_(type, param_(e, 'On') === 'true');
  if (type === 'AdminWaAlwaysSet' || type === 'AdminWaTemplateCreate') return waAlwaysAdmin_(type, param_(e, 'On') === 'true');

  if (type === 'AdminWaAssistantDone') {
    var doneRow = parseInt(param_(e, 'Row'), 10);
    if (!doneRow) return { ok: false, error: 'BAD_ROW' };
    var didDone = waAssistantMarkDone_(doneRow);
    return didDone ? { ok: true, notes: waAssistantListOpen_() } : { ok: false, error: 'NOT_FOUND' };
  }

  return { ok: false, error: 'UNKNOWN_TYPE' };
}
