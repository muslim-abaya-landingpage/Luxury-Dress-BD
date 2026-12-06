/**
 * Meta Ads ROAS page (admin-ads.html). Owner only; reads AdminMetaAdsReport (apps-script/MetaAds.gs).
 * Shows whether the saved Meta token can read ads, spend and Meta's pixel ROAS per ad account and
 * campaign, and a "real" ROAS: this store's own sales for the same days ÷ ad spend.
 * Spend in USD is turned into taka with the rate the owner types (kept only in this browser).
 * Pure helpers are exported for tests.
 */
(function (root) {
  "use strict";

  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }

  /** Ad spend in taka: BDT as is, USD × rate, anything else (or no rate) → null. */
  function spendBdt(amount, currency, rate) {
    amount = num(amount);
    if (String(currency).toUpperCase() === "BDT") return amount;
    if (String(currency).toUpperCase() === "USD" && num(rate) > 0) return amount * num(rate);
    return null;
  }

  /** Totals across accounts; realRoas only when every account with spend can be put in taka. */
  function totals(report, rate) {
    var accounts = (report && report.accounts) || [];
    var t = { spendByCurrency: {}, spendBdt: 0, convertible: true, purchases: 0, metaValueByCurrency: {}, realRoas: null, metaRoas: null };
    var metaRoasWeighted = 0, roasSpend = 0;
    accounts.forEach(function (a) {
      var s = num(a.total && a.total.spend);
      if (!s) return;
      t.spendByCurrency[a.currency] = (t.spendByCurrency[a.currency] || 0) + s;
      t.purchases += num(a.total.purchases);
      t.metaValueByCurrency[a.currency] = (t.metaValueByCurrency[a.currency] || 0) + num(a.total.purchaseValue);
      var b = spendBdt(s, a.currency, rate);
      if (b == null) t.convertible = false; else t.spendBdt += b;
      if (num(a.total.roas)) { metaRoasWeighted += num(a.total.roas) * s; roasSpend += s; }
    });
    if (roasSpend) t.metaRoas = Math.round((metaRoasWeighted / roasSpend) * 100) / 100;
    var revenue = num(report && report.site && report.site.revenue);
    if (t.convertible && t.spendBdt > 0) t.realRoas = Math.round((revenue / t.spendBdt) * 100) / 100;
    return t;
  }

  var api = { spendBdt: spendBdt, totals: totals };
  root.MaAdsReport = api;
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }
  if (typeof document === "undefined") return;

  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function money(v, cur) {
    var n = num(v);
    var s = n.toLocaleString("en-US", { maximumFractionDigits: n < 100 ? 2 : 0 });
    return cur === "BDT" || cur === "৳" ? "৳" + s : cur === "USD" ? "$" + s : s + " " + esc(cur || "");
  }
  function byCurrency(map) { var k = Object.keys(map || {}); return k.length ? k.map(function (c) { return money(map[c], c); }).join(" + ") : "০"; }
  var RATE_KEY = "ma_ads_usd_bdt";
  var last = null;

  function paint() {
    var r = last;
    if (!r) return;
    var perm = $("adsPerm"), p = r.permission || {};
    perm.hidden = false;
    perm.className = "adm-panel ads-perm " + (p.ok && r.accounts.length ? "is-ok" : "is-bad");
    perm.innerHTML = p.ok && r.accounts.length
      ? "<b>✓ টোকেনে বিজ্ঞাপনের ডেটা পড়ার অনুমতি (ads_read) আছে।</b> " + r.accounts.length + "টি অ্যাড অ্যাকাউন্ট দেখা যাচ্ছে।"
      : "<b>বিজ্ঞাপনের ডেটা আনা যায়নি।</b> " + esc(p.message || "") +
        (p.scopes && p.scopes.length ? '<div class="ads-scopes">টোকেনে এখন যে অনুমতিগুলো আছে: ' + p.scopes.map(function (s) { return "<code>" + esc(s) + "</code>"; }).join(" ") + "</div>" : "");

    // The token box shows when ads can't be read, or when a separate ads token is already in use.
    $("adsTokenBox").hidden = (p.ok && r.accounts.length) && p.source !== "ADS_ACCESS_TOKEN";
    if (r.exclude && document.activeElement !== $("adsExclude")) $("adsExclude").value = r.exclude.join(", ");
    if (r.filterMode && document.activeElement !== $("adsMode")) $("adsMode").value = r.filterMode;
    var rate = num($("adsRate").value);
    var t = totals(r, rate);
    $("adsStats").hidden = false;
    $("adsSpend").textContent = byCurrency(t.spendByCurrency);
    $("adsMetaRoas").textContent = t.metaRoas == null ? "—" : t.metaRoas + "x";
    $("adsSiteSales").textContent = r.site ? money(r.site.revenue, "BDT") + " · " + r.site.orders + "টি" : "—";
    $("adsRealRoas").textContent = t.realRoas == null ? "—" : t.realRoas + "x";
    var notes = [];
    if (!t.convertible) notes.push("আসল ROAS দেখতে উপরে ১ ডলার = কত টাকা লিখুন (আপনার কার্ড/ব্যাংক যে রেটে কাটে)।");
    if (r.site) notes.push("সাইটের বিক্রি: " + esc(r.site.from) + " থেকে " + esc(r.site.to) + "-এর আগ পর্যন্ত, সব উৎসের অর্ডার (শুধু বিজ্ঞাপনের না)। ডেলিভারি হয়েছে " + r.site.delivered + "টি (" + money(r.site.deliveredRevenue, "BDT") + ")।");
    if (r.siteError) notes.push(esc(r.siteError));
    $("adsNote").innerHTML = notes.join("<br>");

    $("adsAccounts").innerHTML = (r.accounts || []).map(function (a) {
      var tt = a.total || {};
      var rows = (a.campaigns || []).map(function (c) {
        return "<tr" + (c.excluded ? ' class="ads-excluded" title="হিসাবে ধরা হয়নি"' : "") + "><td>" + esc(c.name) + (c.excluded ? ' <span class="ads-tag">হিসাবে নেই</span>' : "") + "</td><td>" + money(c.spend, a.currency) + "</td><td>" + num(c.purchases) + "</td><td>" + money(c.purchaseValue, a.currency) +
          "</td><td>" + (c.roas ? c.roas + "x" : "—") + "</td><td>" + num(c.ctr).toFixed(2) + "%</td><td>" + money(c.cpc, a.currency) + "</td></tr>";
      }).join("");
      return '<section class="adm-panel"><h2>' + esc(a.name) + ' <small class="ads-acc-id">act_' + esc(a.id) + " · " + esc(a.currency) + "</small></h2>" +
        (a.error ? '<p class="ads-err">' + esc(a.error) + "</p>" :
        '<p class="ads-acc-sum">খরচ ' + money(tt.spend, a.currency) + " · Purchase " + num(tt.purchases) + " · Purchase value " + money(tt.purchaseValue, a.currency) +
          " · ROAS " + (tt.roas ? tt.roas + "x" : "—") + " · Click " + num(tt.clicks) + " · CTR " + num(tt.ctr).toFixed(2) + "%" +
          (a.allTotal ? ' <span class="ads-tag">ফিল্টারের পরে · ফিল্টার ছাড়া খরচ ' + money(a.allTotal.spend, a.currency) + "</span>" : "") + "</p>" +
        (rows ? '<div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>ক্যাম্পেইন</th><th>খরচ</th><th>Purchase</th><th>Purchase value</th><th>ROAS</th><th>CTR</th><th>CPC</th></tr></thead><tbody>' + rows + "</tbody></table></div>"
          : '<p class="adm-empty">এই সময়ে কোনো খরচ নেই।</p>')) + "</section>";
    }).join("");
  }

  function load() {
    var btn = $("adsLoad");
    btn.disabled = true; btn.textContent = "লোড হচ্ছে…";
    $("adsNote").textContent = "";
    root.MaAdmin.call("AdminMetaAdsReport", { Preset: $("adsPreset").value }, { maxAgeMs: 0, timeoutMs: 60000 }).then(function (res) {
      last = res; paint();
    }).catch(function (err) {
      $("adsPerm").hidden = false; $("adsPerm").className = "adm-panel ads-perm is-bad";
      $("adsPerm").textContent = "রিপোর্ট আনা যায়নি: " + String((err && err.message) || err);
    }).then(function () { btn.disabled = false; btn.textContent = "দেখুন"; });
  }

  // Only a number is a rate; the browser once autofilled the login email here.
  function cleanRate(v) { v = String(v || "").trim(); return /^\d+(\.\d+)?$/.test(v) ? v : ""; }
  try { $("adsRate").value = cleanRate(localStorage.getItem(RATE_KEY)); } catch (e) {}
  setTimeout(function () { if (!cleanRate($("adsRate").value)) $("adsRate").value = ""; }, 800);
  $("adsRate").addEventListener("input", function () {
    try { localStorage.setItem(RATE_KEY, cleanRate($("adsRate").value)); } catch (e) {}
    paint();
  });
  $("adsTokenSave").addEventListener("click", function () {
    var btn = $("adsTokenSave"), msg = $("adsTokenMsg");
    btn.disabled = true; msg.textContent = "যাচাই হচ্ছে…";
    root.MaAdmin.call("AdminMetaAdsTokenSave", { AdsToken: $("adsTokenInput").value.trim() }, { maxAgeMs: 0, timeoutMs: 30000 }).then(function (res) {
      $("adsTokenInput").value = "";
      msg.textContent = res.message || "সেভ হয়েছে।";
      load();
    }).catch(function (err) {
      msg.textContent = "সেভ হয়নি: " + String((err && err.message) || err);
    }).then(function () { btn.disabled = false; });
  });
  $("adsExcludeSave").addEventListener("click", function () {
    var btn = $("adsExcludeSave"), msg = $("adsExcludeMsg");
    btn.disabled = true; msg.textContent = "সেভ হচ্ছে…";
    root.MaAdmin.call("AdminMetaAdsFilterSave", { Exclude: $("adsExclude").value, Mode: $("adsMode").value }, { maxAgeMs: 0 }).then(function (res) {
      msg.textContent = res.message || "সেভ হয়েছে।"; load();
    }).catch(function (err) { msg.textContent = "সেভ হয়নি: " + String((err && err.message) || err); })
      .then(function () { btn.disabled = false; });
  });
  $("adsLoad").addEventListener("click", load);
  $("adsPreset").addEventListener("change", load);
  root.MaAdminShell.start(function () { load(); });
})(typeof window !== "undefined" ? window : globalThis);
