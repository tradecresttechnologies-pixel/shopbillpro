# CSV Schedule Fix — Deploy

Bug (live cross-check 2026-12-31): CSV stock import defaulted every
medicine to OTC with no warning when the CSV had no Schedule column —
Azithromycin (H1) became billable without a prescription.

Fix (no migration):
- `lib/pharmacy-core.js`: CSV import maps Schedule / Schedule Type /
  Drug Schedule columns; values normalized (`Schedule H1`, `h-1`,
  ` H `). Blank/invalid schedule still imports as OTC but is counted
  and warned: "N medicine(s) imported as OTC — check Schedule H/H1
  medicines". Category column is no longer treated as schedule.
- `pharmacy.html`: import preview is now a per-row table with a
  Schedule column, "Check" flag on defaulted rows, and the warning
  above the Import button. Drug Database rows get a schedule dropdown
  (owner/manager/pharmacist) to correct a medicine after import;
  changing H/H1/X to OTC asks for confirmation first.
- `lib/pharmacy-data.js`: `updateMedicineSchedule` — validated,
  shop-scoped, verify-after-write.
- AI Stock Update review already had an editable Schedule select;
  verified and locked by test.

Deploy (PowerShell):
```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-csv-schedule-fix-v1-patch.zip" -DestinationPath . -Force; node tests/csv-schedule.test.js; git status --short
```
Expected: 48 assertions passed, 5 files.

Commit + push:
```powershell
cd C:\eth_bot\shopbillpro; git add lib/pharmacy-core.js lib/pharmacy-data.js pharmacy.html tests/csv-schedule.test.js README-DEPLOY-CSV-SCHEDULE.md; git commit -m "CSV import schedule mapping warning medicine schedule edit"; git push
```

Retest:
1. Drug Database: Azithromycin row schedule dropdown -> H1, Cetirizine
   -> H, Omeprazole -> H. Toast confirms; reload keeps values.
2. POS: Azithromycin bill now demands prescription fields.
3. Re-import a CSV without Schedule column: preview warning + Check
   flags visible before Import.
4. CSV with Schedule column (H1 row): preview shows H1, no warning.
