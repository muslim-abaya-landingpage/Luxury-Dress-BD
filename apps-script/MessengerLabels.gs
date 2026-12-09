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

/** Puts (or with remove=true takes off) one label on one Messenger conversation. */
function msgrSetInboxLabel_(pageId, psid, key, remove) {
  try {
    pageId = String(pageId || ''); psid = String(psid || '');
    if (!pageId || !psid || !MSGR_INBOX_LABELS_[key] || !msgrLabelsEnabled_()) return { ok: false, skipped: true };
    if (typeof WA_CHANNEL_ID_ !== 'undefined' && pageId === WA_CHANNEL_ID_) return { ok: false, skipped: true };
    var cache = CacheService.getScriptCache();
    var ck = 'msgr_lbl_' + pageId + '_' + psid + '_' + key;
    var want = remove ? '0' : '1';
    if (cache.get(ck) === want) return { ok: true, cached: true };
    var token = msgrPageToken_(pageId);
    if (!token) return { ok: false, error: 'NO_PAGE_TOKEN' };
    var label = msgrLabelId_(pageId, key, token);
    if (!label.ok) { msgrLabelNote_(MSGR_INBOX_LABELS_[key] + ' label তৈরি হয়নি: ' + label.error); return label; }
    var url = MSGR_LABEL_GRAPH_ + encodeURIComponent(label.id) + '/label';
    var res = remove
      ? msgrLabelFetchWithRetry_(url + '?user=' + encodeURIComponent(psid), { method: 'delete', headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true })
      : msgrLabelFetchWithRetry_(url, { method: 'post', headers: { Authorization: 'Bearer ' + token }, contentType: 'application/json',
          payload: JSON.stringify({ user: psid }), muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) {
      var why = msgrLabelGraphError_(res);
      // A label deleted by hand in Business Suite: forget its id so the next call makes it again.
      if (/#100\b|does not exist|Unsupported/i.test(why)) { try { PropertiesService.getScriptProperties().deleteProperty('MSGR_LABEL_' + pageId + '_' + key); } catch (e) {} }
      msgrLabelNote_(MSGR_INBOX_LABELS_[key] + ' label ' + (remove ? 'সরানো' : 'বসানো') + ' যায়নি: ' + why);
      return { ok: false, error: why };
    }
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
