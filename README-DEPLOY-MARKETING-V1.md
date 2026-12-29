# Deploy — Marketing v1 (About + Pharmacy pages)
Audit first: see MARKETING_AUDIT_2026-12-29.md (sent separately).

## PowerShell (C:\eth_bot\shopbillpro)
```powershell
Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-marketing-v1-patch.zip" -DestinationPath C:\eth_bot\shopbillpro -Force; cd C:\eth_bot\shopbillpro; node tests/marketing-pages.test.js; git add site tests/marketing-pages.test.js README-DEPLOY-MARKETING-V1.md; git commit -m "Marketing About company page pharmacy landing SEO"; git push
```
No SQL. Expected test: marketing-pages 83 assertions passed.

## Verify live
- shopbillpro.in top nav: no About (footer Company → About Us only)
- shopbillpro.in/about — company page
- shopbillpro.in/for/pharmacy and /for/medical-store-website-up open
- Search Console: resubmit sitemap, request indexing for both pharmacy URLs
