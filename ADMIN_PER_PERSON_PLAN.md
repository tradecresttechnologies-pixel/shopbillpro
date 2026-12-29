# Per-person admin — plan + migration 107 review notes (NOT run)
Date: 2026-12-29 · Phase A preparation only. Master token stays until new login proven.

## Why not run 107 yet
107 (379 lines) does three things at once: creates `admin_users` + `sbp_is_admin()`,
enables RLS on core tables (shops, shop_users, bills family, bill_items), and grants.
Running it blind can lock the live app out of core tables if live `pg_policies`
differ from repo assumptions. It must be reviewed against live policies first,
one table at a time, with rollback ready (header of 107 has disable-RLS rollback).

## Safe sequence (later, with Vinay approval each step)
1. Read-only live check: `pg_policies` + RLS status for shops/shop_users/bills/bill_items/subscriptions/webhook_events/admin_audit_log.
2. Split 107: run ONLY section 1 (admin_users + sbp_is_admin) first — additive, no core-table change.
3. Create Vinay's Supabase Auth admin user, insert into admin_users role=admin, test login on a staging copy of admin pages.
4. Add per-person login path beside master token (dual-run), server RPCs accept either; audit log records person.
5. Enable 2FA (TOTP) for admin_users.
6. Only after 1 week dual-run clean: retire master token (`admin_set_master_token` rotate to random, then remove token RPCs).
7. Core-table RLS sections of 107 separately, one table per deploy, app smoke test after each.

## Lockout safeguards
- Never retire token before step 3 test passes.
- Keep one break-glass: Supabase dashboard SQL access can re-insert admin_users row.
- Direct table reads (webhook_events/admin_audit_log/subscriptions) move to token/person RPCs before RLS tightens, else revenue/audit pages go blank (Phase A now shows banner instead of silent empty).
