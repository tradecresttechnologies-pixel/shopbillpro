const fs=require('fs'),assert=require('assert');let n=0;const ok=(c,m)=>{assert(c,m);n++};
const app=fs.readFileSync('sitemap.xml','utf8');
ok(app.includes('<sitemapindex'),'app sitemap index');
ok(app.includes('https://app.shopbillpro.in/sitemap-shops.xml'),'shops child');
ok(!/admin|login|dashboard/.test(app),'no private app urls');
const main=fs.readFileSync('site/sitemap.xml','utf8');
const locs=[...main.matchAll(/<loc>([^<]+)/g)].map(m=>m[1]);
ok(locs.length>=27,'main urls '+locs.length);
ok(locs.every(u=>u.startsWith('https://shopbillpro.in/')),'main domain only');
ok(!locs.some(u=>/admin|login|dashboard/.test(u)),'no private main');
for(const p of ['for/pharmacy','for/medical-store-website-up','about','pricing']) ok(locs.some(u=>u.endsWith('/'+p)),p);
const robots=fs.readFileSync('robots.txt','utf8');
ok(robots.includes('Sitemap: https://app.shopbillpro.in/sitemap.xml'),'robots app sitemap');
ok(robots.includes('Disallow: /admin'),'robots admin');
ok(!robots.includes('Disallow: /pharmacy\n'),'pharmacy-public not blocked');
for(const p of ['vercel.json','site/vercel.json']){const v=JSON.parse(fs.readFileSync(p,'utf8'));ok(v.headers.some(h=>h.source==='/sitemap.xml'),p+' header');}
console.log('sitemap: '+n+' assertions passed');
