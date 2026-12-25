import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baseline = process.env.MA_SCROLL_BASELINE;
function source(name) {
  return baseline ? execFileSync('git', ['show', `${baseline}:${name}`], { cwd: root, encoding: 'utf8' }) : fs.readFileSync(path.join(root, name), 'utf8');
}

// Exercise the real handlers with controllable viewport, clocks and observers.
// This is a behavior regression suite, not a device FPS benchmark.
function environment({ width = 390, coarse = true, reduced = false, resizeObserver = true } = {}) {
  let nextId = 1;
  const ids = new Map(), events = new Map(), documentEvents = new Map();
  const intervals = new Map(), timeouts = new Map(), frames = new Map(), idle = new Map();
  const observers = [], sizeObservers = [];
  const count = { layoutReads: 0, styleWrites: 0, scrolls: 0, clones: 0, animations: 0 };
  const state = { width, coarse, reduced };
  class El {
    constructor(className = '') {
      this.className = className; this.children = []; this.parentNode = null;
      this.listeners = new Map(); this.attrs = new Map(); this.isConnected = true;
      this.width = 200; this.scrollLeft = 0; this._offsetHeight = 148;
      this.style = new Proxy({}, { set(obj, key, value) { count.styleWrites++; obj[key] = value; return true; } });
      this.classList = { toggle() {}, add() {}, remove() {}, contains() { return false; } };
    }
    addEventListener(name, fn) { const list = this.listeners.get(name) || []; list.push(fn); this.listeners.set(name, list); }
    emit(name, event = {}) { (this.listeners.get(name) || []).forEach(fn => fn(event)); }
    get clientWidth() { count.layoutReads++; return this.width; }
    get offsetHeight() { count.layoutReads++; return this._offsetHeight; }
    get scrollWidth() { count.layoutReads++; return 1200; }
    getBoundingClientRect() { const i = this.parentNode ? this.parentNode.children.indexOf(this) : 0; return { left: i * 220, right: i * 220 + this.width, width: this.width, height: 300 }; }
    scrollBy({ left }) { this.scrollLeft += left; count.scrolls++; }
    scrollTo({ left }) { this.scrollLeft = left; count.scrolls++; }
    appendChild(el) { if (el.parentNode) el.parentNode.removeChild(el); el.parentNode = this; this.children.push(el); return el; }
    removeChild(el) { this.children.splice(this.children.indexOf(el), 1); el.parentNode = null; }
    cloneNode() { count.clones++; return new El(this.className); }
    setAttribute(key, value) { this.attrs.set(key, String(value)); }
    getAttribute(key) { return this.attrs.has(key) ? this.attrs.get(key) : null; }
    hasAttribute(key) { return this.attrs.has(key); }
    removeAttribute(key) { this.attrs.delete(key); }
    setPointerCapture() {}
    querySelectorAll(selector) {
      const all = []; const walk = node => node.children.forEach(child => { all.push(child); walk(child); }); walk(this);
      if (selector === '.ma-review-shot-card') return all.filter(el => el.className === 'ma-review-shot-card');
      if (selector === '[data-ma-clone="1"]') return all.filter(el => el.getAttribute('data-ma-clone') === '1');
      if (selector === 'img[data-src]') return all.filter(el => el.getAttribute('data-src'));
      return [];
    }
    querySelector() { return null; }
    animate() { count.animations++; return { currentTime: 0, playState: 'running', cancel() {}, pause() { this.playState = 'paused'; }, play() { this.playState = 'running'; } }; }
  }
  const timer = map => (fn, ms) => { const id = nextId++; map.set(id, { fn, ms }); return id; };
  const add = map => (name, fn) => { const list = map.get(name) || []; list.push(fn); map.set(name, list); };
  const mqls = [];
  function matches(query) {
    return query.split(',').some(part => {
      const min = /min-width:\s*(\d+)/.exec(part), max = /max-width:\s*(\d+)/.exec(part);
      if (min && state.width < +min[1]) return false;
      if (max && state.width > +max[1]) return false;
      if (part.includes('prefers-reduced-motion') && !state.reduced) return false;
      if (part.includes('pointer: coarse') && !state.coarse) return false;
      if ((part.includes('pointer: fine') || part.includes('hover: hover')) && state.coarse) return false;
      return true;
    });
  }
  const panels = [{ open: false }];
  const document = {
    readyState: 'loading', hidden: false, fonts: null,
    head: new El(), body: new El(),
    documentElement: { get clientWidth() { return state.width; }, style: { setProperty() { count.styleWrites++; } }, getAttribute() { return null; } },
    getElementById: id => ids.get(id) || null,
    addEventListener: add(documentEvents),
    createElement: () => new El(),
    querySelector: () => null,
    querySelectorAll: selector => selector === '.msf-foot-details' ? panels : [],
  };
  ids.set('ma-home-btn-row', new El());
  const ctx = {
    document, Element: El, navigator: {}, console, URL, URLSearchParams,
    location: { pathname: '/', origin: 'https://muslimabaya.com', protocol: 'https:', href: 'https://muslimabaya.com/' },
    setInterval: timer(intervals), clearInterval: id => intervals.delete(id),
    setTimeout: timer(timeouts), clearTimeout: id => timeouts.delete(id),
    requestAnimationFrame: timer(frames), cancelAnimationFrame: id => frames.delete(id),
    requestIdleCallback: timer(idle), getComputedStyle: () => ({ columnGap: '20px' }),
    addEventListener: add(events),
    matchMedia(query) { const listeners = []; const m = { get matches() { return matches(query); }, addEventListener(_, fn) { listeners.push(fn); }, addListener(fn) { listeners.push(fn); }, emit() { listeners.forEach(fn => fn({ matches: m.matches })); } }; mqls.push(m); return m; },
    IntersectionObserver: class { constructor(callback) { this.callback = callback; this.targets = []; observers.push(this); } observe(target) { this.targets.push(target); } disconnect() { this.targets = []; } },
  };
  if (resizeObserver) ctx.ResizeObserver = class { constructor(callback) { this.callback = callback; this.targets = []; sizeObservers.push(this); } observe(target) { this.targets.push(target); } disconnect() { this.targets = []; } };
  Object.defineProperty(ctx, 'innerWidth', { get: () => state.width });
  ctx.window = ctx; ctx.globalThis = ctx;
  function flush(map) { const list = [...map.values()]; map.clear(); list.forEach(item => item.fn()); }
  const api = {
    ctx, ids, count, state, panels, El, intervals, timeouts, frames, idle, observers, sizeObservers,
    flushFrames: () => flush(frames), flushTimeouts: () => flush(timeouts), flushIdle: () => flush(idle),
    dispatch: (name, event = {}) => (events.get(name) || []).forEach(fn => fn(event)),
    dispatchDocument: (name, event = {}) => (documentEvents.get(name) || []).forEach(fn => fn(event)),
    notifySize() { sizeObservers.forEach(o => o.callback(o.targets.map(target => ({ target })))); this.dispatch('resize'); },
    notifyMedia() { mqls.forEach(m => m.emit()); },
    expose(file, expression) { let text = source(file); const end = file === 'customer-reviews.js' ? text.lastIndexOf('\n})(') + 1 : text.lastIndexOf('})();'); assert.ok(end > 0, file); text = text.slice(0, end) + `window.__scrollTest = ${expression};\n` + text.slice(end); vm.runInNewContext(text, ctx, { filename: file }); return ctx.__scrollTest; },
  };
  return api;
}

function row(env) {
  const body = new env.El(), track = new env.El(), prev = new env.El(), next = new env.El(); track.width = 360;
  body.querySelector = selector => selector === '.home-row' ? track : selector.endsWith('.prev') ? prev : next;
  return { body, track, prev, next };
}

test('mobile row slides only while mostly in view, and never during a page scroll or right after a touch', () => {
  const env = environment(); const api = env.expose('index-home-muslim-abaya.js', '{ bindRowSlider }'); const r = row(env);
  api.bindRowSlider(r.body); env.flushFrames(); assert.equal(env.intervals.size, 0); assert.equal(env.count.layoutReads, 0);
  const see = (isIntersecting, intersectionRatio) => env.observers[0].callback([{ target: r.body, isIntersecting, intersectionRatio }]);
  see(true, 0.2); assert.equal(env.intervals.size, 0);
  see(true, 0.9); assert.equal(env.intervals.size, 1); assert.equal(env.count.layoutReads, 0);
  const tick = [...env.intervals.values()][0].fn;
  tick(); assert.equal(env.count.scrolls, 1); assert.ok(r.track.scrollLeft > 0);
  const reads = env.count.layoutReads;
  env.dispatch('scroll'); tick(); assert.equal(env.count.scrolls, 1); assert.equal(env.count.layoutReads, reads);
  see(false, 0); assert.equal(env.intervals.size, 0);
  const env2 = environment(); const api2 = env2.expose('index-home-muslim-abaya.js', '{ bindRowSlider }'); const r2 = row(env2);
  api2.bindRowSlider(r2.body); env2.observers[0].callback([{ target: r2.body, isIntersecting: true, intersectionRatio: 1 }]);
  const tick2 = [...env2.intervals.values()][0].fn;
  r2.body.emit('touchstart'); tick2(); r2.body.emit('touchend'); tick2(); assert.equal(env2.count.scrolls, 0);
  r2.next.emit('click'); assert.equal(env2.count.scrolls, 1);
});

test('mobile row turns back at the end instead of jumping to the start', () => {
  const env = environment(); const api = env.expose('index-home-muslim-abaya.js', '{ bindRowSlider }'); const r = row(env);
  api.bindRowSlider(r.body); env.observers[0].callback([{ target: r.body, isIntersecting: true, intersectionRatio: 1 }]);
  const tick = [...env.intervals.values()][0].fn;
  r.track.scrollLeft = 840; tick(); assert.equal(r.track.scrollLeft, 660); tick(); assert.equal(r.track.scrollLeft, 480);
  r.track.scrollLeft = 0; tick(); assert.equal(r.track.scrollLeft, 180);
});

test('desktop rows autoplay only while visible', () => {
  const env = environment({ width: 1200, coarse: false }); const api = env.expose('index-home-muslim-abaya.js', '{ bindRowSlider }'); const r = row(env);
  api.bindRowSlider(r.body); env.flushFrames(); assert.equal(env.intervals.size, 0); assert.equal(env.count.layoutReads, 0);
  const observer = env.observers[0]; assert.ok(observer); observer.callback([{ target: r.body, isIntersecting: true }]); assert.equal(env.intervals.size, 1);
  [...env.intervals.values()][0].fn(); assert.equal(env.count.scrolls, 1);
  observer.callback([{ target: r.body, isIntersecting: false }]); assert.equal(env.intervals.size, 0);
});

test('coarse-pointer tablets use the touch rules even at desktop width', () => {
  const env = environment({ width: 1200, coarse: true }); const api = env.expose('index-home-muslim-abaya.js', '{ startRowAuto }'); const r = row(env);
  r.body.__ahRowVisible = true; r.body.__ahRowInView = false; api.startRowAuto(r.body, r.track); assert.equal(env.intervals.size, 0);
  r.body.__ahRowInView = true; api.startRowAuto(r.body, r.track); assert.equal(env.intervals.size, 1);
});

test('autoplay follows width and motion preference changes after the page is running', () => {
  const env = environment({ width: 1200, coarse: false });
  const api = env.expose('index-home-muslim-abaya.js', '{ bindRowSlider, startHero, ready(n) { rendered = true; heroTotalRef = n; } }');
  const r = row(env), root = new env.El(), hero = new env.El();
  root.querySelectorAll = () => [r.body]; hero.__ahHeroVisible = true;
  env.ids.set('homeSections', root); env.ids.set('homeHero', hero);
  api.bindRowSlider(r.body); api.ready(3);
  env.observers[0].callback([{ target: r.body, isIntersecting: true, intersectionRatio: 1 }]); api.startHero(hero, 3);
  assert.equal(env.intervals.size, 2);
  env.state.width = 390; env.notifyMedia(); env.flushFrames(); assert.equal(env.intervals.size, 1); // the row; the hero stays manual
  env.state.reduced = true; env.notifyMedia(); env.flushFrames(); assert.equal(env.intervals.size, 0);
  env.state.width = 1200; env.state.reduced = false; env.notifyMedia(); env.flushFrames(); assert.equal(env.intervals.size, 2);
});

test('mobile hero keeps manual controls without auto-rotation; desktop hover pauses autoplay', () => {
  for (const coarse of [true, false]) {
    const env = environment({ width: coarse ? 390 : 1200, coarse });
    const api = env.expose('index-home-muslim-abaya.js', '{ bindHero, getIndex() { return heroIdx; } }');
    const hero = new env.El(), prev = new env.El(), next = new env.El();
    const slides = [new env.El(), new env.El(), new env.El()];
    hero.querySelector = selector => selector.endsWith('.prev') ? prev : next;
    hero.querySelectorAll = selector => selector === '.home-hero-slide' ? slides : [];
    env.ids.set('homeHero', hero); api.bindHero(hero, 3);
    env.observers[0].callback([{ target: hero, isIntersecting: true }]); assert.equal(env.intervals.size, coarse ? 0 : 1);
    hero.emit('mouseenter'); assert.equal(env.intervals.size, 0);
    next.emit('click'); assert.equal(api.getIndex(), 1); assert.equal(env.intervals.size, 0);
    hero.emit('mouseleave'); assert.equal(env.intervals.size, coarse ? 0 : 1);
  }
});

test('hero autoplay pauses offscreen and in hidden tabs', () => {
  const env = environment({ width: 1200, coarse: false }); const api = env.expose('index-home-muslim-abaya.js', '{ startHero }'); const hero = new env.El();
  hero.__ahHeroVisible = false; api.startHero(hero, 3); assert.equal(env.intervals.size, 0);
  hero.__ahHeroVisible = true; api.startHero(hero, 3); assert.equal(env.intervals.size, 1);
  env.ctx.document.hidden = true; api.startHero(hero, 3); assert.equal(env.intervals.size, 0);
});

test('reduced motion avoids automatic hero changes', () => {
  const env = environment({ width: 1200, coarse: false, reduced: true }); const api = env.expose('index-home-muslim-abaya.js', '{ startHero }'); api.startHero(new env.El(), 3); assert.equal(env.intervals.size, 0);
});

test('mobile homepage contains below-fold sections and skips entrance animations', () => {
  const homeCss = fs.readFileSync(path.join(root, 'index-home-muslim-abaya.css'), 'utf8');
  const glassCss = fs.readFileSync(path.join(root, 'home-glass.css'), 'utf8');
  assert.match(homeCss, /@media\s*\(max-width:\s*900px\),\s*\(pointer:\s*coarse\)[\s\S]*?\.home-section\s*~\s*\.home-section\s*\{[^}]*content-visibility:\s*auto;[^}]*contain-intrinsic-size:\s*auto\s+520px;/);
  assert.match(glassCss, /@media\s*\(max-width:\s*900px\),\s*\(pointer:\s*coarse\)[\s\S]*?\.home-section\s*\{\s*animation:\s*none;/);
});

test('first swipe does not load all deferred hero images; idle warming loads one', () => {
  const env = environment(); const hero = new env.El(), images = [new env.El(), new env.El(), new env.El()];
  images.forEach((im, i) => im.setAttribute('data-src', `banner-${i}.webp`));
  const slides = images.map(im => { const s = new env.El(); s.appendChild(im); return s; }); hero.querySelectorAll = () => slides; hero.__ahHeroVisible = true;
  env.ids.set('homeHero', hero); const originalQuery = env.ctx.document.querySelectorAll;
  env.ctx.document.querySelectorAll = selector => selector === '#homeHero img[data-src]' ? images : originalQuery(selector);
  const api = env.expose('index-home-muslim-abaya.js', '{ scheduleHeroSlideImages, setTotal(n) { heroTotalRef = n; } }');
  api.setTotal(3); api.scheduleHeroSlideImages(); env.dispatch('touchstart'); env.dispatch('scroll');
  assert.equal(images.filter(im => im.getAttribute('data-src')).length, 3);
  env.dispatch('load'); env.flushTimeouts(); env.flushIdle(); assert.equal(images.filter(im => im.getAttribute('data-src')).length, 2);
});

test('unchanged header height does not repeatedly mutate page spacing', () => {
  const env = environment(); const mount = new env.El(), header = new env.El(); mount.querySelector = () => header; env.ids.set('site-header-mount', mount);
  const api = env.expose('site-header.js', '{ syncSiteHeaderOffset }'); api.syncSiteHeaderOffset(); const writes = env.count.styleWrites;
  api.syncSiteHeaderOffset(); api.syncSiteHeaderOffset(); assert.equal(env.count.styleWrites, writes);
  header._offsetHeight = 172; api.syncSiteHeaderOffset(); assert.equal(mount.style.minHeight, '172px'); assert.equal(env.count.styleWrites, writes + 2);
});

test('header observer batches layout work and responds to actual height changes', () => {
  const env = environment(); const mount = new env.El(), header = new env.El(); mount.querySelector = () => header; env.ids.set('site-header-mount', mount);
  const api = env.expose('site-header.js', '{ syncSiteHeaderOffset, observeSiteHeaderSize: typeof observeSiteHeaderSize === "function" ? observeSiteHeaderSize : null }');
  api.syncSiteHeaderOffset(); api.observeSiteHeaderSize(mount); env.count.layoutReads = 0; env.notifySize(); env.notifySize(); env.notifySize();
  assert.equal(env.frames.size, 1); env.flushFrames(); assert.equal(env.count.layoutReads, 1);
  header._offsetHeight = 210; env.notifySize(); env.flushFrames(); assert.equal(mount.style.minHeight, '210px');
});

test('touch scrolling does not trigger speculative page fetch listeners', () => {
  const env = environment(); const api = env.expose('site-header.js', '{ initFastNavigation }'); api.initFastNavigation();
  env.ctx.document.createElement = () => { throw new Error('Touch should not prefetch a page'); };
  const anchor = { getAttribute: () => '/abaya' }; env.dispatchDocument('touchstart', { target: { closest: () => anchor } }); env.flushTimeouts();
});

test('open mobile footer panel survives height-only resize; width breakpoint still updates', () => {
  const env = environment(); const api = env.expose('site-footer.js', '{ syncFooterPanels }'); api.syncFooterPanels(true);
  env.panels[0].open = true; api.syncFooterPanels(); assert.equal(env.panels[0].open, true);
  env.state.width = 1200; api.syncFooterPanels(); assert.equal(env.panels[0].open, true);
  env.state.width = 390; api.syncFooterPanels(); assert.equal(env.panels[0].open, false);
});

for (const resizeObserver of [true, false]) test(`review carousel ignores height-only resize (${resizeObserver ? 'observer' : 'fallback'})`, () => {
  const env = environment({ resizeObserver }); const track = new env.El(); track.width = 390;
  track.appendChild(new env.El('ma-review-shot-card')); track.appendChild(new env.El('ma-review-shot-card'));
  const api = env.expose('customer-reviews.js', '{ initCarousel }'); api.initCarousel(track)();
  const clones = env.count.clones, animations = env.count.animations;
  env.notifySize(); env.flushTimeouts(); assert.equal(env.count.clones, clones); assert.equal(env.count.animations, animations);
  track.width = 600; env.notifySize(); env.flushTimeouts(); assert.ok(env.count.clones > clones); assert.equal(env.count.animations, animations + 1);
});

test('all changed JavaScript still parses', () => {
  for (const file of ['site-header.js', 'site-footer.js', 'customer-reviews.js', 'index-home-muslim-abaya.js']) new vm.Script(source(file), { filename: file });
});
test('late catalog-ready notification preserves rendered cards; explicit refresh still renders', () => {
  const env = environment();
  const api = env.expose('index-home-muslim-abaya.js', '{ prepare(fn) { renderAll = fn; rendered = true; } }');
  let paints = 0; api.prepare(() => { paints++; return true; });
  env.ctx.__homeRefreshCatalog({ initial: true });
  assert.equal(paints, 0);
  env.ctx.__homeRefreshCatalog();
  assert.equal(paints, 1);
});
test('header waits for the static homepage catalog instead of loading duplicate scripts', () => {
  const env = environment(), bundle = new env.El();
  env.ctx.document.querySelector = selector => selector.includes('home-render.min.js') ? bundle : null;
  const api = env.expose('site-header.js', '{ ensureProductCatalog }');
  let finished = 0; api.ensureProductCatalog(() => finished++);
  assert.equal(finished, 0);
  assert.equal(bundle.listeners.get('load').length, 1);
  env.ctx.CATALOG_SECTIONS = [{ key: 'abaya' }]; env.ctx.CATEGORY_PRODUCTS = {};
  bundle.emit('load');
  assert.equal(finished, 1);
  assert.equal(bundle.getAttribute('data-loaded'), '1');
});

// ---- Site-wide guards for smooth phone scrolling (added 2026-11). Keep these passing. ----
test('touch screens: frosted-glass blur is off site-wide and footer animations stop', () => {
  const css = fs.readFileSync(path.join(root, 'site-header.css'), 'utf8');
  const block = css.match(/@media\s*\(hover:\s*none\),\s*\(pointer:\s*coarse\),\s*\(max-width:\s*900px\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(block, 'site-header.css must keep the touch-screen performance block at the end');
  assert.match(block[1], /\*,\s*\*::before,\s*\*::after\s*\{\s*-webkit-backdrop-filter:\s*none\s*!important;\s*backdrop-filter:\s*none\s*!important;/);
  assert.match(block[1], /\.msf-footer[^{]*\{\s*animation:\s*none\s*!important;/);
  assert.match(css, /\.ah-btn-spin\s*\{\s*animation-play-state:\s*paused\s*!important;/);
});

test('every storefront page loads site-header.css (where the phone performance rules live)', () => {
  const skip = /^(admin|product-manager|product-attributes|stock-analytics|product-links|courier-management|google[0-9a-f]{10,}\.html$|muslim-abaya-premium-modal|size-chart|support-agent-telegram|apps-script-copy)/;
  const pages = fs.readdirSync(root).filter(f => f.endsWith('.html') && !skip.test(f));
  const missing = pages.filter(f => !/site-header(\.min)?\.css/.test(fs.readFileSync(path.join(root, f), 'utf8')));
  assert.deepEqual(missing, []);
});

test('scroll, touch and wheel listeners in storefront scripts are passive', () => {
  const files = fs.readdirSync(root).filter(f => f.endsWith('.js') && !/\.min\.js$|^admin|^product-manager|^stock-analytics/.test(f));
  const bad = [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    const re = /addEventListener\(\s*['"](scroll|touchmove|touchstart|wheel)['"]/g;
    let m;
    while ((m = re.exec(src))) {
      let depth = 0, i = m.index + 'addEventListener'.length, end = src.length;
      for (; i < src.length; i++) { const c = src[i]; if (c === '(') depth++; else if (c === ')') { depth--; if (depth === 0) { end = i; break; } } }
      if (!/passive\s*:\s*true/.test(src.slice(m.index, end + 1))) bad.push(f + ': ' + m[1]);
    }
  }
  assert.deepEqual(bad, [], 'add { passive: true } so the browser can scroll without waiting for JavaScript');
});

test('tracking (GTM) and the chat widget never start mid-swipe; header mount does not force layout', () => {
  const src = fs.readFileSync(path.join(root, 'site-header.js'), 'utf8');
  assert.match(src, /window\.maRunWhenStill = function/);
  assert.match(src, /Date\.now\(\) - lastMove < 700/);
  assert.match(src, /window\.maRunWhenStill\(run\)/);
  assert.match(fs.readFileSync(path.join(root, 'site-footer.js'), 'utf8'), /window\.maRunWhenStill\(loadSupportChat\)/);
  assert.doesNotMatch(src.slice(src.indexOf('function mountHeader'), src.indexOf('function mountHeader') + 2600), /\n\s*syncSiteHeaderOffset\(\);/, 'mountHeader must not force a layout');
});

test('every local card photo has its small phone copy (run python3 scripts/build-card-thumbs.py)', () => {
  const ctx = { window: {} }; ctx.window = ctx; vm.runInNewContext(fs.readFileSync(path.join(root, 'category-products.js'), 'utf8'), ctx);
  const missing = new Set();
  for (const list of Object.values(ctx.CATEGORY_PRODUCTS || {})) for (const p of list || []) {
    const img = String(p.image || '').replace(/^\.?\//, '');
    if (!img.startsWith('images/') || /^images\/(card|card-avif|hero-banner|uploads)\//.test(img) || /[?#]/.test(img)) continue;
    if (!fs.existsSync(path.join(root, 'images/card', img + '.webp')) || !fs.existsSync(path.join(root, 'images/card-avif', img + '.avif'))) missing.add(img);
  }
  assert.deepEqual([...missing], []);
});

test('product photos come only from our own site (no outside hosts)', () => {
  const bad = [];
  for (const f of ['category-products.js', 'product-links-data.js']) {
    for (const m of fs.readFileSync(path.join(root, f), 'utf8').matchAll(/["'](https?:\/\/[^"'\/]+)\//g)) {
      if (!/^https:\/\/(images\.)?muslimabaya\.com$/.test(m[1])) bad.push(f + ': ' + m[1]);
    }
  }
  assert.deepEqual([...new Set(bad)], []);
});
