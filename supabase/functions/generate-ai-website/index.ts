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
/* Owner-chosen template layout direction (mirrors lib/template-library.js).
   Design direction only; compliance/bilingual/exact-data rules still apply. */
const TEMPLATE_DIRECTIONS: Record<string, string> = {
  "modern-tech-glass": "Modern Tech Glass: gradient-mesh hero, glass badges, rounded cards; order services, gallery, trust, stock, visit, FAQ.",
  "classic-trust": "Classic Trust: light trust banner, serif headings, flat bordered cards; licence/pharmacist trust first, then services, stock, gallery, visit, FAQ.",
  "minimal-clean": "Minimal Clean: plain white compact hero, light sans, airy spacing, flat shadowless cards; order services, stock, trust, FAQ, visit, gallery.",
  "bold-hero": "Bold Hero: full-height poster hero, uppercase extra-bold headline, large-radius cards; gallery first, then services, stock, trust, visit, FAQ.",
  "compact-catalog": "Compact Catalog: slim hero strip, dense small card grid, stock/catalog first, then services, trust, visit, FAQ, gallery.",
  "premium-dark": "Premium Dark: dark glass with neon accent, light text on dark cards; gallery and stock up front, then services, trust, visit, FAQ.",
  "friendly-neighbourhood": "Friendly Neighbourhood: warm rounded banner, extra-rounded cards; order services, gallery, visit, stock, trust, FAQ.",
  "luxury-serif": "Luxury Serif: centred editorial serif hero, gold accents, sharp cards; trust first, then gallery, services, stock, visit, FAQ.",
};
function templateDirectionBlock(body: any): string {
  const id = String(body?.template_id || body?.pharmacy?.template || "").toLowerCase();
  const dir = TEMPLATE_DIRECTIONS[id];
  return dir ? "\n\nOWNER-CHOSEN WEBSITE TEMPLATE — follow this layout closely: " + dir : "";
}
function pharmacyPromptBlock(body: any): string {
  const sub = pharmacySubtypeOf(body);
  if (!sub) return "";
  const clientSpec = String(body.vertical_spec || "");
  if (clientSpec.includes("PHARMACY WEBSITE")) return "\n\n" + clientSpec;
  const p = body.pharmacy || {};
  const hospital = sub === "pharmacy_hospital";
  return "\n\nPHARMACY WEBSITE — STRICT COMPLIANCE SPEC (overrides any generic instruction):\n" +
    "Premium modern-tech design in the owner-chosen theme (pharmacy.theme: teal-medical | midnight-tech | emerald-fresh | royal-indigo): gradient-mesh hero with subtle grid/glow, sticky glass header, glass trust badges, rounded premium cards, scroll-reveal motion, professional type scale, no heavy libraries, lazy-load images. Medicine stock as a responsive card grid with search/filter; owner-uploaded medicine photo when provided, otherwise a premium initials tile with subcategory label — never a fake/stock medicine photo, never a broken image. Gallery photos OPTIONAL: hero/about carousel only when provided, otherwise gradient art panel. Sections: sticky top bar (Open/Closed computed live in Asia/Kolkata, never hardcoded, Call/WhatsApp/Directions, Hindi/English toggle), " +
    "hero trust badges, licence strip, services, pharmacist card, licence details, weekly medicine stock search, store info/hours, FAQ, footer disclaimer.\n" +
    "EXACT ENTERED DATA (copy character for character, never invent): " + JSON.stringify(p) + "\n" +
    "Never invent licence numbers, pharmacist details, prices, medicines or claims; missing data is OMITTED entirely, never print [MISSING: ...] or any placeholder; no Maps link means a Google Maps search link for store name + premises address. QUALITY (failing draft is rejected, premium template used instead): white hero text ONLY on a dark hero background, never white-on-white; use chosen theme colours exactly, no generic orange; CTA only Call/WhatsApp Enquiry/Directions, never Book Consultation/appointment; no gallery photos means omit Gallery section, never write No gallery images provided; pharmacist photo max 160px rounded; no duplicate licence/stock sections; Hindi toggle (data-lang buttons, localStorage sbp_public_lang) and live Asia/Kolkata Open/Closed header are mandatory. EXACT STOCK ONLY: show only medicines/MRPs in pharmacy_snapshot rows exactly as given, invent no medicine and change no price. " +
    "Never claim government/FSDA approval. This is an information page, NOT an online medicine store: no order/buy online, cart or checkout. " +
    "Schedule H, H1 and X medicines only against a valid doctor prescription, by or under the registered pharmacist; never suggest substitution. " +
    (hospital ? "Hospital pharmacy: show manufacturer, generic, PTR and PTC." : "Retail: never show PTR/PTC or purchase prices.") +
    " Pharmacy schema JSON-LD with exact licence identifiers, pharmacist, hours, address. " +
    "BILINGUAL mandatory: complete Hindi (Devanagari) + English for every UI string (hero, services, licence/pharmacist labels, stock, search placeholder, chips, open/closed in Asia/Kolkata, enquiry, FAQ, footer disclaimer, title/meta). EN | \u0939\u093f\u0928\u094d\u0926\u0940 header toggle, localStorage sbp_public_lang, ?lang=hi shareable, default English, Hindi-browser suggestion only (no forced redirect), html lang switches, hreflang en/hi/x-default. Owner-entered names/address/licence/pharmacist/medicine names stay exact in both languages, never translated.";
}
/* ── Guardrail repair (mirrors lib/pharmacy-builder.js) ─────────────
 * An AI draft that drops mandatory licence/pharmacist/stock/disclaimer
 * details or adds a banned claim is REPAIRED, not rejected wholesale:
 * banned sentences are stripped, a deterministic compliance block built
 * only from owner-entered data is injected, then re-checked. One model
 * repair-retry with specific feedback runs if stripping was not enough.
 * Template fallback on the client is only for a draft still failing
 * after repair. Compliance is never weakened: the final HTML must pass
 * the same checks, and injected values are exact owner data. */
const BANNED_CLAIMS = [
  { code: "banned_government_approval", re: /fsda[\s-]*approved|government[\s-]*approved|approved by (the )?(fsda|government|drug)/i },
  { code: "banned_online_sale", re: /order medicines online|buy medicines online|order online|buy online|online medicine store|add to cart|checkout/i },
  { code: "banned_prescription_free", re: /no prescription (needed|required)|without (a )?prescription/i },
];
function guardrailCleaned(text: string): string {
  return String(text || "")
    .replace(/can i order medicines online[^<]*/gi, "")
    .replace(/[^<>]*\b(not|never|cannot|can not|can't|do not|does not|is not|isn't)\b[^<>]*\b(online medicine store|order medicines online|buy medicines online|order online|buy online|sell medicines online|government[\s-]*approved|fsda[\s-]*approved)\b[^<>]*/gi, "")
    .replace(/[^<>]*\b(enquiry|enquiries) only\b[^<>]*/gi, "")
    .replace(/\bOTC\b[\s\S]{0,160}?without (a )?prescription/gi, "OTC")
    .replace(/over[-\s]the[-\s]counter[\s\S]{0,160}?without (a )?prescription/gi, "OTC")
    .replace(/[^<>]*\b(cannot|can not|can't|not|never|only against|only with)\b[^<>]*without (a )?prescription[^<>]*/gi, "")
    .replace(/[^<>]*do not need a prescription[^<>]*/gi, "");
}
function guardrailIssues(html: string, body: any): { code: string; label: string }[] {
  const sub = pharmacySubtypeOf(body);
  if (!sub) return [];
  const text = String(html || ""), issues: { code: string; label: string }[] = [];
  const cleaned = guardrailCleaned(text);
  for (const f of BANNED_CLAIMS) {
    if (f.re.test(cleaned)) issues.push({ code: f.code, label: "forbidden " + f.code });
  }
  const p = body.pharmacy || {};
  for (const lic of (p.licences || [])) {
    if (lic.number && !text.includes(String(lic.number))) {
      issues.push({ code: "missing_licence_" + String(lic.form).toLowerCase(), label: "missing Drug Licence Form " + lic.form + " number" });
    }
  }
  const ph = (p.pharmacists || [])[0] || {};
  if (ph.registrationNumber && !text.includes(String(ph.registrationNumber))) issues.push({ code: "missing_pharmacist_registration", label: "missing pharmacist registration number" });
  if (ph.name && !text.includes(String(ph.name))) issues.push({ code: "missing_pharmacist_name", label: "missing pharmacist name" });
  if (ph.photoUrl && ph.consent === true && !text.includes(String(ph.photoUrl))) issues.push({ code: "missing_pharmacist_photo", label: "missing pharmacist photograph" });
  if (p.licenceHolder && !text.includes(String(p.licenceHolder))) issues.push({ code: "missing_licence_holder", label: "missing licence holder" });
  if (p.premisesAddress && !text.includes(String(p.premisesAddress))) issues.push({ code: "missing_premises_address", label: "missing licensed premises address" });
  if (!/not an online medicine store/i.test(text) || !/only against a valid (doctor )?prescription/i.test(text)) {
    issues.push({ code: "missing_disclaimer", label: "missing footer disclaimer" });
  }
  const rows = body.pharmacy_snapshot?.rows || [];
  if (rows.length) {
    if (!rows.some((r: any) => r.brand && text.includes(String(r.brand)))) {
      issues.push({ code: "missing_stock_list", label: "missing weekly stock list" });
    }
  } else if (!/stock list will be updated weekly|weekly medicine stock/i.test(text)) {
    issues.push({ code: "missing_stock_list", label: "missing weekly stock list" });
  }
  if (sub !== "pharmacy_hospital" && /\bPTR\b|\bPTC\b/.test(text)) {
    issues.push({ code: "retail_ptr_ptc", label: "retail site must not show PTR/PTC" });
  }
  return issues;
}
function escHtml(v: any): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]);
}
function stripBannedClaims(html: string, body: any): { html: string; removed: string[] } {
  const sub = pharmacySubtypeOf(body);
  let out = String(html || ""); const removed: string[] = [];
  out = out.replace(/<(button|a)\b[^>]*>(?:(?!<\/\1>)[\s\S])*?(add to cart|checkout|order medicines online|buy medicines online|order online|buy online)(?:(?!<\/\1>)[\s\S])*?<\/\1>/gi,
    () => { removed.push("banned_online_sale"); return ""; });
  for (const f of BANNED_CLAIMS) {
    out = out.replace(/[^<>]+/g, (node) => {
      if (!f.re.test(guardrailCleaned(node))) return node;
      return node.split(/(?<=[.!?।])\s+/).filter((sent) => {
        if (f.re.test(guardrailCleaned(sent))) { removed.push(f.code); return false; }
        return true;
      }).join(" ");
    });
  }
  if (sub !== "pharmacy_hospital" && /\bPTR\b|\bPTC\b/.test(out)) {
    out = out.replace(/<(th|td|li|span|p|small|div)\b[^>]*>(?:(?!<\/?\1\b)[\s\S])*?\b(PTR|PTC)\b(?:(?!<\/?\1\b)[\s\S])*?<\/\1>/gi,
      () => { removed.push("retail_ptr_ptc"); return ""; });
    out = out.replace(/[^<>]+/g, (node) => {
      if (!/\bPTR\b|\bPTC\b/.test(node)) return node;
      return node.split(/(?<=[.!?।])\s+/).filter((sent) => {
        if (/\bPTR\b|\bPTC\b/.test(sent)) { removed.push("retail_ptr_ptc"); return false; }
        return true;
      }).join(" ");
    });
  }
  return { html: out, removed };
}
/* AI website quality gate (mirrors lib/pharmacy-builder.js): broken
   design / invented stock / mojibake / missing Hindi toggle or IST
   status must never be recorded or published. Hindi/rupee/middle-dot
   below are \uXXXX escapes so copy-paste deploy cannot mojibake. */
const THEME_COLORS: Record<string, any> = {
  "teal-medical": { navy: "#06283d", teal: "#0a7c72", accent: "#14d9b0", mint: "#e6f6f1", line: "#d7e8e4", ink: "#0a2233", hero: "linear-gradient(125deg,#041c2c 0%,#06283d 38%,#0a4d5c 72%,#0a7c72 115%)" },
  "midnight-tech": { navy: "#070b1e", teal: "#2563eb", accent: "#22d3ee", mint: "#131c3f", line: "#24305e", ink: "#eef2ff", hero: "linear-gradient(125deg,#04061a 0%,#0a1030 42%,#14225c 74%,#0e7490 118%)" },
  "emerald-fresh": { navy: "#04301e", teal: "#059669", accent: "#a3e635", mint: "#e7fbf2", line: "#d3ecdd", ink: "#0a2a1c", hero: "linear-gradient(125deg,#02240f 0%,#04301e 40%,#065f46 75%,#059669 115%)" },
  "royal-indigo": { navy: "#1e1b4b", teal: "#4f46e5", accent: "#c084fc", mint: "#eef0ff", line: "#dedbf3", ink: "#1c1a3a", hero: "linear-gradient(125deg,#120f38 0%,#1e1b4b 40%,#3730a3 74%,#7c3aed 118%)" },
};
function themeOf(body: any) {
  const raw = String(body?.pharmacy?.theme || "").toLowerCase();
  const alias: Record<string, string> = { teal: "teal-medical", navy: "midnight-tech", blue: "midnight-tech", green: "emerald-fresh", indigo: "royal-indigo" };
  return THEME_COLORS[raw] || THEME_COLORS[alias[raw]] || THEME_COLORS["teal-medical"];
}
const MOJIBAKE_RE = /\u00e0\u00a4|\u00e0\u00a5|\u00e2\u201a\u00b9|\u00c2\u00b7|\u00c3[\u0080-\u00bf]|\ufffd/;
function visibleText(html: string): string {
  return String(html || "").replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}
function stockMentions(html: string) {
  const nodes = String(html || "").replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ").split(/<[^>]+>/)
    .map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
  const out: { name: string; strength: string; mrp: number }[] = [];
  nodes.forEach((node, i) => {
    const m = node.match(/MRP[:\s]*(?:\u20b9|Rs\.?)?\s*([0-9]+(?:\.[0-9]+)?)/i);
    if (!m) return;
    for (let j = i; j >= Math.max(0, i - 3); j--) {
      const nm = nodes[j].match(/^([A-Z][A-Za-z][A-Za-z ]*?)\s+(\d+(?:\.\d+)?\s*(?:mg|ml|g|mcg|K|IU))\b/);
      if (nm) { out.push({ name: nm[1].trim(), strength: nm[2].replace(/\s+/g, ""), mrp: parseFloat(m[1]) }); break; }
    }
  });
  return out;
}
function qualityIssues(html: string, body: any): { code: string; label: string }[] {
  if (!pharmacySubtypeOf(body)) return [];
  const text = String(html || ""), vis = visibleText(text), issues: { code: string; label: string }[] = [];
  const theme = themeOf(body);
  const add = (code: string, label: string) => issues.push({ code, label });
  if (MOJIBAKE_RE.test(text)) add("quality_mojibake", "mojibake/broken encoding text");
  if (/\[MISSING[^\]]*\]/i.test(vis)) add("quality_missing_placeholder", "visible [MISSING: ...] placeholder");
  if (/book (a )?(consultation|appointment)|schedule (a )?(consultation|appointment)/i.test(vis)) add("quality_book_consultation", "Book Consultation/appointment CTA");
  if (/no gallery (images|photos)( provided)?|no images provided/i.test(vis)) add("quality_gallery_empty", "empty Gallery section text");
  const css = (text.match(/<style[^>]*>([\s\S]*?)<\/style>/gi) || []).join(" ");
  let heroWhite = false, heroDark = false;
  const ruleRe = /([^{}]*)\{([^}]*)\}/g; let rm: RegExpExecArray | null;
  while ((rm = ruleRe.exec(css))) {
    const sel = rm[1], ruleBody = rm[2];
    const whiteText = /color\s*:\s*(#fff\b|#ffffff|white|rgba\(\s*255)/i.test(ruleBody);
    const darkBg = /background[^;]*(linear-gradient|#0[0-9a-f]{5}|#1[0-9a-f]{5}|navy|teal)/i.test(ruleBody) &&
      !/background[^;]*:\s*(#fff\b|#ffffff|white|#f[0-9a-f]{5})/i.test(ruleBody);
    if (/hero/i.test(sel)) { if (whiteText) heroWhite = true; if (darkBg) heroDark = true; }
    if (/(^|,|\s)h1\b/i.test(sel) && whiteText) heroWhite = true;
  }
  if (heroWhite && !heroDark && !text.includes("sbp-quality-theme")) add("quality_hero_contrast", "white hero text without dark hero background");
  const rows = body.pharmacy_snapshot?.rows || [];
  if (rows.length) {
    for (const men of stockMentions(text)) {
      const row = rows.find((r: any) => String(r.brand || "").toLowerCase() === men.name.toLowerCase() ||
        String(r.brand || "").toLowerCase().indexOf(men.name.toLowerCase()) === 0);
      if (!row) add("quality_invented_stock", "invented medicine not in stock: " + men.name);
      else if (Math.abs((parseFloat(row.mrp) || 0) - men.mrp) > 0.01) add("quality_wrong_mrp", "wrong MRP for " + men.name);
    }
  }
  const lower = text.toLowerCase();
  if (!lower.includes(theme.navy) && !lower.includes(theme.teal) && !lower.includes(theme.accent)) add("quality_theme_not_applied", "chosen theme colours not used");
  if (!/data-lang=["']hi["']|sbp_public_lang/.test(text)) add("quality_hindi_toggle_missing", "Hindi/English toggle missing");
  if (!/Asia\/Kolkata/.test(text) || !/(Open Now|Closed)/.test(vis)) add("quality_open_status_missing", "live IST Open/Closed status missing");
  const p = body.pharmacy || {};
  if (text.includes('id="sbp-compliance"') && /Trust (&amp;|&) Credentials|Licence Holder/i.test(vis) &&
      p.licences?.[0]?.number && text.split(String(p.licences[0].number)).length - 1 >= 2) {
    add("quality_duplicate_sections", "duplicate licence/stock sections");
  }
  return issues;
}
function repairQuality(html: string, body: any): { html: string; repaired: string[] } {
  const p = body.pharmacy || {}, theme = themeOf(body);
  let out = String(html || ""); const repaired: string[] = [];
  const issues = qualityIssues(out, body);
  const has = (c: string) => issues.some((i) => i.code === c);
  if (has("quality_duplicate_sections") || (has("quality_mojibake") && out.includes('id="sbp-compliance"'))) {
    out = out.replace(/<section id="sbp-compliance"[\s\S]*?<\/section>/i, "");
    repaired.push("quality:removed_raw_compliance_block");
  }
  if (MOJIBAKE_RE.test(out)) {
    out = out.replace(/[^<>]+/g, (node) => MOJIBAKE_RE.test(node) ? "" : node);
    repaired.push("quality:stripped_mojibake");
  }
  if (/\[MISSING[^\]]*\]/i.test(out)) {
    const maps = p.mapsUrl || (p.premisesAddress
      ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(((p.storeName || "") + " " + p.premisesAddress).trim()) : "");
    out = out.replace(/<a\b[^>]*>\s*\[MISSING[^\]]*\]\s*<\/a>/gi, maps ? '<a href="' + escHtml(maps) + '" target="_blank" rel="noopener">Get Directions</a>' : "");
    out = out.replace(/\[MISSING:\s*maps link\]/gi, maps ? "Get Directions" : "");
    out = out.replace(/\s*\[MISSING[^\]]*\]\s*/gi, " ");
    repaired.push("quality:missing_placeholder_removed");
  }
  if (/book (a )?(consultation|appointment)/i.test(out)) {
    const wa = String(p.whatsapp || p.phone || "").replace(/\D/g, "").slice(-10);
    out = out.replace(/book (a )?(consultation|appointment)/gi, "WhatsApp Enquiry");
    if (wa) out = out.replace(/href="[^"]*(consult|appointment|book)[^"]*"/gi, 'href="https://wa.me/91' + wa + '" target="_blank" rel="noopener"');
    repaired.push("quality:consultation_cta_replaced");
  }
  if (/no gallery (images|photos)/i.test(out)) {
    out = out.replace(/<section\b[^>]*>(?:(?!<\/section>)[\s\S])*?no gallery (?:images|photos)(?:(?!<\/section>)[\s\S])*?<\/section>/gi, "");
    out = out.replace(/[^<>]*no gallery (images|photos)( provided)?\.?[^<>]*/gi, "");
    repaired.push("quality:empty_gallery_removed");
  }
  const rows = body.pharmacy_snapshot?.rows || [];
  if (rows.length && has("quality_invented_stock")) {
    out = out.replace(/<section\b[^>]*>(?:(?!<\/section>)[\s\S])*?(?:Weekly (?:Medicine )?Stock|MRP)(?:(?!<\/section>)[\s\S])*?<\/section>/gi,
      (sec) => qualityIssues(sec, body).some((i) => i.code === "quality_invented_stock") ? "" : sec);
    repaired.push("quality:invented_stock_section_removed");
  }
  if (rows.length && has("quality_wrong_mrp")) {
    for (const men of stockMentions(out)) {
      const row = rows.find((r: any) => String(r.brand || "").toLowerCase().indexOf(men.name.toLowerCase()) === 0);
      if (row && Math.abs((parseFloat(row.mrp) || 0) - men.mrp) > 0.01) {
        const re = new RegExp("(MRP[:\\s]*(?:\\u20b9|Rs\\.?)?\\s*)" + String(men.mrp).replace(".", "\\.") + "\\b", "i");
        out = out.replace(re, "$1" + (parseFloat(row.mrp) || 0));
        repaired.push("quality:mrp_corrected_" + men.name.toLowerCase());
      }
    }
  }
  if ((has("quality_theme_not_applied") || has("quality_hero_contrast")) && !out.includes("sbp-quality-theme")) {
    const style = '<style id="sbp-quality-theme">' +
      '.hero,[class*="hero"]{background:' + theme.hero + ' !important;color:#ffffff !important}' +
      '.hero h1,.hero h2,.hero p,[class*="hero"] h1,[class*="hero"] p{color:#ffffff !important}' +
      'header{border-bottom:3px solid ' + theme.teal + '}' +
      '.btn,button[class*="cta"],a[class*="cta"]{background:' + theme.teal + ' !important;color:#ffffff !important}' +
      '#sbp-compliance img{max-width:140px !important;width:140px;height:auto;border-radius:14px}</style>';
    out = /<\/head>/i.test(out) ? out.replace(/<\/head>/i, style + "</head>") : style + out;
    repaired.push("quality:theme_override_applied");
  }
  return { html: out, repaired };
}
function complianceBlockHtml(body: any, onlyCodes?: string[]): string {
  const sub = pharmacySubtypeOf(body), hospital = sub === "pharmacy_hospital";
  const p = body.pharmacy || {}, ph = (p.pharmacists || [])[0] || {};
  const theme = themeOf(body);
  const snap = body.pharmacy_snapshot || {}, rows = snap.rows || [];
  const want = (code: string) => !onlyCodes || onlyCodes.indexOf(code) >= 0;
  const inr = (n: any) => "\u20b9" + (parseFloat(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const lic = (p.licences || []).filter((l: any) => l.number).map((l: any) =>
    "<li>Drug Licence Form " + escHtml(l.form) + ": <b>" + escHtml(l.number) + "</b>" +
    (l.validUntil ? " (valid until " + escHtml(l.validUntil) + ")" : "") + "</li>").join("");
  const stock = rows.length
    ? '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px">' + rows.map((r: any) =>
        '<div style="background:#ffffff;border:1px solid ' + theme.line + ';border-radius:14px;padding:12px 14px"><b>' +
        escHtml(String(r.brand || "") + (r.strength ? " " + r.strength : "")) + "</b>" +
        (r.pack ? '<div style="opacity:.75;font-size:13px">' + escHtml(r.pack) + "</div>" : "") +
        "<div>MRP " + inr(r.mrp) + " \u00b7 " + escHtml(r.schedule || "OTC") + " \u00b7 " + (r.inStock ? "In Stock" : "Out of Stock") +
        (hospital && (r.ptr || r.ptc) ? " \u00b7 PTR " + inr(r.ptr) + " \u00b7 PTC " + inr(r.ptc) : "") + "</div></div>").join("") + "</div>" +
      (snap.publishedAt ? '<p style="opacity:.75">Stock updated ' + escHtml(String(snap.publishedAt).slice(0, 10)) + "</p>" : "")
    : "<p>Stock list will be updated weekly. Please call the store to confirm medicine availability.</p>";
  const parts: string[] = [];
  if (want("missing_licence_20") || want("missing_licence_21") || want("missing_licence_20b") ||
      want("missing_licence_21b") || want("missing_licence_holder") || want("missing_premises_address")) {
    parts.push('<h2 style="margin:0 0 10px">Licence and Pharmacist / \u0932\u093e\u0907\u0938\u0947\u0902\u0938 \u0914\u0930 \u092b\u093e\u0930\u094d\u092e\u093e\u0938\u093f\u0938\u094d\u091f</h2>' +
      (p.storeName ? "<p><b>" + escHtml(p.storeName) + "</b></p>" : "") +
      (p.licenceHolder ? "<p>Licence holder: " + escHtml(p.licenceHolder) + "</p>" : "") +
      (p.premisesAddress ? "<p>Licensed premises: " + escHtml(p.premisesAddress) + "</p>" : "") +
      (lic ? "<ul>" + lic + "</ul>" : ""));
  }
  if (want("missing_pharmacist_name") || want("missing_pharmacist_registration") || want("missing_pharmacist_photo")) {
    parts.push('<div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">' +
      (ph.photoUrl && ph.consent === true ? '<img src="' + escHtml(ph.photoUrl) + '" alt="' + escHtml(ph.name || "Registered Pharmacist") + '" style="width:140px;max-width:140px;height:auto;border-radius:14px;object-fit:cover">' : "") +
      "<div>" + (ph.name ? '<p style="margin:0">Registered Pharmacist: <b>' + escHtml(ph.name) + "</b>" +
        (ph.qualification ? ", " + escHtml(ph.qualification) : "") +
        (ph.registrationNumber ? " \u00b7 Registration No: " + escHtml(ph.registrationNumber) : "") + "</p>" : "") +
      (p.phone ? '<p style="margin:6px 0 0">Phone: ' + escHtml(p.phone) + (p.openingHours ? " \u00b7 Hours: " + escHtml(p.openingHours) : "") + "</p>" : "") +
      "</div></div>");
  }
  if (want("missing_stock_list")) {
    parts.push("<h3>Weekly medicine stock list / \u0938\u093e\u092a\u094d\u0924\u093e\u0939\u093f\u0915 \u0926\u0935\u093e \u0938\u094d\u091f\u0949\u0915 \u0938\u0942\u091a\u0940</h3>" + stock);
  }
  if (want("missing_disclaimer")) {
    parts.push("<p>This page displays licence, pharmacist and stock information for transparency. It is not an online medicine store. " +
      "Prescription medicines are supplied only against a valid prescription, by or under the supervision of a registered pharmacist.</p>" +
      "<p>\u092f\u0939 \u092a\u0947\u091c \u092a\u093e\u0930\u0926\u0930\u094d\u0936\u093f\u0924\u093e \u0915\u0947 \u0932\u093f\u090f \u0932\u093e\u0907\u0938\u0947\u0902\u0938, \u092b\u093e\u0930\u094d\u092e\u093e\u0938\u093f\u0938\u094d\u091f \u0914\u0930 \u0938\u094d\u091f\u0949\u0915 \u0915\u0940 \u091c\u093e\u0928\u0915\u093e\u0930\u0940 \u0926\u093f\u0916\u093e\u0924\u093e \u0939\u0948\u0964 \u092f\u0939 \u0911\u0928\u0932\u093e\u0907\u0928 \u0926\u0935\u093e \u0926\u0941\u0915\u093e\u0928 \u0928\u0939\u0940\u0902 \u0939\u0948\u0964 " +
      "\u092a\u094d\u0930\u093f\u0938\u094d\u0915\u094d\u0930\u093f\u092a\u094d\u0936\u0928 \u0926\u0935\u093e\u090f\u0902 \u0915\u0947\u0935\u0932 \u0935\u0948\u0927 \u092a\u0930\u094d\u091a\u0947 \u092a\u0930, \u092a\u0902\u091c\u0940\u0915\u0943\u0924 \u092b\u093e\u0930\u094d\u092e\u093e\u0938\u093f\u0938\u094d\u091f \u0915\u0940 \u0926\u0947\u0916\u0930\u0947\u0916 \u092e\u0947\u0902 \u0926\u0940 \u091c\u093e\u0924\u0940 \u0939\u0948\u0902\u0964</p>");
  }
  if (!parts.length) return "";
  return '<section id="sbp-compliance" style="max-width:1080px;margin:28px auto;padding:26px;border-radius:22px;' +
    "background:linear-gradient(160deg," + theme.mint + ",#ffffff);border:1px solid " + theme.line + ";" +
    "box-shadow:0 18px 44px rgba(6,40,61,.12);font-family:system-ui,sans-serif;line-height:1.55;color:" + theme.ink + '">' +
    parts.join("") + "</section>";
}
function repairGeneratedHtml(html: string, body: any) {
  const before = guardrailIssues(html, body).concat(qualityIssues(html, body));
  const stripped = stripBannedClaims(html, body);
  let out = stripped.html; const repaired = [...stripped.removed];
  const q = repairQuality(out, body);
  out = q.html; repaired.push(...q.repaired);
  const mid = guardrailIssues(out, body);
  const missing = mid.filter((i) => i.code.startsWith("missing_"));
  if (missing.length && !out.includes('id="sbp-compliance"')) {
    const block = complianceBlockHtml(body, missing.map((i) => i.code));
    if (block) {
      out = /<\/body>/i.test(out) ? out.replace(/<\/body>/i, block + "</body>") : out + block;
      for (const i of missing) repaired.push("injected:" + i.code);
    }
  }
  const after = guardrailIssues(out, body).concat(qualityIssues(out, body));
  return { html: out, issuesBefore: before, issuesAfter: after, repaired, ok: after.length === 0 };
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
    }) + templateDirectionBlock(body) + pharmacyPromptBlock(body) +
      "\n\nBILINGUAL (mandatory, all shop types): generate complete Hindi (Devanagari, simple proper Hindi) + English versions of every UI string — headings, buttons, services labels, search/enquiry labels, open/closed status, footer, title and meta description. Prominent EN | \u0939\u093f\u0928\u094d\u0926\u0940 header toggle; save choice in localStorage sbp_public_lang; ?lang=hi shareable link; default English; Hindi browser only shows a हिंदी में देखें suggestion, never forced redirect; html lang switches en/hi; hreflang en/hi/x-default alternate links. Owner-entered shop name, address, prices, service/product names stay exactly as entered in both languages — never translate proper nouns or numbers.";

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

    // 4b. Pharmacy guardrail REPAIR: never record non-compliant HTML,
    // but do not reject a fixable draft either. Strip banned claims,
    // inject exact owner licence/pharmacist/stock/disclaimer block,
    // re-check; one model repair-retry with specific feedback if still
    // failing. Only a draft failing after repair falls back (client
    // template). Which guardrail fired is logged for support.
    let guardrailRepaired: string[] = [];
    if (pharmacySubtypeOf(body)) {
      let rep = repairGeneratedHtml(result.html, body);
      console.warn("[guardrail] stage=initial codes=" +
        (rep.issuesBefore.map((i) => i.code).join(",") || "none") +
        " repaired=" + (rep.repaired.join(",") || "none") +
        " remaining=" + (rep.issuesAfter.map((i) => i.code).join(",") || "none"));
      if (!rep.ok) {
        try {
          const feedback = rep.issuesAfter.map((i) => i.label).join("; ");
          const repairPrompt = filledPrompt +
            "\n\nREPAIR RETRY: your previous draft failed these compliance checks: " + feedback +
            ". Regenerate the complete page fixing exactly these: include the exact licence numbers, " +
            "pharmacist name/registration/photo, licence holder, premises address, weekly stock list and " +
            "footer disclaimer from the entered data above; remove any online-sale, prescription-free or " +
            "government-approval claim; retail sites must not show PTR/PTC. QUALITY: readable hero contrast (white text only on dark hero), chosen theme colours, no Book Consultation, no [MISSING] placeholders, no empty Gallery section, exact stock medicines/MRPs only, Hindi toggle and live Asia/Kolkata Open/Closed header mandatory.";
          const key = await getApiKey(providerUsed);
          if (key) {
            const retry = providerUsed === "groq"
              ? await callGroq(repairPrompt, key)
              : await callClaude(repairPrompt, key);
            const rep2 = repairGeneratedHtml(retry.html, body);
            console.warn("[guardrail] stage=repair-retry codes=" +
              (rep2.issuesBefore.map((i) => i.code).join(",") || "none") +
              " repaired=" + (rep2.repaired.join(",") || "none") +
              " remaining=" + (rep2.issuesAfter.map((i) => i.code).join(",") || "none"));
            if (rep2.ok || rep2.issuesAfter.length < rep.issuesAfter.length) {
              result = { ...retry, html: rep2.html };
              rep = rep2;
            }
          }
        } catch (e) {
          console.warn("[guardrail] repair-retry failed:", e instanceof Error ? e.message : String(e));
        }
      }
      if (!rep.ok) {
        const qualityOnly = rep.issuesAfter.every((i) => i.code.startsWith("quality_"));
        throw new Error((qualityOnly ? "pharmacy_quality_failed: " : "pharmacy_guardrail_failed: ") +
          rep.issuesAfter.map((i) => i.code + " (" + i.label + ")").join("; "));
      }
      result = { ...result, html: rep.html };
      guardrailRepaired = rep.repaired;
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
        guardrail_repaired: guardrailRepaired,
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
