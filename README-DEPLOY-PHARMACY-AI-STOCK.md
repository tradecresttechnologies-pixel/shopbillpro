# ShopBillPro — Pharmacy AI Stock Update v2 (deploy guide, expiry-safe)

Click a photo (purchase bill / medicine box or strip / shelf or stock
list / expiry side of strip) or scan a barcode → AI reads it → **you
review every row** → stock updates only when you tap **Apply Stock
Update**. AI never writes stock directly. Photos are processed and
discarded, never stored.

**How expiry is managed when AI reads only quantity (v2):**
- Photo shows quantity but no expiry, and the batch already exists in
  your stock → expiry is taken from that existing batch automatically
  (review shows "Expiry from existing batch"). Same for barcode match
  when the medicine has only one batch.
- Medicine has 2+ batches and photo shows no batch → row is blocked
  with a **batch picker** (batch · expiry · qty). Pick one, expiry
  fills from it. AI never guesses which batch.
- **New medicine or new batch** → batch + expiry are mandatory, no
  inheritance, nothing invented. Missing = blocked row, fields
  highlighted for quick fill.
- Near expiry in review: within 90 days amber "sell first / return to
  supplier", within 30 days stronger warning. Expired = blocked.
  Expiry more than 10 years away or before manufacture date =
  misread warning/block to recheck against the pack.
- **Expiry Check Photo** (4th mode): photo of strip/box expiry side →
  AI reads brand/batch/expiry only → review → apply corrects the
  expiry date only, **quantity never changes**. Batch not found =
  blocked with guidance to add the batch first. Undo restores the old
  expiry date.
- AI card shows "X batches expiring in 90 days" linking to Expiry
  Alerts (monthly expiry sweep).

**Pricing:** included in the **₹499 Business plan, no extra charge**
(all pharmacy services). Free/Pro shops see an upgrade message; the
server also enforces the Business gate. Daily scan limit: **10 scans
per shop per day** (sized so the ₹499 plan stays profitable; admin can
change with Edge Function secret `PHARMACY_AI_DAILY_LIMIT`).

Patch: **8 files**. Key new files:
`supabase/functions/pharmacy-ai-stock/index.ts`,
`db/migrations/116_pharmacy_ai_stock.sql`,
`tests/pharmacy-ai-stock.test.js`.

Changed: `pharmacy.html`, `lib/pharmacy-core.js`,
`lib/pharmacy-data.js`, `lib/pharmacy.css`, plus the 3 new files above
and this README.

---

## Step 1 — PowerShell (tests first, only this line)

Download `shopbillpro-pharmacy-ai-stock-v2-patch.zip`, then paste:

```powershell
Expand-Archive "$env:USERPROFILE\Downloads\shopbillpro-pharmacy-ai-stock-v2-patch.zip" -DestinationPath C:\eth_bot\shopbillpro -Force; cd C:\eth_bot\shopbillpro; node tests/pharmacy-ai-stock.test.js; node tests/pharmacy.test.js; node tests/pharmacy-data.test.js; node tests/pharmacy-complete.test.js; git status --short
```

Expected: `pharmacy-ai-stock v2 expiry: total 96 assertions passed` and status showing
exactly the 8 patch files. Send the output before continuing.

## Step 2 — Supabase SQL Editor (NOT PowerShell)

```powershell
Get-Content C:\eth_bot\shopbillpro\db\migrations\116_pharmacy_ai_stock.sql -Raw | Set-Clipboard; "Copied 116"
```

Then Supabase Dashboard → **SQL Editor** → New query → Ctrl+V → **Run**.
First review live policies if unsure:
`SELECT tablename, policyname FROM pg_policies WHERE tablename LIKE 'pharmacy%';`
Verify queries are at the end of the migration file.

## Step 3 — Supabase Dashboard → Edge Functions (new function)

```powershell
Get-Content C:\eth_bot\shopbillpro\supabase\functions\pharmacy-ai-stock\index.ts -Raw | Set-Clipboard; "Copied pharmacy-ai-stock"
```

Dashboard → **Edge Functions** → Deploy a new function → name exactly
`pharmacy-ai-stock` → paste (Ctrl+A, Ctrl+V) → **Deploy**.

Secrets: Groq key is read server-side the same way as the website
builder (Vault `groq_api_key`, else `GROQ_API_KEY` secret) — nothing to
paste in chat. Optional secrets:
- `PHARMACY_AI_VISION_MODEL` — set only if scans fail with a model
  error. Default is Groq Llama 4 Scout
  (`meta-llama/llama-4-scout-17b-16e-instruct`); one source reports
  that route retired Jul 2026, so if it stops working, set this secret
  to a current Groq vision model and redeploy the function.
- `PHARMACY_AI_DAILY_LIMIT` — default `10`.

## Step 4 — PowerShell (commit + push, only this line)

```powershell
cd C:\eth_bot\shopbillpro; git add pharmacy.html lib/pharmacy-core.js lib/pharmacy-data.js lib/pharmacy.css db/migrations/116_pharmacy_ai_stock.sql supabase/functions/pharmacy-ai-stock/index.ts tests/pharmacy-ai-stock.test.js README-DEPLOY-PHARMACY-AI-STOCK.md; git commit -m "Pharmacy AI Stock Update: photo scan review apply undo, Business plan included"; git push
```

## Step 5 — Live retest checklist (app.shopbillpro.in, dummy shop)

Use a clear sample purchase bill photo (your own test bill, no patient
data):

1. Medicines page → AI Stock Update card visible; Business shop sees
   scan controls, Free/Pro shop sees ₹499 Business upgrade message.
2. Purchase Bill Photo → take/upload 1 photo → **Scan with AI** →
   rows appear in Review; stock unchanged before Apply.
3. Check one row against the bill (brand, batch, expiry, qty, MRP,
   PTR). Low-confidence rows are highlighted. Expired/missing-expiry
   row shows **Blocked** and is not applied.
4. Edit one quantity → Recheck Rows → summary counts update.
5. **Apply Stock Update** → stock list quantity increased; purchase
   register shows supplier/invoice; dashboard stock value updated.
6. Scan same bill again → duplicate batch warning; apply in Add mode
   increases, Set Quantity mode replaces this batch quantity.
7. **Undo Last AI Import** → quantities reversed, never below zero.
8. Barcode: type/scan a known barcode → matched medicine row;
   unknown barcode → fill-in row, no invented details.
9. Medicine box photo and shelf photo: check accuracy honestly;
   handwriting/shelf rows should show lower confidence.
10. Expiry inheritance: shelf photo / barcode with quantity only for
    a medicine already in stock → expiry fills from existing batch,
    Set Quantity applies. Medicine with 2 batches → batch picker.
11. New batch without expiry in photo → row Blocked until you type
    batch + expiry. Near-expiry row shows sell-first warning.
12. Expiry Check Photo of a strip → review → apply → batch expiry
    corrected, quantity unchanged. Undo restores old expiry.
13. Quota message after daily limit (or temporarily set
    `PHARMACY_AI_DAILY_LIMIT=1` to test), CSV/manual import still work.

## Honest limits

- AI reading is not perfect: blurry, tilted, handwritten or crowded
  shelf photos will misread. Review screen + blocked rows are the
  safety net; never apply without checking batch/expiry/qty.
- Schedule is taken only if printed; otherwise it stays blank in
  review and saves as OTC only if you apply without changing it.
- Auto-publish/public page rules unchanged; no patient/prescription
  data in this flow; photos are discarded after scanning.
- Cost: each scan is one Groq vision call (up to 5 compressed
  photos). At 10 scans/day/shop the AI cost stays a small fraction
  of the ₹499 plan for typical usage; monitor Groq usage after launch
  and lower `PHARMACY_AI_DAILY_LIMIT` if needed.
