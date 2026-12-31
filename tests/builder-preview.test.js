'use strict';
/* Website Builder Live Preview grey-box fix + AI status line.
 * Run: node tests/builder-preview.test.js */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const P = require('../lib/builder-preview.js');
let n = 0;
function ok(c, m) { assert.ok(c, m); n++; }
function eq(a, e, m) { assert.strictEqual(a, e, m); n++; }

const root = path.join(__dirname, '..');
const builder = fs.readFileSync(path.join(root, 'website-builder.html'), 'utf8');
const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));

// ── Root cause locked: /s/ must be frameable by our own builder only ──
const sHeaders = vercel.headers.filter(h => h.source.startsWith('/s/'));
eq(sHeaders.length, 2, 'both /s/ header blocks present');
for (const h of sHeaders) {
  const csp = h.headers.find(x => x.key === 'Content-Security-Policy').value;
  ok(csp.includes("frame-ancestors 'self'"), '/s/ allows same-origin framing (builder preview)');
  ok(!csp.includes("frame-ancestors 'none'"), '/s/ no longer blocks own builder');
  ok(!/frame-ancestors[^;]*\*/.test(csp), '/s/ still not frameable by external sites');
}

// ── planPreview: srcdoc-first, /s/ fallback, empty ──
let plan = P.planPreview(null, '');
eq(plan.mode, 'empty', 'no state no html = empty');
plan = P.planPreview({ has_ai_draft: false, ai_published: false, slug: 'abc' }, '');
eq(plan.mode, 'empty', 'slug alone without draft = empty');

const local = '<!DOCTYPE html><html><body>Sharma Medical Store template</body></html>';
plan = P.planPreview({ has_ai_draft: true, slug: 'shop-uuid' }, local);
eq(plan.mode, 'srcdoc', 'just-generated template previews via srcdoc immediately');
eq(plan.html, local, 'local html used verbatim');
eq(plan.linkHref, '/s/shop-uuid', 'open-in-new-tab link kept');

plan = P.planPreview({ has_ai_draft: true, slug: 'shop-uuid', ai_html: local }, '');
eq(plan.mode, 'srcdoc', 'saved draft html previews via srcdoc (works unpublished)');

plan = P.planPreview({ ai_published: true, slug: 'sharma-medical' }, '', 12345);
eq(plan.mode, 'src', 'no html available falls back to /s/ src');
eq(plan.src, '/s/sharma-medical?t=12345', 'src cache-busted');
eq(plan.label, '/s/sharma-medical', 'label is public path');

plan = P.planPreview({ has_ai_draft: true }, local);
eq(plan.mode, 'srcdoc', 'local html previews even before slug known');
eq(plan.label, 'Draft preview', 'draft label without slug');

// ── applyPreview: opposite attribute always cleared ──
function fakeIframe() {
  return {
    attrs: {}, dataset: {}, src: '', srcdoc: '',
    setAttribute(k, v) { this.attrs[k] = v; },
    removeAttribute(k) { delete this.attrs[k]; if (k === 'src') this.src = ''; if (k === 'srcdoc') this.srcdoc = ''; }
  };
}
let f = fakeIframe(); f.srcdoc = 'STALE PHARMACY PREVIEW'; f.attrs.srcdoc = 'x';
P.applyPreview(f, { mode: 'src', src: '/s/abc?t=1' });
eq(f.src, '/s/abc?t=1', 'src applied');
eq(f.srcdoc, '', 'stale srcdoc cleared so it cannot override src');
ok(!('sandbox' in f.attrs), 'same-origin /s/ fallback not sandboxed (storage/lang work)');
eq(f.dataset.previewMode, 'src', 'mode recorded');

f = fakeIframe(); f.src = '/s/old'; f.attrs.src = '/s/old';
P.applyPreview(f, { mode: 'srcdoc', html: local });
eq(f.srcdoc, local, 'srcdoc applied');
eq(f.src, '', 'stale src cleared');
ok(/allow-scripts/.test(f.attrs.sandbox), 'srcdoc sandboxed with scripts for lang toggle');
ok(!/allow-same-origin/.test(f.attrs.sandbox), 'generated html cannot reach builder storage');

// ── Blocked-frame detection ──
eq(P.isFrameBlocked('/s/abc?t=1', 'about:blank', true), true, 'about:blank after /s/ request = blocked');
eq(P.isFrameBlocked('/s/abc?t=1', '', false), true, 'inaccessible document = blocked');
eq(P.isFrameBlocked('/s/abc?t=1', 'https://app.shopbillpro.in/s/abc?t=1', true), false, 'loaded /s/ = not blocked');
eq(P.isFrameBlocked('', 'about:blank', true), false, 'no request = not blocked');

// ── AI status: owner-safe, no provider/key details, code retained ──
let st = P.aiStatus({ ok: true });
eq(st.state, 'connected', 'AI success = connected');
ok(/AI connected/.test(st.text), 'connected text');
st = P.aiStatus({ code: 'ai_key_invalid' });
eq(st.state, 'key_problem', 'key rejected state');
ok(/contact ShopBillPro support/i.test(st.text), 'key problem tells owner to contact support');
ok(/template mode/i.test(st.text), 'key problem notes template mode ready');
ok(st.text.includes('ai_key_invalid'), 'support code retained');
st = P.aiStatus({ code: 'ai_key_missing' });
eq(st.state, 'key_problem', 'key missing same owner message');
st = P.aiStatus({ code: 'ai_rate_limited' });
eq(st.state, 'busy', 'rate limit = busy, retry later');
st = P.aiStatus({ code: 'quota_exhausted' });
eq(st.state, 'quota', 'quota state');
st = P.aiStatus({ code: 'pharmacy_guardrail_failed' });
eq(st.state, 'template', 'other failures = template mode');
st = P.aiStatus(null);
eq(st.state, 'unknown', 'unknown before first generate');
for (const code of ['ai_key_invalid', 'ai_key_missing', 'ai_rate_limited', 'quota_exhausted', 'generation_failed']) {
  const t = P.aiStatus({ code }).text.toLowerCase();
  ok(!/groq|claude|anthropic|api key|gsk_|sk-/.test(t), 'no provider/key detail for ' + code);
}

// ── Builder wiring ──
ok(builder.includes('lib/builder-preview.js'), 'preview module loaded');
ok(builder.includes('id="ai-status"'), 'AI status line in Generate card');
ok(builder.includes('id="preview-blocked"'), 'blocked-preview fallback present');
ok(builder.includes('Preview could not load here'), 'fallback plain message');
ok(builder.includes('id="preview-blocked-link"'), 'fallback open-in-new-tab link');
ok(builder.includes('planPreview(_websiteState, _lastGeneratedHtml)'), 'updatePreview uses plan');
ok(builder.includes('_lastGeneratedHtml = fb.html'), 'template html kept for instant preview');
ok(builder.includes('return { ok:true, slug: r.data.slug, html: html }'), 'fallback returns html');
ok(builder.includes('setAiStatus(explained)'), 'AI failure sets status line');
ok(builder.includes('setAiStatus({ ok: true })'), 'AI success sets connected status');
ok(builder.includes('restoreAiStatus()'), 'status restored on reopen');
ok(builder.includes("select('ai_generated_html, slug, ai_published')"), 'saved draft html loaded for srcdoc preview');
ok(builder.includes('isFrameBlocked(requested, loadedHref, readable)'), 'blocked frame detected at runtime');
ok(builder.includes("setPreviewMode('mobile')") && builder.includes("setPreviewMode('desktop')"),
   'desktop/mobile preview toggle retained');
ok(!builder.includes("iframe.src = '/s/' + slug"), 'old direct /s/ iframe assignment gone');


const edge = fs.readFileSync(path.join(root, 'supabase/functions/generate-ai-website/index.ts'), 'utf8');
ok(edge.indexOf('envFallback.length > 10') < edge.indexOf('_internal_get_ai_secret'),
   'fresh Edge Function Secret wins over stale Vault key');
ok(edge.includes('GROQ_API_KEY') && edge.includes('groq_api_key'), 'both secret routes named in code');

console.log('builder-preview: ' + n + ' assertions passed');
