# Staff login + all-roles fix v2 (supersedes v1 — do NOT deploy v1)

54 files. Includes everything in v1 (staff-first login, migration
126 ensure-shop staff guard) plus the 2027-01-02 audit of ALL staff
roles: manager, pharmacist, cashier, viewer, receptionist, kitchen,
housekeeper.

## What was broken per role (audit findings, all fixed here)
- Invite UI had no Receptionist/Kitchen options (pages/team.html also
  missing Pharmacist/Housekeeper) although the RPC allowed them.
- Sidebar role filtering ran for pharmacy shops only — restaurant /
  hotel / retail cashiers saw Website, Marketing, Reports, Settings.
- Kitchen/Receptionist login landed on the full dashboard; only
  Housekeeper had a work-area destination.
- Direct-URL guards existed only on Website/Marketing/Reports.
  Settings, Team, Subscription, POS Admin, Authorized Users, Audit
  Log, Supplier, Cash Register, WhatsApp and work-area pages
  (kitchen/front-desk/rooms/bookings/housekeeping) were open to any
  staff role by URL. lib/auth-guard.js was stale and included nowhere.
- Housekeeping board blocked owner/manager (only housekeeper role).
- Manager could not invite staff (RPC owner-only) although manager
  is almost-full-access; manager could write subscriptions (plan)
  in RLS 118 although plan/billing is owner-only.
- Dashboard quick actions filtered only cashier/viewer/pharmacist.

## Fix
- `lib/auth-guard.js`: shared role page matrix, included in head of
  sensitive + work-area pages. Owner/admin all; manager all except
  subscription; pharmacist reports/supplier/pharmacy, no
  licence/publish/website/settings/team; cashier billing/bills/
  customers/stock/pharmacy + restaurant/hotel front work, no
  reports/supplier/settings/team/website; viewer read-only
  (dashboard/bills/stock/reports, no billing); receptionist front
  desk/rooms/bookings/folio/billing, no pharmacy/reports/settings;
  kitchen kitchen board + menu only; housekeeper housekeeping only.
  Kitchen/housekeeper opening dashboard bounce to their board.
  UX layer only — RLS 118/127 is server enforcement.
- `lib/sidebar-engine.js`: role allowlists for every shop type;
  manager sees Team/Authorized Users/Audit Log, not Plans;
  housekeeping catalog entry added.
- `index.html`: destination per role (housekeeper→housekeeping,
  kitchen→kitchen, receptionist→front-desk in hospitality shops,
  others→dashboard) on login, signup and session resume.
- `team.html` + `pages/team.html`: all 7 role options.
- `dashboard.html`: quick actions filtered per role.
- Migration 126 (from v1): ensure-shop staff guard, unchanged.
- Migration 127: manager may invite/link/reset non-manager staff
  (never create/modify a manager); subscriptions writes owner-only
  (restrictive policies, existence-guarded). Rollback included.

## Deploy
Step 1 — PowerShell (repo check + tests, expect role-matrix 342
pass, staff-login-fix 94 pass, 54 files in git status):
```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-staff-login-fix-v2-patch.zip" -DestinationPath . -Force; node tests/role-matrix.test.js; node tests/staff-login-fix.test.js; git status --short
```
Remote must be the shopbillpro repo. Stop if it is not.

Step 2 — PowerShell copy, then Supabase SQL Editor paste + Run
(migration 126 first):
```powershell
cd C:\eth_bot\shopbillpro; Get-Content db\migrations\126_ensure_shop_staff_guard.sql -Raw | Set-Clipboard; Write-Host "Copied"
```
A NOTICE saying signature NOT FOUND = server guard did not wrap
(client fix still protects) — report it. Error = stop.

Step 3 — PowerShell copy, then Supabase SQL Editor paste + Run
(migration 127):
```powershell
cd C:\eth_bot\shopbillpro; Get-Content db\migrations\127_role_matrix_manager.sql -Raw | Set-Clipboard; Write-Host "Copied"
```

Step 4 — PowerShell commit + push (stage exactly the patch files):
```powershell
cd C:\eth_bot\shopbillpro; git add -A -- audit-log.html authorized-users.html billing.html bills.html bookings.html cash-register.html customers.html dashboard.html folio.html front-desk.html housekeeping.html index.html kitchen.html menu.html pharmacy.html pos-admin.html reservations.html restaurant-reports.html rooms.html settings.html stock.html subscription.html supplier.html tables.html team.html wa-center.html walk-in.html website-builder.html marketing.html reports.html lib/auth-guard.js lib/sidebar-engine.js pages/billing.html pages/bills.html pages/cash-register.html pages/customers.html pages/dashboard.html pages/marketing.html pages/pos-admin.html pages/reports.html pages/settings.html pages/stock.html pages/subscription.html pages/supplier.html pages/team.html pages/wa-center.html db/migrations/126_ensure_shop_staff_guard.sql db/migrations/126_ensure_shop_staff_guard_rollback.sql db/migrations/127_role_matrix_manager.sql db/migrations/127_role_matrix_manager_rollback.sql tests/staff-login-fix.test.js tests/role-matrix.test.js tests/pharmacy-auth-outlet.test.js README-DEPLOY-STAFF-LOGIN-FIX-V2.md; git commit -m "Staff login all roles matrix guard sidebar destinations migrations 126 127"; git push
```

## Retest checklist (dummy login IDs, owner invites each in Sharma
Medical Store unless noted; password set by owner, never in chat)
1. Cashier `sonu.cashier.test1` (existing): lands Sharma, cashier
   sidebar only; `website-builder.html`/`reports.html`/`settings.html`
   URL bounces to dashboard.
2. Manager `manager.test1`: full sidebar incl Team/Settings/Website,
   NO Plans; can invite a cashier; cannot invite a manager;
   `subscription.html` URL bounces.
3. Pharmacist `pharmacist.test1`: Drug Database/Purchase/AI Stock/
   Registers/Reports visible; no Pharmacy Profile/Public Page/
   Website/Settings; `pharmacy.html#profile` blocked message.
4. Viewer `viewer.test1`: Dashboard/Bills/Stock/Reports only;
   New Bill not offered; `billing.html` URL bounces.
5. Receptionist `reception.test1` (invite in a hotel/restaurant
   dummy shop): lands Front Desk (hotel) with rooms/bookings;
   no Reports/Settings/Pharmacy.
6. Kitchen `kitchen.test1` (restaurant dummy shop): lands Kitchen
   board; dashboard URL bounces back to kitchen.
7. Housekeeper `housekeeper.test1` (hotel dummy shop): lands
   Housekeeping board, room status only; owner login can also open
   the board to view.
8. Owner login unchanged: full sidebar incl Plans.
Anything else = FAIL, screenshot it (password must not be visible).

## Cleanup note (manual, admin only — nothing auto-deleted)
The auto-created dummy General Retail shop from the failed cashier
test still exists, owned by the cashier account. Harmless after
this fix; delete that dummy shop row later after confirming no
real data. Do not delete Sharma Medical Store or staff auth users.
