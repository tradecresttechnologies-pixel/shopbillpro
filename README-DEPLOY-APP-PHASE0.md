# Deploy — ShopBillPro App Phase 0 Security Patch (28 Dec 2026)

Patch: `shopbillpro-app-phase0-patch.zip` (changed files only, no .env/secrets).
PC folder: `C:\eth_bot\shopbillpro`. Never `git add -A`. Never share secrets in chat.

## Step 0 — BEFORE deploying: Supabase admin token (Vinay only, 2 minutes)
Admin login now checks ONLY the server. If the master token is not set in
Supabase, admin login will refuse everyone after deploy.
1. Supabase Dashboard → SQL Editor.
2. Run: `SELECT admin_set_master_token('<your new strong admin password>');`
   (type the password only there — never in chat, never in code.)
3. If this function errors as missing, STOP and tell Muse — do not deploy
   admin-auth.js until the RPC exists.

## Step 1 — Apply patch on PC (PowerShell, one line at a time)
```powershell
cd C:\eth_bot\shopbillpro
```
```powershell
Expand-Archive -Path "$HOME\Downloads\shopbillpro-app-phase0-patch.zip" -DestinationPath "C:\eth_bot\shopbillpro" -Force
```
```powershell
git status --short
```
Check: about 21 files, NO `.env` / secret / credentials lines. If any appear, stop.

## Step 2 — Run tests on PC
```powershell
node tests\sprint1.test.js; node tests\phase0-xss.test.js; node tests\phase0-security.test.js
```
Expected: PASS 53, 38 assertions, PASS 15.

## Step 3 — Commit + push (Vercel auto-deploys)
```powershell
git add admin-auth.js billing.html bills.html customers.html dashboard.html index.html marketing.html menu.html pos-admin.html reports.html settings.html stock.html subscription.html team.html upgrade-popup.js lib/sidebar-engine.js lib/sbp-escape.js db/migrations/107_phase0_rls_admin.sql tests/phase0-xss.test.js tests/phase0-security.test.js README-DEPLOY-APP-PHASE0.md
```
```powershell
git commit -m "Phase 0 security: admin fail-closed, XSS escaping, outlet products cache, plan truth"
```
```powershell
git push
```

## Step 4 — Live smoke test (test account, 10 minutes)
1. Admin login with the Step 0 password → must open. Wrong password → refused.
2. Create customer named `<script>alert(1)</script>` → shows as plain text,
   no alert, on dashboard/customers/bills.
3. ₹189 test: bill 2 × ₹100, GST 5%, discount 10% → taxable ₹180, GST ₹9,
   total ₹189. Pay ₹100 → status Partial, due ₹89. Collect ₹89 → Paid.
4. Switch outlet → products list must change to that outlet's products.
5. Subscription page: Free 100 bills/month, Pro ₹99, Business ₹499,
   no setup fee line visible.
6. Signup with a fresh email → confirmation screen in English, resend works.

## Step 5 — RLS migration 107 (separate, careful — not same day as deploy)
File: `db/migrations/107_phase0_rls_admin.sql`. Do NOT run blindly.
1. First save current state: run the `pg_policies` query in the file header,
   send output to Muse for review.
2. Run on staging/branch first if available.
3. Run in SQL Editor, read NOTICEs (skipped tables), run verification queries
   in header, smoke-test two owner accounts + team invite + public shop page.
4. Rollback SQL is in the file header.

## Vinay-only tasks (no values in chat)
- [ ] Rotate every secret that was in the old `.env.production.local` zip
      (Supabase service-role key if present, Razorpay secret, AI provider
      keys, Vercel token, SMTP password — whichever were in that file).
- [ ] Set/rotate admin master token (Step 0 above).
- [ ] Supabase Auth settings: redirect allowlist includes app domain,
      password minimum 8, custom SMTP or email confirmation decision.
- [ ] Send `pg_policies` output for RLS cleanup review.
- [ ] Live ₹189 test result (Step 4.3).
- [ ] Decisions: site/pricing paid add-ons vs no-setup-fee; yearly prices;
      Hindi toggle app-wide vs English-only.
