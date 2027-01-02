/* Staff invite + shop link (2027-01-02).
   Bug: with email confirmation ON, Supabase signUp for an email that
   ALREADY has an account returns an obfuscated user (identities: [])
   whose id is NOT in auth.users. Inserting that id into shop_users
   violates shop_users_user_id_fkey. The old flow then still showed a
   success toast and offered to WhatsApp the (unset) password.
   Fix: detect the obfuscated/existing case, link server-side by email
   via sbp_link_staff (migration 124, owner-only, real auth id), and
   only report success after the shop_users row is verified.
   Password (migration 125): the typed password is passed to the RPC,
   which sets it server-side ONLY for accounts invite-created for this
   shop. A pre-existing personal account's password is never touched;
   the result then carries passwordSet=false / passwordUnchanged=true
   so the UI must not WhatsApp the typed password. */
(function (global) {
  'use strict';

  function isExistingAccount(signUpData, signUpErr) {
    if (signUpErr && /already registered|already exists|user already/i.test(signUpErr.message || '')) return true;
    var u = signUpData && signUpData.user;
    if (u && Array.isArray(u.identities) && u.identities.length === 0) return true;
    return false;
  }

  async function linkViaRpc(sb, shopId, emailFmt, name, role, pass) {
    var args = { p_shop_id: shopId, p_email: emailFmt, p_name: name, p_role: role };
    if (pass) args.p_password = pass;
    var r = await sb.rpc('sbp_link_staff', args);
    /* Migration 125 not applied yet (124 signature): retry once
       without the password so linking still works; passwordSet then
       stays false and the UI reports the password as unchanged. */
    if (r.error && pass &&
        /p_password|schema cache|could not find the function/i.test(r.error.message || '')) {
      delete args.p_password;
      r = await sb.rpc('sbp_link_staff', args);
    }
    if (r.error) return { ok: false, code: 'rpc_error', message: r.error.message || 'link failed' };
    var d = r.data || {};
    if (!d.ok) return { ok: false, code: d.code || 'link_failed', message: d.message || 'Staff link failed' };
    return { ok: true, userId: d.user_id, confirmed: !!d.confirmed,
      alreadyLinked: !!d.already_linked, inviteCreated: !!d.invite_created,
      accountKind: d.account_kind || null, ownsShop: !!d.owns_shop,
      passwordSet: !!d.password_set, passwordUnchanged: !!d.password_unchanged };
  }

  async function verifyLinked(sb, shopId, emailFmt) {
    var r = await sb.from('shop_users').select('id,user_id,role,is_active')
      .eq('shop_id', shopId).eq('email', emailFmt).limit(1);
    if (r.error || !r.data || !r.data.length) return null;
    return r.data[0];
  }

  /* Returns {ok, existing, alreadyLinked, confirmed, userId,
     passwordSet, passwordUnchanged, code, message}.
     passwordSet=true is the ONLY case where the typed password is the
     real login password (new account, or RPC set it for an
     invite-created account) — caller may WhatsApp it only then. */
  async function inviteStaff(opts) {
    var sb = opts.sb, sbStaff = opts.sbStaff, shopId = opts.shopId;
    var name = opts.name, emailFmt = String(opts.emailFmt || '').toLowerCase(), role = opts.role;

    /* Already linked: re-invite is the owner's password-reset path.
       Still call the RPC with the typed password; it sets it only for
       invite-created accounts of this shop. */
    var pre = await verifyLinked(sb, shopId, emailFmt);
    if (pre) {
      var relinked = await linkViaRpc(sb, shopId, emailFmt, name, role, opts.pass);
      var set = !!(relinked.ok && relinked.passwordSet);
      return { ok: true, existing: true, alreadyLinked: true, userId: pre.user_id,
        passwordSet: set, passwordUnchanged: !set,
        accountKind: relinked.ok ? relinked.accountKind : null,
        ownsShop: !!(relinked.ok && relinked.ownsShop) };
    }

    var su = await sbStaff.auth.signUp({
      email: emailFmt, password: opts.pass,
      options: { data: { name: name, role: role, shop_id: shopId, is_staff: true } }
    });
    var existing = isExistingAccount(su.data, su.error);
    if (su.error && !existing) {
      return { ok: false, code: 'signup_failed', message: su.error.message || 'Account creation failed' };
    }
    var newUser = su.data && su.data.user;
    if (!existing && (!newUser || !newUser.id)) {
      return { ok: false, code: 'no_user', message: 'Account creation failed - no user returned' };
    }

    /* Server-side link by email: resolves the REAL auth.users id,
       confirms owner-created staff, idempotent. */
    var linked = await linkViaRpc(sb, shopId, emailFmt, name, role, opts.pass);

    /* Fallback only when migration 124 is not applied yet AND this is a
       genuinely new account (its id is real). Never insert an
       obfuscated id. */
    if (!linked.ok && !existing && newUser && newUser.id &&
        /function|schema cache|not find|does not exist/i.test(linked.message || '')) {
      var ins = await sb.from('shop_users').insert({
        shop_id: shopId, user_id: newUser.id, name: name,
        email: emailFmt, role: role, is_active: true
      });
      if (!ins.error) linked = { ok: true, userId: newUser.id, confirmed: !!newUser.email_confirmed_at };
      else linked = { ok: false, code: 'link_failed', message: ins.error.message };
    }

    if (!linked.ok) {
      return { ok: false, existing: existing, code: linked.code,
        message: linked.code === 'auth_user_not_found'
          ? 'Account was not created on the server. Please try again.'
          : 'Staff account exists but shop link failed: ' + (linked.message || 'unknown') +
            '. Nothing was sent. Tap Invite again to retry the link.' };
    }

    var row = await verifyLinked(sb, shopId, emailFmt);
    if (!row) {
      return { ok: false, existing: existing, code: 'verify_failed',
        message: 'Staff link could not be verified. Nothing was sent. Tap Invite again to retry.' };
    }
    /* New account: signUp already set the typed password. Existing
       account: only the RPC may have set it (invite-created only). */
    var passwordSet = !existing || !!linked.passwordSet;
    return { ok: true, existing: existing, alreadyLinked: !!linked.alreadyLinked,
      confirmed: !!linked.confirmed, userId: row.user_id,
      passwordSet: passwordSet, passwordUnchanged: !passwordSet,
      accountKind: linked.accountKind || (existing ? null : 'new_staff'),
      ownsShop: !!linked.ownsShop };
  }

  var api = { inviteStaff: inviteStaff, isExistingAccount: isExistingAccount, verifyLinked: verifyLinked };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SBPStaffInvite = api;
})(typeof window !== 'undefined' ? window : globalThis);
