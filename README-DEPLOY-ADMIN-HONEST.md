# Admin Honest Numbers v1 — real data, no fake metrics

Patch: shopbillpro-admin-honest-v1-patch.zip (12 files)

## Step 1 — SQL FIRST (Supabase SQL Editor)
Run `db/migrations/111_admin_health_error_log.sql` (from the zip) in the
Supabase SQL Editor. It is additive only:
- `client_error_log` table (RLS on, no direct access)
- `log_client_error(...)` — guarded browser-error insert (de-dupe + cap)
- `admin_health(p_token)` — real counts: shops, users, bills today,
  subscription revenue/MRR, support unread/open, webhook errors,
  audit actions, client errors, DB size/uptime/cache-hit/sessions
- `admin_client_errors(p_token, p_limit)` — recent browser errors

If the code deploys before the SQL, admin-technical.html still works:
it shows basic real probes plus a yellow "Migration 111 not run yet" note.

## Step 2 — Deploy code (PowerShell)
```powershell
Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-admin-honest-v1-patch.zip" -DestinationPath C:\eth_bot\shopbillpro -Force; cd C:\eth_bot\shopbillpro; node tests/admin-honest.test.js; node tests/admin-design.test.js; node tests/admin-shell.test.js; node tests/support-chat.test.js; git add -A; git commit -m "Admin honest numbers: real health RPC, error log, remove fake metrics"; git push
```

## Step 3 — Verify live (app.shopbillpro.in, admin login)
1. Tech Health: real shops/users/bills today/revenue/MRR/support unread,
   DB size/uptime/cache/sessions, webhook + client error counts.
2. Only Website Uptime, Requests/min, Hosting deploy status and
   Failed DB Queries say "— Not connected yet" (no source exists for them).
3. Dashboard KPI cards have no decorative sparkline.
4. Support Inbox still works (unchanged).
5. Client errors: open dashboard, then Tech Health → Recent Client
   Errors fills only when a real browser error happens.

## Rollback
Code: revert the commit. SQL (only if needed):
`DROP FUNCTION admin_health(text), admin_client_errors(text,int), log_client_error(text,text,text,text,text,uuid,text); DROP TABLE client_error_log;`
