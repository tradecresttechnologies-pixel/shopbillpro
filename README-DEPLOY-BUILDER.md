# Deploy — Website Builder Upgrade (28 Dec 2026)
PC folder C:\eth_bot\shopbillpro. Never git add -A. No secrets in chat.
1. Expand shopbillpro-builder-patch.zip into C:\eth_bot\shopbillpro
2. git status --short  (about 11 files, NO .env lines)
3. node tests\builder-taxonomy.test.js; node tests\builder-themes.test.js; node tests\builder-seo.test.js
4. git add website-builder.html s.html lib/sector-taxonomy.js lib/sector-themes.js lib/live-site.js supabase/functions/shop-page/index.ts supabase/functions/shop-sitemap/index.ts supabase/functions/_shared/shop-seo.ts tests/builder-taxonomy.test.js tests/builder-themes.test.js tests/builder-seo.test.js README-DEPLOY-BUILDER.md
5. git commit -m "Website builder: 9 sectors/101 subtypes, sector themes, local SEO shop pages"; git push (Vercel)
6. Supabase edge deploy (CLI): supabase functions deploy shop-page ; supabase functions deploy shop-sitemap
7. Smoke: builder select Wholesale -> subtype, fill area/GBP/social/offer, save, publish; open /s/<slug> view-source check title + JSON-LD; Rich Results Test.
Vinay tasks: Search Console submit https://app.shopbillpro.in/sitemap-shops.xml ; create/verify Google Business Profile per shop and paste link in builder; custom domain shops keep domain-router flow.
