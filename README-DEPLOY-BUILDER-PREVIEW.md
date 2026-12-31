# Builder Live Preview fix + AI status line — deploy

**Root cause:** after Generate, the preview iframe was pointed at
`/s/<slug>`, which was served with CSP `frame-ancestors 'none'` —
the browser refused to frame it even inside our own Website Builder,
leaving a grey broken box. The earlier pharmacy preview worked
because it used `srcdoc`.

**Fix (6 files, no migration):**
- `vercel.json` — `/s/:slug` CSP now `frame-ancestors 'self'`
  (our builder can frame it; external sites still cannot).
- `lib/builder-preview.js` (new) — preview planning: srcdoc-first
  (just-generated HTML, then saved draft HTML), `/s/` fallback,
  opposite iframe attribute always cleared, blocked-frame detection,
  owner-safe AI status (no provider/key details, support code kept).
- `website-builder.html` — instant preview after Generate/Push Live,
  saved-draft srcdoc preview on reopen, blocked-preview fallback
  message + Open in new tab, AI status line in the Generate card
  (connected / contact support / template mode), desktop/mobile
  toggle unchanged.
- `supabase/functions/generate-ai-website/index.ts` — a fresh Edge
  Function Secret now wins over a stale Vault key, so rotating the
  key in the Dashboard actually takes effect.
- `tests/builder-preview.test.js` (new, 63 assertions).

## Deploy

Step 1 — PowerShell:
```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-builder-preview-fix-v1-patch.zip" -DestinationPath . -Force; node tests/builder-preview.test.js; git status --short
```
Expected: **63 pass**, 6 files.

Step 2 — PowerShell commit + push:
```powershell
cd C:\eth_bot\shopbillpro; git add website-builder.html lib/builder-preview.js vercel.json supabase/functions/generate-ai-website/index.ts tests/builder-preview.test.js README-DEPLOY-BUILDER-PREVIEW.md; git commit -m "Builder preview srcdoc first frame ancestors self AI status line"; git push
```

Step 3 — Supabase Dashboard (AI key rotation; key NEVER in chat):
1. First revoke the old Groq key in the Groq console and create a
   new one. Do not paste it in chat or PowerShell.
2. Supabase Dashboard → **Edge Functions** → **Secrets** → add/update
   secret named exactly `GROQ_API_KEY` with the new key → Save.
   (This fresh secret now overrides the stale Vault `groq_api_key`.)
3. Supabase Dashboard → **Edge Functions** → `generate-ai-website` →
   replace the code with the repo file
   `supabase/functions/generate-ai-website/index.ts` → **Deploy**.

## Retest
Website Builder refresh (Ctrl+Shift+R) → Live Preview shows the
Sharma Medical Store site immediately (not grey) → desktop/mobile
toggle both render → Generate Website: AI status line shows
"AI connected" (after Step 3) or the contact-support/template-mode
line with support code → Push Live → preview still renders →
Open in new tab opens the public page.
