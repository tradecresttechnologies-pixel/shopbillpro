# Support + Pharmacy Mobile Fix v2 (Premium Grouped Sidebar) — deploy

v1 root causes: (1) support.html was the only drawer page with no drawer
CSS, so the mobile drawer rendered as a scattered strip below content;
it also rendered all nav layouts unconditionally, ignored the user
theme, and the notification banner was light text on light background.
(2) pharmacy.html was the only core-shell page missing fix.css, so
mobile had no proper vertical .sb scroller (side scroll only,
scattered). (3) Duplicate pill nav on pharmacy pages while sidebar
already has everything.

v2 premium sidebar (pharmacy shop only, other categories unchanged):
grouped sidebar — MAIN (Home, Billing POS, Bills, Customers),
PHARMACY (Drug Database, Stock, Pharmacy Purchase, AI Stock Update,
Expiry Alerts, Prescriptions, Registers, Pharmacy Profile, Pharmacy
Public Page), BUSINESS (Reports, Suppliers, Cash Register, Website,
Marketing, WhatsApp), SETTINGS (Team, Authorized Users, Audit Log,
Plans, Loyalty, Settings, Support). Every former pill-nav destination
is in the sidebar; no pill buttons in main area. Premium look: group
headings, icon chips, clear active highlight, hover, clean spacing.
Mobile drawer shows same grouping; bottom nav unchanged. Also fixed:
pharmacy_registers catalog entry was nested inside pharmacy_public
(Registers link was silently missing from catalog).

## Deploy (PowerShell, shopbillpro folder)
1. Expand shopbillpro-support-mobile-fix-v2-patch.zip (NOT v1), then:
   cd C:\eth_bot\shopbillpro; git remote -v
   node tests/support-mobile-fix.test.js   (expect 58 assertions)
   node tests/pharmacy-shell.test.js       (expect 27)
   node tests/support-chat.test.js         (expect 31)
   git status --short                      (expect 8 files)
2. No migration. Commit + push the 8 files.

## Live retest (mobile + tablet + laptop)
- Pharmacy sidebar: 4 group headings, all options in sidebar, active
  item clearly highlighted, vertical scroll smooth, no side scatter.
- Prescriptions / Purchase Entry: no pill buttons on top of main area.
- Registers + Support reachable from sidebar.
- Support desktop: one sidebar only, banner readable, theme matches.
- Support/pharmacy mobile: bottom nav fixed, More opens grouped
  drawer, vertical touch scroll works.
- Retail shop sidebar unchanged (no groups).
