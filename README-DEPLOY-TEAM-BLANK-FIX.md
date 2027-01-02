# Deploy — Team & Users blank-page fix (2027-01-02)

Root cause: commit 8548862 shipped a parenthesis error in the invite
success toast in `team.html` and `pages/team.html`. A syntax error kills
the whole main script block, so `init()` never ran and both
`#biz-gate` / `#biz-content` stayed `display:none` — blank main area.
This patch fixes the parenthesis and makes the page fail-safe so it can
never render blank again: visible loading state, an independent boot
script that shows the plan gate/content even if the Supabase CDN or the
main script fails, an 8-second watchdog that turns a hung init into a
visible error + Retry, guarded `sbp_shop` / `sbp_shop_users` parsing,
guarded Supabase client creation, and `lib/staff-invite.js?v=125`
cache-bust. Plan truth unchanged: business / active beta sees invite
content, everyone else sees the upgrade gate (pages copy gate price
corrected to ₹499/month). No migration.

Patch: `shopbillpro-team-blank-fix-v1-patch.zip` — **4 files**:
`team.html`, `pages/team.html`, `tests/team-blank-fix.test.js`,
`README-DEPLOY-TEAM-BLANK-FIX.md`.
Tests: `team-blank-fix` **76 assertions pass** (incl. every inline
script block in both files parses), full suite **58/58 files pass**.

## Step 1 — PowerShell (apply + test)
```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-team-blank-fix-v1-patch.zip" -DestinationPath . -Force; node tests/team-blank-fix.test.js; git status --short
```
Expected: remote is the shopbillpro repo, **76 assertions passed**,
4 files in status (2 modified, 2 new). Stop and report if the remote
is a different repo or the count differs.

## Step 2 — PowerShell (commit + push)
```powershell
cd C:\eth_bot\shopbillpro; git add team.html pages/team.html tests/team-blank-fix.test.js README-DEPLOY-TEAM-BLANK-FIX.md; git commit -m "Team blank page fix toast paren failsafe boot loading error retry"; git push
```

## Step 3 — Browser retest
Open Team & Users as the Sharma Medical Store owner and press
Ctrl+Shift+R. Expected: brief "Loading Team & Users...", then the team
list + invite form. Then continue the cashier test with the fresh
login ID. If anything fails, the page must show an error box with a
Retry button — a blank main area is a FAIL, screenshot it.
