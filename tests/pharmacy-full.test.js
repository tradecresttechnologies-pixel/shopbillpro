const fs=require('fs'),assert=require('assert');let n=0;const ok=(c,m)=>{assert(c,m);n++;};
// sidebar in vm-like sandbox
global.window=global; global.localStorage={_:{sbp_shop:JSON.stringify({id:'s1',shop_type:'pharmacy'})},getItem(k){return this._[k]||null},setItem(k,v){this._[k]=v}};
global.document={querySelectorAll:()=>[],querySelector:()=>null,getElementById:()=>null,createElement:()=>({style:{},classList:{add(){}}}),head:{appendChild(){}},body:{prepend(){}},addEventListener(){},readyState:'complete'};
global.location={pathname:'/dashboard.html'}; global.innerWidth=1280;
eval(fs.readFileSync(__dirname+'/../lib/sidebar-engine.js','utf8').replace(/^﻿/,''));
ok(SBPSidebar.isPharmacy(),'isPharmacy');
ok(SBPSidebar.isPharmacy('hospital_pharmacy'),'hospital pharmacy');
ok(!SBPSidebar.isPharmacy('clinic'),'clinic not pharmacy');
const items=SBPSidebar._buildItems([
 {module_code:'drug_db',status:'soon',badge:'SOON'},{module_code:'expiry_alerts',status:'soon',badge:'SOON'},
 {module_code:'prescriptions',status:'soon',badge:'SOON'},{module_code:'appointments',status:'active'},
 {module_code:'services',status:'active'},{module_code:'patients',status:'active'},{module_code:'website',status:'active'}
],'dashboard');
const codes=items.map(i=>i.code);
['drug_db','pharmacy_ai_stock','prescriptions','pharmacy_purchase','expiry_alerts','pharmacy_profile','pharmacy_public'].forEach(c=>ok(codes.includes(c),c+' present'));
['appointments','services','patients'].forEach(c=>ok(!codes.includes(c),c+' clinic removed'));
ok(items.filter(i=>i.status==='soon').length===0,'no SOON items');
ok(items.every(i=>i.badge!=='SOON'),'no SOON badge');
const by=c=>items.find(i=>i.code===c);
ok(by('drug_db').href==='pharmacy.html#medicines','drug db href');
ok(by('expiry_alerts').href==='pharmacy.html#expiry','expiry href');
ok(by('prescriptions').href==='pharmacy.html#prescriptions','rx href');
ok(by('billing').href==='billing.html?mode=pos'&&by('billing').label_en==='Billing POS','billing is core POS (wiring)');
ok(!codes.includes('pharmacy_dashboard'),'no duplicate pharmacy dashboard');
ok(by('stock').href==='stock.html','stock is core stock (wiring)');
ok(!by('pos-admin'),'pos-admin removed');
const dash=fs.readFileSync(__dirname+'/../dashboard.html','utf8');
ok(dash.includes("pharmacy: [")&&dash.includes("Billing POS")&&dash.includes("Publish Stock"),'pharmacy QA');
const qa=dash.slice(dash.indexOf('pharmacy: ['),dash.indexOf('healthcare: ['));
ok(!qa.includes('Appointment')&&!qa.includes('Patients'),'QA no clinic');
ok(dash.includes('pharmacy-alerts-strip')&&dash.includes('pharmacy_batches'),'pharmacy alerts strip, core KPI untouched (wiring)');
const ph=fs.readFileSync(__dirname+'/../pharmacy.html','utf8');
['viewExpiry','viewPrescriptions','drugSearch','Drug Database','Expiry Alerts'].forEach(s=>ok(ph.includes(s),s));
const mig=fs.readFileSync(__dirname+'/../db/migrations/114_pharmacy_modules_active.sql','utf8');
ok(mig.includes("'drug_db','active'")&&mig.includes('DELETE FROM sbp_module_profiles'),'migration 114');
console.log('pharmacy-full:',n,'assertions passed');
