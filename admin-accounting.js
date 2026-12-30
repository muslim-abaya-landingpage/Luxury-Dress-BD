(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var state = { range: '30d' };
  function esc(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]); }); }
  function money(value) { var n = Number(value); return isFinite(n) ? '৳' + n.toLocaleString('en-US') : '—'; }

  function renderSummary(res) {
    $('acIncome').textContent = money(res.income);
    $('acExpense').textContent = money(res.expense);
    state.simpleNet = res.net;
    renderNet();
  }

  // One "net" on the page: the profit of the daily table. Staff who may not see buying prices get income − expense, named as such.
  function renderNet() {
    var pnl = state.pnl && state.pnl.range === state.range ? state.pnl.net : null, net = pnl == null ? state.simpleNet : pnl;
    if (net == null) return;
    $('acNet').textContent = money(net);
    $('acNet').style.color = Number(net) < 0 ? '#b91c1c' : '';
    $('acNetNote').textContent = pnl == null ? 'কেনা দাম ও কুরিয়ার চার্জ বাদ দেওয়া হয়নি' : 'কেনা দাম, কুরিয়ার ও খরচ বাদ দিয়ে';
  }

  var expenses = [];
  function renderExpenses(list) {
    expenses = list;
    var select = $('acCatFilter'), chosen = select.value, names = list.map(function (x) { return x.category; }).filter(function (c, i, a) { return c && a.indexOf(c) === i; }).sort();
    if (chosen && names.indexOf(chosen) < 0) names.push(chosen);
    select.innerHTML = '<option value="">All expenses</option>' + names.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');
    select.value = chosen;
    paintExpenses();
  }
  function paintExpenses() {
    var only = $('acCatFilter').value, list = expenses.filter(function (x) { return !only || x.category === only; });
    $('acExpenseRows').innerHTML = list.length ? list.map(function (x) {
      return '<tr><td>' + esc(x.date) + '</td><td>' + esc(x.category) + '</td><td>' + money(x.amount) + '</td><td>' + esc(x.note || '—') + '</td><td>' + esc(x.recordedBy || '—') + '</td></tr>';
    }).join('') : '<tr><td colspan="5" class="cm-empty">এই সময়সীমায় কোনো খরচ লেখা হয়নি।</td></tr>';
  }

  function renderPnl(res) {
    var days = Array.isArray(res.days) ? res.days : [];
    var cell = function (n) { return '<td style="' + (Number(n) < 0 ? 'color:#b91c1c;font-weight:700' : 'font-weight:700') + '">' + money(n) + '</td>'; };
    $('acPnlRows').innerHTML = days.length ? days.map(function (d) {
      return '<tr><td>' + esc(d.date) + '</td><td>' + esc(d.orders) + (d.uncostedOrders ? ' <small title="এই অর্ডারগুলোর কিছু পণ্যের কেনা দাম বসানো নেই">(' + esc(d.uncostedOrders) + 'টির দাম নেই)</small>' : '') + '</td>' +
        '<td>' + money(d.sales) + '</td><td>' + money(d.productCost) + '</td><td>' + money(d.courier) + '</td><td>' + money(d.expense) + '</td>' + cell(d.net) + '</tr>';
    }).join('') : '<tr><td colspan="7" class="cm-empty">এই সময়সীমায় কোনো Delivered অর্ডার বা খরচ নেই।</td></tr>';
    var t = res.totals || {};
    $('acPnlTotal').innerHTML = days.length ? '<tr><th>মোট</th><th>' + esc(t.orders || 0) + '</th><th>' + money(t.sales) + '</th><th>' + money(t.productCost) + '</th><th>' + money(t.courier) + '</th><th>' + money(t.expense) + '</th>' + cell(t.net).replace(/^<td/, '<th').replace(/td>$/, 'th>') + '</tr>' : '';
    state.pnl = { range: res.range, net: Number(t.net) || 0 };
    renderNet();
    if (t.uncostedOrders) $('acPnlNote').setAttribute('data-warn', '1');
  }
  function loadPnl() {
    $('acPnlRows').innerHTML = '<tr><td colspan="7" class="cm-empty">লোড হচ্ছে…</td></tr>';
    return MaAdmin.call('AdminDailyPnl', { Range: state.range }, { timeoutMs: 60000 }).then(renderPnl).catch(function (err) {
      $('acPnlRows').innerHTML = '<tr><td colspan="7" class="cm-empty">লোড করা যায়নি: ' + esc(err.message) + '</td></tr>';
    });
  }

  function load() {
    loadPnl();
    $('acLoadState').textContent = 'লোড হচ্ছে…';
    $('acRefresh').disabled = true;
    return MaAdmin.call('AdminAccountingSummary', { Range: state.range }).then(function (res) {
      renderSummary(res);
      renderExpenses(res.expenses || []);
      $('acLoadState').textContent = 'সর্বশেষ ডেটা লোড হয়েছে।';
    }).catch(function (err) {
      $('acLoadState').textContent = 'লোড করা যায়নি: ' + err.message;
    }).finally(function () { $('acRefresh').disabled = false; });
  }

  function saveExpense(ev) {
    ev.preventDefault();
    var date = $('acExpDate').value;
    var category = $('acExpCategory').value;
    var amount = $('acExpAmount').value;
    var note = $('acExpNote').value.trim();
    $('acExpSave').disabled = true;
    $('acExpMessage').textContent = 'সংরক্ষণ হচ্ছে…';
    MaAdmin.call('AdminExpenseSave', { Date: date, Category: category, Amount: amount, Note: note }).then(function () {
      $('acExpMessage').textContent = 'খরচ সংরক্ষিত হয়েছে।';
      $('acExpAmount').value = '';
      $('acExpNote').value = '';
      load();
    }).catch(function (err) {
      $('acExpMessage').textContent = 'সংরক্ষণ হয়নি: ' + err.message;
    }).finally(function () { $('acExpSave').disabled = false; });
  }

  function bind() {
    $('acRange').addEventListener('change', function (e) { state.range = e.target.value; load(); });
    $('acRefresh').addEventListener('click', load);
    $('acCatFilter').addEventListener('change', paintExpenses);
    $('acAddExpense').addEventListener('click', function () {
      var panel = $('acExpensePanel'); panel.hidden = !panel.hidden;
      this.setAttribute('aria-expanded', String(!panel.hidden));
      if (!panel.hidden) { panel.scrollIntoView({ block: 'nearest' }); $('acExpAmount').focus(); }
    });
    $('acExpenseForm').addEventListener('submit', saveExpense);
  }

  document.addEventListener('DOMContentLoaded', function () {
    bind();
    // Bangladesh date (UTC+6): between midnight and 6 am the UTC date is still yesterday.
    $('acExpDate').value = new Date(Date.now() + 6 * 3600000).toISOString().slice(0, 10);
    MaAdminGuard.require().then(function (session) {
      if (!session) return;
      load();
    }).catch(function () { $('acLoadState').textContent = 'Admin login প্রয়োজন।'; });
  });
})();
