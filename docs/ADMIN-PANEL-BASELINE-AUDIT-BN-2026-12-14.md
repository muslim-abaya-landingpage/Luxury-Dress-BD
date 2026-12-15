# Admin Panel baseline audit — 2026-12-14

## Scope and safety

Read-only review of the `main` branch at commit `7e46650c6a73fe3cfb4e63aa52f266778a2a1eda`. No production records, catalog data, stock, customer data, Apps Script properties, or deployment settings were changed by this audit.

## Existing capabilities found

- Orders: main and archive views, order status filters, search, bulk actions, courier/source/assignment filters, quick preview, test-order badge, fraud review entry point.
- Customer intelligence: order history labels based on earlier orders for the same phone; returning/repeat indicators are warnings and do not automatically change order status. Customer profile and lookup surfaces exist.
- Product/inventory: Product Manager, product attributes/sizes, stock analytics, variant inventory and storefront stock-visibility tests exist.
- Operations/finance: Finance & Returns, Product Profit, Reports, Accounting and daily P&L-related code/tests exist.
- Courier: courier management, Steadfast tracking/sync and settlement-related modules/tests exist.
- Admin governance: Staff, Activity Log, Setup & Status, Meta Ads ROAS, WhatsApp Assistant and other integrations exist.

Conclusion: prioritize integration, correctness, coverage and operational reliability before adding duplicate pages/features.

## Data and service boundaries found in source

- Google Apps Script is a primary operational backend. The setup documentation identifies the `Online Order` sheet for orders and other tabs such as `Customers`, `Sessions`, `Logins`, and `Subscribe`.
- Apps Script operations code also reads catalog and stock-variant data and exposes operational health, backup and sync status.
- Cloudflare Worker code provides edge/admin/fraud and other API paths; repository includes D1 schema and worker modules.
- Product/catalog and static site assets are maintained in the repository; images are stored under `images/` and have an R2 backup workflow.
- The repository also contains Laravel/Supabase/Firebase-related code. Their live production responsibility and data ownership must be confirmed before any migration or integration; source presence alone does not prove a live production dependency.

## Backup and recovery findings

1. Apps Script includes a daily safety-backup trigger and a separate safety backup spreadsheet mechanism. Setup Status checks for `SAFETY_BACKUP_SPREADSHEET_ID` and `OPS_LAST_BACKUP_AT`.
2. The Operations health response explicitly warns that an installed trigger is not proof of a successful backup execution.
3. Apps Script CI pulls the live project before deploy, uploads a live-project backup artifact (90-day retention), compares remote/local file names and blocks unexpected remote files by default. It then pushes and updates the existing deployment.
4. The R2 workflow backs up images only. It skips the job if `CLOUDFLARE_API_TOKEN` is not configured. This is not a backup of order/customer/stock spreadsheet data.
5. This repository audit cannot read private Apps Script Script Properties, the live spreadsheet, Cloudflare account settings, or actual backup artifact contents. Therefore current daily spreadsheet-backup health, backup freshness, restore integrity and retention are **not verified**.

## CI and release safety

- Latest `main` push on 2026-12-14: E2E, Page Speed, IndexNow, Apps Script Deploy, brand-name guard, Pages build/deployment all report success.
- E2E job completed successfully, including backend security contract tests, order/catalog/stock/finance workflow checks and Playwright E2E.
- The E2E workflow's optional deployed-URL smoke step was skipped because no target URL was supplied; therefore this run is not proof of a full browser test against the live site.
- Main branch currently reports `protected: false`; required status checks are disabled and no repository rulesets were returned. This is a material release-safety gap.

## Priority risks and next actions

### P0 — verify recovery before changing production
- Confirm daily safety-backup trigger exists and last successful backup timestamp is recent.
- Confirm the backup spreadsheet contains all required tabs and rows; perform a restore rehearsal into a separate test spreadsheet, never over the live one.
- Confirm the live Apps Script deployment and source project match the repository.

### P1 — enforce safe change workflow
- Enable main branch protection/rules requiring PR review and the relevant CI checks. Do this only after confirming the intended GitHub account/team workflow and recovery access.
- Keep all feature work on short-lived branches and PRs; no direct production writes.

### P2 — map source-of-truth and data contracts
- Document every read/write route for orders, customers, catalog, variants/stock, finance, courier, ads and activity.
- Identify which fields are canonical and how Apps Script, Worker/D1 and other services synchronize.
- Capture read-only baseline counts/checksums where supported before any schema or data migration.

### P3 — build on existing capabilities
- Consolidate order/customer work queues and profiles.
- Reconcile variant stock and stock publication.
- Verify delivered-order profit, advertising attribution and courier settlement definitions.
- Integrate the existing features into a simple dashboard instead of duplicating them.

## Explicit non-actions

No sheet migration, bulk edits, status reclassification, product/stock updates, customer changes, credential rotation, production deploy, or branch-protection mutation was performed during this audit.
