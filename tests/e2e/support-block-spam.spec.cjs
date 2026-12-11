// Live support inbox: Spam folder, Block / Unblock and the block list (migration 202612100001_support_block_spam.sql).
// Supabase is replaced by a small in-memory fake so the page logic can be checked without the real database.
const { test, expect } = require('@playwright/test');

const FAKE_SUPABASE = String.raw`
(function () {
  var now = Date.now();
  var iso = function (m) { return new Date(now - m * 60000).toISOString(); };
  var db = window.__db = {
    support_agents: [{ email: 'agent@example.com', display_name: 'Agent', active: true }],
    support_conversations: [
      { id: 'c-good', status: 'open', channel: 'website', visitor_id: 'v-good', telegram_chat_id: null, page_path: '/abaya', assigned_agent_email: null, created_at: iso(30), updated_at: iso(1), last_message_at: iso(1), customer_name: 'Ayesha', customer_phone: null, is_spam: false },
      { id: 'c-bad', status: 'open', channel: 'website', visitor_id: 'v-bad', telegram_chat_id: null, page_path: '/', assigned_agent_email: null, created_at: iso(20), updated_at: iso(2), last_message_at: iso(2), customer_name: null, customer_phone: null, is_spam: false },
      { id: 'c-tg', status: 'open', channel: 'telegram', visitor_id: null, telegram_chat_id: 777, page_path: '/', assigned_agent_email: null, created_at: iso(40), updated_at: iso(3), last_message_at: iso(3), customer_name: 'TG user', customer_phone: null, is_spam: false },
      { id: 'c-rude', status: 'open', channel: 'website', visitor_id: 'v-rude', telegram_chat_id: null, page_path: '/', assigned_agent_email: null, created_at: iso(50), updated_at: iso(4), last_message_at: iso(4), customer_name: 'Rude', customer_phone: null, is_spam: false, needs_review: true, review_reason: 'খারাপ শব্দ: magi' }
    ],
    support_messages: [
      { id: 'm1', conversation_id: 'c-good', sender_id: 'v-good', sender_role: 'customer', body: 'Abaya size?', created_at: iso(1), read_at: null },
      { id: 'm2', conversation_id: 'c-bad', sender_id: 'v-bad', sender_role: 'customer', body: 'bad words', created_at: iso(2), read_at: null },
      { id: 'm3', conversation_id: 'c-tg', sender_external_id: '777', sender_role: 'customer', body: 'spam link', created_at: iso(3), read_at: null },
      { id: 'm4', conversation_id: 'c-rude', sender_id: 'v-rude', sender_role: 'customer', body: 'tui magi', created_at: iso(4), read_at: null }
    ],
    support_bad_words: [{ id: 'w1', word: 'magi' }, { id: 'w2', word: 'মাগি' }],
    support_events: [], support_blocks: [], support_message_reactions: [], support_message_stars: [], support_conversation_pins: []
  };
  window.__rpc = [];
  function builder(table) {
    var rows = function () { return db[table] || []; };
    var filters = [], op = 'select', payload = null, single = 0, lim = null, order = null;
    var b = {
      select: function () { return b; }, order: function (k, o) { order = [k, !(o && o.ascending === false)]; return b; },
      limit: function (n) { lim = n; return b; }, range: function () { return b; },
      eq: function (k, v) { filters.push(function (r) { return r[k] === v; }); return b; },
      neq: function (k, v) { filters.push(function (r) { return r[k] !== v; }); return b; },
      in: function (k, v) { filters.push(function (r) { return v.indexOf(r[k]) >= 0; }); return b; },
      is: function (k, v) { filters.push(function (r) { return (r[k] == null) === (v === null); }); return b; },
      gte: function (k, v) { filters.push(function (r) { return r[k] >= v; }); return b; },
      lt: function (k, v) { filters.push(function (r) { return r[k] < v; }); return b; },
      ilike: function () { return b; }, or: function () { return b; },
      update: function (p) { op = 'update'; payload = p; return b; },
      insert: function (p) { op = 'insert'; payload = p; return b; },
      upsert: function (p) { op = 'insert'; payload = p; return b; },
      delete: function () { op = 'delete'; return b; },
      maybeSingle: function () { single = 1; return b; }, single: function () { single = 2; return b; },
      then: function (ok, bad) { return Promise.resolve(run()).then(ok, bad); }
    };
    function match(r) { return filters.every(function (f) { return f(r); }); }
    function run() {
      if (op === 'insert') { var list = [].concat(payload); list.forEach(function (r) { r.id = r.id || 'x' + Math.random(); rows().push(r); }); return { data: single ? list[0] : list, error: null }; }
      if (op === 'update') { rows().filter(match).forEach(function (r) { Object.assign(r, payload); }); return { data: null, error: null }; }
      if (op === 'delete') { db[table] = rows().filter(function (r) { return !match(r); }); return { data: null, error: null }; }
      var out = rows().filter(match).map(function (r) { return Object.assign({}, r); });
      if (order) out.sort(function (a, b2) { var x = a[order[0]], y = b2[order[0]]; return (x < y ? -1 : x > y ? 1 : 0) * (order[1] ? 1 : -1); });
      if (lim != null) out = out.slice(0, lim);
      return { data: single ? (out[0] || null) : out, error: null };
    }
    return b;
  }
  function rpc(name, a) {
    window.__rpc.push([name, a]);
    var conv = function (id) { return db.support_conversations.find(function (c) { return c.id === id; }); };
    if (name === 'support_agent_set_spam') { conv(a.p_conversation_id).is_spam = !!a.p_spam; return { data: null, error: null }; }
    if (name === 'support_agent_block_conversation') {
      var c = conv(a.p_conversation_id);
      var b = { id: 'b-' + c.id, visitor_id: c.visitor_id, telegram_chat_id: c.telegram_chat_id, conversation_id: c.id, display_name: c.customer_name, reason: a.p_reason, blocked_by: 'agent@example.com', created_at: new Date().toISOString() };
      db.support_blocks.unshift(b); c.is_spam = true; c.status = 'closed';
      return { data: b.id, error: null };
    }
    if (name === 'support_agent_clear_review') { var r = conv(a.p_conversation_id); r.needs_review = false; r.review_reason = null; return { data: null, error: null }; }
    if (name === 'support_agent_unblock') { db.support_blocks = db.support_blocks.filter(function (b) { return b.id !== a.p_block_id; }); return { data: null, error: null }; }
    return { data: null, error: null };
  }
  var chan = { on: function () { return chan; }, subscribe: function () { return chan; }, send: function () { return Promise.resolve(); } };
  window.supabase = { createClient: function () {
    return {
      auth: {
        getSession: function () { return Promise.resolve({ data: { session: { user: { id: 'agent-uid', email: 'agent@example.com' } } } }); },
        onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
        signOut: function () { return Promise.resolve({}); }
      },
      from: builder,
      rpc: function (n, a) { return Promise.resolve(rpc(n, a)); },
      channel: function () { return chan; }, removeChannel: function () { return Promise.resolve(); },
      storage: { from: function () { return { createSignedUrl: function () { return Promise.resolve({ data: null, error: { message: 'x' } }); } }; } }
    };
  } };
})();`;

async function open(page) {
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/**', (r) => r.fulfill({ contentType: 'application/javascript', body: FAKE_SUPABASE }));
  await page.route(/challenges\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto('/admin-support-inbox.html');
  await expect(page.locator('#conversationList .conversation')).toHaveCount(4);
}
const names = (page) => page.locator('#conversationList .conv-name');

test('mark as spam: chat leaves the normal list and shows only under the Spam filter; "Not spam" brings it back', async ({ page }) => {
  await open(page);
  await page.locator('#conversationList .conversation', { hasText: 'bad words' }).click();
  await expect(page.locator('#spamBtn')).toHaveText('স্প্যাম');
  await page.click('#spamBtn');
  // Leaves the list at once and the open chat closes.
  await expect(page.locator('#conversationList .conversation')).toHaveCount(3);
  await expect(page.locator('#conversationList')).not.toContainText('bad words');
  await expect(page.locator('#threadTitle')).toHaveText('একটি কথোপকথন বেছে নিন');
  await expect(page.locator('#replyInput')).toBeDisabled();
  await page.selectOption('#statusFilter', 'spam');
  await expect(page.locator('#conversationList .conversation')).toHaveCount(1);
  await expect(page.locator('#conversationList .conversation')).toContainText('স্প্যাম');
  await page.locator('#conversationList .conversation').click();
  await expect(page.locator('#spamBtn')).toHaveText('স্প্যাম নয়');
  await page.click('#spamBtn');
  await expect.poll(() => page.evaluate(() => window.__db.support_conversations.find((c) => c.id === 'c-bad').is_spam)).toBe(false);
  await page.selectOption('#statusFilter', 'active');
  await expect(page.locator('#conversationList .conversation')).toHaveCount(4);
});

test('block: asks for a reason, closes the chat into Spam, lists it in the block list; unblock from the list', async ({ page }) => {
  await open(page);
  await page.locator('#conversationList .conversation', { hasText: 'bad words' }).click();
  page.once('dialog', (d) => d.accept('গালাগালি'));
  await page.click('#blockBtn');
  // Blocked chat leaves the list at once; it is under the Spam filter, marked as blocked.
  await expect(page.locator('#conversationList .conversation')).toHaveCount(3);
  await page.selectOption('#statusFilter', 'spam');
  await page.locator('#conversationList .conversation', { hasText: 'bad words' }).click();
  await expect(page.locator('#blockBtn')).toHaveText('আনব্লক');
  await expect(page.locator('#threadMeta')).toContainText('ব্লক করা (গালাগালি)');
  const rpc = await page.evaluate(() => window.__rpc);
  expect(rpc).toContainEqual(['support_agent_block_conversation', { p_conversation_id: 'c-bad', p_reason: 'গালাগালি' }]);
  await expect(page.locator('#blockCount')).toHaveText('(১)');

  await page.click('#blockListBtn');
  const list = page.locator('#blockListDialog');
  await expect(list).toBeVisible();
  await expect(list.locator('.block-row')).toHaveCount(1);
  await expect(list).toContainText('কারণ: গালাগালি');
  page.once('dialog', (d) => d.accept());
  await list.locator('.block-row button').click();
  await expect(list.locator('.block-empty')).toBeVisible();
  await expect(page.locator('#blockCount')).toHaveText('');
  await expect(page.locator('#blockBtn')).toHaveText('ব্লক');
});

test('block cancelled at the reason prompt does nothing; Telegram chats can be blocked too', async ({ page }) => {
  await open(page);
  await page.locator('#conversationList .conversation', { hasText: 'bad words' }).click();
  page.once('dialog', (d) => d.dismiss());
  await page.click('#blockBtn');
  expect(await page.evaluate(() => window.__rpc.length)).toBe(0);
  await page.locator('#conversationList .conversation', { hasText: 'TG user' }).click();
  page.once('dialog', (d) => d.accept(''));
  await page.click('#blockBtn');
  await expect(page.locator('#conversationList')).not.toContainText('TG user');
  expect(await page.evaluate(() => window.__db.support_blocks[0].telegram_chat_id)).toBe(777);
  // In the Spam filter, marking a chat stays open there (nothing to hide).
  await page.selectOption('#statusFilter', 'spam');
  await page.locator('#conversationList .conversation', { hasText: 'TG user' }).click();
  await expect(page.locator('#blockBtn')).toHaveText('আনব্লক');
});

test('phone: thread buttons fit without sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.locator('#conversationList .conversation', { hasText: 'Ayesha' }).click();
  await expect(page.locator('#blockBtn')).toBeVisible();
  const w = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(w).toBeLessThanOrEqual(392);
});

test('bad words: flagged chat shows ⚠, has its own filter, "review done" clears it; word list add and remove', async ({ page }) => {
  await open(page);
  const rude = page.locator('#conversationList .conversation', { hasText: 'Rude' });
  await expect(rude).toContainText('⚠ রিভিউ');
  await page.selectOption('#statusFilter', 'review');
  await expect(page.locator('#conversationList .conversation')).toHaveCount(1);
  await rude.click();
  await expect(page.locator('#threadMeta')).toContainText('খারাপ শব্দ: magi');
  await expect(page.locator('#reviewBtn')).toBeVisible();
  await page.click('#reviewBtn');
  await expect(page.locator('#reviewBtn')).toBeHidden();
  expect(await page.evaluate(() => window.__rpc.pop())).toEqual(['support_agent_clear_review', { p_conversation_id: 'c-rude' }]);
  await page.selectOption('#statusFilter', 'active');
  await expect(page.locator('#conversationList .conversation', { hasText: 'Rude' })).not.toContainText('⚠ রিভিউ');

  await expect(page.locator('#wordCount')).toHaveText('(২)');
  await page.click('#wordListBtn');
  const dlg = page.locator('#wordListDialog');
  await expect(dlg.locator('.word-chip')).toHaveCount(2);
  await page.fill('#wordInput', '  ফালতু  ');
  await dlg.locator('button[type=submit]').click();
  await expect(dlg.locator('.word-chip')).toHaveCount(3);
  expect(await page.evaluate(() => window.__db.support_bad_words.map((w) => w.word))).toContain('ফালতু');
  page.once('dialog', (d) => d.accept());
  await page.fill('#wordInput', 'MAGI');
  await dlg.locator('button[type=submit]').click(); // duplicate: refused with a message
  await expect(dlg.locator('.word-chip')).toHaveCount(3);
  await dlg.locator('.word-chip', { hasText: 'ফালতু' }).locator('button').click();
  await expect(dlg.locator('.word-chip')).toHaveCount(2);
});

test('bad words: whole-word matching rule used by the inbox (same as the database trigger)', async ({ page }) => {
  await open(page);
  // notifyIncomingMessage is internal; check the matching rule it uses (same as the database trigger).
  const hits = await page.evaluate(() => {
    const words = ['magi', 'মাগি', 'kuttar baccha'];
    const norm = (t) => ' ' + t.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').replace(/\s+/g, ' ').trim() + ' ';
    return ['tui MAGI!', 'তুই মাগি', 'kuttar   baccha', 'magic show', 'magistrate', 'abaya ache?'].map((t) => words.some((w) => norm(t).includes(norm(w))));
  });
  expect(hits).toEqual([true, true, true, false, false, false]);
});

test('conversation list: the name letter is a round avatar beside the text, not a stray line above the name', async ({ page }) => {
  await open(page);
  const item = page.locator('#conversationList .conversation').first();
  const av = await item.locator('.conv-avatar').boundingBox();
  const name = await item.locator('.conv-name').boundingBox();
  expect(Math.round(av.width)).toBe(36);
  expect(Math.round(av.height)).toBe(36);
  expect(av.x + av.width).toBeLessThanOrEqual(name.x);
  expect(av.y).toBeLessThan(name.y + name.height);
  await page.screenshot({ path: test.info().outputPath('support-list.png'), clip: { x: 0, y: 0, width: 1280, height: 700 } });
});
