const assert=require('assert'); const P=require('../lib/pharmacy-core.js'); let n=0; const ok=(c,m)=>{assert(c,m);n++};
// X hard blocks
let g=P.posLineGuard({schedule:'X',mrp:100},{price:90},{prescriberName:'Dr',patientName:'P',pharmacistName:'Ph'});
ok(!g.ok && g.errors.some(e=>/patient address/.test(e)),'patient address');
ok(g.errors.some(e=>/duplicate/.test(e)),'x duplicate block');
ok(g.errors.some(e=>/20F/.test(e)),'x 20F block');
g=P.posLineGuard({schedule:'H1',mrp:100},{price:90},{prescriberName:'Dr',prescriberAddress:'A',patientName:'P',patientAddress:'B',prescriptionDate:'2026-12-29',pharmacistName:'Ph'});
ok(g.ok,'h1 complete passes');
ok(!P.posLineGuard({schedule:'OTC',mrp:30},{price:31},{}).ok,'mrp block');
// weekly day5
let w=P.weeklyStatus({publishedAt:'2026-12-24T00:00:00Z'},'2026-12-29T00:00:00Z');
ok(w.dueSoon && !w.stale,'day5 dueSoon');
ok(P.weeklyStatus({publishedAt:'2026-12-20T00:00:00Z'},'2026-12-29T00:00:00Z').stale,'day7 stale');
// licence retention
ok(P.retentionDueDate('2021-01-15','2026-12-29')==='2031-01-15','retention 5yr cycles');
ok(P.licenceAlerts({licences:[{form:'20',number:'X',validUntil:'2027-01-20'}]},'2026-12-29').length===1,'licence alert 90d');
ok(P.licenceAlerts({licences:[{form:'20',number:'X',validUntil:'2026-01-01'}]},'2026-12-29')[0].level==='bad','overdue');
// publish guard photo/consent
let prof={storeName:'S',licenceHolder:'H',premisesAddress:'A',phone:'9000000000',openingHours:'9-9',licences:[{form:'20',number:'1'},{form:'21',number:'2'}],pharmacists:[{name:'Ph',registrationNumber:'R',qualification:'B.Pharm'}]};
ok(P.publishGuard(prof).some(e=>/photograph/.test(e)),'photo block');
prof.pharmacists[0].photoUrl='x.jpg'; prof.pharmacists[0].consent=true;
ok(P.publishGuard(prof).length===0,'publish ok');
// retention years
ok(P.retentionUntil('h1','2026-12-29')==='2029-12-29','h1 3yr');
ok(P.retentionUntil('x','2026-12-29')==='2028-12-29','x 2yr');
// hospital PTR/PTC, retail hides
let meds=[{id:'m',brand:'B',generic:'G',manufacturer:'M',schedule:'H',mrp:100,ptr:80,ptc:95}];
let hosp=P.publicSnapshot({subtype:'pharmacy_hospital'},meds,[{medicineId:'m',qty:5,expiry:'2028-01-01'}]);
ok(hosp.rows[0].ptr===80&&hosp.rows[0].ptc===95,'hospital ptr ptc');
let ret=P.publicSnapshot({subtype:'pharmacy_retail'},meds,[{medicineId:'m',qty:5,expiry:'2028-01-01'}]);
ok(!('ptr' in ret.rows[0]),'retail hides ptr');
// expired FEFO
ok(P.fefoAllocate([{id:'a',batchNo:'A',qty:5,expiry:'2020-01-01'}],1).shortfall===1,'expired blocked');
console.log('pharmacy-compliance:',n,'assertions passed');
