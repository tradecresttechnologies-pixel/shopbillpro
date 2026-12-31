'use strict';
const assert = require('assert');
const P = require('../lib/pharmacy-core.js');
let n = 0;
function ok(cond, msg) { assert.ok(cond, msg); n++; }
function eq(a, b, msg) { assert.strictEqual(a, b, msg); n++; }

const retail = { subtype:'pharmacy_retail', storeName:'Sharma Medical', licenceHolder:'Rajesh',
  premisesAddress:'Gorakhpur', ownerName:'Rajesh', phone:'9876543210', openingHours:'8-10',
  gstin:'09ABCDE1234F1Z5', publicPublished:true,
  licences:[{form:'20',number:'A1',validUntil:'2029-03-31'},{form:'21',number:'A2',validUntil:'2029-03-31'}],
  pharmacists:[{name:'Anita',registrationNumber:'UPPC-1',qualification:'B.Pharm',photoUrl:'x.jpg',consent:true}] };

// Licence forms by subtype
eq(P.requiredLicenceForms(retail).join(','), '20,21', 'retail forms');
eq(P.requiredLicenceForms({subtype:'pharmacy_wholesale'}).join(','), '20B,21B', 'wholesale forms');
eq(P.requiredLicenceForms({subtype:'pharmacy_retail_wholesale',stocksScheduleX:true}).join(','), '20,21,20B,21B,20F', 'retail+wholesale+X forms');

// Compliance score
eq(P.complianceChecklist(retail).score, 100, 'complete profile scores 100');
const incomplete = P.complianceChecklist({subtype:'pharmacy_retail'});
ok(incomplete.score < 30 && incomplete.missing.length > 5, 'empty profile lists missing items');
eq(P.validateProfile(retail).length, 0, 'valid profile has no errors');
ok(P.validateProfile({subtype:'pharmacy_retail'}).length >= 5, 'empty profile errors');
ok(P.validateGSTIN('09ABCDE1234F1Z5') && !P.validateGSTIN('BAD'), 'GSTIN format');

// FEFO + expired block
const today = new Date('2026-12-29');
const batches = [
  {id:'b1',medicineId:'m1',batchNo:'LATE',expiry:'2027-09-01',qty:50},
  {id:'b2',medicineId:'m1',batchNo:'EARLY',expiry:'2027-02-01',qty:10},
  {id:'b3',medicineId:'m1',batchNo:'OLD',expiry:'2026-11-01',qty:99}
];
ok(P.isExpired(batches[2], today), 'past expiry month is expired');
ok(!P.isExpired({expiry:'2026-12-01'}, today), 'current expiry month still sellable');
const alloc = P.fefoAllocate(batches, 15, today);
eq(alloc.allocations[0].batchNo, 'EARLY', 'FEFO takes earliest expiry first');
eq(alloc.allocations[1].qty, 5, 'FEFO then next batch');
eq(alloc.shortfall, 0, 'FEFO fulfilled');
eq(P.fefoAllocate(batches, 500, today).shortfall, 440, 'expired qty never allocated');
eq(P.sellableQty(batches, today), 60, 'sellable excludes expired');

// POS guards: schedule + MRP
const h1 = {brand:'Alprazolam',schedule:'H1',mrp:64};
ok(!P.posLineGuard(h1,{price:60},{}).ok, 'H1 without prescription blocked');
ok(P.posLineGuard(h1,{price:60},{prescriberName:'Dr A',prescriberAddress:'Clinic',patientName:'B',patientAddress:'Home',prescriptionDate:'2026-12-29',pharmacistName:'Anita'}).ok, 'H1 with prescription allowed');
ok(!P.posLineGuard({schedule:'OTC',mrp:32},{price:40},{}).ok, 'price above MRP blocked');
ok(P.posLineGuard({schedule:'OTC',mrp:32},{price:32},{}).ok, 'price at MRP allowed');
ok(P.posLineGuard({schedule:'X',mrp:100},{price:90},{prescriberName:'Dr',patientName:'P',pharmacistName:'A'})
  .errors.some(w=>/duplicate/i.test(w)), 'Schedule X duplicate hard block');

// Public snapshot: retail hides PTR, hospital shows PTR/PTC, no patient data
const meds=[{id:'m1',brand:'Para',generic:'Paracetamol',manufacturer:'Cipla',pack:'15',mrp:32,ptr:22,ptc:30}];
const snapR=P.publicSnapshot(retail,meds,batches,new Date('2026-12-29'));
ok(!('ptr' in snapR.rows[0]) && !('ptc' in snapR.rows[0]), 'retail snapshot hides PTR/PTC');
eq(snapR.rows[0].inStock,true,'snapshot stock flag');
const snapH=P.publicSnapshot({subtype:'pharmacy_hospital'},meds,batches,new Date('2026-12-29'));
eq(snapH.rows[0].ptr,22,'hospital shows PTR'); eq(snapH.rows[0].ptc,30,'hospital shows PTC');
ok(!JSON.stringify(snapH).match(/patient|prescriber/i),'snapshot has no patient data');

// Weekly stale
ok(P.weeklyStatus(null).stale,'unpublished is stale');
ok(!P.weeklyStatus({publishedAt:'2026-12-27T00:00:00Z'},new Date('2026-12-29')).stale,'2 days fresh');
ok(P.weeklyStatus({publishedAt:'2026-12-20T00:00:00Z'},new Date('2026-12-29')).stale,'9 days stale');

// CSV import flexible columns
const csv='Item Name,Company,Batch,Exp,Qty,MRP,PTR\n"Para 650, strip",Cipla,B1,06/27,100,32,22\nAzithro,Sun,B2,2027-03,20,118,84\n,NoName,B3,01/27,5,10,8';
const imp=P.importStockCSV(csv);
eq(imp.items.length,2,'CSV imports valid rows');
eq(imp.items[0].brand,'Para 650, strip','quoted comma preserved');
eq(imp.items[0].expiry,'2027-06-01','MM/YY expiry normalized');
eq(imp.items[1].ptr,84,'PTR mapped');
ok(imp.errors.length>=1,'bad row reported');

// Alerts + value
const alerts=P.stockAlerts([{id:'m1',brand:'Para',reorderLevel:100}],batches,today);
eq(alerts.expired.length,1,'expired alert'); eq(alerts.low.length,1,'low stock alert');
eq(P.stockValue([{id:'m1',ptr:10}],batches,today),600,'stock value excludes expired');

// Public page: schedule/category in snapshot, filters, open status
const meds2=[
  {id:'m1',brand:'Para',generic:'Paracetamol',manufacturer:'Cipla',pack:'15',schedule:'OTC',mrp:32,ptr:22,ptc:30},
  {id:'m2',brand:'Azithro',generic:'Azithromycin',manufacturer:'Sun',pack:'6',schedule:'H',mrp:118,ptr:84,ptc:112},
  {id:'m3',brand:'BP Monitor',generic:'',manufacturer:'Omron',pack:'1 unit',schedule:'OTC',category:'Surgical Items',mrp:1499,ptr:1100,ptc:1399}];
const snap2=P.publicSnapshot(retail,meds2,batches,new Date('2026-12-29'));
eq(snap2.rows[0].schedule,'H','snapshot carries schedule');
eq(snap2.rows[0].category,'Prescription Medicines','H defaults to prescription category');
eq(snap2.rows[2].category,'OTC and Wellness','OTC defaults to wellness category');
eq(snap2.rows[1].category,'Surgical Items','explicit category kept');
eq(P.filterStock(snap2.rows,{chip:'rx'}).length,1,'rx chip filters prescription only');
eq(P.filterStock(snap2.rows,{chip:'otc'}).length,2,'otc chip filters OTC only');
eq(P.filterStock(snap2.rows,{chip:'Surgical Items'}).length,1,'category chip filters');
eq(P.filterStock(snap2.rows,{q:'sun'}).length,1,'search matches manufacturer');
eq(P.filterStock(snap2.rows,{chip:'in'}).length,1,'in-stock chip (only m1 has batches)');
ok(P.openStatus('8:00 AM – 10:00 PM, all days',new Date('2026-12-29T11:00:00')).open,'open at 11 AM');
ok(!P.openStatus('8:00 AM – 10:00 PM, all days',new Date('2026-12-29T23:30:00')).open,'closed at 11:30 PM');
ok(P.openStatus('24 hours').open===true,'24 hours always open');
ok(P.openStatus('whenever').known===false,'unparseable hours stay unknown');

console.log('pharmacy: '+n+' assertions passed');
