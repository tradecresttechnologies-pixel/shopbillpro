# Pharmacy Auth / Outlet / Void Fix — Deploy

Multi-user roles (incl. new Pharmacist role), outlet isolation hardening,
and pharmacy bill void reversal (batch stock restore + H1/X register void-mark).

## Step 1 — Supabase SQL Editor (first)
Run `db/migrations/117_pharmacy_void_reverse.sql` (idempotent).
Old code never calls it, so it is harmless alone.

## Step 2 — PowerShell (PC)
```powershell
cd C:\eth_bot\shopbillpro; git remote -v
Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-pharmacy-auth-outlet-fix-v1-patch.zip" -DestinationPath . -Force
node tests/pharmacy-auth-outlet.test.js   # expect 170 passed
node tests/pharmacy-void.test.js          # expect 35 passed
git status --short                        # expect 13 files
```
Verify remote is ShopBillPro before commit/push.

## Step 3 — Commit + push (PowerShell)
Stage the 13 patch files explicitly, commit, push.

## Retest (dummy medical shop)
1. Add medicine batch qty 10, bill 2 (UPI), stock 8.
2. Bills -> Void Bill (PIN) -> stock back to 10, register row marked VOID
   with reason/who/when, dashboard/GST totals exclude bill.
3. Reopen bill -> stock 8 again, register un-voided.
4. Void a single pharmacy line -> blocked, message says Void Bill.
5. Team: create Pharmacist + Cashier staff. Cashier login: sidebar has no
   Purchase/AI/Profile/Public/Registers/Reports/Settings; direct
   pharmacy.html#purchase blocked. Pharmacist: purchase/AI/registers OK,
   Profile/Public blocked.
6. Multi-outlet: switch outlet -> other outlet medicines/licence only,
   first outlet data not visible.
7. Retail shop sidebar/billing unchanged.

## Honest limits
- Role gates are UI-level; pharmacy RLS is shop-level (any active staff
  member has API CRUD). Server role RLS is a later migration.
- auth-guard.js still not included by core pages; direct URL to
  settings/reports for cashier is sidebar-hidden only.
