# POS Mode switch fix
Root cause: save-feedback script tag was inserted inside the main inline
script (before a template-literal </body>) in billing/bills/bookings,
ending the script early — switchMode() never defined, POS tab dead.
Fix: tag moved to real end of body on all 3 pages; ?mode=pos opens POS
immediately; POS render errors cannot kill tab switching.
Deploy: expand zip, node tests/pos-mode.test.js (21 pass), commit 5 files, push.
Retest: Billing POS opens POS grid with medicines; Manual/POS tabs switch both ways.
