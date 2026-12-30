/**
 * Admin inbox ↔ Facebook: chats already read or answered in the Messenger app / Meta Business Suite.
 * Meta sends no webhook when the shop READS a chat there, and now and then a reply's own webhook (echo) is lost,
 * so those chats stayed "unread" here. For chats that still wait, this asks Facebook itself:
 *   - Facebook says 0 unread            → the red number goes away here too (chats last answered only by the bot stay);
 *   - a reply is there but missing here → it is added to the conversation.
 * Called by the inbox page (RecordType=InboxSync), at most once per 50 seconds for the whole team. Only reads from Facebook.
 */
var INBOX_SYNC_MAX_ = 25;
var INBOX_SYNC_DAYS_ = 7;

function inboxSyncFacebook_() {
  var cache = CacheService.getScriptCache();
  if (cache.get('inbox_sync_wait')) return { ok: true, skipped: true, changed: 0 };
  cache.put('inbox_sync_wait', '1', 50);

  var startedMs = Date.now();
  var waiting = [];
  msgrContactsSheet_().getDataRange().getValues().slice(1).forEach(function (r) {
    var pageId = msgrRowPageId_(r), unread = parseInt(r[MC.UNREAD - 1], 10) || 0;
    if (!r[MC.PSID - 1] || !MSGR_PAGES[pageId] || String(r[MC.STATUS - 1] || '') === MSGR_SPAM_STATUS) return;
    var lastMs = msgrCellMs_(r[MC.LAST - 1]);
    // Read here but the reply is missing: only looked up while it is fresh.
    if (!unread && !(String(r[MC.LAST_DIR - 1]) === 'in' && startedMs - lastMs < INBOX_SYNC_DAYS_ * 86400000)) return;
    waiting.push({ pageId: pageId, psid: String(r[MC.PSID - 1]), unread: unread, lastMs: lastMs });
  });
  waiting.sort(function (a, b) { return (b.unread ? 1 : 0) - (a.unread ? 1 : 0) || b.lastMs - a.lastMs; });
  var tokens = {};
  waiting = waiting.filter(function (w) {
    if (!(w.pageId in tokens)) tokens[w.pageId] = msgrPageToken_(w.pageId);
    return !!tokens[w.pageId];
  }).slice(0, INBOX_SYNC_MAX_);
  if (!waiting.length) return { ok: true, checked: 0, changed: 0 };

  var fields = 'unread_count,updated_time,messages.limit(10){id,created_time,from,message,attachments{mime_type,image_data,file_url}}';
  var answers = UrlFetchApp.fetchAll(waiting.map(function (w) {
    return {
      url: 'https://graph.facebook.com/v25.0/' + w.pageId + '/conversations?platform=messenger&user_id=' + encodeURIComponent(w.psid) + '&fields=' + encodeURIComponent(fields),
      headers: { Authorization: 'Bearer ' + tokens[w.pageId] }, muteHttpExceptions: true
    };
  }));
  var problem = '', found = [];
  answers.forEach(function (res, i) {
    var body = {};
    try { body = JSON.parse(res.getContentText()) || {}; } catch (err) {}
    if (res.getResponseCode() !== 200 || body.error) {
      if (!problem) problem = String((body.error && body.error.message) || ('HTTP ' + res.getResponseCode())).slice(0, 200);
      return;
    }
    if (body.data && body.data[0]) found.push({ w: waiting[i], conv: body.data[0] });
  });
  if (!found.length) return { ok: true, checked: waiting.length, changed: 0, problem: problem };

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(8000)) return { ok: true, checked: waiting.length, changed: 0, problem: 'BUSY' };
  var changed = 0, added = 0;
  try {
    var sh = msgrContactsSheet_(), rows = sh.getDataRange().getValues();
    var msgSheet = msgrMessagesSheet_(), stored = msgSheet.getDataRange().getValues();
    found.forEach(function (f) {
      var w = f.w, rowNum = msgrFindContactRow_(rows, w.pageId, w.psid);
      if (rowNum === -1) return;
      var row = rows[rowNum - 1];
      // Something new came in while Facebook was being asked: leave it for the next round.
      if (msgrCellMs_(row[MC.LAST - 1]) > startedMs) return;
      var mine = stored.filter(function (m, i) { return i && String(m[1]) === w.pageId && String(m[2]) === w.psid; });
      var list = (((f.conv.messages || {}).data) || []).slice().sort(function (a, b) { return Date.parse(inboxSyncIso_(a.created_time)) - Date.parse(inboxSyncIso_(b.created_time)); });
      var newestReply = null;
      list.forEach(function (m, at) {
        if (!m.from || String(m.from.id) !== w.pageId) return;
        var ms = Date.parse(inboxSyncIso_(m.created_time)), text = String(m.message || '');
        if (!ms) return;
        var files = inboxSyncFiles_(m);
        var known = inboxSyncStored_(mine, m.id, text, ms);
        if (!known) {
          // A fresh one is probably still on its way by webhook; an unknown kind (a product card) is not guessed at.
          if (startedMs - ms < 60000 || startedMs - ms > INBOX_SYNC_DAYS_ * 86400000 || (!text && !files.length)) return;
          known = [new Date(ms), w.pageId, w.psid, 'out', text.slice(0, 2000), String(m.id || ''), 'Facebook inbox', JSON.stringify(files), '', ''];
          msgSheet.appendRow(known);
          mine.push(known); added++;
        }
        if (at === list.length - 1 && String(known[6]) !== 'Bot') newestReply = { ms: ms, preview: text.slice(0, 200) || (files.length ? '[' + files.map(function (x) { return x.type; }).join(', ') + ']' : String(known[4] || '')) };
      });
      var touched = false;
      if (newestReply && String(row[MC.LAST_DIR - 1]) === 'in') {
        row[MC.LAST - 1] = new Date(Math.max(newestReply.ms, msgrCellMs_(row[MC.LAST - 1])));
        row[MC.LAST_MSG - 1] = newestReply.preview;
        row[MC.LAST_DIR - 1] = 'out';
        sh.getRange(rowNum, MC.LAST).setValue(row[MC.LAST - 1]);
        sh.getRange(rowNum, MC.LAST_MSG, 1, 2).setValues([[row[MC.LAST_MSG - 1], 'out']]);
        touched = true;
      }
      var readThere = f.conv.unread_count === 0 && String(row[MC.LAST_DIR - 1]) === 'in';
      if (newestReply || readThere) {
        for (var i = rowNum; i <= rows.length; i++) { // duplicate rows of one customer too
          var r = rows[i - 1];
          if (String(r[MC.PSID - 1]) !== w.psid || msgrRowPageId_(r) !== w.pageId || !(parseInt(r[MC.UNREAD - 1], 10) || 0)) continue;
          r[MC.UNREAD - 1] = 0;
          sh.getRange(i, MC.UNREAD).setValue(0);
          touched = true;
        }
      }
      if (touched) changed++;
    });
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
  return { ok: true, checked: waiting.length, changed: changed + (added && !changed ? 1 : 0), added: added, problem: problem };
}

/** Meta writes 2026-12-29T13:24:00+0000; "+00:00" is read the same way everywhere. */
function inboxSyncIso_(value) {
  return String(value || '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
}

/** The saved row of a message Facebook lists: same id, or (saved without its id) the same words within 10 minutes. */
function inboxSyncStored_(mine, mid, text, ms) {
  for (var i = 0; i < mine.length; i++) if (mid && String(mine[i][5] || '') === String(mid)) return mine[i];
  for (var j = 0; j < mine.length; j++) {
    var m = mine[j];
    if (String(m[3]) !== 'out' || Math.abs(msgrCellMs_(m[0]) - ms) > 600000) continue;
    if (String(m[4] || '').trim() === String(text || '').slice(0, 2000).trim()) return m;
  }
  return null;
}

function inboxSyncFiles_(m) {
  return msgrAttachments_((((m.attachments || {}).data) || []).map(function (a) {
    var kind = String(a.mime_type || '').split('/')[0];
    return { type: a.image_data ? 'image' : (kind === 'audio' || kind === 'video' ? kind : 'file'), url: (a.image_data && a.image_data.url) || a.file_url || '' };
  })).filter(function (a) { return a.url; });
}
