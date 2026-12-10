/*
 * Checkout "এখন কত টাকা দেবেন?" — advance-payment plans.
 * Plans: cod (0%), delivery (only the delivery charge now), percent (owner's % now), full (100%).
 * The owner switches plans on/off in Admin → Order Settings → Advance payment; this page reads them
 * from /_ma/payment-settings (all on, 30%, when that cannot be read). The Worker checks the plan
 * again, and Apps Script works out the advance from the verified total, so the amounts here are
 * only what the customer sees.
 * Needs the checkout page's global grandTotal() and shippingCharge().
 */
(function () {
  'use strict';
  var DEFAULTS = { codAllowed: true, advanceDelivery: true, advancePercentEnabled: true, advancePercent: 30, advanceFull: true };
  var settings = Object.assign({}, DEFAULTS);
  var selected = '';

  function bn(n) { return '৳' + Math.max(0, Math.round(Number(n) || 0)).toLocaleString('en-US'); }
  function totals() {
    var grand = typeof grandTotal === 'function' ? Math.max(0, Math.round(grandTotal())) : 0;
    var ship = typeof shippingCharge === 'function' ? Math.max(0, Math.round(shippingCharge())) : 0;
    return { grand: grand, ship: ship };
  }
  function plans() {
    var t = totals();
    var pct = settings.advancePercent;
    var list = [];
    if (settings.codAllowed) list.push({ key: 'cod', title: 'ক্যাশ অন ডেলিভারি', tag: '0%', note: 'পুরো টাকা পণ্য হাতে পেয়ে', now: 0 });
    if (settings.advanceDelivery && t.ship > 0 && t.ship < t.grand) list.push({ key: 'delivery', title: 'শুধু ডেলিভারি চার্জ', tag: bn(t.ship), note: 'ডেলিভারি চার্জ এখন, বাকি পণ্য হাতে পেয়ে', now: t.ship });
    if (settings.advancePercentEnabled) list.push({ key: 'percent', title: pct + '% অগ্রিম', tag: bn(Math.ceil(t.grand * pct / 100)), note: 'অর্ডার নিশ্চিত করতে আংশিক অগ্রিম', now: Math.min(t.grand, Math.ceil(t.grand * pct / 100)) });
    if (settings.advanceFull) list.push({ key: 'full', title: 'সম্পূর্ণ পেমেন্ট', tag: '100%', note: 'পুরো টাকা এখনই, ডেলিভারিতে কিছু দিতে হবে না', now: t.grand });
    return list;
  }
  function current() {
    var list = plans();
    for (var i = 0; i < list.length; i++) if (list[i].key === selected) return list[i];
    return list[0] || null;
  }

  function pickMethod(plan) {
    var panel = document.getElementById('paymentMethodPanel');
    var codRadio = document.querySelector('.pm-option[data-pm="cod"] input');
    var isCod = !plan || plan.key === 'cod';
    if (panel) panel.hidden = isCod;
    var checked = document.querySelector('input[name="paymentMethod"]:checked');
    var target = null;
    if (isCod) {
      if (codRadio && !codRadio.checked) target = codRadio.closest('.pm-option');
    } else if (!checked || checked === codRadio) {
      target = document.querySelector('.pm-option[data-pm="bkash"]');
    }
    if (target) target.click();
  }

  function render() {
    var list = plans();
    var wrap = document.getElementById('payPlanList');
    var panel = document.getElementById('payPlanPanel');
    if (!wrap || !panel) return;
    var plan = current();
    selected = plan ? plan.key : '';
    panel.hidden = list.length === 0;
    wrap.innerHTML = list.map(function (p) {
      var on = p.key === selected;
      return '<label class="pay-plan-option' + (on ? ' is-active' : '') + '" data-plan="' + p.key + '">' +
        '<input type="radio" name="paymentPlan" value="' + p.key + '"' + (on ? ' checked' : '') + '>' +
        '<span class="pay-plan-card"><span class="pay-plan-radio" aria-hidden="true"></span>' +
        '<span class="pay-plan-text"><span class="pay-plan-title">' + p.title + '</span>' +
        '<span class="pay-plan-note">' + p.note + '</span></span>' +
        '<span class="pay-plan-tag">' + p.tag + '</span></span></label>';
    }).join('');
    var t = totals();
    var now = plan ? plan.now : 0;
    var due = Math.max(0, t.grand - now);
    var bar = document.getElementById('payPlanBar');
    if (bar) bar.style.width = (t.grand > 0 ? Math.round(now * 100 / t.grand) : 0) + '%';
    var nowEl = document.getElementById('payPlanNow');
    var dueEl = document.getElementById('payPlanDue');
    if (nowEl) nowEl.textContent = bn(now);
    if (dueEl) dueEl.textContent = bn(due);
    pickMethod(plan);
    setButtons();
  }

  function buttonHtml() {
    var plan = current();
    var icon = '<span class="btn-place-order__icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6h15l-1.5 9h-12z"/><circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/><path d="M6 6L5 3H2"/></svg></span> ';
    if (!plan || plan.key === 'cod' || !(plan.now > 0)) return icon + 'Place Order';
    return icon + bn(plan.now) + ' পেমেন্ট করে অর্ডার করুন';
  }
  function setButtons() {
    var btn = document.getElementById('submitBtn');
    if (btn && !btn.disabled) btn.innerHTML = buttonHtml();
    var sticky = document.getElementById('stickyOrderBtn');
    if (sticky) sticky.innerHTML = buttonHtml();
  }

  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t && t.name === 'paymentPlan') { selected = t.value; render(); }
  });

  function load() {
    if (!window.fetch) return;
    fetch('/_ma/payment-settings', { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || !j.ok || !j.payment) return;
        var p = j.payment;
        var pct = parseInt(p.advancePercent, 10);
        settings = {
          codAllowed: p.codAllowed !== false, advanceDelivery: p.advanceDelivery !== false,
          advancePercentEnabled: p.advancePercentEnabled !== false,
          advancePercent: pct >= 5 && pct <= 90 ? pct : 30, advanceFull: p.advanceFull !== false
        };
        render();
      })
      .catch(function () {});
  }

  window.maPayPlan = { refresh: render, buttonHtml: buttonHtml, current: current };
  render();
  load();
})();
