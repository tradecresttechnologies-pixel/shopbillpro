# Premium Website Themes + Optional Product Photos — Deploy

Premium modern-tech public website: 4 themes, optional medicine/product
photos, gallery carousel. Photo is OPTIONAL everywhere — no photo shows
a premium initials tile, never a fake medicine photo or broken image.

## Themes (Website Builder → Pharmacy section → Premium website theme)
- **Teal Medical** — calm clinical teal (default)
- **Midnight Tech** — dark glass + neon cyan
- **Emerald Fresh** — fresh green premium
- **Royal Indigo** — indigo + violet glow

Tap a theme card: live preview updates immediately. Save keeps the
choice. Old choices (Teal/Navy/Green/Blue) map automatically.
Design: gradient-mesh hero with grid/glow, sticky glass header, glass
trust badges, rounded premium cards, scroll-reveal motion, lazy images.
Licence/pharmacist blocks, stock, Hindi/English toggle and IST
Open/Closed status work in every theme. No add-to-cart for pharmacy.

## Medicine photo (optional) — exact screens
1. Sidebar → **Drug Database**
2. Find the medicine → **Website Photo (optional)** column → **Add photo**
   (phone photo is compressed automatically, ~900px / 220KB)
3. Toast confirms save → **Pharmacy Public Page → Republish Stock Now**
   (or Website Builder → Push Live) so the photo appears on the website
4. **Remove** button takes the photo off; the initials tile returns

Generic shops: product/service photo_url (if present) shows on the
product card; without it, an initials tile shows. Gallery photos
(Website Builder → Gallery, max 6) show as a swipe carousel; with no
gallery photos the gradient hero art shows instead.

## Deploy
Step 1 — PowerShell:
```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-premium-website-themes-v1-patch.zip" -DestinationPath . -Force; node tests/premium-website-themes.test.js; git status --short
```
Expected: **111 pass**, 17 files.

Step 2 — PowerShell commit + push:
```powershell
cd C:\eth_bot\shopbillpro; git add lib/pharmacy-builder.js lib/pharmacy-public.css lib/pharmacy-core.js lib/pharmacy-data.js lib/builder-generate.js lib/public-i18n.js pharmacy.html pharmacy-public.html website-builder.html supabase/functions/generate-ai-website/index.ts db/migrations/123_medicine_photo_url.sql tests/premium-website-themes.test.js tests/bilingual-website.test.js tests/csv-schedule.test.js tests/pharmacy-builder.test.js tests/template-i18n-placeholder.test.js README-DEPLOY-PREMIUM-WEBSITE-THEMES.md; git commit -m "Premium website themes optional medicine product photos gallery carousel"; git push
```

Step 3 — Supabase SQL Editor: run
`db/migrations/123_medicine_photo_url.sql` (idempotent, safe twice).
Copy from PowerShell:
```powershell
cd C:\eth_bot\shopbillpro; Get-Content db\migrations\123_medicine_photo_url.sql -Raw | Set-Clipboard
```
Without migration 123 the website still works with initials tiles;
photo save will ask to run the migration.

Step 4 — Supabase Dashboard → Edge Functions → `generate-ai-website`
→ Code tab: paste updated `index.ts` → Deploy (AI prompt theme/photo
rules; template site works without this).

## Retest
1. Website Builder → tap each theme → preview changes live → Save
2. Drug Database → add photo to 1 medicine, leave others without
3. Pharmacy Public Page → Republish Stock → Open Public Page:
   photo card + initials-tile cards side by side, search/filter works
4. Hindi toggle + Closed/Open IST status in the chosen theme
5. Phone view: 2-column cards, gallery swipe, no side cut
