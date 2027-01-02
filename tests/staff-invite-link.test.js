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

  /* page wiring: success/WhatsApp only after ok, existing = no password WhatsApp */
  for (const f of ['team.html', 'pages/team.html']) {
    const s = fs.readFileSync(path.join(root, f), 'utf8');
    ok(s.includes('SBPStaffInvite.inviteStaff'), f + ' uses invite lib');
    ok(!s.includes('Staff created but link to shop failed'), f + ' old false-flow gone');
    ok(!s.includes('may need email confirmation'), f + ' old confirmation toast gone');
    ok(s.indexOf('if(!res.ok)') < s.indexOf('Send login details'), f + ' WhatsApp only after success');
    ok(s.includes('Password is unchanged'), f + ' existing password honest');
  }
  const idx = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  ok(idx.includes("rpc('sbp_claim_staff_link')"), 'login self-heal claim');

  const mig = fs.readFileSync(path.join(root, 'db/migrations/124_staff_invite_link.sql'), 'utf8');
  ok(mig.includes('SECURITY DEFINER') && mig.includes('owner_id = v_uid'), 'RPC owner-only');
  ok(mig.includes("raw_user_meta_data->>'shop_id' = p_shop_id::text"), 'auto-confirm only invite-created');
  ok(mig.includes('REVOKE ALL') && mig.includes('TO authenticated'), 'RPC grants locked');
  ok(fs.existsSync(path.join(root, 'db/migrations/124_staff_invite_link_rollback.sql')), 'rollback exists');

  console.log('staff-invite-link: ' + n + ' assertions passed');
})().catch(e => { console.error(e); process.exit(1); });
