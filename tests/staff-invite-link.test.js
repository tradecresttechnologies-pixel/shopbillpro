/* Staff invite link fix (2027-01-02): obfuscated duplicate-signup id
   caused shop_users FK failure + false success/WhatsApp. */
const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..');
const Invite = require(path.join(root, 'lib/staff-invite.js'));
let n = 0;
function ok(c, m) { n++; if (!c) { console.error('FAIL:', m); process.exit(1); } }

function mockSb(state) {
  return {
    rpc: async (fn, args) => {
      ok(fn === 'sbp_link_staff', 'rpc name');
      (state.rpcArgs = state.rpcArgs || []).push({ ...args });
      if (state.rpcErrorOnce && state.rpcArgs.length === 1) return { error: { message: state.rpcErrorOnce } };
      if (state.rpcError) return { error: { message: state.rpcError } };
      if (state.rpcData && state.rpcData.ok) state.rows.push({ id: 'row1', user_id: state.rpcData.user_id, role: args.p_role, is_active: true });
      return { data: state.rpcData };
    },
    from: () => ({
      select: () => ({ eq: () => ({ eq: () => ({ limit: async () => ({ data: state.rows }) }) }) }),
      insert: async (row) => { state.inserted = row; if (!state.insertError) state.rows.push({ id: 'r', user_id: row.user_id }); return { error: state.insertError || null }; }
    })
  };
}
const staff = (res) => ({ auth: { signUp: async () => res } });
const base = { shopId: 'shop1', name: 'Sonu', emailFmt: 'sonu@example.com', pass: 'secret123', role: 'cashier' };

(async () => {
  /* obfuscated duplicate detection */
  ok(Invite.isExistingAccount({ user: { id: 'fake', identities: [] } }, null), 'identities[] = existing');
  ok(!Invite.isExistingAccount({ user: { id: 'real', identities: [{ id: 'i' }] } }, null), 'new user not existing');
  ok(Invite.isExistingAccount(null, { message: 'User already registered' }), 'already registered = existing');

  /* existing account: linked by email RPC, existing flag, no fake-id insert */
  let st = { rows: [], rpcData: { ok: true, user_id: 'real-id', confirmed: true } };
  let r = await Invite.inviteStaff({ ...base, sb: mockSb(st),
    sbStaff: staff({ data: { user: { id: 'fake-id', identities: [] } }, error: null }) });
  ok(r.ok && r.existing && r.userId === 'real-id', 'existing linked with real id');
  ok(!st.inserted, 'obfuscated id never inserted');

  /* new unconfirmed account: RPC links + confirms */
  st = { rows: [], rpcData: { ok: true, user_id: 'new-id', confirmed: true } };
  r = await Invite.inviteStaff({ ...base, sb: mockSb(st),
    sbStaff: staff({ data: { user: { id: 'new-id', identities: [{ id: 'i' }], email_confirmed_at: null } }, error: null }) });
  ok(r.ok && !r.existing && r.confirmed, 'new staff linked+confirmed');

  /* link failure: honest not-ok (page keeps form, no WhatsApp) */
  st = { rows: [], rpcData: { ok: false, code: 'not_shop_owner', message: 'Only the shop owner can add staff.' } };
  r = await Invite.inviteStaff({ ...base, sb: mockSb(st),
    sbStaff: staff({ data: { user: { id: 'new-id', identities: [{ id: 'i' }] } }, error: null }) });
  ok(!r.ok && /Nothing was sent/.test(r.message), 'link fail honest, nothing sent');

  /* already linked: idempotent, no signup needed */
  st = { rows: [{ id: 'row1', user_id: 'real-id' }] };
  r = await Invite.inviteStaff({ ...base, sb: mockSb(st),
    sbStaff: staff({ data: null, error: { message: 'should not be called check via flag' } }) });
  ok(r.ok && r.alreadyLinked, 'already linked idempotent');

  /* migration missing + new account: direct insert fallback with real id */
  st = { rows: [], rpcError: 'Could not find the function public.sbp_link_staff in the schema cache' };
  r = await Invite.inviteStaff({ ...base, sb: mockSb(st),
    sbStaff: staff({ data: { user: { id: 'new-id', identities: [{ id: 'i' }] } }, error: null }) });
  ok(r.ok && st.inserted.user_id === 'new-id', 'fallback insert real id only');

  /* migration missing + existing account: NO fallback fake insert */
  st = { rows: [], rpcError: 'Could not find the function public.sbp_link_staff in the schema cache' };
  r = await Invite.inviteStaff({ ...base, sb: mockSb(st),
    sbStaff: staff({ data: { user: { id: 'fake-id', identities: [] } }, error: null }) });
  ok(!r.ok && !st.inserted, 'existing + no migration = honest fail, no fake insert');

  /* existing invite-created account: RPC sets typed password (125) */
  st = { rows: [], rpcData: { ok: true, user_id: 'real-id', confirmed: true, invite_created: true, password_set: true, password_unchanged: false } };
  r = await Invite.inviteStaff({ ...base, sb: mockSb(st),
    sbStaff: staff({ data: { user: { id: 'fake-id', identities: [] } }, error: null }) });
  ok(r.ok && r.existing && r.passwordSet && !r.passwordUnchanged, 'invite-created existing: password set');
  ok(st.rpcArgs[0].p_password === base.pass, 'typed password passed to RPC');

  /* existing personal account: password never touched */
  st = { rows: [], rpcData: { ok: true, user_id: 'real-id', confirmed: true, invite_created: false, password_set: false, password_unchanged: true } };
  r = await Invite.inviteStaff({ ...base, sb: mockSb(st),
    sbStaff: staff({ data: { user: { id: 'fake-id', identities: [] } }, error: null }) });
  ok(r.ok && !r.passwordSet && r.passwordUnchanged, 'personal account: password unchanged flag');

  /* already linked re-invite = owner password reset, no signup call */
  st = { rows: [{ id: 'row1', user_id: 'real-id' }],
    rpcData: { ok: true, user_id: 'real-id', already_linked: true, password_set: true } };
  let signupCalled = false;
  r = await Invite.inviteStaff({ ...base, sb: mockSb(st),
    sbStaff: { auth: { signUp: async () => { signupCalled = true; return { data: null, error: null }; } } } });
  ok(r.ok && r.alreadyLinked && r.passwordSet && !signupCalled, 're-invite resets password via RPC only');
  ok(st.rpcArgs[0].p_password === base.pass, 're-invite passes typed password');

  /* already linked + RPC unavailable: honest unchanged, still ok */
  st = { rows: [{ id: 'row1', user_id: 'real-id' }], rpcError: 'boom' };
  r = await Invite.inviteStaff({ ...base, sb: mockSb(st),
    sbStaff: staff({ data: null, error: null }) });
  ok(r.ok && r.alreadyLinked && !r.passwordSet && r.passwordUnchanged, 'already linked RPC fail = unchanged');

  /* migration 125 missing (124 live): retry RPC without password */
  st = { rows: [], rpcErrorOnce: "Could not find the function public.sbp_link_staff(p_password) in the schema cache",
    rpcData: { ok: true, user_id: 'real-id', confirmed: true } };
  r = await Invite.inviteStaff({ ...base, sb: mockSb(st),
    sbStaff: staff({ data: { user: { id: 'fake-id', identities: [] } }, error: null }) });
  ok(r.ok && !r.passwordSet && r.passwordUnchanged, '124 fallback: linked, password unchanged');
  ok(st.rpcArgs.length === 2 && !('p_password' in st.rpcArgs[1]), 'retry drops p_password');

  /* new account: signup set the password even if RPC did not */
  st = { rows: [], rpcData: { ok: true, user_id: 'new-id', confirmed: true, password_set: false } };
  r = await Invite.inviteStaff({ ...base, sb: mockSb(st),
    sbStaff: staff({ data: { user: { id: 'new-id', identities: [{ id: 'i' }] } }, error: null }) });
  ok(r.ok && r.passwordSet && !r.passwordUnchanged, 'new account passwordSet via signup');

  /* existing OWNER account invited as staff: kind surfaced for warning */
  st = { rows: [], rpcData: { ok: true, user_id: 'owner-id', confirmed: true, invite_created: false,
    account_kind: 'existing_owner', owns_shop: true, password_set: false, password_unchanged: true } };
  r = await Invite.inviteStaff({ ...base, sb: mockSb(st),
    sbStaff: staff({ data: { user: { id: 'fake-id', identities: [] } }, error: null }) });
  ok(r.ok && r.accountKind === 'existing_owner' && r.ownsShop && !r.passwordSet,
     'existing owner kind + ownsShop, password untouched');

  /* page wiring: success/WhatsApp only after ok, existing = no password WhatsApp */
  for (const f of ['team.html', 'pages/team.html']) {
    const s = fs.readFileSync(path.join(root, f), 'utf8');
    ok(s.includes('SBPStaffInvite.inviteStaff'), f + ' uses invite lib');
    ok(!s.includes('Staff created but link to shop failed'), f + ' old false-flow gone');
    ok(!s.includes('may need email confirmation'), f + ' old confirmation toast gone');
    ok(s.indexOf('if(!res.ok)') < s.indexOf('Send login details'), f + ' WhatsApp only after success');
    ok(s.includes('Password is unchanged'), f + ' existing password honest');
    ok(s.includes('Forgot password'), f + ' unchanged points to Forgot password');
    ok(s.indexOf('if(!res.passwordSet)') > -1 &&
       s.indexOf('if(!res.passwordSet)') < s.indexOf('Send login details'),
       f + ' WhatsApp only when password actually set');
    ok(s.includes('Password set as typed'), f + ' password-set message');
    ok(s.includes("accountKind==='existing_owner'") && s.includes('already OWNS its own shop'),
       f + ' existing-owner warning');
    ok(s.includes('invite a fresh email'), f + ' recommends fresh staff email');
    ok(s.includes('login will open their own shop first'), f + ' warns login lands in own shop');
  }
  const idx = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  ok(idx.includes("rpc('sbp_claim_staff_link')"), 'login self-heal claim');

  const mig = fs.readFileSync(path.join(root, 'db/migrations/124_staff_invite_link.sql'), 'utf8');
  ok(mig.includes('SECURITY DEFINER') && mig.includes('owner_id = v_uid'), 'RPC owner-only');
  ok(mig.includes("raw_user_meta_data->>'shop_id' = p_shop_id::text"), 'auto-confirm only invite-created');
  ok(mig.includes('REVOKE ALL') && mig.includes('TO authenticated'), 'RPC grants locked');
  ok(fs.existsSync(path.join(root, 'db/migrations/124_staff_invite_link_rollback.sql')), 'rollback exists');

  /* migration 125: owner-set password, invite-created only */
  const mig125 = fs.readFileSync(path.join(root, 'db/migrations/125_staff_password_set.sql'), 'utf8');
  ok(mig125.includes('p_password text DEFAULT NULL'), '125 optional password param');
  ok(mig125.includes('DROP FUNCTION IF EXISTS public.sbp_link_staff(uuid, text, text, text)'), '125 drops 4-arg overload');
  ok(mig125.includes("crypt(p_password, gen_salt('bf', 10))"), '125 bcrypt server-side');
  ok(mig125.includes("raw_user_meta_data->>'is_staff'") && mig125.includes("raw_user_meta_data->>'shop_id' = p_shop_id::text"),
     '125 password only invite-created this shop');
  ok(mig125.includes('length(p_password) < 8'), '125 min 8 chars');
  ok(mig125.includes("'password_set'") && mig125.includes("'password_unchanged'"), '125 returns flags');
  ok(!/'password',\s*p_password/.test(mig125) && !mig125.includes('RAISE'), '125 never returns/logs password');
  ok(mig125.includes('REVOKE ALL ON FUNCTION public.sbp_link_staff(uuid, text, text, text, text) FROM PUBLIC, anon'),
     '125 grants locked');
  ok(fs.existsSync(path.join(root, 'db/migrations/125_staff_password_set_rollback.sql')), '125 rollback exists');
  ok(mig125.includes("'existing_owner'") && mig125.includes("'existing_personal'") &&
     mig125.includes("'invite_created_staff'") && mig125.includes("'account_kind'"),
     '125 returns account kind');
  ok(mig125.includes('EXISTS (SELECT 1 FROM public.shops WHERE owner_id = v_user.id)'),
     '125 owner detection server-side');

  console.log('staff-invite-link: ' + n + ' assertions passed');
})().catch(e => { console.error(e); process.exit(1); });
