const fs=require('fs'),assert=require('assert');let n=0;const ok=(c,m)=>{assert(c,m);n++};
const css=fs.readFileSync('lib/admin-shell.css','utf8');
const js=fs.readFileSync('lib/admin-shell.js','utf8');
for(const t of ['--adm-bg','--adm-accent','--adm-radius','--adm-shadow'])ok(css.includes(t),'token '+t);
for(const s of ['.kpi-card','.admin-topbar','.admin-search','.admin-skeleton','.admin-empty','.admin-table-toolbar','attr(data-label)','@media (max-width:700px)','min-width:701px'])ok(css.includes(s),'css '+s);
for(const s of ['ICONS','icon(item[0])','admin-global-search','Export CSV','adminSkeleton','adminEmpty','admin-spark','Data as of','data-admin-nav','sbp_admin_token'])ok(js.includes(s),'js '+s);
ok(!/[\u{1F300}-\u{1FAFF}]/u.test(js),'no emoji in shell js');
const pages=fs.readdirSync('.').filter(f=>/^admin-.*\.html$/.test(f));
for(const p of pages){const s=fs.readFileSync(p,'utf8');
  ok(!/<h1[^>]*>[\u{1F300}-\u{1FAFF}]/u.test(s),p+' h1 no emoji');}
console.log('admin-design: '+n+' assertions passed');
