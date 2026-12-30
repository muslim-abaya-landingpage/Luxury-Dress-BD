(function () {
  var SEO = window.SITE_SEO || {};
  var FOOTER_CFG = window.SITE_FOOTER_CONFIG || {};

  var SOCIAL = SEO.social || FOOTER_CFG.social || {
  facebook: "https://www.facebook.com/muslimabayaa",
  instagram: "https://www.instagram.com/muslimabaya.shop/",
  youtube: "https://www.youtube.com/@luxurydress_shop",
  tiktok: "https://www.tiktok.com/@muslimabaya.shop",
  linkedin: "https://www.linkedin.com/in/muslimabayabd",
  pinterest: "https://www.pinterest.com/muslimabayabd/"
};
  var CONTACT = FOOTER_CFG.contact || {
    email: "muslimabeya@gmail.com",
    phone: "+880 1551-642683",
    phoneTel: "+8801551642683",
    whatsapp: "https://wa.me/8801551642683",
    address: "832, West Rasulpur, Dhaka-1211, Bangladesh"
  };

  var TRUST_BADGES =
    Array.isArray(FOOTER_CFG.trustBadges) && FOOTER_CFG.trustBadges.length
      ? FOOTER_CFG.trustBadges
      : ["Cash on Delivery", "Nationwide Delivery", "Easy Return Policy"];

  var BRAND = FOOTER_CFG.brand || {
    name: "Muslim Abaya",
    description:
      "Premium modest fashion in Bangladesh — abayas, two-piece sets & embroidery. Comfortable fabrics, video-verified products, cash on delivery.",
    whatsappCtaText: "WhatsApp Order"
  };

  var NEWSLETTER = FOOTER_CFG.newsletter || {
    heading: "Newsletter",
    note: "New collections &amp; offers — email or mobile",
    successTitle: "Subscription complete",
    successText: "Your details are saved. We will notify you about new collections soon."
  };

  var COPYRIGHT_HTML =
    FOOTER_CFG.copyrightHtml || "Copyright &copy; 2026 Muslim Abaya. All Rights Reserved.";

  var SVG_ATTR = ' width="18" height="18" focusable="false" aria-hidden="true"';
  var ICON_MAIL =
    "<svg" + SVG_ATTR + ' viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 6h16v12H4z"/><path d="m4 7 8 6 8-6"/></svg>';
  var ICON_PHONE =
    "<svg" + SVG_ATTR + ' viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 4h4l2 5-2 1a11 11 0 0 0 5 5l1-2 5 2v4a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2z"/></svg>';
  var ICON_PIN =
    "<svg" + SVG_ATTR + ' viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 21s7-4.5 7-11a7 7 0 1 0-14 0c0 6.5 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>';
  var ICON_WA =
    '<span class="msf-wa-icon" aria-hidden="true">' +
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">' +
    '<path fill="#25D366" d="M12.004 2a9.99 9.99 0 0 0-8.595 15.07L2.5 21.5l4.55-1.19A9.99 9.99 0 1 0 12.004 2zm5.35 14.01c-.24.67-1.4 1.31-2.02 1.39-.51.07-1.17.12-1.87-.06-.43-.1-.99-.36-1.72-.7-3.02-1.31-4.98-4.46-5.12-4.7-.14-.24-1.19-1.99-1.19-3.68 0-1.69.88-2.52 1.19-2.89.31-.37.68-.46.93-.46.25 0 .5.01.72.03.22.02.57-.04.88.44.31.48 1.05 1.67 1.15 1.8.1.13.17.3.04.48-.13.18-.21.3-.42.48-.21.18-.43.39-.62.56-.21.19-.43.4-.19.78.24.38 1.1 1.72 2.36 2.97 1.54 1.37 2.84 1.8 3.28 2.13.44.33.85.28 1.17.17.32-.11 2.02-.77 2.3-.9.28-.13.47-.2.54-.31.07-.11.07-.64-.17-1.28z"/></svg>' +
    "</span>";

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function footerHref(routeOrFile) {
    if (typeof window.siteHref === "function") return window.siteHref(routeOrFile);
    return routeOrFile;
  }

  /** Same fix as site-header.js's siteAssetAbs(): dynamically injected scripts here
      (support-chat.js, customer-reviews.js, site-api-config.js) were requested with a
      bare relative filename, which resolves against the CURRENT page's directory. That
      is fine for root pages but breaks on subdirectory pages like /product/{id}. Prefer
      the shared window.siteAssetAbs from site-header.js; fall back to an inline version
      so this file still works standalone / before site-header.js has run. */
  function footerAssetAbs(file) {
    if (typeof window.siteAssetAbs === "function") return window.siteAssetAbs(file);
    var f = String(file || "").replace(/^\//, "");
    var isHttp = window.location.protocol === "https:" || window.location.protocol === "http:";
    return isHttp ? "/" + f : f;
  }

  function categoryHasProducts(key) {
    if (window.maCatalog && typeof window.maCatalog.categoryHasProducts === "function") {
      return window.maCatalog.categoryHasProducts(key);
    }
    var list = (window.CATEGORY_PRODUCTS || {})[key];
    return (
      Array.isArray(list) &&
      list.some(function (p) {
        return p && (p.image || p.name);
      })
    );
  }

  function sectionShowsInFooter(sec) {
    if (sec.enabled !== false) return true;
    return categoryHasProducts(sec.key);
  }

  function buildShopLinksHtml() {
    var sections = window.CATALOG_SECTIONS || [];
    if (!sections.length) {
      return (
        '<li><a href="' +
        esc(footerHref("/abaya")) +
        '">Abaya</a></li>' +
        '<li><a href="' +
        esc(footerHref("/premium-two-piece")) +
        '">Premium Two-piece</a></li>' +
        '<li><a href="' +
        esc(footerHref("/embroidery")) +
        '">Embroidery</a></li>' +
        '<li><a href="' +
        esc(footerHref("/kaftan")) +
        '">Kaftan</a></li>'
      );
    }
    return sections
      .filter(sectionShowsInFooter)
      .map(function (sec) {
        var label = sec.menu || sec.menuBn || sec.key;
        var href = footerHref(sec.path || "/" + sec.key);
        return '<li><a href="' + esc(href) + '">' + esc(label) + "</a></li>";
      })
      .join("") + '<li><a href="' + esc(footerHref("/borka")) + '">BORKA</a></li>';
  }

  function footerPanel(title, innerHtml, colClass) {
    return (
      '<div class="' +
      colClass +
      '">' +
      '<details class="msf-foot-details">' +
      '<summary class="msf-title">' +
      esc(title) +
      '<span class="msf-foot-chevron" aria-hidden="true"></span></summary>' +
      '<div class="msf-foot-panel-body">' +
      innerHtml +
      "</div></details></div>"
    );
  }

  function buildTrustBadgesHtml() {
    return TRUST_BADGES.map(function (label) {
      return (
        '<div class="msf-trust-item"><span class="msf-trust-dot" aria-hidden="true"></span><span>' +
        esc(label) +
        "</span></div>"
      );
    }).join("");
  }

  function buildFooterHtml() {
    return (
      '<footer class="msf-footer">' +
      '<div class="msf-footer-trust">' +
      '<div class="msf-trust-inner">' +
      buildTrustBadgesHtml() +
      "</div></div>" +
      '<div class="msf-footer-main">' +
      '<div class="msf-col-brand">' +
      '<h2 class="msf-logo">' + esc(BRAND.name) + '</h2>' +
      '<p class="msf-text">' + esc(BRAND.description) + '</p>' +
      '<a class="msf-wa-cta" href="' +
      esc(CONTACT.whatsapp) +
      '" target="_blank" rel="noopener">' +
      ICON_WA +
      "<span>" + esc(BRAND.whatsappCtaText) + "</span></a>" +
      "</div>" +
      footerPanel(
        "Shop",
        '<ul class="msf-link-list" id="msf-footer-shop">' + buildShopLinksHtml() + "</ul>",
        "msf-col-shop"
      ) +
      footerPanel(
        "About Us",
        '<ul class="msf-link-list">' +
          '<li><a href="' + esc(footerHref("/about")) + '">About Us</a></li>' +
          '<li><a href="' + esc(footerHref("/help")) + '#order-status">Order Help</a></li>' +
          '<li><a href="' + esc(footerHref("/privacy")) + '">Privacy Policy</a></li>' +
          '<li><a href="' + esc(footerHref("/refund")) + '">Refund Policy</a></li>' +
          '<li><a href="' + esc(footerHref("/terms")) + '">Terms &amp; Conditions</a></li>' +
          '<li><a href="' + esc(footerHref("/order-track")) + '">Track Order</a></li>' +
          "</ul>",
        "msf-col-links"
      ) +
      footerPanel(
        "Contact Us",
        '<a class="msf-contact-link" href="mailto:' +
          esc(CONTACT.email) +
          '"><span class="msf-contact-icon">' +
          ICON_MAIL +
          '</span><span class="msf-email">' +
          esc(CONTACT.email).replace("@", "<wbr>@") +
          "</span></a>" +
          '<a class="msf-contact-link" href="tel:' +
          esc(CONTACT.phoneTel) +
          '"><span class="msf-contact-icon">' +
          ICON_PHONE +
          "</span><span>" +
          esc(CONTACT.phone) +
          "</span></a>" +
          '<div class="msf-contact-link msf-contact-static"><span class="msf-contact-icon">' +
          ICON_PIN +
          "</span><span>" +
          esc(CONTACT.address) +
          "</span></div>",
        "msf-col-contact"
      ) +
      '<div class="msf-col-newsletter">' +
      '<form id="newsletter-form" aria-labelledby="newsletter-heading" novalidate>' +
      '<h3 class="msf-title" id="newsletter-heading">' + esc(NEWSLETTER.heading) + '</h3>' +
      '<p class="msf-newsletter-note" id="newsletter-note">' + NEWSLETTER.note + '</p>' +
      '<div class="newsletter-form">' +
      '<label for="subscriber-contact" class="msf-visually-hidden">Email or mobile number</label>' +
      '<input type="text" name="contact" id="subscriber-contact" placeholder="Email or mobile" required autocomplete="email" inputmode="email" aria-describedby="newsletter-note" aria-required="true">' +
      '<button type="submit" id="sub-btn" aria-label="Subscribe to newsletter">Subscribe</button>' +
      "</div>" +
      '<div id="success-msg" class="subscribe-success" role="status" aria-live="polite" aria-atomic="true">' +
      '<div class="subscribe-success-icon" aria-hidden="true">' +
      '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M20 6 9 17l-5-5"/></svg></div>' +
      '<p class="subscribe-success-title">' + esc(NEWSLETTER.successTitle) + '</p>' +
      '<p class="subscribe-success-text">' + esc(NEWSLETTER.successText) + '</p>' +
      "</div>" +
      "</form>" +
'<div class="msf-socials">' +
'<a href="' +
esc(SOCIAL.facebook) +
'" target="_blank" rel="noopener" class="msf-social-link" aria-label="Facebook"><svg viewBox="0 0 24 24"><path d="M22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 16.9913 5.65684 21.1283 10.4375 21.8785V14.8906H7.89844V12H10.4375V9.79688C10.4375 7.29063 11.9305 5.90625 14.2146 5.90625C15.3082 5.90625 16.4531 6.10156 16.4531 6.10156V8.5625H15.1922C13.95 8.5625 13.5625 9.33333 13.5625 10.1242V12H16.3359L15.8926 14.8906H13.5625V21.8785C18.3432 21.1283 22 16.9913 22 12Z"/></svg></a>' +

'<a href="' +
esc(SOCIAL.youtube) +
'" target="_blank" rel="noopener" class="msf-social-link" aria-label="YouTube"><svg viewBox="0 0 24 24"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg></a>' +

'<a href="' +
esc(SOCIAL.instagram) +
'" target="_blank" rel="noopener" class="msf-social-link" aria-label="Instagram"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" style="fill:none"><rect x="2" y="2" width="20" height="20" rx="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/></svg></a>' +

'<a href="' +
esc(SOCIAL.tiktok) +
'" target="_blank" rel="noopener" class="msf-social-link" aria-label="TikTok"><svg viewBox="0 0 24 24"><path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.28-2.26.74-4.63 2.58-5.91 1.05-.72 2.3-1.13 3.55-1.14 1.25-.01 2.5.3 3.59 1.01.01-1.24-.01-2.48.01-3.72-1.02-.69-2.22-1.03-3.45-1.01-1.41.02-2.81.48-3.92 1.36-1.62 1.25-2.58 3.24-2.54 5.27.02 2.21 1.23 4.31 3.12 5.47 1.22.76 2.66 1.15 4.1 1.05 2.15-.08 4.17-1.33 5.18-3.23.51-.95.77-2.03.78-3.11.02-4.99-.01-9.98.02-14.97z"/></svg></a>' +

'<a href="' +
esc(SOCIAL.linkedin) +
'" target="_blank" rel="noopener" class="msf-social-link" aria-label="LinkedIn"><svg viewBox="0 0 24 24"><path d="M4.98 3.5C4.98 4.88 3.86 6 2.48 6S0 4.88 0 3.5 1.12 1 2.48 1s2.5 1.12 2.5 2.5zM.5 8h4V24h-4V8zm7 0h3.8v2.2h.1c.5-1 1.9-2.2 4-2.2 4.3 0 5.1 2.8 5.1 6.5V24h-4v-7.4c0-1.8 0-4.1-2.5-4.1s-2.9 1.9-2.9 4V24h-4V8z"/></svg></a>' +

(SOCIAL.pinterest ? '<a href="' +
esc(SOCIAL.pinterest) +
'" target="_blank" rel="noopener" class="msf-social-link" aria-label="Pinterest"><svg viewBox="0 0 24 24"><path d="M12 0C5.37 0 0 5.37 0 12c0 5.08 3.16 9.42 7.62 11.17-.1-.95-.2-2.4.04-3.44.22-.93 1.4-5.94 1.4-5.94s-.36-.72-.36-1.78c0-1.67.97-2.92 2.17-2.92 1.02 0 1.52.77 1.52 1.69 0 1.03-.66 2.57-1 4-.28 1.2.6 2.17 1.78 2.17 2.14 0 3.78-2.26 3.78-5.51 0-2.88-2.07-4.9-5.03-4.9-3.42 0-5.43 2.57-5.43 5.22 0 1.03.4 2.14.9 2.74.1.12.11.22.08.34l-.33 1.36c-.05.22-.18.27-.41.16-1.5-.7-2.44-2.9-2.44-4.66 0-3.79 2.75-7.28 7.94-7.28 4.17 0 7.41 2.97 7.41 6.94 0 4.14-2.61 7.48-6.24 7.48-1.22 0-2.36-.63-2.75-1.38l-.75 2.85c-.27 1.04-1 2.35-1.49 3.15A12 12 0 0 0 12 24c6.63 0 12-5.37 12-12S18.63 0 12 0z"/></svg></a>' : '') +

"</div>" +
      "</div>" +
      "</div>" +
      '<div class="msf-bottom msf-footer-strip"><p>' + COPYRIGHT_HTML + '</p></div>' +
      "</footer>"
    );
  }

  var SUBSCRIBE_TIMEOUT_MS = 28000;

  function isEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim());
  }

  function normalizeContactValue(value) {
    var v = String(value || "").trim();
    if (isEmail(v)) return v;
    var digits = v.replace(/[^\d]/g, "");
    if (digits.indexOf("880") === 0 && digits.length >= 12) digits = "0" + digits.substring(3);
    if (digits.length === 10 && digits.charAt(0) === "1") digits = "0" + digits;
    return digits;
  }

  function isEmailOrPhone(value) {
    var v = String(value || "").trim();
    if (isEmail(v)) return true;
    var digits = normalizeContactValue(v);
    return digits.length >= 11 && digits.length <= 14 && digits.charAt(0) === "0";
  }

  var nlSubmitAt = 0;

  function isLocalFilePage() {
    return window.location.protocol === "file:" || window.location.protocol === "blob:";
  }

  function getScriptUrl() {
    return (
      (typeof window.getSiteApiUrl === "function" && window.getSiteApiUrl()) ||
      (window.MA_SITE_API && window.MA_SITE_API.url) ||
      (window.MA_AUTH_CONFIG && window.MA_AUTH_CONFIG.apiUrl) ||
      ""
    );
  }

  function ensureScriptUrl(cb) {
    var url = getScriptUrl();
    if (url) {
      cb(url);
      return;
    }
    if (document.querySelector('script[src*="site-api-config"]')) {
      setTimeout(function () {
        cb(getScriptUrl());
      }, 50);
      return;
    }
    var s = document.createElement("script");
    s.src = footerAssetAbs("site-api-config.js?v=b4eb7cb7438aad24");
    s.onload = function () {
      cb(getScriptUrl());
    };
    s.onerror = function () {
      cb("");
    };
    document.head.appendChild(s);
  }

  function subscribeOk(text) {
    var t = String(text || "").trim();
    if (t === "Success") return true;
    try {
      var j = JSON.parse(t);
      return !!(j && (j.ok === true || j.success === true));
    } catch (e) {
      return false;
    }
  }

  function buildSubscribeParams(contactValue, eventId) {
    var params = new URLSearchParams();
    params.append("RecordType", "Subscribe");
    params.append("contact", contactValue);
    params.append("email", contactValue);
    if (eventId) params.append("EventID", eventId);
    return params;
  }

  function pushSubscribeLeadEvent(eventId) {
    try {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({ event: "lead_subscribe", lead_event_id: eventId });
    } catch (e) {}
  }

  function postSubscribeViaIframe(apiUrl, contactValue, eventId) {
    return new Promise(function (resolve, reject) {
      var params = buildSubscribeParams(contactValue, eventId);
      var frameName = "maSubscribeFrame";
      var iframe = document.getElementById(frameName);
      if (!iframe) {
        iframe = document.createElement("iframe");
        iframe.name = frameName;
        iframe.id = frameName;
        iframe.title = "Newsletter subscribe";
        iframe.style.cssText = "position:absolute;width:1px;height:1px;opacity:0;border:0";
        iframe.setAttribute("aria-hidden", "true");
        document.body.appendChild(iframe);
      }
      var form = document.createElement("form");
      form.method = "POST";
      form.action = apiUrl;
      form.target = frameName;
      form.acceptCharset = "UTF-8";
      form.style.display = "none";
      params.forEach(function (value, key) {
        var input = document.createElement("input");
        input.type = "hidden";
        input.name = key;
        input.value = value;
        form.appendChild(input);
      });
      var settled = false;
      function finish(ok) {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        try {
          form.remove();
        } catch (e) {}
        if (ok) resolve({ text: "Success", cors: false, viaIframe: true });
        else reject(new Error("IFRAME_FAIL"));
      }
      iframe.onload = function () {
        finish(true);
      };
      var timer = window.setTimeout(function () {
        finish(true);
      }, 5000);
      document.body.appendChild(form);
      form.submit();
    });
  }

  function sendSubscribe(apiUrl, contactValue, eventId) {
    var params = buildSubscribeParams(contactValue, eventId);
    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = controller
      ? setTimeout(function () {
          try {
            controller.abort();
          } catch (e) {}
        }, SUBSCRIBE_TIMEOUT_MS)
      : null;

    function clearTimer() {
      if (timer) clearTimeout(timer);
    }

    return fetch(apiUrl, {
      method: "POST",
      mode: "cors",
      cache: "no-store",
      credentials: "omit",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: params.toString(),
      signal: controller ? controller.signal : undefined
    })
      .then(function (res) {
        clearTimer();
        return res.text().then(function (text) {
          return { text: text, cors: true };
        });
      })
      .catch(function (err) {
        clearTimer();
        if (err && err.name === "AbortError") {
          return Promise.reject(new Error("TIMEOUT"));
        }
        return postSubscribeViaIframe(apiUrl, contactValue, eventId);
      });
  }

  function initNewsletter() {
    var form = document.getElementById("newsletter-form");
    if (!form || form.getAttribute("data-bound") === "1") return;
    form.setAttribute("data-bound", "1");

    var msg = document.getElementById("success-msg");
    var btn = document.getElementById("sub-btn");
    var contactInput = document.getElementById("subscriber-contact");

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!contactInput || !isEmailOrPhone(contactInput.value)) {
        alert("Please enter a valid email or mobile number (e.g. 01712345678).");
        return;
      }
      if (window.MaSecurity && MaSecurity.guardSubmit && !MaSecurity.guardSubmit("newsletter", 5000)) {
        return;
      }
      if (Date.now() - nlSubmitAt < 5000) return;
      nlSubmitAt = Date.now();

      if (isLocalFilePage()) {
        alert(
          "Subscribe cannot save from a local file.\n\n" +
            "Run your local server and open http://localhost:5500, or subscribe from muslimabaya.com."
        );
        return;
      }

      btn.disabled = true;
      btn.innerText = "Subscribing...";

      ensureScriptUrl(function (apiUrl) {
        if (!apiUrl) {
          btn.disabled = false;
          btn.innerText = "Subscribe";
          alert("Site API URL is missing. Upload site-api-config.js with your Apps Script Web App URL.");
          return;
        }

        var contactValue = normalizeContactValue(contactInput.value);
        var nlEventId = "lead_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);

        sendSubscribe(apiUrl, contactValue, nlEventId)
          .then(function (result) {
            if (result.cors && subscribeOk(result.text)) {
              if (msg) {
                msg.classList.add("show");
                setTimeout(function () {
                  msg.classList.remove("show");
                }, 6000);
              }
              pushSubscribeLeadEvent(nlEventId);
              form.reset();
              return;
            }
            if (result.viaIframe || (!result.cors && subscribeOk(result.text))) {
              if (msg) {
                msg.classList.add("show");
                setTimeout(function () {
                  msg.classList.remove("show");
                }, 6000);
              }
              pushSubscribeLeadEvent(nlEventId);
              form.reset();
              return;
            }
            if (!result.cors) {
              alert(
                "Request sent. Check the Subscribe tab in your Sheet in 1–2 minutes.\n\n" +
                  "If nothing appears, redeploy Apps Script as Anyone with a new version."
              );
              form.reset();
              return;
            }
            var apiHint = String(result.text || "").trim();
            if (apiHint === "Muslim Abaya API OK") {
              alert(
                "Subscribe API is running an old version.\n\n" +
                  "Paste Code.gs in Apps Script, deploy a new version, then upload site-footer.js."
              );
              return;
            }
            alert(
              "Subscribe did not save to the sheet.\n\n" +
                (result.text ? result.text.slice(0, 160) : "API error") +
                "\n\nRedeploy Apps Script with Who has access: Anyone and a new version."
            );
          })
          .catch(function (err) {
            var hint =
              err && err.message === "TIMEOUT"
                ? "Server slow or API URL incorrect."
                : "Network or API unavailable.";
            alert(
              "Could not send subscribe request. " +
                hint +
                "\n\nCheck Apps Script deploy (Anyone) and site-api-config.js URL."
            );
          })
          .finally(function () {
            btn.disabled = false;
            btn.innerText = "Subscribe";
          });
      });
    });
  }

  function refreshFooterShopLinks() {
    var ul = document.getElementById("msf-footer-shop");
    if (!ul) return;
    var html = buildShopLinksHtml();
    if (ul.innerHTML !== html) ul.innerHTML = html;
  }

  function waitForCatalogAndRefresh(tries) {
    if (window.CATALOG_SECTIONS && window.CATALOG_SECTIONS.length) {
      refreshFooterShopLinks();
      return;
    }
    if ((tries || 0) > 200) return;
    setTimeout(function () {
      waitForCatalogAndRefresh((tries || 0) + 1);
    }, 25);
  }

  var footerWideMedia = window.matchMedia ? window.matchMedia("(min-width: 769px)") : null;
  var footerExpandedMode = null;

  function syncFooterPanels(force) {
    var expand = footerWideMedia ? footerWideMedia.matches : window.innerWidth > 768;
    if (!force && expand === footerExpandedMode) return;
    footerExpandedMode = expand;
    var panels = document.querySelectorAll(".msf-foot-details");
    panels.forEach(function (panel) {
      if (panel.open !== expand) panel.open = expand;
    });
  }

  function mountFooter() {
    var mount = document.getElementById("site-footer-mount");
    if (!mount) return;
    mount.innerHTML = buildFooterHtml();
    initNewsletter();
    syncFooterPanels(true);
    if (!window.__maFooterPanelBound) {
      window.__maFooterPanelBound = true;
      var syncMode = function () { syncFooterPanels(); };
      if (footerWideMedia && typeof footerWideMedia.addEventListener === "function") {
        footerWideMedia.addEventListener("change", syncMode);
      } else if (footerWideMedia && typeof footerWideMedia.addListener === "function") {
        footerWideMedia.addListener(syncMode);
      } else {
        window.addEventListener("resize", syncMode, { passive: true });
      }
    }
    waitForCatalogAndRefresh(0);
  }

  function shouldSkipReviews() {
    var p = String((window.location && window.location.pathname) || "/")
      .replace(/\/index\.html$/i, "/")
      .replace(/\.html$/i, "");
    if (p.length > 1 && p.charAt(p.length - 1) === "/") p = p.slice(0, -1);
    p = p || "/";
    return /^\/(checkout|signin|signup|thank-you|success|privacy|terms|refund)(\/|$)/i.test(p);
  }

  // Floating "Customer Support" chat bubble (support-chat.js) — loaded after the page has
  // loaded, never on checkout / account / thank-you pages.
  function shouldSkipChat() {
    var p = String((window.location && window.location.pathname) || "/")
      .replace(/\/index\.html$/i, "/")
      .replace(/\.html$/i, "");
    return /^\/(checkout|signin|signup|thank-you|success|admin|api-setup|product-manager|product-links|stock-analytics)/i.test(p);
  }

  function loadSupportChat() {
    if (window.__maSupportChat || shouldSkipChat()) return;
    var s = document.createElement("script");
    s.src = footerAssetAbs("support-chat.js?v=a481a34f33e1d939");
    s.async = true;
    (document.head || document.documentElement).appendChild(s);
  }

  window.maLoadSupportChat = loadSupportChat; // the community feed needs its product popup at the first tap

  // "💬 চ্যাটে অর্ডার" buttons on product cards and product pages ([data-ma-chat-product]): open the live chat
  // with that product's card (support-chat.js maOpenSupportChatAbout). The chat script loads late, so load it
  // now if needed; if it cannot load (or chat is off on this page), fall back to WhatsApp with the same text.
  function bindProductChatButtons() {
    if (window.__maProductChatBound) return;
    window.__maProductChatBound = true;
    document.addEventListener("click", function (ev) {
      var b = ev.target && ev.target.closest && ev.target.closest("[data-ma-chat-product]");
      if (!b) return;
      ev.preventDefault();
      ev.stopPropagation();
      var info = { name: b.getAttribute("data-chat-name"), price: b.getAttribute("data-chat-price"),
        img: b.getAttribute("data-chat-img"), url: b.getAttribute("data-chat-url"), stock: b.getAttribute("data-chat-stock"),
        cat: b.getAttribute("data-chat-cat") };
      var wa = function () {
        var link = info.url || ""; try { link = new URL(link, location.href).href; } catch (e) {}
        var waBase = (window.SITE_FOOTER_CONFIG && window.SITE_FOOTER_CONFIG.contact && window.SITE_FOOTER_CONFIG.contact.whatsapp) || "https://wa.me/8801551642683";
        window.location.href = String(waBase).split("?")[0] + "?text=" + encodeURIComponent("এই পণ্যটি অর্ডার করতে চাই: " + (info.name || "") + "\n" + link);
      };
      if (typeof window.maOpenSupportChatAbout === "function") { window.maOpenSupportChatAbout(info); return; }
      if (shouldSkipChat()) { wa(); return; }
      loadSupportChat();
      var tries = 0;
      (function go() {
        if (typeof window.maOpenSupportChatAbout === "function") { window.maOpenSupportChatAbout(info); return; }
        if (++tries < 40) setTimeout(go, 100); else wa();
      })();
    }, true);
  }
  bindProductChatButtons();

  function scheduleSupportChat() {
    function go() {
      // Shared helper from site-header.js: start the chat widget only when the visitor is not mid-swipe.
      window.setTimeout(function () {
        if (typeof window.maRunWhenStill === "function") window.maRunWhenStill(loadSupportChat);
        else if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(loadSupportChat, { timeout: 4000 });
        else loadSupportChat();
      }, 1500);
    }
    if (document.readyState === "complete") go();
    else window.addEventListener("load", go, { once: true });
  }

  function bootFooter() {
    scheduleSupportChat();
    if (shouldSkipReviews()) {
      mountFooter();
      return;
    }
    var s = document.createElement("script");
    s.src = footerAssetAbs("customer-reviews.js?v=edfad1a3db375284");
    s.onload = function () {
      if (window.MaCustomerReviews && typeof window.MaCustomerReviews.mount === "function") {
        window.MaCustomerReviews.mount();
      }
      mountFooter();
    };
    s.onerror = mountFooter;
    (document.head || document.documentElement).appendChild(s);
  }

  window.refreshFooterShopLinks = refreshFooterShopLinks;
  window.addEventListener("ma:catalog-ready", refreshFooterShopLinks);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootFooter);
  } else {
    bootFooter();
  }
})();

