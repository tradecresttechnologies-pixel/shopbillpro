# Deploy — Pharmacy Reports Hub v1 (2026-12-31)

Baseline: live 4eb36e9 (`code-support-mobile-fix`). **No migration. No Supabase SQL.**
Research/gap report (separate, not in this zip): `PHARMACY_REPORTS_RESEARCH_2026-12-31.md`.

## What this patch does

- New **Pharmacy tab in Reports** (`reports.html?tab=pharmacy`, pharmacy shops only)
  with 9 reports: Day Book, GST Summary (GSTR-ready, not a filed return),
  Purchase Register, Stock Report, Expiry & Returns, Low Stock / Reorder,
  Profit by Medicine, Registers (date-filtered + Inspection Book), Outstanding.
  Each report: date-range filters (period chips incl. new **Last 30 Days**),
  Export CSV, Print, SWR skeleton + Updating pill, mobile horizontal scroll.
- Sidebar **Pharmacy Reports** entry in the Pharmacy group.
- Role gate: owner / manager / pharmacist only. Cashier and viewer are blocked
  from pharmacy profit, purchase and GST figures (UI gate; RLS unchanged).
- **Pharmacist name fix:** billing POS now loads the primary pharmacist
  correctly (`full_name` column; the old `name` select errored) and every new
  register row snapshots the dispensing pharmacist name. Old blank rows show
  the primary pharmacist name in registers/reports; DB history is not rewritten.

## Files in this patch (9 code/test files + this README)

- `reports.html` — Pharmacy tab + hub UI + Last 30 Days chip
- `lib/pharmacy-reports.js` — NEW pure report math (no DOM)
- `lib/pharmacy-data.js` — pharmacist load/write fix
- `billing.html` — carries pharmacist name into sale recording
- `pharmacy.html` — register display fallback + pharmacist name on sale
- `lib/sidebar-engine.js` — Pharmacy Reports sidebar entry + role codes
- `lib/pharmacy-wire.js` — role codes kept in sync
- `tests/pharmacy-reports.test.js` — NEW, 110 assertions
- `tests/pharmacy-auth-outlet.test.js` — pharmacist codes expectation updated

## Deploy steps (Vinay, on PC)

Run in PowerShell, one block at a time. First confirm the folder and remote:

```powershell
cd C:\shopbillpro
git remote -v
```

(Use your actual ShopBillPro repo folder. The remote must be the ShopBillPro
app repo — stop if it is not.)

Then expand the patch zip over the repo root, keeping folder structure
(`lib\`, `tests\` subfolders), and commit + push:

```powershell
git status --short
git add reports.html billing.html pharmacy.html lib/pharmacy-reports.js lib/pharmacy-data.js lib/sidebar-engine.js lib/pharmacy-wire.js tests/pharmacy-reports.test.js tests/pharmacy-auth-outlet.test.js README-DEPLOY-PHARMACY-REPORTS.md
git commit -m "Pharmacy Reports hub v1 + pharmacist name fix"
git push
```

Optional before push, if Node is available:

```powershell
node tests/pharmacy-reports.test.js
```

Expected: `pharmacy-reports.test.js: 110 assertions passed`.
Full suite at build time: 43/43 test files passed.

## Verify after deploy (dummy pharmacy shop)

1. Open Reports — **Pharmacy** tab visible (pharmacy shop only; check a
   non-pharmacy shop does not show it).
2. Open each of the 9 reports; switch Today / Last 30 Days / This Month /
   Custom and confirm figures change.
3. Export CSV from one report and open the file; Print one report.
4. GST Summary shows the "GSTR-ready summary — not a filed return" note and
   an honest HSN message if HSN codes are not entered.
5. Sidebar shows **Pharmacy Reports** under Pharmacy; it opens the tab.
6. Cashier login: no Pharmacy Reports in sidebar; direct
   `reports.html?tab=pharmacy` shows the access note, no figures.
7. Make one Schedule H1 dummy bill from Billing POS, then check
   Registers — Pharmacist column shows the primary pharmacist name.
   Old PH-0021 row should also display the primary name now.

## Honest limits

- HSN summary needs HSN codes entered on medicines (no entry screen yet) —
  the app does not invent HSN.
- Supplier returns list only purchases already marked returned; no
  return-entry screen yet.
- Estimated input GST treats PTR as GST-inclusive; exact ITC needs supplier
  invoice tax breakup.
- Role gate is UI-only until per-role RLS is written.
