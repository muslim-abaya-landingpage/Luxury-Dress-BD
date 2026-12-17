/**
 * Meta token health check, run by the Apps Script Deploy workflow after each deploy
 * (GET ?RecordType=MetaTokenStatus). Answers only whether a token is set and whether Meta
 * accepts it (HTTP code) — never the token or Meta's reply.
 *
 * If Meta does not accept the stored token and the editor-only helper updateMetaToken()
 * (TokenUpdate.gs, added by hand in the Apps Script editor) exists in this project, it is run once,
 * which copies the token typed in that file into Script Properties, and the check is repeated.
 * After that the helper file can be deleted.
 */
function metaTokenStatus_() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get('meta_token_status_v1');
  if (cached) { try { return JSON.parse(cached); } catch (e) {} }
  var out = { ok: true, configured: false, metaHttp: 0, migrated: false, helperPresent: typeof updateMetaToken === 'function' };
  out.metaHttp = metaTokenProbe_();
  out.configured = out.metaHttp !== -1;
  if (out.metaHttp !== 200 && out.helperPresent) {
    try { updateMetaToken(); out.migrated = true; } catch (e) { out.migrateError = String(e && e.message || e).slice(0, 120); }
    out.metaHttp = metaTokenProbe_();
    out.configured = out.metaHttp !== -1;
  }
  out.checkedAt = new Date().toISOString();
  try { cache.put('meta_token_status_v1', JSON.stringify(out), 600); } catch (e) {}
  return out;
}

/** HTTP code Meta returns for the stored token on the site pixel; -1 when no token is set. */
function metaTokenProbe_() {
  var cfg = getFacebookCapiConfig_();
  if (!cfg || !cfg.accessToken) return -1;
  try {
    var res = UrlFetchApp.fetch('https://graph.facebook.com/v25.0/' + encodeURIComponent(cfg.pixelId) + '?fields=id',
      { headers: { Authorization: 'Bearer ' + cfg.accessToken }, muteHttpExceptions: true });
    return res.getResponseCode();
  } catch (e) {
    return 0;
  }
}
