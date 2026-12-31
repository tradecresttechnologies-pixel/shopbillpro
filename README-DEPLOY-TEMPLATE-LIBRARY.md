# ShopBillPro — Website Template Library v1

High-class distinct website layouts the owner chooses by preference
(Vinay, 2026-12-31). AI stays, but template choice is first-class:
template mode is local rendering, never blocked by AI quota/key.

## Templates (8)
| Template | Best for | Layout |
|---|---|---|
| Modern Tech Glass | Pharmacy · Retail · Services | Gradient-mesh hero, glass badges, rounded cards |
| Classic Trust | Pharmacy · Clinic · Wholesale | Licence/pharmacist first, serif headings, flat cards |
| Minimal Clean | Clinic · Salon · Education | White compact hero, airy, shadowless |
| Bold Hero | Restaurant · Retail · Salon | Poster uppercase hero, gallery early |
| Compact Catalog | Pharmacy · Wholesale · Retail | Stock first, slim hero, dense grid |
| Premium Dark | Pharmacy · Tech · Hotel | Dark glass + neon, gallery/stock up front |
| Friendly Neighbourhood | Medical Store · Kirana · Restaurant | Warm, extra-rounded, visit early |
| Luxury Serif | Hotel · Salon · Premium Retail | Centred serif hero, gold accents |

Each template differs in hero, section order, typography, density and
card shape — not just colour. Colour theme picker still works on top.

## Gallery
Website Builder → section 1 → **Website Template Library**: filter chips
(All / Pharmacy / Retail / Restaurant / Dark / Minimal / Luxury), preview
thumbnail cards with name + best-for + description. Tap = live preview
changes instantly (pharmacy and generic). **Save** persists the choice
(`content_json.website_template` + draft + pharmacy profile).
**Push Live** publishes the chosen template (pharmacy regenerates with
fresh stock as before; generic regenerates when the template changed).

## Preserved in every template
Pharmacy licence numbers/holder/premises, pharmacist name/registration/
photo, weekly stock, disclaimer, Hindi/English toggle, IST Open/Closed,
optional medicine/product photos with initials-tile fallback, gallery
carousel, WhatsApp/Call/Directions. No banned claims, no pharmacy
add-to-cart, no placeholder keys (guardrail + tests).

## AI
Chosen template is sent as design direction (`template_id` +
`pharmacy.template` + prompt spec; edge function mirrors the catalog).
Compliance/bilingual/exact-data rules still override layout.

## Deploy
1. Expand patch, `node tests/template-library.test.js` (268 pass).
2. Commit + push the 7 files.
3. Supabase Dashboard → Edge Functions → `generate-ai-website` → paste
   updated `index.ts` → Deploy (AI direction only; template mode works
   without it). No migration.
4. Retest: Builder → Template Library → tap each template, preview
   changes → filter Pharmacy → Save → reload (choice stays) →
   Push Live → public page in chosen layout, Hindi toggle + stock.
