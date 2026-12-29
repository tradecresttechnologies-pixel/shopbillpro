/* lib/sector-taxonomy.js
 * ShopBillPro Website Builder — sector taxonomy (Part 1).
 *
 * Nine builder sectors, each with specific business subtypes. Subtype
 * slugs reuse lib/sidebar-engine.js shop_type values wherever one exists
 * (kirana, cafe, dentist, coaching, distributor, ...) so a shop's existing
 * shop_type maps straight onto a subtype. Wholesale subtypes that had no
 * sidebar slug (wholesale_kirana, exporter, ...) are new.
 *
 * Each sector carries `macro`: the legacy business-type value the builder
 * has always saved (retail / food / salon / hospitality / healthcare /
 * services / education / online_brand, plus the newly added wholesale),
 * so existing save / publish / AI flows keep receiving a value they know.
 *
 * UMD: browser -> window.SBPSectorTaxonomy, Node -> module.exports.
 * No dependencies, no side effects.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.SBPSectorTaxonomy = api;
  }
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  /* Compact subtype rows: [slug, label, schema.org type].
   * heroCta / sections / accent default from the sector and are expanded
   * onto every subtype object below, so consumers always read them from
   * the subtype itself. A row may carry a 4th element: per-subtype
   * overrides { heroCta, sections, accent }. */
  var SECTOR_DEFS = [
    {
      key: 'food', label: 'Restaurant & Food', macro: 'food', accent: '#E8590C',
      heroCta: 'Order on WhatsApp',
      sections: ['hero', 'menu', 'offers', 'gallery', 'reviews', 'location', 'contact'],
      subtypes: [
        ['restaurant', 'Restaurant', 'Restaurant'],
        ['cafe', 'Cafe', 'CafeOrCoffeeShop', { heroCta: 'View Menu' }],
        ['qsr', 'Fast Food / QSR', 'FastFoodRestaurant'],
        ['ice_cream', 'Ice Cream Parlour', 'IceCreamShop'],
        ['cloud_kitchen', 'Cloud Kitchen', 'FoodEstablishment', { sections: ['hero', 'menu', 'offers', 'reviews', 'contact'] }],
        ['tiffin', 'Tiffin Service', 'FoodEstablishment', { heroCta: 'Book a Trial Meal' }],
        ['catering', 'Catering Service', 'FoodEstablishment', { heroCta: 'Get a Quote', sections: ['hero', 'services', 'packages', 'gallery', 'reviews', 'contact'] }],
        ['bar_lounge', 'Bar & Lounge', 'BarOrPub'],
        ['bakery_cafe', 'Bakery & Cafe', 'Bakery'],
        ['food_other', 'Other Food Business', 'FoodEstablishment']
      ]
    },
    {
      key: 'retail', label: 'Retail Shop', macro: 'retail', accent: '#1971C2',
      heroCta: 'Shop on WhatsApp',
      sections: ['hero', 'products', 'offers', 'gallery', 'reviews', 'location', 'contact'],
      subtypes: [
        ['kirana', 'Kirana / Grocery Store', 'GroceryStore'],
        ['dairy', 'Dairy & Milk Products', 'GroceryStore'],
        ['fruit_veg', 'Fruits & Vegetables', 'GroceryStore'],
        ['bakery_retail', 'Bakery Shop', 'Bakery'],
        ['mobile_elec', 'Mobile & Electronics', 'ElectronicsStore'],
        ['garments', 'Garments & Fashion', 'ClothingStore'],
        ['jewellery', 'Jewellery Shop', 'JewelryStore'],
        ['furniture', 'Furniture Shop', 'FurnitureStore'],
        ['hardware', 'Hardware & Sanitary', 'HardwareStore'],
        ['stationery', 'Stationery & Books', 'BookStore'],
        ['footwear', 'Footwear Shop', 'ShoeStore'],
        ['gift_shop', 'Gift Shop', 'Store'],
        ['pet_shop', 'Pet Shop', 'PetStore'],
        ['plant_nursery', 'Plant Nursery', 'Store'],
        ['auto_parts', 'Auto Parts Shop', 'AutoPartsStore'],
        ['tea_pan', 'Tea & Pan Stall', 'ConvenienceStore'],
        ['general_retail', 'General Store', 'Store']
      ]
    },
    {
      key: 'salon', label: 'Salon & Wellness', macro: 'salon', accent: '#C2255C',
      heroCta: 'Book an Appointment',
      sections: ['hero', 'services', 'offers', 'gallery', 'reviews', 'location', 'contact'],
      subtypes: [
        ['salon', 'Salon', 'BeautySalon'],
        ['unisex_salon', 'Unisex Salon', 'BeautySalon'],
        ['spa', 'Spa & Massage', 'DaySpa'],
        ['nail_beauty', 'Nail & Beauty Studio', 'NailSalon'],
        ['wellness', 'Wellness Centre', 'HealthAndBeautyBusiness'],
        ['gym', 'Gym & Fitness Studio', 'ExerciseGym', { heroCta: 'Book a Free Trial' }],
        ['yoga', 'Yoga Studio', 'ExerciseGym', { heroCta: 'Book a Free Trial' }],
        ['sports_club', 'Sports Club / Academy', 'SportsActivityLocation'],
        ['tattoo', 'Tattoo Studio', 'TattooParlor']
      ]
    },
    {
      key: 'healthcare', label: 'Healthcare', macro: 'healthcare', accent: '#0CA678',
      heroCta: 'Book an Appointment',
      sections: ['hero', 'services', 'doctors', 'offers', 'reviews', 'location', 'contact'],
      subtypes: [
        ['clinic', 'Clinic', 'MedicalClinic'],
        ['pharmacy', 'Medical Store / Pharmacy', 'Pharmacy', { heroCta: 'Check Medicine Stock', sections: ['hero', 'licence', 'services', 'pharmacist', 'stock', 'location', 'faq', 'contact'] }],
        ['hospital_pharmacy', 'Hospital Pharmacy', 'Pharmacy', { heroCta: 'Check Medicine Stock', sections: ['hero', 'licence', 'services', 'pharmacist', 'stock', 'location', 'faq', 'contact'] }],
        ['pharmacy_wholesale', 'Pharmacy Wholesale', 'Pharmacy', { heroCta: 'Check Medicine Stock', sections: ['hero', 'licence', 'services', 'pharmacist', 'stock', 'location', 'faq', 'contact'] }],
        ['pharmacy_retail_wholesale', 'Pharmacy Retail and Wholesale', 'Pharmacy', { heroCta: 'Check Medicine Stock', sections: ['hero', 'licence', 'services', 'pharmacist', 'stock', 'location', 'faq', 'contact'] }],
        ['jan_aushadhi', 'Jan Aushadhi Store', 'Pharmacy', { heroCta: 'Check Medicine Stock', sections: ['hero', 'licence', 'services', 'pharmacist', 'stock', 'location', 'faq', 'contact'] }],
        ['dentist', 'Dental Clinic', 'Dentist'],
        ['optician', 'Optical Store', 'Optician'],
        ['vet', 'Veterinary Clinic', 'VeterinaryCare'],
        ['lab', 'Diagnostic Lab', 'MedicalClinic', { heroCta: 'Book a Test' }],
        ['physio', 'Physiotherapy Centre', 'MedicalBusiness'],
        ['counselling', 'Counselling Centre', 'MedicalBusiness'],
        ['hospital', 'Hospital / Nursing Home', 'Hospital']
      ]
    },
    {
      key: 'education', label: 'Education', macro: 'education', accent: '#7048E8',
      heroCta: 'Enquire Now',
      sections: ['hero', 'courses', 'offers', 'gallery', 'reviews', 'location', 'contact'],
      subtypes: [
        ['coaching', 'Coaching Institute', 'EducationalOrganization'],
        ['school', 'School', 'School', { heroCta: 'Apply for Admission' }],
        ['college', 'College', 'CollegeOrUniversity', { heroCta: 'Apply for Admission' }],
        ['art_class', 'Art & Music Classes', 'EducationalOrganization'],
        ['online_course', 'Online Courses', 'EducationalOrganization', { sections: ['hero', 'courses', 'offers', 'reviews', 'contact'] }],
        ['library', 'Library / Study Room', 'Library'],
        ['driving_school', 'Driving School', 'EducationalOrganization'],
        ['skill_training', 'Skill Training Institute', 'EducationalOrganization'],
        ['personal_coach', 'Personal Coach / Tutor', 'EducationalOrganization']
      ]
    },
    {
      key: 'services', label: 'Services', macro: 'services', accent: '#E67700',
      heroCta: 'Get a Quote',
      sections: ['hero', 'services', 'offers', 'gallery', 'reviews', 'location', 'contact'],
      subtypes: [
        ['handyman', 'Handyman Services', 'HomeAndConstructionBusiness'],
        ['home_services', 'Home Services', 'HomeAndConstructionBusiness'],
        ['device_repair', 'Mobile & Device Repair', 'ProfessionalService'],
        ['photographer', 'Photographer / Studio', 'ProfessionalService', { heroCta: 'Check Availability' }],
        ['event_mgr', 'Event Management', 'ProfessionalService'],
        ['car_wash', 'Car Wash & Detailing', 'AutoWash'],
        ['interior', 'Interior Designer', 'HomeAndConstructionBusiness'],
        ['agency_help', 'Agency / Manpower Services', 'ProfessionalService'],
        ['movers', 'Packers & Movers', 'MovingCompany'],
        ['tailor', 'Tailor / Boutique', 'ClothingStore'],
        ['pet_groomer', 'Pet Grooming', 'ProfessionalService'],
        ['wedding_planner', 'Wedding Planner', 'ProfessionalService'],
        ['dj_musician', 'DJ & Music Services', 'ProfessionalService'],
        ['print_shop', 'Printing & Xerox Shop', 'Store'],
        ['travel_agent', 'Travel Agency', 'TravelAgency'],
        ['cab_transport', 'Cab & Transport Service', 'TaxiService', { heroCta: 'Book a Cab' }],
        ['real_estate', 'Real Estate Agency', 'RealEstateAgent', { sections: ['hero', 'listings', 'offers', 'reviews', 'location', 'contact'] }],
        ['coworking', 'Coworking Space', 'LocalBusiness', { heroCta: 'Book a Tour' }],
        ['laundry_sub', 'Laundry Service', 'DryCleaningOrLaundry']
      ]
    },
    {
      key: 'wholesale', label: 'Wholesale & Distribution', macro: 'wholesale', accent: '#364FC7',
      heroCta: 'Request Price List',
      sections: ['hero', 'categories', 'offers', 'reviews', 'location', 'contact'],
      subtypes: [
        ['wholesale_kirana', 'Wholesale Kirana / FMCG', 'WholesaleStore'],
        ['wholesale_garments', 'Wholesale Garments', 'WholesaleStore'],
        ['wholesale_electronics', 'Wholesale Electronics', 'WholesaleStore'],
        ['wholesale_hardware', 'Wholesale Hardware', 'WholesaleStore'],
        ['distributor', 'Distributor', 'WholesaleStore'],
        ['stockist', 'Stockist', 'WholesaleStore'],
        ['mandi', 'Mandi / Commission Agent', 'WholesaleStore'],
        ['manufacturer', 'Manufacturer', 'Organization', { heroCta: 'Request a Quote' }],
        ['importer', 'Importer', 'Organization'],
        ['exporter', 'Exporter', 'Organization', { heroCta: 'Request a Quote' }]
      ]
    },
    {
      key: 'hospitality', label: 'Hotel & Hospitality', macro: 'hospitality', accent: '#A61E4D',
      heroCta: 'Book a Room',
      sections: ['hero', 'rooms', 'amenities', 'offers', 'gallery', 'reviews', 'location', 'contact'],
      subtypes: [
        ['hotel', 'Hotel', 'Hotel'],
        ['boutique_hotel', 'Boutique Hotel', 'Hotel'],
        ['homestay', 'Homestay', 'BedAndBreakfast'],
        ['guesthouse', 'Guest House', 'LodgingBusiness'],
        ['resort', 'Resort', 'Resort'],
        ['service_apartment', 'Service Apartment', 'LodgingBusiness'],
        ['hostel', 'Hostel', 'Hostel'],
        ['pg_hostel', 'PG / Paying Guest', 'LodgingBusiness', { heroCta: 'Check Availability' }],
        ['banquet', 'Banquet & Marriage Hall', 'EventVenue', { heroCta: 'Check Availability', sections: ['hero', 'packages', 'amenities', 'gallery', 'reviews', 'location', 'contact'] }],
        ['dharamshala', 'Dharamshala', 'LodgingBusiness'],
        ['day_room', 'Day-Use Rooms', 'Hotel'],
        ['camping', 'Camping & Adventure Stay', 'Campground']
      ]
    },
    {
      key: 'online_brand', label: 'Online Brand', macro: 'online_brand', accent: '#1098AD',
      heroCta: 'Shop Now',
      sections: ['hero', 'products', 'offers', 'reviews', 'contact'],
      subtypes: [
        ['d2c_brand', 'D2C Brand', 'OnlineStore'],
        ['online_reseller', 'Online Reseller', 'OnlineStore'],
        ['handmade', 'Handmade Products', 'OnlineStore'],
        ['digital_seller', 'Digital Products Seller', 'OnlineStore'],
        ['marketplace', 'Marketplace Seller', 'OnlineStore'],
        ['content_sub', 'Content / Subscription Brand', 'Organization', { heroCta: 'Subscribe Now' }]
      ]
    }
  ];

  /* Expand compact rows into full subtype objects. */
  var SECTORS = SECTOR_DEFS.map(function (def) {
    return {
      key: def.key,
      label: def.label,
      macro: def.macro,
      accent: def.accent,
      heroCta: def.heroCta,
      sections: def.sections.slice(),
      subtypes: def.subtypes.map(function (row) {
        var over = row[3] || {};
        return {
          slug: row[0],
          label: row[1],
          schemaType: row[2],
          sector: def.key,
          macro: def.macro,
          heroCta: over.heroCta || def.heroCta,
          sections: (over.sections || def.sections).slice(),
          accent: over.accent || def.accent
        };
      })
    };
  });

  var SECTOR_BY_KEY = {};
  var SUBTYPE_BY_SLUG = {};
  SECTORS.forEach(function (sector) {
    SECTOR_BY_KEY[sector.key] = sector;
    sector.subtypes.forEach(function (sub) { SUBTYPE_BY_SLUG[sub.slug] = sub; });
  });

  /* Legacy business-type macro -> sector key. Sidebar macros that differ
   * from the builder's macro names (beauty, online) are accepted too. */
  var SECTOR_BY_MACRO = {};
  SECTORS.forEach(function (sector) { SECTOR_BY_MACRO[sector.macro] = sector.key; });
  SECTOR_BY_MACRO.beauty = 'salon';
  SECTOR_BY_MACRO.online = 'online_brand';

  function subtypesFor(sectorKey) {
    var sector = SECTOR_BY_KEY[sectorKey];
    return sector ? sector.subtypes.slice() : [];
  }

  function sectorForSubtype(slug) {
    var sub = slug ? SUBTYPE_BY_SLUG[String(slug).trim()] : null;
    return sub ? sub.sector : null;
  }

  function subtypeFor(slug) {
    return (slug && SUBTYPE_BY_SLUG[String(slug).trim()]) || null;
  }

  function sectorForMacro(macro) {
    return (macro && SECTOR_BY_MACRO[String(macro).trim()]) || null;
  }

  /* ── slugify(name, city) ───────────────────────────────────────────
   * "Sharma Kirana & Sons", "Gorakhpur" -> "sharma-kirana-and-sons-gorakhpur"
   * City is appended only when the name does not already end with it. */
  function slugPart(text) {
    return String(text == null ? '' : text)
      .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function slugify(name, city) {
    var base = slugPart(name);
    var cityPart = slugPart(city);
    var slug = base;
    if (cityPart && base && base !== cityPart &&
        base.slice(-(cityPart.length + 1)) !== '-' + cityPart) {
      slug = base + '-' + cityPart;
    } else if (!base) {
      slug = cityPart;
    }
    if (slug.length > 60) slug = slug.slice(0, 60).replace(/-+$/, '');
    return slug;
  }

  /* ── Validation ────────────────────────────────────────────────────
   * Only filled fields are checked: an empty optional field never blocks
   * saving. Returns an errors object keyed by field name ({} = valid). */
  function isFilled(v) {
    return v != null && String(v).trim() !== '';
  }

  function isValidIndianPhone(v) {
    var digits = String(v).replace(/[\s\-()]/g, '');
    if (digits.charAt(0) === '+') digits = digits.slice(1);
    if (digits.length === 12 && digits.slice(0, 2) === '91') digits = digits.slice(2);
    else if (digits.length === 11 && digits.charAt(0) === '0') digits = digits.slice(1);
    return /^[6-9]\d{9}$/.test(digits);
  }

  function isValidUrl(v) {
    var s = String(v).trim();
    if (!s || /\s/.test(s)) return false;
    var candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : 'https://' + s;
    var url;
    try { url = new URL(candidate); } catch (e) { return false; }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    /* Host must look like a real domain (contains a dot, valid labels). */
    return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(url.hostname);
  }

  var URL_FIELDS = [
    ['google_business_url', 'Google Business Profile link'],
    ['instagram_url', 'Instagram link'],
    ['facebook_url', 'Facebook link'],
    ['youtube_url', 'YouTube link']
  ];

  function validateBuilderForm(data) {
    var d = data || {};
    var errors = {};

    if (isFilled(d.phone) && !isValidIndianPhone(d.phone)) {
      errors.phone = 'Enter a valid 10-digit Indian mobile number.';
    }
    if (isFilled(d.whatsapp) && !isValidIndianPhone(d.whatsapp)) {
      errors.whatsapp = 'Enter a valid 10-digit Indian WhatsApp number.';
    }
    if (isFilled(d.pincode) && !/^[1-9]\d{5}$/.test(String(d.pincode).trim())) {
      errors.pincode = 'Enter a valid 6-digit pincode.';
    }
    if (isFilled(d.email) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(d.email).trim())) {
      errors.email = 'Enter a valid email address.';
    }

    URL_FIELDS.forEach(function (pair) {
      if (isFilled(d[pair[0]]) && !isValidUrl(d[pair[0]])) {
        errors[pair[0]] = 'Enter a valid ' + pair[1] + ' (starting with https://).';
      }
    });

    var lat = isFilled(d.geo_lat) ? d.geo_lat : d.latitude;
    var lng = isFilled(d.geo_lng) ? d.geo_lng : d.longitude;
    if (isFilled(lat)) {
      var latNum = Number(lat);
      if (!isFinite(latNum) || latNum < -90 || latNum > 90) {
        errors.geo_lat = 'Latitude must be a number between -90 and 90.';
      } else if (!isFilled(lng)) {
        errors.geo_lng = 'Enter longitude as well, or clear latitude.';
      }
    }
    if (isFilled(lng)) {
      var lngNum = Number(lng);
      if (!isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
        errors.geo_lng = 'Longitude must be a number between -180 and 180.';
      } else if (!isFilled(lat) && !errors.geo_lat) {
        errors.geo_lat = 'Enter latitude as well, or clear longitude.';
      }
    }

    var sector = isFilled(d.sector) ? String(d.sector).trim() : '';
    var subtype = isFilled(d.business_subtype) ? String(d.business_subtype).trim()
      : (isFilled(d.subtype) ? String(d.subtype).trim() : '');
    if (sector && !SECTOR_BY_KEY[sector]) {
      errors.sector = 'Select a valid business sector.';
    }
    if (subtype) {
      var owner = sectorForSubtype(subtype);
      if (!owner) {
        errors.business_subtype = 'Select a valid business type.';
      } else if (sector && SECTOR_BY_KEY[sector] && owner !== sector) {
        errors.business_subtype = 'Selected business type does not belong to the selected sector.';
      }
    }

    return errors;
  }

  /* ── Opening hours parser ──────────────────────────────────────────
   * Common free-text formats -> schema.org openingHoursSpecification:
   *   "Mon-Sat 9 AM-9 PM"            "Mon–Sat 9 AM–9 PM · Sun closed"
   *   "Monday to Friday 9:30 AM - 6:30 PM"
   *   "Daily 10 AM - 10 PM"          "9 AM - 9 PM"  (all days)
   *   "Open 24 hours" / "24/7"       "Mon-Fri 09:00-21:00"
   *   "Mon-Sat 9 AM-1 PM & 4 PM-9 PM" (split shift)
   *   "Mon-Fri 9 AM-6 PM, Sat 10 AM-2 PM"
   * Returns null when nothing parseable is found. */
  var DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  var DAY_INDEX = {
    mon: 0, monday: 0, tue: 1, tues: 1, tuesday: 1, wed: 2, wednesday: 2,
    thu: 3, thur: 3, thurs: 3, thursday: 3, fri: 4, friday: 4,
    sat: 5, saturday: 5, sun: 6, sunday: 6
  };
  var DAY_RE = '(?:mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)';

  function parseTime(hourStr, minStr, meridiem) {
    var hour = parseInt(hourStr, 10);
    var min = minStr ? parseInt(minStr, 10) : 0;
    if (isNaN(hour) || isNaN(min) || min > 59) return null;
    if (meridiem) {
      if (hour < 1 || hour > 12) return null;
      var pm = /p/i.test(meridiem);
      if (pm && hour !== 12) hour += 12;
      if (!pm && hour === 12) hour = 0;
    } else if (hour > 24 || (hour === 24 && min !== 0)) {
      return null;
    }
    return { hour: hour, min: min, hasMeridiem: !!meridiem };
  }

  function fmtTime(t) {
    var h = t.hour % 24;
    return (h < 10 ? '0' : '') + h + ':' + (t.min < 10 ? '0' : '') + t.min;
  }

  function daysInRange(fromIdx, toIdx) {
    var days = [];
    var i = fromIdx;
    for (var n = 0; n < 7; n++) {
      days.push(DAY_NAMES[i]);
      if (i === toIdx) break;
      i = (i + 1) % 7;
    }
    return days;
  }

  function parseSegmentDays(segment) {
    var range = segment.match(new RegExp('\\b(' + DAY_RE + ')\\s*(?:-|–|—|to)\\s*(' + DAY_RE + ')\\b', 'i'));
    if (range) {
      return daysInRange(DAY_INDEX[range[1].toLowerCase()], DAY_INDEX[range[2].toLowerCase()]);
    }
    if (/\b(daily|all days|every day|7 days)\b/i.test(segment)) return DAY_NAMES.slice();
    var singles = segment.match(new RegExp('\\b' + DAY_RE + '\\b', 'gi'));
    if (singles && singles.length) {
      var seen = {};
      var days = [];
      singles.forEach(function (name) {
        var idx = DAY_INDEX[name.toLowerCase()];
        if (idx != null && !seen[idx]) { seen[idx] = true; days.push(DAY_NAMES[idx]); }
      });
      if (days.length) return days;
    }
    return null; /* no day mentioned -> caller decides (all days) */
  }

  function openingHoursSpec(hoursText) {
    if (!isFilled(hoursText)) return null;
    var text = String(hoursText).trim();

    if (/\b24\s*\/\s*7\b/.test(text) || /\b24\s*hours?\b/i.test(text) || /\bopen\s+24\b/i.test(text)) {
      return [{
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: DAY_NAMES.slice(),
        opens: '00:00',
        closes: '23:59'
      }];
    }

    /* Split into segments on ; · | and on commas that start a new day part. */
    var segments = text
      .split(/\s*(?:;|·|\||\n)\s*/)
      .reduce(function (acc, part) {
        return acc.concat(part.split(new RegExp(',\\s*(?=' + DAY_RE + '\\b)', 'i')));
      }, [])
      .map(function (s) { return s.trim(); })
      .filter(Boolean);

    var timeRangeRe = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/gi;
    var specs = [];

    var pendingDays = null; /* "Mon, Wed, Fri 9 AM-5 PM" day-list segments */
    segments.forEach(function (segment) {
      if (/\bclosed\b/i.test(segment) && !/\d/.test(segment)) { pendingDays = null; return; }
      var segmentDays = parseSegmentDays(segment);
      if (!/\d/.test(segment)) {
        if (segmentDays) pendingDays = (pendingDays || []).concat(segmentDays);
        return;
      }
      var days = pendingDays && pendingDays.length
        ? pendingDays.concat(segmentDays || [])
        : (segmentDays || DAY_NAMES.slice());
      pendingDays = null;
      days = days.filter(function (day, i) { return days.indexOf(day) === i; });
      var match;
      timeRangeRe.lastIndex = 0;
      while ((match = timeRangeRe.exec(segment)) !== null) {
        var openMeridiem = match[3] || null;
        var closeMeridiem = match[6] || null;
        /* "9-5 PM": opening inherits the closing meridiem only when that
         * still leaves opens before closes; otherwise it is AM. */
        if (!openMeridiem && closeMeridiem) {
          var guess = parseTime(match[1], match[2], closeMeridiem);
          var closeGuess = parseTime(match[4], match[5], closeMeridiem);
          openMeridiem = (guess && closeGuess &&
            (guess.hour * 60 + guess.min) < (closeGuess.hour * 60 + closeGuess.min))
            ? closeMeridiem : 'am';
        }
        var opens = parseTime(match[1], match[2], openMeridiem);
        var closes = parseTime(match[4], match[5], closeMeridiem);
        if (!opens || !closes) continue;
        /* Bare "9-5" means 9 AM to 5 PM. */
        if (!opens.hasMeridiem && !closes.hasMeridiem &&
            (closes.hour * 60 + closes.min) <= (opens.hour * 60 + opens.min) &&
            closes.hour < 12) {
          closes.hour += 12;
        }
        if (opens.hour === closes.hour && opens.min === closes.min) continue;
        specs.push({
          '@type': 'OpeningHoursSpecification',
          dayOfWeek: days.slice(),
          opens: fmtTime(opens),
          closes: fmtTime(closes)
        });
      }
    });

    return specs.length ? specs : null;
  }

  return {
    SECTORS: SECTORS,
    subtypesFor: subtypesFor,
    sectorForSubtype: sectorForSubtype,
    subtypeFor: subtypeFor,
    sectorForMacro: sectorForMacro,
    validateBuilderForm: validateBuilderForm,
    slugify: slugify,
    openingHoursSpec: openingHoursSpec
  };
});
