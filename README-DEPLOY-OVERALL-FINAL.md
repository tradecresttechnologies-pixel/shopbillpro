# ShopBillPro — Overall Final Patch (cumulative from live f312079)

One patch: staff-login all-roles v2 + migrations 126–132 + overall audit fixes
(pricing/money truth, billing/stock/khata, supplier/purchase/reports, sector
taxonomy/recurring/guards, robustness/advanced, premium dashboard/cards).
**120 files** in zip (incl. this README). Tests: **67/67 files pass**.
Key new files: `lib/plan-truth.js`, `lib/premium.css`, `lib/stock-movement.js`,
`lib/reports-core.js`, `lib/page-failsafe.js`, `lib/shop-switcher.js`,
`purchase.html`, `reminders.html`, `enquiries.html`, migrations 126–132.

Price truth locked: Free 100 bills/month, Pro ₹99/mo · ₹999/yr,
Business ₹499/mo · ₹4,999/yr founding (first 20, 12-month lock),
NO setup fee, NO add-on charges.

## Step 1 — PowerShell (tests + status)
```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-overall-final-patch.zip" -DestinationPath . -Force; node tests/role-matrix.test.js; node tests/overall-pricing.test.js; node tests/overall-billing.test.js; node tests/overall-reports.test.js; node tests/overall-sector.test.js; node tests/overall-advanced.test.js; node tests/overall-premium.test.js; node tests/inline-parse-all.test.js; git status --short
```
Expected: shopbillpro remote; 343 / 124 / 85 / 112 / 914 / 58 / 146 assertions
pass; inline-parse 0 failures. STOP and report if remote is not shopbillpro
or any test fails.

## Steps 2–8 — Supabase SQL Editor, migrations in order 126 → 132
For EACH migration: PowerShell copy line, then Supabase > SQL Editor >
Ctrl+V > Run. Report any NOTICE that says SKIPPED / NOT FOUND before
continuing — do not skip ahead silently.

```powershell
cd C:\eth_bot\shopbillpro; Get-Content db\migrations\126_ensure_shop_staff_guard.sql -Raw | Set-Clipboard; Write-Host "Copied"
```
Expected: `126: live sbp_ensure_shop renamed...` (or wrapper already applied).
`NOT FOUND` = report it; client guard still protects, server guard unwrapped.

```powershell
cd C:\eth_bot\shopbillpro; Get-Content db\migrations\127_role_matrix_manager.sql -Raw | Set-Clipboard; Write-Host "Copied"
```
Expected: `127: subscriptions owner-only write policies applied`.

```powershell
cd C:\eth_bot\shopbillpro; Get-Content db\migrations\128_free_bill_quota.sql -Raw | Set-Clipboard; Write-Host "Copied"
```
Expected: `128: sbp_bill_quota_check + bills quota trigger installed`.
`SKIPPED` = free limit NOT server-enforced; report the reason.

```powershell
cd C:\eth_bot\shopbillpro; Get-Content db\migrations\129_bill_cost_snapshot_stock_movements.sql -Raw | Set-Clipboard; Write-Host "Copied"
```
Expected: completes; `bill_items not found` NOTICE = report it.

```powershell
cd C:\eth_bot\shopbillpro; Get-Content db\migrations\130_suppliers_purchases.sql -Raw | Set-Clipboard; Write-Host "Copied"
```
Expected: completes; any `skipped` NOTICE = report it.

```powershell
cd C:\eth_bot\shopbillpro; Get-Content db\migrations\131_sector_taxonomy_recurring.sql -Raw | Set-Clipboard; Write-Host "Copied"
```
Expected: `131: taxonomy align done` + `recurring_plans + recurring_payments RLS applied`.

```powershell
cd C:\eth_bot\shopbillpro; Get-Content db\migrations\132_enquiries_dish_cost.sql -Raw | Set-Clipboard; Write-Host "Copied"
```
Expected: completes with no error.

Rollbacks: each migration has a `*_rollback.sql` beside it. Run only the
rollback of the migration that misbehaves, then report.

## Step 9 — PowerShell (remove dead push stub + commit + push)
```powershell
cd C:\eth_bot\shopbillpro; git rm -r --ignore-unmatch supabase/functions/admin-push-send; git add -A -- . ':!*.env*' ':!node_modules'; git status --short
```
Check the status list: only ShopBillPro app files, NO .env/secret files.
If anything secret-looking appears, STOP and report. Then:
```powershell
cd C:\eth_bot\shopbillpro; git commit -m "Overall final all sectors roles money truth premium migrations 126-132"; git push
```

## Step 10 — Screen retest (Vinay, dummy data only)
Owner = Sharma Medical Store owner login. Invite dummy staff (password set
by Vinay, never in chat), logout, login as each, screenshot sidebar:
- `sonu.cashier.test1` Cashier → lands Sharma, billing/bills/customers/stock
  only; website-builder/reports URL bounces to dashboard; NO new shop created.
- `manager.test1` Manager → almost all except Plans; can invite cashier.
- `pharmacist.test1` Pharmacist → purchase/AI stock/registers/reports;
  licence/website blocked.
- `viewer.test1` Viewer → read-only, New Bill blocked.
- `reception.test1` / `kitchen.test1` / `housekeeper.test1` → own work
  screen only (hotel/restaurant dummy shop for full check).
Money checks (dummy): ₹189 bill (2×₹100 @5%, 10% discount → total ₹189,
part-pay ₹100 → Partial ₹89); settle khata → Paid stays after reload;
edit a bill qty 2→3 → stock drops by exactly 1 more; void → stock back once.
Sector checks: dashboard premium cards light+dark, phone 360px no sideways
scroll; pricing page shows 499 / 4,999 founding, no setup fee; supplier add
→ reload → still there; purchase entry → stock increases; recurring fee add
→ reload → still there; reminders page lists dues with WhatsApp tap-to-send.
Report PASS/FAIL per line with screenshots (no password visible).
