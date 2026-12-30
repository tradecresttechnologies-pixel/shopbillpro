/* Server role-RLS overall software (migration 118) static contracts.
   Live behaviour needs dummy cashier/viewer/housekeeper on Supabase. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const sql = read('db/migrations/118_role_rls_overall.sql');
const rollback = read('db/migrations/118_role_rls_overall_rollback.sql');
const readme = read('README-DEPLOY-ROLE-RLS-OVERALL.md');
const code = sql.replace(/--.*$/gm, '');

// Helpers / owner bypass / real roles only.
ok(/sbp_shop_role/.test(sql) && /owner_id = auth\.uid\(\)/.test(sql), 'owner resolves');
ok(/sbp_shop_role\(p_shop_id\) = 'owner'/.test(sql), 'owner always passes');
for (const r of ['manager','pharmacist','cashier','housekeeper','viewer',
                 'receptionist','kitchen'])
  ok(sql.includes(r), 'real code role ' + r);

// Restrictive, authenticated, writes only; existing/anon untouched.
ok((sql.match(/AS RESTRICTIVE/g) || []).length >= 6, 'restrictive policies');
ok(!/FOR SELECT/.test(code), 'SELECT untouched');
ok(!/TO anon|TO public/.test(code), 'anon/public untouched');
ok(!/DROP POLICY IF EXISTS (p_|own_|bills_|products_|shops_)/.test(code),
   'existing policies never dropped');
ok(/118 skip/.test(sql) && /to_regclass/.test(sql) &&
   /column_name='shop_id'/.test(sql), 'missing table/column = skip, no half-fail');
ok(/^BEGIN;/m.test(sql) && /^COMMIT;/m.test(sql), 'one transaction');

// Classification groups.
const group = name => {
  const m = sql.match(new RegExp(name + ' text\\[\\] := ARRAY\\[([\\s\\S]*?)\\];'));
  return m ? m[1] : '';
};
for (const t of ['pharmacy_licences','shop_users','subscriptions',
                 'sbp_authorized_users','sbp_shop_websites','sbp_loyalty_config',
                 'sbp_restaurant_tables','sbp_room_types','sbp_services'])
  ok(group('mgr_all').includes(t), t + ' manager-only write');
for (const t of ['pharmacy_purchases','pharmacy_medicines','suppliers',
                 'pharmacy_ai_stock_imports'])
  ok(group('pharm_write').includes(t), t + ' pharmacist+ write');
for (const t of ['bills','customers','sbp_restaurant_orders',
                 'sbp_running_orders','sbp_bookings','sbp_appointments',
                 'sbp_customer_loyalty','support_tickets'])
  ok(group('ops_write').includes(t), t + ' operational write, manager delete');
for (const t of ['payments','expenses','stock_movements','sbp_audit_log',
                 'sbp_folio_payments','support_messages'])
  ok(group('ops_insert').includes(t), t + ' operational insert only');

// Specials: cashier daily work preserved, sensitive fields guarded.
ok(/r118_bill_items_insert/.test(sql) && /FROM public\.bills b/.test(sql),
   'bill_items via parent bill');
ok(/owner_id = auth\.uid\(\)/.test(code), 'shops own-row insert/delete');
ok(/sbp_products_update_guard/.test(sql) && /'stock_qty'/.test(sql),
   'products staff stock_qty-only trigger');
ok(/sbp_shops_update_guard/.test(sql) && /invoice_counter/.test(sql),
   'shops staff invoice_counter-only trigger');
ok(/sbp_pharmacy_batch_update_guard/.test(sql) &&
   /greatest\(NEW\.quantity_on_hand, OLD\.quantity_on_hand\) = OLD\.quantity_on_hand/.test(sql),
   'batch cashier qty-decrease trigger');
ok((sql.match(/current_user NOT IN \('authenticated','anon'\)/g) || []).length >= 3,
   'service_role/definer RPC exempt in all guards');
ok(/housekeeper/.test(sql) && /sbp_rooms/.test(sql), 'housekeeper room status');

// Rollback only r118.
ok(/policyname LIKE 'r118_%'/.test(rollback), 'rollback r118 policies');
ok(/DROP FUNCTION IF EXISTS public\.sbp_has_role/.test(rollback), 'rollback helpers');
ok(!/shop_access/.test(rollback.replace(/--.*$/gm, '')), 'rollback keeps existing');

// README: deploy, pre-check, dummy tests, honest left-alone list.
for (const s of ['Supabase SQL Editor','PRE-CHECK','cashier','viewer',
                 'housekeeper','rollback','admin_','invoice_counter'])
  ok(readme.toLowerCase().includes(s.toLowerCase()), 'README ' + s);

console.log('role-rls-overall: ' + n + ' assertions passed');
