# Staff invite link fix (2027-01-02)

Bug: cashier account created but shop link failed (FK error), success
toast + WhatsApp prompt still shown. Cause: email already registered +
email confirmation ON => Supabase returns a fake/obfuscated user id.

Fix: server-side owner-only link RPC by email (real auth id, confirms
invite-created staff, idempotent), honest success only after verified
link, no WhatsApp on failure, existing account = "password unchanged",
first-login self-heal claim.

## Deploy
1. PowerShell: expand patch, `node tests/staff-invite-link.test.js` (30 pass)
2. Supabase SQL Editor: run `db/migrations/124_staff_invite_link.sql`
   (copy via PowerShell Get-Content ... | Set-Clipboard)
3. Commit + push (files in chat command)

## Orphan cashier (already created, not linked)
After deploy: Team & Users me SAME name/email/role se dobara Invite dabao.
Account dobara nahi banega - existing account shop se link ho jayega.
Password wahi rahega jo pehli baar set kiya tha (chat me mat bhejna).
Phir cashier login karke sidebar check karo.

Rollback: `db/migrations/124_staff_invite_link_rollback.sql`
