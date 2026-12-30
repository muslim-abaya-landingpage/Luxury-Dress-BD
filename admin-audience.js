/* Admin → বিজ্ঞাপনের অডিয়েন্স: customer lists from the shop's own orders, as Meta "Customer list" CSV (owner only). */
(function () {
  "use strict";
  function byId(id) { return document.getElementById(id); }
  var NAMES = { buyers: "asol-kreta", repeat: "barbar-kena", all: "sob-customer", abandoned: "checkout-theme-geche", leads: "message-diyechen", exclude: "baad-deoar-talika" };
  function months() { return Number(byId("auMonths").value) || 0; }
  function bn(n) { return String(n).replace(/\d/g, function (d) { return "০১২৩৪৫৬৭৮৯"[d]; }); }
  function showError(err) {
    var msg = String(err && err.message || err);
    if (/OWNER_ONLY|শুধুমাত্র মূল/.test(msg)) msg = "এই পেজ শুধু মূল অ্যাডমিন দেখতে পারবেন।";
    else if (/RATE_LIMIT/.test(msg)) msg = "অল্প সময়ে অনেক রিকোয়েস্ট গেছে। কয়েক মিনিট পরে আবার চেষ্টা করুন।";
    byId("auError").textContent = msg; byId("auError").hidden = false;
  }
  function loadCounts() {
    byId("auError").hidden = true;
    document.querySelectorAll("[data-count]").forEach(function (el) { el.textContent = "…"; });
    MaAdmin.getAudienceCounts(months()).then(function (res) {
      document.querySelectorAll(".au-card").forEach(function (card) {
        var n = (res.counts || {})[card.getAttribute("data-list")];
        card.querySelector("[data-count]").innerHTML = n === null ? "— <small>তালিকা পড়া যায়নি</small>" : bn(n || 0) + " <small>জন</small>";
      });
      showGoal((res.counts || {}).buyers || 0);
      byId("auImported").textContent = res.imported ? "এখন পর্যন্ত " + bn(res.imported) + " জন যোগ করা আছে।" : "";
      byId("auClear").hidden = !res.imported;
    }).catch(showError);
  }
  // Meta needs at least 100 people from one country in a Lookalike source.
  var GOAL = 100;
  function showGoal(n) {
    byId("auGoal").hidden = false;
    byId("auGoalText").textContent = n >= GOAL ? "Lookalike বানানোর মতো মানুষ হয়েছে।" : "Lookalike-এর জন্য আরও " + bn(GOAL - n) + " জন লাগবে (" + bn(n) + "/১০০)";
    byId("auGoalBar").style.width = Math.min(100, n) + "%";
  }

  // ---- Names in one list ----
  var REASON = { fake: "Fake অর্ডার আছে", blocked: "নম্বর ব্লক করা", failed: "বারবার বাতিল বা ফেরত, একবারও নেননি" };
  function taka(n) { return "৳" + bn(Number(n || 0).toLocaleString("en-IN")); }
  function why(list, p) {
    if (list === "exclude") return REASON[p.reason] || "";
    if (list === "optout") return "সব তালিকা থেকে বাদ";
    if (list === "leads") return p.channel + (p.fromAd ? " · বিজ্ঞাপন থেকে" : "");
    if (list === "abandoned") return (p.cart || "") + (p.cartValue ? " · " + taka(p.cartValue) : "") + (p.contacted ? " · যোগাযোগ হয়েছে" : "");
    return bn(p.delivered) + " বার নিয়েছেন" + (p.value ? " · " + taka(p.value) : "") + (p.imported ? " · পুরোনো কাস্টমার" : "") + (p.failed ? " · " + bn(p.failed) + " বার বাতিল/ফেরত" : "");
  }
  // WhatsApp opens with the message ready; the owner reads it and presses send.
  function waLink(list, p) {
    var text = "আসসালামু আলাইকুম" + (p.name ? " " + p.name : "") + ",\nMuslim Abaya থেকে বলছি। "
      + (list === "abandoned" ? "আপনি " + (p.cart || "একটি পণ্য") + " অর্ডার করতে শুরু করেছিলেন। কোনো সমস্যা হয়েছে কি? চাইলে আমি অর্ডারটি সম্পন্ন করতে সাহায্য করতে পারি।"
        : "আপনি আমাদের মেসেজ দিয়েছিলেন। কোনো পণ্য নিয়ে জানতে চাইলে বলুন, আমি সাহায্য করছি।");
    return "https://wa.me/88" + String(p.phone).replace(/\D/g, "") + "?text=" + encodeURIComponent(text);
  }
  function actions(list, p) {
    var data = ' data-phone="' + esc(p.phone) + '" data-name="' + esc(p.name || "") + '"';
    if (list === "optout") return '<button type="button" class="au-btn is-plain" data-opt="off"' + data + ">ফিরিয়ে আনুন</button>";
    return (list === "abandoned" || list === "leads" ? '<a class="au-btn" target="_blank" rel="noopener" data-wa="' + list + '"' + data + ' href="' + esc(waLink(list, p)) + '">WhatsApp</a> ' : "")
      + (list === "exclude" ? "" : '<button type="button" class="au-btn is-plain" data-opt="on"' + data + ">বিজ্ঞাপন চান না</button>");
  }
  byId("auDialogBody").addEventListener("click", function (e) {
    var wa = e.target.closest("[data-wa]"), opt = e.target.closest("[data-opt]");
    if (wa && wa.getAttribute("data-wa") === "abandoned") { // the same "contacted" mark as Admin → Growth
      MaAdmin.dismissGrowthItem("cartContacted", wa.getAttribute("data-phone")).catch(function () {});
    }
    if (!opt) return;
    opt.disabled = true;
    MaAdmin.audienceOptOut(opt.getAttribute("data-phone"), opt.getAttribute("data-name"), opt.getAttribute("data-opt") === "off").then(function () {
      opt.textContent = opt.getAttribute("data-opt") === "off" ? "ফিরেছেন" : "বাদ দেওয়া হয়েছে";
      loadCounts();
    }).catch(function (err) { opt.disabled = false; opt.textContent = "হয়নি, আবার চাপুন"; opt.title = String(err && err.message || err); });
  });
  byId("auOptAdd").addEventListener("click", function () {
    var btn = this, phone = cleanPhone(byId("auOptPhone").value);
    if (!phone) { byId("auOptMsg").textContent = "সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।"; return; }
    btn.disabled = true;
    MaAdmin.audienceOptOut(phone, "", false).then(function () { byId("auOptPhone").value = ""; byId("auOptMsg").textContent = phone + " সব তালিকা থেকে বাদ দেওয়া হয়েছে।"; loadCounts(); })
      .catch(function (err) { byId("auOptMsg").textContent = "হয়নি: " + (err && err.message || err); }).finally(function () { btn.disabled = false; });
  });
  byId("auOptShow").addEventListener("click", function () { showPeople("optout", this); });

  function showPeople(list, btn) {
    btn.disabled = true;
    byId("auError").hidden = true;
    MaAdmin.audiencePeople(list, months()).then(function (res) {
      var people = res.people || [];
      byId("auDialogTitle").textContent = LIST_BN[list] + " (" + bn(res.total || 0) + " জন)";
      byId("auDialogBody").innerHTML = people.length
        ? "<table><thead><tr><th>নাম</th><th>ফোন</th><th>" + (list === "exclude" ? "কেন বাদ" : "বিবরণ") + "</th>" + (list === "exclude" ? "" : "<th>কাজ</th>") + "</tr></thead><tbody>" + people.map(function (p) {
          return "<tr><td>" + esc(p.name || "—") + "</td><td>" + esc(p.phone) + "</td><td>" + esc(why(list, p)) + "</td>" + (list === "exclude" ? "" : "<td>" + actions(list, p) + "</td>") + "</tr>";
        }).join("") + "</tbody></table>" + (res.total > people.length ? "<p>প্রথম " + bn(people.length) + " জন দেখানো হচ্ছে। সবাইকে পেতে CSV ডাউনলোড করুন।</p>" : "")
        : "<p>এই সময়সীমায় এই তালিকায় কেউ নেই।</p>";
      byId("auDialog").showModal();
    }).catch(showError).finally(function () { btn.disabled = false; });
  }

  // ---- Earlier customers from a CSV ----
  var pending = [];
  function parseCsv(text) {
    var rows = [], row = [], cell = "", quoted = false;
    text = String(text).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    var first = text.split("\n")[0], sep = first.indexOf("\t") !== -1 ? "\t" : first.indexOf(",") === -1 && first.indexOf(";") !== -1 ? ";" : ",";
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (quoted) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch; }
      else if (ch === '"') quoted = true;
      else if (ch === sep) { row.push(cell); cell = ""; }
      else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
      else cell += ch;
    }
    row.push(cell); rows.push(row);
    return rows.filter(function (r) { return r.some(function (c) { return c.trim(); }); });
  }
  function ascii(s) { return String(s == null ? "" : s).replace(/[০-৯]/g, function (d) { return String(d.charCodeAt(0) - 0x09E6); }); }
  function cleanPhone(s) {
    var d = ascii(s).replace(/\D/g, "").replace(/^00/, "");
    if (/^880\d{10}$/.test(d)) d = "0" + d.slice(3);
    if (/^1\d{9}$/.test(d)) d = "0" + d; // Excel drops the leading 0
    return /^01[3-9]\d{8}$/.test(d) ? d : "";
  }
  function readImport(text) {
    var rows = parseCsv(text), head = (rows.shift() || []).map(function (h) { return h.trim().toLowerCase(); });
    function col(re) { for (var i = 0; i < head.length; i++) if (re.test(head[i])) return i; return -1; }
    var ph = col(/phone|mobile|ফোন|মোবাইল|নম্বর/), nm = col(/name|নাম/), am = col(/amount|total|value|cod|টাকা/);
    if (ph === -1) throw new Error("প্রথম লাইনে phone নামের কলাম পাওয়া যায়নি। নমুনা ফাইলটি দেখুন।");
    var seen = {}, out = { rows: [], bad: 0, repeat: 0 };
    rows.forEach(function (r) {
      var p = cleanPhone(r[ph]);
      if (!p) { out.bad++; return; }
      if (seen[p]) { out.repeat++; return; }
      seen[p] = true;
      out.rows.push({ phone: p, name: nm === -1 ? "" : String(r[nm] || "").trim(), value: am === -1 ? 0 : Number(ascii(r[am]).replace(/[^\d.]/g, "")) || 0 });
    });
    return out;
  }
  function closePreview() { pending = []; byId("auPreview").hidden = true; byId("auFile").value = ""; }
  byId("auPick").addEventListener("click", function () { byId("auFile").click(); });
  byId("auFile").addEventListener("change", function () {
    var file = this.files[0];
    if (!file) return;
    byId("auImportMsg").textContent = "";
    file.text().then(function (text) {
      var got = readImport(text);
      if (!got.rows.length) throw new Error("ফাইলে সঠিক কোনো মোবাইল নম্বর নেই।");
      if (got.rows.length > 1000) throw new Error("একবারে সর্বোচ্চ ১০০০ জন দিন। ফাইলটি ভাগ করে নিন।");
      pending = got.rows;
      byId("auPreviewText").innerHTML = "<b>" + bn(got.rows.length) + " জনের সঠিক নম্বর পাওয়া গেছে।</b>"
        + (got.bad ? " " + bn(got.bad) + "টি ভুল নম্বর বাদ যাবে।" : "") + (got.repeat ? " " + bn(got.repeat) + "টি একই নম্বর বাদ যাবে।" : "")
        + "<br>যেমন: " + got.rows.slice(0, 3).map(function (r) { return esc((r.name || "নাম নেই") + " " + r.phone); }).join(", ");
      byId("auPreview").hidden = false;
    }).catch(function (err) { closePreview(); byId("auImportMsg").textContent = err.message; });
  });
  byId("auImportNo").addEventListener("click", closePreview);
  byId("auImportGo").addEventListener("click", function () {
    var btn = this;
    busy(btn, true, "যোগ হচ্ছে…");
    MaAdmin.audienceImport(pending).then(function (res) {
      closePreview();
      byId("auImportMsg").textContent = bn(res.added) + " জন যোগ হয়েছে।" + (res.duplicate ? " " + bn(res.duplicate) + " জন আগে থেকেই ছিলেন।" : "") + (res.invalid ? " " + bn(res.invalid) + "টি ভুল নম্বর বাদ গেছে।" : "");
      loadCounts();
    }).catch(function (err) { byId("auImportMsg").textContent = "যোগ হয়নি: " + (err && err.message || err); })
      .finally(function () { busy(btn, false, "যোগ করুন"); });
  });
  byId("auClear").addEventListener("click", function () {
    var btn = this;
    if (btn.getAttribute("data-sure") !== "1") { btn.setAttribute("data-sure", "1"); btn.textContent = "নিশ্চিত? আবার চাপুন"; setTimeout(function () { btn.removeAttribute("data-sure"); btn.textContent = "যোগ করা সবাইকে মুছুন"; }, 5000); return; }
    btn.disabled = true;
    MaAdmin.audienceImportClear().then(function (res) { byId("auImportMsg").textContent = bn(res.removed) + " জন মুছে গেছে।"; loadCounts(); })
      .catch(showError).finally(function () { btn.disabled = false; });
  });
  byId("auSample").addEventListener("click", function () {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\uFEFFphone,name,amount\n01700000000,Example Name,1500\n"], { type: "text/csv;charset=utf-8" }));
    a.download = "purono-customer-nomuna.csv";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  });
  byId("auDialogClose").addEventListener("click", function () { byId("auDialog").close(); });
  document.querySelectorAll(".au-card [data-people]").forEach(function (btn) {
    btn.addEventListener("click", function () { showPeople(btn.closest(".au-card").getAttribute("data-list"), btn); });
  });

  function csvCell(v) {
    var s = String(v == null ? "" : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function download(list, btn) {
    var old = btn.textContent;
    btn.disabled = true; btn.textContent = "তৈরি হচ্ছে…";
    byId("auError").hidden = true;
    MaAdmin.exportAudience(list, months()).then(function (res) {
      var rows = res.rows || [];
      if (!rows.length) { showError("এই সময়সীমায় এই তালিকায় কেউ নেই।"); return; }
      var cols = list === "buyers" ? ["phone", "fn", "ln", "country", "value"] : ["phone", "fn", "ln", "country"];
      var lines = [cols.join(",")].concat(rows.map(function (r) { return cols.map(function (c) { return csvCell(r[c]); }).join(","); }));
      var blob = new Blob([lines.join("\n") + "\n"], { type: "text/csv;charset=utf-8" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "muslimabaya-" + NAMES[list] + "-" + (months() ? months() + "m" : "all") + "-" + new Date().toISOString().slice(0, 10) + ".csv";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    }).catch(showError).finally(function () { btn.disabled = false; btn.textContent = old; });
  }
  // ---- Weekly Meta sync ----
  var LIST_BN = { buyers: "আসল ক্রেতা", repeat: "বারবার কেনা", all: "সব কাস্টমার", abandoned: "চেকআউট থেমে গেছে", leads: "মেসেজ দিয়েছেন, অর্ডার করেননি", optout: "বিজ্ঞাপন চান না", exclude: "বাদ দেওয়ার তালিকা" };
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function showLast(last) {
    if (!last || !last.at) { byId("auSyncLast").textContent = "এখনো একবারও সিঙ্ক হয়নি।"; return; }
    var parts = Object.keys(last.counts || {}).map(function (k) { return (LIST_BN[k] || k) + ": " + bn(last.counts[k]); });
    byId("auSyncLast").innerHTML = "শেষ সিঙ্ক: " + esc(last.at) + " — " + (last.ok ? "✅ " : "⚠️ ") + esc(last.message || "") + (parts.length ? "<br>" + esc(parts.join(" · ")) : "")
      + (last.lookalike ? "<br>" + esc(last.lookalike.message) : "") + (last.exclusion ? "<br>" + esc(last.exclusion.message) : "");
  }
  function loadSync() {
    MaAdmin.audienceSyncStatus().then(function (st) {
      byId("auSyncSetup").hidden = !!st.ready;
      byId("auSyncForm").hidden = !st.ready;
      byId("auSyncForm").style.display = st.ready ? "flex" : "none";
      byId("auSyncState").textContent = st.ready
        ? (st.weekly ? "চালু আছে — প্রতি শনিবার ভোরে হালনাগাদ হয়।" : "প্রস্তুত, কিন্তু সাপ্তাহিক হালনাগাদ বন্ধ।")
        : (st.message || "এখনো চালু করা যাচ্ছে না।");
      var sel = byId("auSyncAccount");
      sel.innerHTML = (st.accounts || []).map(function (a) {
        return '<option value="' + esc(a.id) + '"' + (a.id === st.account ? " selected" : "") + ">" + esc(a.name) + " (" + esc(a.id) + ")</option>";
      }).join("");
      byId("auSyncWeekly").checked = !!st.weekly;
      byId("auSyncExclude").checked = !!st.excludeFake;
      showLast(st.last);
    }).catch(function (err) { byId("auSyncState").textContent = String(err && err.message || err); });
  }
  function busy(btn, on, label) { btn.disabled = on; if (label) btn.textContent = label; }
  byId("auSyncSave").addEventListener("click", function () {
    var btn = byId("auSyncSave");
    busy(btn, true, "সেভ হচ্ছে…");
    MaAdmin.audienceSyncSave(byId("auSyncAccount").value, byId("auSyncWeekly").checked, byId("auSyncExclude").checked)
      .then(loadSync).catch(showError).finally(function () { busy(btn, false, "সেভ করুন"); });
  });
  byId("auSyncRun").addEventListener("click", function () {
    var btn = byId("auSyncRun");
    busy(btn, true, "সিঙ্ক হচ্ছে… (এক মিনিট লাগতে পারে)");
    MaAdmin.audienceSyncSave(byId("auSyncAccount").value, byId("auSyncWeekly").checked, byId("auSyncExclude").checked)
      .then(function () { return MaAdmin.audienceSyncRun(); })
      .then(function (res) { showLast(res.last); })
      .catch(showError).finally(function () { busy(btn, false, "এখনই সিঙ্ক করুন"); loadSync(); });
  });

  byId("auMonths").addEventListener("change", loadCounts);
  document.querySelectorAll(".au-card [data-download]").forEach(function (btn) {
    btn.addEventListener("click", function () { download(btn.closest(".au-card").getAttribute("data-list"), btn); });
  });
  MaAdminShell.start(function () { loadCounts(); loadSync(); });
})();
