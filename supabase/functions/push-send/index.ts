// push-send — REAL Web Push sender (ShopBillPro).
// Secrets (Supabase Dashboard -> Edge Functions -> push-send -> Secrets):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:you@domain)
// SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are auto-injected by Supabase.
// Private key lives ONLY here. Returns real targeted/sent/failed counts;
// zero subscribers or missing keys = error, never fake success.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  const pub = Deno.env.get("VAPID_PUBLIC_KEY"), priv = Deno.env.get("VAPID_PRIVATE_KEY");
  const subject = Deno.env.get("VAPID_SUBJECT") || "mailto:support@shopbillpro.in";
  const url = Deno.env.get("SUPABASE_URL"), svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  let body: any = {};
  try { body = await req.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }
  if (!url || !svc) return json({ ok: false, error: "service_role_missing", note: "No notification was sent." }, 501);
  const db = createClient(url, svc);
  const action = body.action || "send";

  async function adminOk(): Promise<boolean> {
    if (!body.admin_token) return false;
    const { data, error } = await db.rpc("admin_verify_token", { p_token: body.admin_token });
    return !error && data === true;
  }
  if (action === "health") {
    if (!(await adminOk())) return json({ ok: false, error: "unauthorized" }, 401);
    return json({ ok: true, sender_connected: !!(pub && priv), vapid_configured: !!(pub && priv),
      note: pub && priv ? "VAPID secrets present." : "Set VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY in edge secrets. No notification can be sent yet." });
  }
  if (!pub || !priv) return json({ ok: false, error: "not_connected",
    note: "VAPID secrets not set on push-send edge function. No notification was sent." }, 501);
  webpush.setVapidDetails(subject, pub, priv);

  // Resolve target subscriptions
  let subs: any[] = [], kind = action, segment = body.segment || "all";
  let title = String(body.title || "").slice(0, 120), text = String(body.body || "").slice(0, 500);
  let targetUrl = String(body.url || "/dashboard.html").slice(0, 300);
  if (action === "send" || action === "test") {
    if (!(await adminOk())) return json({ ok: false, error: "unauthorized" }, 401);
    if (action === "test") { segment = "admins"; title = title || "ShopBillPro test notification"; text = text || "Push is working on this device."; targetUrl = "/admin-notifications.html"; }
    if (!title || !text) return json({ ok: false, error: "title_and_body_required" }, 400);
    const q = db.from("push_subscriptions").select("id,audience,shop_id,endpoint,p256dh,auth,last_seen_at");
    const { data, error } = segment === "admins" ? await q.eq("audience", "admin")
      : segment === "shop" ? await q.eq("audience", "user").eq("shop_id", body.shop_id)
      : await q.eq("audience", "user");
    if (error) return json({ ok: false, error: error.message }, 500);
    subs = data || [];
    if (["free", "pro", "business", "active"].includes(segment) && subs.length) {
      const ids = [...new Set(subs.map((s: any) => s.shop_id).filter(Boolean))];
      const { data: shops } = await db.from("shops").select("id,plan").in("id", ids);
      const plan = new Map((shops || []).map((s: any) => [s.id, s.plan === "enterprise" ? "business" : (s.plan || "free")]));
      subs = segment === "active"
        ? subs.filter((s: any) => Date.now() - new Date(s.last_seen_at).getTime() < 30 * 864e5)
        : subs.filter((s: any) => plan.get(s.shop_id) === segment);
    }
  } else if (action === "support_reply") {
    if (!(await adminOk())) return json({ ok: false, error: "unauthorized" }, 401);
    const { data: t } = await db.from("support_tickets").select("shop_id,subject").eq("id", body.ticket_id).single();
    if (!t) return json({ ok: false, error: "ticket_not_found" }, 404);
    segment = "shop"; title = "Support reply — ShopBillPro";
    text = "Our team replied to: " + String(t.subject || "your ticket").slice(0, 120);
    targetUrl = "/support.html";
    const { data } = await db.from("push_subscriptions").select("id,endpoint,p256dh,auth")
      .eq("audience", "user").eq("shop_id", t.shop_id);
    subs = data || [];
  } else if (action === "support_new") {
    // User created/replied: verify their JWT + ticket ownership, push admins.
    const auth = req.headers.get("Authorization") || "";
    const { data: u } = await db.auth.getUser(auth.replace("Bearer ", ""));
    if (!u?.user) return json({ ok: false, error: "unauthorized" }, 401);
    const { data: t } = await db.from("support_tickets").select("shop_id,subject").eq("id", body.ticket_id).single();
    if (!t) return json({ ok: false, error: "ticket_not_found" }, 404);
    const { data: shop } = await db.from("shops").select("owner_id,name").eq("id", t.shop_id).single();
    const { data: staff } = await db.from("shop_users").select("user_id")
      .eq("shop_id", t.shop_id).eq("user_id", u.user.id).eq("is_active", true).maybeSingle();
    if (shop?.owner_id !== u.user.id && !staff) return json({ ok: false, error: "forbidden" }, 403);
    segment = "admins"; title = "New support message";
    text = (shop?.name || "A shop") + ": " + String(t.subject || "").slice(0, 120);
    targetUrl = "/admin-support.html";
    const { data } = await db.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("audience", "admin");
    subs = data || [];
  } else if (action === "pharmacy_reminder") {
    // Owner/staff pushes a reminder to their OWN shop devices only.
    // JWT verified + shop ownership checked; customers are never targeted.
    const auth = req.headers.get("Authorization") || "";
    const { data: u } = await db.auth.getUser(auth.replace("Bearer ", ""));
    if (!u?.user) return json({ ok: false, error: "unauthorized" }, 401);
    if (!body.shop_id) return json({ ok: false, error: "shop_id_required" }, 400);
    const { data: shop } = await db.from("shops").select("owner_id,name").eq("id", body.shop_id).single();
    const { data: staff } = await db.from("shop_users").select("user_id")
      .eq("shop_id", body.shop_id).eq("user_id", u.user.id).eq("is_active", true).maybeSingle();
    if (shop?.owner_id !== u.user.id && !staff) return json({ ok: false, error: "forbidden" }, 403);
    if (!title || !text) return json({ ok: false, error: "title_and_body_required" }, 400);
    segment = "shop";
    targetUrl = "/pharmacy.html#dashboard";
    const { data } = await db.from("push_subscriptions").select("id,endpoint,p256dh,auth")
      .eq("audience", "user").eq("shop_id", body.shop_id);
    subs = data || [];
  } else return json({ ok: false, error: "unknown_action" }, 400);

  const payload = JSON.stringify({ title, body: text, url: targetUrl, tag: "sbp-" + kind });
  let sent = 0, failed = 0, pruned = 0; const errors: string[] = [];
  for (const s of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        payload, { TTL: 86400, urgency: "high" });
      sent++;
    } catch (e: any) {
      failed++;
      const code = e?.statusCode;
      if (code === 404 || code === 410) { await db.from("push_subscriptions").delete().eq("id", s.id); pruned++; }
      else { await db.from("push_subscriptions").update({ failure_count: 1 }).eq("id", s.id); }
      if (errors.length < 3) errors.push(String(code || e?.message || e).slice(0, 160));
    }
  }
  const result = { ok: sent > 0, kind, segment, targeted: subs.length, sent, failed, pruned,
    error: subs.length === 0 ? "no_subscribers" : sent === 0 ? "all_failed" : null, errors };
  await db.from("push_send_log").insert({ kind, segment, title, body: text, url: targetUrl,
    targeted: subs.length, sent, failed, pruned,
    error: result.error ? result.error + (errors.length ? ": " + errors.join("; ") : "") : null,
    created_by: action === "support_new" || action === "pharmacy_reminder" ? "user" : "admin" });
  return json(result, subs.length === 0 ? 409 : sent === 0 ? 502 : 200);
});
