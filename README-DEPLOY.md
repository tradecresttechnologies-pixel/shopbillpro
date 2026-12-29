# TradeCrest Website — Deploy & Manage Guide

Plain static website (HTML/CSS/JS). No PHP, no Node, no build step, no database.
Pages: Home, Services, Products, Pharmacy, Pricing, Company, Contact, 404.

## 1) WhatsApp number lagana (sabse pehle ye karo)

File: `assets/site.js` — sabse upar ek hi line hai:

```js
var WHATSAPP_NUMBER = ""; // Vinay: yaha number dalna hai, country code ke saath, sirf digits
```

Quotes ke andar apna WhatsApp number likho — country code ke saath, sirf digits,
plus/space/dash nahi. Format example: `91XXXXXXXXXX` (X ki jagah apne digits).

Number khaali rehne par saare WhatsApp buttons enquiry form (`contact.html#enquiry`)
par jate hain — koi fake ya toota link nahi banta. Number dalte hi floating
WhatsApp icon, sticky mobile bar aur har page/service ke buttons ready-made
message ke saath WhatsApp kholenge.

## 2) GitHub se connect karna (recommended — easy management)

Iske baad har change GitHub par push karte hi website apne aap update hogi.

### Step A — GitHub par private repo banao (browser me)
1. github.com par login karo, top-right **+**, **New repository**
2. Repository name: `tradecrest-website`
3. **Private** select karo
4. "Add a README" / .gitignore / license — kuch bhi tick mat karo (repo khaali rakho)
5. **Create repository** dabao

### Step B — Website files push karo (PowerShell me)
Pehle is folder ko apne PC par rakho, phir us folder ke andar PowerShell kholo
(folder me Shift + Right-click, "Open PowerShell window here"), phir ye
poora block ek saath paste karke Enter dabao:

```powershell
git init
git add .
git commit -m "TradeCrest website v2 lead-focused"
git branch -M main
git remote add origin https://github.com/YOUR-GITHUB-USERNAME/tradecrest-website.git
git push -u origin main
```

`YOUR-GITHUB-USERNAME` ki jagah apna GitHub username likhna hai.
Pehli baar GitHub login window khulega — apne account se sign in kar do.

> Agar folder me pehle se `.git` hai (local repo ready hai), to `git init` aur
> pehla commit dobara karne ki zaroorat nahi — sirf `git remote add ...` aur
> `git push -u origin main` chalega. Agar "remote origin already exists" aaye to
> pehle `git remote remove origin` chalao.

### Step C — Hostinger ko GitHub se jodo (browser me, hPanel)
1. hPanel, **Websites**, `tradecresttechnologies.com`, **Dashboard**
2. **Advanced**, **Git**
3. **Connect with GitHub**, apne GitHub account se authorize karo
4. Repository select karo: `tradecrest-website`, branch: `main`
5. Source directory: `./` (root) — Root directory: `public_html`
6. **Deploy** dabao

> **WARNING:** Pehla Git deploy `public_html` ke purane contents ko repo ki
> files se replace kar dega. Isliye repo me poori website honi chahiye —
> ye folder poori website hai, isliye safe hai. Deploy se pehle hPanel
> File Manager se `public_html` ka ek backup zip download karke rakh lo.

Iske baad jab bhi GitHub repo me change push hoga, Hostinger website
auto-deploy kar dega. DNS/Cloudflare/SSL ko kuch nahi hoga — unhe mat chhedo.

## 3) Manual zip upload (fallback, bina GitHub ke)

1. hPanel, File Manager, `public_html` ka backup lo
2. Zip upload karke `public_html` ke andar extract karo
   (files seedha `public_html` me aani chahiye, kisi sub-folder me nahi)
3. Browser me hard-refresh (Ctrl+F5) karke saare pages check karo

## 4) Deploy ke baad check list

- [ ] Home, Services, Products, Pharmacy, Pricing, Company, Contact — saare pages khulte hain
- [ ] WhatsApp button dabane par sahi number par ready message khulta hai
- [ ] Pricing calculator: "Send Estimate on WhatsApp" / "Send via Gmail" / "Copy enquiry" kaam karte hain
- [ ] Contact enquiry builder: WhatsApp / Gmail / Copy teeno kaam karte hain
- [ ] Phone par neeche sticky bar (WhatsApp / Free Estimate / Enquiry) dikhta hai
- [ ] Google Search Console me `sitemap.xml` submit hai (7 pages)

## Notes

- Email buttons Gmail web compose kholte hain (mail app na ho tab bhi kaam karte
  hain); "Open mail app" chhota secondary option hai.
- Enquiry form kuch bhi website par store nahi karta — message WhatsApp/Gmail
  me ready hokar khulta hai, bhejna visitor ke haath me hai.
- `.htaccess` me sirf cache/security headers aur 404 page hai — koi URL
  rewrite nahi, `.html` links waise hi chalenge.
- Secrets kabhi repo me mat dalo — `.gitignore` unhe rokta hai.
