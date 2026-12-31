/**
 * Meta Ads ROAS report for the admin "Meta Ads ROAS" page (admin-ads.html). Owner only, read only.
 *
 * Token: Script Property ADS_ACCESS_TOKEN if set, otherwise the Messenger System User token
 * (MSGR_SYSTEM_TOKEN). The token is never returned or logged; only its permission names are.
 * The report first checks the token's permissions (debug_token scopes) so the page can say plainly
 * whether "ads_read" is there and what to do if not.
 *
 * Optional Script Property ADS_ACCOUNT_IDS = comma-separated ad account ids to show (default: every
 * ad account the token can see).
 *
 * Also returns this store's own orders for the same days, so the page can show a "real" ROAS
 * (site sales ÷ ad spend) next to Meta's pixel-reported ROAS. Ad spend is in the ad account's
 * currency; the page converts USD to taka with a rate the owner types.
 */

var ADS_GRAPH_ = 'https://graph.facebook.com/v25.0/';
var ADS_PRESETS_ = { today: 0, yesterday: 1, last_7d: 7, last_30d: 30 };
var ADS_PURCHASE_TYPES_ = ['omni_purchase', 'purchase', 'offsite_conversion.fb_pixel_purchase', 'onsite_web_purchase'];

function adsToken_() {
  var p = PropertiesService.getScriptProperties();
  var own = String(p.getProperty('ADS_ACCESS_TOKEN') || '').trim();
  if (own) return { token: own, source: 'ADS_ACCESS_TOKEN' };
  var sys = String(p.getProperty('MSGR_SYSTEM_TOKEN') || '').trim();
  return sys ? { token: sys, source: 'MSGR_SYSTEM_TOKEN' } : { token: '', source: '' };
}

function adsGet_(path, token) {
  var res = UrlFetchApp.fetch(ADS_GRAPH_ + path, { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  var body = {};
  try { body = JSON.parse(res.getContentText() || '{}'); } catch (e) {}
  return { status: res.getResponseCode(), body: body };
}

function adsErr_(r) {
  var e = (r && r.body && r.body.error) || {};
  return ('#' + (e.code || (r && r.status) || '') + ' ' + String(e.message || 'Facebook API error')).slice(0, 220);
}

/** First purchase-type entry of a Meta actions / action_values / purchase_roas list. */
function adsPick_(list) {
  list = Array.isArray(list) ? list : [];
  for (var i = 0; i < ADS_PURCHASE_TYPES_.length; i++) {
    for (var j = 0; j < list.length; j++) {
      if (list[j] && list[j].action_type === ADS_PURCHASE_TYPES_[i]) return Number(list[j].value) || 0;
    }
  }
  return 0;
}

/** One insights row → plain numbers. */
function adsRow_(r) {
  r = r || {};
  var spend = Number(r.spend) || 0;
  var value = adsPick_(r.action_values);
  var roas = adsPick_(r.purchase_roas);
  if (!roas && spend > 0 && value > 0) roas = value / spend;
  return {
    spend: spend,
    impressions: Number(r.impressions) || 0,
    clicks: Number(r.clicks) || 0,
    ctr: Number(r.ctr) || 0,
    cpc: Number(r.cpc) || 0,
    purchases: adsPick_(r.actions),
    purchaseValue: value,
    roas: Math.round(roas * 100) / 100
  };
}

/** Day keys (yyyy-MM-dd, Asia/Dhaka) for a preset: from inclusive, to exclusive. */
function adsRange_(preset, now) {
  now = now || new Date();
  var day = 24 * 3600 * 1000;
  var dhaka = new Date(now.getTime() + 6 * 3600 * 1000); // UTC+6, no DST
  var today = Date.UTC(dhaka.getUTCFullYear(), dhaka.getUTCMonth(), dhaka.getUTCDate());
  function key(ms) { return new Date(ms).toISOString().slice(0, 10); }
  if (preset === 'today') return { from: key(today), to: key(today + day) };
  if (preset === 'yesterday') return { from: key(today - day), to: key(today) };
  // Meta's last_7d / last_30d end yesterday; match that.
  return { from: key(today - (ADS_PRESETS_[preset] || 7) * day), to: key(today) };
}

/** This store's orders inside the range: all (minus cancelled/fake) and delivered. */
function adsSiteSales_(range) {
  var out = { orders: 0, revenue: 0, delivered: 0, deliveredRevenue: 0, cancelled: 0, from: range.from, to: range.to };
  var rows = readOnlineOrderRows_(admGetSheet_()).slice(1); // all columns: the test-order mark is in the last one
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (typeof admIsTestOrderDataRow_ === 'function' && admIsTestOrderDataRow_(r)) continue;
    var dk = dayKeyFromCell_(r[0]);
    if (!dk || dk < range.from || dk >= range.to) continue;
    var status = String(r[9] || 'Pending');
    if (/cancel|return|refund|fake|fraud/i.test(status)) { out.cancelled++; continue; }
    var total = admNum_(r[7]);
    out.orders++; out.revenue += total;
    if (status === 'Delivered' || String(r[12] || '').toLowerCase() === 'delivered') { out.delivered++; out.deliveredRevenue += total; }
  }
  return out;
}

function adminMetaAdsReport_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var preset = String(param_(e, 'Preset') || 'last_7d');
  if (!Object.prototype.hasOwnProperty.call(ADS_PRESETS_, preset)) preset = 'last_7d';

  var out = { ok: true, preset: preset, permission: { ok: false, scopes: [], source: '' }, accounts: [], site: null };
  try { out.site = adsSiteSales_(adsRange_(preset)); } catch (siteErr) { out.siteError = 'অর্ডার শীট পড়া যায়নি।'; }

  var t = adsToken_();
  out.permission.source = t.source;
  if (!t.token) {
    out.permission.message = 'কোনো Meta টোকেন সেভ করা নেই। Setup & Status-এ System User Token দিন।';
    return out;
  }
  try {
    var dbg = adsGet_('debug_token?input_token=' + encodeURIComponent(t.token), t.token);
    var data = (dbg.body && dbg.body.data) || {};
    out.permission.scopes = (data.scopes || []).map(String);
    out.permission.valid = !!data.is_valid;
    if (dbg.status !== 200 || !data.is_valid) {
      out.permission.message = 'টোকেন যাচাই করা যায়নি: ' + adsErr_(dbg);
      return out;
    }
    var has = out.permission.scopes.indexOf('ads_read') !== -1 || out.permission.scopes.indexOf('ads_management') !== -1;
    out.permission.ok = has;
    if (!has) {
      out.permission.message = 'টোকেনে "ads_read" অনুমতি নেই। Business Settings → System Users → Generate new token-এ ads_read টিক দিয়ে নতুন টোকেন বানান এবং অ্যাড অ্যাকাউন্টটি ওই System User-কে Assign করুন।';
      return out;
    }

    var list = adsGet_('me/adaccounts?fields=account_id,name,currency,account_status&limit=50', t.token);
    if (list.status !== 200) { out.permission.message = 'অ্যাড অ্যাকাউন্টের তালিকা পাওয়া যায়নি: ' + adsErr_(list); return out; }
    var wanted = String(PropertiesService.getScriptProperties().getProperty('ADS_ACCOUNT_IDS') || '')
      .split(/[,\s]+/).map(function (s) { return s.replace(/^act_/, ''); }).filter(Boolean);
    var accounts = (list.body.data || []).filter(function (a) {
      return wanted.length ? wanted.indexOf(String(a.account_id)) !== -1 : Number(a.account_status) === 1;
    });
    if (!accounts.length) {
      out.permission.message = 'অনুমতি আছে, কিন্তু কোনো অ্যাড অ্যাকাউন্ট এই System User-কে দেওয়া হয়নি। Business Settings → System Users → Assign assets → Ad accounts থেকে দিন।';
      return out;
    }
    var exclude = adsExcludeWords_();
    var mode = adsFilterMode_();
    out.exclude = exclude;
    out.filterMode = mode;
    var fields = 'spend,impressions,clicks,ctr,cpc,actions,action_values,purchase_roas';
    accounts.slice(0, 10).forEach(function (a) {
      var id = 'act_' + String(a.account_id);
      var acc = { id: String(a.account_id), name: String(a.name || a.account_id), currency: String(a.currency || ''), total: adsRow_({}), campaigns: [] };
      var tot = adsGet_(id + '/insights?fields=' + fields + '&date_preset=' + preset, t.token);
      if (tot.status !== 200) { acc.error = adsErr_(tot); out.accounts.push(acc); return; }
      acc.total = adsRow_(((tot.body.data || [])[0]) || {});
      if (acc.total.spend > 0) {
        var camp = adsGet_(id + '/insights?level=campaign&fields=campaign_name,' + fields + '&date_preset=' + preset + '&limit=100', t.token);
        if (camp.status === 200) {
          acc.campaigns = (camp.body.data || []).map(function (r) {
            var x = adsRow_(r); x.name = String(r.campaign_name || ''); x.excluded = exclude.length ? (mode === 'include' ? !adsIsExcluded_(x.name, exclude) : adsIsExcluded_(x.name, exclude)) : false; return x;
          }).sort(function (x, y) { return y.spend - x.spend; });
          // With a filter, the account's numbers are the sum of the campaigns that are kept.
          if (exclude.length) { acc.allTotal = acc.total; acc.total = adsSumRows_(acc.campaigns.filter(function (c) { return !c.excluded; })); }
        } else acc.campaignError = adsErr_(camp);
      }
      out.accounts.push(acc);
    });
  } catch (err) {
    out.permission.message = 'Meta-র সঙ্গে সংযোগ করা যায়নি: ' + String(err && err.message || err).slice(0, 160);
  }
  return out;
}

/**
 * Saves a separate token just for ads (Script Property ADS_ACCESS_TOKEN), so the Messenger System
 * User token does not have to change. Owner only. Saved only if Facebook says it is valid and has
 * ads_read (or ads_management). The token is never echoed back. An empty token removes it.
 */
function adminMetaAdsTokenSave_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var props = PropertiesService.getScriptProperties();
  var token = String(param_(e, 'AdsToken') || '').trim();
  if (!token) { props.deleteProperty('ADS_ACCESS_TOKEN'); return { ok: true, removed: true, message: 'আলাদা বিজ্ঞাপন টোকেন সরানো হয়েছে; এখন Messenger-এর টোকেন ব্যবহার হবে।' }; }
  if (token.length < 20 || token.length > 5000 || /\s/.test(token)) return { ok: false, error: 'INVALID_TOKEN_FORMAT', message: 'পুরো টোকেনটা পেস্ট করুন; আগে-পরে ফাঁকা জায়গা রাখবেন না।' };
  try {
    var dbg = adsGet_('debug_token?input_token=' + encodeURIComponent(token), token);
    var data = (dbg.body && dbg.body.data) || {};
    if (dbg.status !== 200 || !data.is_valid) return { ok: false, error: 'TOKEN_INVALID', message: 'Facebook টোকেনটা গ্রহণ করেনি: ' + adsErr_(dbg) };
    var scopes = (data.scopes || []).map(String);
    if (scopes.indexOf('ads_read') === -1 && scopes.indexOf('ads_management') === -1) {
      return { ok: false, error: 'NO_ADS_READ', scopes: scopes, message: 'এই টোকেনে ads_read নেই। টোকেন বানানোর সময় ads_read টিক দিন।' };
    }
    props.setProperty('ADS_ACCESS_TOKEN', token);
    var at = Number(data.expires_at || 0);
    return { ok: true, scopes: scopes, message: 'বিজ্ঞাপন টোকেন সেভ হয়েছে।' + (at > 0 ? ' মেয়াদ শেষ: ' + Utilities.formatDate(new Date(at * 1000), 'Asia/Dhaka', 'yyyy-MM-dd') + ' — "Never" মেয়াদের টোকেন ভালো।' : ' মেয়াদ: কখনো শেষ হবে না।') };
  } catch (err) {
    return { ok: false, error: 'TOKEN_VERIFY_FAILED', message: 'Facebook-এর সঙ্গে যাচাই করা যায়নি: ' + String(err && err.message || err).slice(0, 160) };
  }
}

/** Words (lower case) from Script Property ADS_CAMPAIGN_EXCLUDE; a campaign whose name has any is left out. */
function adsExcludeWords_() {
  return String(PropertiesService.getScriptProperties().getProperty('ADS_CAMPAIGN_EXCLUDE') || '')
    .split(',').map(function (w) { return w.trim().toLowerCase(); }).filter(Boolean).slice(0, 20);
}

function adsIsExcluded_(name, words) {
  var n = String(name || '').toLowerCase();
  for (var i = 0; i < (words || []).length; i++) if (n.indexOf(words[i]) !== -1) return true;
  return false;
}

/** Sum of campaign rows, with ratios worked out from the sums. */
function adsSumRows_(rows) {
  var t = { spend: 0, impressions: 0, clicks: 0, purchases: 0, purchaseValue: 0 };
  rows.forEach(function (r) { Object.keys(t).forEach(function (k) { t[k] += Number(r[k]) || 0; }); });
  t.ctr = t.impressions ? Math.round((t.clicks / t.impressions) * 10000) / 100 : 0;
  t.cpc = t.clicks ? Math.round((t.spend / t.clicks) * 100) / 100 : 0;
  t.roas = t.spend && t.purchaseValue ? Math.round((t.purchaseValue / t.spend) * 100) / 100 : 0;
  t.spend = Math.round(t.spend * 100) / 100;
  return t;
}

/** Owner saves the campaign-name words to leave out (comma separated). Empty clears it. */
function adminMetaAdsFilterSave_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var words = String(param_(e, 'Exclude') || '').split(',').map(function (w) { return w.trim(); }).filter(Boolean).slice(0, 20);
  var props = PropertiesService.getScriptProperties();
  props.setProperty('ADS_CAMPAIGN_MODE', String(param_(e, 'Mode') || '') === 'include' ? 'include' : 'exclude');
  if (!words.length) props.deleteProperty('ADS_CAMPAIGN_EXCLUDE'); else props.setProperty('ADS_CAMPAIGN_EXCLUDE', words.join(', ').slice(0, 400));
  return { ok: true, exclude: words, filterMode: adsFilterMode_(), message: words.length ? 'ফিল্টার সেভ হয়েছে।' : 'ফিল্টার সরানো হয়েছে — সব ক্যাম্পেইন হিসাবে ধরা হবে।' };
}

/** "include": only campaigns whose name has one of the words count. "exclude" (default): those are left out. */
function adsFilterMode_() {
  return String(PropertiesService.getScriptProperties().getProperty('ADS_CAMPAIGN_MODE') || '') === 'include' ? 'include' : 'exclude';
}
