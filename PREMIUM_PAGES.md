# Premium design layer — page injection list (Batch 6, 2027-01-02)

`lib/premium.css` is an override/enhancement layer in the existing
pharmacy premium visual language (orange `--acc` gradient, `--surf`
surfaces, 1px `--bord`, radius 16–18, Outfit headings, uppercase KPI
labels, soft layered shadow). It targets class names already used
across the app, so injecting the stylesheet is the whole integration
for most pages — no markup changes needed.

## Injection snippet (coordinator, at integration)

Add as the **last stylesheet in `<head>`** — after `styles.css`, the
page inline `<style>`, `lib/pharmacy.css` (pharmacy only) and
`fix.css`. Order matters: premium wins by source order at equal
specificity; loading it earlier lets page inline styles override it.

```html
<link rel="stylesheet" href="lib/premium.css"><!-- BATCH 6: premium design layer, load last -->
```

For a page whose head ends with the fix.css link, that is:

```html
<link rel="stylesheet" href="fix.css">
<link rel="stylesheet" href="lib/premium.css"><!-- BATCH 6: premium design layer, load last -->
</head>
```

Do not add any pill/tab navigation row with it — navigation stays the
one sidebar (desktop) / bottom nav + drawer (mobile) from
`lib/sidebar-engine.js`.

## Done in this batch (proof)

| Page | What |
|---|---|
| `dashboard.html` | Link after `fix.css` + opt-in hooks only: `.prem-dash` wrapper (≥1024px: 1180px column, 4-up KPI, wrapped quick actions), `.prem-kpi` on the 4 stat cards, `.prem-qa` on `#qa-grid`, `.prem-card` on GST card, `.prem-list` on recent-bills / outstanding-customers containers. Role quick-action logic untouched. |

## Tier 1 — inject (main sector pages, already on styles.css + fix.css)

`billing.html` (POS grid/tiles deliberately not styled — fast billing
layout/speed untouched; only buttons/inputs/cards get premium
surface), `bills.html`, `customers.html`, `stock.html`,
`reports.html`, `settings.html`, `team.html`, `supplier.html`,
`subscription.html`, `support.html`, `marketing.html`,
`website-builder.html`*, `pharmacy.html` (after `lib/pharmacy.css`
**and** `fix.css`; pharmacy cards already premium — layer only adds
shadow/hover/focus consistency), `bill-templates.html`,
`cash-register.html`, `recurring.html`, `pos-admin.html`,
`wa-center.html`, `index.html` (login — buttons/inputs/card surface).

\* `website-builder.html` currently loads `styles.css` without
`fix.css`; inject after its last head stylesheet/inline style.

## Tier 2 — inject (sector pages on styles.css, no fix.css yet)

`appointments.html`, `services.html`, `loyalty.html` (beauty/salon),
`front-desk.html`, `bookings.html`, `rooms.html`, `housekeeping.html`,
`folio.html`, `walk-in.html` (hotel), `tables.html`, `menu.html`,
`kitchen.html`, `running-order.html`, `restaurant-reports.html`
(restaurant), `compliance.html`, `audit-log.html`,
`authorized-users.html`, `customer-history.html`, `reservations.html`.

Inject after the last stylesheet/inline `<style>` in `<head>`.
Premium does not depend on `fix.css`; it never sets `#app`
margin/width, `.sb` padding or `.bnav` position, so it cannot cross
the 220px desktop sidebar or break the mobile bottom nav.

## Do NOT inject

- `admin-*.html` (19 pages) — own `lib/admin-shell.css` design system
  with its own design tests; premium tokens would fight it. Separate
  decision if Vinay wants admin premium too.
- Public / customer-facing: `s.html`, `pharmacy-public.html`,
  `qr-menu.html`, `guest-portal.html`, `shopbillpro_website.html` —
  public website templates have their own premium themes.
- Print/utility: `bill.html` (bill document), `domain-router.html`,
  `password-hasher.html`, `reports-engine.html`, `test-harness.html`,
  and every `*-backup.html` / `index-before-*.html`.

## Opt-in classes for new markup

`.prem-card`, `.prem-kpi` (+ `.prem-kpi-lbl` / `.prem-kpi-val` /
`.prem-kpi-sub`), `.prem-icon-tile`, `.prem-empty`, `.prem-list`
(row-card shadow/radius for children), `.prem-dash` (desktop
1180px column + 4-up `.stats-grid` + wrapped `.qa-scroll`).

## Verify after injecting a page

360 / 768 / 1280 widths, dark + light: no horizontal scroll, cards
stack, content never under the sidebar, POS billing still one-tap
fast, saves/roles unchanged (CSS-only change). Screenshot the phone
width before calling a page done.
