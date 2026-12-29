# Push Notifications v1 — Deploy (exact steps)

Root cause fixed: sender was a 501 stub, VAPID keys never set, admin form
dropped target/priority and showed fake "sent", user devices never subscribed.

## Step 1 — SQL (Supabase Dashboard → SQL Editor)
PowerShell: `Get-Content db\migrations\113_push_notifications.sql -Raw | Set-Clipboard`
Paste in SQL Editor → Run.

## Step 2 — Generate VAPID keys (your PC, PowerShell)
```
npx web-push generate-vapid-keys
```
It prints a Public Key and a Private Key. NEVER paste the private key in chat.

## Step 3 — Edge function secrets (Supabase Dashboard)
Edge Functions → create/deploy function named exactly `push-send`
(paste `supabase/functions/push-send/index.ts` as its code), then
push-send → Secrets, add:
- `VAPID_PUBLIC_KEY` = public key from Step 2
- `VAPID_PRIVATE_KEY` = private key from Step 2
- `VAPID_SUBJECT` = `mailto:tradecresttechnologies@gmail.com`
(SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are auto-added by Supabase.)

## Step 4 — Save public key in panel
Admin → Operations → Push notifications → paste ONLY the public key → Save.
(It must be the same public key as Step 3.)

## Step 5 — Push code (PowerShell)
```
node tests/push-notifications.test.js; git add -A; git commit -m "Real web push notifications"; git push
```

## Step 6 — Live test (in order)
1. Phone: open admin app → Notifications → "Enable Push on This Device" → Allow.
2. Same page → "Send Test to My Admin Device" → notification must arrive.
   Page shows real delivered count; failure shows the real reason.
3. Dummy user account → Settings → Help & Support → Notifications → ON.
4. Admin → Notifications → send to All Users → user phone gets it.
5. Admin → Support Inbox → reply to dummy ticket → user phone gets
   "Support reply" push. User reply → admin phone gets "New support message".

Notes: iPhone needs the app installed (Share → Add to Home Screen, iOS 16.4+).
Zero subscribed devices = honest "no_subscribers", never fake success.
Dead subscriptions (404/410) are auto-removed. Every send is logged
(push_send_log, visible via admin_push_log RPC).
