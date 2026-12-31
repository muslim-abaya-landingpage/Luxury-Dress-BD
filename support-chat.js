/**
 * Muslim Abaya — floating "Customer Support" chat bubble.
 *
 * No backend, no third-party script: the visitor types a message (or taps a quick question)
 * and it opens a WhatsApp chat with that text pre-filled. Messenger and Call shortcuts are
 * included. The WhatsApp link is a normal <a href="https://wa.me/..."> so the site's existing
 * lead tracking (generate_lead on wa.me clicks) keeps working.
 *
 * Contact details come from the same config the footer uses (site-footer-config.js /
 * site-seo-config.js). Override anything with window.SITE_CHAT before this script loads:
 *   window.SITE_CHAT = { whatsapp: "https://wa.me/8801XXXXXXXXX", messenger: "https://m.me/yourpage",
 *                        phoneTel: "+8801XXXXXXXXX", replyTime: "Usually replies within 10 minutes", disabled: false };
 * `replyTime` is empty by default on purpose: only set it if it is true.
 */
(function (global) {
  "use strict";
  if (global.__maSupportChat) return;
  global.__maSupportChat = true;

  var doc = global.document;
  var userCfg = global.SITE_CHAT || {};
  if (userCfg.disabled) return;

  var footerCfg = (global.SITE_FOOTER_CONFIG && global.SITE_FOOTER_CONFIG.contact) || {};
  var seo = global.SITE_SEO || {};
  var social = (global.SITE_FOOTER_CONFIG && global.SITE_FOOTER_CONFIG.social) || seo.social || {};

  function pick() {
    for (var i = 0; i < arguments.length; i++) if (arguments[i]) return arguments[i];
    return "";
  }

  var waBase = String(pick(userCfg.whatsapp, footerCfg.whatsapp, "https://wa.me/8801551642683")).split("?")[0];
  var phoneTel = pick(userCfg.phoneTel, footerCfg.phoneTel, seo.phone, "+8801551642683");
  var brand = pick(userCfg.brand, seo.brand, "Muslim Abaya");
  var replyTime = userCfg.replyTime || "";
  var logo = pick(userCfg.logo, "/assets/brand/muslim-abaya-logo-icon.svg");

  // Messenger: https://m.me/<page username> derived from the Facebook page URL
  var messenger = userCfg.messenger || "";
  if (!messenger && social.facebook) {
    var m = /facebook\.com\/(?:pg\/)?([^/?#]+)/i.exec(String(social.facebook));
    if (m && !/^(profile\.php|pages|people)$/i.test(m[1])) messenger = "https://m.me/" + m[1];
  }
  var backendCfg = (global.SITE_FOOTER_CONFIG && global.SITE_FOOTER_CONFIG.supportChat) || {};
  var supabaseUrl = pick(userCfg.supabaseUrl, backendCfg.supabaseUrl);
  var supabaseKey = pick(userCfg.supabaseKey, backendCfg.supabaseKey);
  var liveEnabled = Boolean(supabaseUrl && supabaseKey);
  var supabaseClient = null;
  var supabaseLoadPromise = null;
  var currentUser = null;
  var conversationId = "";
  var conversationChannel = null;
  var conversationPromise = null;
  var seenMessageIds = Object.create(null);
  var isSendingMessage = false;
  var hasAttachmentColumn = true;
  var typingChannel = null;
  var lastTypingSent = 0;
  var typingTimer = null;

  var QUICK = userCfg.quickQuestions || [
    { key: "order_status", icon: "📦", label: "আমার অর্ডার কোথায়?", text: "আসসালামু আলাইকুম! আমার অর্ডারের খবর জানতে চাই। অর্ডার আইডি: " },
    { key: "size_help", icon: "📏", label: "সাইজ বুঝতে সাহায্য", text: "আসসালামু আলাইকুম! আমার জন্য কোন সাইজ ঠিক হবে, একটু সাহায্য করবেন? আমার উচ্চতা: " },
    { key: "delivery_cod", icon: "🚚", label: "ডেলিভারি ও ক্যাশ অন ডেলিভারি", text: "আসসালামু আলাইকুম! ডেলিভারি কতদিনে হয় আর ক্যাশ অন ডেলিভারি আছে কি?" },
    { key: "product_question", icon: "👗", label: "পণ্য নিয়ে প্রশ্ন", text: "আসসালামু আলাইকুম! এই পণ্যটি সম্পর্কে জানতে চাই।" },
    { key: "return_exchange", icon: "🔄", label: "রিটার্ন / এক্সচেঞ্জ", text: "আসসালামু আলাইকুম! রিটার্ন বা এক্সচেঞ্জ নিয়ে সাহায্য দরকার।" }
  ];

  var CSS =
    ".ma-chat-fab{position:fixed;right:16px;bottom:calc(80px + env(safe-area-inset-bottom,0px));z-index:100000;display:flex;align-items:center;gap:10px;border:0;cursor:pointer;background:#111;color:#fff;border-radius:999px;padding:0;height:54px;min-width:54px;justify-content:center;box-shadow:0 8px 24px rgba(0,0,0,.28);font:600 14px/1 'Hind Siliguri',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;transition:transform .15s ease,box-shadow .15s ease}" +
    ".ma-chat-fab:hover{transform:translateY(-2px);box-shadow:0 12px 28px rgba(0,0,0,.32)}" +
    ".ma-chat-fab:focus-visible{outline:3px solid #c9a24d;outline-offset:3px}.ma-chat-fab svg{color:#d9b866}" +
    ".ma-chat-fab svg{width:24px;height:24px;flex:none}" +
    ".ma-chat-fab .ma-chat-fab-label{display:none}" +
    "@media (max-width:768px){body.has-mbn-chat .ma-chat-fab:not([aria-expanded=true]){display:none}}" +
    ".ma-chat-dot{position:absolute;top:6px;right:6px;width:11px;height:11px;border-radius:50%;background:#25d366;border:2px solid #111}" +
    ".ma-chat-panel{position:fixed;right:16px;bottom:calc(144px + env(safe-area-inset-bottom,0px));z-index:100001;width:min(390px,calc(100vw - 28px));max-height:min(620px,calc(100vh - 130px));display:flex;flex-direction:column;background:#fff;color:#111;border-radius:16px;box-shadow:0 18px 50px rgba(0,0,0,.28);overflow:hidden;font:14px/1.5 'Hind Siliguri',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;visibility:hidden;opacity:0;pointer-events:none;transform:translate3d(110%,0,0);transition:transform .32s cubic-bezier(.22,1,.36,1),opacity .22s ease,visibility 0s linear .32s}" +
    ".ma-chat-panel.is-open{z-index:10050;visibility:visible;opacity:1;pointer-events:auto;transform:translate3d(0,0,0);transition-delay:0s}" +
    ".ma-chat-head{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid #2a2a2a;background:#111;color:#fff}.ma-chat-head .ma-chat-title span{color:#d9cfb8}.ma-chat-head .ma-chat-icon-btn{background:rgba(255,255,255,.12);color:#fff}.ma-chat-head .ma-chat-icon-btn:hover{background:rgba(255,255,255,.22)}.ma-chat-head .ma-chat-avatar{background:#fff;border-color:#c9a24d}" +
    ".ma-chat-avatar{width:40px;height:40px;border-radius:50%;object-fit:contain;background:#f3f3f3;border:1px solid #eee;flex:none}" +
    ".ma-chat-title{flex:1;min-width:0}" +
    ".ma-chat-title strong{display:block;font-size:15px;letter-spacing:.02em}" +
    ".ma-chat-title span{display:flex;align-items:center;gap:6px;font-size:12px;color:#5b5b5b}" +
    ".ma-chat-status-dot{width:8px;height:8px;border-radius:50%;background:#b69655;display:inline-block;flex:none}" +
    ".ma-chat-expand{font-size:18px;line-height:1}" +
    ".ma-chat-icon-btn{width:36px;height:36px;border:0;border-radius:10px;background:#f4f4f4;color:#111;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;text-decoration:none}" +
    ".ma-chat-icon-btn:hover{background:#e9e9e9}" +
    ".ma-chat-icon-btn svg{width:18px;height:18px}" +
    ".ma-chat-body{padding:18px 16px;overflow:auto;background:linear-gradient(180deg,#fff 0%,#fbfaf7 100%);flex:1}" +
    ".ma-chat-welcome{display:flex;align-items:flex-end;gap:8px;margin:0 0 16px}" +
    ".ma-chat-welcome img{width:32px;height:32px;flex:none;object-fit:contain;border-radius:50%;background:#fff;border:1px solid #e3d6b5}.ma-chat-greet{max-width:86%;padding:11px 13px;background:#fff;border:1px solid #ece4d2;border-radius:16px 16px 16px 4px;box-shadow:0 2px 8px rgba(60,45,10,.05)}.ma-chat-greet small{display:block;font-size:11px;color:#9a7b3c;font-weight:600;margin-bottom:2px}.ma-chat-greet strong{display:block;font-size:16px;color:#171717}.ma-chat-greet p{margin:4px 0 0;font-size:13.5px;color:#444}" +
    ".ma-chat-section-title{margin:0 0 9px;font-size:13px;font-weight:700;color:#555}" +
    ".ma-chat-chips{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 6px}" +
    ".ma-chat-chip{border:1px solid #e3d6b5;background:#fffdf8;border-radius:999px;padding:9px 13px;font:inherit;font-size:13px;cursor:pointer;color:#222;box-shadow:0 1px 2px rgba(0,0,0,.025);transition:border-color .15s ease,background .15s ease,transform .15s ease}" +
    ".ma-chat-chip:hover{border-color:#b69655;background:#fffdf8;transform:translateY(-1px)}" +
    ".ma-chat-chip:focus-visible{outline:2px solid #b69655;outline-offset:2px}" +
    ".ma-chat-transcript{display:none;flex-direction:column;gap:9px;padding:4px 0 10px}" +
    ".ma-chat-body.has-messages .ma-chat-transcript{display:flex}" +
    ".ma-chat-body.has-messages .ma-chat-welcome,.ma-chat-body.has-messages .ma-chat-section-title,.ma-chat-body.has-messages .ma-chat-chips{display:none}" +
    ".ma-chat-message{max-width:88%;padding:10px 12px;border-radius:14px;background:#fff;border:1px solid #e9e7e2;box-shadow:0 1px 2px rgba(0,0,0,.03);overflow-wrap:anywhere}" +
    ".ma-chat-message.is-customer{align-self:flex-end;background:#171717;color:#fff;border-color:#171717;border-radius:14px 14px 4px 14px}" +
    ".ma-chat-message.is-agent{align-self:flex-start;border-radius:14px 14px 14px 4px}" +
    ".ma-chat-product-msg{align-self:flex-end;display:flex;flex-direction:column;align-items:flex-end;gap:4px;width:88%;max-width:310px;min-width:0}" +
    /* Compact card for every screen: small photo on the left, name, price and button on the right. */
    ".ma-chat-product-card{display:grid;grid-template-columns:76px minmax(0,1fr);grid-template-rows:1fr auto;column-gap:10px;row-gap:6px;width:100%;box-sizing:border-box;padding:8px;border:1px solid #e8e3d9;border-radius:14px;background:#fff;color:#111;text-decoration:none;box-shadow:0 1px 3px rgba(0,0,0,.05)}" +
    ".ma-chat-product-card.no-photo{grid-template-columns:minmax(0,1fr)}" +
    ".ma-chat-product-photo{grid-row:1/3;width:76px;align-self:start;border-radius:10px;overflow:hidden;background:#f1eee8}" +
    ".ma-chat-product-photo img{display:block;width:76px;height:95px;object-fit:cover;object-position:center top}" +
    ".ma-chat-product-meta{display:flex;flex-direction:column;gap:2px;min-width:0;font-size:14px}" +
    ".ma-chat-product-badge{align-self:flex-start;max-width:100%;padding:2px 8px;border-radius:999px;background:#f3efe7;color:#5b4a2e;font:700 10px/1.4 system-ui;letter-spacing:.04em;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".ma-chat-product-meta b{font-weight:700;line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}" +
    ".ma-chat-product-meta span.ma-chat-product-price{color:#1f8a4c;font-weight:800;font-size:15px}" +
    ".ma-chat-product-btn{align-self:end;display:flex;align-items:center;justify-content:center;gap:4px;padding:8px 10px;border-radius:999px;background:#111;color:#fff;font:700 12px/1 system-ui;white-space:nowrap}" +
    ".ma-chat-product-card.no-photo .ma-chat-product-btn{grid-row:auto}" +
    // Product details popup opened from the chat's product card (reference store style): photos, price, stock,
    // colours, sizes and description over the page; the chat stays open behind it.
    ".ma-psheet{position:fixed;inset:0;z-index:1000300;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(20,20,20,.45);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);font:14px/1.5 'Hind Siliguri',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}" +
    ".ma-psheet-box{position:relative;display:flex;flex-direction:column;width:min(440px,100%);max-height:min(760px,calc(100vh - 32px));background:#fff;color:#111;border-radius:22px;box-shadow:0 24px 70px rgba(0,0,0,.3);overflow:hidden}" +
    ".ma-psheet-head{display:flex;align-items:center;gap:8px;padding:12px 16px;border-bottom:1px solid #f0f0f0;font-size:12px;color:#555}" +
    ".ma-psheet-badge{background:#111;color:#fff;border-radius:999px;padding:3px 10px;font:700 10px/1.4 system-ui;letter-spacing:.06em;text-transform:uppercase}" +
    ".ma-psheet-x{margin-left:auto;width:34px;height:34px;border-radius:50%;border:1px solid #e5e5e5;background:#fff;font-size:20px;line-height:1;cursor:pointer;color:#111}" +
    ".ma-psheet-body{overflow:auto;padding:14px 16px;display:flex;flex-direction:column;gap:10px;overscroll-behavior:contain}" +
    // Rows keep their full height and the body scrolls; without this the photo box was squeezed and the photo cut.
    ".ma-psheet-body>*{flex-shrink:0}" +
    ".ma-psheet-main{border:1px solid #eee;border-radius:16px;background:#f6f6f6;display:flex;align-items:center;justify-content:center;overflow:hidden;padding:0;min-height:260px}" +
    ".ma-psheet .ma-psheet-main img{display:block!important;width:100%!important;height:auto!important;max-width:100%!important;max-height:460px!important;object-fit:contain!important;margin:0 auto}" +
    ".ma-psheet-thumbs{display:flex;gap:8px;overflow-x:auto}" +
    ".ma-psheet-thumbs button{flex:0 0 auto;width:50px;height:50px;padding:0;border:2px solid transparent;border-radius:10px;overflow:hidden;background:#f3f3f3;cursor:pointer}" +
    ".ma-psheet-thumbs button.is-on{border-color:#111}" +
    ".ma-psheet-thumbs img{width:100%;height:100%;object-fit:cover;display:block}" +
    ".ma-psheet-name{margin:2px 0 0;font:800 17px/1.3 system-ui,'Hind Siliguri',sans-serif}" +
    ".ma-psheet-row{display:flex;align-items:center;justify-content:space-between;gap:8px}" +
    ".ma-psheet-price{font:800 22px/1.2 system-ui}" +
    ".ma-psheet-stock{border-radius:999px;padding:2px 9px;font:700 11px/1.4 system-ui;background:#eaf7ef;color:#1b7a4a;border:1px solid #cfe9da}" +
    ".ma-psheet-stock.is-out{background:#fdecec;color:#b91c1c;border-color:#f5c2c2}" +
    ".ma-psheet-label{margin:4px 0 0;font:700 13px/1.4 system-ui,'Hind Siliguri',sans-serif;border-top:1px solid #f0f0f0;padding-top:12px}" +
    ".ma-psheet-desc-title{font-size:12px;letter-spacing:.04em;color:#111}" +
    ".ma-psheet-chips{display:flex;flex-wrap:wrap;gap:8px}" +
    ".ma-psheet-chips button{min-height:38px;padding:6px 14px;border-radius:999px;border:1px solid #ddd;background:#fff;color:#111;font:700 13px/1 system-ui,'Hind Siliguri',sans-serif;cursor:pointer}" +
    ".ma-psheet-chips button.is-on{background:#111;color:#fff;border-color:#111}" +
    ".ma-psheet-desc{margin:0;padding:12px 14px;border:1px solid #e6e6e6;border-radius:12px;background:#fff;color:#222;font-size:13.5px;line-height:1.7;white-space:pre-line}" +
    ".ma-psheet-foot{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:10px 16px calc(10px + env(safe-area-inset-bottom,0px));border-top:1px solid #f0f0f0}" +
    ".ma-psheet-foot .ma-psheet-bag{grid-column:1 / -1;min-height:44px;background:#111;color:#fff;border:0;font-size:14px;letter-spacing:.04em}" +
    ".ma-psheet-foot .ma-psheet-bag[disabled]{background:#9a9a9a;cursor:not-allowed}" +
    // Compact, reference-style option rows. The category page's own CSS turns these rows into a two-column grid of
    // wide buttons on phones, so these rules are scoped to the popup and win over it.
    ".ma-psheet .ma-psheet-opts .pqv-field{display:block!important;border-top:1px solid #f0f0f0;padding:12px 0 0!important;margin:12px 0 0!important}" +
    ".ma-psheet .ma-psheet-opts .pqv-field-label{display:flex!important;align-items:baseline;justify-content:flex-start;gap:4px;margin:0 0 8px!important;font:700 11px/1.4 system-ui,'Hind Siliguri',sans-serif!important;letter-spacing:.06em!important;text-transform:uppercase;color:#111!important}" +
    ".ma-psheet .ma-psheet-opts .pqv-field-label b,.ma-psheet .ma-psheet-opts .ma-psheet-pick{font-weight:800;color:#111;text-transform:none;letter-spacing:0}" +
    ".ma-psheet .ma-psheet-opts .ma-psheet-hint{margin-left:auto;font:500 10px/1.4 system-ui!important;letter-spacing:0;text-transform:none;color:#8a8a8a}" +
    ".ma-psheet .ma-psheet-opts .pqv-opt-group{display:flex!important;flex-wrap:wrap!important;gap:6px!important;grid-template-columns:none!important}" +
    ".ma-psheet .ma-psheet-opts .pqv-opt-btn{display:inline-flex!important;align-items:center;justify-content:center;width:auto!important;min-width:0!important;flex:0 0 auto!important;height:auto!important;min-height:32px!important;padding:6px 13px!important;border-radius:999px!important;border:1px solid #e2e2e2!important;background:#fff!important;color:#111!important;font:700 12px/1.2 system-ui,'Hind Siliguri',sans-serif!important;box-shadow:none!important;cursor:pointer}" +
    ".ma-psheet .ma-psheet-opts .pqv-opt-btn.is-active{background:#111!important;color:#fff!important;border-color:#111!important}" +
    ".ma-psheet .ma-psheet-opts .pqv-opt-btn.pqv-swatch{padding-left:13px!important}" +
    ".ma-psheet .ma-psheet-opts .pqv-field-unit,.ma-psheet .ma-psheet-opts .pqv-size-guide,.ma-psheet .ma-psheet-opts .pqv-size-help{display:none!important}" +
    ".ma-psheet-msg{margin:0;color:#b91c1c;font-size:13px;font-weight:600}" +
    ".ma-psheet-main{position:relative}" +
    ".ma-psheet-count{position:absolute;top:10px;left:10px;background:rgba(17,17,17,.75);color:#fff;border-radius:999px;padding:2px 9px;font:700 11px/1.6 system-ui}" +
    ".ma-psheet-nav{position:absolute;top:50%;transform:translateY(-50%);width:36px;height:36px;border-radius:50%;border:0;background:rgba(255,255,255,.92);box-shadow:0 2px 8px rgba(0,0,0,.15);font-size:20px;line-height:1;cursor:pointer;color:#111}" +
    ".ma-psheet-nav.prev{left:10px}.ma-psheet-nav.next{right:10px}" +
    ".ma-psheet-trust{margin:0;padding:10px 12px;border:1px solid #eee;border-radius:12px;color:#555;font-size:12px}" +
    ".ma-chat-quick{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 4px 34px}" +
    ".ma-chat-quick button{border:1px solid #ddd;background:#fff;color:#111;border-radius:999px;padding:6px 11px;font:600 12px/1.2 'Hind Siliguri',system-ui,sans-serif;cursor:pointer}" +
    ".ma-psheet-foot a,.ma-psheet-foot button{display:flex;align-items:center;justify-content:center;gap:6px;min-height:40px;border-radius:10px;font:700 13px/1.2 system-ui,'Hind Siliguri',sans-serif;text-decoration:none;cursor:pointer}" +
    ".ma-psheet-send{background:#fff;color:#111;border:1px solid #ddd}" +
    ".ma-psheet-full{background:#fff;color:#111;border:1px solid #ddd}" +
    "@media(max-width:560px){.ma-psheet{align-items:flex-end;padding:0}.ma-psheet-box{width:100%;max-height:92vh;border-radius:22px 22px 0 0}.ma-psheet .ma-psheet-main img{max-height:52vh!important}}" +
    // "Shop the look" (community feed): the same popup as a bar on the right on a computer, from below on a phone.
    ".ma-psheet-total{grid-column:1 / -1;display:flex;justify-content:space-between;gap:10px;margin:0;font-size:13px;color:#555}.ma-psheet-total b{color:#111;white-space:nowrap}" +
    "@media(min-width:561px){.ma-psheet.is-side{align-items:stretch;justify-content:flex-end;padding:0;background:rgba(20,20,20,.18);-webkit-backdrop-filter:none;backdrop-filter:none}.ma-psheet.is-side .ma-psheet-box{width:448px;max-height:none;height:100%;border-radius:0}.ma-psheet.is-side .ma-psheet-box .ma-psheet-main img{max-height:240px!important}}@media(max-width:560px){.ma-psheet.is-side .ma-psheet-box .ma-psheet-main img{max-height:30vh!important}}.ma-psheet.is-side .ma-psheet-main{min-height:180px}" +
    ".ma-chat-product-time{font-size:11px;color:#8a8a8a;padding-right:4px}" +
    ".ma-chat-auto-row{align-self:flex-start;display:flex;align-items:flex-end;gap:8px;max-width:92%}.ma-chat-auto-row .ma-chat-message{max-width:100%}" +
    ".ma-chat-auto-avatar{flex:0 0 32px;width:32px;height:32px;border-radius:50%;border:1px solid #e8e3d9;background:#fff center/70% no-repeat}" +
    ".ma-chat-auto .ma-chat-message-footer{font-size:11px;opacity:.65}" +
    ".ma-chat-message-body{white-space:pre-wrap}" +
    ".ma-chat-delete-image{display:inline-flex;align-items:center;margin-top:6px;padding:4px 8px;border:1px solid rgba(255,255,255,.35);border-radius:8px;background:transparent;color:inherit;font:600 11px system-ui;cursor:pointer;opacity:.88}.ma-chat-delete-image:hover{opacity:1;background:rgba(255,255,255,.1)}.ma-chat-delete-image:disabled{opacity:.5;cursor:wait}" +
    ".ma-chat-message time{display:block;margin-top:5px;font-size:10px;opacity:.68}" +
    ".ma-chat-foot{padding:10px 12px 12px;border-top:1px solid #eee;background:#fff}" +
    ".ma-chat-row{display:flex;gap:8px;align-items:flex-end}" +
    ".ma-chat-input{flex:1;min-width:0;resize:none;border:1px solid #d9d9d9;border-radius:12px;padding:10px 12px;font:inherit;font-size:14px;max-height:96px;min-height:42px}" +
    ".ma-chat-input:focus{outline:2px solid #c9a24d;outline-offset:0;border-color:#c9a24d}" +
    ".ma-chat-send{flex:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:42px;padding:0 14px;border-radius:12px;background:#111;color:#fff;font-weight:700;font-size:13px;text-decoration:none;border:0;cursor:pointer}" +
    ".ma-chat-send:hover{background:#000}.ma-chat-send svg{color:#d9b866}" +
    ".ma-chat-send svg{width:18px;height:18px}" +
    ".ma-chat-alt{display:flex;gap:8px;margin-top:10px}" +
    ".ma-chat-alt a{flex:1;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:38px;border-radius:10px;border:1px solid #e1e1e1;background:#fff;color:#111;font-size:13px;font-weight:600;text-decoration:none}" +
    ".ma-chat-alt a:hover{border-color:#111}.ma-chat-alt a.ma-chat-alt-wa{color:#0a7d3b;border-color:#bfe3cb}" +
    ".ma-chat-alt svg{width:18px;height:18px;flex:none}" +
    ".ma-chat-note{margin:8px 2px 0;font-size:11.5px;color:#666;text-align:center}" +
    "body:has(#stickyOrderBar) .ma-chat-fab{bottom:calc(144px + env(safe-area-inset-bottom,0px))}" +
    "body:has(#stickyOrderBar) .ma-chat-panel{bottom:calc(208px + env(safe-area-inset-bottom,0px))}" +
    ".ma-chat-panel.is-expanded{width:min(460px,calc(100vw - 28px));max-height:min(760px,calc(100vh - 100px))}" +
    ".ma-chat-order-form{display:grid;gap:8px;margin:10px 0 12px;padding:12px;border:1px solid #eee8db;border-radius:14px;background:#fff}" +
    ".ma-chat-order-form[hidden],.ma-chat-turnstile[hidden]{display:none!important}" +
    ".ma-chat-order-form input{box-sizing:border-box;width:100%;min-height:42px;border:1px solid #dedbd4;border-radius:10px;padding:9px 11px;font:inherit;font-size:14px}" +
    ".ma-chat-order-form input:focus{outline:2px solid #b69655;outline-offset:1px}" +
    ".ma-chat-order-form button{min-height:42px;border:0;border-radius:10px;padding:0 14px;background:#0a7d3b;color:#fff;font:600 14px system-ui;cursor:pointer}" +
    ".ma-chat-order-form button:disabled{opacity:.6;cursor:wait}" +
    ".ma-chat-order-result{margin:0;color:#4d4638;font-size:12px;line-height:1.55;overflow-wrap:anywhere}" +
    ".ma-order-card{display:grid;gap:10px;padding:13px;border:1px solid #e8e2d4;border-radius:14px;background:linear-gradient(145deg,#fffdf8,#fff);box-shadow:0 5px 16px rgba(31,25,13,.06)}" +
    ".ma-order-card-head{display:flex;align-items:center;gap:9px;min-width:0}" +
    ".ma-order-card-mark{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;flex:none;border-radius:50%;background:#edf7ef;color:#16733d;font-size:17px;font-weight:800}" +
    ".ma-order-card-title{flex:1;min-width:0;color:#25231e;font-size:13px;font-weight:750}" +
    ".ma-order-card-status{max-width:55%;padding:5px 9px;border:1px solid #dcebdc;border-radius:999px;background:#f1f8f1;color:#23633c;font-size:11px;font-weight:700;text-align:center;overflow-wrap:anywhere}" +
    ".ma-order-card-grid{display:grid;grid-template-columns:1fr 1fr;gap:7px}" +
    ".ma-order-card-item{min-width:0;padding:8px 9px;border-radius:10px;background:#f7f6f2}" +
    ".ma-order-card-item small{display:block;margin-bottom:3px;color:#777;font-size:10px}" +
    ".ma-order-card-item strong{display:block;color:#2d2a24;font-size:12px;font-weight:650;overflow-wrap:anywhere}" +
    ".ma-order-card-note{margin:0;color:#777;font-size:10px}" +
    ".ma-order-error{padding:10px 11px;border:1px solid #f0dfc7;border-radius:11px;background:#fffaf1;color:#704c18;font-size:12px;line-height:1.5}" +
    ".ma-chat-turnstile{display:flex;justify-content:center;max-width:100%;overflow:hidden;margin:8px 0}" +
    "@media (min-width:769px){.ma-chat-fab{right:22px;bottom:22px;padding:0 20px 0 16px}.ma-chat-fab .ma-chat-fab-label{display:inline}.ma-chat-panel{right:22px;bottom:90px}body:has(#stickyOrderBar) .ma-chat-fab{bottom:22px}body:has(#stickyOrderBar) .ma-chat-panel{bottom:90px}}" +
    "@media (max-width:560px){.ma-chat-fab{right:12px;bottom:calc(16px + env(safe-area-inset-bottom,0px));min-height:50px;min-width:50px}.ma-chat-panel{inset:0 0 0 auto;width:min(420px,92vw);height:100dvh;max-height:100dvh;border-radius:18px 0 0 18px}.ma-chat-head{padding:10px 12px}.ma-chat-body{padding:14px 12px;min-height:0}.ma-chat-welcome{padding:14px 10px 16px}.ma-chat-chip{min-height:40px;padding:8px 10px}.ma-chat-foot{padding:9px 10px calc(10px + env(safe-area-inset-bottom,0px))}.ma-chat-send{padding:0 11px}.ma-chat-panel.is-expanded{inset:0;width:100vw;max-height:none;height:100dvh;border-radius:0}.ma-chat-panel.is-expanded .ma-chat-body{max-height:none}.ma-chat-fab:has(+ .ma-chat-panel.is-expanded){display:none}body:has(#stickyOrderBar) .ma-chat-fab{bottom:calc(184px + env(safe-area-inset-bottom,0px))}body:has(#mobile-bottom-nav):not(:has(#stickyOrderBar)) .ma-chat-fab{bottom:calc(76px + env(safe-area-inset-bottom,0px))}}@media(prefers-reduced-motion:reduce){.ma-chat-panel{transition:none}}" +
    ".ma-chat-contact{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:0 0 10px;padding:10px;border:1px solid #eee8db;border-radius:12px;background:#fffdf8}" +
    ".ma-chat-contact[hidden]{display:none!important}.ma-chat-contact p{grid-column:1/-1;margin:0;font-size:12px;color:#5d5546}" +
    ".ma-chat-contact input{min-width:0;min-height:38px;border:1px solid #dedbd4;border-radius:9px;padding:7px 9px;font:inherit;font-size:13px}" +
    ".ma-chat-contact .ma-contact-actions{grid-column:1/-1;display:flex;gap:6px;justify-content:flex-end}" +
    ".ma-chat-contact button{min-height:34px;border:1px solid #dedbd4;border-radius:9px;padding:0 12px;background:#fff;font:600 12px system-ui;cursor:pointer}.ma-chat-contact button[type=submit]{background:#0a7d3b;border-color:#0a7d3b;color:#fff}" +
    ".ma-chat-attach{flex:none;display:inline-flex;align-items:center;justify-content:center;width:42px;height:42px;border:1px solid #d9d9d9;border-radius:12px;background:#fff;cursor:pointer;font-size:17px}.ma-chat-attach[hidden]{display:none}.ma-chat-record{flex:none;width:42px;height:42px;border:1px solid #d9d9d9;border-radius:12px;background:#fff;cursor:pointer;font-size:17px}.ma-chat-record[hidden]{display:none}.ma-chat-record.is-recording{color:#b42318;border-color:#b42318;background:#fff5f4}" +
    ".ma-chat-image-draft{display:flex;align-items:center;gap:10px;margin:0 10px 8px;padding:8px;border:1px solid #e8e2d6;border-radius:12px;background:#fffdf8}.ma-chat-image-draft[hidden]{display:none!important}.ma-chat-image-draft img{width:48px;height:48px;object-fit:cover;border-radius:8px;background:#eee}.ma-chat-image-draft audio{width:180px;height:34px}.ma-chat-image-draft-copy{min-width:0;flex:1}.ma-chat-image-draft-copy strong{display:block;font-size:12px}.ma-chat-image-draft-copy small{display:block;color:#777;font-size:10.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ma-chat-image-remove{flex:none;width:34px;height:34px;border:1px solid #e4d8d5;border-radius:9px;background:#fff;color:#9c332c;font-size:18px;line-height:1}.ma-chat-image-remove:focus-visible{outline:2px solid #b59657;outline-offset:2}" +
    ".ma-chat-message img{display:block;max-width:100%;max-height:240px;border-radius:9px;margin-top:6px;background:#eee}.ma-chat-message audio{display:block;max-width:100%;width:260px;margin-top:7px}.ma-chat-file-link{display:inline-block;margin-top:7px;color:inherit;text-decoration:underline;overflow-wrap:anywhere}" +
    ".ma-chat-typing{min-height:16px;font-size:11px;color:#8a8170;font-style:italic;padding:2px 2px 0}" +
    /* Compact layout: shorter panel on desktop and mobile */
    ".ma-chat-panel{width:min(410px,calc(100vw - 28px));max-height:min(600px,calc(100vh - 120px))}" +
    ".ma-chat-head{padding:9px 12px;gap:9px}.ma-chat-avatar{width:34px;height:34px}.ma-chat-icon-btn{width:32px;height:32px;border-radius:9px}.ma-chat-icon-btn svg{width:16px;height:16px}" +
    ".ma-chat-title strong{font-size:14px}.ma-chat-title span{font-size:11.5px}" +
    ".ma-chat-body{padding:12px 12px 8px}" +
    ".ma-chat-welcome{margin:0 0 12px}.ma-chat-welcome img{width:28px;height:28px}.ma-chat-greet{padding:9px 12px}.ma-chat-greet strong{font-size:15px}.ma-chat-greet p{font-size:13px;margin-top:2px}" +
    ".ma-chat-section-title{margin:0 0 7px;font-size:12.5px}" +
    ".ma-chat-chips{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:0 0 10px;padding:0}" +
    ".ma-chat-chip{display:flex;align-items:center;justify-content:flex-start;text-align:left;white-space:normal;min-width:0;min-height:46px;padding:8px 11px;border-radius:13px;font-size:13px;line-height:1.35}.ma-chat-chip:last-child{grid-column:1/-1}" +
    ".ma-chat-foot{padding:8px 10px 9px}" +
    ".ma-chat-input{min-height:40px;padding:9px 11px}.ma-chat-send,.ma-chat-attach{height:40px}.ma-chat-attach{width:40px}" +
    ".ma-chat-alt{margin-top:7px;gap:6px}.ma-chat-alt a{height:32px;font-size:12.5px;border-radius:9px}.ma-chat-alt svg{width:16px;height:16px}" +
    ".ma-chat-note{margin-top:5px;font-size:10.5px}" +
    ".ma-chat-panel.is-expanded{max-height:min(720px,calc(100vh - 100px))}" +
    "@media (max-width:560px){.ma-chat-panel{max-height:min(72dvh,560px)}.ma-chat-chip{min-height:44px}.ma-chat-head{padding:10px 11px}.ma-chat-body{padding:12px 11px 8px}.ma-chat-foot{padding:9px 9px calc(9px + env(safe-area-inset-bottom,0px))}.ma-chat-panel.is-expanded{max-height:none}}" +
    ".ma-chat-chip:last-child{grid-column:1/-1}" +
    ".ma-chat-contact-prompt{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;min-height:42px;margin:0 0 10px;padding:9px 12px;border:1px dashed #d5c293;border-radius:12px;background:#fffdf7;color:#50442d;font-family:inherit;font-size:13px;font-weight:600;text-align:left;cursor:pointer}" +
    ".ma-chat-contact-prompt:hover{border-color:#b69655;background:#fff9e9}.ma-chat-contact-prompt:focus-visible{outline:2px solid #b69655;outline-offset:2px}.ma-chat-contact-prompt[hidden]{display:none!important}" +
    ".ma-chat-contact{grid-template-columns:1fr;gap:7px;padding:12px;background:#fffdf7}.ma-chat-contact label{display:block;margin:0 0 -4px;color:#5d5546;font-size:12px;font-weight:650}.ma-chat-contact input{box-sizing:border-box;width:100%;min-height:42px;padding:9px 11px;font-size:14px}.ma-chat-contact .ma-contact-actions{justify-content:space-between}.ma-chat-contact button{min-height:40px;padding:0 14px;font-size:13px}" +
    ".ma-chat-contact button[type=submit]{background:#117a3f;border-color:#117a3f}" +
    ".ma-chat-clear-local{display:inline-flex;align-items:center;justify-content:center;gap:6px;margin:0 0 7px auto;padding:6px 10px;border:1px solid #e6dfd2;border-radius:999px;background:#fff;color:#765d30;font:600 11px system-ui;cursor:pointer}.ma-chat-clear-local:hover{border-color:#b69655;background:#fffaf0}.ma-chat-clear-local:focus-visible{outline:2px solid #b69655;outline-offset:2px}.ma-chat-clear-local[hidden]{display:none!important}" +
    ".ma-chat-message-footer{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:5px}.ma-chat-message time{display:block;margin:0;font-size:10px;opacity:.68}.ma-chat-receipt{margin-left:auto;font-size:10px;color:#777;white-space:nowrap}.ma-chat-receipt.is-seen{color:#147b48;font-weight:700}.ma-chat-message-remove{border:0;border-radius:6px;padding:2px 5px;background:transparent;color:inherit;font:600 10px system-ui;cursor:pointer;text-decoration:underline;text-decoration-style:dotted;opacity:.76}.ma-chat-message-remove:hover,.ma-chat-message-remove:focus-visible{opacity:1;background:rgba(0,0,0,.07);outline:2px solid #b69655;outline-offset:1px}.ma-chat-message.is-customer .ma-chat-message-remove:hover{background:rgba(255,255,255,.13)}" +
    ".ma-chat-local-dialog{box-sizing:border-box;width:min(340px,calc(100vw - 36px));max-width:340px;margin:auto;padding:18px;border:1px solid #e6dcc8;border-radius:18px;background:#fffdf8;color:#211f1a;box-shadow:0 18px 50px rgba(0,0,0,.25);font:14px/1.55 'Hind Siliguri',system-ui,sans-serif}.ma-chat-local-dialog::backdrop{background:rgba(17,17,17,.42)}.ma-chat-local-dialog h3{margin:0;color:#201e19;font-size:16px;line-height:1.35}.ma-chat-local-dialog p{margin:8px 0 16px;color:#665d4d;font-size:13px}.ma-chat-local-dialog-actions{display:flex;justify-content:flex-end;gap:8px}.ma-chat-local-dialog button{min-height:38px;padding:0 12px;border:1px solid #ded8cb;border-radius:10px;background:#fff;color:#3d3931;font-family:inherit;font-size:13px;font-weight:600;cursor:pointer}.ma-chat-local-dialog button:focus-visible{outline:2px solid #b69655;outline-offset:2px}.ma-chat-local-dialog .ma-chat-local-dialog-confirm{border-color:#171717;background:#171717;color:#fff}" +
    "@media (prefers-reduced-motion:reduce){.ma-chat-fab,.ma-chat-chip{transition:none}}" +
    /* ---- Clean layout (white header, quiet start screen, round input) ---- */
    "#maChatPanel{border-radius:20px;border:1px solid #ececec;box-shadow:0 24px 60px rgba(20,20,20,.18);overflow:hidden;background:#fff}" +
    "#maChatPanel .ma-chat-head{background:#fff;color:#111;border-bottom:1px solid #f0f0f0;padding:14px 16px;gap:12px}" +
    "#maChatPanel .ma-chat-avatar{width:42px;height:42px;background:#fff;border:1px solid #e8e8e8;box-shadow:0 0 0 3px #fff}" +
    "#maChatPanel .ma-chat-head .ma-chat-title strong{display:flex;align-items:center;gap:6px;font-size:15px;letter-spacing:.12em;text-transform:uppercase;color:#111}" +
    "#maChatPanel .ma-chat-verified{font-size:13px;letter-spacing:0;color:#c9a24d}" +
    "#maChatPanel .ma-chat-head .ma-chat-title span{color:#1f8a4c;font-size:11.5px}#maChatPanel .ma-chat-head .ma-chat-title span.ma-chat-verified{color:#c9a24d}" +
    "#maChatPanel .ma-chat-status-dot{background:#22c55e;box-shadow:0 0 0 3px rgba(34,197,94,.15)}" +
    "#maChatPanel .ma-chat-head .ma-chat-icon-btn{background:transparent;color:#9a9a9a;width:34px;height:34px;border-radius:10px}" +
    "#maChatPanel .ma-chat-head .ma-chat-icon-btn:hover{background:#f4f4f4;color:#111}" +
    "#maChatPanel .ma-chat-head a.ma-chat-icon-btn{color:#16a34a;background:#f0fdf4;border:1px solid #bbf7d0}" +
    "#maChatPanel .ma-chat-body{background:#fff;display:flex;flex-direction:column;min-height:300px}" +
    "#maChatPanel .ma-chat-empty{margin:auto;padding:24px 12px;text-align:center;max-width:100%}" +
    "#maChatPanel .ma-chat-brand{display:block;margin:0 0 7px;color:#171717;font:800 16px/1.25 system-ui,-apple-system,'Segoe UI',sans-serif;letter-spacing:.12em;text-transform:uppercase}" +
    "#maChatPanel .ma-chat-empty strong{display:block;font-size:17px;color:#111}" +
    "#maChatPanel .ma-chat-empty p{margin:6px 0 14px;font-size:13.5px;color:#6b6b6b}" +
    "#maChatPanel .ma-chat-online{display:inline-flex;align-items:center;gap:7px;padding:6px 13px;border:1px solid #ececec;border-radius:999px;background:#fafafa;font-size:12px;color:#555}" +
    "#maChatPanel .ma-chat-online i{width:7px;height:7px;border-radius:50%;background:#22c55e}" +
    "#maChatPanel .ma-chat-body.has-messages .ma-chat-empty{display:none}" +
    "#maChatPanel.ma-chat-live .ma-chat-welcome,#maChatPanel.ma-chat-live .ma-chat-section-title,#maChatPanel.ma-chat-live .ma-chat-chips,#maChatPanel.ma-chat-live .ma-chat-contact-prompt,#maChatPanel .ma-chat-record{display:none!important}" +
    "#maChatPanel:not(.ma-chat-live) .ma-chat-empty,#maChatPanel.ma-chat-live:not(.ma-chat-fallback) .ma-chat-alt{display:none}" +
    "#maChatPanel .ma-chat-foot{border-top:1px solid #f0f0f0;padding:12px 14px}" +
    "#maChatPanel .ma-chat-row{display:flex;align-items:center;gap:10px}" +
    "#maChatPanel .ma-chat-attach{width:38px;height:38px;border:0;background:transparent;color:#6b6b6b;border-radius:10px}" +
    "#maChatPanel .ma-chat-attach:hover{background:#f4f4f4;color:#111}#maChatPanel .ma-chat-attach svg{width:22px;height:22px}" +
    "#maChatPanel .ma-chat-input{flex:1;min-height:44px;padding:11px 16px;border:1px solid #e3e3e3;border-radius:999px;background:#fff;font-size:14px;resize:none}" +
    "#maChatPanel .ma-chat-input:focus{border-color:#c9a24d;box-shadow:0 0 0 3px rgba(201,162,77,.15);outline:0}" +
    "#maChatPanel .ma-chat-send{width:42px;height:42px;padding:0;border-radius:50%;background:#f1f1f1;color:#a3a3a3;justify-content:center}" +
    "#maChatPanel .ma-chat-send svg{color:currentColor;width:18px;height:18px}" +
    "#maChatPanel .ma-chat-send:hover{background:#111;color:#d9b866}" +
    "#maChatPanel .ma-chat-foot:focus-within .ma-chat-send{background:#111;color:#d9b866}" +
    "#maChatPanel .ma-chat-note{margin:8px 2px 0;font-size:11.5px;color:#8a8a8a;text-align:center}" +
    "#maChatPanel .ma-chat-message.is-customer{background:#111;border-color:#111}" +
    "@media (max-width:560px){#maChatPanel{border-radius:18px}#maChatPanel .ma-chat-body{min-height:240px}}" +
    /* Phone: the open chat is a full-screen sheet sized to the part of the screen the keyboard leaves free,
       so the header, messages and the message box always fit (no half page peeking out below). */
    "@media (max-width:560px){body.ma-chat-mobile-open{overflow:hidden}" +
    "body.ma-chat-mobile-open #maChatPanel.is-open{inset:auto 0 auto 0;top:var(--ma-chat-top,0px);height:var(--ma-chat-h,100dvh);max-height:none;width:100%;border-radius:0;border:0;box-shadow:none;z-index:1000200}" +
    "body.ma-chat-mobile-open #maChatPanel .ma-chat-head{padding-top:calc(10px + env(safe-area-inset-top,0px))}" +
    "body.ma-chat-mobile-open #maChatPanel .ma-chat-body{min-height:0;flex:1 1 auto;overscroll-behavior:contain}" +
    "body.ma-chat-mobile-open #maChatPanel .ma-chat-foot{flex-shrink:0;padding-bottom:calc(10px + env(safe-area-inset-bottom,0px))}" +
    "body.ma-chat-mobile-open.ma-chat-kb #maChatPanel .ma-chat-foot{padding-bottom:8px}" +
    "body.ma-chat-mobile-open.ma-chat-kb #maChatPanel .ma-chat-note{display:none}" +
    "body.ma-chat-mobile-open #maChatPanel .ma-chat-expand,body.ma-chat-mobile-open .ma-chat-fab,body.ma-chat-mobile-open #mobile-bottom-nav,body.ma-chat-mobile-open #stickyOrderBar{display:none!important}" +
    "body.ma-chat-mobile-open #maChatPanel .ma-chat-input{font-size:16px}}" +
    /* Keep the floating support button above the stacked mobile purchase bar and bottom navigation. */
    "@media (max-width:768px){body:has(.ma-sales-sticky) .ma-chat-fab,body:has(#stickyOrderBar) .ma-chat-fab{bottom:calc(164px + env(safe-area-inset-bottom,0px))!important}" +
    "body:has(.ma-sales-sticky) .ma-chat-panel,body:has(#stickyOrderBar) .ma-chat-panel{bottom:calc(226px + env(safe-area-inset-bottom,0px))!important}}" +
    /* Final visual polish to match the requested live-chat reference. */
    "#maChatPanel .ma-chat-empty strong{font-size:20px;line-height:1.4}" +
    "#maChatPanel .ma-chat-empty p{font-size:15px}" +
    "#maChatPanel .ma-chat-online{font-size:13px;padding:7px 14px}" +
    "#maChatPanel .ma-chat-send{background:#111;color:#d9b866;border:0;box-shadow:none}" +
    "#maChatPanel .ma-chat-send svg{color:#d9b866}" +
    "#maChatPanel .ma-chat-send:hover{background:#242424;color:#f0d28a}" +
    "#maChatPanel .ma-chat-foot:focus-within .ma-chat-send{background:#111;color:#d9b866}" +
    /* Branded composer: balanced attachment, soft input surface and a clear disabled send state. */
    "#maChatPanel .ma-chat-title .ma-chat-status-dot{background:#22c55e}" +
    "#maChatPanel .ma-chat-foot{padding:12px 14px 8px;border-top:1px solid #eee9df;background:#fff}" +
    "#maChatPanel .ma-chat-row{display:flex;align-items:center;gap:9px}" +
    "#maChatPanel .ma-chat-attach{width:38px;height:42px;flex:0 0 38px;display:inline-flex;align-items:center;justify-content:center;margin:0;border:0;border-radius:11px;background:transparent;color:#777}" +
    "#maChatPanel .ma-chat-input{box-sizing:border-box;flex:1 1 auto;width:0;min-width:0;min-height:44px;height:44px;margin:0;padding:11px 15px;border:1px solid #ececec;border-radius:14px;background:#f5f5f4;color:#171717;line-height:20px;box-shadow:none}" +
    "#maChatPanel .ma-chat-input:focus{background:#f7f6f3;border-color:#c9a24d;box-shadow:0 0 0 3px rgba(201,162,77,.12);outline:0}" +
    "#maChatPanel .ma-chat-send{width:42px;height:42px;flex:0 0 42px;display:inline-flex;align-items:center;justify-content:center;margin:0;padding:0;border:0;border-radius:13px;background:#111;color:#d9b866;box-shadow:none;transition:background .16s ease,color .16s ease,opacity .16s ease}" +
    "#maChatPanel .ma-chat-send svg{width:19px;height:19px;stroke:currentColor;fill:none}" +
    "#maChatPanel .ma-chat-send[aria-disabled=true],#maChatPanel .ma-chat-send.is-disabled{background:#efefed;color:#aaa;opacity:1;pointer-events:none;cursor:not-allowed}" +
    "#maChatPanel .ma-chat-foot:focus-within .ma-chat-send[aria-disabled=true]{background:#efefed;color:#aaa}" +
    "#maChatPanel .ma-chat-note{display:block;width:max-content;max-width:100%;margin:7px auto 0;padding:3px 9px;border:1px solid #f0eee9;border-radius:999px;background:#faf9f6;color:#89857c;font-size:10px;line-height:1.4;text-align:center}" +
    /* Muslim Abaya brand presentation with its own logo and gold identity. */
    // Two separate floating pieces, like the reference store: the words in their own white pill and the logo in its own gold circle.
    // The button itself is only an invisible holder, so the page shows through the gap between them.
    ".ma-chat-fab.ma-chat-fab{height:56px;min-width:0;min-height:0;padding:0;gap:10px;overflow:visible;border:0;background:transparent;color:#171717;box-shadow:none}" +
    ".ma-chat-fab.ma-chat-fab:hover{background:transparent;box-shadow:none;transform:none}" +
    ".ma-chat-fab:focus-visible{outline:3px solid rgba(201,162,77,.45);outline-offset:3px}" +
    ".ma-chat-fab .ma-chat-fab-label{display:none;align-items:center;gap:9px;height:36px;box-sizing:border-box;padding:0 15px;border:1px solid rgba(230,230,230,.8);border-radius:999px;background:#fff;color:#171717;box-shadow:0 8px 24px rgba(0,0,0,.12);font:900 11px/1 Inter,system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;white-space:nowrap;transition:transform .3s ease}" +
    ".ma-chat-fab-badge{position:relative;display:grid;place-items:center;box-sizing:border-box;width:56px;height:56px;flex:0 0 56px;border:2px solid #c9a24d;border-radius:50%;background:#fff;box-shadow:0 12px 32px rgba(0,0,0,.18);transition:transform .3s ease}" +
    ".ma-chat-fab-badge img{display:block;width:52px;height:52px;border-radius:50%;object-fit:contain}" +
    ".ma-chat-fab:hover .ma-chat-fab-label,.ma-chat-fab:hover .ma-chat-fab-badge{transform:scale(1.05)}" +
    // Online lights: a solid green dot with a ring of light that keeps spreading out of it.
    ".ma-chat-fab .ma-chat-dot{top:1px;right:1px;box-sizing:border-box;width:14px;height:14px;border:2px solid #fff;background:#10b981}" +
    ".ma-chat-fab-live{position:relative;width:8px;height:8px;flex:none;border-radius:50%;background:#10b981}" +
    ".ma-chat-fab .ma-chat-dot,.ma-chat-fab-live{animation:ma-chat-light 1.5s ease-out infinite}" +
    "@keyframes ma-chat-light{0%{box-shadow:0 0 0 0 rgba(16,185,129,.7),0 0 6px 1px rgba(16,185,129,.6)}75%,100%{box-shadow:0 0 0 10px rgba(16,185,129,0),0 0 12px 6px rgba(16,185,129,0)}}" +
    "@media (prefers-reduced-motion:reduce){.ma-chat-fab .ma-chat-dot,.ma-chat-fab-live{animation:none}.ma-chat-fab-label,.ma-chat-fab-badge{transition:none}}" +
    "#maChatPanel .ma-chat-panel{background:#fff}" +
    "#maChatPanel .ma-chat-head{background:#fff;color:#171717;border-bottom:1px solid #eeeae3;padding:12px 15px;gap:11px}" +
    "#maChatPanel .ma-chat-head .ma-chat-title strong{font-family:Inter,system-ui,sans-serif;font-size:14px;font-weight:800;letter-spacing:.12em;color:#171717}" +
    "#maChatPanel .ma-chat-head .ma-chat-title span{color:#16864b;font-size:11px}" +
    "#maChatPanel .ma-chat-head .ma-chat-icon-btn{background:#fff;color:#777;border:1px solid transparent}" +
    "#maChatPanel .ma-chat-head a.ma-chat-icon-btn{background:#f0fbf4;color:#16864b;border-color:#d7efdf}" +
    "#maChatPanel .ma-chat-body{background:#faf9f6;min-height:340px;padding:20px 16px;justify-content:center}" +
    "#maChatPanel .ma-chat-empty{width:100%;max-width:100%;margin:auto;padding:24px 10px;text-align:center}" +
    "#maChatPanel .ma-chat-brand{display:block;margin:0 auto 15px;color:#171717;font-size:0;line-height:0}" +
    "#maChatPanel .ma-chat-brand img{display:block;width:min(180px,68vw);height:auto;max-height:58px;object-fit:contain;margin:0 auto}" +
    "#maChatPanel .ma-chat-brand-text{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}" +
    "#maChatPanel .ma-chat-empty strong{display:block;margin:0;color:#111;font-family:'Hind Siliguri',system-ui,sans-serif;font-size:20px;font-weight:700;line-height:1.5}" +
    "#maChatPanel .ma-chat-empty p{margin:5px 0 14px;color:#777;font-size:13.5px;line-height:1.6}" +
    "#maChatPanel .ma-chat-online{padding:7px 13px;border:1px solid #e9e7e2;border-radius:999px;background:#fafafa;color:#626262;font-size:11.5px}" +
    "#maChatPanel .ma-chat-foot{background:#fff;border-top:1px solid #eeeae3}" +
    // Product page: only the round logo, so the words do not lie over the order button; they come out on hover / keyboard focus.
    "@media (min-width:769px){.ma-chat-fab{right:22px;bottom:22px}.ma-chat-fab .ma-chat-fab-label{display:inline-flex}body:has(.pqv-act-buy) .ma-chat-fab:not(:hover):not(:focus-visible) .ma-chat-fab-label{display:none}.ma-chat-panel{width:min(420px,calc(100vw - 28px));height:min(620px,calc(100vh - 110px));max-height:min(620px,calc(100vh - 110px))}}" +
    "@media (max-width:560px){.ma-chat-fab{right:12px;bottom:calc(76px + env(safe-area-inset-bottom,0px))}.ma-chat-fab.ma-chat-fab{height:50px}.ma-chat-fab-badge{width:50px;height:50px;flex-basis:50px}.ma-chat-fab-badge img{width:46px;height:46px}#maChatPanel .ma-chat-body{min-height:0;padding:18px 12px}#maChatPanel .ma-chat-brand{margin-bottom:13px}#maChatPanel .ma-chat-brand img{width:min(164px,62vw)}#maChatPanel .ma-chat-empty strong{font-size:19px}}" +
    /* Final restraint: one brand wordmark only, followed by the support title. */
    "#maChatPanel .ma-chat-brand{margin:0 auto 14px;max-width:100%}" +
    "#maChatPanel .ma-chat-brand img{width:min(176px,64vw);height:auto;max-height:52px;object-fit:contain}" +
    "#maChatPanel .ma-chat-brand-text{display:none!important}" +
    "#maChatPanel .ma-chat-empty{padding:22px 12px}" +
    "#maChatPanel .ma-chat-empty strong{margin:0;font-size:20px;line-height:1.45}" +
    "#maChatPanel .ma-chat-empty p{margin:5px 0 14px;font-size:14px;line-height:1.55}" +
    "#maChatPanel .ma-chat-online{font-size:12px;padding:7px 13px}" +
    "@media (min-width:561px){#maChatPanel.ma-chat-panel{width:min(410px,calc(100vw - 28px));height:min(600px,calc(100dvh - 110px));max-height:min(600px,calc(100dvh - 110px))}}" +
    "@media (max-width:560px){#maChatPanel .ma-chat-brand{margin-bottom:12px}#maChatPanel .ma-chat-brand img{width:min(160px,60vw)}#maChatPanel .ma-chat-empty strong{font-size:19px}}";

  var ICON_CHAT =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8.5 8.5 0 0 1-12.4 7.5L3 21l1.6-5.2A8.5 8.5 0 1 1 21 12z"/></svg>';
  var ICON_CLOSE =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>';
  var ICON_EXPAND =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5"/><path d="m3 3 6 6m12-6-6 6M3 21l6-6m12 6-6-6"/></svg>';
  var ICON_PHONE =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8.1 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2.1z"/></svg>';
  var ICON_IMAGE =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="m21 16-5-5-8 9"/></svg>';
  var ICON_SEND =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13"/><path d="m22 2-7 20-4-9-9-4 20-7Z"/></svg>';
  var ICON_MSGR =
    '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C6.5 2 2 6.1 2 11.2c0 2.9 1.4 5.5 3.7 7.2V22l3.4-1.9c.9.2 1.9.4 2.9.4 5.5 0 10-4.1 10-9.2S17.5 2 12 2zm1 12.4-2.6-2.7-5 2.7L10.9 8.6l2.6 2.7 5-2.7z"/></svg>';

  function el(tag, cls, html) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }

  function pageContext() {
    var t = String(doc.title || "").replace(/\s*[|—-]\s*Muslim Abaya.*$/i, "").trim();
    var path = String(global.location && global.location.pathname || "");
    if (/product/i.test(path) && t) {
      return "\n\n(Product: " + t + " — " + String(global.location.href).split("#")[0] + ")";
    }
    return "";
  }

  function loadSupabase() {
    if (supabaseClient) return Promise.resolve(supabaseClient);
    if (supabaseLoadPromise) return supabaseLoadPromise;
    supabaseLoadPromise = new Promise(function (resolve, reject) {
      function create() {
        if (!global.supabase || typeof global.supabase.createClient !== "function") {
          reject(new Error("Supabase client did not load."));
          return;
        }
        supabaseClient = global.supabase.createClient(supabaseUrl, supabaseKey, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
        });
        resolve(supabaseClient);
      }
      if (global.supabase && typeof global.supabase.createClient === "function") { create(); return; }
      var script = doc.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js";
      script.async = true;
      script.onload = create;
      script.onerror = function () { reject(new Error("Unable to load chat client.")); };
      (doc.head || doc.documentElement).appendChild(script);
    });
    return supabaseLoadPromise;
  }
  function build() {
    var style = doc.createElement("style");
    style.id = "ma-support-chat-css";
    style.textContent = CSS;
    doc.head.appendChild(style);

    var fab = el("button", "ma-chat-fab");
    fab.type = "button";
    fab.id = "maChatFab";
    fab.setAttribute("aria-haspopup", "dialog");
    fab.setAttribute("aria-expanded", "false");
    fab.setAttribute("aria-controls", "maChatPanel");
    fab.setAttribute("aria-label", "সাহায্যের জন্য চ্যাট খুলুন");
    var fabLabel = el("span", "ma-chat-fab-label");
    fabLabel.appendChild(el("span", "ma-chat-fab-live"));
    fabLabel.appendChild(doc.createTextNode("CUSTOMER SUPPORT"));
    var fabBadge = el("span", "ma-chat-fab-badge");
    var fabLogo = doc.createElement("img");
    fabLogo.src = logo;
    fabLogo.alt = brand;
    fabLogo.width = 34;
    fabLogo.height = 34;
    fabBadge.appendChild(fabLogo);
    fabBadge.appendChild(el("span", "ma-chat-dot"));
    fab.appendChild(fabLabel);
    fab.appendChild(fabBadge);

    var panel = el("div", "ma-chat-panel");
    panel.id = "maChatPanel";
    if (liveEnabled) panel.classList.add("ma-chat-live");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "false");
    panel.setAttribute("aria-labelledby", "maChatTitle");

    var head = el("div", "ma-chat-head");
    var avatar = el("img", "ma-chat-avatar");
    avatar.src = logo;
    avatar.alt = "";
    avatar.width = 40;
    avatar.height = 40;
    avatar.onerror = function () { avatar.style.visibility = "hidden"; };
    var title = el("div", "ma-chat-title");
    title.innerHTML =
      '<strong id="maChatTitle"></strong><span id="maChatSub"><i class="ma-chat-status-dot" aria-hidden="true"></i></span>';
    title.querySelector("strong").textContent = brand;
    title.querySelector("strong").appendChild(el("span", "ma-chat-verified", "✓"));
    title.querySelector("#maChatSub").appendChild(doc.createTextNode(replyTime || (liveEnabled ? "Online · Replies in 2m" : "WhatsApp-এ সহায়তা • বাংলায় লিখুন")));
    var call = el("a", "ma-chat-icon-btn", ICON_PHONE);
    call.href = "tel:" + String(phoneTel).replace(/[^\d+]/g, "");
    call.setAttribute("aria-label", "আমাদের ফোন করুন");
    var expand = el("button", "ma-chat-icon-btn ma-chat-expand", ICON_EXPAND);
    expand.type = "button";
    expand.setAttribute("aria-label", "চ্যাট বড় করুন");
    var close = el("button", "ma-chat-icon-btn", ICON_CLOSE);
    close.type = "button";
    close.setAttribute("aria-label", "চ্যাট বন্ধ করুন");
    head.appendChild(avatar);
    head.appendChild(title);
    head.appendChild(call);
    head.appendChild(expand);
    head.appendChild(close);
    var body = el("div", "ma-chat-body");
    var welcome = el("div", "ma-chat-welcome");
    var welcomeLogo = el("img");
    welcomeLogo.src = logo;
    welcomeLogo.alt = "";
    welcomeLogo.onerror = function () { welcomeLogo.style.display = "none"; };
    welcome.appendChild(welcomeLogo);
    var greet = el("div", "ma-chat-greet");
    var greetName = el("small");
    greetName.textContent = brand + " টিম";
    greet.appendChild(greetName);
    greet.appendChild(el("strong", "", "আসসালামু আলাইকুম 👋"));
    greet.appendChild(el("p", "", liveEnabled ? "অর্ডার, সাইজ বা ডেলিভারি—যে কোনো প্রশ্ন করুন, আমরা সাহায্য করতে আছি।" : "অর্ডার, সাইজ বা ডেলিভারি—যে কোনো প্রশ্ন লিখুন; পাঠালে WhatsApp খুলবে।"));
    welcome.appendChild(greet);
    var sectionTitle = el("p", "ma-chat-section-title", "কী বিষয়ে সাহায্য চান?");
    var chips = el("div", "ma-chat-chips");
    var orderForm = el("form", "ma-chat-order-form");
    orderForm.hidden = true;
    var orderIdInput = doc.createElement("input");
    orderIdInput.type = "text";
    orderIdInput.maxLength = 80;
    orderIdInput.required = true;
    orderIdInput.autocomplete = "off";
    orderIdInput.placeholder = "অর্ডার আইডি (যেমন MA-20261102-1234)";
    orderIdInput.setAttribute("aria-label", "অর্ডার আইডি");
    var orderPhoneInput = doc.createElement("input");
    orderPhoneInput.type = "tel";
    orderPhoneInput.maxLength = 24;
    orderPhoneInput.required = true;
    orderPhoneInput.autocomplete = "tel";
    orderPhoneInput.placeholder = "অর্ডারে ব্যবহৃত ফোন নম্বর";
    orderPhoneInput.setAttribute("aria-label", "অর্ডারে ব্যবহৃত ফোন নম্বর");
    var lookupButton = doc.createElement("button");
    lookupButton.type = "submit";
    lookupButton.textContent = "অর্ডার খুঁজুন";
    var orderResult = el("div", "ma-chat-order-result");
    orderResult.setAttribute("aria-live", "polite");
    orderForm.appendChild(orderIdInput);
    orderForm.appendChild(orderPhoneInput);
    orderForm.appendChild(lookupButton);
    orderForm.appendChild(orderResult);
    function showOrderError(message) {
      orderResult.replaceChildren();
      var errorCard = el("div", "ma-order-error");
      errorCard.setAttribute("role", "status");
      errorCard.textContent = message;
      orderResult.appendChild(errorCard);
    }
    function renderOrderCard(order) {
      orderResult.replaceChildren();
      var card = el("section", "ma-order-card");
      card.setAttribute("aria-label", "অর্ডার স্ট্যাটাস");
      var heading = el("div", "ma-order-card-head");
      heading.appendChild(el("span", "ma-order-card-mark", "✓"));
      heading.appendChild(el("strong", "ma-order-card-title", "অর্ডারের আপডেট"));
      var status = el("span", "ma-order-card-status");
      status.textContent = String(order.status || "স্ট্যাটাস পাওয়া যায়নি");
      heading.appendChild(status);
      card.appendChild(heading);
      var grid = el("div", "ma-order-card-grid");
      function addItem(label, value) {
        if (!value) return;
        var item = el("div", "ma-order-card-item");
        item.appendChild(el("small", "", label));
        item.appendChild(el("strong", "", String(value)));
        grid.appendChild(item);
      }
      addItem("অর্ডার আইডি", order.orderId);
      if (order.date) {
        var parsedDate = new Date(order.date);
        addItem("অর্ডারের তারিখ", Number.isNaN(parsedDate.getTime()) ? order.date : parsedDate.toLocaleDateString("bn-BD", { year: "numeric", month: "short", day: "numeric" }));
      }
      addItem("কুরিয়ার আপডেট", order.courierStatus);
      addItem("ট্র্যাকিং নম্বর", order.tracking);
      card.appendChild(grid);
      card.appendChild(el("p", "ma-order-card-note", "অর্ডারের তথ্য মিলছে না? অর্ডারে ব্যবহৃত ফোন নম্বর ও Order ID আবার যাচাই করুন।"));
      orderResult.appendChild(card);
    }
    var captchaBox = el("div", "ma-chat-turnstile");
    captchaBox.id = "ma-support-chat-turnstile";
    captchaBox.hidden = true;
    var contactPrompt = el("button", "ma-chat-contact-prompt", "নাম ও ফোন শেয়ার করুন (ঐচ্ছিক)");
    contactPrompt.type = "button";
    contactPrompt.setAttribute("aria-controls", "maChatContact");
    contactPrompt.setAttribute("aria-expanded", "false");
    contactPrompt.hidden = !liveEnabled;
    var contactForm = el("form", "ma-chat-contact");
    contactForm.id = "maChatContact";
    contactForm.hidden = true;
    contactForm.appendChild(el("p", "", "প্রয়োজনে যোগাযোগের জন্য তথ্য দিন। এটি সম্পূর্ণ ঐচ্ছিক।"));
    var contactName = doc.createElement("input");
    contactName.id = "maChatContactName";
    contactName.type = "text"; contactName.maxLength = 80; contactName.autocomplete = "name";
    contactName.placeholder = "যেমন: আয়েশা"; contactName.setAttribute("aria-label", "আপনার নাম (ঐচ্ছিক)");
    var contactNameLabel = el("label", "", "আপনার নাম (ঐচ্ছিক)");
    contactNameLabel.htmlFor = contactName.id;
    var contactPhone = doc.createElement("input");
    contactPhone.id = "maChatContactPhone";
    contactPhone.type = "tel"; contactPhone.maxLength = 24; contactPhone.autocomplete = "tel";
    contactPhone.placeholder = "যে নম্বরে যোগাযোগ করা যাবে"; contactPhone.setAttribute("aria-label", "ফোন নম্বর (ঐচ্ছিক)");
    var contactPhoneLabel = el("label", "", "ফোন নম্বর (ঐচ্ছিক)");
    contactPhoneLabel.htmlFor = contactPhone.id;
    var contactActions = el("div", "ma-contact-actions");
    var contactSkip = el("button", "", "পরে");
    contactSkip.type = "button";
    var contactSave = el("button", "", "সেভ করুন");
    contactSave.type = "submit";
    contactActions.appendChild(contactSkip);
    contactActions.appendChild(contactSave);
    contactForm.appendChild(contactNameLabel);
    contactForm.appendChild(contactName);
    contactForm.appendChild(contactPhoneLabel);
    contactForm.appendChild(contactPhone);
    contactForm.appendChild(contactActions);
    var typingLine = el("div", "ma-chat-typing");
    typingLine.setAttribute("aria-live", "polite");
    var transcript = el("div", "ma-chat-transcript");
    transcript.setAttribute("aria-live", "polite");
    transcript.setAttribute("aria-relevant", "additions");
    var clearLocalButton = el("button", "ma-chat-clear-local", "এই ডিভাইসে চ্যাট পরিষ্কার");
    clearLocalButton.type = "button";
    clearLocalButton.hidden = true;
    clearLocalButton.title = "শুধু এই ব্রাউজারে মেসেজ সরবে; সাপোর্ট টিমের কপি থাকবে";
    clearLocalButton.setAttribute("aria-label", "এই ডিভাইসের চ্যাট পরিষ্কার করুন");
    var localDeleteDialog = doc.createElement("dialog");
    localDeleteDialog.className = "ma-chat-local-dialog";
    localDeleteDialog.setAttribute("role", "alertdialog");
    localDeleteDialog.setAttribute("aria-labelledby", "maChatLocalDeleteTitle");
    localDeleteDialog.setAttribute("aria-describedby", "maChatLocalDeleteCopy");
    var localDialogTitle = el("h3");
    localDialogTitle.id = "maChatLocalDeleteTitle";
    var localDialogCopy = el("p");
    localDialogCopy.id = "maChatLocalDeleteCopy";
    var localDialogActions = el("div", "ma-chat-local-dialog-actions");
    var localDialogCancel = el("button", "", "বাতিল");
    localDialogCancel.type = "button";
    var localDialogConfirm = el("button", "ma-chat-local-dialog-confirm", "সরান");
    localDialogConfirm.type = "button";
    localDialogActions.append(localDialogCancel, localDialogConfirm);
    localDeleteDialog.append(localDialogTitle, localDialogCopy, localDialogActions);
    var pendingLocalAction = null;
    localDialogCancel.addEventListener("click", function () {
      pendingLocalAction = null;
      localDeleteDialog.close();
    });
    localDialogConfirm.addEventListener("click", function () {
      var action = pendingLocalAction;
      pendingLocalAction = null;
      localDeleteDialog.close();
      if (action) action();
    });
    localDeleteDialog.addEventListener("cancel", function () { pendingLocalAction = null; });
    // Clean start screen (same idea as other Bangladeshi shop chats): just a heading and one line.
    var emptyState = el("div", "ma-chat-empty");
    var brandMark = el("div", "ma-chat-brand");
    var brandMarkImage = doc.createElement("img");
    brandMarkImage.src = "/assets/logo-muslim-abaya.svg";
    brandMarkImage.alt = "Muslim Abaya";
    brandMarkImage.width = 180;
    brandMarkImage.height = 34;
    brandMark.appendChild(brandMarkImage);
    emptyState.appendChild(brandMark);
    emptyState.appendChild(el("strong", "", "কাস্টমার সাপোর্ট"));
    emptyState.appendChild(el("p", "", "কীভাবে সাহায্য করতে পারি?"));
    emptyState.appendChild(el("span", "ma-chat-online", '<i aria-hidden="true"></i>' + (liveEnabled ? "লাইভ সাপোর্ট • নিচে মেসেজ লিখুন" : "নিচে লিখুন • WhatsApp-এ পাঠানো হবে")));
    body.appendChild(emptyState);
    body.appendChild(welcome);
    body.appendChild(sectionTitle);
    body.appendChild(chips);
    body.appendChild(contactPrompt);
    body.appendChild(orderForm);
    body.appendChild(captchaBox);
    body.appendChild(contactForm);
    body.appendChild(clearLocalButton);
    body.appendChild(transcript);
    body.appendChild(typingLine);
    var foot = el("div", "ma-chat-foot");
    var row = el("div", "ma-chat-row");
    var pendingImage = null, pendingImageUrl = "", mediaRecorder = null, recordingStream = null, recordingChunks = [];
    var input = el("textarea", "ma-chat-input");
    input.rows = 1;
    input.maxLength = 500;
    input.placeholder = "Write your message / এখানে লিখুন…";
    input.setAttribute("aria-label", "Your message / আপনার মেসেজ");
    var send = el("a", "ma-chat-send", ICON_SEND);
    send.target = "_blank";
    send.rel = "noopener";
    send.setAttribute("aria-label", "মেসেজ পাঠান");
    var fileInput = doc.createElement("input");
    fileInput.type = "file";
    fileInput.accept = "image/jpeg,image/png,image/webp,image/gif,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt";
    fileInput.hidden = true;
    var attach = el("button", "ma-chat-attach", ICON_IMAGE);
    attach.type = "button";
    attach.title = "ছবি, অডিও বা ডকুমেন্ট পাঠান (সর্বোচ্চ ১০MB)";
    attach.setAttribute("aria-label", "ফাইল পাঠান");
    attach.hidden = !liveEnabled;
    var recordButton = el("button", "ma-chat-record", "🎙️");
    recordButton.type = "button";
    recordButton.title = "ভয়েস রেকর্ড শুরু করুন";
    recordButton.setAttribute("aria-label", "ভয়েস রেকর্ড করুন");
    recordButton.hidden = !liveEnabled || !global.MediaRecorder || !global.navigator.mediaDevices || !global.navigator.mediaDevices.getUserMedia;
    var imageDraft = el("div", "ma-chat-image-draft");
    imageDraft.hidden = true;
    imageDraft.setAttribute("aria-live", "polite");
    var imagePreview = el("img");
    imagePreview.alt = "পাঠানোর জন্য নির্বাচিত ছবির প্রিভিউ";
    var audioPreview = doc.createElement("audio"); audioPreview.controls = true; audioPreview.hidden = true;
    var imageCopy = el("div", "ma-chat-image-draft-copy");
    imageCopy.appendChild(el("strong", "", "সংযুক্তি পাঠানোর জন্য প্রস্তুত"));
    var imageName = el("small");
    imageCopy.appendChild(imageName);
    var removeImage = el("button", "ma-chat-image-remove", "×");
    removeImage.type = "button";
    removeImage.setAttribute("aria-label", "ছবি সরান");
    imageDraft.append(imagePreview, audioPreview, imageCopy, removeImage);
    foot.appendChild(imageDraft);
    row.appendChild(fileInput);
    row.appendChild(attach);
    row.appendChild(recordButton);
    row.appendChild(input);
    row.appendChild(send);
    foot.appendChild(row);

    var alt = el("div", "ma-chat-alt");
    var wa = el("a", "ma-chat-alt-wa", "WhatsApp-এ কথা বলুন");
    wa.target = "_blank";
    wa.rel = "noopener";
    alt.appendChild(wa);
    if (messenger) {
      var ms = el("a", "", ICON_MSGR + "<span>Messenger</span>");
      ms.href = messenger;
      ms.target = "_blank";
      ms.rel = "noopener";
      alt.appendChild(ms);
    }
    foot.appendChild(alt);
    var note = el("p", "ma-chat-note", liveEnabled ? "নিরাপদ চ্যাট · কার্ডের তথ্য বা পাসওয়ার্ড শেয়ার করবেন না" : "মেসেজ WhatsApp-এ যাবে · কার্ডের তথ্য বা পাসওয়ার্ড শেয়ার করবেন না");
    foot.appendChild(note);

    panel.appendChild(head);
    panel.appendChild(body);
    panel.appendChild(foot);
    panel.appendChild(localDeleteDialog);
    doc.body.appendChild(fab);
    doc.body.appendChild(panel);

    var turnstileScriptPromise = null;
    var turnstileWidgetId = null;
    function loadTurnstileScript() {
      if (global.turnstile) return Promise.resolve();
      if (turnstileScriptPromise) return turnstileScriptPromise;
      turnstileScriptPromise = new Promise(function (resolve, reject) {
        var script = doc.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        script.onload = resolve;
        script.onerror = function () { reject(new Error("CAPTCHA could not load.")); };
        doc.head.appendChild(script);
      });
      return turnstileScriptPromise;
    }
    async function getTurnstileToken(action) {
      var config = (global.SITE_FOOTER_CONFIG || {}).supportChat || {};
      if (!config.turnstileSiteKey) throw new Error("CAPTCHA is not configured.");
      await loadTurnstileScript();
      captchaBox.hidden = false;
      if (turnstileWidgetId !== null) {
        global.turnstile.remove(turnstileWidgetId);
        turnstileWidgetId = null;
      }
      return new Promise(function (resolve, reject) {
        turnstileWidgetId = global.turnstile.render(captchaBox, {
          sitekey: config.turnstileSiteKey,
          action: action,
          callback: function (token) { captchaBox.hidden = true; resolve(token); },
          "error-callback": function () { reject(new Error("CAPTCHA failed. Please try again.")); },
          "expired-callback": function () { reject(new Error("CAPTCHA expired. Please try again.")); }
        });
      });
    }
    function updateLinks() {
      var text = String(input.value || "").trim();
      var hasPayload = !!text || !!pendingImage;
      var disabled = !hasPayload || isSendingMessage;
      var full = (typeof productPrefix === "function" ? productPrefix() : "") + (text || "Hello! I have a question.") + pageContext();
      var url = waBase + "?text=" + encodeURIComponent(full);
      if (disabled) {
        send.setAttribute("aria-disabled", "true");
        send.setAttribute("tabindex", "-1");
        send.classList.add("is-disabled");
      } else {
        send.setAttribute("aria-disabled", "false");
        send.removeAttribute("tabindex");
        send.classList.remove("is-disabled");
      }
      if (!liveEnabled && !disabled) send.href = url;
      else send.removeAttribute("href");
      wa.href = waBase + "?text=" + encodeURIComponent("Hello! I have a question." + pageContext());
    }
    function hiddenMessageKey() { return "maSupportHiddenMessages:" + conversationId; }
    function readHiddenMessageIds() {
      try {
        var ids = JSON.parse(global.localStorage.getItem(hiddenMessageKey()) || "[]");
        return Array.isArray(ids) ? ids.filter(function (id) { return typeof id === "string"; }) : [];
      } catch (_) { return []; }
    }
    function writeHiddenMessageIds(ids) {
      try { global.localStorage.setItem(hiddenMessageKey(), JSON.stringify(ids)); return true; }
      catch (_) { return false; }
    }
    function refreshTranscriptState() {
      var hasVisibleMessages = Boolean(transcript.querySelector(".ma-chat-message"));
      body.classList.toggle("has-messages", hasVisibleMessages);
      clearLocalButton.hidden = !hasVisibleMessages;
    }
    function requestLocalAction(title, copy, confirmLabel, action) {
      localDialogTitle.textContent = title;
      localDialogCopy.textContent = copy;
      localDialogConfirm.textContent = confirmLabel;
      pendingLocalAction = action;
      if (typeof localDeleteDialog.showModal === "function") {
        localDeleteDialog.showModal();
        localDialogCancel.focus();
      } else {
        pendingLocalAction = null;
        if (global.confirm(copy)) action();
      }
    }
    function hideMessageLocally(row, bubble) {
      if (!bubble.isConnected) return;
      var id = String(row.id);
      var ids = readHiddenMessageIds();
      if (ids.indexOf(id) < 0) ids.push(id);
      if (!writeHiddenMessageIds(ids)) {
        note.textContent = "ব্রাউজারের স্টোরেজে সেভ করা যায়নি। কিছু storage space খালি করে আবার চেষ্টা করুন।";
        return;
      }
      bubble.remove();
      refreshTranscriptState();
      note.textContent = "মেসেজটি শুধু এই ডিভাইস থেকে সরানো হয়েছে; সাপোর্ট টিমের কপি থাকবে।";
    }
    function clearVisibleMessagesLocally() {
      var bubbles = Array.prototype.slice.call(transcript.querySelectorAll(".ma-chat-message[data-message-id]"));
      var newIds = bubbles.map(function (bubble) { return bubble.getAttribute("data-message-id"); }).filter(Boolean);
      if (!newIds.length) return;
      var ids = readHiddenMessageIds();
      newIds.forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); });
      if (!writeHiddenMessageIds(ids)) {
        note.textContent = "চ্যাট পরিষ্কার করা যায়নি। ব্রাউজারের storage space যাচাই করে আবার চেষ্টা করুন।";
        return;
      }
      transcript.replaceChildren();
      refreshTranscriptState();
      note.textContent = "এই ডিভাইসের চ্যাট পরিষ্কার হয়েছে। সাপোর্ট টিমের কপি অক্ষত আছে।";
    }
    function appendMessage(row) {
      if (!row || !row.id || seenMessageIds[row.id]) return;
      seenMessageIds[row.id] = true;
      var messageId = String(row.id);
      if (readHiddenMessageIds().indexOf(messageId) >= 0) return;
      var bubble = el("div", "ma-chat-message " + (row.sender_role === "customer" ? "is-customer" : "is-agent"));
      bubble.setAttribute("data-message-id", messageId);
      var messageBody = el("div", "ma-chat-message-body");
      messageBody.textContent = String(row.body || "");
      bubble.appendChild(messageBody);
      if (row.attachment_path && !row.deleted_at && supabaseClient) {
        var mime = String(row.attachment_mime || "");
        var attachmentName = String(row.attachment_name || "সংযুক্ত ফাইল");
        var media;
        if (mime.indexOf("image/") === 0) {
          media = el("img"); media.alt = attachmentName; media.loading = "lazy";
        } else if (mime.indexOf("audio/") === 0) {
          media = doc.createElement("audio"); media.controls = true; media.preload = "metadata";
        } else {
          media = el("a", "ma-chat-file-link", "📄 " + attachmentName);
          media.target = "_blank"; media.rel = "noopener"; media.download = attachmentName;
        }
        bubble.appendChild(media);
        supabaseClient.storage.from("support-attachments").createSignedUrl(row.attachment_path, 3600).then(function (res) {
          if (res && res.data && res.data.signedUrl) { media.src = res.data.signedUrl; if (media.tagName === "A") media.href = res.data.signedUrl; }
          else media.remove();
        }, function () { media.remove(); });
      }
      var messageFooter = el("div", "ma-chat-message-footer");
      var time = el("time");
      time.dateTime = row.created_at || "";
      time.textContent = row.created_at ? new Date(row.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
      var removeMessage = el("button", "ma-chat-message-remove", "মুছুন");
      removeMessage.type = "button";
      removeMessage.title = "শুধু এই ডিভাইস থেকে সরবে; সাপোর্ট টিমের কপি থাকবে";
      removeMessage.setAttribute("aria-label", "এই ডিভাইসের চ্যাট থেকে মেসেজটি মুছুন");
      removeMessage.addEventListener("click", function () {
        requestLocalAction("মেসেজটি সরাবেন?", "এটি শুধু এই ব্রাউজারের চ্যাট থেকে সরবে। সাপোর্ট টিমের কাছে আসল মেসেজ ও সংযুক্তির কপি থাকবে।", "এই ডিভাইস থেকে সরান", function () { hideMessageLocally(row, bubble); });
      });
      messageFooter.append(time);
      if (row.sender_role === "customer") {
        var receipt = el("span", "ma-chat-receipt" + (row.read_at ? " is-seen" : ""), row.read_at ? "✓✓ সাপোর্ট টিম দেখেছেন" : "✓ পাঠানো হয়েছে");
        receipt.setAttribute("data-message-receipt", "true");
        if (row.read_at) receipt.title = "সাপোর্ট টিম " + new Date(row.read_at).toLocaleString("bn-BD") + " সময়ে মেসেজটি দেখেছেন";
        messageFooter.appendChild(receipt);
      }
      messageFooter.appendChild(removeMessage);
      bubble.appendChild(messageFooter);
      transcript.appendChild(bubble);
      body.classList.add("has-conversation");
      refreshTranscriptState();
      body.scrollTop = body.scrollHeight;
    }
    async function ensureLiveConversationImpl() {
      var client = await loadSupabase();
      if (!currentUser) {
        var sessionResult = await client.auth.getSession();
        var session = sessionResult && sessionResult.data && sessionResult.data.session;
        if (session && session.user) currentUser = session.user;
        else {
          var captchaToken = await getTurnstileToken("support_chat_auth");
          var signed = await client.auth.signInAnonymously({ options: { captchaToken: captchaToken } });
          if (signed.error) throw signed.error;
          currentUser = signed.data.user;
        }
      }
      if (conversationId) {
        var active = await client.from("support_conversations").select("id,status").eq("id", conversationId).maybeSingle();
        if (active.error) throw active.error;
        if (active.data && active.data.status !== "closed") return { client: client, id: conversationId };
        conversationId = "";
        if (conversationChannel) {
          await client.removeChannel(conversationChannel);
          conversationChannel = null;
        }
        if (typingChannel) {
          await client.removeChannel(typingChannel);
          typingChannel = null;
        }
      }
      var storedId = "";
      try { storedId = global.localStorage.getItem("maSupportConversation:" + currentUser.id) || ""; } catch (_) {}
      if (storedId) {
        var cached = await client.from("support_conversations").select("id,status").eq("id", storedId).maybeSingle();
        if (!cached.error && cached.data && cached.data.status !== "closed") conversationId = cached.data.id;
      }
      if (!conversationId) {
        var recent = await client.from("support_conversations").select("id,status")
          .eq("visitor_id", currentUser.id).neq("status", "closed")
          .order("updated_at", { ascending: false }).limit(1).maybeSingle();
        if (recent.error) throw recent.error;
        if (recent.data) conversationId = recent.data.id;
      }
      if (!conversationId) {
        var created = await client.from("support_conversations").insert({
          visitor_id: currentUser.id,
          status: "open",
          page_path: String(global.location && global.location.pathname || "/").slice(0, 512)
        }).select("id").single();
        if (created.error) throw created.error;
        conversationId = created.data.id;
        await client.from("support_events").insert({
          conversation_id: conversationId,
          visitor_id: currentUser.id,
          event_type: "conversation_started",
          action_key: "website_chat",
          page_path: String(global.location && global.location.pathname || "/").slice(0, 512)
        });
        try { global.localStorage.setItem("maSupportConversation:" + currentUser.id, conversationId); } catch (_) {}
      }
      await loadThread(client);
      subscribeThread(client);
      subscribeTyping(client);
      maybeShowContact();
      return { client: client, id: conversationId };
    }
    function ensureLiveConversation() {
      if (conversationPromise) return conversationPromise;
      conversationPromise = ensureLiveConversationImpl().finally(function () { conversationPromise = null; });
      return conversationPromise;
    }
    function missingColumn(error) { return !!error && (error.code === "42703" || error.code === "PGRST204" || /column .* does not exist/i.test(error.message || "")); }
    function messageColumns() { return "id,conversation_id,sender_id,sender_role,body,created_at,read_at,deleted_at" + (hasAttachmentColumn ? ",attachment_path,attachment_name,attachment_mime" : ""); }
    function contactKey() { return "maSupportContact:" + conversationId; }
    function maybeShowContact() {
      var done = "";
      try { done = global.localStorage.getItem(contactKey()) || ""; } catch (_) {}
      contactForm.hidden = true;
      contactPrompt.hidden = !liveEnabled || Boolean(done);
    }
    function subscribeTyping(client) {
      if (typingChannel || !conversationId) return;
      typingChannel = client.channel("support-typing-" + conversationId, { config: { broadcast: { self: false } } })
        .on("broadcast", { event: "typing" }, function (msg) {
          if (!msg || !msg.payload || msg.payload.role !== "agent") return;
          typingLine.textContent = "সাপোর্ট টিম লিখছেন…";
          global.clearTimeout(typingTimer);
          typingTimer = global.setTimeout(function () { typingLine.textContent = ""; }, 4000);
        })
        .subscribe();
    }
    function sendTyping() {
      if (!typingChannel || Date.now() - lastTypingSent < 2500) return;
      lastTypingSent = Date.now();
      typingChannel.send({ type: "broadcast", event: "typing", payload: { role: "customer" } }).catch(function () {});
    }
    function notifyTeam(client, messageId) {
      // Best effort: the site's Worker (/_ma/chat-notify) sends the message to the owner's Telegram with the same bot
      // and chat as the order alerts. It reads the message back with this visitor's own session, so only their own
      // message can be reported. Failure never affects the chat.
      try {
        client.auth.getSession().then(function (res) {
          var token = res && res.data && res.data.session && res.data.session.access_token;
          if (!token || typeof global.fetch !== "function") return;
          global.fetch("/_ma/chat-notify", {
            method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true,
            body: JSON.stringify({ message_id: messageId, access_token: token })
          }).catch(function () {});
        }).catch(function () {});
      } catch (_) {}
    }
    async function loadThread(client) {
      var result = await client.from("support_messages").select(messageColumns())
        .eq("conversation_id", conversationId).order("created_at", { ascending: true }).limit(150);
      if (missingColumn(result.error) && hasAttachmentColumn) {
        hasAttachmentColumn = false;
        result = await client.from("support_messages").select(messageColumns())
          .eq("conversation_id", conversationId).order("created_at", { ascending: true }).limit(150);
      }
      if (result.error) throw result.error;
      transcript.textContent = "";
      seenMessageIds = Object.create(null);
      (result.data || []).forEach(appendMessage);
      body.classList.add("has-conversation");
      refreshTranscriptState();
      if (pendingProduct) renderProductCard();
      await client.from("support_messages").update({ read_at: new Date().toISOString() })
        .eq("conversation_id", conversationId).eq("sender_role", "agent").is("read_at", null);
    }
    function subscribeThread(client) {
      if (conversationChannel || !conversationId) return;
      conversationChannel = client.channel("support-chat-" + conversationId)
        .on("postgres_changes", {
          event: "INSERT", schema: "public", table: "support_messages",
          filter: "conversation_id=eq." + conversationId
        }, function (payload) {
          var row = payload && payload.new;
          if (!row) return;
          appendMessage(row);
          if (row.sender_role === "agent" && row.read_at == null) {
            client.from("support_messages").update({ read_at: new Date().toISOString() })
              .eq("id", row.id).eq("sender_role", "agent").is("read_at", null)
              .then(function (result) { if (result && result.error) note.textContent = "মেসেজ দেখা হয়েছে, তবে Seen Status আপডেট হয়নি।"; });
          }
        })
        .on("postgres_changes", {
          event: "UPDATE", schema: "public", table: "support_messages",
          filter: "conversation_id=eq." + conversationId
        }, function (payload) {
          var row = payload && payload.new; if (!row || !row.id) return;
          var bubble = Array.prototype.slice.call(transcript.querySelectorAll(".ma-chat-message[data-message-id]")).find(function (node) { return node.getAttribute("data-message-id") === String(row.id); });
          if (!bubble) return;
          var text = bubble.querySelector(".ma-chat-message-body"); if (text) text.textContent = String(row.deleted_at ? row.body : row.body || "");
          var receipt = bubble.querySelector("[data-message-receipt]");
          if (receipt && row.sender_role === "customer") {
            receipt.classList.toggle("is-seen", Boolean(row.read_at));
            receipt.textContent = row.read_at ? "✓✓ সাপোর্ট টিম দেখেছেন" : "✓ পাঠানো হয়েছে";
            receipt.title = row.read_at ? "সাপোর্ট টিম " + new Date(row.read_at).toLocaleString("bn-BD") + " সময়ে মেসেজটি দেখেছেন" : "মেসেজটি সাপোর্ট টিমের কাছে পাঠানো হয়েছে";
          }
          if (row.deleted_at) bubble.querySelectorAll("img,audio,.ma-chat-file-link").forEach(function (node) { node.remove(); });
        })
        .subscribe(function (status) {
          if (status === "SUBSCRIBED") note.textContent = "✅ সংযুক্ত। মেসেজ লিখুন, আমরা এখানেই উত্তর দেবো।";
          else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") note.textContent = "সংযোগ একটু বিঘ্নিত হয়েছে। সমস্যা থাকলে WhatsApp-এ লিখুন।";
        });
    }
    async function recordQuickAction(actionKey) {
      if (!liveEnabled) return;
      try {
        var state = await ensureLiveConversation();
        var eventType = actionKey === "order_status" ? "order_status_request" : "quick_action";
        var result = await state.client.from("support_events").insert({
          conversation_id: state.id,
          visitor_id: currentUser.id,
          event_type: eventType,
          action_key: actionKey,
          page_path: String(global.location && global.location.pathname || "/").slice(0, 512)
        });
        if (result.error) throw result.error;
      } catch (error) {
        note.textContent = "এই মুহূর্তে লাইভ চ্যাটে সংযোগ হচ্ছে না। WhatsApp বা Messenger-এ লিখতে পারেন।";
      }
    }
    function clearPendingImage() {
      if (pendingImageUrl && global.URL && global.URL.revokeObjectURL) global.URL.revokeObjectURL(pendingImageUrl);
      pendingImage = null; pendingImageUrl = "";
      imagePreview.removeAttribute("src"); audioPreview.removeAttribute("src"); audioPreview.hidden = true;
      imagePreview.hidden = false; imageName.textContent = "";
      imageDraft.hidden = true; fileInput.value = "";
      if (typeof updateLinks === "function") updateLinks();
    }
    function showPendingImage(file) {
      clearPendingImage();
      pendingImage = file;
      imageName.textContent = file.name || "সংযুক্ত ফাইল";
      pendingImageUrl = global.URL.createObjectURL(file);
      if (file.type.indexOf("image/") === 0) imagePreview.src = pendingImageUrl;
      else if (file.type.indexOf("audio/") === 0) { imagePreview.hidden = true; audioPreview.hidden = false; audioPreview.src = pendingImageUrl; }
      else imagePreview.hidden = true;
      imageDraft.hidden = false;
      if (typeof updateLinks === "function") updateLinks();
    }
    var attachmentTypes = {
      "image/jpeg":"jpg", "image/png":"png", "image/webp":"webp", "image/gif":"gif",
      "audio/webm":"webm", "audio/ogg":"ogg", "audio/mp4":"m4a", "audio/mpeg":"mp3",
      "audio/wav":"wav", "audio/aac":"aac", "audio/3gpp":"3gp",
      "application/pdf":"pdf", "application/msword":"doc",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document":"docx",
      "application/vnd.ms-excel":"xls",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":"xlsx",
      "text/csv":"csv", "text/plain":"txt"
    };
    function extFor(file) {
      var mime = String(file.type || "").toLowerCase();
      if (mime === "audio/x-m4a" || mime === "audio/m4a") mime = "audio/mp4";
      return attachmentTypes[mime] ? { mime: mime, ext: attachmentTypes[mime] } : null;
    }
    function stopRecordingStream() {
      if (recordingStream) recordingStream.getTracks().forEach(function (track) { track.stop(); });
      recordingStream = null;
    }
    var recordingTimer = 0;
    async function toggleVoiceRecording() {
      if (mediaRecorder && mediaRecorder.state === "recording") { mediaRecorder.stop(); return; }
      if (!global.MediaRecorder || !global.navigator.mediaDevices || !global.navigator.mediaDevices.getUserMedia) {
        note.textContent = "এই ব্রাউজারে ভয়েস রেকর্ডিং সমর্থিত নয়। অডিও ফাইল বেছে নিতে পারেন।"; return;
      }
      try {
        recordingStream = await global.navigator.mediaDevices.getUserMedia({ audio: true });
        var mimeType = "";
        ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"].some(function (type) {
          if (global.MediaRecorder.isTypeSupported(type)) { mimeType = type; return true; }
          return false;
        });
        mediaRecorder = new global.MediaRecorder(recordingStream, mimeType ? { mimeType: mimeType } : undefined);
        recordingChunks = [];
        mediaRecorder.ondataavailable = function (event) { if (event.data && event.data.size) recordingChunks.push(event.data); };
        mediaRecorder.onerror = function () { stopRecordingStream(); recordButton.classList.remove("is-recording"); recordButton.textContent = "🎙️"; note.textContent = "রেকর্ডিং ব্যর্থ হয়েছে। আবার চেষ্টা করুন।"; };
        mediaRecorder.onstop = function () {
          global.clearTimeout(recordingTimer); stopRecordingStream();
          recordButton.classList.remove("is-recording"); recordButton.textContent = "🎙️"; recordButton.title = "ভয়েস রেকর্ড শুরু করুন";
          if (!recordingChunks.length) return;
          var blob = new Blob(recordingChunks, { type: mediaRecorder.mimeType || "audio/webm" });
          var normalized = blob.type.indexOf("audio/") === 0 ? blob.type.split(";")[0] : "audio/webm";
          if (normalized === "audio/x-m4a") normalized = "audio/mp4";
          var ext = attachmentTypes[normalized];
          if (!ext || blob.size > 10 * 1024 * 1024) { note.textContent = "রেকর্ডটি অনুমোদিত নয় বা ১০MB-এর বেশি।"; return; }
          var voiceFile = new File([blob], "voice-message." + ext, { type: normalized });
          showPendingImage(voiceFile);
          note.textContent = "ভয়েস রেকর্ড প্রস্তুত। শুনে নিয়ে পাঠান।";
        };
        mediaRecorder.start();
        recordButton.classList.add("is-recording"); recordButton.textContent = "■"; recordButton.title = "রেকর্ডিং বন্ধ করুন";
        note.textContent = "রেকর্ড হচ্ছে… শেষ হলে ■ চাপুন। সর্বোচ্চ ২ মিনিট।";
        recordingTimer = global.setTimeout(function () { if (mediaRecorder && mediaRecorder.state === "recording") mediaRecorder.stop(); }, 120000);
      } catch (_) {
        stopRecordingStream();
        note.textContent = "মাইক্রোফোন ব্যবহারের অনুমতি দিন, অথবা অডিও ফাইল বেছে নিন।";
      }
    }
    removeImage.addEventListener("click", function () {
      clearPendingImage();
      note.textContent = "সংযুক্তিটি মেসেজ থেকে সরানো হয়েছে।";
      attach.focus();
    });
    async function sendLiveMessage() {
      var messageText = String(input.value || "").trim();
      if (!messageText && !pendingImage) { input.focus(); return; }
      if (isSendingMessage) return;
      isSendingMessage = true;
      send.setAttribute("aria-disabled", "true");
      send.style.opacity = ".65";
      try {
        var state = await ensureLiveConversation();
        if (pendingImage) {
          if (!hasAttachmentColumn) throw new Error("Attachments unavailable");
          var file = pendingImage, fileInfo = extFor(file);
          if (!fileInfo) throw new Error("এই ফাইলের ধরন সমর্থিত নয়।");
          var rand = global.crypto && global.crypto.randomUUID ? global.crypto.randomUUID() : Date.now() + "-" + Math.random().toString(36).slice(2);
          var path = state.id + "/" + rand + "." + fileInfo.ext;
          var upload = await state.client.storage.from("support-attachments").upload(path, file, { contentType: fileInfo.mime, upsert: false });
          if (upload.error) throw upload.error;
          var isImage = fileInfo.mime.indexOf("image/") === 0;
          var isAudio = fileInfo.mime.indexOf("audio/") === 0;
          var defaultText = isImage ? "📷 ছবি" : isAudio ? "🎙️ ভয়েস মেসেজ" : "📎 " + (file.name || "ফাইল");
          var withAttachment = await state.client.from("support_messages").insert({
            conversation_id: state.id, sender_id: currentUser.id, sender_role: "customer",
            body: messageText || defaultText, attachment_path: path, attachment_name: String(file.name || (isAudio ? "voice-message." + fileInfo.ext : "file." + fileInfo.ext)).slice(0,255), attachment_mime: fileInfo.mime
          }).select(messageColumns()).single();
          if (withAttachment.error) throw withAttachment.error;
          appendMessage(withAttachment.data);
          notifyTeam(state.client, withAttachment.data.id);
          clearPendingImage();
          input.value = ""; updateLinks();
          note.textContent = (isImage ? "ছবি" : isAudio ? "ভয়েস মেসেজ" : "ফাইল") + " পাঠানো হয়েছে ✓";
          return;
        }
        var inserted = await state.client.from("support_messages").insert({
          conversation_id: state.id,
          sender_id: currentUser.id,
          sender_role: "customer",
          body: productPrefix() + messageText
        }).select("id,conversation_id,sender_id,sender_role,body,created_at,read_at").single();
        if (inserted.error) throw inserted.error;
        if (pendingProduct) pendingProduct.sent = true;
        appendMessage(inserted.data);
        notifyTeam(state.client, inserted.data.id);
        input.value = "";
        updateLinks();
        note.textContent = "মেসেজ পৌঁছেছে ✓ আমাদের টিম উত্তর দিলে এখানেই দেখবেন।";
      } catch (error) {
        // Blocked from the support inbox by the team (database answers SUPPORT_BLOCKED).
        note.textContent = /SUPPORT_BLOCKED/.test(String(error && (error.message || error.details) || ""))
          ? "দুঃখিত, এই চ্যাট থেকে এখন আর মেসেজ পাঠানো যাচ্ছে না।"
          : "মেসেজ যায়নি। আবার চেষ্টা করুন, অথবা WhatsApp-এ লিখুন।";
      } finally {
        isSendingMessage = false;
        updateLinks();
        send.style.opacity = "";
      }
    }
    send.addEventListener("click", function (event) {
      if (send.getAttribute("aria-disabled") === "true" || isSendingMessage) {
        event.preventDefault();
        return;
      }
      if (!liveEnabled) return;
      event.preventDefault();
      sendLiveMessage();
    });
    orderForm.addEventListener("submit", async function (event) {
      event.preventDefault();
      if (!liveEnabled) {
        showOrderError("অর্ডার যাচাই সাময়িকভাবে অনুপলব্ধ। WhatsApp-এ যোগাযোগ করুন।");
        return;
      }
      var phone = orderPhoneInput.value.trim();
      var orderId = orderIdInput.value.trim();
      if (!phone || !orderId) return;
      lookupButton.disabled = true;
      lookupButton.textContent = "খোঁজা হচ্ছে…";
      orderResult.replaceChildren();
      var loading = el("div", "ma-order-error");
      loading.setAttribute("role", "status");
      loading.textContent = "আপনার অর্ডারের তথ্য খোঁজা হচ্ছে…";
      orderResult.appendChild(loading);
      try {
        var state = await ensureLiveConversation();
        var turnstileToken = await getTurnstileToken("order_status");
        var result = await state.client.functions.invoke("order-status", {
          body: { phone: phone, orderId: orderId, turnstileToken: turnstileToken }
        });
        if (result.error || !result.data || result.data.ok !== true) throw new Error("Lookup failed");
        var order = result.data.order;
        if (!order) {
          showOrderError("এই Order ID ও ফোন নম্বরে অর্ডার পাওয়া যায়নি। অর্ডারে ব্যবহৃত নম্বর ও Order ID মিলিয়ে আবার চেষ্টা করুন।");
        } else {
          renderOrderCard(order);
        }
      } catch (_) {
        showOrderError("এখন অর্ডার যাচাই করা যাচ্ছে না। CAPTCHA সম্পন্ন করে আবার চেষ্টা করুন, অথবা WhatsApp-এ যোগাযোগ করুন।");
      } finally {
        lookupButton.disabled = false;
        lookupButton.textContent = "অর্ডার খুঁজুন";
      }
    });
    QUICK.forEach(function (q) {
      var b = el("button", "ma-chat-chip");
      b.type = "button";
      b.textContent = q.icon ? q.icon + " " + q.label : q.label + (q.labelBn ? " · " + q.labelBn : "");
      b.addEventListener("click", function () {
        if (q.key === "order_status") {
          orderForm.hidden = false;
          orderResult.replaceChildren();
          if (q.key) recordQuickAction(q.key);
          orderIdInput.focus();
          return;
        }
        orderForm.hidden = true;
        input.value = q.text;
        updateLinks();
        if (q.key) recordQuickAction(q.key);
        input.focus();
      });
      chips.appendChild(b);
    });
    input.addEventListener("input", function () { updateLinks(); if (liveEnabled) sendTyping(); });
    clearLocalButton.addEventListener("click", function () {
      if (!transcript.querySelector(".ma-chat-message[data-message-id]")) return;
      requestLocalAction("এই ডিভাইসের চ্যাট পরিষ্কার করবেন?", "এই ব্রাউজারে দেখা মেসেজগুলো সরবে; সাপোর্ট টিমের কাছে সব কপি থাকবে।", "চ্যাট পরিষ্কার করুন", clearVisibleMessagesLocally);
    });
    contactPrompt.addEventListener("click", function () {
      contactPrompt.hidden = true;
      contactPrompt.setAttribute("aria-expanded", "true");
      contactForm.hidden = false;
      contactName.focus();
    });
    contactSkip.addEventListener("click", function () {
      try { global.localStorage.setItem(contactKey(), "skipped"); } catch (_) {}
      contactForm.hidden = true;
      contactPrompt.hidden = true;
      contactPrompt.setAttribute("aria-expanded", "false");
    });
    contactForm.addEventListener("submit", async function (event) {
      event.preventDefault();
      var name = contactName.value.trim();
      var phone = contactPhone.value.replace(/[^0-9+ -]/g, "").trim();
      if (!name && !phone) { contactName.focus(); return; }
      if (phone && !/^[0-9+ -]{6,24}$/.test(phone)) { contactPhone.focus(); note.textContent = "ফোন নম্বরটি ঠিকভাবে লিখুন।"; return; }
      contactSave.disabled = true;
      try {
        var state = await ensureLiveConversation();
        var res = await state.client.rpc("set_support_contact", { p_conversation_id: state.id, p_name: name, p_phone: phone });
        if (res.error) throw res.error;
        try { global.localStorage.setItem(contactKey(), "saved"); } catch (_) {}
        contactForm.hidden = true;
        contactPrompt.hidden = true;
        contactPrompt.setAttribute("aria-expanded", "false");
        note.textContent = "ধন্যবাদ! আপনার তথ্য সাপোর্ট টিম দেখতে পাবে।";
      } catch (_) {
        note.textContent = "তথ্য সেভ করা যায়নি। মেসেজে লিখে দিলেও চলবে।";
      } finally {
        contactSave.disabled = false;
      }
    });
    attach.addEventListener("click", function () { fileInput.click(); });
    fileInput.addEventListener("change", function () {
      var file = fileInput.files && fileInput.files[0];
      if (!file || !liveEnabled) return;
      if (!extFor(file)) { fileInput.value = ""; note.textContent = "JPG/PNG/WEBP/GIF, PDF/Word/Excel/CSV/TXT বা MP3/WAV/OGG/WEBM অডিও দিন।"; return; }
      if (file.size > 10 * 1024 * 1024) { fileInput.value = ""; note.textContent = "ফাইলটি ১০MB-এর বেশি। ছোট ফাইল দিন।"; return; }
      showPendingImage(file);
      note.textContent = "ফাইলটি প্রিভিউ/শুনে নিন; × চাপলে সরবে। পাঠাতে পাঠান চাপুন।";
    });
    input.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" && !ev.shiftKey) {
        ev.preventDefault();
        updateLinks();
        send.click();
      }
    });
    updateLinks();
    // Phone: keep the open chat exactly inside the visible area (the keyboard shrinks it).
    var phoneQuery = global.matchMedia ? global.matchMedia("(max-width:560px)") : null;
    var vv = global.visualViewport || null;
    function fitToScreen() {
      if (!doc.body.classList.contains("ma-chat-mobile-open")) return;
      var h = vv ? vv.height : global.innerHeight, top = vv ? vv.offsetTop : 0;
      panel.style.setProperty("--ma-chat-h", Math.round(h) + "px");
      panel.style.setProperty("--ma-chat-top", Math.round(top) + "px");
      doc.body.classList.toggle("ma-chat-kb", global.innerHeight - h > 120);
      body.scrollTop = body.scrollHeight;
    }
    if (vv) { vv.addEventListener("resize", fitToScreen, { passive: true }); vv.addEventListener("scroll", fitToScreen, { passive: true }); }
    global.addEventListener("resize", fitToScreen, { passive: true });
    if (phoneQuery && phoneQuery.addEventListener) phoneQuery.addEventListener("change", function () { setPhoneMode(panel.classList.contains("is-open")); });
    function setPhoneMode(open) {
      var on = !!(open && phoneQuery && phoneQuery.matches);
      doc.body.classList.toggle("ma-chat-mobile-open", on);
      if (on) fitToScreen();
      else { doc.body.classList.remove("ma-chat-kb"); panel.style.removeProperty("--ma-chat-h"); panel.style.removeProperty("--ma-chat-top"); }
    }

    function setOpen(open) {
      panel.classList.toggle("is-open", open);
      setPhoneMode(open);
      fab.setAttribute("aria-expanded", open ? "true" : "false");
      fab.setAttribute("aria-label", open ? "চ্যাট বন্ধ করুন" : "সাহায্যের জন্য চ্যাট খুলুন");
      var dot = fab.querySelector(".ma-chat-dot");
      if (dot) dot.style.display = open ? "none" : "";
      if (open) {
        updateLinks();
        if (liveEnabled) ensureLiveConversation().catch(function () {
          panel.classList.add("ma-chat-fallback"); note.textContent = "লাইভ চ্যাট সাময়িকভাবে বন্ধ। WhatsApp বা Messenger-এ লিখুন।";
        });
        if (!(phoneQuery && phoneQuery.matches)) global.setTimeout(function () { input.focus(); }, 60);
      } else {
        fab.focus();
      }
    }

    fab.addEventListener("click", function () { setOpen(!panel.classList.contains("is-open")); });
    // The phone bottom bar's "Chat" tab opens the same panel.
    global.maOpenSupportChat = function () { setOpen(true); };
    // "এই পণ্য নিয়ে চ্যাট করুন" on a product page: open the chat with the product card, an automatic answer with
    // the price and stock (built here from the page's own catalog data, never sent as if a person wrote it),
    // and the question box pre-filled with the product name and link, so nobody has to ask "which one?".
    function txt(tag, cls, text) { var n = el(tag, cls); n.textContent = text; return n; }
    var pendingProduct = null;
    function chatTimeNow() {
      try { return new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }); } catch (_) { return ""; }
    }
    function renderProductCard() {
      var pp = pendingProduct;
      if (!pp) return;
      Array.prototype.forEach.call(transcript.querySelectorAll(".ma-chat-product-msg,.ma-chat-auto-row"), function (n) { n.remove(); });
      var wrap = el("div", "ma-chat-product-msg");
      var card = el("a", "ma-chat-product-card" + (pp.img ? "" : " no-photo"));
      if (pp.link) card.href = pp.link;
      var keepBottom = function () { try { transcript.scrollTop = transcript.scrollHeight; body.scrollTop = body.scrollHeight; } catch (_) {} };
      if (pp.img) {
        var photo = el("div", "ma-chat-product-photo");
        var im = el("img"); im.src = pp.img; im.alt = pp.name; im.width = 76; im.height = 95; im.decoding = "async";
        im.addEventListener("load", keepBottom);
        photo.appendChild(im);
        card.appendChild(photo);
      }
      var meta = el("div", "ma-chat-product-meta");
      if (pp.cat) meta.appendChild(txt("span", "ma-chat-product-badge", pp.cat));
      meta.appendChild(txt("b", "", pp.name));
      if (pp.priceText) meta.appendChild(txt("span", "ma-chat-product-price", pp.priceText));
      card.appendChild(meta);
      if (pp.link) card.appendChild(txt("span", "ma-chat-product-btn", "বিস্তারিত দেখুন ↗"));
      // Open the details popup over the page (the chat stays open). Ctrl/⌘-click or a missing catalog entry
      // keeps the normal link to the product page.
      card.addEventListener("click", function (ev) {
        if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button === 1) return;
        if (openProductSheet(pp)) ev.preventDefault();
      });
      wrap.appendChild(card);
      wrap.appendChild(txt("span", "ma-chat-product-time", pp.time + " ✓"));
      var row = el("div", "ma-chat-auto-row");
      var av = el("span", "ma-chat-auto-avatar");
      try { var logo = panel.querySelector(".ma-chat-avatar img, .ma-chat-head img"); if (logo && logo.src) av.style.backgroundImage = 'url("' + String(logo.src).replace(/"/g, "") + '")'; } catch (_) {}
      row.appendChild(av);
      var auto = el("div", "ma-chat-message is-agent ma-chat-auto");
      var stockText = pp.stock === "out" ? "এই মুহূর্তে স্টকে নেই — কবে আসবে জানতে নিচে লিখুন।" : "এখন স্টকে আছে।";
      auto.appendChild(txt("div", "ma-chat-message-body",
        "আমাদের " + pp.name + (pp.priceText ? " — দাম " + pp.priceText + "। " : "। ") + stockText +
        (pp.link ? " পুরো বিবরণ দেখতে ও সাইজ বেছে নিতে উপরের কার্ডে চাপুন।" : "") + " অন্য কিছু জানতে নিচে লিখুন।"));
      auto.appendChild(txt("time", "", pp.time + " · স্বয়ংক্রিয় উত্তর"));
      row.appendChild(auto);
      transcript.appendChild(wrap);
      transcript.appendChild(row);
      // Quick questions under the automatic answer (one tap sends them), like the reference store's chat.
      var quick = el("div", "ma-chat-quick ma-chat-auto-row");
      ["📏 সাইজ গাইড", "🛒 কিভাবে অর্ডার করবো?", "🚚 ডেলিভারি চার্জ কত?"].forEach(function (q) {
        var qb = txt("button", "", q); qb.type = "button";
        qb.addEventListener("click", function () { input.value = q.replace(/^\S+\s/, ""); updateLinks(); send.click(); });
        quick.appendChild(qb);
      });
      transcript.appendChild(quick);
      body.classList.add("has-conversation", "has-messages");
      try { transcript.scrollTop = transcript.scrollHeight; body.scrollTop = body.scrollHeight; } catch (_) {}
    }
    function catalogProductById(id) {
      var cats = global.CATEGORY_PRODUCTS || {};
      var keys = Object.keys(cats);
      for (var i = 0; i < keys.length; i++) {
        var list = Array.isArray(cats[keys[i]]) ? cats[keys[i]] : [];
        for (var j = 0; j < list.length; j++) if (list[j] && String(list[j].id) === id) return list[j];
      }
      return null;
    }
    function sheetText(html) {
      // DOMParser: catalog HTML becomes plain text without running anything in it (no scripts, no onerror).
      var src = String(html || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|li|div|h\d)>/gi, "\n");
      var t = "";
      try { t = new global.DOMParser().parseFromString(src, "text/html").body.textContent || ""; } catch (_) { t = ""; }
      return t.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    }
    // The catalog stores "/images/uploads/..." paths; the site's own resolver turns them into the photo server's
    // address (images.muslimabaya.com). Without it the popup photo stays empty.
    function sheetImg(u) {
      u = String(u || "").trim();
      if (!u) return "";
      var r = u;
      try { if (global.maCatalog && typeof global.maCatalog.resolveImageUrl === "function") r = global.maCatalog.resolveImageUrl(u) || u; } catch (_) {}
      // Only real web addresses (http/https) become a photo.
      try {
        var url = new URL(r, global.location.href);
        return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
      } catch (_) { return ""; }
    }
    // The product page's own size options and add-to-bag code (category-renderer.js + product-utils.js). Category
    // and product pages already have them; elsewhere (home page) they are loaded once, on first use.
    var shopEngineWaiters = null;
    function shopEngineReady() {
      return typeof global.buildQuickViewPanelHtml === "function" && typeof global.shopAddProductToCart === "function" &&
        typeof global.getSelectedSizeForIdx === "function" && global.shopCartCtx;
    }
    function ensureShopEngine(cb) {
      if (shopEngineReady()) { cb(true); return; }
      if (shopEngineWaiters) { shopEngineWaiters.push(cb); return; }
      shopEngineWaiters = [cb];
      var done = function (ok) { var w = shopEngineWaiters || []; shopEngineWaiters = null; w.forEach(function (f) { try { f(ok); } catch (_) {} }); };
      var files = [];
      if (typeof global.isAbayaProduct !== "function") files.push("/product-utils.js");
      if (typeof global.buildQuickViewPanelHtml !== "function") files.push("/category-renderer.js");
      (function next() {
        if (!files.length) { done(!!shopEngineReady()); return; }
        var sc = doc.createElement("script");
        sc.src = files.shift();
        sc.async = false;
        sc.onload = next;
        sc.onerror = function () { done(false); };
        (doc.head || doc.documentElement).appendChild(sc);
      })();
      global.setTimeout(function () { if (shopEngineWaiters) done(!!shopEngineReady()); }, 12000);
    }
    // The product's own category first: a product shown in extra categories too must not take their default sizes,
    // set types and prices.
    function catalogListFor(id) {
      var cats = global.CATEGORY_PRODUCTS || {};
      var p = catalogProductById(id), own = p && String(p.category || "");
      var keys = Object.keys(cats).sort(function (a, b) { return (b === own) - (a === own); });
      for (var i = 0; i < keys.length; i++) {
        var list = Array.isArray(cats[keys[i]]) ? cats[keys[i]] : [];
        for (var j = 0; j < list.length; j++) if (list[j] && String(list[j].id) === id) return { key: keys[i], list: list, idx: j };
      }
      return null;
    }
    // Run fn with the product page engine pointed at this product's category list, then put the page's own
    // context back (a category grid keeps its cards, cart badges and indexes).
    function withShopContext(where, fn) {
      var ctx = global.shopCartCtx, saved = { products: ctx.products, categoryKey: ctx.categoryKey, root: ctx.root };
      ctx.products = where.list; ctx.categoryKey = where.key; ctx.root = null;
      try { return fn(); } finally {
        ctx.products = saved.products; ctx.categoryKey = saved.categoryKey; ctx.root = saved.root;
      }
    }
    var sheetEl = null;
    function closeProductSheet() {
      if (!sheetEl) return;
      sheetEl.remove(); sheetEl = null;
      doc.removeEventListener("keydown", sheetKey, true);
    }
    function sheetKey(ev) { if (ev.key === "Escape") { ev.stopPropagation(); closeProductSheet(); } }
    // Details popup for the product in the chat: built from the page's catalog (category-products.js).
    // Returns false when the product is not in the catalog, so the card link opens the product page instead.
    function openProductSheet(pp) {
      var id = "";
      try { var m = /^\/product\/([^/?#]+)/.exec(new URL(pp.link, global.location.href).pathname); if (m) id = decodeURIComponent(m[1]); } catch (_) {}
      var p = id ? catalogProductById(id) : null;
      if (!p) return false;
      closeProductSheet();
      var pics = [], seen = {};
      function addPic(u) { u = sheetImg(u); if (u && !seen[u]) { seen[u] = 1; pics.push(u); } }
      addPic(p.image); (p.colorVariants || []).forEach(function (v) { addPic(v && v.image); }); (p.images || []).forEach(addPic);
      var colors = (p.colorVariants || []).map(function (v) { return { label: String((v && (v.colorLabel || v.color)) || "").trim(), img: sheetImg(v && v.image) }; }).filter(function (c) { return c.label; });
      if (!colors.length && (p.colorLabel || p.color)) colors = [{ label: String(p.colorLabel || p.color), img: sheetImg(p.image) }];
      var sizes = (Array.isArray(p.sizes) ? p.sizes : []).map(function (x) { return String(x || "").trim(); }).filter(Boolean);
      var pick = { color: colors.length === 1 ? colors[0].label : "", size: sizes.length === 1 ? sizes[0] : "" };

      var overlay = el("div", "ma-psheet" + (pp.look ? " is-side" : ""));
      overlay.setAttribute("role", "dialog"); overlay.setAttribute("aria-modal", "true"); overlay.setAttribute("aria-label", pp.name);
      var box = el("div", "ma-psheet-box");
      var head = el("div", "ma-psheet-head");
      if (pp.cat) head.appendChild(txt("span", "ma-psheet-badge", pp.cat));
      head.appendChild(txt("span", "", pp.look ? "Shop The Look" : "পণ্যের বিস্তারিত"));
      var x = txt("button", "ma-psheet-x", "×"); x.type = "button"; x.setAttribute("aria-label", "বন্ধ করুন");
      x.addEventListener("click", closeProductSheet);
      head.appendChild(x);
      var bodyEl = el("div", "ma-psheet-body");
      var main = el("div", "ma-psheet-main"), mainImg = el("img");
      mainImg.alt = pp.name; mainImg.decoding = "async";
      mainImg.addEventListener("error", function () {
        var alt = sheetImg(p.imageCard);
        if (alt && mainImg.getAttribute("src") !== alt && !mainImg.dataset.triedCard) { mainImg.dataset.triedCard = "1"; mainImg.src = alt; }
      });
      var picIdx = 0, counter = null;
      if (pics.length) { mainImg.src = pics[0]; main.appendChild(mainImg); bodyEl.appendChild(main); }
      var thumbs = el("div", "ma-psheet-thumbs");
      function showPic(u) {
        u = sheetImg(u);
        if (!u) return; mainImg.src = u;
        var i = pics.indexOf(u); if (i >= 0) picIdx = i;
        if (counter) counter.textContent = (picIdx + 1) + " / " + pics.length;
        Array.prototype.forEach.call(thumbs.children, function (b) { b.classList.toggle("is-on", b.getAttribute("data-src") === u); });
      }
      if (pics.length > 1) {
        counter = txt("span", "ma-psheet-count", "1 / " + pics.length);
        main.appendChild(counter);
        [["prev", "‹", -1], ["next", "›", 1]].forEach(function (d) {
          var nb = txt("button", "ma-psheet-nav " + d[0], d[1]); nb.type = "button";
          nb.setAttribute("aria-label", d[2] < 0 ? "আগের ছবি" : "পরের ছবি");
          nb.addEventListener("click", function () { showPic(pics[(picIdx + d[2] + pics.length) % pics.length]); });
          main.appendChild(nb);
        });
      }
      if (pics.length > 1) {
        pics.forEach(function (u, i) {
          var b = el("button", i ? "" : "is-on"); b.type = "button"; b.setAttribute("data-src", u); b.setAttribute("aria-label", "ছবি " + (i + 1));
          var t = el("img"); t.src = u; t.alt = ""; t.loading = "lazy"; b.appendChild(t);
          b.addEventListener("click", function () { showPic(u); });
          thumbs.appendChild(b);
        });
        bodyEl.appendChild(thumbs);
      }
      bodyEl.appendChild(txt("h3", "ma-psheet-name", pp.name));
      var row = el("div", "ma-psheet-row");
      var priceEl = txt("span", "ma-psheet-price", pp.priceText || "");
      row.appendChild(priceEl);
      var out = pp.stock === "out" || p.soldOut === true;
      var stockN = typeof p.stock === "number" && p.stock > 0 ? p.stock : null;
      row.appendChild(txt("span", "ma-psheet-stock" + (out ? " is-out" : ""), out ? "স্টকে নেই" : "✓ স্টকে আছে" + (stockN ? " (" + stockN + ")" : "")));
      bodyEl.appendChild(row);
      var opts = el("div", "ma-psheet-opts");
      bodyEl.appendChild(opts);
      function chipGroup(title, items, key, onPick) {
        if (!items.length) return;
        var label = txt("p", "ma-psheet-label", title + (pick[key] ? ": " + pick[key] : ""));
        var chips = el("div", "ma-psheet-chips");
        items.forEach(function (it) {
          var b = txt("button", pick[key] === it.label ? "is-on" : "", it.label); b.type = "button";
          b.addEventListener("click", function () {
            pick[key] = it.label; label.textContent = title + ": " + it.label;
            Array.prototype.forEach.call(chips.children, function (c) { c.classList.toggle("is-on", c === b); });
            if (onPick) onPick(it);
          });
          chips.appendChild(b);
        });
        opts.appendChild(label); opts.appendChild(chips);
      }
      chipGroup("রং", colors, "color", function (c) { if (c.img) showPic(String(c.img)); });
      chipGroup("সাইজ", sizes.map(function (s) { return { label: s }; }), "size");
      var desc = sheetText(p.shortDescription) || sheetText(p.descriptionHtml) || sheetText(p.detailNote);
      if (desc) { bodyEl.appendChild(txt("p", "ma-psheet-label ma-psheet-desc-title", "ⓘ বিবরণ ও বৈশিষ্ট্য")); bodyEl.appendChild(txt("p", "ma-psheet-desc", desc.slice(0, 1500))); }
      bodyEl.appendChild(txt("p", "ma-psheet-trust", "🛡️ ১০০% অরিজিনাল কাপড় • সারা বাংলাদেশে ক্যাশ অন ডেলিভারি"));
      var foot = el("div", "ma-psheet-foot");
      var sendB = txt("button", "ma-psheet-send", "💬 চ্যাটে পাঠান"); sendB.type = "button";
      sendB.addEventListener("click", function () {
        var chosen = engine ? engineChoice() : null;
        var msg = chosen
          ? "এই পণ্যটি অর্ডার করতে চাই: " + pp.name + (chosen.line.colorLabel || chosen.line.color ? "\nরং: " + (chosen.line.colorLabel || chosen.line.color) : "") + (chosen.line.size ? "\nসাইজ: " + chosen.line.size : "") + (chosen.type ? "\nটাইপ: " + chosen.type : "")
          : "এই পণ্যটি অর্ডার করতে চাই: " + pp.name + (pick.color ? "\nরং: " + pick.color : "") + (pick.size ? "\nসাইজ: " + pick.size : "");
        closeProductSheet();
        setOpen(true);
        input.value = msg;
        updateLinks();
        try { input.focus(); } catch (_) {}
        send.click();
      });
      var full = txt("a", "ma-psheet-full", pp.look ? "অন্য / কাস্টম সাইজ ↗" : "পুরো পেজ দেখুন ↗"); full.href = pp.link;
      // ADD TO BAG, like the reference store: puts the product with the chosen options in the bag and opens the
      // bag drawer (→ checkout). The options and the bag line come from the product page's own code, so the size
      // text in the order is exactly what the product page would send. Products that need typed measurements
      // (Size Manager fields) are finished on the product page.
      var engine = null;
      var msgEl = txt("p", "ma-psheet-msg", ""); msgEl.hidden = true;
      bodyEl.insertBefore(msgEl, opts.nextSibling);
      var bag = txt("button", "ma-psheet-bag", out ? "স্টকে নেই" : "🛍️ ব্যাগে যোগ করুন"); bag.type = "button";
      if (out) bag.disabled = true;
      // "Full Set / … Only" belongs to products that have their own set prices. For others the row is only a category
      // default that the product page does not show and the order server does not charge, so it is left out here too.
      var noSets = !((Array.isArray(p.types) && p.types.length) || (p.priceByType && Object.keys(p.priceByType).length));
      function engineChoice() {
        var where = engine.where, idx = where.idx, scope = engine.scope;
        return withShopContext(where, function () {
          var size = global.getSelectedSizeForIdx(scope, idx);
          var pal = Array.isArray(p.palazzoLengths) ? p.palazzoLengths : [];
          if (pal.length === 1 && !/\bPalazzo\b/i.test(String(size || ""))) size = (String(size || "").trim() ? String(size).trim() + " \u00b7 " : "") + "Palazzo " + pal[0];
          var body = typeof global.getSelectedBodyValueForIdx === "function" ? global.getSelectedBodyValueForIdx(scope, idx) : "";
          var type = !noSets && typeof global.getSelectedTypeForIdx === "function" ? global.getSelectedTypeForIdx(scope, idx) : "";
          var variant = typeof global.getSelectedColorVariantForIdx === "function" ? global.getSelectedColorVariantForIdx(scope, idx, p) : null;
          var item = Object.assign({}, p, { _cartType: type, _measureText: "" }, noSets ? { types: ["-"] } : null);
          if (variant && typeof global.applySelectedColorToProduct === "function") item = global.applySelectedColorToProduct(item, variant);
          var line = typeof global.buildShopCartLineItem === "function" ? global.buildShopCartLineItem(item, 1, size, where.key, type, body, null) : { size: size };
          return { item: item, size: size, body: body, type: type, line: line || {} };
        });
      }
      // Community bar: what is chosen and what it costs, read from the same line the bag will get.
      var total = null;
      if (pp.look) { total = el("p", "ma-psheet-total"); total.hidden = true; }
      function showTotal() {
        if (!total || !engine || !engine.scope) return;
        var line = engineChoice().line, price = Number(line.price) || 0;
        total.textContent = "";
        total.appendChild(txt("span", "", [line.productType, line.colorLabel || line.color, line.size].filter(Boolean).join(" · ")));
        if (price > 0) { total.appendChild(txt("b", "", "মোট: ৳" + price.toLocaleString("en-IN"))); priceEl.textContent = "৳" + price.toLocaleString("en-IN"); }
        total.hidden = false;
      }
      function cartQty() {
        try { return typeof global.cartTotalQty === "function" ? global.cartTotalQty(global.loadStoreCart({ readOnly: true })) : 0; } catch (_) { return 0; }
      }
      bag.addEventListener("click", function () {
        if (out) return;
        if (!engine) {
          if (engineFailed) { global.location.href = pp.link; return; }
          bag.textContent = "লোড হচ্ছে…"; return;
        }
        if (engine.needsMeasure) { global.location.href = pp.link; return; }
        var before = cartQty();
        var chosen = engineChoice();
        withShopContext(engine.where, function () {
          global.shopAddProductToCart(chosen.item, 1, chosen.size, engine.where.key, chosen.body, null);
        });
        try { if (typeof global.refreshShopCardsAfterCartChange === "function") global.refreshShopCardsAfterCartChange(); } catch (_) {}
        if (cartQty() <= before) { msgEl.textContent = "এই সাইজটি এখন ব্যাগে যোগ করা গেল না — অন্য সাইজ বেছে নিন অথবা চ্যাটে জানান।"; msgEl.hidden = false; return; }
        closeProductSheet();
        // On a phone the chat fills the screen and would cover the bag drawer; on a computer both stay visible.
        if ((global.innerWidth || 1024) < 640) setOpen(false);
        try { if (typeof global.ensureCartDrawerHtml === "function") global.ensureCartDrawerHtml(); } catch (_) {}
        try { if (typeof global.openCartDrawer === "function") global.openCartDrawer(); } catch (_) {}
      });
      var engineFailed = false;
      // Deferred: on category/product pages the engine is ready at once, before this popup is in the page.
      if (!out) global.setTimeout(function () { ensureShopEngine(function (ok) {
        if (sheetEl !== overlay) return;
        var where = ok ? catalogListFor(String(p.id)) : null;
        if (!where) { engineFailed = true; bag.textContent = "🛍️ সাইজ বেছে অর্ডার করুন"; return; }
        try {
          var needsMeasure = !!(global.maSizeStore && typeof global.maSizeStore.resolveFor === "function" && global.maSizeStore.resolveFor(p, where.key));
          if (needsMeasure) { engine = { where: where, needsMeasure: true }; bag.textContent = "🛍️ মাপ দিয়ে অর্ডার করুন"; return; }
          var html = withShopContext(where, function () {
            var wa = (global.SITE_MEDIA && global.SITE_MEDIA.whatsappOrderLink) || "https://wa.me/8801551642683";
            return global.buildQuickViewPanelHtml(where.list[where.idx], where.idx, wa, where.key, where.list);
          });
          // DOMParser: an inert copy (nothing in it runs or loads); only the option rows are taken from it.
          var parsed = new global.DOMParser().parseFromString(String(html || ""), "text/html");
          var fields = Array.prototype.filter.call(parsed.querySelectorAll(".pqv-field"), function (f) {
            return f.querySelector(".pqv-opt-btn") && !f.parentElement.closest(".pqv-field") && !(noSets && f.querySelector(".pqv-type-opt"));
          });
          var holder = el("div", "ma-psheet-opts");
          fields.forEach(function (f) { holder.appendChild(doc.importNode(f, true)); });
          var nameEl = holder.querySelector(".pqv-color-name"), onColor = holder.querySelector(".pqv-color-opt.is-active");
          if (nameEl && onColor && !nameEl.textContent) nameEl.textContent = onColor.getAttribute("data-color-label") || "";
          // Like the reference store: each row's label shows the chosen value ("SIZE: Small - 52") and a short hint.
          function markPicks() {
            Array.prototype.forEach.call(holder.querySelectorAll(".pqv-field"), function (f) {
              var lab = f.querySelector(".pqv-field-label"), on = f.querySelector(".pqv-opt-btn.is-active");
              if (!lab || !on || lab.querySelector(".pqv-color-name")) return;
              var pk = lab.querySelector(".ma-psheet-pick");
              if (!pk) {
                var base = lab.textContent.replace(/[:\s]+$/, "");
                lab.textContent = base + ": ";
                pk = el("span", "ma-psheet-pick"); lab.appendChild(pk);
              }
              pk.textContent = on.textContent.trim();
            });
            Array.prototype.forEach.call(holder.querySelectorAll(".pqv-field"), function (f) {
              var lab = f.querySelector(".pqv-field-label"), n = f.querySelectorAll(".pqv-opt-btn").length;
              if (!lab || lab.querySelector(".ma-psheet-hint")) return;
              if (f.querySelector(".pqv-color-opt")) lab.appendChild(txt("span", "ma-psheet-hint", n + "টি রং"));
            });
          }
          markPicks();
          holder.addEventListener("click", function (ev) {
            var btn = ev.target.closest && ev.target.closest(".pqv-opt-btn");
            if (!btn || !holder.contains(btn)) return;
            var cls = ["pqv-type-opt", "pqv-color-opt", "pqv-length-opt", "pqv-palazzo-opt", "pqv-body-opt", "pqv-size-opt"].filter(function (c) { return btn.classList.contains(c); })[0];
            if (!cls) return;
            var group = btn.closest(".pqv-opt-group") || holder;
            Array.prototype.forEach.call(group.querySelectorAll("." + cls), function (b) { b.classList.toggle("is-active", b === btn); b.setAttribute("aria-pressed", b === btn ? "true" : "false"); });
            msgEl.hidden = true;
            markPicks();
            if (cls === "pqv-color-opt") {
              var nm = holder.querySelector(".pqv-color-name"); if (nm) nm.textContent = btn.getAttribute("data-color-label") || "";
              var ci = sheetImg(btn.getAttribute("data-color-image")); if (ci) { if (pics.indexOf(ci) < 0) pics.push(ci); showPic(ci); }
            }
            if (cls === "pqv-type-opt" && p.prices && typeof p.prices === "object") {
              var tp = Number(p.prices[btn.getAttribute("data-type-value") || btn.textContent.trim()]);
              if (tp > 0) priceEl.textContent = "৳" + tp.toLocaleString("en-IN");
            }
            showTotal();
          });
          if (!fields.length) holder.hidden = true;
          opts.replaceWith(holder);
          opts = holder;
          engine = { where: where, scope: holder };
          bag.textContent = "🛍️ ব্যাগে যোগ করুন";
          bag.setAttribute("data-ready", "1");
          // Start with the colour in the customer's photo, when the post says which one it is.
          if (pp.lookImg) {
            var worn = Array.prototype.filter.call(holder.querySelectorAll(".pqv-color-opt"), function (b) { return sheetImg(b.getAttribute("data-color-image")) === pp.lookImg; })[0];
            if (worn && !worn.classList.contains("is-active")) worn.click();
          }
          showTotal();
        } catch (err) {
          engineFailed = true; bag.textContent = "🛍️ সাইজ বেছে অর্ডার করুন";
        }
      }); }, 0);
      if (total) foot.appendChild(total);
      foot.appendChild(sendB); foot.appendChild(full); foot.appendChild(bag);
      box.appendChild(head); box.appendChild(bodyEl); box.appendChild(foot);
      overlay.appendChild(box);
      overlay.addEventListener("click", function (ev) { if (ev.target === overlay) closeProductSheet(); });
      doc.body.appendChild(overlay);
      sheetEl = overlay;
      doc.addEventListener("keydown", sheetKey, true);
      try { x.focus(); } catch (_) {}
      return true;
    }
    // Community feed "Shop": the tagged product by its id. Name, price and stock come from today's catalog, never
    // from the post. info: {id, image}. Returns false when the product is not in the catalog.
    global.maOpenShopLook = function (info) {
      var id = String(info && info.id || ""), p = id ? catalogProductById(id) : null;
      if (!p) return false;
      var price = Number(p.price) || 0;
      var inStock = p.soldOut !== true && (typeof global.isInStock !== "function" || global.isInStock(p));
      return openProductSheet({ look: true, lookImg: sheetImg(info.image), name: String(p.name || ""), link: global.location.origin + "/product/" + encodeURIComponent(id),
        cat: "", priceText: price ? "৳" + price.toLocaleString("en-IN") : "", stock: inStock ? "in" : "out" });
    };
    global.maOpenChatProductSheet = function (info) { return !!(pendingProduct && openProductSheet(pendingProduct)); };
    // The customer's first message after the card carries the product, so the team knows which one is meant.
    function productPrefix() {
      var pp = pendingProduct;
      if (!pp || pp.sent) return "";
      return "পণ্য: " + pp.name + (pp.priceText ? " (" + pp.priceText + ")" : "") + (pp.link ? "\n" + pp.link : "") + "\n\n";
    }
    function showProductInChat(info) {
      var name = String(info.name || "").trim();
      if (!name) return;
      // Only this site's own product pages as the card link, only http(s) images (no javascript:/data: URLs).
      var safeLink = "";
      try {
        var u = new URL(String(info.url || ""), global.location.href);
        if (u.origin === global.location.origin && /^\/product\//.test(u.pathname)) safeLink = u.origin + u.pathname;
      } catch (_) {}
      var safeImg = "";
      try { var iu = new URL(String(info.img || ""), global.location.href); if (/^https?:$/.test(iu.protocol)) safeImg = iu.href; } catch (_) {}
      var price = parseInt(String(info.price || "").replace(/\D/g, ""), 10);
      pendingProduct = {
        name: name, link: safeLink, img: safeImg, priceText: price ? "৳" + price.toLocaleString("en-IN") : "",
        cat: String(info.cat || "").replace(/[-_]+/g, " ").trim().slice(0, 30), stock: info.stock === "out" ? "out" : "in",
        time: chatTimeNow(), sent: false
      };
      renderProductCard();
      updateLinks();
    }
    // A tab opened before this version: the product button stored the product and reloaded once.
    try {
      var stashed = global.sessionStorage && global.sessionStorage.getItem("maChatAbout");
      if (stashed) {
        global.sessionStorage.removeItem("maChatAbout");
        var stashedInfo = JSON.parse(stashed);
        global.setTimeout(function () { setOpen(true); showProductInChat(stashedInfo || {}); }, 0);
      }
    } catch (_) {}
    global.maOpenSupportChatAbout = function (info) { setOpen(true); showProductInChat(info || {}); };
    close.addEventListener("click", function () { setOpen(false); });
    expand.addEventListener("click", function () {
      var expanded = panel.classList.toggle("is-expanded");
      expand.setAttribute("aria-label", expanded ? "চ্যাট ছোট করুন" : "চ্যাট বড় করুন");
    });
    doc.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && panel.classList.contains("is-open")) {
        if (localDeleteDialog.open) return;
        setOpen(false);
      }
    });
  }

  if (doc.body) build();
  else doc.addEventListener("DOMContentLoaded", build, { once: true });
})(window);
