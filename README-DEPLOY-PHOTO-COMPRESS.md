# Photo Compress Fix v1 — deploy

Bug: pharmacist photo upload failed ("object exceeded maximum allowed
size") and blocked the whole profile save. Root cause: bucket
`pharmacy-photos` was never created; raw phone photo fell back to
`shop-gallery` (3 MB) and was rejected.

Fix: client-side compression (800px, <=200 KB) before upload; profile
saves first, photo second; migration 119 creates the bucket.

## Steps
1. Supabase SQL Editor: run `db/migrations/119_pharmacy_photos_bucket.sql`
   (idempotent; creates public pharmacy-photos bucket, 1 MB,
   owner/manager write, anon read. Private Rx bucket untouched.)
   Note: the app fix also works before this step, because the
   compressed photo fits the fallback bucket.
2. PowerShell: expand zip, `node tests/photo-compress.test.js`
   (expect 27 assertions), commit the 6 files, push.
3. Retest: Pharmacy Profile, fill dummy details, upload a large phone
   photo as pharmacist photograph, Save. Profile + photo both save.
   Then try publishing without a photo — must stay blocked.
