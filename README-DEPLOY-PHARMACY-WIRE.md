# Pharmacy Wiring Patch v1 — Deploy

Vinay direction (2026-12-30): billing system and inventory/stock system
already exist — wire pharmacy into them properly. No new POS, no parallel
system.

## What changes
- **Billing:** pharmacy/medical-store shops use the existing core billing
  POS (`billing.html?mode=pos`). Medicines appear in POS search, tap grid,
  manual item suggestions and barcode scan-to-bill (camera + USB scanner).
  Cart edit, discount, payment modes (Cash/UPI/Card/Credit), customer/khata
  and print are the existing core behaviour. On save: FEFO batch deduction
  (expired excluded), oversell block, MRP/DPCO guard, Schedule H/H1/X
  prescription fields required before save, pharmacy registers written,
  core bill written ONCE with real payment/discount/customer.
- **Stock:** core Stock screen shows medicines with stock = sellable batch
  sum; search/scan by barcode; batch/expiry managed in Drug Database.
- **Dashboard/sidebar:** normal core dashboard (one Sales Today from bills)
  + pharmacy alerts strip; sidebar Billing/Stock go to core screens,
  pharmacy modules (Drug Database, Expiry, Prescriptions, Purchase,
  Profile, Public Page, AI Stock) stay as links.
- **Profile/supplier:** shop name/GSTIN/address/phone single source = core
  shop profile; licence/pharmacist stay pharmacy-only. Duplicate purchase
  invoice (same supplier + invoice) blocked; purchase adds to core supplier
  payable balance when that supplier exists in Suppliers.
- **Other categories:** zero behaviour change — all wiring guarded by
  pharmacy shop type.

## Deploy steps (Vinay, PC)
1. PowerShell — expand zip, run tests, check status:
   `Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-pharmacy-wire-v1-patch.zip" -DestinationPath C:\eth_bot\shopbillpro -Force; cd C:\eth_bot\shopbillpro; node tests/pharmacy-wire.test.js; node tests/pharmacy-ai-stock.test.js; node tests/pharmacy-complete.test.js; git status --short`
2. No migration in this patch.
3. PowerShell — commit + push (exact file list given in chat).
4. Hana live-checks app.shopbillpro.in.

## Live retest checklist (dummy medical shop)
- [ ] Sidebar: Billing POS opens core billing, Stock opens core stock
- [ ] POS: scan 5 medicines (camera or USB) — each adds to cart
- [ ] Search by generic/manufacturer name finds medicine
- [ ] Qty stepper, discount, UPI payment — bill total correct, not above MRP
- [ ] Schedule H1 medicine without prescription details — save blocked;
      with patient + doctor filled — saves
- [ ] After bill: batch stock deducted FEFO, Stock screen count matches,
      dashboard Sales Today includes the bill once (UPI, not Cash)
- [ ] Credit bill shows balance due in customers/khata
- [ ] Same purchase invoice entered twice — second time blocked
- [ ] Retail (non-pharmacy) shop: billing/stock/dashboard unchanged

## Honest pending
- Manual (non-POS) bill mode: medicines appear in suggestions, but batch
  deduction/register wiring is POS-path only in this patch.
- Medicine = core product row unification (one catalogue table) not done;
  stock screen mirrors sellable batch sum instead.
- Offline POS bill with medicines: core bill caches locally; pharmacy
  register/batch deduction needs online save — retest online first.
