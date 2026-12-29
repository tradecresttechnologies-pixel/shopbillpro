const fs=require('fs'),assert=require('assert');let n=0;const ok=(c,m)=>{assert(c,m);n++};
const pages=fs.readdirSync('.').filter(f=>/^admin-.*\.html$/.test(f)&&f!=='admin-login.html'&&f!=='admin-offline.html');
ok(pages.length===18,'18 admin pages '+pages.length);
for(const p of pages){const s=fs.readFileSync(p,'utf8');
  ok(s.includes('lib/admin-shell.js'),p+' shell js');
  ok(s.includes('lib/admin-shell.css'),p+' shell css');}
const shell=fs.readFileSync('lib/admin-shell.js','utf8');
ok(shell.includes('admin-login.html?redirect='),'guard redirect');
ok(shell.includes('sbp_admin_token'),'guard token check');
for(const p of ['admin-dashboard.html','admin-users.html','admin-websites.html','admin-audit.html','admin-notifications.html','admin-analytics.html','admin-revenue.html','admin-features.html','admin-subscriptions.html','admin-blog.html','admin-categories.html','admin-seo-pages.html','admin-seo-global.html','admin-settings.html','admin-company-details.html','admin-technical.html'])
  ok(shell.includes(p),'nav '+p);
// esc behaviour
global.window={};global.location={pathname:'/admin-users.html'};global.sessionStorage={getItem:k=>k==='sbp_admin_token'?'t':JSON.stringify({expiry:Date.now()+99999})};global.document={readyState:'loading',addEventListener(){},querySelector(){return null}};
eval(shell.replace("'use strict';",''));
ok(window.esc('<script>"x"</script>')==='&lt;script&gt;&quot;x&quot;&lt;/script&gt;','esc xss');
ok(window.esc(null)==='','esc null');
// duplicates neutralized
for(const d of ['admin/admin-dashboard.html','admin_patches/admin-users.html','shared/admin-websites.html','site_existing/admin-websites.html']){
  const s=fs.readFileSync(d,'utf8');ok(s.length<400&&s.includes('location.replace'),d+' stub');}
// no silent empty in admin-db list paths
const db=fs.readFileSync('admin-db.js','utf8');
ok(!/if \(!this\.sb\) return \[\];/.test(db),'no silent no-sb');
ok((db.match(/_flagBackendError/g)||[]).length>=20,'banners present');
// onclick names encoded
ok(!fs.readFileSync('admin-users.html','utf8').includes("replace(/'/g"),'users onclick encoded');
console.log('admin-shell: '+n+' assertions passed');
