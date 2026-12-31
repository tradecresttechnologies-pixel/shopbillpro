# Guardrail Repair v1 — AI draft repair instead of reject

Problem: Groq gpt-oss-120b generated a draft, server rejected it whole
(`pharmacy_guardrail_failed`) for missing licence/pharmacist details or a
banned claim, owner got template fallback every time.

Fix (compliance NOT weakened — final HTML must pass the same checks):
1. Banned-claim sentences/elements stripped (online sale, prescription-free,
   government/FSDA approval, retail PTR/PTC). Compliant negated/FAQ/OTC
   wording ("Can I order medicines online? No… enquiry only", "OTC without
   a prescription", "not an online medicine store") no longer false-positives.
2. Deterministic compliance block injected before `</body>` when mandatory
   details are missing: licence holder, premises, exact licence form/number/
   validity, pharmacist name/qualification/registration/photo (consent only),
   phone/hours, weekly stock list (or weekly placeholder), EN+HI disclaimer.
   Built only from owner-entered data — nothing invented.
3. Re-check; if still failing, ONE model repair-retry with the specific
   failed checks as feedback, then strip+inject+re-check again.
4. Which guardrail fired is logged server-side:
   `[guardrail] stage=initial|repair-retry codes=… repaired=… remaining=…`
   Response includes `guardrail_repaired` codes. Owner sees plain English only.
5. Template fallback only if repair + retry still fail.

Files (5): lib/pharmacy-builder.js, lib/builder-generate.js,
supabase/functions/generate-ai-website/index.ts,
tests/guardrail-repair.test.js, README-DEPLOY-GUARDRAIL-REPAIR.md
Tests: guardrail-repair 37 pass, full suite 49/49. No migration.

Deploy:
1. PowerShell expand + test, commit + push (commands given in chat).
2. Supabase Dashboard > Edge Functions > generate-ai-website > Code:
   paste updated index.ts, Deploy. (Required — repair runs server-side.)
3. Retest: Website Builder > Regenerate Website. Expect AI-generated site
   (not template toast), status "AI connected", licence/pharmacist/stock
   visible on the page. Push Live, check Hindi toggle + stock.
