# Pharmacy Full v1 Deploy
1. PowerShell extract zip to C:\eth_bot\shopbillpro
2. Copy db\migrations\114_pharmacy_modules_active.sql to clipboard, run in Supabase SQL Editor.
3. node tests/pharmacy-full.test.js
4. git add -A; git commit -m "Pharmacy full dashboard sidebar"; git push
5. Live check pharmacy shop: dashboard KPI/quick actions, sidebar no SOON/clinic, Drug Database search, Expiry, Prescriptions.
