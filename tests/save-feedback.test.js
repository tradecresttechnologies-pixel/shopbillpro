const assert = require('assert');
const fs = require('fs');
const FB = require('../lib/save-feedback.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

// 1. Save-button detection (auto-enhance scope)
['Save Profile', 'Save Purchase and Add Stock', 'Add Medicine', 'Update Stock',
 'Publish Stock Now', 'Apply Stock Update', 'Send to Support', 'Save Bill',
 'Create Booking', 'Collect Payment', 'Confirm Order', 'Record Expense',
 'Submit', 'Upload Stock List'].forEach(t =>
  ok(FB.isSaveButtonText(t), 'save-like: ' + t));
['Print Bill', 'Export CSV', 'Delete Medicine', 'Remove Pharmacist',
 'Clear Cart', 'Search', 'Edit', 'Open Public Page', 'Cancel', 'Logout',
 'Choose File', ''].forEach(t =>
  ok(!FB.isSaveButtonText(t), 'not save-like: ' + (t || '(empty)')));

// 2. Loading labels proper English
ok(FB.loadingLabel('Save Profile') === 'Saving...', 'save label');
ok(FB.loadingLabel('Publish Stock Now') === 'Publishing...', 'publish label');
ok(FB.loadingLabel('Apply Stock Update') === 'Applying...', 'apply label');
ok(FB.loadingLabel('Send to Support') === 'Sending...', 'send label');
ok(FB.loadingLabel('Add Medicine') === 'Adding...', 'add label');

// 3. Helper: toast, loading, double-submit guard, run()
const lib = fs.readFileSync('lib/save-feedback.js', 'utf8');
ok(/function toast\(msg, type, dur\)/.test(lib), 'toast helper exists');
ok(/position:fixed/.test(lib) && /z-index:100000/.test(lib),
   'toast fixed + top layer, visible from any scroll position');
ok(/\.sbp-save-toast\.error/.test(lib), 'error toast style');
ok(/setTimeout\(function \(\) \{[\s\S]{0,200}t\.remove\(\)/.test(lib),
   'toast auto-dismisses');
ok(/btn\.disabled = true/.test(lib) && /sbp-spinner/.test(lib),
   'button disabled + spinner while saving');
ok(/aria-busy/.test(lib), 'aria-busy set while saving');
ok(/if \(isLoading\(btn\)\) return Promise\.resolve\(null\)/.test(lib),
   'run() double-submit guard');
ok(/e\.preventDefault\(\); e\.stopPropagation\(\); return;/.test(lib),
   'auto-enhance blocks second submit/click while loading');
ok(/MutationObserver/.test(lib) && /setTimeout\(finish, 20000\)/.test(lib),
   'completion watched from page reaction, 20s safety restore');
ok(/addEventListener\('submit'/.test(lib) && /addEventListener\('click'/.test(lib),
   'forms and save buttons auto-enhanced');
ok(/Could not save\. /.test(lib), 'run() error toast with reason');

// 4. Pharmacy: specific toasts + in-place refresh after save
const page = fs.readFileSync('pharmacy.html', 'utf8');
ok(/lib\/save-feedback\.js/.test(page), 'pharmacy loads helper');
ok(/'Profile saved — compliance ' \+ P\.complianceChecklist\(state\.profile\)\.score/.test(page),
   'profile toast shows live compliance %');
ok(/Profile saved as draft — some mandatory fields are missing/.test(page),
   'draft profile toast honest');
ok(/Profile saved\. Photo could not be uploaded/.test(page),
   'photo-fail toast keeps profile-saved truth');
ok(/Profile could not be saved\. /.test(page), 'profile error toast');
const profSave = page.slice(page.indexOf('Save profile + licences FIRST'),
                            page.indexOf('function scheduleTag'));
ok(/await reloadLive\(\);[\s\S]{0,120}render\(\);/.test(profSave),
   'profile save re-fetches and re-renders checklist in place');
ok(/'Medicine saved — ' \+ d\.brand/.test(page), 'medicine saved toast');
ok(/Medicine could not be saved\. /.test(page), 'medicine error toast');
ok(/Purchase saved — stock updated/.test(page), 'purchase saved toast');
ok(/Stock updated — ' \+ r\.applied/.test(page), 'AI stock applied toast');
ok(/Last AI import undone — stock reversed/.test(page), 'AI undo toast');
ok(/'Bill ' \+ saleLive\.billNo \+ ' saved — stock updated/.test(page),
   'bill saved toast');
ok(/Inspection entry saved/.test(page), 'inspection saved toast');
ok(/Public stock list published/.test(page), 'publish toast');
ok(/Stock imported — /.test(page), 'CSV import toast');
ok((page.match(/FB\.toast/g) || []).length >= 20,
   'pharmacy toast coverage >=20 points');

// 5. Helper included on main save pages (loading + guard app-wide;
//    those pages keep their existing success toasts)
['billing.html', 'stock.html', 'customers.html', 'settings.html', 'team.html',
 'support.html', 'website-builder.html', 'menu.html', 'rooms.html',
 'bookings.html', 'appointments.html', 'cash-register.html', 'supplier.html',
 'loyalty.html', 'dashboard.html', 'bills.html', 'authorized-users.html',
 'front-desk.html', 'kitchen.html', 'housekeeping.html', 'folio.html',
 'reservations.html', 'marketing.html', 'bill-templates.html'].forEach(f => {
  const src = fs.readFileSync(f, 'utf8');
  ok(/lib\/save-feedback\.js/.test(src), f + ' loads save-feedback helper');
});

console.log('save-feedback: ' + n + ' assertions passed');
