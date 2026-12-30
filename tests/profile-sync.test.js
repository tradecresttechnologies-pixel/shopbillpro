/* Profile single-source sync: pharmacy <-> core shops <-> Settings. */
const fs = require('fs');
const path = require('path');
const PS = require('../lib/profile-sync');
const D = require('../lib/pharmacy-data');
const W = require('../lib/pharmacy-wire');
let n = 0;
function ok(cond, label) {
  n++;
  if (!cond) { console.error('FAIL: ' + label); process.exit(1); }
}
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// --- Live bug 1: pharmacy name must not revert to old core name ---
const profileRow = {
  display_name: 'Sharma Medical Store', legal_name: 'Sharma Medical Store',
  address_line: 'Shop No. 12, Station Road, Gorakhpur, Uttar Pradesh 273001',
  phone: '9876543210', whatsapp: '9876543210',
  email: 'tradecresttechnologies@gmail.com', gstin: '09ABCDE1234F1Z5',
  city: 'Gorakhpur', pincode: '273001',
  settings: { owner_name: 'Ramesh Sharma', licence_holder: 'Ramesh Sharma' }
};
const oldCore = { name: "Vinay Singh's Shop", email: 'tradecresttechnologies@gmail.com' };
const loaded = D.rowsToProfile(profileRow, [], [], oldCore);
ok(loaded.storeName === 'Sharma Medical Store', 'pharmacy name kept, no revert to core');
ok(loaded.premisesAddress.includes('Station Road'), 'premises address kept');
ok(loaded.ownerName === 'Ramesh Sharma' && loaded.phone === '9876543210', 'owner/phone from pharmacy');
ok(loaded.gstin === '09ABCDE1234F1Z5', 'gstin from pharmacy');
const wired = W.profileFromCore(oldCore, { storeName: 'Sharma Medical Store', phone: '' });
ok(wired.storeName === 'Sharma Medical Store', 'profileFromCore never overwrites pharmacy name');
ok(wired.email === 'tradecresttechnologies@gmail.com', 'profileFromCore fills blanks from core');

// --- Pharmacy save -> core shops update ---
const coreUpdates = PS.pharmacyProfileToCoreUpdates({
  storeName: 'Sharma Medical Store', ownerName: 'Ramesh Sharma',
  premisesAddress: 'Shop No. 12, Station Road, Gorakhpur, Uttar Pradesh 273001',
  phone: '9876543210', whatsapp: '9876543210',
  email: 'tradecresttechnologies@gmail.com', gstin: '09abcde1234f1z5'
});
ok(coreUpdates.name === 'Sharma Medical Store', 'core name synced from pharmacy');
ok(coreUpdates.owner_name === 'Ramesh Sharma', 'core owner synced');
ok(coreUpdates.wa === '9876543210' && coreUpdates.phone === '9876543210', 'core phone/wa synced');
ok(coreUpdates.city === 'Gorakhpur' && coreUpdates.pincode === '273001', 'city/pincode parsed from premises');
ok(coreUpdates.gstin === '09ABCDE1234F1Z5', 'core gstin synced uppercase');
const blankCore = PS.pharmacyProfileToCoreUpdates({ storeName: '', phone: '', premisesAddress: '' });
ok(Object.keys(blankCore).length === 0, 'blank pharmacy fields never overwrite core');

// --- Live bug 2: Settings form prefill never blank when data exists ---
const form = PS.coreShopToSettingsForm(oldCore, profileRow);
ok(form.name === 'Sharma Medical Store', 'settings name prefilled from pharmacy');
ok(form.owner === 'Ramesh Sharma', 'settings owner prefilled');
ok(form.phone === '9876543210' && form.wa === '9876543210', 'settings phone/wa prefilled');
ok(form.addr.includes('Station Road'), 'settings address prefilled');
ok(form.city === 'Gorakhpur' && form.pin === '273001', 'settings city/pin prefilled');
ok(form.gstin === '09ABCDE1234F1Z5', 'settings gstin prefilled');
// All categories: core-only shop, correct DB column mapping
const retailForm = PS.coreShopToSettingsForm({
  name: 'Gupta General Store', owner_name: 'Amit Gupta', phone: '9000000001',
  wa: '9000000002', address: 'MG Road', city: 'Lucknow', pincode: '226001',
  gstin: '09XYZ', invoice_prefix: 'GG', invoice_counter: 9
}, null);
ok(retailForm.owner === 'Amit Gupta' && retailForm.addr === 'MG Road', 'retail owner/address columns mapped');
ok(retailForm.pin === '226001' && retailForm.prefix === 'GG' && retailForm.counter === 9, 'retail pin/prefix/counter mapped');
ok(retailForm.wa === '9000000002', 'retail wa column mapped');

// --- Settings save -> core + pharmacy patch, blanks omitted ---
const settingsUpdates = PS.settingsFormToCoreUpdates({
  name: 'Sharma Medical Store', tag: '', owner: 'Ramesh Sharma', phone: '',
  wa: '9876543210', email: '', addr: '', city: 'Gorakhpur', pin: '273001',
  gstin: '09abcde1234f1z5', upi: '', prefix: '', counter: ''
});
ok(!('phone' in settingsUpdates) && !('address' in settingsUpdates), 'blank settings fields omitted, no overwrite');
ok(!('tag' in settingsUpdates) && !('upi' in settingsUpdates), 'blank tag/upi omitted');
ok(settingsUpdates.owner_name === 'Ramesh Sharma' && settingsUpdates.wa === '9876543210', 'settings values mapped to core columns');
const patch = PS.coreUpdatesToPharmacyPatch(settingsUpdates,
  { licence_holder: 'Ramesh Sharma', theme: 'teal', owner_name: 'Old' });
ok(patch.display_name === 'Sharma Medical Store' && patch.legal_name === 'Sharma Medical Store', 'settings name syncs to pharmacy display/legal');
ok(patch.whatsapp === '9876543210' && patch.city === 'Gorakhpur', 'settings wa/city sync to pharmacy');
ok(patch.settings.owner_name === 'Ramesh Sharma', 'settings owner syncs into pharmacy settings');
ok(patch.settings.licence_holder === 'Ramesh Sharma' && patch.settings.theme === 'teal', 'pharmacy settings merged, licence holder kept');
ok(!('phone' in patch), 'blank phone does not patch pharmacy');

// --- Address parsing ---
const parsed = PS.parseAddress('Shop No. 12, Station Road, Gorakhpur, Uttar Pradesh 273001');
ok(parsed.city === 'Gorakhpur' && parsed.pincode === '273001', 'address parse city/pincode');

// --- Wiring in pages/data layer ---
const settings = read('settings.html');
ok(settings.includes('lib/profile-sync.js'), 'settings loads profile-sync');
ok(settings.includes('coreShopToSettingsForm'), 'settings prefill uses merged profile');
ok(settings.includes('refreshShopProfile'), 'settings refreshes fresh shop+pharmacy from DB');
ok(settings.includes('coreUpdatesToPharmacyPatch'), 'settings save syncs pharmacy profile');
ok(settings.includes('settingsFormToCoreUpdates'), 'settings save omits blanks');
const data = read('lib/pharmacy-data.js');
ok(data.includes('pharmacyProfileToCoreUpdates'), 'pharmacy save syncs core shop');
ok(data.includes("from('shops').select('*').eq('id', shopId)"), 'pharmacy load fetches fresh core shop');
const pharmacy = read('pharmacy.html');
ok(pharmacy.includes('lib/profile-sync.js'), 'pharmacy page loads profile-sync before data layer');

console.log('profile-sync: ' + n + ' assertions passed');
