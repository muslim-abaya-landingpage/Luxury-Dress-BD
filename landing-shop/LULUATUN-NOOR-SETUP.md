# Luluatun Noor — Ramisa Set Preview Setup

This profile is isolated from the default Muslim Abaya landing page.

## Preview
The five product image files are committed. Open the Pages preview URL with:
`?site=luluatun-noor`

The existing landing runtime reads `WEBZO_SITE.slug`, sends `Site=luluatun-noor` to `/api/order`, and the Cloudflare Worker validates the cart against the matching `siteMetadata` catalog before forwarding to the existing Apps Script order endpoint.

## Required product assets
The uploaded assets are stored in `landing-shop/images/` and referenced by the landing profile:

- `luluatunnoor.webp` — main/front photo
- `luluatunnoor-side.webp` — side view
- `luluatunnoor-front-detail.webp` — front/detail view
- `luluatunnoor-back.webp` — back view
- `luluatunnoor-niqab.webp` — hijab/niqab view

All five files were verified in the branch, and the profile image paths now point to these exact filenames.

## Current configured order values
- Ramisa full set: regular BDT 2,900; fixed discount BDT 400; checkout price BDT 2,500.
- Hijab + niqab: BDT 1,650.
- Sizes: 48, 50, 52, 54, 56, 58 inches.
- Delivery inside Dhaka: BDT 80.
- Delivery outside Dhaka: BDT 120.
- Payment: Cash on Delivery.
- WhatsApp support: 01551642683.
- Meta browser Pixel: 1141629002088045.

The seven review screenshots from the old merchant page have not been copied. Reviews are hidden until Luluatun Noor's own review assets and permission to publish them are supplied.

## Admin order integration
Orders use the existing `apps-script` mode and `/api/order` Worker route. The canonical order master remains Google Sheets `Online Order`, which feeds the existing Muslim Abaya Admin Dashboard. No D1 order master, new order database, or production data migration is introduced.

## Tracking safety
The new profile uses its supplied Meta Pixel ID in browser tracking. Server-side CAPI Lead delivery is intentionally skipped for this profile until a Luluatun Noor-authorized CAPI token is configured; this prevents sending the new brand's Lead events to another business's Pixel. Purchase remains tied to the existing confirmed-order backend lifecycle, not to a form submit.
