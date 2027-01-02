# Staff login auto-creates-shop fix (P0 gate blocker)

## Bug
Fresh cashier login ID invited into Sharma Medical Store landed in a
brand-new auto-created General Retail shop with full owner sidebar.
Login ran `sbp_ensure_shop` (using invite metadata name) before staff
resolution, so the staff branch never ran.

## Fix
- `index.html`: staff resolution FIRST for invite-created accounts
  (`is_staff` metadata) and any active `shop_users` link when the
  account owns no shop; lands in the inviting shop with
  `sbp_role` + `sbp_is_staff='1'`. This also wins over the already
  auto-created dummy shop, so the same cashier login ID retests clean.
  `sbp_ensure_shop` resume only on owner-signup intent
  (`sbp_pending_shop` or signup `meta.shop`); unlinked staff gets
  "Staff account is not linked to a shop. Please contact the shop
  owner." and is signed out — never a new shop, never shopless entry.
  Session resume re-resolves staff the same way.
- `dashboard.html` / `settings.html`: owner sync + ensure-shop paths
  skipped for staff sessions (they would overwrite the inviting shop).
  Cashier/viewer quick actions no longer offer Reports/GST/Purchase/
  Publish.
- `website-builder.html`, `marketing.html`, `pages/marketing.html`,
  `reports.html`, `pages/reports.html`: staff-role URL guards
  (cashier cannot open Website/Marketing/Reports by direct URL;
  pharmacist keeps Reports). Server RLS remains real enforcement.
- Migration 126: server guard. The live `sbp_ensure_shop` definition
  is NOT in this repo, so the migration defensively renames the live
  function to `sbp_ensure_shop_impl_126` and wraps it: invite-created
  staff get `{ok:false, code:'staff_account'}`, owners delegate to
  the original unchanged. Idempotent; if the expected
  `(text,text,text,text)` signature is not found it prints a NOTICE
  and changes nothing — send that NOTICE back if it appears.
  Rollback file restores the original name/grants.

## Deploy
Step 1 — PowerShell (repo check + tests, expect 94 pass, 12 files):
```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-staff-login-fix-v1-patch.zip" -DestinationPath . -Force; node tests/staff-login-fix.test.js; git status --short
```
Remote must be the shopbillpro repo. Stop if it is not.

Step 2 — PowerShell copy, then Supabase SQL Editor paste + Run:
```powershell
cd C:\eth_bot\shopbillpro; Get-Content db\migrations\126_ensure_shop_staff_guard.sql -Raw | Set-Clipboard; Write-Host "Copied"
```
Watch the output: a NOTICE saying the signature was NOT FOUND means
the server guard did not wrap (client fix still protects login) —
report it before continuing. Error = stop, screenshot (no passwords).

Step 3 — PowerShell commit + push:
```powershell
cd C:\eth_bot\shopbillpro; git add index.html dashboard.html settings.html website-builder.html marketing.html pages/marketing.html reports.html pages/reports.html db/migrations/126_ensure_shop_staff_guard.sql db/migrations/126_ensure_shop_staff_guard_rollback.sql tests/staff-login-fix.test.js README-DEPLOY-STAFF-LOGIN-FIX.md; git commit -m "Staff login resolves inviting shop first ensure-shop staff guard migration 126"; git push
```

## Retest (acceptance)
1. Logout, login with the SAME cashier login ID + password set at
   invite. Must land in **Sharma Medical Store** (Pharmacy), cashier
   sidebar only — no Website/Marketing/Reports/Team/Settings.
2. Type `website-builder.html` / `reports.html` in the URL bar as
   cashier: must bounce back to dashboard.
3. Owner login still lands in the owner shop with full sidebar.
Anything else = FAIL, screenshot it (password must not be visible).

## Cleanup note (manual, admin only — nothing auto-deleted)
The auto-created dummy General Retail shop from the failed test
still exists in the database, owned by the cashier account. It is
harmless after this fix (staff login ignores it), but Vinay/admin
should delete that dummy shop row later from the admin panel /
Supabase after confirming it holds no real data. Do not delete the
Sharma Medical Store or the cashier auth user.
