# Bilingual public website (Hindi + English) — deploy

Audit finding: pharmacy-public.html was mostly bilingual; the template
website (Sharma Medical Store live site) translated only 1 line; generic
shop template/public page had no toggle.

## What changed
- New `lib/public-i18n.js`: shared EN/HI dictionary (UI strings only),
  lang resolution (?lang= > saved > English default, Hindi-browser
  suggestion, never forced), inline script for generated static sites.
- Pharmacy template site: every UI string bilingual (hero, badges,
  services, licence/pharmacist labels, stock, search placeholder, chips,
  count, open/closed IST, FAQ, footer disclaimer), EN | हिंदी toggle,
  localStorage `sbp_public_lang`, `?lang=hi` shareable, Hindi title/meta,
  hreflang en/hi/x-default.
- pharmacy-public.html: ?lang=, Hindi suggestion, Hindi title/meta,
  Hindi open-status, Hindi category chips/Form label, hreflang.
- Generic template (builder-generate) + s.html public page: toggle +
  bilingual headings/buttons/footer, hreflang.
- pharmacy-core openStatus: labelHi/shortLabelHi/opensWhen/always.
- AI prompt (client spec + edge function): mandatory bilingual blocks,
  guardrails unchanged. Owner-entered names/address/licence/pharmacist/
  medicine names never translated.

## Deploy (PowerShell, Vinay's PC)
Step 1 test, Step 2 commit+push (commands in chat).
Step 3 (Supabase Dashboard → Edge Functions → generate-ai-website):
paste updated index.ts and Deploy — only affects future AI generation;
template sites work without it. No migration.

## Retest
Website Builder → Push Live (regenerates Sharma site) → open public
page → tap हिंदी: whole page Hindi, licence/pharmacist/medicine names
unchanged → reload stays Hindi → share link with ?lang=hi opens Hindi →
EN back. Screenshot Hindi version.
Note: already-published AI/template HTML only updates after Push Live /
Regenerate; pharmacy-public.html updates immediately on deploy.
SEO honest note: single URL with ?lang= variants + hreflang; no separate
/hi/ path in current architecture.
