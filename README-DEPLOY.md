# ShopBillPro Sprint 1 Patch — Deploy README
Date: 23 Dec 2026. Tickets: SBP-01 discount-before-GST, SBP-02 totals/status,
SBP-03 signup trap, SBP-04 outlet cache isolation.

## Apply
1. Back up your current code folder first (copy whole folder or git commit).
2. Unzip this patch over your code folder, keeping paths. It contains only
   changed/new files. New files: `lib/bill-calc.js`, `lib/sbp-cache.js`,
   `tests/sprint1.test.js`, `db/migrations/106_bills_taxable_item_discount.sql`.
3. Run tests (optional, needs Node): `node tests/sprint1.test.js`
   Expected: `PASS 53 assertions` (count may grow if tests added later).
4. Deploy as usual (Vercel). New lib files are loaded with
   `?v=sprint1-20261223` cache-bust. Service worker is pass-through
   (no caching), so no SW version bump needed; if a browser still shows
   old behaviour, hard-refresh once (Ctrl+Shift+R).

## Database (owner action)
- Run `db/migrations/106_bills_taxable_item_discount.sql` in Supabase SQL
  editor. It adds `bills.taxable_amount` + `bills.item_discount` and
  backfills taxable = grand_total - gst_amount where empty.
- The app also works before the migration: bill insert/update strips the
  new columns and retries if they do not exist yet. Run the migration
  anyway so taxable is stored.
- Historical discounted bills: stored GST/taxable may be wrong (restaurant
  path). Do NOT silently rewrite filed periods — take a CA decision.

## Supabase Auth settings (owner action, SBP-03)
In Supabase Dashboard → Authentication:
1. URL Configuration: Site URL = `https://app.shopbillpro.in`, add redirect
   URLs `https://app.shopbillpro.in/index.html?tab=login` (and localhost
   equivalent if testing locally). Without this, confirmation/reset links
   fall back to Site URL.
2. Password policy: set minimum length 8 (app now enforces 8 in UI).
3. Email confirmation: either keep ON with custom SMTP (default Supabase
   mail is rate-limited and spam-prone — likely cause of lost confirm
   emails) or turn OFF for fastest signup. App now supports both:
   confirmation screen + resend with 60s cooldown if ON.
4. Rotate secrets that were in `.env.production.local` inside the earlier
   code zip, and the admin master password (security ticket SBP-15,
   not in this patch).

## Verify after deploy (test account only)
1. Restaurant: 2 × ₹100 @5% GST, 10% discount → taxable ₹180, GST ₹9
   (CGST ₹4.50 + SGST ₹4.50), total ₹189. Same in POS and manual billing.
2. Pay ₹100 of ₹189 → status Partial, due ₹89 on dashboard, customers,
   bills and reports. Collect ₹89 → Paid everywhere.
3. Signup via shopbillpro.in "Get started" → lands on Create Account.
   Unconfirmed login → confirmation screen with resend button.
4. Switch outlet → dashboard/reports show only that outlet's data.
5. GSTR-1 export for the ₹189 bill → taxable ₹180, rate 5%.

## Rollback
Restore the backed-up files (or previous Vercel deployment). Migration 106
only adds columns; leaving them in place is harmless for old code.
Browser cache: per-shop keys (`sbp_bills_<shopId>` etc.) are additive;
old code reading legacy keys still works for the current outlet.
