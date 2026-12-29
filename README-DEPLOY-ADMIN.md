# Admin Phase A deploy (admin-v1)
No SQL. Master token unchanged. Migration 107 NOT run.

PowerShell:
```powershell
Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-admin-v1-patch.zip" -DestinationPath C:\eth_bot\shopbillpro -Force
cd C:\eth_bot\shopbillpro
node tests/admin-shell.test.js
git add -A; git status --short
git commit -m "Admin Phase A: shared shell guard escape duplicates"
git push
```
Expect test: admin-shell 60 assertions passed.
After deploy: open app.shopbillpro.in/admin-dashboard (login), check sidebar all pages, mobile menu button, /admin/admin-dashboard.html redirects to /admin-dashboard.html.
Later cleanup (optional, after redirect verified live): delete admin/, admin_patches/*.html, shared/admin-websites.html, site_existing/admin-websites.html in a separate commit.
Per-person admin plan: ADMIN_PER_PERSON_PLAN.md — do not run 107 blind.
