# Admin Phase C+D — deploy (SQL first)

Phase C: Shop 360 drawer + timeline, support-action audit, refunds/dunning,
server feature flags with rollout %, health alerts.
Phase D: server pagination, metrics history (real sparkline) + 60s cache,
admin RPC rate limit. Per-person admin dual-run. Push structure.

## Step 1 — SQL (Supabase SQL Editor)
Paste and run `db/migrations/112_admin_phase_cd.sql`.
Additive only. It does NOT retire the master token and does NOT touch
core-table RLS (migration 107 remains separate, reviewed one table at a time).
It backfills 60 days of metrics history from real `created_at` dates.

PowerShell copy helper (run in `C:\eth_bot\shopbillpro` after extracting):
```powershell
Get-Content db\migrations\112_admin_phase_cd.sql -Raw | Set-Clipboard
```

## Step 2 — App code (PowerShell)
```powershell
Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-admin-cd-v1-patch.zip" -DestinationPath C:\eth_bot\shopbillpro -Force; cd C:\eth_bot\shopbillpro; node tests/admin-cd.test.js; git add -A; git commit -m "Admin Phase C+D operations"; git push
```

## Step 3 — Live check
1. Open `app.shopbillpro.in/admin-operations` — alerts, trend, shops paging.
2. Users page → Shop 360 drawer opens; timeline shows audited actions.
3. Create a feature flag at 10% rollout; check `get_feature_flag` behaviour.
4. Billing: refund request → approve → (gateway refund) → mark processed
   with gateway reference. The panel records; it does not move money.
5. Phone: drawer full-screen, panels stack, bottom nav still works.

## Per-person admin (dual-run, do not rush)
1. Supabase Dashboard → Authentication → Add user (person's email, strong password).
2. Copy that user's UUID into Operations → Per-person admin → Save (role admin/support/viewer).
3. That person logs in via Supabase Auth and enrols TOTP 2FA (Auth MFA).
4. Run dual-run one week. Only then retire the master token (separate approval).
Break-glass: Supabase SQL Editor can always re-insert an `admin_users` row.

## Push notifications (honest state)
Subscriptions + VAPID **public** key storage are live. Sending is NOT
connected: deploy `supabase/functions/admin-push-send` with
`VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` in edge-function
secrets and add web-push sending. Private key never goes in DB/client/chat.
Generate a VAPID pair with any standard tool (e.g. `npx web-push generate-vapid-keys`)
on your own machine; paste only the public key in Operations → Push.

## Daily snapshot
Schedule `admin_snapshot_metrics` once a day (pg_cron or Supabase scheduled
function) so history stays current. Until then, Operations → Snapshot today.

## Rollback
Drop functions: admin_log_action, admin_list_actions, admin_list_flags,
admin_set_flag, get_feature_flag, admin_billing_overview, admin_create_refund,
admin_set_refund_status, admin_shop_360, admin_list_shops_page,
admin_snapshot_metrics, admin_metrics_history, admin_metrics_cached,
admin_health_alerts, admin_list_admin_users, admin_upsert_admin_user,
admin_push_status, admin_set_vapid_public, admin_save_push_subscription,
admin_cd_gate, admin_rate_ok, admin_actor_ok, admin_actor_label.
Drop tables: admin_action_log, feature_flags, admin_refunds,
admin_metrics_daily, admin_metrics_cache, admin_rpc_hits,
admin_push_config, admin_push_subscriptions.
Keep `admin_users`/`sbp_is_admin` if per-person login is in use.
