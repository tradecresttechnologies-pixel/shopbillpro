# Admin PWA — Deploy + Install

## Deploy (PowerShell, one line at a time)
```powershell
Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-admin-pwa-v1-patch.zip" -DestinationPath C:\eth_bot\shopbillpro -Force; cd C:\eth_bot\shopbillpro; node tests/admin-pwa.test.js; git add -A; git commit -m "Admin PWA mobile app"; git push
```
No SQL. Wait for Vercel deploy, then hard-refresh admin page once.

## Install on Android
1. Open `https://app.shopbillpro.in/admin-dashboard.html` in Chrome, login.
2. Tap **Install** on the "Install Admin App" banner — or Chrome menu (⋮) → **Install app / Add to Home screen**.
3. "SBP Admin" icon appears on home screen. Opens full-screen, bottom nav: Home / Users / Support / Revenue / More.

## Install on iPhone
1. Open the same URL in **Safari** (Chrome on iOS cannot install), login.
2. Tap **Share** → **Add to Home Screen** → Add.
3. "SBP Admin" icon appears; opens full-screen.

## Notes (honest)
- Separate app from shop PWA: own manifest (`admin-manifest.json`), own icons, scope `/admin`.
- Offline: shell + offline page only. Live data is never cached — offline shows "You are offline", never stale numbers as live.
- Push: structure ready (SW push handler), but no VAPID backend yet — no fake notifications. Support unread badge works in-app (sidebar + bottom nav).
- If install banner does not appear: already installed, dismissed (7 days), or browser has not offered it yet — use browser menu install.
