# ShopBillPro — Data Load Fix (cumulative from stability deploy)

Root cause: migration 133's shops SELECT policy subqueried
shop_users while the existing shop_users policy subqueries shops —
PostgreSQL RLS infinite recursion (42P17). Every fresh query failed
on every page ("Could not update — showing saved data"), cache kept
rendering, and the dashboard shop context collapsed to
"My Business / Shop" with ₹0 KPIs. Migration 134 makes the two
policies recursion-free via SECURITY DEFINER helpers. Client side:
one deterministic shop-context resolver (saved shop wins, else
oldest owned; staff via RPC), strict query errors with a
screenshot-safe support code on every pill/error box, timeouts,
and shop context is never purged before a successful resolve.

20 files. Tests: 70/70 files pass. Key: data-load-fix 50,
theme-lang-stability 206, staff-login-fix 100, role-matrix 352,
inline-parse 189 HTML / 0 failures.

## Step 1 — PowerShell (tests + status)
```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-data-load-fix-patch.zip" -DestinationPath . -Force; node tests/data-load-fix.test.js; node tests/theme-lang-stability.test.js; node tests/staff-login-fix.test.js; node tests/role-matrix.test.js; node tests/inline-parse-all.test.js; git status --short
```
Expected: shopbillpro remote; 50 / 206 / 100 / 352 assertions pass;
inline-parse 0 failures. STOP and report if remote is wrong or any
test fails.

## Step 2 — Migration 134 (Supabase SQL Editor) — DO THIS FIRST
This is the actual data fix; without it fresh queries keep failing.
PowerShell copy line:
```powershell
cd C:\eth_bot\shopbillpro; Get-Content db\migrations\134_rls_recursion_fix.sql -Raw | Set-Clipboard; Write-Host "Copied"
```
Then Supabase > SQL Editor > Ctrl+V > Run.
Expected NOTICEs:
`134: shop_users own-row SELECT policy recursion-free` and
`134: shops staff SELECT policy recursion-free`.
Report any error exactly as shown. Rollback file sits beside it
(only if 134 itself misbehaves — it reintroduces the outage).

## Step 3 — PowerShell (commit + push)
```powershell
cd C:\eth_bot\shopbillpro; git add -A -- . ':!*.env*' ':!node_modules'; git status --short
```
Check: only app files, NO .env/secret files. Then:
```powershell
cd C:\eth_bot\shopbillpro; git commit -m "Data load fix RLS recursion migration 134 shop context support codes"; git push
```

## Step 4 — Screen retest (Vinay)
1. Owner login → dashboard shows **Sharma Medical Store** (not
   "My Business"), pharmacy sidebar, real KPI numbers, Recent Bills
   list (not skeleton), no "Could not update" pill.
2. Team list shows sonu CASHIER; Stock shows medicines; Reports
   shows bills; Billing POS shows medicines.
3. Cashier login (sonu) → Sharma Medical Store, cashier sidebar,
   dashboard data visible.
4. Hindi toggle + dark/light still work; no auto-refresh for 60s.
5. If anything still fails: screenshot the pill/error box — it now
   carries a support code like `SBP-DL-bills-42P17` (query + error
   code, no secrets). Send that screenshot; do not send passwords.
