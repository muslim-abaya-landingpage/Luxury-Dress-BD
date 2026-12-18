/**
 * Muslim Abaya — printable invoice (admin). MaInvoice.print(order) opens the browser print
 * dialog through a hidden iframe (no pop-up blocker involved).
 */
(function (g) {
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function num(v) { return parseFloat(String(v == null ? "0" : v).replace(/[^\d.]/g, "")) || 0; }
  function money(n) { return "৳" + Number(n || 0).toLocaleString("en-US"); }

  function itemsOf(o) {
    if (o.items && o.items.length) return o.items;
    return String(o.design || "").split(/\n/).map(function (s) { return s.replace(/^\d+\.\s*/, "").trim(); }).filter(Boolean);
  }

  // Compact A6 invoice (105 × 148 mm): black/gold, no thank-you line.
  var CSS =
    "@page{size:105mm 148mm;margin:0}*{box-sizing:border-box}" +
    "body{margin:0;font-family:'Inter','Hind Siliguri','Segoe UI',Arial,sans-serif;color:#17151c;font-size:9px;line-height:1.45;-webkit-print-color-adjust:exact;print-color-adjust:exact;background:#fff}" +
    ".inv{width:105mm;min-height:148mm;margin:0 auto;padding:7mm 6.5mm 6mm;display:flex;flex-direction:column;background:#fff}" +
    ".hd{display:flex;justify-content:space-between;align-items:center;padding-bottom:9px;border-bottom:1.5px solid #17151c}" +
    ".brand{display:flex;align-items:center;gap:7px}.brand svg{width:26px;height:26px;display:block}" +
    ".brand small{display:block;font-size:6px;letter-spacing:.38em;color:#a8841f;font-weight:700;line-height:1}" +
    ".brand b{display:block;font:700 15px Georgia,'Times New Roman',serif;letter-spacing:.01em;line-height:1.1}" +
    ".ttl{text-align:right}.ttl h1{margin:0;font:600 8px/1 'Inter',Arial,sans-serif;letter-spacing:.42em;color:#a8841f}" +
    ".ttl b{display:block;margin-top:4px;font-size:10.5px;letter-spacing:.02em}.ttl span{display:block;color:#77706a;font-size:7.5px}" +
    ".gl{height:1px;background:linear-gradient(90deg,#a8841f,#e6c55a 50%,#a8841f);margin-top:2px}" +
    ".lbl{font-size:6.5px;letter-spacing:.2em;text-transform:uppercase;color:#a8841f;font-weight:700;margin:0 0 2px}" +
    ".row{display:flex;justify-content:space-between;gap:10px;margin-top:10px}" +
    ".row .c{flex:1;min-width:0}.row .r{text-align:right;flex:0 0 auto}" +
    ".nm{font-size:10.5px;font-weight:700}.mut{color:#5d5750}" +
    ".st{display:inline-block;padding:1px 7px;border-radius:99px;background:#17151c;color:#e6c55a;font-size:7px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}" +
    ".cour{margin-top:10px;background:#17151c;color:#f2ead6;border-radius:5px;padding:8px 10px;display:grid;grid-template-columns:1fr auto;gap:4px 10px;align-items:end}" +
    ".cour .lbl{color:#c9a73e}.cour .cid{font:700 15px/1.1 'Courier New',monospace;letter-spacing:.06em;color:#fff}" +
    ".cour .k{font-size:6.5px;letter-spacing:.14em;text-transform:uppercase;color:#a59d8b}.cour .v{font-weight:700;font-size:8.5px;color:#fff;letter-spacing:.02em}" +
    ".cour .r{text-align:right}" +
    "table{width:100%;border-collapse:collapse;margin-top:10px}" +
    "th{font-size:6.5px;letter-spacing:.2em;text-transform:uppercase;color:#a8841f;text-align:left;padding:0 0 4px;border-bottom:1px solid #17151c;font-weight:700}" +
    "td{padding:5px 0;border-bottom:1px solid #ece6d8;vertical-align:top}td.i{width:14px;color:#a8841f;font-weight:700}" +
    ".sum{margin:8px 0 0 auto;width:62%}.sum div{display:flex;justify-content:space-between;padding:1.5px 0;color:#5d5750}" +
    ".sum .t{margin-top:4px;padding-top:5px;border-top:1.5px solid #17151c;color:#17151c;font-weight:800;font-size:12px}.sum .t span:last-child{color:#17151c}" +
    ".pay{margin-top:6px;text-align:right}.pay span{display:inline-block;border:1px solid #a8841f;color:#7a5c08;border-radius:99px;padding:1px 8px;font-size:7px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}" +
    ".ft{margin-top:auto;padding-top:9px;border-top:1px solid #ece6d8;display:flex;justify-content:space-between;color:#8a837b;font-size:7px;letter-spacing:.04em}";

  var LOGO = '<svg viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#17151c"/><circle cx="32" cy="32" r="21" fill="none" stroke="#d4a72c" stroke-width="2"/><path d="M32 17c7 8 10 14 10 20a10 10 0 0 1-20 0c0-6 3-12 10-20Z" fill="none" stroke="#d4a72c" stroke-width="2.6" stroke-linejoin="round"/></svg>';

  function courierName(o) {
    var c = String(o.courier || o.courierName || "").trim();
    if (c) return c;
    return /^SF/i.test(String(o.tracking || "").trim()) ? "Steadfast" : "";
  }
  // The shop's own Steadfast merchant ID (shown in the Steadfast panel profile). Not a secret.
  var STEADFAST_MERCHANT_ID = "0WIZJ8SF";
  // Courier details printed on the invoice so the parcel can be matched without opening the courier panel.
  function courierBox(o) {
    var cid = String(o.consignmentId || o.consignment_id || "").trim();
    var trk = String(o.tracking || "").trim();
    if (!cid && !trk) return "";
    var name = courierName(o);
    var right = (trk ? "<div class='k'>Tracking</div><div class='v'>" + esc(trk) + "</div>" : "") +
      (name === "Steadfast" ? "<div class='k' style='margin-top:3px'>Merchant ID</div><div class='v'>" + STEADFAST_MERCHANT_ID + "</div>" : "");
    return "<div class='cour'><div><p class='lbl'>Courier" + (name ? " · " + esc(name) : "") + "</p>" +
      (cid ? "<div class='k'>Consignment ID</div><div class='cid'>" + esc(cid) + "</div>" : "") + "</div>" +
      "<div class='r'>" + right + "</div></div>";
  }

  function html(o) {
    var items = itemsOf(o);
    var total = num(o.total), charge = num(o.charge);
    var advance = num(o.advance), discount = num(o.discount) + num(o.couponDiscount);
    var subtotal = o.subtotal != null ? num(o.subtotal) : Math.max(0, total - charge);
    var due = o.due != null ? num(o.due) : Math.max(0, total - advance);
    var list = items.length ? items : [o.design || "—"];
    var rows = list.map(function (it, i) { return "<tr><td class='i'>" + (i + 1) + "</td><td>" + esc(it) + "</td></tr>"; }).join("");
    var sum = '<div><span>Subtotal</span><span>' + money(subtotal) + "</span></div>" +
      '<div><span>Delivery</span><span>' + money(charge) + "</span></div>" +
      (discount ? '<div><span>Discount</span><span>−' + money(discount) + "</span></div>" : "") +
      (advance ? '<div><span>Advance paid</span><span>−' + money(advance) + "</span></div>" : "") +
      '<div class="t"><span>' + (advance ? "Due" : "Total") + "</span><span>" + money(advance ? due : total) + "</span></div>";
    return "<!DOCTYPE html><html><head><meta charset='utf-8'><title>Invoice " + esc(o.orderId) + "</title><style>" + CSS + "</style></head><body>" +
      "<div class='inv'>" +
      "<div class='hd'><div class='brand'>" + LOGO + "<div><small>MUSLIM</small><b>Abaya</b></div></div>" +
      "<div class='ttl'><h1>INVOICE</h1><b>#" + esc(o.orderId || "—") + "</b><span>" + esc(o.time || "") + "</span></div></div>" +
      "<div class='gl'></div>" +
      "<div class='row'><div class='c'><p class='lbl'>Bill to</p><div class='nm'>" + esc(o.name || "—") + "</div>" +
      "<div>" + esc(o.phone || "") + "</div><div class='mut'>" + esc([o.address, o.district].filter(Boolean).join(", ")) + "</div></div>" +
      "<div class='r'><p class='lbl'>Order</p><span class='st'>" + esc(o.status || "Pending") + "</span>" +
      "<div class='mut' style='margin-top:3px'>Qty " + esc(o.qty || items.length || 1) + "</div></div></div>" +
      courierBox(o) +
      "<table><thead><tr><th colspan='2'>Product</th></tr></thead><tbody>" + rows + "</tbody></table>" +
      "<div class='sum'>" + sum + "</div>" +
      "<div class='pay'><span>" + esc(o.payment || "Cash on Delivery") + "</span></div>" +
      "<div class='ft'><span>muslimabaya.com</span><span>WhatsApp 01551642683</span></div>" +
      "</div></body></html>";
  }

  function print(o) {
    if (!o) return;
    var f = document.createElement("iframe");
    f.setAttribute("aria-hidden", "true");
    f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
    document.body.appendChild(f);
    var d = f.contentWindow.document;
    d.open(); d.write(html(o)); d.close();
    var done = false;
    function go() {
      if (done) return; done = true;
      try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { alert("প্রিন্ট চালু করা যায়নি।"); }
      setTimeout(function () { if (f.parentNode) f.parentNode.removeChild(f); }, 60000);
    }
    f.onload = go;
    setTimeout(go, 400);
  }

  g.MaInvoice = { print: print, html: html };
})(window);
