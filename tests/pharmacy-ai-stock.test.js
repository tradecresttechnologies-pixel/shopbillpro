const assert = require('assert');
const fs = require('fs');
const P = require('../lib/pharmacy-core.js');
const D = require('../lib/pharmacy-data.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

// 1. Sanitize: never invent, nulls + warnings
const ex = P.sanitizeAiStockExtraction({
  document: { supplier: '  ABC Pharma ', invoiceNo: 'INV-9', total: '12,500' },
  items: [
    { brand: 'Paracetamol 650', strength: '650 mg', batch: 'B1', expiry: '06/2027',
      qty: '20', mrp: '32', ptr: 22, schedule: 'Schedule H', confidence: 0.9 },
    { brand: '', qty: 'abc', expiry: 'not-a-date', schedule: 'Z9', confidence: 7 },
    { brand: 'Mystery', schedule: null, confidence: null },
  ],
});
ok(ex.document.supplier === 'ABC Pharma', 'supplier trimmed');
ok(ex.document.total === 12500, 'total parsed');
ok(ex.items[0].expiry === '2027-06-01', 'expiry normalized');
ok(ex.items[0].schedule === 'H', 'printed schedule kept');
ok(ex.items[1].brand === null, 'unreadable brand is null, not invented');
ok(ex.items[1].qty === null, 'unreadable qty is null');
ok(ex.items[1].expiry === null, 'bad expiry is null');
ok(ex.items[1].schedule === null, 'unknown schedule is null');
ok(ex.items[1].confidence === 1, 'confidence clamped');
ok(ex.items[1].warnings.length >= 3, 'warnings recorded');
ok(ex.items[2].schedule === null && ex.items[2].mrp === null, 'missing stays null');
const many = P.sanitizeAiStockExtraction({ items: Array.from({ length: 250 }, () => ({ brand: 'X' })) });
ok(many.items.length === 200 && many.truncated, 'items capped at 200');
ok(P.sanitizeAiStockExtraction(null).items.length === 0, 'null extraction safe');
ok(P.sanitizeAiStockExtraction({ items: 'nope' }).items.length === 0, 'bad items safe');

// 2. Matching + duplicate batch
const meds = [
  { id: 'm1', brand: 'Paracetamol 650', strength: '650 mg', mrp: 32, barcode: '8901' },
  { id: 'm2', brand: 'Cetirizine 10', strength: '10 mg', mrp: 42, dpcoPrice: 40 },
];
const batches = [{ id: 'b1', medicineId: 'm1', batchNo: 'B1', expiry: '2027-06-01', qty: 100 }];
const matched = P.matchAiStockItems([
  { brand: 'Whatever', barcode: '8901', batch: 'B1', qty: 20, expiry: '2027-06-01', mrp: 32, warnings: [] },
  { brand: 'Cetirizine 10', strength: '10 mg', batch: 'C9', qty: 5, expiry: '2027-01-01', mrp: 42, warnings: [] },
  { brand: 'NewMed', strength: '5 mg', batch: 'N1', qty: 5, expiry: '2027-01-01', mrp: 99, warnings: [] },
], meds, batches);
ok(matched[0].matchedMedicineId === 'm1' && matched[0].matchType === 'barcode', 'barcode match first');
ok(matched[0].duplicateBatch && matched[0].existingBatchQty === 100, 'duplicate batch flagged with qty');
ok(matched[1].matchType === 'brand_strength' && !matched[1].duplicateBatch, 'brand+strength match');
ok(matched[1].existingDpcoPrice === 40, 'existing DPCO carried to review');
ok(matched[2].matchedMedicineId === null && matched[2].matchType === 'new', 'new medicine');

// 3. Review blocks: expired, qty<=0, missing batch/expiry, PTR>MRP, new without MRP
const today = '2026-12-30';
const review = P.reviewAiStockRows([
  { brand: 'Good', batch: 'G1', expiry: '2027-06-01', qty: 10, mrp: 50, ptr: 30, schedule: 'OTC', confidence: 0.9, selected: true, warnings: [] },
  { brand: 'Expired', batch: 'E1', expiry: '2025-01-01', qty: 10, mrp: 50, selected: true, warnings: [] },
  { brand: 'ZeroQty', batch: 'Z1', expiry: '2027-06-01', qty: 0, mrp: 50, selected: true, warnings: [] },
  { brand: 'NoBatch', expiry: '2027-06-01', qty: 5, mrp: 50, selected: true, warnings: [] },
  { brand: 'Costly', batch: 'C1', expiry: '2027-06-01', qty: 5, mrp: 50, ptr: 60, selected: true, warnings: [] },
  { brand: 'NoMrp', batch: 'N1', expiry: '2027-06-01', qty: 5, selected: true, warnings: [] },
  { brand: 'LowConf', batch: 'L1', expiry: '2027-06-01', qty: 5, mrp: 50, confidence: 0.4, selected: true, warnings: [] },
  { brand: 'Skipped', batch: 'S1', expiry: '2025-01-01', qty: 5, mrp: 50, selected: false, warnings: [] },
], 'add', today);
ok(review.summary.blockedCount === 5, 'five blocked rows, got ' + review.summary.blockedCount);
ok(review.summary.newCount === 2, 'good + low-conf are new');
ok(review.summary.lowConfidenceCount === 1, 'low confidence counted, not blocked');
ok(review.canApply, 'can apply valid selected rows');
ok(review.rows[1].errors.some(e => /expired/i.test(e)), 'expired blocked with reason');
ok(review.rows[4].errors.some(e => /PTR/.test(e)), 'PTR above MRP blocked');

// 4. Add vs set maths
const dupRow = [Object.assign({}, matched[0], { selected: true })];
const addPlan = P.planAiStockApply(dupRow, 'add', today);
ok(addPlan.ops.length === 1 && addPlan.ops[0].delta === 20, 'add delta = qty');
const setRows = [Object.assign({}, matched[0], { qty: 80, selected: true })];
const setPlan = P.planAiStockApply(setRows, 'set', today);
ok(setPlan.ops[0].delta === -20, 'set delta = target - existing (80-100)');
const setUp = P.planAiStockApply([Object.assign({}, matched[0], { qty: 130, selected: true })], 'set', today);
ok(setUp.ops[0].delta === 30, 'set upward delta');
const blockedPlan = P.planAiStockApply(review.rows, 'add', today);
ok(blockedPlan.ops.length === 2 && blockedPlan.skippedBlocked === 5, 'blocked rows never in ops');

// 5. Undo maths: reverse delta, never below zero
const undo = P.undoAiStockPlan(
  { entries: [{ batchId: 'b1', batch: 'B1', delta: 20 }, { batchId: 'b2', batch: 'B2', delta: 50 }, { batchId: 'gone', batch: 'G', delta: 5 }] },
  [{ id: 'b1', medicineId: 'm1', batchNo: 'B1', qty: 120 }, { id: 'b2', medicineId: 'm2', batchNo: 'B2', qty: 10 }]);
ok(undo.updates[0].toQty === 100, 'undo reverses add');
ok(undo.updates[1].toQty === 0, 'undo clamps at zero');
ok(undo.warnings.length === 2, 'shortfall + missing batch warned');

// 6. Quota + plan gate (Rs 499 Business, no extra charge)
ok(P.AI_STOCK_DAILY_LIMIT === 10, 'daily limit sized for 499 plan');
ok(P.aiStockQuotaDecision(9, 10).allowed && P.aiStockQuotaDecision(9, 10).remaining === 1, 'quota under limit');
ok(!P.aiStockQuotaDecision(10, 10).allowed, 'quota at limit blocked');
ok(P.aiStockPlanGate({ plan: 'business' }).allowed, 'business allowed');
ok(P.aiStockPlanGate({ plan: 'enterprise' }).allowed, 'enterprise counts as business');
ok(!P.aiStockPlanGate({ plan: 'pro' }).allowed, 'pro gated');
ok(!P.aiStockPlanGate({ plan: 'free' }).allowed, 'free gated');
ok(!P.aiStockPlanGate({ plan: 'business', plan_expires_at: '2020-01-01' }, today).allowed, 'expired business gated');
ok(/499 Business/.test(P.aiStockPlanGate({ plan: 'free' }).message), 'upgrade message names 499 Business');
ok(/no extra charge/i.test(P.aiStockPlanGate({ plan: 'free' }).message), 'no extra charge wording');

// 7. Demo extraction labelled, one blocked row by design
const demo = P.demoAiStockExtraction();
ok(demo.items.length === 2, 'demo rows');
const demoReview = P.reviewAiStockRows(
  P.matchAiStockItems(demo.items, meds, batches), 'add', today);
ok(demoReview.summary.blockedCount === 1, 'demo shows a blocked row');

// 8. Data layer barcode mapping + import pass-through
const row = D.medicineToRow({ brand: 'X', mrp: 10, barcode: '8901' }, 'shop1');
ok(row.barcode === '8901', 'barcode written');
ok(D.rowToMedicine({ id: '1', brand: 'X', barcode: '8901' }, []).barcode === '8901', 'barcode read');
const dataSrc = fs.readFileSync('lib/pharmacy-data.js', 'utf8');
ok(/scanAiStock/.test(dataSrc) && /pharmacy-ai-stock/.test(dataSrc), 'scan invokes edge function');
ok(/applyAiStockImport/.test(dataSrc) && /undoLastAiStockImport/.test(dataSrc), 'apply + undo in data layer');
ok(!/getPublicUrl/.test(dataSrc.slice(dataSrc.indexOf('scanAiStock'), dataSrc.indexOf('undoLastAiStockImport'))),
   'AI stock path creates no public URL');

// 9. Edge function + migration + UI source checks
const edge = fs.readFileSync('supabase/functions/pharmacy-ai-stock/index.ts', 'utf8');
ok(/PHARMACY_AI_VISION_MODEL/.test(edge) && /qwen\/qwen3.8-27b/.test(edge), 'env-configurable vision model');
ok(/_internal_get_ai_secret/.test(edge) && /groq_api_key/.test(edge), 'groq key server-side via vault');
ok(/business_plan_required/.test(edge) && /499 Business/.test(edge), 'server plan gate');
ok(/quota_exhausted/.test(edge) && /migration_116_missing/.test(edge), 'quota + migration errors honest');
ok(/NEVER invent/.test(edge), 'never-invent prompt rule');
ok(!/from\("pharmacy_batches"\)/.test(edge) && !/from\("pharmacy_medicines"\)/.test(edge),
   'edge function never writes stock');
const mig = fs.readFileSync('db/migrations/116_pharmacy_ai_stock.sql', 'utf8');
ok(/pharmacy_ai_stock_imports/.test(mig) && /ENABLE ROW LEVEL SECURITY/.test(mig), 'import log + RLS');
ok(/TO authenticated/.test(mig) && !/pharmacy_ai_stock_imports[^;]*TO anon/.test(mig), 'no anon access');
ok(/undo_payload/.test(mig), 'undo payload column');
const html = fs.readFileSync('pharmacy.html', 'utf8');
ok(/AI Stock Update/.test(html) && /capture="environment"/.test(html), 'camera capture UI');
ok(/BarcodeDetector/.test(html) && /aiBarcode/.test(html), 'barcode scan + manual fallback');
ok(/Apply Stock Update/.test(html) && /Review Before Applying/.test(html), 'review before apply');
ok(/499 Business/.test(html) && /no extra charge/i.test(html), 'pricing copy in UI');
ok(/1600/.test(html) && /image\/jpeg/.test(html), 'client compression');

console.log('pharmacy-ai-stock: ' + n + ' assertions passed');

// 10. Expiry inheritance: qty-only photo, existing batch known
const meds2 = [
  { id: 'm1', brand: 'Paracetamol 650', strength: '650 mg', mrp: 32, barcode: '8901' },
  { id: 'm3', brand: 'MultiMed', strength: '5 mg', mrp: 60 },
];
const batches2 = [
  { id: 'b1', medicineId: 'm1', batchNo: 'B1', expiry: '2027-06-01', qty: 100 },
  { id: 'b3a', medicineId: 'm3', batchNo: 'MA', expiry: '2027-03-01', qty: 10 },
  { id: 'b3b', medicineId: 'm3', batchNo: 'MB', expiry: '2027-09-01', qty: 20 },
];
// exact batch, no expiry in photo -> inherit
let inh = P.matchAiStockItems([{ brand: 'Paracetamol 650', strength: '650 mg', batch: 'B1', expiry: null, qty: 80, warnings: [] }], meds2, batches2);
ok(inh[0].expiry === '2027-06-01' && inh[0].expiryInherited, 'exact batch inherits expiry');
let inhReview = P.reviewAiStockRows(inh, 'set', today);
ok(!inhReview.rows[0].blocked && inhReview.summary.inheritedCount === 1, 'qty-only set applies with inherited expiry');
ok(P.planAiStockApply(inh, 'set', today).ops[0].delta === -20, 'set delta with inheritance');
// barcode + single batch, no batch/expiry -> inherit both
inh = P.matchAiStockItems([{ brand: null, barcode: '8901', batch: null, expiry: null, qty: 90, warnings: [] }], meds2, batches2);
ok(inh[0].batch === 'B1' && inh[0].expiry === '2027-06-01' && inh[0].expiryInherited, 'barcode single batch inherits batch+expiry');
// multiple batches, no batch read -> picker required, blocked until picked
let multi = P.matchAiStockItems([{ brand: 'MultiMed', strength: '5 mg', batch: null, expiry: null, qty: 15, warnings: [] }], meds2, batches2);
ok(multi[0].needsBatchPick && multi[0].batchOptions.length === 2, 'multi-batch needs picker with options');
let multiReview = P.reviewAiStockRows(multi, 'set', today);
ok(multiReview.rows[0].blocked && multiReview.summary.needsPickCount === 1, 'picker required blocks row');
ok(multiReview.rows[0].errors.some(e => /Pick which existing batch/.test(e)), 'picker error clear');
let picked = P.matchAiStockItems([Object.assign({}, multi[0], { pickedBatchId: 'b3b', batch: '', expiry: null })], meds2, batches2);
ok(picked[0].batch === 'MB' && picked[0].expiry === '2027-09-01' && picked[0].expiryInherited, 'picked batch fills expiry');
ok(!P.reviewAiStockRows(picked, 'set', today).rows[0].blocked, 'picked row unblocked');
// new batch on existing medicine: NO inheritance
let newBatch = P.matchAiStockItems([{ brand: 'Paracetamol 650', strength: '650 mg', batch: 'NEW9', expiry: null, qty: 10, mrp: 32, warnings: [] }], meds2, batches2);
ok(!newBatch[0].expiryInherited && !newBatch[0].expiry, 'new batch gets no inherited expiry');
ok(P.reviewAiStockRows(newBatch, 'add', today).rows[0].blocked, 'new batch without expiry blocked');
// new medicine: blocked without batch/expiry
let newMed = P.reviewAiStockRows([{ brand: 'BrandNew', qty: 5, mrp: 50, selected: true, warnings: [] }], 'add', today);
ok(newMed.rows[0].blocked, 'new medicine without batch/expiry blocked');

// 11. Near-expiry + sanity flags
let near = P.reviewAiStockRows([
  { brand: 'Near60', batch: 'N60', expiry: '2027-02-15', qty: 5, mrp: 50, selected: true, warnings: [] },
  { brand: 'Near20', batch: 'N20', expiry: '2026-12-15', qty: 5, mrp: 50, selected: true, warnings: [] },
  { brand: 'Far', batch: 'F1', expiry: '2072-06-01', qty: 5, mrp: 50, selected: true, warnings: [] },
  { brand: 'BadDates', batch: 'D1', expiry: '2026-06-01', manufactureDate: '2027-01-01', qty: 5, mrp: 50, selected: true, warnings: [] },
], 'add', today);
ok(near.rows[0].nearExpiryDays != null && near.rows[0].nearExpiryDays <= 90, '90-day near expiry flagged');
ok(near.rows[0].reviewWarnings.some(w => /Near expiry/.test(w) && /return to supplier/.test(w)), 'near expiry sell/return warning');
ok(near.rows[1].nearExpiryDays <= 30 && near.rows[1].reviewWarnings.some(w => /only/.test(w)), '30-day stronger warning');
ok(near.summary.nearExpiryCount === 2, 'near expiry counted');
ok(near.rows[2].reviewWarnings.some(w => /10 years/.test(w) && /2072|misread/.test(w)), 'far-future misread warning');
ok(near.rows[3].blocked && near.rows[3].errors.some(e => /before the manufacture/.test(e)), 'expiry before manufacture blocked');
const mfg = P.sanitizeAiStockItem({ brand: 'X', expiry: '06/2028', manufactureDate: '06/2026' });
ok(mfg.manufactureDate === '2026-06-01' && mfg.expiry === '2028-06-01', 'manufacture date sanitized');

// 12. Expiry Check mode: qty untouched, batch must exist
ok(P.AI_STOCK_MODES.includes('expiry_check'), 'expiry_check mode exists');
let expRows = P.matchAiStockItems([
  { brand: 'Paracetamol 650', strength: '650 mg', batch: 'B1', expiry: '2027-08-01', qty: null, warnings: [] },
  { brand: 'Paracetamol 650', strength: '650 mg', batch: 'NOPE', expiry: '2027-08-01', qty: null, warnings: [] },
  { brand: 'Paracetamol 650', strength: '650 mg', batch: 'B1', expiry: null, qty: null, warnings: [] },
], meds2, batches2, { scanMode: 'expiry_check' });
let expReview = P.reviewAiStockRows(expRows, 'expiry', today);
ok(!expReview.rows[0].blocked, 'expiry check row valid without qty/MRP');
ok(expReview.rows[1].blocked && expReview.rows[1].errors.some(e => /Batch not found/.test(e)), 'unknown batch blocked with add-batch guidance');
ok(expReview.rows[2].blocked, 'expiry check without expiry blocked (no silent inherit-as-correction)');
let expPlan = P.planAiStockApply(expRows, 'expiry', today);
ok(expPlan.ops.length === 1 && expPlan.ops[0].delta === 0 && expPlan.ops[0].expiryOnly, 'expiry plan delta zero, qty untouched');
ok(expPlan.ops[0].previousExpiry === '2027-06-01' && expPlan.ops[0].expiry === '2027-08-01', 'expiry plan carries old and new date');
let expUndo = P.undoAiStockPlan(
  { entries: [{ batchId: 'b1', batch: 'B1', delta: 0, expiryOnly: true, previousExpiry: '2027-06-01' }] },
  [{ id: 'b1', medicineId: 'm1', batchNo: 'B1', qty: 100, expiry: '2027-08-01' }]);
ok(expUndo.updates[0].toQty === 100 && expUndo.updates[0].restoreExpiry === '2027-06-01', 'undo restores expiry, qty unchanged');

// 13. Source checks v2
const html2 = fs.readFileSync('pharmacy.html', 'utf8');
ok(/Expiry Check Photo/.test(html2) && /expiry_check/.test(html2), 'expiry check UI mode');
ok(/Expiry from existing batch/.test(html2) && /batchPick/.test(html2), 'inherited label + batch picker UI');
ok(/expiring in 90 days/.test(html2) && /aiExpiryLink/.test(html2), 'AI card expiry count links to alerts');
ok(/Near expiry/.test(html2), 'near expiry shown in review');
const edge2 = fs.readFileSync('supabase/functions/pharmacy-ai-stock/index.ts', 'utf8');
ok(/expiry_check/.test(edge2) && /never changes quantity/.test(edge2), 'edge expiry mode prompt');
const mig2 = fs.readFileSync('db/migrations/116_pharmacy_ai_stock.sql', 'utf8');
ok(/expiry_check/.test(mig2) && /'add','set','expiry'/.test(mig2), 'migration allows expiry mode');
const data2 = fs.readFileSync('lib/pharmacy-data.js', 'utf8');
ok(/expiryOnly/.test(data2) && /previousExpiry/.test(data2), 'data layer expiry-only apply/undo');
console.log('pharmacy-ai-stock v2 expiry: total ' + n + ' assertions passed');
