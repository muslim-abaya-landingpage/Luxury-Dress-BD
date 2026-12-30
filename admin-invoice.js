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
    ".bcw{margin:8px auto 0;text-align:center;line-height:1}.bc{display:block;width:62mm;height:9mm;margin:0 auto}.bcw small{display:block;margin-top:2px;font-size:7px;letter-spacing:.12em}" +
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

  // Code 128 (set B) barcode of the order number, read by the "Scan to update" box on the Courier page.
  var C128 = "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131".split(" ");
  function barcode(text) {
    text = String(text || "").trim();
    if (!/^[\x20-\x7e]{1,40}$/.test(text)) return "";
    var sum = 104, widths = "211214";
    for (var i = 0; i < text.length; i++) { var v = text.charCodeAt(i) - 32; sum += v * (i + 1); widths += C128[v]; }
    widths += C128[sum % 103] + "2331112";
    var x = 0, d = "";
    for (var k = 0; k < widths.length; k++) { var n = Number(widths.charAt(k)); if (k % 2 === 0) d += "M" + x + " 0h" + n + "v30h-" + n + "z"; x += n; }
    return '<svg class="bc" viewBox="0 0 ' + x + ' 30" preserveAspectRatio="none" role="img" aria-label="Barcode ' + esc(text) + '"><path d="' + d + '" fill="#000"/></svg>';
  }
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

  /** File name of a saved invoice: "customer name - order number" (characters Windows refuses are removed). */
  function fileName(o) {
    var safe = function (v) { return String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f\\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, ""); };
    return [safe(o && o.name).slice(0, 80).trim(), safe(o && o.orderId).slice(0, 60)].filter(Boolean).join(" - ") || "Invoice";
  }

  /**
   * Chrome names a "Save as PDF" file after the PAGE title, not the title of the printed frame, so the page
   * carries the invoice name while the print window is open and gets its own title back afterwards.
   */
  function printFrame(frame, name) {
    var before = document.title, back = false;
    function restore() { if (back) return; back = true; if (document.title === name) document.title = before; }
    try {
      frame.contentWindow.addEventListener("afterprint", function () { setTimeout(restore, 1500); });
      document.title = name;
      frame.contentWindow.focus(); frame.contentWindow.print();
    } catch (e) { restore(); alert("প্রিন্ট চালু করা যায়নি।"); }
    setTimeout(restore, 60000);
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
    return "<!DOCTYPE html><html><head><meta charset='utf-8'><title>" + esc(fileName(o)) + "</title><style>" + CSS + "</style></head><body>" +
      "<div class='inv'>" +
      "<div class='hd'><div class='brand'>" + LOGO + "<div><small>MUSLIM</small><b>Abaya</b></div></div>" +
      "<div class='ttl'><h1>INVOICE</h1><b>#" + esc(o.orderId || "—") + "</b><span>" + esc(o.time || "") + "</span></div></div>" +
      "<div class='gl'></div>" +
      (barcode(o.orderId) ? "<div class='bcw'>" + barcode(o.orderId) + "<small>" + esc(o.orderId) + "</small></div>" : "") +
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
      printFrame(f, fileName(o));
      setTimeout(function () { if (f.parentNode) f.parentNode.removeChild(f); }, 60000);
    }
    f.onload = go;
    setTimeout(go, 400);
  }

  /** A one-page PDF holding one JPEG; sizes in points. */
  function pdfOf(jpeg, pxW, pxH, w, h) {
    var enc = new TextEncoder(), parts = [], size = 0, at = [];
    function put(x) { var b = typeof x === "string" ? enc.encode(x) : x; parts.push(b); size += b.length; }
    function obj(n, body) { at[n] = size; put(n + " 0 obj\n" + body + "\nendobj\n"); }
    var draw = "q " + w + " 0 0 " + h + " 0 0 cm /I Do Q";
    put("%PDF-1.4\n");
    obj(1, "<</Type/Catalog/Pages 2 0 R>>");
    obj(2, "<</Type/Pages/Kids[3 0 R]/Count 1>>");
    obj(3, "<</Type/Page/Parent 2 0 R/MediaBox[0 0 " + w + " " + h + "]/Resources<</XObject<</I 4 0 R>>>>/Contents 5 0 R>>");
    at[4] = size;
    put("4 0 obj\n<</Type/XObject/Subtype/Image/Width " + pxW + "/Height " + pxH + "/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length " + jpeg.length + ">>\nstream\n");
    put(jpeg); put("\nendstream\nendobj\n");
    obj(5, "<</Length " + draw.length + ">>\nstream\n" + draw + "\nendstream");
    var xref = size;
    put("xref\n0 6\n0000000000 65535 f \n" + [1, 2, 3, 4, 5].map(function (n) { return ("0000000000" + at[n]).slice(-10) + " 00000 n \n"; }).join(""));
    put("trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n" + xref + "\n%%EOF");
    return new Blob(parts, { type: "application/pdf" });
  }

  /** The printed invoice as a PDF, drawn by the browser itself so Bangla letters stay joined correctly. */
  function pdf(o) {
    var f = document.createElement("iframe");
    f.setAttribute("aria-hidden", "true");
    f.style.cssText = "position:fixed;left:-9999px;top:0;width:420px;height:600px;border:0;visibility:hidden";
    document.body.appendChild(f);
    return new Promise(function (resolve, reject) {
      var d = f.contentWindow.document;
      d.open(); d.write(html(o)); d.close();
      var inv = d.querySelector(".inv"), box = inv.getBoundingClientRect(), scale = 4;
      var w = Math.ceil(box.width), h = Math.ceil(box.height);
      var svg = "<svg xmlns='http://www.w3.org/2000/svg' width='" + w * scale + "' height='" + h * scale + "' viewBox='0 0 " + w + " " + h + "'><foreignObject width='" + w + "' height='" + h + "'>" +
        "<html xmlns='http://www.w3.org/1999/xhtml'><head><style>" + CSS.replace(/&/g, "&amp;").replace(/</g, "&lt;") + "</style></head>" + new XMLSerializer().serializeToString(d.body) + "</html></foreignObject></svg>";
      var im = new Image();
      im.onerror = function () { reject(new Error("INVOICE_IMAGE")); };
      im.onload = function () {
        try {
          var c = document.createElement("canvas"); c.width = w * scale; c.height = h * scale;
          var x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
          c.toBlob(function (b) {
            if (!b) { reject(new Error("INVOICE_CANVAS")); return; }
            b.arrayBuffer().then(function (buf) { resolve(pdfOf(new Uint8Array(buf), c.width, c.height, +(w * 0.75).toFixed(2), +(h * 0.75).toFixed(2))); }).catch(reject);
          }, "image/jpeg", 0.93);
        } catch (e) { reject(e); }
      };
      im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    }).then(function (b) { f.remove(); return b; }, function (e) { f.remove(); throw e; });
  }

  /** One click: "customer name - order number.pdf" in Downloads. A browser that cannot do it gets the print window. */
  function download(o) {
    if (!o) return Promise.resolve(false);
    return pdf(o).then(function (blob) {
      var a = document.createElement("a"), url = URL.createObjectURL(blob);
      a.href = url; a.download = fileName(o) + ".pdf";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
      return true;
    }).catch(function () { print(o); return false; });
  }

  /** The PDF as a file, for sharing. Kept until the invoice's content changes. */
  var kept = { key: "", file: null };
  function file(o) {
    var key = html(o);
    if (kept.key === key) return Promise.resolve(kept.file);
    return pdf(o).then(function (blob) {
      kept = { key: key, file: new File([blob], fileName(o) + ".pdf", { type: "application/pdf" }) };
      return kept.file;
    });
  }

  /**
   * The device's own share window with the PDF in it (WhatsApp is one of the choices), nothing saved first.
   * → "shared", "cancelled", "again" (the browser wants one more click; the PDF is ready now) or "unsupported".
   */
  function share(o) {
    return file(o).then(function (f) {
      if (!navigator.canShare || !navigator.canShare({ files: [f] })) return "unsupported";
      return navigator.share({ files: [f] }).then(function () { return "shared"; }, function (err) {
        if (err && err.name === "AbortError") return "cancelled";
        if (err && err.name === "NotAllowedError") return "again";
        throw err;
      });
    });
  }

  g.MaInvoice = { barcode: barcode, print: print, html: html, file: file, share: share, download: download, fileName: fileName, printFrame: printFrame };
})(window);
