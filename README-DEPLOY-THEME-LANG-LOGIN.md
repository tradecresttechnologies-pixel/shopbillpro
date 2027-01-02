# ShopBillPro — Theme / Language / Cashier-login fix (from live 06c5a02)

Fixes from Vinay's screen 2027-01-02: cashier shown in Team could not
log in ("Staff account is not linked to a shop"); some pages did not
support dark/light or English/Hindi.

Root cause (login): Team reads shop_users by shop_id as the OWNER;
login read by user_id + is_active=true as STAFF, then the shops row
as staff. RLS SELECT for a staff member's own link/shop row was never
guaranteed, is_active can be NULL on legacy rows, email case / stale
user_id could mismatch. Fix: migration 133 RPC
sbp_resolve_staff_login (auth-bound, self-healing) + own-row SELECT
policies + lib/staff-login-resolve.js fallbacks.

Theme/lang: pre-paint theme+lang on all 58 app pages, shared
dark/light + EN/हिंदी toggles (lib/theme-lang.js), bilingual lang.js
(~320-phrase dictionary + .lang-en/.lang-hi spans, default English,
persisted sbp_theme/sbp_lang), premium.css both-theme tokens.
Public website EN/Hindi untouched. Admin pages keep their own shell.

Tests: full suite 68/68 files pass. Key: theme-lang-login 252,
role-matrix 352, staff-login-fix 100, inline-parse 189 html /
619 JS blocks / 0 failures, overall-advanced 58, overall-premium 146.

## Step 1 — PowerShell (tests + status)
```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-theme-lang-login-fix-patch.zip" -DestinationPath . -Force; node tests/theme-lang-login.test.js; node tests/staff-login-fix.test.js; node tests/role-matrix.test.js; node tests/inline-parse-all.test.js; git status --short
```
Expected: shopbillpro remote; 252 / 100 / 352 assertions pass;
inline-parse 0 failures. STOP if remote differs or any test fails.

## Step 2 — Migration 133 (Supabase SQL Editor)
PowerShell copy line:
```powershell
cd C:\eth_bot\shopbillpro; Get-Content db\migrations\133_staff_login_resolve.sql -Raw | Set-Clipboard; Write-Host "Copied"
```
Then Supabase > SQL Editor > Ctrl+V > Run.
Expected NOTICEs: `133: shop_users own-row SELECT policy applied`
and `133: shops staff SELECT policy applied`. Any error = stop,
report it. Rollback file sits beside it.

## Step 3 — PowerShell (commit + push)
```powershell
cd C:\eth_bot\shopbillpro; git add -A -- . ':!*.env*' ':!node_modules'; git status --short
```
Check: only app files, NO .env/secret files. Then:
```powershell
cd C:\eth_bot\shopbillpro; git commit -m "Fix staff login resolve RPC 133 theme language all pages"; git push
```

## Step 4 — Screen retest (Vinay, dummy data, no password screenshots)
1. Cashier login (sonu cashier account): must land in
   Sharma Medical Store, cashier sidebar only (no Website/Reports/
   Plans/Team). Screenshot sidebar.
2. Owner login unchanged: full sidebar, dashboard premium cards.
3. Theme toggle ☀️/🌙 on: Dashboard, Team, Reminders, Billing,
   Settings — dark and light both clean, refresh keeps choice.
4. Language toggle हिंदी/EN on same 5 pages — sidebar, headings,
   buttons switch; shop/medicine names unchanged; refresh keeps it.
5. Phone width: toggles visible, no overlap, billing still fast.
