/* Phone support shared by every admin page (the styles are in admin-core.css, "Phones" section):
   1) a bottom bar with the pages used every day and the full menu;
   2) wide tables become cards: each cell gets its column name as data-label.
   Navigation and presentation only — no data is read or written. */
(function () {
  'use strict';
  var doc = document, html = doc.documentElement;
  function byId(id) { return doc.getElementById(id); }
  function icon(d) { return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; }
  var LINKS = [
    { href: 'admin-dashboard.html', match: /^admin-dashboard/, label: 'হোম', icon: '<path d="M3 11 12 4l9 7v9h-6v-6H9v6H3z"/>' },
    { href: 'admin-orders.html', match: /^admin-order(s|-new)?(\.html)?$/, label: 'অর্ডার', icon: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>' },
    { href: 'product-manager.html', match: /^product-/, label: 'প্রোডাক্ট', icon: '<path d="M4 8h16l-1 12H5zM8 8a4 4 0 0 1 8 0"/>' },
    { href: 'admin-inbox.html', match: /^admin-inbox/, label: 'ইনবক্স', icon: '<path d="M4 5h16v11H9l-5 4z"/>' }
  ];
  function sidebar() { return byId('admSidebar') || byId('pnSide'); }
  // A staff account does not see every page; the bottom bar must not offer what the menu hides.
  function allowed(href) {
    var side = sidebar();
    if (!side) return true;
    var a = side.querySelector('a[href^="' + href + '"]');
    return !a || !(a.hidden || a.closest('[hidden]') || a.style.display === 'none');
  }
  function openMenu() {
    var btn = byId('admMenuBtn') || byId('pnMenuBtn') || byId('menuBtn');
    if (btn) { btn.click(); return; }
    var side = sidebar(), back = byId('admSbBackdrop');
    if (side) { side.classList.add('is-open'); if (back) back.classList.add('is-open'); }
    else location.href = 'admin-links.html'; // small pages without a sidebar
  }
  function buildBar() {
    if (byId('maMobileNav')) return;
    var here = location.pathname.split('/').pop() || '';
    var nav = doc.createElement('nav');
    nav.id = 'maMobileNav';
    nav.className = 'ma-mnav';
    nav.setAttribute('aria-label', 'মোবাইল মেনু');
    nav.innerHTML = LINKS.map(function (l) {
      var on = l.match.test(here);
      return '<a href="' + l.href + '"' + (on ? ' class="is-on" aria-current="page"' : '') + '>' + icon(l.icon) + '<span>' + l.label + '</span></a>';
    }).join('') + '<button type="button" id="maMobileMenu">' + icon('<path d="M4 6h16M4 12h16M4 18h16"/>') + '<span>মেনু</span></button>';
    doc.body.appendChild(nav);
    html.classList.add('ma-has-mnav');
    byId('maMobileMenu').addEventListener('click', openMenu);
    function sync() {
      LINKS.forEach(function (l, i) { var a = nav.children[i], show = allowed(l.href); if (a.hidden === show) a.hidden = !show; });
    }
    sync();
    if (sidebar() && window.MutationObserver) new MutationObserver(sync).observe(sidebar(), { attributes: true, subtree: true, attributeFilter: ['hidden', 'style'] });
    // The bar must not sit on top of the keyboard while typing.
    var typing = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=file]),textarea,[contenteditable=true]';
    doc.addEventListener('focusin', function (e) { html.classList.toggle('ma-typing', !!(e.target.matches && e.target.matches(typing))); });
    doc.addEventListener('focusout', function () { html.classList.remove('ma-typing'); });
  }

  // These tables have their own phone layout already.
  var OWN_LAYOUT = '#ordTable,.pm-wp-table,.sz-table,.no-table,.cr-rate-table,.dv-table,.ms-table';
  function labelTable(table) {
    if (table.matches(OWN_LAYOUT) || table.closest('.adm-sidebar') || !table.tHead || !table.tHead.rows.length) return;
    var head = table.tHead.rows[table.tHead.rows.length - 1], names = [];
    Array.prototype.forEach.call(head.cells, function (th) { for (var i = 0; i < (th.colSpan || 1); i++) names.push(th.textContent.trim().replace(/\s+/g, ' ')); });
    if (names.length < 3) return;
    if (!table.classList.contains('ma-cards')) {
      table.classList.add('ma-cards');
      if (table.parentElement) table.parentElement.classList.add('ma-cards-wrap');
    }
    Array.prototype.forEach.call(table.tBodies, function (body) {
      Array.prototype.forEach.call(body.rows, function (row) {
        var col = 0;
        Array.prototype.forEach.call(row.cells, function (cell) {
          var full = cell.colSpan > 1, name = full ? '' : (names[col] || '');
          col += cell.colSpan || 1;
          if (cell.classList.contains('ma-full') !== full) cell.classList.toggle('ma-full', full);
          if (!cell.hasAttribute('data-label')) cell.setAttribute('data-label', name);
        });
      });
    });
  }
  function labelAll() { Array.prototype.forEach.call(doc.querySelectorAll('table'), labelTable); }
  function watchTables() {
    labelAll();
    if (!window.MutationObserver) return;
    var queued = false;
    new MutationObserver(function () {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () { queued = false; labelAll(); });
    }).observe(doc.body, { childList: true, subtree: true });
  }
  function boot() {
    html.classList.add('ma-mobile');
    watchTables();
    if (!doc.body.classList.contains('ma-no-mnav')) buildBar();
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot); else boot();
})();
