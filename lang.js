/* ShopBillPro app language — English + Hindi (Vinay, 2027-01-02:
   "few pages not supporting dark and light mode and english and
   hindi mode that need to fix"). Default proper English; Hindi is
   a persisted user choice (sbp_lang). Public shop websites keep
   their own EN/Hindi via lib/public-i18n.js — untouched.
   - .lang-en/.lang-hi span pairs (sidebar + many pages) show/hide.
   - Exact-match dictionary for common UI labels/headings/buttons/
     placeholders. Owner-entered data (shop/medicine/dish/customer
     names) never matches dictionary phrases and is never touched;
     input values are skipped, only placeholders translate.
     Elements with data-no-translate are skipped.
   - MutationObserver re-applies to dynamically rendered content. */
(function () {
  'use strict';
  var DICT = {
    'Dashboard':'डैशबोर्ड','Home':'होम','Billing':'बिलिंग','New Bill':'नया बिल',
    'Bills':'बिल','Stock':'स्टॉक','Inventory':'इन्वेंटरी','Customers':'ग्राहक',
    'Customer':'ग्राहक','Reports':'रिपोर्ट','Settings':'सेटिंग्स','Team':'टीम',
    'Team & Users':'टीम और यूज़र','Suppliers':'सप्लायर','Supplier':'सप्लायर',
    'Purchase':'खरीद','Purchases':'खरीद','Cash Register':'कैश रजिस्टर',
    'Website':'वेबसाइट','Website Builder':'वेबसाइट बिल्डर','Marketing':'मार्केटिंग',
    'WhatsApp':'व्हाट्सएप','Plans':'प्लान','Loyalty':'लॉयल्टी','Logout':'लॉगआउट',
    'Login':'लॉगिन','Save':'सेव करें','Cancel':'रद्द करें','Delete':'हटाएं',
    'Edit':'बदलें','Add':'जोड़ें','Search':'खोजें','Print':'प्रिंट','Export':'एक्सपोर्ट',
    'Remove':'हटाएं','Close':'बंद करें','Back':'वापस','Next':'आगे','Submit':'जमा करें',
    'Update':'अपडेट','Create':'बनाएं','View':'देखें','Download':'डाउनलोड',
    'Upload':'अपलोड','Refresh':'रिफ्रेश','Retry':'फिर कोशिश करें',
    'Loading':'लोड हो रहा है','Loading…':'लोड हो रहा है…','Please wait':'कृपया प्रतीक्षा करें',
    'Reminders':'रिमाइंडर','Enquiries':'पूछताछ','Appointments':'अपॉइंटमेंट',
    'Services':'सेवाएं','Pharmacy':'फार्मेसी','Medicine':'दवाई','Medicines':'दवाइयां',
    'Prescription':'पर्चा','Prescriptions':'पर्चे','Expiry':'एक्सपायरी',
    'Expired':'एक्सपायर हो गया','Low Stock':'कम स्टॉक','Out of Stock':'स्टॉक खत्म',
    'Sales':'बिक्री','Sales Today':'आज की बिक्री','Total Sales':'कुल बिक्री',
    'Total':'कुल','Amount':'राशि','Paid':'भुगतान हुआ','Pending':'बाकी','Due':'बकाया',
    'Outstanding':'बकाया','Khata':'खाता','Khata dues':'खाता बकाया','Discount':'छूट',
    'Tax':'टैक्स','Invoice':'इनवॉइस','Receipt':'रसीद','Payment':'भुगतान',
    'Cash':'नकद','Card':'कार्ड','Name':'नाम','Phone':'फ़ोन','Mobile':'मोबाइल',
    'Email':'ईमेल','Address':'पता','Date':'तारीख','Time':'समय','Price':'कीमत',
    'Quantity':'मात्रा','Qty':'मात्रा','Rate':'रेट','Category':'श्रेणी',
    'Product':'प्रोडक्ट','Products':'प्रोडक्ट','Item':'आइटम','Items':'आइटम',
    'Menu':'मेनू','Tables':'टेबल','Table':'टेबल','Kitchen':'किचन',
    'Rooms':'कमरे','Room':'कमरा','Bookings':'बुकिंग','Booking':'बुकिंग',
    'Front Desk':'फ्रंट डेस्क','Housekeeping':'हाउसकीपिंग','Support':'सपोर्ट',
    'Help':'मदद','Profile':'प्रोफ़ाइल','Account':'खाता','Shop':'दुकान',
    'Shop Name':'दुकान का नाम','Owner':'मालिक','Manager':'मैनेजर','Cashier':'कैशियर',
    'Pharmacist':'फार्मासिस्ट','Viewer':'दर्शक','Receptionist':'रिसेप्शनिस्ट',
    'Housekeeper':'हाउसकीपर','Staff':'स्टाफ','Invite':'आमंत्रित करें',
    'Invite Team Member':'टीम सदस्य जोड़ें','Current Team':'वर्तमान टीम',
    'Authorized Users':'अधिकृत यूज़र','Audit Log':'ऑडिट लॉग','Compliance':'अनुपालन',
    'Subscription':'सब्सक्रिप्शन','Free':'मुफ्त','Business':'बिज़नेस',
    'Today':'आज','Yesterday':'कल','This Month':'इस महीने','This Week':'इस हफ्ते',
    'All':'सभी','Active':'सक्रिय','Inactive':'निष्क्रिय','Status':'स्थिति',
    'No data':'कोई डेटा नहीं','No records found':'कोई रिकॉर्ड नहीं मिला',
    'Medicine refill due':'दवाई रिफिल बाकी',
    'Appointments today and tomorrow':'आज और कल के अपॉइंटमेंट',
    'Recurring fees due':'आवर्ती फीस बाकी','Recurring':'आवर्ती','Fees':'फीस',
    'Tap WhatsApp to send each reminder yourself.':'हर रिमाइंडर भेजने के लिए WhatsApp पर टैप करें।',
    'Refills, khata dues, appointments and fees':'रिफिल, खाता बकाया, अपॉइंटमेंट और फीस',
    'No medicine refills due. Refills appear here when a prescription allows repeats and is near its refill date.':'कोई दवाई रिफिल बाकी नहीं है।',
    'No khata dues. Customers with a balance due will appear here.':'कोई खाता बकाया नहीं है।',
    'No appointments today or tomorrow.':'आज या कल कोई अपॉइंटमेंट नहीं है।',
    'No recurring fees due. Fees saved in Recurring appear here.':'कोई आवर्ती फीस बाकी नहीं है।',
    'Search bills, customers…':'बिल, ग्राहक खोजें…','Search products…':'प्रोडक्ट खोजें…',
    'Search medicines…':'दवाइयां खोजें…','Staff member name':'स्टाफ सदस्य का नाम',
    'Email / Login ID':'ईमेल / लॉगिन ID','FULL NAME':'पूरा नाम',
    'EMAIL / LOGIN ID':'ईमेल / लॉगिन ID','CURRENT TEAM':'वर्तमान टीम',
    'INVITE TEAM MEMBER':'टीम सदस्य जोड़ें','STAFF ACTIVITY LOG':'स्टाफ गतिविधि लॉग',
    'No activity recorded yet':'अभी कोई गतिविधि दर्ज नहीं','PIN AUTHORIZATION':'PIN अनुमति',
    'Welcome back':'वापस स्वागत है','Theme':'थीम','Language':'भाषा',
    'Dark':'डार्क','Light':'लाइट','Hindi':'हिंदी','Hold Bill':'बिल रोकें',
    'Park Bill':'बिल रोकें','Void':'रद्द करें','Barcode':'बारकोड','Label':'लेबल',
    'Print Label':'लेबल प्रिंट करें','Reorder':'फिर ऑर्डर','Expiry Loss':'एक्सपायरी नुकसान',
    'Profit':'मुनाफा','Loss':'नुकसान','Expenses':'खर्च','Expense':'खर्च','Income':'आय',
    'Opening Stock':'शुरुआती स्टॉक','Closing Stock':'अंतिम स्टॉक','Batch':'बैच',
    'Licence':'लाइसेंस','License':'लाइसेंस','Register':'रजिस्टर','Registers':'रजिस्टर',
    'More':'और','Less':'कम','Show':'दिखाएं','Hide':'छिपाएं','Yes':'हां','No':'नहीं',
    'Confirm':'पुष्टि करें','Done':'हो गया','Success':'सफल','Error':'त्रुटि',
    'Warning':'चेतावनी','Note':'नोट','Optional':'वैकल्पिक','Required':'ज़रूरी',
    'Credit':'उधार',
    'Cheque':'चेक',
    'Days':'दिन',
    'Payment Mode':'भुगतान का तरीका',
    'Bank Transfer':'बैंक ट्रांसफर',
    'Other':'अन्य',
    'Clear':'साफ करें',
    '✕ Close':'✕ बंद करें',
    'Bank':'बैंक',
    'City':'शहर',
    'Note (optional)':'नोट (वैकल्पिक)',
    'Description':'विवरण',
    'Cart':'कार्ट',
    '🛒 Cart':'🛒 कार्ट',
    'From':'से',
    'Payment Method':'भुगतान का तरीका',
    'This month':'इस महीने',
    'Loading...':'लोड हो रहा है...',
    'WhatsApp No.':'WhatsApp नंबर',
    'Notes (optional)':'नोट (वैकल्पिक)',
    'Template Name *':'टेम्पलेट नाम *',
    '✅ Save Template':'✅ टेम्पलेट सेव करें',
    '✅ Full Amount':'✅ पूरी राशि',
    'Amount Being Paid Now ₹':'अभी दी जा रही राशि ₹',
    '🟢 Open Register':'🟢 रजिस्टर खोलें',
    '🔒 Close Register':'🔒 रजिस्टर बंद करें',
    '⚡ Upgrade':'⚡ अपग्रेड',
    '🏭 Wholesale':'🏭 थोक',
    'GST Number':'GST नंबर',
    'Type':'प्रकार',
    'Add Product':'प्रोडक्ट जोड़ें',
    'Select Customers':'ग्राहक चुनें',
    'Select All':'सभी चुनें',
    'Stock Value':'स्टॉक मूल्य',
    'Low Stock Alert':'कम स्टॉक चेतावनी',
    'General':'सामान्य',
    'Monthly':'मासिक',
    'Inventory & Stock':'इन्वेंटरी और स्टॉक',
    'Reports & Analytics':'रिपोर्ट और विश्लेषण',
    'Reason':'कारण',
    '🔍 Find Product':'🔍 प्रोडक्ट खोजें',
    'Feature':'सुविधा',
    'Staff Activity Log':'स्टाफ गतिविधि लॉग',
    '🧾 Bill Now':'🧾 अभी बिल बनाएं',
    'View All ›':'सभी देखें ›',
    'Upcoming':'आने वाले',
    'Past':'पिछले',
    'Customer Name *':'ग्राहक नाम *',
    '⏳ Pending':'⏳ बाकी',
    '💾 Save':'💾 सेव करें',
    'Full Name':'पूरा नाम',
    'Role':'भूमिका',
    'Arrivals':'आगमन',
    'Departures':'प्रस्थान',
    'Adults':'वयस्क',
    'Children':'बच्चे',
    '💵 Cash':'💵 नकद',
    '💳 Card':'💳 कार्ड',
    'Notes':'नोट',
    '👥 Customers':'👥 ग्राहक',
    'Amount ₹':'राशि ₹',
    'Categories':'श्रेणियां',
    '🖨️ Print':'🖨️ प्रिंट',
    'Generate Bill':'बिल बनाएं',
    'All Categories':'सभी श्रेणियां',
    'Preview':'पूर्वावलोकन',
    'Unlimited':'असीमित',
    'Live Preview':'लाइव पूर्वावलोकन',
    'Grand Total':'कुल योग',
    'Add User':'यूज़र जोड़ें',
    'Use Now':'अभी उपयोग करें',
    'Default Customer (optional)':'डिफ़ॉल्ट ग्राहक (वैकल्पिक)',
    'Default Payment Mode':'डिफ़ॉल्ट भुगतान तरीका',
    'Bill For (Customer)':'बिल किसके लिए (ग्राहक)',
    'Walk-in Customer':'वॉक-इन ग्राहक',
    'Search':'खोजें',
    'Add Item':'आइटम जोड़ें',
    '＋ Add Item':'＋ आइटम जोड़ें',
    'Subtotal':'उप-योग',
    'Balance':'बैलेंस',
    'Change':'बाकी पैसे',
    'Received':'मिला',
    'Opening Balance':'शुरुआती बैलेंस',
    'Closing Balance':'अंतिम बैलेंस',
    'Purchase Price':'खरीद कीमत',
    'Selling Price':'बिक्री कीमत',
    'Cost Price':'लागत कीमत',
    'Margin':'मार्जिन',
    'Unit':'इकाई',
    'Barcode / SKU':'बारकोड / SKU',
    'Customer Phone':'ग्राहक फ़ोन',
    'Bill Date':'बिल तारीख',
    'Due Date':'देय तारीख',
    'Order':'ऑर्डर',
    'Orders':'ऑर्डर',
    'Guest':'मेहमान',
    'Guests':'मेहमान',
    'Check-in':'चेक-इन',
    'Check-out':'चेक-आउट',
    'Occupied':'भरा हुआ',
    'Vacant':'खाली',
    'Available':'उपलब्ध',
    'Booked':'बुक है',
    'Cleaning':'सफाई',
    'Clean':'साफ',
    'Dirty':'गंदा',
    'Ready':'तैयार',
    'Served':'परोसा गया',
    'Preparing':'बन रहा है',
    'Completed':'पूरा हुआ',
    'Cancelled':'रद्द हुआ',
    'Refunded':'रिफंड हुआ',
    'Settings saved':'सेटिंग्स सेव हुईं',
    'Saved':'सेव हुआ',
    'Failed':'असफल',
    'Try again':'फिर कोशिश करें',
    'Something went wrong':'कुछ गलत हो गया'
  };
  var REV = {};
  Object.keys(DICT).forEach(function (k) { REV[DICT[k]] = k; });
  function getLang() {
    try { return localStorage.getItem('sbp_lang') === 'hi' ? 'hi' : 'en'; }
    catch (e) { return 'en'; }
  }
  function ensureStyle() {
    if (document.getElementById('sbp-lang-style')) return;
    var st = document.createElement('style');
    st.id = 'sbp-lang-style';
    /* Scoped to descendants of body: a bare .lang-hi rule also matches
       <html>/<body> when legacy code puts the class on them, which hid
       the WHOLE page in Hindi (blank-page bug, 2027-01-02). */
    st.textContent =
      'body .lang-hi{display:none!important}' +
      'html[lang="hi"] body .lang-hi{display:inline!important}' +
      'html[lang="hi"] body .lang-en{display:none!important}' +
      'html.lang-hi,body.lang-hi{display:block!important;visibility:visible!important}' +
      'html[lang="hi"] body{font-family:"Noto Sans Devanagari","Noto Sans",sans-serif}';
    (document.head || document.documentElement).appendChild(st);
  }
  function translateText(root, lang) {
    if (!root || !document.createTreeWalker) return;
    var map = lang === 'hi' ? DICT : REV;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        var p = n.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        if (/^(SCRIPT|STYLE|TEXTAREA|INPUT|SELECT|OPTION)$/.test(p.tagName))
          return NodeFilter.FILTER_REJECT;
        if (p.closest && p.closest('[data-no-translate],.lang-en,.lang-hi'))
          return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var nodes = [], n;
    while ((n = walker.nextNode())) nodes.push(n);
    nodes.forEach(function (node) {
      var raw = node.nodeValue, trimmed = raw.trim();
      if (!trimmed || !map[trimmed] || !String(map[trimmed]).trim()) return;
      node.nodeValue = raw.replace(trimmed, map[trimmed]);
    });
    if (root.querySelectorAll) root.querySelectorAll('[placeholder],[title]').forEach(function (el) {
      ['placeholder', 'title'].forEach(function (attr) {
        var v = el.getAttribute && el.getAttribute(attr);
        if (v && map[v.trim()] && String(map[v.trim()]).trim()) el.setAttribute(attr, map[v.trim()]);
      });
    });
  }
  /* Empty .lang-hi span next to a filled .lang-en sibling would show
     nothing in Hindi: fill it from the English sibling (never blank). */
  function fillEmptyHi(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('.lang-hi').forEach(function (hi) {
      if (hi.textContent && hi.textContent.trim()) return;
      var sib = hi.previousElementSibling;
      if (sib && sib.classList && sib.classList.contains('lang-en') &&
          sib.textContent && sib.textContent.trim())
        hi.textContent = sib.textContent;
    });
  }
  var applying = false, lastLang = null, observer = null, pendingRoots = [], debounce = null;
  function applyLang(lang, opts) {
    opts = opts || {};
    lang = (lang === 'hi' || lang === 'en') ? lang : getLang();
    var changed = lang !== lastLang;
    if (changed && opts.persist !== false) {
      try { localStorage.setItem('sbp_lang', lang); } catch (e) {}
    }
    document.documentElement.lang = lang;
    if (document.documentElement.setAttribute)
      document.documentElement.setAttribute('data-lang', lang);
    /* NEVER put .lang-hi on html/body: legacy CSS .lang-hi{display:none}
       hides the whole page. Remove it if old inline code added it. */
    if (document.documentElement.classList) document.documentElement.classList.remove('lang-hi');
    if (document.body && document.body.classList) document.body.classList.remove('lang-hi');
    ensureStyle();
    if (!document.body) { lastLang = lang; return; }
    if (applying) return;
    /* In English, page content is already the English source: only a
       hi->en switch needs the reverse pass. Skipping the full-body walk
       on every dynamic render kills the constant churn/flicker. */
    var needWalk = lang === 'hi' || (changed && lastLang === 'hi');
    if (needWalk) {
      applying = true;
      if (observer) observer.disconnect();
      try { fillEmptyHi(document.body); translateText(document.body, lang); } catch (e) {}
      applying = false;
      watch();
    }
    lastLang = lang;
    /* Dispatch ONLY on a real change. Dispatching on every observer
       pass made theme-lang rewrite its button text, which re-triggered
       the observer -> applyLang -> dispatch loop every ~120ms forever
       (pages never stable, 2027-01-02). */
    if (changed) {
      try { document.dispatchEvent(new CustomEvent('sbp:lang', { detail: { lang: lang } })); } catch (e) {}
    }
  }
  window.sbpApplyLang = applyLang;
  window.sbpSetLang = function (lang) { applyLang(lang === 'hi' ? 'hi' : 'en'); };
  window.sbpGetLang = getLang;
  window.SBP_TRANSLATIONS = { en: {}, hi: DICT };
  window.SBP_LANG_DICT = DICT;
  document.documentElement.lang = getLang();
  if (document.documentElement.classList) document.documentElement.classList.remove('lang-hi');
  ensureStyle();
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', function () { applyLang(); });
  else applyLang();
  /* Observer: translate ONLY newly added nodes, ignore our own toggle
     controls, debounce, and do nothing at all in English mode. */
  function watch() {
    if (!document.body || !window.MutationObserver) return;
    if (!observer) {
      observer = new MutationObserver(function (mutations) {
        if (applying || getLang() !== 'hi') return;
        (mutations || []).forEach(function (m) {
          (m.addedNodes || []).forEach(function (node) {
            if (!node || node.nodeType !== 1) return;
            if (node.closest && node.closest('[data-no-translate]')) return;
            pendingRoots.push(node);
          });
        });
        if (!pendingRoots.length) return;
        clearTimeout(debounce);
        debounce = setTimeout(function () {
          var roots = pendingRoots; pendingRoots = [];
          if (getLang() !== 'hi') return;
          applying = true;
          if (observer) observer.disconnect();
          try {
            roots.forEach(function (r) { fillEmptyHi(r); translateText(r, 'hi'); });
          } catch (e) {}
          applying = false;
          watch();
        }, 200);
      });
    }
    observer.observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', watch);
  else watch();
  /* Cross-tab sync: apply without writing back (no storage loop). */
  if (window.addEventListener) window.addEventListener('storage', function (e) {
    if (e && e.key === 'sbp_lang') applyLang(e.newValue === 'hi' ? 'hi' : 'en', { persist: false });
  });
})();
