# Provider integration research

## Official/reference sources consulted

- Meta developer docs: https://developers.facebook.com/docs/
- WhatsApp Business Account Graph API reference: https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/
- Meta Graph API rate limits: https://developers.facebook.com/docs/graph-api/overview/rate-limiting/
- Pathao courier tracking help: https://help.pathao.com/track-orders-customers-to-customer-service/
- Pathao courier tracking announcement: https://pathao.com/blog/courier-tracking-is-here/
- Steadfast API references found in search were not an authoritative first-party developer portal; the repository already uses the portal.packzy.com/api/v1 mirror and existing Steadfast request code.

## Repository findings

- Existing Messenger webhook relay: functions/api/messenger-webhook.js.
- Existing Meta Messenger page-token setup and health checks: apps-script/SetupStatus.gs.
- Existing WhatsApp Cloud API outbound template sender and Script Properties: apps-script/OrderSync.gs, keys WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID.
- Existing Steadfast API adapter, create_order flow, tracking, and webhook handling: apps-script/Code.gs.
- Existing admin setup status page: admin-setup.html and admin-setup.js.
- Apps Script read-core is generated from apps-script/Code.gs and apps-script/AdminOrders.gs using scripts/build-gs-core.mjs.

## Implementation constraint

Provider credentials are not available in the current environment. Code can be prepared and deployed, but live provider tests require the user's Meta/WhatsApp, Steadfast, and Pathao credentials to be entered into protected Apps Script properties or Cloudflare secrets; secrets must never be committed to GitHub.
