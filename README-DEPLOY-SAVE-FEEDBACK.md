# Save Feedback Fix — Deploy

Problem: after Save, the website felt dead — no loading state, success
message only at the top of the page (invisible when scrolled down, e.g.
at the compliance checklist), manual refresh needed to confirm.

Fix:
- New shared helper `lib/save-feedback.js`: button loading
  (disabled + spinner + "Saving..."), fixed success/error toast visible
  from any scroll position, double-submit guard.
- Pharmacy saves now toast specifically: "Profile saved — compliance
  82%", "Medicine saved — <brand>", "Purchase saved — stock updated",
  "Bill PH-xxxx saved", "Public stock list published", AI stock
  apply/undo, CSV import, inspection entry; errors toast with reason,
  form data retained. Checklist/lists already re-render in place after
  re-fetch — the toast makes it visible.
- Helper auto-enhances save-like buttons/forms on main pages (billing,
  stock, customers, settings, team, support, website builder, menu,
  rooms, bookings, appointments, cash register, supplier, loyalty,
  dashboard, bills, authorized users, front desk, kitchen,
  housekeeping, folio, reservations, marketing, bill templates):
  loading state + double-submit guard; those pages keep their existing
  success toasts. Print/export/delete/edit/search buttons untouched.

No migration. No secrets.

## Deploy (PowerShell, in C:\eth_bot\shopbillpro)
1. Expand zip over the repo.
2. `node tests/save-feedback.test.js` — expect 82 assertions passed.
3. `git status --short` — expect 28 files.
4. Commit + push the 28 files.

## Retest
- Pharmacy Profile: tick pharmacist consent, Save Profile — button
  shows "Saving...", toast "Profile saved — compliance ...%" appears
  even scrolled at the checklist, checklist ticks update in place,
  no manual refresh.
- Double-tap Save quickly — only one save runs.
- Add Medicine / Purchase / Publish — loading + specific toast.
- Settings/Customers/Team save — button loading, existing toast.
