# ShopBillPro Marketing Patch — Deploy
Date: 23 Dec 2026. Marketing site only (`site/`), no app billing logic.

## Apply (PowerShell, from C:\eth_bot\shopbillpro)
1. Backup first: `robocopy . "C:\Temp\shopbillpro-backup-marketing" /E /XD node_modules .git`
2. Save patch as `C:\Temp\shopbillpro-marketing-patch.zip`, then:
   `Expand-Archive "C:\Temp\shopbillpro-marketing-patch.zip" -DestinationPath . -Force`
3. `git status --short` — only `site/...` files + this README should show. Never `git add -A` (env secrets).
4. `git add site README-DEPLOY-MARKETING.md`
   `git commit -m "Marketing site truth + consistency upgrade"`
   `git push`  (Vercel auto-deploys shopbillpro.in)
   If site is a separate Vercel project rooted at `site/`, deploy that project instead.

## Verify after deploy
- shopbillpro.in/for/restaurants: table/KOT shown LIVE, no "Month 7".
- shopbillpro.in/for/hospitality: GST 5% up to ₹7,500, 18% above, no "service tax".
- /pricing: Free 100 bills/month, prices include GST, beta day-61 rule, users incl. owner.
- Get started buttons land on Create Account tab.
- Mobile width: logo/header does not wrap or break.

## Rollback
Restore backup files or previous Vercel deployment. No database change in this patch.

## Owner items still open
Rotate exposed secrets + admin password; CA confirms hotel GST wording; add real screenshots/testimonials/support phone; tools.shopbillpro.in is a separate project (not in this patch); remove/quarantine duplicate folders (site_existing/, site_tracking_backups*/) from deploy after confirming nothing links to them.
