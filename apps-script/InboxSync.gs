/**
 * Admin inbox ↔ Facebook: chats already read or answered in the Messenger app / Meta Business Suite.
 * Meta sends no webhook when the shop READS a chat there, and now and then a reply's own webhook (echo) is lost,
 * so those chats stayed "unread" here. For chats that still wait, this asks Facebook itself:
 *   - Facebook says 0 unread            → the red number goes away here too (chats last answered only by the bot stay);
 *   - a reply is there but missing here → it is added to the conversation.
 * Called by the inbox page (RecordType=InboxSync), at most once per 80 seconds for the whole team. Only reads from Facebook.
 * One request per Page (50 chats), never one per chat: Google limits how fast a script may call Facebook, and the
 * bot's answers use the same allowance.
 */
var INBOX_SYNC_WAIT_ = 80;
var INBOX_SYNC_CALLS_ = 3; // per Page, only while an unread chat is older than the chats already seen
var INBOX_SYNC_DAYS_ = 7;

function inboxSyncFacebook_() {
  var cache = CacheService.getScriptCache();
  if (cache.get('inbox_sync_wait')) return { ok: true, skipped: true, changed: 0 };
  cache.put('inbox_sync_wait', '1', INBOX_SYNC_WAIT_);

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
  var pages = {};
  waiting.forEach(function (w) { (pages[w.pageId] = pages[w.pageId] || []).push(w); });
  // A Page is asked only when one of its chats is unread or a reply may be missing.
  var fields = 'unread_count,updated_time,participants,messages.limit(5){id,created_time,from,message,attachments{mime_type,image_data,file_url}}';
  var problem = '', found = [], checked = 0;
  Object.keys(pages).forEach(function (pageId) {
    var token = msgrPageToken_(pageId);
    if (!token) return;
    var open = {}, oldestUnread = Infinity;
    pages[pageId].forEach(function (w) { open[w.psid] = w; if (w.unread) oldestUnread = Math.min(oldestUnread, w.lastMs); });
    var after = '';
    for (var call = 0; call < INBOX_SYNC_CALLS_; call++) {
      var body = {}, status = 0;
      try {
        var res = UrlFetchApp.fetch('https://graph.facebook.com/v25.0/' + pageId + '/conversations?platform=messenger&limit=50&fields=' + encodeURIComponent(fields) + (after ? '&after=' + encodeURIComponent(after) : ''), {
          headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true
        });
        status = res.getResponseCode();
        body = JSON.parse(res.getContentText()) || {};
      } catch (err) { body = { error: { message: String(err && err.message || err) } }; }
      if (status !== 200 || body.error) {
        if (!problem) problem = String((body.error && body.error.message) || ('HTTP ' + status)).slice(0, 200);
        break;
      }
      var list = body.data || [], reached = Infinity;
      list.forEach(function (conv) {
        reached = Math.min(reached, Date.parse(inboxSyncIso_(conv.updated_time)) || Infinity);
        (((conv.participants || {}).data) || []).forEach(function (who) {
          var w = open[String(who.id)];
          if (w) { found.push({ w: w, conv: conv }); checked++; delete open[w.psid]; }
        });
      });
      after = body.paging && body.paging.next && body.paging.cursors ? body.paging.cursors.after : '';
      if (!after || !Object.keys(open).some(function (id) { return open[id].unread; }) || reached < oldestUnread - 60000) break;
    }
  });
  if (!found.length) return { ok: true, checked: checked, changed: 0, problem: problem };

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(8000)) return { ok: true, checked: checked, changed: 0, problem: 'BUSY' };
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
  return { ok: true, checked: checked, changed: changed + (added && !changed ? 1 : 0), added: added, problem: problem };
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
