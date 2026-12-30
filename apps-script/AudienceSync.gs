/**
 * Weekly Meta audience sync: keeps customer-list Custom Audiences in the chosen ad account in step with the
 * shop's own orders (same lists as Admin → Ad audiences), so nobody has to download and upload CSV files.
 *
 * Uses the Meta Business System User token already stored for Messenger (MSGR_SYSTEM_TOKEN). It works only
 * when that system user has the ad account assigned and the token includes the ads_management permission;
 * otherwise status() says exactly what is missing. Only SHA-256 hashes of phone, first name and country are
 * sent (Meta's customer-list format); nothing is stored at Meta in plain text.
 *
 * Script properties:
 *   AUDIENCE_SYNC_ACCOUNT  ad account id (digits) chosen by the owner on the page
 *   AUDIENCE_SYNC_IDS      JSON { list: audienceId } — audiences this sync created
 *   AUDIENCE_SYNC_LAST     JSON { at, ok, message, counts, lookalike, exclusion }
 *   AUDIENCE_SYNC_EXCLUDE  '1' = also add the exclude list to this shop's running ad sets (owner's choice on the page)
 *
 * Lookalike: once the buyers list has AUDIENCE_LOOKALIKE_MIN_ people, a 1% Bangladesh lookalike is made from it, once.
 * Meta keeps it fresh from the source list. No ad is changed to use it; the owner picks it in Ads Manager.
 */
var AUDIENCE_SYNC_LISTS_ = {
  buyers: 'MA auto · আসল ক্রেতা',
  repeat: 'MA auto · বারবার কেনা',
  all: 'MA auto · সব কাস্টমার',
  abandoned: 'MA auto · চেকআউট থেমে গেছে',
  leads: 'MA auto · মেসেজ দিয়েছেন, অর্ডার করেননি',
  exclude: 'MA auto · বাদ দেওয়ার তালিকা'
};
var AUDIENCE_SYNC_MONTHS_ = 6; // the same default period as the page
var AUDIENCE_SYNC_BATCH_ = 5000;
var AUDIENCE_SHOP_PIXEL_ = '1141629002088045'; // Muslim Abaya Website Pixel
var AUDIENCE_LOOKALIKE_MIN_ = 100; // Meta needs at least 100 matched people from one country in the source
var AUDIENCE_LOOKALIKE_NAME_ = 'MA auto · আসল ক্রেতার মতো নতুন মানুষ (1%)';

function audienceSyncGraph_(method, path, token, payload) {
  var opt = { method: method, headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true };
  if (payload) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(payload); }
  var res = UrlFetchApp.fetch('https://graph.facebook.com/v25.0/' + path, opt);
  var body = {};
  try { body = JSON.parse(res.getContentText() || '{}'); } catch (err) {}
  return { status: res.getResponseCode(), body: body };
}

function audienceSyncGraphError_(r) {
  var e = r.body && r.body.error;
  return e ? String(e.error_user_msg || e.message || 'Meta error').slice(0, 300) : 'Meta HTTP ' + r.status;
}

function audienceSyncSha256_(text) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8);
  return bytes.map(function (b) { var h = (b < 0 ? b + 256 : b).toString(16); return h.length === 1 ? '0' + h : h; }).join('');
}

/** Rows in Meta's ["PHONE","FN","COUNTRY"] schema, hashed. People without a valid BD mobile are skipped. */
function audienceSyncRows_(people) {
  var out = [];
  people.forEach(function (p) {
    var phone = audiencePhone880_(p.phone);
    if (!phone) return;
    var fn = audienceSplitName_(p.name).fn.toLowerCase();
    out.push([audienceSyncSha256_(phone), fn ? audienceSyncSha256_(fn) : '', audienceSyncSha256_('bd')]);
  });
  return out;
}

/**
 * The token's granted permissions, or null when Meta will not tell us. debug_token formally needs an app
 * token or an app developer's token, so a System User token may be refused there; me/permissions answers
 * for the token's own user, so it is asked when debug_token gives no scopes.
 */
function audienceSyncScopes_(token) {
  var dbg = audienceSyncGraph_('get', 'debug_token?input_token=' + encodeURIComponent(token), token);
  var s = dbg.body && dbg.body.data && dbg.body.data.scopes;
  if (Array.isArray(s)) return s;
  var perms = audienceSyncGraph_('get', 'me/permissions', token);
  var list = perms.body && perms.body.data;
  if (!Array.isArray(list)) return null;
  return list.filter(function (x) { return x && x.status === 'granted'; }).map(function (x) { return String(x.permission || ''); });
}

/** What the token can do: { ok, accounts:[{id,name}], hasAdsPermission, message }. Never returns the token. */
function audienceSyncTokenInfo_() {
  var token = PropertiesService.getScriptProperties().getProperty('MSGR_SYSTEM_TOKEN');
  if (!token) return { ok: false, code: 'NO_TOKEN', message: 'Meta System User Token বসানো নেই। Setup → Messenger অংশে "সব Page একসাথে" বেছে System User Token দিন।' };
  var scopes = audienceSyncScopes_(token);
  // null = Meta would not say; then the sync itself reports any missing permission instead of blocking here.
  var hasAds = scopes === null || scopes.indexOf('ads_management') !== -1;
  var acc = audienceSyncGraph_('get', 'me/adaccounts?fields=account_id,name&limit=100', token);
  var accounts = ((acc.body && acc.body.data) || []).map(function (a) { return { id: String(a.account_id || ''), name: String(a.name || a.account_id || '') }; });
  return { ok: hasAds && accounts.length > 0, token: token, hasAdsPermission: hasAds, accounts: accounts,
    message: !hasAds ? 'Token-এ ads_management অনুমতি নেই — নতুন System User Token বানানোর সময় ads_management টিক দিন।'
      : !accounts.length ? 'এই System User-কে কোনো Ad account দেওয়া হয়নি — Business Settings → System Users → Assign assets → Ad accounts।' : '' };
}

function audienceSyncState_() {
  var props = PropertiesService.getScriptProperties();
  var parse = function (k) { try { return JSON.parse(props.getProperty(k) || '{}') || {}; } catch (e) { return {}; } };
  return { account: String(props.getProperty('AUDIENCE_SYNC_ACCOUNT') || ''), ids: parse('AUDIENCE_SYNC_IDS'), last: parse('AUDIENCE_SYNC_LAST'),
    excludeFake: props.getProperty('AUDIENCE_SYNC_EXCLUDE') === '1' };
}

function audienceSyncTriggerOn_() {
  return ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'audienceSyncWeekly'; });
}

/** Owner: status for the page. */
function adminAudienceSyncStatus_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var info = audienceSyncTokenInfo_();
  var st = audienceSyncState_();
  return { ok: true, ready: info.ok, message: info.message || '', hasAdsPermission: !!info.hasAdsPermission,
    accounts: info.accounts || [], account: st.account, audiences: st.ids, last: st.last, weekly: audienceSyncTriggerOn_(),
    excludeFake: st.excludeFake, lookalikeMin: AUDIENCE_LOOKALIKE_MIN_ };
}

/** Owner: choose the ad account (must be one the token can reach) and turn the weekly sync on or off. */
function adminAudienceSyncSave_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var account = String(param_(e, 'Account') || '').replace(/^act_/, '').trim();
  var weekly = String(param_(e, 'Weekly') || '') === '1';
  var info = audienceSyncTokenInfo_();
  if (!info.ok) return { ok: false, error: 'NOT_READY', message: info.message };
  if (!info.accounts.some(function (a) { return a.id === account; })) return { ok: false, error: 'BAD_ACCOUNT', message: 'তালিকা থেকে একটি Ad account বেছে নিন।' };
  var props = PropertiesService.getScriptProperties();
  // Not while a sync is running: it would write the old account's audience ids back under the new account.
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, error: 'BUSY', message: 'একটি সিঙ্ক চলছে। এক মিনিট পরে আবার সেভ করুন।' };
  try {
    if (props.getProperty('AUDIENCE_SYNC_ACCOUNT') !== account) props.deleteProperty('AUDIENCE_SYNC_IDS'); // new account → new audiences
    props.setProperty('AUDIENCE_SYNC_ACCOUNT', account);
  } finally { lock.releaseLock(); }
  props.setProperty('AUDIENCE_SYNC_EXCLUDE', String(param_(e, 'ExcludeFake') || '') === '1' ? '1' : '0');
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'audienceSyncWeekly') ScriptApp.deleteTrigger(t); });
  if (weekly) ScriptApp.newTrigger('audienceSyncWeekly').timeBased().onWeekDay(ScriptApp.WeekDay.SATURDAY).atHour(5).create();
  return { ok: true, account: account, weekly: weekly };
}

/** Owner: run the sync now. */
function adminAudienceSyncRun_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var r = audienceSyncRun_();
  return r.ok ? { ok: true, last: r } : { ok: false, error: 'SYNC_FAILED', message: r.message };
}

/** Makes the 1% lookalike of real buyers once there are enough of them. Returns { state, message }; never throws. */
function audienceSyncLookalike_(account, ids, buyers, token, props) {
  try {
    if (ids.lookalike) {
      var chk = audienceSyncGraph_('get', ids.lookalike + '?fields=id', token);
      if (chk.status === 200) return { state: 'ready', message: 'Lookalike তৈরি আছে।' };
      // Only "does not exist" means it was deleted; on a passing error, making another would leave a duplicate.
      if (!audienceSyncGone_(chk)) return { state: 'failed', message: 'Lookalike যাচাই করা যায়নি: ' + audienceSyncGraphError_(chk) };
    }
    if (!ids.buyers || buyers < AUDIENCE_LOOKALIKE_MIN_) {
      return { state: 'waiting', message: 'Lookalike এখনো হয়নি: আসল ক্রেতা ' + buyers + ' জন, অন্তত ' + AUDIENCE_LOOKALIKE_MIN_ + ' জন লাগে। পূর্ণ হলে নিজে থেকে তৈরি হবে।' };
    }
    var made = audienceSyncGraph_('post', 'act_' + account + '/customaudiences', token, {
      name: AUDIENCE_LOOKALIKE_NAME_, subtype: 'LOOKALIKE', origin_audience_id: ids.buyers,
      lookalike_spec: JSON.stringify({ country: 'BD', ratio: 0.01 })
    });
    if (!made.body || !made.body.id) return { state: 'failed', message: 'Lookalike তৈরি হয়নি (পরের সিঙ্কে আবার চেষ্টা হবে): ' + audienceSyncGraphError_(made) };
    ids.lookalike = String(made.body.id);
    props.setProperty('AUDIENCE_SYNC_IDS', JSON.stringify(ids));
    return { state: 'created', message: 'Lookalike তৈরি হয়েছে। Meta-র এটি পূরণ করতে কয়েক ঘণ্টা লাগতে পারে।' };
  } catch (err) {
    return { state: 'failed', message: 'Lookalike: ' + String(err && err.message || err).slice(0, 200) };
  }
}

/** Meta's answer for an object that no longer exists (code 100, subcode 33). */
function audienceSyncGone_(r) {
  var e = r.body && r.body.error;
  return !!e && Number(e.code) === 100 && Number(e.error_subcode) === 33;
}

/**
 * Adds the exclude list to this shop's running ad sets that do not have it yet. The ad account also runs ads for
 * other businesses, so only ad sets that optimise for this shop's pixel are touched. The rest of the targeting is
 * sent back as Meta returned it (without its read-only effective_* and page_types copies); nothing is ever removed. An ad set is edited once:
 * later runs only refresh the list's members, so its learning is not restarted every week.
 */
function audienceSyncExcludeFromAds_(account, excludeId, token) {
  var done = 0, already = 0, errors = [];
  try {
    var path = 'act_' + account + '/adsets?fields=id,name,targeting,promoted_object&limit=100&effective_status=' + encodeURIComponent('["ACTIVE"]');
    for (var page = 0; path && page < 10; page++) {
      var res = audienceSyncGraph_('get', path, token);
      if (res.status !== 200) throw new Error(audienceSyncGraphError_(res));
      ((res.body && res.body.data) || []).forEach(function (s) {
        if (String((s.promoted_object && s.promoted_object.pixel_id) || '') !== AUDIENCE_SHOP_PIXEL_) return; // another business's ads
        var t = s.targeting;
        if (!t || typeof t !== 'object') { errors.push(String(s.name || s.id)); return; }
        var ex = Array.isArray(t.excluded_custom_audiences) ? t.excluded_custom_audiences : [];
        if (ex.some(function (a) { return String(a.id) === String(excludeId); })) { already++; return; }
        Object.keys(t).forEach(function (k) { if (/^effective_|^page_types$/.test(k)) delete t[k]; });
        t.excluded_custom_audiences = ex.map(function (a) { return { id: String(a.id) }; }).concat([{ id: String(excludeId) }]);
        var up = audienceSyncGraph_('post', String(s.id), token, { targeting: t });
        if (up.status === 200 && up.body && !up.body.error) done++;
        else errors.push(String(s.name || s.id) + ': ' + audienceSyncGraphError_(up));
      });
      var after = res.body && res.body.paging && res.body.paging.next && res.body.paging.cursors && res.body.paging.cursors.after;
      path = after ? path.replace(/&after=.*$/, '') + '&after=' + encodeURIComponent(after) : '';
    }
  } catch (err) { errors.push(String(err && err.message || err).slice(0, 200)); }
  return { ok: !errors.length, added: done, already: already,
    message: 'Fake তালিকা বাদ দেওয়া আছে ' + (done + already) + 'টি চালু Muslim Abaya Ad set-এ (নতুন ' + done + 'টি)।' + (errors.length ? ' হয়নি — ' + errors.join(' · ').slice(0, 300) : '') };
}

/** Time trigger (weekly). Nobody is watching then, so a failure goes to the owner's Telegram. */
function audienceSyncWeekly() {
  var r = audienceSyncRun_();
  if (!r.ok) {
    var why = [r.message, r.lookalike && r.lookalike.state === 'failed' ? r.lookalike.message : '', r.exclusion && !r.exclusion.ok ? r.exclusion.message : ''].filter(Boolean).join('\n');
    try { sendTelegramText_('⚠️ Meta অডিয়েন্সের সাপ্তাহিক সিঙ্ক হয়নি:\n' + why + '\n\nঅ্যাডমিন → Users → Ad audiences পেজে দেখুন।'); } catch (err) {}
  }
}

function audienceSyncRun_() {
  var props = PropertiesService.getScriptProperties();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { ok: false, message: 'অন্য একটি সিঙ্ক চলছে।' };
  var result;
  try {
    var info = audienceSyncTokenInfo_();
    var st = audienceSyncState_();
    if (!info.ok) result = { ok: false, message: info.message };
    else if (!st.account) result = { ok: false, message: 'Ad account বেছে নেওয়া হয়নি।' };
    else {
      var built = audienceBuildLists_(AUDIENCE_SYNC_MONTHS_);
      var ids = st.ids, counts = {}, errors = [];
      Object.keys(AUDIENCE_SYNC_LISTS_).forEach(function (list) {
        try {
          var id = ids[list];
          if (id) {
            var chk = audienceSyncGraph_('get', id + '?fields=id', info.token);
            if (chk.status !== 200) {
              if (!audienceSyncGone_(chk)) throw new Error(audienceSyncGraphError_(chk)); // passing error: do not make a duplicate
              id = ''; // deleted in Ads Manager → make it again
            }
          }
          if (!id) {
            var made = audienceSyncGraph_('post', 'act_' + st.account + '/customaudiences', info.token, {
              name: AUDIENCE_SYNC_LISTS_[list], subtype: 'CUSTOM', customer_file_source: 'USER_PROVIDED_ONLY',
              description: 'muslimabaya.com অ্যাডমিন থেকে প্রতি সপ্তাহে নিজে থেকে হালনাগাদ হয়। হাতে বদলাবেন না।'
            });
            if (!made.body || !made.body.id) throw new Error(audienceSyncGraphError_(made));
            id = String(made.body.id);
            ids[list] = id;
            props.setProperty('AUDIENCE_SYNC_IDS', JSON.stringify(ids));
          }
          var rows = audienceSyncRows_(built.picked[list] || []);
          // Meta refuses an empty replace; an empty list keeps the last members until people appear again.
          if (!rows.length) { counts[list] = 0; return; }
          // usersreplace swaps the whole member list in one session (batches share session_id).
          var session = { session_id: Math.floor(Math.random() * 9e15) + 1, estimated_num_total: rows.length };
          var batches = Math.max(1, Math.ceil(rows.length / AUDIENCE_SYNC_BATCH_));
          for (var b = 0; b < batches; b++) {
            var part = rows.slice(b * AUDIENCE_SYNC_BATCH_, (b + 1) * AUDIENCE_SYNC_BATCH_);
            var r = audienceSyncGraph_('post', id + '/usersreplace', info.token, {
              session: { session_id: session.session_id, batch_seq: b + 1, last_batch_flag: b === batches - 1, estimated_num_total: session.estimated_num_total },
              payload: { schema: ['PHONE', 'FN', 'COUNTRY'], data: part }
            });
            if (r.status !== 200 || (r.body && r.body.error)) throw new Error(audienceSyncGraphError_(r));
          }
          counts[list] = rows.length;
        } catch (listErr) {
          errors.push(AUDIENCE_SYNC_LISTS_[list] + ': ' + String(listErr && listErr.message || listErr).slice(0, 200));
        }
      });
      var lookalike = audienceSyncLookalike_(st.account, ids, counts.buyers || 0, info.token, props);
      var exclusion = null;
      if (st.excludeFake && ids.exclude && counts.exclude) exclusion = audienceSyncExcludeFromAds_(st.account, ids.exclude, info.token);
      result = { ok: errors.length === 0 && lookalike.state !== 'failed' && (!exclusion || exclusion.ok), counts: counts, lookalike: lookalike, exclusion: exclusion,
        message: errors.length ? 'কিছু তালিকা হয়নি — ' + errors.join(' · ') : 'সব তালিকা Meta-তে হালনাগাদ হয়েছে।' };
    }
  } catch (err) {
    result = { ok: false, message: String(err && err.message || err).slice(0, 300) };
  } finally {
    lock.releaseLock();
  }
  result.at = Utilities.formatDate(new Date(), 'Asia/Dhaka', 'yyyy-MM-dd HH:mm');
  props.setProperty('AUDIENCE_SYNC_LAST', JSON.stringify(result));
  return result;
}
