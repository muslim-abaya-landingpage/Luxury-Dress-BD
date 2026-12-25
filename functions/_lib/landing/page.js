/**
 * One landing page as a complete HTML document; the look and order of the parts come from templates.js. Everything from the catalog or the
 * owner is escaped here; product facts (name, price, stock, sizes, colours) always come from the catalog view.
 */
import { SITE, esc, srcOf, absolute, taka } from './text.js';
import { templateOf } from './templates.js';
import { hasOrderForm, orderFormHtml, ORDER_CSS } from './order-form.js';
export { esc };

// The shop's one GTM loader, exactly as in checkout.html (own devices are not counted). It carries the one
// central Meta Pixel; a landing page never adds a Pixel of its own. A test keeps the two copies the same.
export const GTM_SNIPPET = `(function(w,d,s,l,i){if(!/^(www\\.)?muslimabaya\\.com$|^shop\\.muslimabaya\\.com$/i.test(location.hostname))return;try{var a=JSON.parse(localStorage.getItem('ma_admin_session')||'null'),own=/[?&]notrack=1(&|$)/.test(location.search)||localStorage.getItem('ma_internal_device')==='1'||/(?:^|;\\s*)ma_own_device=1(?:;|$)/.test(d.cookie)||!!(a&&a.token&&(a.role==='admin'||a.role==='staff')&&(!a.expires||Date.now()<a.expires)),testOrder=/[?&]testorder=1(&|$)/.test(location.search),q=/[?&]track=1(&|$)/.test(location.search);if(own&&testOrder)return;if(own&&!q&&!(parseInt(localStorage.getItem('ma_track_test_until')||'0',10)>Date.now()))return}catch(e){}w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://muslimabaya.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','GTM-ML7RL6BR');`;

// A product without an order form here: ad details in the address travel on to the product page, where the shop already saves them with the order.
const PASS = /^(?:utm_[a-z_]{1,20}|fbclid|gclid|gbraid|wbraid|ttclid|campaign_id|adset_id|ad_id|notrack|track|testorder)$/;

export function orderHref(productId, params) {
  const q = new URLSearchParams();
  if (params) for (const [k, v] of params) if (PASS.test(k) && v && v.length <= 600 && !q.has(k)) q.set(k, v);
  const s = q.toString();
  return '/product/' + encodeURIComponent(productId) + (s ? '?' + s : '');
}

/** What the page shows: the owner's text where there is one, else the product's. */
export function contentOf(page, product) {
  const o = page.overrides || {};
  const title = o.title || product.name;
  return {
    title,
    subtitle: o.subtitle || product.summary,
    offer: o.offer || '',
    description: o.description || product.description,
    images: o.images && o.images.length ? o.images : product.images,
    seoTitle: o.seoTitle || (o.title ? o.title + ' | Muslim Abaya' : product.seoTitle),
    seoDescription: o.seoDescription || product.seoDescription,
    noindex: o.noindex === true,
  };
}

function descriptionHtml(value) {
  const out = [];
  let items = [];
  const flush = () => { if (items.length) out.push('<ul>' + items.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>'); items = []; };
  String(value || '').split('\n').map((s) => s.trim()).filter(Boolean).forEach((l) => {
    const m = /^[•*-]\s+(.*)$/.exec(l);
    if (m) items.push(m[1]); else { flush(); out.push('<p>' + esc(l) + '</p>'); }
  });
  flush();
  return out.join('');
}

function jsonLd(c, product, url) {
  const offer = product.minPrice === product.maxPrice
    ? { '@type': 'Offer', price: String(product.price) }
    : { '@type': 'AggregateOffer', lowPrice: String(product.minPrice), highPrice: String(product.maxPrice), offerCount: product.types.length || 2 };
  return JSON.stringify({
    '@context': 'https://schema.org', '@type': 'Product', name: product.name, sku: product.id, description: c.seoDescription,
    image: c.images.slice(0, 6).map(absolute), brand: { '@type': 'Brand', name: product.brand },
    offers: Object.assign(offer, { priceCurrency: 'BDT', url, availability: 'https://schema.org/' + (product.inStock ? 'InStock' : 'OutOfStock') }),
  }).replace(/</g, '\\u003c');
}

const CSS = `
:root{--bg:#fff;--ink:#111;--soft:#f5f3f0;--hover:#2b2b2b}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.65 "Hind Siliguri",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;padding-bottom:84px}
a{color:inherit}img{display:block;max-width:100%}h1,h2,p,ul{margin:0}
:focus-visible{outline:2px solid var(--ink);outline-offset:3px}
.top{display:flex;justify-content:center;padding:15px 16px;border-bottom:1px solid #ececec}
.top a{font-size:15px;font-weight:700;letter-spacing:.2em;text-decoration:none}
.offer{background:var(--ink);color:#fff;text-align:center;padding:9px 16px;font-size:14px}
.wrap{max-width:1160px;margin:0 auto}
.shots{position:relative}
.track{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;background:var(--soft)}
.track::-webkit-scrollbar{display:none}
.track img{flex:0 0 100%;width:100%;aspect-ratio:4/5;height:auto;object-fit:cover;object-position:center top;scroll-snap-align:start}
.thumbs{display:flex;gap:8px;padding:10px 16px 0;overflow-x:auto;scrollbar-width:none}
.thumbs button{flex:0 0 58px;padding:0;border:1px solid #ececec;background:none;cursor:pointer}
.thumbs button[aria-current=true]{border-color:var(--ink)}
.thumbs img{width:100%;aspect-ratio:4/5;object-fit:cover}
.info{padding:22px 16px 0}
h1{font-size:25px;line-height:1.3;font-weight:700;text-wrap:balance}
.sub{margin-top:10px;color:#4a4a4a;white-space:pre-line}
.price{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;margin-top:16px}
.price b{font-size:28px;line-height:1.2}.price del{color:#6b6b6b;font-size:18px}
.price span{font-size:13px;font-weight:700;color:#a3182b}
.sold{margin-top:14px;padding:10px 12px;background:var(--soft);font-weight:600}
dl{margin:20px 0 0;border-top:1px solid #ececec}
dl>div{display:grid;grid-template-columns:104px 1fr;gap:12px;padding:12px 0;border-bottom:1px solid #ececec}
dt{color:#6b6b6b;font-size:14px;padding-top:2px}dd{margin:0}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.chips>*{border:1px solid #d9d9d9;background:#fff;color:inherit;padding:2px 10px;font:inherit;font-size:14px}
.chips button{cursor:pointer;min-height:36px}
.cta{display:flex;align-items:center;justify-content:center;min-height:54px;padding:8px 22px;background:var(--ink);color:#fff;font-size:17px;font-weight:700;text-decoration:none;text-align:center}
.cta:hover{background:var(--hover)}.cta[aria-disabled=true]{background:#767676}
.info .cta{margin-top:22px}
.wa{display:flex;align-items:center;justify-content:center;min-height:48px;margin-top:10px;border:1px solid var(--ink);text-decoration:none;font-weight:600}
.facts{list-style:none;padding:0;margin-top:20px;display:grid;gap:8px;font-size:15px}
.facts li{padding-left:20px;position:relative}.facts li::before{content:"";position:absolute;left:2px;top:.7em;width:7px;height:7px;background:var(--ink);transform:rotate(45deg)}
.about{padding:38px 16px 0;max-width:720px}
h2{font-size:20px;margin-bottom:12px}.about p{margin-bottom:10px}.about ul{padding-left:20px;margin-bottom:12px}
footer{margin-top:48px;border-top:1px solid #ececec;padding:22px 16px;font-size:14px;color:#555;display:flex;flex-wrap:wrap;justify-content:center;gap:6px 22px}
.bar{position:fixed;left:0;right:0;bottom:0;z-index:5;display:flex;align-items:center;gap:14px;padding:10px 16px calc(10px + env(safe-area-inset-bottom));background:#fff;border-top:1px solid #dcdcdc}
.bar b{font-size:19px;white-space:nowrap}.bar .cta{flex:1;min-height:50px}
.note{background:#fff4cc;color:#4d3a00;text-align:center;padding:8px 12px;font-size:14px}
.msg{max-width:520px;margin:0 auto;padding:72px 20px;text-align:center}.msg p{margin:12px 0 24px}.msg .cta{display:inline-flex}
@media(min-width:860px){
body{padding-bottom:0}.bar{display:none}
.main{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:52px;padding:36px 24px 0;align-items:start}
.shots{position:sticky;top:20px}.thumbs{padding:10px 0 0}.thumbs button{flex-basis:72px}
.info{padding:8px 0 0}h1{font-size:34px}.price b{font-size:32px}
.about{margin:0 auto;padding-top:60px}
}
@media(prefers-reduced-motion:no-preference){.track{scroll-behavior:smooth}}`;

const GALLERY_JS = `(function(){var t=document.querySelector('.track');if(!t)return;var b=[].slice.call(document.querySelectorAll('[data-shot]')),th=b.filter(function(x){return x.parentNode.className==='thumbs'});
function mark(){var i=Math.round(t.scrollLeft/(t.clientWidth||1));th.forEach(function(x){x.setAttribute('aria-current',String(+x.getAttribute('data-shot')===i))})}
b.forEach(function(x){x.addEventListener('click',function(){t.scrollLeft=+x.getAttribute('data-shot')*t.clientWidth})});
var k;t.addEventListener('scroll',function(){clearTimeout(k);k=setTimeout(mark,60)},{passive:true});mark()})();`;

const FONT = 'https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600;700&display=swap';

function shell({ head, body, preview, tracking, css = '', cls = '' }) {
  return '<!DOCTYPE html>\n<html lang="bn">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    (preview ? '<base href="/" target="_blank">\n' : '') + head +
    '\n<link rel="icon" href="/assets/logo-muslim-abaya.svg" type="image/svg+xml">\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n<link rel="stylesheet" href="' + esc(FONT) + '" media="print" onload="this.media=\'all\'">\n<style>' + CSS + ORDER_CSS + css + '\n</style>\n' +
    (tracking ? '<script>' + GTM_SNIPPET + '</script>\n' : '') + '</head>\n<body' + (cls ? ' class="' + cls + '"' : '') + '>\n' + body + '\n</body>\n</html>\n';
}

const TOP = '<header class="top"><a href="/">MUSLIM ABAYA</a></header>';

/** Up to six other products of the same category that can be bought now; ad details go along. */
function moreHtml(product, catalog, params) {
  const list = [...catalog.byId.values()].filter((p) => p.category === product.category && p.id !== product.id && p.published && p.inStock && p.card).slice(0, 6);
  if (!list.length) return '';
  return '<section class="more"><h2>এই কালেকশনের আরও পোশাক</h2><div>' + list.map((p) => '<a href="' + esc(orderHref(p.id, params)) + '"><img src="' + esc(srcOf(p.card)) + '" alt="" width="300" height="375" loading="lazy" decoding="async"><b>' + esc(p.name) + '</b><span>' + taka(p.minPrice) + (p.minPrice !== p.maxPrice ? ' থেকে' : '') + '</span></a>').join('') + '</div></section>';
}

/** preview: shown inside the admin panel only, so no tracking and never indexed. */
export function renderLanding({ page, product, catalog, params, preview = false, version = '1' }) {
  const c = contentOf(page, product), t = templateOf(page.template);
  const url = SITE + '/lp/' + page.slug;
  const form = hasOrderForm(product);
  const href = form ? '#order' : esc(orderHref(product.id, params));
  const range = product.minPrice !== product.maxPrice;
  const priceText = range ? taka(product.minPrice) + ' – ' + taka(product.maxPrice) : taka(product.price);
  const label = product.inStock ? 'অর্ডার করুন' : 'বিস্তারিত দেখুন';
  const cta = '<a class="cta"' + (form && preview ? '' : ' href="' + href + '"') + '>' + label + '</a>'; // the preview frame has a <base>, so #order would leave it
  const d = catalog.delivery;
  const image = c.images[0] ? absolute(c.images[0]) : '';

  const head = '<title>' + esc(c.seoTitle) + '</title>\n<meta name="description" content="' + esc(c.seoDescription) + '">\n' +
    (preview || c.noindex ? '<meta name="robots" content="noindex, nofollow">\n' : '') +
    '<link rel="canonical" href="' + esc(url) + '">\n' +
    '<meta property="og:type" content="product">\n<meta property="og:site_name" content="Muslim Abaya">\n<meta property="og:title" content="' + esc(c.seoTitle) + '">\n<meta property="og:description" content="' + esc(c.seoDescription) + '">\n<meta property="og:url" content="' + esc(url) + '">\n' +
    (image ? '<meta property="og:image" content="' + esc(image) + '">\n<meta name="twitter:card" content="summary_large_image">\n' : '') +
    '<script type="application/ld+json">' + jsonLd(c, product, url) + '</script>';

  const shots = c.images.map((u, i) => '<img src="' + esc(srcOf(u)) + '" alt="' + esc(c.title + (i ? ' (ছবি ' + (i + 1) + ')' : '')) + '" width="800" height="1000"' + (i ? ' loading="lazy"' : ' fetchpriority="high"') + ' decoding="async">').join('');
  const thumbs = c.images.length > 1 ? '<div class="thumbs">' + c.images.map((u, i) => '<button type="button" data-shot="' + i + '" aria-label="ছবি ' + (i + 1) + '"><img src="' + esc(srcOf(u)) + '" alt="" width="58" height="73" loading="lazy" decoding="async"></button>').join('') + '</div>' : '';

  const colors = product.colors.map((x) => {
    const i = x.image ? c.images.indexOf(x.image) : -1;
    return i >= 0 && !t.photoGrid ? '<button type="button" data-shot="' + i + '">' + esc(x.label) + '</button>' : '<span>' + esc(x.label) + '</span>';
  }).join('');
  const rows = [];
  if (colors) rows.push(['রং', '<div class="chips">' + colors + '</div>']);
  product.types.forEach((t, i) => rows.push([i ? '' : 'সেট', esc(t.name) + ' · <b>' + taka(t.price) + '</b>']));
  product.sizes.forEach((s) => rows.push([esc(s.label), s.values.length > 1 ? '<div class="chips">' + s.values.map((v) => '<span>' + esc(v) + '</span>').join('') + '</div>' : esc(s.values[0])]));
  if (product.fabric) rows.push(['কাপড়', esc(product.fabric)]);

  const whatsapp = /^https:\/\/wa\.me\/\d+$/.test(catalog.whatsapp) ? '<a class="wa" href="' + esc(catalog.whatsapp + '?text=' + encodeURIComponent(product.name + '\n' + url)) + '" rel="noopener">WhatsApp-এ জিজ্ঞাসা করুন</a>' : '';
  // The same parts for every template; the template decides their order and look.
  const parts = {
    shots: '<div class="shots"><div class="track" tabindex="0" role="group" aria-label="পণ্যের ছবি">' + shots + '</div>' + (t.photoGrid ? '' : thumbs) + '</div>',
    lead: '<h1>' + esc(c.title) + '</h1><div class="price"><b>' + priceText + '</b>' + (!range && product.regularPrice ? '<del>' + taka(product.regularPrice) + '</del><span>' + product.salePercent + '% ছাড়</span>' : '') + '</div>' +
      (product.inStock ? '' : '<p class="sold">এই মুহূর্তে স্টক শেষ।</p>') + (c.subtitle ? '<p class="sub">' + esc(c.subtitle) + '</p>' : ''),
    buttons: cta + whatsapp,
    details: (rows.length ? '<dl class="details">' + rows.map((r) => '<div><dt>' + r[0] + '</dt><dd>' + r[1] + '</dd></div>').join('') + '</dl>' : ''),
    facts: '<ul class="facts"><li>ক্যাশ অন ডেলিভারি</li><li>ডেলিভারি চার্জ: ঢাকা ' + taka(d.dhaka) + ', ঢাকার বাইরে ' + taka(d.outside) + '</li>' + (d.freeQty > 0 ? '<li>' + d.freeQty + 'টি বা বেশি পণ্যে ফ্রি ডেলিভারি</li>' : '') + '</ul>',
    order: form ? orderFormHtml({ page, product, catalog, preview, version }) : '',
    about: c.description ? '<section class="about"><h2>পণ্যের বিবরণ</h2>' + descriptionHtml(c.description) + '</section>' : '',
    more: t.more ? moreHtml(product, catalog, params) : '',
  };
  const body = (preview ? '<div class="note">প্রিভিউ। কাস্টমার এটি এখনো এভাবে দেখছেন না।</div>' : '') + TOP +
    (c.offer ? '<div class="offer">' + esc(c.offer) + '</div>' : '') + '<main class="wrap">' + t.layout(parts) + '</main>' +
    '<footer><a href="/">মূল ওয়েবসাইট</a><a href="/refund">রিটার্ন পলিসি</a><a href="/privacy">প্রাইভেসি পলিসি</a></footer>' +
    '<div class="bar"><b>' + (range ? taka(product.minPrice) + ' থেকে' : priceText) + '</b>' + cta + '</div><script>' + GALLERY_JS + '</script>';
  return shell({ head, body, preview, tracking: !preview, css: t.css, cls: 't-' + t.id });
}

export function renderUnavailable() {
  return shell({
    head: '<title>পেজটি পাওয়া যায়নি | Muslim Abaya</title>\n<meta name="robots" content="noindex">',
    body: TOP + '<main class="msg"><h1>পেজটি এখন নেই</h1><p>অফারটি শেষ হয়েছে, অথবা ঠিকানাটি বদলে গেছে।</p><a class="cta" href="/">সব পোশাক দেখুন</a></main>',
    preview: false, tracking: false,
  });
}
