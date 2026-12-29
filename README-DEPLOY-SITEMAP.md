# Sitemap fix
Root cause: app deployment had no sitemap.xml (only dynamic sitemap-shops.xml) = 404 in Search Console.
Fix: root sitemap.xml is a sitemap index -> sitemap-shops.xml (public shop pages only, no admin/login).
Main shopbillpro.in sitemap already complete (27 URLs incl pharmacy pages).
Deploy: extract, node tests/sitemap.test.js, commit, push. Then in Search Console submit:
https://app.shopbillpro.in/sitemap.xml  (no trailing slash)
https://shopbillpro.in/sitemap.xml
