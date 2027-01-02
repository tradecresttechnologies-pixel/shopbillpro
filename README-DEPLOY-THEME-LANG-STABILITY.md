# ShopBillPro — Theme/Lang Stability Fix (cumulative from live d4895e4)

Fixes Vinay's screen bugs 2027-01-02: pages auto-refreshing / never
stable, data not loading, Hindi click = blank page, plain EN/Hindi
toggle. **No migration** — code only. Migration 133 staff login is
untouched. Tests: **69/69 files pass** (new theme-lang-stability 206).

Root causes fixed:
1. lang.js MutationObserver loop: every pass dispatched sbp:lang,
   theme-lang rewrote its button text, that mutation re-triggered the
   observer every ~120ms forever, full-body re-translate each time —
   pages flickered and data rendering never settled.
2. Blank Hindi: `.lang-hi` class was put on <html>/<body> and bare
   CSS `.lang-hi{display:none!important}` hid the whole page.
3. Dashboard: load ran twice; a failed shops query fell into
   ensure-shop + reload (loop if query kept failing); no-cache data
   failure left skeleton spinning with no error.
4. Premium segmented EN/हिंदी pill (login-page design) + theme button
   on all 58 app pages; old duplicate theme button hidden.
5. Scripts cache-busted v=134 so browsers cannot serve the old loop.

## Step 1 — PowerShell (tests + status)
```powershell
cd C:\eth_bot\shopbillpro; git remote -v; Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-theme-lang-stability-fix-patch.zip" -DestinationPath . -Force; node tests/theme-lang-stability.test.js; node tests/theme-lang-login.test.js; node tests/staff-login-fix.test.js; node tests/role-matrix.test.js; node tests/inline-parse-all.test.js; git status --short
```
Expected: shopbillpro remote; **206 / 252 / 100 / 352 pass**,
inline-parse **0 failures**. STOP and report if remote is wrong or
any test fails.

## Step 2 — PowerShell (commit + push; NO migration, no Supabase step)
```powershell
cd C:\eth_bot\shopbillpro; git add -A -- . ':!*.env*' ':!node_modules'; git status --short
```
Check: only app files, NO .env/secret files. Then:
```powershell
cd C:\eth_bot\shopbillpro; git commit -m "Theme lang stability premium pill no refresh loop no blank Hindi"; git push
```

## Step 3 — Screen retest (Vinay)
1. Dashboard kholo, **60 second** dekho — auto-refresh/flicker nahi,
   sales/bills data load hokar rukna chahiye.
2. Team page — team list load honi chahiye, page stable.
3. Upar premium **EN | हिंदी** pill dabao Hindi — page blank nahi,
   labels Hindi, dukaan ka naam same. Phir EN dabao — wapas English,
   bina reload ke.
4. Dark/light button dabao, refresh karo — wahi mode + wahi language
   rehna chahiye.
5. Logout karke cashier login — Sharma Medical Store, cashier sidebar.
