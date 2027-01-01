# Website Photo Grid / Frame Pro — Deploy

Vinay 2027-01-01: "website ka bhi photo grid/frame professional banna hoga".
Stock cards were a large empty gradient with initials. Now photo and
initials tile share one premium uniform frame.

## What changed
- Uniform 4:3 inset rounded frame (mobile 1:1, 2-column compact grid).
- Medicine pack photo `object-fit:contain` on soft gradient backdrop —
  never cropped, drop shadow, hover zoom on desktop.
- Overlay badges: schedule (OTC / Schedule H/H1/X) top-left, In Stock /
  Out of Stock pill top-right (Hindi labels preserved), subcategory pill.
- No-photo tile: glass monogram medallion + icon + subcategory, same frame.
- Equal-height cards: title/generic clamped, MRP footer pinned, dashed divider.
- Applies to template website, pharmacy-public page, generic shop product
  grid, all 8 templates (frame radius per template character) and 4 themes
  (incl. dark). AI prompt updated with the frame spec.
- No migration. Photo flow unchanged (photo-panel patch must be deployed
  first so photoUrl reaches the public snapshot).

## Deploy (PowerShell)
```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-website-photo-grid-pro-v1-patch.zip" -DestinationPath . -Force; node tests/website-photo-grid-pro.test.js; git status --short
```
Expected: 65 pass, 7 files.

```powershell
cd C:\eth_bot\shopbillpro; git add lib/pharmacy-public.css lib/pharmacy-builder.js pharmacy-public.html lib/builder-generate.js lib/template-library.js tests/website-photo-grid-pro.test.js README-DEPLOY-WEBSITE-PHOTO-GRID-PRO.md; git commit -m "Website medicine photo grid premium uniform frame overlay badges equal heights"; git push
```

## Retest
Website Builder Push Live + Pharmacy Public Page Republish Stock ->
public stock grid: Azithromycin photo in premium frame with Schedule H1 +
In Stock badges, baaki medicines monogram tile same frame height, Hindi
toggle, phone par 2-column cards. Screenshot bhejo.
