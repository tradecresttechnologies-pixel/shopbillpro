# ShopBillPro Pharmacy v5 — Real Data Wiring Deploy Guide

Prerequisite state (already done by Vinay on 2026-12-29): commit `6876ddb`
live on app.shopbillpro.in, migration `108_pharmacy_vertical.sql` run
(11 `pharmacy_*` tables verified), edge functions `generate-ai-website`,
`shop-page`, `shop-sitemap` deployed from the Supabase Dashboard.

This v5 patch wires the pharmacy screens to those real tables. Before v5,
`pharmacy.html` was demo/localStorage only.

## What is in the patch (6 files)
- `lib/pharmacy-data.js` — NEW data layer: session/shop detection, DB row
  mapping, load/save profile+licences+pharmacist, medicines/batches, CSV
  import, purchase+stock, POS sale (prescription + sales register + FEFO
  batch deduction), publish snapshot+log, public snapshot load by
  `?shop=<shop_id>` or `?slug=<slug>`, pharmacist photo upload.
- `pharmacy.html` — live mode when logged in with a shop (badge shows
  "Live mode"); demo only with `?demo=1` or no session/shop (badge shows
  "Demo mode"). Database errors are shown, never replaced with fake data.
  Pharmacist photo upload field added to Profile.
- `pharmacy-public.html` — loads the published snapshot from Supabase
  (anon, published only) via `?shop=<shop_id>` or `?slug=<slug>`;
  "Store page not published yet" otherwise. Demo seed only with `?demo=1`.
- `website-builder.html` — pharmacy form prefills from the database profile
  and published snapshot; pharmacist photo upload added; old demo
  localStorage fallback removed from the real flow.
- `tests/pharmacy-data.test.js` — mapping/mode/publish/privacy tests plus
  mocked-Supabase live flows (58 assertions).
- `README-DEPLOY-PHARMACY.md` — this file.

Mapping notes: fields with no migration-108 column (licence holder, owner,
maps link, theme, Schedule X flag, pharmacist photo/consent) are stored in
`pharmacy_profiles.settings`. PTR is stored as batch `purchase_price`, PTC
as medicine `selling_price`. Public snapshot payload contains only
public-safe profile + stock rows — never patient/prescription data; retail
rows carry no PTR/PTC.

## Step 1 — Apply patch (PowerShell, in C:\eth_bot\shopbillpro)
Only the command inside the block is to be pasted:

```
cd C:\eth_bot\shopbillpro; $zip = Get-ChildItem "$HOME\Downloads" -Filter "shopbillpro-pharmacy-v5-patch.zip" | Sort-Object LastWriteTime -Descending | Select-Object -First 1; $zip.FullName; Expand-Archive $zip.FullName -DestinationPath . -Force; git status --short
```

Expected: 6 changed/new files listed (`lib/pharmacy-data.js` is the key new
file), no `.env` file.

## Step 2 — Run tests (PowerShell, same folder)
```
node tests/pharmacy-data.test.js; node tests/pharmacy.test.js; node tests/pharmacy-builder.test.js; node tests/builder-taxonomy.test.js; node tests/builder-themes.test.js; node tests/builder-seo.test.js
```
Expected: pharmacy-data 45 + async 58 total, pharmacy 48, pharmacy-builder
61, taxonomy 988, themes 273, seo 78 assertions passed.

## Step 3 — Commit and push (PowerShell, same folder)
```
git add lib/pharmacy-data.js pharmacy.html pharmacy-public.html website-builder.html tests/pharmacy-data.test.js README-DEPLOY-PHARMACY.md; git commit -m "Pharmacy v5: real Supabase data wiring"; git push
```

## Step 4 — Pharmacist photo storage bucket (SEPARATE step, Supabase SQL Editor)
Photo upload first tries bucket `pharmacy-photos`, then the existing
`shop-gallery` bucket, then falls back to pasting a photo URL with a clear
message. To create the dedicated bucket, run in the Supabase SQL Editor
(not PowerShell):

```sql
insert into storage.buckets (id, name, public)
values ('pharmacy-photos', 'pharmacy-photos', true)
on conflict (id) do nothing;

create policy "pharmacy photos public read"
on storage.objects for select
using (bucket_id = 'pharmacy-photos');

create policy "pharmacy photos owner write"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'pharmacy-photos'
  and split_part(name, '/', 1) in (
    select id::text from shops where owner_id = auth.uid()
    union
    select shop_id::text from shop_users
    where user_id = auth.uid() and is_active = true
  )
);

create policy "pharmacy photos owner update"
on storage.objects for update to authenticated
using (
  bucket_id = 'pharmacy-photos'
  and split_part(name, '/', 1) in (
    select id::text from shops where owner_id = auth.uid()
    union
    select shop_id::text from shop_users
    where user_id = auth.uid() and is_active = true
  )
);
```

## Step 5 — Live test with a real shop login (Vinay)
1. Login on app.shopbillpro.in, open `pharmacy.html` — badge must say
   "Live mode". A new shop starts blank (shop name/phone prefilled), not demo.
2. Save Profile with licence + pharmacist, reload — values must persist.
3. Add one medicine with batch, do one purchase, bill one Schedule H1 item
   with prescription details — check Registers and reduced stock after reload.
4. Public Website → Publish Stock Now → open the public page link
   (`pharmacy-public.html?shop=...`) in a private/incognito window — licence,
   pharmacist and stock must show without login.
5. Website Builder with a pharmacy shop — licence/pharmacist fields must
   prefill from the database.

## Still pending after v5
- Confirm exact UP FSDA order wording with the Drug Inspector before
  marketing claims. Never claim FSDA/government approval.
- Slug-based public URL depends on anon read access to `sbp_shop_websites`;
  `?shop=<shop_id>` always works. Verify slug route in the live test.
- Pricing decision for the pharmacy pack (Vinay).

## v6 seam fixes (2026-12-29)
Files: db/migrations/109_pharmacy_taxonomy_builder.sql, lib/pharmacy-data.js, lib/website-builder-fields.js, pharmacy.html, website-builder.html, tests/pharmacy-bridge.test.js, tests/pharmacy-save.test.js, tests/pharmacy-seams.test.js (8 files)
Step 1 SQL (Supabase SQL Editor): copy db/migrations/109_pharmacy_taxonomy_builder.sql, run, run verification queries in file footer. Pharmacy moves Retail -> Healthcare in signup.
Step 2 PowerShell in C:\eth_bot\shopbillpro: extract v6 zip over folder, git status (expect 8 files), run tests: node tests/pharmacy-seams.test.js; node tests/pharmacy-bridge.test.js; node tests/pharmacy-save.test.js; node tests/pharmacy-data.test.js
Step 3: git add -A; git commit -m "Pharmacy seam fixes v6: taxonomy, bills bridge, builder, verified save"; git push
Step 4 live test dummy account: new pharmacy bill, check main dashboard sales + bills list; builder no Doctors/Clinic sections; profile save verified message.

## v7 — Pharmacy inside app shell (same as other categories)
Files: pharmacy.html, lib/pharmacy.css, tests/pharmacy-shell.test.js, this readme.
No SQL. Deploy: extract zip over C:\eth_bot\shopbillpro, run
`node tests/pharmacy-shell.test.js; node tests/pharmacy.test.js; node tests/pharmacy-data.test.js`,
commit "Pharmacy v7 app shell + responsive", push. Verify live at
app.shopbillpro.in/pharmacy on phone/tablet/laptop: sidebar (laptop),
bottom nav + More drawer (phone/tablet), section tabs, tables as cards on phone.
