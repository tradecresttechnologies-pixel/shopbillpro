-- 120: bills.cash_tendered / change_returned
-- POS + manual bill payloads send these columns but no migration ever
-- created them; on DBs without them PostgREST rejects the whole bill
-- insert (live 2026-12-31: bill saved locally only). App now strips
-- unknown columns and retries, this migration makes the data persist.
ALTER TABLE bills ADD COLUMN IF NOT EXISTS cash_tendered numeric;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS change_returned numeric;
