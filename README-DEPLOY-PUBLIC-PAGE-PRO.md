# Pharmacy Public Page — Professional Upgrade (2026-12-31)

Patch: `shopbillpro-public-page-pro-v1-patch.zip` (7 files, no migration)
Baseline: live `c044aac`. Tests: public-page-pro 72 pass, full suite 51/51.
Render-checked 1280px + 390px with Sharma dummy data (QR image itself
loads from api.qrserver.com as before, so it is blank in the offline
render sandbox only).

## What changed
- Header status cards: Public Page Live/Not published, Published Stock
  count + last updated IST + next weekly due date, Compliance % with
  progress bar and pending checks, Public Link card.
- Clean shareable URL: when a Website Builder slug exists
  (`sbp_shop_websites.slug`, e.g. `vinay-singh-s-shop`) the display,
  Copy, WhatsApp share, Open and QR all use
  `pharmacy-public.html?slug=vinay-singh-s-shop`. The old uuid link
  (`?shop=…`) keeps working — old QR posters never break. A derived
  slug is never displayed, because it would not resolve.
- Premium A4 counter QR poster EN+HI: shop name, address, scan text,
  QR, clean URL, licence numbers + holder, registered pharmacist,
  phone/WhatsApp, opening hours, prescription note. Print Poster
  prints only the poster, exact A4 (`@page A4`, 190mm × 262mm).
- Published Stock Preview: exactly the customer snapshot, search by
  medicine/generic/manufacturer, count line, expired/out-of-stock
  excluded note. Republish shows Publishing… state + toast and
  refreshes in place.
- Auto-Publish Weekly Stock toggle switch on this screen (saves only
  `settings.auto_publish_weekly`, merge + verify-after-write, reverts
  with error toast on failure) with weekly reminder status text.
- DPCO section: "N of M medicines" count, table when present, empty
  state with Open Drug Database button.
- Publish Log timeline (newest first, Latest badge, IST) and empty
  states with action buttons everywhere.
- Responsive 360/768/1280 inside core sidebar parity; existing
  skeleton + stale-data loading untouched; proper English UI.

## Deploy (Vinay, PowerShell)
```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-public-page-pro-v1-patch.zip" -DestinationPath . -Force; node tests/public-page-pro.test.js; git status --short
```
Expected: 72 pass, 7 files.
```powershell
cd C:\eth_bot\shopbillpro; git add pharmacy.html lib/public-page-pro.js lib/pharmacy-data.js lib/pharmacy.css tests/public-page-pro.test.js tests/fast-loading.test.js README-DEPLOY-PUBLIC-PAGE-PRO.md; git commit -m "Pharmacy Public Page professional status cards clean slug URL A4 poster preview toggle"; git push
```
No Supabase SQL, no edge function redeploy.

## Retest
Pharmacy Public Page refresh (Ctrl+Shift+R): 4 status cards, clean
`?slug=` link (no uuid), Copy Link toast, WhatsApp Share opens,
preview search filters, auto-publish toggle on/off toast, Print
Poster shows only A4 poster in print preview, phone par sab stacked
bina side cut ke. Screenshot bhej do.
