'use strict';
/* Website Builder Generate failure fix — error explanation, template
 * fallback, pharmacy inline-CSS render, wiring.
 * Run: node tests/builder-generate.test.js */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const G = require('../lib/builder-generate.js');
const B = require('../lib/pharmacy-builder.js');
let n = 0;
function ok(c, m) { assert.ok(c, m); n++; }
function eq(a, e, m) { assert.strictEqual(a, e, m); n++; }

// ── Error explanation: never generic non-2xx ──
let e = G.explainGenerationError({ error: 'generation_failed', message: 'anthropic_api_key_not_configured', status: 500 });
eq(e.code, 'ai_key_missing', 'key missing code');
ok(/not configured/.test(e.plain), 'key missing plain');
e = G.explainGenerationError({ message: 'groq_api_error: 429 rate limit' });
eq(e.code, 'ai_rate_limited', '429 code');
e = G.explainGenerationError({ message: 'claude_api_error: 401 invalid x-api-key' });
eq(e.code, 'ai_key_invalid', '401 code');
e = G.explainGenerationError({ error: 'quota_exhausted', reason: 'Monthly limit reached' });
eq(e.code, 'quota_exhausted', 'quota code');
ok(/template website can still be generated and published/.test(e.plain), 'quota message: template publishable, no dead end');
e = G.explainGenerationError({ message: 'pharmacy_guardrail_failed: missing Drug Licence Form 20 number' });
eq(e.code, 'pharmacy_guardrail_failed', 'guardrail code');
e = G.explainGenerationError({ error: 'pharmacy_fields_missing', errors: ['Pharmacist consent is required.'] });
eq(e.plain, 'Pharmacist consent is required.', 'field errors surfaced');
e = G.explainGenerationError({ message: 'Edge Function returned a non-2xx status code', status: 500 });
ok(!/non-2xx/.test(e.plain), 'generic non-2xx never shown');
ok(/HTTP 500/.test(e.plain), 'status shown instead');
e = G.explainGenerationError({ message: 'no_active_prompt_template' });
eq(e.code, 'no_active_prompt', 'prompt code');

// ── parseInvokeError reads error.context body ──
(async () => {
  const fakeErr = {
    message: 'Edge Function returned a non-2xx status code',
    context: {
      status: 500,
      clone() {
        return { json: async () => ({ ok: false, error: 'groq_api_key_not_configured', message: 'groq_api_key_not_configured' }) };
      }
    }
  };
  const parsed = await G.parseInvokeError(fakeErr, null);
  eq(parsed.code, 'ai_key_missing', 'context body parsed');
  eq(parsed.detail, 'groq_api_key_not_configured', 'detail kept for support');

  const parsed2 = await G.parseInvokeError(null, { ok: false, error: 'quota_exhausted', reason: 'limit' });
  eq(parsed2.code, 'quota_exhausted', 'data body parsed');

  // ── Generic template: entered data only, escaped ──
  const html = G.buildTemplateHtml({
    shopName: 'Sharma <Store>', headline: 'Best Store', description: 'Desc & more',
    about: 'About us text', colorPrimaryHex: '#0ca678', colorAccentHex: 'bad',
    phone: '9876543210', whatsapp: '9876543210', address: 'Station Road, Gorakhpur',
    hours: 'Mon-Sun 8 AM - 10 PM', email: 'a@b.in',
    services: ['Home Delivery Enquiry', 'BP Check'], gallery: ['https://x.in/a.jpg', 'javascript:evil']
  });
  ok(html.startsWith('<!DOCTYPE html>'), 'template is full html');
  ok(html.includes('Sharma &lt;Store&gt;'), 'name escaped');
  ok(html.includes('Desc &amp; more'), 'description escaped');
  ok(html.includes('#0ca678'), 'primary colour used');
  ok(!html.includes('--a:bad'), 'invalid colour replaced');
  ok(html.includes('wa.me/919876543210'), 'whatsapp link');
  ok(html.includes('BP Check'), 'service shown');
  ok(!html.includes('javascript:evil'), 'unsafe gallery url dropped');
  ok(!/order online|checkout/i.test(html), 'no online-sale claim');

  // ── Pharmacy fallback render: inline CSS, exact licence, guardrail pass ──
  const profile = {
    subtype: 'pharmacy_retail', storeName: 'Sharma Medical Store', licenceHolder: 'Ramesh Sharma',
    premisesAddress: 'Shop No. 12, Station Road, Gorakhpur, Uttar Pradesh 273001',
    ownerName: 'Ramesh Sharma', phone: '9876543210', whatsapp: '9876543210',
    openingHours: 'Mon-Sun, 8:00 AM - 10:00 PM', homeDelivery: true, theme: 'teal',
    licences: [
      { form: '20', number: 'UP-GKP-20-TEST-2026-001', validUntil: '2028-12-31' },
      { form: '21', number: 'UP-GKP-21-TEST-2026-002', validUntil: '2028-12-31' }
    ],
    pharmacists: [{ name: 'Anita Sharma', registrationNumber: 'UP-PC-TEST-54321',
                    qualification: 'B.Pharm', photoUrl: 'https://x.in/p.jpg', consent: true }]
  };
  const css = fs.readFileSync(path.join(__dirname, '..', 'lib', 'pharmacy-public.css'), 'utf8');
  const phHtml = B.renderPreviewHtml(profile, null, { inlineCss: css, place: { area: 'Station Road', city: 'Gorakhpur' } });
  ok(phHtml.includes('<style>'), 'css inlined for recorded html');
  ok(!phHtml.includes('rel="stylesheet"'), 'no external css dependency');
  ok(phHtml.includes('UP-GKP-20-TEST-2026-001'), 'exact licence 20');
  ok(phHtml.includes('UP-PC-TEST-54321'), 'exact pharmacist reg');
  eq(B.validateGeneratedHtml(phHtml, profile).length, 0, 'fallback passes guardrail');
  ok(B.validateGeneratedHtml(phHtml + '<p>Order medicines online now</p>', profile).length > 0,
     'real online-sale claim still blocked');
  ok(B.validateGeneratedHtml(phHtml + '<p>Schedule H1 without a prescription</p>', profile).length > 0,
     'real prescription-free claim still blocked');

  // ── Wiring in website-builder.html ──
  const page = fs.readFileSync(path.join(__dirname, '..', 'website-builder.html'), 'utf8');
  ok(page.includes('lib/builder-generate.js'), 'builder-generate loaded');
  ok(page.includes('parseInvokeError'), 'real error body parsed');
  ok(page.includes('generateTemplateFallback'), 'template fallback wired');
  ok(page.includes('sbp_record_template_website_generation'), 'template RPC used');
  ok(page.includes('sbp_record_ai_website_generation'), 'legacy RPC fallback pre-121');
  ok(!page.includes("toast('Generation failed: ' + error.message"), 'generic toast removed');
  ok(page.includes('pharmacySubtypeSlug() : builderFieldValue'), 'canonical subtype sent');

  // ── Migration 121: no quota burn, access checked ──
  const mig = fs.readFileSync(path.join(__dirname, '..', 'db', 'migrations', '121_template_website_generation.sql'), 'utf8');
  ok(mig.includes('sbp_record_template_website_generation'), 'migration defines RPC');
  ok(!/ai_regenerations_used\s*=/.test(mig), 'no AI quota increment');
  ok(!/can_generate/.test(mig), 'not blocked by AI quota');
  ok(/owner_id = auth\.uid\(\)/.test(mig), 'owner check');
  ok(/'owner', 'manager'/.test(mig), 'manager staff allowed');

  // ── Edge function: provider fallback, timeout, structured code ──
  const edge = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'generate-ai-website', 'index.ts'), 'utf8');
  ok(edge.includes('medical_store: "pharmacy_retail"'), 'edge subtype alias');
  ok(edge.includes('trying next provider'), 'provider fallback');
  ok(edge.includes('AbortSignal.timeout'), 'provider timeout');
  ok(edge.includes('error: code, message: msg'), 'structured error code returned');
  ok(edge.includes('pharmacy_data:'), 'pharmacy data token filled');

  console.log('builder-generate: ' + n + ' assertions passed');
})().catch(err => { console.error(err); process.exit(1); });
