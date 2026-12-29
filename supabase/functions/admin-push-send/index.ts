// admin-push-send — Phase C+D push SENDER structure (honest stub).
// Subscriptions + VAPID public key are live (migration 112). Sending is
// NOT connected until this function is deployed with secrets:
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:…),
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// and a web-push implementation is added. Until then it returns
// 501 not_connected instead of pretending a notification was sent.
// The VAPID private key must live ONLY in edge-function secrets —
// never in the database, client code, or chat.
Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, error: "method_not_allowed" }),
      { status: 405, headers: { "Content-Type": "application/json" } });
  }
  const priv = Deno.env.get("VAPID_PRIVATE_KEY");
  const pub = Deno.env.get("VAPID_PUBLIC_KEY");
  if (!priv || !pub) {
    return new Response(JSON.stringify({
      ok: false, error: "not_connected",
      note: "Set VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY edge secrets and add web-push sending. No notification was sent.",
    }), { status: 501, headers: { "Content-Type": "application/json" } });
  }
  return new Response(JSON.stringify({
    ok: false, error: "sender_not_implemented",
    note: "Keys present but web-push payload encryption/sending not implemented yet. No notification was sent.",
  }), { status: 501, headers: { "Content-Type": "application/json" } });
});
