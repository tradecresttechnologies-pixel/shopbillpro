# ShopBillPro Pharmacy Vertical + AI Website Builder — Deploy Guide

Live was NOT touched by this build. Everything below is for Vinay to apply.
This v3 patch replaces the earlier pharmacy patches (v1/v2) — apply only v3.
If v2 was already extracted on the PC but not committed, extracting v3 over it
is safe: same files plus the AI builder upgrade.

## What is in the patch (19 files)
Pharmacy vertical:
- `pharmacy.html` — premium pharmacy dashboard (Dashboard, Profile and Compliance,
  Medicines and Batches, Purchase Entry, Pharmacy Billing, Registers, Public Website)
- `pharmacy-public.html` — premium public website (sticky Call/WhatsApp/Directions bar,
  Open Now status, trust badges, licence strip, services, pharmacist card, licence
  details, searchable weekly stock with filter chips, store info, FAQ, Hindi/English toggle)
- `lib/pharmacy-public.css` — premium public website design (mobile card stock list)
- `lib/pharmacy-core.js` — compliance logic (validation, FEFO, MRP/schedule guards,
  public snapshot, CSV import, weekly stale check)
- `lib/pharmacy.css` — premium dashboard UI
- `lib/shop-type-wizard.js` — Healthcare includes Medical Store / Pharmacy subtypes
- `lib/sidebar-engine.js` — pharmacy types + menu links to pharmacy.html sections
- `db/migrations/108_pharmacy_vertical.sql` — additive DB schema (separate step, below)

AI Website Builder upgrade:
- `website-builder.html` — when business type is Medical Store / Pharmacy
  (retail / hospital / wholesale / retail+wholesale / Jan Aushadhi), a mandatory
  "Pharmacy Licence & Pharmacist" section appears: licence Form 20/21
  (+20B/21B wholesale, +20F Schedule X), holder, premises, pharmacist
  name/registration/qualification/photo/consent, owner, hours, phone/WhatsApp,
  maps link, home-delivery-enquiry toggle, theme colour (teal/navy/green/blue),
  weekly stock source (billing snapshot / CSV / manual), compliance completeness
  meter with missing-field list, and premium preview. Generate and Push Live are
  blocked until mandatory licence/pharmacist fields are complete.
- `lib/pharmacy-builder.js` — builder pharmacy logic: subtype mapping, validation,
  completeness, AI prompt guardrails (AI never invents licence/pharmacist/claims,
  no online medicine sale, no government/FSDA approval claim, retail hides
  PTR/PTC, hospital shows), SEO Pharmacy schema, premium preview rendering.
- `lib/sector-taxonomy.js` — Healthcare pharmacy subtypes (105 subtypes total),
  hero CTA "Check Medicine Stock", licence/pharmacist/stock sections.
- `lib/website-builder.js` — pharmacy vertical spec for AI generation.
- `supabase/functions/generate-ai-website/index.ts` — server-side mandatory-field
  check before AI spend, strict pharmacy spec appended to the prompt, generated
  HTML guardrail (exact licence/registration must appear; forbidden claims and
  retail PTR/PTC rejected). Deploy this edge function separately (Step 5).
- `supabase/functions/_shared/shop-seo.ts` + `supabase/functions/shop-page/index.ts`
  — Pharmacy schema JSON-LD with licence identifiers, pharmacist and hours;
  pharmacy title/description templates. Deploy shop-page separately (Step 5).

Tests and guide:
- `tests/pharmacy.test.js`, `tests/pharmacy-builder.test.js`, `tests/builder-taxonomy.test.js`
- `README-DEPLOY-PHARMACY.md` (this file, at repo root after applying)

## Demo mode (works immediately, no database)
- `pharmacy.html` — labelled demo data in the browser (localStorage).
- `website-builder.html?demo=pharmacy` — seeded pharmacy builder form with
  compliance meter and premium live preview, no login needed.

## Step 1 — Apply patch (PowerShell, in C:\eth_bot\shopbillpro)
Only the command inside the block is to be pasted:

```
cd C:\eth_bot\shopbillpro; $zip = Get-ChildItem "$HOME\Downloads" -Filter "shopbillpro-pharmacy-v3-patch.zip" | Sort-Object LastWriteTime -Descending | Select-Object -First 1; Expand-Archive $zip.FullName -DestinationPath . -Force; git status --short
```

Expected: 19 changed/new files listed, no `.env` file.

## Step 2 — Run tests (PowerShell, same folder)
```
node tests/pharmacy.test.js; node tests/pharmacy-builder.test.js; node tests/builder-taxonomy.test.js; node tests/builder-themes.test.js; node tests/builder-seo.test.js
```
Expected: pharmacy 48, pharmacy-builder 61, taxonomy 988 (105 subtypes),
themes 273, seo 78 assertions passed.

## Step 3 — Commit and push (PowerShell, same folder)
```
git add pharmacy.html pharmacy-public.html website-builder.html lib/pharmacy-core.js lib/pharmacy-builder.js lib/pharmacy.css lib/pharmacy-public.css lib/shop-type-wizard.js lib/sector-taxonomy.js lib/sidebar-engine.js lib/website-builder.js supabase/functions/generate-ai-website/index.ts supabase/functions/_shared/shop-seo.ts supabase/functions/shop-page/index.ts db/migrations/108_pharmacy_vertical.sql tests/pharmacy.test.js tests/pharmacy-builder.test.js tests/builder-taxonomy.test.js README-DEPLOY-PHARMACY.md; git commit -m "Pharmacy vertical + AI website builder compliance"; git push
```

## Step 4 — Database migration (SEPARATE step, Supabase SQL Editor)
Do not run blindly. First review live `pg_policies` for `pharmacy_%` tables
(query is at the top of the SQL file), then run
`db/migrations/108_pharmacy_vertical.sql` in the Supabase SQL Editor.
It is additive only (11 new tables + RLS). Confirm back after it runs.

## Step 5 — Edge functions (SEPARATE step, Supabase Dashboard)
Deploy `generate-ai-website` and `shop-page` (with `_shared/shop-seo.ts`) from
the Supabase Dashboard so the AI guardrails and Pharmacy SEO schema go live.
Until then the builder still blocks incomplete pharmacy sites in the browser,
but server-side AI checks are not active. The parked `shop-sitemap` deploy is
still pending from earlier.

## Still needed after deploy (not in this patch)
- Wire pharmacy.html data layer to Supabase tables (currently demo localStorage)
- Pharmacist photo upload storage (builder takes a photo URL for now)
- Server module profile must return pharmacy menu codes as active for sidebar links
- Confirm exact UP FSDA order wording with the Drug Inspector before marketing claims.
  Never claim FSDA/government approval.
