const fs=require('fs'),path=require('path');let n=0;const ok=(c,m)=>{n++;if(!c)throw new Error(m)};
const root=path.join(__dirname,'..','site');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
function walk(d){return fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(d,e.name)):[path.join(d,e.name)])}
const htmls=walk(root).filter(f=>f.endsWith('.html'));
for(const f of htmls){const t=fs.readFileSync(f,'utf8');
 ok(!/href="\/about" class="nav-link/.test(t),'About in top nav: '+f);
 ok(!/href="\/about" class="nav-drawer-link/.test(t),'About in drawer: '+f);}
ok(read('index.html').includes('class="foot-link" href="/about"'),'About footer link kept');
const about=read('about.html');
for(const s of ['TradeCrest Technologies Private Limited','6 May 2026','Gorakhpur, Uttar Pradesh','support@shopbillpro.in','AboutPage','Organization','no setup fee'])ok(about.includes(s),'about missing '+s);
for(const s of ['Harsewakpur','273014','PAN','debt','Privacy Policy — ShopBill Pro</title>'])ok(!about.includes(s),'about must not contain '+s);
for(const p of ['for/pharmacy.html','for/medical-store-website-up.html']){
 const t=read(p);
 for(const s of ['canonical','FAQPage','BreadcrumbList','lang-hi','no separate','Drug Inspector'])ok(t.toLowerCase().includes(s.toLowerCase()),p+' missing '+s);
 ok(!/FSDA approved|FSDA-approved|government approved/i.test(t.replace(/not a government approval|does not claim FSDA approval|No\. ShopBillPro is software, not a government approval/g,'')),p+' claims approval');
 // JSON-LD parses
 for(const m of t.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g))JSON.parse(m[1]);
}
for(const m of about.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g))JSON.parse(m[1]);
const sm=read('sitemap.xml');
for(const u of ['/for/pharmacy','/for/medical-store-website-up','/about'])ok(sm.includes('https://shopbillpro.in'+u),'sitemap '+u);
ok(read('for/healthcare.html').includes('/for/pharmacy'),'healthcare links pharmacy');
console.log('marketing-pages:',n,'assertions passed');
