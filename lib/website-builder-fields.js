/* lib/website-builder-fields.js
 * ============================================================
 * DESIGN_04 F2 — vertical-aware form field config (ALL MACROS)
 *
 * Macros covered:
 *   • food         — restaurants, cafes, qsr
 *   • beauty       — salon, spa, gym, yoga
 *   • healthcare   — clinic, dentist, vet, lab
 *   • services     — handyman, repair, photographer
 *   • retail       — kirana, garments, jewellery
 *   • education    — coaching, art class, library
 *   • wholesale    — distributor, mandi, importer
 *   • online       — D2C, marketplace, handmade
 *
 * Macros that render the DEFAULT form (no entry):
 *   • hospitality (hotel)  — current form is already hotel-shaped
 *   • property             — real estate; defers to later phase
 *   • subscription         — recurring services; defers to later phase
 *
 * Subtype override (audit 2026-12-29, builder bug 4):
 *   • pharmacy subtypes — macro config alone gave a medical store the
 *     generic healthcare sections (Doctors, "Clinic Features",
 *     "Treatments & Procedures"). FIELDS_BY_SUBTYPE.pharmacy hides those
 *     sections; the pharmacy licence/pharmacist section replaces them.
 *     applyConfigForSubtype() is reversible: switching the subtype away
 *     from pharmacy restores the sections the macro config expects.
 *   • pharmacyIdentityPrefill() maps a pharmacy DB profile onto the main
 *     identity fields (shop name / address / phone / hours / headline),
 *     filling only fields that are still empty.
 * ============================================================
 */
(function (root) {
  'use strict';

  const FIELDS_BY_MACRO = {

    // ─── FOOD ──────────────────────────────────────────────
    food: {
      hideSections: ['sec-rooms'],
      relabelSections: {
        'sec-services': {
          en: '3. Your Menu',
          hi: '3. आपका मेनू',
          sub_en: 'Add your dishes with prices — mark signature items with ⭐',
          sub_hi: 'अपने व्यंजन और मूल्य जोड़ें — विशेष पर ⭐'
        },
        'sec-amenities': {
          en: '5. Restaurant Features',
          hi: '5. रेस्टोरेंट सुविधाएँ',
          sub_en: 'Tick what you offer — AI uses these to describe your restaurant',
          sub_hi: 'जो सुविधाएँ हैं वो चुनें'
        }
      },
      amenityGroups: [
        { label_en: 'Dining Options', label_hi: 'भोजन विकल्प',
          items: ['Dine-in','Takeaway','Home Delivery','Outdoor Seating','Family Section','AC Seating'] },
        { label_en: 'Food Service', label_hi: 'खाद्य सेवा',
          items: ['Pure Veg','Veg & Non-Veg','Jain Food Available','Live Counter','Buffet','À la carte'] },
        { label_en: 'Payment & Tech', label_hi: 'भुगतान',
          items: ['UPI Accepted','Cards Accepted','Free WiFi','Online Ordering','Table Reservation'] },
        { label_en: 'Special', label_hi: 'विशेष',
          items: ['Birthday Celebrations','Group Bookings','Catering Service','Parking Available','Wheelchair Accessible'] }
      ]
    },

    // ─── BEAUTY ────────────────────────────────────────────
    beauty: {
      hideSections: ['sec-rooms'],
      showSections: ['sec-stylists'],
      relabelSections: {
        'sec-services': {
          en: '3. Your Services & Treatments',
          hi: '3. आपकी सेवाएँ',
          sub_en: 'Add services with prices — mark signature treatments with ⭐',
          sub_hi: 'सेवाएँ और मूल्य जोड़ें — विशेष पर ⭐'
        },
        'sec-amenities': {
          en: '5. Salon / Studio Features',
          hi: '5. सैलून सुविधाएँ',
          sub_en: 'Tick what you offer — AI uses these on your website',
          sub_hi: 'जो सुविधाएँ हैं वो चुनें'
        }
      },
      amenityGroups: [
        { label_en: 'Services Available', label_hi: 'सेवाएँ',
          items: ['Hair','Skin','Nails','Makeup','Bridal','Spa & Massage','Threading','Waxing'] },
        { label_en: 'Booking & Visit', label_hi: 'बुकिंग',
          items: ['Appointments','Walk-ins Welcome','Home Service','Late Hours','Sunday Open','Private Booth'] },
        { label_en: 'For Clients', label_hi: 'ग्राहकों के लिए',
          items: ['AC','Free WiFi','Refreshments','Parking','Kids Friendly','Wheelchair Accessible'] },
        { label_en: 'Payment & Trust', label_hi: 'भुगतान',
          items: ['UPI Accepted','Cards Accepted','Certified Staff','Single-use Tools','Skin Patch Test','Brand-name Products'] }
      ]
    },

    // ─── HEALTHCARE ────────────────────────────────────────
    healthcare: {
      hideSections: ['sec-rooms'],
      showSections: ['sec-doctors'],
      relabelSections: {
        'sec-services': {
          en: '3. Treatments & Procedures',
          hi: '3. उपचार और प्रक्रियाएँ',
          sub_en: 'Add procedures with consultation fees — mark common ones with ⭐',
          sub_hi: 'उपचार और शुल्क जोड़ें'
        },
        'sec-amenities': {
          en: '5. Clinic Features',
          hi: '5. क्लिनिक सुविधाएँ',
          sub_en: 'Tick what your clinic offers — patients see this on your website',
          sub_hi: 'जो सुविधाएँ हैं वो चुनें'
        }
      },
      amenityGroups: [
        { label_en: 'Patient Care', label_hi: 'रोगी देखभाल',
          items: ['Appointments','Walk-ins Welcome','Emergency Care','Home Visit','Online Consultation','Female Doctor Available'] },
        { label_en: 'Facilities', label_hi: 'सुविधाएँ',
          items: ['In-house Pharmacy','Diagnostic Lab','X-Ray','Ultrasound','Operation Theatre','Day-Care Procedures'] },
        { label_en: 'For Visitors', label_hi: 'आगंतुकों के लिए',
          items: ['AC Waiting Room','Free WiFi','Drinking Water','Parking','Wheelchair Accessible','Kids Play Area'] },
        { label_en: 'Payment & Insurance', label_hi: 'भुगतान',
          items: ['UPI Accepted','Cards Accepted','Cashless Insurance','EMI Available','Senior Discount','Free First Consultation'] }
      ]
    },

    // ─── SERVICES ──────────────────────────────────────────
    services: {
      hideSections: ['sec-rooms'],
      relabelSections: {
        'sec-services': {
          en: '3. Services & Pricing',
          hi: '3. सेवाएँ और मूल्य',
          sub_en: 'Add what you offer with starting prices — mark popular services with ⭐',
          sub_hi: 'अपनी सेवाएँ और मूल्य जोड़ें'
        },
        'sec-amenities': {
          en: '5. Service Details',
          hi: '5. सेवा विवरण',
          sub_en: 'Tick what describes your service — customers see this on your website',
          sub_hi: 'अपनी सेवा का विवरण चुनें'
        }
      },
      amenityGroups: [
        { label_en: 'Service Area', label_hi: 'सेवा क्षेत्र',
          items: ['Same City Only','Within 25km','Within 50km','State-wide','Pan-India','On-site Visit'] },
        { label_en: 'Availability', label_hi: 'उपलब्धता',
          items: ['Same-day Service','Next-day Service','Sunday Open','24/7 Emergency','Advance Booking','Free Site Visit'] },
        { label_en: 'Pricing Model', label_hi: 'मूल्य',
          items: ['Fixed Price','Hourly Rate','Quote on Site','Free Estimate','Cost+Materials','Annual Contracts'] },
        { label_en: 'Trust & Payment', label_hi: 'विश्वास और भुगतान',
          items: ['UPI Accepted','Cards Accepted','GST Invoice','Certified Workers','Insured Service','Warranty Provided'] }
      ]
    },

    // ─── RETAIL ────────────────────────────────────────────
    retail: {
      hideSections: ['sec-rooms'],
      relabelSections: {
        'sec-services': {
          en: '3. Your Products',
          hi: '3. आपके उत्पाद',
          sub_en: 'Add featured products with prices — mark bestsellers with ⭐',
          sub_hi: 'उत्पाद और मूल्य जोड़ें — बेस्टसेलर पर ⭐'
        },
        'sec-amenities': {
          en: '5. Shop Features',
          hi: '5. दुकान की विशेषताएँ',
          sub_en: 'Tick what your shop offers — AI uses these on your website',
          sub_hi: 'दुकान की सुविधाएँ चुनें'
        }
      },
      amenityGroups: [
        { label_en: 'Shopping Options', label_hi: 'खरीदारी विकल्प',
          items: ['In-store','Home Delivery','WhatsApp Orders','Phone Orders','Online Catalog','Pickup Available'] },
        { label_en: 'In Stock', label_hi: 'उपलब्ध',
          items: ['Branded Products','Local Brands','Imported Items','Fresh Stock Daily','Bulk Quantities','Festival Specials'] },
        { label_en: 'Shop Comfort', label_hi: 'दुकान सुविधा',
          items: ['AC Showroom','Free WiFi','Parking','Trial Room','Kids Friendly','Wheelchair Accessible'] },
        { label_en: 'Payment & Service', label_hi: 'भुगतान और सेवा',
          items: ['UPI Accepted','Cards Accepted','EMI Available','GST Invoice','Returns Accepted','Free Gift Wrapping'] }
      ]
    },

    // ─── EDUCATION ─────────────────────────────────────────
    education: {
      hideSections: ['sec-rooms'],
      relabelSections: {
        'sec-services': {
          en: '3. Courses & Programs',
          hi: '3. पाठ्यक्रम',
          sub_en: 'Add courses with fees — mark flagship programs with ⭐',
          sub_hi: 'पाठ्यक्रम और शुल्क जोड़ें'
        },
        'sec-amenities': {
          en: '5. Institute Features',
          hi: '5. संस्थान विशेषताएँ',
          sub_en: 'Tick what describes your institute — students see this on your website',
          sub_hi: 'संस्थान की विशेषताएँ चुनें'
        }
      },
      amenityGroups: [
        { label_en: 'Mode of Teaching', label_hi: 'शिक्षण विधि',
          items: ['Classroom','Online Classes','Hybrid (Online + Offline)','One-on-One','Group Batches','Home Tuition'] },
        { label_en: 'For Whom', label_hi: 'किसके लिए',
          items: ['Kids (Below 12)','Teens (13-18)','College Students','Working Professionals','Senior Citizens','Beginners Welcome'] },
        { label_en: 'Facilities', label_hi: 'सुविधाएँ',
          items: ['AC Classrooms','Free WiFi','Library Access','Doubt Sessions','Mock Tests','Study Material Provided'] },
        { label_en: 'Trust & Fees', label_hi: 'विश्वास और शुल्क',
          items: ['Free Demo Class','Money-back Guarantee','Certified Faculty','EMI on Fees','Scholarships','Job Placement Help'] }
      ]
    },

    // ─── WHOLESALE ─────────────────────────────────────────
    wholesale: {
      hideSections: ['sec-rooms'],
      relabelSections: {
        'sec-services': {
          en: '3. Your Catalogue',
          hi: '3. कैटलॉग',
          sub_en: 'Add product categories with starting prices — mark top categories with ⭐',
          sub_hi: 'उत्पाद श्रेणियाँ जोड़ें'
        },
        'sec-amenities': {
          en: '5. Business Details',
          hi: '5. व्यवसाय विवरण',
          sub_en: 'Tick what describes your wholesale business — retailers see this on your website',
          sub_hi: 'व्यवसाय का विवरण चुनें'
        }
      },
      amenityGroups: [
        { label_en: 'Order & Supply', label_hi: 'ऑर्डर और आपूर्ति',
          items: ['Minimum Order Required','Bulk Orders Only','Same-day Dispatch','Next-day Dispatch','Door Delivery','Logistics Tied-up'] },
        { label_en: 'Coverage', label_hi: 'क्षेत्र',
          items: ['City-wide','District-wide','State-wide','Pan-India','Export Available','Local Pickup Only'] },
        { label_en: 'Business Type', label_hi: 'व्यवसाय प्रकार',
          items: ['Manufacturer','Distributor','Importer','Stockist','C&F Agent','Direct from Mandi'] },
        { label_en: 'Payment & Compliance', label_hi: 'भुगतान',
          items: ['Credit Days Available','UPI Accepted','RTGS / NEFT','GST Invoice','TDS Friendly','Authorized Dealer'] }
      ]
    },

    // ─── ONLINE / D2C ──────────────────────────────────────
    online: {
      hideSections: ['sec-rooms'],
      relabelSections: {
        'sec-services': {
          en: '3. Your Shop',
          hi: '3. आपकी दुकान',
          sub_en: 'Add featured products with prices — mark bestsellers with ⭐',
          sub_hi: 'उत्पाद जोड़ें — बेस्टसेलर पर ⭐'
        },
        'sec-amenities': {
          en: '5. Brand Features',
          hi: '5. ब्रांड विशेषताएँ',
          sub_en: 'Tick what describes your brand — customers see this on your website',
          sub_hi: 'ब्रांड की विशेषताएँ चुनें'
        }
      },
      amenityGroups: [
        { label_en: 'Where to Buy', label_hi: 'खरीदारी',
          items: ['Own Website','Instagram','Amazon','Flipkart','Meesho','Direct WhatsApp'] },
        { label_en: 'Product Story', label_hi: 'उत्पाद कहानी',
          items: ['Handmade','Hand-painted','Made in India','Limited Edition','Custom Orders','Personalized Items'] },
        { label_en: 'Shipping', label_hi: 'शिपिंग',
          items: ['Pan-India Shipping','International Shipping','Free Shipping ₹999+','Same-day in City','COD Available','Express Delivery'] },
        { label_en: 'Trust', label_hi: 'विश्वास',
          items: ['Returns Accepted','Replacements','Quality Tested','Brand Authenticity','Eco-friendly Packaging','Gift Wrapping'] }
      ]
    }

    // hospitality, property, subscription — no entry, render default.
  };

  // ─── PHARMACY SUBTYPE OVERRIDE ───────────────────────────
  // Every code that means "pharmacy" in some system: DB category codes
  // (pharmacy, hospital_pharmacy, wholesale_pharmacy, jan_aushadhi —
  // migration 109), builder taxonomy slugs, wizard fallback codes and
  // the pharmacy module's canonical subtypes. A medical store must never
  // see the generic healthcare sections the macro config relabels:
  // Doctors (sec-doctors), "Clinic Features" (sec-amenities) and
  // "Treatments & Procedures" (sec-services). Rooms/stylists are hidden
  // too (a pharmacy is none of those); sec-pharmacy replaces them all.
  const PHARMACY_SUBTYPES = [
    'pharmacy', 'pharmacy_retail', 'medical_store',
    'hospital_pharmacy', 'pharmacy_hospital',
    'pharmacy_wholesale', 'wholesale_pharmacy',
    'pharmacy_retail_wholesale', 'retail_wholesale_pharmacy',
    'jan_aushadhi', 'pharmacy_jan_aushadhi',
    'pharmacy_chain', 'ayurvedic_medical_store',
    'homeopathic_medical_store', 'veterinary_pharmacy', 'online_pharmacy'
  ];

  const FIELDS_BY_SUBTYPE = {
    pharmacy: {
      hideSections: ['sec-doctors', 'sec-amenities', 'sec-services',
                     'sec-rooms', 'sec-stylists'],
      showSections: ['sec-pharmacy']
    }
  };

  // Default (pre-relabel) section headings, matching website-builder.html
  // markup. Restored when a macro with no config is applied after one
  // that relabelled, so e.g. healthcare -> hospitality does not keep
  // "Clinic Features" / "Treatments & Procedures" headings.
  const DEFAULT_RELABELS = {
    'sec-services': {
      en: '3. Your Services / Offerings',
      hi: '3. आपकी सेवाएँ',
      sub_en: 'Add what you offer with prices',
      sub_hi: 'मूल्य के साथ अपनी सेवाएँ जोड़ें'
    },
    'sec-amenities': {
      en: '5. Amenities',
      hi: '5. सुविधाएँ',
      sub_en: 'Tick what you offer — AI uses these for the amenities section',
      sub_hi: 'जो सुविधाएँ हैं वो चुनें'
    }
  };

  // ──────────────────────────────────────────────────────────
  // Public API (unchanged from F1)
  // ──────────────────────────────────────────────────────────

  function getConfigForMacro(macro) {
    if (!macro || typeof macro !== 'string') return null;
    return FIELDS_BY_MACRO[macro] || null;
  }

  function macroFor(shopType) {
    if (!shopType) return 'other';
    // Pharmacy first: sidebar map misses jan_aushadhi / wholesale_pharmacy
    // (no 'pharmacy' prefix) and would default them to retail.
    if (isPharmacySubtype(String(shopType))) return 'healthcare';
    if (root.SBPSidebar && typeof root.SBPSidebar.macroFor === 'function') {
      return root.SBPSidebar.macroFor(shopType) || 'other';
    }
    const FOOD_TYPES = ['restaurant','cafe','qsr','ice_cream','cloud_kitchen',
                        'tiffin','catering','bar_lounge','food_other','food'];
    if (FOOD_TYPES.indexOf(String(shopType).toLowerCase()) >= 0) return 'food';
    return 'other';
  }

  function setSectionDisplay(id, display, marker) {
    const el = document.getElementById(id);
    if (!el) return false;
    el.style.display = display;
    if (marker) el.setAttribute(marker, '1');
    return true;
  }

  // Back to the markup defaults: services/amenities/rooms visible,
  // doctors/stylists/pharmacy hidden, default headings. Run before every
  // macro/subtype apply so switching verticals is reversible instead of
  // stacking the previous vertical's hidden sections and labels.
  function resetVerticalSections() {
    ['sec-services', 'sec-amenities', 'sec-rooms'].forEach(function (id) {
      setSectionDisplay(id, '');
    });
    ['sec-doctors', 'sec-stylists', 'sec-pharmacy'].forEach(function (id) {
      setSectionDisplay(id, 'none');
    });
    applyRelabels(DEFAULT_RELABELS);
  }

  function applyRelabels(relabelSections) {
    if (!relabelSections) return;
    Object.keys(relabelSections).forEach(function (id) {
      const el = document.getElementById(id);
      if (!el) return;
      const r = relabelSections[id];
      const h2en  = el.querySelector('.sec-hd h2 .lang-en');
      const h2hi  = el.querySelector('.sec-hd h2 .lang-hi');
      const suben = el.querySelector('.sec-hd .sub .lang-en');
      const subhi = el.querySelector('.sec-hd .sub .lang-hi');
      if (h2en  && r.en)     h2en.textContent  = r.en;
      if (h2hi  && r.hi)     h2hi.textContent  = r.hi;
      if (suben && r.sub_en) suben.textContent = r.sub_en;
      if (subhi && r.sub_hi) subhi.textContent = r.sub_hi;
    });
  }

  function applyConfigToForm(macro) {
    const cfg = getConfigForMacro(macro);
    resetVerticalSections();
    if (!cfg) return { applied: false, macro: macro || 'unknown' };

    if (Array.isArray(cfg.hideSections)) {
      cfg.hideSections.forEach(function (id) {
        const el = document.getElementById(id);
        if (el) {
          el.style.display = 'none';
          el.setAttribute('data-sbp-hidden-by-vertical', macro);
        }
      });
    }

    // F4: showSections — unhide sections that were hidden by default
    // in the markup (e.g. sec-stylists, sec-doctors). Idempotent.
    if (Array.isArray(cfg.showSections)) {
      cfg.showSections.forEach(function (id) {
        const el = document.getElementById(id);
        if (el) {
          el.style.display = '';
          el.setAttribute('data-sbp-shown-by-vertical', macro);
        }
      });
    }

    applyRelabels(cfg.relabelSections);

    if (Array.isArray(cfg.amenityGroups)) {
      const grid = document.getElementById('amenity-grid');
      if (grid) {
        const previouslyChecked = new Set();
        grid.querySelectorAll('input[type="checkbox"]:checked').forEach(function (cb) {
          previouslyChecked.add(cb.value);
        });

        let html = '';
        cfg.amenityGroups.forEach(function (g) {
          html += '<div class="amenity-group-lbl">' +
                  '<span class="lang-en">' + escapeHtml(g.label_en) + '</span>' +
                  '<span class="lang-hi">' + escapeHtml(g.label_hi || g.label_en) + '</span>' +
                  '</div>';
          (g.items || []).forEach(function (item) {
            const checked = previouslyChecked.has(item) ? ' checked' : '';
            html += '<label class="amenity-chip">' +
                    '<input type="checkbox" value="' + escapeHtml(item) + '"' + checked + '> ' +
                    escapeHtml(item) +
                    '</label>';
          });
        });
        grid.innerHTML = html;
      }
    }

    return { applied: true, macro: macro };
  }

  function isPharmacySubtype(subtype) {
    if (!subtype || typeof subtype !== 'string') return false;
    return PHARMACY_SUBTYPES.indexOf(subtype.trim().toLowerCase()) >= 0;
  }

  function getConfigForSubtype(subtype) {
    return isPharmacySubtype(subtype) ? FIELDS_BY_SUBTYPE.pharmacy : null;
  }

  // Apply (or undo) the pharmacy subtype override. Call AFTER
  // applyConfigToForm(macro): the macro config relabels/shows the generic
  // sections, this hides them again for a pharmacy. For a non-pharmacy
  // subtype it restores exactly what the macro expects (doctors only for
  // healthcare, stylists only for beauty/salon, rooms only when the macro
  // has no config of its own, e.g. hospitality), so switching subtype in
  // the builder never leaves a section stuck hidden or wrongly shown.
  function applyConfigForSubtype(subtype, macro) {
    const cfg = getConfigForSubtype(subtype);
    if (cfg) {
      cfg.hideSections.forEach(function (id) {
        setSectionDisplay(id, 'none', 'data-sbp-hidden-by-pharmacy');
      });
      cfg.showSections.forEach(function (id) {
        setSectionDisplay(id, '', 'data-sbp-shown-by-pharmacy');
      });
      return { applied: true, pharmacy: true, subtype: subtype,
               hidden: cfg.hideSections.slice() };
    }
    setSectionDisplay('sec-services', '');
    setSectionDisplay('sec-amenities', '');
    setSectionDisplay('sec-doctors', macro === 'healthcare' ? '' : 'none');
    setSectionDisplay('sec-stylists',
      (macro === 'beauty' || macro === 'salon') ? '' : 'none');
    setSectionDisplay('sec-rooms', getConfigForMacro(macro) ? 'none' : '');
    setSectionDisplay('sec-pharmacy', 'none');
    return { applied: false, pharmacy: false, subtype: subtype || '' };
  }

  function prefillText(v) {
    return v == null ? '' : String(v).trim();
  }

  // Editable starter headline per pharmacy subtype, used only when the
  // profile carries no headline/tagline of its own and the builder field
  // is empty. Plain description of the store type — no licence, stock,
  // price or approval claim the profile has not proven.
  function pharmacyHeadlineFor(subtype) {
    const s = prefillText(subtype).toLowerCase();
    if (s.indexOf('jan_aushadhi') >= 0) return 'Generic medicines from your Jan Aushadhi store';
    if (s.indexOf('hospital') >= 0) return 'Your hospital pharmacy';
    if (s === 'pharmacy_wholesale' || s === 'wholesale_pharmacy') {
      return 'Wholesale medicines for medical stores';
    }
    if (s.indexOf('retail_wholesale') >= 0) return 'Retail and wholesale medical store';
    return 'Your neighbourhood medical store';
  }

  // Map a pharmacy profile (loadProfileForBuilder / content_json shape:
  // storeName, premisesAddress, phone, whatsapp, openingHours, subtype)
  // onto the builder's MAIN identity fields. Returns { fieldId: value }
  // for fields that are currently empty only — a value the owner (or a
  // saved draft) already put there is never overwritten. Pure: the
  // caller reads current values and writes the result back.
  function pharmacyIdentityPrefill(profile, currentValues) {
    const p = profile || {};
    const cur = currentValues || {};
    const hours = (p.openingHours && typeof p.openingHours === 'object')
      ? p.openingHours.text : p.openingHours;
    const candidates = {
      'shop-name':  prefillText(p.storeName || p.display_name || p.legal_name || p.name),
      'c-address':  prefillText(p.premisesAddress || p.address_line || p.address),
      'c-phone':    prefillText(p.phone),
      'c-whatsapp': prefillText(p.whatsapp),
      'c-email':    prefillText(p.email),
      'c-hours':    prefillText(hours),
      'headline':   prefillText(p.headline || p.tagline) ||
                    (prefillText(p.storeName || p.name)
                      ? pharmacyHeadlineFor(p.subtype) : '')
    };
    const out = {};
    Object.keys(candidates).forEach(function (id) {
      if (candidates[id] && !prefillText(cur[id])) out[id] = candidates[id];
    });
    return out;
  }

  function escapeHtml(s) {
    if (s == null) return '';
    return String(s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  root.SBPBuilderFields = {
    FIELDS_BY_MACRO:   FIELDS_BY_MACRO,
    FIELDS_BY_SUBTYPE: FIELDS_BY_SUBTYPE,
    PHARMACY_SUBTYPES: PHARMACY_SUBTYPES,
    getConfigForMacro: getConfigForMacro,
    macroFor:          macroFor,
    applyConfigToForm: applyConfigToForm,
    isPharmacySubtype: isPharmacySubtype,
    getConfigForSubtype: getConfigForSubtype,
    applyConfigForSubtype: applyConfigForSubtype,
    pharmacyIdentityPrefill: pharmacyIdentityPrefill
  };

})(typeof window !== 'undefined' ? window : this);
