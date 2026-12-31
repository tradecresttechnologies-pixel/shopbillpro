# Template i18n placeholder fix

Fixes live Sharma Medical Store site showing `s1t/s1p…`, `q1/a1…`,
dead Hindi toggle, lowercase `closed · opens`.

Root cause: `website-builder.html` never loaded `lib/public-i18n.js`,
so pharmacy-builder captured `I18n = null` at load: service/FAQ text
fell back to raw dictionary keys and the generated page had no Hindi
toggle script at all.

Changes:
- `website-builder.html` loads `lib/public-i18n.js` before
  pharmacy-builder/builder-generate; owner-entered services are passed
  into the pharmacy profile.
- `lib/pharmacy-builder.js` resolves i18n lazily at render time (late
  load still works), real EN fallback text for service/FAQ cards,
  owner services win over pharmacy defaults, placeholder guard
  (`leakedI18nKeys`) in guardrail/validation, repair replaces leaked
  keys with real text, capitalized Closed/Open Now fallback.
- `lib/builder-generate.js` lazy i18n resolve for generic template.
- `tests/template-i18n-placeholder.test.js` (45 assertions).

Deploy order: guardrail-repair patch first (this builds on it), then:
1. Expand zip, run `node tests/template-i18n-placeholder.test.js`
2. Commit + push the 5 files
3. Website Builder → Regenerate Website → Push Live
4. Public page: services/FAQ real text, हिंदी toggle switches whole
   page, `?lang=hi` opens Hindi, header Closed/Open Now capitalized.

No migration, no edge-function redeploy needed for this patch.
