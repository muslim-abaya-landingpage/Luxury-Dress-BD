// Cloudflare build step (run from scripts/build-cloudflare.mjs, after the SEO Manager step, which looks for the empty list).
//
// Category pages (where the ads land) used to arrive empty: the products appeared only after ~20 scripts had
// downloaded and run, so the first photo came seconds late on a phone. This step writes the first screen of every
// category page into the page itself, with the same code the browser uses (category-renderer.js
// __maCategoryPrerender). When the scripts run they draw the full, live list over it; photos already on the
// screen stay in place, so nothing blinks or moves. Works for every category by itself, on every deploy.
//
// The repository copies stay as they are (empty list); only the deployed copies are changed. A category that
// cannot be prerendered is left as before.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
export const CARDS = 8; // the first screen on a phone (2 per row) and on a computer (4 per row)
// Same order as in the category pages; files that only talk to the network or the cart are left out.
const SCRIPTS = ['config.js', 'cart-utils.js', 'fast-photos.js', 'product-catalog-sync.js', 'product-config.js', 'product-utils.js', 'size-core.js',
  'size-storefront.js', 'category-products.js', 'product-links-data.js', 'product-catalog-loader.js', 'category-renderer.js'];
const HEADER_HEIGHT = '162px'; // height of the header on phones; site-header.js measures the real one

/** The storefront scripts in a small fake browser. */
export function loadRenderer(key) {
  const noop = () => {};
  const attrs = {'data-shop-category': key};
  const el = () => ({style: {setProperty: noop}, dataset: {}, setAttribute: noop, getAttribute: () => null, hasAttribute: () => false, appendChild: noop,
    addEventListener: noop, querySelector: () => null, querySelectorAll: () => [], classList: {add: noop, remove: noop, toggle: noop, contains: () => false}});
  const html = Object.assign(el(), {getAttribute: (n) => attrs[n] || null, hasAttribute: (n) => n in attrs});
  const document = {
    readyState: 'loading', // nothing starts by itself; only the prerender hook is called
    documentElement: html, head: el(), body: el(), cookie: '',
    getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], getElementsByTagName: () => [],
    createElement: el, addEventListener: noop, removeEventListener: noop, dispatchEvent: noop,
  };
  const storage = {getItem: () => null, setItem: noop, removeItem: noop};
  const ctx = {
    document, console, localStorage: storage, sessionStorage: storage,
    location: {protocol: 'https:', hostname: 'muslimabaya.com', host: 'muslimabaya.com', origin: 'https://muslimabaya.com', pathname: '/' + key, search: '', hash: '', href: 'https://muslimabaya.com/' + key},
    navigator: {userAgent: 'node-prerender'}, history: {replaceState: noop, pushState: noop},
    setTimeout: () => 0, clearTimeout: noop, setInterval: () => 0, clearInterval: noop, requestAnimationFrame: () => 0,
    addEventListener: noop, removeEventListener: noop, dispatchEvent: noop,
    matchMedia: (q) => ({matches: /hover:\s*none/.test(q), addEventListener: noop, addListener: noop}),
    CustomEvent: function CustomEvent() {}, fetch: () => new Promise(noop), URL, URLSearchParams,
  };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of SCRIPTS) if (fs.existsSync(path.join(root, f))) vm.runInContext(read(f), ctx, {filename: f});
  if (key === 'borka') vm.runInContext(read('borka-page.js'), ctx, {filename: 'borka-page.js'}); // collects its sets from the other categories
  return ctx;
}

/** page = the category page's HTML, part = {html, css} from __maCategoryPrerender. */
export function prerenderCategory(page, part, {hideSoldOut = false} = {}) {
  const list = '<div id="list">';
  const vp = '<meta name="viewport" content="width=device-width, initial-scale=1.0">';
  if (page.includes('data-prerendered')) return page;
  if (page.split(list).length !== 2 || !page.includes(vp) || !page.includes('</head>')) throw new Error('page layout not recognised');
  let out = page.replace(list, () => `<div id="list" data-prerendered="1"><!--ma-prerender-->${part.html}<!--/ma-prerender-->`);
  // The list is hidden until <html> has "category-ready". A search, tag or product address shows something else, so it waits.
  const cls = 'category-ready' + (hideSoldOut ? ' ma-hide-oos' : '');
  out = out.replace(/<html\b([^>]*)>/, (m, a) => {
    if (/\sclass=/.test(a)) throw new Error('<html> already has a class');
    return `<html${a} class="${cls}">`;
  });
  // The first photo starts before the stylesheets are read. Phones and computers use different copies.
  const first = /<picture class="card-img-picture">(?:<source media="([^"]+)" type="([^"]+)" srcset="([^"]+)">)?<img class="card-img-primary" src="([^"]+)"/.exec(part.html);
  const abs = (u) => (/^(https?:)?\//.test(u) ? u : '/' + u);
  let hints = '';
  if (first) {
    if (first[3]) hints += `<link rel="preload" as="image" href="${abs(first[3])}" type="${first[2]}" media="(max-width: 767px)" fetchpriority="high">\n`;
    hints += `<link rel="preload" as="image" href="${abs(first[4])}"${first[3] ? ' media="(min-width: 768px)"' : ''} fetchpriority="high">\n`;
  }
  out = out.replace(vp, () => `${vp}\n<!--ma-prerender-->${hints}<link rel="preconnect" href="https://images.muslimabaya.com">\n` +
    `<script>if(/[?&](q|tag)=/.test(location.search)||location.hash.length>1)document.documentElement.classList.remove("category-ready")</script><!--/ma-prerender-->`);
  return out.replace('</head>', () => `<!--ma-prerender--><style>:root{--site-header-h:${HEADER_HEIGHT}}</style><style id="ma-card-btn-row">${part.css.replace(/<\/style/gi, '<\\/style')}</style>` +
    (hideSoldOut ? '<style>html.ma-hide-oos .product-grid>.premium-card.is-oos:not(.premium-card-detail){display:none!important}</style>' : '') + '<!--/ma-prerender-->\n</head>');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const done = [], skipped = [];
  for (const file of fs.readdirSync(root).filter((f) => f.endsWith('.html'))) {
    const page = read(file);
    const key = (/<html[^>]*\sdata-shop-category="([a-z0-9-]+)"/.exec(page) || [])[1];
    if (!key || key + '.html' !== file || !page.includes('category-renderer.js')) continue;
    try {
      const ctx = loadRenderer(key);
      const part = ctx.__maCategoryPrerender(key, CARDS);
      if (!part || !/<article /.test(part.html)) { skipped.push(key + ' (no products)'); continue; }
      fs.writeFileSync(path.join(root, file), prerenderCategory(page, part, {hideSoldOut: !!(ctx.SITE_LINKS && ctx.SITE_LINKS.hideOutOfStock === true)}));
      done.push(key);
    } catch (e) {
      skipped.push(`${key} (${String((e && e.message) || e).slice(0, 120)})`);
    }
  }
  console.log(`category prerender: ${done.length} pages (${done.join(', ')})` + (skipped.length ? `; left as before: ${skipped.join('; ')}` : ''));
}
