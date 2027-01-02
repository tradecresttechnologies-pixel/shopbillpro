/* Staff login resolution (2027-01-02, after 06c5a02 screen test).
   Bug: Team page showed sonu (CASHIER) linked in Sharma Medical Store,
   but cashier login said "Staff account is not linked to a shop".
   Why the two paths disagreed:
   - Team list reads shop_users by shop_id as the OWNER (RLS passes,
     no is_active filter, local cache fallback).
   - Login read shop_users by user_id + is_active=true as the STAFF
     user, then read the shops row as staff. Any of: RLS SELECT not
     covering a staff member's own link/shop row, is_active NULL on a
     legacy row, email-case mismatch, or a row whose user_id points at
     a stale auth id made login fail while Team still showed the row.
   Fix: server RPC sbp_resolve_staff_login (migration 133, SECURITY
   DEFINER) is the primary path — it resolves by auth.uid(), then by
   the AUTHENTICATED user's own email (proven by Supabase Auth, never
   by a typed string), self-heals the link, and returns the shop row.
   Client fallbacks below mirror it for pre-133 databases.
   Safety: email fallback only matches the signed-in account's own
   verified email against a row the shop owner/manager created for
   that email. A typed email is never trusted (emailFmt is only a
   hint and must equal user.email). No row is created from email
   alone; creation still requires invite metadata for that shop. */
(function (global) {
  'use strict';

  function normEmail(e) { return String(e || '').trim().toLowerCase(); }
  /* One canonical role value everywhere: lowercase, housekeeping ->
     housekeeper. RPC/DB may return 'Cashier'; guard/sidebar compare
     lowercase, so write canonical at the source. */
  function normRole(r) {
    var v = String(r || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
    if (v === 'housekeeping') v = 'housekeeper';
    return v || 'cashier';
  }
  function isInviteStaff(user) {
    var m = (user && user.user_metadata) || {};
    return m.is_staff === true || m.is_staff === 'true';
  }
  function activeRow(r) { return r && r.is_active !== false; } // NULL = legacy active

  async function resolveStaffLogin(sb, user, emailHint, store) {
    store = store || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!sb || !user || !user.id) return null;
    var meta = user.user_metadata || {};
    var ownEmail = normEmail(user.email);
    // Typed hint is trusted only when it IS the authenticated email.
    var email = ownEmail || (normEmail(emailHint) === ownEmail ? ownEmail : '');
    var shop = null, role = normRole(meta.role), shopId = null;

    /* 1. Server RPC (migration 133): RLS-proof, self-healing. */
    try {
      var rpc = await sb.rpc('sbp_resolve_staff_login');
      var d = rpc && rpc.data;
      if (!rpc.error && d && d.ok && d.shop && d.shop.id) {
        shop = d.shop; role = normRole(d.role || role); shopId = shop.id;
      }
    } catch (e) { /* pre-133 database: fall through */ }

    /* 2. Claim invite link (124), then direct reads (relaxed). */
    if (!shop) {
      try { await sb.rpc('sbp_claim_staff_link'); } catch (e) {}
      var rows = null;
      try {
        var q = await sb.from('shop_users').select('shop_id,role,is_active')
          .eq('user_id', user.id).limit(5);
        rows = (q.data || []).filter(activeRow);
      } catch (e) {}
      if ((!rows || !rows.length) && email) {
        try {
          var q2 = await sb.from('shop_users').select('shop_id,role,is_active,email')
            .ilike('email', email).limit(5);
          rows = (q2.data || []).filter(function (r) {
            return activeRow(r) && normEmail(r.email) === email;
          });
        } catch (e) {}
      }
      if (rows && rows.length) { shopId = rows[0].shop_id; role = normRole(rows[0].role || role); }
      if (!shopId && isInviteStaff(user) && meta.shop_id) shopId = meta.shop_id;
      if (!shopId) return null;
      try {
        var s = await sb.from('shops').select('*').eq('id', shopId).limit(1);
        if (s.data && s.data.length) shop = s.data[0];
      } catch (e) {}
      if (!shop) return null;
    }

    if (store) {
      store.setItem('sbp_shop', JSON.stringify(shop));
      store.setItem('sbp_shop_id', shop.id);
      store.setItem('sbp_role', role);
      store.setItem('sbp_is_staff', '1');
      store.removeItem('sbp_pending_shop');
    }
    return { shop: shop, role: role };
  }

  var api = { resolveStaffLogin: resolveStaffLogin, isInviteStaff: isInviteStaff, normEmail: normEmail, normRole: normRole };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SBPStaffLogin = api;
})(typeof window !== 'undefined' ? window : globalThis);
