/**
 * Messenger inbox auto-labels — puts a label on the conversation in Meta's own Page inbox
 * (Business Suite / Pages app), using the Messenger Platform Custom Labels API:
 *   POST /{page-id}/custom_labels  page_label_name=…   → creates the label once per Page
 *   POST /{label-id}/label         user=<PSID>          → puts it on one conversation
 *   DELETE /{label-id}/label?user=<PSID>                → takes it off
 *
 * Labels:
 *   অর্ডার     — the bot auto-created an order, or staff set the inbox status to
 *                "অর্ডার কনফার্ম"/"ডেলিভারি হয়েছে". Removes "অসম্পূর্ণ" from that chat.
 *   অসম্পূর্ণ  — the customer asked about a product (catalog match) or staff set "দাম জিজ্ঞেস",
 *                but there is no order yet.
 *   কমপ্লেইন   — the complaint keyword check flagged the customer's message.
 *
 * Turn off with Script Property MSGR_AUTO_LABELS = off. Never throws: a label failure must not
 * stop the bot reply or an inbox save. The last failure is kept in MSGR_LABEL_LAST_ERROR (no tokens,
 * no customer data) and written to the automation log so it can be seen and fixed.
 * Messenger only — the WhatsApp channel has no Page inbox to label.
 */

var MSGR_INBOX_LABELS_ = { order: 'অর্ডার', incomplete: 'অসম্পূর্ণ', complaint: 'কমপ্লেইন' };
var MSGR_LABEL_GRAPH_ = 'https://graph.facebook.com/v25.0/';

function msgrLabelsEnabled_() {
  var v = String(PropertiesService.getScriptProperties().getProperty('MSGR_AUTO_LABELS') || '').trim().toLowerCase();
  return v !== 'off' && v !== 'false' && v !== '0';
}

function msgrLabelGraphError_(res) {
  var err = {};
  try { err = (JSON.parse(res.getContentText()) || {}).error || {}; } catch (e) {}
  return ('#' + (err.code || res.getResponseCode()) + (err.error_subcode ? '/' + err.error_subcode : '') + ' ' +
    String(err.message || 'Facebook label API refused')).slice(0, 220);
}

function msgrLabelIsTransient_(res) {
  var status = Number(res.getResponseCode());
  if (status === 408 || status === 429 || status >= 500) return true;
  var code = 0;
  try { code = Number((JSON.parse(res.getContentText()) || {}).error.code || 0); } catch (e) {}
  return [1, 2, 4, 17, 341].indexOf(code) !== -1;
}

/** Retry only transient/network failures; bounded to three attempts and never logs tokens or PSIDs. */
function msgrLabelFetchWithRetry_(url, options) {
  var lastError = null;
  for (var attempt = 0; attempt < 3; attempt++) {
    try {
      var response = UrlFetchApp.fetch(url, options);
      if (!msgrLabelIsTransient_(response) || attempt === 2) return response;
      lastError = null;
    } catch (err) {
      lastError = err;
      if (attempt === 2) throw err;
    }
    try { if (typeof Utilities !== 'undefined' && Utilities.sleep) Utilities.sleep(250 * Math.pow(2, attempt)); } catch (sleepErr) {}
  }
  if (lastError) throw lastError;
}

function msgrLabelNote_(message) {
  try { PropertiesService.getScriptProperties().setProperty('MSGR_LABEL_LAST_ERROR', new Date().toISOString() + ' ' + String(message).slice(0, 240)); } catch (e) {}
  try { if (typeof recordAutomationLog_ === 'function') recordAutomationLog_('MESSENGER_LABEL', false, 0, 0, String(message).slice(0, 200)); } catch (e2) {}
}

/** The Page's label id for one of MSGR_INBOX_LABELS_; found or created once, then remembered. */
function msgrLabelId_(pageId, key, token) {
  var props = PropertiesService.getScriptProperties();
  var prop = 'MSGR_LABEL_' + pageId + '_' + key;
  var saved = String(props.getProperty(prop) || '');
  if (saved) return { ok: true, id: saved };
  var name = MSGR_INBOX_LABELS_[key];
  var headers = { Authorization: 'Bearer ' + token };

  // Reuse a label with the same name if the Page already has one (made by hand in Business Suite).
  var list = msgrLabelFetchWithRetry_(MSGR_LABEL_GRAPH_ + encodeURIComponent(pageId) + '/custom_labels?fields=page_label_name&limit=200',
    { headers: headers, muteHttpExceptions: true });
  if (list.getResponseCode() === 200) {
    var data = [];
    try { data = (JSON.parse(list.getContentText()) || {}).data || []; } catch (e) {}
    for (var i = 0; i < data.length; i++) {
      if (String(data[i].page_label_name || data[i].name || '').trim() === name && data[i].id) {
        props.setProperty(prop, String(data[i].id));
        return { ok: true, id: String(data[i].id) };
      }
    }
  }
  var made = UrlFetchApp.fetch(MSGR_LABEL_GRAPH_ + encodeURIComponent(pageId) + '/custom_labels', {
    method: 'post', headers: headers, contentType: 'application/json',
    payload: JSON.stringify({ page_label_name: name }), muteHttpExceptions: true
  });
  if (made.getResponseCode() !== 200) return { ok: false, error: msgrLabelGraphError_(made) };
  var id = '';
  try { id = String((JSON.parse(made.getContentText()) || {}).id || ''); } catch (e3) {}
  if (!id) return { ok: false, error: 'label id missing' };
  props.setProperty(prop, id);
  return { ok: true, id: id };
}

function msgrLabelSend_(labelId, psid, token, remove) {
  var url = MSGR_LABEL_GRAPH_ + encodeURIComponent(labelId) + '/label';
  var headers = { Authorization: 'Bearer ' + token };
  return remove
    ? msgrLabelFetchWithRetry_(url + '?user=' + encodeURIComponent(psid), { method: 'delete', headers: headers, muteHttpExceptions: true })
    : msgrLabelFetchWithRetry_(url, { method: 'post', headers: headers, contentType: 'application/json',
        payload: JSON.stringify({ user: psid }), muteHttpExceptions: true });
}

/** "#100 Unsupported … request": Meta refused this label/chat pair, not a permission or token fault. */
function msgrLabelIsRefused_(res) {
  return /^#100\b.*(Unsupported \w* ?request|does not exist)/i.test(msgrLabelGraphError_(res));
}

/** True only when Meta confirms the label is (present=true) or is not (present=false) on the chat. */
function msgrLabelStateIs_(psid, key, token, present) {
  try {
    var res = msgrLabelFetchWithRetry_(MSGR_LABEL_GRAPH_ + encodeURIComponent(psid) + '/custom_labels?fields=page_label_name&limit=200',
      { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return false;
    var data = (JSON.parse(res.getContentText()) || {}).data;
    if (!Array.isArray(data)) return false;
    var found = data.some(function(l) { return String(l.page_label_name || l.name || '').trim() === MSGR_INBOX_LABELS_[key]; });
    return found === present;
  } catch (e) { return false; }
}

/**
 * One refused chat only loses its label, so it is logged without an ERROR alert. Every fifth refusal
 * in a row (no success between them) means labels are broken for everyone, and that is an ERROR.
 */
var MSGR_LABEL_REFUSED_LIMIT_ = 5;
function msgrLabelRefusedNote_(message) {
  var props = PropertiesService.getScriptProperties();
  var n = Number(props.getProperty('MSGR_LABEL_REFUSED_ROW') || 0) + 1;
  props.setProperty('MSGR_LABEL_REFUSED_ROW', String(n));
  if (n % MSGR_LABEL_REFUSED_LIMIT_ === 0) { msgrLabelNote_('পরপর ' + n + 'টি চ্যাটে ' + message); return; }
  props.setProperty('MSGR_LABEL_LAST_ERROR', new Date().toISOString() + ' ' + String(message).slice(0, 240));
  if (typeof recordAutomationLog_ === 'function') recordAutomationLog_('MESSENGER_LABEL', true, 0, 0, ('SKIPPED (শুধু এই চ্যাট): ' + message).slice(0, 200));
}

function msgrLabelRefusedReset_() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('MSGR_LABEL_REFUSED_ROW')) props.deleteProperty('MSGR_LABEL_REFUSED_ROW');
}

/** Puts (or with remove=true takes off) one label on one Messenger conversation. */
function msgrSetInboxLabel_(pageId, psid, key, remove) {
  try {
    pageId = String(pageId || ''); psid = String(psid || '');
    if (!pageId || !psid || !MSGR_INBOX_LABELS_[key] || !msgrLabelsEnabled_()) return { ok: false, skipped: true };
    if (typeof WA_CHANNEL_ID_ !== 'undefined' && pageId === WA_CHANNEL_ID_) return { ok: false, skipped: true };
    var cache = CacheService.getScriptCache();
    var ck = 'msgr_lbl_' + pageId + '_' + psid + '_' + key;
    var want = remove ? '0' : '1';
    var known = cache.get(ck);
    if (known === want) return { ok: true, cached: true };
    if (known === 'x' + want) return { ok: false, error: 'META_REFUSED_CHAT' };
    var token = msgrPageToken_(pageId);
    if (!token) return { ok: false, error: 'NO_PAGE_TOKEN' };
    var label = msgrLabelId_(pageId, key, token);
    if (!label.ok) { msgrLabelNote_(MSGR_INBOX_LABELS_[key] + ' label তৈরি হয়নি: ' + label.error); return label; }
    var res = msgrLabelSend_(label.id, psid, token, remove);
    if (res.getResponseCode() !== 200 && msgrLabelIsRefused_(res)) {
      // Meta can answer "#100 Unsupported request" although the change was made: look before believing it.
      if (msgrLabelStateIs_(psid, key, token, !remove)) res = null;
      else {
        // Or the saved label id is stale (label deleted in Business Suite): look it up again, retry once.
        PropertiesService.getScriptProperties().deleteProperty('MSGR_LABEL_' + pageId + '_' + key);
        var fresh = msgrLabelId_(pageId, key, token);
        if (!fresh.ok) { msgrLabelNote_(MSGR_INBOX_LABELS_[key] + ' label তৈরি হয়নি: ' + fresh.error); return fresh; }
        if (fresh.id !== label.id) res = msgrLabelSend_(fresh.id, psid, token, remove);
      }
    }
    if (res && res.getResponseCode() !== 200) {
      var why = msgrLabelGraphError_(res);
      var text = MSGR_INBOX_LABELS_[key] + ' label ' + (remove ? 'সরানো' : 'বসানো') + ' যায়নি: ' + why;
      if (msgrLabelIsRefused_(res)) {
        cache.put(ck, 'x' + want, 21600);
        msgrLabelRefusedNote_(text);
      } else msgrLabelNote_(text);
      return { ok: false, error: why };
    }
    msgrLabelRefusedReset_();
    cache.put(ck, want, 21600);
    return { ok: true };
  } catch (err) {
    msgrLabelNote_('label error: ' + String(err && err.message || err));
    return { ok: false, error: 'EXCEPTION' };
  }
}

/** Order made or confirmed: label it "অর্ডার" and drop "অসম্পূর্ণ". */
function msgrLabelOrder_(pageId, psid) {
  var r = msgrSetInboxLabel_(pageId, psid, 'order', false);
  if (r.ok) msgrSetInboxLabel_(pageId, psid, 'incomplete', true);
  return r;
}

/** Interested but no order yet: "অসম্পূর্ণ" — unless this chat already has an order. */
function msgrLabelIncomplete_(pageId, psid) {
  try {
    if (CacheService.getScriptCache().get('msgr_lbl_' + pageId + '_' + psid + '_order') === '1') return { ok: true, skipped: true };
  } catch (e) {}
  return msgrSetInboxLabel_(pageId, psid, 'incomplete', false);
}

function msgrLabelComplaint_(pageId, psid) {
  return msgrSetInboxLabel_(pageId, psid, 'complaint', false);
}

/** Labels that follow a status picked by staff in the admin inbox. */
function msgrLabelForStatus_(pageId, psid, status) {
  if (status === MSGR_CONFIRMED_STATUS || status === MSGR_DELIVERED_STATUS) return msgrLabelOrder_(pageId, psid);
  if (status === 'দাম জিজ্ঞেস') return msgrLabelIncomplete_(pageId, psid);
  return { ok: false, skipped: true };
}
