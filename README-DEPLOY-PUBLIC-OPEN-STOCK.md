# Public Open Status + Stock Publish Fix

Live bug 2026-12-31: Sharma Medical Store website showed "Open Now"
at 6:26 AM IST (hours 8 AM–10 PM) and the medicine stock list was
empty on the public page despite 6 medicines in billing stock.

## Root causes
1. Template site hardcoded "Open Now" in the header.
2. Builder stock came only from a previously published snapshot;
   Push Live never published current billing stock, so a store that
   never tapped Publish Stock shipped an empty stock list.

## Fix
- Open/Closed computed in shop timezone Asia/Kolkata always
  (visitor timezone ignored), from free-text or structured hours,
  overnight + day-range + Sunday-closed handling.
  Labels: "Open Now · Closes 10:00 PM" / "Closed · Opens 8:00 AM".
  Template site and pharmacy public page recompute every minute.
- Website Builder loads a fresh snapshot from live medicines/batches;
  Generate refreshes it; Push Live publishes the current sellable
  stock snapshot (expired/out-of-stock excluded, no batch or
  purchase price) and regenerates the site with stock baked in.
- "Stock updated <date> IST" timestamp; stock search included.
- Auto-publish toggle ON: snapshot refreshes after bill/purchase.
- Compliance checklist public-page item ticks when a stock snapshot
  is published; Publish Stock button shows published state/count.

No migration. Tests: public-open-stock 38 pass, full suite 44/44.

## Deploy (PowerShell)
```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-public-open-stock-fix-v1-patch.zip" -DestinationPath . -Force; node tests/public-open-stock.test.js; git status --short
```
Expected: 38 pass, 10 files.

```powershell
cd C:\eth_bot\shopbillpro; git add lib/pharmacy-core.js lib/pharmacy-builder.js lib/website-builder.js lib/pharmacy-data.js pharmacy-public.html pharmacy.html website-builder.html tests/public-open-stock.test.js tests/pharmacy.test.js README-DEPLOY-PUBLIC-OPEN-STOCK.md; git commit -m "Public site IST open status and Push Live publishes stock"; git push
```

## Retest
1. Website Builder → Push Live (toast should say live with N medicines).
2. Open public page: stock section lists sellable medicines
   (expired ORS excluded), search works, "Stock updated … IST".
3. Header shows Closed · Opens 8:00 AM before 8 AM IST,
   Open Now · Closes 10:00 PM during hours.
4. Pharmacy Profile compliance checklist: public page item ticked.
