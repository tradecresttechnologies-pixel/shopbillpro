# Pharmacy Compliance v1
No SQL needed (uses existing 108 columns).
PowerShell:
Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-pharmacy-compliance-v1-patch.zip" -DestinationPath C:\eth_bot\shopbillpro -Force; cd C:\eth_bot\shopbillpro; node tests/pharmacy-compliance.test.js; git add -A; git commit -m "Pharmacy compliance gaps"; git push
Note: This helps keep records complete. It is not government/FSDA approval. Confirm requirements with district Drug Inspector.
