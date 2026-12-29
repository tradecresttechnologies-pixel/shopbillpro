# Pharmacy Billing Wiring v1 — Deploy

Apply AFTER pharmacy-full-v1 (SQL 114) and pharmacy-compliance-v1, in that order.
This patch must be applied LAST (it contains the newest pharmacy.html / lib files).

No SQL needed.

PowerShell:
```powershell
Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-pharmacy-billing-v1-patch.zip" -DestinationPath C:\eth_bot\shopbillpro -Force; cd C:\eth_bot\shopbillpro; node tests/pharmacy-billing.test.js; git add -A; git commit -m "Pharmacy billing bill format wiring"; git push
```

Live test: add same medicine twice in POS (stock must not double-allocate),
bill an H1 medicine, Print Bill — licence Form 20+21, GSTIN, batch/expiry,
MRP, GST breakup, patient/prescriber, pharmacist reg + signature must show.
Dashboard Today's Sales must increase (bills bridge).
