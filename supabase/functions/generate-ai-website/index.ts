// supabase/functions/generate-ai-website/index.ts  (v3.5 — HIGHLIGHTS_DATA token for prompt v4 / migration 087.1+088)
//
// Passes {ROOMS_DATA} and {AMENITIES_DATA} to the prompt template.
// The AI builds room cards and amenity lists from the shop owner's real
// data instead of inventing them. Also removes all Claude/Anthropic
// references from the user-facing flow — branding is "ShopBill Pro AI".
//
// v3.11 (this file): single-page focused, multi-page routing removed
//
// CHANGES vs v3.10:
//   • Removed page_slug routing (only 'home' generated now)
//   • Kept {SHOP_SLUG} and {PHONE} substitution from v3.10
//   • Added phone fallback: direct shops table fetch if state RPC empty
//
// ARCHITECTURE NOTE:
// Single-page model. Multi-page experiment rolled back. sbp_website_pages
// table stays as future infrastructure but isn't used by this version.
//
// CHANGES vs v3.7:
//   • Accepts optional 'page_slug' in request body (defaults to 'home').
//   • Passes page_slug to get_active_ai_prompt + sbp_record_ai_website_generation.
//   • Client orchestrates multi-page generation via N calls — each call
//     generates ONE page, fits inside Supabase Edge Function worker budget.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL         = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY    = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const ANTHROPIC_ENV_KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
const GROQ_ENV_KEY      = Deno.env.get("GROQ_API_KEY") ?? "";
// Groq production models (console.groq.com/docs/models, checked
// 2026-12-31): llama-3.3-70b-versatile moved to Enterprise-only
// (2026-08-16) -> model_not_found on Developer accounts. Default
// openai/gpt-oss-120b, fallback openai/gpt-oss-20b. Override either
// via Edge Function secrets GROQ_MODEL / GROQ_FALLBACK_MODEL.
const GROQ_MODEL = Deno.env.get("GROQ_MODEL") ?? "openai/gpt-oss-120b";
const GROQ_FALLBACK_MODEL = Deno.env.get("GROQ_FALLBACK_MODEL") ?? "openai/gpt-oss-20b";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const sbAdmin = SUPABASE_SERVICE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY)
  : null;

/** Provider name → Vault secret name. Both 'claude' and 'anthropic' map to
 *  anthropic_api_key (Anthropic the company makes Claude the model). */
function vaultKeyFor(provider: string): { keyName: string; envFallback: string } {
  const p = (provider || "").toLowerCase();
  if (p === "groq") {
    return { keyName: "groq_api_key", envFallback: GROQ_ENV_KEY };
  }
  // Default: claude/anthropic
  return { keyName: "anthropic_api_key", envFallback: ANTHROPIC_ENV_KEY };
}

async function getApiKey(provider: string): Promise<string> {
  const { keyName, envFallback } = vaultKeyFor(provider);
  // Edge Function Secret (GROQ_API_KEY / ANTHROPIC_API_KEY) wins over
  // Vault: support rotates a rejected key in Dashboard > Edge
  // Functions > Secrets, and a stale Vault copy must not silently
  // override the fresh secret (2026-12-31 ai_key_invalid loop).
  if (envFallback && envFallback.length > 10) return envFallback;
  if (sbAdmin) {
    try {
      const { data, error } = await sbAdmin.rpc("_internal_get_ai_secret", { p_key: keyName });
      if (!error && data && typeof data === "string" && data.length > 10) {
        return data;
      }
      if (error) console.error("vault lookup error:", error);
    } catch (e) {
      console.error("vault lookup threw:", e);
    }
  }
  return envFallback;
}

function fillTemplate(tpl: string, p: Record<string, string>): string {
  return tpl
    .replaceAll("{SHOP_NAME}",         p.shop_name)
    .replaceAll("{SHOP_SLUG}",         p.shop_slug || "shop")
    .replaceAll("{BUSINESS_TYPE}",     p.business_type)
    .replaceAll("{HEADLINE}",          p.headline)
    .replaceAll("{DESCRIPTION}",       p.description)
    .replaceAll("{DESIGN_STYLE}",      p.design_style)
    .replaceAll("{COLOR_PRIMARY}",     p.color_primary)
    .replaceAll("{COLOR_PRIMARY_HEX}", p.color_primary_hex)
    .replaceAll("{COLOR_ACCENT}",      p.color_accent)
    .replaceAll("{COLOR_ACCENT_HEX}",  p.color_accent_hex)
    .replaceAll("{HERO_IMAGE_URL}",    p.hero_image_url || "")
    .replaceAll("{PHONE}",             p.phone || "")
    .replaceAll("{ROOMS_DATA}",        p.rooms_data    || "(none provided — invent 3 plausible rooms)")
    .replaceAll("{AMENITIES_DATA}",    p.amenities_data || "(none provided — invent 6 relevant amenities)")
    .replaceAll("{HIGHLIGHTS_DATA}",   p.highlights_data || "(none provided — invent 3-4 plausible items based on business type)")
    .replaceAll("{VERTICAL_SPEC}",     p.vertical_spec || "")
    .replaceAll("{PHARMACY_DATA}",     p.pharmacy_data || "");
}


/* ── Pharmacy vertical guardrails ──────────────────────────────────
 * Mirrors lib/pharmacy-builder.js. The client sends body.pharmacy +
 * body.business_subtype + a strict vertical_spec; the server re-checks
 * mandatory licence/pharmacist fields, appends the spec to the prompt
 * (template token or not), and refuses to record generated HTML that
 * drops the exact licence/registration numbers or adds forbidden
 * online-sale / government-approval claims. */
const PHARMACY_SUBTYPES: Record<string, string> = {
  pharmacy: "pharmacy_retail", pharmacy_retail: "pharmacy_retail",
  medical_store: "pharmacy_retail", wholesale_pharmacy: "pharmacy_wholesale",
  retail_wholesale_pharmacy: "pharmacy_retail_wholesale",
  hospital_pharmacy: "pharmacy_hospital", pharmacy_hospital: "pharmacy_hospital",
  pharmacy_wholesale: "pharmacy_wholesale",
  pharmacy_retail_wholesale: "pharmacy_retail_wholesale",
  jan_aushadhi: "pharmacy_jan_aushadhi", pharmacy_jan_aushadhi: "pharmacy_jan_aushadhi",
};
function pharmacySubtypeOf(body: any): string {
  const raw = String(body?.business_subtype || body?.pharmacy?.subtype || "").toLowerCase();
  return PHARMACY_SUBTYPES[raw] || "";
}
function pharmacyErrors(body: any): string[] {
  const sub = pharmacySubtypeOf(body);
  if (!sub) return [];
  const p = body.pharmacy || {};
  const errors: string[] = [];
  const need = (v: any, label: string) => { if (!String(v || "").trim()) errors.push(label + " is required."); };
  need(p.storeName, "Pharmacy name"); need(p.licenceHolder, "Licence holder name");
  need(p.premisesAddress, "Licensed premises address"); need(p.ownerName, "Owner name");
  need(p.openingHours, "Opening hours");
  const forms = sub === "pharmacy_wholesale" ? ["20B", "21B"]
    : sub === "pharmacy_retail_wholesale" ? ["20", "21", "20B", "21B"] : ["20", "21"];
  if (p.stocksScheduleX) forms.push("20F");
  for (const form of forms) {
    const lic = (p.licences || []).find((l: any) => String(l.form).toUpperCase() === form);
    if (!lic?.number) errors.push("Drug licence Form " + form + " number is required.");
    else if (!lic.validUntil) errors.push("Drug licence Form " + form + " validity date is required.");
  }
  const ph = (p.pharmacists || [])[0] || {};
  need(ph.name, "Registered pharmacist name");
  need(ph.registrationNumber, "Pharmacist registration number");
  need(ph.qualification, "Pharmacist qualification");
  need(ph.photoUrl, "Pharmacist photograph");
  if (ph.consent !== true) errors.push("Pharmacist consent for public display is required.");
  if (!/^[6-9][0-9]{9}$/.test(String(p.phone || "").replace(/\D/g, "").slice(-10))) {
    errors.push("Valid 10-digit store phone number is required.");
  }
  return errors;
}
function pharmacyPromptBlock(body: any): string {
  const sub = pharmacySubtypeOf(body);
  if (!sub) return "";
  const clientSpec = String(body.vertical_spec || "");
  if (clientSpec.includes("PHARMACY WEBSITE")) return "\n\n" + clientSpec;
  const p = body.pharmacy || {};
  const hospital = sub === "pharmacy_hospital";
  return "\n\nPHARMACY WEBSITE — STRICT COMPLIANCE SPEC (overrides any generic instruction):\n" +
    "Premium healthcare design. Sections: sticky top bar (Open Now, Call/WhatsApp/Directions, Hindi/English toggle), " +
    "hero trust badges, licence strip, services, pharmacist card, licence details, weekly medicine stock search, store info/hours, FAQ, footer disclaimer.\n" +
    "EXACT ENTERED DATA (copy character for character, never invent): " + JSON.stringify(p) + "\n" +
    "Never invent licence numbers, pharmacist details, prices, medicines or claims; missing data stays a flagged [MISSING: ...] placeholder. " +
    "Never claim government/FSDA approval. This is an information page, NOT an online medicine store: no order/buy online, cart or checkout. " +
    "Schedule H, H1 and X medicines only against a valid doctor prescription, by or under the registered pharmacist; never suggest substitution. " +
    (hospital ? "Hospital pharmacy: show manufacturer, generic, PTR and PTC." : "Retail: never show PTR/PTC or purchase prices.") +
    " Pharmacy schema JSON-LD with exact licence identifiers, pharmacist, hours, address. " +
    "BILINGUAL mandatory: complete Hindi (Devanagari) + English for every UI string (hero, services, licence/pharmacist labels, stock, search placeholder, chips, open/closed in Asia/Kolkata, enquiry, FAQ, footer disclaimer, title/meta). EN | हिंदी header toggle, localStorage sbp_public_lang, ?lang=hi shareable, default English, Hindi-browser suggestion only (no forced redirect), html lang switches, hreflang en/hi/x-default. Owner-entered names/address/licence/pharmacist/medicine names stay exact in both languages, never translated.";
}
function pharmacyHtmlErrors(html: string, body: any): string[] {
  const sub = pharmacySubtypeOf(body);
  if (!sub) return [];
  const errors: string[] = [];
  const cleaned = html
    .replace(/not an online medicine store/gi, "")
    .replace(/can i order medicines online[^<]*/gi, "")
    .replace(/\bOTC\b[\s\S]{0,160}?without (a )?prescription/gi, "OTC")
    .replace(/[^<>]*do not need a prescription[^<>]*/gi, "");
  if (/fsda[\s-]*approved|government[\s-]*approved|approved by (the )?(fsda|government|drug)/i.test(cleaned)) {
    errors.push("forbidden government/FSDA approval claim");
  }
  if (/order medicines online|buy medicines online|order online|online medicine store|add to cart|checkout/i.test(cleaned)) {
    errors.push("forbidden online medicine sale claim");
  }
  if (/no prescription (needed|required)|without (a )?prescription/i.test(cleaned)) {
    errors.push("forbidden prescription-free claim");
  }
  const p = body.pharmacy || {};
  for (const lic of (p.licences || [])) {
    if (lic.number && !html.includes(String(lic.number))) {
      errors.push("missing Drug Licence Form " + lic.form + " number");
    }
  }
  const ph = (p.pharmacists || [])[0] || {};
  if (ph.registrationNumber && !html.includes(String(ph.registrationNumber))) {
    errors.push("missing pharmacist registration number");
  }
  if (sub !== "pharmacy_hospital" && /\bPTR\b|\bPTC\b/.test(html)) {
    errors.push("retail site must not show PTR/PTC");
  }
  return errors;
}

async function callClaude(prompt: string, apiKey: string): Promise<{ html: string; in_tokens: number; out_tokens: number }> {
  if (!apiKey) throw new Error("anthropic_api_key_missing");

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    signal: AbortSignal.timeout(50000),
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: 8192,
      messages: [{ role: "user", content: prompt }],
    }),
  });

  if (!res.ok) {
    const txt = await res.text();
    console.error("claude error", res.status, txt.slice(0, 300));
    throw new Error(`claude_api_error: ${res.status}`);
  }

  const data = await res.json();
  const block = data?.content?.find((c: { type: string }) => c.type === "text");
  if (!block?.text) throw new Error("claude_no_text_block");

  let html = block.text.trim();
  const m = html.match(/```html\s*([\s\S]*?)```/i);
  if (m) html = m[1].trim();
  if (!html.startsWith("<!DOCTYPE") && !html.startsWith("<html")) {
    throw new Error("claude_invalid_html");
  }

  return {
    html,
    in_tokens:  data?.usage?.input_tokens  ?? 0,
    out_tokens: data?.usage?.output_tokens ?? 0,
  };
}

function isModelNotFound(status: number, txt: string): boolean {
  return status === 404 || /model_not_found|does not exist|do not have access to it/i.test(txt);
}

async function callGroqModel(prompt: string, apiKey: string, model: string) {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    signal: AbortSignal.timeout(50000),
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: prompt }],
      max_tokens: 16384,
      reasoning_effort: "low",
    }),
  });
  if (!res.ok) {
    const txt = await res.text();
    // Raw provider JSON stays in server logs only — owner toast gets
    // a plain-English support code, never provider internals.
    console.error("groq error", model, res.status, txt.slice(0, 300));
    if (isModelNotFound(res.status, txt)) throw new Error("groq_model_not_found");
    if (res.status === 401 || res.status === 403) throw new Error("groq_api_error: 401");
    if (res.status === 429) throw new Error("groq_api_error: 429 rate limit");
    throw new Error(`groq_api_error: ${res.status}`);
  }
  return res;
}

async function callGroq(prompt: string, apiKey: string): Promise<{ html: string; in_tokens: number; out_tokens: number }> {
  if (!apiKey) throw new Error("groq_api_key_missing");
  let res: Response;
  try {
    res = await callGroqModel(prompt, apiKey, GROQ_MODEL);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg !== "groq_model_not_found" || GROQ_FALLBACK_MODEL === GROQ_MODEL) throw e;
    console.error("groq model fallback", GROQ_MODEL, "->", GROQ_FALLBACK_MODEL);
    res = await callGroqModel(prompt, apiKey, GROQ_FALLBACK_MODEL);
  }

  const data = await res.json();
  let html = data?.choices?.[0]?.message?.content?.trim() ?? "";
  if (!html) throw new Error("groq_empty_response");

  const m = html.match(/```html\s*([\s\S]*?)```/i);
  if (m) html = m[1].trim();
  if (!html.startsWith("<!DOCTYPE") && !html.startsWith("<html")) {
    throw new Error("groq_invalid_html");
  }

  return {
    html,
    in_tokens:  data?.usage?.prompt_tokens     ?? 0,
    out_tokens: data?.usage?.completion_tokens ?? 0,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const startedAt = Date.now();
  let shopId: string | null = null;
  let shopName: string | null = null;
  let providerUsed = "claude";
  let promptTemplate = "website_v1";

  try {
    if (req.method !== "POST") {
      return new Response(JSON.stringify({ ok: false, error: "method_not_allowed" }), {
        status: 405,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ ok: false, error: "no_auth" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const required = [
      "shop_name","business_type","headline","description","design_style",
      "color_primary","color_primary_hex","color_accent","color_accent_hex",
    ];
    for (const k of required) {
      if (!body[k] || typeof body[k] !== "string") {
        return new Response(
          JSON.stringify({ ok: false, error: "missing_field", field: k }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }
    shopName = body.shop_name;

    // Pharmacy: mandatory licence/pharmacist fields, checked server-side
    // before any AI spend. Client validation alone is not trusted.
    const phErrors = pharmacyErrors(body);
    if (phErrors.length) {
      return new Response(
        JSON.stringify({ ok: false, error: "pharmacy_fields_missing", errors: phErrors }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // v3.8: which page to generate. Default 'home' for backward compat.
    const VALID_PAGES = new Set(["home","menu","about","gallery","contact",
                                  "services","rooms","amenities","stylists","doctors",
                                  "products","catalogue","courses","faculty","shop"]);
    const pageSlug = (typeof body.page_slug === "string" && body.page_slug.trim())
                       ? body.page_slug.trim().toLowerCase()
                       : "home";
    if (!VALID_PAGES.has(pageSlug)) {
      return new Response(
        JSON.stringify({ ok: false, error: "invalid_page_slug", value: pageSlug }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // v3.11: single-page architecture — always fetch the 'home' prompt.
    const promptPageSlug = "home";

    const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });

    // 1. Pre-flight quota check
    const stateResp = await sb.rpc("sbp_get_website_builder_state");
    if (stateResp.error) throw new Error("state_rpc_failed: " + stateResp.error.message);
    const state = stateResp.data as { ok: boolean; shop?: { id?: string }; tier?: { can_generate?: boolean; block_reason?: string; used_this_month?: number; monthly_limit?: number; remaining?: number; reset_date?: string } };
    if (!state?.ok) {
      return new Response(JSON.stringify({ ok: false, error: "no_shop" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!state.tier?.can_generate) {
      // Quota counts SUCCESSFUL AI generations only (record RPC runs
      // after provider success); this pre-flight check itself and any
      // provider/key failure never consume quota. Template fallback
      // on the client is never quota-blocked.
      return new Response(
        JSON.stringify({ ok: false, error: "quota_exhausted", reason: state.tier?.block_reason,
          used: state.tier?.used_this_month ?? null, limit: state.tier?.monthly_limit ?? null,
          remaining: 0, reset_date: state.tier?.reset_date ?? null }),
        { status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    shopId = state.shop?.id ?? null;

    // v3.10/3.11: extract slug + phone for fillTemplate substitution.
    // v3.11 adds direct-fetch fallback for phone (state RPC doesn't return it).
    const shopSlugVal = (state as any)?.website?.slug || "";
    let shopPhoneRaw: string = (state as any)?.shop?.phone
                            || (state as any)?.shop?.wa
                            || "";
    if (!shopPhoneRaw && shopId) {
      try {
        const phoneResp = await sb.from("shops")
          .select("phone, wa")
          .eq("id", shopId)
          .maybeSingle();
        if (phoneResp.data) {
          shopPhoneRaw = phoneResp.data.phone || phoneResp.data.wa || "";
        }
      } catch (e) {
        console.warn("phone fallback fetch failed:", e);
      }
    }
    const phoneDigits = String(shopPhoneRaw).replace(/[^0-9]/g, "");
    const shopPhoneNormalized = phoneDigits.length === 10 ? "91" + phoneDigits
                              : phoneDigits.length >= 11 ? phoneDigits
                              : "";

    // 1b. NEW (v3.2+): Fetch shop generation context (hero photo + v3.3 rooms + amenities)
    let heroImageUrl  = "";
    let roomsData     = "";
    let amenitiesData = "";
    let highlightsData = "";
    if (shopId) {
      try {
        const ctxResp = await sb.rpc("sbp_get_website_generation_context", { p_shop_id: shopId });
        if (!ctxResp.error && ctxResp.data?.ok) {
          heroImageUrl = (ctxResp.data.hero_image_url as string) || "";

          // v3.3: format rooms for prompt
          const rooms = ctxResp.data.rooms as Array<Record<string, string>> || [];
          if (rooms.length > 0) {
            roomsData = rooms.map((r, i) => {
              const parts = [`Room ${i+1}: ${r.name || 'Room'}`];
              if (r.price)       parts.push(`Price: ₹${r.price}/night`);
              if (r.capacity)    parts.push(`Capacity: ${r.capacity} guests`);
              if (r.bed)         parts.push(`Bed: ${r.bed}`);
              if (r.description) parts.push(`Description: ${r.description}`);
              return parts.join(" | ");
            }).join("\n");
          }

          // v3.3: format amenities for prompt
          const amenities = ctxResp.data.amenities as string[] || [];
          if (amenities.length > 0) {
            amenitiesData = amenities.join(", ");
          }

          // v3.5: format highlights for prompt (087.1+088 — universal real data)
          const highlights = ctxResp.data.highlights_data as Array<Record<string, string>> || [];
          if (highlights.length > 0) {
            highlightsData = highlights.map((h, i) => {
              const parts = [`Item ${i+1}: ${h.name || ''}`];
              if (h.price)       parts.push(`Price: ₹${h.price}`);
              if (h.category)    parts.push(`Category: ${h.category}`);
              if (h.description) parts.push(`Description: ${h.description}`);
              return parts.join(" | ");
            }).join("\n");
          }
        } else if (ctxResp.error) {
          console.warn("hero context fetch failed:", ctxResp.error.message);
        }
      } catch (e) {
        console.warn("hero context fetch threw:", e);
      }
    }

    // 2. Fetch active prompt template (page_slug='home', single-page only)
    const promptResp = await sb.rpc("get_active_ai_prompt", {
      p_name: "website_v1",
      p_page_slug: promptPageSlug
    });
    if (promptResp.error || !promptResp.data?.ok) {
      throw new Error("no_active_prompt_template");
    }
    const tplText = promptResp.data.prompt_text as string;
    promptTemplate = `${promptResp.data.name}:v${promptResp.data.version}`;

    // 2b. v3.7 — resolve provider from admin_settings per-tier config.
    // Falls back to prompt template's `provider` column if the resolver
    // is not yet deployed (i.e. 095 hasn't run yet) so existing systems
    // don't break on partial deploy.
    const planRaw = (state.shop?.plan || "free").toLowerCase();
    const planNorm = (planRaw === "enterprise") ? "business" : planRaw;
    let resolvedProvider: string | null = null;
    if (sbAdmin) {
      try {
        const r = await sbAdmin.rpc("_internal_resolve_ai_provider", { p_plan: planNorm });
        if (!r.error && typeof r.data === "string" && (r.data === "claude" || r.data === "groq")) {
          resolvedProvider = r.data;
        } else if (r.error) {
          console.warn("provider resolver error:", r.error.message);
        }
      } catch (e) {
        console.warn("provider resolver threw:", e);
      }
    }
    providerUsed = resolvedProvider ?? (promptResp.data.provider ?? "claude");
    console.log(`[v3.11] plan=${planNorm} slug=${shopSlugVal} phone_len=${shopPhoneNormalized.length} provider=${providerUsed}`);

    const filledPrompt = fillTemplate(tplText, {
      ...body,
      hero_image_url:  heroImageUrl,
      rooms_data:      roomsData,
      amenities_data:  amenitiesData,
      highlights_data: highlightsData,
      // v3.10: real values resolved from state, not from form body
      shop_slug:       shopSlugVal,
      phone:           shopPhoneNormalized,
      pharmacy_data:   body.pharmacy ? JSON.stringify(body.pharmacy) : "",
    }) + pharmacyPromptBlock(body) +
      "\n\nBILINGUAL (mandatory, all shop types): generate complete Hindi (Devanagari, simple proper Hindi) + English versions of every UI string — headings, buttons, services labels, search/enquiry labels, open/closed status, footer, title and meta description. Prominent EN | हिंदी header toggle; save choice in localStorage sbp_public_lang; ?lang=hi shareable link; default English; Hindi browser only shows a हिंदी में देखें suggestion, never forced redirect; html lang switches en/hi; hreflang en/hi/x-default alternate links. Owner-entered shop name, address, prices, service/product names stay exactly as entered in both languages — never translate proper nouns or numbers.";

    // 3+4. Call provider; if its key is missing or the call fails, try
    // the other provider before giving up (client template fallback is
    // the last resort, not the first).
    const primary = providerUsed.toLowerCase() === "groq" ? "groq" : "claude";
    const order = [primary, primary === "groq" ? "claude" : "groq"];
    let result: { html: string; in_tokens: number; out_tokens: number } | null = null;
    let lastErr: Error | null = null;
    for (const prov of order) {
      const key = await getApiKey(prov);
      if (!key) {
        const { keyName } = vaultKeyFor(prov);
        lastErr = new Error(`${keyName}_not_configured`);
        console.warn(`[generate] ${prov} key not configured, trying next provider`);
        continue;
      }
      try {
        result = prov === "groq" ? await callGroq(filledPrompt, key)
                                 : await callClaude(filledPrompt, key);
        providerUsed = prov;
        break;
      } catch (e) {
        lastErr = e instanceof Error ? e : new Error(String(e));
        console.warn(`[generate] ${prov} failed: ${lastErr.message}; trying next provider`);
      }
    }
    if (!result) throw lastErr ?? new Error("ai_provider_unavailable");

    // 4b. Pharmacy guardrail: never record non-compliant generated HTML.
    const htmlErrors = pharmacyHtmlErrors(result.html, body);
    if (htmlErrors.length) {
      throw new Error("pharmacy_guardrail_failed: " + htmlErrors.join("; "));
    }

    // 5. Record successful generation
    const recResp = await sb.rpc("sbp_record_ai_website_generation", {
      p_payload: {
          page_slug:         pageSlug,
        generated_html:    result.html,
        design_style:      body.design_style,
        color_primary:     body.color_primary,
        color_primary_hex: body.color_primary_hex,
        color_accent:      body.color_accent,
        color_accent_hex:  body.color_accent_hex,
        headline:          body.headline,
        description:       body.description,
        business_type:     body.business_type,
        provider:          providerUsed,
      },
    });
    if (recResp.error) throw new Error("record_rpc_failed: " + recResp.error.message);
    if (!recResp.data?.ok) {
      return new Response(JSON.stringify(recResp.data), {
        status: 402,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 6. Log success
    await sb.rpc("log_ai_generation", {
      p_payload: {
        shop_id:           shopId,
        shop_name:         shopName,
        provider:          providerUsed,
        prompt_template:   promptTemplate,
        status:            "success",
        input_tokens:      String(result.in_tokens),
        output_tokens:     String(result.out_tokens),
        generation_time_ms: String(Date.now() - startedAt),
        request_payload:   body,
      },
    });

    return new Response(
      JSON.stringify({
        ok: true,
        page_slug: pageSlug,
        website_id: recResp.data.website_id,
        slug:       recResp.data.slug,
        html_length: result.html.length,
        provider:    providerUsed,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );

  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("generate-ai-website error:", msg);

    try {
      const authHeader = req.headers.get("Authorization") ?? "";
      if (authHeader.startsWith("Bearer ")) {
        const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
          global: { headers: { Authorization: authHeader } },
        });
        await sb.rpc("log_ai_generation", {
          p_payload: {
            shop_id:           shopId,
            shop_name:         shopName,
            provider:          providerUsed,
            prompt_template:   promptTemplate,
            status:            "failure",
            error_message:    msg,
            generation_time_ms: String(Date.now() - startedAt),
          },
        });
      }
    } catch (_logErr) { /* swallow */ }

    const code = msg.split(":")[0].trim().replace(/\s+/g, "_") || "generation_failed";
    return new Response(
      JSON.stringify({ ok: false, error: code, message: msg }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
