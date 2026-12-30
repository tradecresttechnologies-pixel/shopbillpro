# Consent Persist Fix — Deploy

Bug (live 2026-12-31): pharmacist consent ticked + photo uploaded, but
consent reloaded unchecked and the compliance checklist stayed red.
Photo, primary, name, registration and qualification all saved.

Root cause: migration 115 added `pharmacy_pharmacists.public_consent`
(NOT NULL DEFAULT false), `photo_url` and `is_primary`, but the save
payload never wrote those columns. Consent went only into
`pharmacy_profiles.settings` meta, and on load the column's default
`false` won over the meta `true`. Photo survived only because
`photo_url` was NULL, so the meta fallback applied.

Fix (`lib/pharmacy-data.js` only, no migration):
- Save payload now writes `public_consent`, `photo_url`, `is_primary`
  (settings meta kept in sync as before).
- Load heals pre-fix rows: consent true in any saved source counts,
  so already-ticked consent shows checked without re-ticking. Every
  save writes both sources together, so withdrawing consent (untick +
  Save) clears both.
- Verify-after-write now compares consent, photo and primary too, so
  a consent write that does not land is reported, not hidden.
- If migration 115 was never run, the save retries without the 115
  columns and consent still persists via settings meta.

## Deploy (PowerShell, Vinay's PC)

```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-consent-fix-v1-patch.zip" -DestinationPath . -Force; node tests/consent-persist.test.js; git status --short
```

Expected: `consent-persist: 25 assertions passed`, 3 files.

```powershell
cd C:\eth_bot\shopbillpro; git add lib/pharmacy-data.js tests/consent-persist.test.js README-DEPLOY-CONSENT-FIX.md; git commit -m "Pharmacist consent persist public_consent column heal pre-fix rows"; git push
```

## Retest

1. Pharmacy Profile refresh — consent should already show ticked
   (healed from the earlier save), checklist consent green.
2. Save Profile — toast shows compliance %; reload — consent stays.
3. Pharmacy Public Page — publish unblocks (photo + consent present).
4. Optional: untick consent + Save + reload — stays unticked,
   publish blocks again.
