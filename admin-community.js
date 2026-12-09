/* Admin → Community: approve / reject customer posts for /community and hide comments. Uses /api/community. */
(function () {
  "use strict";
  var data = { posts: [], comments: [], counts: {} }, status = "pending";
  var KIND = { review: "আউটফিট রিভিউ", look: "স্টাইলিং লুক", poll: "পোল", question: "প্রশ্ন" };
  function byId(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function when(ms) { return ms ? new Date(ms).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : ""; }
  function adminToken() { var s = window.MaAdmin && MaAdmin.getSession ? MaAdmin.getSession() : null; return s && s.token; }
  function call(body) {
    body.adminToken = adminToken();
    return fetch("/api/community", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(function (r) { return r.json(); });
  }
  function render() {
    ["pending", "approved", "rejected"].forEach(function (k) { byId("cmxCount-" + k).textContent = String(data.counts[k] || 0); });
    var list = byId("cmxList");
    if (status === "comments") {
      byId("cmxStatus").textContent = data.comments.length ? "" : "এখনো কোনো মন্তব্য নেই।";
      list.innerHTML = data.comments.map(function (c) {
        return '<li class="cmx-item" data-comment="' + esc(c.id) + '"><div class="cmx-top"><b>' + esc(c.name) + '</b><span>' + (c.status === "ok" ? "দেখাচ্ছে" : "লুকানো") + '</span><span class="cmx-date">' + esc(when(c.createdAt)) + "</span></div>" +
          '<p class="cmx-text">' + esc(c.body) + '</p><div class="cmx-actions"><a href="/community?post=' + encodeURIComponent(c.postId) + '" target="_blank" rel="noopener">পোস্ট দেখুন</a>' +
          (c.status === "ok" ? '<button type="button" class="cmx-no" data-cact="hidden">লুকান</button>' : '<button type="button" class="cmx-ok" data-cact="ok">আবার দেখান</button>') + "</div></li>";
      }).join("");
      return;
    }
    byId("cmxStatus").textContent = data.posts.length ? "" : (status === "pending" ? "নতুন কোনো পোস্ট অপেক্ষায় নেই।" : "এখানে কোনো পোস্ট নেই।");
    list.innerHTML = data.posts.map(function (p) {
      var actions = (p.status !== "approved" ? '<button type="button" class="cmx-ok" data-act="approved">✓ Approve</button>' : "") +
        (p.status !== "rejected" ? '<button type="button" class="cmx-no" data-act="rejected">✕ Reject</button>' : "") +
        (p.status !== "pending" ? '<button type="button" data-act="pending">অপেক্ষমাণে ফেরত</button>' : "");
      return '<li class="cmx-item" data-id="' + esc(p.id) + '"><div class="cmx-top"><b>' + esc(p.name) + '</b><span class="cmx-kind">' + esc(KIND[p.kind] || p.kind) + "</span>" +
        (p.verified ? '<span class="cmx-ver">✓ যাচাইকৃত · অর্ডার ' + esc(p.orderId) + "</span>" : "") + '<span class="cmx-date">' + esc(when(p.createdAt)) + "</span></div>" +
        (p.body ? '<p class="cmx-text">' + esc(p.body) + "</p>" : "") +
        (p.poll && p.poll.length ? '<ol class="cmx-poll">' + p.poll.map(function (o) { return "<li>" + esc(o) + "</li>"; }).join("") + "</ol>" : "") +
        (p.photos && p.photos.length ? '<div class="cmx-photos">' + p.photos.map(function (u) { return '<a href="' + esc(u) + '" target="_blank" rel="noopener"><img src="' + esc(u) + '" alt="পোস্টের ছবি" loading="lazy"></a>'; }).join("") + "</div>" : "") +
        (p.product && p.product.id ? '<div>ট্যাগ করা পণ্য: <a href="/product/' + encodeURIComponent(p.product.id) + '" target="_blank" rel="noopener">' + esc(p.product.name || p.product.id) + "</a></div>" : "") +
        '<div class="cmx-actions">' + actions + "</div></li>";
    }).join("");
  }
  function load() {
    byId("cmxStatus").textContent = "লোড হচ্ছে…";
    call({ action: "admin_list", status: status === "comments" ? "pending" : status }).then(function (res) {
      if (!res.ok) throw new Error(res.error === "ADMIN_REQUIRED" ? "আবার লগইন করুন" : (res.error || "ত্রুটি"));
      data = { posts: res.posts || [], comments: res.comments || [], counts: res.counts || {} };
      render();
    }).catch(function (err) { byId("cmxStatus").textContent = "পোস্ট আনা যায়নি: " + (err && err.message || err); });
  }
  document.addEventListener("click", function (ev) {
    var tab = ev.target.closest && ev.target.closest(".cmx-tab");
    if (tab) {
      status = tab.getAttribute("data-status");
      document.querySelectorAll(".cmx-tab").forEach(function (t) { t.classList.toggle("is-active", t === tab); });
      load();
      return;
    }
    var act = ev.target.closest && ev.target.closest("[data-act]");
    if (act) {
      var id = act.closest("[data-id]").getAttribute("data-id");
      act.disabled = true;
      call({ action: "admin_status", postId: id, status: act.getAttribute("data-act") }).then(function (r) {
        if (!r.ok) { act.disabled = false; alert("হয়নি: " + (r.error || "")); return; }
        load();
      });
      return;
    }
    var cact = ev.target.closest && ev.target.closest("[data-cact]");
    if (cact) {
      var cid = cact.closest("[data-comment]").getAttribute("data-comment");
      cact.disabled = true;
      call({ action: "admin_comment", commentId: cid, status: cact.getAttribute("data-cact") }).then(function () { load(); });
    }
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", load); else load();
})();
