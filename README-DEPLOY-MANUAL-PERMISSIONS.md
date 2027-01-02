# ShopBillPro — Manual Staff Permissions + Cashier Bill-Save Fix

Cumulative from live 0867315 (migrations to 134). **72 files** in zip
(incl. this README). Tests: **76/76 test files pass** (74 pre-existing
updated + 3 new; full suite run by builder).

What it does:
- Cashier preset can save bills server-side (core bill + items +
  pharmacy register/batch deduction + khata/customer) — migration 135
  fixes the RLS grant path recursion-free.
- Owner/manager creating or editing a staff ID manually ticks/unticks
  each access authority in Team (31 authorities, grouped, EN/हिंदी,
  premium toggles). Role preset pre-ticked; manager can grant only
  what manager holds, never owner-only Plans; existing staff (Sonu)
  get preset automatically, no re-invite.
- Enforced in sidebar + page guard + server RLS/RPC
  `sbp_has_permission`. Change applies next login/refresh.

## Step 1 — PowerShell (tests + status)
```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-manual-permissions-patch.zip" -DestinationPath . -Force; node tests/manual-permissions-db.test.js; node tests/manual-permissions-ui.test.js; node tests/manual-permissions-enforce.test.js; node tests/sector-role-matrix.test.js; node tests/role-matrix.test.js; node tests/inline-parse-all.test.js; git status --short
```
Expected: shopbillpro remote; 492 / 196 / 800 / 951 / 356 assertions
pass; inline-parse 0 failures. STOP and report any failure.

## Step 2 — Supabase SQL Editor (migration 135, run BEFORE push test)
PowerShell copy line:
```powershell
cd C:\eth_bot\shopbillpro; Get-Content db\migrations\135_manual_permissions.sql -Raw | Set-Clipboard; Write-Host "Copied"
```
Then Supabase > SQL Editor > Ctrl+V > Run.
Expected: many `135: ...` NOTICEs, no error. Report any
`135: SKIPPED ...` / RLS-disabled warning lines. Rollback beside it:
`135_manual_permissions_rollback.sql` (keeps saved custom access).

## Step 3 — PowerShell (commit + push)
```powershell
cd C:\eth_bot\shopbillpro; git add -A -- . ':!*.env*' ':!node_modules'; git status --short
```
Check: only app files, NO .env/secret. Then:
```powershell
cd C:\eth_bot\shopbillpro; git commit -m "Manual staff permissions cashier bill save migration 135"; git push
```

## Step 4 — Screen retest (dummy data)
1. Cashier login (Sonu) > Billing POS > same dummy medicines +
   prescription details > Confirm Cash — bill SAVES, stock deducts,
   no permission error. Screenshot.
2. Owner login > Team > Sonu > Edit access: tick Reports (sales),
   untick anything, Save — success only after verified save.
   Cashier logout/login: Reports visible in sidebar.
3. Manager login > Team > invite dummy staff, manually tick a few
   authorities, create; Plans authority stays locked for manager.
4. Owner dashboard unchanged; Hindi + dark still work.
