# ShopBillPro — Layout Overlap + POS Medicine Fix (2026-12-31)

## What was wrong
- Premium pharmacy sidebar was **236px** wide, but every page reserves
  **220px** for content (`fix.css` + per-page CSS). Result: 16px of every
  page (cards, "Quick Actions" heading) hid under the sidebar.
- POS empty state said "Add products in Settings" even for pharmacy, and
  showed "empty" while medicines were still loading.

## What this patch does
- Sidebar width contract: **220px everywhere**, content starts exactly
  after the sidebar at laptop width; drawer overlay only on mobile/tablet.
- Pharmacy pages professional polish inside core design (cards, forms,
  tables, styled file/photo inputs, empty states).
- POS: medicines from Drug Database appear **automatically** in the POS
  grid/search/barcode scan (existing pharmacy-wire merge), with a
  "Loading medicines…" state while fetching, a pharmacy empty state
  (Add Medicine / AI Stock Update buttons), out-of-stock cards disabled,
  and Schedule shown on H/H1/X cards. Retail POS unchanged.

## POS answer (how medicines show)
Yes — automatic. Every medicine in Drug Database becomes a POS card:
name + strength, price (MRP/PTC, GST backed out so total never exceeds
MRP), stock = sellable batch quantity (expired excluded). Search matches
brand/generic/manufacturer/barcode; barcode scan/type finds it. A medicine
with no batch/quantity shows "Out of stock" and cannot be billed until
stock is added (purchase entry or AI Stock Update).

## Deploy (Vinay, PowerShell)
1. Download `shopbillpro-layout-pos-fix-v1-patch.zip` (6 files).
2. PowerShell:
   `cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-layout-pos-fix-v1-patch.zip" -DestinationPath . -Force; node tests/layout-pos-fix.test.js; node tests/pharmacy-wire.test.js; git status --short`
   Expect: layout-pos-fix assertions passed, 6 files in status.
3. No migration, no edge function.
4. Commit/push the 6 files (explicit list from Hana).

## Live retest
1. Dashboard/Billing/Stock/Drug Database/Expiry/Support on laptop:
   nothing cut under sidebar, "Quick Actions" fully visible.
2. Drug Database → add 1 medicine with batch + expiry + quantity 10.
3. Billing POS: medicine card visible automatically; search its name;
   type/scan its barcode; add to cart; bill with UPI.
4. Stock count drops by billed qty; dashboard Sales Today matches.
5. Phone: pharmacy pages scroll up/down, no side scatter.
