# Server role-RLS, overall software (migration 118) — deploy

Role gates were screen-only across ShopBillPro. Migration 118 enforces
them in the database for every category with RESTRICTIVE policies that
AND with the existing shop policies (nothing existing is dropped).
Owner always passes. SELECT and anon public reads are untouched.
Missing live tables/columns are skipped with a NOTICE, never half-fail.

## Classification (owner always; M manager, P pharmacist, C cashier,
R receptionist, K kitchen, H housekeeper)
- **M only write:** pharmacy licence/pharmacists/profile/public
  snapshot, team (shop_users), subscriptions/plans, authorized users,
  website builder tables, loyalty config, restaurant tables config,
  room types, folio extras catalog, services/providers/blocks.
- **M+P write, M delete:** pharmacy purchases/items/AI stock/
  inspections/medicines, suppliers.
- **M+C+P+R+K write, M delete:** bills, customers, loyalty points/
  transactions, restaurant/running orders (KOT), table reservations,
  guest orders, hotel bookings/extras, appointments, support tickets.
- **Operational insert, M update/delete:** payments, expenses, stock
  movements, folio payments, audit log (append-only for staff),
  support messages.
- **Special guards:** products staff may change stock_qty only (price/
  name/GST manager+); shops staff may increase invoice_counter only
  (settings/plan owner/manager); pharmacy batches cashier quantity
  decrease only; prescriptions/register insert operational, update
  M+P; bill_items checked through parent bill; rooms status update
  includes housekeeper; viewer can write nothing.
- **Left alone (platform tables, no shop_id):** admin_* , blog/SEO,
  business/macro categories, reserved slugs/redirects, AI prompt
  templates, feature flags, webhook_events, client_error_log,
  sbp_company_details, push_subscriptions, public booking attempts.
  These need a separate platform-admin policy review.

## Deploy (in order)
1. **Supabase SQL Editor** (not PowerShell): run the PRE-CHECK queries
   in the 118 file header — all live tables + policies, shop_users
   roles. Send output for review if anything looks unexpected.
2. **Supabase SQL Editor:** paste whole
   `db/migrations/118_role_rls_overall.sql`, Run. Note any
   `118 skip ...` notices (table/column absent live).
3. **Supabase SQL Editor:** POST-CHECK from file header; expect many
   `r118_*` rows, permissive = false.
4. **PowerShell:** expand zip, `node tests/role-rls-overall.test.js`,
   commit + push (migration record/tests/docs; no app code change).

## Dummy tests (must do, one per role you use)
- Owner: settings, team invite, plan page, publish — OK.
- Cashier: POS bill + UPI/khata collect, stock deduct, invoice number
  increments; product price edit, purchase, team, settings save fail.
- Viewer: dashboard/stock/reports read; any save fails.
- Housekeeper: room status change OK; booking/bill write fails.
- Pharmacist: purchase/AI stock OK; licence/publish fails.
- Restaurant/hotel if used: KOT order, check-in, folio payment OK.
- Void bill with manager PIN: stock returns. Public shop/pharmacy
  page opens without login.

## Rollback
Supabase SQL Editor: `db/migrations/118_role_rls_overall_rollback.sql`
— drops only r118 policies, guard triggers and helper functions.

## Honest limits
- Authorized PIN users act inside the session role; server sees the
  session, PIN checks stay in existing RPCs.
- Platform tables above are not role-restricted by 118.
- Auto-publish (pharmacy) now needs owner/manager session.
