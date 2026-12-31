# AI Website Quality Gate — Deploy

Fixes broken AI-generated pharmacy website (2026-12-31 screenshots):
white-on-white hero, generic orange ignoring theme, Book Consultation
CTA, empty Gallery text, invented medicine/wrong MRP, visible
[MISSING: ...], mojibake Hindi compliance block, duplicate
licence/stock, no Hindi toggle, no IST Open/Closed, huge pharmacist
photo.

## What changed
- Quality gate (client `lib/pharmacy-builder.js` + edge mirror):
  mojibake, [MISSING] placeholder, Book Consultation, empty Gallery,
  hero contrast, invented stock / wrong MRP vs snapshot, theme
  colours applied, Hindi toggle present, live Asia/Kolkata
  Open/Closed present, duplicate sections.
- Deterministic repair first: strip mojibake/raw block, directions
  link from address, WhatsApp Enquiry CTA, remove empty Gallery,
  remove invented-stock section, correct wrong MRP, theme override
  style (dark hero + theme colours + photo cap).
- Hindi toggle / IST status are NOT faked: draft still failing after
  repair + one AI repair-retry is NOT recorded/published
  (`pharmacy_quality_failed`); premium template fallback with clear
  toast (`ai_quality_failed`). Broken site never goes live.
- Compliance block: premium styled theme card, compact
  only-missing-pieces injection (no duplicates), pharmacist photo
  140px, Hindi/rupee/middle-dot as \uXXXX escapes (paste-safe).
- Prompt hardening: exact stock medicines/MRPs enumerated, omit
  missing data (never print placeholder), contrast rule, theme hex,
  no consultation CTA, omit empty Gallery, toggle/status mandatory.

## Files (6)
lib/pharmacy-builder.js, lib/builder-generate.js,
supabase/functions/generate-ai-website/index.ts,
tests/ai-website-quality.test.js, tests/guardrail-repair.test.js,
README-DEPLOY-AI-WEBSITE-QUALITY.md

Tests: ai-website-quality 53 pass, full suite 54/54. No migration.

## Deploy
1. PowerShell: expand patch, run
   `node tests/ai-website-quality.test.js`, commit, push.
2. Supabase Dashboard > Edge Functions > `generate-ai-website` >
   Code: Ctrl+A, Delete (editor fully empty), paste updated
   `index.ts` ONCE, Deploy. (Required — gate runs server-side
   before the AI draft is recorded.)
3. Retest: Website Builder > Regenerate Website. Either a clean AI
   site (theme colours, readable hero, Hindi toggle, Closed/Open IST,
   exact stock) or clear toast that AI draft failed quality check and
   premium template was generated instead. Push Live, check public
   page + Hindi toggle. Screenshot.
