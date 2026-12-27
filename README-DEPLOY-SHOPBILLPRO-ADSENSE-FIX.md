# ShopBillPro AdSense Fix Patch — Deploy
Date: 27 Dec 2026. Main repo only (`site/`), no app billing logic, no tools repo files.
Reason: AdSense rejected shopbillpro.in for "Low value content".

## Apply (PowerShell, from C:\eth_bot\shopbillpro)
1. Backup first: `robocopy . "C:\Temp\shopbillpro-backup-adsense-fix" /E /XD node_modules .git`
2. Download `shopbillpro-adsense-fix-patch.zip`, then find and expand it:
   `$zip = Get-ChildItem "$HOME\Downloads","$HOME\Desktop","$HOME\Documents","C:\Temp" -Filter "shopbillpro-adsense-fix-patch.zip" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1; Expand-Archive $zip.FullName -DestinationPath . -Force; Write-Host "AdSense fix patch applied"`
3. `git status --short` — only `site/...` files + this README should show (about 26 files). Never `git add -A` (env secrets). If any `.env` file shows, stop.
4. `git add site README-DEPLOY-SHOPBILLPRO-ADSENSE-FIX.md`
   `git commit -m "AdSense low-value-content fix: About/Contact, privacy ads disclosure, identity, guides"`
   `git push`  (Vercel auto-deploys shopbillpro.in)

## Verify after deploy
- shopbillpro.in: nav/footer show Blog, About, Contact; footer says "ShopBillPro by TradeCrest Technologies Private Limited — billing software, 196 free tools...".
- shopbillpro.in/about and /contact open NEW main-site pages (not tools proxy).
- shopbillpro.in/privacy Section 11: Google AdSense/DoubleClick cookie disclosure + opt-out links; no "we do not use third-party advertising cookies" line.
- Homepage: "196 free tools", guides section "Learn before you bill", no "100% GST compliant", setup claim 5 minutes.
- Pricing unchanged: Free 100 bills/month, prices include GST.

## After deploy — AdSense
Do NOT request review immediately. Wait until this patch AND the tools-repo AdSense patch are live, sitemap resubmitted, and 2–4 weeks of genuine traffic growth in Search Console. Then tick "I confirm I have fixed the issues" and Request review once. Approval is Google's decision, not guaranteed.

## Rollback
Restore backup files or previous Vercel deployment. No database change.
