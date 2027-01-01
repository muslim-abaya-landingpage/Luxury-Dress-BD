/**
 * Muslim Abaya — সম্পূর্ণ Web App (এক ফাইলে পেস্ট করুন)
 * Code.gs → Ctrl+A → Ctrl+V → Save → Deploy → New version
 *
 * Script properties:
 *   AUTH_SECRET — Sign Up
 *   GOOGLE_CLIENT_ID — optional Google sign-in
 *   FACEBOOK_LOGIN_APP_ID, FACEBOOK_LOGIN_APP_SECRET — optional Facebook sign-in
 *   ORDER_RATE_LIMIT_MAX — optional order limit per 30-minute window (default 6)
 *   ORDER_RATE_LIMIT_BYPASS — optional explicit comma/space-separated allowlist; unset = no bypass
 *   STEADFAST_API_KEY, STEADFAST_SECRET_KEY — Steadfast Courier
 *   STEADFAST_WEBHOOK_TOKEN — webhook URL ?token=... (Apps Script header পড়ে না)
 * ঐচ্ছিক: FB_ACCESS_TOKEN, FB_PIXEL_ID
 */

function doOptions() {
  return ContentService.createTextOutput('').setMimeType(ContentService.MimeType.TEXT);
}

function normalizeSubscribeContact_(raw) {
  var v = String(raw || '').trim();
  if (!v) return '';
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return normalizeEmail_(v);
  var phone = normalizePhone_(v);
  if (phone.length >= 11 && phone.length <= 14 && phone.charAt(0) === '0') return phone;
  return '';
}

function saveSubscribeContact_(contactRaw) {
  var contact = normalizeSubscribeContact_(contactRaw);
  if (!contact) {
    return { ok: false, error: 'INVALID_CONTACT', message: 'সঠিক ইমেইল বা মোবাইল (01XXXXXXXXX) দিন।' };
  }
  try {
    rateLimit_('sub_' + contact.slice(0, 48));
  } catch (rl) {
    return { ok: false, error: 'RATE_LIMIT', message: 'অনেকবার চেষ্টা। কিছুক্ষণ পর আবার করুন।' };
  }
  var sub = ensureSheet_('Subscribe', ['যোগাযোগ (ইমেইল/মোবাইল)', 'তারিখ ও সময়']);
  var data = sub.getDataRange().getValues();
  var key = contact.toLowerCase();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0] || '').trim().toLowerCase() === key) {
      return { ok: true, message: 'Already subscribed', duplicate: true };
    }
  }
  appendRow_(sub, [contact, new Date()]);
  return { ok: true, message: 'Subscribed' };
}

function doGet(e) {
  if (e && e.parameter && e.parameter['hub.mode'] === 'subscribe') {
    if (String(e.parameter.channel || '') === 'whatsapp') return whatsappVerify_(e);
    return messengerVerify_(e);
  }
  try {
    var type = param_(e, 'RecordType');
    if (type === 'OrderSchema') return jsonOut_(getOnlineOrderSchemaStatus_());
    if (type === 'Subscribe') {
      // GET may be triggered by link scanners, previews, or browser prefetch.
      // Never mutate the Subscribe sheet from a GET request; use doPost instead.
      return jsonOut_({
        ok: false,
        error: 'METHOD_NOT_ALLOWED',
        message: 'Subscription requests must use POST.'
      });
    }
    if (type === 'AuthVerify' || type === 'AdminVerify') {
      var tok = param_(e, 'Token');
      if (type === 'AdminVerify') return jsonOut_(verifyAdminSession_(tok));
      return jsonOut_(publicSession_(verifySession_(tok)));
    }
    if (type === 'StockStatus') {
      return jsonOut_(getPublicStockStatus_());
    }
    if (type === 'MetaTokenStatus') {
      try {
        return jsonOut_(typeof metaTokenStatus_ === 'function' ? metaTokenStatus_() : { ok: false, error: 'UNAVAILABLE' });
      } catch (metaErr) {
        return jsonOut_({ ok: false, error: 'META_CHECK_FAILED', message: String(metaErr && metaErr.message || metaErr).slice(0, 160) });
      }
    }
    if (type === 'OrderTrack') {
      return jsonOut_(getOrderTrackStatus_(e));
    }
    if (type === 'ValidateCoupon') {
      return jsonOut_(validateCouponCode_(param_(e, 'Code'), parseFloat(param_(e, 'Subtotal')) || 0));
    }
    if (type === 'GetReviews') {
      return jsonOut_(getProductReviews_(e));
    }
    if (type === 'GetPhotoReviews') {
      return jsonOut_(getPhotoReviews_(e));
    }
    if (type === 'GetCommunityFeed') {
      return jsonOut_(getCommunityFeed_(e));
    }
  } catch (err) {
    if (param_(e, 'RecordType') === 'Subscribe') {
      return jsonOut_({ ok: false, error: String(err.message || err) });
    }
  }
  return ContentService.createTextOutput('Muslim Abaya API OK').setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  try {
    if (typeof adminActivityRequest_ !== 'undefined') adminActivityRequest_ = e; // ActivityLog.gs records successful admin changes
    var incomingType = param_(e, 'RecordType');
    adminCurrentRequestType_ = String(incomingType || '');
    if (incomingType === 'WhatsAppWebhook') return handleWhatsAppWebhookRelay_(e);
    if (incomingType === 'WhatsAppTelegramReply') return handleWaTelegramReply_(e);
    // Customer payment rule: signed requests from the Worker (CustomerRules.gs).
    if (incomingType === 'CustomerRulesExport') return jsonOut_(customerRuleExport_(e));
    if (incomingType === 'AdvanceState') return jsonOut_(customerRuleState_(e));
    if (incomingType === 'AdvanceClaim') return jsonOut_(customerRuleClaim_(e));
    if (e && e.postData && e.postData.contents && e.postData.type && String(e.postData.type).indexOf('json') !== -1) {
      var webhookBody = JSON.parse(e.postData.contents);
      if (webhookBody && webhookBody.object === 'page') return messengerWebhook_(e);
    }
    if (e && e.postData && e.postData.type && String(e.postData.type).indexOf('json') !== -1) {
      return handleSteadfastWebhookPost_(e);
    }
    var type = param_(e, 'RecordType');
    // Online list heartbeat (AdminRoles.gs): every open admin tab calls it about once a minute,
    // so it has its own counter and does not use up the shared admin quota.
    if (type === 'AdminPresence') {
      windowRateLimit_('rl_presence_', String(param_(e, 'Token') || 'x').slice(0, 48), 200);
      return jsonOut_(adminPresence_(e));
    }
    // The Worker asks this when an order's answer is late: read-only, answers only a state and the order ID.
    if (type === 'OrderSavedCheck') return jsonOut_(orderSavedCheck_(e));
    if (type === 'AdminPasswordResetRequest') return jsonOut_(requestAdminPasswordReset_(e));
    if (type === 'AdminPasswordResetConfirm') return jsonOut_(confirmAdminPasswordReset_(e));
    if (type === 'AdminStockRenameProducts') {
      adminRateLimit_(param_(e, 'Token') || 'admin_global');
      return jsonOut_(adminStockRenameProducts_(e));
    }
    if (type === 'AdminLiveStockList' || type === 'AdminLiveStockSet') {
      adminRateLimit_(param_(e, 'Token') || 'admin_global');
      return jsonOut_(adminLiveStockHandle_(type, e));
    }
    if (type === 'NotifyBackInStockV2') return jsonOut_(opsSaveWaitlist_(e));
    if (type === 'AdminWaAssistantGet' || type === 'AdminWaAssistantSave' || type === 'AdminWaAssistantDone' || type === 'AdminWaAlwaysSet' || type === 'AdminWaTemplateCreate' || type === 'AdminWaConfirmSet' || type === 'AdminWaConfirmTemplate') {
      adminRateLimit_(param_(e, 'Token') || 'admin_global');
      return jsonOut_(waAssistantAdminHandle_(type, e));
    }
    if (type && type.indexOf('AdminOperations') === 0) {
      adminRateLimit_(param_(e, 'Token') || 'admin_global');
      return jsonOut_(opsHandle_(type, e));
    }
    var isOrder = type === 'Order' || (!type && param_(e, 'Name') && param_(e, 'Phone'));
    var isSubscribe =
      type === 'Subscribe' ||
      (!type && !isOrder && (param_(e, 'contact') || param_(e, 'email')));

    // Courier repair belongs to order creation, never dashboard/inbox reads.
    if (isOrder) {
      selfHealSteadfastBaseUrl_();
      selfHealAutoCourierSetup_();
    }

    if (type === 'CartCheckpoint') {
      return jsonOut_(saveCartCheckpoint_(e));
    }
    if (type === 'NotifyBackInStock') {
      return jsonOut_(saveBackInStockRequest_(e));
    }
    // Messenger inbox: token-gated with its own (higher) limit, since the admin
    // inbox polls; must run before the generic 12-per-10-min limiter below.
    if (type && type.indexOf('Inbox') === 0) {
      return jsonOut_(handleInboxRequest_(type, e));
    }

    // Every order-panel action verifies the admin/staff token inside its handler.
    var orderPanelTypes = ['AdminOrderList', 'AdminOrderGet', 'AdminOrderUpdate', 'AdminFraudCheck', 'AdminSmartPosFraudCheck', 'AdminSmartPosPhoneCheck', 'AdminCourierPerformance', 'AdminCourierBalance', 'AdminCourierSettlementList', 'AdminCourierSettlementSave', 'AdminReturnList', 'AdminPartialDeliverySave', 'AdminBlockCustomer', 'AdminSendCourier', 'AdminWaConfirmSend', 'AdminWaInvoiceSend', 'AdminOrderStaff', 'AdminCourierTracking', 'AdminManualOrderCreate', 'AdminOrderCreate', 'AdminCustomerLookup', 'AdminCouponCheck', 'AdminAdvanceDecision', 'AdminCustomerRuleGet', 'AdminCustomerRuleSave'];
    if (orderPanelTypes.indexOf(type) !== -1) {
      if (type === 'AdminSmartPosFraudCheck' || type === 'AdminSmartPosPhoneCheck') adminRateLimit_(param_(e, 'Token') || 'admin_global');
      var panelResult = handleAdminOrderRequest_(type, e);
      return jsonOut_(panelResult || { ok: false, error: 'UNKNOWN_TYPE' });
    }

    // Admin panel calls: token-gated with a higher shared limit (dashboard/stock/growth
    // pages can fire many calls quickly); must run before the generic 12-per-10-min limiter.
    // AdminVerify only checks a token (cached for a short time), so it has its own counter and does not use
    // up the admin quota; otherwise a busy panel would make every later login check fail.
    if (type === 'AdminVerify') {
      windowRateLimit_('rl_adminverify_', String(param_(e, 'Token') || 'x').slice(0, 48), 300);
    } else if (type && type.indexOf('Admin') === 0) {
      adminRateLimit_(param_(e, 'Token') || 'admin_global');
    } else if (!isOrder && !isSubscribe) {
      rateLimit_(param_(e, 'Email') || param_(e, 'Phone') || param_(e, 'Login') || param_(e, 'Token') || (type === 'AuthGoogle' ? 'g_' + String(param_(e, 'IdToken')).slice(-24) : type === 'AuthFacebook' ? 'f_' + String(param_(e, 'AccessToken')).slice(-24) : '') || 'global');
    }

    if (type === 'AuthRegister' || type === 'CustomerRegister') {
      return jsonOut_(registerUser_(e));
    }
    if (type === 'AuthLogin' || type === 'CustomerLogin') {
      return jsonOut_(loginUser_(e));
    }
    if (type === 'AuthGoogle') {
      return jsonOut_(googleLogin_(e));
    }
    if (type === 'AuthFacebook') {
      return jsonOut_(facebookLogin_(e));
    }
    if (type === 'CustomerCodeRequest') {
      return jsonOut_(requestCustomerCode_(e));
    }
    if (type === 'CustomerCodeLogin') {
      return jsonOut_(customerCodeLogin_(e));
    }
    if (type === 'CustomerPasswordReset') {
      return jsonOut_(customerPasswordReset_(e));
    }
    if (type === 'AuthVerify') {
      return jsonOut_(publicSession_(verifySession_(param_(e, 'Token'))));
    }
    if (type === 'CustomerAccount') {
      return jsonOut_(customerAccount_(e));
    }
    if (type === 'CustomerProfileSave') {
      return jsonOut_(customerProfileSave_(e));
    }
    if (type === 'CustomerPasswordChange') {
      return jsonOut_(customerPasswordChange_(e));
    }
    if (type === 'CustomerAddressesSave') {
      return jsonOut_(customerAddressesSave_(e));
    }
    if (type === 'AdminLogin') {
      return jsonOut_(loginAdmin_(e));
    }
    if (type === 'AdminLogout' || type === 'AdminLogoutAll') return jsonOut_(logoutAdmin_(e, type === 'AdminLogoutAll'));
    if (type === 'AdminVerify') {
      return jsonOut_(verifyAdminSession_(param_(e, 'Token')));
    }
    if (type === 'AdminOrders') {
      return jsonOut_(listAdminOrders_(e));
    }
    if (type === 'AdminTodayStats') {
      return jsonOut_(getAdminTodayStats_(e));
    }
    if (type && type.indexOf('AdminCatalog') === 0) return jsonOut_(catalogPublishHandle_(type, e));

    if (type === 'AdminPublishFile') {
      return jsonOut_(publishFileToGitHub_(e));
    }
    if (type === 'AdminUploadImage') {
      return jsonOut_(publishImageToGitHub_(e));
    }
    if (type === 'AdminListImages') {
      return jsonOut_(listImagesFromGitHub_(e));
    }
    if (type === 'AdminDeleteImage') {
      return jsonOut_(deleteImageFromGitHub_(e));
    }
    if (type === 'AdminStockGet') {
      return jsonOut_(getAdminStock_(e));
    }
    if (type === 'AdminGrowthData') {
      return jsonOut_(getAdminGrowthData_(e));
    }
    if (type === 'AdminGrowthDismiss') {
      return jsonOut_(markGrowthItemDone_(e));
    }
    if (type === 'AdminStaffList') {
      return jsonOut_(listAdminStaff_(e));
    }
    if (type === 'AdminStaffSave') {
      return jsonOut_(saveAdminStaff_(e));
    }
    if (type === 'AdminStaffDelete') {
      return jsonOut_(deleteAdminStaff_(e));
    }
    // Custom staff roles (AdminRoles.gs).
    if (type === 'AdminRoleSave') return jsonOut_(saveStaffRole_(e));
    if (type === 'AdminRoleDelete') return jsonOut_(deleteStaffRole_(e));
    if (type === 'AdminStaffRoleSet') return jsonOut_(setStaffAccountRole_(e));
    if (type === 'AdminStockSet') {
      return jsonOut_(setAdminStock_(e));
    }
    if (type === 'AdminStockVariantsList') {
      return jsonOut_(getAdminStockVariants_(e));
    }
    if (type === 'AdminStockVariantSave') {
      return jsonOut_(saveAdminStockVariant_(e));
    }
    if (type === 'AdminStockLedgerList') {
      return jsonOut_(getAdminStockLedger_(e));
    }
    if (type === 'AdminStockCsvCommit') {
      return jsonOut_(commitAdminStockCsvBatch_(e));
    }
    if (type === 'AdminAudienceSyncStatus') return jsonOut_(adminAudienceSyncStatus_(e));
    if (type === 'AdminAudienceSyncSave') return jsonOut_(adminAudienceSyncSave_(e));
    if (type === 'AdminAudienceSyncRun') return jsonOut_(adminAudienceSyncRun_(e));
    if (type === 'AdminAudienceOptOut') return jsonOut_(adminAudienceOptOut_(e));
    if (type === 'AdminAudienceImport' || type === 'AdminAudienceImportClear') return jsonOut_(adminAudienceImport_(e));
    if (type === 'AdminAudienceCounts' || type === 'AdminAudienceExport' || type === 'AdminAudiencePeople') {
      return jsonOut_(adminAudienceExport_(e));
    }
    if (type === 'AdminActivityList') {
      return jsonOut_(adminActivityList_(e));
    }
    if (type === 'AdminProductProfit') {
      return jsonOut_(adminProductProfit_(e));
    }
    if (type === 'AdminDailyPnl') {
      return jsonOut_(adminDailyPnl_(e));
    }
    if (type === 'AdminProductCostsSave') {
      return jsonOut_(adminProductCostsSave_(e));
    }
    if (type === 'AdminSetupStatus') {
      return jsonOut_(getAdminSetupStatus_(e));
    }
    if (type === 'AdminSetupAction') {
      return jsonOut_(runAdminSetupAction_(e));
    }
    if (type === 'AdminTrackingStatus') return jsonOut_(adminTrackingStatus_(e));
    if (type === 'AdminTrackingTokenCheck') return jsonOut_(adminTrackingTokenCheck_(e));
    if (type === 'AdminTrackingRetry') return jsonOut_(adminTrackingRetry_(e));
    if (type === 'AdminTrackingOwnPhonesSave') return jsonOut_(adminTrackingOwnPhonesSave_(e));
  if (type === 'AdminTrackingConfigSave') return jsonOut_(adminTrackingConfigSave_(e));
  if (type === 'AdminTrackingAlert') return jsonOut_(adminTrackingAlert_(e));
    if (type === 'AdminGithubAppKeySave') {
      return jsonOut_(saveGithubAppKey_(e));
    }
    if (type === 'AdminMessengerTokenSave') {
      return jsonOut_(saveMessengerPageToken_(e));
    }
    if (type === 'AdminSmartPosFraudKeySave') {
      return jsonOut_(saveSmartPosFraudApiKey_(e));
    }
    if (type === 'AdminPathaoConfigSave') {
      return jsonOut_(savePathaoConfig_(e));
    }
    if (type === 'AdminSmartPosQuotaStatus') {
      return jsonOut_(getSmartPosQuotaStatus_(e));
    }
    if (type === 'AdminWhatsAppConfigSave') {
      return jsonOut_(saveWhatsAppConfig_(e));
    }
    if (type === 'AdminCourierRatesGet') {
      return jsonOut_(getAdminCourierRates_(e));
    }
    if (type === 'AdminCourierRatesSave') {
      return jsonOut_(saveAdminCourierRates_(e));
    }
    if (type === 'AdminCourierZonesGet') {
      return jsonOut_(getAdminCourierZones_(e));
    }
    if (type === 'AdminCourierZonesSave') {
      return jsonOut_(saveAdminCourierZones_(e));
    }
    if (type === 'AdminSmsSettingsGet') {
      return jsonOut_(getAdminSmsSettings_(e));
    }
    if (type === 'AdminSmsSend') {
      return jsonOut_(adminSmsSend_(e));
    }
    if (type === 'AdminSmsSettingsSave') {
      return jsonOut_(saveAdminSmsSettings_(e));
    }
    if (type === 'AdminCouponList') {
      return jsonOut_(adminCouponList_(e));
    }
    if (type === 'AdminCouponSave') {
      return jsonOut_(adminCouponSave_(e));
    }
    if (type === 'AdminExpenseList') {
      return jsonOut_(listAdminExpenses_(e));
    }
    if (type === 'AdminExpenseSave') {
      return jsonOut_(saveAdminExpense_(e));
    }
    if (type === 'AdminAccountingSummary') {
      return jsonOut_(getAdminAccountingSummary_(e));
    }
    if (type === 'AdminOrderDateRepair') {
      return jsonOut_(adminOrderDateRepair_(e));
    }
    if (type === 'AdminMetaAdsFilterSave') {
      return jsonOut_(adminMetaAdsFilterSave_(e));
    }
    if (type === 'AdminMetaAdsReport') {
      return jsonOut_(adminMetaAdsReport_(e));
    }
    if (type === 'AdminMetaAdsTokenSave') {
      return jsonOut_(adminMetaAdsTokenSave_(e));
    }
    if (type === 'AdminAnalyticsV2') {
      return jsonOut_(getAdminAnalyticsV2_(e));
    }
    if (type === 'AdminStockMigrate') {
      return jsonOut_(migrateStockToVariants_(e));
    }
    if (type === 'AdminStockQuickAdjust') {
      return jsonOut_(quickAdjustAdminStock_(e));
    }
    if (type === 'AdminAnalytics') {
      return jsonOut_(getAdminAnalytics_(e));
    }
    if (type === 'OrderChangeRequest') {
      return jsonOut_(orderChangeRequest_(e)); // OrderTrack.gs
    }
    if (type === 'SubmitReview') {
      return jsonOut_(submitReview_(e));
    }
    if (type === 'AdminReviewList') {
      return jsonOut_(adminReviewList_(e));
    }
    if (type === 'AdminReviewStatus') {
      return jsonOut_(adminReviewStatus_(e));
    }
    if (isSubscribe) {
      var contact = String(param_(e, 'contact') || param_(e, 'email') || '').trim();
      var saved = saveSubscribeContact_(contact);
      if (!saved.ok) return jsonOut_(saved);
      if (!saved.duplicate) {
        try {
          var leadEventId = String(param_(e, 'EventID') || '').trim();
          var normalizedContact = normalizeSubscribeContact_(contact);
          var isEmailContact = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedContact);
          var leadData = {
            Name: '',
            Phone: isEmailContact ? '' : normalizedContact,
            Email: isEmailContact ? normalizedContact : '',
            EventSourceUrl: 'https://muslimabaya.com/'
          };
          sendToFacebookCAPI(leadData, leadEventId, 'Lead');
          sendToTikTokCAPI(leadData, leadEventId, 'SubmitForm');
        } catch (capiErr) {
          try { console.error('Subscribe CAPI error: ' + (capiErr.message || capiErr)); } catch (logErr2) {}
        }
      }
      return jsonOut_({ ok: true, message: 'Subscribed', sheet: 'Subscribe' });
    }

    if (!isOrder) return jsonOut_({ ok: false, error: 'UNKNOWN_TYPE', message: 'অজানা API অনুরোধ।' });
    setOrderWorking_(e, true);
    return handleOnlineOrderPost_(e);
  } catch (err) {
    var errCode = String(err.message || err);
    try { console.error('doPost error: ' + errCode); } catch (logErr) {}
    var orderType = param_(e, 'RecordType');
    var isOrderReq = orderType === 'Order' || (!orderType && param_(e, 'Name') && param_(e, 'Phone'));
    if (isOrderReq) {
      setOrderWorking_(e, false);
      // Not the customer's fault (sheet busy, Google error, a bug here): never "Error|", which refuses the order for
      // good. The Worker keeps any other answer in its queue and sends the order again by itself.
      if (isOrderRetryableError_(errCode)) {
        return ContentService.createTextOutput('Busy|সার্ভার এই মুহূর্তে ব্যস্ত। একটু পরে আবার চেষ্টা করুন।')
          .setMimeType(ContentService.MimeType.TEXT);
      }
      var friendly = orderErrorMessage_(errCode);
      var isOutOfStockMsg = errCode && errCode.indexOf('OUT_OF_STOCK:') === 0;
      var isKnownStockMsg = isOutOfStockMsg || errCode.indexOf('VARIANT_NOT_TRACKED:') === 0 || errCode === 'STOCK_CHECK_UNAVAILABLE';
      if (!isKnownStockMsg && errCode && errCode.length < 120 && (friendly.indexOf('WhatsApp') === -1 || /^(UNKNOWN_PRODUCT|INVALID_SIZE|SIZE_REQUIRED|PRODUCT_TYPE_REQUIRED|STRUCTURED_CART_REQUIRED|CATALOG_|PRICE_CHANGED|INVALID_CUSTOM_SIZE|INVALID_COUPON)/.test(errCode))) {
        friendly = friendly + ' (' + errCode + ')';
      }
      return ContentService.createTextOutput('Error|' + friendly)
        .setMimeType(ContentService.MimeType.TEXT);
    }
    if (errCode === 'RATE_LIMIT') {
      return jsonOut_({ ok: false, error: 'RATE_LIMIT', message: 'অনেকবার চেষ্টা। কিছুক্ষণ পর আবার করুন।' });
    }
    return jsonOut_({ ok: false, error: errCode });
  }
}

// ── Online Order: H = size, I = total, J = order ID, K = status ──
// Existing integrations use the original logical A–AT field order. Resolve the
// inserted H column at the sheet boundary, so legacy sheets and other tabs keep
// their existing field positions. The cache lives only for this execution.
var ONLINE_ORDER_LAYOUT_CACHE_ = {};

function onlineOrderHasSizeColumn_(sheet) {
  if (!sheet || sheet.getName() !== 'Online Order') return false;
  var key = sheet.getParent().getId() + ':' + sheet.getSheetId();
  if (Object.prototype.hasOwnProperty.call(ONLINE_ORDER_LAYOUT_CACHE_, key)) {
    return ONLINE_ORDER_LAYOUT_CACHE_[key];
  }
  var headers = sheet.getRange(1, 8, 1, 3).getValues()[0];
  var sizeHeader = String(headers[0] || '').trim();
  var inserted = /সাইজ|\bsize\b/i.test(sizeHeader) ||
    (!sizeHeader && String(headers[1] || '').trim() === 'মোট টাকা' &&
      String(headers[2] || '').trim() === 'অর্ডার আইডি');
  ONLINE_ORDER_LAYOUT_CACHE_[key] = inserted;
  return inserted;
}

function onlineOrderColumn_(sheet, originalColumn) {
  return originalColumn + (originalColumn >= 8 && onlineOrderHasSizeColumn_(sheet) ? 1 : 0);
}

// Deployment verification exposes only column numbers, never customer/order data.
function getOnlineOrderSchemaStatus_() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
  if (!sheet) return { ok: false, error: 'NO_SHEET' };
  return {
    ok: true,
    version: 'order-size-h-20261012',
    columns: {
      size: onlineOrderHasSizeColumn_(sheet) ? 8 : null,
      total: onlineOrderColumn_(sheet, 8), orderId: onlineOrderColumn_(sheet, 9),
      status: onlineOrderColumn_(sheet, 10), tracking: onlineOrderColumn_(sheet, 11),
      notes: onlineOrderColumn_(sheet, 17), images: onlineOrderColumn_(sheet, 18),
      cartJSON: onlineOrderColumn_(sheet, 33)
    }
  };
}

function normalizeOnlineOrderRows_(sheet, rows) {
  if (!onlineOrderHasSizeColumn_(sheet)) return rows;
  return rows.map(function (row) {
    var logical = row.slice(0, 7).concat(row.slice(8));
    logical.orderSizeText_ = String(row[7] || '');
    return logical;
  });
}

function readOnlineOrderRows_(sheet, row, rowCount, originalLastColumn) {
  if (row === undefined) return normalizeOnlineOrderRows_(sheet, sheet.getDataRange().getValues());
  if (!rowCount) return [];
  return normalizeOnlineOrderRows_(sheet,
    sheet.getRange(row, 1, rowCount, onlineOrderColumn_(sheet, originalLastColumn)).getValues());
}

// Preserve the independently populated H cell when an admin edits B–Q.
function writeOnlineOrderFields_(sheet, row, originalFirstColumn, values) {
  var split = 8 - originalFirstColumn;
  if (onlineOrderHasSizeColumn_(sheet) && split > 0 && split < values.length) {
    sheet.getRange(row, originalFirstColumn, 1, split).setValues([values.slice(0, split)]);
    sheet.getRange(row, 9, 1, values.length - split).setValues([values.slice(split)]);
    return;
  }
  sheet.getRange(row, onlineOrderColumn_(sheet, originalFirstColumn), 1, values.length).setValues([values]);
}

// Long courier logs and tracking JSON must stay inside their own cells.
// Formatting empty rows does not add content or change getLastRow().
function formatOnlineOrderDisplay_(sheet, row) {
  if (!sheet || sheet.getName() !== 'Online Order') return;
  var firstRow = row || 2;
  var rowCount = row ? 1 : Math.max(0, sheet.getMaxRows() - 1);
  if (rowCount) {
    sheet.getRange(firstRow, onlineOrderColumn_(sheet, 17), rowCount, 1)
      .setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP).setVerticalAlignment('top');
    var metaStart = onlineOrderColumn_(sheet, 30);
    var metaWidth = Math.min(10, sheet.getMaxColumns() - metaStart + 1);
    if (metaWidth > 0) sheet.getRange(firstRow, metaStart, rowCount, metaWidth)
      .setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP).setVerticalAlignment('top');
  }
  if (!row) {
    sheet.setColumnWidth(onlineOrderColumn_(sheet, 17), 300);
    sheet.setFrozenRows(Math.max(1, sheet.getFrozenRows()));
  }
}

// Hide internal fields only on an explicit setup. Opening the sheet does not
// re-hide columns that an operator has chosen to inspect.
function setupOnlineOrderDisplayNow() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
  if (!sheet) throw new Error('Online Order শীট পাওয়া যায়নি।');
  formatOnlineOrderDisplay_(sheet);
  var maxColumns = sheet.getMaxColumns();
  var trackingStart = onlineOrderColumn_(sheet, 30);
  var flagsStart = onlineOrderColumn_(sheet, 36);
  if (trackingStart + 3 <= maxColumns) sheet.hideColumns(trackingStart, 4);
  if (flagsStart + 3 <= maxColumns) sheet.hideColumns(flagsStart, 4);
  var helperColumn = sheet.getLastColumn();
  if (helperColumn && /পণ্যের সাইজ.*স্বয়ংক্রিয়/.test(String(sheet.getRange(1, helperColumn).getValue() || ''))) {
    sheet.hideColumns(helperColumn);
  }
  return { ok: true };
}

function formatOnlineOrderSizes_(items, design) {
  if (Array.isArray(items) && items.length) {
    return items.map(function (item, index) {
      var size = String((item && (item.size || item.selectedSize)) || '').trim().slice(0, 160);
      return (index + 1) + '. ' + (size || 'সাইজ নির্বাচন করা হয়নি');
    }).join('\n');
  }
  // Older manual orders store their actual sizes in the product description.
  // Leave unknown sizes blank rather than inferring a default from the product.
  var found = false;
  var sizes = String(design || '').split(/\n/).filter(function (line) {
    return String(line).trim();
  }).map(function (line, index) {
    var match = line.match(/Body\s+\d+(?:\s*\([^)]*\))?\s*·\s*Length\s+\d+(?:\s*-\s*\d+)?(?:\s*inch)?/i);
    if (match) found = true;
    return (index + 1) + '. ' + (match ? match[0] : 'সাইজ সংরক্ষিত নেই');
  });
  return found ? sizes.join('\n') : '';
}

function appendOnlineOrderRow_(sheet, values, sizeText) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return appendOnlineOrderRowLocked_(sheet, values, sizeText);
  } finally {
    lock.releaseLock();
  }
}

// Caller must already hold the script lock. Used by order submission so stock
// reserve + order append happen in one critical section without a nested lock.
function appendOnlineOrderRowLocked_(sheet, values, sizeText) {
  var physical = values.slice();
  if (onlineOrderHasSizeColumn_(sheet)) {
    physical.splice(7, 0, String(sizeText || formatOnlineOrderSizes_([], values[6])));
  }
  // Append right after the last real order (name/phone), not after
  // getLastRow(): formulas or formatting further down (e.g. a QA/helper
  // column) would otherwise push new orders hundreds of rows below the rest.
  // flush() before and after: every way of adding an order (website, admin, WhatsApp form) must see the rows the
  // others added, and have its own really written before it lets go of the lock.
  SpreadsheetApp.flush();
  var row = lastOnlineOrderDataRow_(sheet) + 1;
  // The order time is written as "dd-MM-yyyy HH:mm:ss" text. Without a text format, Google Sheets
  // reads it with the spreadsheet's locale and, on a month-first locale, turns 06-12-2026 (6 Dec)
  // into 12 June — so every order placed on day 1–12 of a month got a wrong date.
  sheet.getRange(row, 1).setNumberFormat('@');
  writeRowAt_(sheet, row, physical);
  if (onlineOrderHasSizeColumn_(sheet)) {
    sheet.getRange(row, 8).clearDataValidations().setWrap(true).setVerticalAlignment('top');
  }
  try { formatOnlineOrderDisplay_(sheet, row); } catch (displayErr) {}
  SpreadsheetApp.flush();
  return row;
}

function syncOnlineOrderSizesNow() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
  if (!sheet || !onlineOrderHasSizeColumn_(sheet)) {
    throw new Error('Online Order-এর H কলামে পণ্যের সাইজ হেডার প্রয়োজন।');
  }
  var rows = readOnlineOrderRows_(sheet);
  var sizes = [];
  for (var i = 1; i < rows.length; i++) {
    var items = [];
    try { items = JSON.parse(String(rows[i][32] || '[]')); } catch (err) {}
    sizes.push([formatOnlineOrderSizes_(items, rows[i][6]) || rows[i].orderSizeText_ || '']);
  }
  sheet.getRange(1, 8).setValue('পণ্যের সাইজ');
  if (sizes.length) sheet.getRange(2, 8, sizes.length, 1).setValues(sizes)
    .clearDataValidations().setWrap(true).setVerticalAlignment('top');
  sheet.setColumnWidth(8, 235);
  return { ok: true, orders: sizes.length };
}

/**
 * true = the order itself may be fine and must be tried again; false = a real refusal (sold out, wrong price...).
 * Refusals are thrown as CAPITAL_CODES; anything else is Google or our own code failing.
 */
function isOrderRetryableError_(code) {
  code = String(code || '');
  if (/^(CATALOG_(UNAVAILABLE|INVALID|OUTDATED|FETCH)|STOCK_CHECK_UNAVAILABLE)/.test(code)) return true;
  return !/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*(:|$)/.test(code);
}

function orderErrorMessage_(code) {
  var map = {
    SPAM: 'অবৈধ অনুরোধ।',
    TOO_FAST: 'অনুগ্রহ করে ফর্ম পূরণ করে আবার চেষ্টা করুন।',
    EXPIRED: 'সেশন শেষ। পেজ রিফ্রেশ করে আবার অর্ডার করুন।',
    INVALID_NAME: 'সঠিক নাম লিখুন।',
    TEST_ORDER_PHONE_REQUIRED: 'টেস্ট অর্ডারের জন্য নির্ধারিত টেস্ট নম্বর ব্যবহার করুন।',
    INVALID_PHONE: 'সঠিক ১১ ডিজিট মোবাইল নম্বর দিন (01XXXXXXXXX)।',
    INVALID_ADDRESS: 'সম্পূর্ণ ডেলিভারি ঠিকানা লিখুন।',
    INVALID_QTY: 'অর্ডার পরিমাণ সঠিক নয়।',
    SOLD_INDIVIDUALLY: 'এই পণ্যটি একটি অর্ডারে শুধু ১টি কেনা যায়।',
    ORDER_BLOCKED: 'এই নম্বর থেকে অনলাইনে অর্ডার নেওয়া সম্ভব নয়। WhatsApp এ যোগাযোগ করুন।',
    MIN_ORDER: 'ন্যূনতম অর্ডার ৳১০০।',
    EMPTY_CART: 'কার্টে কোনো পণ্য নেই।',
    ORDER_RATE_LIMIT: 'এই নম্বর থেকে খুব দ্রুত অর্ডার হয়েছে। ৩০ মিনিট পর আবার চেষ্টা করুন।',
    DUPLICATE_ORDER: 'একই অর্ডার ইতিমধ্যে পাঠানো হয়েছে।',
    VARIATION_UNAVAILABLE: 'দুঃখিত, নির্বাচিত কালার/সাইজটি এখন পাওয়া যাচ্ছে না। অন্য কালার বা সাইজ বেছে নিন।'
  };
  if (map[code]) return map[code];
  if (/^(UNKNOWN_PRODUCT|INVALID_SIZE|SIZE_REQUIRED|PRODUCT_TYPE_REQUIRED|STRUCTURED_CART_REQUIRED|CATALOG_|PRICE_CHANGED|INVALID_CUSTOM_SIZE|INVALID_COUPON)/.test(String(code))) return 'পণ্য, সাইজ বা দাম নতুন করে যাচাই প্রয়োজন। পেজ রিফ্রেশ করে পণ্য/সাইজ আবার বেছে নিন অথবা WhatsApp-এ যোগাযোগ করুন।';
  var codeStr = String(code || '');
  if (codeStr.indexOf('VARIANT_NOT_TRACKED:') === 0) {
    return 'দুঃখিত, এই পণ্যের নির্বাচিত সাইজের স্টক যাচাই করা যাচ্ছে না। অন্য সাইজ বেছে নিন অথবা WhatsApp এ যোগাযোগ করুন।';
  }
  if (codeStr === 'STOCK_CHECK_UNAVAILABLE') {
    return 'এই মুহূর্তে স্টক যাচাই করা যাচ্ছে না। অর্ডারটি নেওয়া হয়নি—কিছুক্ষণ পর আবার চেষ্টা করুন।';
  }
  if (codeStr.indexOf('OUT_OF_STOCK:') === 0) {
    var label = codeStr.slice('OUT_OF_STOCK:'.length);
    return 'দুঃখিত, ' + label + ' এই মুহূর্তে স্টকে নেই। অন্য একটি পণ্য বেছে নিন অথবা কিছুক্ষণ পর আবার চেষ্টা করুন।';
  }
  return 'অর্ডার গ্রহণ করা যায়নি। WhatsApp এ যোগাযোগ করুন।';
}

function validateOrderInput_(e) {
  if (param_(e, '_hp')) throw new Error('SPAM');

  var siteTs = parseInt(param_(e, 'SiteTs'), 10);
  var ageMs = Date.now() - siteTs;
  if (!siteTs || ageMs < 1200) throw new Error('TOO_FAST');
  if (ageMs > 30 * 60 * 1000) throw new Error('EXPIRED');

  var name = String(param_(e, 'Name') || '').replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 80) throw new Error('INVALID_NAME');
  if (/^(test|asdf|xxx+|fake|spam|demo|null|undefined)$/i.test(name)) throw new Error('INVALID_NAME');

  var phone = normalizePhone_(param_(e, 'Phone'));
  if (!/^01\d{9}$/.test(phone)) throw new Error('INVALID_PHONE');

  var address = String(param_(e, 'Address') || '').trim();
  if (address.length < 8 || address.length > 400) throw new Error('INVALID_ADDRESS');

  var qty = parseInt(param_(e, 'Quantity'), 10) || 0;
  if (qty < 1 || qty > 500) throw new Error('INVALID_QTY');

  var total = parseFloat(String(param_(e, 'Total') || '0').replace(/[^\d.]/g, '')) || 0;
  if (total < 100) throw new Error('MIN_ORDER');

  var design = String(param_(e, 'Design') || '').trim();
  var slotItems = [];
  var i;
  for (i = 1; i <= 50; i++) {
    var v = param_(e, 'Product_' + i);
    if (v && String(v).trim() !== '') slotItems.push(String(v).trim());
  }
  if (!design && !slotItems.length) throw new Error('EMPTY_CART');

  var cartItems = [];
  try {
    var cartJsonRaw = param_(e, 'CartJSON');
    if (cartJsonRaw) {
      var parsedCart = JSON.parse(cartJsonRaw);
      if (Array.isArray(parsedCart)) {
        cartItems = parsedCart.map(function (it) {
          var line = {
            id: String((it && it.id) || '').trim(),
            name: String((it && it.name) || '').trim(),
            qty: Number(it && it.qty),
            price: parseFloat(it && it.price) || 0,
            size: String((it && (it.size || it.selectedSize)) || '').trim().slice(0, 160),
            color: String((it && it.color) || '').trim().slice(0, 80),
            productType: String((it && it.productType) || '').trim().slice(0, 80),
            category: String((it && it.category) || '').trim().slice(0, 80)
          };
          if (it && Array.isArray(it.globalAttributes) && it.globalAttributes.length) {
            line.globalAttributes = it.globalAttributes.slice(0, 20).map(function (a) {
              if (!a || !a.id || !(a.termId || a.valueId)) return null;
              var id = String(a.id).trim().toLowerCase().slice(0, 40);
              var termId = String(a.termId || a.valueId).trim().toLowerCase().slice(0, 50);
              if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(id) || !/^[\p{L}\p{N}][\p{L}\p{N}_-]{0,49}$/u.test(termId)) return null;
              return { id: id, termId: termId, name: String(a.name || id).trim().slice(0, 60), term: String(a.term || termId).trim().slice(0, 60) };
            }).filter(Boolean);
          }
          // Size Manager: measurement choices ({key, value}, up to 20 = the template field limit); checked in opsLinePrice_.
          if (it && Array.isArray(it.measurements) && it.measurements.length) {
            line.measurements = it.measurements.slice(0, 20).map(function (m) {
              return { key: String((m && m.key) || '').slice(0, 40), value: String(m && m.value != null ? m.value : '').slice(0, 80) };
            });
          }
          return line;
        }).filter(function (it) { return it.id; });
      }
    }
  } catch (cartParseErr) {
    cartItems = [];
  }

  return {
    name: name,
    phone: phone,
    address: address,
    qty: qty,
    total: total,
    district: param_(e, 'District'),
    slotItems: slotItems,
    cartItems: cartItems,
    design: slotItems.length
      ? formatOrderDesignLines_(slotItems)
      : formatOrderDesignLines_(String(design).split(/\n/))
  };
}

/** প্রতিটি প্রোডাক্ট আলাদা লাইনে — Sheet column G-তে শুধু নাম */
function stripOrderLineToProductName_(raw) {
  var s = String(raw || '').trim();
  if (!s) return '';
  s = s.replace(/^\d+\.\s*/, '');
  s = s.split(/\s*\|\s*/)[0].trim();
  s = s.replace(/\s*\(Body\s+.*\)\s*$/i, '');
  s = s.replace(/\s*\(Size\s+.*\)\s*$/i, '');
  return s.trim();
}

function formatOrderDesignLines_(slotItems) {
  var lines = [];
  var i;
  for (i = 0; i < slotItems.length; i++) {
    var raw = String(slotItems[i] || '').trim();
    if (!raw) continue;
    var nameOnly = stripOrderLineToProductName_(raw);
    if (!nameOnly) continue;
    lines.push((lines.length + 1) + '. ' + nameOnly);
  }
  return lines.join('\n');
}

function formatOnlineOrderProductCell_(sheet, row, designText) {
  if (!sheet || !row || row < 2) return;
  var text = String(designText || '').trim();
  if (!text) return;
  var cell = sheet.getRange(row, 7);
  cell.setValue(text);
  try {
    cell.clearDataValidations();
    cell.setWrap(true);
    cell.setVerticalAlignment('top');
    var lineCount = text.split('\n').length;
    var longest = 0;
    var lines = text.split('\n');
    var i;
    for (i = 0; i < lines.length; i++) {
      var len = String(lines[i] || '').length;
      if (len > longest) longest = len;
    }
    // WhatsApp single-line orders should stay compact; multiline catalog orders can grow.
    var visualLines = Math.max(lineCount, Math.ceil(longest / 42));
    var minHeight = lineCount <= 1 ? 28 : 52;
    var targetHeight = Math.min(260, Math.max(minHeight, visualLines * 18 + 10));
    sheet.setRowHeight(row, targetHeight);
  } catch (fmtErr) {}
}

function buildCourierItemDescription_(ctx) {
  var lines = [];
  if (ctx && ctx.slotItems && ctx.slotItems.length) {
    lines = ctx.slotItems.slice();
  } else if (ctx && ctx.design) {
    lines = String(ctx.design).split(/\n/).map(function (s) { return String(s || '').trim(); }).filter(Boolean);
    if (lines.length <= 1) {
      lines = String(ctx.design).split(/,/).map(function (s) { return String(s || '').trim(); }).filter(Boolean);
    }
  }
  if (!lines.length) return String((ctx && ctx.design) || 'Muslim Abaya order').slice(0, 500);
  var sizeText = String((ctx && ctx.sizeText) || '');
  if (!sizeText && ctx && ctx.sheet && ctx.row && onlineOrderHasSizeColumn_(ctx.sheet)) {
    sizeText = String(ctx.sheet.getRange(ctx.row, 8).getValue() || '');
  }
  var sizes = sizeText.split(/\n/);
  lines = lines.map(function (line, index) {
    var size = String(sizes[index] || '').replace(/^\d+\.\s*/, '').trim();
    return size && line.indexOf(size) === -1 ? line + ' · ' + size : line;
  });
  return lines.slice(0, 10).join('\n').slice(0, 500);
}

function getProductCatalogUrl_() {
  return PropertiesService.getScriptProperties().getProperty('PRODUCT_CATALOG_URL') ||
    'https://muslimabaya.com/category-products.js';
}

function parseProductsFromCatalogJs_(text) {
  var items = [];
  var re = /\{\s*id:\s*"([^"]+)"[\s\S]*?name:\s*"((?:\\.|[^"\\])*)"[\s\S]*?price:\s*(\d+)/g;
  var m;
  var seen = {};
  while ((m = re.exec(text)) !== null) {
    var id = m[1];
    var name = m[2].replace(/\\"/g, '"');
    var price = parseInt(m[3], 10) || 0;
    if (/ - Back$| - Side$/i.test(name)) continue;
    var key = name.toLowerCase();
    if (seen[key]) continue;
    seen[key] = true;
    var category = 'other';
    if (/^ABY-/i.test(id)) category = 'abaya';
    else if (/^DR-/i.test(id)) category = 'premium-two-piece';
    items.push({ id: id, name: name, price: price, category: category });
  }
  items.sort(function (a, b) { return a.name.localeCompare(b.name); });
  return items;
}

function fetchProductCatalog_() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get('ma_product_catalog_v1');
  if (cached) {
    try { return JSON.parse(cached); } catch (cacheErr) {}
  }
  var url = getProductCatalogUrl_();
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
  if (res.getResponseCode() >= 400) {
    throw new Error('CATALOG_FETCH_FAIL HTTP ' + res.getResponseCode());
  }
  var items = parseProductsFromCatalogJs_(res.getContentText());
  cache.put('ma_product_catalog_v1', JSON.stringify(items), 21600);
  return items;
}

function getPickerCatalog() {
  try {
    return fetchProductCatalog_();
  } catch (err) {
    return [];
  }
}

function getPickerSizeOptions() {
  return {
    abaya: { body: '46 [Free size]', lengths: ['50', '52', '54', '56'] },
    'premium-two-piece': { body: '42 (Free size)', lengths: ['37-38 inch'] }
  };
}

function designTextToSlotItems_(designText) {
  return String(designText || '').split(/\n/).map(function (s) {
    return String(s || '').trim();
  }).filter(Boolean);
}

function fillActiveRowProductLines_(linesText) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order') ||
    SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  var row = sheet.getActiveCell().getRow();
  if (row <= 1) throw new Error('Select a data row (row 2+)');
  var text = String(linesText || '').trim();
  if (!text) throw new Error('No product lines');
  formatOnlineOrderProductCell_(sheet, row, text);
  var lines = designTextToSlotItems_(text);
  var totalQty = 0;
  var totalAmt = 0;
  var i;
  for (i = 0; i < lines.length; i++) {
    var line = lines[i];
    var qm = line.match(/×\s*(\d+)\s*pcs/i);
    var pm = line.match(/=\s*৳?\s*([\d,]+)/);
    if (qm) totalQty += parseInt(qm[1], 10) || 0;
    if (pm) totalAmt += parseFloat(String(pm[1]).replace(/,/g, '')) || 0;
  }
  if (totalQty > 0) sheet.getRange(row, 4).setValue(totalQty);
  if (totalAmt > 0) sheet.getRange(row, onlineOrderColumn_(sheet, 8)).setValue(totalAmt);
  return { ok: true, row: row, qty: totalQty, total: totalAmt };
}

function fillActiveRowProductLines(linesText) {
  try {
    return fillActiveRowProductLines_(linesText);
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
}

function openProductPickerSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('ProductPicker')
    .setTitle('Product Picker')
    .setWidth(340);
  SpreadsheetApp.getUi().showSidebar(html);
}

function openWhatsappOrderMiniFormSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('WhatsAppOrderMiniForm')
    .setTitle('WhatsApp Order Mini Form')
    .setWidth(360);
  SpreadsheetApp.getUi().showSidebar(html);
}

function openRealitySoftwareDashboard() {
  var html = HtmlService.createHtmlOutputFromFile('RealityDashboard')
    .setTitle('Reality Operations Dashboard')
    .setWidth(430);
  SpreadsheetApp.getUi().showSidebar(html);
}

function getRealityDashboardToken_() {
  return PropertiesService.getUserProperties().getProperty('REALITY_DASH_TOKEN') || '';
}

function setRealityDashboardToken_(token) {
  if (token) {
    PropertiesService.getUserProperties().setProperty('REALITY_DASH_TOKEN', token);
  } else {
    PropertiesService.getUserProperties().deleteProperty('REALITY_DASH_TOKEN');
  }
}

function verifyOpsSession_(token) {
  var v = verifySession_(token);
  if (!v.ok) return v;
  var role = String(v.role || '').toLowerCase();
  if (role !== 'admin' && role !== 'staff') {
    return { ok: false, error: 'NOT_ALLOWED', message: 'Ops access denied.' };
  }
  return v;
}

function requireRealityAdminSession_() {
  var token = getRealityDashboardToken_();
  if (!token) throw new Error('AUTH_REQUIRED');
  var v = verifyOpsSession_(token);
  if (!v || !v.ok) {
    setRealityDashboardToken_('');
    throw new Error('AUTH_REQUIRED');
  }
  return v;
}

/**
 * Initial deny-by-default permission slice. Add a permission to this matrix
 * deliberately before wiring its API route; unknown permissions/roles deny.
 */
var ADMIN_PERMISSION_MATRIX_ = Object.freeze({
  admin: Object.freeze(['admin.owner_actions', 'ops.protected.manage']),
  staff: Object.freeze([])
});

function adminHasPermission_(session, permission) {
  if (!session || session.ok === false) return false;
  var requested = String(permission || '').trim();
  if (!requested) return false;
  var role = String(session.role || '').trim().toLowerCase();
  var allowed = ADMIN_PERMISSION_MATRIX_[role];
  return Array.isArray(allowed) && allowed.indexOf(requested) !== -1;
}

/**
 * Custom staff roles (made by the owner on admin-staff.html, stored in the AdminRoles sheet).
 * A staff account that has a custom role may only make the requests its role's permissions list.
 * A staff account without one keeps the full staff access it always had. Roles can only narrow
 * staff access: owner-only actions stay owner-only whatever a role lists.
 * Each permission lists the request types it allows; a type allowed by any granted permission passes.
 * Any admin request type not listed here is refused for custom-role staff (deny by default).
 */
var STAFF_PERMISSIONS_ = [
  { key: 'orders.view', label: 'অর্ডার দেখা', types: ['AdminOrderList', 'AdminOrderGet', 'AdminOrders', 'AdminTodayStats', 'AdminCustomerLookup', 'AdminOrderStaff', 'AdminReturnList', 'AdminCourierTracking', 'AdminFraudCheck'] },
  { key: 'orders.manage', label: 'অর্ডার কনফার্ম, এডিট ও নতুন অর্ডার', types: ['AdminOrderGet', 'AdminOrderUpdate', 'AdminWaConfirmSend', 'AdminWaInvoiceSend', 'AdminOrderCreate', 'AdminManualOrderCreate', 'AdminCouponCheck', 'AdminBlockCustomer', 'AdminSmartPosFraudCheck', 'AdminSmartPosPhoneCheck', 'AdminStockVariantsList', 'AdminAdvanceDecision', 'AdminCustomerRuleGet'] },
  { key: 'orders.fulfil', label: 'কুরিয়ারে পাঠানো ও কুরিয়ার হিসাব', types: ['AdminSendCourier', 'AdminCourierSettlementList', 'AdminCourierSettlementSave', 'AdminPartialDeliverySave', 'AdminCourierPerformance', 'AdminCourierBalance', 'AdminCourierRatesGet', 'AdminCourierZonesGet', 'AdminCourierTracking'] },
  { key: 'inbox.reply', label: 'Messenger/WhatsApp ইনবক্স', types: ['InboxList', 'InboxThread', 'InboxReply', 'InboxUpdate', 'InboxProfile', 'InboxPhoto', 'InboxProductCard', 'InboxQuickGet', 'InboxQuickSave', 'InboxTeach', 'InboxReact', 'InboxAds', 'InboxAdProduct', 'InboxVoice', 'InboxSync'] },
  { key: 'stock.manage', label: 'স্টক দেখা ও বদলানো', types: ['AdminStockGet', 'AdminStockSet', 'AdminStockVariantsList', 'AdminStockVariantSave', 'AdminStockLedgerList', 'AdminStockCsvCommit', 'AdminStockQuickAdjust', 'AdminLiveStockList', 'AdminLiveStockSet'] },
  { key: 'reports.view', label: 'রিপোর্ট, অ্যানালিটিক্স ও গ্রোথ', types: ['AdminTodayStats', 'AdminAnalytics', 'AdminAnalyticsV2', 'AdminGrowthData', 'AdminGrowthDismiss'] },
  { key: 'reviews.manage', label: 'রিভিউ অনুমোদন', types: ['AdminReviewList', 'AdminReviewStatus'] }
];
// Requests every signed-in admin may make whatever their role: login checks and the online list.
var STAFF_ROLE_ALWAYS_ALLOWED_ = ['AdminVerify', 'AdminLogin', 'AdminLogout', 'AdminLogoutAll', 'AdminPasswordResetRequest', 'AdminPasswordResetConfirm', 'AdminPresence'];
var ADMIN_ROLES_SHEET_ = 'AdminRoles';
// RecordType of the request being handled (set in doPost). verifyAdminSession_ applies the role
// check to it, so every handler that checks the login also checks the role.
var adminCurrentRequestType_ = '';

function staffPermissionKeys_() {
  return STAFF_PERMISSIONS_.map(function (p) { return p.key; });
}

function cleanStaffPermissions_(list) {
  var known = staffPermissionKeys_();
  var out = [];
  (list || []).forEach(function (k) {
    k = String(k || '').trim();
    if (k && known.indexOf(k) !== -1 && out.indexOf(k) === -1) out.push(k);
  });
  return out;
}

// Reads AdminRoles (RoleId | Name | Permissions | UpdatedAt). Read-only, so the edge copy can run it.
function readStaffRoles_() {
  var sh = null;
  try { sh = SpreadsheetApp.getActive().getSheetByName(ADMIN_ROLES_SHEET_); } catch (err) { sh = null; }
  if (!sh || sh.getLastRow() < 2) return [];
  var data = sh.getDataRange().getValues();
  var roles = [];
  for (var i = 1; i < data.length; i++) {
    var id = String(data[i][0] || '').trim();
    if (!id) continue;
    roles.push({
      id: id,
      name: String(data[i][1] || '').trim() || id,
      permissions: cleanStaffPermissions_(String(data[i][2] || '').split(','))
    });
  }
  return roles;
}

function staffRoleById_(roleId) {
  var id = String(roleId || '').trim();
  if (!id) return null;
  var roles = readStaffRoles_();
  for (var i = 0; i < roles.length; i++) if (roles[i].id === id) return roles[i];
  return null;
}

function staffRoleAllowsType_(permissions, type) {
  var granted = permissions || [];
  for (var i = 0; i < STAFF_PERMISSIONS_.length; i++) {
    var p = STAFF_PERMISSIONS_[i];
    if (granted.indexOf(p.key) !== -1 && p.types.indexOf(type) !== -1) return true;
  }
  return false;
}

// null when the request may go ahead; otherwise the refusal to send back.
function staffRoleGate_(type, v) {
  if (!v || v.ok === false || v.role !== 'staff' || !v.staffRole) return null;
  type = String(type || '');
  if (!type || (type.indexOf('Admin') !== 0 && type.indexOf('Inbox') !== 0)) return null;
  if (STAFF_ROLE_ALWAYS_ALLOWED_.indexOf(type) !== -1) return null;
  if (staffRoleAllowsType_(v.permissions, type)) return null;
  return { ok: false, error: 'FORBIDDEN', message: 'আপনার রোলে (' + (v.staffRoleName || 'কাস্টম') + ') এই কাজের অনুমতি নেই।' };
}

function requireAdminPermission_(session, permission) {
  if (adminHasPermission_(session, permission)) return null;
  return { ok: false, error: 'FORBIDDEN', message: 'এই কাজের অনুমতি নেই।' };
}

function canManageProtectedOps_(session) {
  return adminHasPermission_(session, 'ops.protected.manage');
}

function effectiveOpsRole_(session) {
  var role = String((session && session.role) || '').toLowerCase();
  if (role === 'staff' && canManageProtectedOps_(session)) return 'owner';
  return role || 'staff';
}

function requireRealityManager_() {
  var v = requireRealityAdminSession_();
  if (requireAdminPermission_(v, 'ops.protected.manage')) {
    throw new Error('ADMIN_ONLY');
  }
  return v;
}

function realityGetAuthState() {
  try {
    var v = requireRealityAdminSession_();
    return {
      ok: true,
      authenticated: true,
      name: v.name || 'Admin',
      email: v.email || '',
      role: v.role || 'staff',
      effectiveRole: effectiveOpsRole_(v),
      canManageSettings: canManageProtectedOps_(v)
    };
  } catch (err) {
    return { ok: true, authenticated: false };
  }
}

function realityLogin(identifier, password) {
  var login = String(identifier || '').trim();
  var pass = String(password || '');
  if (!login || !pass) return { ok: false, message: 'লগইন ও পাসওয়ার্ড দিন।' };
  var res = loginAdmin_({
    parameter: {
      Login: login,
      Password: pass
    }
  });
  if (!res || !res.ok || !res.token) {
    return { ok: false, message: (res && res.message) || 'লগইন ব্যর্থ।' };
  }
  setRealityDashboardToken_(res.token);
  return { ok: true, name: res.name || 'Admin', email: res.email || '', role: res.role || 'staff' };
}

function realityLogout() {
  setRealityDashboardToken_('');
  return { ok: true };
}

function parseNumberOrZero_(value) {
  return parseFloat(String(value || '0').replace(/[^\d.]/g, '')) || 0;
}

function getRealityDashboardData() {
  var viewer = requireRealityAdminSession_();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('Online Order');
  if (!sheet) {
    return { ok: false, error: 'NO_SHEET', message: 'Online Order শিট পাওয়া যায়নি।' };
  }
  var data = readOnlineOrderRows_(sheet);
  var todayKey = Utilities.formatDate(new Date(), 'GMT+6', 'yyyy-MM-dd');
  var stats = {
    totalToday: 0,
    pending: 0,
    shipped: 0,
    delivered: 0,
    cancelled: 0,
    todayRevenue: 0,
    courierPending: 0
  };
  var recent = [];
  var i;
  for (i = data.length - 1; i >= 1; i--) {
    var r = data[i];
    if (!r || (!r[1] && !r[2])) continue;
    var rowDay = dayKeyFromCell_(r[0]);
    var orderStatus = String(r[9] || 'Pending').trim();
    var orderStatusLc = orderStatus.toLowerCase();
    var courierStatus = normalizeSteadfastDeliveryStatus_(String(r[12] || ''));
    var total = parseNumberOrZero_(r[7]);
    if (rowDay === todayKey) {
      stats.totalToday++;
      stats.todayRevenue += total;
      if (orderStatusLc === 'pending' || orderStatusLc === 'no response') stats.pending++;
      else if (orderStatusLc === 'shipped') stats.shipped++;
      else if (orderStatusLc === 'delivered') stats.delivered++;
      else if (orderStatusLc === 'cancelled') stats.cancelled++;
      if (courierStatus === 'pending' || courierStatus === 'in_review' || courierStatus === 'approval_pending') {
        stats.courierPending++;
      }
    }
    if (recent.length < 25) {
      recent.push({
        row: i + 1,
        time: formatCell_(r[0]),
        orderId: String(r[8] || ''),
        name: String(r[1] || ''),
        phone: String(r[2] || ''),
        district: String(r[13] || ''),
        total: total,
        status: orderStatus || 'Pending',
        courierStatus: courierStatus || '',
        tracking: String(r[10] || ''),
        notes: String(r[16] || '')
      });
    }
  }
  return {
    ok: true,
    today: stats,
    recent: recent,
    sync: {
      statusTrigger: hasSteadfastStatusSyncTrigger_(),
      autoCourier: isAutoCourierEnabled_(),
      autoCourierMode: getAutoCourierMode_(),
      dailyBackupTrigger: hasDailySafetyBackupTrigger_(),
      dailyBackupEnabled: isDailySafetyBackupEnabled_(),
      backupSheetId: PropertiesService.getScriptProperties().getProperty('SAFETY_BACKUP_SPREADSHEET_ID') || ''
    },
    viewer: {
      name: viewer.name || '',
      email: viewer.email || '',
      role: viewer.role || 'staff',
      effectiveRole: effectiveOpsRole_(viewer),
      canManageSettings: canManageProtectedOps_(viewer)
    }
  };
}

function realityRunStatusSyncNow() {
  requireRealityAdminSession_();
  var result = syncSteadfastCourierStatusesCore_({ limit: 120, includeFinal: false });
  if (!result.ok) return result;
  return {
    ok: true,
    scanned: result.scanned,
    updated: result.updated,
    failed: result.failed
  };
}

function realitySetStatusSync(enabled) {
  requireRealityManager_();
  if (enabled) {
    setupSteadfastStatusSyncTrigger();
    return { ok: true, enabled: true };
  }
  disableSteadfastStatusSyncTrigger();
  return { ok: true, enabled: false };
}

function realityRunSafetyBackupNow() {
  requireRealityManager_();
  return runSafetyBackupNow();
}

function realitySetDailyBackup(enabled) {
  requireRealityManager_();
  if (enabled) {
    setupDailySafetyBackupTrigger();
    return { ok: true, enabled: true };
  }
  disableDailySafetyBackupTrigger();
  return { ok: true, enabled: false };
}

function realityOpenOrderRow(rowNumber) {
  requireRealityAdminSession_();
  var row = parseInt(rowNumber, 10);
  if (!row || row < 2) return { ok: false, error: 'INVALID_ROW' };
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('Online Order');
  if (!sheet) return { ok: false, error: 'NO_SHEET' };
  ss.setActiveSheet(sheet);
  sheet.setActiveRange(sheet.getRange(row, 1, 1, Math.max(1, sheet.getLastColumn())));
  return { ok: true, row: row };
}

function realityChangeMyPassword(currentPassword, newPassword) {
  var v = requireRealityAdminSession_();
  var current = String(currentPassword || '');
  var next = String(newPassword || '');
  if (!current || !next) return { ok: false, message: 'Current/New password দিন।' };
  if (next.length < 8) return { ok: false, message: 'নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষর।' };

  var admin = v.email ? findAdminByEmail_(v.email) : findAdminByPhone_(v.phone);
  if (!admin) return { ok: false, message: 'Admin account পাওয়া যায়নি।' };
  if (!verifyPassword_(current, admin.salt, admin.hash)) {
    return { ok: false, message: 'Current password ভুল।' };
  }
  var hashed = hashPassword_(next);
  var sheet = getAdminsSheet_();
  sheet.getRange(admin.row, 4).setValue(hashed.hash);
  sheet.getRange(admin.row, 5).setValue(hashed.salt);
  if (sheet.getLastColumn() >= 9) sheet.getRange(admin.row, 9).setValue(new Date());
  return { ok: true, message: 'Password updated.' };
}

function resetAdminPasswordFromMenu() {
  var ui = SpreadsheetApp.getUi();
  var idResp = ui.prompt('Admin reset', 'Email বা Phone দিন', ui.ButtonSet.OK_CANCEL);
  if (idResp.getSelectedButton() !== ui.Button.OK) return;
  var idRaw = String(idResp.getResponseText() || '').trim();
  if (!idRaw) {
    ui.alert('Email/Phone দিন।');
    return;
  }
  var passResp = ui.prompt('New password', 'কমপক্ষে ৮ অক্ষর', ui.ButtonSet.OK_CANCEL);
  if (passResp.getSelectedButton() !== ui.Button.OK) return;
  var next = String(passResp.getResponseText() || '');
  if (next.length < 8) {
    ui.alert('পাসওয়ার্ড কমপক্ষে ৮ অক্ষর হতে হবে।');
    return;
  }
  var target = null;
  if (idRaw.indexOf('@') !== -1) target = findAdminByEmail_(normalizeEmail_(idRaw));
  if (!target) target = findAdminByPhone_(normalizePhone_(idRaw));
  if (!target) {
    ui.alert('Admin account পাওয়া যায়নি।');
    return;
  }
  var hashed = hashPassword_(next);
  var sheet = getAdminsSheet_();
  sheet.getRange(target.row, 4).setValue(hashed.hash);
  sheet.getRange(target.row, 5).setValue(hashed.salt);
  if (sheet.getLastColumn() >= 9) sheet.getRange(target.row, 9).setValue(new Date());
  ui.alert('Password reset complete for: ' + (target.email || target.phone || 'admin'));
}

function hasDailySafetyBackupTrigger_() {
  var triggers = ScriptApp.getProjectTriggers();
  var i;
  for (i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'dailySafetyBackupTriggerHandler') return true;
  }
  return false;
}

function isDailySafetyBackupEnabled_() {
  var raw = PropertiesService.getScriptProperties().getProperty('DAILY_BACKUP_ON');
  if (raw === null || raw === undefined || String(raw).trim() === '') return true; // default ON
  var v = String(raw).toLowerCase().trim();
  return v === '1' || v === 'true' || v === 'yes' || v === 'on';
}

function getSafetyBackupSpreadsheet_() {
  var props = PropertiesService.getScriptProperties();
  var backupId = props.getProperty('SAFETY_BACKUP_SPREADSHEET_ID') || '';
  if (backupId) {
    try {
      return SpreadsheetApp.openById(backupId);
    } catch (err) {}
  }
  var backup = SpreadsheetApp.create('Luxury Dress Safety Backup');
  props.setProperty('SAFETY_BACKUP_SPREADSHEET_ID', backup.getId());
  return backup;
}

function copySheetToBackup_(sourceSheet, backupSpreadsheet, targetName) {
  var target = backupSpreadsheet.getSheetByName(targetName);
  if (!target) target = backupSpreadsheet.insertSheet(targetName);
  target.clear();
  var lastRow = sourceSheet.getLastRow();
  var lastCol = sourceSheet.getLastColumn();
  if (lastRow < 1 || lastCol < 1) return 0;
  var vals = sourceSheet.getRange(1, 1, lastRow, lastCol).getValues();
  target.getRange(1, 1, vals.length, vals[0].length).setValues(vals);
  return vals.length - 1;
}

function runSafetyBackupNow() {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(1000)) return { ok: false, error: 'BACKUP_IN_PROGRESS' };
  try {
    var src = SpreadsheetApp.getActiveSpreadsheet();
    if (!src) return { ok: false, error: 'NO_SOURCE_SHEET' };
    var result = null;
    for (var attempt = 1; !result; attempt++) {
      try {
        result = makeVerifiedBackupCopy_(src);
      } catch (err) {
        if (attempt >= 2) throw err;
        console.log('SAFETY_BACKUP_RETRY ' + String(err && err.message || err));
        Utilities.sleep(5000);
      }
    }
    var backup = result.backup, copied = result.copied, totalRows = result.totalRows;
    // Publish the new backup pointer only after every source tab has been verified.
    var props = PropertiesService.getScriptProperties();
    props.setProperties({ SAFETY_BACKUP_SPREADSHEET_ID: backup.getId(), OPS_LAST_BACKUP_AT: new Date().toISOString() });
    console.log('SAFETY_BACKUP_OK ' + JSON.stringify({ tabs: copied.length, rows: totalRows }));
    return { ok: true, backupSpreadsheetId: backup.getId(), backupSpreadsheetUrl: backup.getUrl(), copiedTabs: copied, totalRows: totalRows };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Copies the workbook and checks that no tab lost rows or columns. Customers keep writing to the live
 * sheet meanwhile, so each tab is measured before the copy, and again only if the copy differs: a good
 * copy lies between the two. Comparing with the live sheet alone failed good backups (1 Jan 2027).
 */
function makeVerifiedBackupCopy_(src) {
  var before = src.getSheets().map(function(sheet) {
    return { name: sheet.getName(), rows: sheet.getLastRow(), cols: sheet.getLastColumn() };
  });
  var stamp = Utilities.formatDate(new Date(), 'Asia/Dhaka', 'yyyy-MM-dd HH-mm-ss');
  // Native workbook copy preserves images, formulas and formatting. Never clear an older backup.
  var backup = src.copy('Luxury Dress Safety Backup ' + stamp);
  if (!backup || src.getId() === backup.getId()) throw new Error('BACKUP_COPY_FAILED');
  var copied = [], totalRows = 0;
  before.forEach(function(was) {
    var target = backup.getSheetByName(was.name);
    var rows = target ? target.getLastRow() : -1, cols = target ? target.getLastColumn() : -1;
    if (rows !== was.rows || cols !== was.cols) {
      var live = src.getSheetByName(was.name);
      if (!target && !live) return; // the tab was deleted or renamed while the backup ran
      var liveRows = live ? live.getLastRow() : was.rows, liveCols = live ? live.getLastColumn() : was.cols;
      if (!target || rows < Math.min(was.rows, liveRows) || rows > Math.max(was.rows, liveRows) ||
          cols < Math.min(was.cols, liveCols) || cols > Math.max(was.cols, liveCols)) {
        throw new Error('BACKUP_VERIFICATION_FAILED: ' + was.name + ' | copy ' + (target ? rows + 'x' + cols : 'missing') +
          ' | before ' + was.rows + 'x' + was.cols + ' | now ' + liveRows + 'x' + liveCols);
      }
    }
    copied.push({ name: was.name, rows: Math.max(0, rows - 1) });
    totalRows += Math.max(0, rows - 1);
  });
  return { backup: backup, copied: copied, totalRows: totalRows };
}

function runSafetyBackupNowFromMenu() {
  var res = runSafetyBackupNow();
  if (!res.ok) {
    SpreadsheetApp.getUi().alert('Safety backup failed: ' + String(res.error || 'UNKNOWN'));
    return;
  }
  SpreadsheetApp.getUi().alert(
    'Safety backup complete.\n\n' +
    'Rows copied: ' + res.totalRows + '\n' +
    'Backup sheet URL:\n' + res.backupSpreadsheetUrl
  );
}

function dailySafetyBackupTriggerHandler() {
  try {
    var backupResult = runSafetyBackupNow();
    if (typeof recordAutomationLog_ === 'function') {
      recordAutomationLog_(
        'BACKUP',
        !!(backupResult && backupResult.ok),
        0,
        0,
        backupResult && backupResult.ok
          ? 'Safety backup created: ' + backupResult.backupSpreadsheetId
          : String((backupResult && backupResult.error) || 'BACKUP_FAILED')
      );
    }
  } catch (err) {
    if (typeof recordAutomationLog_ === 'function') {
      recordAutomationLog_('BACKUP', false, 0, 0, String(err.message || err));
    }
  }
  try {
    checkLowStockAndEmail_();
  } catch (err2) {}
  try {
    cleanupExpiredSessions_();
  } catch (err3) {}
}

/**
 * Deletes Sessions rows whose ExpiresAt is in the past. Such tokens are
 * already rejected by verifySession_ (EXPIRED), so removing them changes no
 * login behaviour; it only stops old tokens piling up in the sheet.
 * Rows with a missing/unreadable expiry are kept. Runs with the daily backup.
 */
function cleanupExpiredSessions_(nowMs) {
  var now = Number(nowMs) || Date.now();
  var sheet = getSessionsSheet_();
  var data = sheet.getDataRange().getValues();
  var removed = 0;
  for (var i = data.length - 1; i >= 1; i--) {
    var raw = data[i][5];
    var expMs = raw instanceof Date ? raw.getTime() : (raw === '' || raw === null ? NaN : new Date(raw).getTime());
    if (isFinite(expMs) && expMs > 0 && now > expMs) {
      sheet.deleteRow(i + 1);
      removed++;
    }
  }
  return { ok: true, removed: removed };
}

function getLowStockThreshold_() {
  var v = Number(PropertiesService.getScriptProperties().getProperty('LOW_STOCK_THRESHOLD'));
  return (v && v > 0) ? v : 5;
}

function checkLowStockAndEmail_() {
  var sheet = ensureStockSheet_();
  var data = sheet.getDataRange().getValues();
  var threshold = getLowStockThreshold_();
  var low = [];
  var i;
  for (i = 1; i < data.length; i++) {
    var r = data[i];
    if (!r[0]) continue;
    var qty = Number(r[2]) || 0;
    if (qty <= threshold) {
      low.push({ id: String(r[0]), name: String(r[1] || ''), qty: qty });
    }
  }
  if (!low.length) return { ok: true, low: [] };
  var lines = low.map(function (item) {
    return '- ' + item.name + ' (' + item.id + '): ' + item.qty + ' pcs বাকি';
  });
  var body =
    'নিচের প্রোডাক্টগুলোর স্টক কমে গেছে (থ্রেশহোল্ড: ' + threshold + ' পিস):\n\n' +
    lines.join('\n') +
    '\n\nস্টক আপডেট করতে: স্টক ও অ্যানালিটিক্স পেজে যান।';
  try {
    MailApp.sendEmail({
      to: Session.getEffectiveUser().getEmail(),
      subject: 'Muslim Abaya — লো স্টক অ্যালার্ট (' + low.length + 'টি প্রোডাক্ট)',
      body: body
    });
  } catch (mailErr) {}
  return { ok: true, low: low };
}

function checkLowStockNowFromMenu_() {
  var res = checkLowStockAndEmail_();
  if (!res.low.length) {
    SpreadsheetApp.getUi().alert('লো স্টকে কোনো প্রোডাক্ট নেই।');
  } else {
    SpreadsheetApp.getUi().alert('লো স্টক ইমেইল পাঠানো হয়েছে (' + res.low.length + 'টি প্রোডাক্ট)।');
  }
}

function setupDailySafetyBackupTriggerInternal_() {
  var triggers = ScriptApp.getProjectTriggers();
  var i;
  for (i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'dailySafetyBackupTriggerHandler') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  ScriptApp.newTrigger('dailySafetyBackupTriggerHandler')
    .timeBased()
    .everyDays(1)
    .atHour(2)
    .create();
}

function setupDailySafetyBackupTrigger() {
  PropertiesService.getScriptProperties().setProperty('DAILY_BACKUP_ON', 'true');
  setupDailySafetyBackupTriggerInternal_();
  SpreadsheetApp.getUi().alert('Daily safety backup ON (প্রতিদিন ১বার)।');
}

function disableDailySafetyBackupTrigger() {
  PropertiesService.getScriptProperties().setProperty('DAILY_BACKUP_ON', 'false');
  var triggers = ScriptApp.getProjectTriggers();
  var removed = 0;
  var i;
  for (i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'dailySafetyBackupTriggerHandler') {
      ScriptApp.deleteTrigger(triggers[i]);
      removed++;
    }
  }
  SpreadsheetApp.getUi().alert(removed ? 'Daily safety backup OFF করা হয়েছে।' : 'Daily backup trigger আগে থেকেই OFF ছিল।');
}

function selfHealDailySafetyBackupTrigger_() {
  try {
    if (!isDailySafetyBackupEnabled_()) return;
    if (hasDailySafetyBackupTrigger_()) return;
    setupDailySafetyBackupTriggerInternal_();
  } catch (err) {}
}

function parseWhatsappOrderTextForMiniForm(rawText) {
  return parseWhatsappOrderText_(rawText);
}

function parseWhatsappOrderText_(rawText) {
  var text = String(rawText || '').replace(/\r/g, '\n');
  var lines = text.split('\n').map(function (line) {
    return String(line || '').replace(/\s+/g, ' ').trim();
  }).filter(Boolean);
  var parsed = {
    name: '',
    phone: '',
    district: '',
    address: '',
    design: '',
    qty: '',
    total: '',
    payment: '',
    txn: '',
    notes: '',
    confidence: 0
  };

  if (!lines.length) return parsed;

  function parseMoney_(v) {
    return parseFloat(String(v || '').replace(/[^\d.]/g, '')) || 0;
  }

  function parseQty_(v) {
    var n = parseInt(String(v || '').replace(/[^\d]/g, ''), 10);
    return n > 0 ? n : 0;
  }

  function normalizePayment_(v) {
    var x = String(v || '').toLowerCase();
    if (/cod|cash|ডেলিভারি/.test(x)) return 'Cash On Delivery';
    if (/bkash|বিকাশ/.test(x)) return 'Bkash';
    if (/nagad|নগদ/.test(x)) return 'Nagad';
    if (/rocket|রকেট/.test(x)) return 'Rocket';
    if (/card/.test(x)) return 'Card';
    if (/bank/.test(x)) return 'Bank Transfer';
    return String(v || '').trim();
  }

  var keyMap = {
    name: ['name', 'customer name', 'নাম'],
    phone: ['phone', 'mobile', 'contact', 'ফোন', 'মোবাইল'],
    district: ['district', 'zilla', 'জেলা'],
    address: ['address', 'ঠিকানা'],
    design: ['product', 'item', 'design', 'পণ্য', 'প্রোডাক্ট', 'অর্ডার'],
    qty: ['qty', 'quantity', 'পরিমাণ'],
    total: ['total', 'amount', 'মোট'],
    payment: ['payment', 'pay', 'পেমেন্ট'],
    txn: ['txn', 'transaction', 'sender', 'trxid', 'ট্রানজ্যাকশন', 'রেফারেন্স'],
    notes: ['note', 'notes', 'নোট']
  };

  var extractedCount = 0;
  function assign_(key, value) {
    var val = String(value || '').trim();
    if (!val) return;
    if (key === 'phone') {
      val = normalizePhone_(val);
      if (!val) return;
    }
    if (key === 'qty') {
      var qtyNum = parseQty_(val);
      if (qtyNum > 0) val = String(qtyNum);
      else return;
    }
    if (key === 'total') {
      var amount = parseMoney_(val);
      if (amount > 0) val = String(amount);
      else return;
    }
    if (key === 'payment') {
      val = normalizePayment_(val) || 'Cash On Delivery';
    }
    if (!parsed[key]) extractedCount++;
    parsed[key] = val;
  }

  var i;
  for (i = 0; i < lines.length; i++) {
    var line = lines[i];
    var lowerLine = line.toLowerCase();
    var matched = false;
    var key;
    for (key in keyMap) {
      if (!Object.prototype.hasOwnProperty.call(keyMap, key)) continue;
      var aliases = keyMap[key];
      var a;
      for (a = 0; a < aliases.length; a++) {
        var label = aliases[a];
        var re = new RegExp('^' + label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[:\\-]\\s*(.+)$', 'i');
        var m = line.match(re);
        if (!m) continue;
        assign_(key, m[1]);
        matched = true;
        break;
      }
      if (matched) break;
    }
    if (matched) continue;

    // Flexible fallback patterns in free text
    if (!parsed.phone) {
      var phoneMatch = lowerLine.replace(/[^\d]/g, ' ').match(/\b(8801\d{9}|01\d{9})\b/);
      if (phoneMatch) assign_('phone', phoneMatch[1]);
    }
    if (!parsed.qty) {
      var q1 = line.match(/(?:qty|quantity|x|×)\s*[:=]?\s*(\d{1,3})/i);
      if (q1) assign_('qty', q1[1]);
    }
    if (!parsed.total) {
      var t1 = line.match(/(?:total|amount|মোট)\s*[:=]?\s*([৳\s\d,\.]+)/i);
      if (t1) assign_('total', t1[1]);
      else {
        var t2 = line.match(/৳\s*([\d,]+)/);
        if (t2) assign_('total', t2[1]);
      }
    }
    if (!parsed.payment && /bkash|nagad|rocket|cash|cod|card|ডেলিভারি/i.test(lowerLine)) {
      assign_('payment', line);
    }
    if (!parsed.address && /(road|rd|house|flat|thana|area|village|para|bazar|উপজেলা|থানা|রোড|বাড়ি|এলাকা)/i.test(lowerLine)) {
      assign_('address', line);
    }
    if (!parsed.design && /abaya|hijab|dress|burqa|kaftan|item|design|product|পিস|গাউন|বোরকা/i.test(lowerLine)) {
      assign_('design', line);
    }
    if (!parsed.name && i === 0 && !/order|অর্ডার|qty|total|phone|mobile|contact/i.test(lowerLine)) {
      assign_('name', line);
    }
  }

  // Pipe format fallback: ORDER|Name|Phone|District|Address|Product|Qty|Total|Payment
  if ((!parsed.phone || !parsed.address) && text.indexOf('|') !== -1) {
    var parts = text.split('|').map(function (p) { return String(p || '').trim(); });
    if (parts.length >= 8) {
      assign_('name', parts[1] || '');
      assign_('phone', parts[2] || '');
      assign_('district', parts[3] || '');
      assign_('address', parts[4] || '');
      assign_('design', parts[5] || '');
      assign_('qty', parts[6] || '');
      assign_('total', parts[7] || '');
      assign_('payment', parts[8] || '');
    }
  }

  // Free-text address fallback: pick best location-like line when no explicit "Address:" label exists.
  if (!parsed.address) {
    var addressCandidates = [];
    for (i = 0; i < lines.length; i++) {
      var lnRaw = String(lines[i] || '').trim();
      var ln = lnRaw.toLowerCase();
      if (!lnRaw) continue;
      if (/\b(8801\d{9}|01\d{9})\b/.test(ln.replace(/[^\d]/g, ' '))) continue;
      if (/(মোট|total|amount|qty|quantity|payment|pay|txn|transaction|sender)\s*[:=\-]/i.test(lnRaw)) continue;
      if (/^(name|customer name|নাম)\s*[:=\-]/i.test(lnRaw)) continue;
      if (/^(product|item|design|model|পণ্য|প্রোডাক্ট)\s*[:=\-]/i.test(lnRaw)) continue;
      if (/[,،]/.test(lnRaw) || /(road|rd|house|flat|thana|area|village|para|bazar|upazila|district|উপজেলা|জেলা|থানা|রোড|বাড়ি|এলাকা|বাসা)/i.test(lnRaw)) {
        addressCandidates.push(lnRaw.replace(/[.,\s]+$/, ''));
      }
    }
    if (addressCandidates.length) {
      // Prefer the last location-like line; in WhatsApp users often send location at the end.
      assign_('address', addressCandidates[addressCandidates.length - 1]);
    }
  }

  // If district is empty, infer from address tail (e.g., "kendua, netrokuna").
  if (!parsed.district && parsed.address && /[,،]/.test(parsed.address)) {
    var partsFromAddress = String(parsed.address).split(/[,،]/).map(function (p) {
      return String(p || '').trim();
    }).filter(Boolean);
    if (partsFromAddress.length >= 2) {
      assign_('district', partsFromAddress[partsFromAddress.length - 1]);
    }
  }

  // Try to infer qty/total from design lines if present.
  if (parsed.design) {
    var dLines = String(parsed.design).split(/\n/);
    var qtySum = 0;
    var amountSum = 0;
    var j;
    for (j = 0; j < dLines.length; j++) {
      var ln = dLines[j];
      var q = ln.match(/(?:x|×)\s*(\d+)\s*(?:pcs|pc|পিস)?/i);
      var amt = ln.match(/(?:=|৳)\s*([\d,]+)/);
      if (q) qtySum += parseInt(q[1], 10) || 0;
      if (amt) amountSum += parseFloat(String(amt[1]).replace(/,/g, '')) || 0;
    }
    if ((!parsed.qty || parsed.qty === '1') && qtySum > 0) parsed.qty = String(qtySum);
    if (!parsed.total && amountSum > 0) parsed.total = String(amountSum);
  }

  if (!parsed.payment) parsed.payment = 'Cash On Delivery';
  if (!parsed.qty) parsed.qty = '1';
  if (parsed.phone) parsed.phone = normalizePhone_(parsed.phone);

  var confidenceFields = ['name', 'phone', 'address', 'design', 'qty', 'total'];
  var score = 0;
  var s;
  for (s = 0; s < confidenceFields.length; s++) {
    if (String(parsed[confidenceFields[s]] || '').trim()) score++;
  }
  parsed.confidence = Math.round((score / confidenceFields.length) * 100);

  if (!parsed.notes && extractedCount < 3) {
    parsed.notes = 'Parser confidence low';
  }

  if (parsed.total) {
    var rounded = Math.round(parseFloat(parsed.total) || 0);
    if (rounded > 0) parsed.total = String(rounded);
  }
  if (parsed.qty) {
    var finalQty = parseInt(parsed.qty, 10) || 1;
    parsed.qty = String(finalQty > 0 ? finalQty : 1);
  }

  return parsed;
}

function submitWhatsappMiniOrder(payload) {
  payload = payload || {};
  var name = String(payload.name || '').trim();
  var phone = normalizePhone_(payload.phone);
  var district = String(payload.district || '').trim();
  var address = String(payload.address || '').trim();
  var design = String(payload.design || '').trim();
  var qty = parseInt(String(payload.qty || '1').replace(/[^\d]/g, ''), 10) || 1;
  var total = parseFloat(String(payload.total || '0').replace(/[^\d.]/g, '')) || 0;
  var payment = String(payload.payment || 'Cash On Delivery').trim() || 'Cash On Delivery';
  var txn = String(payload.txn || '').trim();
  var notes = String(payload.notes || '').trim();
  var sendCourierNow = !!payload.sendCourierNow;

  if (!name || name.length < 2) return { ok: false, message: 'নাম দিন (কমপক্ষে ২ অক্ষর)।' };
  if (!/^01\d{9}$/.test(phone)) return { ok: false, message: 'সঠিক ফোন দিন (01XXXXXXXXX)।' };
  if (!address || address.length < 8) return { ok: false, message: 'সম্পূর্ণ ঠিকানা দিন।' };
  if (!design) return { ok: false, message: 'প্রোডাক্ট/ডিজাইন লিখুন।' };
  if (qty < 1) qty = 1;
  if (total < 1) return { ok: false, message: 'মোট টাকার পরিমাণ দিন।' };

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('Online Order') || ss.insertSheet('Online Order');
  ensureOnlineOrderHeaders_(sheet);
  ensureOnlineOrderImageHeaders_(sheet);
  setupOrderStatusDropdown_(sheet);

  var now = new Date();
  var timestamp = Utilities.formatDate(now, 'GMT+6', 'dd-MM-yyyy HH:mm:ss');
  var orderId = generateOrderId_();
  var charge = opsDeliveryCharge_(district, qty);
  var finalNotes = notes ? ('WhatsApp manual | ' + notes) : 'WhatsApp manual';

  var row = appendOnlineOrderRow_(sheet, [
    timestamp,
    name,
    phone,
    qty,
    charge,
    address,
    design,
    String(total),
    orderId,
    'Pending',
    '',
    '',
    '',
    district,
    payment,
    txn,
    finalNotes
  ]);

  formatOnlineOrderProductCell_(sheet, row, design);

  var autoResult = { ok: false, reason: 'SKIPPED' };
  if (sendCourierNow) {
    autoResult = tryAutoCourierForOrder_({
      sheet: sheet,
      row: row,
      orderId: orderId,
      name: name,
      phone: phone,
      address: address,
      design: design,
      slotItems: designTextToSlotItems_(design),
      qty: qty,
      total: total,
      payment: payment
    });
  }

  return {
    ok: true,
    row: row,
    orderId: orderId,
    sentToCourier: !!(autoResult && autoResult.ok),
    tracking: autoResult && autoResult.tracking ? autoResult.tracking : ''
  };
}

function clearOrderProductColumnValidation_(ss) {
  ss = ss || SpreadsheetApp.getActiveSpreadsheet();
  var names = ['Online Order', 'Fake'];
  var i;
  for (i = 0; i < names.length; i++) {
    var sh = ss.getSheetByName(names[i]);
    if (!sh) continue;
    var last = Math.max(sh.getLastRow(), 1000);
    try {
      sh.getRange(2, 7, last, 1).clearDataValidations();
    } catch (clearErr) {}
  }
}

function syncProductListDropdown_() {
  var items = fetchProductCatalog_();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('ProductList') || ss.insertSheet('ProductList');
  sh.clear();
  sh.getRange(1, 1, 1, 3).setValues([['Name', 'Price', 'Category']]);
  if (items.length) {
    var rows = items.map(function (p) { return [p.name, p.price, p.category]; });
    sh.getRange(2, 1, items.length, 3).setValues(rows);
  }
  // Column G is a free-text order summary (name + size + qty). A ProductList
  // dropdown on G2:G makes web orders show "Invalid: Input must fall within
  // specified range". Keep ProductList for the picker sidebar only.
  clearOrderProductColumnValidation_(ss);
  SpreadsheetApp.getUi().alert(
    'ProductList updated.\n\n' +
    '• ' + items.length + ' products in ProductList\n' +
    '• Column G validation cleared on Online Order + Fake\n' +
    '  (G is order line-items, not a single product dropdown)\n' +
    '• Sidebar: Muslim Abaya → Product picker sidebar'
  );
}

function getOrderStatusOptions_() {
  // No Response: called, nobody answered. Still an open, unconfirmed order (never a Meta Purchase).
  return ['Pending', 'No Response', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled', 'Fake'];
}

function setupOrderStatusDropdown_(sheet) {
  sheet = sheet || SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
  if (!sheet) return false;
  if (onlineOrderHasSizeColumn_(sheet)) sheet.getRange(2, onlineOrderColumn_(sheet, 9), sheet.getMaxRows() - 1, 1).clearDataValidations();
  var options = getOrderStatusOptions_();
  var rule = SpreadsheetApp.newDataValidation()
    .requireValueInList(options, true)
    // Soft validation to avoid disruptive popup while operators are editing quickly.
    .setAllowInvalid(true)
    .build();
  sheet.getRange(2, onlineOrderColumn_(sheet, 10), sheet.getMaxRows() - 1, 1).setDataValidation(rule);
  return true;
}

function setupOrderStatusDropdownFromMenu() {
  if (!setupOrderStatusDropdown_()) {
    SpreadsheetApp.getUi().alert('Online Order sheet পাওয়া যায়নি।');
    return;
  }
  SpreadsheetApp.getUi().alert(
    'Status dropdown ready:\n\n' +
    getOrderStatusOptions_().join(' · ') +
    '\n\nConfirmed = Steadfast auto (Confirmed mode)\nShipped = courier পাঠানো হয়েছে'
  );
}

function rateLimitOrder_(phone, eventId) {
  // The Worker sending the same order again is not a new order.
  var attemptKey = eventId ? orderIdempotencyKey_(eventId, phone) : '';
  if (attemptKey) {
    var attempts = CacheService.getScriptCache();
    if (attempts.get('r' + attemptKey)) return;
  }
  var normalized = normalizePhone_(phone);
  var bypassRaw = String(PropertiesService.getScriptProperties().getProperty('ORDER_RATE_LIMIT_BYPASS') || '').trim();
  if (bypassRaw) {
    var bypassParts = bypassRaw.split(/[,;\s]+/);
    var b;
    for (b = 0; b < bypassParts.length; b++) {
      if (normalized && normalizePhone_(bypassParts[b]) === normalized) return;
    }
  }
  var cache = CacheService.getScriptCache();
  var k = 'ord_' + String(normalized || 'x');
  var n = parseInt(cache.get(k) || '0', 10);
  var maxOrders = parseInt(PropertiesService.getScriptProperties().getProperty('ORDER_RATE_LIMIT_MAX') || '6', 10);
  if (n >= maxOrders) throw new Error('ORDER_RATE_LIMIT');
  cache.put(k, String(n + 1), 1800);
  if (attemptKey) cache.put('r' + attemptKey, '1', 21600);
}

function checkDuplicateOrder_(phone, total, design, enabled, windowMinutes, eventId) {
  if (enabled === false) return;
  var cache = CacheService.getScriptCache();
  var sig = Utilities.base64EncodeWebSafe(String(phone) + '|' + String(total) + '|' + String(design).slice(0, 48));
  // The flag is set before the row is written, so it names its order: an order that failed half-way must not be
  // refused as a duplicate of itself when it is sent again.
  var own = eventId ? orderIdempotencyKey_(eventId, phone) : '';
  var seen = cache.get('dup_' + sig);
  if (seen && (!own || seen !== own)) throw new Error('DUPLICATE_ORDER');
  if (seen) return;
  var minutes = Math.max(1, Math.min(1440, parseInt(windowMinutes, 10) || 10));
  cache.put('dup_' + sig, own || '1', minutes * 60);
}

/**
 * Returns a one-line risk warning (and writes it to the order's Admin Note)
 * when this phone has earlier Fake/cancelled/returned orders; '' otherwise.
 */
function assessOrderHistoryRisk_(stats, successRate) {
  stats = stats || {};
  var score = 0;
  var reasons = [];
  var fake = Number(stats.fake) || 0;
  var failed = (Number(stats.cancelled) || 0) + fake + (Number(stats.returned) || 0);
  if (fake > 0) {
    score += 60;
    reasons.push('আগের Fake অর্ডার আছে');
  }
  if (failed >= 2 && successRate !== null && Number(successRate) < 50) {
    score += 35;
    reasons.push('একাধিক আগের অর্ডার ব্যর্থ; ডেলিভারি সফলতার হার ৫০%-এর নিচে');
  } else if (failed >= 1 && successRate !== null && Number(successRate) < 80) {
    score += 30;
    reasons.push('আগের অর্ডার ব্যর্থ এবং ডেলিভারি সফলতার হার ৮০%-এর নিচে');
  }
  score = Math.min(100, score);
  return {
    score: score,
    level: score >= 60 ? 'high' : score >= 30 ? 'review' : 'low',
    reasons: reasons
  };
}

// ── Phone check before a sale counts ──
// An order the shopper placed on the website may use somebody else's phone number. Until staff say they called and
// the customer agreed (flag pv in "Tracking Client"), it cannot be confirmed or booked with a courier from the admin,
// and no Purchase goes to Meta / TikTok / GA4 (Meta cannot take a Purchase back). Orders typed by staff have no v flag
// and are not asked about. A delivered parcel is its own proof.

/** infoCell = "Tracking Client" JSON text or the parsed object; notes = the order's note cell. */
function orderNeedsCallCheck_(infoCell, notes, status) {
  var info = infoCell;
  if (!info || typeof info !== 'object') {
    try { info = JSON.parse(String(infoCell || '') || '{}') || {}; } catch (err) { info = {}; }
  }
  if (!(Number(info.v) >= 2) || info.pv) return false;
  if (String(status || '').toLowerCase().trim() === 'delivered') return false;
  return String(notes || '').indexOf('META_PURCHASE_SENT') === -1;
}

function callCheckRequiredResponse_(orderId) {
  return { ok: false, error: 'CALL_VERIFY_REQUIRED', orderId: String(orderId || ''),
    message: 'আগে গ্রাহককে কল করে নিশ্চিত হোন যে অর্ডারটি তিনিই দিয়েছেন।' };
}

/** The network part of an address: a whole IPv4, or the first four groups (/64) of an IPv6. '' when unknown. */
function orderNetworkKey_(ip) {
  var v = String(ip || '').trim().toLowerCase();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v)) return v;
  if (v.indexOf(':') === -1 || v.indexOf('.') !== -1) return '';
  var halves = v.split('::');
  var head = halves[0] ? halves[0].split(':') : [];
  if (halves.length > 1) {
    var tail = halves[1] ? halves[1].split(':') : [];
    while (head.length + tail.length < 8) head.push('0');
    head = head.concat(tail);
  }
  if (head.length !== 8) return '';
  return head.slice(0, 4).map(function (g) { return g.replace(/^0+(?=.)/, ''); }).join(':');
}

/**
 * Earlier orders marked Fake (or cancelled because the customer never ordered) that came from the same browser or the
 * same network as this one. A hint for staff only: phone networks and VPNs are shared by many people.
 */
function matchEarlierFakeOrders_(rows, info, orderId) {
  var out = { browser: [], network: [] };
  var net = orderNetworkKey_(info && info.ip);
  rows.forEach(function (r) {
    var id = String(r[8] || '').trim();
    if (!id || id === orderId || isOwnTestPhone_(r[2])) return;
    var status = String(r[9] || '').toLowerCase().trim();
    var fake = status === 'fake' || (status === 'cancelled' && /fraud|অর্ডার করেননি/i.test(String(r[39] || '')));
    if (!fake) return;
    var old = {};
    try { old = JSON.parse(String(r[38] || '') || '{}') || {}; } catch (err) {}
    if ((info.x && info.x === old.x) || (info.gc && info.gc === old.gc)) out.browser.push(id);
    else if (net && net === orderNetworkKey_(old.ip)) out.network.push(id);
  });
  return out;
}

function fakeMatchLine_(sheet, row, orderId) {
  var info = readOnlineOrderTrackingInfo_(sheet, row);
  if (!info.ip && !info.x && !info.gc) return '';
  var first = Math.max(2, row - 400);
  if (row <= first) return '';
  var m = matchEarlierFakeOrders_(readOnlineOrderRows_(sheet, first, row - first, 40), info, orderId);
  var ids = m.browser.length ? m.browser : m.network;
  if (!ids.length) return '';
  return '⚠ আগের Fake অর্ডারের সাথে মিল (' + (m.browser.length ? 'একই ব্রাউজার' : 'একই নেটওয়ার্ক') + '): ' +
    ids.slice(-3).join(', ') + ' — কল করে নিশ্চিত হোন';
}

function flagNewOrderRisk_(sheet, row, phone, orderId) {
  if (typeof admHistoryForPhone_ !== 'function' || !row) return '';
  var lines = [];
  var h = admHistoryForPhone_(admReadHistory_(sheet), normalizePhone_(phone), orderId);
  var assessment = assessOrderHistoryRisk_(h.stats, h.successRate);
  if (assessment.level !== 'low') {
    var s = h.stats;
    lines.push('⚠ ঝুঁকি ' + (assessment.level === 'high' ? 'বেশি' : 'রিভিউ') + ' (' + assessment.score + '/100): ' +
      assessment.reasons.join(' · ') + ' — আগের অর্ডার ' + s.total +
      'টি (ডেলিভারি ' + s.delivered + ', Fake ' + s.fake + ', বাতিল ' + s.cancelled + ', রিটার্ন ' + s.returned + ')' +
      (h.successRate === null ? '' : ' (সফলতা ' + h.successRate + '%)'));
  }
  try { var match = fakeMatchLine_(sheet, row, orderId); if (match) lines.push(match); } catch (matchErr) {}
  if (!lines.length) return '';
  var line = lines.join(' | ');
  var cell = sheet.getRange(row, onlineOrderColumn_(sheet, ADM_COL_ADMIN_NOTE));
  var existing = String(cell.getValue() || '');
  cell.setValue(existing ? line + ' | ' + existing : line);
  return line;
}

function generateOrderId_() {
  var now = new Date();
  var datePart = Utilities.formatDate(now, 'GMT+6', 'yyyyMMdd');
  var rand = Math.floor(Math.random() * 9000) + 1000;
  return 'MA-' + datePart + '-' + rand;
}

/** Order IDs already in the last rows of Online Order (the same day's IDs are always near the bottom). */
function recentOnlineOrderIds_(sheet, maxRows) {
  var ids = {};
  if (!sheet) return ids;
  var last = lastOnlineOrderDataRow_(sheet);
  if (last < 2) return ids;
  var n = Math.min(maxRows || 3000, last - 1);
  var vals = sheet.getRange(last - n + 1, onlineOrderColumn_(sheet, 9), n, 1).getValues();
  for (var i = 0; i < vals.length; i++) {
    var id = String(vals[i][0] || '').trim();
    if (id) ids[id] = true;
  }
  return ids;
}

/**
 * Same format as generateOrderId_ (MA-yyyyMMdd-NNNN), but never one that is already in the sheet.
 * Call while holding the order lock so two orders cannot pick the same free ID.
 */
function generateUniqueOrderId_(sheet, preferredId) {
  var taken = {};
  try { taken = recentOnlineOrderIds_(sheet, 3000); } catch (readErr) {}
  if (preferredId && !taken[preferredId]) return preferredId;
  for (var attempt = 0; attempt < 40; attempt++) {
    var id = generateOrderId_();
    if (!taken[id]) return id;
  }
  // Practically unreachable (9,000 IDs per day); a longer suffix keeps the ID unique anyway.
  return generateOrderId_() + '-' + String(Date.now()).slice(-4);
}

/** Same checkout attempt (EventID) + same phone already saved → its order ID, else ''. */
function orderIdempotencyKey_(eventId, phone) {
  var ev = String(eventId || '').trim();
  if (!/^[A-Za-z0-9_.:-]{6,100}$/.test(ev)) return '';
  return 'evt_' + Utilities.base64EncodeWebSafe(ev + '|' + normalizePhone_(phone)).slice(0, 200);
}

function findSavedOrderForEvent_(eventId, phone) {
  var key = orderIdempotencyKey_(eventId, phone);
  if (!key) return '';
  try { return String(CacheService.getScriptCache().get(key) || ''); } catch (cacheErr) { return ''; }
}

/**
 * The same, from the sheet itself: the cache can be emptied by Google at any time, the row cannot.
 * Call while holding the order lock. A failed read throws, so the order is tried again, never doubled.
 */
function findSavedOrderInSheet_(sheet, eventId, phone) {
  var ev = String(eventId || '').trim();
  if (!orderIdempotencyKey_(ev, phone)) return '';
  var last = lastOnlineOrderDataRow_(sheet);
  if (last < 2) return '';
  var n = Math.min(1500, last - 1), first = last - n + 1;
  var events = sheet.getRange(first, onlineOrderColumn_(sheet, 38), n, 1).getValues();
  for (var i = n - 1; i >= 0; i--) {
    if (String(events[i][0] || '').trim() !== ev) continue;
    var row = first + i;
    if (normalizePhone_(sheet.getRange(row, 3).getValue()) !== normalizePhone_(phone)) continue;
    var id = String(sheet.getRange(row, onlineOrderColumn_(sheet, 9)).getValue() || '').trim();
    if (id) return id;
  }
  return '';
}

function rememberSavedOrderForEvent_(eventId, phone, orderId) {
  var key = orderIdempotencyKey_(eventId, phone);
  if (!key || !orderId) return;
  try { CacheService.getScriptCache().put(key, String(orderId), 21600); } catch (cacheErr) {}
}

/** Marks a website order as being worked on, so the Worker does not send it a second time meanwhile. */
function orderWorkingKey_(e) {
  var key = orderIdempotencyKey_(param_(e, 'EventID'), param_(e, 'Phone'));
  return key ? 'w' + key : '';
}
function setOrderWorking_(e, on) {
  try {
    var key = orderWorkingKey_(e);
    if (!key) return;
    if (on) CacheService.getScriptCache().put(key, '1', 360); // a script run lasts 6 minutes at most
    else CacheService.getScriptCache().remove(key);
  } catch (cacheErr) {}
}

/** saved = in the sheet; working = still running; none = never arrived, or it was refused. */
function orderSavedCheck_(e) {
  var key = orderWorkingKey_(e);
  if (!key) return { ok: false, error: 'INVALID_REQUEST' };
  try {
    var cache = CacheService.getScriptCache();
    var id = String(cache.get(key.slice(1)) || '');
    if (id) return { ok: true, state: 'saved', orderId: id };
    return { ok: true, state: cache.get(key) ? 'working' : 'none' };
  } catch (cacheErr) {
    return { ok: false, error: 'CACHE_UNAVAILABLE' };
  }
}

function computeCatalogPriceMap_() {
  var map = {};
  try {
    var items = fetchProductCatalog_();
    for (var i = 0; i < items.length; i++) {
      if (items[i] && items[i].id) map[items[i].id] = Number(items[i].price) || 0;
    }
  } catch (catalogErr) {}
  return map;
}

function computeVerifiedOrderPricing_(cartItems, charge, couponCodeVal) {
  var priceMap = computeCatalogPriceMap_();
  var catalogOk = Object.keys(priceMap).length > 0;
  var subtotal = 0;
  var unverifiedIds = [];
  var items = cartItems || [];
  var i;
  for (i = 0; i < items.length; i++) {
    var it = items[i] || {};
    var qty = Math.max(1, parseInt(it.qty, 10) || 1);
    if (catalogOk && Object.prototype.hasOwnProperty.call(priceMap, it.id)) {
      subtotal += priceMap[it.id] * qty;
    } else {
      subtotal += (Number(it.price) || 0) * qty;
      if (it.id) unverifiedIds.push(it.id);
    }
  }
  var couponDiscountVal = 0;
  var couponRowIndex = null;
  if (couponCodeVal) {
    try {
      var couponCheck = validateCouponCode_(couponCodeVal, subtotal);
      if (couponCheck.ok) {
        couponDiscountVal = couponCheck.discount;
        couponRowIndex = couponCheck.rowIndex;
      }
    } catch (couponErr) {}
  }
  return {
    catalogOk: catalogOk,
    subtotal: subtotal,
    unverifiedIds: unverifiedIds,
    couponDiscountVal: couponDiscountVal,
    couponRowIndex: couponRowIndex,
    hasItems: items.length > 0
  };
}

function ensureOnlineOrderTestOrderHeader_(sheet) {
  if (!sheet || sheet.getName() !== 'Online Order') throw new Error('NO_SHEET');
  var col = onlineOrderColumn_(sheet, ADM_COL_TEST_ORDER);
  var max = sheet.getMaxColumns();
  if (max < col) sheet.insertColumnsAfter(max, col - max);
  var current = String(sheet.getRange(1, col).getValue() || '').trim();
  if (current && current !== 'Test Order') throw new Error('HEADER_CONFLICT');
  if (!current) sheet.getRange(1, col).setValue('Test Order');
}

function handleOnlineOrderPost_(e) {
  var validated = validateOrderInput_(e);
  // A browser flag alone is never trusted: accept it only for a shop-owned test phone.
  var testOrderRequested = String(param_(e, 'TestOrder') || '') === '1';
  var testOrder = testOrderRequested && typeof isOwnTestPhone_ === 'function' && isOwnTestPhone_(validated.phone);
  if (testOrderRequested && !testOrder) throw new Error('TEST_ORDER_PHONE_REQUIRED');
  // A retry of an order that was already saved (lost response, double tap, Worker re-send)
  // gets the same order ID back instead of an error or a second order.
  var alreadySavedId = findSavedOrderForEvent_(param_(e, 'EventID'), validated.phone);
  if (alreadySavedId) {
    return ContentService.createTextOutput('Success|' + alreadySavedId).setMimeType(ContentService.MimeType.TEXT);
  }
  // Keep the required district-specific Thana/Upazila in the address stored on the
  // Online Order sheet and passed to the courier. Older checkout versions sent
  // Thana separately, but the order row had no dedicated column for it.
  validated.address = appendOrderThanaToAddress_(validated.address, param_(e, 'Thana'));
  assertLiveStockAvailable_(validated.cartItems);
  if (isPhoneBlocked_(validated.phone)) throw new Error('ORDER_BLOCKED');
  rateLimitOrder_(validated.phone, param_(e, 'EventID'));
  checkDuplicateOrder_(validated.phone, validated.total, validated.design, String(param_(e, 'DuplicateBlock') || 'true') !== 'false', param_(e, 'DuplicateWindowMinutes'), param_(e, 'EventID'));

  var SHEET_NAME = 'Online Order';
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME) || ss.getActiveSheet();

  var now = new Date();
  var timestamp = Utilities.formatDate(now, 'GMT+6', 'dd-MM-yyyy HH:mm:ss');
  // The Worker may already have shown the customer an ID (when this script answered slowly); use the same one,
  // so the customer's number matches the sheet. The unique-ID step inside the order lock still replaces it if it is taken.
  var preferredOrderId = String(param_(e, 'PreferredOrderId') || '').trim();
  var orderId = /^MA-\d{8}-\d{4}$/.test(preferredOrderId) ? preferredOrderId : generateOrderId_();
  var eventID = param_(e, 'EventID') || ('order_' + orderId);

  var charge = 0;
  if (!(typeof opsAllVirtual_ === 'function' && opsAllVirtual_(validated.cartItems))) {
    charge = opsDeliveryCharge_(validated.district, validated.qty);
  }

  // ── নিরাপত্তা: সার্ভার নিজে দাম হিসাব করে — ক্লায়েন্টের পাঠানো Total সরাসরি বিশ্বাস করা হয় না ──
  var couponCodeVal = String(param_(e, 'CouponCode') || '').trim().toUpperCase();
  if (validated.cartItems.reduce(function(sum,it){return sum+it.qty;},0) !== validated.qty) throw new Error('INVALID_QTY');
  var pricing = opsVerifiedPricing_(validated.cartItems, charge, couponCodeVal);
  if (Math.abs(pricing.subtotal + charge - pricing.couponDiscountVal - validated.total) > 2) throw new Error('PRICE_CHANGED');
  var couponDiscountVal = pricing.couponDiscountVal;

  var verifiedTotal = validated.total;
  var priceAdjustNote = '';
  if (pricing.catalogOk && pricing.hasItems) {
    var expectedTotal = Math.max(0, pricing.subtotal + charge - couponDiscountVal);
    if (Math.abs(expectedTotal - validated.total) > 2) {
      priceAdjustNote = '⚠️ Total যাচাই করে বদলানো হয়েছে (গ্রাহক ৳' + validated.total + ' → যাচাইকৃত ৳' + expectedTotal + ')';
    }
    verifiedTotal = expectedTotal;
    if (pricing.unverifiedIds.length) {
      priceAdjustNote = (priceAdjustNote ? priceAdjustNote + ' | ' : '') + '⚠️ দাম যাচাই করা যায়নি: ' + pricing.unverifiedIds.join(', ');
    }
  }

  var totalStr = String(verifiedTotal);
  var payment = param_(e, 'PaymentMethod') || 'Cash On Delivery';
  var txn = (param_(e, 'TransactionID') || param_(e, 'SenderNumber') || '').trim();
  var notes = sanitizeCellText_(param_(e, 'SpecialNotes') || '', 1000);
  if (priceAdjustNote) notes = notes ? (notes + ' | ' + priceAdjustNote) : priceAdjustNote;
  (pricing.sizeNotes || []).forEach(function (n) { notes = notes ? (notes + ' | ' + n) : n; });
  // অ্যাডভান্স: প্ল্যান ও % Worker-এর মালিক-সেটিং থেকে আসে; টাকা সার্ভারের যাচাই করা মোট থেকে হিসাব।
  var payPlan = orderAdvancePlan_(param_(e, 'PaymentPlanChecked'), param_(e, 'PaymentPlan'), payment,
    param_(e, 'AdvancePercentSetting'), verifiedTotal, charge);
  if (payPlan.plan !== 'cod') {
    var planNote = '💳 ' + payPlan.label + ': এখন ৳' + payPlan.advance + ' (' + payment + (txn ? ', TrxID ' + sanitizeCellText_(txn, 60) : '') +
      ') · ডেলিভারিতে বাকি ৳' + payPlan.due + ' — পেমেন্ট মিলিয়ে নিন';
    notes = notes ? (notes + ' | ' + planNote) : planNote;
  }
  var district = param_(e, 'District') || validated.district || '';
  var sourceVal = sanitizeCellText_(param_(e, 'Source') || param_(e, 'UtmSource') || '', 120);

  ensureOnlineOrderHeaders_(sheet);
  ensureOnlineOrderImageHeaders_(sheet);
  ensureOnlineOrderMetaFieldHeaders_(sheet);
  ensureCouponMetaHeaders_(sheet);
  ensureOnlineOrderStockStageHeader_(sheet);
  ensureOnlineOrderSourceHeader_(sheet);
  ensureOnlineOrderTrackingEventIdHeader_(sheet);
  if (testOrder) ensureOnlineOrderTestOrderHeader_(sheet);

  var trackingId = String(eventID || '').trim();
  if (!/^[A-Za-z0-9_.:-]{1,100}$/.test(trackingId)) trackingId = 'order_' + orderId;
  var metaEmailVal = (param_(e, 'Email') || '').trim().toLowerCase();
  var metaFbcVal = (param_(e, 'FBC') || '').trim();
  var metaFbpVal = (param_(e, 'FBP') || '').trim();

  // Hold tracked units before another order can pass the same availability check.
  // Persist the cart and RESERVED stage together so later cancel/delivery can release it.
  var orderLock = LockService.getScriptLock();
  // Many orders at once wait here for their turn; an order that still gets none is queued by the Worker.
  orderLock.waitLock(60000);
  var newRow = 0;
  var reservedVariantCount = 0;
  try {
    SpreadsheetApp.flush(); // read the sheet as the previous order left it
    // The same order may have been sent twice and the other copy finished while this one waited.
    var savedMeanwhile = findSavedOrderForEvent_(param_(e, 'EventID'), validated.phone) ||
      findSavedOrderInSheet_(sheet, param_(e, 'EventID'), validated.phone);
    if (savedMeanwhile) {
      rememberSavedOrderForEvent_(param_(e, 'EventID'), validated.phone, savedMeanwhile);
      return ContentService.createTextOutput('Success|' + savedMeanwhile).setMimeType(ContentService.MimeType.TEXT);
    }
    var uniqueOrderId = generateUniqueOrderId_(sheet, orderId);
    if (uniqueOrderId !== orderId) {
      if (trackingId === 'order_' + orderId) trackingId = 'order_' + uniqueOrderId;
      orderId = uniqueOrderId;
    }
    var untrackedStock = [];
    try { untrackedStock = untrackedStockVariantLabels_(validated.cartItems, ensureStockVariantsSheet_().getDataRange().getValues()); } catch (untrackedErr) {}
    if (untrackedStock.length) {
      var stockNote = 'STOCK_SETUP_MISSING: ' + untrackedStock.join('; ') + ' — এই সাইজ স্টক প্যানেলে সেট করা নেই, স্টক নিজে মিলিয়ে নিন';
      notes = notes ? (notes + ' | ' + stockNote) : stockNote;
    }
    reservedVariantCount = testOrder ? 0 : reserveStockForOrderItems_(validated.cartItems, orderId, 'order-intake', { allowUntracked: true });
    newRow = appendOnlineOrderRowLocked_(sheet, [
      timestamp,
      validated.name,
      validated.phone,
      validated.qty,
      charge,
      validated.address,
      validated.design,
      totalStr,
      orderId,
      'Pending',
      '',
      '',
      '',
      district,
      payment,
      txn,
      notes
    ], formatOnlineOrderSizes_(validated.cartItems, validated.design));

    sheet.getRange(newRow, onlineOrderColumn_(sheet, 30), 1, 3).setValues([[metaEmailVal, metaFbcVal, metaFbpVal]]);
    sheet.getRange(newRow, onlineOrderColumn_(sheet, 33), 1, 6).setValues([[
      JSON.stringify(validated.cartItems || []),
      couponCodeVal,
      couponDiscountVal,
      reservedVariantCount > 0 ? 'RESERVED' : 'NEW',
      sourceVal,
      trackingId
    ]]);
    if (payPlan.advance > 0) sheet.getRange(newRow, onlineOrderColumn_(sheet, ADM_COL_ADVANCE)).setValue(payPlan.advance);
    if (testOrder) sheet.getRange(newRow, onlineOrderColumn_(sheet, ADM_COL_TEST_ORDER)).setValue('TEST');
    // Really write the row before the next order may look for a free one; otherwise both could take the same row.
    SpreadsheetApp.flush();
    rememberSavedOrderForEvent_(param_(e, 'EventID'), validated.phone, orderId);
  } catch (orderCreateErr) {
    if (newRow) {
      try { sheet.getRange(newRow, 1, 1, sheet.getLastColumn()).clearContent(); } catch (clearErr) {}
    }
    if (reservedVariantCount > 0) {
      try { releaseStockForOrderItems_(validated.cartItems, orderId, 'order-intake-rollback'); } catch (rollbackErr) {}
    }
    throw orderCreateErr;
  } finally {
    orderLock.releaseLock();
  }

  // Server-side tracking: keep the shopper's IP + browser for the Purchase event that is
  // sent later, when the order is Confirmed. Never blocks the order.
  if (!testOrder) {
    try {
      saveOnlineOrderTrackingClient_(sheet, newRow, param_(e, 'ClientIP'), param_(e, 'ClientUserAgent'),
        { clientId: param_(e, 'GaClientId'), sessionId: param_(e, 'GaSessionId') }, param_(e, 'ExternalID'));
    } catch (trackClientErr) {}
  }

  // নতুন অর্ডারের ঝুঁকি-যাচাই: আগের Fake/বাতিল/রিটার্ন থাকলে Admin Note-এ সতর্কতা।
  var riskLine = '';
  if (!testOrder) {
    try { riskLine = flagNewOrderRisk_(sheet, newRow, validated.phone, orderId); } catch (riskErr) {}
    // Who pays the delivery charge first (CustomerRules.gs). Before the alert and before any courier step.
    if (typeof customerRuleOnNewOrder_ === 'function') {
      var ruleLine = '';
      // The order is already saved: a failure here must not stop the alert or make the customer order again.
      try { ruleLine = customerRuleOnNewOrder_(sheet, newRow, { orderId: orderId, phone: validated.phone, district: district, total: verifiedTotal, advance: payPlan.advance, txn: txn }); }
      catch (ruleErr) { ruleLine = '⚠️ পেমেন্টের নিয়ম লেখা যায়নি — কুরিয়ারে পাঠানোর আগে যাচাই করুন'; console.error('CUSTOMER_RULE_WRITE_FAILED ' + String(ruleErr && ruleErr.message || ruleErr)); }
      if (ruleLine) riskLine = riskLine ? ruleLine + '\n' + riskLine : ruleLine;
    }
  }

  try {
    if (typeof sendNewOrderAlertOnce_ === 'function') {
      sendNewOrderAlertOnce_(
        orderId,
        'নতুন online order এসেছে\n' +
        'Order ID: ' + orderId + '\n' +
        'Customer: ' + validated.name + '\n' +
        'Phone: ' + validated.phone + '\n' +
        'ঠিকানা: ' + String(validated.address || '').slice(0, 300) + (district ? ' (' + district + ')' : '') + '\n' +
        'পণ্য: ' + String(orderAlertProductText_(validated)).slice(0, 900) + '\n' +
        'Total: ৳' + totalStr + '\n' +
        'Status: Pending' +
        (untrackedStock.length ? '\n⚠️ স্টক সেটআপে নেই: ' + untrackedStock.join('; ') + ' — স্টক নিজে মিলিয়ে নিন' : '') +
        (riskLine ? '\n' + riskLine : ''),
        orderAlertItems_(e, validated.cartItems)
      );
    }
  } catch (alertErr) {}

  if (!testOrder && pricing.couponRowIndex != null) {
    try { incrementCouponUsage_(pricing.couponRowIndex); } catch (incErr) {}
  }
  formatOnlineOrderProductCell_(sheet, newRow, validated.design);
  setupOrderStatusDropdown_(sheet);
  var imageUrls = collectOrderImageUrls_(e);
  setOrderProductImages_(sheet, newRow, imageUrls);

  if (testOrder) {
    appendAutoCourierNote_(sheet, newRow, 'TEST_ORDER: courier dispatch disabled');
  } else maybeAutoCourierAfterWebOrder_(sheet, newRow, {
    courierProtection: String(param_(e, 'CourierProtection') || 'true') !== 'false',
    courierSuccessRatio: Math.max(0, Math.min(100, parseInt(param_(e, 'CourierSuccessRatio'), 10) || 50)),
    orderId: orderId,
    name: validated.name,
    phone: validated.phone,
    address: validated.address,
    design: validated.design,
    slotItems: validated.slotItems || [],
    qty: validated.qty,
    total: parseFloat(totalStr) || 0,
    payment: payment
  });

  // Purchase event should fire only after manual confirmation (Status=Confirmed),
  // so fake/test submissions do not pollute ads optimization.
  appendAutoCourierNote_(sheet, newRow, 'META_PURCHASE_WAIT: set Status=Confirmed');

  if (!testOrder) { try { markCartConverted_(validated.phone); } catch (mccErr) {} }
  if (!testOrder) { try { smsOrderReceived_({ orderId: orderId, name: validated.name, phone: validated.phone, total: totalStr }); } catch (smsErr) {} }

  return ContentService.createTextOutput('Success|' + orderId).setMimeType(ContentService.MimeType.TEXT);
}

// ── Steadfast Courier (Sheet menu + webhook) ──

function onOpen() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (ss) PropertiesService.getScriptProperties().setProperty('ONLINE_ORDER_SHEET_ID', ss.getId());
  } catch (idErr) {}
  try {
    SpreadsheetApp.getUi()
      .createMenu('Muslim Abaya')
      .addItem('Reality software dashboard', 'openRealitySoftwareDashboard')
      .addItem('Product picker sidebar (column G)', 'openProductPickerSidebar')
      .addItem('WhatsApp order mini form', 'openWhatsappOrderMiniFormSidebar')
      .addItem('WhatsApp — অর্ডার আপডেট পাঠান (সিলেক্টেড রো)', 'openWhatsAppNotifyDialogActiveRow')
      .addItem('ProductList sync (clear G validation)', 'syncProductListDropdown_')
      .addItem('পণ্যের সাইজ H-তে আপডেট করুন', 'syncOnlineOrderSizesNow')
      .addItem('Status dropdown (Pending/Confirmed…)', 'setupOrderStatusDropdownFromMenu')
      .addItem('Reviews — Status ড্রপডাউন সেটআপ (Pending/Approved/Rejected)', 'setupReviewStatusDropdownFromMenu')
      .addItem('Messenger — Get Started বাটন + Greeting সেটআপ (৩ পেজ)', 'setupMessengerProfileForAllPagesFromMenu')
      .addSeparator()
      .addItem('Steadfast — selected row পাঠান', 'steadfastSendActiveRow')
      .addItem('Steadfast — balance দেখুন', 'steadfastShowBalance')
      .addItem('Steadfast — status sync now', 'steadfastSyncCourierStatusesNow')
      .addItem('Steadfast — auto status sync ON (15m)', 'setupSteadfastStatusSyncTrigger')
      .addItem('Steadfast — auto status sync OFF', 'disableSteadfastStatusSyncTrigger')
      .addItem('Meta Conversions API — নতুন টোকেন বসান', 'setMetaCapiTokenFromMenu')
      .addItem('Safety Backup — run now', 'runSafetyBackupNowFromMenu')
      .addItem('Safety Backup — daily ON', 'setupDailySafetyBackupTrigger')
      .addItem('Safety Backup — daily OFF', 'disableDailySafetyBackupTrigger')
      .addSeparator()
      .addItem('OrderSync — mirror spreadsheet ID সেট করুন', 'setOrderSyncMirrorIdFromMenu')
      .addItem('OrderSync — sync now', 'runOrderSyncNowFromMenu')
      .addItem('OrderSync — live test চালান', 'runOrderSyncLiveTestFromMenu')
      .addItem('OrderSync — auto sync ON (15m)', 'setupOrderSyncTrigger')
      .addItem('OrderSync — new-order automation setup', 'setupOrderSyncNewOrderAutomation')
      .addItem('OrderSync — auto sync OFF', 'disableOrderSyncTrigger')
      .addItem('Operations — daily backup + OrderSync ON', 'setupOperationsTriggersFromMenu')
      .addItem('Automation — 7-day summary এখনই তৈরি করুন', 'generateSevenDayAutomationSummary')
      .addItem('Automation — 7-day summary Email + Telegram-এ পাঠান', 'sendSevenDayAutomationSummaryNow')
      .addItem('Automation — ERROR logs scan + alert', 'scanAndAlertAutomationErrors')
      .addItem('Low Stock — এখনই চেক করুন (ইমেইল)', 'checkLowStockNowFromMenu_')
      .addItem('Coupons শিট খুলুন', 'openCouponsSheetFromMenu_')
      .addItem('Steadfast API URL fix করুন', 'setSteadfastBaseUrlToApi_')
      .addItem('অর্ডার ও ছবি হেডার ঠিক করুন', 'setupOnlineOrderExtraHeaders')
      .addItem('অর্ডার শিটের প্রদর্শন পরিষ্কার করুন', 'setupOnlineOrderDisplayNow')
      .addItem('Selected row — ছবি thumbnail ঠিক করুন', 'repairOnlineOrderImagesActiveRow')
      .addItem('Auto courier — Confirmed হলে পাঠান', 'setupAutoCourierConfirmedMode')
      .addItem('Auto courier — Order হলেই instant', 'setupAutoCourierInstantMode')
      .addItem('Auto courier — status দেখুন', 'showAutoCourierStatus')
      .addItem('Steadfast — selected row retry auto', 'steadfastRetryAutoActiveRow')
      .addSeparator()
      .addItem('Admin password reset', 'resetAdminPasswordFromMenu')
      .addItem('Admin account তৈরি (প্রথমবার)', 'createFirstAdminFromMenu')
      .addToUi();
  } catch (menuErr) {}

  try {
    var orderSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
    if (orderSheet) {
      ensureOnlineOrderHeaders_(orderSheet);
      ensureOnlineOrderImageHeaders_(orderSheet);
      setupOrderStatusDropdown_(orderSheet);
      formatOnlineOrderDisplay_(orderSheet);
    }
  } catch (sheetErr) {}

  try { selfHealSteadfastBaseUrl_(); } catch (baseErr) {}
  try { selfHealAutoCourierSetup_(); } catch (trgErr) {}
  try { selfHealSteadfastStatusSyncTrigger_(); } catch (syncErr) {}
  try { selfHealDailySafetyBackupTrigger_(); } catch (backupErr) {}
  try { selfHealOrderSyncTriggers_(); } catch (orderSyncErr) {}
}

function ensureOnlineOrderMetaFieldHeaders_(sheet) {
  try {
    var existing = sheet.getRange(1, onlineOrderColumn_(sheet, 30), 1, 3).getValues()[0];
    if (!existing[0] && !existing[1] && !existing[2]) {
      sheet.getRange(1, onlineOrderColumn_(sheet, 30), 1, 3).setValues([['Email', 'FBC', 'FBP']]);
    }
    var cartHeader = sheet.getRange(1, onlineOrderColumn_(sheet, 33));
    if (!cartHeader.getValue()) cartHeader.setValue('CartJSON');
    var stockHeader = sheet.getRange(1, onlineOrderColumn_(sheet, 36));
    if (!stockHeader.getValue()) stockHeader.setValue('StockStage');
  } catch (err) {}
}

function getOnlineOrderExtraHeaders_() {
  return [
    'অর্ডার আইডি',
    'স্ট্যাটাস',
    'ট্র্যাকিং',
    'কনসাইনমেন্ট ID',
    'কুরিয়ার স্ট্যাটাস',
    'জেলা',
    'পেমেন্ট',
    'Txn / Sender',
    'নোট'
  ];
}

var ONLINE_ORDER_IMAGE_COL = 18;
var ONLINE_ORDER_IMAGE_COUNT = 12;

function getOnlineOrderImageHeaders_() {
  return [
    'ছবি ১', 'ছবি ২', 'ছবি ৩', 'ছবি ৪', 'ছবি ৫', 'ছবি ৬',
    'ছবি ৭', 'ছবি ৮', 'ছবি ৯', 'ছবি ১০', 'ছবি ১১', 'ছবি ১২'
  ];
}

/** Image_1…Image_12 in bag order. A line without a photo keeps its (empty) place, so photo N is always product N. */
function collectOrderImageUrls_(e) {
  var urls = [];
  var i;
  for (i = 1; i <= ONLINE_ORDER_IMAGE_COUNT; i++) urls.push(String(param_(e, 'Image_' + i) || '').trim());
  while (urls.length && !urls[urls.length - 1]) urls.pop();
  return urls;
}

/** Products of a new order for the alert: each with its type (full set / only abaya), size, quantity and price. */
function orderAlertProductText_(v) {
  var lines = String(v.design || '').split(/\n/).map(function (l) { return l.replace(/^\s*\d+\.\s*/, '').trim(); }).filter(Boolean);
  var full = admItemLines_(lines, v.cartItems);
  if (full !== lines) return full.map(function (l, i) { return (i + 1) + '. ' + l; }).join('\n');
  var sizes = formatOnlineOrderSizes_(v.cartItems, v.design);
  return sizes ? v.design + '\nসাইজ: ' + sizes : v.design;
}

/** Copies of the ordered lines with the photo of each bag line added, for the order alert (not stored in the sheet). */
function orderAlertItems_(e, cartItems) {
  var items = cartItems || [];
  try {
    var urls = collectOrderImageUrls_(e);
    var raw = JSON.parse(param_(e, 'CartJSON') || '[]');
    var places = [];
    raw.forEach(function (it, index) { if (String((it && it.id) || '').trim()) places.push(index); });
    if (places.length !== items.length) return items;
    return items.map(function (it, index) {
      var copy = {};
      Object.keys(it).forEach(function (k) { copy[k] = it[k]; });
      copy.image = urls[places[index]] || '';
      return copy;
    });
  } catch (err) { return items; }
}

function normalizeOrderImageUrl_(url) {
  var u = String(url || '').trim();
  if (!u) return '';
  if (u.indexOf('github.com') !== -1 && u.indexOf('/blob/') !== -1) {
    u = u.replace(/^https:\/\/github\.com\//i, 'https://raw.githubusercontent.com/');
    u = u.replace('/blob/', '/');
    u = u.replace(/\?raw=1$/i, '').replace(/\?raw=true$/i, '');
  }
  return u;
}

function fetchOrderImageBlob_(url) {
  var normalized = normalizeOrderImageUrl_(url);
  var candidates = [];
  if (normalized) candidates.push(normalized);
  if (url && url !== normalized) candidates.push(String(url).trim());
  var j;
  for (j = 0; j < candidates.length; j++) {
    var tryUrl = candidates[j];
    if (!tryUrl || tryUrl.indexOf('http') !== 0) continue;
    try {
      var resp = UrlFetchApp.fetch(tryUrl, {
        muteHttpExceptions: true,
        followRedirects: true,
        validateHttpsCertificates: true,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MuslimAbayaOrders/1.0)' }
      });
      if (resp.getResponseCode() !== 200) continue;
      var blob = resp.getBlob();
      if (!blob || !blob.getBytes().length) continue;
      var ct = String(blob.getContentType() || '').toLowerCase();
      if (ct.indexOf('text/html') !== -1) continue;
      return blob;
    } catch (fetchErr) {}
  }
  return null;
}

function setOrderImageCellPreview_(cell, url) {
  var normalized = normalizeOrderImageUrl_(url);
  if (!normalized || normalized.indexOf('http') !== 0) return false;
  var safe = normalized.replace(/"/g, '""');
  cell.setFormula('=IMAGE("' + safe + '", 1)');
  return true;
}

// Product photo placed INSIDE the cell (moves and sorts with its row). Returns false if not possible.
function setOrderImageInCell_(cell, url) {
  var normalized = normalizeOrderImageUrl_(url);
  if (!normalized || normalized.indexOf('http') !== 0) return false;
  if (typeof SpreadsheetApp.newCellImage !== 'function') return false;
  var image = SpreadsheetApp.newCellImage()
    .setSourceUrl(normalized)
    .setAltTextTitle('Product photo')
    .build();
  cell.setValue(image);
  return true;
}

function setOrderProductImages_(sheet, row, urls) {
  if (!sheet || !row || row < 2 || !urls || !urls.length) return;
  var hasAny = false;
  for (var i = 0; i < urls.length && i < ONLINE_ORDER_IMAGE_COUNT; i++) {
    var url = String(urls[i] || '').trim();
    if (!url || url.indexOf('http') !== 0) continue;
    var col = onlineOrderColumn_(sheet, ONLINE_ORDER_IMAGE_COL) + i;
    var cell = sheet.getRange(row, col);
    try {
      cell.clearContent();
      try { cell.setHorizontalAlignment('center').setVerticalAlignment('middle'); } catch (alignErr) {}
      // In-cell image first; =IMAGE() formula (also in the cell) if that fails.
      var placed = false;
      try { placed = setOrderImageInCell_(cell, url); } catch (inCellErr) { placed = false; }
      if (placed) {
        hasAny = true;
        continue;
      }
      if (setOrderImageCellPreview_(cell, url)) {
        hasAny = true;
        continue;
      }
      cell.setValue('Photo');
      cell.setNote(url);
    } catch (imgErr) {
      try {
        if (!setOrderImageCellPreview_(cell, url)) {
          cell.setValue('Photo');
          cell.setNote(url);
        } else {
          hasAny = true;
        }
      } catch (cellErr) {}
    }
  }
  if (hasAny) {
    try {
      sheet.setRowHeight(row, 88);
      for (var c = 0; c < ONLINE_ORDER_IMAGE_COUNT; c++) {
        sheet.setColumnWidth(onlineOrderColumn_(sheet, ONLINE_ORDER_IMAGE_COL) + c, 96);
      }
    } catch (heightErr) {}
  }
}

/** Selected row-এর R–W লিংক/নোট থেকে ছবি thumbnail বানায় */
function repairOnlineOrderImagesActiveRow() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order') ||
    SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  var row = sheet.getActiveRange().getRow();
  if (row < 2) {
    SpreadsheetApp.getUi().alert('অর্ডার row সিলেক্ট করুন (row 2 বা নিচে)।');
    return;
  }
  var urls = [];
  var i;
  for (i = 0; i < ONLINE_ORDER_IMAGE_COUNT; i++) {
    var cell = sheet.getRange(row, onlineOrderColumn_(sheet, ONLINE_ORDER_IMAGE_COL) + i);
    var note = String(cell.getNote() || '').trim();
    var val = String(cell.getDisplayValue() || cell.getValue() || '').trim();
    if (note.indexOf('http') === 0) urls.push(note);
    else if (val.indexOf('http') === 0) urls.push(val);
    else if (val && val !== 'Photo') urls.push(val);
  }
  if (!urls.length) {
    SpreadsheetApp.getUi().alert('এই অর্ডারের ছবির কলামে কোনো ছবি URL পাওয়া যায়নি।');
    return;
  }
  setOrderProductImages_(sheet, row, urls);
  SpreadsheetApp.getUi().alert('Row ' + row + ': ছবি thumbnail আপডেট হয়েছে।');
}

/** কলাম I–Q (৯–১৭) হেডার — অর্ডার লেখার আগে অটো চালায় */
function ensureOnlineOrderHeaders_(sheet) {
  if (!sheet) return;
  var headers = getOnlineOrderExtraHeaders_();
  var current = sheet.getRange(1, onlineOrderColumn_(sheet, 9), 1, headers.length).getValues()[0];
  var needsUpdate = false;
  for (var i = 0; i < headers.length; i++) {
    if (String(current[i] || '').trim() !== headers[i]) {
      needsUpdate = true;
      break;
    }
  }
  if (!needsUpdate) return;
  var headerRange = sheet.getRange(1, onlineOrderColumn_(sheet, 9), 1, headers.length);
  headerRange.setValues([headers]);
  try {
    headerRange
      .setBackground('#f9a825')
      .setFontColor('#111111')
      .setFontWeight('bold')
      .setHorizontalAlignment('center')
      .setWrap(true);
  } catch (fmtErr) {}
}

function ensureOnlineOrderImageHeaders_(sheet) {
  if (!sheet) return;
  var headers = getOnlineOrderImageHeaders_();
  var startCol = onlineOrderColumn_(sheet, ONLINE_ORDER_IMAGE_COL);
  var current = sheet.getRange(1, startCol, 1, headers.length).getValues()[0];
  var needsUpdate = false;
  for (var i = 0; i < headers.length; i++) {
    if (String(current[i] || '').trim() !== headers[i]) {
      needsUpdate = true;
      break;
    }
  }
  if (!needsUpdate) return;
  var headerRange = sheet.getRange(1, startCol, 1, headers.length);
  headerRange.setValues([headers]);
  try {
    headerRange
      .setBackground('#e3f2fd')
      .setFontColor('#111111')
      .setFontWeight('bold')
      .setHorizontalAlignment('center')
      .setWrap(true);
    for (var c = 0; c < headers.length; c++) {
      sheet.setColumnWidth(startCol + c, 96);
    }
  } catch (imgHdrErr) {}
}

function setupOnlineOrderExtraHeaders() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order') ||
    SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  ensureOnlineOrderHeaders_(sheet);
  ensureOnlineOrderImageHeaders_(sheet);
  ensureOnlineOrderMetaFieldHeaders_(sheet);
  setupOrderStatusDropdown_(sheet);
  setupOnlineOrderDisplayNow();
  try { SpreadsheetApp.getUi().alert('অর্ডার ও ছবির হেডার সেট হয়েছে। নোট নিজের কলামে থাকবে; অভ্যন্তরীণ ট্র্যাকিং কলাম লুকানো হয়েছে।\n\nStatus dropdown applied.'); } catch (uiErr) { console.log("ORDER_HEADERS_READY"); }
}

function getSteadfastKeys_() {
  var props = PropertiesService.getScriptProperties();
  return {
    apiKey: props.getProperty('STEADFAST_API_KEY') || '',
    secretKey: props.getProperty('STEADFAST_SECRET_KEY') || '',
    baseUrl: props.getProperty('STEADFAST_BASE_URL') || ''
  };
}

function getSteadfastBaseUrls_(preferred) {
  var urls = [];
  // packzy.com = Steadfast API mirror; resolves from Google Apps Script (steadfast.com.bd often DNS-fails)
  var packzyBase = 'https://portal.packzy.com/api/v1';
  var apiBase = 'https://api.steadfast.com.bd/api/v1';
  var portalBase = 'https://portal.steadfast.com.bd/api/v1';
  function pushUnique(u) {
    var x = String(u || '').replace(/\/+$/, '');
    if (!x) return;
    if (urls.indexOf(x) === -1) urls.push(x);
  }
  pushUnique(packzyBase);
  pushUnique(preferred);
  pushUnique(apiBase);
  pushUnique(portalBase);
  return urls;
}

/** Prefer portal.packzy.com — steadfast.com.bd subdomains often fail DNS from Google servers */
function selfHealSteadfastBaseUrl_() {
  var props = PropertiesService.getScriptProperties();
  var cur = String(props.getProperty('STEADFAST_BASE_URL') || '').replace(/\/+$/, '');
  var packzy = 'https://portal.packzy.com/api/v1';
  if (!cur || cur.indexOf('steadfast.com.bd') !== -1) {
    props.setProperty('STEADFAST_BASE_URL', packzy);
    return true;
  }
  return false;
}

function getSteadfastWebhookToken_() {
  return PropertiesService.getScriptProperties().getProperty('STEADFAST_WEBHOOK_TOKEN') || '';
}

function steadfastApiRequest_(method, path, payload) {
  var keys = getSteadfastKeys_();
  if (!keys.apiKey || !keys.secretKey) {
    throw new Error('STEADFAST_KEYS_MISSING');
  }
  var options = {
    method: method,
    muteHttpExceptions: true,
    headers: {
      'Api-Key': keys.apiKey,
      'Secret-Key': keys.secretKey,
      'Content-Type': 'application/json'
    }
  };
  if (payload) options.payload = JSON.stringify(payload);

  selfHealSteadfastBaseUrl_();
  keys = getSteadfastKeys_();
  var baseUrls = getSteadfastBaseUrls_(keys.baseUrl);
  var lastErr = null;
  var tried = [];
  var i;
  for (i = 0; i < baseUrls.length; i++) {
    var fullUrl = baseUrls[i] + path;
    tried.push(fullUrl);
    try {
      var res = UrlFetchApp.fetch(fullUrl, options);
      var text = res.getContentText();
      try {
        return JSON.parse(text);
      } catch (err) {
        return { status: res.getResponseCode(), raw: text, baseUrl: baseUrls[i] };
      }
    } catch (fetchErr) {
      lastErr = fetchErr;
    }
  }
  var msg = lastErr && lastErr.message ? lastErr.message : 'STEADFAST_FETCH_FAILED';
  throw new Error(msg + ' (tried: ' + tried.join(', ') + ')');
}

function setSteadfastBaseUrlToApi_() {
  PropertiesService.getScriptProperties().setProperty('STEADFAST_BASE_URL', 'https://portal.packzy.com/api/v1');
  SpreadsheetApp.getUi().alert('STEADFAST_BASE_URL সেট: https://portal.packzy.com/api/v1\n\n(Steadfast-এর official API mirror — Google Script DNS-এ কাজ করে)');
}

function steadfastPlaceOrder_(orderData) {
  return steadfastApiRequest_('post', '/create_order', orderData);
}

function normalizeSteadfastDeliveryStatus_(status) {
  var s = String(status || '').toLowerCase().trim();
  if (!s) return '';
  return s;
}

/** A partial delivery whose collected money is not entered yet: its old full total is not a sale. */
function partialAmountUnknown_(r) {
  return /partial/i.test(String(r[12] || '')) && String(r[9] || '').trim().toLowerCase() === 'shipped';
}

function sheetOrderStatusFromCourier_(courierStatus, currentStatus) {
  var s = normalizeSteadfastDeliveryStatus_(courierStatus);
  var cur = String(currentStatus || '').trim();
  if (!s) return cur || 'Pending';
  if (s === 'delivered') return 'Delivered';
  // Some items were kept, some come back: not a full sale. It stays Shipped until staff enter what was kept
  // (PartialDelivery.gs).
  // "hold" is a pause (customer unreachable, asked for another day), not a cancellation: the parcel is still with the courier.
  if (s === 'cancelled' || s === 'returned') return /^fake$/i.test(cur) ? cur : 'Cancelled';
  // An order staff closed (Fake / Cancelled / Returned) stays closed: a passing courier word such as "unknown" or
  // "pending" for a parcel booked earlier must not bring it back as a sale.
  return /^(delivered|cancelled|canceled|returned|fake)$/i.test(cur) ? cur : 'Shipped';
}

function extractSteadfastDeliveryStatus_(res) {
  if (!res || typeof res !== 'object') return '';
  var candidates = [
    res.delivery_status,
    res.consignment && res.consignment.status,
    res.data && res.data.delivery_status,
    res.data && res.data.consignment && res.data.consignment.status,
    res.status
  ];
  var envelope = {
    success: true, ok: true, error: true, failed: true, failure: true,
    not_found: true, 'not found': true, 'no data': true, unauthorized: true,
    forbidden: true, invalid: true, pending_request: true
  };
  for (var i = 0; i < candidates.length; i++) {
    if (typeof candidates[i] !== 'string') continue;
    var status = candidates[i].trim();
    if (!status || /^\d+$/.test(status) || envelope[status.toLowerCase()]) continue;
    return status;
  }
  return '';
}

function steadfastGetStatusByTrackingCode_(trackingCode) {
  var code = String(trackingCode || '').trim();
  if (!code) return null;
  return steadfastApiRequest_('get', '/status_by_trackingcode/' + encodeURIComponent(code), null);
}

function steadfastGetStatusByConsignmentId_(consignmentId) {
  var cid = String(consignmentId || '').trim();
  if (!cid) return null;
  return steadfastApiRequest_('get', '/status_by_cid/' + encodeURIComponent(cid), null);
}

function steadfastGetStatusByInvoice_(invoice) {
  var inv = String(invoice || '').trim();
  if (!inv) return null;
  return steadfastApiRequest_('get', '/status_by_invoice/' + encodeURIComponent(inv), null);
}


/**
 * Try every known Steadfast identifier in order. A failed lookup or an API
 * envelope (success/error/not-found) is not a delivery status; continue to
 * the next identifier and never persist the envelope as courier status.
 */
function steadfastGetStatusForOrder_(row) {
  row = row || [];
  var lookups = [
    { value: String(row[10] || '').trim(), fetch: steadfastGetStatusByTrackingCode_ },
    { value: String(row[11] || '').trim(), fetch: steadfastGetStatusByConsignmentId_ },
    { value: String(row[8] || '').trim(), fetch: steadfastGetStatusByInvoice_ }
  ];
  var lastError = '';
  for (var i = 0; i < lookups.length; i++) {
    if (!lookups[i].value) continue;
    try {
      var response = lookups[i].fetch(lookups[i].value);
      var status = extractSteadfastDeliveryStatus_(response);
      if (status) return { response: response, status: status, lookup: i };
    } catch (err) {
      lastError = String(err && err.message ? err.message : err);
    }
  }
  return { response: null, status: '', error: lastError };
}

/**
 * Applies a courier-reported status to the sheet AND keeps the stock ledger
 * (StockStage: NEW/RESERVED/SOLD/RELEASED) in sync with it. Without this, an
 * order whose Delivered/Cancelled status is learned automatically from the
 * courier (rather than through the admin panel) would flip in the sheet but
 * never finalize/release its stock — the ledger would silently drift from
 * reality. Runs under its own script lock (per row) so the 40-row sync batch
 * doesn't hold one lock for its whole duration and block the admin panel.
 */
function applySteadfastStatusToRow_(sheet, row, payload) {
  if (!sheet || !row || row < 2 || !payload) return false;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return false;
  try {
    var current = readOnlineOrderRows_(sheet, row, 1, 17)[0];
    var tracking = String(payload.tracking_code || current[10] || '').trim();
    var cid = String(payload.consignment_id || current[11] || '').trim();
    var courierStatus = normalizeSteadfastDeliveryStatus_(payload.status || payload.delivery_status || '');
    if (!courierStatus) return false;
    var prevOrderStatus = String(current[9] || '');
    var orderStatus = sheetOrderStatusFromCourier_(courierStatus, current[9]);
    sheet.getRange(row, onlineOrderColumn_(sheet, 10), 1, 4).setValues([[
      orderStatus,
      tracking,
      cid,
      courierStatus
    ]]);
    if (orderStatus !== prevOrderStatus && typeof applyStockLifecycleForStatusChangeLocked_ === 'function') {
      try {
        applyStockLifecycleForStatusChangeLocked_(sheet, row, orderStatus);
      } catch (stockErr) {
        // Never let a stock-ledger problem stop the courier-status write above or
        // crash the rest of the sync batch — just leave a note for manual review.
        try {
          appendStockLedger_({
            productId: '', variant: '', changeType: 'AUTO_SYNC_STOCK_FAILED',
            reason: 'অটো কুরিয়ার-সিঙ্কে স্ট্যাটাস \'' + prevOrderStatus + '\' → \'' + orderStatus + '\' হয়েছে কিন্তু স্টক আপডেট ব্যর্থ: ' +
              String(stockErr && stockErr.message || stockErr) + ' — ম্যানুয়ালি যাচাই করুন।',
            orderId: String(current[8] || ('row' + row)), admin: 'system'
          });
        } catch (logErr) {}
      }
    }
    if (orderStatus === 'Delivered' && prevOrderStatus !== 'Delivered') {
      try { createReorderOffer_(String(current[8] || ''), String(current[2] || ''), String(current[1] || '')); } catch (roErr) {}
    }
    return true;
  } finally {
    lock.releaseLock();
  }
}

function syncSteadfastStatusForRow_(sheet, row, vals) {
  var tracking = String(vals[10] || '').trim();
  var cid = String(vals[11] || '').trim();
  var invoice = String(vals[8] || '').trim();
  if (!tracking && !cid && !invoice) return { ok: false, reason: 'NO_IDS' };

  // Orders booked with Pathao are tracked through Pathao (same courier-status words as Steadfast).
  var courierName = typeof ADM_COL_COURIER !== 'undefined' ? String(vals[ADM_COL_COURIER - 1] || '') : '';
  if (/^pathao$/i.test(courierName.trim())) {
    if (!cid && !tracking) return { ok: false, reason: 'NO_IDS' };
    var pst;
    try { pst = pathaoOrderStatus_(cid || tracking); } catch (pErr) { return { ok: false, reason: String(pErr && pErr.message || pErr) }; }
    if (!pst.ok || !pst.courierStatus) return { ok: false, reason: pst.reason || 'NO_STATUS' };
    var pApplied = applySteadfastStatusToRow_(sheet, row, { tracking_code: tracking, consignment_id: cid, delivery_status: pst.courierStatus });
    return { ok: pApplied, status: pst.courierStatus };
  }

  var res = null;
  try {
    if (tracking) res = steadfastGetStatusByTrackingCode_(tracking);
    if (!extractSteadfastDeliveryStatus_(res) && cid) res = steadfastGetStatusByConsignmentId_(cid);
    if (!extractSteadfastDeliveryStatus_(res) && invoice) res = steadfastGetStatusByInvoice_(invoice);
  } catch (err) {
    return { ok: false, reason: String(err && err.message ? err.message : err) };
  }

  var status = extractSteadfastDeliveryStatus_(res);
  if (!status) return { ok: false, reason: 'NO_STATUS' };
  var applied = applySteadfastStatusToRow_(sheet, row, {
    tracking_code: (res && (res.tracking_code || (res.consignment && res.consignment.tracking_code))) || tracking,
    consignment_id: (res && (res.consignment_id || (res.consignment && res.consignment.consignment_id))) || cid,
    delivery_status: status
  });
  return { ok: applied, status: normalizeSteadfastDeliveryStatus_(status) };
}

/**
 * The courier's own final status ends syncing. A hand-set final order status alone does not:
 * those rows keep syncing (if they were sent to the courier) so a stale "pending" gets corrected.
 * Finished orders that never went to the courier are skipped so they don't use API calls.
 */
function steadfastSyncShouldSkip_(orderStatus, courierStatus, r) {
  var c = String(courierStatus || '').toLowerCase().trim();
  if (c === 'delivered' || c === 'cancelled' || c === 'partial_delivered') return true;
  var o = String(orderStatus || '').toLowerCase().trim();
  var orderFinal = o === 'delivered' || o === 'cancelled' || o === 'canceled' || o === 'fake' || o === 'returned';
  var sentToCourier = !!(String(r[10] || '').trim() || String(r[11] || '').trim());
  return orderFinal && !sentToCourier;
}

function syncSteadfastCourierStatusesCore_(opts) {
  opts = opts || {};
  var limit = parseInt(opts.limit, 10) || 40;
  if (limit < 1) limit = 1;
  if (limit > 200) limit = 200;
  var includeFinal = !!opts.includeFinal;

  var ss = getCourierSyncSpreadsheet_();
  if (!ss) return { ok: false, error: 'NO_SPREADSHEET' };
  var sheet = ss.getSheetByName('Online Order');
  if (!sheet) return { ok: false, error: 'NO_SHEET' };
  var data = readOnlineOrderRows_(sheet);
  var scanned = 0;
  var updated = 0;
  var failed = 0;
  var i;
  for (i = data.length - 1; i >= 1; i--) {
    if (scanned >= limit) break;
    var r = data[i];
    var rowNo = i + 1;
    var jStatus = String(r[9] || '').toLowerCase().trim();
    var courierStatus = String(r[12] || '').toLowerCase().trim();
    if (!includeFinal && steadfastSyncShouldSkip_(jStatus, courierStatus, r)) {
      continue;
    }
    if (!String(r[10] || '').trim() && !String(r[11] || '').trim() && !String(r[8] || '').trim()) {
      continue;
    }
    scanned++;
    var sres = syncSteadfastStatusForRow_(sheet, rowNo, r);
    if (sres.ok) updated++;
    else failed++;
    Utilities.sleep(70);
  }
  return { ok: true, scanned: scanned, updated: updated, failed: failed };
}

function steadfastSyncCourierStatusesNow() {
  var result = syncSteadfastCourierStatusesCore_({ limit: 80, includeFinal: false });
  if (!result.ok) {
    SpreadsheetApp.getUi().alert('Courier status sync failed: ' + String(result.error || 'UNKNOWN'));
    return;
  }
  SpreadsheetApp.getUi().alert(
    'Steadfast status sync complete.\n\n' +
    'Scanned: ' + result.scanned + '\n' +
    'Updated: ' + result.updated + '\n' +
    'Failed: ' + result.failed
  );
}

function steadfastStatusSyncTriggerHandler() {
  try {
    syncSteadfastCourierStatusesCore_({ limit: 40, includeFinal: false });
  } catch (err) {}
}

function isSteadfastStatusSyncEnabled_() {
  var raw = PropertiesService.getScriptProperties().getProperty('STEADFAST_STATUS_SYNC_ON');
  if (raw === null || raw === undefined || String(raw).trim() === '') return true; // default ON
  var v = String(raw).toLowerCase().trim();
  return v === '1' || v === 'true' || v === 'yes' || v === 'on';
}

function isSteadfastStatusSyncClockTrigger_(trigger) {
  return trigger.getHandlerFunction() === 'steadfastStatusSyncTriggerHandler' &&
    trigger.getEventType() === ScriptApp.EventType.CLOCK;
}

function hasSteadfastStatusSyncTrigger_() {
  return ScriptApp.getProjectTriggers().some(isSteadfastStatusSyncClockTrigger_);
}

function ensureSteadfastStatusSyncTrigger_() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) throw new Error('Steadfast status trigger setup is busy; retry on the next spreadsheet open.');
  try {
    var triggers = ScriptApp.getProjectTriggers().filter(function (trigger) {
      return trigger.getHandlerFunction() === 'steadfastStatusSyncTriggerHandler';
    });
    var valid = triggers.filter(isSteadfastStatusSyncClockTrigger_);
    if (valid.length) {
      var keep = valid[0];
      triggers.forEach(function (trigger) { if (trigger !== keep) ScriptApp.deleteTrigger(trigger); });
      return { ok: true, created: false };
    }
    // Keep the old trigger until the replacement exists, so a failed install cannot disable sync.
    ScriptApp.newTrigger('steadfastStatusSyncTriggerHandler').timeBased().everyMinutes(15).create();
    triggers.forEach(function (trigger) { ScriptApp.deleteTrigger(trigger); });
    return { ok: true, created: true };
  } finally {
    lock.releaseLock();
  }
}

function setupSteadfastStatusSyncTriggerInternal_() {
  return ensureSteadfastStatusSyncTrigger_();
}

function selfHealSteadfastStatusSyncTrigger_() {
  if (!isSteadfastStatusSyncEnabled_()) return;
  try {
    ensureSteadfastStatusSyncTrigger_();
    PropertiesService.getScriptProperties().deleteProperty('STEADFAST_STATUS_TRIGGER_LAST_ERROR');
  } catch (err) {
    try { PropertiesService.getScriptProperties().setProperty('STEADFAST_STATUS_TRIGGER_LAST_ERROR', String(err.message || err).slice(0, 240)); } catch (propErr) {}
  }
}

function setupSteadfastStatusSyncTrigger() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss) {
    PropertiesService.getScriptProperties().setProperty('ONLINE_ORDER_SHEET_ID', ss.getId());
  }
  PropertiesService.getScriptProperties().setProperty('STEADFAST_STATUS_SYNC_ON', 'true');
  setupSteadfastStatusSyncTriggerInternal_();
  SpreadsheetApp.getUi().alert('Steadfast auto status sync ON (every 15 minutes).');
}

function disableSteadfastStatusSyncTrigger() {
  PropertiesService.getScriptProperties().setProperty('STEADFAST_STATUS_SYNC_ON', 'false');
  var triggers = ScriptApp.getProjectTriggers();
  var removed = 0;
  var i;
  for (i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'steadfastStatusSyncTriggerHandler') {
      ScriptApp.deleteTrigger(triggers[i]);
      removed++;
    }
  }
  SpreadsheetApp.getUi().alert(
    removed
      ? 'Steadfast auto status sync OFF করা হয়েছে।'
      : 'Steadfast auto status sync trigger আগে থেকেই OFF ছিল।'
  );
}

function getCourierSyncSpreadsheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss) return ss;
  var ssId = PropertiesService.getScriptProperties().getProperty('ONLINE_ORDER_SHEET_ID') || '';
  if (!ssId) return null;
  try {
    return SpreadsheetApp.openById(ssId);
  } catch (err) {
    return null;
  }
}

function isAutoCourierEnabled_() {
  var v = String(PropertiesService.getScriptProperties().getProperty('AUTO_COURIER_ON') || '').toLowerCase();
  if (!v) return true; // default ON for this project
  return v === '1' || v === 'true' || v === 'yes' || v === 'on';
}

/** Default instant — website order → Steadfast. Menu থেকে confirmed mode চালু করা যায়। */
function getAutoCourierMode_() {
  var raw = PropertiesService.getScriptProperties().getProperty('AUTO_COURIER_MODE');
  if (raw === null || raw === undefined || String(raw).trim() === '') {
    return 'instant';
  }
  return String(raw).toLowerCase().trim();
}

/**
 * Adds one part to the order note and keeps it within max characters WITHOUT losing the short markers the code
 * reads back (META_PURCHASE_SENT, TIKTOK_PURCHASE_SENT, CAPI_OK, Fake …). The old way cut the end of the note at
 * 220 characters, so on an order whose note was already long (e.g. a STOCK_SETUP_MISSING message) the
 * META_PURCHASE_SENT marker was cut off: Meta got the Purchase again every 15 minutes and the owner was alerted
 * "not sent" (MA-20261218-3973, 19-12-2026). Now long free-text parts are shortened first, then dropped.
 */
function fitOrderNote_(prev, clean, max) {
  var parts = prev ? String(prev).split(' | ') : [];
  parts.push(clean);
  var keep = function (p) { return (p.length <= 40 && /^[A-Za-z0-9_]{3,40}(:|$)/.test(p)) || /Fake/i.test(p); };
  var size = function () { return parts.join(' | ').length; };
  var i;
  for (i = 0; size() > max && i < parts.length - 1; i++) {
    if (!keep(parts[i]) && parts[i].length > 40) parts[i] = parts[i].slice(0, 37) + '…';
  }
  for (i = 0; size() > max && i < parts.length - 1;) {
    if (!keep(parts[i])) parts.splice(i, 1); else i++;
  }
  // Still too long: shorten a long "Fake …" text (the word Fake stays first), then drop the oldest markers that
  // nothing depends on staying (e.g. an old CAPI_FAIL), never the ones the code reads back.
  var vital = function (p) { return /Fake/i.test(p) || /^(META_PURCHASE_SENT|TIKTOK_PURCHASE_SENT|CAPI_OK|GA4_PURCHASE_SENT)$/.test(p); };
  for (i = 0; size() > max && i < parts.length; i++) {
    if (/Fake/i.test(parts[i]) && parts[i].length > 40) parts[i] = 'Fake: ' + parts[i].replace(/Fake:?\s*/i, '').slice(0, 30) + '…';
  }
  for (i = 0; size() > max && i < parts.length - 1;) {
    if (!vital(parts[i])) parts.splice(i, 1); else i++;
  }
  var next = parts.join(' | ');
  // Only markers left and still too long: keep the newest end, where the part just added is.
  return next.length > max ? next.slice(next.length - max) : next;
}

function appendAutoCourierNote_(sheet, row, note) {
  if (!sheet || !row || !note) return;
  try {
    var clean = String(note).replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!clean) return;
    var prev = String(sheet.getRange(row, onlineOrderColumn_(sheet, 17)).getValue() || '');
    if (prev.indexOf(clean) !== -1) return;
    sheet.getRange(row, onlineOrderColumn_(sheet, 17)).setValue(fitOrderNote_(prev, clean, 220));
  } catch (err) {}
}

function tryAutoCourierForOrder_(ctx) {
  try {
    if (!ctx || !ctx.sheet || !ctx.row) return { ok: false, reason: 'CTX_MISSING' };
    if (!isAutoCourierEnabled_()) return { ok: false, reason: 'AUTO_OFF' };
    var advanceHold = typeof customerRuleHold_ === 'function' ? customerRuleHold_(ctx.sheet, ctx.row, true) : '';
    if (advanceHold) {
      appendAutoCourierNote_(ctx.sheet, ctx.row, 'AUTO_COURIER_HELD: ' + advanceHold.slice(0, 50));
      return { ok: false, reason: 'ADVANCE_HOLD' };
    }

    // Same WhatsApp approval gate adminSendCourierCore_ (AdminOrders.gs) checks before a manual
    // admin-panel send — without this, a risky order moved to "Confirmed" (or any other
    // auto-courier trigger) would reach Steadfast straight away, bypassing owner approval entirely.
    var gateOrder = { orderId: ctx.orderId, phone: ctx.phone, name: ctx.name, address: ctx.address, design: ctx.design, qty: ctx.qty, due: ctx.total, payment: ctx.payment };
    var gate = courierApprovalGate_(gateOrder);
    if (gate.gate === 'hold') {
      appendAutoCourierNote_(ctx.sheet, ctx.row, 'AUTO_COURIER_HELD: WhatsApp অনুমোদনের অপেক্ষায়');
      return { ok: false, reason: 'AWAITING_WHATSAPP_APPROVAL' };
    }
    if (gate.gate === 'rejected') {
      appendAutoCourierNote_(ctx.sheet, ctx.row, 'AUTO_COURIER_HELD: WhatsApp-এ রিজেক্ট হয়েছে');
      return { ok: false, reason: 'REJECTED_VIA_WHATSAPP' };
    }

    var keys = getSteadfastKeys_();
    if (!keys.apiKey || !keys.secretKey) {
      var missNote = 'AUTO_COURIER: API Key/Secret missing — Apps Script → Script properties';
      var prevMiss = String(ctx.sheet.getRange(ctx.row, onlineOrderColumn_(ctx.sheet, 17)).getValue() || '');
      ctx.sheet.getRange(ctx.row, onlineOrderColumn_(ctx.sheet, 17)).setValue(prevMiss ? (prevMiss + ' | ' + missNote) : missNote);
      return { ok: false, reason: 'KEYS_MISSING' };
    }

    var payment = String(ctx.payment || 'Cash On Delivery');
    var codAmount = courierCodAmount_(payment, ctx.total, readOrderAdvanceCell_(ctx.sheet, ctx.row));
    var payload = {
      invoice: String(ctx.orderId || ('MA-ROW-' + ctx.row)).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40),
      recipient_name: String(ctx.name || '').slice(0, 100),
      recipient_phone: normalizePhone_(ctx.phone),
      recipient_address: String(ctx.address || '').slice(0, 250),
      cod_amount: codAmount,
      note: 'Order ' + String(ctx.orderId || '') + ' · Qty ' + String(ctx.qty || ''),
      item_description: buildCourierItemDescription_(ctx)
    };

    if (!payload.recipient_name || !payload.recipient_phone || !payload.recipient_address) {
      return { ok: false, reason: 'MISSING_FIELDS' };
    }

    var res = steadfastPlaceOrder_(payload);
    var c = res && res.consignment ? res.consignment : null;
    if (!c && res && res.tracking_code) {
      c = {
        tracking_code: res.tracking_code,
        consignment_id: res.consignment_id || res.id || '',
        status: res.status || 'in_review'
      };
    }
    if (!c) {
      var failMsg = String((res && (res.message || res.error || res.raw)) || 'AUTO_FAIL');
      if (typeof res === 'object') {
        try {
          failMsg = JSON.stringify(res).slice(0, 160);
        } catch (jsonErr) {}
      }
      var prevNotes = String(ctx.sheet.getRange(ctx.row, onlineOrderColumn_(ctx.sheet, 17)).getValue() || '');
      var nextNotes = prevNotes ? (prevNotes + ' | ') : '';
      ctx.sheet.getRange(ctx.row, onlineOrderColumn_(ctx.sheet, 17)).setValue(nextNotes + 'AUTO_COURIER_FAIL:' + failMsg.slice(0, 120));
      return { ok: false, reason: 'API_FAIL', raw: res };
    }

    ctx.sheet.getRange(ctx.row, onlineOrderColumn_(ctx.sheet, 10), 1, 4).setValues([[
      'Shipped',
      c.tracking_code || '',
      c.consignment_id || '',
      normalizeSteadfastDeliveryStatus_(c.status || 'in_review')
    ]]);
    if (typeof waShippedNotifyRow_ === 'function') waShippedNotifyRow_(ctx.sheet, ctx.row);
    return {
      ok: true,
      tracking: c.tracking_code || '',
      consignmentId: c.consignment_id || ''
    };
  } catch (err) {
    try {
      var msg = String(err && err.message ? err.message : err);
      var prev = String(ctx.sheet.getRange(ctx.row, onlineOrderColumn_(ctx.sheet, 17)).getValue() || '');
      ctx.sheet.getRange(ctx.row, onlineOrderColumn_(ctx.sheet, 17)).setValue((prev ? prev + ' | ' : '') + 'AUTO_COURIER_ERR:' + msg.slice(0, 120));
    } catch (innerErr) {}
    return { ok: false, reason: 'EXCEPTION' };
  }
}

function shouldAutoCourierOnConfirmed_() {
  return getAutoCourierMode_() === 'confirmed';
}

function shouldAutoCourierOnNewOrder_() {
  if (!isAutoCourierEnabled_()) return false;
  return getAutoCourierMode_() === 'instant';
}

function maybeAutoCourierAfterWebOrder_(sheet, row, ctx) {
  if (!isAutoCourierEnabled_()) {
    appendAutoCourierNote_(sheet, row, 'AUTO_COURIER_OFF: Muslim Abaya menu → Instant mode');
    return;
  }
  if (!shouldAutoCourierOnNewOrder_()) {
    appendAutoCourierNote_(sheet, row, 'AUTO_COURIER: Confirmed mode — Status=Confirmed করলে Steadfast');
    return;
  }
  // Courier ratio protection: a customer whose earlier orders were often Fake/cancelled/returned is not
  // sent to Steadfast automatically; the order stays Pending (on hold) until a person checks it.
  // Script property RISK_HOLD_LEVEL: 'medium' (default: hold medium + high risk), 'high', or 'off'.
  var holdLevel = String(PropertiesService.getScriptProperties().getProperty('RISK_HOLD_LEVEL') || 'medium').toLowerCase().trim();
  if (ctx && ctx.courierProtection !== false && holdLevel !== 'off' && ctx.phone && typeof admHistoryForPhone_ === 'function') {
    try {
      var h = admHistoryForPhone_(admReadHistory_(sheet), normalizePhone_(ctx.phone), ctx.orderId);
      var failed = h && h.stats ? (Number(h.stats.fake) || 0) + (Number(h.stats.cancelled) || 0) + (Number(h.stats.returned) || 0) : 0;
      var belowConfiguredRatio = h && h.successRate !== null && h.successRate !== undefined && failed > 0 && Number(h.successRate) < (Number(ctx.courierSuccessRatio) || 50);
      if (h.risk === 'high' || belowConfiguredRatio || (h.risk === 'medium' && holdLevel !== 'high')) {
        appendAutoCourierNote_(sheet, row, 'AUTO_COURIER_HOLD: ঝুঁকি ' + (h.risk === 'high' ? 'বেশি' : 'মাঝারি') +
          (h.successRate === null ? '' : ' (সফলতা ' + h.successRate + '%)') + ' — যাচাই করে নিজে পাঠান');
        return;
      }
    } catch (holdErr) {}
  }
  tryAutoCourierForOrder_(Object.assign({ sheet: sheet, row: row }, ctx || {}));
}

function getAutoCourierStatusNote_() {
  if (!isAutoCourierEnabled_()) {
    return 'Auto courier OFF — Muslim Abaya menu থেকে Instant mode চালু করুন।';
  }
  var mode = getAutoCourierMode_();
  var keys = getSteadfastKeys_();
  var keyOk = !!(keys.apiKey && keys.secretKey);
  if (mode === 'instant') {
    return keyOk
      ? 'Instant mode ON: website order → Steadfast auto।'
      : 'Instant mode ON কিন্তু STEADFAST_API_KEY/SECRET_KEY Script properties-এ নেই।';
  }
  return keyOk
    ? 'Confirmed mode: Status = Confirmed করলে Steadfast auto।'
    : 'Confirmed mode ON কিন্তু Steadfast API key missing।';
}

function showAutoCourierStatus() {
  var keys = getSteadfastKeys_();
  var keyOk = !!(keys.apiKey && keys.secretKey);
  var mode = getAutoCourierMode_();
  var on = isAutoCourierEnabled_();
  var triggerOk = hasAutoCourierTrigger_();
  SpreadsheetApp.getUi().alert(
    'Auto courier status\n\n' +
    'ON: ' + (on ? 'Yes' : 'No') + '\n' +
    'Mode: ' + mode + '\n' +
    'Steadfast keys: ' + (keyOk ? 'Set ✓' : 'MISSING ✗') + '\n' +
    'Confirmed edit trigger: ' + (triggerOk ? 'Yes' : 'No') + '\n\n' +
    getAutoCourierStatusNote_()
  );
}

function steadfastRetryAutoActiveRow() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order') ||
    SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  var row = sheet.getActiveCell().getRow();
  if (row <= 1) {
    SpreadsheetApp.getUi().alert('Data row সিলেক্ট করুন (row 2+)');
    return;
  }
  var vals = readOnlineOrderRows_(sheet, row, 1, 17)[0];
  var tracking = String(vals[10] || '').trim();
  if (tracking) {
    SpreadsheetApp.getUi().alert('Tracking already exists: ' + tracking);
    return;
  }
  var res = tryAutoCourierForOrder_({
    sheet: sheet,
    row: row,
    orderId: String(vals[8] || ('MA-ROW-' + row)),
    name: String(vals[1] || ''),
    phone: String(vals[2] || ''),
    address: String(vals[5] || ''),
    design: String(vals[6] || ''),
    slotItems: designTextToSlotItems_(String(vals[6] || '')),
    qty: parseInt(String(vals[3] || '0'), 10) || 0,
    total: parseFloat(String(vals[7] || '0').replace(/[^\d.]/g, '')) || 0,
    payment: String(vals[14] || 'Cash On Delivery')
  });
  if (res && res.ok) {
    SpreadsheetApp.getUi().alert('Steadfast OK!\nTracking: ' + (res.tracking || '—'));
    return;
  }
  var note = String(sheet.getRange(row, onlineOrderColumn_(sheet, 17)).getValue() || '');
  SpreadsheetApp.getUi().alert(
    'Auto courier failed.\n\n' +
    'Reason: ' + String((res && res.reason) || 'UNKNOWN') + '\n' +
    (note ? ('Notes: ' + note.slice(0, 200)) : '') + '\n\n' +
    'Muslim Abaya → Steadfast balance / API URL fix চেক করুন।'
  );
}

function isAutoCourierEditTrigger_(trigger, spreadsheetId) {
  return trigger.getHandlerFunction() === 'autoCourierOnEditTrigger' &&
    trigger.getEventType() === ScriptApp.EventType.ON_EDIT &&
    !!spreadsheetId && trigger.getTriggerSourceId() === spreadsheetId;
}

function ensureAutoCourierEditTrigger_(spreadsheet) {
  var ss = spreadsheet || SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Auto-courier source spreadsheet is unavailable.');
  var ssId = ss.getId();
  PropertiesService.getScriptProperties().setProperty('ONLINE_ORDER_SHEET_ID', ssId);
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) throw new Error('Auto-courier trigger setup is busy; retry on the next spreadsheet open.');
  try {
    var triggers = ScriptApp.getProjectTriggers().filter(function (trigger) {
      return trigger.getHandlerFunction() === 'autoCourierOnEditTrigger';
    });
    var valid = triggers.filter(function (trigger) { return isAutoCourierEditTrigger_(trigger, ssId); });
    if (valid.length) {
      var keep = valid[0];
      triggers.forEach(function (trigger) { if (trigger !== keep) ScriptApp.deleteTrigger(trigger); });
      return { ok: true, created: false };
    }
    // Create first, then retire stale/wrong-sheet triggers; preserve the old setup on API failure.
    ScriptApp.newTrigger('autoCourierOnEditTrigger').forSpreadsheet(ssId).onEdit().create();
    triggers.forEach(function (trigger) { ScriptApp.deleteTrigger(trigger); });
    return { ok: true, created: true };
  } finally {
    lock.releaseLock();
  }
}

function setupAutoCourierEditTriggerInternal_() {
  return ensureAutoCourierEditTrigger_();
}

function setupAutoCourierConfirmedMode() {
  PropertiesService.getScriptProperties().setProperty('AUTO_COURIER_MODE', 'confirmed');
  PropertiesService.getScriptProperties().setProperty('AUTO_COURIER_ON', 'true');
  setupAutoCourierEditTriggerInternal_();
  SpreadsheetApp.getUi().alert(
    'Confirmed mode চালু।\n\n' +
    '① Website order → Status Pending\n' +
    '② ফোনে verify → Status = Confirmed\n' +
    '③ Steadfast-এ auto পাঠাবে (ট্র্যাকিং কলামে নম্বর আসবে)'
  );
}

function setupAutoCourierInstantMode() {
  PropertiesService.getScriptProperties().setProperty('AUTO_COURIER_MODE', 'instant');
  PropertiesService.getScriptProperties().setProperty('AUTO_COURIER_ON', 'true');
  SpreadsheetApp.getUi().alert(
    'Instant mode চালু।\n\n' +
    'Website order Sheet-এ আসার সাথে সাথে Steadfast-এ পাঠানোর চেষ্টা করবে।\n\n' +
    'Script properties-এ STEADFAST_API_KEY + STEADFAST_SECRET_KEY থাকতে হবে।'
  );
}

function setupAutoCourierEditTrigger() {
  setupAutoCourierConfirmedMode();
}

function hasAutoCourierTrigger_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var ssId = ss ? ss.getId() : String(PropertiesService.getScriptProperties().getProperty('ONLINE_ORDER_SHEET_ID') || '');
  if (!ssId) return false;
  var triggers = ScriptApp.getProjectTriggers();
  return triggers.some(function (trigger) { return isAutoCourierEditTrigger_(trigger, ssId); });
}

function selfHealAutoCourierSetup_() {
  try {
    if (!isAutoCourierEnabled_() || !shouldAutoCourierOnConfirmed_()) return;
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) return;
    ensureAutoCourierEditTrigger_(ss);
    PropertiesService.getScriptProperties().deleteProperty('AUTO_COURIER_TRIGGER_LAST_ERROR');
  } catch (err) {
    try { PropertiesService.getScriptProperties().setProperty('AUTO_COURIER_TRIGGER_LAST_ERROR', String(err.message || err).slice(0, 240)); } catch (propErr) {}
  }
}

function autoCourierOnEditTrigger(e) {
  try {
    if (!e || !e.range) return;
    var expectedSheetId = String(PropertiesService.getScriptProperties().getProperty('ONLINE_ORDER_SHEET_ID') || '');
    var eventSheetId = e.source && typeof e.source.getId === 'function' ? String(e.source.getId()) : '';
    if (expectedSheetId && eventSheetId && eventSheetId !== expectedSheetId) return;
    var range = e.range;
    var sheet = range.getSheet();
    if (!sheet || sheet.getName() !== 'Online Order') return;
    if (range.getColumn() !== onlineOrderColumn_(sheet, 10)) return; // Resolve the actual Status column (K with size in H).
    if (range.getNumRows() !== 1 || range.getNumColumns() !== 1) return;
    var newStatus = String(range.getValue() || '').toLowerCase().trim();
    if (!isPurchaseStatus_(newStatus)) return;

    var row = range.getRow();
    if (row <= 1) return;

    // Test orders must never trigger Purchase or automatic courier actions, even after a status edit.
    if (typeof admIsTestOrderRow_ === 'function' && admIsTestOrderRow_(sheet, row)) return;
    // Send Purchase CAPI only after the order is human-verified (Confirmed or later; once per order).
    maybeSendConfirmedPurchaseCapiForRow_(sheet, row);
    if (newStatus !== 'confirmed') return; // auto-courier stays tied to Confirmed only

    if (!isAutoCourierEnabled_() || !shouldAutoCourierOnConfirmed_()) return;

    var vals = readOnlineOrderRows_(sheet, row, 1, 17)[0];
    var tracking = String(vals[10] || '').trim();
    var consignment = String(vals[11] || '').trim();
    if (tracking || consignment) return; // already sent
    // Confirmed by hand in the sheet without the phone check: no parcel is booked until the check is done in the admin.
    if (orderNeedsCallCheck_(readOnlineOrderTrackingInfo_(sheet, row), vals[16], newStatus)) {
      appendAutoCourierNote_(sheet, row, 'CALL_CHECK_WAIT');
      return;
    }

    var autoRes = tryAutoCourierForOrder_({
      sheet: sheet,
      row: row,
      orderId: String(vals[8] || ('MA-ROW-' + row)),
      name: String(vals[1] || ''),
      phone: String(vals[2] || ''),
      address: String(vals[5] || ''),
      design: String(vals[6] || ''),
      slotItems: designTextToSlotItems_(String(vals[6] || '')),
      qty: parseInt(String(vals[3] || '0'), 10) || 0,
      total: parseFloat(String(vals[7] || '0').replace(/[^\d.]/g, '')) || 0,
      payment: String(vals[14] || 'Cash On Delivery')
    });

    if (!autoRes || !autoRes.ok) {
      var prev = String(sheet.getRange(row, onlineOrderColumn_(sheet, 17)).getValue() || '');
      var note = 'AUTO_CONFIRM_FAIL';
      sheet.getRange(row, onlineOrderColumn_(sheet, 17)).setValue(prev ? (prev + ' | ' + note) : note);
    }
  } catch (err) {
    // Avoid breaking onEdit trigger execution.
  }
}

function ensureOnlineOrderTrackingEventIdHeader_(sheet) {
  var maxCols = sheet.getMaxColumns();
  var lastCol = onlineOrderColumn_(sheet, 38);
  if (maxCols < lastCol) sheet.insertColumnsAfter(maxCols, lastCol - maxCols);
  var cell = sheet.getRange(1, onlineOrderColumn_(sheet, 38));
  var header = String(cell.getValue() || '').trim();
  if (header && header !== 'Tracking Event ID') throw new Error('TRACKING_HEADER_CONFLICT');
  if (!header) cell.setValue('Tracking Event ID');
}

// Logical column 39 (between "Tracking Event ID" and the admin panel at 40) holds
// {"ip":"…","ua":"…"} for the confirmed-order Purchase event (Meta/TikTok match quality).
var ONLINE_ORDER_TRACKING_CLIENT_COL = 39;
var ONLINE_ORDER_TRACKING_CLIENT_HEADER = 'Tracking Client';

function cleanTrackingClientIp_(value) {
  var ip = String(value || '').trim();
  return /^[0-9A-Fa-f:.]{3,45}$/.test(ip) ? ip : '';
}

function cleanTrackingClientUa_(value) {
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 400);
}

// The site's first-party visitor ID (cart-utils.js visitorId(): "v." + hex). Every browser and Worker
// event already sends it to Meta as external_id, so the later Purchase must send the same value or
// Meta cannot tie the sale to the visit. Only this opaque format is kept: never a phone or email.
function cleanTrackingExternalId_(value) {
  var id = String(value || '').trim().toLowerCase();
  return /^v\.[a-z0-9]{8,40}$/.test(id) ? id : '';
}

// ga = { clientId, sessionId } from the shopper's GA cookies (optional). v:2 + t mark orders
// placed after server-side GA4 Purchase went live (see ServerConversions.gs).
// ext = the browser's visitor ID (ExternalID), stored as x for the Purchase's external_id.
function saveOnlineOrderTrackingClient_(sheet, row, ip, ua, ga, ext) {
  if (!sheet || !(row > 1)) return false;
  var cleanIp = cleanTrackingClientIp_(ip);
  var cleanUa = cleanTrackingClientUa_(ua);
  var col = onlineOrderColumn_(sheet, ONLINE_ORDER_TRACKING_CLIENT_COL);
  if (sheet.getMaxColumns() < col) sheet.insertColumnsAfter(sheet.getMaxColumns(), col - sheet.getMaxColumns());
  var head = sheet.getRange(1, col);
  var header = String(head.getValue() || '').trim();
  if (header && header !== ONLINE_ORDER_TRACKING_CLIENT_HEADER) return false;
  if (!header) head.setValue(ONLINE_ORDER_TRACKING_CLIENT_HEADER);
  var info = { v: 2, t: Date.now() };
  if (cleanIp) info.ip = cleanIp;
  if (cleanUa) info.ua = cleanUa;
  var gc = String(ga && ga.clientId || '').trim();
  var gs = String(ga && ga.sessionId || '').trim();
  if (/^\d{1,20}\.\d{1,20}$/.test(gc)) info.gc = gc;
  if (/^\d{6,20}$/.test(gs)) info.gs = gs;
  var cleanExt = cleanTrackingExternalId_(ext);
  if (cleanExt) info.x = cleanExt;
  sheet.getRange(row, col).setValue(JSON.stringify(info));
  return true;
}

// Full parsed "Tracking Client" JSON for a row ({} when missing).
function readOnlineOrderTrackingInfo_(sheet, row) {
  var col = onlineOrderColumn_(sheet, ONLINE_ORDER_TRACKING_CLIENT_COL);
  if (sheet.getMaxColumns() < col) return {};
  if (String(sheet.getRange(1, col).getValue() || '').trim() !== ONLINE_ORDER_TRACKING_CLIENT_HEADER) return {};
  try {
    var parsed = JSON.parse(String(sheet.getRange(row, col).getValue() || '') || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (err) { return {}; }
}

// Merge flags (e.g. {g4:1}) into the row's "Tracking Client" JSON.
function setOnlineOrderTrackingFlags_(sheet, row, flags) {
  var col = onlineOrderColumn_(sheet, ONLINE_ORDER_TRACKING_CLIENT_COL);
  if (sheet.getMaxColumns() < col) return false;
  if (String(sheet.getRange(1, col).getValue() || '').trim() !== ONLINE_ORDER_TRACKING_CLIENT_HEADER) return false;
  var info = readOnlineOrderTrackingInfo_(sheet, row);
  for (var k in flags) if (Object.prototype.hasOwnProperty.call(flags, k)) info[k] = flags[k];
  sheet.getRange(row, col).setValue(JSON.stringify(info));
  return true;
}

function readOnlineOrderTrackingClient_(sheet, row) {
  var col = onlineOrderColumn_(sheet, ONLINE_ORDER_TRACKING_CLIENT_COL);
  if (sheet.getMaxColumns() < col) return {};
  if (String(sheet.getRange(1, col).getValue() || '').trim() !== ONLINE_ORDER_TRACKING_CLIENT_HEADER) return {};
  try {
    var parsed = JSON.parse(String(sheet.getRange(row, col).getValue() || '') || '{}') || {};
    return { ip: cleanTrackingClientIp_(parsed.ip), ua: cleanTrackingClientUa_(parsed.ua), x: cleanTrackingExternalId_(parsed.x) };
  } catch (err) { return {}; }
}

// CartJSON (logical col 33) → Meta "contents" [{id, quantity, item_price}].
function purchaseContentsFromCartJson_(raw) {
  try {
    var items = JSON.parse(String(raw || '') || '[]');
    if (!Array.isArray(items)) return [];
    var out = [];
    for (var i = 0; i < items.length && out.length < 50; i++) {
      var it = items[i] || {};
      var id = String(it.id || '').trim().slice(0, 100);
      if (!id) continue;
      var c = { id: id, quantity: Math.max(1, parseInt(it.qty, 10) || 1) };
      var price = parseFloat(it.price);
      if (price > 0) c.item_price = price;
      out.push(c);
    }
    return out;
  } catch (err) { return []; }
}

function maybeSendConfirmedPurchaseCapiForRow_(sheet, row) {
  if (!sheet || row <= 1) return { ok: false, code: 'ROW_INVALID' };
  if (typeof admIsTestOrderRow_ === 'function' && admIsTestOrderRow_(sheet, row)) return { ok: false, code: 'SKIP_TEST_ORDER' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var vals = readOnlineOrderRows_(sheet, row, 1, 17)[0];
    if (!isPurchaseStatus_(vals[9])) return { ok: false, code: 'NOT_CONFIRMED' };
    var notes = String(vals[16] || '');
    if (notes.indexOf('Fake') !== -1) return { ok: false, code: 'SKIP_FAKE_OR_CANCEL' };
    if (isOwnTestPhone_(vals[2])) {
      // The shop's own test numbers are always excluded from real Meta, TikTok and GA4 Purchase events.
      // Never route these orders with test_event_code: Meta may still use test-code events for measurement.
      return { ok: false, code: 'SKIP_OWN_PHONE' };
    }
    if (orderNeedsCallCheck_(readOnlineOrderTrackingInfo_(sheet, row), notes, vals[9])) return { ok: false, code: 'CALL_NOT_VERIFIED' };
    // GA4 Purchase (server-side, ServerConversions.gs). Has its own once-only flag.
    var ga4Code = 'SKIP';
    try {
      if (typeof sendGa4ConfirmedPurchaseForRow_ === 'function') {
        var ga4 = sendGa4ConfirmedPurchaseForRow_(sheet, row, vals);
        ga4Code = (ga4 && ga4.code) || 'UNKNOWN';
      }
    } catch (ga4Err) { ga4Code = 'EXCEPTION'; }
    var metaSent = notes.indexOf('META_PURCHASE_SENT') !== -1;
    var tiktokSent = notes.indexOf('TIKTOK_PURCHASE_SENT') !== -1;
    // Meta already accepted this order's Purchase (logged OK) but the marker never reached the note (it used to be
    // cut off on long notes): write the marker now instead of sending the same Purchase again.
    if (!metaSent && typeof trackingPurchaseLogMap_ === 'function') {
      var loggedId = String(vals[8] || '').trim();
      var logged = loggedId ? trackingPurchaseLogMap_()[loggedId] : null;
      if (logged && logged.result === 'OK' && !logged.test) {
        metaSent = true;
        appendAutoCourierNote_(sheet, row, 'META_PURCHASE_SENT');
      }
    }
    if (metaSent && tiktokSent) return { ok: true, code: 'ALREADY_SENT', ga4Code: ga4Code };
    var metaVals = sheet.getRange(row, onlineOrderColumn_(sheet, 30), 1, 3).getValues()[0];
    var orderId = String(vals[8] || ('MA-ROW-' + row)).trim();
    var eventID = 'purchase_' + orderId;
    if (sheet.getMaxColumns() >= onlineOrderColumn_(sheet, 38) && String(sheet.getRange(1, onlineOrderColumn_(sheet, 38)).getValue() || '') === 'Tracking Event ID') {
      var storedId = String(sheet.getRange(row, onlineOrderColumn_(sheet, 38)).getValue() || '').trim();
      if (/^[A-Za-z0-9_.:-]{1,100}$/.test(storedId)) eventID = storedId;
    }
    var data = {
      Name: String(vals[1] || ''), Phone: String(vals[2] || ''), Email: String(metaVals[0] || '').trim(),
      FBC: String(metaVals[1] || '').trim(), FBP: String(metaVals[2] || '').trim(),
      Total: String(vals[7] || '0'), Design: String(vals[6] || ''),
      EventSourceUrl: 'https://muslimabaya.com/checkout'
    };
    // If this customer's phone has an unexpired Click-to-WhatsApp ad click on file (any order
    // channel — the bot auto-creates some, but a customer may also have clicked a CTWA ad before
    // ordering some other way), attach it so the Purchase event credits that ad.
    try {
      var ctwa = waRecallCtwaClid_(vals[2]);
      if (ctwa && ctwa.ctwaClid) data.CtwaClid = ctwa.ctwaClid;
    } catch (ctwaErr) {}
    try {
      var client = readOnlineOrderTrackingClient_(sheet, row);
      if (client.ip) data.ClientIP = client.ip;
      if (client.ua) data.ClientUserAgent = client.ua;
      if (client.x) data.ExternalID = client.x;
      data.Contents = purchaseContentsFromCartJson_(sheet.getRange(row, onlineOrderColumn_(sheet, 33)).getValue());
    } catch (clientErr) {}
    var metaCode = metaSent ? 'ALREADY_SENT' : 'UNKNOWN';
    var tiktokCode = tiktokSent ? 'ALREADY_SENT' : 'UNKNOWN';
    // Switched off by the owner: no note, log row or alert, so the 15-minute sweep sends it once tracking is on again.
    if (!metaSent && metaTrackingOff_()) metaCode = 'TRACKING_OFF';
    else if (!metaSent) {
      try {
        var meta = sendToFacebookCAPI(data, eventID);
        metaSent = !!(meta && meta.ok);
        metaCode = (meta && meta.code) || 'UNKNOWN';
        if (metaSent) { appendAutoCourierNote_(sheet, row, 'CAPI_OK'); appendAutoCourierNote_(sheet, row, 'META_PURCHASE_SENT'); }
        if (typeof trackingLogMetaPurchase_ === 'function') trackingLogMetaPurchase_(orderId, eventID, data.Total, meta);
        else appendAutoCourierNote_(sheet, row, 'CAPI_FAIL:' + metaCode);
        if (!metaSent) capiPurchaseFailureAlert_(orderId, metaCode, meta && meta.message);
      } catch (metaErr) { metaCode = 'EXCEPTION'; appendAutoCourierNote_(sheet, row, 'CAPI_ERR:EXCEPTION'); }
    }
    if (!tiktokSent) {
      try {
        var tt = sendToTikTokCAPI(data, eventID);
        tiktokSent = !!(tt && tt.ok);
        tiktokCode = (tt && tt.code) || 'UNKNOWN';
        appendAutoCourierNote_(sheet, row, tiktokSent ? 'TIKTOK_PURCHASE_SENT' : 'TIKTOK_FAIL:' + tiktokCode);
      } catch (ttErr) { tiktokCode = 'EXCEPTION'; appendAutoCourierNote_(sheet, row, 'TIKTOK_ERR:EXCEPTION'); }
    }
    return { ok: metaSent && tiktokSent, code: metaSent && tiktokSent ? 'SENT' : 'PARTIAL_FAILURE', metaCode: metaCode, tiktokCode: tiktokCode, ga4Code: ga4Code };
  } finally { lock.releaseLock(); }
}

function steadfastSendActiveRow() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order') ||
    SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  var row = sheet.getActiveCell().getRow();
  if (row < 1) return;
  var vals = readOnlineOrderRows_(sheet, row, 1, 17)[0];
  var name = String(vals[1] || '').trim();
  var phone = normalizePhone_(vals[2]);
  var address = String(vals[5] || '').trim();
  var design = String(vals[6] || '').trim();
  var total = parseFloat(String(vals[7] || '0').replace(/[^\d.]/g, '')) || 0;
  var invoice = String(vals[8] || '').trim() || ('MA-ROW-' + row);
  var tracking = String(vals[10] || '').trim();

  if (!name || !phone || !address) {
    SpreadsheetApp.getUi().alert('নাম, ফোন, ঠিকানা খালি — row ' + row);
    return;
  }
  if (tracking) {
    SpreadsheetApp.getUi().alert('Tracking already exists: ' + tracking);
    return;
  }
  var advanceHold = customerRuleHold_(sheet, row, false);
  if (advanceHold) {
    SpreadsheetApp.getUi().alert(advanceHold);
    return;
  }
  if (address.length > 250) address = address.slice(0, 250);

  var payment = String(vals[14] || 'Cash On Delivery');
  var codAmount = courierCodAmount_(payment, total, readOrderAdvanceCell_(sheet, row));
  var slotItems = designTextToSlotItems_(design);
  var payload = {
    invoice: invoice.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40),
    recipient_name: name.slice(0, 100),
    recipient_phone: phone,
    recipient_address: address,
    cod_amount: codAmount,
    note: 'Muslim Abaya',
    item_description: buildCourierItemDescription_({
      design: design,
      sizeText: vals.orderSizeText_ || '',
      slotItems: slotItems,
      qty: parseInt(String(vals[3] || '0'), 10) || 0
    })
  };

  var res;
  try {
    res = steadfastPlaceOrder_(payload);
  } catch (apiErr) {
    SpreadsheetApp.getUi().alert(
      'Steadfast সংযোগ ব্যর্থ।\n\n' +
      'সম্ভাব্য কারণ: DNS/নেটওয়ার্ক সমস্যা বা API সার্ভার ডাউন।\n' +
      'Muslim Abaya → "Steadfast API URL fix করুন" চালিয়ে আবার চেষ্টা করুন।\n\n' +
      'Error: ' + String(apiErr && apiErr.message ? apiErr.message : apiErr)
    );
    return;
  }
  if (!res || !res.consignment) {
    SpreadsheetApp.getUi().alert(
      'Steadfast পার্সেল তৈরি হয়নি।\n\n' +
      'Response: ' + JSON.stringify(res).slice(0, 400) + '\n\n' +
      'Tips:\n' +
      '1) API Key/Secret ঠিক আছে কিনা দেখুন\n' +
      '2) "Steadfast API URL fix করুন" চালান\n' +
      '3) ১–২ মিনিট পরে আবার চেষ্টা করুন'
    );
    return;
  }
  var c = res.consignment;
  sheet.getRange(row, onlineOrderColumn_(sheet, 10), 1, 4).setValues([[
    'Shipped',
    c.tracking_code || '',
    c.consignment_id || '',
    normalizeSteadfastDeliveryStatus_(c.status || 'in_review')
  ]]);
  if (typeof waShippedNotifyRow_ === 'function') waShippedNotifyRow_(sheet, row);
  SpreadsheetApp.getUi().alert(
    'Steadfast-এ পার্সেল তৈরি হয়েছে!\n\nTracking: ' + (c.tracking_code || '—') +
      '\nConsignment: ' + (c.consignment_id || '—') +
      '\n\nSteadfast ড্যাশবোর্ডে In Review / Pending তালিকায় দেখুন।'
  );
}

function steadfastShowBalance() {
  try {
    selfHealSteadfastBaseUrl_();
    var res = steadfastApiRequest_('get', '/get_balance', null);
    var bal = res && (res.current_balance != null ? res.current_balance : res.balance);
    if (bal != null) {
      SpreadsheetApp.getUi().alert('Steadfast balance: ৳' + bal);
      return;
    }
    SpreadsheetApp.getUi().alert('Steadfast balance:\n' + JSON.stringify(res));
  } catch (err) {
    SpreadsheetApp.getUi().alert(
      'Steadfast Balance এখন দেখা যাচ্ছে না।\n\n' +
      'সম্ভাব্য কারণ: Steadfast API বন্ধ/নেটওয়ার্ক বা API Key ভুল।\n\n' +
      'যা করবেন:\n' +
      '1) Muslim Abaya → "Steadfast API URL fix করুন" (একবার)\n' +
      '2) URL = portal.packzy.com/api/v1 (Steadfast mirror)\n' +
      '3) Script properties → STEADFAST_API_KEY + STEADFAST_SECRET_KEY\n' +
      '4) ১–২ মিনিট পর আবার "balance দেখুন"\n\n' +
      'Error: ' + String(err && err.message ? err.message : err)
    );
  }
}

function handleSteadfastWebhookPost_(e) {
  var token = (e.parameter && e.parameter.token) || '';
  var expected = getSteadfastWebhookToken_();
  if (!expected || token !== expected) {
    return jsonOut_({ error: 'Unauthorized' });
  }
  var payload = {};
  try {
    payload = JSON.parse(e.postData.contents || '{}');
  } catch (err) {
    return jsonOut_({ error: 'Bad JSON' });
  }
  updateOrderFromSteadfastWebhook_(payload);
  return jsonOut_({ status: 'success' });
}

function updateOrderFromSteadfastWebhook_(payload) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
  if (!sheet) return;
  var match = findCourierTrackingOrder_(sheet, payload);
  if (!match) return;
  appendCourierTrackingEvent_(match.values, payload, 'webhook');
  var status = payload.status || payload.delivery_status || '';
  if (typeof status !== 'string' || !status) return;
  applySteadfastStatusToRow_(sheet, match.row, {
    tracking_code: payload.tracking_code || match.values[10] || '',
    consignment_id: payload.consignment_id || match.values[11] || '',
    delivery_status: status
  });
}

function getDistrictChargeMap_() {
  return { 'ঢাকা': opsDeliverySettings_().dhaka };
}

/** Delivery charge settings from Product Manager → Store settings (product-config.js, delivered in
 *  catalog-validation.json and checked against the site files by opsCatalog_). Defaults: 80 / 150 / 3. */
function opsDeliverySettings_() {
  var d = null;
  try { d = opsCatalog_().delivery; } catch (e) {}
  var num = function (v, def, max) { var n = parseInt(v, 10); return isFinite(n) && n >= 0 && n <= max ? n : def; };
  d = d || {};
  return { dhaka: num(d.dhaka, 80, 5000), outside: num(d.outside, 150, 5000), freeQty: num(d.freeQty, 3, 99) };
}

/** Delivery charge for a district (Bangla name) and number of pieces — same rule as the website (maDelivery). */
function opsDeliveryCharge_(district, qty) {
  var s = opsDeliverySettings_();
  if (!(qty > 0) || (s.freeQty > 0 && qty >= s.freeQty)) return 0;
  return String(district || '').trim() === 'ঢাকা' ? s.dhaka : s.outside;
}

/** True while the owner has switched Meta tracking off (admin → Meta Pixel Settings). Nothing goes to Meta then. */
function metaTrackingOff_() {
  try { return PropertiesService.getScriptProperties().getProperty('META_TRACKING') === 'off'; } catch (e) { return false; }
}

function getFacebookCapiConfig_() {
  var props = PropertiesService.getScriptProperties();
  var accessToken =
    props.getProperty('FB_ACCESS_TOKEN') ||
    props.getProperty('META_ACCESS_TOKEN') ||
    props.getProperty('FACEBOOK_ACCESS_TOKEN') ||
    '';

  // Canonical Muslim Abaya Meta Pixel, unless the owner chose another one on the admin
  // tracking page (TrackingStatus.gs → META_PIXEL_ID_ADMIN, the same ID the website uses).
  // Legacy Script Properties pixel IDs are still migrated to it.
  var pixelId = /^\d{10,20}$/.test(String(props.getProperty('META_PIXEL_ID_ADMIN') || '').trim())
    ? String(props.getProperty('META_PIXEL_ID_ADMIN')).trim()
    : '1141629002088045';
  var savedPixelId =
    props.getProperty('FB_PIXEL_ID') ||
    props.getProperty('META_PIXEL_ID') ||
    props.getProperty('PIXEL_ID') ||
    '';
  if (String(savedPixelId || '').trim() !== pixelId) {
    props.setProperty('FB_PIXEL_ID', pixelId);
  }

  return { accessToken: String(accessToken || '').trim(), pixelId: pixelId };
}

/**
 * Ops helper: set Meta CAPI keys via clasp run.
 * Example: clasp run setMetaCapiConfigForOps_ -p '["TOKEN","1141629002088045"]'
 */
function setMetaCapiConfigForOps_(accessToken, pixelId) {
  var token = String(accessToken || '').trim();
  var pixel = String(pixelId || '').trim();
  if (!token || !pixel) {
    return { ok: false, error: 'MISSING_ARGS' };
  }
  var props = PropertiesService.getScriptProperties();
  props.setProperty('FB_ACCESS_TOKEN', token);
  props.setProperty('FB_PIXEL_ID', pixel);
  return {
    ok: true,
    pixelId: pixel,
    tokenMask: token.length > 8 ? (token.slice(0, 4) + '...' + token.slice(-4)) : '****'
  };
}

/**
 * Sheet menu: paste a new Meta Conversions API token (the Script Properties page is read-only past 50
 * properties). The token is checked against the pixel first and only saved when Meta accepts it; then
 * sales from the last 6 days that Meta refused are sent again. The token is never shown or logged.
 */
function setMetaCapiTokenFromMenu() {
  var ui = SpreadsheetApp.getUi();
  var props = PropertiesService.getScriptProperties();
  var pixel = String(props.getProperty('FB_PIXEL_ID') || '').trim();
  if (!pixel) { ui.alert('FB_PIXEL_ID সেট করা নেই।'); return; }
  var res = ui.prompt('Meta Conversions API টোকেন',
    'Events Manager → ডেটাসেট ' + pixel + ' → Settings → Conversions API → Generate access token। টোকেনটা এখানে পেস্ট করুন:',
    ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  var token = String(res.getResponseText() || '').replace(/\s+/g, '');
  if (token.length < 50) { ui.alert('টোকেনটা পুরো আসেনি। আবার কপি করে চেষ্টা করুন।'); return; }
  var check = metaCapiTokenCheck_(token, pixel);
  if (!check.ok) { ui.alert('Meta টোকেনটা গ্রহণ করেনি, কিছু সেভ হয়নি।\n\n' + check.message); return; }
  props.setProperty('FB_ACCESS_TOKEN', token);
  var retried = retryRefusedMetaPurchases_();
  ui.alert('টোকেন সেভ হয়েছে (' + token.slice(0, 4) + '…' + token.slice(-4) + ')।\n\nগত ৬ দিনের আটকে থাকা বিক্রি আবার পাঠানো হয়েছে: ' +
    retried.sent + 'টি পৌঁছেছে, ' + retried.failed + 'টি এখনো ব্যর্থ।');
}

/** Checks the token the way it will be used: one test PageView posted to the pixel's events endpoint with a
 *  test_event_code, so it shows only under Events Manager → Test events and never counts as real data.
 *  A dataset (Conversions API) token cannot read the pixel object itself, so a plain GET is not a valid test. */
function metaCapiTokenCheck_(token, pixel) {
  var body = {
    data: JSON.stringify([{ event_name: 'PageView', event_time: Math.floor(Date.now() / 1000), action_source: 'system_generated',
      event_id: 'token_check_' + Date.now(), user_data: { external_id: [SHA256_Hash('token-check')] } }]),
    test_event_code: 'TOKENCHECK',
    access_token: token
  };
  var resp = UrlFetchApp.fetch('https://graph.facebook.com/v25.0/' + encodeURIComponent(pixel) + '/events',
    { method: 'post', payload: body, muteHttpExceptions: true });
  var code = resp.getResponseCode();
  if (code === 200) return { ok: true };
  var msg = '';
  try { msg = JSON.parse(resp.getContentText()).error.message || ''; } catch (e) { msg = 'HTTP ' + code; }
  return { ok: false, message: String(msg).slice(0, 300) };
}

/** Sales in a purchase status whose Meta Purchase was refused (CAPI_FAIL) and whose order ID day is within
 *  6 days are sent again once. Used right after a new token is saved. */
function retryRefusedMetaPurchases_() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
  var out = { sent: 0, failed: 0 };
  if (!sheet) return out;
  var last = lastOnlineOrderDataRow_(sheet);
  if (last < 2) return out;
  var rows = readOnlineOrderRows_(sheet, 2, last - 1, 17);
  for (var i = 0; i < rows.length; i++) {
    var notes = String(rows[i][16] || '');
    if (notes.indexOf('CAPI_FAIL') === -1 || notes.indexOf('META_PURCHASE_SENT') !== -1) continue;
    if (!isPurchaseStatus_(String(rows[i][9] || '').toLowerCase().trim())) continue;
    if (!scOrderIdIsRecent_(rows[i][8], 6)) continue;
    try {
      var r = maybeSendConfirmedPurchaseCapiForRow_(sheet, i + 2);
      if (r && r.metaCode === 'OK') out.sent++; else out.failed++;
    } catch (err) { out.failed++; }
  }
  return out;
}

function getMetaCapiConfigForOps_() {
  var cfg = getFacebookCapiConfig_();
  var token = String(cfg.accessToken || '');
  return {
    ok: !!(cfg.accessToken && cfg.pixelId),
    pixelId: cfg.pixelId || '',
    tokenMask: token ? (token.slice(0, 4) + '...' + token.slice(-4)) : ''
  };
}

/** Meta CAPI phone normalization: digits only, Bangladesh country code 880, valid mobile only. */
function metaNormalizePhoneForHash_(value) {
  var digits = String(value || '').replace(/[০-৯٠-٩]/g, function (digit) {
    var bangla = '০১২৩৪৫৬৭৮৯';
    var arabic = '٠١٢٣٤٥٦٧٨٩';
    var index = bangla.indexOf(digit);
    if (index < 0) index = arabic.indexOf(digit);
    return index < 0 ? '' : String(index);
  }).replace(/\D/g, '');
  if (digits.indexOf('00880') === 0) digits = digits.slice(2);
  if (digits.indexOf('880') === 0) {
    // Already in international country-code form.
  } else if (digits.indexOf('0') === 0 && digits.length === 11) {
    digits = '880' + digits.slice(1);
  } else if (digits.indexOf('1') === 0 && digits.length === 10) {
    digits = '880' + digits;
  }
  return /^8801[3-9]\d{8}$/.test(digits) ? digits : '';
}

/** Meta name matching uses lowercase, Unicode letters/numbers only, then SHA-256. */
function metaNormalizeNameForHash_(value) {
  var name = String(value || '').trim().toLowerCase();
  try { name = name.normalize('NFKC'); } catch (e) {}
  return name.replace(/[^\p{L}\p{N}]/gu, '');
}

function sendToFacebookCAPI(data, eventID, eventName) {
  if (metaTrackingOff_()) return { ok: false, code: 'TRACKING_OFF' };
  var cfg = getFacebookCapiConfig_();
  if (!cfg.accessToken || !cfg.pixelId) {
    return { ok: false, code: 'CONFIG_MISSING' };
  }

  var url = 'https://graph.facebook.com/v25.0/' + cfg.pixelId + '/events?access_token=' + cfg.accessToken;
  var cleanPhone = metaNormalizePhoneForHash_(data.Phone);
  var cleanEmail = String(data.Email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) cleanEmail = '';
  var cleanFbc = String(data.FBC || '').trim();
  var cleanFbp = String(data.FBP || '').trim();
  var cleanExternalId = String(data.ExternalID || '').trim().toLowerCase();
  var externalDigits = cleanExternalId.replace(/\D/g, '');
  if (cleanExternalId === cleanEmail || (cleanPhone &&
      (externalDigits === cleanPhone || externalDigits === '0' + cleanPhone.slice(3)))) cleanExternalId = '';
  // Click-to-WhatsApp ad click ID (see waStoreCtwaClid_/waRecallCtwaClid_, WhatsAppCatalogBot.gs):
  // when present, this order's conversation started from such an ad, and Meta requires a different
  // event shape (action_source "business_messaging" + messaging_channel) to credit it, rather than
  // the normal website-visit shape below.
  var cleanCtwaClid = String(data.CtwaClid || '').trim();
  var userAgent = String(data.ClientUserAgent || '').trim();
  var testEventCode = String(data.TestEventCode || '').trim();
  var userData = {};
  if (cleanPhone) userData.ph = [SHA256_Hash(cleanPhone)];
  if (cleanEmail) {
    userData.em = [SHA256_Hash(cleanEmail)];
  }
  var firstName = String(data.FirstName || '').trim();
  var lastName = String(data.LastName || '').trim();
  if (!firstName && !lastName) {
    var nameParts = String(data.Name || '').trim().split(/\s+/).filter(Boolean);
    firstName = nameParts.shift() || '';
    lastName = nameParts.join(' ');
  }
  firstName = metaNormalizeNameForHash_(firstName);
  lastName = metaNormalizeNameForHash_(lastName);
  if (firstName) userData.fn = [SHA256_Hash(firstName)];
  if (lastName) userData.ln = [SHA256_Hash(lastName)];
  if (cleanFbc) userData.fbc = cleanFbc;
  if (cleanFbp) userData.fbp = cleanFbp;
  if (cleanExternalId) userData.external_id = [SHA256_Hash(cleanExternalId)];
  if (cleanCtwaClid) userData.ctwa_clid = cleanCtwaClid;
  // Meta refuses (HTTP 400) a "website" event without the shopper's browser user agent. Orders typed in by
  // staff (Facebook page, Messenger, phone) have none, so they are reported as an offline sale ("other").
  var actionSource = cleanCtwaClid ? 'business_messaging' : (userAgent ? 'website' : 'other');
  var sourceUrl = '';
  if (actionSource === 'website') {
    // Keep query strings and product/page slugs out of Meta event URLs.
    sourceUrl = 'https://muslimabaya.com/checkout';
    if (userAgent) userData.client_user_agent = userAgent;
    var clientIp = cleanTrackingClientIp_(data.ClientIP);
    if (clientIp) userData.client_ip_address = clientIp;
  }
  var metaContents = Array.isArray(data.Contents) ? data.Contents : [];

  var eventEntry = {
    event_name: eventName || 'Purchase',
    event_time: Math.floor(Date.now() / 1000),
    event_id: eventID,
    action_source: actionSource,
    user_data: userData,
    custom_data: {
      currency: 'BDT',
      value: parseOrderValue_(data.Total),
      content_type: 'product'
    }
  };
  if (actionSource === 'business_messaging') eventEntry.messaging_channel = 'whatsapp';
  else if (actionSource === 'website') eventEntry.event_source_url = sourceUrl;
  var payload = { data: [eventEntry] };
  if (metaContents.length) {
    eventEntry.custom_data.contents = metaContents;
    eventEntry.custom_data.content_ids = metaContents.map(function (c) { return c.id; });
    eventEntry.custom_data.num_items = metaContents.reduce(function (n, c) { return n + c.quantity; }, 0);
  }
  if (testEventCode) payload.test_event_code = testEventCode;

  var res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  var body = String(res.getContentText() || '');
  var parsed = {};
  try { parsed = JSON.parse(body); } catch (jsonErr) {}
  if (code < 200 || code >= 300 || parsed.error || !(Number(parsed.events_received) > 0)) {
    // TEMPORARY DIAGNOSTIC (remove once the Meta Purchase CAPI failure is root-caused): the
    // Admin Note column truncates to 220 chars total, so Meta's actual error body never survives
    // there. Log the full response separately so the real reason (bad token, bad permission,
    // deprecated API version, etc.) can be read instead of just the bare HTTP code.
    logCapiDiagnostic_(eventID, code, body);
    return {
      ok: false,
      code: 'META_HTTP_' + String(code),
      message: body.slice(0, 200)
    };
  }
  return {
    ok: true,
    code: 'OK',
    eventsReceived: parsed && parsed.events_received != null ? parsed.events_received : '',
    fbtraceId: String((parsed && parsed.fbtrace_id) || ''),
    actionSource: actionSource,
    pixelId: cfg.pixelId,
    test: !!testEventCode
  };
}

/**
 * Tells the owner on Telegram when Meta refuses a sale's Purchase (expired or wrong token, wrong pixel,
 * Meta outage), so a broken setup is noticed the same day instead of weeks later in Ads Manager.
 * At most one message every 3 hours (script cache), so a long outage cannot flood the chat.
 * Never throws: an alert failure must never break the order update.
 */
var CAPI_FAIL_ALERT_CACHE_KEY_ = 'capi_purchase_fail_alert';
function capiPurchaseFailureAlert_(orderId, code, message) {
  try {
    var cache = CacheService.getScriptCache();
    if (cache.get(CAPI_FAIL_ALERT_CACHE_KEY_)) return false;
    cache.put(CAPI_FAIL_ALERT_CACHE_KEY_, '1', 3 * 3600);
    if (typeof sendTelegramText_ !== 'function') return false;
    var text = '⚠️ Muslim Abaya: Meta-তে Purchase পাঠানো যায়নি।\n' +
      'অর্ডার: ' + String(orderId || '') + '\nকোড: ' + String(code || '') + '\n' +
      'Meta বলেছে: ' + String(message || '').slice(0, 300) + '\n\n' +
      'সাধারণ কারণ: টোকেন বাতিল/মেয়াদ শেষ, বা ভুল পিক্সেলের টোকেন। Script Properties-এ FB_ACCESS_TOKEN ও FB_PIXEL_ID দেখুন। ' +
      'বিস্তারিত: অর্ডার শিটের "CAPI Debug Log" ট্যাব। ১৫ মিনিট পরপর স্বয়ংক্রিয়ভাবে আবার চেষ্টা হবে।';
    return !!(sendTelegramText_(text) || {}).ok;
  } catch (err) { return false; }
}

// TEMPORARY DIAGNOSTIC (see sendToFacebookCAPI above) — safe to delete along with that call once
// the root cause of the Meta CAPI 400s is found and fixed. Never throws; a logging failure must
// never break the real order-update/CAPI flow.
function logCapiDiagnostic_(eventID, httpCode, body) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName('CAPI Debug Log');
    if (!sh) {
      sh = ss.insertSheet('CAPI Debug Log');
      sh.getRange(1, 1, 1, 4).setValues([['Time', 'EventID', 'HTTP Code', 'Response Body']]);
      sh.setFrozenRows(1);
    }
    sh.appendRow([
      Utilities.formatDate(new Date(), 'Asia/Dhaka', 'yyyy-MM-dd HH:mm:ss'),
      String(eventID || ''),
      String(httpCode),
      String(body || '').slice(0, 1000)
    ]);
  } catch (err) {}
}

function getTikTokCapiConfig_() {
  var props = PropertiesService.getScriptProperties();
  var accessToken = props.getProperty('TIKTOK_ACCESS_TOKEN') || '';
  var pixelCode = props.getProperty('TIKTOK_PIXEL_ID') || props.getProperty('TIKTOK_PIXEL_CODE') || 'D6FK9GBC77UC649NNCP0';
  return { accessToken: String(accessToken || '').trim(), pixelCode: String(pixelCode || '').trim() };
}

function sendToTikTokCAPI(data, eventID, eventName) {
  var cfg = getTikTokCapiConfig_();
  if (!cfg.accessToken || !cfg.pixelCode) {
    return { ok: false, code: 'CONFIG_MISSING' };
  }
  var url = 'https://business-api.tiktok.com/open_api/v1.3/event/track/';
  var cleanPhone = String(data.Phone || '').replace(/[^0-9]/g, '');
  cleanPhone = normalizePhone_(cleanPhone);
  var e164Phone = /^01\d{9}$/.test(cleanPhone) ? ('+88' + cleanPhone) : '';
  var cleanEmail = String(data.Email || '').trim().toLowerCase();
  var sourceUrl = String(data.EventSourceUrl || '').trim();
  if (!/^https?:\/\//i.test(sourceUrl)) sourceUrl = 'https://muslimabaya.com/checkout';

  var user = {};
  if (e164Phone) user.phone_number = [SHA256_Hash(e164Phone)];
  if (cleanEmail && cleanEmail.indexOf('@') !== -1) user.email = [SHA256_Hash(cleanEmail)];

  var payload = {
    event_source: 'web',
    event_source_id: cfg.pixelCode,
    data: [{
      event: eventName || 'CompletePayment',
      event_time: Math.floor(Date.now() / 1000),
      event_id: eventID,
      user: user,
      page: { url: sourceUrl },
      properties: {
        content_type: 'product',
        currency: 'BDT',
        value: parseOrderValue_(data.Total),
        content_name: data.Design || ''
      }
    }]
  };
  var ttIp = cleanTrackingClientIp_(data.ClientIP);
  var ttUa = cleanTrackingClientUa_(data.ClientUserAgent);
  if (ttIp) user.ip = ttIp;
  if (ttUa) user.user_agent = ttUa;
  if (Array.isArray(data.Contents) && data.Contents.length) {
    payload.data[0].properties.contents = data.Contents.map(function (c) {
      var o = { content_id: c.id, quantity: c.quantity };
      if (c.item_price) o.price = c.item_price;
      return o;
    });
  }

  var res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'Access-Token': cfg.accessToken },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  var body = String(res.getContentText() || '');
  var parsed = {};
  try { parsed = JSON.parse(body); } catch (jsonErr) {}
  if (code < 200 || code >= 300 || !Object.prototype.hasOwnProperty.call(parsed, 'code') || Number(parsed.code) !== 0) {
    return { ok: false, code: 'TIKTOK_HTTP_' + String(code), message: body.slice(0, 200) };
  }
  return { ok: true, code: 'OK' };
}

function SHA256_Hash(input) {
  if (!input) return '';
  var rawHash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input);
  var txtHash = '';
  for (var i = 0; i < rawHash.length; i++) {
    var hashVal = rawHash[i];
    if (hashVal < 0) hashVal += 256;
    if (hashVal.toString(16).length === 1) txtHash += '0';
    txtHash += hashVal.toString(16);
  }
  return txtHash;
}

// ── Helpers + Auth ──

function jsonOut_(obj) {
  if (typeof adminActivityLog_ === 'function') {
    try { adminActivityLog_(obj); } catch (logErr) {}
  }
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function parseFormBody_(contents) {
  var out = {};
  String(contents || '').split('&').forEach(function (pair) {
    if (!pair) return;
    var idx = pair.indexOf('=');
    var rawKey = idx === -1 ? pair : pair.slice(0, idx);
    var rawVal = idx === -1 ? '' : pair.slice(idx + 1);
    out[decodeURIComponent(rawKey.replace(/\+/g, ' '))] = decodeURIComponent(rawVal.replace(/\+/g, ' '));
  });
  return out;
}

function getParams_(e) {
  var out = {};
  if (e && e.parameter) {
    Object.keys(e.parameter).forEach(function (k) {
      out[k] = String(e.parameter[k] || '').trim();
    });
  }
  if (e && e.postData && e.postData.contents) {
    var parsed = parseFormBody_(e.postData.contents);
    Object.keys(parsed).forEach(function (k) {
      if (!out[k]) out[k] = String(parsed[k] || '').trim();
    });
  }
  return out;
}

function appendOrderThanaToAddress_(address, thana) {
  var base = sanitizeCellText_(address, 400);
  var area = sanitizeCellText_(thana, 100);
  if (!area || base.toLowerCase().indexOf(area.toLowerCase()) !== -1) return base;
  var suffix = 'Thana/Upazila: ' + area;
  var maxBaseLength = Math.max(0, 400 - suffix.length - 2);
  base = base.slice(0, maxBaseLength).trim();
  return (base ? base + ', ' : '') + suffix;
}

function param_(e, key) {
  if (!e) return '';
  var params = getParams_(e);
  if (params[key]) return params[key];
  var lower = String(key).toLowerCase();
  var k;
  for (k in params) {
    if (Object.prototype.hasOwnProperty.call(params, k) && String(k).toLowerCase() === lower) {
      return params[k];
    }
  }
  return '';
}

function getAuthSecret_() {
  return PropertiesService.getScriptProperties().getProperty('AUTH_SECRET') || '';
}

// Fixed 10-minute windows: the counter key includes the window number, so a limit always lifts when the
// window ends. (Re-putting one key on every call used to restart its 10-minute expiry, so an admin panel
// that kept polling could stay blocked indefinitely.)
function windowRateLimit_(prefix, key, max) {
  var cache = CacheService.getScriptCache();
  var windowNo = Math.floor(Date.now() / 600000);
  var k = prefix + String(key || 'x').slice(0, 64) + '_' + windowNo;
  var n = parseInt(cache.get(k) || '0', 10);
  if (n >= max) throw new Error('RATE_LIMIT');
  cache.put(k, String(n + 1), 660);
}

function rateLimit_(key) {
  windowRateLimit_('rl_', key, 12);
}

function normalizePhone_(value) {
  var digits = String(value || '').replace(/[^\d]/g, '');
  if (digits.indexOf('880') === 0 && digits.length >= 12) digits = '0' + digits.substring(3);
  if (digits.length === 10 && digits.charAt(0) === '1') digits = '0' + digits;
  return digits;
}

function buildWhatsAppMessageForRow_(row) {
  var name = String(row[1] || '').trim();
  var orderId = String(row[8] || '').trim();
  var status = String(row[9] || '').trim();
  var total = String(row[7] || '').trim();
  var tracking = String(row[10] || '').trim();
  var consignment = String(row[11] || '').trim();
  var courierStatus = String(row[12] || '').trim();
  var greeting = name ? ('প্রিয় ' + name + ',') : 'প্রিয় গ্রাহক,';
  var lines = [greeting, ''];
  var st = status.toLowerCase();
  if (st.indexOf('cancel') !== -1) {
    lines.push('দুঃখিত, আপনার অর্ডারটি (ID: ' + orderId + ') বাতিল করা হয়েছে।');
    lines.push('কোনো প্রশ্ন থাকলে রিপ্লাই করুন।');
  } else if (st.indexOf('deliver') !== -1) {
    lines.push('আপনার অর্ডার (ID: ' + orderId + ') সফলভাবে ডেলিভারি সম্পন্ন হয়েছে। আমাদের সাথে থাকার জন্য ধন্যবাদ — Muslim Abaya।');
  } else if (consignment || courierStatus || tracking) {
    lines.push('আপনার অর্ডার (ID: ' + orderId + ') কুরিয়ারে পাঠানো হয়েছে।');
    if (tracking) lines.push('ট্র্যাকিং: ' + tracking);
    lines.push('মোট মূল্য: ৳' + total + ' (ক্যাশ অন ডেলিভারি)');
  } else if (st.indexOf('confirm') !== -1) {
    lines.push('আপনার অর্ডারটি (ID: ' + orderId + ') কনফার্ম করা হয়েছে। শীঘ্রই কুরিয়ারে পাঠানো হবে।');
    lines.push('মোট মূল্য: ৳' + total);
  } else {
    lines.push('আপনার অর্ডার (ID: ' + orderId + ') পেয়েছি, প্রসেস করা হচ্ছে।');
    lines.push('মোট মূল্য: ৳' + total);
  }
  lines.push('');
  lines.push('ধন্যবাদান্তে, Muslim Abaya');
  return lines.join('\n');
}

function openWhatsAppNotifyDialogActiveRow() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  if (sheet.getName() !== 'Online Order') {
    SpreadsheetApp.getUi().alert('এই ফিচারটা শুধু "Online Order" শিটে কাজ করে। ওই শিটের একটা রো সিলেক্ট করে আবার চেষ্টা করুন।');
    return;
  }
  var row = sheet.getActiveRange().getRow();
  if (row < 2) {
    SpreadsheetApp.getUi().alert('একটা অর্ডার রো সিলেক্ট করুন (হেডার রো নয়)।');
    return;
  }
  var values = readOnlineOrderRows_(sheet, row, 1, 17)[0];
  var phoneLocal = normalizePhone_(values[2]);
  if (!phoneLocal || phoneLocal.length < 10) {
    SpreadsheetApp.getUi().alert('এই রো-তে সঃকল ফোন নম্বর পাওয়া যায়নি।');
    return;
  }
  var intl = '880' + phoneLocal.replace(/^0/, '');
  var message = buildWhatsAppMessageForRow_(values);
  var waUrl = 'https://wa.me/' + intl + '?text=' + encodeURIComponent(message);
  var html = HtmlService.createHtmlOutput(
    '<div style="font-family:Arial,sans-serif;padding:16px;text-align:center;">' +
    '<p style="white-space:pre-wrap;text-align:left;background:#f5f5f5;padding:10px;border-radius:8px;font-size:13px;">' +
    message.replace(/</g,'&lt;') +
    '</p>' +
    '<a href="' + waUrl + '" target="_blank" style="display:inline-block;background:#25D366;color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none;font-weight:bold;">WhatsApp-এ পাঠান</a>' +
    '</div>'
  ).setWidth(380).setHeight(320);
  SpreadsheetApp.getUi().showModalDialog(html, 'WhatsApp মেসেজ পাঠান');
}

function normalizeEmail_(value) {
  return String(value || '').trim().toLowerCase();
}

/** Accounts made with Facebook without an email are stored under fb-<Facebook ID>@facebook.invalid. */
function isFacebookKey_(email) {
  return /@facebook\.invalid$/i.test(String(email || '').trim());
}

/** A session or reply as the browser may see it: the internal Facebook key becomes accountId, not an email. */
function publicSession_(v) {
  if (v && isFacebookKey_(v.email)) {
    v.accountId = String(v.email).split('@')[0];
    v.email = '';
  }
  return v;
}

function hashPassword_(password, salt) {
  salt = salt || Utilities.getUuid();
  var pepper = getAuthSecret_();
  var raw = salt + '|' + pepper + '|' + password;
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw, Utilities.Charset.UTF_8);
  return {
    hash: digest.map(function (b) {
      var v = b < 0 ? b + 256 : b;
      return (v < 16 ? '0' : '') + v.toString(16);
    }).join(''),
    salt: salt
  };
}

function verifyPassword_(password, salt, expectedHash) {
  if (!password || !salt || !expectedHash) return false;
  return hashPassword_(password, salt).hash === expectedHash;
}

function ensureSheet_(name, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  return sheet;
}

/**
 * Last row of the Online Order sheet that holds an actual order, judged by the
 * customer name (B) or phone (C) cells. Returns 1 when there are no orders.
 */
function lastOnlineOrderDataRow_(sheet) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return 1;
  var cells = sheet.getRange(2, 2, lastRow - 1, 2).getValues();
  for (var i = cells.length - 1; i >= 0; i--) {
    if (String(cells[i][0] || '').trim() || String(cells[i][1] || '').trim()) return i + 2;
  }
  return 1;
}

function appendRow_(sheet, values) {
  writeRowAt_(sheet, sheet.getLastRow() + 1, values);
}

function writeRowAt_(sheet, row, values) {
  for (var c = 0; c < values.length; c++) {
    var cell = sheet.getRange(row, c + 1);
    if (typeof values[c] === 'string' && /^0\d{10,}$/.test(values[c])) cell.setNumberFormat('@');
    cell.setValue(values[c]);
  }
}

function getCustomersSheet_() {
  return ensureSheet_('Customers', ['Email', 'Phone', 'Name', 'PasswordHash', 'Salt', 'Status', 'CreatedAt', 'UpdatedAt']);
}

function getSessionsSheet_() {
  var sheet = ensureSheet_('Sessions', ['Token', 'Email', 'Phone', 'Name', 'CreatedAt', 'ExpiresAt', 'Role']);
  if (!sheet.getRange(1, 7).getValue()) sheet.getRange(1, 7).setValue('Role');
  return sheet;
}

function getAdminsSheet_() {
  var sheet = ensureSheet_('Admins', ['Email', 'Phone', 'Name', 'PasswordHash', 'Salt', 'Status', 'CreatedAt', 'Role', 'UpdatedAt']);
  if (!sheet.getRange(1, 8).getValue()) sheet.getRange(1, 8).setValue('Role');
  if (!sheet.getRange(1, 9).getValue()) sheet.getRange(1, 9).setValue('UpdatedAt');
  return sheet;
}

function getAdminNotifyEmails_() {
  try {
    var data = getAdminsSheet_().getDataRange().getValues();
    var emails = [];
    for (var i = 1; i < data.length; i++) {
      var role = String(data[i][7] || 'admin').toLowerCase();
      var status = String(data[i][5] || '').toLowerCase();
      var email = String(data[i][0] || '').trim();
      if (role === 'admin' && status !== 'blocked' && email) emails.push(email);
    }
    if (!emails.length) {
      var fallback = Session.getEffectiveUser().getEmail();
      if (fallback) emails.push(fallback);
    }
    return emails;
  } catch (err) {
    return [];
  }
}

function findCustomerByEmail_(email) {
  var data = getCustomersSheet_().getDataRange().getValues();
  var target = normalizeEmail_(email);
  for (var i = 1; i < data.length; i++) {
    if (normalizeEmail_(data[i][0]) === target) {
      return { email: data[i][0], phone: data[i][1], name: data[i][2], hash: data[i][3], salt: data[i][4], status: data[i][5] };
    }
  }
  return null;
}

function findCustomerByPhone_(phone) {
  var data = getCustomersSheet_().getDataRange().getValues();
  var target = normalizePhone_(phone);
  for (var i = 1; i < data.length; i++) {
    if (normalizePhone_(data[i][1]) === target) {
      return { email: data[i][0], phone: data[i][1], name: data[i][2], hash: data[i][3], salt: data[i][4], status: data[i][5] };
    }
  }
  return null;
}

function createSession_(user, role) {
  role = role || 'customer';
  var token = Utilities.getUuid() + Utilities.getUuid();
  var expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  if (role === 'customer') expires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  // The owner's login does not run out (owner's choice, Dec 2026); it ends with Logout, "logout from all
  // devices" or a password reset. Staff keep 7 days.
  if (role === 'admin') expires = new Date(Date.UTC(2099, 11, 31));
  appendRow_(getSessionsSheet_(), [token, user.email, user.phone, user.name, new Date(), expires, role]);
  var out = {
    ok: true,
    token: token,
    email: user.email,
    phone: user.phone,
    name: user.name,
    expires: expires.getTime(),
    role: role
  };
  if (role === 'admin') {
    try {
      out.sheetUrl = SpreadsheetApp.getActiveSpreadsheet().getUrl();
      out.scriptUrl = 'https://script.google.com/home/projects/' + ScriptApp.getScriptId() + '/edit';
    } catch (err) {}
  }
  return publicSession_(out);
}

function registerUser_(e) {
  if (!getAuthSecret_()) {
    return { ok: false, error: 'AUTH_NOT_CONFIGURED', message: 'Apps Script এ AUTH_SECRET সেট করুন।' };
  }
  var name = param_(e, 'Name');
  var phone = normalizePhone_(param_(e, 'Phone'));
  var email = normalizeEmail_(param_(e, 'Email'));
  var password = param_(e, 'Password');
  if (!name || !phone || !email || !password) return { ok: false, error: 'MISSING_FIELDS', message: 'সব তথ্য পূরণ করুন।' };
  if (isFacebookKey_(email)) return { ok: false, error: 'INVALID_EMAIL', message: 'সঠিক ইমেইল দিন।' };
  if (password.length < 8) return { ok: false, error: 'WEAK_PASSWORD', message: 'পাসওয়ার্ড কমপক্ষে ৮ অক্ষর।' };
  if (findCustomerByEmail_(email)) return { ok: false, error: 'EMAIL_EXISTS', message: 'এই ইমেইলে ইতিমধ্যে অ্যাকাউন্ট আছে।' };
  if (findCustomerByPhone_(phone)) return { ok: false, error: 'PHONE_EXISTS', message: 'এই মোবাইলে ইতিমধ্যে অ্যাকাউন্ট আছে।' };
  var hashed = hashPassword_(password);
  appendRow_(getCustomersSheet_(), [email, phone, name, hashed.hash, hashed.salt, 'active', new Date(), new Date()]);
  return createSession_({ email: email, phone: phone, name: name }, 'customer');
}

function loginUser_(e) {
  if (!getAuthSecret_()) {
    return { ok: false, error: 'AUTH_NOT_CONFIGURED', message: 'Apps Script এ AUTH_SECRET সেট করুন।' };
  }
  var email = normalizeEmail_(param_(e, 'Email'));
  var phone = normalizePhone_(param_(e, 'Phone'));
  var login = param_(e, 'Login');
  if (!email && login.indexOf('@') !== -1) email = normalizeEmail_(login);
  if (!phone && login && login.indexOf('@') === -1) phone = normalizePhone_(login);
  var password = param_(e, 'Password');
  if ((!email && !phone) || !password) return { ok: false, error: 'MISSING_FIELDS', message: 'ইমেইল/মোবাইল ও পাসওয়ার্ড দিন।' };
  var user = email ? findCustomerByEmail_(email) : findCustomerByPhone_(phone);
  if (!user) return { ok: false, error: 'NOT_FOUND', message: 'অ্যাকাউন্ট পাওয়া যায়নি। Sign Up করুন।' };
  if (user.status === 'blocked') return { ok: false, error: 'BLOCKED', message: 'অ্যাকাউন্ট বন্ধ।' };
  if (!verifyPassword_(password, user.salt, user.hash)) return { ok: false, error: 'INVALID_PASSWORD', message: 'পাসওয়ার্ড ভুল।' };
  return createSession_({ email: user.email, phone: user.phone, name: user.name }, 'customer');
}

function findAdminByEmail_(email) {
  var data = getAdminsSheet_().getDataRange().getValues();
  var target = normalizeEmail_(email);
  for (var i = 1; i < data.length; i++) {
    if (normalizeEmail_(data[i][0]) === target) {
      return {
        row: i + 1,
        email: data[i][0],
        phone: data[i][1],
        name: data[i][2],
        hash: data[i][3],
        salt: data[i][4],
        status: data[i][5],
        role: String(data[i][7] || 'admin').toLowerCase(),
        staffRole: String(data[i][9] || '').trim()
      };
    }
  }
  return null;
}

function findAdminByPhone_(phone) {
  var data = getAdminsSheet_().getDataRange().getValues();
  var target = normalizePhone_(phone);
  for (var i = 1; i < data.length; i++) {
    if (normalizePhone_(data[i][1]) === target) {
      return {
        row: i + 1,
        email: data[i][0],
        phone: data[i][1],
        name: data[i][2],
        hash: data[i][3],
        salt: data[i][4],
        status: data[i][5],
        role: String(data[i][7] || 'admin').toLowerCase(),
        staffRole: String(data[i][9] || '').trim()
      };
    }
  }
  return null;
}

function loginAdmin_(e) {
  if (!getAuthSecret_()) {
    return { ok: false, error: 'AUTH_NOT_CONFIGURED', message: 'Apps Script এ AUTH_SECRET সেট করুন।' };
  }
  if (getAdminsSheet_().getLastRow() < 2) {
    return {
      ok: false,
      error: 'NO_ADMIN',
      message: 'অ্যাডমিন অ্যাকাউন্ট নেই। Sheet → Muslim Abaya → Admin account তৈরি (প্রথমবার)।'
    };
  }
  var email = normalizeEmail_(param_(e, 'Email'));
  var phone = normalizePhone_(param_(e, 'Phone'));
  var login = param_(e, 'Login');
  if (!email && login.indexOf('@') !== -1) email = normalizeEmail_(login);
  if (!phone && login && login.indexOf('@') === -1) phone = normalizePhone_(login);
  var password = param_(e, 'Password');
  if ((!email && !phone) || !password) {
    return { ok: false, error: 'MISSING_FIELDS', message: 'ইমেইল/মোবাইল ও পাসওয়ার্ড দিন।' };
  }
  rateLimit_('admin_' + (email || phone));
  var user = email ? findAdminByEmail_(email) : findAdminByPhone_(phone);
  if (!user) return { ok: false, error: 'NOT_FOUND', message: 'অ্যাডমিন অ্যাকাউন্ট পাওয়া যায়নি।' };
  if (String(user.status || '').trim().toLowerCase() === 'blocked') return { ok: false, error: 'BLOCKED', message: 'অ্যাকাউন্ট বন্ধ।' };
  if (!verifyPassword_(password, user.salt, user.hash)) {
    return { ok: false, error: 'INVALID_PASSWORD', message: 'পাসওয়ার্ড ভুল।' };
  }
  var role = String(user.role || 'admin').trim().toLowerCase() === 'staff' ? 'staff' : 'admin';
  var session = createSession_({ email: user.email, phone: user.phone, name: user.name }, role);
  applyStaffRole_(session, user);
  return session;
}

/**
 * Ends logins on the server, so a copied or forgotten login stops working too. all = every device of this
 * account; otherwise only the login that asked. Customer logins with the same email are not touched.
 */
function logoutAdmin_(e, all) {
  var token = String(param_(e, 'Token') || '');
  var v = verifyAdminSession_(token);
  if (!v.ok) return v;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, error: 'BUSY', message: 'সার্ভার ব্যস্ত। আবার চেষ্টা করুন।' };
  var removed = 0;
  try {
    var email = normalizeEmail_(v.email), phone = normalizePhone_(v.phone);
    var sessions = getSessionsSheet_(), rows = sessions.getDataRange().getValues();
    for (var i = rows.length - 1; i >= 1; i--) {
      var role = String(rows[i][6] || '');
      var mine = (role === 'admin' || role === 'staff') &&
        ((email && normalizeEmail_(rows[i][1]) === email) || (phone && normalizePhone_(rows[i][2]) === phone));
      if (String(rows[i][0]) === token || (all && mine)) { sessions.deleteRow(i + 1); removed++; }
    }
    SpreadsheetApp.flush();
    bumpAdminAuthGeneration_();
  } finally {
    lock.releaseLock();
  }
  return { ok: true, removed: removed };
}

function verifySession_(token) {
  if (!token) return { ok: false, error: 'NO_TOKEN' };
  var data = getSessionsSheet_().getDataRange().getValues();
  var now = Date.now();
  for (var i = data.length - 1; i >= 1; i--) {
    if (String(data[i][0]) !== token) continue;
    var expMs = data[i][5] instanceof Date ? data[i][5].getTime() : new Date(data[i][5]).getTime();
    if (expMs && now > expMs) return { ok: false, error: 'EXPIRED' };
    var role = data[i][6] ? String(data[i][6]) : 'customer';
    return {
      ok: true,
      token: token,
      email: data[i][1],
      phone: data[i][2],
      name: data[i][3],
      expires: expMs,
      role: role
    };
  }
  return { ok: false, error: 'INVALID_TOKEN' };
}

/**
 * Admin check with a 60-second cache. Every panel request used to read the whole Sessions and
 * Admins sheets; a successful result is now reused briefly. The key is a hash of the token plus a
 * generation number that staff changes bump, so blocking/removing staff applies immediately.
 * Expiry is re-checked on every hit. Failures are never cached.
 */
var ADMIN_AUTH_CACHE_SECONDS_ = 60;
function adminAuthCacheKey_(token) {
  var gen = PropertiesService.getScriptProperties().getProperty('ADMIN_AUTH_GEN') || '0';
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(token));
  var hex = digest.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('').slice(0, 32);
  return 'adm_auth_' + gen + '_' + hex;
}
function bumpAdminAuthGeneration_() {
  try { PropertiesService.getScriptProperties().setProperty('ADMIN_AUTH_GEN', String(Date.now())); } catch (err) {}
}
function verifyAdminSession_(token) {
  var v = verifyAdminSessionCached_(token);
  // A staff account with a custom role is refused any request its role does not allow.
  var denied = staffRoleGate_(adminCurrentRequestType_, v);
  return denied || v;
}

function verifyAdminSessionCached_(token) {
  if (!token) return verifyAdminSessionUncached_(token);
  var cache = null, key = '';
  try { cache = CacheService.getScriptCache(); key = adminAuthCacheKey_(token); } catch (cacheErr) { cache = null; }
  if (cache) {
    try {
      var hit = cache.get(key);
      if (hit) {
        var cachedV = JSON.parse(hit);
        if (cachedV && cachedV.ok && (!cachedV.expires || Date.now() < cachedV.expires)) return cachedV;
      }
    } catch (readErr) {}
  }
  var v = verifyAdminSessionUncached_(token);
  if (cache && v && v.ok) {
    try { cache.put(key, JSON.stringify(v), ADMIN_AUTH_CACHE_SECONDS_); } catch (putErr) {}
  }
  return v;
}

function verifyAdminSessionUncached_(token) {
  var v = verifySession_(token);
  if (!v.ok) return v;
  if (v.role !== 'admin' && v.role !== 'staff') return { ok: false, error: 'NOT_ADMIN', message: 'অ্যাডমিন লগইন প্রয়োজন।' };
  var current = v.email ? findAdminByEmail_(v.email) : null;
  if (!current && v.phone) current = findAdminByPhone_(v.phone);
  if (!current) return { ok: false, error: 'NOT_ADMIN', message: 'অ্যাডমিন অ্যাকাউন্ট আর সক্রিয় নেই।' };
  if (String(current.status || '').trim().toLowerCase() === 'blocked') {
    return { ok: false, error: 'BLOCKED', message: 'অ্যাডমিন অ্যাকাউন্ট বন্ধ।' };
  }
  var currentRole = String(current.role || 'admin').trim().toLowerCase() === 'staff' ? 'staff' : 'admin';
  if (currentRole !== v.role) return { ok: false, error: 'NOT_ADMIN', message: 'অ্যাডমিন ভূমিকা পরিবর্তিত হয়েছে—আবার লগ ইন করুন।' };
  v.email = current.email;
  v.phone = current.phone;
  v.name = current.name;
  v.isOwner = (v.role === 'admin');
  applyStaffRole_(v, current);
  try {
    if (v.isOwner) {
      v.sheetUrl = SpreadsheetApp.getActiveSpreadsheet().getUrl();
      v.scriptUrl = 'https://script.google.com/home/projects/' + ScriptApp.getScriptId() + '/edit';
    }
  } catch (err) {}
  return v;
}

// Adds the custom role (if any) to a verified staff session: staffRole, staffRoleName, permissions.
// A role that was assigned but no longer exists leaves the account with no permissions (fail closed).
function applyStaffRole_(v, account) {
  if (!v || v.role !== 'staff') return v;
  var roleId = String((account && account.staffRole) || '').trim();
  if (!roleId) return v;
  var role = staffRoleById_(roleId);
  v.staffRole = roleId;
  v.staffRoleName = role ? role.name : '';
  v.permissions = role ? role.permissions.slice() : [];
  return v;
}

function requireOwnerAdmin_(v) {
  if (requireAdminPermission_(v, 'admin.owner_actions')) {
    return { ok: false, error: 'OWNER_ONLY', message: 'শুধুমাত্র মূল অ্যাডমিন এই কাজটি করতে পারবেন।' };
  }
  return null;
}

function listAdminOrders_(e) {
  var token = param_(e, 'Token');
  var v = verifyAdminSession_(token);
  if (!v.ok) return v;
  var limit = parseInt(param_(e, 'Limit'), 10) || 80;
  if (limit < 1) limit = 1;
  if (limit > 200) limit = 200;
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
  if (!sheet) return { ok: false, error: 'NO_SHEET', message: 'Online Order শীট পাওয়া যায়নি।' };
  var data = readOnlineOrderRows_(sheet);
  var orders = [];
  var i;
  for (i = data.length - 1; i >= 1 && orders.length < limit; i--) {
    var r = data[i];
    if (!r[1] && !r[2]) continue;
    orders.push({
      time: formatCell_(r[0]),
      name: String(r[1] || ''),
      phone: String(r[2] || ''),
      qty: r[3],
      charge: r[4],
      address: String(r[5] || ''),
      design: String(r[6] || ''),
      size: String(r.orderSizeText_ || ''),
      total: String(r[7] || ''),
      orderId: String(r[8] || ''),
      status: String(r[9] || 'Pending'),
      tracking: String(r[10] || ''),
      consignmentId: String(r[11] || ''),
      courierStatus: String(r[12] || ''),
      district: String(r[13] || ''),
      payment: String(r[14] || ''),
      txn: String(r[15] || ''),
      notes: String(r[16] || '')
    });
  }
  return {
    ok: true,
    orders: orders,
    count: orders.length,
    sheetUrl: v.sheetUrl,
    scriptUrl: v.scriptUrl
  };
}

function getAdminTodayStats_(e) {
  var token = param_(e, 'Token');
  var v = verifyAdminSession_(token);
  if (!v.ok) return v;
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
  if (!sheet) return { ok: false, error: 'NO_SHEET', message: 'Online Order শীট পাওয়া যায়নি।' };

  var data = readOnlineOrderRows_(sheet);
  var todayKey = Utilities.formatDate(new Date(), 'GMT+6', 'yyyy-MM-dd');
  var todayCount = 0;
  var courierCount = 0;
  var i;
  for (i = 1; i < data.length; i++) {
    var r = data[i];
    if (!r[1] && !r[2]) continue;
    var rowDay = dayKeyFromCell_(r[0]);
    if (rowDay !== todayKey) continue;
    todayCount++;
    if (String(r[10] || '').trim() || String(r[11] || '').trim()) courierCount++;
  }
  return {
    ok: true,
    todayCount: todayCount,
    courierCount: courierCount,
    autoCourier: isAutoCourierEnabled_(),
    autoCourierMode: getAutoCourierMode_(),
    note: getAutoCourierStatusNote_()
  };
}

// ===== Stock / Inventory tracking =====
function ensureStockSheet_() {
  return ensureSheet_('Stock', ['Product ID', 'Product Name', 'Qty', 'Updated At']);
}

function sendDailySummaryEmail_() {
  var result = { email: false, telegram: false };
  try {
    var emails = getAdminNotifyEmails_();
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
    if (!sheet) return;
    var data = readOnlineOrderRows_(sheet);
    var yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    var yKey = Utilities.formatDate(yesterday, 'GMT+6', 'yyyy-MM-dd');
    var orders = 0, revenue = 0, pending = 0, delivered = 0, cancelled = 0, fake = 0;
    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      if (typeof admIsTestOrderDataRow_ === 'function' && admIsTestOrderDataRow_(r)) continue;
      var dk = dayKeyFromCell_(r[0]);
      if (dk !== yKey) continue;
      var status = String(r[9] || '').trim().toLowerCase();
      if (status === 'fake' || status === 'fraud') { fake++; continue; }
      orders++;
      // The same rule as the dashboard: a cancelled or returned order is an order, not a sale.
      if (/cancel|return|refund|বাতিল|ফেরত/.test(status)) { cancelled++; continue; }
      revenue += parseSignedOrderAmount_(r[7]);
      if (!status || status.indexOf('pending') !== -1 || status === 'no response') pending++;
      if (status.indexOf('deliver') !== -1) delivered++;
    }
    var body = 'গতকালের (' + yKey + ') সেলস সামারি:\n\n' +
      '📦 মোট অর্ডার: ' + orders + '\n' +
      '💰 মোট বিক্রি: ৳' + revenue.toLocaleString('en-US') + '\n' +
      '⏳ Pending অর্ডার: ' + pending + '\n' +
      '✅ Delivered অর্ডার: ' + delivered + '\n' +
      (cancelled ? '❌ বাতিল/ফেরত: ' + cancelled + ' (বিক্রিতে ধরা হয়নি)\n' : '') +
      (fake ? '🚫 Fake: ' + fake + ' (অর্ডার ও বিক্রিতে ধরা হয়নি)\n' : '') + '\n' +
      'বিস্তারিত দেখতে Admin Dashboard এ যান।';
    var stuck = [];
    try { stuck = findStuckOrders_(data, Date.now()); } catch (stuckErr) {}
    if (stuck.length) {
      body += '\n\n⚠ নজর দেওয়া দরকার (' + stuck.length + 'টি):\n' + stuck.slice(0, 15).map(function (s) {
        return '• ' + s.orderId + ' (৳' + s.total + ') — ' + s.why;
      }).join('\n') + (stuck.length > 15 ? '\n…আরও ' + (stuck.length - 15) + 'টি' : '') +
      '\n\nঅর্ডার প্যানেলে Order ID দিয়ে খুঁজুন।';
    }
    result.stuck = stuck.length;
    try {
      var low = dailySummaryLowStock_();
      if (low.length) {
        body += '\n\n📉 স্টক কম / শেষ (' + low.length + 'টি):\n' + low.slice(0, 10).map(function (x) {
          return '• ' + x.name + (x.variant ? ' (' + x.variant + ')' : '') + ' — ' + (x.available <= 0 ? 'শেষ' : x.available + 'টি বাকি');
        }).join('\n') + (low.length > 10 ? '\n…আরও ' + (low.length - 10) + 'টি' : '');
      }
      result.lowStock = low.length;
    } catch (lowErr) {}
    var subject = '📊 গতকালের সেলস সামারি — ' + yKey;
    if (emails.length) {
      try { MailApp.sendEmail({ to: emails.join(','), subject: subject, body: body }); result.email = true; }
      catch (mailErr) { result.emailError = String(mailErr && mailErr.message || mailErr); }
    }
    if (typeof sendTelegramText_ === 'function') {
      var tg = sendTelegramText_(subject + '\n\n' + body);
      result.telegram = tg.ok;
      if (tg.error) result.telegramError = tg.error;
    }
  } catch (err) { result.error = String(err && err.message || err); }
  console.log('DAILY_SUMMARY ' + JSON.stringify(result));
  return result;
}

/**
 * Orders that look forgotten (last 90 days only, so very old legacy rows don't repeat every day):
 *  - Pending/Confirmed for 3+ days and never sent to the courier
 *  - sent to the courier 10+ days ago and the courier still has no final status
 */
var STUCK_WINDOW_DAYS_ = 90, STUCK_UNSENT_DAYS_ = 3, STUCK_COURIER_DAYS_ = 10;
function findStuckOrders_(data, nowMs) {
  var today = Utilities.formatDate(new Date(nowMs), 'GMT+6', 'yyyy-MM-dd');
  function daysSince(key) { return Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(key + 'T00:00:00Z')) / 86400000); }
  var out = [];
  for (var i = 1; i < data.length; i++) {
    var r = data[i], id = String(r[8] || '').trim();
    var key = dayKeyFromCell_(r[0]);
    if (!id || !key || !/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
    var age = daysSince(key);
    if (age < 0 || age > STUCK_WINDOW_DAYS_) continue;
    var st = String(r[9] || 'Pending').toLowerCase().trim();
    var courier = String(r[12] || '').toLowerCase().trim();
    var sent = !!(String(r[10] || '').trim() || String(r[11] || '').trim());
    var total = parseSignedOrderAmount_(r[7]);
    if ((st === 'pending' || st === 'no response' || st === 'confirmed' || st === 'processing') && !sent && age >= STUCK_UNSENT_DAYS_) {
      out.push({ orderId: id, total: total, age: age, why: age + ' দিন ধরে ' + (st === 'pending' ? 'Pending' : st === 'no response' ? 'No Response' : (st === 'processing' ? 'Processing' : 'Confirmed')) + ', কুরিয়ারে পাঠানো হয়নি' });
    } else if (/partial/.test(courier) && st === 'shipped') {
      out.push({ orderId: id, total: total, age: age, why: 'আংশিক ডেলিভারি — কাস্টমার কী রেখেছে ও কত টাকা দিয়েছে তা Courier → Returned parcels-এ বসান' });
    } else if (sent && age >= STUCK_COURIER_DAYS_ && !/^(delivered|partial_delivered|cancelled)$/.test(courier) && st !== 'cancelled' && st !== 'fake') {
      out.push({ orderId: id, total: total, age: age, why: age + ' দিন আগে কুরিয়ারে গেছে, Steadfast স্ট্যাটাস এখনো "' + (courier || 'নেই') + '"' });
    }
  }
  return out.sort(function (a, b) { return b.age - a.age; });
}

/** Tracked stock variants at or below their low-stock threshold (same rule as the dashboard). */
function dailySummaryLowStock_() {
  var out = [];
  var rows = ensureStockVariantsSheet_().getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!(String(r[4]).toUpperCase() === 'TRUE' || r[4] === true)) continue;
    var available = Number(r[5]) || 0;
    var threshold = (r[7] === '' || r[7] === null || typeof r[7] === 'undefined') ? STOCK_LOW_DEFAULT_THRESHOLD_ : Number(r[7]);
    if (available <= threshold) out.push({ name: String(r[1] || r[0] || ''), variant: String(r[3] || ''), available: available });
  }
  return out.sort(function (a, b) { return a.available - b.available; });
}

function installDailySummaryTrigger_() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'sendDailySummaryEmail_') ScriptApp.deleteTrigger(triggers[i]);
  }
  ScriptApp.newTrigger('sendDailySummaryEmail_').timeBased().atHour(8).everyDays(1).inTimezone('Asia/Dhaka').create();
}

// Turns the daily 8am sales-summary email off. Safe to leave off: nothing self-heals this trigger back on.
function disableDailySummaryTrigger_() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'sendDailySummaryEmail_') ScriptApp.deleteTrigger(triggers[i]);
  }
}

function listAdminStaff_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var data = getAdminsSheet_().getDataRange().getValues();
  var items = [];
  for (var i = 1; i < data.length; i++) {
    var r = data[i];
    if (!r[0] && !r[1]) continue;
    var role = String(r[7] || 'admin').toLowerCase();
    if (role !== 'staff') continue;
    items.push({ email: String(r[0] || ''), phone: String(r[1] || ''), name: String(r[2] || ''), status: String(r[5] || 'active'), staffRole: String(r[9] || '').trim() });
  }
  return { ok: true, items: items, roles: readStaffRoles_(), permissions: STAFF_PERMISSIONS_.map(function (p) { return { key: p.key, label: p.label }; }) };
}

function saveAdminStaff_(e) {
  if (typeof bumpAdminAuthGeneration_ === 'function') bumpAdminAuthGeneration_();
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var email = normalizeEmail_(param_(e, 'Email'));
  var phone = normalizePhone_(param_(e, 'Phone'));
  var name = String(param_(e, 'Name') || '').trim();
  var password = String(param_(e, 'Password') || '');
  if (!email && !phone) return { ok: false, error: 'MISSING_LOGIN', message: 'ইমেইল বা ফোন দিন।' };
  if (!name) return { ok: false, error: 'MISSING_NAME', message: 'স্টাফের নাম দিন।' };
  if (!password || password.length < 6) return { ok: false, error: 'WEAK_PASSWORD', message: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' };
  var sheet = getAdminsSheet_();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return { ok: false, error: 'BUSY', message: 'স্টাফ তালিকা ব্যস্ত—আবার চেষ্টা করুন।' };
  try {
    var data = sheet.getDataRange().getValues();
    var emailRow = 0, phoneRow = 0;
    for (var i = 1; i < data.length; i++) {
      var rowEmail = normalizeEmail_(data[i][0]);
      var rowPhone = normalizePhone_(data[i][1]);
      if (email && rowEmail === email) emailRow = i + 1;
      if (phone && rowPhone === phone) phoneRow = i + 1;
    }
    if (emailRow && phoneRow && emailRow !== phoneRow) {
      return { ok: false, error: 'IDENTIFIER_CONFLICT', message: 'ইমেইল ও ফোন আলাদা অ্যাকাউন্টে ব্যবহৃত—তথ্য যাচাই করুন।' };
    }
    var existingRow = emailRow || phoneRow;
    if (existingRow) {
      var role = String(data[existingRow - 1][7] || 'admin').trim().toLowerCase();
      if (role !== 'staff') {
        return { ok: false, error: 'ACCOUNT_CONFLICT', message: 'এই ইমেইল/ফোন ইতিমধ্যে অ্যাডমিন অ্যাকাউন্টে ব্যবহৃত।' };
      }
    }
    var hp = hashPassword_(password);
    var now = new Date();
    if (existingRow) {
      if (email) sheet.getRange(existingRow, 1).setValue(email);
      if (phone) sheet.getRange(existingRow, 2).setValue(phone);
      sheet.getRange(existingRow, 3).setValue(name);
      sheet.getRange(existingRow, 4).setValue(hp.hash);
      sheet.getRange(existingRow, 5).setValue(hp.salt);
      sheet.getRange(existingRow, 6).setValue('active');
      sheet.getRange(existingRow, 8).setValue('staff');
      sheet.getRange(existingRow, 9).setValue(now);
    } else {
      appendRow_(sheet, [email || '', phone || '', name, hp.hash, hp.salt, 'active', now, 'staff', now]);
    }
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function deleteAdminStaff_(e) {
  if (typeof bumpAdminAuthGeneration_ === 'function') bumpAdminAuthGeneration_();
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var email = normalizeEmail_(param_(e, 'Email'));
  var phone = normalizePhone_(param_(e, 'Phone'));
  var existing = email ? findAdminByEmail_(email) : findAdminByPhone_(phone);
  if (!existing) return { ok: false, error: 'NOT_FOUND' };
  if (String(existing.role || '').toLowerCase() !== 'staff') return { ok: false, error: 'NOT_STAFF', message: 'শুধু স্টাফ অ্যাকাউন্ট মোছা যাবে।' };
  getAdminsSheet_().getRange(existing.row, 6).setValue('blocked');
  return { ok: true };
}

function getAdminStock_(e) {
  var token = param_(e, 'Token');
  var v = verifyAdminSession_(token);
  if (!v.ok) return v;
  var sheet = ensureStockSheet_();
  var data = sheet.getDataRange().getValues();
  var items = [];
  var i;
  for (i = 1; i < data.length; i++) {
    var r = data[i];
    if (!r[0]) continue;
    items.push({
      productId: String(r[0]),
      productName: String(r[1] || ''),
      qty: Number(r[2]) || 0,
      updatedAt: formatCell_(r[3])
    });
  }
  return { ok: true, items: items, count: items.length };
}

function findStockRow_(sheet, productId) {
  var data = sheet.getDataRange().getValues();
  var i;
  for (i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim() === String(productId).trim()) return i + 1;
  }
  return -1;
}

function setAdminStock_(e) {
  var token = param_(e, 'Token');
  var v = verifyAdminSession_(token);
  if (!v.ok) return v;
  var productId = String(param_(e, 'ProductId') || '').trim();
  if (!productId) return { ok: false, error: 'MISSING_ID', message: 'Product ID প্রয়োজন।' };
  var productName = String(param_(e, 'ProductName') || '').trim();
  var qty = parseInt(param_(e, 'Qty'), 10);
  if (isNaN(qty) || qty < 0) return { ok: false, error: 'INVALID_QTY', message: 'সঠিক Qty দিন।' };
  var sheet = ensureStockSheet_();
  var row = findStockRow_(sheet, productId);
  var now = new Date();
  var oldQty = 0;
  if (row === -1) {
    appendRow_(sheet, [productId, productName, qty, now]);
  } else {
    oldQty = Number(sheet.getRange(row, 3).getValue()) || 0;
    sheet.getRange(row, 3).setValue(qty);
    sheet.getRange(row, 4).setValue(now);
    if (productName) sheet.getRange(row, 2).setValue(productName);
  }
  if (oldQty <= 0 && qty > 0) {
    try { notifyBackInStockWaitlist_(productId); } catch (nErr) {}
  }
  if (qty > 0 && qty <= 5 && oldQty > 5) {
    try {
      var lowStockEmails = getAdminNotifyEmails_();
      if (lowStockEmails.length) {
        MailApp.sendEmail({
          to: lowStockEmails.join(','),
          subject: '⚠️ কম স্টক সতর্কতা: ' + (productName || productId),
          body: (productName || productId) + ' (' + productId + ') এর স্টক মাত্র ' + qty + ' পিস বাকি আছে। এখনই পুনরায় স্টক করার কথা ভাবুন।\n\nAdmin Panel: স্টক ও অ্যানালিটিক্স পেজ থেকে আপডেট করুন।'
        });
      }
    } catch (mErr) {}
  }
  return { ok: true, productId: productId, qty: qty };
}

function decrementStockForOrder_(cartItems) {
  if (!cartItems || !cartItems.length) return;
  try {
    var sheet = ensureStockSheet_();
    var data = sheet.getDataRange().getValues();
    var idxMap = {};
    var i;
    for (i = 1; i < data.length; i++) {
      var id = String(data[i][0]).trim();
      if (id) idxMap[id] = i + 1;
    }
    cartItems.forEach(function (item) {
      var id = String((item && item.id) || '').trim();
      if (!id) return;
      var qty = parseInt(item.qty, 10) || 0;
      if (qty <= 0) return;
      var row = idxMap[id];
      if (!row) return;
      var current = Number(sheet.getRange(row, 3).getValue()) || 0;
      var next = Math.max(0, current - qty);
      sheet.getRange(row, 3).setValue(next);
      sheet.getRange(row, 4).setValue(new Date());
    });
  } catch (stockErr) {
    // stock tracking must never break order placement
  }
}

// ===== Analytics =====
function getAdminAnalytics_(e) {
  var token = param_(e, 'Token');
  var v = verifyAdminSession_(token);
  if (!v.ok) return v;
  var days = parseInt(param_(e, 'Days'), 10) || 30;
  if (days < 1) days = 1;
  if (days > 365) days = 365;
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
  if (!sheet) return { ok: false, error: 'NO_SHEET', message: 'Online Order শীট পাওয়া যায়নি।' };
  var data = readOnlineOrderRows_(sheet);

  var cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - days);
  var cutoffKey = Utilities.formatDate(cutoffDate, 'GMT+6', 'yyyy-MM-dd');

  var prevCutoffDate = new Date();
  prevCutoffDate.setDate(prevCutoffDate.getDate() - days * 2);
  var prevCutoffKey = Utilities.formatDate(prevCutoffDate, 'GMT+6', 'yyyy-MM-dd');

  // প্রথমে পুরো শীট স্ক্যান করে প্রতিটি ফোন নাম্বারের প্রথম অর্ডারের তারিখ বের করা (new vs returning নির্ণয়ের জন্য)
  var firstOrderDate = {};
  var i;
  for (i = 1; i < data.length; i++) {
    var rr = data[i];
    var phoneKey = String(rr[2] || '').trim();
    if (!phoneKey) continue;
    var dk = dayKeyFromCell_(rr[0]);
    if (!dk) continue;
    if (!firstOrderDate[phoneKey] || dk < firstOrderDate[phoneKey]) firstOrderDate[phoneKey] = dk;
  }

  function summarize(fromKey, toKeyExclusive) {
    var byDay = {};
    var byProduct = {};
    var courierStatusBreakdown = {};
    var totalRevenue = 0;
    var totalOrders = 0;
    var courierOrders = 0;
    var newCustomers = 0;
    var returningCustomers = 0;
    var j;
    for (j = 1; j < data.length; j++) {
      var r = data[j];
      if (!r[1] && !r[2]) continue;
      var dayKey = dayKeyFromCell_(r[0]);
      if (!dayKey || dayKey < fromKey || (toKeyExclusive && dayKey >= toKeyExclusive)) continue;

      var total = parseSignedOrderAmount_(r[7]);
      totalOrders++;
      totalRevenue += total;
      if (String(r[10] || '').trim() || String(r[11] || '').trim()) courierOrders++;

      var cStatus = String(r[12] || '').trim() || 'অজানা';
      courierStatusBreakdown[cStatus] = (courierStatusBreakdown[cStatus] || 0) + 1;

      var phoneKey2 = String(r[2] || '').trim();
      if (phoneKey2 && firstOrderDate[phoneKey2] === dayKey) newCustomers++;
      else if (phoneKey2) returningCustomers++;

      if (!byDay[dayKey]) byDay[dayKey] = { date: dayKey, revenue: 0, orders: 0 };
      byDay[dayKey].revenue += total;
      byDay[dayKey].orders++;

      var cartJsonCell = String(r[32] || '').trim();
      var items = [];
      if (cartJsonCell) {
        try { items = JSON.parse(cartJsonCell); } catch (pe) { items = []; }
      }
      if (items && items.length) {
        items.forEach(function (it) {
          var key = it.id || it.name;
          if (!key) return;
          if (!byProduct[key]) byProduct[key] = { id: it.id || '', name: it.name || key, qty: 0, revenue: 0 };
          byProduct[key].qty += parseInt(it.qty, 10) || 0;
          byProduct[key].revenue += (parseFloat(it.price) || 0) * (parseInt(it.qty, 10) || 0);
        });
      } else {
        var design = String(r[6] || '');
        design.split(/\n/).forEach(function (line) {
          var nameOnly = stripOrderLineToProductName_(line);
          if (!nameOnly) return;
          if (!byProduct[nameOnly]) byProduct[nameOnly] = { id: '', name: nameOnly, qty: 0, revenue: 0, approx: true };
          byProduct[nameOnly].qty += 1;
        });
      }
    }
    return {
      totalOrders: totalOrders,
      totalRevenue: totalRevenue,
      courierOrders: courierOrders,
      newCustomers: newCustomers,
      returningCustomers: returningCustomers,
      courierStatusBreakdown: courierStatusBreakdown,
      byDay: byDay,
      byProduct: byProduct
    };
  }

  var current = summarize(cutoffKey, null);
  var previous = summarize(prevCutoffKey, cutoffKey);

  var dayList = Object.keys(current.byDay).map(function (k) { return current.byDay[k]; }).sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
  var allProductsSorted = Object.keys(current.byProduct).map(function (k) { return current.byProduct[k]; }).sort(function (a, b) { return b.qty - a.qty; });
  var productList = allProductsSorted.slice(0, 20);
  var bottomProductList = allProductsSorted.filter(function (p) { return p.qty > 0; }).slice(-10).reverse();

  return {
    ok: true,
    rangeDays: days,
    totalOrders: current.totalOrders,
    totalRevenue: current.totalRevenue,
    avgOrderValue: current.totalOrders ? Math.round((current.totalRevenue / current.totalOrders) * 100) / 100 : 0,
    courierOrders: current.courierOrders,
    newCustomers: current.newCustomers,
    returningCustomers: current.returningCustomers,
    courierStatusBreakdown: current.courierStatusBreakdown,
    previousPeriod: {
      totalOrders: previous.totalOrders,
      totalRevenue: previous.totalRevenue,
      avgOrderValue: previous.totalOrders ? Math.round((previous.totalRevenue / previous.totalOrders) * 100) / 100 : 0
    },
    byDay: dayList,
    topProducts: productList,
    slowProducts: bottomProductList
  };
}

// ===== পাবলিক Stock Status (কাস্টমারদের সাইটে এর জন্য, Token লাগে না) =====
function publicStockIsCounted_(entry) {
  if (!entry) return false;
  if (entry.legacyTracked === true) return true;
  var vs = entry.variants || {};
  return Object.keys(vs).some(function (k) { return vs[k] && vs[k].tracked === true; });
}

function getPublicStockStatus_() {
  try {
    var items = {};
    try {
      var legacySheet = ensureStockSheet_();
      var legacyData = legacySheet.getDataRange().getValues();
      var li;
      for (li = 1; li < legacyData.length; li++) {
        var lr = legacyData[li];
        var lid = String(lr[0] || '').trim();
        if (!lid) continue;
        var lqty = Number(lr[2]) || 0;
        items[lid] = { qty: lqty, inStock: lqty > 0, legacyTracked: true };
      }
    } catch (legacyErr) {}
    try {
      var vSheet = ensureStockVariantsSheet_();
      var vData = vSheet.getDataRange().getValues();
      var byProduct = {};
      var i;
      for (i = 1; i < vData.length; i++) {
        var r = vData[i];
        var pid = String(r[0] || '').trim();
        if (!pid) continue;
        var tracked = (String(r[4]).toUpperCase() === 'TRUE') || (r[4] === true);
        var variant = String(r[3] || '').trim();
        var available = Number(r[5]) || 0;
        var reserved = Number(r[6]) || 0;
        var threshold = (r[7] === '' || r[7] === null || typeof r[7] === 'undefined') ? null : Number(r[7]);
        if (!byProduct[pid]) byProduct[pid] = { totalAvailable: 0, anyTracked: false, variants: {} };
        if (tracked) {
          byProduct[pid].totalAvailable += Math.max(0, available);
          byProduct[pid].anyTracked = true;
        }
        byProduct[pid].variants[variant || '_default'] = {
          tracked: tracked, available: available, reserved: reserved, threshold: threshold
        };
      }
      Object.keys(byProduct).forEach(function (pid) {
        var p = byProduct[pid];
        if (!items[pid]) items[pid] = { qty: 0, inStock: true };
        if (p.anyTracked) {
          items[pid].qty = p.totalAvailable;
          items[pid].inStock = p.totalAvailable > 0;
        }
        items[pid].variants = p.variants;
      });
    } catch (vErr) {}
    // Explicit admin stock switches take precedence over static catalog flags.
    var liveOverrides = liveStockOverrides_();
    Object.keys(liveOverrides).forEach(function(id) {
      if (!items[id]) items[id] = {};
      // A counted quantity decides by itself: the "In stock" switch cannot sell a product whose count is 0.
      // The "Out of stock" switch still hides a counted product.
      if (liveOverrides[id] === true && publicStockIsCounted_(items[id])) return;
      items[id].manualOverride = true;
      items[id].inStock = liveOverrides[id];
      // "In stock" switch on a product the order server does not count: send no number (null), so the
      // website keeps the quantity typed in the Product Manager. A forced 1 here made the order form say
      // "only 1 left" for a product with 12 in the catalog.
      items[id].qty = liveOverrides[id] ? null : 0;
    });
    return { ok: true, items: items };
  } catch (err) {
    return { ok: false, error: 'STOCK_STATUS_FAILED', message: String(err.message || err) };
  }
}


function getCouponsSheet_() {
  return ensureSheet_('Coupons', ['Code', 'Type', 'Value', 'MinOrder', 'ExpiryDate', 'UsageLimit', 'UsedCount', 'Active']);
}

function ensureCouponMetaHeaders_(sheet) {
  try {
    var existing = sheet.getRange(1, onlineOrderColumn_(sheet, 34), 1, 2).getValues()[0];
    if (!existing[0] && !existing[1]) {
      sheet.getRange(1, onlineOrderColumn_(sheet, 34), 1, 2).setValues([['CouponCode', 'CouponDiscount']]);
    }
  } catch (err) {}
}

function validateCouponCode_(code, subtotal) {
  code = String(code || '').trim().toUpperCase();
  subtotal = Number(subtotal) || 0;
  if (!code) return { ok: false, error: 'EMPTY', message: 'কুপন কোড দিন।' };
  try {
    var sheet = getCouponsSheet_();
    var data = sheet.getDataRange().getValues();
    var i;
    for (i = 1; i < data.length; i++) {
      var r = data[i];
      var rowCode = String(r[0] || '').trim().toUpperCase();
      if (rowCode !== code) continue;
      var type = String(r[1] || 'percent').trim().toLowerCase();
      var value = Number(r[2]) || 0;
      var minOrder = Number(r[3]) || 0;
      var expiry = r[4];
      var usageLimit = Number(r[5]) || 0;
      var usedCount = Number(r[6]) || 0;
      var active = r[7];
      if (active === false || String(active).trim().toUpperCase() === 'FALSE') {
        return { ok: false, error: 'INACTIVE', message: 'এই কুপনটি বর্তমানে সক্রিয় নেই।' };
      }
      if (expiry) {
        var expDate = new Date(expiry);
        if (!isNaN(expDate.getTime()) && expDate.getTime() < Date.now()) {
          return { ok: false, error: 'EXPIRED', message: 'এই কুপনের মেয়াদ শেষ হয়ে গেছে।' };
        }
      }
      if (usageLimit > 0 && usedCount >= usageLimit) {
        return { ok: false, error: 'LIMIT_REACHED', message: 'এই কুপনের ব্যবহারসীমা শেষ হয়ে গেছে।' };
      }
      if (minOrder > 0 && subtotal < minOrder) {
        return { ok: false, error: 'MIN_ORDER', message: 'এই কুপনের জন্য সর্বনিম্ন অর্ডার \u09F3' + minOrder + ' হতে হবে।' };
      }
      var discount = 0;
      if (type === 'percent') {
        discount = Math.round(subtotal * (value / 100));
      } else {
        discount = Math.round(value);
      }
      if (discount > subtotal) discount = subtotal;
      if (discount < 0) discount = 0;
      return { ok: true, discount: discount, type: type, value: value, rowIndex: i + 1, message: 'কুপন প্রযোজ্য হয়েছে!' };
    }
    return { ok: false, error: 'NOT_FOUND', message: 'এই কুপন কোডটি সঠিক নয়।' };
  } catch (err) {
    return { ok: false, error: 'COUPON_CHECK_FAILED', message: String(err.message || err) };
  }
}

/** Coupons page: every coupon with the state checkout would give it now. */
function adminCouponList_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var data = getCouponsSheet_().getDataRange().getValues(), coupons = [], seen = {};
  for (var i = 1; i < data.length; i++) {
    var r = data[i], code = String(r[0] || '').trim().toUpperCase();
    // Checkout uses the first row of a code, so a repeated one is not shown.
    if (!code || seen[code]) continue;
    seen[code] = true;
    var exp = r[4] ? new Date(r[4]) : null;
    if (exp && isNaN(exp.getTime())) exp = null;
    var limit = Number(r[5]) || 0, used = Number(r[6]) || 0;
    var active = !(r[7] === false || String(r[7]).trim().toUpperCase() === 'FALSE');
    coupons.push({
      code: code, type: String(r[1] || 'percent').trim().toLowerCase() === 'percent' ? 'percent' : 'fixed', value: Number(r[2]) || 0,
      minOrder: Number(r[3]) || 0, expiry: exp ? Utilities.formatDate(exp, 'GMT+6', 'yyyy-MM-dd') : '', limit: limit, used: used, active: active,
      state: !active ? 'off' : exp && exp.getTime() < Date.now() ? 'expired' : limit > 0 && used >= limit ? 'used' : 'active'
    });
  }
  return { ok: true, coupons: coupons.reverse() };
}

/** Add a coupon (New=1) or change one by its code. The used count is never written here. */
function adminCouponSave_(e) {
  var v = verifyAdminSession_(param_(e, 'Token'));
  if (!v.ok) return v;
  var owner = requireOwnerAdmin_(v);
  if (owner) return owner;
  var code = String(param_(e, 'Code') || '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,24}$/.test(code)) return { ok: false, error: 'INVALID_CODE', message: 'কোডে ৩–২৪টি ইংরেজি অক্ষর বা সংখ্যা দিন।' };
  var type = String(param_(e, 'CouponType') || '') === 'fixed' ? 'fixed' : 'percent';
  var value = Number(param_(e, 'Value')), minOrder = Number(param_(e, 'MinOrder') || 0), limit = Number(param_(e, 'Limit') || 0);
  if (!(value > 0) || value > (type === 'percent' ? 100 : 100000)) return { ok: false, error: 'INVALID_VALUE', message: 'ছাড়ের পরিমাণ ঠিক নয়।' };
  if (!(minOrder >= 0) || !isFinite(minOrder) || !(limit >= 0) || limit !== Math.floor(limit)) return { ok: false, error: 'INVALID_LIMIT', message: 'সর্বনিম্ন অর্ডার বা ব্যবহারসীমা ঠিক নয়।' };
  var expiry = String(param_(e, 'Expiry') || '').trim(), expDate = '';
  if (expiry) {
    // The chosen day itself still counts (Bangladesh time).
    expDate = /^\d{4}-\d{2}-\d{2}$/.test(expiry) ? new Date(expiry + 'T23:59:59+06:00') : null;
    if (!expDate || isNaN(expDate.getTime())) return { ok: false, error: 'INVALID_DATE', message: 'তারিখ ঠিক নয়।' };
  }
  var active = String(param_(e, 'Active')) === '1', isNew = String(param_(e, 'New')) === '1';
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = getCouponsSheet_(), data = sheet.getDataRange().getValues(), row = 0;
    for (var i = 1; i < data.length && !row; i++) if (String(data[i][0] || '').trim().toUpperCase() === code) row = i + 1;
    if (isNew && row) return { ok: false, error: 'EXISTS', message: 'এই কোডের কুপন আগে থেকেই আছে। তালিকা থেকে Edit করুন।' };
    if (!isNew && !row) return { ok: false, error: 'NOT_FOUND', message: 'কুপনটি পাওয়া যায়নি।' };
    if (row) {
      sheet.getRange(row, 2, 1, 5).setValues([[type, value, minOrder, expDate, limit]]);
      sheet.getRange(row, 8).setValue(active);
    } else {
      // Text format first, so a code such as 007 or MAY-5 is not turned into a number or a date.
      sheet.getRange(sheet.getLastRow() + 1, 1).setNumberFormat('@');
      appendRow_(sheet, [code, type, value, minOrder, expDate, limit, 0, active]);
    }
    return { ok: true, code: code };
  } finally {
    lock.releaseLock();
  }
}

function incrementCouponUsage_(rowIndex) {
  try {
    var sheet = getCouponsSheet_();
    var cell = sheet.getRange(rowIndex, 7);
    var cur = Number(cell.getValue()) || 0;
    cell.setValue(cur + 1);
  } catch (err) {}
}

function getReviewsSheet_() {
  return ensureSheet_('Reviews', ['ReviewID', 'ProductID', 'ProductName', 'Name', 'Rating', 'Comment', 'Date', 'Status']);
}

function submitReview_(e) {
  try {
    var productId = String(param_(e, 'ProductID') || '').trim();
    var productName = String(param_(e, 'ProductName') || '').trim();
    var name = String(param_(e, 'Name') || '').trim();
    var rating = parseInt(param_(e, 'Rating'), 10);
    var comment = String(param_(e, 'Comment') || '').trim();

    if (!productId) return { ok: false, error: 'NO_PRODUCT', message: 'প্রোডাক্ট শনাক্ত করা যায়নি।' };
    if (!name) return { ok: false, error: 'NO_NAME', message: 'আপনার নাম দিন।' };
    if (name.length > 60) name = name.slice(0, 60);
    if (!rating || rating < 1 || rating > 5) return { ok: false, error: 'BAD_RATING', message: 'রেটিং ১ থেকে ৫ এর মধ্যে দিন।' };
    if (comment.length > 600) comment = comment.slice(0, 600);

    try { rateLimit_('review_' + name.slice(0, 40) + '_' + productId.slice(0, 40)); }
    catch (rlErr) { return { ok: false, error: 'RATE_LIMIT', message: 'একটু পর আবার চেষ্টা করুন।' }; }

    var reviewLock = LockService.getScriptLock();
    reviewLock.waitLock(15000);
    try {
      var verified = opsReviewVerification_(e, productId);
      var photos = reviewPhotos_(param_(e, 'Photos'));
      if (photos.length && !verified.verified) return { ok: false, error: 'PHOTO_NEEDS_ORDER', message: 'ছবি দিতে অর্ডার নম্বর ও অর্ডারের মোবাইল নম্বর দিন — শুধু যাচাইকৃত ক্রেতারা ছবি দিতে পারেন।' };
      var sheet = getReviewsSheet_();
      opsReviewHeaders_(sheet);
      reviewPhotoHeader_(sheet);
      var reviewId = Utilities.getUuid();
      appendRow_(sheet, [reviewId, productId, productName, admCellText_(name,60), rating, admCellText_(comment,600), new Date(), 'Pending', verified.verified, verified.orderId, photos.length ? JSON.stringify(photos) : '']);
    } finally { reviewLock.releaseLock(); }
    return { ok: true, message: 'ধন্যবাদ! আপনার রিভিউ পর্যালোচনার পর প্রকাশিত হবে।' };
  } catch (err) {
    var code = String(err.message || err);
    var known = {
      REVIEW_VERIFICATION_FAILED: 'অর্ডার নম্বর ও মোবাইল মেলেনি, অথবা অর্ডারটি এখনো ডেলিভারি হয়নি বা এই পণ্য সেই অর্ডারে নেই।',
      REVIEW_ALREADY_EXISTS: 'এই অর্ডার থেকে এই পণ্যের রিভিউ আগেই দেওয়া হয়েছে।'
    };
    return { ok: false, error: known[code] ? code : 'REVIEW_SUBMIT_FAILED', message: known[code] || 'রিভিউ জমা হয়নি, একটু পর আবার চেষ্টা করুন।' };
  }
}

function getProductReviews_(e) {
  try {
    var productId = String(param_(e, 'ProductID') || '').trim();
    if (!productId) return { ok: false, error: 'NO_PRODUCT', reviews: [], average: 0, count: 0 };
    var sheet = getReviewsSheet_();
    var data = sheet.getDataRange().getValues();
    var reviews = [];
    var sum = 0;
    var i;
    for (i = 1; i < data.length; i++) {
      var r = data[i];
      if (String(r[1] || '').trim() !== productId) continue;
      if (String(r[7] || '').trim() !== 'Approved') continue;
      var rating = Number(r[4]) || 0;
      sum += rating;
      reviews.push({
        name: String(r[3] || ''),
        rating: rating,
        comment: String(r[5] || ''),
        verifiedPurchase: r[8] === true,
        photos: reviewRowPhotos_(r),
        date: r[6] instanceof Date ? Utilities.formatDate(r[6], 'GMT+6', 'dd MMM yyyy') : String(r[6] || '')
      });
    }
    reviews.reverse();
    var count = reviews.length;
    var average = count ? Math.round((sum / count) * 10) / 10 : 0;
    return { ok: true, reviews: reviews.slice(0, 50), average: average, count: count };
  } catch (err) {
    return { ok: false, error: 'REVIEWS_FETCH_FAILED', message: String(err.message || err), reviews: [], average: 0, count: 0 };
  }
}

function setupReviewStatusDropdown_(sheet) {
  sheet = sheet || SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Reviews');
  if (!sheet) return false;
  var rule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['Pending', 'Approved', 'Rejected'], true)
    .setAllowInvalid(true)
    .build();
  sheet.getRange('H2:H2000').setDataValidation(rule);
  return true;
}

function setupReviewStatusDropdownFromMenu() {
  getReviewsSheet_();
  if (!setupReviewStatusDropdown_()) {
    SpreadsheetApp.getUi().alert('Reviews sheet পাওয়া যায়নি।');
    return;
  }
  SpreadsheetApp.getUi().alert(
    'Reviews sheet + Column H (Status) dropdown ready:\n\n' +
    'Pending · Approved · Rejected\n\n' +
    'শুধু Approved রিভিউ ওয়েবসাইটে দেখাবে। নতুন রিভিউ Status=Pending থাকে — Approved করলেই লাইভ হবে।'
  );
}

function openCouponsSheetFromMenu_() {
  var sheet = getCouponsSheet_();
  var data = sheet.getDataRange().getValues();
  if (data.length <= 1) {
    appendRow_(sheet, ['WELCOME10', 'percent', 10, 500, '', 100, 0, true]);
  }
  SpreadsheetApp.setActiveSpreadsheet(SpreadsheetApp.getActiveSpreadsheet());
  sheet.activate();
}

// ===== অর্ডার বাতিল/রিটার্ন হলে স্টক স্বয়ংক্রিয়ভাবে ফিরিয়ে দেওয়া (Google Sheet এর নিজস্ব সিমপ্ল ট্রিগার) =====
var CANCEL_STATUS_KEYWORDS_ = ['cancel', 'বাতিল', 'return', 'ফেরত', 'refund'];

function isCancelledStatus_(statusText) {
  var s = String(statusText || '').trim().toLowerCase();
  if (!s) return false;
  var i;
  for (i = 0; i < CANCEL_STATUS_KEYWORDS_.length; i++) {
    if (s.indexOf(CANCEL_STATUS_KEYWORDS_[i]) !== -1) return true;
  }
  return false;
}

function restoreStockForOrder_(cartItems) {
  if (!cartItems || !cartItems.length) return;
  try {
    var sheet = ensureStockSheet_();
    var data = sheet.getDataRange().getValues();
    var idxMap = {};
    var i;
    for (i = 1; i < data.length; i++) {
      var id = String(data[i][0]).trim();
      if (id) idxMap[id] = i + 1;
    }
    cartItems.forEach(function (item) {
      var id = String((item && item.id) || '').trim();
      if (!id) return;
      var qty = parseInt(item.qty, 10) || 0;
      if (qty <= 0) return;
      var row = idxMap[id];
      if (!row) return;
      var current = Number(sheet.getRange(row, 3).getValue()) || 0;
      sheet.getRange(row, 3).setValue(current + qty);
      sheet.getRange(row, 4).setValue(new Date());
    });
  } catch (restoreErr) {
    // stock restore এরর কখনোই শীট এডিট ব্লক করবে না
  }
}

/**
 * Google Sheet এ কেউ সরাসরি একটা সেল এডিট করলেই এটা অটোম্যাটিক চলে (simple trigger) —
 * Online Order-এর Status (H size থাকলে K) এ 'Cancelled'/'বাতিল'/'Return' লেখা হলে
 * সেই অর্ডারের CartJSON (H size থাকলে AH) থেকে Stock শীটে পরিমাণ ফিরিয়ে যোগ করা হয়।
 */
function onEdit(e) {
  if (typeof boostAutoDateOnEdit === "function") boostAutoDateOnEdit(e);
  try {
    if (!e || !e.range) return;
    var sheet = e.range.getSheet();
    if (sheet.getName() !== 'Online Order') return;
    if (e.range.getColumn() !== onlineOrderColumn_(sheet, 10)) return;
    var row = e.range.getRow();
    if (row < 2) return;
    var newStatus = String(e.value || '').trim();
    var statusCell = sheet.getRange(row, onlineOrderColumn_(sheet, 10));
    // Test orders never commit stock. If an older test order already reserved stock before this
    // protection existed, release that reservation only when it is explicitly cancelled/faked.
    if (typeof admIsTestOrderRow_ === 'function' && admIsTestOrderRow_(sheet, row)) {
      var testStage = String(sheet.getRange(row, onlineOrderColumn_(sheet, 36)).getValue() || '').trim().toUpperCase();
      if (testStage === 'RESERVED' && (newStatus === 'Cancelled' || newStatus === 'Fake')) {
        try { applyStockLifecycleForStatusChange_(sheet, row, newStatus); statusCell.clearNote(); }
        catch (testStockErr) {
          var testPreviousStatus = (typeof e.oldValue === 'undefined' || e.oldValue === '') ? 'Pending' : e.oldValue;
          statusCell.setValue(testPreviousStatus);
          statusCell.setNote('টেস্ট অর্ডারের পুরোনো স্টক রিজার্ভ ছাড়ানো যায়নি। ' + String(testStockErr.message || testStockErr));
        }
      } else statusCell.clearNote();
      return;
    }
    try {
      applyStockLifecycleForStatusChange_(sheet, row, newStatus);
      statusCell.clearNote();
    } catch (stockErr) {
      var previousStatus = (typeof e.oldValue === 'undefined' || e.oldValue === '') ? 'Pending' : e.oldValue;
      statusCell.setValue(previousStatus);
      statusCell.setNote('স্টক যাচাই/আপডেট ব্যর্থ হয়েছে; স্ট্যাটাস আগের অবস্থায় ফেরানো হয়েছে। ' + String(stockErr.message || stockErr));
    }
  } catch (onEditErr) {
    // অপ্রত্যাশিত trigger error শীট এডিট ব্লক করবে না
  }
}

function dayKeyFromCell_(v) {
  if (v instanceof Date) {
    return Utilities.formatDate(v, 'GMT+6', 'yyyy-MM-dd');
  }
  var s = String(v || '').trim();
  var m = s.match(/^(\d{1,2})-(\d{1,2})-(\d{4})/);
  if (m) {
    var dd = ('0' + m[1]).slice(-2);
    var mm = ('0' + m[2]).slice(-2);
    return m[3] + '-' + mm + '-' + dd;
  }
  var dt = new Date(s);
  if (!isNaN(dt.getTime())) return Utilities.formatDate(dt, 'GMT+6', 'yyyy-MM-dd');
  return '';
}

function formatCell_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'GMT+6', 'dd-MM-yyyy HH:mm');
  return String(v || '');
}

function createFirstAdminFromMenu() {
  if (!getAuthSecret_()) {
    SpreadsheetApp.getUi().alert('আগে Project Settings → Script properties → AUTH_SECRET সেট করুন।');
    return;
  }
  var admins = getAdminsSheet_();
  if (admins.getLastRow() > 1) {
    SpreadsheetApp.getUi().alert('Admins শীটে ইতিমধ্যে অ্যাকাউন্ট আছে।\n\nনতুন অ্যাডমিন: Admins শীটে হাতে সারি যোগ করুন (Customers-এর মতো hash/salt)।');
    return;
  }
  var ui = SpreadsheetApp.getUi();
  var emailResp = ui.prompt('অ্যাডমিন ইমেইল', 'লগইনে ব্যবহার করবেন (Gmail)', ui.ButtonSet.OK_CANCEL);
  if (emailResp.getSelectedButton() !== ui.Button.OK) return;
  var email = normalizeEmail_(emailResp.getResponseText());
  if (!email || email.indexOf('@') === -1) {
    ui.alert('সঠিক ইমেইল দিন।');
    return;
  }
  var phoneResp = ui.prompt('মোবাইল (ঐচ্ছিক)', '01XXXXXXXXX', ui.ButtonSet.OK_CANCEL);
  if (phoneResp.getSelectedButton() !== ui.Button.OK) return;
  var phone = normalizePhone_(phoneResp.getResponseText());
  var nameResp = ui.prompt('নাম', 'Admin', ui.ButtonSet.OK_CANCEL);
  if (nameResp.getSelectedButton() !== ui.Button.OK) return;
  var name = String(nameResp.getResponseText() || 'Admin').trim() || 'Admin';
  var passResp = ui.prompt('পাসওয়ার্ড', 'কমপক্ষে ৮ অক্ষর — admin-login.html এ ব্যবহার', ui.ButtonSet.OK_CANCEL);
  if (passResp.getSelectedButton() !== ui.Button.OK) return;
  var password = passResp.getResponseText();
  if (!password || password.length < 8) {
    ui.alert('পাসওয়ার্ড কমপক্ষে ৮ অক্ষর হতে হবে।');
    return;
  }
  var hashed = hashPassword_(password);
  appendRow_(admins, [email, phone, name, hashed.hash, hashed.salt, 'active', new Date(), 'admin', new Date()]);
  ui.alert(
    'অ্যাডমিন তৈরি হয়েছে।\n\n' +
    'লগইন: আপনার সাইটে /admin-login.html\n' +
    'ইমেইল: ' + email + '\n\n' +
    'কোড আপলোডের পর Deploy → New version করুন।'
  );
}
// ── GitHub Auto-Publish (Admin Panel → সরাসরি লাইভ সাইটে) ──
//
// Script properties প্রয়োজন:
//   GITHUB_TOKEN — Fine-grained Personal Access Token, শুধু এই একটি রিপোর জন্য,
//                  Contents: Read and write পারমিশন দিয়ে বানানো।
//
// এই ফাংশন শুধু নিচের allow-list এ থাকা ফাইলগুলো commit করতে পারবে —
// অন্য যেকোনো ফাইলের নাম দিলে PATH_NOT_ALLOWED ফিরিয়ে দেবে (সুরক্ষার জন্য)।
var GITHUB_PUBLISH_OWNER_ = 'muslim-abaya-landingpage';
var GITHUB_PUBLISH_REPO_ = 'Luxury-Dress-BD';
var GITHUB_PUBLISH_BRANCH_ = 'main';
var GITHUB_PUBLISH_ALLOWED_PATHS_ = [
  'category-products.js',
  'product-links-data.js',
  'product-catalog-sections.js',
  'product-config.js'
];

function publishFileToGitHub_(e) {
  var token = param_(e, 'Token');
  var v = verifyAdminSession_(token);
  if (!v.ok) return v;
  var ownerErr = requireOwnerAdmin_(v);
  if (ownerErr) return ownerErr;

  var ghToken = githubToken_();
  if (!ghToken) {
    return {
      ok: false,
      error: 'GITHUB_NOT_CONFIGURED',
      message: 'Apps Script → Project Settings → Script Properties এ GITHUB_TOKEN সেট করুন।'
    };
  }

  var path = String(param_(e, 'Path') || '').trim();
  var content = String(param_(e, 'Content') || '');
  var message = String(param_(e, 'Message') || '').trim() || ('Update ' + path + ' — Admin Panel থেকে');

  if (!path || !content) {
    return { ok: false, error: 'MISSING_FIELDS', message: 'Path এবং Content প্রয়োজন।' };
  }
  if (GITHUB_PUBLISH_ALLOWED_PATHS_.indexOf(path) === -1) {
    return { ok: false, error: 'PATH_NOT_ALLOWED', message: 'এই ফাইল পাবলিশ করার অনুমতি নেই: ' + path };
  }

  var apiBase =
    'https://api.github.com/repos/' +
    GITHUB_PUBLISH_OWNER_ +
    '/' +
    GITHUB_PUBLISH_REPO_ +
    '/contents/' +
    encodeURIComponent(path);
  var headers = {
    Authorization: 'token ' + ghToken,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'MuslimAbaya-AdminPanel'
  };

  // ধাপ ১: বর্তমান ফাইলের sha বের করা (আপডেটের জন্য বাধ্যতামূলক)
  var getRes = UrlFetchApp.fetch(apiBase + '?ref=' + GITHUB_PUBLISH_BRANCH_, {
    method: 'get',
    headers: headers,
    muteHttpExceptions: true
  });
  var getCode = getRes.getResponseCode();
  if (getCode !== 200) {
    return {
      ok: false,
      error: 'GITHUB_GET_FAILED',
      message: 'GitHub থেকে ফাইল পাওয়া যায়নি (HTTP ' + getCode + ')',
      detail: getRes.getContentText().slice(0, 300)
    };
  }
  var fileInfo = {};
  try { fileInfo = JSON.parse(getRes.getContentText()); } catch (parseErr) {}
  var sha = fileInfo.sha;
  if (!sha) {
    return { ok: false, error: 'GITHUB_NO_SHA', message: 'ফাইলের sha পাওয়া যায়নি।' };
  }

  // ধাপ ২: নতুন কন্টেন্ট commit করা (UTF-8 সেফ base64)
  var b64 = Utilities.base64Encode(content, Utilities.Charset.UTF_8);
  var putPayload = {
    message: message,
    content: b64,
    sha: sha,
    branch: GITHUB_PUBLISH_BRANCH_
  };
  var putRes = UrlFetchApp.fetch(apiBase, {
    method: 'put',
    headers: headers,
    contentType: 'application/json',
    payload: JSON.stringify(putPayload),
    muteHttpExceptions: true
  });
  var putCode = putRes.getResponseCode();
  var putBody = {};
  try { putBody = JSON.parse(putRes.getContentText()); } catch (parseErr2) {}

  if (putCode !== 200 && putCode !== 201) {
    return {
      ok: false,
      error: 'GITHUB_PUT_FAILED',
      message: 'কমিট ব্যর্থ হয়েছে (HTTP ' + putCode + ')',
      detail: (putBody && putBody.message) || putRes.getContentText().slice(0, 300)
    };
  }

  return {
    ok: true,
    message: 'পাবলিশ সফল — Cloudflare ১-২ মিনিটে সাইট আপডেট করবে।',
    path: path,
    commitUrl: (putBody && putBody.commit && putBody.commit.html_url) || '',
    sha: (putBody && putBody.content && putBody.content.sha) || ''
  };
}

// ── ছবি আপলোড (Product Manager → drag/drop, Workstream 2) ──
// শুধু "images/" ফোল্ডারের ভেতরে, নির্দিষ্ট mime + সাইজ সীমার মধ্যে ছবি commit করে।
// FileName সার্ভার-সাইডে কড়াভাবে validate হয় (শুধু images/ + a-z 0-9 - . অনুমোদিত) —
// path traversal বা অন্য কোনো ফাইল ওভাররাইট করা সম্ভব না, ক্লায়েন্ট যাই পাঠাক না কেন।
// এই ফাংশনটি সম্পূর্ণ আলাদা — publishFileToGitHub_ বা তার allow-list এ হাত দেওয়া হয়নি।
var GITHUB_IMAGES_PREFIX_ = 'images/';
var GITHUB_IMAGE_ALLOWED_EXT_ = ['webp', 'jpg', 'jpeg', 'png'];
var GITHUB_IMAGE_ALLOWED_MIME_ = ['image/webp', 'image/jpeg', 'image/png'];
var GITHUB_IMAGE_MAX_BYTES_ = Math.round(2.5 * 1024 * 1024); // 2.5MB

function isAllowedGithubImagePath_(path) {
  var value = String(path || '').trim();
  if (value.indexOf(GITHUB_IMAGES_PREFIX_) !== 0) return false;
  var rest = value.slice(GITHUB_IMAGES_PREFIX_.length);
  var extMatch = /\.([a-zA-Z0-9]+)$/.exec(rest);
  var ext = extMatch ? extMatch[1].toLowerCase() : '';
  return /^[a-z0-9-]+(?:\/[a-z0-9-]+)*\.[a-z0-9]+$/.test(rest) &&
    rest.indexOf('..') === -1 && GITHUB_IMAGE_ALLOWED_EXT_.indexOf(ext) !== -1;
}

function validateGithubImagePayload_(b64, mime, path) {
  var value = String(b64 || '').replace(/\s/g, '');
  if (!value || value.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    return { ok: false, error: 'INVALID_IMAGE_DATA', message: 'ছবির ডাটা সঠিক Base64 ফরম্যাটে নেই।' };
  }
  var pathMatch = /\.([a-zA-Z0-9]+)$/.exec(String(path || ''));
  var ext = pathMatch ? pathMatch[1].toLowerCase() : '';
  var expectedMime = ext === 'webp' ? 'image/webp' : (ext === 'png' ? 'image/png' : 'image/jpeg');
  if (GITHUB_IMAGE_ALLOWED_MIME_.indexOf(mime) === -1 || mime !== expectedMime) {
    return { ok: false, error: 'MIME_NOT_ALLOWED', message: 'ফাইলের এক্সটেনশন ও ছবির ধরন মিলতে হবে (WebP/JPEG/PNG)।' };
  }
  if (value.length > Math.ceil(GITHUB_IMAGE_MAX_BYTES_ / 3) * 4) {
    return { ok: false, error: 'FILE_TOO_LARGE', message: 'ছবি ২.৫MB এর বেশি।' };
  }
  var bytes;
  try { bytes = Utilities.base64Decode(value); } catch (err) {
    return { ok: false, error: 'INVALID_IMAGE_DATA', message: 'ছবির ডাটা পড়া যায়নি।' };
  }
  if (!bytes || bytes.length > GITHUB_IMAGE_MAX_BYTES_) {
    return { ok: false, error: 'FILE_TOO_LARGE', message: 'ছবি ২.৫MB এর বেশি।' };
  }
  function byteAt(index) { return (bytes[index] + 256) % 256; }
  var valid = false;
  if (mime === 'image/png') {
    var png = [137, 80, 78, 71, 13, 10, 26, 10];
    valid = bytes.length >= png.length && png.every(function (b, i) { return byteAt(i) === b; });
  } else if (mime === 'image/jpeg') {
    valid = bytes.length >= 3 && byteAt(0) === 255 && byteAt(1) === 216 && byteAt(2) === 255;
  } else if (mime === 'image/webp') {
    valid = bytes.length >= 12 && byteAt(0) === 82 && byteAt(1) === 73 && byteAt(2) === 70 && byteAt(3) === 70 &&
      byteAt(8) === 87 && byteAt(9) === 69 && byteAt(10) === 66 && byteAt(11) === 80;
  }
  if (!valid) return { ok: false, error: 'INVALID_IMAGE_DATA', message: 'ফাইলের ভেতরের ডাটা ঘোষিত ছবির ধরনের সঙ্গে মেলে না।' };
  return { ok: true };
}

function publishImageToGitHub_(e) {
  var token = param_(e, 'Token');
  var v = verifyAdminSession_(token);
  if (!v.ok) return v;
  var ownerErr = requireOwnerAdmin_(v);
  if (ownerErr) return ownerErr;

  var ghToken = githubToken_();
  if (!ghToken) {
    return {
      ok: false,
      error: 'GITHUB_NOT_CONFIGURED',
      message: 'Apps Script → Project Settings → Script Properties এ GITHUB_TOKEN সেট করুন।'
    };
  }

  var mime = String(param_(e, 'MimeType') || '').trim().toLowerCase();
  var path = String(param_(e, 'FileName') || '').trim();
  if (!isAllowedGithubImagePath_(path)) {
    return {
      ok: false,
      error: 'PATH_NOT_ALLOWED',
      message: 'এই নামে ছবি আপলোড করা যাবে না — শুধু images/ ফোল্ডারে সাধারণ ফাইলনেম (a-z 0-9 -) অনুমোদিত।'
    };
  }

  var b64 = String(param_(e, 'ContentBase64') || '').replace(/\s/g, '');
  var imageValidation = validateGithubImagePayload_(b64, mime, path);
  if (!imageValidation.ok) return imageValidation;

  var apiBase =
    'https://api.github.com/repos/' +
    GITHUB_PUBLISH_OWNER_ +
    '/' +
    GITHUB_PUBLISH_REPO_ +
    '/contents/' +
    encodeURIComponent(path);
  var headers = {
    Authorization: 'token ' + ghToken,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'MuslimAbaya-AdminPanel'
  };

  // ফাইলটা আগে থেকে আছে কিনা দেখা — থাকলে sha পাঠাতে হবে (আপডেট), না থাকলে নতুন কমিট।
  var putPayload = {
    message: 'Upload image ' + path + ' — Admin Panel থেকে',
    content: b64,
    branch: GITHUB_PUBLISH_BRANCH_
  };
  var getRes = UrlFetchApp.fetch(apiBase + '?ref=' + GITHUB_PUBLISH_BRANCH_, {
    method: 'get',
    headers: headers,
    muteHttpExceptions: true
  });
  if (getRes.getResponseCode() === 200) {
    try {
      var existing = JSON.parse(getRes.getContentText());
      if (existing && existing.sha) putPayload.sha = existing.sha;
    } catch (parseErr3) {}
  }

  var putRes = UrlFetchApp.fetch(apiBase, {
    method: 'put',
    headers: headers,
    contentType: 'application/json',
    payload: JSON.stringify(putPayload),
    muteHttpExceptions: true
  });
  var putCode = putRes.getResponseCode();
  var putBody = {};
  try { putBody = JSON.parse(putRes.getContentText()); } catch (parseErr4) {}

  if (putCode !== 200 && putCode !== 201) {
    return {
      ok: false,
      error: 'GITHUB_PUT_FAILED',
      message: 'ছবি আপলোড ব্যর্থ হয়েছে (HTTP ' + putCode + ')',
      detail: (putBody && putBody.message) || putRes.getContentText().slice(0, 300)
    };
  }

  return {
    ok: true,
    message: 'ছবি আপলোড সফল — Cloudflare ১-২ মিনিটে সাইটে যুক্ত হবে।',
    path: path,
    commitUrl: (putBody && putBody.commit && putBody.commit.html_url) || '',
    sha: (putBody && putBody.content && putBody.content.sha) || ''
  };
}


function listImagesFromGitHub_(e) {
  var token = param_(e, 'Token');
  var v = verifyAdminSession_(token);
  if (!v.ok) return v;

  var ghToken = githubToken_();
  if (!ghToken) {
    return {
      ok: false,
      error: 'GITHUB_NOT_CONFIGURED',
      message: 'Apps Script → Project Settings → Script Properties এ GITHUB_TOKEN সেট করুন।'
    };
  }

  var headers = {
    Authorization: 'token ' + ghToken,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'MuslimAbaya-AdminPanel'
  };

  var treeUrl =
    'https://api.github.com/repos/' + GITHUB_PUBLISH_OWNER_ + '/' + GITHUB_PUBLISH_REPO_ +
    '/git/trees/' + GITHUB_PUBLISH_BRANCH_ + '?recursive=1';
  var res = UrlFetchApp.fetch(treeUrl, { method: 'get', headers: headers, muteHttpExceptions: true });
  var code = res.getResponseCode();
  if (code !== 200) {
    return {
      ok: false,
      error: 'GITHUB_LIST_FAILED',
      message: 'ছবির তালিকা আনা যায়নি (HTTP ' + code + ')',
      detail: res.getContentText().slice(0, 300)
    };
  }
  var body = {};
  try { body = JSON.parse(res.getContentText()); } catch (parseErr) {}
  var tree = (body && body.tree) || [];
  var images = [];
  var i;
  for (i = 0; i < tree.length; i++) {
    var item = tree[i];
    if (!item || item.type !== 'blob') continue;
    var p = String(item.path || '');
    if (p.indexOf(GITHUB_IMAGES_PREFIX_) !== 0) continue;
    var extMatch = /\.([a-zA-Z0-9]+)$/.exec(p);
    var ext = extMatch ? extMatch[1].toLowerCase() : '';
    if (GITHUB_IMAGE_ALLOWED_EXT_.indexOf(ext) === -1) continue;
    images.push({
      path: p,
      url: 'https://raw.githubusercontent.com/' + GITHUB_PUBLISH_OWNER_ + '/' + GITHUB_PUBLISH_REPO_ + '/' + GITHUB_PUBLISH_BRANCH_ + '/' + p,
      size: item.size || 0
    });
  }
  images.sort(function (a, b) { return a.path < b.path ? 1 : -1; });
  return { ok: true, images: images, count: images.length };
}

function deleteImageFromGitHub_(e) {
  var token = param_(e, 'Token');
  var v = verifyAdminSession_(token);
  if (!v.ok) return v;
  var ownerErr = requireOwnerAdmin_(v);
  if (ownerErr) return ownerErr;

  var ghToken = githubToken_();
  if (!ghToken) {
    return {
      ok: false,
      error: 'GITHUB_NOT_CONFIGURED',
      message: 'Apps Script → Project Settings → Script Properties এ GITHUB_TOKEN সেট করুন।'
    };
  }

  var path = String(param_(e, 'Path') || '').trim();
  if (!isAllowedGithubImagePath_(path)) {
    return { ok: false, error: 'PATH_NOT_ALLOWED', message: 'শুধু images/ ফোল্ডারের ছবি মোছা যাবে।' };
  }

  var headers = {
    Authorization: 'token ' + ghToken,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'MuslimAbaya-AdminPanel'
  };
  var apiBase =
    'https://api.github.com/repos/' + GITHUB_PUBLISH_OWNER_ + '/' + GITHUB_PUBLISH_REPO_ +
    '/contents/' + path.split('/').map(encodeURIComponent).join('/');

  var getRes = UrlFetchApp.fetch(apiBase + '?ref=' + GITHUB_PUBLISH_BRANCH_, {
    method: 'get',
    headers: headers,
    muteHttpExceptions: true
  });
  if (getRes.getResponseCode() !== 200) {
    return { ok: false, error: 'GITHUB_GET_FAILED', message: 'ছবি খুঁজে পাওয়া যায়নি (HTTP ' + getRes.getResponseCode() + ')' };
  }
  var fileInfo = {};
  try { fileInfo = JSON.parse(getRes.getContentText()); } catch (parseErr) {}
  var sha = fileInfo.sha;
  if (!sha) {
    return { ok: false, error: 'GITHUB_NO_SHA', message: 'ছবির sha পাওয়া যায়নি।' };
  }

  var delRes = UrlFetchApp.fetch(apiBase, {
    method: 'delete',
    headers: headers,
    contentType: 'application/json',
    payload: JSON.stringify({
      message: 'Delete image ' + path + ' — Admin Panel থেকে',
      sha: sha,
      branch: GITHUB_PUBLISH_BRANCH_
    }),
    muteHttpExceptions: true
  });
  var delCode = delRes.getResponseCode();
  if (delCode !== 200) {
    return { ok: false, error: 'GITHUB_DELETE_FAILED', message: 'ছবি মোছা যায়নি (HTTP ' + delCode + ')', detail: delRes.getContentText().slice(0, 300) };
  }
  return { ok: true, message: 'ছবি মুছে ফেলা হয়েছে।', path: path };
}

// ===== Order value parser (Bangla digits, ৳, commas) =====
function parseOrderValue_(raw) {
  var bn = '০১২৩৪৫৬৭৮৯';
  var s = String(raw == null ? '' : raw).replace(/[০-৯]/g, function (d) { return String(bn.indexOf(d)); });
  s = s.replace(/[^0-9.]/g, '');
  var n = parseFloat(s);
  return isFinite(n) && n > 0 ? n : 0;
}

function parseSignedOrderAmount_(raw) {
  var bn = '০১২৩৪৫৬৭৮৯';
  var text = String(raw == null ? '' : raw)
    .replace(/[০-৯]/g, function (d) { return String(bn.indexOf(d)); })
    .replace(/,/g, '');
  var match = text.match(/-?(?:\d+(?:\.\d*)?|\.\d+)/);
  var amount = match ? Number(match[0]) : 0;
  return isFinite(amount) ? amount : 0;
}

// ===== Messenger → Conversions API for Business Messaging =====
var MSGR_PAGE_ID = '964928770039259';
var MSGR_DATASET_ID = '1141629002088045';
var MSGR_SHEET = 'MessengerContacts';

var WA_CHANNEL_ID_ = 'whatsapp';

function messengerVerify_(e) {
  var want = PropertiesService.getScriptProperties().getProperty('MSGR_VERIFY_TOKEN') || '';
  if (want && e.parameter['hub.verify_token'] === want) {
    return ContentService.createTextOutput(String(e.parameter['hub.challenge'] || ''));
  }
  return ContentService.createTextOutput('forbidden');
}

// Saves every person who messages the Page: PSID + name + time.
function messengerContactExists_(sh, psid) {
  var data = sh.getRange(1, 1, Math.max(sh.getLastRow(), 1), 1).getValues();
  var i;
  for (i = 1; i < data.length; i++) {
    if (String(data[i][0]) === psid) return true;
  }
  return false;
}

function getPageAccessToken_(pageId) {
  return msgrPageToken_(pageId);
}

function sendMessengerText_(pageId, psid, text, quickReplies) {
  if (!psid) return { ok: false, code: 'MISSING_RECIPIENT' };
  var message = { text: String(text || '').slice(0, 2000), metadata: 'ma_bot' };
  if (quickReplies && quickReplies.length) message.quick_replies = quickReplies;
  return msgrPostMessage_(pageId, psid, message); // ProductHelp.gs: also records why a send was refused
}

function normalizeMsgrText_(s) {
  return String(s || '').toLowerCase().trim();
}

function messengerGreetingText_() {
  return 'আসসালামু আলাইকুম! Muslim Abaya-তে স্বাগতম। 🌸\n\n' +
    'ওয়েবসাইট: https://muslimabaya.com\n' +
    'WhatsApp: 01971642683\n\n' +
    'অর্ডার স্ট্যাটাস জানতে আপনার অর্ডার আইডি পাঠান।\n' +
    'দাম, ডেলিভারি, পেমেন্ট বা রিটার্ন নিয়ে প্রশ্ন থাকলে লিখুন, সাথে সাথে জানাবো।';
}

function lookupOrderStatusForMessenger_(query) {
  var sheet = SpreadsheetApp.getActive().getSheetByName('Online Order');
  if (!sheet) return [];
  var data = readOnlineOrderRows_(sheet);
  var qOrderId = String(query || '').trim().toLowerCase();
  var matches = [];
  var i;
  for (i = data.length - 1; i >= 1; i--) {
    var row = data[i];
    var rowOrderId = String(row[8] || '').trim().toLowerCase();
    if (rowOrderId && rowOrderId === qOrderId) {
      matches.push(row);
      break;
    }
  }
  return matches;
}

/**
 * Builds the generic FAQ reply and also reports whether it matched something specific (an order
 * ID, a phone number, a greeting, or a known FAQ keyword) versus falling through to the final
 * catch-all. Callers that want to attach a returning-customer note (waReturningCustomerNote_ /
 * the Messenger equivalent in messengerWebhook_) must only do so when specific is false — the
 * note has no business sitting in front of an order-ID lookup or a delivery/payment/size answer.
 */
function buildMessengerAutoReplyWithMatch_(rawText) {
  var text = normalizeMsgrText_(rawText);
  var phoneDigits = text.replace(/\D/g, '');

  if (/^01\d{9}$/.test(phoneDigits)) {
    return { text: 'গ্রাহকের অর্ডারের তথ্য নিরাপদ রাখতে শুধু ফোন নম্বর দিয়ে স্ট্যাটাস দেখানো হয় না। অর্ডার নিশ্চিতকরণ মেসেজে থাকা অর্ডার আইডি পাঠান; না পেলে অ্যাডমিনের সঙ্গে যোগাযোগ করুন।', specific: true };
  }
  // Order IDs and topics: CustomerHelp.gs.
  var orderReply = custOrderReply_(rawText);
  if (orderReply) return { text: orderReply, specific: true };
  var topicText = custTopicText_(custTopic_(rawText), null);
  if (topicText) return { text: topicText, specific: true };

  return {
    text: 'ধন্যবাদ আপনার মেসেজের জন্য! 🙏\n\n' +
      'অর্ডার স্ট্যাটাস জানতে অর্ডার আইডি পাঠান।\n' +
      'দাম/ডেলিভারি/পেমেন্ট/রিটার্ন/সাইজ নিয়ে প্রশ্ন থাকলে লিখুন।\n' +
      'সরাসরি কথা বলতে WhatsApp করুন: 01971642683\nওয়েবসাইট: https://muslimabaya.com',
    specific: false
  };
}

function buildMessengerAutoReply_(rawText) {
  return buildMessengerAutoReplyWithMatch_(rawText).text;
}

function messengerWebhook_(e) {
  try {
    var body = JSON.parse(e.postData.contents);
    (body.entry || []).forEach(function (entry) {
      var pageId = String(entry.id || MSGR_PAGE_ID);
      (entry.messaging || []).forEach(function (ev) {
        // Echo = a message the Page itself sent. Replies typed in Meta Business Suite / the Messenger app
        // only reach the admin inbox this way; our own sends are tagged (metadata) so they are not doubled.
        if (ev.message && ev.message.is_echo) {
          var echoed = false;
          try { echoed = msgrRecordEcho_(pageId, ev); } catch (echoErr) {}
          // A Meta Business Suite reply can be the order summary (ChatOrder.gs); the site's own bot never is.
          if (echoed && String(ev.message.metadata || '') !== 'ma_bot') chatOrderFromSent_(pageId, ev.message.text, 'Facebook inbox');
          return;
        }
        var psid = ev.sender && ev.sender.id;
        if (!psid || String(psid) === pageId) return;
        // "Seen" / "delivered" receipts (webhook fields message_reads / message_deliveries): mark, never a message.
        if (ev.read || ev.delivery) {
          try { msgrMarkReceipt_(pageId, String(psid), ev.read ? 'read' : 'delivery', Number((ev.read || ev.delivery).watermark) || Number(ev.timestamp) || Date.now()); } catch (rcErr) {}
          return;
        }
        if (ev.reaction) { // webhook field message_reactions: shown on the message, never a message of its own
          try { msgrSetReaction_(pageId, String(psid), ev.reaction.mid, 'them', ev.reaction.action === 'unreact' ? '' : (ev.reaction.emoji || '❤️')); } catch (reactErr) {}
          return;
        }
        if (!msgrEventText_(ev)) return;

        var ad = null;
        try { ad = msgrAdReferral_(ev); } catch (adErr) {}
        var fromAd = ad || (ev.referral && ev.referral.source === 'ADS') ? 'yes' : '';
        var isNew = true;
        try {
          var contactsSh = msgrContactsSheet_();
          var values = contactsSh.getDataRange().getValues();
          isNew = msgrFindContactRow_(values, pageId, String(psid)) === -1;
        } catch (lookupErr) {}

        var recorded = false;
        try {
          recorded = msgrRecordMessage_(pageId, String(psid), 'in', msgrEventText_(ev), (ev.message && ev.message.mid) ? String(ev.message.mid) : '', '', fromAd, ev.message && ev.message.attachments, '', ev.message && ev.message.reply_to && ev.message.reply_to.mid);
        } catch (recErr) {}
        if (recorded === false) return;
        if (ad) { try { inboxStoreAd_(pageId, String(psid), ad); } catch (adStoreErr) {} } // before the bot answers

        // Keyword-based complaint detection for Messenger text too (WhatsAppAssistant.gs) —
        // same logging/alerting as the WhatsApp side; never changes the reply sent below.
        try {
          if (ev.message && ev.message.text) {
            var msgrName = '';
            try { msgrName = getMessengerName_(psid, pageId); } catch (nameErr) {}
            var isComplaint = waAssistantCheckComplaint_('psid:' + String(psid), msgrName, ev.message.text);
            // Meta inbox label (MessengerLabels.gs); never blocks the reply.
            if (isComplaint && typeof msgrLabelComplaint_ === 'function') msgrLabelComplaint_(pageId, String(psid));
          }
        } catch (complaintErr) {}

        try {
          // The id Meta gives is saved too: staff can reply to the bot's message, and its echo is not saved again.
          var replySent = '', autoMid = '';
          var autoSend = function (page, to, text, quick) {
            var out = sendMessengerText_(page, to, text, quick);
            if (out && out.ok) autoMid = out.messageId || '';
            return out;
          };
          if (ev.postback && ev.postback.payload === 'GET_STARTED') {
            var greeting = messengerGreetingText_();
            if (autoSend(pageId, psid, greeting, custQuickReplies_()).ok) replySent = greeting;
          } else if (ev.message && ev.message.quick_reply && /^menu_/.test(String(ev.message.quick_reply.payload || ''))) {
            var pickedText = msgrMenuAnswer_(pageId, String(psid), String(ev.message.quick_reply.payload).slice(5));
            if (pickedText && autoSend(pageId, psid, pickedText, custQuickReplies_()).ok) replySent = pickedText;
          } else if (ev.postback && /^prod_/.test(String(ev.postback.payload || ''))) {
            // "দাম ও সাইজ" on a product card (ProductHelp.gs): answered even while a person is in the chat.
            var productText = phPickedText_(pageId, String(psid), String(ev.postback.payload));
            if (autoSend(pageId, psid, productText).ok) replySent = productText;
          } else if (custHumanActive_(pageId, String(psid))) {
            // A person of the shop is answering: only a complete order or an order ID gets an automatic answer.
            var quietText = ev.message && ev.message.text ? waTryAutoCreateOrder_('msgr:' + pageId + ':' + psid, ev.message.text) || custOrderReply_(ev.message.text) : '';
            if (quietText && autoSend(pageId, psid, quietText).ok) replySent = quietText;
          } else if (ev.message && !ev.message.text && ev.message.attachments && ev.message.attachments.length) {
            var att = ev.message.attachments[0] || {};
            // A "like" or sticker arrives as an image too, with a sticker id or a second "sticker" item.
            var isSticker = ev.message.attachments.some(function (a) { return a && (a.type === 'sticker' || (a.payload && a.payload.sticker_id)); });
            var isPhoto = !isSticker && (att.type === 'image' || att.type === 'fallback');
            var mediaText = isPhoto ? 'photo' : (isSticker ? '' : custMediaReply_(att.type));
            if (mediaText && custOnce_('media', pageId, psid, CUST_MEDIA_SECONDS_)) {
              if (isPhoto) mediaText = phPhotoText_(pageId, String(psid));
              if (autoSend(pageId, psid, mediaText).ok) replySent = mediaText;
            }
          } else if ((ev.message && ev.message.text) || (ev.postback && ev.postback.title)) {
            // A tapped ready question ("দাম কত?") arrives as a postback: its title is the question.
            var askedText = ev.message && ev.message.text ? ev.message.text : ev.postback.title;
            var fallbackBuilt = buildMessengerAutoReplyWithMatch_(askedText);
            var built = { text: fallbackBuilt.text, imagesSent: 0, specific: fallbackBuilt.specific };
            // msgrBuildSmartReply_ (WhatsAppCatalogBot.gs) adds, ahead of the plain FAQ reply
            // above: automatic order creation from a name+phone+address+product message, a
            // staff-taught correction, and sending each matched catalog product as a photo card —
            // the same abilities the WhatsApp channel already has (waBuildSmartReply_). Falls back
            // to the plain FAQ reply already built above if it throws, same safety net the
            // WhatsApp webhook uses around waBuildSmartReply_.
            try { built = msgrBuildSmartReply_(pageId, psid, askedText); } catch (smartErr) {
              try { recordAutomationLog_('MESSENGER_SMART_REPLY', false, 0, 0, String(smartErr && smartErr.message || smartErr).slice(0, 200)); } catch (logErr3) {}
            }
            // Meta inbox labels (MessengerLabels.gs): order made → "অর্ডার", product asked → "অসম্পূর্ণ".
            try {
              if (built.orderCreated && typeof msgrLabelOrder_ === 'function') msgrLabelOrder_(pageId, String(psid));
              else if (built.productInterest && typeof msgrLabelIncomplete_ === 'function') msgrLabelIncomplete_(pageId, String(psid));
            } catch (labelErr) {}
            var replyText = built.text;
            if (!isNew && !built.specific) {
              // Returning customer, nothing specific matched (no order-ID lookup, no FAQ keyword):
              // greet with their actual order status on file (if any) instead of a cold generic
              // reply — the Messenger-side "মনে রাখে". Looked up from the order record itself
              // (same lookup an order-ID message uses), not the inbox pipeline status, which
              // tracks the conversation and can drift from the order's real courier status.
              try {
                var rowNum2 = msgrFindContactRow_(contactsSh.getDataRange().getValues(), pageId, String(psid));
                var onFileOrderId = rowNum2 !== -1 ? String(contactsSh.getRange(rowNum2, MC.ORDER_ID, 1, 1).getValue() || '') : '';
                var orderRows = onFileOrderId ? lookupOrderStatusForMessenger_(onFileOrderId) : [];
                if (orderRows && orderRows.length) {
                  replyText = 'আবার যোগাযোগ করার জন্য ধন্যবাদ! আপনার অর্ডার (' + onFileOrderId + ') বর্তমানে "' + (orderRows[0][9] || 'Pending') + '" অবস্থায় আছে।\n\n' + replyText;
                }
              } catch (noteErr) {}
            }
            var saidHello = custTopic_(askedText) === 'greeting';
            // A product answer opens with a short salam; the long welcome would push the price out of sight.
            if (built.productInterest) { if (custOnce_('salam', pageId, psid, 21600)) replyText = 'আসসালামু আলাইকুম! 🌸\n\n' + replyText; }
            else if (isNew && !saidHello) replyText = messengerGreetingText_() + '\n\n' + replyText;
            var genericAgain = !isNew && built.specific === false && !custOnce_('generic', pageId, psid, CUST_GENERIC_SECONDS_);
            if (!genericAgain && autoSend(pageId, psid, replyText, isNew || saidHello || built.specific === false ? custQuickReplies_() : null).ok) replySent = replyText;
            if (custTopic_(askedText) === 'human') msgrTellOwnerHuman_(pageId, String(psid));
          }
          if (replySent) {
            try { msgrRecordMessage_(pageId, String(psid), 'out', replySent, autoMid, 'Bot', ''); } catch (recErr2) {}
          }
        } catch (replyErr) {}
      });
    });
  } catch (err) {}
  return ContentService.createTextOutput('EVENT_RECEIVED');
}

/** The order ID saved on this Messenger chat (admin inbox), else ''. */
function msgrChatOrderId_(pageId, psid) {
  try {
    var values = msgrContactsSheet_().getDataRange().getValues(), row = msgrFindContactRow_(values, pageId, psid);
    return row === -1 ? '' : String(values[row - 1][MC.ORDER_ID - 1] || '');
  } catch (e) { return ''; }
}

function msgrMenuAnswer_(pageId, psid, topic) {
  if (!Object.prototype.hasOwnProperty.call(CUST_MENU_, topic)) return '';
  if (topic === 'human') msgrTellOwnerHuman_(pageId, psid);
  return custTopicText_(topic, topic === 'status' ? { orderId: msgrChatOrderId_(pageId, psid) } : null);
}

/** Messenger chats are not alerted one by one, so a customer who asks for a person is. Once an hour per chat. */
function msgrTellOwnerHuman_(pageId, psid) {
  try {
    if (custOnce_('ask', pageId, psid, 3600)) sendTelegramText_('🙋 Messenger-এ একজন গ্রাহক কথা বলতে চান · ' + msgrPageName_(pageId) + '\n\nউত্তর দিন: https://muslimabaya.com/admin-inbox');
  } catch (e) {}
}

function whatsappVerify_(e) {
  var props = PropertiesService.getScriptProperties();
  var want = String(props.getProperty('WHATSAPP_WEBHOOK_VERIFY_TOKEN') || '');
  var p = (e && e.parameter) || {};
  var challenge = String(p['hub.challenge'] || '');
  if (want && p['hub.mode'] === 'subscribe' && p['hub.verify_token'] === want && challenge && challenge.length <= 200) {
    return ContentService.createTextOutput(challenge);
  }
  return ContentService.createTextOutput('forbidden');
}

function whatsappSignatureValid_(raw, signature) {
  return hmacSha256Matches_(raw, String(PropertiesService.getScriptProperties().getProperty('WHATSAPP_APP_SECRET') || ''), signature);
}

/** Constant-time check of a "sha256=<hex>" signature. */
function hmacSha256Matches_(raw, secret, signature) {
  var match = /^sha256=([0-9a-f]{64})$/i.exec(String(signature || ''));
  if (!secret || !match) return false;
  var bytes = Utilities.computeHmacSha256Signature(String(raw || ''), secret, Utilities.Charset.UTF_8);
  var actual = bytes.map(function (b) { var n = b < 0 ? b + 256 : b; return ('0' + n.toString(16)).slice(-2); }).join('');
  var expected = match[1].toLowerCase();
  var diff = actual.length ^ expected.length;
  for (var i = 0; i < Math.min(actual.length, expected.length); i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

function whatsappWebhookMessageText_(message) {
  if (!message) return '';
  if (message.type === 'text') return String((message.text && message.text.body) || '');
  if (message.type === 'reaction') return '';
  if (message.type === 'interactive') {
    var picked = message.interactive || {};
    return String((picked.list_reply || picked.button_reply || {}).title || '[interactive]');
  }
  if (message.type === 'button') return String((message.button || {}).text || '[button]'); // a template's button
  // A photo's caption is kept: "[image] দাম কত?".
  var caption = String((message[message.type] || {}).caption || '').trim();
  if (caption) return '[' + String(message.type).slice(0, 40) + '] ' + caption;
  return message.type ? '[' + String(message.type).slice(0, 40) + ']' : '[message]';
}

/** A Cloud API number has no phone app, so every new customer message is also sent to the owner's Telegram. */
function whatsappMessageLabel_(text) {
  var labels = { '[image]': '📷 ছবি', '[audio]': '🎤 ভয়েস', '[video]': '🎬 ভিডিও', '[document]': '📄 ফাইল', '[sticker]': '😊 স্টিকার', '[location]': '📍 লোকেশন' };
  var m = /^(\[[a-z]+\]) ([\s\S]+)$/.exec(String(text || ''));
  if (m && labels[m[1]]) return labels[m[1]] + ': ' + m[2].slice(0, 900);
  return labels[text] || String(text || '').slice(0, 1000);
}

function whatsappNotifyOwner_(waId, name, text, message) {
  var fromAd = !!(message && message.referral);
  return telegramOwnerMessage_(message, '💬 নতুন WhatsApp মেসেজ' + (fromAd ? ' · 📢 বিজ্ঞাপন থেকে' : '') + '\n' +
    (name ? name + ' · ' : '') + '+' + String(waId).replace(/\D/g, '') + '\n\n' +
    whatsappMessageLabel_(text) + '\n\n' +
    '↩️ উত্তর দিতে এই মেসেজে Reply করুন, বা ইনবক্সে যান: https://muslimabaya.com/admin-inbox' +
    waClosedNote_());
}

function handleWhatsAppWebhookRelay_(e) {
  var raw = String(param_(e, 'Payload') || '');
  var signature = String(param_(e, 'Signature') || '');
  if (!raw || raw.length > 1024 * 1024 || !whatsappSignatureValid_(raw, signature)) {
    return ContentService.createTextOutput('forbidden');
  }
  var body;
  try { body = JSON.parse(raw); } catch (parseErr) { return ContentService.createTextOutput('bad json'); }
  if (!body || body.object !== 'whatsapp_business_account') return ContentService.createTextOutput('ignored');
  var expectedPhoneId = String(PropertiesService.getScriptProperties().getProperty('WHATSAPP_PHONE_NUMBER_ID') || '');
  var processingFailed = false;
  try {
    (body.entry || []).forEach(function (entry) {
      (entry.changes || []).forEach(function (change) {
        if (change.field !== 'messages') return;
        var value = change.value || {};
        var receivedPhoneId = String((value.metadata || {}).phone_number_id || '');
        if (!expectedPhoneId || receivedPhoneId !== expectedPhoneId) return;
        var names = {};
        (value.contacts || []).forEach(function (c) {
          var id = String(c.wa_id || c.user_id || '');
          if (id) names[id] = String((c.profile || {}).name || '');
        });
        if (value.statuses) { waPaymentProblem_(value.statuses); waConfirmFailed_(value.statuses); }
        (value.messages || []).forEach(function (message) {
          var recipient = String(message.from || message.user_id || '');
          var mid = String(message.id || '');
          if (!recipient || !mid) return;
          // A staff phone answering a customer, or an owner command (WhatsAppRelay.gs): never a customer chat itself.
          if (waRelayHandleStaff_(message)) return;
          // Click-to-WhatsApp ads attach this to the first inbound message of the conversation;
          // save it so a later Meta Purchase CAPI event for this customer (sendToFacebookCAPI) can
          // credit the ad that actually started the chat (waStoreCtwaClid_/waRecallCtwaClid_ in
          // WhatsAppCatalogBot.gs).
          if (message.referral && message.referral.ctwa_clid) {
            try { waStoreCtwaClid_(recipient, message.referral.ctwa_clid, message.referral.source_id); } catch (refErr) {}
          }
          if (message.type === 'reaction') {
            try { msgrSetReaction_(WA_CHANNEL_ID_, recipient, (message.reaction || {}).message_id, 'them', (message.reaction || {}).emoji || ''); } catch (reactErr) {}
            return;
          }
          var text = whatsappWebhookMessageText_(message);
          if (!text) return;
          var contactsSh = msgrContactsSheet_();
          var contactRows = contactsSh.getDataRange().getValues();
          var isNew = msgrFindContactRow_(contactRows, WA_CHANNEL_ID_, recipient) === -1;
          var attachments = message.type === 'text' ? [] : [{ type: String(message.type || 'file') }];
          var ad = null;
          try { ad = waAdReferral_(message); } catch (adErr) {}
          var recorded = msgrRecordMessage_(WA_CHANNEL_ID_, recipient, 'in', text, mid, '', ad ? 'yes' : '', attachments, names[recipient] || '', (message.context || {}).id);
          if (recorded && ad) { try { inboxStoreAd_(WA_CHANNEL_ID_, recipient, ad); } catch (adStoreErr) {} }
          if (recorded) {
            try { waRelayAnnounce_(recipient, names[recipient] || '', text, message); } catch (notifyErr) {}
          }
          if (!recorded) return;
          var rawBody = message.text && message.text.body;
          // Keyword-based complaint detection for customer messages (never the owner's own
          // number) — logs to the Complaints sheet and alerts the owner, but never changes
          // what the bot replies to the customer below.
          try {
            if (rawBody && normalizePhone_(recipient) !== COURIER_APPROVAL_OWNER_PHONE_) {
              waAssistantCheckComplaint_(recipient, names[recipient] || '', rawBody);
            }
          } catch (complaintErr) {}
          // WhatsAppConfirm.gs: "yes" to an order confirmation. Else CustomerHelp.gs: product, order, menu and FAQ
          // answers; nothing while a person is answering.
          var answer = null;
          try { answer = waConfirmAnswer_(recipient, message); } catch (confirmErr) {}
          answer = answer || custWhatsAppAnswer_(recipient, message, isNew);
          if (!answer.text) return;
          var reply = waOwnChannelText_(answer.text);
          var sent = custSendWhatsApp_(recipient, reply, answer.menu);
          if (sent && sent.ok) {
            msgrRecordMessage_(WA_CHANNEL_ID_, recipient, 'out', reply, sent.messageId || '', 'Bot', '');
          } else {
            try { recordAutomationLog_('WHATSAPP_AUTO_REPLY', false, 0, 0, 'send failed · ' + String((sent && (sent.error || sent.code)) || 'unknown').slice(0, 160)); } catch (logErr) {}
          }
        });
      });
    });
  } catch (err) {
    processingFailed = true;
    try { recordAutomationLog_('WHATSAPP_WEBHOOK', false, 0, 0, String(err && err.message || err).slice(0, 200)); } catch (logErr2) {}
  }
  return ContentService.createTextOutput(processingFailed ? 'TEMPORARY_ERROR' : 'EVENT_RECEIVED');
}

function setupMessengerProfileForAllPages_() {
  var pageIds = Object.keys(MSGR_PAGES);
  var results = {};
  pageIds.forEach(function (pid) {
    var token = getPageAccessToken_(pid);
    if (!token) { results[pid] = { ok: false, error: 'NO_TOKEN' }; return; }
    var payload = {
      get_started: { payload: 'GET_STARTED' },
      greeting: [{ locale: 'default', text: 'আসসালামু আলাইকুম {{user_first_name}}! Muslim Abaya-তে স্বাগতম। অর্ডার স্ট্যাটাস, দাম বা ডেলিভারি নিয়ে জানতে মেসেজ করুন।' }]
    };
    var res = UrlFetchApp.fetch('https://graph.facebook.com/v21.0/me/messenger_profile?access_token=' + encodeURIComponent(token), {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
    results[pid] = { ok: res.getResponseCode() === 200, body: res.getContentText() };
  });
  return results;
}

function setupMessengerProfileForAllPagesFromMenu() {
  var r = setupMessengerProfileForAllPages_();
  SpreadsheetApp.getUi().alert('Messenger profile setup ফলাফল:\n' + JSON.stringify(r, null, 2).slice(0, 900));
}

var MSGR_PAGE_ID = '964928770039259';
var MSGR_DATASET_ID = '1141629002088045';
var MSGR_SHEET = 'MessengerContacts';
var MSGR_MSG_SHEET = 'MessengerMessages';

// ===== Multi-Page Messenger Inbox =====
// প্রতিটি Page-এর Page Access Token রাখুন Script Properties-এ:
//   MSGR_PAGE_TOKEN_<PageID>   (যেমন MSGR_PAGE_TOKEN_381729145014885)
// পুরোনো MSGR_PAGE_TOKEN শুধু MSGR_PAGE_ID Page-এর জন্য fallback।
// "Luxury Dress" (258170054039575) was removed on the owner's request (Nov 2026): its token stopped working
// and it is no longer managed here. Its old conversations stay in the sheet.
var MSGR_PAGES = {
  '964928770039259': 'Luxury Dress BD',
  '381729145014885': 'Muslim Abaya',
  '1373328422533938': 'Luluatun Noor',
  '1343804848819482': 'Muslimabaya.com'
};
var MSGR_STATUSES = ['নতুন', 'দাম জিজ্ঞেস', 'অর্ডার কনফার্ম', 'ডেলিভারি হয়েছে', 'বাতিল', 'স্প্যাম'];
// Spam/promotion chats: hidden from the normal list and left out of every count.
var MSGR_SPAM_STATUS = 'স্প্যাম';
// Meta lets a Page reply only within 24 hours of the customer's last message.
var MSGR_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;
var MSGR_CONFIRMED_STATUS = 'অর্ডার কনফার্ম';
var MSGR_DELIVERED_STATUS = 'ডেলিভারি হয়েছে';
// Contacts sheet columns (1-based)
var MC = { PSID: 1, NAME: 2, FIRST: 3, LAST: 4, FROM_AD: 5, PAGE: 6, STATUS: 7, ASSIGNED: 8,
  LAST_MSG: 9, LAST_DIR: 10, UNREAD: 11, ORDER_ID: 12, ORDER_VALUE: 13, PURCHASE_SENT: 14, NOTES: 15, PROFILE: 16,
  SEEN: 17, DELIVERED: 18, LAST_IN: 19,
  AD: 20,        // "ad:<id>" of the ad the chat came from
  FOLLOWED: 21,  // last follow-up sent, or set aside
  LINK: 22 };    // who set the order: 'auto' (phone match) or 'manual'
var MC_HEADERS = ['PSID', 'Name', 'FirstSeen', 'LastSeen', 'FromAd', 'PageId', 'Status', 'AssignedTo',
  'LastMessage', 'LastDirection', 'Unread', 'OrderId', 'OrderValue', 'PurchaseSent', 'Notes', 'ProfilePic',
  'SeenUpTo', 'DeliveredUpTo', 'LastIncoming', 'AdId', 'FollowUpAt', 'OrderLink'];

function msgrPageToken_(pageId) {
  var props = PropertiesService.getScriptProperties();
  var t = props.getProperty('MSGR_PAGE_TOKEN_' + String(pageId || ''));
  if (!t && String(pageId) === MSGR_PAGE_ID) t = props.getProperty('MSGR_PAGE_TOKEN');
  return String(t || '').trim();
}

function msgrPageName_(pageId) {
  if (String(pageId) === WA_CHANNEL_ID_) return 'WhatsApp Business';
  return MSGR_PAGES[String(pageId)] || String(pageId || '');
}

function msgrContactsSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(MSGR_SHEET) || ss.insertSheet(MSGR_SHEET);
  var lastCol = Math.max(sh.getLastColumn(), 1);
  var head = sh.getLastRow() ? sh.getRange(1, 1, 1, lastCol).getValues()[0] : [];
  if (!head[MC.NOTES - 1]) sh.getRange(1, 1, 1, MC_HEADERS.length).setValues([MC_HEADERS]);
  if (!head[MC.PROFILE - 1]) sh.getRange(1, MC.PROFILE).setValue('ProfilePic');
  // Header only; the fast read-only copy (Cloudflare edge) cannot write and does not need it.
  if (!head[MC.SEEN - 1]) { try { sh.getRange(1, MC.SEEN, 1, 2).setValues([['SeenUpTo', 'DeliveredUpTo']]); } catch (hdrErr) {} }
  if (!head[MC.LAST_IN - 1]) { try { sh.getRange(1, MC.LAST_IN).setValue('LastIncoming'); } catch (hdrErr2) {} }
  if (!head[MC.LINK - 1]) { try { sh.getRange(1, MC.AD, 1, 3).setValues([['AdId', 'FollowUpAt', 'OrderLink']]); } catch (hdrErr3) {} }
  return sh;
}

function msgrMessagesSheet_() {
  var sh = ensureSheet_(MSGR_MSG_SHEET, ['Time', 'PageId', 'PSID', 'Direction', 'Text', 'MID', 'By', 'Attachments']);
  if (sh.getRange(1, 8).getValue() !== 'Attachments') sh.getRange(1, 8).setValue('Attachments');
  // Added later; a missing title never blocks reading (the Cloudflare read copy cannot write).
  try {
    if (sh.getRange(1, 9).getValue() !== 'ReplyTo') sh.getRange(1, 9).setValue('ReplyTo');
    if (sh.getRange(1, 10).getValue() !== 'Reactions') sh.getRange(1, 10).setValue('Reactions');
  } catch (hdrErr) {}
  return sh;
}

/** A Meta message id (Messenger "m_…" / WhatsApp "wamid.…"), else ''. */
function msgrMid_(value) {
  var v = String(value || '').trim();
  return /^[A-Za-z0-9._:=+\/$-]{5,400}$/.test(v) ? v : '';
}

/** Row number of one message of this chat (newest 5000 rows), or -1. */
function msgrFindMessageRow_(values, pageId, psid, mid) {
  for (var i = values.length - 1, floor = Math.max(1, values.length - 5000); i >= floor; i--) {
    if (String(values[i][5] || '') === mid && String(values[i][1] || '') === String(pageId) && String(values[i][2]) === String(psid)) return i + 1;
  }
  return -1;
}

/** Reactions of one message: { us: '❤️', them: '👍' }; unreadable or empty → {}. */
function msgrReactions_(value) {
  try { var o = JSON.parse(String(value || '{}')); return o && typeof o === 'object' ? { us: String(o.us || ''), them: String(o.them || '') } : {}; } catch (e) { return {}; }
}

/** Saves (or clears, emoji '') the shop's ("us") or the customer's ("them") reaction on a message. */
function msgrSetReaction_(pageId, psid, mid, who, emoji) {
  var id = msgrMid_(mid);
  if (!id) return false;
  var sh = msgrMessagesSheet_();
  var values = sh.getDataRange().getValues();
  var rowNum = msgrFindMessageRow_(values, pageId, psid, id);
  if (rowNum === -1) return false;
  var cur = msgrReactions_(values[rowNum - 1][9]);
  cur[who] = String(emoji || '').slice(0, 16);
  sh.getRange(rowNum, 10).setValue(cur.us || cur.them ? JSON.stringify(cur) : '');
  return true;
}

// Rows written before multi-Page support have no PageId: they belong to MSGR_PAGE_ID.
function msgrRowPageId_(row) {
  return String(row[MC.PAGE - 1] || '') || MSGR_PAGE_ID;
}

function msgrFindContactRow_(values, pageId, psid) {
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][MC.PSID - 1]) === String(psid) && msgrRowPageId_(values[i]) === String(pageId)) {
      return i + 1;
    }
  }
  return -1;
}

function msgrEventText_(ev) {
  if (ev.message) {
    if (ev.message.text) return String(ev.message.text);
    var atts = ev.message.attachments || (ev.message.attachment ? [ev.message.attachment] : []);
    if (atts.length) return '[' + atts.map(function (a) { return a.type || 'attachment'; }).join(', ') + ']';
    if (ev.message.sticker_id) return '[স্টিকার]';
    if (ev.message.quick_reply) return '[দ্রুত উত্তর]';
    // Keep a visible diagnostic instead of silently saving an empty "[message]".
    return '[মিডিয়া/মেসেজের তথ্য Meta পাঠায়নি]';
  }
  if (ev.postback) return '[বাটন] ' + String(ev.postback.title || ev.postback.payload || '');
  if (ev.referral) return '[বিজ্ঞাপন/লিংক থেকে এসেছে]';
  return '';
}

// Webhook: saves every conversation (all connected Pages) + each message.

/** Customer saw (read) / received (delivery) every message we sent up to `watermark` (ms). Only moves forward. */
function msgrMarkReceipt_(pageId, psid, kind, watermark) {
  var sh = msgrContactsSheet_();
  var values = sh.getDataRange().getValues();
  var rowNum = msgrFindContactRow_(values, pageId, psid);
  if (rowNum === -1 || !watermark) return false;
  var col = kind === 'read' ? MC.SEEN : MC.DELIVERED;
  var cur = values[rowNum - 1][col - 1];
  var curMs = cur instanceof Date ? cur.getTime() : (Number(cur) || new Date(cur).getTime() || 0);
  if (watermark <= curMs) return false;
  sh.getRange(rowNum, col).setValue(new Date(watermark));
  if (kind === 'read') {
    var del = values[rowNum - 1][MC.DELIVERED - 1];
    var delMs = del instanceof Date ? del.getTime() : (new Date(del).getTime() || 0);
    if (watermark > delMs) sh.getRange(rowNum, MC.DELIVERED).setValue(new Date(watermark));
  }
  return true;
}

function msgrCellMs_(v) {
  if (v instanceof Date) return v.getTime();
  var n = new Date(v).getTime();
  return isFinite(n) ? n : 0;
}

function msgrHasMessageMid_(pageId, mid) {
  if (!mid) return false;
  var values = msgrMessagesSheet_().getDataRange().getValues();
  for (var i = values.length - 1, floor = Math.max(1, values.length - 5000); i >= floor; i--) {
    if (String(values[i][1] || '') === String(pageId) && String(values[i][5] || '') === String(mid)) return true;
  }
  return false;
}

/**
 * Records a reply the Page sent outside the admin inbox (Meta Business Suite, the Messenger app, a
 * Page bot) so the admin inbox shows the whole conversation. Messages sent from the admin inbox carry
 * metadata "ma_admin" and are already recorded; the site's auto-replies carry "ma_bot" and are shown
 * as "Bot". Needs the Page's webhook field "message_echoes".
 */
function msgrRecordEcho_(pageId, ev) {
  var m = ev.message || {};
  var meta = String(m.metadata || '');
  if (meta === 'ma_admin') return false;
  var psid = ev.recipient && ev.recipient.id;
  if (!psid || String(psid) === String(pageId)) return false;
  var text = msgrEventText_(ev);
  if (!text) return false;
  var by = meta === 'ma_bot' ? 'Bot' : 'Facebook inbox';
  return msgrRecordMessage_(pageId, String(psid), 'out', m.text ? text : '', m.mid ? String(m.mid) : '', by, '', m.attachments, '', m.reply_to && m.reply_to.mid);
}

function msgrRecordMessage_(pageId, psid, direction, text, mid, by, fromAd, attachments, contactName, replyTo) {
  var lock = null;
  // Events without a message id (an ad click, for example) wait too: they arrive together with the first message.
  if (typeof LockService !== 'undefined') {
    lock = LockService.getScriptLock();
    try { lock.waitLock(10000); }
    catch (lockErr) {
      if (mid) throw lockErr;
      lock = null; // Without an id nothing retries it, so it is still recorded.
    }
  }
  try {
    if (mid && msgrHasMessageMid_(pageId, mid)) return false;
    var now = new Date();
    msgrMessagesSheet_().appendRow([now, pageId, psid, direction, String(text || '').slice(0, 2000), mid || '', by || '', JSON.stringify(msgrAttachments_(attachments)), String(replyTo || '').slice(0, 400), '']);
    var sh = msgrContactsSheet_();
    var values = sh.getDataRange().getValues();
    var rowNum = msgrFindContactRow_(values, pageId, psid);
    // A photo or voice message without words shows as "📷 ছবি" / "🎤 …" in the list, not as an empty line.
    var preview = String(text || '').slice(0, 200) || (attachments && attachments.length ? '[' + msgrAttachments_(attachments).map(function (a) { return a.type; }).join(', ') + ']' : '');
    if (rowNum === -1) {
      var row = new Array(MC_HEADERS.length);
      for (var i = 0; i < row.length; i++) row[i] = '';
      row[MC.PSID - 1] = psid;
      var profile = pageId === WA_CHANNEL_ID_ ? { name: String(contactName || ''), profile_pic: '' } : getMessengerProfile_(psid, pageId);
      row[MC.NAME - 1] = profile.name || '';
      row[MC.PROFILE - 1] = profile.profile_pic || '';
      row[MC.FIRST - 1] = now;
      row[MC.LAST - 1] = now;
      row[MC.FROM_AD - 1] = fromAd || '';
      row[MC.PAGE - 1] = pageId;
      row[MC.STATUS - 1] = MSGR_STATUSES[0];
      row[MC.LAST_MSG - 1] = preview;
      row[MC.LAST_DIR - 1] = direction;
      row[MC.UNREAD - 1] = direction === 'in' ? 1 : 0;
      if (direction === 'in') row[MC.LAST_IN - 1] = now;
      sh.appendRow(row);
      return true;
    }
    var cur = values[rowNum - 1];
    while (cur.length < MC_HEADERS.length) cur.push('');
    // A person writing again to a silent customer (from here or from Facebook's own inbox) is the follow-up.
    if (direction === 'out' && by !== 'Bot' && String(cur[MC.LAST_DIR - 1]) === 'out' && now.getTime() - msgrCellMs_(cur[MC.LAST - 1]) >= 7200000) cur[MC.FOLLOWED - 1] = now;
    if (direction === 'out' && typeof custNoteOutgoing_ === 'function') custNoteOutgoing_(pageId, psid, by, msgrCellMs_(cur[MC.LAST_IN - 1]));
    cur[MC.LAST - 1] = now;
    cur[MC.PAGE - 1] = pageId;
    cur[MC.LAST_MSG - 1] = preview;
    cur[MC.LAST_DIR - 1] = direction;
    // An automatic answer is not a person's answer: the chat stays "to answer" until someone opens it or replies.
    var waiting = parseInt(cur[MC.UNREAD - 1], 10) || 0;
    cur[MC.UNREAD - 1] = direction === 'in' ? waiting + 1 : (by === 'Bot' ? waiting : 0);
    while (cur.length < MC_HEADERS.length) cur.push('');
    if (direction === 'in') cur[MC.LAST_IN - 1] = now;
    if (fromAd) cur[MC.FROM_AD - 1] = 'yes';
    if (!cur[MC.STATUS - 1]) cur[MC.STATUS - 1] = MSGR_STATUSES[0];
    if (!cur[MC.NAME - 1]) cur[MC.NAME - 1] = pageId === WA_CHANNEL_ID_ ? String(contactName || '') : getMessengerName_(psid, pageId);
    while (cur.length < MC_HEADERS.length) cur.push('');
    sh.getRange(rowNum, 1, 1, MC_HEADERS.length).setValues([cur.slice(0, MC_HEADERS.length)]);
    return true;
  } finally {
    if (lock) {
      // Saved before the next event looks for this customer's row.
      try { SpreadsheetApp.flush(); } catch (flushErr) {}
      lock.releaseLock();
    }
  }
}

// Kept for compatibility with older callers.
function upsertMessengerContact_(sh, psid, fromAd) {
  msgrRecordMessage_(MSGR_PAGE_ID, psid, 'in', '', '', '', fromAd);
}

function msgrAttachments_(items) {
  if (typeof items === 'string') { try { items = JSON.parse(items); } catch (e) { items = []; } }
  if (items && !Array.isArray(items) && items.type) items = [items];
  return (Array.isArray(items) ? items : []).slice(0, 20).map(function (a) {
    a = a || {};
    var payload = a.payload || {};
    var url = String(a.url || a.image_url || payload.url || payload.image_url || payload.src || '');
    var type = String(a.type || (payload.sticker_id ? 'sticker' : 'file')).toLowerCase();
    return { type: type, url: /^https:\/\//i.test(url) ? url : '' };
  });
}

function getMessengerProfile_(psid, pageId) {
  var key = 'msgr_profile_' + pageId + '_' + psid;
  var cache = CacheService.getScriptCache();
  var cached = cache.get(key);
  if (cached) { try { return JSON.parse(cached); } catch (e) {} }
  try {
    var token = msgrPageToken_(pageId || MSGR_PAGE_ID);
    if (!token) return { error: 'NO_PAGE_TOKEN: Script Properties-এ MSGR_PAGE_TOKEN_' + (pageId || MSGR_PAGE_ID) + ' নেই' };
    var res = UrlFetchApp.fetch('https://graph.facebook.com/v25.0/' + encodeURIComponent(psid) +
      '?fields=first_name,last_name,profile_pic', {
        headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true
      });
    if (res.getResponseCode() !== 200) {
      // Keep Facebook's reason (e.g. missing "Business Asset User Profile Access") so the inbox can show it.
      var err = {};
      try { err = (JSON.parse(res.getContentText()) || {}).error || {}; } catch (pe) {}
      var why = { error: ('#' + (err.code || res.getResponseCode()) + (err.error_subcode ? '/' + err.error_subcode : '') + ' ' + String(err.message || 'Facebook profile API refused')).slice(0, 220) };
      cache.put(key, JSON.stringify(why), 300);
      return why;
    }
    var body = JSON.parse(res.getContentText()) || {};
    var profile = { name: [body.first_name, body.last_name].filter(Boolean).join(' '), profile_pic: body.profile_pic || '' };
    cache.put(key, JSON.stringify(profile), 3600);
    return profile;
  } catch (e) { return {}; }
}

function getMessengerName_(psid, pageId) {
  return getMessengerProfile_(psid, pageId).name || '';
}

// Call when a Messenger order becomes Confirmed/Delivered.
function sendMessengerPurchase_(psid, value, orderId, pageId) {
  if (metaTrackingOff_()) return { ok: false, code: 'TRACKING_OFF', body: 'Meta ট্র্যাকিং এখন বন্ধ আছে।' };
  var page = String(pageId || MSGR_PAGE_ID);
  var token = msgrPageToken_(page);
  if (!token || !psid) return { ok: false, code: 'MISSING' };
  var payload = {
    data: [{
      event_name: 'Purchase',
      event_time: Math.floor(Date.now() / 1000),
      event_id: 'msgr_' + String(orderId || psid),
      action_source: 'business_messaging',
      messaging_channel: 'messenger',
      user_data: { page_id: page, page_scoped_user_id: String(psid) },
      custom_data: { currency: 'BDT', value: parseOrderValue_(value) }
    }]
  };
  var props = PropertiesService.getScriptProperties();
  var datasetProperty = 'MSGR_DATASET_ID_' + page;
  var datasetId = props.getProperty(datasetProperty) || MSGR_DATASET_ID;
  // The Muslim Abaya Page must use its owner-confirmed dataset. Preserve custom datasets for other Pages.
  if (page === MSGR_PAGE_ID && String(datasetId || '').trim() !== MSGR_DATASET_ID) {
    datasetId = MSGR_DATASET_ID;
    props.setProperty(datasetProperty, datasetId);
  }
  var res = UrlFetchApp.fetch('https://graph.facebook.com/v25.0/' + datasetId +
    '/events?access_token=' + encodeURIComponent(token), {
      method: 'post', contentType: 'application/json',
      payload: JSON.stringify(payload), muteHttpExceptions: true
    });
  return { ok: res.getResponseCode() === 200, body: res.getContentText() };
}

// ── Inbox admin API (RecordType = Inbox*) ──

function inboxRateLimit_(token) {
  windowRateLimit_('rl_inbox_', String(token || 'x').slice(0, 48), 600);
}

function adminRateLimit_(token) {
  windowRateLimit_('rl_admin_', String(token || 'x').slice(0, 48), 300);
}

// Admin or staff accounts from the Admins sheet can use the inbox.
function verifyInboxSession_(token) {
  return verifyAdminSession_(token);
}

function handleInboxRequest_(type, e) {
  var token = param_(e, 'Token');
  inboxRateLimit_(token);
  var v = verifyInboxSession_(token);
  if (!v.ok) return v;
  if (type === 'InboxList') return inboxList_(e);
  if (type === 'InboxThread') return inboxThread_(e);
  if (type === 'InboxProfile') return inboxProfile_(e);
  if (type === 'InboxReply') return inboxReply_(e, v);
  if (type === 'InboxProductCard') return inboxProductCard_(e, v);
  if (type === 'InboxUpdate') return inboxUpdate_(e, v);
  if (type === 'InboxTeach') return inboxTeachCorrection_(e, v);
  if (type === 'InboxPhoto') return inboxMedia_(e, v, 'image');
  if (type === 'InboxVoice') return inboxMedia_(e, v, 'audio');
  if (type === 'InboxReact') return inboxReact_(e);
  if (type === 'InboxAds') return inboxAds_();
  if (type === 'InboxSync') return inboxSyncFacebook_(); // InboxSync.gs
  if (type === 'InboxAdProduct') return inboxAdProduct_(e, v);
  if (type === 'InboxQuickGet') return inboxQuickGet_();
  if (type === 'InboxQuickSave') return inboxQuickSave_(e);
  return { ok: false, error: 'UNKNOWN_TYPE' };
}

/**
 * Admin inbox → "✏️ ভুল? ঠিক করুন": a staff member marks a past bot reply wrong and supplies the
 * right answer. Stored in BotCorrections (WhatsAppCatalogBot.gs); every future question whose
 * words overlap enough with the taught keywords gets this answer automatically from then on —
 * no redeploy needed. Keywords default to the customer's own question when the admin doesn't
 * narrow them.
 */
function inboxTeachCorrection_(e, session) {
  var question = String(param_(e, 'Question') || '').trim();
  var answer = String(param_(e, 'Answer') || '').trim();
  var keywords = String(param_(e, 'Keywords') || '').trim() || question;
  var channel = String(param_(e, 'PageId') || '').trim();
  if (!answer) return { ok: false, error: 'MISSING_FIELDS', message: 'সঠিক উত্তরটি লিখুন।' };
  if (answer.length > 1500) return { ok: false, error: 'TOO_LONG', message: 'উত্তর ১৫০০ অক্ষরের বেশি হতে পারবে না।' };
  if (!keywords) return { ok: false, error: 'MISSING_FIELDS', message: 'কোন প্রশ্নে এই উত্তর দেখাবে তা লিখুন।' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    appendRow_(botCorrectionsSheet_(), [
      keywords.slice(0, 300), answer, question.slice(0, 300), channel,
      session.name || session.email || 'Admin', new Date(), 'yes'
    ]);
  } finally {
    lock.releaseLock();
  }
  try { CacheService.getScriptCache().remove(BOT_CORRECTIONS_CACHE_KEY_); } catch (cacheErr) {}
  return { ok: true };
}

function msgrTeamNames_() {
  var out = [];
  try {
    var data = getAdminsSheet_().getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][5] || '') === 'blocked') continue;
      var n = String(data[i][2] || data[i][0] || '').trim();
      if (n && out.indexOf(n) === -1) out.push(n);
    }
  } catch (err) {}
  return out;
}

/**
 * "ফলো-আপ বাকি": we wrote last, the customer has been silent for 2 hours, Meta's 24-hour window is still open, there is
 * no order yet, and nobody has followed up since their last message.
 */
function msgrNeedsFollowUp_(c, nowMs) {
  return c.lastDirection === 'out' && !c.orderId && !c.spam && (c.status === MSGR_STATUSES[0] || c.status === MSGR_STATUSES[1]) &&
    c.lastInMs > 0 && nowMs - c.lastInMs < MSGR_REPLY_WINDOW_MS && nowMs - c.lastSeenMs >= 7200000 && c.followedAtMs < c.lastInMs;
}

function msgrContactFromRow_(r) {
  var pageId = msgrRowPageId_(r);
  return {
    psid: String(r[MC.PSID - 1]),
    name: String(r[MC.NAME - 1] || ''),
    profilePic: String(r[MC.PROFILE - 1] || ''),
    firstSeen: formatCell_(r[MC.FIRST - 1]),
    lastSeen: formatCell_(r[MC.LAST - 1]),
    lastSeenMs: r[MC.LAST - 1] instanceof Date ? r[MC.LAST - 1].getTime() : (new Date(r[MC.LAST - 1]).getTime() || 0),
    fromAd: String(r[MC.FROM_AD - 1] || '') === 'yes',
    pageId: pageId,
    pageName: msgrPageName_(pageId),
    status: String(r[MC.STATUS - 1] || MSGR_STATUSES[0]),
    assignedTo: String(r[MC.ASSIGNED - 1] || ''),
    lastMessage: String(r[MC.LAST_MSG - 1] || ''),
    lastDirection: String(r[MC.LAST_DIR - 1] || ''),
    unread: parseInt(r[MC.UNREAD - 1], 10) || 0,
    orderId: String(r[MC.ORDER_ID - 1] || ''),
    orderValue: String(r[MC.ORDER_VALUE - 1] || ''),
    purchaseSent: !!r[MC.PURCHASE_SENT - 1],
    notes: String(r[MC.NOTES - 1] || ''),
    seenAtMs: msgrCellMs_(r[MC.SEEN - 1]),
    deliveredAtMs: msgrCellMs_(r[MC.DELIVERED - 1]),
    // Last customer message; older rows (before this column) fall back to LastSeen when the last message was theirs.
    lastInMs: msgrCellMs_(r[MC.LAST_IN - 1]) || (String(r[MC.LAST_DIR - 1] || '') === 'in' ? msgrCellMs_(r[MC.LAST - 1]) : 0),
    spam: String(r[MC.STATUS - 1] || '') === MSGR_SPAM_STATUS,
    adId: String(r[MC.AD - 1] || '').replace(/^ad:/, ''),
    followedAtMs: msgrCellMs_(r[MC.FOLLOWED - 1]),
    orderAuto: String(r[MC.LINK - 1] || '') === 'auto'
  };
}

/**
 * Two events of one new customer that arrived in the same instant could each add a contact row. Every write uses the
 * first row, so the second kept its old "new message" mark for ever. One customer is one conversation here: the first
 * row's status, assignment and notes, with the newest message.
 */
function msgrMergeContacts_(list) {
  var byKey = {}, out = [];
  list.forEach(function (c) {
    var key = c.pageId + '|' + c.psid, first = byKey[key];
    if (!first) { byKey[key] = c; out.push(c); return; }
    if (c.lastSeenMs > first.lastSeenMs) {
      ['lastSeen', 'lastSeenMs', 'lastMessage', 'lastDirection'].forEach(function (k) { first[k] = c[k]; });
    }
    first.unread += c.unread;
    first.lastInMs = Math.max(first.lastInMs, c.lastInMs);
    first.fromAd = first.fromAd || c.fromAd;
    first.adId = first.adId || c.adId;
    first.followedAtMs = Math.max(first.followedAtMs, c.followedAtMs);
  });
  return out;
}

function inboxList_(e) {
  var values = msgrContactsSheet_().getDataRange().getValues();
  var pageFilter = param_(e, 'PageId');
  var statusFilter = param_(e, 'Status');
  var assignedFilter = param_(e, 'AssignedTo');
  var q = String(param_(e, 'Q') || '').toLowerCase();
  var unreadOnly = param_(e, 'Unread') === '1';
  var followOnly = param_(e, 'FollowUp') === '1';
  var nowMs = Date.now();
  var limit = Math.min(Math.max(parseInt(param_(e, 'Limit'), 10) || 150, 1), 300);
  var all = [];
  for (var i = 1; i < values.length; i++) {
    if (!values[i][MC.PSID - 1]) continue;
    all.push(msgrContactFromRow_(values[i]));
  }
  all = msgrMergeContacts_(all);
  // Conversion stats cover every conversation, per Page and overall.
  var stats = { total: 0, unread: 0, fromAd: 0, confirmed: 0, delivered: 0, ordered: 0, followUp: 0, spam: 0, byPage: {} };
  all.forEach(function (c) {
    if (c.spam) { stats.spam++; return; }
    var ps = stats.byPage[c.pageId] || (stats.byPage[c.pageId] = { name: c.pageName, total: 0, confirmed: 0, ordered: 0, unread: 0 });
    var won = c.status === MSGR_CONFIRMED_STATUS || c.status === MSGR_DELIVERED_STATUS;
    stats.total++; ps.total++;
    if (c.unread) { stats.unread++; ps.unread++; }
    if (c.fromAd) stats.fromAd++;
    if (won) { stats.confirmed++; ps.confirmed++; }
    if (won || (c.orderId && c.status !== 'বাতিল')) { stats.ordered++; ps.ordered++; } // also orders still waiting for the call
    c.followUp = msgrNeedsFollowUp_(c, nowMs);
    if (c.followUp) stats.followUp++;
    if (c.status === MSGR_DELIVERED_STATUS) stats.delivered++;
  });
  var list = all.filter(function (c) {
    if (pageFilter && c.pageId !== pageFilter) return false;
    if (statusFilter && c.status !== statusFilter) return false;
    if (!statusFilter && c.spam) return false; // spam shows only when its own filter is picked
    if (assignedFilter === '__none__' && c.assignedTo) return false;
    if (assignedFilter && assignedFilter !== '__none__' && c.assignedTo !== assignedFilter) return false;
    if (unreadOnly && !c.unread) return false;
    if (followOnly && !c.followUp) return false;
    if (q && (c.name + ' ' + c.lastMessage + ' ' + c.orderId + ' ' + c.notes).toLowerCase().indexOf(q) === -1) return false;
    return true;
  });
  // Follow-ups: the one whose 24 hours end first is on top.
  list.sort(function (a, b) { return followOnly ? a.lastInMs - b.lastInMs : b.lastSeenMs - a.lastSeenMs; });
  var pages = Object.keys(MSGR_PAGES).map(function (id) {
    return { id: id, name: MSGR_PAGES[id], connected: !!msgrPageToken_(id) };
  });
  var waProps = PropertiesService.getScriptProperties();
  pages.push({ id: WA_CHANNEL_ID_, name: msgrPageName_(WA_CHANNEL_ID_),
    connected: !!(waProps.getProperty('WHATSAPP_ACCESS_TOKEN') && waProps.getProperty('WHATSAPP_PHONE_NUMBER_ID')) });
  return {
    ok: true,
    contacts: list.slice(0, limit),
    count: list.length,
    stats: stats,
    pages: pages,
    statuses: MSGR_STATUSES,
    team: msgrTeamNames_()
  };
}

function inboxThread_(e) {
  var pageId = param_(e, 'PageId');
  var psid = param_(e, 'PSID');
  if (!pageId || !psid) return { ok: false, error: 'MISSING_FIELDS' };
  var values = msgrMessagesSheet_().getDataRange().getValues();
  var msgs = [];
  for (var i = values.length - 1; i >= 1 && msgs.length < 150; i--) {
    var r = values[i];
    if (String(r[2]) !== psid || String(r[1]) !== pageId) continue;
    msgs.push({ time: formatCell_(r[0]), timeMs: msgrCellMs_(r[0]), direction: String(r[3] || ''), text: String(r[4] || ''), by: String(r[6] || ''), attachments: msgrAttachments_(r[7]), mid: String(r[5] || ''), replyTo: String(r[8] || ''), reactions: msgrReactions_(r[9]) });
  }
  // By time: a reply fetched later from Facebook (InboxSync.gs) belongs where it was sent.
  msgs = msgs.reverse().map(function (m, at) { return { m: m, at: at }; }).sort(function (a, b) { return a.m.timeMs - b.m.timeMs || a.at - b.at; }).map(function (x) { return x.m; });
  var sh = msgrContactsSheet_();
  var cValues = sh.getDataRange().getValues();
  var rowNum = msgrFindContactRow_(cValues, pageId, psid);
  var contact = null;
  if (rowNum !== -1) {
    // Every row of this customer, so a duplicate row cannot stay "new" after the chat was read.
    for (var ri = rowNum; ri <= cValues.length; ri++) {
      var cr = cValues[ri - 1];
      if (String(cr[MC.PSID - 1]) === String(psid) && msgrRowPageId_(cr) === String(pageId) && parseInt(cr[MC.UNREAD - 1], 10)) sh.getRange(ri, MC.UNREAD).setValue(0);
    }
    cValues[rowNum - 1][MC.UNREAD - 1] = 0;
    // Message reads must never wait for the external profile API.
    contact = msgrContactFromRow_(cValues[rowNum - 1]);
  }
  if (contact) {
    for (var mi = msgs.length - 1; mi >= 0; mi--) {
      if (msgs[mi].direction === 'in') { contact.lastInMs = Math.max(contact.lastInMs || 0, msgs[mi].timeMs || 0); break; }
    }
    contact.followUp = msgrNeedsFollowUp_(contact, Date.now());
  }
  return { ok: true, messages: msgs, contact: contact, replyWindowMs: MSGR_REPLY_WINDOW_MS };
}

function inboxProfile_(e) {
  var pageId = param_(e, 'PageId');
  var psid = param_(e, 'PSID');
  if (!pageId || !psid) return { ok: false, error: 'MISSING_FIELDS' };
  var sh = msgrContactsSheet_();
  var values = sh.getDataRange().getValues();
  var rowNum = msgrFindContactRow_(values, pageId, psid);
  if (rowNum === -1) return { ok: false, error: 'NOT_FOUND' };
  if (pageId === WA_CHANNEL_ID_) return { ok: true, contact: msgrContactFromRow_(values[rowNum - 1]), profileError: '' };
  var profile = getMessengerProfile_(psid, pageId);
  var row = values[rowNum - 1];
  if (profile.name && row[MC.NAME - 1] !== profile.name) { row[MC.NAME - 1] = profile.name; sh.getRange(rowNum, MC.NAME).setValue(profile.name); }
  if (profile.profile_pic && row[MC.PROFILE - 1] !== profile.profile_pic) { row[MC.PROFILE - 1] = profile.profile_pic; sh.getRange(rowNum, MC.PROFILE).setValue(profile.profile_pic); }
  return { ok: true, contact: msgrContactFromRow_(row), profileError: profile.name ? '' : String(profile.error || '') };
}

/** Setup button: turn on "seen" / "delivered" receipts for every connected Page (adds message_reads and
 *  message_deliveries, plus message_echoes so replies sent from Meta Business Suite show in the inbox,
 *  to this app's Page subscription, keeping the fields it already has). */
function msgrSubscribeReceipts_() {
  var out = [];
  Object.keys(MSGR_PAGES).forEach(function (pid) {
    var token = msgrPageToken_(pid);
    if (!token) { out.push(MSGR_PAGES[pid] + ': token নেই'); return; }
    try {
      var app = JSON.parse(UrlFetchApp.fetch('https://graph.facebook.com/v25.0/app', { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true }).getContentText() || '{}');
      var subs = JSON.parse(UrlFetchApp.fetch('https://graph.facebook.com/v25.0/me/subscribed_apps', { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true }).getContentText() || '{}');
      var mine = ((subs && subs.data) || []).filter(function (a) { return String(a.id) === String(app.id); })[0] || {};
      var fields = (mine.subscribed_fields || ['messages', 'messaging_postbacks', 'messaging_referrals']).slice();
      ['message_reads', 'message_deliveries', 'message_echoes', 'message_reactions'].forEach(function (f) { if (fields.indexOf(f) === -1) fields.push(f); });
      var res = UrlFetchApp.fetch('https://graph.facebook.com/v25.0/me/subscribed_apps', {
        method: 'post', headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true,
        payload: { subscribed_fields: fields.join(',') }
      });
      var body = {};
      try { body = JSON.parse(res.getContentText()); } catch (je) {}
      out.push(MSGR_PAGES[pid] + ': ' + (res.getResponseCode() === 200 && body.success ? 'চালু ✓' : 'হয়নি — ' + String((body.error && body.error.message) || res.getContentText()).slice(0, 160)));
    } catch (err) { out.push(MSGR_PAGES[pid] + ': ' + String(err.message || err).slice(0, 160)); }
  });
  return out;
}

/** Which Page each saved token really belongs to (a token of another Page gives #100/33 for customers). */
function msgrTokenOwners_() {
  return Object.keys(MSGR_PAGES).map(function (pid) {
    var token = msgrPageToken_(pid);
    if (!token) return MSGR_PAGES[pid] + ': token নেই';
    try {
      var me = JSON.parse(UrlFetchApp.fetch('https://graph.facebook.com/v25.0/me?fields=id,name', { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true }).getContentText() || '{}');
      if (me.error) return MSGR_PAGES[pid] + ': token কাজ করছে না — ' + String(me.error.message || '').slice(0, 120);
      return MSGR_PAGES[pid] + (String(me.id) === pid ? ': token ঠিক Page-এর ✓' : ': ⚠ token অন্য Page-এর (' + me.name + ', ID ' + me.id + ') — MSGR_PAGE_TOKEN_' + pid + ' বদলাতে হবে');
    } catch (err) { return MSGR_PAGES[pid] + ': ' + String(err.message || err).slice(0, 120); }
  });
}

/** Setup button: ask Facebook for the newest unnamed customer's name/photo and report the answer. */
function msgrProfileCheck_() {
  var values = msgrContactsSheet_().getDataRange().getValues();
  var best = null;
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    if (!r[MC.PSID - 1] || String(r[MC.NAME - 1] || '').trim()) continue;
    if (!best || msgrCellMs_(r[MC.LAST - 1]) > msgrCellMs_(best[MC.LAST - 1])) best = r;
  }
  var owners = ' · Token: ' + msgrTokenOwners_().join(' · ');
  if (!best) return 'সব কাস্টমারের নাম আছে।' + owners;
  var pageId = msgrRowPageId_(best);
  CacheService.getScriptCache().remove('msgr_profile_' + pageId + '_' + best[MC.PSID - 1]);
  var p = getMessengerProfile_(String(best[MC.PSID - 1]), pageId);
  return (p.name ? 'Facebook নাম দিচ্ছে ✓ (' + p.name + ')। ইনবক্সে কথোপকথন খুললে নাম/ছবি বসে যাবে।' : 'Facebook নাম/ছবি দিচ্ছে না (' + msgrPageName_(pageId) + '): ' + (p.error || 'কারণ জানা যায়নি')) + owners;
}

/**
 * One Send API call for the inbox. With replyTo (a message id) the customer sees which message is answered.
 * When Meta refuses only that reference (e.g. the message was deleted), the answer still goes, unquoted.
 */
function inboxGraphSend_(token, payload, replyTo) {
  var post = function (data) {
    var res = UrlFetchApp.fetch('https://graph.facebook.com/v25.0/me/messages?access_token=' + encodeURIComponent(token), {
      method: 'post', contentType: 'application/json', payload: JSON.stringify(data), muteHttpExceptions: true
    });
    var body = {};
    try { body = JSON.parse(res.getContentText()) || {}; } catch (err) {}
    return { res: res, body: body, replyTo: '' };
  };
  if (!replyTo) return post(payload);
  var quoted = JSON.parse(JSON.stringify(payload));
  quoted.reply_to = { mid: replyTo };
  var out = post(quoted);
  out.replyTo = replyTo;
  if (out.res.getResponseCode() !== 200 && out.body.error && Number(out.body.error.code) === 100 && !out.body.message_id) return post(payload);
  return out;
}

/** Inbox → 🙂 on a customer's message: the shop's reaction (Emoji '' takes it back). */
function inboxReact_(e) {
  var pageId = param_(e, 'PageId');
  var psid = param_(e, 'PSID');
  var mid = msgrMid_(param_(e, 'MID'));
  var emoji = String(param_(e, 'Emoji') || '');
  if (!pageId || !psid || !mid) return { ok: false, error: 'MISSING_FIELDS' };
  if (emoji && ['❤️', '👍', '😍', '😊', '🙏', '😢'].indexOf(emoji) === -1) return { ok: false, error: 'BAD_EMOJI', message: 'এই রিঅ্যাকশনটি পাঠানো যায় না।' };
  if (msgrFindMessageRow_(msgrMessagesSheet_().getDataRange().getValues(), pageId, psid, mid) === -1) return { ok: false, error: 'NOT_FOUND', message: 'মেসেজটি পাওয়া যায়নি।' };
  if (pageId === WA_CHANNEL_ID_) {
    var wa = sendWhatsAppReaction_(psid, mid, emoji);
    if (!wa || !wa.ok) return { ok: false, error: 'SEND_FAILED', message: String((wa && wa.message) || 'রিঅ্যাকশন পাঠানো যায়নি।').slice(0, 240) };
  } else {
    var token = msgrPageToken_(pageId);
    if (!token) return { ok: false, error: 'NO_PAGE_TOKEN', message: 'এই Page-এর token সেট করা নেই।' };
    var payload = { message_id: mid };
    if (emoji) payload.reaction = emoji;
    var sent = inboxGraphSend_(token, { recipient: { id: psid }, sender_action: emoji ? 'react' : 'unreact', payload: payload }, '');
    if (sent.res.getResponseCode() !== 200) {
      var fbErr = sent.body.error || {};
      return { ok: false, error: 'SEND_FAILED', message: fbErr.error_subcode === 2018278 || fbErr.code === 10
        ? 'শেষ মেসেজের ২৪ ঘণ্টা পার হয়ে গেছে — এখন রিঅ্যাকশন দেওয়া যাবে না।'
        : 'রিঅ্যাকশন যায়নি: ' + String(fbErr.message || ('HTTP ' + sent.res.getResponseCode())).slice(0, 200) };
    }
  }
  // Already with the customer: a storing problem must not look like a failed reaction.
  try { msgrSetReaction_(pageId, psid, mid, 'us', emoji); } catch (saveErr) {}
  return { ok: true, emoji: emoji };
}

function inboxReply_(e, session) {
  var pageId = param_(e, 'PageId');
  var psid = param_(e, 'PSID');
  var replyTo = msgrMid_(param_(e, 'ReplyTo'));
  var text = String(param_(e, 'Text') || '').trim();
  if (!pageId || !psid || !text) return { ok: false, error: 'MISSING_FIELDS', message: 'মেসেজ লিখুন।' };
  if (text.length > 2000) return { ok: false, error: 'TOO_LONG', message: 'মেসেজ ২০০০ অক্ষরের বেশি হতে পারবে না।' };
  if (pageId === WA_CHANNEL_ID_) {
    var waSent = sendWhatsAppText_(psid, text, replyTo);
    if (!waSent || !waSent.ok) return { ok: false, error: 'SEND_FAILED', message: String((waSent && waSent.message) || (waSent && waSent.error) || 'WhatsApp-এ পাঠানো যায়নি।').slice(0, 240) };
    var waLock = LockService.getScriptLock();
    waLock.waitLock(20000);
    try { msgrRecordMessage_(pageId, psid, 'out', text, waSent.messageId || '', session.name || session.email || 'Admin', '', null, '', replyTo); }
    finally { waLock.releaseLock(); }
    return { ok: true, messageId: waSent.messageId || '', chatOrder: chatOrderFromSent_(pageId, text, session.name || session.email || 'Admin') };
  }
  var token = msgrPageToken_(pageId);
  if (!token) {
    return { ok: false, error: 'NO_PAGE_TOKEN', message: 'এই Page-এর token সেট করা নেই (Script Properties → MSGR_PAGE_TOKEN_' + pageId + ')।' };
  }
  var sent = inboxGraphSend_(token, { recipient: { id: psid }, messaging_type: 'RESPONSE', message: { text: text, metadata: 'ma_admin' } }, replyTo);
  var res = sent.res, body = sent.body;
  if (res.getResponseCode() !== 200 || !body.message_id) {
    var fbErr = body.error || {};
    var msg = fbErr.message || ('HTTP ' + res.getResponseCode());
    if (fbErr.error_subcode === 2018278 || fbErr.code === 10) {
      msg = 'শেষ মেসেজের ২৪ ঘণ্টা পার হয়ে গেছে — Meta নিয়মে এখন এখান থেকে উত্তর যাবে না। Business Suite থেকে উত্তর দিন।';
    }
    return { ok: false, error: 'SEND_FAILED', message: msg };
  }
  CacheService.getScriptCache().put('msgr_mid_' + body.message_id, '1', 21600);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    msgrRecordMessage_(pageId, psid, 'out', text, body.message_id, session.name || session.email || 'Admin', '', null, '', sent.replyTo);
  } finally {
    lock.releaseLock();
  }
  return { ok: true, messageId: body.message_id, quoted: !!sent.replyTo, chatOrder: chatOrderFromSent_(pageId, text, session.name || session.email || 'Admin') };
}

/** https link on this shop only (product page / product photo), else ''. */
function msgrShopUrl_(value) {
  var v = String(value || '').trim();
  var m = /^https:\/\/(muslimabaya\.com|images\.muslimabaya\.com)(\/[^\s"'<>]*)?$/.exec(v);
  return m && v.length <= 600 ? v : '';
}

/**
 * Inbox → "🛍 পণ্য": sends a Messenger product card (photo, name, price, "অর্ডার করুন" button) to the customer.
 * Only links and photos of muslimabaya.com are accepted. Same 24-hour rule as text replies.
 */
function inboxProductCard_(e, session) {
  var pageId = param_(e, 'PageId');
  var psid = param_(e, 'PSID');
  var replyTo = msgrMid_(param_(e, 'ReplyTo'));
  if (pageId === WA_CHANNEL_ID_) return { ok: false, error: 'UNSUPPORTED_CHANNEL', message: 'WhatsApp-এ Messenger পণ্য-কার্ড পাঠানো যায় না। পণ্যের লিংক টেক্সট হিসেবে পাঠান।' };
  var title = String(param_(e, 'Title') || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  var subtitle = String(param_(e, 'Subtitle') || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  var url = msgrShopUrl_(param_(e, 'Url'));
  var image = msgrShopUrl_(param_(e, 'ImageUrl'));
  if (!pageId || !psid || !title || !url) return { ok: false, error: 'MISSING_FIELDS', message: 'পণ্যের নাম ও লিংক দরকার।' };
  if (url.indexOf('https://muslimabaya.com/') !== 0) return { ok: false, error: 'BAD_URL', message: 'শুধু muslimabaya.com-এর পণ্য পাঠানো যায়।' };
  var token = msgrPageToken_(pageId);
  if (!token) return { ok: false, error: 'NO_PAGE_TOKEN', message: 'এই Page-এর token সেট করা নেই।' };
  var element = {
    title: title,
    subtitle: subtitle,
    default_action: { type: 'web_url', url: url },
    buttons: [{ type: 'web_url', url: url, title: 'অর্ডার করুন' }]
  };
  if (image) element.image_url = image;
  var sent = inboxGraphSend_(token, { recipient: { id: psid }, messaging_type: 'RESPONSE', message: { metadata: 'ma_admin', attachment: { type: 'template', payload: { template_type: 'generic', elements: [element] } } } }, replyTo);
  var res = sent.res, body = sent.body;
  if (res.getResponseCode() !== 200 || !body.message_id) {
    var fbErr = body.error || {};
    var msg = fbErr.message || ('HTTP ' + res.getResponseCode());
    if (fbErr.error_subcode === 2018278 || fbErr.code === 10) msg = 'শেষ মেসেজের ২৪ ঘণ্টা পার হয়ে গেছে — Meta নিয়মে এখন এখান থেকে পাঠানো যাবে না।';
    return { ok: false, error: 'SEND_FAILED', message: msg };
  }
  CacheService.getScriptCache().put('msgr_mid_' + body.message_id, '1', 21600);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    msgrRecordMessage_(pageId, psid, 'out', '🛍 ' + title + (subtitle ? ' — ' + subtitle : '') + '\n' + url, body.message_id, session.name || session.email || 'Admin', '', null, '', sent.replyTo);
  } finally {
    lock.releaseLock();
  }
  return { ok: true, messageId: body.message_id, quoted: !!sent.replyTo };
}

function inboxUpdate_(e, session) {
  var pageId = param_(e, 'PageId');
  var psid = param_(e, 'PSID');
  if (!pageId || !psid) return { ok: false, error: 'MISSING_FIELDS' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = msgrContactsSheet_();
    var values = sh.getDataRange().getValues();
    var rowNum = msgrFindContactRow_(values, pageId, psid);
    if (rowNum === -1) return { ok: false, error: 'NOT_FOUND', message: 'কথোপকথন পাওয়া যায়নি।' };
    var row = values[rowNum - 1];
    while (row.length < MC_HEADERS.length) row.push('');
    var params = getParams_(e);
    if ('Status' in params) {
      if (MSGR_STATUSES.indexOf(params.Status) === -1) return { ok: false, error: 'BAD_STATUS' };
      row[MC.STATUS - 1] = params.Status;
    }
    if ('AssignedTo' in params) row[MC.ASSIGNED - 1] = String(params.AssignedTo).slice(0, 80);
    if ('OrderId' in params) {
      var newOrderId = String(params.OrderId).slice(0, 60);
      if (newOrderId !== String(row[MC.ORDER_ID - 1] || '')) row[MC.LINK - 1] = 'manual'; // the automatic match leaves it alone
      row[MC.ORDER_ID - 1] = newOrderId;
    }
    if (params.FollowUpDone === '1') row[MC.FOLLOWED - 1] = new Date();
    if ('OrderValue' in params) row[MC.ORDER_VALUE - 1] = String(params.OrderValue).slice(0, 20);
    if ('Notes' in params) row[MC.NOTES - 1] = String(params.Notes).slice(0, 500);
    var purchase = null;
    var won = row[MC.STATUS - 1] === MSGR_CONFIRMED_STATUS || row[MC.STATUS - 1] === MSGR_DELIVERED_STATUS;
    var value = parseOrderValue_(row[MC.ORDER_VALUE - 1]);
    // Send the Purchase event to Meta once per conversation, when it is won and has a value.
    // An automatically matched order reports its own Purchase when it is confirmed; not a second time from here.
    if (pageId !== WA_CHANNEL_ID_ && won && value > 0 && !row[MC.PURCHASE_SENT - 1] && row[MC.LINK - 1] !== 'auto') {
      purchase = sendMessengerPurchase_(psid, value, row[MC.ORDER_ID - 1] || (pageId + '_' + psid), pageId);
      if (purchase.ok) row[MC.PURCHASE_SENT - 1] = new Date();
    }
    sh.getRange(rowNum, 1, 1, MC_HEADERS.length).setValues([row.slice(0, MC_HEADERS.length)]);
    // Same label in Meta's own inbox as the status staff just picked (MessengerLabels.gs).
    var label = null;
    if ('Status' in params && pageId !== WA_CHANNEL_ID_ && typeof msgrLabelForStatus_ === 'function') {
      try { label = msgrLabelForStatus_(pageId, psid, params.Status); } catch (lblErr) {}
    }
    return {
      ok: true,
      label: label && !label.skipped ? { ok: !!label.ok, message: label.ok ? 'Meta ইনবক্সে লেবেল বসানো হয়েছে।' : 'Meta ইনবক্সে লেবেল বসানো যায়নি: ' + String(label.error || '') } : null,
      contact: msgrContactFromRow_(row),
      purchase: purchase ? { ok: purchase.ok, message: purchase.ok ? 'Meta-তে Purchase পাঠানো হয়েছে।' : 'Meta-তে Purchase পাঠানো যায়নি: ' + String(purchase.body || purchase.code || '').slice(0, 200) } : null
    };
  } finally {
    lock.releaseLock();
  }
}

// ================= Abandoned Cart Recovery =================
function ensureAbandonedCartsSheet_() {
  return ensureSheet_('AbandonedCarts', ['Phone', 'Name', 'CartSummary', 'CartValue', 'CreatedAt', 'UpdatedAt', 'Status']);
}

function findAbandonedCartRow_(sheet, phone) {
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0] || '').trim() === String(phone).trim()) return i + 1;
  }
  return -1;
}

function saveCartCheckpoint_(e) {
  var phone = normalizePhone_(param_(e, 'Phone'));
  if (!phone || phone.length < 10) return { ok: false, error: 'INVALID_PHONE' };
  try { rateLimit_('cart_' + phone); } catch (rl) { return { ok: false, error: 'RATE_LIMIT' }; }
  var name = String(param_(e, 'Name') || '').trim();
  var summary = String(param_(e, 'CartSummary') || '').trim().slice(0, 500);
  var value = Number(param_(e, 'CartValue')) || 0;
  if (!summary || value <= 0) return { ok: false, error: 'EMPTY_CART' };
  var sheet = ensureAbandonedCartsSheet_();
  var now = new Date();
  var row = findAbandonedCartRow_(sheet, phone);
  if (row === -1) {
    appendRow_(sheet, [phone, name, summary, value, now, now, 'open']);
  } else {
    var createdAt = sheet.getRange(row, 5).getValue();
    sheet.getRange(row, 2, 1, 6).setValues([[name, summary, value, createdAt, now, 'open']]);
  }
  return { ok: true };
}

// Hourly, from siteUptimeCheck: carts open >=1hr, worth >=500tk, not yet alerted get one
// Telegram message with a ready WhatsApp follow-up link each, so the admin can send in one tap
// from the phone without opening Admin → Growth. Marks Alerted so it is sent only once per cart.
var CART_ALERT_MIN_VALUE_ = 500;
var CART_ALERT_MIN_AGE_MS_ = 60 * 60 * 1000;
function abandonedCartAlertCheck_() {
  try {
    var sheet = ensureAbandonedCartsSheet_();
    if (sheet.getLastColumn() < 8) sheet.getRange(1, 8).setValue('Alerted');
    var data = sheet.getDataRange().getValues();
    var now = Date.now();
    var lines = [];
    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      var status = String(r[6] || '');
      var alerted = String(r[7] || '');
      if (status !== 'open' || alerted) continue;
      var value = Number(r[3]) || 0;
      var createdAt = r[4] instanceof Date ? r[4].getTime() : Date.parse(r[4]);
      if (value < CART_ALERT_MIN_VALUE_) continue;
      if (!isFinite(createdAt) || now - createdAt < CART_ALERT_MIN_AGE_MS_) continue;
      var phone = String(r[0] || '');
      var name = String(r[1] || '');
      var wa = typeof waWebLink_ === 'function' ? waWebLink_(phone) : 'https://wa.me/' + phone.replace(/\D/g, '');
      lines.push('৳' + Math.round(value) + ' — ' + (name || phone) + ' (' + phone + ')\n' + wa);
      sheet.getRange(i + 1, 8).setValue('alerted:' + new Date());
    }
    if (lines.length) {
      var cartAlertText = 'পরিত্যক্ত কার্ট (১ ঘণ্টা+, ৳' + CART_ALERT_MIN_VALUE_ + '+):\n\n' + lines.join('\n\n') +
        '\n\nWhatsApp লিংকে চাপলে ফলো-আপ মেসেজ রেডি থাকবে। বিস্তারিত: Admin → Growth';
      sendTelegramText_('🛒 ' + cartAlertText);
      try { if (typeof waAssistantSendAbandonedAlert_ === 'function') waAssistantSendAbandonedAlert_(cartAlertText); } catch (waCartErr) {}
    }
    return { ok: true, alerted: lines.length };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
}

// Same digit-normalizing as the admin-growth.html waLink() helper, without the message text
// (the Telegram line is short; the admin taps through to WhatsApp and types there).
function waWebLink_(phone) {
  var digits = String(phone || '').replace(/\D/g, '');
  if (digits.indexOf('00880') === 0) digits = digits.slice(2);
  if (digits.indexOf('880') !== 0) {
    if (digits.indexOf('0') === 0) digits = '880' + digits.slice(1);
    else if (digits.indexOf('1') === 0) digits = '880' + digits;
  }
  return 'https://wa.me/' + digits;
}

function markCartConverted_(phone) {
  try {
    var p = normalizePhone_(phone);
    if (!p) return;
    var sheet = ensureAbandonedCartsSheet_();
    var row = findAbandonedCartRow_(sheet, p);
    if (row === -1) return;
    // A cart that turns into an order during the same checkout is just 'converted'. It counts as
    // 'recovered' only if the order came after a follow-up (contacted / alerted) or an hour later.
    var cur = sheet.getRange(row, 1, 1, 8).getValues()[0];
    var lastAt = cur[5] instanceof Date ? cur[5].getTime() : Date.parse(cur[5]);
    var followed = String(cur[6] || '') === 'contacted' || String(cur[7] || '') !== '';
    var late = isFinite(lastAt) && Date.now() - lastAt >= 60 * 60 * 1000;
    if (sheet.getLastColumn() < 9) sheet.getRange(1, 9).setValue('ConvertedAt');
    sheet.getRange(row, 7).setValue(followed || late ? 'recovered' : 'converted');
    sheet.getRange(row, 9).setValue(new Date());
  } catch (err) {}
}

// ================= Back-in-stock waitlist =================
function ensureStockWaitlistSheet_() {
  return ensureSheet_('StockWaitlist', ['ProductId', 'ProductName', 'Contact', 'IsEmail', 'CreatedAt', 'Notified']);
}

function saveBackInStockRequest_(e) {
  var productId = String(param_(e, 'ProductId') || '').trim();
  var productName = String(param_(e, 'ProductName') || '').trim();
  var contactRaw = String(param_(e, 'Contact') || '').trim();
  var contact = normalizeSubscribeContact_(contactRaw);
  if (!productId) return { ok: false, error: 'MISSING_PRODUCT' };
  if (!contact) return { ok: false, error: 'INVALID_CONTACT', message: 'সঠিক ইমেইল বা মোবাইল (01XXXXXXXXX) দিন।' };
  try { rateLimit_('waitlist_' + contact.slice(0, 40)); } catch (rl) { return { ok: false, error: 'RATE_LIMIT' }; }
  var isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact);
  var sheet = ensureStockWaitlistSheet_();
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0] || '').trim() === productId && String(data[i][2] || '').trim().toLowerCase() === contact.toLowerCase()) {
      return { ok: true, message: 'Already on waitlist', duplicate: true };
    }
  }
  appendRow_(sheet, [productId, productName, contact, isEmail ? 'yes' : '', new Date(), '']);
  return { ok: true, message: 'জানানো হবে' };
}

function notifyBackInStockWaitlist_(productId) {
  try {
    var sheet = ensureStockWaitlistSheet_();
    var data = sheet.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      if (String(r[0] || '').trim() !== String(productId).trim()) continue;
      if (String(r[5] || '').trim()) continue;
      // Size requests need variant availability; product-level restock is insufficient.
      if (String(r[6] || '').trim()) continue;
      var isEmail = String(r[3] || '') === 'yes';
      if (isEmail) {
        try {
          MailApp.sendEmail({
            to: String(r[2]),
            subject: 'সুখবর! ' + (r[1] || 'পণ্যটি') + ' আবার স্টকে এসেছে — Muslim Abaya',
            body: 'আসসালামু আলাইকুম,\n\nআপনি যে পণ্যটির জন্য অপেক্ষা করছিলেন (' + (r[1] || productId) + ') সেটি আবার স্টকে এসেছে।\n\nএখনই অর্ডার করতে ভিজিট করুন: https://muslimabaya.com/\n\nধন্যবাদ,\nMuslim Abaya'
          });
          sheet.getRange(i + 1, 6).setValue('emailed:' + new Date());
        } catch (mailErr) {
          sheet.getRange(i + 1, 6).setValue('email_failed');
        }
      } else {
        sheet.getRange(i + 1, 6).setValue('pending-whatsapp');
      }
    }
  } catch (err) {}
}

// ================= Reorder discount on delivery =================
function ensureReorderOffersSheet_() {
  return ensureSheet_('ReorderOffers', ['OrderId', 'Phone', 'Name', 'CouponCode', 'CreatedAt', 'Contacted']);
}

function generateReorderCouponCode_(phone) {
  var suffix = String(phone || '').slice(-4) || String(Math.floor(1000 + Math.random() * 9000));
  return 'REORDER' + suffix + Math.floor(Math.random() * 90 + 10);
}

function createReorderOffer_(orderId, phone, name) {
  if (!phone) return;
  try {
    var couponSheet = getCouponsSheet_();
    var code = generateReorderCouponCode_(phone);
    var expiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    appendRow_(couponSheet, [code, 'percent', 10, 0, expiry, 1, 0, true]);
    var offersSheet = ensureReorderOffersSheet_();
    appendRow_(offersSheet, [orderId || '', phone, name || '', code, new Date(), '']);
  } catch (err) {}
}

// ================= Admin: Growth dashboard data =================
function getAdminGrowthData_(e) {
  var token = param_(e, 'Token');
  var v = verifyAdminSession_(token);
  if (!v.ok) return v;
  var out = { ok: true, abandonedCarts: [], stockWaitlist: [], reorderOffers: [], cartStats: { open: 0, contacted: 0, recovered30: 0, recoveredValue30: 0 } };
  try {
    var cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    var cutoff30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    var cSheet = ensureAbandonedCartsSheet_();
    var cData = cSheet.getDataRange().getValues();
    for (var i = 1; i < cData.length; i++) {
      var r = cData[i];
      var cStatus = String(r[6] || '');
      var updated = r[5] instanceof Date ? r[5] : new Date(r[5]);
      // Recovered = ordered after a follow-up or an hour later (markCartConverted_), within 30 days.
      if (cStatus === 'recovered') {
        var convAt = r[8] instanceof Date ? r[8] : (r[8] ? new Date(r[8]) : updated);
        if (convAt >= cutoff30) { out.cartStats.recovered30++; out.cartStats.recoveredValue30 += Number(r[3]) || 0; }
        continue;
      }
      if (cStatus !== 'open' && cStatus !== 'contacted') continue;
      if (updated < cutoff) continue;
      out.cartStats[cStatus]++;
      out.abandonedCarts.push({ phone: String(r[0] || ''), name: String(r[1] || ''), summary: String(r[2] || ''), value: Number(r[3]) || 0, updatedAt: updated.toISOString(), status: cStatus });
    }
    out.cartStats.recoveredValue30 = Math.round(out.cartStats.recoveredValue30);
  } catch (err1) {}
  try {
    var wSheet = ensureStockWaitlistSheet_();
    var wData = wSheet.getDataRange().getValues();
    for (var j = 1; j < wData.length; j++) {
      var wr = wData[j];
      var notified = String(wr[5] || '');
      if (notified.indexOf('emailed') === 0 || notified === 'dismissed') continue;
      out.stockWaitlist.push({ productId: String(wr[0] || ''), productName: String(wr[1] || ''), variant: String(wr[6] || ''), contact: String(wr[2] || ''), isEmail: String(wr[3] || '') === 'yes', notified: notified });
    }
  } catch (err2) {}
  try {
    var rSheet = ensureReorderOffersSheet_();
    var rData = rSheet.getDataRange().getValues();
    for (var k = rData.length - 1; k >= 1 && out.reorderOffers.length < 50; k--) {
      var rr = rData[k];
      if (String(rr[5] || '') === 'done') continue;
      out.reorderOffers.push({ orderId: String(rr[0] || ''), phone: String(rr[1] || ''), name: String(rr[2] || ''), coupon: String(rr[3] || ''), createdAt: rr[4] instanceof Date ? rr[4].toISOString() : String(rr[4] || '') });
    }
  } catch (err3) {}
  return out;
}

function markGrowthItemDone_(e) {
  var token = param_(e, 'Token');
  var v = verifyAdminSession_(token);
  if (!v.ok) return v;
  var kind = String(param_(e, 'Kind') || '');
  var key = String(param_(e, 'Key') || '');
  try {
    if (kind === 'cart') {
      var cSheet = ensureAbandonedCartsSheet_();
      var row = findAbandonedCartRow_(cSheet, key);
      if (row !== -1) cSheet.getRange(row, 7).setValue('dismissed');
    } else if (kind === 'cartContacted') {
      // Followed up by phone/WhatsApp: stays in the list (and still counts as recovered if they order).
      var ccSheet = ensureAbandonedCartsSheet_();
      var ccRow = findAbandonedCartRow_(ccSheet, key);
      if (ccRow !== -1) ccSheet.getRange(ccRow, 7).setValue('contacted');
    } else if (kind === 'waitlist') {
      var wSheet = ensureStockWaitlistSheet_();
      var wData = wSheet.getDataRange().getValues();
      for (var i = 1; i < wData.length; i++) {
        if ((String(wData[i][0] || '') + '|' + String(wData[i][2] || '') + '|' + String(wData[i][6] || '')) === key) { wSheet.getRange(i + 1, 6).setValue('dismissed'); break; }
      }
    } else if (kind === 'reorder') {
      var rSheet = ensureReorderOffersSheet_();
      var rData = rSheet.getDataRange().getValues();
      for (var j = 1; j < rData.length; j++) {
        if (String(rData[j][0] || '') === key) { rSheet.getRange(j + 1, 6).setValue('done'); break; }
      }
    }
  } catch (err) {}
  return { ok: true };
}

/* ============================================================
 * STOCK ANALYTICS v2 — ভ্যারিয়েন্ট-ভিত্তিক স্টক, অডিট ও অ্যানালিটিক্স
 * (নতুন কোড — পুরনো Stock শীট বা কোনো অর্ডার ডেটা মোছা হয়নি)
 * ============================================================ */

var STOCK_LOW_DEFAULT_THRESHOLD_ = 5;

function ensureStockVariantsSheet_() {
  return ensureSheet_('StockVariants', ['Product ID', 'Product Name', 'Category', 'Variant', 'Tracked', 'Available', 'Reserved', 'LowStockThreshold', 'UpdatedAt', 'UpdatedBy']);
}

function ensureStockLedgerSheet_() {
  return ensureSheet_('StockLedger', ['Timestamp', 'Product ID', 'Variant', 'ChangeType', 'QtyBefore', 'QtyAfter', 'ReservedBefore', 'ReservedAfter', 'Reason', 'OrderId', 'Admin']);
}

function ensureOnlineOrderStockStageHeader_(sheet) {
  try {
    var existing = sheet.getRange(1, onlineOrderColumn_(sheet, 36)).getValue();
    if (!existing) sheet.getRange(1, onlineOrderColumn_(sheet, 36)).setValue('StockStage');
  } catch (err) {}
}

function ensureOnlineOrderSourceHeader_(sheet) {
  try {
    var existing = sheet.getRange(1, onlineOrderColumn_(sheet, 37)).getValue();
    if (!existing) sheet.getRange(1, onlineOrderColumn_(sheet, 37)).setValue('Source');
  } catch (err) {}
}

function normStockVariant_(v) {
  return String(v || '').replace(/\s+/g, ' ').trim();
}

function stockVariantCompareKey_(v) {
  return normStockVariant_(v).toLowerCase();
}

function findStockVariantRowIndex_(data, productId, variant) {
  var pid = String(productId || '').trim();
  var vv = stockVariantCompareKey_(variant);
  var i;
  for (i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim() === pid && stockVariantCompareKey_(data[i][3]) === vv) return i + 1;
  }
  return -1;
}

function getOrCreateStockVariantRow_(sheet, productId, productName, variant, category) {
  var data = sheet.getDataRange().getValues();
  var row = findStockVariantRowIndex_(data, productId, variant);
  if (row !== -1) return row;
  var now = new Date();
  appendRow_(sheet, [String(productId).trim(), String(productName || ''), String(category || ''), normStockVariant_(variant), false, 0, 0, '', now, 'system']);
  return sheet.getLastRow();
}

function readStockVariantRow_(sheet, row) {
  var r = sheet.getRange(row, 1, 1, 10).getValues()[0];
  return {
    row: row,
    productId: String(r[0] || ''),
    productName: String(r[1] || ''),
    category: String(r[2] || ''),
    variant: String(r[3] || ''),
    tracked: (String(r[4]).toUpperCase() === 'TRUE') || (r[4] === true),
    available: Number(r[5]) || 0,
    reserved: Number(r[6]) || 0,
    threshold: (r[7] === '' || r[7] === null || typeof r[7] === 'undefined') ? null : Number(r[7]),
    updatedAt: r[8],
    updatedBy: String(r[9] || '')
  };
}

function writeStockVariantRow_(sheet, row, fields) {
  if (typeof fields.tracked !== 'undefined') sheet.getRange(row, 5).setValue(!!fields.tracked);
  if (typeof fields.available !== 'undefined') sheet.getRange(row, 6).setValue(Math.max(0, Number(fields.available) || 0));
  if (typeof fields.reserved !== 'undefined') sheet.getRange(row, 7).setValue(Math.max(0, Number(fields.reserved) || 0));
  if (typeof fields.threshold !== 'undefined') sheet.getRange(row, 8).setValue(fields.threshold === null ? '' : Number(fields.threshold));
  if (typeof fields.productName !== 'undefined' && fields.productName) sheet.getRange(row, 2).setValue(fields.productName);
  if (typeof fields.category !== 'undefined' && fields.category) sheet.getRange(row, 3).setValue(fields.category);
  sheet.getRange(row, 9).setValue(new Date());
  if (typeof fields.updatedBy !== 'undefined') sheet.getRange(row, 10).setValue(fields.updatedBy);
}

function appendStockLedger_(entry) {
  try {
    var sheet = ensureStockLedgerSheet_();
    appendRow_(sheet, [
      new Date(),
      entry.productId || '',
      entry.variant || '',
      entry.changeType || '',
      entry.qtyBefore != null ? entry.qtyBefore : '',
      entry.qtyAfter != null ? entry.qtyAfter : '',
      entry.reservedBefore != null ? entry.reservedBefore : '',
      entry.reservedAfter != null ? entry.reservedAfter : '',
      entry.reason || '',
      entry.orderId || '',
      entry.admin || 'system'
    ]);
  } catch (ledgerErr) {}
}

/**
 * একটি ভ্যারিয়েন্টের Available/Reserved পরিবর্তন করে এবং লেজারে হিস্ট্রি রাখে।
 * deltaAvailable/deltaReserved পজিটিভ বা নেগেটিভ হতে পারে। কখনো ০-এর নিচে নামবে না।
 */
/**
 * এই ফাংশন নিজে কোনো লক নেয় না — যেসব জায়গা থেকে এটা কল হয় (reserve/release/finalize
 * হেল্পারগুলোর মাধ্যমে, applyStockLifecycleForStatusChange_-এর ভেতর থেকে) সেখানে লক আগে
 * থেকেই ধরা থাকে। একই এক্সিকিউশনে দ্বিতীয়বার LockService লক নেওয়া (nested lock) Apps
 * Script-এ ডেডলক/টাইমআউট ঘটাতে পারে, তাই ইচ্ছাকৃতভাবে এখানে লক নেওয়া বাদ দেওয়া হয়েছে।
 * সরাসরি বাইরে থেকে কল করলে আগে LockService.getScriptLock().waitLock() করে নিন।
 */
function mutateStockVariant_(opts) {
  var sheet = ensureStockVariantsSheet_();
  var row = getOrCreateStockVariantRow_(sheet, opts.productId, opts.productName, opts.variant, opts.category);
  var before = readStockVariantRow_(sheet, row);
  var nextAvailable = Math.max(0, before.available + (opts.deltaAvailable || 0));
  var nextReserved = Math.max(0, before.reserved + (opts.deltaReserved || 0));
  var fields = { available: nextAvailable, reserved: nextReserved, updatedBy: opts.admin || 'system' };
  if (opts.setTracked) fields.tracked = true;
  if (opts.productName) fields.productName = opts.productName;
  if (opts.category) fields.category = opts.category;
  if (typeof opts.threshold !== 'undefined') fields.threshold = opts.threshold;
  writeStockVariantRow_(sheet, row, fields);
  try { queueLowStockAlert_(before, nextAvailable, !!(before.tracked || opts.setTracked)); } catch (lowErr) {}
  appendStockLedger_({
    productId: before.productId || opts.productId,
    variant: before.variant || opts.variant,
    changeType: opts.changeType,
    qtyBefore: before.available,
    qtyAfter: nextAvailable,
    reservedBefore: before.reserved,
    reservedAfter: nextReserved,
    reason: opts.reason || '',
    orderId: opts.orderId || '',
    admin: opts.admin || 'system'
  });
  return { before: before, after: { available: nextAvailable, reserved: nextReserved } };
}

var LOW_STOCK_DEFAULT_THRESHOLD_ = 2;
var LOW_STOCK_QUEUE_KEY_ = 'LOW_STOCK_ALERT_QUEUE';

/** Queues an alert when a tracked size crosses from above its threshold to at/below it. Cheap; no network. */
function queueLowStockAlert_(before, nextAvailable, tracked) {
  if (!tracked || !before) return false;
  var threshold = before.threshold == null || isNaN(before.threshold) ? LOW_STOCK_DEFAULT_THRESHOLD_ : before.threshold;
  if (!(before.available > threshold && nextAvailable <= threshold)) return false;
  var props = PropertiesService.getScriptProperties();
  var queue = [];
  try { queue = JSON.parse(props.getProperty(LOW_STOCK_QUEUE_KEY_) || '[]') || []; } catch (e) { queue = []; }
  var key = before.productId + '|' + before.variant;
  queue = queue.filter(function (q) { return q.key !== key; });
  queue.push({ key: key, name: before.productName || before.productId, variant: before.variant || 'সব সাইজ', left: nextAvailable, threshold: threshold });
  props.setProperty(LOW_STOCK_QUEUE_KEY_, JSON.stringify(queue.slice(-30)));
  return true;
}

/** Sends queued low-stock alerts (Telegram + email). Called from the 15-minute trigger. */
function flushLowStockAlerts_() {
  var props = PropertiesService.getScriptProperties();
  var raw = props.getProperty(LOW_STOCK_QUEUE_KEY_);
  if (!raw) return 0;
  var queue = [];
  try { queue = JSON.parse(raw) || []; } catch (e) {}
  props.deleteProperty(LOW_STOCK_QUEUE_KEY_);
  if (!queue.length) return 0;
  var lines = queue.map(function (q) {
    return '• ' + q.name + ' — ' + q.variant + ': ' + (q.left > 0 ? q.left + ' পিস বাকি' : 'স্টক শেষ');
  });
  var msg = '📦 স্টক কমে গেছে (' + queue.length + 'টি সাইজ)\n\n' + lines.join('\n') +
    '\n\nস্টক বাড়াতে: muslimabaya.com/stock-analytics';
  if (typeof sendAdminAndTelegramNotification_ === 'function') sendAdminAndTelegramNotification_('Muslim Abaya — স্টক কমে গেছে', msg);
  return queue.length;
}

/** কার্ট-আইটেম থেকে variant key বের করা (size অগ্রাধিকার পায়, না থাকলে color) */
function cartItemVariantKey_(item) {
  var size = String((item && item.size) || '').trim();
  var color = String((item && item.color) || '').trim();
  var attrs = Array.isArray(item && item.globalAttributes) ? item.globalAttributes.filter(function (a) { return a && a.id && (a.termId || a.valueId); }) : [];
  // Preserve the legacy size-first key exactly for all products without global variation terms.
  if (!attrs.length) return size || color || '';
  var base = size ? (color ? color + ' · ' + size : size) : color;
  var type = String(item && item.productType || '').trim();
  var typeKey = type ? 'Type[' + type.slice(0, 60) + ']' : '';
  var suffix = attrs.slice().sort(function (a, b) { return String(a.id).localeCompare(String(b.id)); }).map(function (a) {
    return 'Global[' + String(a.id).slice(0, 40) + '=' + String(a.termId || a.valueId).slice(0, 50) + ']';
  }).join(' · ');
  return [base, typeKey, suffix].filter(Boolean).join(' · ');
}

/** রং ও মাপ দুটোই থাকলে ভ্যারিয়েশনের স্টক সারির নাম, যেমন "Navy · Body 46"। একটা না থাকলে ফাঁকা। */
function colorSizeStockVariant_(color, size) {
  color = normStockVariant_(color);
  size = normStockVariant_(size);
  return color && size ? color + ' · ' + size : '';
}

/**
 * Product Manager variations can count stock for part of a size, e.g. "Length 50" for every body size, or
 * "navy · Length 50". For a cart size with several " · " parts this lists those shorter rows, longest first
 * (each with the colour, then without). A one-part size gives nothing, so old products behave as before.
 */
function stockSizePartCandidates_(color, size) {
  var parts = normStockVariant_(size).split(/\s*·\s*/).filter(Boolean);
  if (parts.length < 2 || parts.length > 5) return [];
  var subsets = [];
  for (var mask = (1 << parts.length) - 2; mask > 0; mask--) {
    var pick = parts.filter(function (_, i) { return mask & (1 << i); });
    subsets.push(pick);
  }
  subsets.sort(function (a, b) { return b.length - a.length; });
  var out = [];
  subsets.forEach(function (pick) {
    var joined = pick.join(' · ');
    out.push(colorSizeStockVariant_(color, joined), joined);
  });
  return out.filter(Boolean);
}

/**
 * কার্ট-আইটেমের স্টক সারি খোঁজার ক্রম: রং·মাপ → মাপ → রং। যেটার সারি আগে পাওয়া যায় সেটাই ব্যবহার হয়;
 * কোনোটাই না থাকলে পুরো পণ্যের সারি (খালি Variant), নইলে আগের মতো cartItemVariantKey_।
 * পুরনো পণ্যে রং·মাপ সারি নেই, তাই তাদের আচরণ আগের মতোই থাকে।
 */
function cartItemStockCandidates_(item) {
  var out = [];
  var globalAttrs = Array.isArray(item && item.globalAttributes) ? item.globalAttributes.filter(function (a) { return a && a.id && (a.termId || a.valueId); }) : [];
  if (globalAttrs.length) return [normStockVariant_(cartItemVariantKey_(item))];
  var color = item && item.color, size = item && item.size;
  [colorSizeStockVariant_(color, size), size].concat(stockSizePartCandidates_(color, size), [color]).forEach(function (v) {
    v = normStockVariant_(v);
    if (v && out.map(stockVariantCompareKey_).indexOf(stockVariantCompareKey_(v)) === -1) out.push(v);
  });
  return out;
}

function stockRowIsTracked_(row) {
  return !!row && ((String(row[4]).toUpperCase() === 'TRUE') || row[4] === true);
}

function stockRequirementsForCart_(cartItems) {
  var byKey = Object.create(null);
  var out = [];
  (cartItems || []).forEach(function (item) {
    var productId = String((item && item.id) || '').trim();
    var qty = parseInt(item && item.qty, 10) || 0;
    if (!productId || qty <= 0) return;
    if (item.noStock === true) return; // an admin order for a size that is not counted in stock (admOrderCreate_)
    var variant = normStockVariant_(cartItemVariantKey_(item));
    var candidates = cartItemStockCandidates_(item);
    var key = productId + '\u001f' + candidates.map(stockVariantCompareKey_).join('\u001e');
    var req = byKey[key];
    if (!req) {
      req = byKey[key] = {
        productId: productId,
        productName: String((item && item.name) || productId),
        category: String((item && item.category) || ''),
        variant: variant,
        candidates: candidates,
        qty: 0
      };
      out.push(req);
    }
    req.qty += qty;
  });
  return out;
}

/**
 * Flexible stock: a StockVariants row with an empty Variant is the product's
 * "all sizes" pool. A line first looks for a "Colour · Size" row, then the size,
 * then the colour (cartItemStockCandidates_). A line with none of these rows uses that pool,
 * so the owner can keep one total per product, per-size counts, or a mix,
 * and change between them at any time. Lines that resolve to the same row are
 * merged so availability is checked against the combined quantity.
 */
function resolveStockRequirementsForCart_(cartItems, data) {
  data = data || [];
  var merged = Object.create(null);
  var out = [];
  stockRequirementsForCart_(cartItems).forEach(function (req) {
    var variant = req.variant;
    var found = (req.candidates || []).filter(function (c) { return findStockVariantRowIndex_(data, req.productId, c) !== -1; })[0];
    if (found) {
      variant = found;
    } else if (variant && findStockVariantRowIndex_(data, req.productId, '') !== -1) {
      variant = '';
    }
    var key = req.productId + '\u001f' + stockVariantCompareKey_(variant);
    var target = merged[key];
    if (!target) {
      target = merged[key] = {
        productId: req.productId,
        productName: req.productName,
        category: req.category,
        variant: variant,
        qty: 0
      };
      out.push(target);
    }
    target.qty += req.qty;
  });
  return out;
}

function legacyProductStockRequirements_(cartItems, variantData, legacyData) {
  variantData = variantData || [];
  legacyData = legacyData || [];
  var hasTrackedVariants = Object.create(null);
  for (var i = 1; i < variantData.length; i++) {
    var variantRow = variantData[i];
    var variantProductId = String(variantRow[0] || '').trim();
    if (variantProductId && stockRowIsTracked_(variantRow)) hasTrackedVariants[variantProductId] = true;
  }
  var legacyRows = Object.create(null);
  for (var j = 1; j < legacyData.length; j++) {
    var legacyProductId = String(legacyData[j][0] || '').trim();
    if (legacyProductId) legacyRows[legacyProductId] = { rowIndex: j + 1, row: legacyData[j] };
  }
  var byProduct = Object.create(null);
  stockRequirementsForCart_(cartItems).forEach(function (line) {
    if (hasTrackedVariants[line.productId] || !legacyRows[line.productId]) return;
    var req = byProduct[line.productId];
    if (!req) {
      var legacy = legacyRows[line.productId];
      req = byProduct[line.productId] = {
        productId: line.productId,
        productName: String(legacy.row[1] || line.productName || line.productId),
        rowIndex: legacy.rowIndex,
        available: Number(legacy.row[2]) || 0,
        qty: 0
      };
    }
    req.qty += line.qty;
  });
  return Object.keys(byProduct).map(function (id) { return byProduct[id]; });
}

function trackedStockRequirements_(cartItems, data, strictMissingVariant) {
  data = data || [];
  var trackedProducts = Object.create(null);
  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    var pid = String(row[0] || '').trim();
    if (pid && stockRowIsTracked_(row)) trackedProducts[pid] = true;
  }
  var requirements = [];
  resolveStockRequirementsForCart_(cartItems, data).forEach(function (req) {
    var rowIndex = findStockVariantRowIndex_(data, req.productId, req.variant);
    if (rowIndex === -1) {
      if (strictMissingVariant && trackedProducts[req.productId]) {
        var missing = new Error('VARIANT_NOT_TRACKED:' + req.productName + (req.variant ? ' (' + req.variant + ')' : ''));
        missing.isStockError = true;
        throw missing;
      }
      return; // এ পণ্যে কোনো tracked variant নেই — legacy/untracked catalog item
    }
    var stockRow = data[rowIndex - 1];
    if (!stockRowIsTracked_(stockRow)) {
      if (strictMissingVariant && trackedProducts[req.productId]) {
        var untracked = new Error('VARIANT_NOT_TRACKED:' + req.productName + (req.variant ? ' (' + req.variant + ')' : ''));
        untracked.isStockError = true;
        throw untracked;
      }
      return;
    }
    req.rowIndex = rowIndex;
    req.available = Number(stockRow[5]) || 0;
    req.reserved = Number(stockRow[6]) || 0;
    requirements.push(req);
  });
  return requirements;
}

/**
 * Lines of a cart whose product has tracked stock but whose chosen size/colour has no tracked
 * StockVariants row (e.g. the product page offers Palazzo 40 but only Palazzo 44 is set up).
 * Returns human labels like "Elegant Dubai Silk Long Shirt (black · Palazzo 40)"; [] when all lines
 * are covered. Used to flag such orders instead of refusing them.
 */
function untrackedStockVariantLabels_(cartItems, data) {
  var labels = [];
  try { trackedStockRequirements_(cartItems, data, true); return labels; } catch (strictErr) {
    if (!strictErr || String(strictErr.message || '').indexOf('VARIANT_NOT_TRACKED:') !== 0) return labels;
  }
  // Strict mode stops at the first gap; find every gap by checking one line at a time.
  (cartItems || []).forEach(function (item) {
    try { trackedStockRequirements_([item], data, true); } catch (lineErr) {
      var m = String((lineErr && lineErr.message) || '');
      if (m.indexOf('VARIANT_NOT_TRACKED:') === 0) labels.push(m.slice('VARIANT_NOT_TRACKED:'.length));
    }
  });
  return labels;
}

function assertStockRequirementsAvailable_(requirements) {
  (requirements || []).forEach(function (req) {
    if (req.available < req.qty) {
      var label = req.productName + (req.variant ? ' (' + req.variant + ')' : '') +
        ' — Available ' + req.available + ', চাওয়া হয়েছে ' + req.qty;
      var err = new Error('OUT_OF_STOCK:' + label);
      err.isStockError = true;
      throw err;
    }
  });
}

function reservedStockRequirements_(cartItems, data) {
  data = data || [];
  var requirements = [];
  resolveStockRequirementsForCart_(cartItems, data).forEach(function (req) {
    var rowIndex = findStockVariantRowIndex_(data, req.productId, req.variant);
    if (rowIndex === -1) return;
    var row = data[rowIndex - 1];
    var tracked = stockRowIsTracked_(row);
    var reserved = Number(row[6]) || 0;
    if (!tracked && reserved <= 0) return;
    req.rowIndex = rowIndex;
    req.tracked = tracked;
    req.available = Number(row[5]) || 0;
    req.reserved = reserved;
    requirements.push(req);
  });
  return requirements;
}

function assertStockRequirementsReserved_(requirements) {
  (requirements || []).forEach(function (req) {
    if (req.reserved < req.qty) {
      var label = req.productName + (req.variant ? ' (' + req.variant + ')' : '');
      var err = new Error('STOCK_LEDGER_MISMATCH:' + label);
      err.isStockError = true;
      throw err;
    }
  });
}

/**
 * নতুন অর্ডার তৈরির সময় — যেসব ভ্যারিয়েন্ট ট্র্যাক করা হয় ও স্টক শেষ, তাতে অর্ডার আটকায়।
 * ট্র্যাক না করা ভ্যারিয়েন্টে কোনো বাধা নেই।
 */
function assertStockAvailableForOrder_(cartItems) {
  if (!cartItems || !cartItems.length) return;
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    lock.waitLock(15000);
    locked = true;
    var sheet = ensureStockVariantsSheet_();
    var data = sheet.getDataRange().getValues();
    assertStockRequirementsAvailable_(trackedStockRequirements_(cartItems, data, true));
    var legacySheet = ensureStockSheet_();
    legacyProductStockRequirements_(cartItems, data, legacySheet.getDataRange().getValues()).forEach(function (req) {
      if (req.available < req.qty) {
        var out = new Error('OUT_OF_STOCK:' + req.productName + ' — Available ' + req.available + ', চাওয়া হয়েছে ' + req.qty);
        out.isStockError = true;
        throw out;
      }
    });
  } catch (stockCheckErr) {
    if (stockCheckErr && stockCheckErr.isStockError) throw stockCheckErr;
    var unavailable = new Error('STOCK_CHECK_UNAVAILABLE');
    unavailable.isStockError = true;
    throw unavailable;
  } finally {
    if (locked) lock.releaseLock();
  }
}

/** Confirmed → রিজার্ভ করা */
function reserveStockForOrderItems_(cartItems, orderId, admin, opts) {
  // No live-stock switch check here: an order placed before a product was switched off must still be
  // confirmable. New orders are stopped at intake (handleOnlineOrderPost_).
  // opts.allowUntracked (website order intake only): a size/colour that has no StockVariants row is a
  // stock-setup gap, not a sold-out item, so it must never cost a sale. Such lines are not reserved
  // (the order is flagged instead, see untrackedStockVariantLabels_); tracked lines are still reserved
  // and a real OUT_OF_STOCK still refuses the order.
  var sheet = ensureStockVariantsSheet_();
  var data = sheet.getDataRange().getValues();
  var requirements = trackedStockRequirements_(cartItems, data, !(opts && opts.allowUntracked));
  assertStockRequirementsAvailable_(requirements);
  var legacySheet = ensureStockSheet_();
  var legacyData = legacySheet.getDataRange().getValues();
  var legacyRequirements = legacyProductStockRequirements_(cartItems, data, legacyData);
  legacyRequirements.forEach(function (req) {
    if (req.available < req.qty) {
      var err = new Error('OUT_OF_STOCK:' + req.productName + ' — Available ' + req.available + ', চাওয়া হয়েছে ' + req.qty);
      err.isStockError = true;
      throw err;
    }
  });
  var applied = [];
  var appliedLegacy = [];
  try {
    requirements.forEach(function (req) {
      mutateStockVariant_({
        productId: req.productId,
        productName: req.productName,
        category: req.category,
        variant: req.variant,
        deltaAvailable: -req.qty,
        deltaReserved: req.qty,
        changeType: 'RESERVE',
        reason: (admin === 'order-intake' ? 'নতুন অর্ডার — Order ' : 'অর্ডার কনফার্ম — Order ') + orderId,
        orderId: orderId,
        admin: admin || 'system'
      });
      applied.push(req);
    });
    legacyRequirements.forEach(function (req) {
      var row = req.rowIndex;
      var before = Number(legacySheet.getRange(row, 3).getValue()) || 0;
      var after = before - req.qty;
      if (after < 0) {
        var out = new Error('OUT_OF_STOCK:' + req.productName + ' — Available ' + before + ', চাওয়া হয়েছে ' + req.qty);
        out.isStockError = true;
        throw out;
      }
      legacySheet.getRange(row, 3).setValue(after);
      legacySheet.getRange(row, 4).setValue(new Date());
      appliedLegacy.push({ req: req, before: before, after: after });
      appendStockLedger_({
        productId: req.productId,
        variant: '',
        changeType: 'RESERVE_PRODUCT_TOTAL',
        qtyBefore: before,
        qtyAfter: after,
        reservedBefore: 0,
        reservedAfter: 0,
        reason: 'নতুন/কনফার্ম অর্ডার — product-total stock, Order ' + orderId,
        orderId: orderId,
        admin: admin || 'system'
      });
    });
  } catch (reserveErr) {
    for (var j = appliedLegacy.length - 1; j >= 0; j--) {
      var legacyApplied = appliedLegacy[j];
      try {
        legacySheet.getRange(legacyApplied.req.rowIndex, 3).setValue(legacyApplied.before);
        legacySheet.getRange(legacyApplied.req.rowIndex, 4).setValue(new Date());
        appendStockLedger_({
          productId: legacyApplied.req.productId,
          variant: '',
          changeType: 'RESERVE_ROLLBACK_PRODUCT_TOTAL',
          qtyBefore: legacyApplied.after,
          qtyAfter: legacyApplied.before,
          reservedBefore: 0,
          reservedAfter: 0,
          reason: 'অর্ডার তৈরি ব্যর্থ — Order ' + orderId,
          orderId: orderId,
          admin: 'system'
        });
      } catch (legacyRollbackErr) {}
    }
    for (var i = applied.length - 1; i >= 0; i--) {
      var req = applied[i];
      try {
        mutateStockVariant_({
          productId: req.productId,
          productName: req.productName,
          category: req.category,
          variant: req.variant,
          deltaAvailable: req.qty,
          deltaReserved: -req.qty,
          changeType: 'RESERVE_ROLLBACK',
          reason: 'অর্ডার তৈরি ব্যর্থ — Order ' + orderId,
          orderId: orderId,
          admin: 'system'
        });
      } catch (rollbackErr) {}
    }
    throw reserveErr;
  }
  return requirements.length + legacyRequirements.length;
}

/** Cancelled → রিজার্ভ ছাড়া (যদি আগে রিজার্ভ করা থাকে) */
function releaseStockForOrderItems_(cartItems, orderId, admin) {
  var sheet = ensureStockVariantsSheet_();
  var variantData = sheet.getDataRange().getValues();
  var requirements = reservedStockRequirements_(cartItems, variantData);
  assertStockRequirementsReserved_(requirements);
  requirements.forEach(function (req) {
    mutateStockVariant_({
      productId: req.productId,
      productName: req.productName,
      category: req.category,
      variant: req.variant,
      deltaAvailable: req.tracked ? req.qty : 0,
      deltaReserved: -req.qty,
      changeType: req.tracked ? 'RELEASE' : 'RELEASE_UNTRACKED_RESERVATION',
      reason: 'অর্ডার বাতিল/ফেরত — Order ' + orderId,
      orderId: orderId,
      admin: admin || 'system'
    });
  });

  var legacySheet = ensureStockSheet_();
  var legacyRequirements = legacyProductStockRequirements_(cartItems, variantData, legacySheet.getDataRange().getValues());
  legacyRequirements.forEach(function (req) {
    var current = Number(legacySheet.getRange(req.rowIndex, 3).getValue()) || 0;
    var next = current + req.qty;
    legacySheet.getRange(req.rowIndex, 3).setValue(next);
    legacySheet.getRange(req.rowIndex, 4).setValue(new Date());
    appendStockLedger_({
      productId: req.productId,
      variant: '',
      changeType: 'RELEASE_PRODUCT_TOTAL',
      qtyBefore: current,
      qtyAfter: next,
      reservedBefore: 0,
      reservedAfter: 0,
      reason: 'অর্ডার বাতিল/ফেরত — product-total stock, Order ' + orderId,
      orderId: orderId,
      admin: admin || 'system'
    });
  });
}

/** Delivered → বিক্রি চূড়ান্ত (রিজার্ভ থেকে সরানো, Available আগেই বাদ গেছে) */
function finalizeSoldStockForOrderItems_(cartItems, orderId, admin) {
  var sheet = ensureStockVariantsSheet_();
  var requirements = reservedStockRequirements_(cartItems, sheet.getDataRange().getValues());
  assertStockRequirementsReserved_(requirements);
  requirements.forEach(function (req) {
    mutateStockVariant_({
      productId: req.productId,
      productName: req.productName,
      category: req.category,
      variant: req.variant,
      deltaAvailable: 0,
      deltaReserved: -req.qty,
      changeType: req.tracked ? 'SELL' : 'SELL_UNTRACKED_RESERVATION',
      reason: 'ডেলিভারি সম্পন্ন — Order ' + orderId,
      orderId: orderId,
      admin: admin || 'system'
    });
  });
}

/** Confirmed ধাপ ছাড়াই সরাসরি Delivered হলে — সরাসরি Available থেকে বাদ */
function finalizeSoldDirectStockForOrderItems_(cartItems, orderId, admin) {
  var sheet = ensureStockVariantsSheet_();
  var data = sheet.getDataRange().getValues();
  var requirements = trackedStockRequirements_(cartItems, data, true);
  assertStockRequirementsAvailable_(requirements);
  var legacySheet = ensureStockSheet_();
  var legacyRequirements = legacyProductStockRequirements_(cartItems, data, legacySheet.getDataRange().getValues());
  legacyRequirements.forEach(function (req) {
    if (req.available < req.qty) {
      var err = new Error('OUT_OF_STOCK:' + req.productName + ' — Available ' + req.available + ', চাওয়া হয়েছে ' + req.qty);
      err.isStockError = true;
      throw err;
    }
  });
  requirements.forEach(function (req) {
    mutateStockVariant_({
      productId: req.productId,
      productName: req.productName,
      category: req.category,
      variant: req.variant,
      deltaAvailable: -req.qty,
      deltaReserved: 0,
      changeType: 'SELL_DIRECT',
      reason: 'ডেলিভারি সম্পন্ন (রিজার্ভ ছাড়াই সরাসরি) — Order ' + orderId,
      orderId: orderId,
      admin: admin || 'system'
    });
  });

  legacyRequirements.forEach(function (req) {
    var before = Number(legacySheet.getRange(req.rowIndex, 3).getValue()) || 0;
    if (before < req.qty) {
      var err = new Error('OUT_OF_STOCK:' + req.productName + ' — Available ' + before + ', চাওয়া হয়েছে ' + req.qty);
      err.isStockError = true;
      throw err;
    }
    var after = before - req.qty;
    legacySheet.getRange(req.rowIndex, 3).setValue(after);
    legacySheet.getRange(req.rowIndex, 4).setValue(new Date());
    appendStockLedger_({
      productId: req.productId,
      variant: '',
      changeType: 'SELL_DIRECT_PRODUCT_TOTAL',
      qtyBefore: before,
      qtyAfter: after,
      reservedBefore: 0,
      reservedAfter: 0,
      reason: 'ডেলিভারি সম্পন্ন — product-total stock, Order ' + orderId,
      orderId: orderId,
      admin: admin || 'system'
    });
  });
}

/**
 * অর্ডারের স্ট্যাটাস পরিবর্তন হলে স্টক লাইফসাইকেল প্রয়োগ — idempotent, oversell-safe।
 * StockStage কলাম (৩৬): '' / 'NEW' → 'RESERVED' → 'SOLD', অথবা যেকোনো ধাপ থেকে 'RELEASED'।
 * একই টার্গেট স্টেজে দ্বিতীয়বার এলে কিছুই করে না (দ্বিতীয়বার প্রয়োগ ঠেকায়)।
 */
function applyStockLifecycleForStatusChange_(sheet, row, newStatus) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    return applyStockLifecycleForStatusChangeLocked_(sheet, row, newStatus);
  } finally {
    lock.releaseLock();
  }
}

function applyStockLifecycleForStatusChangeLocked_(sheet, row, newStatus, goodsBack) {
  ensureOnlineOrderStockStageHeader_(sheet);
  var rawStage = String(sheet.getRange(row, onlineOrderColumn_(sheet, 36)).getValue() || '').trim().toUpperCase();
  var isLegacyOrder = !rawStage || rawStage === 'LEGACY_SKIPPED';
  var currentStage = isLegacyOrder ? 'LEGACY_UNKNOWN' : rawStage;
  var status = String(newStatus || '').trim();
  var statusLower = status.toLowerCase();
  var target = null;

  if (isReturnKeywordStatus_(status) || isPlainCancelStatus_(status) || statusLower === 'fake') {
    target = 'RELEASED';
  } else if (status === 'Confirmed') {
    target = 'RESERVED';
  } else if (status === 'Delivered') {
    target = 'SOLD';
  } else if ((status === 'Pending' || status === 'No Response') && currentStage === 'RESERVED') {
    target = 'RELEASED';
  } else {
    return; // Pending/Shipped-এ নতুন reserve নয়; Confirmed→Shipped হলে reserve বহাল থাকে
  }

  if (isLegacyOrder) {
    var orderIdCellLegacy = sheet.getRange(row, onlineOrderColumn_(sheet, 9)).getValue();
    var orderIdLegacy = String(orderIdCellLegacy || ('row' + row));
    sheet.getRange(row, onlineOrderColumn_(sheet, 36)).setValue('LEGACY_SKIPPED');
    appendStockLedger_({
      productId: '', variant: '', changeType: 'LEGACY_SKIPPED',
      reason: 'পুরনো (মাইগ্রেশনের আগের) অর্ডার — স্ট্যাটাস \'' + status + '\'-এ পরিবর্তিত হয়েছে, কিন্তু স্টক অটো-আপডেট করা হয়নি। প্রয়োজনে ম্যানুয়ালি স্টক সমন্বয় করুন।',
      orderId: orderIdLegacy, admin: 'system'
    });
    return;
  }

  if (currentStage === target) return;
  if (target === 'RELEASED' && currentStage === 'RESERVED' && statusLower === 'cancelled' && !goodsBack && parcelStillOut_(sheet, row)) return;
  var orderIdCell = sheet.getRange(row, onlineOrderColumn_(sheet, 9)).getValue();
  var orderId = String(orderIdCell || ('row' + row));
  var cartJsonCell = String(sheet.getRange(row, onlineOrderColumn_(sheet, 33)).getValue() || '').trim();
  var items = [];
  if (cartJsonCell) {
    try { items = JSON.parse(cartJsonCell); } catch (pe) { items = []; }
  }
  if (!items.length) {
    sheet.getRange(row, onlineOrderColumn_(sheet, 36)).setValue(target);
    return;
  }

  if (target === 'RESERVED') {
    if (currentStage === 'SOLD') {
      // A delivered/sold order must never be marked RESERVED without a real reserve.
      // Keep StockStage unchanged and let the admin order update fail safely for review.
      appendStockLedger_({
        productId: '', variant: '', changeType: 'REVIEW_NEEDED',
        reason: 'SOLD থেকে আবার Confirmed — স্টক পুনরায় Reserve করা হয়নি; ম্যানুয়াল যাচাই দরকার',
        orderId: orderId, admin: 'system'
      });
      throw new Error('STOCK_RECONFIRM_REQUIRES_REVIEW');
    }
    reserveStockForOrderItems_(items, orderId, 'system');
  } else if (target === 'RELEASED') {
    if (currentStage === 'RESERVED') {
      releaseStockForOrderItems_(items, orderId, 'system');
    } else if (currentStage === 'SOLD') {
      appendStockLedger_({ productId: '', variant: '', changeType: 'RETURN_REVIEW_NEEDED', reason: 'ডেলিভারির পর বাতিল/রিটার্ন — স্টক ফেরত দিতে চাইলে অ্যাডমিন প্যানেল থেকে ম্যানুয়ালি যোগ করুন', orderId: orderId, admin: 'system' });
    }
  } else if (target === 'SOLD') {
    if (currentStage === 'RESERVED') {
      finalizeSoldStockForOrderItems_(items, orderId, 'system');
    } else if (currentStage === 'NEW') {
      finalizeSoldDirectStockForOrderItems_(items, orderId, 'system');
    } else if (currentStage === 'RELEASED') {
      appendStockLedger_({ productId: '', variant: '', changeType: 'REVIEW_NEEDED', reason: 'বাতিল থেকে আবার Delivered — ম্যানুয়াল যাচাই দরকার', orderId: orderId, admin: 'system' });
      finalizeSoldDirectStockForOrderItems_(items, orderId, 'system');
    }
  }

  sheet.getRange(row, onlineOrderColumn_(sheet, 36)).setValue(target);
}

/**
 * A cancelled order whose parcel the courier still holds: its pieces stay reserved, so they cannot be sold again
 * before they are back. They are released when the parcel is received (Courier → Returned parcels, or Scan to Return).
 * Every such order is on that list (admReturnKind_), so nothing stays reserved unseen.
 */
function parcelStillOut_(sheet, row) {
  if (typeof admReturnReceived_ !== 'function') return false;
  var sent = [11, 12].some(function (col) { return String(sheet.getRange(row, onlineOrderColumn_(sheet, col)).getValue() || '').trim(); });
  return sent && !admReturnReceived_(sheet.getRange(row, onlineOrderColumn_(sheet, ADM_COL_ADMIN_NOTE)).getValue());
}

function isReturnKeywordStatus_(statusText) {
  var s = String(statusText || '').trim().toLowerCase();
  return s.indexOf('return') !== -1 || s.indexOf('ফেরত') !== -1 || s.indexOf('refund') !== -1;
}
function isPlainCancelStatus_(statusText) {
  var s = String(statusText || '').trim().toLowerCase();
  return s.indexOf('cancel') !== -1 || s.indexOf('বাতিল') !== -1;
}

/* ---------------- Admin endpoints (stock variants + ledger + csv + analytics v2) ---------------- */

function computeVariantStatus_(v, defaultThreshold) {
  if (!v.tracked) return 'UNTRACKED';
  if (v.available <= 0) return 'OUT';
  var threshold = (v.threshold === null || typeof v.threshold === 'undefined') ? defaultThreshold : v.threshold;
  if (v.available <= threshold) return 'LOW';
  return 'OK';
}

function getAdminStockVariants_(e) {
  var token = param_(e, 'Token');
  var v = verifyAdminSession_(token);
  if (!v.ok) return v;
  var search = String(param_(e, 'Search') || '').trim().toLowerCase();
  var stockStatus = String(param_(e, 'StockStatus') || 'all').trim().toLowerCase();
  var categoryFilter = String(param_(e, 'Category') || '').trim().toLowerCase();
  var categoryMap = {};
  try {
    var cmRaw = param_(e, 'CategoryMap');
    if (cmRaw) categoryMap = JSON.parse(cmRaw) || {};
  } catch (cmErr) { categoryMap = {}; }

  var sheet = ensureStockVariantsSheet_();
  var data = sheet.getDataRange().getValues();
  var defaultThreshold = STOCK_LOW_DEFAULT_THRESHOLD_;
  var rows = [];
  var i;
  for (i = 1; i < data.length; i++) {
    var r = data[i];
    var pid = String(r[0] || '').trim();
    if (!pid) continue;
    var item = {
      productId: pid,
      productName: String(r[1] || ''),
      category: String(r[2] || '') || categoryMap[pid] || '',
      variant: String(r[3] || ''),
      tracked: (String(r[4]).toUpperCase() === 'TRUE') || (r[4] === true),
      available: Number(r[5]) || 0,
      reserved: Number(r[6]) || 0,
      threshold: (r[7] === '' || r[7] === null || typeof r[7] === 'undefined') ? null : Number(r[7]),
      updatedAt: formatCell_(r[8]),
      updatedBy: String(r[9] || '')
    };
    item.status = computeVariantStatus_(item, defaultThreshold);
    rows.push(item);
  }

  if (search) {
    rows = rows.filter(function (it) {
      return it.productId.toLowerCase().indexOf(search) !== -1 ||
        it.productName.toLowerCase().indexOf(search) !== -1;
    });
  }
  if (categoryFilter) {
    rows = rows.filter(function (it) { return String(it.category || '').toLowerCase() === categoryFilter; });
  }
  if (stockStatus && stockStatus !== 'all') {
    var want = stockStatus.toUpperCase();
    rows = rows.filter(function (it) { return it.status === want; });
  }

  var categoryCounts = {};
  rows.forEach(function (it) {
    var c = it.category || 'অজানা';
    categoryCounts[c] = (categoryCounts[c] || 0) + 1;
  });

  return { ok: true, items: rows, count: rows.length, categoryCounts: categoryCounts, defaultThreshold: defaultThreshold };
}

function saveAdminStockVariant_(e) {
  var token = param_(e, 'Token');
  var v = verifyAdminSession_(token);
  if (!v.ok) return v;

  var productId = String(param_(e, 'ProductId') || '').trim();
  if (!productId) return { ok: false, error: 'MISSING_ID', message: 'Product ID প্রয়োজন।' };
  var productName = String(param_(e, 'ProductName') || '').trim();
  var category = String(param_(e, 'Category') || '').trim();
  var variant = normStockVariant_(param_(e, 'Variant'));
  var reason = String(param_(e, 'Reason') || '').trim();
  if (!reason) return { ok: false, error: 'REASON_REQUIRED', message: 'স্টক পরিবর্তনের কারণ লেখা বাধ্যতামূলক।' };

  var qtyRaw = param_(e, 'Available');
  var hasQty = qtyRaw !== '' && typeof qtyRaw !== 'undefined';
  var qty = parseInt(qtyRaw, 10);
  if (hasQty && (isNaN(qty) || qty < 0)) return { ok: false, error: 'INVALID_QTY', message: 'সঠিক Available সংখ্যা দিন।' };

  var thresholdRaw = param_(e, 'Threshold');
  var threshold;
  if (thresholdRaw === '' || typeof thresholdRaw === 'undefined') {
    threshold = undefined;
  } else {
    var t = parseInt(thresholdRaw, 10);
    threshold = isNaN(t) ? undefined : t;
  }

  var trackedRaw = String(param_(e, 'Tracked') || '').trim().toLowerCase();
  var setTracked = hasQty || trackedRaw === 'true' || trackedRaw === '1';
  // Tracked=false (no quantity) turns counting off for this row, e.g. Product Manager → untick "Track stock quantity".
  var setUntracked = !hasQty && trackedRaw === 'false';

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = ensureStockVariantsSheet_();
    var row = getOrCreateStockVariantRow_(sheet, productId, productName, variant, category);
    var before = readStockVariantRow_(sheet, row);
    var nextAvailable = hasQty ? qty : before.available;
    var deltaAvailable = nextAvailable - before.available;
    var fields = { available: nextAvailable, updatedBy: v.email || 'admin' };
    if (setTracked) fields.tracked = true;
    else if (setUntracked) fields.tracked = false;
    if (productName) fields.productName = productName;
    if (category) fields.category = category;
    if (typeof threshold !== 'undefined') fields.threshold = threshold;
    writeStockVariantRow_(sheet, row, fields);
    appendStockLedger_({
      productId: before.productId || productId,
      variant: before.variant || variant,
      changeType: 'MANUAL',
      qtyBefore: before.available,
      qtyAfter: nextAvailable,
      reservedBefore: before.reserved,
      reservedAfter: before.reserved,
      reason: reason,
      orderId: '',
      admin: v.email || 'admin'
    });
    if (setTracked && nextAvailable > 0 && (deltaAvailable > 0 || !before.tracked)) { try { opsNotifyVariant_(productId, variant, nextAvailable); } catch (notifyErr) {} }
    return { ok: true, productId: productId, variant: variant, available: nextAvailable, reserved: before.reserved, delta: deltaAvailable };
  } finally {
    lock.releaseLock();
  }
}

function getAdminStockLedger_(e) {
  var token = param_(e, 'Token');
  var v = verifyAdminSession_(token);
  if (!v.ok) return v;
  var productId = String(param_(e, 'ProductId') || '').trim();
  var limit = parseInt(param_(e, 'Limit'), 10) || 200;
  if (limit < 1) limit = 1;
  if (limit > 1000) limit = 1000;

  var sheet = ensureStockLedgerSheet_();
  var data = sheet.getDataRange().getValues();
  var rows = [];
  var i;
  for (i = data.length - 1; i >= 1; i--) {
    var r = data[i];
    var pid = String(r[1] || '');
    if (productId && pid !== productId) continue;
    rows.push({
      timestamp: formatCell_(r[0]),
      productId: pid,
      variant: String(r[2] || ''),
      changeType: String(r[3] || ''),
      qtyBefore: r[4],
      qtyAfter: r[5],
      reservedBefore: r[6],
      reservedAfter: r[7],
      reason: String(r[8] || ''),
      orderId: String(r[9] || ''),
      admin: String(r[10] || '')
    });
    if (rows.length >= limit) break;
  }
  return { ok: true, items: rows, count: rows.length };
}

/**
 * CSV ব্যাচ — PreviewOnly=true হলে শুধু যাচাই করে ফলাফল দেখায়, কিছু লেখে না।
 * PreviewOnly না থাকলে যাচাই-সফল সারিগুলো প্রয়োগ করে।
 */
function commitAdminStockCsvBatch_(e) {
  var token = param_(e, 'Token');
  var v = verifyAdminSession_(token);
  if (!v.ok) return v;

  var rowsRaw = param_(e, 'RowsJSON');
  var previewOnly = String(param_(e, 'PreviewOnly') || '').trim().toLowerCase() === 'true';
  var rows;
  try {
    rows = JSON.parse(rowsRaw || '[]');
  } catch (pe) {
    return { ok: false, error: 'INVALID_JSON', message: 'CSV ডেটা পড়া যায়নি।' };
  }
  if (!Array.isArray(rows) || !rows.length) {
    return { ok: false, error: 'EMPTY', message: 'CSV-তে কোনো সারি পাওয়া যায়নি।' };
  }

  var sheet = ensureStockVariantsSheet_();
  var data = sheet.getDataRange().getValues();
  var knownIds = {};
  var di;
  for (di = 1; di < data.length; di++) {
    var kid = String(data[di][0] || '').trim();
    if (kid) knownIds[kid] = true;
  }

  var seen = {};
  var results = [];
  var validCount = 0;
  rows.forEach(function (row, idx) {
    var productId = String(row.productId || row.ProductId || '').trim();
    var variant = normStockVariant_(row.variant || row.Variant);
    var qtyRaw = row.qty != null ? row.qty : row.Qty;
    var reason = String(row.reason || row.Reason || '').trim();
    var productName = String(row.productName || row.ProductName || '').trim();
    var category = String(row.category || row.Category || '').trim();
    // untrack: stop counting an old row (its colour was renamed in Product Manager); it needs no quantity.
    var untrack = row.untrack === true;
    var issues = [];
    if (!productId) issues.push('Product ID খালি');
    var qty = parseInt(qtyRaw, 10);
    if (untrack) qty = 0;
    else if (qtyRaw === '' || typeof qtyRaw === 'undefined' || isNaN(qty) || qty < 0) issues.push('Qty সঠিক নয়');
    if (!reason) issues.push('Reason খালি');
    var key = productId + '||' + stockVariantCompareKey_(variant);
    if (seen[key]) issues.push('ডুপ্লিকেট সারি (আগেই এই ব্যাচে আছে)');
    seen[key] = true;
    if (productId && !knownIds[productId]) issues.push('অজানা Product ID (StockVariants-এ নেই — নতুন হিসেবে যোগ হবে)');
    var ok = !issues.some(function (m) { return m !== ('অজানা Product ID (StockVariants-এ নেই — নতুন হিসেবে যোগ হবে)'); }) && productId && !isNaN(qty) && qty >= 0 && reason;
    if (ok) validCount++;
    results.push({ rowIndex: idx, productId: productId, productName: productName, category: category, variant: variant, qty: qtyRaw, untrack: untrack, reason: reason, ok: !!ok, issues: issues });
  });

  if (previewOnly) {
    return { ok: true, preview: true, results: results, validCount: validCount, totalCount: rows.length };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var applied = 0;
  var skipped = 0;
  try {
    // The sheet is read once and written without reads in between: a product with 35 colour/size rows used to
    // read the whole sheet again for every row and took minutes, so the panel showed REQUEST_TIMEOUT.
    data = sheet.getDataRange().getValues();
    var now = new Date();
    var admin = v.email || 'admin';
    var added = [];
    var ledger = [];
    results.forEach(function (res) {
      if (!res.ok) { skipped++; return; }
      var idx = findStockVariantRowIndex_(data, res.productId, res.variant);
      if (res.untrack && idx === -1) { skipped++; return; }
      var old = idx === -1 ? null : data[idx - 1];
      var before = old ? (Number(old[5]) || 0) : 0;
      var reserved = old ? (Number(old[6]) || 0) : 0;
      var next = res.untrack ? before : parseInt(res.qty, 10);
      var values = old || [res.productId, '', '', res.variant, false, 0, 0, '', now, admin];
      // Optional name/category (sent by the new-product upload form) only fill or refresh those columns.
      if (res.productName) values[1] = res.productName;
      if (res.category) values[2] = res.category;
      values[4] = !res.untrack;
      values[5] = next;
      values[8] = now;
      values[9] = admin;
      if (old) {
        sheet.getRange(idx, 2, 1, 2).setValues([[values[1], values[2]]]);
        sheet.getRange(idx, 5, 1, 2).setValues([[values[4], values[5]]]);
        sheet.getRange(idx, 9, 1, 2).setValues([[values[8], values[9]]]);
      } else {
        added.push(values);
      }
      ledger.push([now, res.productId, res.variant, res.untrack ? 'UNTRACK' : 'CSV_IMPORT', before, next, reserved, reserved, res.reason, '', admin]);
      applied++;
    });
    if (added.length) sheet.getRange(sheet.getLastRow() + 1, 1, added.length, 10).setValues(added);
    if (ledger.length) {
      try {
        var ledgerSheet = ensureStockLedgerSheet_();
        ledgerSheet.getRange(ledgerSheet.getLastRow() + 1, 1, ledger.length, 11).setValues(ledger);
      } catch (ledgerErr) {}
    }
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  return { ok: true, preview: false, applied: applied, skipped: skipped, totalCount: rows.length };
}

function bdIsValidDateKey_(value) {
  var match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  var year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  if (year < 1900 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  var date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function bdRangeBounds_(range, fromStr, toStr) {
  var now = new Date();
  var todayKey = Utilities.formatDate(now, 'GMT+6', 'yyyy-MM-dd');
  var fromKey, toKey;
  if (range === 'today') {
    fromKey = todayKey; toKey = todayKey;
  } else if (range === '7d') {
    var d7 = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
    fromKey = Utilities.formatDate(d7, 'GMT+6', 'yyyy-MM-dd'); toKey = todayKey;
  } else if (range === '30d') {
    var d30 = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
    fromKey = Utilities.formatDate(d30, 'GMT+6', 'yyyy-MM-dd'); toKey = todayKey;
  } else if (range === 'month') {
    fromKey = todayKey.slice(0, 8) + '01'; toKey = todayKey;
  } else if (range === 'all') {
    fromKey = ''; toKey = todayKey;
  } else if (range === 'custom') {
    fromKey = fromStr || todayKey; toKey = toStr || todayKey;
    if (!bdIsValidDateKey_(fromKey) || !bdIsValidDateKey_(toKey) || fromKey > toKey) {
      return { ok: false, error: 'INVALID_DATE_RANGE', message: 'সঠিক তারিখের সীমা দিন।' };
    }
  } else {
    fromKey = todayKey; toKey = todayKey;
  }
  return { fromKey: fromKey, toKey: toKey, all: range === 'all' };
}

/**
 * BD টাইমজোন-অ্যাওয়্যার অ্যানালিটিক্স v2 — আসল অর্ডার ডেটা থেকে হিসাব করা হয়।
 * সোর্স/সাইজ/ক্যাটাগরির তথ্য না থাকলে বানানো সংখ্যা দেখানো হয় না।
 */
function getAdminAnalyticsV2_(e) {
  var token = param_(e, 'Token');
  var v = verifyAdminSession_(token);
  if (!v.ok) return v;

  var range = String(param_(e, 'Range') || 'today').trim().toLowerCase();
  var fromStr = String(param_(e, 'From') || '').trim();
  var toStr = String(param_(e, 'To') || '').trim();
  var bounds = bdRangeBounds_(range, fromStr, toStr);
  if (bounds.ok === false) return bounds;

  var categoryMap = {};
  try {
    var cmRaw = param_(e, 'CategoryMap');
    if (cmRaw) categoryMap = JSON.parse(cmRaw) || {};
  } catch (cmErr) { categoryMap = {}; }

  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
  var summary = {
    totalOrders: 0, confirmedCount: 0, cancelledCount: 0, deliveredCount: 0, returnedCount: 0,
    totalOrderValue: 0, netOrderValue: 0, deliveredSalesValue: 0,
    pendingCount: 0, shippedCount: 0, customerCount: 0, repeatCustomerCount: 0, fakeCount: 0, itemCount: 0
  };
  var statusCounts = {}; // order status as stored -> orders in range, Fake included
  var previous = null; // the same totals for the period just before this one
  var activity = []; // last 30 days, whatever the range: [{ day, orders, sales }]
  var customerOrders = {}; // normalized phone -> orders in range
  var productSales = {}; // id -> { name, qty }
  var categorySales = {}; // category -> qty
  var sizeSales = {}; // size -> qty
  var sourceStats = {}; // source -> { orders, delivered, failed (cancel/return), fake, deliveredValue }
  var srcStat = function (name) {
    if (!sourceStats[name]) sourceStats[name] = { orders: 0, delivered: 0, failed: 0, fake: 0, deliveredValue: 0 };
    return sourceStats[name];
  };
  var monthStats = {}; // yyyy-MM -> order and sales totals
  var undatedOrderCount = 0;
  var firstOrderDay = '';
  var lastOrderDay = '';
  var anySourceData = false;

  function addProductSale_(productId, name, qty, category, size) {
    var pid = String(productId || '').trim();
    var productName = String(name || pid).trim();
    var quantity = parseInt(qty, 10) || 0;
    if (!productName || quantity <= 0) return false;
    var key = pid || ('legacy:' + productName.toLowerCase().replace(/\s+/g, ' ').trim());
    if (!productSales[key]) productSales[key] = { name: productName, qty: 0 };
    productSales[key].qty += quantity;
    if (category) categorySales[category] = (categorySales[category] || 0) + quantity;
    if (size) sizeSales[size] = (sizeSales[size] || 0) + quantity;
    return true;
  }

  function shiftDay_(key, days) {
    return new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10) + days)).toISOString().slice(0, 10);
  }
  // The period to compare with: the same number of days just before; for "this month", the same dates last month.
  function previousBounds_() {
    if (range === 'all') return null;
    if (range === 'month') {
      var lastOfPrev = shiftDay_(bounds.fromKey, -1), sameDay = lastOfPrev.slice(0, 8) + bounds.toKey.slice(8, 10);
      return { from: lastOfPrev.slice(0, 8) + '01', to: sameDay < lastOfPrev ? sameDay : lastOfPrev };
    }
    var length = Math.round((Date.parse(bounds.toKey) - Date.parse(bounds.fromKey)) / 86400000) + 1;
    return { from: shiftDay_(bounds.fromKey, -length), to: shiftDay_(bounds.fromKey, -1) };
  }

  if (sheet) {
    var data = readOnlineOrderRows_(sheet);
    var i;
    var activityTo = bdRangeBounds_('today', '', '').toKey;
    var activityByDay = {};
    for (i = 29; i >= 0; i--) { var actDay = { day: shiftDay_(activityTo, -i), orders: 0, sales: 0 }; activity.push(actDay); activityByDay[actDay.day] = actDay; }
    var before = previousBounds_();
    var beforePhones = {};
    if (before) previous = { from: before.from, to: before.to, totalOrders: 0, netOrderValue: 0, itemCount: 0, customerCount: 0 };
    for (i = 1; i < data.length; i++) {
      var r = data[i];
      // The shop's own test orders are not business: no total, chart or best-seller counts them.
      if (typeof admIsTestOrderDataRow_ === 'function' && admIsTestOrderDataRow_(r)) continue;
      var dk = dayKeyFromCell_(r[0]);
      if (dk && !bdIsValidDateKey_(dk)) dk = '';
      if (dk && (r[1] || r[2]) && String(r[9] || '').trim().toLowerCase() !== 'fake') {
        var kept = !partialAmountUnknown_(r) && !isReturnKeywordStatus_(String(r[9] || '').trim().toLowerCase()) && !isPlainCancelStatus_(String(r[9] || '').trim().toLowerCase());
        if (activityByDay[dk]) { activityByDay[dk].orders++; if (kept) activityByDay[dk].sales += parseSignedOrderAmount_(r[7]); }
        if (previous && dk >= previous.from && dk <= previous.to) {
          previous.totalOrders++;
          if (kept) { previous.netOrderValue += parseSignedOrderAmount_(r[7]); previous.itemCount += Math.max(0, parseInt(r[3], 10) || 0); }
          var beforePhone = normalizePhone_(r[2]);
          if (beforePhone && !beforePhones[beforePhone]) { beforePhones[beforePhone] = true; previous.customerCount++; }
        }
      }
      if (range === 'all') {
        if (dk && dk > bounds.toKey) continue;
      } else if (!dk || dk < bounds.fromKey || dk > bounds.toKey) continue;
      if (!r[1] && !r[2]) continue;
      if (!dk) undatedOrderCount++;
      else {
        if (!firstOrderDay || dk < firstOrderDay) firstOrderDay = dk;
        if (!lastOrderDay || dk > lastOrderDay) lastOrderDay = dk;
      }
      var status = String(r[9] || '').trim().toLowerCase();
      statusCounts[status || 'pending'] = (statusCounts[status || 'pending'] || 0) + 1;
      // Orders marked Fake were never real sales: count them separately and keep them out of every
      // order, revenue, customer and product total below.
      if (status === 'fake') {
        summary.fakeCount++;
        // Still counted per source, so the report can show which ads bring fake orders.
        var fakeSource = String(r[36] || '').trim();
        if (fakeSource) { anySourceData = true; srcStat(fakeSource).fake++; }
        continue;
      }
      summary.totalOrders++;
      var total = parseSignedOrderAmount_(r[7]);
      summary.totalOrderValue += total;
      if (dk) {
        var monthKey = dk.slice(0, 7);
        if (!monthStats[monthKey]) monthStats[monthKey] = { month: monthKey, orders: 0, revenue: 0, deliveredOrders: 0, deliveredSales: 0 };
        monthStats[monthKey].orders++;
        monthStats[monthKey].revenue += total;
      }

      var isReturn = isReturnKeywordStatus_(status);
      var isPlainCancel = isPlainCancelStatus_(status);
      if (isReturn) summary.returnedCount++;
      else if (isPlainCancel) summary.cancelledCount++;
      // Sales value = orders that were not cancelled or returned (the "মোট বিক্রি" card).
      if (!isReturn && !isPlainCancel && !partialAmountUnknown_(r)) { summary.netOrderValue += total; summary.itemCount += Math.max(0, parseInt(r[3], 10) || 0); }

      if (status === 'confirmed') summary.confirmedCount++;
      if (!status || status.indexOf('pend') !== -1 || status === 'no response') summary.pendingCount++;
      if (status.indexOf('ship') !== -1) summary.shippedCount++;
      var custPhone = normalizePhone_(r[2]);
      if (custPhone) customerOrders[custPhone] = (customerOrders[custPhone] || 0) + 1;
      if (status === 'delivered') {
        summary.deliveredCount++;
        summary.deliveredSalesValue += total;
        if (dk && monthStats[dk.slice(0, 7)]) {
          monthStats[dk.slice(0, 7)].deliveredOrders++;
          monthStats[dk.slice(0, 7)].deliveredSales += total;
        }
      }

      var sourceVal = String(r[36] || '').trim(); // কলাম ৩৭ (0-ইনডেক্স ৩৬)
      if (sourceVal) {
        anySourceData = true;
        var st = srcStat(sourceVal);
        st.orders++;
        if (status === 'delivered') { st.delivered++; st.deliveredValue += total; }
        else if (isReturn || isPlainCancel) st.failed++;
      }

      // best-seller হিসাব Confirmed/Shipped/Delivered অর্ডার থেকে (বাতিল/পেন্ডিং বাদ) —
      // Shipped মানে কুরিয়ারে পাঠানো হয়ে গেছে (Steadfast auto), তাই এটাও একটা প্রতিশ্রুত বিক্রি —
      // আগে শুধু Confirmed/Delivered গোনা হতো, ফলে ট্রানজিটে থাকা অর্ডারগুলোর পণ্য বেস্ট-সেলার/
      // ক্যাটাগরি/সাইজ পরিসংখ্যানে বাদ পড়ে যেত।
      if (status === 'confirmed' || status === 'processing' || status === 'shipped' || status === 'delivered') {
        var cartJsonCell = String(r[32] || '').trim(); // কলাম ৩৩
        var countedItems = 0;
        if (cartJsonCell) {
          try {
            var items = JSON.parse(cartJsonCell);
            if (!Array.isArray(items) && items && Array.isArray(items.items)) items = items.items;
            if (Array.isArray(items)) {
              items.forEach(function (it) {
                it = it || {};
                var pid = String(it.id || it.productId || it.productID || '').trim();
                var name = String(it.name || it.productName || pid).trim();
                var qty = parseInt(it.qty != null ? it.qty : it.quantity, 10) || 0;
                var cat = String(it.category || '').trim() || (pid && categoryMap[pid]) || '';
                var size = String(it.size || '').trim();
                if (addProductSale_(pid, name, qty, cat, size)) countedItems++;
              });
            }
          } catch (cartErr) {}
        }

        // Older manually-entered orders predate CartJSON. Use only explicit per-item
        // quantities from the saved Design text; for a single item, the order Qty is safe.
        // Never invent a split for multiple products when individual quantities are absent.
        if (!countedItems) {
          var designText = String(r[6] || '').trim();
          var designParts = designText ? designText.split(/\r?\n|,\s*/) : [];
          designParts = designParts.map(function (part) { return String(part || '').replace(/^\d+\.\s*/, '').trim(); }).filter(Boolean);
          var parsedParts = designParts.map(function (part) {
            var match = part.match(/^(.*?)(?:\s*[\(\[]\s*(\d+)\s*(?:টি|pcs?)?\s*[\)\]]|\s*[×x]\s*(\d+)\s*(?:টি|pcs?)?)$/i);
            return match ? { name: match[1].trim(), qty: Number(match[2] || match[3]) } : { name: part, qty: 0 };
          });
          if (parsedParts.length === 1) {
            var singleQty = parsedParts[0].qty || (parseInt(r[3], 10) || 0);
            addProductSale_('', parsedParts[0].name, singleQty, '', '');
          } else if (parsedParts.length > 1 && parsedParts.every(function (part) { return part.qty > 0; })) {
            parsedParts.forEach(function (part) { addProductSale_('', part.name, part.qty, '', ''); });
          }
        }
      }
    }
  }

  Object.keys(customerOrders).forEach(function (ph) {
    summary.customerCount++;
    if (customerOrders[ph] >= 2) summary.repeatCustomerCount++;
  });
  summary.cancellationRate = summary.totalOrders ? ((summary.cancelledCount + summary.returnedCount) / summary.totalOrders) : 0;
  summary.deliverySuccessRate = summary.totalOrders ? (summary.deliveredCount / summary.totalOrders) : 0;

  var topProducts = Object.keys(productSales).map(function (pid) {
    return { productId: pid, name: productSales[pid].name, qty: productSales[pid].qty };
  }).sort(function (a, b) { return b.qty - a.qty; }).slice(0, 20);

  var topCategories = Object.keys(categorySales).map(function (c) {
    return { category: c, qty: categorySales[c] };
  }).sort(function (a, b) { return b.qty - a.qty; });

  var topSizes = Object.keys(sizeSales).map(function (s) {
    return { size: s, qty: sizeSales[s] };
  }).sort(function (a, b) { return b.qty - a.qty; });

  var sourceBreakdown = Object.keys(sourceStats).map(function (s) {
    var x = sourceStats[s];
    var decided = x.delivered + x.failed + x.fake;
    return {
      source: s, orders: x.orders, delivered: x.delivered, failed: x.failed, fake: x.fake,
      deliveredValue: Math.round(x.deliveredValue),
      // Of the orders that are finished (delivered, cancelled/returned or fake), the share delivered.
      successRate: decided ? Math.round((x.delivered / decided) * 100) : null
    };
  }).sort(function (a, b) { return (b.orders + b.fake) - (a.orders + a.fake); });
  var salesByMonth = Object.keys(monthStats).sort().map(function (month) { return monthStats[month]; });

  // কম স্টক / স্টক শেষ — বর্তমান স্ন্যাপশট (তারিখ-নির্ভর নয়)
  var lowStockList = [];
  var outOfStockList = [];
  try {
    var vSheet = ensureStockVariantsSheet_();
    var vData = vSheet.getDataRange().getValues();
    var vi;
    for (vi = 1; vi < vData.length; vi++) {
      var vr = vData[vi];
      var tracked = (String(vr[4]).toUpperCase() === 'TRUE') || (vr[4] === true);
      if (!tracked) continue;
      var available = Number(vr[5]) || 0;
      var threshold = (vr[7] === '' || vr[7] === null || typeof vr[7] === 'undefined') ? STOCK_LOW_DEFAULT_THRESHOLD_ : Number(vr[7]);
      var entry = { productId: String(vr[0] || ''), productName: String(vr[1] || ''), variant: String(vr[3] || ''), available: available, threshold: threshold };
      if (available <= 0) outOfStockList.push(entry);
      else if (available <= threshold) lowStockList.push(entry);
    }
  } catch (stockListErr) {}

  return {
    ok: true,
    range: range,
    from: range === 'all' ? firstOrderDay : bounds.fromKey,
    to: range === 'all' ? lastOrderDay : bounds.toKey,
    summary: summary,
    previous: previous,
    statusCounts: statusCounts,
    activity: activity,
    topProducts: topProducts,
    topCategories: topCategories,
    topSizes: topSizes,
    salesByMonth: salesByMonth,
    undatedOrderCount: undatedOrderCount,
    lowStockList: lowStockList,
    outOfStockList: outOfStockList,
    sourceBreakdown: sourceBreakdown,
    sourceDataAvailable: anySourceData,
    sourceMessage: anySourceData ? '' : 'এই সময়সীমার অর্ডারে উৎস (Facebook/TikTok) তথ্য নেই। নতুন অর্ডার থেকে এই তথ্য সংরক্ষণ শুরু হয়েছে।'
  };
}

/**
 * পুরনো Stock শীট থেকে StockVariants-এ নিরাপদে মাইগ্রেট করা — idempotent, কোনো ডেটা মোছে না।
 * শুধু owner অ্যাডমিন চালাতে পারবে।
 */
function migrateStockToVariants_(e) {
  var token = param_(e, 'Token');
  var v = verifyAdminSession_(token);
  if (!v.ok) return v;
  var ownerErr = requireOwnerAdmin_(v);
  if (ownerErr) return ownerErr;

  return migrateLegacyStockCore_(v.email || 'admin');
}

/**
 * Editor-run entry point (only the project owner can run editor functions).
 * Same idempotent migration as the admin API: old "Stock" sheet products get
 * an "all sizes" pool row in StockVariants; nothing is deleted.
 */
function migrateLegacyStockToVariantsFromEditor() {
  var result = migrateLegacyStockCore_('owner-editor');
  console.log('MIGRATE_LEGACY_STOCK ' + JSON.stringify(result));
  return result;
}

function migrateLegacyStockCore_(adminLabel) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var migrated = 0, skipped = 0, total = 0;
  try {
    var legacySheet = ensureStockSheet_();
    var legacyData = legacySheet.getDataRange().getValues();
    var vSheet = ensureStockVariantsSheet_();
    var vData = vSheet.getDataRange().getValues();
    var i;
    for (i = 1; i < legacyData.length; i++) {
      var r = legacyData[i];
      var pid = String(r[0] || '').trim();
      if (!pid) continue;
      total++;
      var existingRow = findStockVariantRowIndex_(vData, pid, '');
      if (existingRow !== -1) { skipped++; continue; }
      var qty = Number(r[2]) || 0;
      var name = String(r[1] || '');
      appendRow_(vSheet, [pid, name, '', '', true, qty, 0, '', new Date(), 'migration']);
      appendStockLedger_({
        productId: pid, variant: '', changeType: 'MIGRATE',
        qtyBefore: 0, qtyAfter: qty, reservedBefore: 0, reservedAfter: 0,
        reason: 'পুরনো Stock শীট থেকে মাইগ্রেশন', orderId: '', admin: adminLabel || 'admin'
      });
      // vData তে নতুন সারি যোগ হলো তা পরবর্তী লুপের জন্য মেমরিতেও যোগ করা দরকার যাতে ডুপ্লিকেট না হয়
      vData.push([pid, name, '', '', true, qty, 0, '', new Date(), 'migration']);
      migrated++;
    }
  } finally {
    lock.releaseLock();
  }
  return { ok: true, migrated: migrated, skipped: skipped, total: total, message: 'মাইগ্রেশন সম্পন্ন — পুরনো Stock শীট অপরিবর্তিত রাখা হয়েছে।' };
}

function quickAdjustAdminStock_(e) {
  var token = param_(e, 'Token');
  var v = verifyAdminSession_(token);
  if (!v.ok) return v;
  var productId = String(param_(e, 'ProductId') || '').trim();
  if (!productId) return { ok: false, error: 'MISSING_ID', message: 'Product ID প্রয়োজন।' };
  var productName = String(param_(e, 'ProductName') || '').trim();
  var category = String(param_(e, 'Category') || '').trim();
  var variant = normStockVariant_(param_(e, 'Variant'));
  var delta = parseInt(param_(e, 'Delta'), 10);
  if (isNaN(delta) || delta === 0) return { ok: false, error: 'INVALID_DELTA', message: 'সঠিক পরিমাণ দিন।' };
  var reason = String(param_(e, 'Reason') || '').trim();
  if (!reason) return { ok: false, error: 'REASON_REQUIRED', message: 'কারণ লেখা বাধ্যতামূলক।' };

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = ensureStockVariantsSheet_();
    var row = getOrCreateStockVariantRow_(sheet, productId, productName, variant, category);
    var before = readStockVariantRow_(sheet, row);
    if (delta < 0 && (before.available + delta) < 0) {
      return { ok: false, error: 'INSUFFICIENT_STOCK', message: 'এত স্টক নেই। বর্তমান Available: ' + before.available };
    }
    var nextAvailable = Math.max(0, before.available + delta);
    writeStockVariantRow_(sheet, row, { available: nextAvailable, tracked: true, updatedBy: v.email || 'admin' });
    appendStockLedger_({
      productId: before.productId || productId,
      variant: before.variant || variant,
      changeType: delta < 0 ? 'MANUAL_SALE' : 'MANUAL_RESTOCK',
      qtyBefore: before.available,
      qtyAfter: nextAvailable,
      reservedBefore: before.reserved,
      reservedAfter: before.reserved,
      reason: reason,
      orderId: '',
      admin: v.email || 'admin'
    });
    if (delta > 0) { try { opsNotifyVariant_(productId, variant, nextAvailable); } catch (notifyErr) {} }
    return { ok: true, productId: productId, variant: variant, available: nextAvailable, delta: delta };
  } finally {
    lock.releaseLock();
  }
}


// ── Sign in with Google ──
// Script property GOOGLE_CLIENT_ID (OAuth "Web application" client ID, ends with
// .apps.googleusercontent.com) switches this on. The browser sends the Google ID token;
// we ask Google to validate it (tokeninfo) and then check audience, issuer, expiry and
// email_verified ourselves before creating / finding the customer and issuing a normal
// site session. Google-created customers have no password (PasswordHash/Salt empty), so
// password login can never match them.
function sanitizeCellText_(value, maxLen) {
  var t = String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (maxLen) t = t.slice(0, maxLen);
  // a leading = + - @ would be run as a formula by Google Sheets
  if (/^[=+\-@]/.test(t)) t = "'" + t;
  return t;
}

function googleLogin_(e) {
  if (!getAuthSecret_()) {
    return { ok: false, error: 'AUTH_NOT_CONFIGURED', message: 'Apps Script এ AUTH_SECRET সেট করুন।' };
  }
  var clientId = PropertiesService.getScriptProperties().getProperty('GOOGLE_CLIENT_ID') || '';
  if (!clientId) {
    return { ok: false, error: 'GOOGLE_NOT_CONFIGURED', message: 'Google লগইন চালু করা হয়নি।' };
  }
  var idToken = String(param_(e, 'IdToken') || '');
  if (!idToken || idToken.length > 4096 || idToken.split('.').length !== 3) {
    return { ok: false, error: 'INVALID_GOOGLE_TOKEN', message: 'Google লগইন ব্যর্থ। আবার চেষ্টা করুন।' };
  }
  var info;
  try {
    var resp = UrlFetchApp.fetch(
      'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken),
      { muteHttpExceptions: true }
    );
    if (resp.getResponseCode() !== 200) {
      return { ok: false, error: 'INVALID_GOOGLE_TOKEN', message: 'Google লগইন ব্যর্থ। আবার চেষ্টা করুন।' };
    }
    info = JSON.parse(resp.getContentText());
  } catch (err) {
    return { ok: false, error: 'GOOGLE_VERIFY_FAILED', message: 'Google যাচাই করা যায়নি। আবার চেষ্টা করুন।' };
  }
  var iss = String(info.iss || '');
  var expMs = parseInt(info.exp, 10) * 1000;
  if (String(info.aud || '') !== clientId ||
      (iss !== 'accounts.google.com' && iss !== 'https://accounts.google.com') ||
      !expMs || expMs < Date.now()) {
    return { ok: false, error: 'INVALID_GOOGLE_TOKEN', message: 'Google লগইন ব্যর্থ। আবার চেষ্টা করুন।' };
  }
  if (String(info.email_verified) !== 'true' || !info.email) {
    return { ok: false, error: 'GOOGLE_EMAIL_UNVERIFIED', message: 'আপনার Google ইমেইল যাচাই করা নয়।' };
  }
  var email = normalizeEmail_(info.email);
  var user = findCustomerByEmail_(email);
  if (user && user.status === 'blocked') {
    return { ok: false, error: 'BLOCKED', message: 'অ্যাকাউন্ট বন্ধ।' };
  }
  if (!user) {
    var name = sanitizeCellText_(info.name, 80) || sanitizeCellText_(email.split('@')[0], 80);
    appendRow_(getCustomersSheet_(), [email, '', name, '', '', 'active', new Date(), new Date()]);
    user = { email: email, phone: '', name: name };
  }
  return createSession_({ email: user.email, phone: user.phone || '', name: user.name || '' }, 'customer');
}

// ── Sign in with Facebook ──
// FACEBOOK_LOGIN_APP_ID is public configuration; FACEBOOK_LOGIN_APP_SECRET must stay in
// Script Properties. The app token is used only to verify the browser access token with Meta.
function facebookLogin_(e) {
  if (!getAuthSecret_()) {
    return { ok: false, error: 'AUTH_NOT_CONFIGURED', message: 'Customer sign-in is not configured.' };
  }
  var props = PropertiesService.getScriptProperties();
  var appId = props.getProperty('FACEBOOK_LOGIN_APP_ID') || '';
  var appSecret = props.getProperty('FACEBOOK_LOGIN_APP_SECRET') || '';
  if (!appId || !appSecret) {
    return { ok: false, error: 'FACEBOOK_NOT_CONFIGURED', message: 'Facebook sign-in is not configured yet.' };
  }
  var accessToken = String(param_(e, 'AccessToken') || '');
  if (!accessToken || accessToken.length > 4096 || /[\r\n]/.test(accessToken)) {
    return { ok: false, error: 'INVALID_FACEBOOK_TOKEN', message: 'Facebook sign-in failed. Please try again.' };
  }

  var debug;
  try {
    var debugUrl = 'https://graph.facebook.com/v25.0/debug_token?input_token=' +
      encodeURIComponent(accessToken) + '&access_token=' + encodeURIComponent(appId + '|' + appSecret);
    var debugRes = UrlFetchApp.fetch(debugUrl, { muteHttpExceptions: true });
    if (debugRes.getResponseCode() !== 200) {
      return { ok: false, error: 'INVALID_FACEBOOK_TOKEN', message: 'Facebook sign-in failed. Please try again.' };
    }
    debug = JSON.parse(debugRes.getContentText()).data || {};
  } catch (err) {
    return { ok: false, error: 'FACEBOOK_VERIFY_FAILED', message: 'Facebook could not verify this sign-in. Please try again.' };
  }
  var expiresAt = parseInt(debug.expires_at, 10) * 1000;
  var dataExpiresAt = parseInt(debug.data_access_expires_at, 10) * 1000;
  if (debug.is_valid !== true || String(debug.app_id || '') !== String(appId) || !debug.user_id ||
      (expiresAt && expiresAt < Date.now()) || (dataExpiresAt && dataExpiresAt < Date.now())) {
    return { ok: false, error: 'INVALID_FACEBOOK_TOKEN', message: 'Facebook sign-in failed. Please try again.' };
  }

  var profile;
  try {
    var profileUrl = 'https://graph.facebook.com/v25.0/me?fields=id,name,email&access_token=' + encodeURIComponent(accessToken);
    var profileRes = UrlFetchApp.fetch(profileUrl, { muteHttpExceptions: true });
    if (profileRes.getResponseCode() !== 200) {
      return { ok: false, error: 'FACEBOOK_PROFILE_FAILED', message: 'Facebook profile details could not be verified.' };
    }
    profile = JSON.parse(profileRes.getContentText());
  } catch (err) {
    return { ok: false, error: 'FACEBOOK_PROFILE_FAILED', message: 'Facebook profile details could not be verified.' };
  }
  if (String(profile.id || '') !== String(debug.user_id)) {
    return { ok: false, error: 'INVALID_FACEBOOK_TOKEN', message: 'Facebook sign-in failed. Please try again.' };
  }
  // Many Facebook accounts here are opened with a mobile number and have no email, so the account can also
  // be known by its Facebook ID (kept in the Email column as fb-<id>@facebook.invalid, never shown or mailed).
  var email = normalizeEmail_(profile.email || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || isFacebookKey_(email)) email = '';
  var fbKey = /^\d{3,30}$/.test(String(profile.id)) ? 'fb-' + profile.id + '@facebook.invalid' : '';
  if (!email && !fbKey) {
    return { ok: false, error: 'FACEBOOK_PROFILE_FAILED', message: 'Facebook profile details could not be verified.' };
  }
  var user = (email && findCustomerByEmail_(email)) || (fbKey && findCustomerByEmail_(fbKey)) || null;
  if (user && user.status === 'blocked') {
    return { ok: false, error: 'BLOCKED', message: 'This account is unavailable.' };
  }
  if (!user) {
    var name = sanitizeCellText_(profile.name, 80) || (email ? sanitizeCellText_(email.split('@')[0], 80) : 'Customer');
    appendRow_(getCustomersSheet_(), [email || fbKey, '', name, '', '', 'active', new Date(), new Date()]);
    user = { email: email || fbKey, phone: '', name: name };
  }
  return createSession_({ email: user.email, phone: user.phone || '', name: user.name || '' }, 'customer');
}



// Run from the project editor: aggregate setup evidence only, with no tokens or customer data in logs.
function trackingSetupAudit() {
  var meta = getFacebookCapiConfig_();
  var tt = getTikTokCapiConfig_();
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
  var result = { metaConfigured: !!(meta.accessToken && meta.pixelId), tiktokConfigured: !!(tt.accessToken && tt.pixelCode), orders: 0, confirmed: 0, metaSent: 0, tiktokSent: 0, metaFailures: 0, tiktokFailures: 0, sharedEventIds: 0 };
  if (sheet && sheet.getLastRow() >= 2) {
    var rows = readOnlineOrderRows_(sheet);
    for (var i = 1; i < rows.length; i++) {
      var row = rows[i];
      if (!row[1] && !row[2]) continue;
      result.orders++;
      if (String(row[9] || '').toLowerCase() === 'confirmed') result.confirmed++;
      var note = String(row[16] || '');
      if (note.indexOf('META_PURCHASE_SENT') !== -1) result.metaSent++;
      if (note.indexOf('TIKTOK_PURCHASE_SENT') !== -1) result.tiktokSent++;
      if (/CAPI_(FAIL|ERR):/.test(note)) result.metaFailures++;
      if (/TIKTOK_(FAIL|ERR):/.test(note)) result.tiktokFailures++;
      if (String(rows[0][37] || '') === 'Tracking Event ID' && row[37]) result.sharedEventIds++;
    }
  }
  console.log('TRACKING_SETUP_AUDIT ' + JSON.stringify(result));
  return result;
}

// Exact courier events: store provider text separately from shop workflow statuses.
function courierTrackingCell_(value, max) {
  var text = String(value == null ? '' : value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max || 1000);
  return /^\s*[=+\-@]/.test(text) ? "'" + text : text;
}

function findCourierTrackingOrder_(sheet, identifiers) {
  var rows = readOnlineOrderRows_(sheet);
  var matches = [];
  for (var i = 1; i < rows.length; i++) {
    var row = rows[i], hit = false, conflict = false;
    [['invoice', 8], ['tracking_code', 10], ['consignment_id', 11]].forEach(function (pair) {
      var supplied = String(identifiers[pair[0]] || '').trim();
      var stored = String(row[pair[1]] || '').trim();
      if (supplied && stored) { if (supplied === stored) hit = true; else conflict = true; }
    });
    if (hit && !conflict) matches.push({ row: i + 1, values: row });
  }
  return matches.length === 1 ? matches[0] : null;
}

function getCourierTrackingSheet_(create) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('Courier Tracking');
  if (!sheet && create) {
    sheet = ss.insertSheet('Courier Tracking');
    sheet.appendRow(['Received At', 'Order ID', 'Consignment ID', 'Tracking Code', 'Event Type', 'Courier Status', 'Tracking Message', 'Provider Time', 'Event Key', 'Source']);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function readCourierTrackingEvents_(orderId) {
  var sheet = getCourierTrackingSheet_(false);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var last = sheet.getLastRow(), start = 2;
  var rows = sheet.getRange(start, 1, last - start + 1, 10).getValues();
  return rows.filter(function (r) { return String(r[1]) === String(orderId); }).map(function (r) {
    return { receivedAt: r[0] instanceof Date ? r[0].toISOString() : String(r[0] || ''),
      status: String(r[5] || ''), message: String(r[6] || ''), providerTime: String(r[7] || ''),
      type: String(r[4] || ''), source: String(r[9] || '') };
  }).slice(-100).reverse();
}

function appendCourierTrackingEvent_(order, payload, source) {
  var status = typeof payload.delivery_status === 'string' ? payload.delivery_status : (typeof payload.status === 'string' ? payload.status : '');
  var message = String(payload.tracking_message || '').trim();
  if (!status && !message) return false;
  var event = [String(order[8] || ''), String(payload.consignment_id || order[11] || ''), String(payload.tracking_code || order[10] || ''),
    String(payload.notification_type || (message ? 'tracking_update' : 'delivery_status')), status, message, String(payload.updated_at || '')];
  var key = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(event)));
  var lock = LockService.getScriptLock(); lock.waitLock(5000);
  try {
    var sheet = getCourierTrackingSheet_(true), last = sheet.getLastRow();
    if (last >= 2) {
      var start = 2, keys = sheet.getRange(start, 9, last - start + 1, 1).getValues();
      if (keys.some(function (row) { return String(row[0]) === key; })) return false;
    }
    sheet.appendRow([new Date().toISOString()].concat(event.map(function (value) { return courierTrackingCell_(value, 2000); }), [key, source]));
    return true;
  } finally { lock.releaseLock(); }
}

function adminCourierTracking_(e) {
  var verified = verifyAdminSession_(param_(e, 'Token'));
  if (!verified.ok) return verified;
  var id = String(param_(e, 'OrderId') || '').trim();
  if (!id) return { ok: false, error: 'MISSING_ORDER_ID' };
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Online Order');
  if (!sheet) return { ok: false, error: 'NO_SHEET' };
  var match = findCourierTrackingOrder_(sheet, { invoice: id });
  if (!match) return { ok: false, error: 'ORDER_NOT_UNIQUE', message: 'একটি নির্দিষ্ট অর্ডার শনাক্ত করা যায়নি।' };
  var row = match.values, raw = String(row[12] || ''), fetchedAt = '', warning = '';
  var refresh = String(param_(e, 'Refresh') || '') === '1';
  if (refresh && (row[10] || row[11] || row[8])) {
    try {
      var lookup = steadfastGetStatusForOrder_(row);
      var response = lookup.response;
      var status = lookup.status;
      if (!status) warning = lookup.error
        ? 'কুরিয়ারের সংযোগে নতুন স্ট্যাটাস আনা যায়নি। সংরক্ষিত তথ্য দেখানো হচ্ছে।'
        : 'কুরিয়ার থেকে নতুন স্ট্যাটাস পাওয়া যায়নি। সংরক্ষিত তথ্য দেখানো হচ্ছে।';
      else {
        raw = String(status); fetchedAt = new Date().toISOString();
        // Preserve the workflow column: fetching tracking never marks an order delivered.
        sheet.getRange(match.row, onlineOrderColumn_(sheet, 13)).setValue(courierTrackingCell_(raw, 100));
        appendCourierTrackingEvent_(row, { delivery_status: raw, notification_type: 'status_check',
          tracking_message: response && response.tracking_message || '', updated_at: response && response.updated_at || '' }, 'api');
      }
    } catch (err) { warning = 'কুরিয়ারের সংযোগে নতুন স্ট্যাটাস আনা যায়নি। সংরক্ষিত তথ্য দেখানো হচ্ছে।'; }
  }
  return { ok: true, version: 1, orderId: id, courierStatus: raw, tracking: String(row[10] || ''),
    consignmentId: String(row[11] || ''), fetchedAt: fetchedAt, warning: warning,
    events: readCourierTrackingEvents_(id), historyScope: 'এই সংযোগ চালুর পর পাওয়া সর্বশেষ ১০০টি ঘটনা; পুরোনো সম্পূর্ণ ইতিহাস নয়।' };
}

/**
 * Payment plan of a checkout order. plan: cod | delivery | percent | full.
 * planChecked comes from the Worker (owner settings already applied); when the order reached Apps
 * Script without the Worker, the browser's plan key is used with the percent clamped to 5–90.
 * Returns { plan, percent, advance, due, label } in whole taka; advance never exceeds the total.
 */
function orderAdvancePlan_(planChecked, planRaw, method, percentSetting, total, charge) {
  var known = { cod: 1, delivery: 1, percent: 1, full: 1 };
  var plan = String(planChecked || '').trim().toLowerCase();
  if (!known[plan]) plan = String(planRaw || '').trim().toLowerCase();
  if (!known[plan]) plan = /cash\s*on\s*delivery/i.test(String(method || 'Cash On Delivery')) ? 'cod' : 'full';
  var t = Math.max(0, Math.round(Number(total) || 0));
  var c = Math.max(0, Math.round(Number(charge) || 0));
  var pct = parseInt(percentSetting, 10);
  if (!(pct >= 5 && pct <= 90)) pct = 30;
  var advance = 0, label = 'ক্যাশ অন ডেলিভারি';
  if (plan === 'delivery') { advance = c; label = 'ডেলিভারি চার্জ অগ্রিম'; }
  else if (plan === 'percent') { advance = Math.ceil(t * pct / 100); label = pct + '% অগ্রিম'; }
  else if (plan === 'full') { advance = t; label = 'সম্পূর্ণ অগ্রিম'; }
  advance = Math.min(t, advance);
  return { plan: plan, percent: plan === 'percent' ? pct : 0, advance: advance, due: t - advance, label: label };
}

/** Advance (column 42, অগ্রিম) of an Online Order row; 0 when blank or unreadable. */
function readOrderAdvanceCell_(sheet, row) {
  try {
    var v = sheet.getRange(row, onlineOrderColumn_(sheet, ADM_COL_ADVANCE)).getValue();
    var n = parseFloat(String(v == null ? '' : v).replace(/[^\d.]/g, ''));
    return isFinite(n) && n > 0 ? n : 0;
  } catch (e) { return 0; }
}

/** Photos the inbox may send: only files this shop uploaded for the inbox (functions/api/inbox-photo.js). */
function inboxPhotoUrl_(value) {
  var v = String(value || '').trim();
  return /^https:\/\/images\.muslimabaya\.com\/inbox\/\d{6}\/[a-f0-9]{24}\.jpg$/.test(v) ? v : '';
}

/** Voice messages the inbox may send: MP3 files uploaded by the same endpoint. */
function inboxVoiceUrl_(value) {
  var v = String(value || '').trim();
  return /^https:\/\/images\.muslimabaya\.com\/inbox\/\d{6}\/[a-f0-9]{24}\.mp3$/.test(v) ? v : '';
}

/** Admin inbox → send a photo ("image") or a voice message ("audio") on Messenger or WhatsApp. */
function inboxMedia_(e, session, kind) {
  var isAudio = kind === 'audio', word = isAudio ? 'ভয়েস' : 'ছবি';
  var pageId = param_(e, 'PageId');
  var psid = param_(e, 'PSID');
  var replyTo = msgrMid_(param_(e, 'ReplyTo'));
  var url = isAudio ? inboxVoiceUrl_(param_(e, 'Url')) : inboxPhotoUrl_(param_(e, 'Url'));
  if (!pageId || !psid) return { ok: false, error: 'MISSING_FIELDS' };
  if (!url) return { ok: false, error: 'BAD_URL', message: word + ' মেসেজের লিংক ঠিক নয়। আবার চেষ্টা করুন।' };
  var by = session.name || session.email || 'Admin';
  if (pageId === WA_CHANNEL_ID_) {
    var waSent = isAudio ? sendWhatsAppAudio_(psid, url, replyTo) : sendWhatsAppImage_(psid, url, replyTo);
    if (!waSent || !waSent.ok) return { ok: false, error: 'SEND_FAILED', message: String((waSent && waSent.message) || 'WhatsApp-এ ' + word + ' পাঠানো যায়নি।').slice(0, 240) };
    var waLock = LockService.getScriptLock();
    waLock.waitLock(20000);
    try { msgrRecordMessage_(pageId, psid, 'out', '', waSent.messageId || '', by, '', [{ type: kind, url: url }], '', replyTo); }
    finally { waLock.releaseLock(); }
    return { ok: true, messageId: waSent.messageId || '' };
  }
  var token = msgrPageToken_(pageId);
  if (!token) return { ok: false, error: 'NO_PAGE_TOKEN', message: 'এই Page-এর token সেট করা নেই।' };
  var sent = inboxGraphSend_(token, { recipient: { id: psid }, messaging_type: 'RESPONSE', message: { metadata: 'ma_admin', attachment: { type: kind, payload: { url: url, is_reusable: true } } } }, replyTo);
  var res = sent.res, body = sent.body;
  if (res.getResponseCode() !== 200 || !body.message_id) {
    var fbErr = body.error || {};
    var msg = fbErr.message || ('HTTP ' + res.getResponseCode());
    if (fbErr.error_subcode === 2018278 || fbErr.code === 10) msg = 'শেষ মেসেজের ২৪ ঘণ্টা পার হয়ে গেছে — Meta নিয়মে এখন এখান থেকে পাঠানো যাবে না।';
    return { ok: false, error: 'SEND_FAILED', message: msg };
  }
  CacheService.getScriptCache().put('msgr_mid_' + body.message_id, '1', 21600);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { msgrRecordMessage_(pageId, psid, 'out', '', body.message_id, by, '', [{ type: kind, url: url }], '', sent.replyTo); }
  finally { lock.releaseLock(); }
  return { ok: true, messageId: body.message_id, quoted: !!sent.replyTo };
}

var INBOX_QUICK_KEY_ = 'INBOX_QUICK_REPLIES';

/** Quick replies shared by the whole team (Script Properties); [] until someone saves a list. */
function inboxQuickGet_() {
  var list = [];
  try { list = JSON.parse(PropertiesService.getScriptProperties().getProperty(INBOX_QUICK_KEY_) || '[]'); } catch (e) { list = []; }
  return { ok: true, replies: inboxQuickClean_(list) };
}

function inboxQuickClean_(list) {
  return (Array.isArray(list) ? list : []).map(function (t) { return String(t == null ? '' : t).trim().slice(0, 1000); })
    .filter(function (t) { return !!t; }).slice(0, 30);
}

function inboxQuickSave_(e) {
  var list;
  try { list = JSON.parse(String(param_(e, 'Replies') || '[]')); } catch (err) { return { ok: false, error: 'BAD_JSON' }; }
  if (!Array.isArray(list)) return { ok: false, error: 'BAD_JSON' };
  var clean = inboxQuickClean_(list);
  PropertiesService.getScriptProperties().setProperty(INBOX_QUICK_KEY_, JSON.stringify(clean));
  return { ok: true, replies: clean };
}

/**
 * The shop's own numbers (owner/staff test orders). Script Property OWN_PHONES (comma separated)
 * replaces the default list. Orders from these numbers are never sent to Meta/TikTok/GA4.
 */
function isOwnTestPhone_(phone) {
  var digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 10) return false;
  var last10 = digits.slice(-10);
  var list = '01971642683,01551642683';
  try {
    var configured = String(PropertiesService.getScriptProperties().getProperty('OWN_PHONES') || '');
    if (configured) list += ',' + configured;
  } catch (e) {}
  return list.split(/[,\s]+/).some(function (p) { var d = String(p).replace(/\D/g, ''); return d.length >= 10 && d.slice(-10) === last10; });
}
