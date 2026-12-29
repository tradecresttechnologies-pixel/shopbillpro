# ShopBillPro Pharmacy Complete — Deploy (v1)

Patch: `shopbillpro-pharmacy-complete-v1-patch.zip` — **9 files**.
Key new file to look for after unzip: `db/migrations/115_pharmacy_complete.sql`
(also new: `tests/pharmacy-complete.test.js`).

What it completes: private prescription image upload, repeat-count
enforcement, reminders (in-app + WhatsApp-to-self + push to own devices),
auto-publish weekly stock (owner toggle, default OFF), Inspection Book
(Form 35), DPCO price list (owner-entered only), cold-chain surfacing,
multiple pharmacists with primary selection, test-shop sitemap exclusion.

No claim of FSDA/government approval anywhere. Verify current UP
requirements with your Drug Inspector before marketing.

## Step 1 — Supabase SQL Editor (NOT PowerShell)
1. First review live policies (read-only):
   `SELECT tablename, policyname, roles, cmd FROM pg_policies WHERE schemaname='public' AND tablename LIKE 'pharmacy\_%' ORDER BY tablename, policyname;`
2. Open `db/migrations/115_pharmacy_complete.sql`, paste the whole file
   into Supabase Dashboard → SQL Editor, Run. It is idempotent.
3. Run the verify queries at the end of that file. Confirm:
   - new columns exist,
   - bucket `pharmacy-prescriptions-private` exists with `public = false`,
   - `p_rx_images_*` policies exist for `authenticated` only.
   If the storage part reports the schema was not found, create the bucket
   manually in Dashboard → Storage: name `pharmacy-prescriptions-private`,
   **Private** (public OFF), then re-run migration 115 for policies.
4. Screenshot/text of verify output bhejo — phir Step 2.

## Step 2 — Edge functions (Supabase Dashboard → Edge Functions)
Redeploy these two functions with the patched code (paste file contents):
- `push-send` (adds owner-checked `pharmacy_reminder` action)
- `shop-sitemap` (excludes test/demo/audit/delete shop slugs)
Secrets stay as already set. Do not paste any key in chat.

## Step 3 — PowerShell (your PC, repo folder)
Apply zip from Downloads, run tests FIRST, then commit explicit files only.
One copy-paste line is given in chat. Expected: all pharmacy tests pass,
including `pharmacy-complete: 77 assertions passed`.
Check `git status` shows exactly the 9 patch files before push.
Never `git add -A` (a stray secret file must not ride into the commit).

## Step 4 — Live retest after Vercel deploy (app.shopbillpro.in)
1. Pharmacy → Profile: add a second pharmacist, mark primary, save, reload — both stay.
2. Drug Database: add medicine with DPCO ceiling + Cold Chain tick; filters work.
3. Pharmacy Billing: Schedule H medicine, repeat limit 1, already dispensed 1 → blocked.
   Then limit 3 / used 1 / repeat allowed → bill saves; attach a prescription image.
4. Prescriptions: View Image opens (signed link). Open the same link logged
   out / after 5 minutes — must NOT open. Public page must not show it.
5. Registers: add Form 35 inspection entry, reload, export CSV.
6. Dashboard: Reminders card, WhatsApp-to-self link, push to own device
   (notifications must be enabled in Settings first).
7. Public Website: DPCO list preview; turn Auto-Publish ON in Profile,
   publish, check public page shows DPCO section + cold-chain tag +
   consenting pharmacists. Turn OFF again if not wanted.
8. Sitemap: after edge redeploy + cache (up to 1 hour), test shops gone
   from app.shopbillpro.in/sitemap-shops.xml. Then resubmit app sitemap
   in Search Console yourself (no trailing slash).

## Honest limits
- Auto-publish runs when the owner opens the pharmacy app (day 5+).
  There is no server cron; if nobody opens the app for 2 weeks, the
  public list goes stale and reminders show it.
- DPCO prices are only as correct as what the owner enters from the
  official DPCO/NPPA list. The app never invents a ceiling price.
- Repeat counting uses billing history in this shop (same patient +
  prescriber + prescription date + medicine) plus the manually entered
  count, whichever is higher. Dispensing at another shop is not visible.
- FSDA order verification is with the Drug Inspector, not code.
