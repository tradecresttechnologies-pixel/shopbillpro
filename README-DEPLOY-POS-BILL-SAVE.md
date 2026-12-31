# POS bill server-save fix (2026-12-31)

Live bug: POS cart Rs 841.94 -> Bill Now -> "bill saved locally —
pharmacy register and batch stock were not updated", stock unchanged,
cart cleared, PAID toast still shown.

## Root causes
1. Bill payload sends cash_tendered / change_returned, but no migration
   ever created those columns. On a DB without them PostgREST rejects
   the WHOLE bill insert.
2. confirmPOSCheckout swallowed that error into a local-only bill.
3. bill_items insert error was ignored.
4. No visible retry for local/pending bills.

## Fix
- lib/sbp-cache.js insertBill/updateBill: parse the unknown column from
  the error, strip only that optional column, retry (core columns never
  stripped). friendlyBillError(): plain-English reason + "Cart is safe".
  pendingBills() helper.
- billing.html: online insert/items failure stops checkout, cart and
  modal stay, real reason shown; items failure rolls back the bill.
  Local fallback only when truly offline, marked pending_sync with the
  pharmacy sale payload stored. Register failure after server bill =
  pending_pharmacy_sync, no PAID toast. POS shows a pending-sync banner
  with Retry Sync + Discard local copy. Retry is idempotent: reuses an
  existing server bill with the same invoice number and checks the
  pharmacy register before deducting stock again (no double deduction).
- db/migrations/120_bills_cash_tendered.sql: adds cash_tendered +
  change_returned so the values persist. Optional but recommended;
  app works without it (strip-and-retry).

## Deploy
1. Deploy the POS subcategory patch FIRST if not already pushed
   (this billing.html is built on top of it).
2. PowerShell: expand zip, node tests/pos-bill-save.test.js (35 pass),
   git add billing.html lib/sbp-cache.js db/migrations/120_bills_cash_tendered.sql tests/pos-bill-save.test.js README-DEPLOY-POS-BILL-SAVE.md
   commit + push.
3. Supabase SQL Editor: run db/migrations/120_bills_cash_tendered.sql
   (2 lines, safe to re-run).

## The Rs 841.94 local bill
- Bills page: if the bill shows there but stock/register did not change,
  it is the local copy in this browser only (server bills survive a
  hard refresh / another device; local copies do not).
- After deploying this fix, open Billing POS: yellow pending-sync
  banner shows the bill. Tap Retry Sync -> bill + register + batch
  stock save on server once. OR tap Discard local copy and make the
  bill again. Do NOT do both. Stock was never deducted, so either way
  there is no duplicate deduction.
