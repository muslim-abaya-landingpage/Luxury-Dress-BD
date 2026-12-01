import test from 'node:test';
import assert from 'node:assert/strict';
import { handleHomeBenefits } from '../../functions/api/home-benefits.js';
import { DEFAULT_HOME_BENEFITS, sanitizeHomeBenefits } from '../../functions/_lib/home-benefits.js';

const OWNER = { authorize: async (token) => token === 'owner-token' ? '' : 'OWNER_ONLY', now: () => 1_800_000_000_000 };
function request(payload, headers = {}) {
  return new Request('https://muslimabaya.com/api/home-benefits', {
    method: 'POST',
    headers: Object.assign({ Origin: 'https://muslimabaya.com', 'Content-Type': 'application/json' }, headers),
    body: JSON.stringify(payload)
  });
}
function github(initial = DEFAULT_HOME_BENEFITS) {
  const calls = [];
  let file = initial ? { sha: 'a'.repeat(40), content: Buffer.from(JSON.stringify(initial)).toString('base64') } : null;
  const fetchImpl = async (url, init = {}) => {
    calls.push([init.method || 'GET', String(url), init.body ? JSON.parse(init.body) : null]);
    if ((init.method || 'GET') === 'GET') return file
      ? new Response(JSON.stringify(file), { status: 200 })
      : new Response('{}', { status: 404 });
    const body = JSON.parse(init.body);
    if ((file && body.sha !== file.sha) || (!file && body.sha)) return new Response('{}', { status: 409 });
    file = { sha: 'b'.repeat(40), content: body.content };
    return new Response(JSON.stringify({ content: { sha: file.sha }, commit: { sha: 'c'.repeat(40) } }), { status: 200 });
  };
  return { fetchImpl, calls, get file() { return file; } };
}

test('sanitizer keeps five cards, bounds fields, and removes HTML from user copy', () => {
  const input = structuredClone(DEFAULT_HOME_BENEFITS);
  input.cards[0].problemTitle = '<script>alert(1)</script> রাতের মেসেজ';
  input.cards[0].solutionEmoji = '<img src=x>';
  const checked = sanitizeHomeBenefits(input);
  assert.equal(checked.ok, true);
  assert.equal(checked.settings.cards[0].problemTitle, 'alert(1) রাতের মেসেজ');
  assert.equal(checked.settings.cards[0].solutionEmoji, DEFAULT_HOME_BENEFITS.cards[0].solutionEmoji);
  assert.equal(sanitizeHomeBenefits({ ...input, cards: [] }).ok, false);
});

test('API rejects staff and cross-origin requests; owner can read existing content', async () => {
  const gh = github();
  const env = { GITHUB_TOKEN: 'gh-token' };
  const deps = { ...OWNER, fetch: gh.fetchImpl };
  const staff = await handleHomeBenefits(request({ Token: 'staff-token', action: 'get' }), env, deps);
  assert.equal(staff.status, 403);
  const cross = await handleHomeBenefits(request({ Token: 'owner-token', action: 'get' }, { Origin: 'https://evil.example' }), env, deps);
  assert.equal(cross.status, 403);
  const response = await handleHomeBenefits(request({ Token: 'owner-token', action: 'get' }), env, deps);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.settings.cards.length, 5);
  assert.equal(body.sha, 'a'.repeat(40));
});

test('owner save validates data and writes only home-benefits.json using the current SHA', async () => {
  const gh = github();
  const env = { GITHUB_TOKEN: 'gh-token' };
  const deps = { ...OWNER, fetch: gh.fetchImpl };
  const input = structuredClone(DEFAULT_HOME_BENEFITS);
  input.heading = 'নতুন শিরোনাম';
  const response = await handleHomeBenefits(request({ Token: 'owner-token', action: 'save', sha: 'a'.repeat(40), settings: input }), env, deps);
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.ok, true);
  assert.equal(body.settings.heading, 'নতুন শিরোনাম');
  const put = gh.calls.find(([method]) => method === 'PUT');
  assert.match(put[1], /contents\/home-benefits\.json$/);
  assert.equal(put[2].sha, 'a'.repeat(40));
  assert.equal(put[2].branch, 'main');
  assert.equal(JSON.parse(Buffer.from(put[2].content, 'base64').toString()).heading, 'নতুন শিরোনাম');
});

test('owner save refuses stale edits and invalid content', async () => {
  const gh = github();
  const env = { GITHUB_TOKEN: 'gh-token' };
  const deps = { ...OWNER, fetch: gh.fetchImpl };
  const stale = await handleHomeBenefits(request({ Token: 'owner-token', action: 'save', sha: '0'.repeat(40), settings: DEFAULT_HOME_BENEFITS }), env, deps);
  assert.equal(stale.status, 409);
  const invalid = await handleHomeBenefits(request({ Token: 'owner-token', action: 'save', sha: 'a'.repeat(40), settings: { cards: [] } }), env, deps);
  assert.equal(invalid.status, 400);
});
