'use strict';
/* Groq model_not_found fix (2026-12-31).
 * Run: node tests/groq-model.test.js */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const G = require('../lib/builder-generate.js');
const P = require('../lib/builder-preview.js');
let n = 0;
function ok(c, m) { assert.ok(c, m); n++; }
function eq(a, e, m) { assert.strictEqual(a, e, m); n++; }
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const edge = read('supabase/functions/generate-ai-website/index.ts');
const vision = read('supabase/functions/pharmacy-ai-stock/index.ts');
const legacy = read('supabase/functions/generate-website/index.ts');

// Current production defaults, env-overridable, no retired models.
ok(edge.includes('Deno.env.get("GROQ_MODEL") ?? "openai/gpt-oss-120b"'), 'default gpt-oss-120b');
ok(edge.includes('Deno.env.get("GROQ_FALLBACK_MODEL") ?? "openai/gpt-oss-20b"'), 'fallback gpt-oss-20b');
ok(!edge.includes('llama-3.3-70b-versatile"'), 'enterprise-only llama not used');
ok(!legacy.includes('mixtral-8x7b-32768'), 'retired mixtral gone');
ok(legacy.includes('openai/gpt-oss-120b'), 'legacy function on production model');
ok(vision.includes('"qwen/qwen3.8-27b"'), 'vision default qwen3.8-27b');
ok(!vision.includes('llama-4-scout'), 'retired scout gone');
ok(vision.includes('PHARMACY_AI_VISION_MODEL'), 'vision env override kept');

// Automatic fallback on model_not_found only.
ok(edge.includes('isModelNotFound'), 'model_not_found detector');
ok(edge.includes('msg !== "groq_model_not_found"'), 'fallback only on model_not_found');
ok(edge.includes('callGroqModel(prompt, apiKey, GROQ_FALLBACK_MODEL)'), 'fallback call wired');
ok(edge.includes('reasoning_effort: "low"'), 'gpt-oss reasoning capped for HTML');

// Raw provider JSON never reaches owner.
ok(!edge.includes('txt.slice(0, 200)}`'), 'no raw provider text in thrown error');
ok(edge.includes('console.error("groq error"'), 'raw detail server-log only');
let e = G.explainGenerationError({ message: 'groq_api_error: 404 {"error":{"message":"The model `llama-3.3-70b-versatile` does not exist or you do not have access to it","code":"model_not_found"}}' });
eq(e.code, 'ai_model_unavailable', 'model_not_found support code');
ok(!e.plain.includes('{') && !e.plain.includes('llama'), 'plain English, no raw JSON/model name');
e = G.explainGenerationError({ message: '{"error":{"message":"boom","code":"x"}}' });
ok(!e.plain.includes('{'), 'unknown raw JSON hidden');
e = G.explainGenerationError({ message: 'groq_model_not_found' });
eq(e.code, 'ai_model_unavailable', 'server code mapped');
const st = P.aiStatus({ code: 'ai_model_unavailable' });
ok(st.text.includes('contact ShopBillPro support'), 'status line support wording');
ok(st.text.includes('template mode'), 'status line template publishable');
ok(vision.includes('ai_model_unavailable'), 'vision plain support code');

console.log('groq-model: ' + n + ' assertions passed');
