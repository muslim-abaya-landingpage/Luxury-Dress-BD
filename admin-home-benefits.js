(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var state = { settings: null, sha: '', dirty: false };
  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function sessionToken() {
    var s = window.MaAdmin && window.MaAdmin.getSession && window.MaAdmin.getSession();
    return s && s.token;
  }
  function request(action, extra) {
    var token = sessionToken();
    if (!token) return Promise.reject(new Error('লগইন সেশন নেই। আবার লগইন করুন।'));
    return fetch('/api/home-benefits', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ Token: token, action: action }, extra || {}))
    }).then(function (response) {
      return response.json().catch(function () { return { ok: false, error: 'INVALID_RESPONSE' }; });
    }).then(function (result) {
      if (!result.ok) throw new Error(result.message || (result.errors || []).join(' ') || result.error || 'কাজটি সম্পন্ন হয়নি।');
      return result;
    });
  }
  function message(value, kind) {
    var el = $('hbMessage');
    el.textContent = value;
    el.className = kind ? 'is-' + kind : '';
  }
  function setDirty() {
    if (!state.settings) return;
    state.dirty = true;
    $('hbSave').disabled = false;
    message('পরিবর্তন আছে—প্রকাশ করতে সেভ করুন।', 'warn');
  }
  function render() {
    var s = state.settings;
    $('hbEnabled').checked = s.enabled !== false;
    $('hbEyebrow').value = s.eyebrow || '';
    $('hbHeading').value = s.heading || '';
    $('hbCards').innerHTML = s.cards.map(function (card, i) {
      return '<article class="benefit-edit-card" data-index="' + i + '">' +
        '<h3>কার্ড ' + (i + 1) + '</h3>' +
        '<div class="benefit-edit-columns">' +
          '<fieldset><legend>সমস্যা</legend>' +
            '<label>ইমোজি<input data-field="problemEmoji" maxlength="16" value="' + escapeHtml(card.problemEmoji) + '"></label>' +
            '<label>শিরোনাম<input data-field="problemTitle" maxlength="120" value="' + escapeHtml(card.problemTitle) + '"></label>' +
            '<label>বর্ণনা<textarea data-field="problemDescription" maxlength="240" rows="3">' + escapeHtml(card.problemDescription) + '</textarea></label>' +
          '</fieldset>' +
          '<fieldset><legend>তাসনিম · স্বস্তি</legend>' +
            '<label>ইমোজি<input data-field="solutionEmoji" maxlength="16" value="' + escapeHtml(card.solutionEmoji) + '"></label>' +
            '<label>শিরোনাম<input data-field="solutionTitle" maxlength="120" value="' + escapeHtml(card.solutionTitle) + '"></label>' +
            '<label>বর্ণনা<textarea data-field="solutionDescription" maxlength="240" rows="3">' + escapeHtml(card.solutionDescription) + '</textarea></label>' +
          '</fieldset>' +
        '</div>' +
      '</article>';
    }).join('');
    $('hbSave').disabled = true;
    state.dirty = false;
  }
  function updateCard(target) {
    var cardNode = target.closest('.benefit-edit-card');
    if (!cardNode || !state.settings) return;
    var index = Number(cardNode.getAttribute('data-index'));
    var key = target.getAttribute('data-field');
    if (state.settings.cards[index] && key) state.settings.cards[index][key] = target.value;
    setDirty();
  }
  $('hbCards').addEventListener('input', function (event) { if (event.target.hasAttribute('data-field')) updateCard(event.target); });
  $('hbEnabled').addEventListener('change', function () { if (state.settings) { state.settings.enabled = this.checked; setDirty(); } });
  $('hbEyebrow').addEventListener('input', function () { if (state.settings) { state.settings.eyebrow = this.value; setDirty(); } });
  $('hbHeading').addEventListener('input', function () { if (state.settings) { state.settings.heading = this.value; setDirty(); } });
  function load() {
    $('hbSave').disabled = true;
    message('কনটেন্ট লোড হচ্ছে…');
    return request('get').then(function (result) {
      state.settings = result.settings;
      state.sha = result.sha || '';
      render();
      message('কনটেন্ট তৈরি। চাইলে সম্পাদনা করে প্রকাশ করুন।', 'ok');
    }).catch(function (error) {
      message('লোড হয়নি: ' + error.message, 'err');
    });
  }
  $('hbSave').addEventListener('click', function () {
    if (!state.settings || !state.dirty) return;
    var button = this;
    button.disabled = true;
    message('সেভ ও deploy শুরু হচ্ছে…');
    request('save', { settings: state.settings, sha: state.sha }).then(function (result) {
      state.settings = result.settings;
      state.sha = result.sha || state.sha;
      state.dirty = false;
      render();
      message(result.message || 'সেভ হয়েছে। deploy শেষ হলে হোমপেজ আপডেট হবে।', 'ok');
    }).catch(function (error) {
      button.disabled = false;
      message('সেভ হয়নি: ' + error.message + ' — লেখা হারায়নি।', 'err');
    });
  });
  window.addEventListener('beforeunload', function (event) {
    if (!state.dirty) return;
    event.preventDefault();
    event.returnValue = '';
  });
  if (window.MaAdminShell && typeof window.MaAdminShell.start === 'function') window.MaAdminShell.start(load);
})();
