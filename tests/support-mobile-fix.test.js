const fs=require('fs'),path=require('path');let n=0;
const R=path.join(__dirname,'..');const rd=p=>fs.readFileSync(path.join(R,p),'utf8');
const ok=(c,m)=>{if(!c){console.error('FAIL',m);process.exit(1)}n++};
const sup=rd('support.html'),ph=rd('pharmacy.html'),pc=rd('lib/pharmacy.css'),sc=rd('lib/support-chat.css'),eng=rd('lib/sidebar-engine.js'),fix=rd('fix.css');
// support: drawer CSS present (root cause), single viewport-gated render
ok(sup.includes('.bnav-drawer{position:fixed'),'support drawer fixed CSS');
ok(sup.includes('@media(min-width:1024px){.bnav-drawer,.bnav-overlay{display:none!important}}'),'drawer hidden desktop');
ok(sup.includes('.bnav-drawer.open{transform:translateX(0)}'),'drawer slides in');
ok(sup.includes('window.innerWidth>=1024'),'viewport gated render');
ok(!sup.includes("layout:'desktop'});\nSBPSidebar.render({currentPage:'support',layout:'mobile-bottom'"),'no unconditional triple render');
ok(sup.includes('class="sb" id="main-scroll"'),'support main inside .sb scroller');
ok(sup.includes('href="fix.css"'),'support loads fix.css like core');
ok(sup.includes("localStorage.getItem('sbp_theme')"),'support follows user theme');
ok(sup.includes('background:#fff7e6;color:#17202b'),'push banner readable contrast');
ok(sc.includes('.st-open{background:#e3f2fd;color:#0d3b66}'),'status chip contrast');
// pharmacy mobile shell parity
ok(ph.includes('href="fix.css"'),'pharmacy loads fix.css like dashboard/billing/stock');
ok(fix.includes('.sb')&&fix.includes('overflow-y: auto'),'fix.css .sb vertical scroller');
ok(ph.includes('class="sb" id="main-scroll"'),'pharmacy .sb scroller exists');
ok(!pc.includes('touch-action:none')&&!pc.includes('touch-action: none'),'no touch-action trap');
// duplicate pill nav removed, sidebar only
ok(!ph.includes('ph-nav')&&!pc.includes('.ph-nav'),'no duplicate pill nav');
ok(ph.includes("prescriptions:'prescriptions'"),'sidebar active prescriptions');
ok(ph.includes("registers:'pharmacy_registers'"),'sidebar active registers');
ok(eng.includes("'pharmacy_registers': { href: 'pharmacy.html#registers'"),'registers in sidebar catalog');
ok(eng.includes("'pharmacy_registers','pharmacy_public'"),'registers in pharmacy codes');
// core pages untouched pattern sanity
['dashboard.html','billing.html','stock.html'].forEach(p=>ok(rd(p).includes('fix.css'),p+' fix.css'));
console.log('support-mobile-fix: '+n+' assertions passed');
// ── Premium grouped pharmacy sidebar (v2) ──
ok(eng.includes("label_en:'Main'")&&eng.includes("label_en:'Pharmacy'")&&eng.includes("label_en:'Business'")&&eng.includes("label_en:'Settings'"),'group headings Main/Pharmacy/Business/Settings');
ok(eng.includes('dsb-group-head')&&eng.includes('drawer-group-head'),'group heads desktop+drawer');
ok(eng.includes('pharmacy-premium'),'premium scoped class');
ok(eng.includes("'support':")&&eng.includes("href: 'support.html'"),'support in sidebar catalog');
ok(!ph.includes('ph-nav'),'still no pill nav');
// Behavioural: build pharmacy items with empty RPC list
global.localStorage={getItem:k=>k==='sbp_shop'?JSON.stringify({shop_type:'pharmacy_retail'}):null,setItem:()=>{}};
global.window=global;
eval(eng.split('/* ── Outlet')[0]);
const items=window.SBPSidebar._buildItems([],'prescriptions');
const codes=items.map(i=>i.code);
['dashboard','billing','drug_db','expiry_alerts','prescriptions','pharmacy_purchase','pharmacy_profile','pharmacy_registers','pharmacy_public','pharmacy_ai_stock','stock','bills','customers','reports','supplier','cash_register','website','marketing','wa_center','team','subscription','loyalty','settings','support'].forEach(c=>ok(codes.includes(c),'sidebar destination '+c));
ok(new Set(codes).size===codes.length,'no duplicate sidebar items');
ok(items.every(i=>i.group&&i.href&&i.href!=='#'),'every item grouped with real href');
ok(items.find(i=>i.code==='prescriptions').active,'prescriptions active');
ok(items.find(i=>i.code==='billing').href==='billing.html?mode=pos','billing POS core href');
const groups=[...new Set(items.map(i=>i.group))];
ok(JSON.stringify(groups)===JSON.stringify(['main','pharmacy','business','settings']),'group order main/pharmacy/business/settings');
// Other categories unchanged: no groups, no support injection
global.localStorage.getItem=k=>k==='sbp_shop'?JSON.stringify({shop_type:'kirana'}):null;
const retail=window.SBPSidebar._buildItems([],'dashboard');
ok(retail.every(i=>!i.group),'retail sidebar ungrouped unchanged');
ok(!retail.some(i=>i.code==='support'),'retail no injected support');
console.log('support-mobile-fix v2 premium sidebar: total '+n+' assertions passed');
