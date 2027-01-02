# ShopBillPro — Cashier Blank-Screen Fix (cumulative from data-load deploy, migration 134 live)

Cashier login said "Welcome back" then a completely blank page; owner
dashboard worked. **No migration. No Supabase step.**

Root-cause class fixed: app pages carried a bare
`.lang-hi{display:none!important}` CSS rule. If the `lang-hi` class
ever lands on `<html>`/`<body>` (legacy code / stale cached script /
Hindi session carried across account switch), that rule hides the
WHOLE page — blank lavender screen, no sidebar, no error. The blank
watchdog also only checked text, not visibility, so a hidden-but-full
page counted as "ok" and never surfaced recovery.

Fix: lang span CSS scoped to `body` descendants + html/body.lang-hi
forced visible on every app page; visibility-aware blank watchdog
(self-heal, then recovery overlay with Retry / Back to login /
support code `SBP-DL-blank-<page>-<role>`); early inline watchdog on
every role landing page (dashboard, housekeeping, kitchen, front-desk,
billing, pages/dashboard) that fires even if later scripts hang;
dashboard init failure surfaces instead of dying silently; login
refuses to redirect without session keys. Cashier/manager/pharmacist/
viewer/receptionist/kitchen/housekeeper landing + sidebar verified in
tests. Owner unchanged. Hindi/theme intact. No auto-reload loop
(Retry is manual tap only).

Files: 64 (incl. this README). Tests: 71/71 files pass.
Key counts: cashier-blank-fix 248, role-matrix 356, staff-login-fix
101, data-load-fix 50, theme-lang-stability 206, theme-lang-login 252,
inline-parse 189 HTML / 625 JS blocks / 0 failures.

## Step 1 — PowerShell (tests + status)
```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-cashier-blank-fix-patch.zip" -DestinationPath . -Force; node tests/cashier-blank-fix.test.js; node tests/role-matrix.test.js; node tests/staff-login-fix.test.js; node tests/data-load-fix.test.js; node tests/inline-parse-all.test.js; git status --short
```
Expected: shopbillpro remote; 248 / 356 / 101 / 50 pass; inline-parse
0 failures. STOP and report if remote is not shopbillpro or any test fails.

## Step 2 — PowerShell (commit + push; NO Supabase/migration step)
Check status list first: only app files, NO .env/secret files. Then:
```powershell
cd C:\eth_bot\shopbillpro; git add tests/cashier-blank-fix.test.js appointments.html audit-log.html authorized-users.html bill-templates.html billing.html bills.html bookings.html cash-register.html compliance.html customer-history.html customers.html dashboard.html enquiries.html folio.html front-desk.html housekeeping.html index.html kitchen.html lang.js lib/page-failsafe.js loyalty.html marketing.html menu.html pages/bill-templates.html pages/billing.html pages/bills.html pages/cash-register.html pages/customers.html pages/dashboard.html pages/marketing.html pages/pos-admin.html pages/recurring.html pages/reports.html pages/settings.html pages/stock.html pages/subscription.html pages/supplier.html pages/team.html pages/wa-center.html pharmacy.html pos-admin.html purchase.html recurring.html reminders.html reports-engine.html reports.html reservations.html restaurant-reports.html rooms.html running-order.html services.html settings.html stock.html subscription.html supplier.html support.html tables.html team.html tests/theme-lang-stability.test.js wa-center.html walk-in.html website-builder.html README-DEPLOY-CASHIER-BLANK-FIX.md; git commit -m "Cashier blank screen fix scoped lang CSS blank watchdog recovery"; git push
```

## Step 3 — Screen retest (Vinay)
1. Logout, login as cashier (sonu) — must land Sharma Medical Store,
   cashier-only sidebar (Billing POS/Bills/Customers/Stock, no
   Website/Reports/Plans/Settings), data visible. Screenshot.
2. On cashier dashboard tap हिंदी — content visible in Hindi, shop
   name unchanged, never blank. Tap EN back.
3. Tap dark mode — premium dark, refresh, mode persists.
4. Owner login unchanged (Sharma + full sidebar + data).
If anything is blank, wait 7 seconds: recovery card must appear with
Retry / Back to login and a support code — screenshot that code.
