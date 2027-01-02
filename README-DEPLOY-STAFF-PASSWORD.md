# Deploy — Staff password set fix (7 files)

Bug: owner re-invited an existing cashier typing a password, but that
password was never set, so staff login said "Wrong email or password".
Fix: migration 125 lets the shop owner set the password server-side
ONLY for accounts invite-created for this shop. A pre-existing
personal account's password is never touched — the screen then clearly
says "Password is unchanged" and points to Forgot password. WhatsApp
login details are offered only when the password was actually set.
The RPC also returns the account kind (invite-created staff /
existing shop owner / existing personal account). Inviting an email
that already owns its own shop now shows a clear warning: password
unchanged, login opens their own shop first with full owner access,
use a fresh email for a clean cashier login.

Expected files: team.html, pages/team.html, lib/staff-invite.js,
db/migrations/125_staff_password_set.sql,
db/migrations/125_staff_password_set_rollback.sql,
tests/staff-invite-link.test.js, README-DEPLOY-STAFF-PASSWORD.md
(key new file: db/migrations/125_staff_password_set.sql)

## Step 1 — PowerShell (apply patch + test)

```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-staff-password-fix-v1-patch.zip" -DestinationPath . -Force; node tests/staff-invite-link.test.js; git status --short
```

Remote must show the shopbillpro repo. Expected: all assertions pass,
7 changed/new files listed.

## Step 2 — PowerShell (copy migration), then Supabase SQL Editor

```powershell
cd C:\eth_bot\shopbillpro; Get-Content db\migrations\125_staff_password_set.sql -Raw | Set-Clipboard; Write-Host "Copied"
```

Then in **Supabase > SQL Editor**: Ctrl+V, then **Run**. Expect
"Success. No rows returned". Do NOT paste the SQL into PowerShell.

## Step 3 — PowerShell (commit + push)

```powershell
cd C:\eth_bot\shopbillpro; git add team.html pages/team.html lib/staff-invite.js db/migrations/125_staff_password_set.sql db/migrations/125_staff_password_set_rollback.sql tests/staff-invite-link.test.js README-DEPLOY-STAFF-PASSWORD.md; git commit -m "Staff password owner-set for invite-created accounts migration 125 honest unchanged message"; git push
```

## Step 4 — Retest on screen (browser)

Team & Users: invite a FRESH email (no existing ShopBillPro account)
as cashier with the password you want. Expect "account created and
linked". Then logout and login as the cashier with that password;
send the sidebar screenshot. Inviting an email that already owns a
shop will warn instead - that is expected, do not use it for the
cashier test.

Rollback: run db/migrations/125_staff_password_set_rollback.sql in
the Supabase SQL Editor (restores the 124 function; passwords already
set stay set).
