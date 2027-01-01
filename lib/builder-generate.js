/* ShopBillPro Website Builder — generation error explanation + template
 * fallback (UMD, no dependencies). Pure logic shared by
 * website-builder.html and tests.
 *
 * Why: supabase-js functions.invoke() collapses every non-2xx edge
 * response into "Edge Function returned a non-2xx status code"; the
 * real reason sits in error.context (the Response). Owners saw only
 * the generic text and were fully blocked when AI generation failed.
 * This module (a) reads the real error body and explains it in plain
 * English with a support code, and (b) builds a premium template site
 * from entered data so generation never dead-ends. Template content
 * uses ONLY entered data — nothing is invented. */
(function (root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports) {
    var i18n = null;
    try { i18n = require('./public-i18n.js'); } catch (e) { i18n = null; }
    var tpl = null;
    try { tpl = require('./template-library.js'); } catch (e) { tpl = null; }
    module.exports = factory(i18n, tpl);
  } else root.SBPBuilderGenerate = factory(root.SBPPublicI18n || null, root.SBPTemplateLibrary || null);
})(typeof window !== 'undefined' ? window : this, function (I18n, Tpl) {
  'use strict';

  function str(v) { return String(v == null ? '' : v).trim(); }
  function esc(s) {
    return str(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function hex(v, fallback) {
    var s = str(v);
    return /^#[0-9a-fA-F]{6}$/.test(s) ? s : fallback;
  }

  /* Map a raw edge/provider error detail to plain English + support code.
   * detail: { error, message, reason, errors, field, status } any subset. */
  function explainGenerationError(detail) {
    var d = detail || {};
    var raw = str(d.message || d.reason || d.error || d.code || '');
    var code = str(d.error || d.code || '');
    var status = Number(d.status) || 0;
    var lower = (code + ' ' + raw).toLowerCase();

    function out(plain, supportCode) {
      return { plain: plain, code: supportCode || code || 'generation_failed',
               detail: raw || code || ('HTTP ' + status) };
    }
    if (Array.isArray(d.errors) && d.errors.length) {
      return out(d.errors[0], code || 'pharmacy_fields_missing');
    }
    if (/quota_exhausted|generation limit/.test(lower)) {
      var reset = str(d.reset_date || d.quota_reset_date || d.resetDate);
      var r = out('AI generation limit for this period is over' +
        (reset ? ' — it resets on ' + reset : '') +
        '. Your premium template website can still be generated and published.', 'quota_exhausted');
      if (reset) r.resetDate = reset;
      return r;
    }
    if (/api_key.*(missing|not_configured)|_not_configured/.test(lower)) {
      return out('AI service is not configured on the server yet (API key missing).', 'ai_key_missing');
    }
    if (/api_error:?\s*401|invalid x-api-key|invalid api key|unauthorized/.test(lower)) {
      return out('AI service rejected the server API key. Support must update the key.', 'ai_key_invalid');
    }
    if (/model_not_found|ai_model_unavailable|does not exist or you do not have access/.test(lower)) {
      return out('AI model is unavailable on the server right now. Support must update the AI model setting.', 'ai_model_unavailable');
    }
    if (/api_error:?\s*429|rate.?limit|overloaded|api_error:?\s*529/.test(lower)) {
      return out('AI service is busy right now (rate limit). Please try again in a few minutes.', 'ai_rate_limited');
    }
    if (/pharmacy_quality_failed|ai_quality_failed/.test(lower)) {
      return out('AI draft did not pass the website quality check (design, stock accuracy or Hindi/status), so it was not published.', 'ai_quality_failed');
    }
    if (/pharmacy_guardrail_failed/.test(lower)) {
      return out('AI draft could not be made compliant even after automatic repair of licence/pharmacist details.', 'pharmacy_guardrail_failed');
    }
    if (/pharmacy_fields_missing/.test(lower)) {
      return out('Mandatory pharmacy licence/pharmacist fields are missing.', 'pharmacy_fields_missing');
    }
    if (/no_active_prompt/.test(lower)) {
      return out('AI website template is not active on the server. Support must activate it.', 'no_active_prompt');
    }
    if (/missing_field/.test(lower)) {
      return out('A required field was not sent' + (d.field ? ': ' + d.field : '') + '.', 'missing_field');
    }
    if (/no_shop|shop_not_found/.test(lower)) {
      return out('Your shop could not be found for this login. Please log in again with the shop owner account.', 'no_shop');
    }
    if (/no_auth|jwt|session/.test(lower) || status === 401) {
      return out('Login session expired. Please log in again and retry.', 'session_expired');
    }
    if (/timeout|timed out|abort/.test(lower) || status === 504) {
      return out('AI generation took too long and timed out.', 'ai_timeout');
    }
    if (/failed to fetch|network|load failed/.test(lower)) {
      return out('Internet connection problem while contacting the AI service.', 'network_error');
    }
    if (/record_rpc_failed|state_rpc_failed/.test(lower)) {
      return out('Website could not be saved in the database. ' + raw, code || 'save_failed');
    }
    if (/invalid_html|empty_response|no_text/.test(lower)) {
      return out('AI returned an unusable draft.', 'ai_bad_draft');
    }
    // Never surface raw provider JSON / internals to the owner.
    if (raw && !/non-2xx/.test(raw) && !/^\s*[{[]/.test(raw) &&
        !/api_error|_api_|error\s*:\s*\{/.test(lower)) {
      return out(raw, code || 'generation_failed');
    }
    return out('AI generation failed on the server' + (status ? ' (HTTP ' + status + ')' : '') + '.', 'generation_failed');
  }

  /* Read the real body behind a supabase-js invoke error. */
  async function parseInvokeError(error, data) {
    var detail = {};
    if (data && typeof data === 'object') detail = Object.assign({}, data);
    var ctx = error && error.context;
    if (ctx) {
      try {
        if (typeof ctx.status === 'number') detail.status = ctx.status;
        var body = null;
        if (typeof ctx.clone === 'function') {
          try { body = await ctx.clone().json(); }
          catch (e) { try { body = { message: await ctx.clone().text() }; } catch (e2) {} }
        } else if (typeof ctx.json === 'function') {
          body = await ctx.json();
        }
        if (body && typeof body === 'object') detail = Object.assign({}, body, detail.status ? { status: detail.status } : {});
        else if (body) detail.message = String(body);
      } catch (e) { /* keep what we have */ }
    }
    if (!detail.message && error && error.message && !/non-2xx/.test(error.message)) {
      detail.message = error.message;
    }
    return explainGenerationError(detail);
  }

  /* Premium generic template from entered data only. Pharmacy shops use
   * lib/pharmacy-builder renderPreviewHtml instead (licence-safe). */
  function tplLib() {
    if (Tpl) return Tpl;
    if (typeof window !== 'undefined' && window.SBPTemplateLibrary) return window.SBPTemplateLibrary;
    if (typeof globalThis !== 'undefined' && globalThis.SBPTemplateLibrary) return globalThis.SBPTemplateLibrary;
    return null;
  }
  function buildTemplateHtml(input) {
    var i = input || {};
    var lib = tplLib();
    var templateId = lib ? lib.canonicalTemplate(i.template || i.templateId)
                         : 'modern-tech-glass';
    var name = str(i.shopName) || 'Our Shop';
    var headline = str(i.headline) || name;
    var description = str(i.description);
    var about = str(i.about) || description;
    var primary = hex(i.colorPrimaryHex, '#f97316');
    var accent = hex(i.colorAccentHex, '#0f2a43');
    var phone = str(i.phone), wa = str(i.whatsapp || i.phone);
    var waDigits = wa.replace(/\D/g, '').slice(-10);
    var address = str(i.address), hours = str(i.hours), email = str(i.email);
    var services = (i.services || []).map(str).filter(Boolean).slice(0, 12);
    var gallery = (i.gallery || []).map(str).filter(function (u) { return /^https?:\/\//.test(u); }).slice(0, 6);
    var maps = str(i.mapsUrl) || (address
      ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(name + ' ' + address) : '');

    var serviceCards = services.length
      ? services.map(function (s) {
          return '<article class="card reveal"><h3>' + esc(s) + '</h3></article>';
        }).join('')
      : '';
    /* Product cards: photo OPTIONAL — owner photo or premium initials
     * tile, never a fake product photo / broken image. */
    var products = (i.products || []).filter(function (x) { return x && str(x.name); }).slice(0, 24);
    function initials(name) {
      var w = str(name).replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
      return w.length ? (w[0].charAt(0) + (w[1] ? w[1].charAt(0) : '')).toUpperCase() : 'S';
    }
    var productCards = products.length
      ? '<section class="wrap"><h2 data-i18n="ourProducts">Our Products</h2><div class="grid">' +
        products.map(function (x) {
          var photo = /^https?:\/\//.test(str(x.photoUrl || x.photo_url)) ? str(x.photoUrl || x.photo_url) : '';
          var media = photo
            ? '<div class="pmedia"><img src="' + esc(photo) + '" alt="' + esc(x.name) + '" loading="lazy" decoding="async" onerror="this.parentNode.classList.add(\'tile\');this.remove()">' +
              '<span class="pmono" aria-hidden="true"><span>' + esc(initials(x.name)) + '</span></span>' +
              (str(x.category) ? '<small class="pcat">' + esc(x.category) + '</small>' : '') + '</div>'
            : '<div class="pmedia tile" aria-hidden="true"><span class="pmono"><span>' + esc(initials(x.name)) + '</span></span>' +
              (str(x.category) ? '<small>' + esc(x.category) + '</small>' : '') + '</div>';
          return '<article class="card pcard reveal">' + media + '<div class="pbody"><h3>' + esc(x.name) + '</h3>' +
            (Number(x.price) > 0 ? '<p class="price">\u20b9' + Number(x.price).toLocaleString('en-IN') + '</p>' : '') +
            '</div></article>';
        }).join('') + '</div></section>'
      : '';
    var galleryHtml = gallery.length
      ? '<section class="wrap"><h2 data-i18n="gallery">Gallery</h2><div class="galrow">' +
        gallery.map(function (u, gi) { return '<figure class="galfig reveal"><img class="gal" src="' + esc(u) + '" alt="' + esc(name) + '" loading="lazy" decoding="async"' + (gi === 0 ? ' fetchpriority="high"' : '') + '></figure>'; }).join('') +
        '</div></section>'
      : '';

    var aboutHtml = about ? '<section class="wrap"><h2 data-i18n="aboutUs">About Us</h2><p>' + esc(about) + '</p></section>' : '';
    var servicesHtml = serviceCards ? '<section class="wrap"><h2 data-i18n="ourServices">Our Services</h2><div class="grid">' + serviceCards + '</div></section>' : '';
    var visitHtml = '<section class="wrap"><h2 data-i18n="visitUs">Visit Us</h2><div class="info">' +
      (address ? '<article class="card"><h3 data-i18n="address">Address</h3><p>' + esc(address) + '</p></article>' : '') +
      (hours ? '<article class="card"><h3 data-i18n="openingHours">Opening Hours</h3><p>' + esc(hours) + '</p></article>' : '') +
      (phone ? '<article class="card"><h3 data-i18n="phone">Phone</h3><p>' + esc(phone) + '</p></article>' : '') +
      (email ? '<article class="card"><h3 data-i18n="email">Email</h3><p>' + esc(email) + '</p></article>' : '') +
      '</div></section>';
    var headHeroHtml = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>' + esc(name) + (headline !== name ? ' — ' + esc(headline) : '') + '</title>' +
      '<meta name="description" content="' + esc(description || headline) + '">' +
      '<link rel="alternate" hreflang="en" href="?lang=en">' +
      '<link rel="alternate" hreflang="hi" href="?lang=hi">' +
      '<link rel="alternate" hreflang="x-default" href="?lang=en">' +
      '<style>' +
      ':root{--p:' + primary + ';--a:' + accent + '}' +
      '*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#17202a;background:radial-gradient(900px 480px at 90% -5%,color-mix(in srgb,var(--p) 26%,transparent),transparent 55%),#f4f6fa;line-height:1.55}' +
      '.wrap{max-width:1080px;margin:0 auto;padding:28px 20px}' +
      'header{position:sticky;top:0;background:rgba(255,255,255,.84);backdrop-filter:blur(16px) saturate(1.4);box-shadow:0 8px 30px rgba(15,42,67,.09);z-index:5}' +
      '.bar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 20px;max-width:1080px;margin:auto}' +
      '.bar b{font-size:19px;color:var(--a)}.btn{display:inline-block;background:var(--p);color:#fff;text-decoration:none;' +
      'padding:11px 18px;border-radius:999px;font-weight:700}.btn.ghost{background:#fff;color:var(--a);border:1px solid #d7dee8}' +
      '.hero{position:relative;overflow:hidden;background:radial-gradient(640px 340px at 84% 4%,color-mix(in srgb,var(--p) 65%,transparent),transparent 62%),linear-gradient(rgba(255,255,255,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.05) 1px,transparent 1px),linear-gradient(130deg,var(--a),var(--p));background-size:auto,44px 44px,44px 44px,auto;color:#fff}.hero .wrap{padding:72px 20px;position:relative}' +
      '.hero h1{font-size:clamp(30px,5vw,52px);margin:0 0 14px;line-height:1.08}.hero p{font-size:18px;opacity:.94;max-width:720px}' +
      '.cta{display:flex;gap:12px;flex-wrap:wrap;margin-top:24px}h2{color:var(--a);font-size:28px}' +
      '.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px}' +
      '.card{background:rgba(255,255,255,.92);backdrop-filter:blur(8px);border:1px solid #e4eaf1;border-radius:20px;padding:20px;box-shadow:0 8px 24px rgba(15,42,67,.07);transition:transform .18s,box-shadow .18s}.card:hover{transform:translateY(-4px);box-shadow:0 22px 44px rgba(15,42,67,.14)}.card h3{margin:0;color:var(--a)}' +
      '.pcard{padding:10px 10px 0;overflow:hidden;height:100%;display:flex;flex-direction:column;border-radius:22px}' +
      '.pmedia{position:relative;aspect-ratio:4/3;border-radius:16px;border:1px solid #e4eaf1;overflow:hidden;flex:none;background:radial-gradient(280px 170px at 85% -10%,color-mix(in srgb,var(--p) 38%,transparent),transparent 62%),linear-gradient(150deg,#eef2f7,color-mix(in srgb,var(--p) 18%,#fff));box-shadow:inset 0 1px 0 rgba(255,255,255,.65)}' +
      '.pmedia img{position:absolute;inset:0;width:100%;height:100%;padding:14px;object-fit:contain;display:block;filter:drop-shadow(0 12px 18px rgba(15,42,67,.2));transition:transform .35s}.pcard:hover .pmedia img{transform:scale(1.06)}' +
      '.pmono{display:none}.pmedia.tile{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;color:var(--a)}' +
      '.pmedia.tile .pmono{display:flex;align-items:center;justify-content:center;width:84px;height:84px;border-radius:50%;background:linear-gradient(150deg,#fff,#eef2f7);border:1px solid color-mix(in srgb,var(--p) 30%,transparent);box-shadow:0 16px 34px rgba(15,42,67,.15),0 0 0 10px color-mix(in srgb,var(--p) 12%,transparent)}' +
      '.pmedia.tile .pmono span{font-size:34px;font-weight:850;line-height:1}' +
      '.pmedia small{font-size:10.5px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;opacity:.8}' +
      '.pmedia .pcat{position:absolute;left:10px;bottom:10px;padding:3px 9px;border-radius:999px;background:rgba(255,255,255,.78);backdrop-filter:blur(8px)}' +
      '.pbody{padding:14px 8px 16px;display:flex;flex-direction:column;flex:1}.pbody h3{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:2.6em;line-height:1.3}' +
      '.price{font-weight:850;color:var(--p);margin:auto 0 0;padding-top:10px;border-top:1px dashed #d7dee8;font-size:18px}' +
      '@media(max-width:640px){.grid{grid-template-columns:repeat(2,1fr);gap:12px}.pcard{padding:7px 7px 0;border-radius:18px}.pmedia{aspect-ratio:1/1;border-radius:13px}.pmedia img{padding:9px}.pmedia.tile .pmono{width:62px;height:62px}.pmedia.tile .pmono span{font-size:26px}.pmedia .pcat{display:none}.pbody{padding:10px 4px 12px}.pbody h3{font-size:14.5px}}' +
      '.galrow{display:flex;gap:16px;overflow-x:auto;scroll-snap-type:x mandatory;padding-bottom:12px}.galfig{flex:0 0 min(78vw,520px);scroll-snap-align:start;margin:0;border-radius:22px;overflow:hidden;box-shadow:0 18px 40px rgba(15,42,67,.16)}' +
      '.reveal{opacity:0;transform:translateY(16px);transition:opacity .55s ease,transform .55s ease}.reveal.in{opacity:1;transform:none}@media(prefers-reduced-motion:reduce){.reveal{opacity:1;transform:none}}' +
      '.gal{width:100%;height:220px;object-fit:cover;border-radius:16px}' +
      '.pp-lang{display:inline-flex;border:1px solid #d7dee8;border-radius:999px;overflow:hidden}.pp-lang button{border:0;background:#fff;padding:9px 14px;font-weight:700;cursor:pointer}.pp-lang button.on{background:var(--a);color:#fff}' +
      '.info{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px}' +
      'footer{background:var(--a);color:#dbe7f3;margin-top:30px}footer .wrap{padding:30px 20px}' +
      (lib ? lib.genericCss(templateId) : '') +
      '</style></head><body class="tpl-' + templateId + '" data-template="' + templateId + '">' +
      '<header><div class="bar"><b>' + esc(name) + '</b><nav style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">' +
      '<span class="pp-lang" role="group" aria-label="Language / भाषा"><button class="on" data-lang="en">EN</button><button data-lang="hi">हिंदी</button></span>' +
      '<button id="ppLangSuggest" class="btn ghost" style="display:none">हिंदी में देखें</button>' +
      (phone ? '<a class="btn" href="tel:+91' + esc(phone.replace(/\D/g, '').slice(-10)) + '" data-i18n="callNow">Call Now</a>' : '') +
      '</nav></div></header>' +
      '<section class="hero"><div class="wrap"><h1>' + esc(headline) + '</h1>' +
      (description ? '<p>' + esc(description) + '</p>' : '') +
      '<div class="cta">' +
      (waDigits ? '<a class="btn" href="https://wa.me/91' + waDigits + '" target="_blank" rel="noopener" data-i18n="whatsappUs">WhatsApp Us</a>' : '') +
      (maps ? '<a class="btn ghost" href="' + esc(maps) + '" target="_blank" rel="noopener" data-i18n="getDirections">Get Directions</a>' : '') +
      '</div></div></section>';
    var sectionMap = { about: aboutHtml, services: servicesHtml, products: productCards,
                       gallery: galleryHtml, visit: visitHtml };
    var order = lib ? lib.genericOrder(templateId)
                    : ['about','services','products','gallery','visit'];
    var footerHtml = '<footer><div class="wrap"><b>' + esc(name) + '</b>' +
      (address ? '<p>' + esc(address) + '</p>' : '') +
      '<p>© ' + new Date().getFullYear() + ' ' + esc(name) + ' · <span data-i18n="poweredBy">Powered by</span> ShopBillPro</p></div></footer>' +
      '<script>window.__SBP_SEO=' + JSON.stringify({ en: { title: name + (headline !== name ? ' — ' + headline : ''), desc: description || headline }, hi: { title: name + (headline !== name ? ' — ' + headline : ''), desc: description || headline } }).replace(/</g, '\\u003c') + ';<\/script>' +
      '<script>(function(){var els=document.querySelectorAll(".reveal");if(!("IntersectionObserver" in window)){els.forEach(function(e){e.classList.add("in");});return;}var io=new IntersectionObserver(function(en){en.forEach(function(x){if(x.isIntersecting){x.target.classList.add("in");io.unobserve(x.target);}});},{threshold:.08});els.forEach(function(e){io.observe(e);});})();<\/script>' +
      '<script>' + ((I18n || (typeof window !== 'undefined' && window.SBPPublicI18n)) ? (I18n || window.SBPPublicI18n).inlineScript() : '') + '<\/script>' +
      '</body></html>';
    return headHeroHtml + order.map(function (k) { return sectionMap[k] || ''; }).join('') + footerHtml;
  }

  return {
    explainGenerationError: explainGenerationError,
    parseInvokeError: parseInvokeError,
    buildTemplateHtml: buildTemplateHtml
  };
});
