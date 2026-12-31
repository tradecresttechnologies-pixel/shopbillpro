# Website Builder Generate Fix v1

## Problem (live 2026-12-31)
Generate Website → "Generation failed: Edge Function returned a non-2xx
status code". Preview worked; owner was fully blocked, real reason hidden.

## Root cause
1. supabase-js `functions.invoke()` hides the edge function's real error
   body behind the generic non-2xx message; the client only toasted
   `error.message`, never reading `error.context`.
2. No fallback: any AI failure (key missing/invalid, rate limit,
   guardrail rejection, timeout, quota) dead-ended generation.
3. Guardrail false positives: the compliant preview's own FAQ
   ("Can I order medicines online?") and OTC wording ("Everyday care
   without prescription") tripped the forbidden-claim regex — an AI
   draft copying compliant wording could be rejected the same way.
4. Edge function tried only one AI provider; a missing key for that
   provider failed even if the other provider was configured.
5. Builder sent raw subtype slug; edge map missed `medical_store` etc.

## Fix
- Client parses `error.context`, shows plain-English reason + support
  code (ai_key_missing, ai_rate_limited, quota_exhausted,
  pharmacy_guardrail_failed, ...). Generic non-2xx never shown.
- Template fallback: on any AI failure, premium template site is built
  from entered data only (pharmacy: pharmacy-public design, exact
  licence/pharmacist, inline CSS, guardrail re-checked; generic:
  identity/services/gallery template) and recorded, so Push Live works.
  Toast states AI was unavailable + reason.
- Migration 121: `sbp_record_template_website_generation` — records
  template site without burning/blocking on AI quota; owner or
  owner/manager staff. Pre-121, client falls back to AI record RPC.
- Edge function: provider fallback (Claude <-> Groq), 50s timeout,
  structured error code, subtype aliases, pharmacy_data token filled,
  guardrail FAQ/OTC context fix.

## Deploy
Step 1 — PowerShell:
```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-builder-generate-fix-v1-patch.zip" -DestinationPath . -Force; node tests/builder-generate.test.js; git status --short
```
Expected: 47 pass, 8 files.

Step 2 — PowerShell commit + push:
```powershell
cd C:\eth_bot\shopbillpro; git add website-builder.html lib/builder-generate.js lib/pharmacy-builder.js lib/website-builder.js supabase/functions/generate-ai-website/index.ts db/migrations/121_template_website_generation.sql tests/builder-generate.test.js README-DEPLOY-BUILDER-GENERATE.md; git commit -m "Builder generate fix real error reason template fallback provider fallback"; git push
```

Step 3 — Supabase SQL Editor: run
`db/migrations/121_template_website_generation.sql` (idempotent).
App works before this via legacy record RPC, but template generation
then counts against AI quota — run 121.

Step 4 — Supabase Edge Function redeploy (needed for provider
fallback/structured errors; client fix works without it):
Supabase Dashboard → Edge Functions → generate-ai-website → paste
updated `supabase/functions/generate-ai-website/index.ts` → Deploy.
Or CLI: `supabase functions deploy generate-ai-website`
Also verify in Dashboard → Edge Functions → Secrets (or Vault) that
the configured provider key exists: `anthropic_api_key` and/or
`groq_api_key`. Do not paste keys in chat.

## Retest
Website Builder (Sharma Medical Store) → Generate Website.
- AI working: "Website generated! Click Push Live to publish."
- AI failing: toast names the real reason, template site generated,
  Push Live button appears; publish and open public page — licence,
  pharmacist, stock, disclaimer visible.
