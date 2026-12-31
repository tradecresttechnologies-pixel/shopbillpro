# Groq model fix — deploy

Root cause: `llama-3.3-70b-versatile` moved to Groq Enterprise-only
(2026-08-16), so Developer accounts get `model_not_found`.
Source: https://console.groq.com/docs/models (checked 2026-12-31).

Models now:
- Website AI: `openai/gpt-oss-120b` (production), automatic fallback
  `openai/gpt-oss-20b` on model_not_found. Override via Edge Function
  secrets `GROQ_MODEL` / `GROQ_FALLBACK_MODEL`.
- Pharmacy AI Stock vision: `qwen/qwen3.8-27b` (only self-serve Groq
  vision model, Preview). Override `PHARMACY_AI_VISION_MODEL`.
- Legacy generate-website: `openai/gpt-oss-120b` (was retired mixtral).

Deploy:
1. PowerShell: expand patch, `node tests/groq-model.test.js`, commit, push.
2. Supabase Dashboard > Edge Functions: redeploy `generate-ai-website`
   (paste `supabase/functions/generate-ai-website/index.ts`) and
   `pharmacy-ai-stock` (paste its index.ts). Redeploy
   `generate-website` only if that legacy function is still used.
3. No secret change needed (key already works). Optional model
   override secrets above.
4. Retest: Website Builder > Regenerate Website -> AI generated (not
   template toast); AI Stock photo scan reads items.

Owner toast never shows raw provider JSON; support code
`ai_model_unavailable` if a model retires again.
