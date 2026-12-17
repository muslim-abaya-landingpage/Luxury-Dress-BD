/**
 * Meta token health check, run by the Apps Script Deploy workflow after each deploy
 * (GET ?RecordType=MetaTokenStatus). Answers only whether a token is set and whether Meta
 * accepts it — never the token or Meta's reply. It changes nothing: a new token is set from the
 * order sheet menu "Meta Conversions API — নতুন টোকেন বসান" (setMetaCapiTokenFromMenu).
 */
function metaTokenStatus_() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get('meta_token_status_v2');
  if (cached) { try { return JSON.parse(cached); } catch (e) {} }
  var cfg = getFacebookCapiConfig_();
  var out = { ok: true, configured: !!(cfg && cfg.accessToken), accepted: false,
    helperPresent: typeof updateMetaToken === 'function', checkedAt: new Date().toISOString() };
  if (out.configured) {
    // Same test the menu uses: one PageView with a test_event_code (shows only under Test events).
    var check = metaCapiTokenCheck_(cfg.accessToken, cfg.pixelId);
    out.accepted = !!(check && check.ok);
  }
  try { cache.put('meta_token_status_v2', JSON.stringify(out), 600); } catch (e) {}
  return out;
}
