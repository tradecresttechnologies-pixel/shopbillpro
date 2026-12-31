-- 123: Optional medicine photo for the public website product card.
-- Photo is OPTIONAL: NULL = premium initials tile on the website.
-- Uploads go to the existing pharmacy-photos bucket (migration 119,
-- public read, owner/manager write). RLS 118 restrictive policies on
-- pharmacy_medicines already limit writes to manager/pharmacist.
-- Idempotent: safe to run twice.
ALTER TABLE pharmacy_medicines ADD COLUMN IF NOT EXISTS photo_url text;
COMMENT ON COLUMN pharmacy_medicines.photo_url IS
  'Optional owner-uploaded medicine photo URL for public website card. NULL = initials tile.';
