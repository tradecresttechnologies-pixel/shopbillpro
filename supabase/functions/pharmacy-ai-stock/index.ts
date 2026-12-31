// supabase/functions/pharmacy-ai-stock/index.ts
// AI Stock Update: photo(s) -> strict JSON extraction for OWNER REVIEW.
// This function NEVER writes stock. Photos are processed and discarded
// (never stored). Stock changes only after the owner taps
// "Apply Stock Update" in pharmacy.html.
//
// Auth: JWT required + user must own / be active staff of shop_id.
// Quota: per-shop daily scan limit counted in pharmacy_ai_stock_imports
//        (migration 116). Env PHARMACY_AI_DAILY_LIMIT overrides (default 10, sized for the Rs 499 Business plan).
// Key: Groq key fetched server-side exactly like generate-ai-website
//      (Vault RPC _internal_get_ai_secret 'groq_api_key', env fallback
//      GROQ_API_KEY). The key never reaches the client.
// Model: env PHARMACY_AI_VISION_MODEL, default qwen/qwen3.8-27b —
//        the only self-serve vision model on Groq (Preview) per
//        console.groq.com/docs/models checked 2026-12-31; the old
//        Llama 4 Scout default retired. Preview may be discontinued
//        at short notice: override via secret if scans model-error.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const GROQ_ENV_KEY = Deno.env.get("GROQ_API_KEY") ?? "";
const VISION_MODEL = Deno.env.get("PHARMACY_AI_VISION_MODEL") ??
  "qwen/qwen3.8-27b";
const DAILY_LIMIT = Math.max(1, parseInt(Deno.env.get("PHARMACY_AI_DAILY_LIMIT") ?? "10", 10) || 10);
const MAX_IMAGES = 5;
const MAX_IMAGE_CHARS = 2_800_000; // ~2 MB binary as base64 data URL
const MAX_ITEMS = 200;
const MODES = new Set(["purchase_bill", "medicine_box", "shelf_list", "expiry_check"]);
const SCHEDULES = new Set(["OTC", "H", "H1", "X", "C"]);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const sbAdmin = SUPABASE_SERVICE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY)
  : null;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function getGroqKey(): Promise<string> {
  if (sbAdmin) {
    try {
      const { data, error } = await sbAdmin.rpc("_internal_get_ai_secret", {
        p_key: "groq_api_key",
      });
      if (!error && data && typeof data === "string" && data.length > 10) return data;
      if (error) console.error("vault lookup error:", error.message);
    } catch (e) {
      console.error("vault lookup threw:", e);
    }
  }
  return GROQ_ENV_KEY;
}

/* ---- sanitize: mirror of lib/pharmacy-core.js (never invent) ---- */
function aiStr(v: unknown, max = 160): string | null {
  if (v == null) return null;
  const t = String(v).trim().slice(0, max);
  return t ? t : null;
}
function aiNum(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = parseFloat(String(v).replace(/[^0-9.\-]/g, ""));
  return isFinite(n) ? n : null;
}
function normalizeExpiry(v: string): string | null {
  let m = v.match(/^(\d{1,2})[\/\-](\d{2,4})$/);
  if (m) {
    const y = m[2].length === 2 ? "20" + m[2] : m[2];
    return `${y}-${m[1].padStart(2, "0")}-01`;
  }
  m = v.match(/^(\d{4})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-01`;
  m = v.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (m) {
    const y = m[3].length === 2 ? "20" + m[3] : m[3];
    return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return null;
}
function sanitizeItem(raw: any): any {
  raw = raw && typeof raw === "object" ? raw : {};
  const warnings: string[] = (Array.isArray(raw.warnings) ? raw.warnings : [])
    .map((w: unknown) => aiStr(w, 200)).filter(Boolean).slice(0, 6) as string[];
  let schedule = aiStr(raw.schedule, 12);
  schedule = schedule ? schedule.toUpperCase().replace(/^SCHEDULE\s+/, "") : null;
  if (schedule && !SCHEDULES.has(schedule)) {
    warnings.push(`Schedule "${schedule}" was not recognised; please confirm it.`);
    schedule = null;
  }
  let expiry = aiStr(raw.expiry, 30);
  if (expiry) {
    const norm = normalizeExpiry(expiry);
    if (!norm || isNaN(new Date(norm).getTime())) {
      warnings.push(`Expiry "${expiry}" could not be read as a date; please enter it.`);
      expiry = null;
    } else expiry = norm;
  }
  let manufactureDate = aiStr(raw.manufactureDate ?? raw.mfgDate, 30);
  if (manufactureDate) {
    const mn = normalizeExpiry(manufactureDate);
    manufactureDate = mn && !isNaN(new Date(mn).getTime()) ? mn : null;
  }
  let qty = aiNum(raw.qty);
  if (qty != null) qty = Math.round(qty * 1000) / 1000;
  let conf = aiNum(raw.confidence);
  conf = conf == null ? null : Math.max(0, Math.min(1, conf));
  if (conf != null && conf < 0.6) warnings.push("Low AI confidence — check every field against the photo.");
  if (!aiStr(raw.brand)) warnings.push("Medicine name could not be read.");
  if (qty == null) warnings.push("Quantity could not be read.");
  if (!expiry) warnings.push("Expiry date is missing.");
  if (!aiStr(raw.batch)) warnings.push("Batch number is missing.");
  return {
    brand: aiStr(raw.brand), generic: aiStr(raw.generic),
    strength: aiStr(raw.strength, 60), manufacturer: aiStr(raw.manufacturer),
    pack: aiStr(raw.pack, 80), batch: aiStr(raw.batch, 80),
    expiry, manufactureDate, qty, mrp: aiNum(raw.mrp), ptr: aiNum(raw.ptr),
    schedule, barcode: aiStr(raw.barcode, 40),
    confidence: conf, warnings,
  };
}
function sanitizeExtraction(raw: any): any {
  raw = raw && typeof raw === "object" ? raw : {};
  const doc = raw.document && typeof raw.document === "object" ? raw.document : {};
  const all = Array.isArray(raw.items) ? raw.items : [];
  return {
    document: {
      supplier: aiStr(doc.supplier), invoiceNo: aiStr(doc.invoiceNo, 80),
      invoiceDate: aiStr(doc.invoiceDate, 30), total: aiNum(doc.total),
    },
    items: all.slice(0, MAX_ITEMS).map(sanitizeItem),
    truncated: all.length > MAX_ITEMS,
  };
}

const MODE_HINT: Record<string, string> = {
  purchase_bill:
    "The photo is a supplier purchase bill / invoice for a medical store. Extract supplier, invoice number, invoice date, total, and every medicine line with quantity and rates.",
  medicine_box:
    "The photo shows medicine box(es) / strip(s). Extract brand, generic, strength, manufacturer, pack, batch, expiry, MRP and barcode if printed. Quantity is the number of packs visible only if clearly countable, else null.",
  expiry_check:
    "The photo shows the expiry side of medicine strip(s) / box(es). Extract ONLY brand, strength, batch, expiry, manufacture date and barcode if printed. Quantity, MRP and PTR must be null - this scan corrects expiry dates only and never changes quantity.",
  shelf_list:
    "The photo shows a shelf, stock list, or handwritten/printed stock sheet. Extract every medicine row you can read. Handwriting may be unclear: lower confidence and warn instead of guessing.",
};

function buildPrompt(mode: string): string {
  return [
    "You extract pharmacy stock data from photo(s) for an Indian medical store.",
    MODE_HINT[mode],
    "Reply with STRICT JSON ONLY. No markdown, no explanation. Shape:",
    '{"document":{"supplier":null,"invoiceNo":null,"invoiceDate":null,"total":null},',
    '"items":[{"brand":null,"generic":null,"strength":null,"manufacturer":null,',
    '"pack":null,"batch":null,"expiry":null,"manufactureDate":null,"qty":null,"mrp":null,"ptr":null,',
    '"schedule":null,"barcode":null,"confidence":0.0,"warnings":[]}]}',
    "Rules:",
    "- NEVER invent. Anything unreadable or not printed = null, plus a warning.",
    "- schedule: only if printed on the pack/bill (OTC, H, H1, X, C), else null. Do not guess schedule from the medicine name.",
    "- expiry as printed (MM/YYYY or MM/YY is fine). qty is packs/units as billed or counted.",
    "- mrp and ptr are numbers in rupees without symbols. ptr = purchase rate if shown.",
    "- confidence 0 to 1 per item: how sure you are the row is read correctly.",
    "- Merge the same medicine+batch across photos into one item; do not double count.",
    "- Maximum 200 items.",
  ].join("\n");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return json({ ok: false, error: "no_auth", message: "Please log in again, then scan." }, 401);
    }
    const body = await req.json().catch(() => null);
    const shopId = aiStr(body?.shop_id, 80);
    const mode = aiStr(body?.mode, 40) ?? "";
    const images: unknown[] = Array.isArray(body?.images) ? body.images : [];
    if (!shopId) return json({ ok: false, error: "missing_shop", message: "Shop not found. Reload the page." }, 400);
    if (!MODES.has(mode)) return json({ ok: false, error: "invalid_mode", message: "Choose what the photo shows, then scan." }, 400);
    if (!images.length || images.length > MAX_IMAGES) {
      return json({ ok: false, error: "invalid_images", message: `Add 1 to ${MAX_IMAGES} photos, then scan.` }, 400);
    }
    for (const img of images) {
      if (typeof img !== "string" ||
          !/^data:image\/(jpeg|png|webp);base64,/.test(img) ||
          img.length > MAX_IMAGE_CHARS) {
        return json({ ok: false, error: "invalid_image",
          message: "One photo is too large or not a JPG/PNG/WebP image. Retake it closer and try again." }, 400);
      }
    }

    const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await sb.auth.getUser();
    if (userErr || !userData?.user) {
      return json({ ok: false, error: "no_auth", message: "Please log in again, then scan." }, 401);
    }
    const userId = userData.user.id;

    // Shop access: owner or active staff (same rule as pharmacy RLS).
    let allowed = false;
    const shopRes = await sb.from("shops").select("id,owner_id,plan,plan_expires_at").eq("id", shopId).maybeSingle();
    if (shopRes.data?.owner_id === userId) allowed = true;
    if (!allowed) {
      const staffRes = await sb.from("shop_users").select("shop_id")
        .eq("shop_id", shopId).eq("user_id", userId).eq("is_active", true).maybeSingle();
      if (staffRes.data) allowed = true;
    }
    if (!allowed) {
      return json({ ok: false, error: "shop_access_denied",
        message: "This login does not have access to this shop." }, 403);
    }
    // Pricing gate (server-side, authoritative): AI Stock Update is
    // included in the Rs 499 Business plan, no extra charge. Staff
    // logins may not read shops.plan under RLS, so fall back to the
    // service-role client for the plan fields only.
    let plan = String(shopRes.data?.plan ?? "").toLowerCase();
    let planExpires = shopRes.data?.plan_expires_at ?? null;
    if (!plan && sbAdmin) {
      const pr = await sbAdmin.from("shops").select("plan,plan_expires_at")
        .eq("id", shopId).maybeSingle();
      plan = String(pr.data?.plan ?? "").toLowerCase();
      planExpires = pr.data?.plan_expires_at ?? null;
    }
    if (plan === "enterprise") plan = "business";
    if (planExpires && plan !== "free" && new Date(planExpires) < new Date()) plan = "free";
    if (plan !== "business") {
      return json({ ok: false, error: "business_plan_required",
        message: "AI Stock Update is included in the Rs 499 Business plan, with no extra charge. Upgrade to Business to scan photos. CSV and manual import remain available on your current plan." }, 402);
    }

    // Daily quota from scan/apply log (migration 116).
    const dayStart = new Date();
    dayStart.setUTCHours(0, 0, 0, 0);
    const quotaRes = await sb.from("pharmacy_ai_stock_imports")
      .select("id", { count: "exact", head: true })
      .eq("shop_id", shopId).eq("status", "scanned") // scans only; apply log must not double-count
      .gte("created_at", dayStart.toISOString());
    if (quotaRes.error) {
      return json({ ok: false, error: "migration_116_missing",
        message: "AI Stock Update is not set up yet (migration 116). Ask admin to run it. CSV and manual import still work." }, 503);
    }
    const used = quotaRes.count ?? 0;
    if (used >= DAILY_LIMIT) {
      return json({ ok: false, error: "quota_exhausted",
        message: `Daily AI scan limit reached (${DAILY_LIMIT} scans). Use CSV or manual import today, or scan again tomorrow.`,
        quota: { used, limit: DAILY_LIMIT, remaining: 0 } }, 429);
    }

    const apiKey = await getGroqKey();
    if (!apiKey) {
      return json({ ok: false, error: "groq_api_key_not_configured",
        message: "AI is not configured yet (Groq key missing). Ask admin to set it. CSV and manual import still work." }, 503);
    }

    const content: any[] = [{ type: "text", text: buildPrompt(mode) }];
    for (const img of images) {
      content.push({ type: "image_url", image_url: { url: img } });
    }
    const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: VISION_MODEL,
        messages: [{ role: "user", content }],
        max_tokens: 8192,
        temperature: 0.1,
        response_format: { type: "json_object" },
      }),
    });
    if (!groqRes.ok) {
      const txt = (await groqRes.text()).slice(0, 300);
      console.error("groq vision error:", groqRes.status, txt);
      const modelGone = groqRes.status === 404 || /model_not_found|does not exist|do not have access/i.test(txt);
      return json({ ok: false,
        error: modelGone ? "ai_model_unavailable" : "ai_scan_failed",
        message: modelGone
          ? "AI photo reading is unavailable right now. Please contact ShopBillPro support. CSV and manual import still work. (Support code: ai_model_unavailable)"
          : "AI could not read this photo. Try a clearer, closer photo, or use CSV/manual import." }, 502);
    }
    const groqData = await groqRes.json();
    const text = groqData?.choices?.[0]?.message?.content ?? "";
    let parsed: any = null;
    try {
      parsed = JSON.parse(String(text).replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, ""));
    } catch (_e) { parsed = null; }
    if (!parsed || !Array.isArray(parsed.items)) {
      return json({ ok: false, error: "ai_bad_response",
        message: "AI reply could not be read. Retake the photo in good light, straight and close, then scan again." }, 502);
    }
    const extraction = sanitizeExtraction(parsed);

    // Log the scan for quota (metadata only — photo is discarded).
    const logRes = await sb.from("pharmacy_ai_stock_imports").insert({
      shop_id: shopId, mode, apply_mode: "add", status: "scanned",
      model: VISION_MODEL, photo_count: images.length,
      item_count: extraction.items.length,
      document: extraction.document, created_by: userId,
    }).select("id").single();
    if (logRes.error) console.error("ai scan log failed:", logRes.error.message);

    return json({
      ok: true, mode, model: VISION_MODEL,
      document: extraction.document, items: extraction.items,
      truncated: extraction.truncated,
      quota: { used: used + 1, limit: DAILY_LIMIT, remaining: Math.max(0, DAILY_LIMIT - used - 1) },
      note: "Review every row. Stock changes only when you tap Apply Stock Update.",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("pharmacy-ai-stock error:", msg);
    return json({ ok: false, error: "scan_failed",
      message: "AI scan failed. CSV and manual import still work." }, 500);
  }
});
