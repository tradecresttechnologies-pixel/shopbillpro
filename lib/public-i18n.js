/* ShopBillPro public website Hindi + English dictionary (UMD, no deps).
 * UI strings only — owner-entered shop/medicine/licence/pharmacist names,
 * addresses and numbers are NEVER translated. */
(function (root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.SBPPublicI18n = factory();
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';
  var STRINGS = {
    en: {
      call:'Call', callNow:'Call Now', whatsapp:'WhatsApp', whatsappUs:'WhatsApp Us',
      directions:'Directions', getDirections:'Get Directions', share:'Share',
      openNow:'Open Now', closed:'Closed', closes:'Closes', opens:'Opens',
      open24:'Open Now · 24 Hours', tomorrow:'tomorrow',
      heroEyebrow:'Licensed Medical Store',
      heroSub:'Your neighbourhood pharmacy — verified licence, a registered pharmacist on duty, and a medicine stock list updated every week.',
      badgeLicensed:'Licensed Pharmacy', badgePharmacist:'Registered Pharmacist',
      badgeStock:'Weekly Stock Updated', checkStock:'Check Medicine Stock',
      drugLicence:'Drug Licence', licenceHolder:'Licence Holder',
      servicesEyebrow:'What We Offer', servicesH:'Care for every need, under one roof',
      servicesP:'Prescription medicines are dispensed only against a valid prescription, under the supervision of our registered pharmacist.',
      s1t:'Prescription Medicines', s1p:'Schedule H, H1 and other prescription medicines, dispensed by or under our registered pharmacist against your doctor’s prescription.',
      s2t:'OTC and Wellness', s2p:'Everyday care without prescription — pain relief, ORS, vitamins, personal care and wellness essentials.',
      s3t:'Surgical Items', s3p:'Dressings, BP monitors, glucometers, supports and home-care medical supplies.',
      s4t:'Home Delivery Enquiry', s4p:'Call or WhatsApp us to ask about home delivery in your area. Medicines are supplied from our licensed store only.',
      viewStock:'View stock list', askWhatsApp:'Ask on WhatsApp',
      pharmacistEyebrow:'Registered Pharmacist',
      pharmacistP:'Every prescription at our store is checked and dispensed under a registered pharmacist.',
      registrationNo:'Registration No',
      licenceEyebrow:'Licence and Compliance', licenceH:'Licence details',
      validDue:'Valid / retention due', owner:'Owner', premises:'Licensed Premises',
      stockEyebrow:'Medicine Availability', stockH:'Weekly medicine stock list',
      stockP:'Search the medicines available at our store. Stock changes daily, so please call to confirm before visiting.',
      stockUpdated:'Stock updated', stockOverdue:'Stock update overdue',
      stockNotPublished:'Stock list not published yet',
      stockFreshSub:'Published from our billing stock. Updated at least once a week.',
      stockStaleSub:'This list may be out of date. Please call the store to confirm availability.',
      stockEmptyT:'Stock list will be updated weekly',
      stockEmptyP:'Please call the store to confirm medicine availability.',
      searchPh:'Search medicine, generic name or manufacturer',
      chipAll:'All Medicines', chipIn:'In Stock', chipRx:'Prescription (H / H1 / X)', chipOtc:'OTC',
      showing:'Showing', of:'of', medicines:'medicines',
      thMedicine:'Medicine', thGeneric:'Generic', thManufacturer:'Manufacturer',
      thPack:'Pack', thMrp:'MRP', thAvailability:'Availability',
      inStock:'In Stock', outStock:'Out of Stock', rxRequired:'Prescription required',
      noMatchT:'No medicines match', noMatchP:'Try a different name, or call us — we may still be able to arrange it for you.',
      visitEyebrow:'Visit Us', visitH:'Store information', address:'Address',
      openingHours:'Opening Hours', phone:'Phone',
      faqEyebrow:'Good to Know', faqH:'Frequently asked questions',
      q1:'Do I need a prescription?', a1:'Yes, for Schedule H, H1 and X medicines a valid doctor’s prescription is required by law. OTC medicines and wellness products do not need a prescription.',
      q2:'Is the stock list live?', a2:'The list is published from our billing stock at least once a week and shows its last updated date. Stock changes daily, so please call or WhatsApp to confirm before visiting.',
      q3:'Can I ask for a generic alternative?', a3:'You can ask our pharmacist about generic options. A prescribed Schedule H, H1 or X medicine is never substituted without the prescriber’s direction.',
      q4:'Can I order medicines online from this page?', a4:'This page shows licence, pharmacist and stock information only. Medicines are sold at our licensed store, against a valid prescription where required. Call or WhatsApp us for any enquiry.',
      disclaimer:'This page displays licence, pharmacist and stock information for transparency. It is not an online medicine store. Prescription medicines are supplied only against a valid prescription, by or under the supervision of a registered pharmacist.',
      poweredBy:'Powered by',
      aboutUs:'About Us', ourServices:'Our Services', ourProducts:'Our Products', gallery:'Gallery',
      visitUs:'Visit Us', email:'Email', bookAppointment:'Book Appointment',
      services:'Services', contact:'Contact', menu:'Menu', products:'Products',
      suggestHindi:'हिंदी में देखें', language:'Language',
      enquiryName:'Your name', enquiryPhone:'Phone number',
      enquiryMsg:'Your message', sendEnquiry:'Send Enquiry on WhatsApp',
      homeDelivery:'Home Delivery Enquiry', formLabel:'Form', businessInfo:'Business info', whatWeOffer:'What we offer', verified:'Verified on ShopBill Pro', home:'Home', getFreePage:'Get your free shop page', footerSub:'Free GST billing · WhatsApp bills · Multi-staff · Reports'
    },
    hi: {
      call:'कॉल करें', callNow:'अभी कॉल करें', whatsapp:'WhatsApp', whatsappUs:'WhatsApp करें',
      directions:'रास्ता देखें', getDirections:'रास्ता देखें', share:'साझा करें',
      openNow:'अभी खुला है', closed:'बंद है', closes:'बंद होगा', opens:'खुलेगा',
      open24:'अभी खुला है · 24 घंटे', tomorrow:'कल',
      heroEyebrow:'लाइसेंस प्राप्त मेडिकल स्टोर',
      heroSub:'आपके मोहल्ले की फार्मेसी — सत्यापित लाइसेंस, ड्यूटी पर पंजीकृत फार्मासिस्ट, और हर सप्ताह अपडेट होने वाली दवा स्टॉक सूची।',
      badgeLicensed:'लाइसेंस प्राप्त फार्मेसी', badgePharmacist:'पंजीकृत फार्मासिस्ट',
      badgeStock:'साप्ताहिक स्टॉक अपडेट', checkStock:'दवा स्टॉक देखें',
      drugLicence:'ड्रग लाइसेंस', licenceHolder:'लाइसेंस धारक',
      servicesEyebrow:'हमारी सेवाएं', servicesH:'हर जरूरत की देखभाल, एक ही जगह',
      servicesP:'प्रिस्क्रिप्शन दवाएं केवल वैध डॉक्टर के पर्चे पर, हमारे पंजीकृत फार्मासिस्ट की देखरेख में दी जाती हैं।',
      s1t:'प्रिस्क्रिप्शन दवाएं', s1p:'Schedule H, H1 और अन्य प्रिस्क्रिप्शन दवाएं, आपके डॉक्टर के पर्चे पर पंजीकृत फार्मासिस्ट द्वारा दी जाती हैं।',
      s2t:'OTC और वेलनेस', s2p:'बिना पर्चे की रोज़मर्रा देखभाल — दर्द निवारक, ORS, विटामिन, पर्सनल केयर और वेलनेस उत्पाद।',
      s3t:'सर्जिकल सामान', s3p:'ड्रेसिंग, BP मॉनिटर, ग्लूकोमीटर, सपोर्ट और होम-केयर मेडिकल सामान।',
      s4t:'होम डिलीवरी पूछताछ', s4p:'अपने क्षेत्र में होम डिलीवरी के लिए कॉल या WhatsApp करें। दवाएं केवल हमारे लाइसेंस प्राप्त स्टोर से दी जाती हैं।',
      viewStock:'स्टॉक सूची देखें', askWhatsApp:'WhatsApp पर पूछें',
      pharmacistEyebrow:'पंजीकृत फार्मासिस्ट',
      pharmacistP:'हमारे स्टोर पर हर प्रिस्क्रिप्शन पंजीकृत फार्मासिस्ट द्वारा जांचकर दिया जाता है।',
      registrationNo:'पंजीकरण संख्या',
      licenceEyebrow:'लाइसेंस और अनुपालन', licenceH:'लाइसेंस विवरण',
      validDue:'वैधता / रिटेंशन तिथि', owner:'मालिक', premises:'लाइसेंस प्राप्त परिसर',
      stockEyebrow:'दवा उपलब्धता', stockH:'साप्ताहिक दवा स्टॉक सूची',
      stockP:'हमारे स्टोर पर उपलब्ध दवाएं खोजें। स्टॉक रोज़ बदलता है, इसलिए आने से पहले कॉल करके पुष्टि करें।',
      stockUpdated:'स्टॉक अपडेट हुआ', stockOverdue:'स्टॉक अपडेट बाकी है',
      stockNotPublished:'स्टॉक सूची अभी प्रकाशित नहीं है',
      stockFreshSub:'हमारे बिलिंग स्टॉक से प्रकाशित। सप्ताह में कम से कम एक बार अपडेट।',
      stockStaleSub:'यह सूची पुरानी हो सकती है। उपलब्धता के लिए स्टोर पर कॉल करें।',
      stockEmptyT:'स्टॉक सूची हर सप्ताह अपडेट होगी',
      stockEmptyP:'दवा की उपलब्धता के लिए कृपया स्टोर पर कॉल करें।',
      searchPh:'दवा, जेनेरिक नाम या कंपनी खोजें',
      chipAll:'सभी दवाएं', chipIn:'स्टॉक में है', chipRx:'प्रिस्क्रिप्शन (H / H1 / X)', chipOtc:'OTC',
      showing:'दिखा रहे हैं', of:'में से', medicines:'दवाएं',
      thMedicine:'दवा', thGeneric:'जेनेरिक', thManufacturer:'कंपनी',
      thPack:'पैक', thMrp:'MRP', thAvailability:'उपलब्धता',
      inStock:'स्टॉक में है', outStock:'स्टॉक में नहीं', rxRequired:'पर्चा आवश्यक',
      noMatchT:'कोई दवा नहीं मिली', noMatchP:'दूसरा नाम आज़माएं, या हमें कॉल करें — हम आपके लिए व्यवस्था कर सकते हैं।',
      visitEyebrow:'स्टोर पर आएं', visitH:'स्टोर जानकारी', address:'पता',
      openingHours:'खुलने का समय', phone:'फोन',
      faqEyebrow:'जानकारी', faqH:'अक्सर पूछे जाने वाले प्रश्न',
      q1:'क्या मुझे पर्चा चाहिए?', a1:'हां, Schedule H, H1 और X दवाओं के लिए कानूनन वैध डॉक्टर का पर्चा आवश्यक है। OTC दवाओं और वेलनेस उत्पादों के लिए पर्चा नहीं चाहिए।',
      q2:'क्या स्टॉक सूची लाइव है?', a2:'सूची हमारे बिलिंग स्टॉक से सप्ताह में कम से कम एक बार प्रकाशित होती है और अंतिम अपडेट तिथि दिखाती है। स्टॉक रोज़ बदलता है, इसलिए आने से पहले कॉल या WhatsApp करके पुष्टि करें।',
      q3:'क्या मैं जेनेरिक विकल्प मांग सकता हूं?', a3:'आप हमारे फार्मासिस्ट से जेनेरिक विकल्पों के बारे में पूछ सकते हैं। निर्धारित Schedule H, H1 या X दवा डॉक्टर के निर्देश के बिना कभी नहीं बदली जाती।',
      q4:'क्या मैं इस पेज से ऑनलाइन दवा मंगा सकता हूं?', a4:'यह पेज केवल लाइसेंस, फार्मासिस्ट और स्टॉक जानकारी दिखाता है। दवाएं हमारे लाइसेंस प्राप्त स्टोर पर, जहां आवश्यक हो वैध पर्चे पर, बेची जाती हैं। किसी भी पूछताछ के लिए कॉल या WhatsApp करें।',
      disclaimer:'यह पेज पारदर्शिता के लिए लाइसेंस, फार्मासिस्ट और स्टॉक जानकारी दिखाता है। यह ऑनलाइन दवा स्टोर नहीं है। प्रिस्क्रिप्शन दवाएं केवल वैध पर्चे पर, पंजीकृत फार्मासिस्ट द्वारा या उनकी देखरेख में दी जाती हैं।',
      poweredBy:'Powered by',
      aboutUs:'हमारे बारे में', ourServices:'हमारी सेवाएं', ourProducts:'हमारे उत्पाद', gallery:'गैलरी',
      visitUs:'स्टोर पर आएं', email:'ईमेल', bookAppointment:'अपॉइंटमेंट बुक करें',
      services:'सेवाएं', contact:'संपर्क', menu:'मेनू', products:'उत्पाद',
      suggestHindi:'हिंदी में देखें', language:'भाषा',
      enquiryName:'आपका नाम', enquiryPhone:'फोन नंबर',
      enquiryMsg:'आपका संदेश', sendEnquiry:'WhatsApp पर पूछताछ भेजें',
      homeDelivery:'होम डिलीवरी पूछताछ', formLabel:'फॉर्म', businessInfo:'व्यवसाय जानकारी', whatWeOffer:'हमारी सेवाएं', verified:'ShopBill Pro पर सत्यापित', home:'होम', getFreePage:'अपना मुफ्त शॉप पेज बनाएं', footerSub:'मुफ्त GST बिलिंग · WhatsApp बिल · मल्टी-स्टाफ · रिपोर्ट'
    }
  };
  var STORAGE_KEY = 'sbp_public_lang';
  function norm(v) { v = String(v || '').toLowerCase(); return v === 'hi' || v.indexOf('hi-') === 0 ? 'hi' : (v === 'en' || v.indexOf('en-') === 0 ? 'en' : ''); }
  /* Priority: ?lang= (shareable) > saved choice > English default.
   * Hindi browser with no choice => suggestHindi, never forced. */
  function resolveLang(opts) {
    var o = opts || {};
    var fromUrl = norm(o.urlLang), stored = norm(o.stored), browser = norm(o.browserLang);
    if (fromUrl) return { lang: fromUrl, source: 'url', suggestHindi: false };
    if (stored) return { lang: stored, source: 'stored', suggestHindi: false };
    return { lang: 'en', source: 'default', suggestHindi: browser === 'hi' };
  }
  function t(lang, key) {
    var l = norm(lang) || 'en';
    return (STRINGS[l] && STRINGS[l][key]) || STRINGS.en[key] || key;
  }
  /* Inline script for generated static sites (no external deps).
   * Handles [data-i18n], [data-i18n-ph] placeholder, toggle buttons
   * .pp-lang button / [data-lang-btn], persistence, ?lang=, title/meta
   * via window.__SBP_SEO={en:{title,desc},hi:{title,desc}}, open status
   * via window.__SBP_OPEN={known,open,opensAt,closesAt,always,label}. */
  function inlineScript() {
    return '(function(){var T=' + JSON.stringify(STRINGS) + ';'
      + 'function norm(v){v=String(v||"").toLowerCase();return v==="hi"||v.indexOf("hi-")===0?"hi":(v==="en"||v.indexOf("en-")===0?"en":"");}'
      + 'var q=new URLSearchParams(location.search),stored="";'
      + 'try{stored=localStorage.getItem("' + STORAGE_KEY + '")||localStorage.getItem("sbp_pharmacy_lang")||"";}catch(e){}'
      + 'var urlL=norm(q.get("lang")),stL=norm(stored);'
      + 'var lang=urlL||stL||"en";'
      + 'var suggest=!urlL&&!stL&&norm(navigator.language)==="hi";'
      + 'function tr(k){return (T[lang]&&T[lang][k])||T.en[k]||k;}'
      + 'function openLabel(){var o=window.__SBP_OPEN;if(!o||!o.known)return null;'
      + 'if(o.always)return tr("open24");'
      + 'return o.open?(tr("openNow")+" · "+tr("closes")+" "+o.closesAt):(tr("closed")+" · "+tr("opens")+" "+(o.opensWhen==="tomorrow"?tr("tomorrow")+" ":"")+o.opensAt);}'
      + 'function apply(){document.documentElement.lang=lang;'
      + 'document.querySelectorAll("[data-i18n]").forEach(function(el){el.textContent=tr(el.dataset.i18n);});'
      + 'document.querySelectorAll("[data-i18n-ph]").forEach(function(el){el.placeholder=tr(el.dataset.i18nPh);el.setAttribute("aria-label",tr(el.dataset.i18nPh));});'
      + 'document.querySelectorAll(".pp-lang button,[data-lang-btn]").forEach(function(b){b.classList.toggle("on",b.dataset.lang===lang);b.setAttribute("aria-pressed",b.dataset.lang===lang?"true":"false");});'
      + 'var seo=window.__SBP_SEO;if(seo&&seo[lang]){if(seo[lang].title)document.title=seo[lang].title;'
      + 'var m=document.querySelector(\'meta[name="description"]\');if(m&&seo[lang].desc)m.setAttribute("content",seo[lang].desc);}'
      + 'var ol=openLabel(),oe=document.getElementById("ppOpenStatus");if(oe&&ol)oe.textContent=ol;'
      + 'var cnt=document.querySelector("[data-stock-count]");'
      + 'if(cnt){var n=cnt.dataset.stockCount;cnt.textContent=tr("showing")+" "+n+" "+tr("of")+" "+n+" "+tr("medicines");}'
      + 'var sg=document.getElementById("ppLangSuggest");if(sg)sg.style.display=(suggest&&lang==="en")?"":"none";'
      + '}'
      + 'function setLang(l){lang=norm(l)||"en";suggest=false;'
      + 'try{localStorage.setItem("' + STORAGE_KEY + '",lang);localStorage.setItem("sbp_pharmacy_lang",lang);}catch(e){}'
      + 'try{var u=new URL(location.href);u.searchParams.set("lang",lang);history.replaceState(null,"",u);}catch(e){}'
      + 'apply();}'
      + 'document.querySelectorAll(".pp-lang button,[data-lang-btn]").forEach(function(b){b.onclick=function(){setLang(b.dataset.lang);};});'
      + 'var sg=document.getElementById("ppLangSuggest");if(sg)sg.onclick=function(){setLang("hi");};'
      + 'window.__SBP_SET_LANG=setLang;window.__SBP_LANG=function(){return lang;};window.__SBP_T=tr;'
      + 'apply();})();';
  }
  return { STRINGS: STRINGS, STORAGE_KEY: STORAGE_KEY, norm: norm,
           resolveLang: resolveLang, t: t, inlineScript: inlineScript };
});
