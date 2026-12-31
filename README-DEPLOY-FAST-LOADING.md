# Fast + professional loading (stale-while-revalidate)

Vinay live 2026-12-31: loading taking time; keep old data till fresh
arrives; make loading professional.

## Audit (before)
- Billing POS: loadAll = 13 queries, 4 sequential waits, medicines
  never cached -> blank grid / "Loading medicines…" every open.
- Pharmacy page: main blanked with plain "Loading pharmacy data…",
  same 13 queries every visit, no cache.
- Dashboard/Bills/Customers: cache-first already, but spinner divs,
  no refresh indicator, error silent.
- Stock: products awaited, then pharmacy medicines (sequential).
- Settings: shop awaited, then pharmacy profile (sequential).

## After
- New lib/sbp-swr.js: per-shop cache {t,data}, in-flight dedupe,
  TTL, skeleton cards/rows (shimmer), top progress bar + "Updating…"
  pill, error keeps old data + Retry pill. Never blanks content.
- POS: loadPosData 3 parallel column-limited queries (medicines,
  batches, pharmacists); cached medicines render instantly
  (sbp_pharm_pos_<shopId>), fresh stock replaces in place; bill
  deduction writes cache so next open shows true stock; skeleton
  cards first-ever load.
- Pharmacy: cached state renders instantly, skeleton first load,
  loadAll all 13 queries in one parallel round-trip, error keeps
  old data + retry; drug-database edits sync POS cache.
- Dashboard: skeleton rows first load, Updating pill, idle prefetch
  of POS medicines. Sidebar: hover/touch on Billing prefetches POS
  medicines (deduped, per-shop).
- Stock: cached medicines instant + products/pharmacy parallel.
- Bills/Customers: skeleton first load + Updating pill + retry.
- Settings: shop + pharmacy profile parallel + pill.
- Outlet switch: every cache key carries shop_id; no cross-shop leak.

## Query count
- POS open: 13 queries / 4 waits -> 3 parallel (0 waits with cache).
- Pharmacy open: 13 queries / 4 waits -> 13 parallel / 1 wait
  (0 waits with cache).
- Stock pharmacy: sequential after products -> parallel + cached.
- Settings profile: 2 sequential -> 2 parallel.

## Deploy
Expand zip, node tests/fast-loading.test.js (40 pass), commit, push.
No migration. Retest: open POS twice (2nd instant), pharmacy page
twice, dashboard/bills/customers/stock refresh shows Updating pill
with old data visible, airplane-mode refresh keeps old data + Retry.
