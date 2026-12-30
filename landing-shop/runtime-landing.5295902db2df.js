
/* discount.js */
/* ডিসকাউন্ট ইঞ্জিন — config.js-এর `discount` অংশ পড়ে দাম নিজে থেকে কমায়, আর সময় শেষ হলে নিজে থেকে বন্ধ করে।
   একই ফাংশন ব্রাউজারে (দেখানো দাম, কার্ট, অর্ডার) আর Cloudflare _worker.js-এ (দাম যাচাই) চলে,
   তাই দুই জায়গায় হিসাব সবসময় এক থাকে। এখানে কিছু বদলাতে হয় না — শুধু config.js-এর discount বদলান। */
/* DISCOUNT-FN-START */
function maDiscountActive(d, now) {
  if (!d || d.enabled !== true) return false;
  const value = Number(d.value);
  if (!Number.isFinite(value) || value <= 0) return false;
  const t = s => { const x = Date.parse(String(s || '')); return Number.isFinite(x) ? x : null; };
  const start = t(d.startsAt), end = t(d.endsAt);
  if (start !== null && now < start) return false;
  if (end !== null && now >= end) return false;
  return true;
}
function maDiscountedPrice(price, d) {
  const p = Number(price) || 0, v = Number(d.value) || 0;
  // সর্বোচ্চ ৯০% ছাড়, যাতে ভুল করে দাম ০ হয়ে না যায়।
  const cut = Math.min(d.type === 'fixed' ? v : p * Math.min(90, v) / 100, p * 0.9);
  return Math.max(0, Math.round(p - cut));
}
function maApplyDiscount(cfg, now) {
  if (!cfg || cfg._discountApplied) return cfg;
  cfg._discountApplied = true;
  const d = cfg.discount;
  if (!maDiscountActive(d, now) || !Array.isArray(cfg.products)) return cfg;
  const only = Array.isArray(d.products) && d.products.length ? d.products.map(String) : null;
  for (const p of cfg.products) {
    if (!p || (only && !only.includes(String(p.id)))) continue;
    p.regularPrice = Number(p.price) || 0;
    p.price = maDiscountedPrice(p.price, d);
    for (const v of (Array.isArray(p.variants) ? p.variants : [])) {
      if (v.price == null) continue;
      v.regularPrice = Number(v.price) || 0;
      v.price = maDiscountedPrice(v.price, d);
    }
  }
  if (d.label && cfg.hero) cfg.hero.badge = String(d.label);
  return cfg;
}
/* DISCOUNT-FN-END */
if (typeof window !== 'undefined' && window.LANDING_CONFIG) maApplyDiscount(window.LANDING_CONFIG, Date.now());

;

/* theme.js */
(() => {
  'use strict';
  const cfg = window.LANDING_CONFIG || {};
  const presets = {
    emeraldGold:{primary:'#173B2D',primary2:'#244D39',accent:'#E7C981',accent2:'#F3DDA7',background:'#F7F4EA',surface:'#FFFDF8',surface2:'#F3F5ED',text:'#17251D',muted:'#667268',border:'#D9D4C5',danger:'#AD3131',success:'#287044',onPrimary:'#FFFFFF',onAccent:'#173526'},
    blackGold:{primary:'#151515',primary2:'#292929',accent:'#D8B56A',accent2:'#F0D89C',background:'#F6F3EC',surface:'#FFFFFF',surface2:'#F0EEE8',text:'#171717',muted:'#6D6A64',border:'#D9D3C7',danger:'#A92E2E',success:'#2E7045',onPrimary:'#FFFFFF',onAccent:'#171717'},
    maroonGold:{primary:'#4A1831',primary2:'#672542',accent:'#D9B56C',accent2:'#F1D79E',background:'#FAF4F5',surface:'#FFFDFD',surface2:'#F7ECEF',text:'#2C1821',muted:'#765E68',border:'#E1CED5',danger:'#B12D3B',success:'#34734B',onPrimary:'#FFFFFF',onAccent:'#321421'},
    navyGold:{primary:'#142A43',primary2:'#203E5E',accent:'#D6B56D',accent2:'#F0D89F',background:'#F4F7FA',surface:'#FFFFFF',surface2:'#EDF2F6',text:'#182431',muted:'#647180',border:'#D4DDE5',danger:'#B0363C',success:'#2D7351',onPrimary:'#FFFFFF',onAccent:'#15283C'},
    mochaCream:{primary:'#49352B',primary2:'#654A3C',accent:'#D9B98A',accent2:'#F1D9B6',background:'#FAF5ED',surface:'#FFFDF9',surface2:'#F4EADF',text:'#2E251F',muted:'#75685F',border:'#E2D4C4',danger:'#AD3A35',success:'#42704B',onPrimary:'#FFFFFF',onAccent:'#34271F'}
  };
  const tcfg = cfg.theme || {};
  const base = presets[tcfg.activePreset] || presets.emeraldGold;
  const t = {...base,...(tcfg.custom || {})};
  const root = document.documentElement;
  const vars = {primary:t.primary,'primary-2':t.primary2,accent:t.accent,'accent-2':t.accent2,bg:t.background,surface:t.surface,'surface-2':t.surface2,text:t.text,muted:t.muted,border:t.border,danger:t.danger,success:t.success,'on-primary':t.onPrimary,'on-accent':t.onAccent};
  Object.entries(vars).forEach(([k,v])=>v&&root.style.setProperty(`--${k}`,v));
  root.dataset.theme = tcfg.activePreset || 'emeraldGold';
  const meta=document.querySelector('meta[name="theme-color"]'); if(meta) meta.content=t.primary;
})();

;

/* seo.js */
(() => {
  'use strict';
  const c = window.LANDING_CONFIG;
  if (!c?.brand) return;
  const origin = String(c.brand.siteUrl || '').trim();
  const url = /^https:\/\/[^\s/]+(?:\/[^\s]*)?$/.test(origin) ? new URL(origin).href : '';
  const absolute = path => url ? new URL(path, url).href : '';
  const set = (selector, value, attr = 'content') => {
    const el = document.querySelector(selector);
    if (el && value) el.setAttribute(attr, value);
  };
  document.title = c.brand.pageTitle || document.title;
  set('meta[name="description"]', c.brand.description);
  set('meta[property="og:site_name"]', c.brand.name);
  set('meta[property="og:title"]', c.brand.pageTitle);
  set('meta[property="og:description"]', c.brand.description);
  set('meta[property="og:image:alt"]', c.hero?.imageAlt);
  set('meta[name="twitter:title"]', c.brand.pageTitle);
  set('meta[name="twitter:description"]', c.brand.description);
  if (!url) return;
  set('meta[name="twitter:image"]', absolute(c.hero?.images?.[0] || ''));
  if (new URLSearchParams(location.search).has('builderPreview') || new URLSearchParams(location.search).has('site')) {
    const robots = document.createElement('meta'); robots.name='robots'; robots.content='noindex,follow'; document.head.appendChild(robots);
  }
  set('link[rel="canonical"]', url, 'href');
  set('meta[property="og:url"]', url);
  set('meta[property="og:image"]', absolute(c.hero?.images?.[0] || ''));
  const items = (c.products || []).filter(p => p.name && Number.isFinite(p.price) && p.image);
  const data = items.map(p => ({
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.name,
    description: `${p.name} ${p.details || ''}`.trim(),
    image: absolute(p.image),
    brand: {'@type':'Brand', name:c.brand.name},
    offers: {'@type':'Offer', url:`${url}#products`, priceCurrency:'BDT', price:p.variants?.[0]?.price ?? p.price, availability:p.inStock === false ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock'}
  }));
  if (data.length) {
    const script = document.getElementById('product-schema') || document.createElement('script');
    script.id = 'product-schema';
    script.type = 'application/ld+json';
    script.textContent = JSON.stringify(data);
    document.head.appendChild(script);
  }
})();

;

/* tracking.js */
/* Conversion events represent real browser actions, not a completed payment. */
(() => {
  'use strict';
  const c = window.LANDING_CONFIG || {};
  if (new URLSearchParams(location.search).get('builderPreview') === '1') return;
  // Local tests, file:// copies and *.pages.dev previews never send tracking into a live pixel.
  // (Deny-list, not allow-list, so client copies of this template on their own domain keep working.)
  if (location.protocol === 'file:' || /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|0\.0\.0\.0)$|\.pages\.dev$|\.localhost$/i.test(location.hostname)) return;
  // The shop owner's own phone/computer: no tracking, so their visits and test orders never reach
  // the ad pixels. Marked by the main site's admin login (cookie ma_own_device for *.muslimabaya.com)
  // or by opening any page once with ?notrack=1 (?notrack=0 undoes it). ?track=1 tracks this visit.
  try {
    const q0 = new URLSearchParams(location.search);
    const dom = /(^|\.)muslimabaya\.com$/i.test(location.hostname) ? '; Domain=.muslimabaya.com' : '';
    const setOwn = on => { document.cookie = 'ma_own_device=' + (on ? '1; Max-Age=34560000' : '; Max-Age=0') + '; Path=/; SameSite=Lax' + dom + (location.protocol === 'https:' ? '; Secure' : ''); try { on ? localStorage.setItem('ma_internal_device','1') : localStorage.removeItem('ma_internal_device'); } catch {} };
    if (q0.get('notrack') === '1') setOwn(true); else if (q0.get('notrack') === '0') setOwn(false);
    let own = /(?:^|;\s*)ma_own_device=1(?:;|$)/.test(document.cookie || '');
    try { own = own || localStorage.getItem('ma_internal_device') === '1'; } catch {}
    if (own && q0.get('track') !== '1') { window.landingTrackingOff = true; return; }
  } catch {}
  const m = c.marketing || {};
  const mode = m.trackingMode === 'direct' ? 'direct' : 'gtm';
  const channel = String(c.brand?.name || 'store').replace(/[^a-z0-9]/gi,'').toLowerCase();
  const pendingKey = `landing-pending-lead:${channel}`;
  window.dataLayer = window.dataLayer || [];
  const query = new URLSearchParams(location.search);
  const keys = ['utm_source','utm_medium','utm_campaign','utm_content','utm_term','fbclid','ttclid'];
  let attribution = {};
  try { attribution = JSON.parse(sessionStorage.getItem(`landing-attribution:${channel}`) || '{}'); } catch {}
  for (const key of keys) if (query.get(key)) attribution[key] = query.get(key).slice(0,200);
  try { sessionStorage.setItem(`landing-attribution:${channel}`,JSON.stringify(attribution)); } catch {}
  window.landingAttribution = attribution;
  // Speed: third-party scripts (Meta, TikTok, Google, Clarity) load right after the page is shown — on the
  // visitor's first touch/scroll/click, or when the browser is idle after load (max ~2.5s). Their command
  // queues (fbq/ttq/gtag/clarity stubs) are created immediately, so no event is lost while waiting.
  const thirdPartyQueue=[]; let thirdPartyGo=false;
  const releaseThirdParty=()=>{ if(thirdPartyGo)return; thirdPartyGo=true; thirdPartyQueue.splice(0).forEach(fn=>{try{fn()}catch(_){}}); };
  const whenReady=fn=>{ thirdPartyGo ? fn() : thirdPartyQueue.push(fn); };
  ['pointerdown','keydown','touchstart','scroll'].forEach(ev=>addEventListener(ev,releaseThirdParty,{once:true,passive:true}));
  const idle=()=>('requestIdleCallback' in window)?requestIdleCallback(releaseThirdParty,{timeout:1500}):setTimeout(releaseThirdParty,1200);
  if(document.readyState==='complete') idle(); else addEventListener('load',idle,{once:true});
  window.landingNewEventId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

  if (mode === 'gtm' && /^GTM-[A-Z0-9]+$/.test(String(m.gtmId || ''))) {
    window.dataLayer.push({'gtm.start':Date.now(),event:'gtm.js'});
    const script=document.createElement('script'); script.async=true;
    script.src=`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(m.gtmId)}`;
    whenReady(()=>document.head.appendChild(script));
  }
  const ga4Ready = mode === 'direct' && /^G-[A-Z0-9]+$/.test(String(m.ga4MeasurementId || ''));
  // Google Ads conversion tracking shares the same gtag.js loader as GA4 — gtag.js is
  // fetched once (whichever ID triggers it) and each valid ID gets its own 'config' call.
  const googleAdsReady = mode === 'direct'
    && /^AW-\d+$/.test(String(m.googleAdsConversionId || ''))
    && /^[A-Za-z0-9_-]{6,25}$/.test(String(m.googleAdsConversionLabel || ''));
  if (ga4Ready || googleAdsReady) {
    window.gtag = window.gtag || function(){window.dataLayer.push(arguments);};
    const script=document.createElement('script'); script.async=true;
    script.src=`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4Ready ? m.ga4MeasurementId : m.googleAdsConversionId)}`;
    whenReady(()=>document.head.appendChild(script));
    window.gtag('js',new Date());
    if (ga4Ready) window.gtag('config',m.ga4MeasurementId);
    if (googleAdsReady) window.gtag('config',m.googleAdsConversionId);
  }
  const clarityReady = /^[a-z0-9]{6,20}$/i.test(String(m.clarityId || ''));
  if (clarityReady) {
    (function(win,doc,tag,src,id){
      win[tag]=win[tag]||function(){(win[tag].q=win[tag].q||[]).push(arguments);};
      const s=doc.createElement(src); s.async=1; s.src='https://www.clarity.ms/tag/'+id;
      whenReady(()=>{ const first=doc.getElementsByTagName(src)[0]; first.parentNode.insertBefore(s,first); });
    })(window,document,'clarity','script',m.clarityId);
  }
  // MA_META_OFF: Meta tracking is switched off in the admin panel (set by muslimabaya.com's Worker).
  if (mode === 'direct' && !window.MA_META_OFF && /^\d{5,25}$/.test(String(m.metaPixelId || ''))) {
    window.fbq=window.fbq||function(){if(window.fbq.callMethod)window.fbq.callMethod.apply(window.fbq,arguments);else window.fbq.queue.push(arguments);};
    window.fbq.queue=window.fbq.queue||[]; window.fbq.loaded=true; window.fbq.version='2.0';
    const script=document.createElement('script');script.async=true;script.src='https://connect.facebook.net/en_US/fbevents.js';whenReady(()=>document.head.appendChild(script));
    window.fbq('init',m.metaPixelId);window.fbq('track','PageView');
  }
  const tiktokReady = mode === 'direct' && /^[A-Z0-9]{10,30}$/i.test(String(m.tiktokPixelId || ''));
  if (tiktokReady) {
    // TikTok's events.js looks the queue up by this name; without it the script throws and no event is sent.
    window.TiktokAnalyticsObject = 'ttq';
    const ttq = window.ttq = window.ttq || [];
    ttq.methods = ['page','track','identify','instances','debug','on','off','once','ready','alias','group','enableCookie','disableCookie'];
    ttq.setAndDefer = (queue,method) => { queue[method] = (...args) => queue.push([method,...args]); };
    for (const method of ttq.methods) ttq.setAndDefer(ttq,method);
    ttq.instance = id => { const queue = ttq._i[id] || []; for (const method of ttq.methods) ttq.setAndDefer(queue,method); return queue; };
    ttq.load = (id,options) => {
      const url = 'https://analytics.tiktok.com/i18n/pixel/events.js';
      ttq._i = ttq._i || {}; ttq._i[id] = []; ttq._i[id]._u = url;
      ttq._t = ttq._t || {}; ttq._t[id] = Date.now();
      ttq._o = ttq._o || {}; ttq._o[id] = options || {};
      const script = document.createElement('script'); script.async = true;
      script.src = `${url}?sdkid=${encodeURIComponent(id)}&lib=ttq`;
      whenReady(()=>document.head.appendChild(script));
    };
    ttq.load(m.tiktokPixelId); ttq.page();
  }
  const metaEvents={view_item:'ViewContent',add_to_cart:'AddToCart',begin_checkout:'InitiateCheckout',contact:'Contact',generate_lead:'Lead',purchase:'Purchase'};
  const tiktokEvents={view_item:'ViewContent',add_to_cart:'AddToCart',begin_checkout:'InitiateCheckout',contact:'Contact',generate_lead:'SubmitForm',purchase:'CompletePayment'};
  const ga4Events={view_item:'view_item',add_to_cart:'add_to_cart',begin_checkout:'begin_checkout',contact:'contact',generate_lead:'generate_lead',purchase:'purchase'};
  window.trackLandingEvent=(name,detail={})=>{
    // Never send name, phone, address, or raw form contents to ad tags.
    const event={event:name,currency:'BDT',value:Number(detail.value)||0,items:detail.items||[],event_id:detail.event_id||window.landingNewEventId(),brand:c.brand?.name||''};
    window.dataLayer.push(event);
    if(mode==='direct' && window.fbq && metaEvents[name]) {
      const params={currency:'BDT',value:event.value,content_ids:event.items.map(i=>i.item_id),content_type:'product'};
      window.fbq('track',metaEvents[name],params,{eventID:event.event_id});
    }
    if (tiktokReady && tiktokEvents[name]) {
      window.ttq.track(tiktokEvents[name],{currency:'BDT',value:event.value,content_type:'product',content_ids:event.items.map(i=>i.item_id),contents:event.items.map(i=>({content_id:i.item_id,content_name:i.item_name,quantity:i.quantity,price:i.price}))},{event_id:event.event_id});
    }
    if (ga4Ready && ga4Events[name] && !(name === 'generate_lead' && m.ga4LeadViaServer)) window.gtag('event',ga4Events[name],{currency:'BDT',value:event.value,items:event.items,event_id:event.event_id,transaction_id:event.event_id});
    // Google Ads conversion — separate from the GA4 config above, fires only for 'purchase'
    // (Ads conversion actions are usually tied to a single specific action, not every event).
    if (googleAdsReady && name === 'purchase') {
      window.gtag('event','conversion',{send_to:`${m.googleAdsConversionId}/${m.googleAdsConversionLabel}`,value:event.value,currency:'BDT',transaction_id:event.event_id});
    }
    return event.event_id;
  };
  const isThanks=/\/thank-you(?:\.html)?$/.test(location.pathname);
  // Visitors for the shop's admin panel (Landing Page Analytics): a random browser ID and the ad's name, nothing else.
  if (!isThanks && location.hostname === 'shop.muslimabaya.com') {
    try {
      let id = localStorage.getItem('ma_lp_visitor') || '';
      if (!/^v\.[a-z0-9]{8,40}$/.test(id)) { id = 'v.' + Math.random().toString(36).slice(2,12) + Date.now().toString(36); localStorage.setItem('ma_lp_visitor', id); }
      fetch('https://muslimabaya.com/api/landing-visit', { method:'POST', keepalive:true, body:JSON.stringify({ page:'shop', visitor:id, source:attribution.utm_source || (attribution.fbclid ? 'facebook' : ''), campaign:attribution.utm_campaign || '' }) }).catch(()=>{});
    } catch {}
  }
  window.dataLayer.push({event:'landing_page_view',brand:c.brand?.name||'',page_type:isThanks?'order_received':'landing'});
  if (isThanks) {
    try {
      const pending=JSON.parse(sessionStorage.getItem(pendingKey)||'null');
      sessionStorage.removeItem(pendingKey);
      if(pending && Date.now()-pending.time<10*60*1000 && pending.value>0 && ['apps-script'].includes(pending.orderMode)) {
        window.trackLandingEvent('generate_lead',{value:pending.value,items:pending.items,event_id:pending.event_id});
        // Purchase is browser-only right now — the Worker's server-side CAPI call (see
        // _worker.js) only ever sends 'Lead', so there is no matching server event to
        // dedupe this against yet; it gets its own event_id rather than reusing the
        // Lead one. See the firePurchaseOnOrderSubmit comment in config.js for why this
        // fires at order-submission time rather than after the order is confirmed.
        if (m.firePurchaseOnOrderSubmit === true) {
          window.trackLandingEvent('purchase',{value:pending.value,items:pending.items});
        }
      }
    } catch { try { sessionStorage.removeItem(pendingKey); } catch {} }
  }
  window.landingPendingKey=pendingKey;
})();

;

/* app.js */
(() => {
  'use strict';
  const c = window.LANDING_CONFIG;
  const $ = id => document.getElementById(id);
  const text = (id, value) => { $(id).textContent = value ?? ''; };
  const money = value => '৳' + new Intl.NumberFormat('bn-BD').format(value);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const inch = size => /^[\d.]+$/.test(size) ? size + '″' : size;
  const freshFbc = raw => {
    const value = String(raw || ''), match = /^fb\.\d\.(\d{13})\.[A-Za-z0-9_-]{10,500}$/.exec(value);
    if (!match) return '';
    const age = Date.now() - Number(match[1]);
    return age >= 0 && age <= 90 * 24 * 60 * 60 * 1000 ? value : '';
  };
  const products = c?.products || [], areas = c?.deliveryAreas || [];
  if (!products.length || !areas.length || !c.hero?.images?.length || new Set(products.map(p => p.id)).size !== products.length || products.some(p => !/^[a-z0-9-]+$/.test(p.id) || !Number.isFinite(p.price) || p.price < 0) || areas.some(a => !/^[a-z0-9-]+$/.test(a.id) || !Number.isFinite(a.charge) || a.charge < 0)) {
    console.error('config.js: পণ্য, ছবি, ID ও ডেলিভারি সেটিংস যাচাই করুন');
    document.body.textContent = 'পেজের সেটিংসে সমস্যা হয়েছে। অনুগ্রহ করে যোগাযোগ করুন।';
    return;
  }
  document.title = c.brand.pageTitle;
  text('galleryBrand',c.brand.name.toUpperCase()); text('footerBrand',c.brand.name.toUpperCase());
  document.querySelector('meta[name="description"]').content = c.brand.description;
  const selected = Object.fromEntries(products.map(p => [p.id, { active: false, qty: 1, size: '', variant: p.variants?.[0]?.id || '' }]));
  const visibility=c.sectionVisibility||{}; const hide=(sel,off)=>{const el=document.querySelector(sel);if(el&&off===false)el.hidden=true}; hide('.feature',visibility.features);hide('#countdown',visibility.countdown);hide('#reviews',visibility.reviews);hide('#products',visibility.products);hide('#orderForm',visibility.order);
  const DRAFT_KEY=`order-draft:${c.brand.name}`, DUP_KEY=`order-duplicate:${c.brand.name}`, LAST_REF_KEY=`order-last-ref:${c.brand.name}`;
  let orderPageTime = Date.now(), submitting = false;
  const bnDigits='০১২৩৪৫৬৭৮৯';
  const normalizePhone=value=>{ let v=String(value||'').trim().replace(/[০-৯]/g,d=>String(bnDigits.indexOf(d))).replace(/[^\d+]/g,''); if(v.startsWith('+880'))v='0'+v.slice(4); else if(v.startsWith('880'))v='0'+v.slice(3); return v.slice(0,11); };
  const productInStock=p=>p.inStock!==false;
  const variantFor=p=>p.variants?.find(v=>v.id===selected[p.id]?.variant)||p.variants?.[0]||null;
  const priceFor=p=>Number(variantFor(p)?.price ?? p.price)||0,wasFor=p=>{const r=Number(variantFor(p)?.regularPrice ?? p.regularPrice)||0;return r>priceFor(p)?r:0},showPrice=(el,p)=>{if(!el)return;el.textContent=money(priceFor(p));const w=wasFor(p);el.dataset.was=w?money(w):''};
  const stockMapFor=p=>variantFor(p)?.stockBySize||p.stockBySize;
  const sizeInStock=(p,size)=>!stockMapFor(p) || stockMapFor(p)[size]!==false && Number(stockMapFor(p)[size])!==0;
  const maxQtyFor=(p,size)=>{ const base=Math.max(1,Math.floor(Number(p.maxQty)||5)); const sv=stockMapFor(p)?.[size]; return typeof sv==='number' && Number.isFinite(sv) && sv>0 ? Math.min(base,Math.floor(sv)) : base; };
  const track = (name,detail) => window.trackLandingEvent?.(name,detail);
  // Ads see the same product ID as on muslimabaya.com.
  const trackId = p => p.catalogId || p.id;
  const trackingItems = () => products.filter(p=>selected[p.id].active).map(p=>({item_id:trackId(p),item_name:p.name,price:priceFor(p),quantity:selected[p.id].qty}));
  const displaySrc = src => /^images\/black(?:-1|[2-7])?\.webp$/.test(src) ? src.replace(/^images\//, 'images/display/') : src;
  let galleryVisible = true, reviewsVisible = !('IntersectionObserver' in window);
  let photoIndex = 0, orderText = '', autoTimer, imageChange = 0;
  const galleryStyle = ['classic','glass','glass3d'].includes(c.hero.galleryStyle) ? c.hero.galleryStyle : 'glass3d';
  $('gallery').dataset.galleryStyle = galleryStyle;
  function showImage(index) {
    photoIndex = (index + c.hero.images.length) % c.hero.images.length;
    const nextSrc = displaySrc(c.hero.images[photoIndex]), change = ++imageChange;
    const main = $('mainImage'), stage = $('photoStage');
    const next = new Image(); next.src = nextSrc;
    const commit = () => {
      if (change !== imageChange) return;
      stage.querySelector('.photo-ghost')?.remove();
      if (main.getAttribute('src') !== nextSrc && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const ghost = main.cloneNode(); ghost.removeAttribute('id'); ghost.className = 'photo-ghost'; ghost.alt = ''; ghost.setAttribute('aria-hidden','true'); stage.insertBefore(ghost, main.nextSibling);
        main.src = nextSrc;
        requestAnimationFrame(() => requestAnimationFrame(() => ghost.classList.add('leaving')));
        setTimeout(() => ghost.remove(), 480);
      } else main.src = nextSrc;
    };
    if (next.complete) commit(); else { next.onload = commit; next.onerror = commit; }
    $('gallery').style.setProperty('--previous-photo', `url("${thumbSrc(c.hero.images[(photoIndex - 1 + c.hero.images.length) % c.hero.images.length])}")`);
    $('gallery').style.setProperty('--next-photo', `url("${thumbSrc(c.hero.images[(photoIndex + 1) % c.hero.images.length])}")`);
    const prevSrc=c.hero.images[(photoIndex-1+c.hero.images.length)%c.hero.images.length], sideNextSrc=c.hero.images[(photoIndex+1)%c.hero.images.length];
    if ($('glassPrev')) $('glassPrev').style.backgroundImage=`linear-gradient(#10251c22,#10251c22),url("${thumbSrc(prevSrc)}")`;
    if ($('glassNext')) $('glassNext').style.backgroundImage=`linear-gradient(#10251c22,#10251c22),url("${thumbSrc(sideNextSrc)}")`;
    $('photoStage').classList.remove('gallery-pop'); void $('photoStage').offsetWidth; $('photoStage').classList.add('gallery-pop');
    $('thumbList').querySelectorAll('button').forEach((b, i) => { b.classList.toggle('active', i === photoIndex); b.setAttribute('aria-pressed', String(i === photoIndex)); });
    text('galleryCounter', `${String(photoIndex + 1).padStart(2,'0')} / ${String(c.hero.images.length).padStart(2,'0')}`);
    const active = $('thumbList').querySelectorAll('button')[photoIndex], list = $('thumbList');
    if (active) list.scrollTo({left:list.scrollLeft+active.getBoundingClientRect().left-list.getBoundingClientRect().left-list.clientWidth/2+active.clientWidth/2,behavior:'smooth'});
    const progress = $('galleryProgress'); progress.classList.remove('running'); void progress.offsetWidth;
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) { progress.style.animationDuration = (Math.max(2500, Number(c.hero.galleryInterval) || 5000) / 1000) + 's'; progress.classList.add('running'); }
    startAuto();
  }
  function stopAuto() { clearInterval(autoTimer); autoTimer = undefined; $('galleryProgress').classList.remove('running'); }
  // Speed: the slider starts only after the page has loaded and settled, so the first photo is painted once and
  // stays the main (LCP) element instead of being redrawn by the first slide change.
  let autoReady=false; const armAuto=()=>setTimeout(()=>{autoReady=true;startAuto();},3500);
  if(document.readyState==='complete') armAuto(); else addEventListener('load',armAuto,{once:true});
  function startAuto() { clearInterval(autoTimer); if (!autoReady || !galleryVisible || $('productLightbox')?.hidden === false || c.hero.images.length < 2 || document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches || $('photoStage').matches(':hover,:focus-within')) return; if(c.hero.galleryAutoPlay===false)return; autoTimer = setInterval(() => showImage(photoIndex + 1), Math.max(2500,Number(c.hero.galleryInterval)||5000)); }
  if ('IntersectionObserver' in window) {
    const visibilityObserver = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.target === $('gallery')) { galleryVisible = entry.isIntersecting; galleryVisible ? startAuto() : stopAuto(); }
      else { reviewsVisible = entry.isIntersecting; reviewsVisible ? startReviewAuto() : stopReviewAuto(); }
    }), {threshold:0.05});
    visibilityObserver.observe($('gallery')); visibilityObserver.observe($('reviews'));
  }
  $('mainImage').alt = c.hero.imageAlt || products[0].name;
  // The thumbnail strip only ever shows these at 64x76 CSS px — serving the full
  // gallery-resolution file (900px+ wide) for every thumb was ~120KB x 8 images for
  // something displayed at postage-stamp size. images/thumb/<file> is a pre-sized
  // ~190px-wide copy of the same file; onerror falls back to the full image so a
  // future gallery image added without a matching thumb still shows something.
  const thumbSrc = src => /^images\/black(?:-1|[2-7])?\.webp$/.test(src) ? src.replace(/^images\//, 'images/thumb/') : src;
  $('thumbList').innerHTML = c.hero.images.map((src, i) => `<button type="button" class="thumb" data-photo="${i}" aria-label="ছবি ${i+1}"><img src="${escape(thumbSrc(src))}" data-fallback="${escape(src)}" alt="" width="64" height="76" loading="lazy" decoding="async"></button>`).join('');
  $('thumbList').querySelectorAll('img').forEach(img => img.addEventListener('error', () => { img.src = img.dataset.fallback; }, {once:true}));
  $('thumbList').onclick = e => { const b = e.target.closest('[data-photo]'); if (b) showImage(Number(b.dataset.photo)); };
  $('prev').onclick = () => showImage(photoIndex - 1); $('next').onclick = () => showImage(photoIndex + 1); if($('glassPrev')) $('glassPrev').onclick=()=>showImage(photoIndex-1); if($('glassNext')) $('glassNext').onclick=()=>showImage(photoIndex+1); showImage(0);
  $('photoStage').addEventListener('mouseenter', stopAuto); $('photoStage').addEventListener('mouseleave', startAuto);
  $('photoStage').addEventListener('focusin', stopAuto); $('photoStage').addEventListener('focusout', () => setTimeout(startAuto, 0));
  document.addEventListener('visibilitychange', () => document.hidden ? stopAuto() : startAuto());
  let touchX = 0, touchY = 0, swipeStart = false;
  $('photoStage').addEventListener('touchstart', e => {
    swipeStart = e.touches.length === 1 && !e.target.closest('button');
    if (swipeStart) { touchX = e.touches[0].clientX; touchY = e.touches[0].clientY; }
  }, {passive:true});
  $('photoStage').addEventListener('touchend', e => {
    if (!swipeStart || !e.changedTouches.length) return;
    swipeStart = false;
    const dx = e.changedTouches[0].clientX - touchX, dy = e.changedTouches[0].clientY - touchY;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) showImage(photoIndex + (dx < 0 ? 1 : -1));
  }, {passive:true});
  $('photoStage').addEventListener('touchcancel', () => { swipeStart = false; }, {passive:true});
  // PRO fullscreen viewer: swipe + double-click/tap zoom, no dependency.
  const lightbox=$('productLightbox'), lbImg=$('lightboxImage'), lbView=$('lightboxViewport'); let lbZoom=false, lbTouchX=0, lastTap=0;
  function syncLightbox(){ if(!lbImg)return; lbImg.src=c.hero.images[photoIndex]; lbImg.alt=c.hero.imageAlt||products[0].name; lbImg.classList.toggle('is-zoomed',lbZoom); }
  function openLightbox(){ if(c.hero.galleryLightbox===false)return; stopAuto(); lbZoom=false; syncLightbox(); lightbox.hidden=false; lightbox.setAttribute('aria-hidden','false'); document.body.classList.add('lightbox-open'); $('closeLightbox').focus(); }
  function closeLightbox(){ lightbox.hidden=true; lightbox.setAttribute('aria-hidden','true'); document.body.classList.remove('lightbox-open'); lbZoom=false; startAuto(); $('openLightbox')?.focus(); }
  function lbStep(n){ lbZoom=false; showImage(photoIndex+n); syncLightbox(); }
  if(c.hero.galleryLightbox===false && $('openLightbox')) $('openLightbox').hidden=true;
  $('openLightbox')?.addEventListener('click',openLightbox); $('mainImage').addEventListener('dblclick',openLightbox);
  $('closeLightbox')?.addEventListener('click',closeLightbox); $('lightboxPrev')?.addEventListener('click',()=>lbStep(-1)); $('lightboxNext')?.addEventListener('click',()=>lbStep(1));
  lightbox?.addEventListener('click',e=>{if(e.target===lightbox)closeLightbox();});
  lbView?.addEventListener('dblclick',()=>{if(c.hero.galleryZoom===false)return;lbZoom=!lbZoom;syncLightbox();});
  lbView?.addEventListener('touchstart',e=>{lbTouchX=e.changedTouches[0].screenX; const now=Date.now(); if(now-lastTap<320 && c.hero.galleryZoom!==false){lbZoom=!lbZoom;syncLightbox();} lastTap=now;},{passive:true});
  lbView?.addEventListener('touchend',e=>{if(lbZoom)return;const d=e.changedTouches[0].screenX-lbTouchX;if(Math.abs(d)>45)lbStep(d<0?1:-1);},{passive:true});
  document.addEventListener('keydown',e=>{if(lightbox?.hidden!==false)return;if(e.key==='Tab'){const buttons=[...lightbox.querySelectorAll('button')];const first=buttons[0],last=buttons[buttons.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}if(e.key==='Escape')closeLightbox();if(e.key==='ArrowLeft')lbStep(-1);if(e.key==='ArrowRight')lbStep(1);});
  if(c.hero.gallerySidePreview===false){$('glassPrev')?.remove();$('glassNext')?.remove();}

  text('badge', c.hero.badge); $('badge').hidden = !c.hero.badge;
  text('announcementText', c.hero.announcement || 'এক টাকাও অগ্রিম নয় • ক্যাশ অন ডেলিভারি');
  showPrice($('priceBadge'), products[0]); text('offerNote', c.hero.offerNote); $('offerNote').hidden = !c.hero.offerNote;
  text('heroCaption', c.hero.caption); text('heroCta', c.hero.buttonText);
  const s = c.sections;
  text('featureTitle', s.featuresTitle); $('featureList').innerHTML = (s.features || []).map(f => `<li>${escape(f)}</li>`).join('');
  for (const id of ['contactTitle','contactCaption','productsTitle','orderTitle']) text(id, s[id]);
  text('contactPhone', c.brand.phone ? c.brand.phone : s.contactButton);
  if (c.brand.phone) $('contactLink').href = 'tel:' + c.brand.phone.replace(/[^\d+]/g, '');
  const contactWa = String(c.order.whatsappNumber || '').replace(/\D/g,'');
  if (/^\d{11,15}$/.test(contactWa)) {
    $('contactWhatsapp').href = `https://wa.me/${contactWa}?text=${encodeURIComponent(`আসসালামু আলাইকুম। ${c.brand.name}-এর পণ্য অর্ডার করতে সহায়তা চাই।`)}`;
    $('contactWhatsapp').addEventListener('click', () => track('contact',{value:0,items:trackingItems()}));
  } else $('contactWhatsapp').hidden = true;
  const fixedEnd = c.hero.offerEndsAt && Number.isFinite(Date.parse(c.hero.offerEndsAt)) ? Date.parse(c.hero.offerEndsAt) : 0;
  const sessionDuration = 0; // শুধুমাত্র প্রকৃত offerEndsAt থাকলেই countdown দেখানো হবে
  let timerTarget = fixedEnd;
  if (!fixedEnd && sessionDuration) {
    const key = `order-visit-timer:${c.brand.name}`;
    try {
      const saved = Number(sessionStorage.getItem(key));
      timerTarget = saved > 0 ? saved : Date.now() + sessionDuration;
      if (!saved) sessionStorage.setItem(key,String(timerTarget));
    } catch { timerTarget = Date.now() + sessionDuration; }
  }
  if (timerTarget) {
    if (fixedEnd) { text('timerTitle','অফার শেষ হতে বাকি'); text('timerIntro','নির্ধারিত শেষ সময় পর্যন্ত কাউন্টডাউন'); }
    else { text('timerTitle','পছন্দের সেটটি বেছে নিন'); text('timerIntro','এই পেজে আপনার ভিজিটের সময়'); }
    const tick = () => {
      const left = Math.max(0,timerTarget-Date.now());
      text('timerDays',String(Math.floor(left/86400000)).padStart(2,'0'));
      text('timerHours',String(Math.floor(left/3600000)%24).padStart(2,'0'));
      text('timerMinutes',String(Math.floor(left/60000)%60).padStart(2,'0'));
      text('timerSeconds',String(Math.floor(left/1000)%60).padStart(2,'0'));
      if (!left) { clearInterval(timerInterval); text('timerIntro',fixedEnd ? 'নির্ধারিত অফারের সময় শেষ হয়েছে' : 'সময় শেষ হলেও স্বাভাবিকভাবে অর্ডার করতে পারবেন'); }
    };
    const timerInterval=setInterval(tick,1000); tick();
  } else $('countdown').hidden=true;
  const reviews = Array.isArray(c.reviews) ? c.reviews.filter(r => r.image) : [];
  $('reviewEmpty').hidden = reviews.length > 0; $('reviewControls').hidden = reviews.length < 2;
  $('reviewList').innerHTML = reviews.map((r,i) => `<article class="review-card"><button type="button" data-review="${i}" aria-label="গ্রাহকের মেসেজ ${i+1} — বড় করে দেখুন"><img src="${escape(r.thumb||r.image)}" alt="${escape(r.alt || 'গ্রাহকের রিভিউ স্ক্রিনশট')}" width="300" height="310" loading="lazy" decoding="async"><span class="review-foot"><span>গ্রাহকের মেসেজ ${i+1}</span><span aria-hidden="true">↗</span></span></button></article>`).join('');
  // Seamless continuous loop: a hidden copy of the cards follows the originals.
  if (reviews.length > 1) { const rl=$('reviewList'); rl.insertAdjacentHTML('beforeend', rl.innerHTML.replace(/<article class="review-card"/g,'<article class="review-card review-clone" aria-hidden="true"')); rl.querySelectorAll('.review-clone button').forEach(b=>b.tabIndex=-1); }
  const reviewPhone = String(c.order.whatsappNumber || '').replace(/\D/g,'');
  if (/^\d{11,15}$/.test(reviewPhone)) $('reviewWhatsapp').href=`https://wa.me/${reviewPhone}?text=${encodeURIComponent('আসসালামু আলাইকুম। আমার কেনাকাটার অভিজ্ঞতা শেয়ার করতে চাই।')}`;
  else $('reviewWhatsapp').hidden=true;
  let activeReview=0, reviewZoomed=false;
  const openReview = i => { if(!reviews.length)return; activeReview=(i+reviews.length)%reviews.length; const r=reviews[activeReview]; $('reviewFull').src=r.image; $('reviewFull').alt=r.alt || 'গ্রাহকের রিভিউ স্ক্রিনশট'; text('reviewLightCount',`${String(activeReview+1).padStart(2,'0')} / ${String(reviews.length).padStart(2,'0')}`); reviewZoomed=false; $('reviewFull').classList.remove('is-zoomed'); $('reviewDialog').showModal(); };
  $('reviewList').onclick = e => { const b=e.target.closest('[data-review]'); if (!b) return; stopReviewAuto(); openReview(Number(b.dataset.review)); };
  $('reviewClose').onclick=()=>$('reviewDialog').close();
  $('reviewDialog').onclick=e=>{ if (e.target===$('reviewDialog')) $('reviewDialog').close(); };
  $('reviewLightPrev').onclick=()=>openReview(activeReview-1); $('reviewLightNext').onclick=()=>openReview(activeReview+1);
  $('reviewZoom').onclick=()=>{reviewZoomed=!reviewZoomed;$('reviewFull').classList.toggle('is-zoomed',reviewZoomed)};
  $('reviewFull').ondblclick=()=>$('reviewZoom').click();
  let reviewMarqueeRAF=0, reviewMarqueeLast=0, reviewMarqueePos=0, reviewMarqueePausedUntil=0, reviewLastMove=0, reviewLastTarget=0;
  const reviewSetWidth = () => { const cards=$('reviewList').querySelectorAll('.review-card'); return reviews.length>1 && cards.length>reviews.length ? cards[reviews.length].offsetLeft-cards[0].offsetLeft : 0; };
  const reviewNearest = () => { const list=$('reviewList'), cards=[...list.querySelectorAll('.review-card')]; if(!cards.length)return 0; const center=list.scrollLeft+list.clientWidth/2; let best=0,dist=Infinity; cards.forEach((card,i)=>{const d=Math.abs(card.offsetLeft+card.offsetWidth/2-center);if(d<dist){dist=d;best=i}}); return best; };
  const reviewPosition = () => reviews.length ? reviewNearest()%reviews.length : 0;
  const moveReview = step => {
    const list=$('reviewList'), cards=[...list.querySelectorAll('.review-card')];
    if (!cards.length) return;
    pauseReviewMarquee(4000);
    const w=reviewSetWidth(), now=performance.now(); let next=(now-reviewLastMove<700 ? reviewLastTarget : reviewNearest())+step; reviewLastMove=now;
    // Jump invisibly between the identical original/copy halves so the loop never hits an edge.
    if (w && next < 0) { list.scrollLeft += w; next += reviews.length; }
    if (w && next >= cards.length) { list.scrollLeft -= w; next -= reviews.length; }
    next=Math.max(0,Math.min(cards.length-1,next));
    reviewLastTarget=next; const card=cards[next];
    // Horizontal-only movement. scrollIntoView can move the whole document vertically.
    const target=card.offsetLeft - (list.clientWidth-card.offsetWidth)/2;
    list.scrollTo({left:Math.max(0,target),behavior:'smooth'});
  };
  $('reviewPrev').onclick=()=>moveReview(-1); $('reviewNext').onclick=()=>moveReview(1);
  const updateReviewCount=()=>{
    const pos=reviews.length ? Math.max(0,Math.min(reviews.length-1,reviewPosition())) : 0; activeReview=pos;
    text('reviewCount',reviews.length ? `${String(pos+1).padStart(2,'0')}  OF  ${String(reviews.length).padStart(2,'0')}` : '');
    const cards=[...$('reviewList').querySelectorAll('.review-card')];
    cards.forEach((card,i)=>{ const d=i-pos; card.classList.toggle('is-active',d===0); card.classList.toggle('is-prev',d===-1); card.classList.toggle('is-next',d===1); card.classList.toggle('is-far',Math.abs(d)>1); card.style.setProperty('--review-distance',String(Math.min(3,Math.abs(d)))); });
    const bar=$('reviewProgressBar'); if(bar) bar.style.width=reviews.length ? `${((pos+1)/reviews.length)*100}%` : '0%';
  };
  let reviewScrollRAF;
  $('reviewList').addEventListener('scroll',()=>{cancelAnimationFrame(reviewScrollRAF);reviewScrollRAF=requestAnimationFrame(()=>{const l=$('reviewList'),w=reviewSetWidth();if(w&&!reviewMarqueeRAF&&l.scrollLeft>=w+2)l.scrollLeft-=w;updateReviewCount();})},{passive:true}); updateReviewCount();
  $('reviewList').addEventListener('wheel',e=>{if(Math.abs(e.deltaY)>Math.abs(e.deltaX)){e.preventDefault();$('reviewList').scrollBy({left:e.deltaY*.8,behavior:'auto'});stopReviewAuto();}}, {passive:false});
  document.addEventListener('keydown',e=>{if(!$('reviewDialog').open)return;if(e.key==='ArrowLeft')openReview(activeReview-1);if(e.key==='ArrowRight')openReview(activeReview+1);if(e.key==='Escape')$('reviewDialog').close();});
  if ('IntersectionObserver' in window) {
    const seen=new Set(); const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{
      if(!entry.isIntersecting)return; const p=products.find(x=>x.id===entry.target.dataset.product);
      if(p && !seen.has(p.id)){seen.add(p.id);track('view_item',{value:priceFor(p),items:[{item_id:trackId(p),item_name:p.name,price:priceFor(p),quantity:1}]});observer.unobserve(entry.target);}
    }),{threshold:.45});
    requestAnimationFrame(()=>document.querySelectorAll('#productList [data-product]').forEach(card=>observer.observe(card)));
  }
  // Continuous, smooth movement (requestAnimationFrame) instead of jumping one card every few seconds.
  // Pauses on hover/touch/focus, while the lightbox is open, off-screen, in a hidden tab, or for reduced motion.
  const REVIEW_SPEED = Math.max(10, Math.min(120, Number(c.reviewsSpeed) || 32)); // pixels per second
  function reviewMarqueeTick(t){
    reviewMarqueeRAF=requestAnimationFrame(reviewMarqueeTick);
    const list=$('reviewList');
    if(!reviewMarqueeLast || t<reviewMarqueePausedUntil){ reviewMarqueeLast=t; reviewMarqueePos=list.scrollLeft; return; }
    const dt=Math.min(64,t-reviewMarqueeLast); reviewMarqueeLast=t;
    reviewMarqueePos+=REVIEW_SPEED*dt/1000;
    const w=reviewSetWidth(); if(w && reviewMarqueePos>=w) reviewMarqueePos-=w;
    list.scrollLeft=reviewMarqueePos;
  }
  function pauseReviewMarquee(ms){ reviewMarqueePausedUntil=performance.now()+ms; }
  function stopReviewAuto(){ cancelAnimationFrame(reviewMarqueeRAF); reviewMarqueeRAF=0; $('reviewList').classList.remove('is-marquee'); }
  function startReviewAuto(){ stopReviewAuto(); if(!reviewsVisible || reviews.length<2 || document.hidden || $('reviewDialog').open || window.matchMedia('(prefers-reduced-motion: reduce)').matches || $('reviews').matches(':hover,:focus-within')) return; $('reviewList').classList.add('is-marquee'); reviewMarqueeLast=0; reviewMarqueeRAF=requestAnimationFrame(reviewMarqueeTick); }
  $('reviews').addEventListener('mouseenter',stopReviewAuto); $('reviews').addEventListener('mouseleave',startReviewAuto);
  $('reviews').addEventListener('focusin',stopReviewAuto); $('reviews').addEventListener('focusout',()=>setTimeout(startReviewAuto,0));
  $('reviewDialog').addEventListener('close',startReviewAuto);
  $('reviewList').addEventListener('pointerdown',stopReviewAuto);
  $('reviewList').addEventListener('pointerup',()=>setTimeout(startReviewAuto,1200));
  document.addEventListener('visibilitychange',()=>document.hidden?stopReviewAuto():startReviewAuto()); startReviewAuto();
  $('productList').innerHTML = products.map(p => `<article class="product${productInStock(p)?'':' out-of-stock'}" data-product="${p.id}"><input class="product-check" type="checkbox" id="p-${p.id}" aria-label="${escape(p.name)} নির্বাচন" ${productInStock(p)?'':'disabled'}><label class="product-head" for="p-${p.id}"><span class="product-copy"><span class="product-eyebrow">${escape(c.brand.name.toUpperCase())} COLLECTION</span><strong class="product-name">${escape(p.name)}</strong><span class="product-details">${escape(p.details)}</span><span class="sale" data-product-price data-was="${wasFor(p)?money(wasFor(p)):''}">${money(priceFor(p))}</span><span class="stock-status">${productInStock(p)?'✓ স্টকে আছে':'স্টক শেষ'}</span><span class="select-action"><span class="select-icon" aria-hidden="true">✓</span><span class="select-label">${productInStock(p)?'এই পণ্যটি বেছে নিন':'বর্তমানে পাওয়া যাচ্ছে না'}</span><span aria-hidden="true">↗</span></span></span><img src="${escape(displaySrc(p.image))}" alt="${escape(p.name)}" width="118" height="190" loading="lazy" decoding="async"></label><div class="choices">${p.variants?.length>1 ? `<div class="variant-label">কালার / ভ্যারিয়েন্ট</div><div class="variant-row">${p.variants.map((v,vi)=>`<button type="button" class="variant-chip ${vi===0?'active':''}" data-variant="${escape(v.id)}"><span class="variant-swatch" style="background:${escape(v.swatch||'#777')}"></span>${escape(v.name||v.id)}</button>`).join('')}</div>`:''}${p.sizes?.length ? `<div class="choice-label">আপনার সাইজ</div><div class="size-row">${p.sizes.map(size => `<button type="button" data-size="${escape(size)}" aria-pressed="false" ${sizeInStock(p,size)?'':`disabled title="স্টক শেষ"`}>${inch(escape(size))}${sizeInStock(p,size)?'':' ✕'}</button>`).join('')}</div>` : ''}<div class="choice-label">পরিমাণ <small>(সর্বোচ্চ ${Math.max(1,Number(p.maxQty)||5)})</small></div><div class="qty"><button type="button" data-step="-1" aria-label="${escape(p.name)} কমান">−</button><span class="quantity">1</span><button type="button" data-step="1" aria-label="${escape(p.name)} বাড়ান">+</button></div></div></article>`).join('');
  $('productList').addEventListener('change', e => { if (e.target.type !== 'checkbox') return; const card = e.target.closest('[data-product]'); selected[card.dataset.product].active = e.target.checked; saveDraft(); card.classList.toggle('selected', e.target.checked); card.querySelector('.select-label').textContent=e.target.checked?'নির্বাচিত হয়েছে':'এই পণ্যটি বেছে নিন'; update(); if(e.target.checked){const p=products.find(x=>x.id===card.dataset.product);track('add_to_cart',{value:priceFor(p),items:[{item_id:trackId(p),item_name:p.name,price:priceFor(p),quantity:1}]});} });
  $('productList').addEventListener('click', e => {
    const b = e.target.closest('button'), card = b?.closest('[data-product]'); if (!card) return;
    const item = selected[card.dataset.product]; const p=products.find(x=>x.id===card.dataset.product);
    if (b.dataset.variant !== undefined) { item.variant=b.dataset.variant; item.size=''; card.querySelectorAll('[data-variant]').forEach(x=>x.classList.toggle('active',x===b)); const v=variantFor(p); const img=card.querySelector('.product-head img'); if(img&&v?.image)img.src=v.image; const priceEl=card.querySelector('[data-product-price]'); showPrice(priceEl,p); card.querySelectorAll('[data-size]').forEach(x=>{x.classList.remove('active');x.setAttribute('aria-pressed','false');x.disabled=!sizeInStock(p,x.dataset.size);x.title=x.disabled?'স্টক শেষ':'';}); }
    if (b.dataset.size !== undefined && !b.disabled) { item.size = b.dataset.size; card.querySelectorAll('[data-size]').forEach(x => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); }); }
    item.qty = Math.min(maxQtyFor(p,item.size),Math.max(1,item.qty + (b.dataset.step ? Number(b.dataset.step) : 0)));
    card.querySelector('.quantity').textContent = item.qty;
    saveDraft(); update();
  });
  $('deliveryOptions').innerHTML = areas.map(a => `<label class="delivery-option"><input type="radio" name="area_choice" value="${a.id}"><span class="delivery-copy"><span class="delivery-name">${escape(a.label)}</span><span class="delivery-price">ডেলিভারি চার্জ ${money(a.charge)}</span></span><span class="delivery-switch" aria-hidden="true"><span></span></span></label>`).join('');
  $('deliveryOptions').addEventListener('change',()=>{saveDraft();update();});
  const social=$('socialLinks');
  for(const [label,url] of [['Facebook',c.brand.facebookUrl],['TikTok',c.brand.tiktokUrl]]) {
    if(!/^https:\/\//.test(String(url||'')))continue;
    const a=document.createElement('a');a.href=url;a.textContent=label;a.target='_blank';a.rel='noopener noreferrer';social.append(a);
  }
  $('agencyLink').textContent = c.brand.agencyName || c.brand.name;
  if (c.brand.agencyUrl) $('agencyLink').href=c.brand.agencyUrl;
  else $('agencyLink').removeAttribute('href');
  text('submit', c.order.mode === 'whatsapp' ? 'WhatsApp-এ অর্ডার পাঠান' : c.order.mode === 'copy' ? 'অর্ডারের তথ্য প্রস্তুত করুন' : 'অর্ডার কনফার্ম করুন');
  for (const id of ['name','address']) $(id).addEventListener('input',()=>{saveDraft();update();});
  $('phone').addEventListener('input',()=>{ const n=normalizePhone($('phone').value); if(n!==$('phone').value)$('phone').value=n; saveDraft();update(); });
  $('phone').addEventListener('blur',()=>{ $('phone').value=normalizePhone($('phone').value); saveDraft();update(); });
  // Unfinished order: once a valid number is typed, the page's own Worker notes it for the admin. Never blocks the form.
  let startedTimer=0, startedSig='';
  function checkoutStarted(){
    if(submitting || c.order.mode!=='apps-script' || c.order.apiUrl!=='/api/order' || new URLSearchParams(location.search).get('builderPreview')==='1')return;
    const phone=normalizePhone($('phone').value), v=update(); if(!/^01[3-9]\d{8}$/.test(phone) || !v.picked.length || !(v.subtotal>0))return;
    const summary=v.picked.map(p=>`${p.name} x${selected[p.id].qty}`).join(', ').slice(0,200), sig=phone+'|'+summary; if(sig===startedSig)return; startedSig=sig;
    fetch('/api/checkout-started',{method:'POST',body:new URLSearchParams({Phone:phone,Name:$('name').value.trim(),CartSummary:summary,CartValue:String(v.subtotal)}),keepalive:true}).catch(()=>{startedSig='';});
  }
  $('phone').addEventListener('input',()=>{clearTimeout(startedTimer);startedTimer=setTimeout(checkoutStarted,1200);});
  $('phone').addEventListener('blur',checkoutStarted);
  let checkoutTracked=false;
  $('order').addEventListener('focusin',()=>{if(checkoutTracked || !products.some(p=>selected[p.id].active))return;checkoutTracked=true;const v=update();track('begin_checkout',{value:v.total,items:trackingItems()});});
  function update() {
    const picked = products.filter(p => selected[p.id].active);
    const subtotal = picked.reduce((sum,p) => sum+priceFor(p)*selected[p.id].qty, 0);
    const area = areas.find(a => a.id === document.querySelector('[name="area_choice"]:checked')?.value) || null;
    const baseCharge = picked.length && area ? area.charge : 0; const freeAt=Math.max(0,Number(c.order.freeShippingThreshold)||0); const freeQty=Math.max(0,Number(c.order.freeDeliveryQty)||0), pieces=picked.reduce((n,p)=>n+selected[p.id].qty,0); const charge=(freeAt&&subtotal>=freeAt)||(freeQty&&pieces>=freeQty)?0:baseCharge; let discount=0; const code=String($('coupon')?.dataset.applied||'').toUpperCase(); const coupon=(c.order.coupons||[]).find(x=>String(x.code||'').toUpperCase()===code); if(coupon){discount=coupon.type==='percent'?Math.round(subtotal*Math.min(100,Math.max(0,Number(coupon.value)||0))/100):Math.max(0,Number(coupon.value)||0);discount=Math.min(subtotal,discount)}
    $('selectedText').innerHTML = picked.map(p => `${escape(p.name)}${variantFor(p) ? ` - ${escape(variantFor(p).name||variantFor(p).id)}` : ''}${selected[p.id].size ? ` - সাইজ: ${escape(selected[p.id].size)}` : ''} - ${selected[p.id].qty}টি - ${money(priceFor(p)*selected[p.id].qty)}`).join('<br>') || 'কমপক্ষে একটি পণ্য নির্বাচন করুন';
    text('subtotal',money(subtotal)); text('delivery',charge===0&&baseCharge>0?'ফ্রি':money(charge)); if($('discountRow')){$('discountRow').hidden=!discount;text('discount','− '+money(discount))} text('total',money(Math.max(0,subtotal+charge-discount)));
    const missingSize = picked.some(p => p.sizes?.length && (!p.sizes.includes(selected[p.id].size) || !sizeInStock(p,selected[p.id].size)));
    products.forEach(p=>document.querySelector(`[data-product="${p.id}"]`)?.classList.toggle('missing-size',selected[p.id].active && !!p.sizes?.length && !selected[p.id].size));
    const validDetails = $('name').value.trim() && $('address').value.trim() && /^01\d{9}$/.test(normalizePhone($('phone').value));
    const validArea = !!area;
    const validChannel = c.order.mode !== 'whatsapp' || /^\d{11,15}$/.test(c.order.whatsappNumber || '');
    $('submit').disabled = submitting || !picked.length || missingSize || !validDetails || !validArea || !validChannel;
    text('hint', !picked.length ? 'কমপক্ষে একটি পণ্য নির্বাচন করুন' : missingSize ? 'নির্বাচিত পণ্যের সাইজ বেছে নিন' : !validDetails ? 'নাম, ঠিকানা ও সঠিক ফোন নম্বর লিখুন' : !validArea ? 'ডেলিভারি এরিয়া নির্বাচন করুন' : !validChannel ? 'WhatsApp নম্বর সেট করা হয়নি' : c.order.paymentText);
    const qtyCount=picked.reduce((n,p)=>n+selected[p.id].qty,0); text('mobileCartCount',qtyCount?`${qtyCount}টি পণ্য নির্বাচিত`:'পণ্য বাছাই করুন'); text('mobileCartTotal',money(Math.max(0,subtotal+charge-discount)));
    return { picked, subtotal, charge, discount, total: Math.max(0,subtotal+charge-discount), area }; 
  }
  function saveDraft(){ try { const area=document.querySelector('[name="area_choice"]:checked')?.value||''; localStorage.setItem(DRAFT_KEY,JSON.stringify({time:Date.now(),name:$('name').value,address:$('address').value,phone:$('phone').value,area,selected})); } catch {} }
  function restoreDraft(){ try { const d=JSON.parse(localStorage.getItem(DRAFT_KEY)||'null'); if(!d || Date.now()-d.time>7*86400000)return; $('name').value=d.name||''; $('address').value=d.address||''; $('phone').value=normalizePhone(d.phone||''); if(d.area)document.querySelector(`[name="area_choice"][value="${CSS.escape(d.area)}"]`)?.click(); for(const p of products){const saved=d.selected?.[p.id];if(!saved||!productInStock(p))continue;const item=selected[p.id];item.active=!!saved.active;item.variant=(p.variants?.some(v=>v.id===saved.variant)?saved.variant:(p.variants?.[0]?.id||''));item.size=p.sizes?.includes(saved.size)&&sizeInStock(p,saved.size)?(saved.size||''):'';item.qty=Math.min(maxQtyFor(p,item.size),Math.max(1,Math.floor(Number(saved.qty)||1)));const card=document.querySelector(`[data-product="${p.id}"]`);const cb=card?.querySelector('.product-check');if(cb){cb.checked=item.active;card.classList.toggle('selected',item.active);card.querySelector('.select-label').textContent=item.active?'নির্বাচিত হয়েছে':'এই পণ্যটি বেছে নিন';card.querySelector('.quantity').textContent=item.qty;card.querySelectorAll('[data-variant]').forEach(b=>b.classList.toggle('active',b.dataset.variant===item.variant));const variant=variantFor(p);if(variant?.image)card.querySelector('.product-head img').src=variant.image;showPrice(card.querySelector('[data-product-price]'),p);card.querySelectorAll('[data-size]').forEach(b=>{const on=b.dataset.size===item.size;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));b.disabled=!sizeInStock(p,b.dataset.size);b.title=b.disabled?'স্টক শেষ':'';});}} } catch {} }
  if($('applyCoupon')) $('applyCoupon').onclick=()=>{const raw=$('coupon').value.trim().toUpperCase(), found=(c.order.coupons||[]).find(x=>String(x.code||'').toUpperCase()===raw); $('coupon').dataset.applied=found?raw:''; $('couponMessage').textContent=found?'✓ কুপন প্রয়োগ হয়েছে':(raw?'কুপনটি সঠিক নয়':''); $('couponMessage').className='field-help '+(found?'success':'error'); update();};
  $('mobileCartButton').onclick=()=>{ const v=update(); document.querySelector(v.picked.length?'#orderForm':'#products').scrollIntoView({behavior:'smooth',block:'start'}); };
  restoreDraft(); saveDraft();
  const supportNumber = String(c.order.whatsappNumber || '').replace(/\D/g, '');
  if (!/^\d{11,15}$/.test(supportNumber)) $('supportWhatsapp').closest('.support').hidden = true;
  else $('supportWhatsapp').addEventListener('click', () => {
    const v = update();
    const items = v.picked.map(p => `${p.name}${selected[p.id].size ? ` (সাইজ ${inch(selected[p.id].size)})` : ''} × ${selected[p.id].qty}`).join(', ');
    const message = v.picked.length
      ? `আসসালামু আলাইকুম। অর্ডার করতে সহায়তা চাই।\nপণ্য: ${items}\nডেলিভারি এলাকা: ${v.area?.label || 'নির্বাচন করা হয়নি'}\nআনুমানিক মোট: ${money(v.total)}\nঅনুগ্রহ করে অর্ডারটি নিশ্চিত করতে সাহায্য করুন।`
      : `আসসালামু আলাইকুম। ${c.brand.name}-এর পণ্য অর্ডার করতে সহায়তা চাই।`;
    $('supportWhatsapp').href = `https://wa.me/${supportNumber}?text=${encodeURIComponent(message)}`;
    track('contact',{value:v.picked.length?v.total:0,items:trackingItems()});
  });
  // Order "Source" for the admin's ad-source report — same format as the main site (cart-utils.js):
  // "Facebook Ads · <campaign> · <ad>", "TikTok", "Google Ads · <campaign>", "" when direct.
  function landingOrderSource() {
    const a = window.landingAttribution || {};
    const clean = (x, max) => String(x || '').replace(/[\u0000-\u001f\u007f<>"]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[=+\-@]+/, '').slice(0, max);
    const macro = x => x.indexOf('{{') !== -1 || /^__[A-Z_]+__$/.test(x);
    const name = String(a.utm_source || '').trim().toLowerCase();
    let label = '';
    if (name) {
      if (/^(facebook|fb|meta)$/.test(name) || name.indexOf('facebook') === 0) label = 'Facebook';
      else if (/^(instagram|ig)$/.test(name)) label = 'Instagram';
      else if (/^(messenger|msgr|msg)$/.test(name)) label = 'Messenger';
      else if (name === 'an' || name === 'audience_network') label = 'Audience Network';
      else if (/^(whatsapp|wa)$/.test(name)) label = 'WhatsApp';
      else if (name.indexOf('tiktok') === 0) label = 'TikTok';
      else if (name.indexOf('google') === 0) label = 'Google';
      else if (name.indexOf('youtube') === 0) label = 'YouTube';
      else label = clean(a.utm_source, 40);
    }
    let medium = String(a.utm_medium || '').toLowerCase();
    if (!label && a.fbclid) label = 'Facebook';
    if (!label && a.ttclid) { label = 'TikTok'; medium = medium || 'paid'; }
    if (!label && document.referrer) {
      let ref = '';
      try { ref = new URL(document.referrer).hostname.toLowerCase(); } catch {}
      if (ref && ref !== location.hostname.toLowerCase()) {
        if (/(^|\.)(facebook\.com|fb\.com|fb\.me)$/.test(ref)) label = 'Facebook';
        else if (/(^|\.)instagram\.com$/.test(ref)) label = 'Instagram';
        else if (/(^|\.)messenger\.com$/.test(ref)) label = 'Messenger';
        else if (/(^|\.)tiktok\.com$/.test(ref)) label = 'TikTok';
        else if (/(^|\.)google\./.test(ref)) label = 'Google';
        else if (/(^|\.)(youtube\.com|youtu\.be)$/.test(ref)) label = 'YouTube';
      }
    }
    if (!label) return '';
    let campaign = clean(a.utm_campaign, 60); if (macro(campaign)) campaign = '';
    let ad = clean(a.utm_content, 40); if (macro(ad)) ad = '';
    let out = label + (/^(paid|cpc|ppc|ads?|paid_social|paidsocial|social_paid|cpm)/.test(medium) ? ' Ads' : '');
    if (campaign) out += ' · ' + campaign;
    if (ad && campaign) out += ' · ' + ad;
    return clean(out, 100);
  }
  async function submitToAdmin(v, eventId, signature) {
    const trackingSnapshot = trackingItems();
    const apiUrl = String(c.order.apiUrl || '');
    if (apiUrl !== '/api/order' && !/^https:\/\/script\.google\.com\/macros\/s\//.test(apiUrl)) throw new Error('অর্ডার API URL সেট করা হয়নি।');
    const fields = new URLSearchParams();
    const quantity = v.picked.reduce((n,p)=>n+selected[p.id].qty,0);
    const host = location.hostname, site = window.WEBZO_SITE?.slug || 'main';
    const detail = v.picked.map(p=>`${p.name} [${p.id}]${selected[p.id].size?' | Size '+selected[p.id].size:''}${variantFor(p)?' | '+(variantFor(p).name||variantFor(p).id):''} × ${selected[p.id].qty}`);
    const timestamp = Date.now();
    if (timestamp-orderPageTime>25*60*1000) orderPageTime=timestamp-5000;
    for (const [key,value] of Object.entries({RecordType:'Order',SiteTs:String(orderPageTime),_hp:document.querySelector('[name="bot-field"]').value,Name:$('name').value.trim(),Phone:$('phone').value,Address:$('address').value.trim(),District:v.area.id==='inside'?'Dhaka':v.area.label,Quantity:String(quantity),Total:String(v.total),Design:detail.join('\n'),EventID:eventId,EventTime:String(Math.floor(timestamp/1000)),PaymentMethod:'Cash On Delivery',SpecialNotes:`Landing page: ${site} (${host}); ${detail.join('; ')}; delivery: ${v.area.label} ${v.charge}; discount: ${v.discount}`,CartJSON:JSON.stringify(v.picked.map(p=>({id:p.id,name:p.name,qty:selected[p.id].qty,price:priceFor(p),size:selected[p.id].size,variant:variantFor(p)?.id||''})))})) fields.set(key,value);
    const cookie = key => document.cookie.split('; ').find(part => part.startsWith(key+'='))?.slice(key.length+1) || '';
    fields.set('FBP',cookie('_fbp').slice(0,200));
    fields.set('FBC',freshFbc(cookie('_fbc')).slice(0,300));
    fields.set('TTCLID',(window.landingAttribution?.ttclid||'').slice(0,300));
    fields.set('TTP',cookie('_ttp').slice(0,200));
    fields.set('Source',landingOrderSource());
    fields.set('Site',site); fields.set('DeliveryArea',v.area.id); fields.set('Coupon',String($('coupon')?.dataset.applied||''));
    fields.set('EventSourceUrl',location.href);
    detail.forEach((line,i)=>fields.set(`Product_${i+1}`,line));
    v.picked.slice(0,12).forEach((p,i)=>fields.set(`Image_${i+1}`,new URL(variantFor(p)?.image||p.image,location.href).href));
    const response=await fetch(apiUrl,{method:'POST',body:fields,mode:'cors',credentials:apiUrl==='/api/order'?'same-origin':'omit',cache:'no-store'});
    const result=(await response.text()).trim();
    if (!response.ok || !result.startsWith('Success|')) throw new Error(result.startsWith('Error|')?result.slice(6):'অর্ডার নিশ্চিত করা যায়নি। আবার চেষ্টা করুন।');
    const id=result.slice(8).trim();
    if (!id) throw new Error('অর্ডার আইডি পাওয়া যায়নি। অর্ডারের অবস্থা যাচাই করুন।');
    try { sessionStorage.setItem(LAST_REF_KEY,id);sessionStorage.setItem(window.landingPendingKey,JSON.stringify({time:Date.now(),value:v.total,items:trackingSnapshot,event_id:eventId,orderMode:'apps-script'})); } catch {}
    location.assign('/thank-you');
  }
  $('order').addEventListener('submit', e => {
    if (new URLSearchParams(location.search).get('builderPreview') === '1') { e.preventDefault(); text('feedback','এটি বিল্ডার প্রিভিউ; এখানে আসল অর্ডার পাঠানো যাবে না।'); return; }
    if (submitting) { e.preventDefault(); return; }
    const v = update(); if ($('submit').disabled) { e.preventDefault(); return; }
    $('phone').value=normalizePhone($('phone').value);
    const signature=JSON.stringify({phone:$('phone').value,items:v.picked.map(p=>[p.id,selected[p.id].variant,selected[p.id].size,selected[p.id].qty]),area:v.area?.id,total:v.total});
    try { const last=JSON.parse(sessionStorage.getItem(DUP_KEY)||'null'); if(last && last.signature===signature && Date.now()-last.time<60000){e.preventDefault();text('feedback','এই অর্ডারটি ইতিমধ্যে পাঠানো হয়েছে। ১ মিনিট অপেক্ষা করুন।');return;} sessionStorage.setItem(DUP_KEY,JSON.stringify({signature,time:Date.now()})); } catch {}
    $('submit').disabled=true; $('submit').classList.add('is-loading'); $('submit').textContent='অর্ডার পাঠানো হচ্ছে…';
    const items = v.picked.map(p => `${p.name}${selected[p.id].size ? ` - সাইজ: ${selected[p.id].size}` : ''} - ${selected[p.id].qty}টি - ${money(priceFor(p)*selected[p.id].qty)}`).join('; ');
    text('feedback',''); $('brandField').value=c.brand.name; $('itemsField').value=items; $('itemQuantityField').value=String(v.picked.reduce((n,p)=>n+selected[p.id].qty,0)); $('deliveryAreaField').value=v.area.label; $('productTotalField').value=String(v.subtotal); $('deliveryChargeField').value=String(v.charge); $('grandTotalField').value=String(v.total);
    const eventId='MA-'+(window.landingNewEventId?.() || crypto.randomUUID()); $('orderReferenceField').value=eventId; try{sessionStorage.setItem(LAST_REF_KEY,eventId)}catch{}
    const attr=window.landingAttribution||{};
    for(const [field,key] of [['utmSourceField','utm_source'],['utmMediumField','utm_medium'],['utmCampaignField','utm_campaign'],['utmContentField','utm_content'],['utmTermField','utm_term'],['fbclidField','fbclid'],['ttclidField','ttclid']]) $(field).value=attr[key]||'';
    const cookie = key => document.cookie.split('; ').find(part => part.startsWith(key+'='))?.slice(key.length+1) || '';
    const gaCookie = cookie('_ga');
    $('gaClientIdField').value=/^GA\d+\.\d+\.(\d+\.\d+)$/.exec(gaCookie)?.[1] || '';
    $('fbpField').value=cookie('_fbp').slice(0,150);
    $('fbcField').value=freshFbc(cookie('_fbc')).slice(0,250);
    $('ttpField').value=cookie('_ttp').slice(0,150);
    $('browserUaField').value=navigator.userAgent.slice(0,350); $('orderPayloadField').value=JSON.stringify(v.picked.map(p=>({id:p.id,name:p.name,unit_price:priceFor(p),variant:variantFor(p)?.name||variantFor(p)?.id||null,size:selected[p.id].size||null,qty:selected[p.id].qty,line_total:priceFor(p)*selected[p.id].qty}))); 
    orderText = `${c.brand.name} — অর্ডারের অনুরোধ\nঅর্ডার আইডি: ${eventId}\nনাম: ${$('name').value.trim()}\nফোন: ${$('phone').value.trim()}\nঠিকানা: ${$('address').value.trim()}\nপণ্য: ${items}\nডেলিভারি: ${v.area.label}\nপণ্য মূল্য: ${money(v.subtotal)}\nডেলিভারি চার্জ: ${money(v.charge)}\nসর্বমোট: ${money(v.total)}\nপেমেন্ট: ${c.order.paymentText}`;
    if (c.order.mode === 'apps-script') {
      e.preventDefault();
      submitting = true;
      submitToAdmin(v,eventId,signature).catch(err=>{submitting=false;try{sessionStorage.removeItem(DUP_KEY)}catch{} $('submit').classList.remove('is-loading');$('submit').textContent='অর্ডার কনফার্ম করুন';update();text('feedback',err instanceof TypeError?'সার্ভারের সঙ্গে যোগাযোগ করা যায়নি। ইন্টারনেট ও API সেটিংস যাচাই করে আবার চেষ্টা করুন।':String(err.message||err));});
      return;
    }
    e.preventDefault();
    if (c.order.mode === 'whatsapp') { $('submit').disabled=false; $('submit').classList.remove('is-loading'); text('submit','WhatsApp-এ অর্ডার পাঠান'); track('contact',{value:v.total,items:trackingItems()}); window.open(`https://wa.me/${c.order.whatsappNumber}?text=${encodeURIComponent(orderText)}`,'_blank','noopener,noreferrer'); text('feedback','WhatsApp-এ Send চাপলে অর্ডার পাঠানো হবে।'); }
    else { $('submit').disabled=false; $('submit').classList.remove('is-loading'); text('submit','অর্ডারের তথ্য প্রস্তুত করুন'); $('copy').style.display='block'; text('feedback','অর্ডারের তথ্য প্রস্তুত। নিচে কপি করুন।'); }
  });
  $('copy').onclick = async () => { try { await navigator.clipboard.writeText(orderText); text('feedback','অর্ডারের তথ্য কপি হয়েছে।'); } catch { text('feedback','কপি করা যায়নি। আবার চেষ্টা করুন।'); } };
  update();
})();

// SMART PRO v4 quick-buy bridge: keeps hero purchase action synced with the first catalog product.
(() => {
  const c=window.LANDING_CONFIG, p=c?.products?.[0]; if(!p)return;
  const $=id=>document.getElementById(id), money=v=>'৳'+new Intl.NumberFormat('bn-BD').format(v);
  const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  if($('quickBuyName')) $('quickBuyName').textContent=p.name;
  if($('quickBuyDetails')) $('quickBuyDetails').textContent=p.details||c.hero.caption||'';
  if($('quickBuyPrice')){ const qv=p.variants?.[0], qp=Number(qv?.price ?? p.price)||0, qr=Number(qv?.regularPrice ?? p.regularPrice)||0; $('quickBuyPrice').textContent=money(qp); $('quickBuyPrice').dataset.was=qr>qp?money(qr):''; }
  const sizes=$('quickBuySizes'), wrap=$('quickBuySizeWrap');
  if(!p.sizes?.length){ if(wrap)wrap.hidden=true; }
  else if(sizes){ sizes.innerHTML=p.sizes.map(x=>`<button type="button" data-qsize="${esc(x)}">${/^[\d.]+$/.test(x)?esc(x)+'″':esc(x)}</button>`).join(''); }
  let chosen='';
  sizes?.addEventListener('click',e=>{const b=e.target.closest('[data-qsize]');if(!b)return;chosen=b.dataset.qsize;sizes.querySelectorAll('button').forEach(x=>x.classList.toggle('active',x===b));});
  $('quickBuyCta')?.addEventListener('click',()=>{
    const card=document.querySelector(`[data-product="${CSS.escape(p.id)}"]`); if(!card)return;
    const cb=card.querySelector('.product-check'); if(cb&&!cb.checked)cb.click();
    if(chosen){const sb=[...card.querySelectorAll('[data-size]')].find(x=>x.dataset.size===chosen&&!x.disabled);sb?.click();}
    card.scrollIntoView({behavior:'smooth',block:'center'}); setTimeout(()=>document.getElementById('orderForm')?.scrollIntoView({behavior:'smooth',block:'start'}),450);
  });
  const wa=String(c.order?.whatsappNumber||'').replace(/\D/g,'');
  if(/^\d{11,15}$/.test(wa)&&$('quickBuyWhatsapp')) $('quickBuyWhatsapp').href=`https://wa.me/${wa}?text=${encodeURIComponent(`আসসালামু আলাইকুম। ${c.brand.name}-এর ${p.name} সম্পর্কে জানতে চাই।`)}`;
})();
