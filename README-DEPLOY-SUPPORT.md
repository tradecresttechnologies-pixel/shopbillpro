# Deploy — Direct Support Chat (support-v1)

User side: Support in sidebar (all categories) + floating Support button on
Dashboard and Pharmacy + full page `support.html`.
Admin side: Admin Panel → Support Inbox (`admin-support.html`) with unread badge.

## Step 1 — SQL FIRST (Supabase SQL Editor)
PowerShell (copy migration to clipboard):
```powershell
Get-Content db\migrations\110_support_chat.sql -Raw | Set-Clipboard
```
Paste in Supabase Dashboard → SQL Editor → Run. Additive only
(`support_tickets`, `support_messages`, admin RPCs). Safe to re-run.

## Step 2 — App code (PowerShell)
```powershell
Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-support-v1-patch.zip" -DestinationPath C:\eth_bot\shopbillpro -Force; cd C:\eth_bot\shopbillpro; node tests/support-chat.test.js; git add -A; git commit -m "Direct support chat user and admin inbox"; git push
```

## Step 3 — Live test (dummy account)
1. Login as test shop → Support (sidebar) → New conversation → send.
2. Admin Panel → Support Inbox → badge + ticket visible → reply, set status.
3. Back in shop: reply visible, unread badge clears after opening.
4. Check mobile width: list stacks above thread, no horizontal scroll.

## Honest limits
- Admin auth is still the shared master token (per-person admin pending);
  support RPCs are gated by `admin_verify_token` like other admin RPCs.
- Realtime needs the migration's publication step; 15-second polling
  fallback runs regardless, so messages appear within ~15s worst case.
- Attachments are https links only (no file upload/storage bucket yet).
- No email/WhatsApp notification on new message yet.
