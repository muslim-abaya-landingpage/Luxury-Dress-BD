(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var state = { tab: 'sales', range: '30d', analytics: null, orders: [], ordersScanned: 0, loading: false };
  var MAX_ORDER_PAGES = 10; // caps customer/employee aggregation to ~2000 recent orders per load
  function esc(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]); }); }
  function money(value) { var n = Number(value); return isFinite(n) ? '৳' + n.toLocaleString('en-US') : '—'; }
  function isDelivered(o) { return String(o.status || '').toLowerCase() === 'delivered'; }
  function isReturned(o) { return /return|cancel|fake/i.test(String(o.status || '')); }

  var TABS = ['sales', 'product', 'customer', 'employee'];
  function switchTab(tab) {
    if (TABS.indexOf(tab) < 0) tab = 'sales';
    state.tab = tab;
    Array.prototype.forEach.call($('rpTabs').querySelectorAll('button'), function (b) { var on = b.getAttribute('data-tab') === tab; b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', String(on)); });
    TABS.forEach(function (t) { $('rp' + t.charAt(0).toUpperCase() + t.slice(1) + 'Panel').hidden = t !== tab; });
  }

  function renderSales() {
    var a = state.analytics;
    if (!a) return;
    var s = a.summary || {};
    $('rpTotalOrders').textContent = s.totalOrders || 0;
    $('rpTotalValue').textContent = money(s.totalOrderValue);
    $('rpDeliveredCount').textContent = s.deliveredCount || 0;
    $('rpDeliveredValue').textContent = money(s.deliveredSalesValue);
    $('rpReturnedCount').textContent = (s.returnedCount || 0) + (s.cancelledCount || 0);
    $('rpCustomerCount').textContent = s.customerCount || '—';
    $('rpRepeatCount').textContent = s.repeatCustomerCount ? s.repeatCustomerCount + ' repeated' : '';
    var months = a.salesByMonth || [];
    $('rpMonthRows').innerHTML = months.length ? months.map(function (m) {
      return '<tr><td>' + esc(m.month) + '</td><td>' + (m.orders || 0) + '</td><td>' + money(m.revenue) + '</td><td>' + (m.deliveredOrders || 0) + '</td><td>' + money(m.deliveredSales) + '</td></tr>';
    }).join('') : '<tr><td colspan="5" class="cm-empty">এই সময়সীমায় কোনো অর্ডার নেই।</td></tr>';
    var sources = a.sourceBreakdown || [];
    $('rpSourceRows').innerHTML = sources.length ? sources.map(function (x) {
      var rate = x.successRate == null ? '—' : x.successRate + '%';
      var low = x.successRate != null && x.successRate < 60 ? ' style="color:#b42318;font-weight:700"' : '';
      return '<tr><td>' + esc(x.source) + '</td><td>' + (x.orders || 0) + '</td><td>' + (x.delivered || 0) + '</td><td>' + (x.failed || 0) +
        '</td><td>' + (x.fake || 0) + '</td><td' + low + '>' + rate + '</td><td>' + money(x.deliveredValue || 0) + '</td></tr>';
    }).join('') : '<tr><td colspan="7" class="cm-empty">' + esc(a.sourceMessage || 'উৎসের তথ্য নেই।') + '</td></tr>';
  }

  function renderProduct() {
    var a = state.analytics;
    if (!a) return;
    var cats = a.topCategories || [];
    $('rpCategoryRows').innerHTML = cats.length ? cats.map(function (c) {
      return '<tr><td>' + esc(c.category || c.name) + '</td><td>' + (c.qty || 0) + '</td></tr>';
    }).join('') : '<tr><td colspan="2" class="cm-empty">কোনো তথ্য নেই।</td></tr>';
    var sizes = a.topSizes || [];
    $('rpSizeRows').innerHTML = sizes.length ? sizes.map(function (s) {
      return '<tr><td>' + esc(s.size || s.name) + '</td><td>' + (s.qty || 0) + '</td></tr>';
    }).join('') : '<tr><td colspan="2" class="cm-empty">কোনো তথ্য নেই।</td></tr>';
  }

  /* ---- worked out from the order list (pure, tested in Node) ---- */
  function dayOf(o) { var m = /^(\d{1,2})-(\d{1,2})-(\d{4})/.exec(String(o.time || '').trim()); return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : ''; }
  function firstDay(range, now) {
    var t = new Date((now || Date.now()) + 6 * 3600000), iso = function (d) { return d.toISOString().slice(0, 10); };
    if (range === 'today') return iso(t);
    if (range === '7d' || range === '30d') return iso(new Date(t.getTime() - (range === '7d' ? 6 : 29) * 86400000));
    if (range === 'month') return iso(t).slice(0, 8) + '01';
    return '';
  }
  function statusOf(o) { return String(o.status || 'Pending').trim().toLowerCase(); }
  function isFake(o) { return /^(fake|fraud)$/.test(statusOf(o)); }
  function real(orders) { return orders.filter(function (o) { return !o.isTestOrder; }); }
  function within(orders, range, now) { var from = firstDay(range, now); return orders.filter(function (o) { return !from || dayOf(o) >= from; }); }
  function tally(list, key) {
    var map = {};
    list.forEach(function (x) { var k = String(x[key] || '').trim() || 'Not saved'; map[k] = (map[k] || 0) + 1; });
    return Object.keys(map).map(function (k) { return { name: k, count: map[k] }; }).sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name); });
  }

  /** Customers by phone number. Orders arrive newest first. Fake orders do not make a customer. */
  function customerReport(orders, range, now) {
    var map = {}, list = [];
    real(orders).forEach(function (o) {
      var phone = String(o.phone || '').trim();
      if (!phone || isFake(o)) return;
      var c = map[phone]; if (!c) { c = map[phone] = { phone: phone, name: '', address: '', source: '', district: '', orders: 0, delivered: 0, first: '', last: '' }; list.push(c); }
      var day = dayOf(o);
      c.orders++; if (isDelivered(o)) c.delivered++;
      if (day && (!c.first || day < c.first)) c.first = day;
      if (day && day >= c.last) { c.last = day; }
      c.name = c.name || o.name || ''; c.address = c.address || o.address || ''; c.district = c.district || o.district || ''; c.source = c.source || o.source || '';
    });
    var from = firstDay(range, now), active = list.filter(function (c) { return !from || c.last >= from; });
    return {
      total: list.length, active: active.length,
      fresh: list.filter(function (c) { return !from || c.first >= from; }).length,
      repeated: active.filter(function (c) { return c.orders > 1; }).length,
      sources: tally(active, 'source'), areas: tally(active, 'district'),
      latest: list.slice().sort(function (a, b) { return a.last < b.last ? 1 : a.last > b.last ? -1 : 0; }).slice(0, 10),
      top: list.filter(function (c) { return c.orders > 1; }).sort(function (a, b) { return b.orders - a.orders || b.delivered - a.delivered; }).slice(0, 10)
    };
  }

  /** What each line of an order cost: the saved text ends with "× 1 pcs = ৳550". */
  function linesOf(o) {
    var texts = o.items || [], cart = o.cartItems || [];
    var price = function (t) { var m = /=\s*৳\s*([\d,]+)/.exec(String(t || '')); return m ? Number(m[1].replace(/,/g, '')) : null; };
    var rows = cart.length ? cart.map(function (c, i) { return { id: c.id, name: c.name, qty: c.qty || 1, value: cart.length === texts.length ? price(texts[i]) : null }; })
      : texts.map(function (t) { var q = /×\s*(\d+)/.exec(t); return { id: '', name: String(t).replace(/\s*(?:\[Color:|\(Body\b|·|×).*$/i, '').trim(), qty: q ? Number(q[1]) : 1, value: price(t) }; });
    // One line only: its price is the order's subtotal even when the text does not say so.
    if (rows.length === 1 && rows[0].value == null) rows[0].value = Number(o.subtotal) || 0;
    return rows.filter(function (r) { return r.name || r.id; });
  }
  function nameKey(v) { return String(v || '').toLowerCase().replace(/\s*\[color:.*?\]/g, '').replace(/\s+/g, ' ').trim(); }

  /** Per product: ordered, sold (delivered), money, and how far its orders got. */
  function productReport(orders, range, catalog, now, stats) {
    var byId = {}, byName = {}, map = {};
    (catalog || []).forEach(function (p) { if (p.id) byId[p.id] = byId[p.id] || p; var n = nameKey(p.name); if (n) byName[n] = byName[n] || p; });
    within(real(orders), range, now).forEach(function (o) {
      if (isFake(o)) return;
      var st = statusOf(o), done = st === 'delivered', failed = /return|cancel/.test(st), seen = {};
      linesOf(o).forEach(function (l) {
        var p = byId[l.id] || byName[nameKey(l.name)] || null, key = p ? p.id || nameKey(p.name) : nameKey(l.name);
        var x = map[key] || (map[key] = { key: key, name: p ? p.name : l.name, image: p ? p.image || (p.images || [])[0] || '' : '', price: p ? Number(p.price) || 0 : 0, orders: 0, items: 0, value: 0, unpriced: 0, sold: 0, revenue: 0, soldOrders: 0, failed: 0, confirmed: 0, shipped: 0 });
        x.items += l.qty; if (l.value == null) x.unpriced++; else x.value += l.value;
        if (done) { x.sold += l.qty; x.revenue += l.value || 0; }
        if (seen[key]) return; seen[key] = true;
        x.orders++;
        if (done) x.soldOrders++; if (failed) x.failed++;
        if (/^(confirmed|processing|shipped|delivered)$/.test(st)) x.confirmed++;
        if (/^(shipped|delivered)$/.test(st)) x.shipped++;
      });
    });
    Object.keys(stats || {}).forEach(function (id) {
      var p = byId[id], key = p ? p.id : '';
      if (!p) return;
      var x = map[key] || (map[key] = { key: key, name: p.name, image: p.image || (p.images || [])[0] || '', price: Number(p.price) || 0, orders: 0, items: 0, value: 0, unpriced: 0, sold: 0, revenue: 0, soldOrders: 0, failed: 0, confirmed: 0, shipped: 0 });
      x.views = (x.views || 0) + stats[id].views; x.carts = (x.carts || 0) + stats[id].carts;
    });
    return Object.keys(map).map(function (k) { var x = map[k]; x.views = x.views || 0; x.carts = x.carts || 0; var end = x.soldOrders + x.failed; x.success = end ? Math.round(x.soldOrders / end * 100) : null; return x; })
      .sort(function (a, b) { return b.items - a.items || b.orders - a.orders || b.views - a.views || a.name.localeCompare(b.name); });
  }

  var api = { customerReport: customerReport, productReport: productReport, linesOf: linesOf, firstDay: firstDay };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }

  function bars(el, list) {
    var max = list.length ? list[0].count : 0, more = list.slice(8).reduce(function (n, x) { return n + x.count; }, 0);
    var rows = list.slice(0, 8).concat(more ? [{ name: 'Others', count: more }] : []);
    $(el).innerHTML = rows.length ? rows.map(function (x) { return '<div class="ms-bar"><span title="' + esc(x.name) + '">' + esc(x.name) + '</span><i><u style="width:' + Math.max(2, Math.min(100, x.count / max * 100)) + '%"></u></i><b>' + x.count + '</b></div>'; }).join('') : '<p class="cm-empty">এই সময়ে কোনো কাস্টমার নেই।</p>';
  }
  function renderCustomers() {
    var r = customerReport(state.orders, state.range);
    $('rpCustTotal').textContent = r.total; $('rpCustNew').textContent = r.fresh; $('rpCustRepeat').textContent = r.repeated; $('rpCustActive').textContent = r.active;
    bars('rpCustSources', r.sources); bars('rpCustAreas', r.areas);
    $('rpLatestRows').innerHTML = r.latest.map(function (c) { return '<tr><td>' + esc(c.name || '—') + '</td><td>' + esc(c.phone) + '</td><td>' + esc(c.address || c.district || '—') + '</td></tr>'; }).join('') || '<tr><td colspan="3" class="cm-empty">কোনো কাস্টমার নেই।</td></tr>';
    $('rpCustomerRows').innerHTML = r.top.map(function (c) { return '<tr><td>' + esc(c.name || '—') + '</td><td>' + esc(c.phone) + '</td><td>' + c.orders + '</td><td>' + c.delivered + '</td></tr>'; }).join('') || '<tr><td colspan="4" class="cm-empty">একাধিকবার অর্ডার করা কাস্টমার নেই।</td></tr>';
  }

  var products = [], chosen = '';
  function photo(x) { return '<span class="ms-thumb">' + (x.image ? '<img src="' + esc(x.image) + '" alt="" loading="lazy">' : '') + '</span>'; }
  function renderProducts() {
    var cat = [], all = window.CATEGORY_PRODUCTS || {};
    Object.keys(all).forEach(function (k) { if (Array.isArray(all[k])) cat = cat.concat(all[k]); });
    products = productReport(state.orders, state.range, cat, 0, state.stats);
    $('rpProductRows').innerHTML = products.map(function (x, i) {
      return '<tr><td><button type="button" class="ms-prod" data-product="' + i + '">' + photo(x) + '<span>' + esc(x.name) + '</span></button></td><td>' + x.views + '</td><td>' + x.carts + '</td><td>' + x.orders + '</td><td>' + x.items + '</td><td>' + x.sold + '</td><td>' + money(x.revenue) + '</td><td>' + x.failed + '</td><td>' + (x.success == null ? '—' : x.success + '%') + '</td></tr>';
    }).join('') || '<tr><td colspan="9" class="cm-empty">এই সময়ে কোনো অর্ডার নেই।</td></tr>';
    $('rpViewNote').textContent = state.statsError ? 'Views ও Cart Adds আনা যায়নি।' : state.statsSince ? 'Views ও Cart Adds গোনা শুরু হয়েছে ' + state.statsSince + ' থেকে; তার আগের সংখ্যা নেই।' : 'Views ও Cart Adds এখনো জমা হয়নি।';
    renderDetail();
  }
  function renderDetail() {
    var box = $('rpProductDetail'), x = products.filter(function (p) { return p.key === chosen; })[0];
    box.hidden = !x; if (!x) return;
    var tile = function (l, v, s) { return '<div><small>' + l + '</small><b>' + v + '</b>' + (s ? '<em>' + s + '</em>' : '') + '</div>'; };
    // Views → orders is honest only when views were counted for the whole period.
    var from = firstDay(state.range), whole = state.statsSince && from && from >= state.statsSince;
    var steps = [['Views', x.views], ['Cart Adds', x.carts], ['Orders', x.orders], ['Confirmed', x.confirmed], ['Shipped', x.shipped], ['Delivered', x.soldOrders]];
    var top = Math.max.apply(null, steps.map(function (s) { return s[1]; }));
    box.innerHTML = '<div class="ms-detail-head">' + photo(x) + '<div><h2>' + esc(x.name) + '</h2><p>' + (x.price ? money(x.price) : 'বর্তমান ক্যাটালগে নেই') + '</p></div><button type="button" class="adm-btn" data-close>Close</button></div>' +
      '<div class="ms-detail"><div class="ms-tiles is-3">' + tile('Total Order', x.items + ' items', x.orders + ' orders') + tile('Order Value', money(x.value), x.unpriced ? x.unpriced + 'টি পুরোনো লাইনের দাম সেভ নেই' : x.orders + ' orders') + tile('Success Rate', x.success == null ? '—' : x.success + '%', 'Delivered ÷ finished') +
      tile('Total Sold', x.sold + ' items', x.soldOrders + ' orders') + tile('Revenue', money(x.revenue), 'Delivered only') + tile('Cancelled / Returned', x.failed, 'orders') + tile('Conversion Rate', whole && x.views ? Math.round(x.orders / x.views * 1000) / 10 + '%' : '—', whole ? 'Views → Orders' : 'পুরো সময়ের Views এখনো নেই') + '</div>' +
      '<ol class="ms-funnel" aria-label="অর্ডার কত দূর গেছে">' + steps.map(function (s, i) { return '<li class="is-' + i + '" style="--w:' + (top ? Math.max(30, s[1] / top * 100) : 30) + '%"><span>' + s[0] + ' · <b>' + s[1] + '</b></span></li>'; }).join('') + '</ol></div>';
  }

  // Views and cart adds are counted by the shop's Cloudflare Worker.
  function loadStats() {
    var s = MaAdmin.getSession && MaAdmin.getSession(), mine = state.range;
    if (!s || !s.token) return Promise.resolve();
    return fetch('/_ma/admin/product-stats?from=' + firstDay(mine) + '&token=' + encodeURIComponent(s.token), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (r) {
      if (!r.ok) throw new Error(r.error);
      if (mine !== state.range) return;
      state.stats = r.products || {}; state.statsSince = r.since || ''; state.statsError = false;
    }).catch(function () { if (mine === state.range) { state.stats = {}; state.statsError = true; } }).then(function () { if (state.orders.length) renderProducts(); });
  }

  function renderEmployees() {
    var groups = {};
    within(real(state.orders), state.range).forEach(function (o) {
      var name = String(o.assignedTo || '').trim();
      if (!name) return;
      if (!groups[name]) groups[name] = { name: name, orders: 0, delivered: 0, returned: 0, value: 0 };
      groups[name].orders++;
      if (isDelivered(o)) { groups[name].delivered++; groups[name].value += Number(o.total) || 0; }
      if (isReturned(o)) groups[name].returned++;
    });
    var list = Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) { return b.orders - a.orders; });
    $('rpEmployeeRows').innerHTML = list.length ? list.map(function (e) {
      return '<tr><td>' + esc(e.name) + '</td><td>' + e.orders + '</td><td>' + e.delivered + '</td><td>' + e.returned + '</td><td>' + money(e.value) + '</td></tr>';
    }).join('') : '<tr><td colspan="5" class="cm-empty">এই সময়ের কোনো অর্ডারে কর্মী অ্যাসাইন করা নেই।</td></tr>';
  }
  function renderLists() { renderCustomers(); renderProducts(); renderEmployees(); }

  function loadAnalytics() {
    return MaAdmin.getAnalyticsV2 ? MaAdmin.getAnalyticsV2({ range: state.range }).then(function (res) {
      state.analytics = res;
      renderSales();
      renderProduct();
    }) : MaAdmin.call('AdminAnalyticsV2', { Range: state.range }).then(function (res) {
      state.analytics = res;
      renderSales();
      renderProduct();
    });
  }

  // Open and archived (cancelled, fake) orders are two separate lists on the server; the reports need both.
  function loadOrdersForAggregates() {
    var cut = false;
    function read(view) {
      var out = [], pages = 0;
      function next(cursor) {
        var params = { Limit: 200, OrderView: view };
        if (cursor) params.Cursor = cursor;
        return MaAdmin.call('AdminOrderList', params, { maxAgeMs: 0 }).then(function (res) {
          out = out.concat(Array.isArray(res.orders) ? res.orders : []);
          var more = Number(res.nextCursor) || 0;
          if (more && ++pages < MAX_ORDER_PAGES) return next(more);
          if (more) cut = true;
          return out;
        });
      }
      return next(0);
    }
    return Promise.all([read('real'), read('archive')]).then(function (parts) {
      state.orders = parts[0].concat(parts[1]).sort(function (a, b) { return (b.row || 0) - (a.row || 0); });
      state.cut = cut;
      renderLists();
    });
  }

  function load() {
    if (state.loading) return;
    state.loading = true;
    $('rpLoadState').textContent = 'লোড হচ্ছে…';
    $('rpRefresh').disabled = true;
    Promise.all([loadAnalytics(), loadOrdersForAggregates(), loadStats()]).then(function () {
      $('rpLoadState').textContent = state.cut ? 'অর্ডার অনেক বেশি, তাই Product, Customer ও Employee রিপোর্ট শুধু সাম্প্রতিক অর্ডার থেকে।' : '';
    }).catch(function (err) {
      $('rpLoadState').textContent = 'লোড করা যায়নি: ' + err.message;
    }).finally(function () { state.loading = false; $('rpRefresh').disabled = false; });
  }

  function bind() {
    $('rpTabs').addEventListener('click', function (e) {
      var b = e.target.closest('[data-tab]'); if (!b) return;
      location.hash = b.getAttribute('data-tab');
    });
    window.addEventListener('hashchange', function () { switchTab(location.hash.slice(1)); });
    switchTab(location.hash.slice(1));
    $('rpProductRows').addEventListener('click', function (e) {
      var b = e.target.closest('[data-product]'); if (!b) return;
      chosen = products[Number(b.getAttribute('data-product'))].key; renderDetail();
      $('rpProductDetail').scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
    $('rpProductDetail').addEventListener('click', function (e) { if (e.target.closest('[data-close]')) { chosen = ''; renderDetail(); } });
    $('rpRange').addEventListener('change', function (e) { state.range = e.target.value; state.stats = {}; if (state.orders.length) renderLists(); loadStats(); loadAnalytics().catch(function (err) { $('rpLoadState').textContent = 'লোড করা যায়নি: ' + err.message; }); });
    $('rpRefresh').addEventListener('click', load);
  }

  document.addEventListener('DOMContentLoaded', function () {
    bind();
    MaAdminGuard.require().then(function (session) {
      if (!session) return;
      load();
    }).catch(function () { $('rpLoadState').textContent = 'Admin login প্রয়োজন।'; });
  });
})();
