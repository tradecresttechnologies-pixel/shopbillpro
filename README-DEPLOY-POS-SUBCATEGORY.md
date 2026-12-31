# POS Subcategories — deploy

Live cross-check 2026-12-31: POS grid worked, but filter chips were only
"All / Medicines". Root cause: `lib/pharmacy-wire.js` hardcoded every
medicine's POS category to `Medicines`.

No migration: subcategory is stored in the existing
`pharmacy_medicines.category` column (migration 108).

## What changed
- `lib/pharmacy-core.js` — `SUBCATEGORIES` suggestions (Fever & Pain,
  Antibiotic, Allergy, Acidity & Gas, Vitamins & Supplements, Cough & Cold,
  Diabetes, BP & Heart, Skin, Eye & Ear, Baby Care, First Aid,
  ORS & Electrolytes, Other), `normalizeSubcategory`, `posSubcategory`.
  CSV import maps Subcategory/Category column to subcategory (never
  schedule). AI stock sanitize/match/plan carry subcategory (matched
  medicine's subcategory inherited in review).
- `lib/pharmacy-wire.js` — POS item category = medicine subcategory,
  uncategorised = `Other`; schedule + subcategory in search text.
- `lib/pharmacy-data.js` — subcategory read/write via category column,
  `updateMedicineSubcategory` (verify-after-write), CSV + AI apply save it.
- `pharmacy.html` — Add Medicine "Subcategory (POS filter)" field with
  suggestions + free text; Drug Database Subcategory column (edit inline,
  cashier sees tag only); CSV preview Subcategory column; AI review
  subcategory editable.
- `billing.html` — POS chips rebuilt from actual items: All (count) +
  each subcategory present with count, no empty/stale chips, Other last.
  Secondary schedule chips (OTC / Schedule H / H1 / X, present only) for
  pharmacy; retail POS unchanged (no schedule row).

## Deploy (PowerShell)
```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-pos-subcategory-v1-patch.zip" -DestinationPath . -Force; node tests/pos-subcategory.test.js; git status --short
```
Expected: 58 assertions passed, 7 files.

```powershell
cd C:\eth_bot\shopbillpro; git add billing.html pharmacy.html lib/pharmacy-core.js lib/pharmacy-data.js lib/pharmacy-wire.js tests/pos-subcategory.test.js README-DEPLOY-POS-SUBCATEGORY.md; git commit -m "Pharmacy POS subcategory chips counts schedule filter"; git push
```

## Retest
1. Drug Database: set subcategories (Paracetamol = Fever & Pain,
   Azithromycin = Antibiotic + Schedule H1, Cetirizine = Allergy,
   Omeprazole = Acidity & Gas, Vitamin D3 = Vitamins & Supplements,
   ORS = ORS & Electrolytes). Reload — values stay.
2. Billing POS: chips All (6) + each subcategory with count; tap
   Antibiotic — only Azithromycin. Schedule row: OTC / Schedule H / H1.
3. Medicine with no subcategory shows under Other chip.
