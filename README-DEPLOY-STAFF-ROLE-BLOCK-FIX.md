# ShopBillPro — Staff Role Block Fix (clean-URL guard loop)

Cumulative from live da96c87. **56 files** in zip (incl. this README).
**No migration. No Supabase step.**

## Root cause (plain words)
The host redirects `/dashboard.html` → `/dashboard` (clean URL, no
`.html`). The role guard compared the page name `dashboard` against
its list key `dashboard.html`, did not find it, and blocked every
staff role by default — then redirected to
`dashboard.html?blocked=staff-role`, which the host redirected back
to `/dashboard?blocked=staff-role`, where the guard blocked again.
Endless loop, blank page. Owner was unaffected (owner passes all),
which is why owner worked and cashier did not. The role value itself
(`cashier`/`Cashier`) was fine; the page name was the mismatch.

Fix: page names normalized to the `.html` form at read and compare
in `lib/auth-guard.js`; blocked redirect never loops (already on
destination = render); blocked notice shows visibly on the role home
and the `blocked` param is stripped; stored role healed/written in
one canonical lowercase form at login, data-load and guard;
auth-guard cache-busted to `v=137` on all 47 pages that include it.

Verified for the complete app, not cashier/pharmacy only:
**10 sectors** (pharmacy, retail, restaurant, hotel, salon, clinic,
education, services, wholesale, online) × **8 roles** (owner,
manager, pharmacist, cashier, viewer, receptionist, kitchen,
housekeeper) = **80 combinations** — landing opens in clean-URL
form with no redirect, sidebar builds non-empty with no forbidden
codes, blocked page redirects once to the correct role home with a
visible notice and no re-block. Matrix test: 951 assertions.
Full suite: **73/73 test files pass**; inline-parse 189 HTML /
625 JS blocks / 0 failures.

## Step 1 — PowerShell (tests + status)
```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-staff-role-block-fix-patch.zip" -DestinationPath . -Force; node tests/staff-role-block-fix.test.js; node tests/sector-role-matrix.test.js; node tests/role-matrix.test.js; node tests/staff-login-fix.test.js; node tests/inline-parse-all.test.js; git status --short
```
Expected: shopbillpro remote; **64 / 951 / 356 / 101** assertions
pass; inline-parse **0 failures**. STOP and report if the remote is
not shopbillpro or any test fails.

## Step 2 — PowerShell (commit + push)
Check the Step 1 status list first: only ShopBillPro app files,
NO .env/secret files. Then:
```powershell
cd C:\eth_bot\shopbillpro; git add -A -- . ':!*.env*' ':!node_modules'; git commit -m "Staff role guard clean URL loop fix sector role matrix"; git push
```

## Step 3 — Screen retest (Vinay)
1. Logout, cashier login, Ctrl+Shift+R once.
   Pass: Sharma Medical Store dashboard opens, cashier-only sidebar,
   data visible, URL has no `blocked=staff-role`, no blank.
2. Cashier: open Website Builder by URL — must land back on
   dashboard with a visible "not available for your role" notice,
   not blank, not loop.
3. Hindi + dark mode on cashier dashboard; owner login unchanged.
Screenshot the cashier dashboard (no password in frame).
