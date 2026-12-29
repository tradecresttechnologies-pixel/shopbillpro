'use strict';
const assert = require('assert');
const P = require('../lib/pharmacy-core.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// FEFO + expiry block
const batches = [
  { id: 'b1', batchNo: 'OLD', expiry: '2020-01-01', qty: 50 },
  { id: 'b2', batchNo: 'NEAR', expiry: '2099-02-01', qty: 5 },
  { id: 'b3', batchNo: 'FAR', expiry: '2099-09-01', qty: 10 }
];
let a = P.fefoAllocate(batches, 7);
ok(a.allocations[0].batchNo === 'NEAR' && a.allocations[1].batchNo === 'FAR', 'FEFO order');
ok(P.sellableQty(batches) === 15, 'expired excluded from sellable');
ok(P.fefoAllocate(batches, 99).shortfall === 84, 'shortfall honest');

// Cart reservation: same medicine added twice cannot double-allocate
const cart = [{ medicineId: 'm1', allocations: [{ batchId: 'b2', qty: 5 }] }];
const avail = P.availableBatches(batches, cart, 'm1');
ok(avail.find(b => b.id === 'b2').qty === 0, 'reserved qty removed');
ok(P.fefoAllocate(avail, 6).fulfilled === 6, 'second add uses next batch only');

// GST totals: Rs 105 incl 5% GST -> taxable 100, CGST 2.5, SGST 2.5
let t = P.billTotals([{ qty: 1, price: 105, gstRate: 5 }, { qty: 2, price: 56, gstRate: 12 }]);
ok(t.taxable === 200 && t.cgst === 8.5 && t.sgst === 8.5 && t.total === 217, 'GST breakup exact: ' + JSON.stringify(t));

// Bill format contains every required field
const profile = { storeName: 'TEST Medical Store', premisesAddress: 'Gorakhpur', phone: '9000000000',
  gstin: '09ABCDE1234F1Z5',
  licences: [{ form: '20', number: 'UP-20-1' }, { form: '21', number: 'UP-21-2' }],
  pharmacists: [{ name: 'TEST Pharmacist', registrationNumber: 'REG-1', qualification: 'B.Pharm' }] };
const sale = { billNo: 'PH-1001', date: '2026-12-29', licenceNo: 'UP-20-1', items: [
  { brand: 'Paracetamol 650', generic: 'Paracetamol', manufacturer: 'Cipla', schedule: 'H',
    qty: 2, price: 52.5, mrp: 60, gstRate: 5,
    allocations: [{ batchNo: 'B1', expiry: '2028-12-01', qty: 2 }],
    prescription: { patientName: 'Patient A', patientAddress: 'Addr A', prescriberName: 'Dr B',
      prescriberAddress: 'Clinic B', prescriptionDate: '2026-12-28', pharmacistName: 'TEST Pharmacist' } }] };
const html = P.formatBillHtml(profile, sale);
['TEST Medical Store','GSTIN: 09ABCDE1234F1Z5','Form 20: UP-20-1','Form 21: UP-21-2',
 'PH-1001','Patient A','Dr B','Paracetamol 650','B1 / 2028-12','Rs 60.00','Taxable Amount',
 'CGST','SGST','Grand Total (incl. GST)','Rs 105.00','Reg. No: REG-1','Signature']
 .forEach(s => ok(html.includes(s), 'bill contains ' + s));
ok(!html.includes('undefined'), 'no undefined in bill');

// MRP + Rx guards
ok(!P.posLineGuard({ schedule: 'OTC', mrp: 10 }, { price: 11 }, {}).ok, 'MRP block');
ok(!P.posLineGuard({ schedule: 'H1', mrp: 100 }, { price: 50 }, {}).ok, 'H1 rx block');

// Public stock hides PTR retail, shows hospital, expired not in stock
const meds = [{ id: 'm1', brand: 'A', schedule: 'OTC', mrp: 10, ptr: 7, ptc: 9 }];
ok(P.publicSnapshot({ subtype: 'pharmacy_retail' }, meds, [{ medicineId: 'm1', qty: 5, expiry: '2020-01-01' }]).rows[0].inStock === false, 'expired public out of stock');
ok(!('ptr' in P.publicSnapshot({ subtype: 'pharmacy_retail' }, meds, []).rows[0]), 'retail hides PTR');
ok(P.publicSnapshot({ subtype: 'pharmacy_hospital' }, meds, []).rows[0].ptr === 7, 'hospital shows PTR');

console.log('pharmacy-billing: ' + n + ' assertions passed');
