# Pharmacy Bill Void Reversal — deploy

Problem fixed: voiding/deleting a pharmacy bill restored core product
stock only. Pharmacy lines have `product_id NULL`, so batch stock stayed
deducted and the sales register kept showing a live sale. Now, right
after the PIN-gated core RPC succeeds, bills.html calls migration 117
RPCs: batch `quantity_on_hand` is restored and register rows are marked
void (with reason/by/at); reopening a voided bill re-deducts and
un-voids. Both directions are idempotent. A failed reversal shows a
loud warning toast — never silent.

Line-level Void/Delete on a pharmacy item is now blocked with a message
(register rows are per FEFO batch with brand-only names; a single line
cannot be matched back safely). Partial return = Void Bill, then create
a new bill for the remaining items.

## Deploy order (important)
1. **Supabase first** (Dashboard → SQL Editor, NOT PowerShell): run
   `db/migrations/117_pharmacy_void_reverse.sql`. Idempotent, safe to
   re-run. Old bills.html never calls the new RPCs, so this step alone
   changes nothing visible.
2. **Then code** (PowerShell, shopbillpro folder): expand the patch zip,
   then:
   `cd C:\eth_bot\shopbillpro; git remote -v`
   Check the remote is the ShopBillPro repo before continuing.
   `node tests/pharmacy-void.test.js` (expect 35 assertions)
   `node tests/pharmacy-wire.test.js` (expect 43)
   Then commit + push as usual. (If code somehow deploys before the
   migration, void/delete/reopen still work; pharmacy shops just get
   the warning toast until 117 is run.)

## Dummy-shop retest (after deploy)
1. Pharmacy dummy shop: bill 2 medicines (note batch qty before/after).
2. Bills → Void Bill (PIN): toast must add "pharmacy batch stock
   restored (N) + register voided"; batch qty back to original;
   register row shows void.
3. Reopen the voided bill: toast adds "register + batch stock
   re-deducted"; batch qty deducted again; register live again.
4. Void again, then Delete the voided bill: no double restore
   (batch qty unchanged by the delete).
5. New pharmacy bill → Delete directly: batch restored, register void.
6. Open a pharmacy bill → Void on one medicine line: blocked message,
   nothing changes.
7. Retail dummy shop: void a bill — unchanged behaviour, no pharmacy
   text in toast.

## Known limits
- Register matching is by invoice number within the shop (register
  `bill_id` is not populated by recordSale today). Reused invoice
  numbers stay correct via the void-state filter.
- Reopen-reverse fails cleanly (nothing half-deducted) if restored
  stock was sold meanwhile; restock, then Void Bill → Reopen to retry.
- bills.html only calls the RPCs when the cached shop type is pharmacy
  (same `_shop.shop_type` the page already relies on).
