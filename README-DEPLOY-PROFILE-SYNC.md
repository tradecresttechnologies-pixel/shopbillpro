# Profile Sync Fix — Deploy

Fixes (found live 2026-12-31 cross-check):
1. Pharmacy Name "Sharma Medical Store" reverted to old core shop name on
   reload (core won over pharmacy profile on load; pharmacy save never
   updated the core shops row).
2. Settings > Shop Details showed blank name/owner/phone/whatsapp/
   address/city/GSTIN despite a filled pharmacy profile (form read wrong
   column names owner/addr/pin/prefix instead of
   owner_name/address/pincode/invoice_prefix, used stale localStorage
   cache only, and blank fields overwrote saved data on save).

Fix: shared `lib/profile-sync.js`. Pharmacy save writes core shops row;
Settings save writes pharmacy_profiles (settings JSON merged, licence
holder/pharmacist meta kept); both screens prefill merged data; blank
fields never overwrite. Pharmacy-only fields (licence holder, licences,
pharmacist, opening hours) unchanged. No migration.

## Deploy (PowerShell, Vinay's PC)
```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-profile-sync-fix-v1-patch.zip" -DestinationPath . -Force; node tests/profile-sync.test.js; git status --short
```
Expected: profile-sync 38 assertions passed, 10 files.

Then commit + push (explicit file list given in chat).

## Retest
1. Pharmacy Profile: name shows Sharma Medical Store (no revert), Save.
2. Settings > Shop Details: name/owner/phone/whatsapp/address/city/
   pincode/GSTIN all prefilled — no second entry.
3. Change phone in Settings, Save, open Pharmacy Profile: same phone.
4. Change name in Pharmacy Profile, Save, open Settings: same name.
