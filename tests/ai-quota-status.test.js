'use strict';
/* AI quota success-only + stale AI status fix (2026-12-31).
 * Run: node tests/ai-quota-status.test.js */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const G = require('../lib/builder-generate.js');
const P = require('../lib/builder-preview.js');
let n = 0;
function ok(c, m) { assert.ok(c, m); n++; }
function eq(a, e, m) { assert.strictEqual(a, e, m); n++; }

const root = path.join(__dirname, '..');
const builder = fs.readFileSync(path.join(root, 'website-builder.html'), 'utf8');
const edge = fs.readFileSync(path.join(root, 'supabase/functions/generate-ai-website/index.ts'), 'utf8');
const mig = fs.readFileSync(path.join(root, 'db/migrations/122_ai_quota_success_only.sql'), 'utf8');
const admin = fs.readFileSync(path.join(root, 'admin-websites.html'), 'utf8');

// ── Root cause locked: template fallback NEVER uses the AI record RPC ──
ok(!builder.includes("rpc('sbp_record_ai_website_generation'"),
  'builder never calls AI record RPC (template cannot burn quota)');
ok(builder.includes("rpc('sbp_record_template_website_generation'"),
  'template recorded via template RPC');
ok(builder.includes("from('sbp_shop_websites').update({"),
  'pre-121 DB: template saved directly, no quota counter touched');
ok(!/ai_regenerations_used|ai_total_lifetime_gens/.test(
  builder.slice(builder.indexOf('generateTemplateFallback'), builder.indexOf('handleGenerate'))),
  'template fallback touches no quota counter');

// ── Server guard: provider=template delegated, no increment ──
ok(mig.includes("lower(coalesce(p_payload->>'provider', '')) = 'template'"),
  'server delegates template provider away from quota');
ok(mig.includes('RETURN sbp_record_template_website_generation(p_payload)'),
  'template delegation target correct');
const templateFn = mig.slice(mig.indexOf('sbp_record_template_website_generation'),
  mig.indexOf('sbp_get_website_builder_state'));
ok(!/ai_regenerations_used\s*=|ai_total_lifetime_gens\s*=/.test(templateFn),
  'template recorder increments nothing');
ok((mig.match(/ai_regenerations_used\s*=\s*v_used_mo \+ 1/g) || []).length === 1,
  'exactly one quota increment site (successful AI record)');
ok(mig.includes("length(v_html) < 100"), 'empty/invalid AI html never counts');

// ── Edge: record only after provider success; quota detail returned ──
ok(edge.indexOf('await callGroq') < edge.indexOf('rpc("sbp_record_ai_website_generation"'),
  'edge records only after provider call');
ok(edge.includes('reset_date: state.tier?.reset_date'), 'quota response carries reset date');
ok(edge.includes('remaining: 0'), 'quota response carries remaining');

// ── Bonus quota: admin grant adds, works at used=0 / free lock ──
ok(mig.includes('ai_bonus_gens'), 'bonus column added');
ok(mig.includes('ai_bonus_gens = v_bonus + p_bonus_count'), 'admin grant adds bonus');
ok(!mig.includes('GREATEST(0, v_used - p_bonus_count)'), 'old decrement grant gone');
ok(mig.includes('v_used_mo < v_monthly + v_bonus'), 'bonus extends monthly limit');
ok(mig.includes('v_used_life < v_lifetime + v_bonus'), 'bonus extends free lifetime');
ok(admin.includes('bonus_total'), 'admin panel shows bonus total');
ok(mig.includes("'reset_date'"), 'state returns reset_date');
ok(mig.includes("'remaining'"), 'state returns remaining');

// ── Quota message: plain, reset date, template still publishable ──
let ex = G.explainGenerationError({ error: 'quota_exhausted', reason: 'monthly_quota_exhausted', reset_date: '01 Jan 2027' });
eq(ex.code, 'quota_exhausted', 'quota code');
ok(ex.plain.includes('resets on 01 Jan 2027'), 'quota plain shows reset date');
ok(/template website can still be generated and published/.test(ex.plain),
  'quota plain says template publishable, no dead end');
eq(ex.resetDate, '01 Jan 2027', 'resetDate carried through');
ex = G.explainGenerationError({ error: 'quota_exhausted', reason: 'monthly_quota_exhausted' });
ok(!/monthly_quota_exhausted/.test(ex.plain), 'raw reason not shown to owner');
let st = P.aiStatus({ code: 'quota_exhausted', resetDate: '01 Jan 2027' });
eq(st.state, 'quota', 'quota status state');
ok(st.text.includes('resets on 01 Jan 2027'), 'status line shows reset date');
ok(/template mode and can be published/.test(st.text), 'status line template publishable');

// ── Latest attempt only: checking clears, stale expires ──
st = P.aiStatus({ checking: true });
eq(st.state, 'checking', 'checking state at attempt start');
ok(!/not available|ai_key/.test(st.text), 'checking shows no stale key error');
const now = 1700000000000;
eq(P.resolveSavedAiStatus({ code: 'ai_key_invalid' }, now), null,
  'legacy saved status without timestamp is stale');
eq(P.resolveSavedAiStatus({ code: 'ai_key_invalid', ts: now - 25 * 3600 * 1000 }, now), null,
  'status older than 24h expires');
let fresh = P.resolveSavedAiStatus({ code: 'quota_exhausted', resetDate: '01 Jan 2027', ts: now - 3600 * 1000 }, now);
eq(fresh.code, 'quota_exhausted', 'fresh status restored');
eq(fresh.resetDate, '01 Jan 2027', 'fresh reset date restored');
eq(P.resolveSavedAiStatus({ ok: true, ts: now - 1000 }, now).ok, true, 'fresh success restored');
eq(P.resolveSavedAiStatus(null, now), null, 'no saved status = unknown');
st = P.aiStatus({ ok: true });
ok(st.text.includes('AI connected'), 'success = AI connected');

// ── Builder wiring: status updated on every outcome ──
ok(builder.includes('setAiStatus({ checking: true })'), 'status cleared at generate start');
const fbFail = builder.slice(builder.indexOf('const fb = await generateTemplateFallback'),
  builder.indexOf('_lastGeneratedHtml = fb.html'));
ok(fbFail.includes('setAiStatus(explained)'), 'fallback failure updates status (no stale ai_key_invalid)');
ok(builder.includes("setAiStatus({ code: 'generation_failed' })"), 'catch path updates status');
ok(builder.includes('ts: Date.now()'), 'status persisted with timestamp');
ok(builder.includes('resolveSavedAiStatus'), 'restore expires stale status');
ok(builder.includes("localStorage.removeItem('sbp_ai_status_' + _shopId)"),
  'checking/stale clears stored status');

console.log('ai-quota-status: ' + n + ' assertions passed');
