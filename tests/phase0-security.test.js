// Phase 0 assertions: admin fail-closed, plan truth, Rs189 case. Run: node tests/phase0-security.test.js
const fs=require('fs'),assert=require('assert');let n=0;const ok=(c,m)=>{assert(c,m);n++;};
const admin=fs.readFileSync('admin-auth.js','utf8');
ok(!/MASTER_PASSWORD_HASH/.test(admin),'no master hash constant');
ok(!/[0-9a-f]{64}/.test(admin),'no 64-hex hash in admin-auth.js');
ok(/admin_verify_token/.test(admin),'server RPC verify present');
ok(/Admin verification unavailable/.test(admin),'fail-closed message present');
const dash=fs.readFileSync('dashboard.html','utf8');
ok(/const limit = 100;/.test(dash),'dashboard free limit 100');
for(const f of ['dashboard.html','marketing.html','reports.html','team.html','settings.html','subscription.html'])
  ok(!fs.readFileSync(f,'utf8').includes('₹199'),f+' no Rs199 Business price');
ok(fs.readFileSync('subscription.html','utf8').includes('100 GST Bills'),'subscription Free 100 bills');
ok(!fs.readFileSync('upgrade-popup.js','utf8').includes('50 bills'),'upgrade popup not 50 bills');
// Rs189 acceptance via shared calc + Partial due 89
const Calc=require('../lib/bill-calc.js'),Cache=require('../lib/sbp-cache.js');
const r=Calc.calcBill({items:[{qty:2,price:100,gst_rate:5}],discountType:'percent',discountValue:10});
ok(r.taxableAmount===180&&r.gstAmount===9&&r.grandTotal===189,'Rs189: taxable 180 GST 9 total 189');
ok(Cache.statusFromAmounts(189,100)==='Partial'&&189-100===89,'Rs100 paid = Partial due 89');
console.log('PASS '+n+' assertions');
