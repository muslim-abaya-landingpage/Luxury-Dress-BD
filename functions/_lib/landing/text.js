/** Escaping and small text helpers shared by the landing page and its order form. */
export const SITE = 'https://muslimabaya.com';
export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export const srcOf = (u) => String(u || '').replace(/[\s"<>`]/g, encodeURIComponent);
export const absolute = (u) => { u = srcOf(u); return /^https?:/i.test(u) ? u : SITE + (u.startsWith('/') ? u : '/' + u); };
export const taka = (n) => '৳' + Number(n || 0).toLocaleString('en-US');
