# AI quota success-only + stale AI status fix

## Why "AI is not available" kept showing
1. AI failed (provider key 401). The premium template fallback saved
   through the AI record RPC on a DB without migration 121, so every
   template save burned one monthly AI generation (Business 5/month).
   Quota reached zero with zero successful AI generations, then even
   the template fallback was quota-blocked (`quota_exhausted` /
   `monthly_quota_exhausted`).
2. The status line persisted `ai_key_invalid` in localStorage with no
   timestamp, and the fallback-failure path never updated it — so the
   old key error stayed even after the Groq key was fixed.

## Fix
- Template generation NEVER counts quota and is never quota-blocked:
  client saves via template RPC, or directly as owner on pre-121 DBs
  (never the AI RPC); server delegates provider='template' away from
  quota (migration 122).
- Quota increments only when a successful AI generation is recorded.
  Provider/key/quota failures never count.
- Status line = latest attempt only: cleared to "Checking…" at
  Generate start, updated on every outcome, saved with timestamp,
  expires after 24h (legacy no-timestamp saves are treated stale).
  Quota message shows reset date; template stays publishable.
- Admin grant now ADDS bonus generations (works at used=0 and for
  free-plan lifetime lock) instead of decrementing used.

## Deploy
1. PowerShell: expand patch, `node tests/ai-quota-status.test.js`
   (43 pass), commit + push.
2. Supabase SQL Editor: run `db/migrations/122_ai_quota_success_only.sql`
   (idempotent; includes the 121 template recorder, so 121 separately
   is not needed).
3. Supabase Dashboard → Edge Functions → `generate-ai-website`:
   paste updated `supabase/functions/generate-ai-website/index.ts`,
   Deploy. (For quota reset-date detail; client fix works without it.)

## One-time quota reset for the Sharma dummy shop
The dummy shop's counters were burned by template saves, not real AI
successes. Run in Supabase SQL Editor (no secrets involved):

```sql
UPDATE sbp_shop_websites w
SET ai_regenerations_used = 0,
    ai_total_lifetime_gens = 0,
    ai_regen_period_start = NULL,
    updated_at = now()
FROM shops s
WHERE w.shop_id = s.id
  AND s.name = 'Sharma Medical Store';
```

For any other shop, change the name — or use Admin → Websites →
Grant bonus generations (adds bonus, audit-logged).

## Retest
Website Builder → Generate: status first shows "Checking…", then
either "AI connected" (success) or the latest real reason with reset
date on quota. Template website generates + Push Live even when AI
quota is over. Reload: no stale "AI is not available" from old attempts.
