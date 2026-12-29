// @ts-nocheck
// supabase/functions/_shared/shop-seo.ts
//
// Pure SEO helpers for public shop pages (/s/:slug), imported by
// supabase/functions/shop-page/index.ts.
//
// HONEST NOTE: good titles, structured data, robots rules and a sitemap
// make a page *eligible* and easier for search engines to understand —
// they do NOT guarantee indexing or ranking. Google/Bing decide that
// based on content quality, uniqueness, links and crawl budget. Never
// promise a shop owner "your page will rank on Google" from this code.
//
// Written in plain JavaScript-compatible syntax (no TS annotations) so
// tests/builder-seo.test.js can load this exact file by stripping the
// `export ` prefixes and evaluating it — no TS tooling required, and no
// duplicated logic between production and tests. Keep it that way:
// only `export function` / `export const` declarations, no types,
// no interfaces, no enums.

export const ROBOTS_META = "index, follow, max-image-preview:large";
export const OG_LOCALE = "en_IN";

// shop_type slug -> human label used in titles/descriptions.
// Aligned with schemaTypeForShopType in shop-page/index.ts.
export const BUSINESS_TYPE_LABELS = {
  restaurant: "Restaurant", cafe: "Cafe", qsr: "Fast Food Restaurant",
  ice_cream: "Ice Cream Shop", cloud_kitchen: "Cloud Kitchen",
  tiffin: "Tiffin Service", catering: "Catering Service",
  bar_lounge: "Bar & Lounge", food_other: "Food Business",
  bakery_retail: "Bakery",
  salon: "Salon", unisex_salon: "Unisex Salon", nail_beauty: "Nail & Beauty Studio",
  spa: "Spa", gym: "Gym", yoga: "Yoga Studio", sports_club: "Sports Club",
  wellness: "Wellness Centre", tattoo: "Tattoo Studio",
  dentist: "Dental Clinic", optician: "Optical Store", vet: "Veterinary Clinic",
  lab: "Diagnostic Lab", physio: "Physiotherapy Clinic", clinic: "Clinic",
  counselling: "Counselling Centre",
  hotel: "Hotel", boutique_hotel: "Boutique Hotel", resort: "Resort",
  homestay: "Homestay", guesthouse: "Guest House",
  service_apartment: "Service Apartment", hostel: "Hostel",
  dharamshala: "Dharamshala", day_room: "Day Room Stay", pg_hostel: "PG / Hostel",
  banquet: "Banquet Hall", camping: "Campsite",
  jewellery: "Jewellery Store", garments: "Clothing Store",
  pharmacy: "Medical Store / Pharmacy", pharmacy_retail: "Medical Store / Pharmacy",
  hospital_pharmacy: "Hospital Pharmacy", pharmacy_hospital: "Hospital Pharmacy",
  pharmacy_wholesale: "Pharmacy Wholesale",
  pharmacy_retail_wholesale: "Pharmacy Retail and Wholesale",
  jan_aushadhi: "Jan Aushadhi Store", pharmacy_jan_aushadhi: "Jan Aushadhi Store",
  footwear: "Footwear Store",
  furniture: "Furniture Store", hardware: "Hardware Store",
  mobile_elec: "Mobile & Electronics Store", stationery: "Stationery Store",
  gift_shop: "Gift Shop", auto_parts: "Auto Parts Store",
  pet_shop: "Pet Shop", plant_nursery: "Plant Nursery",
  kirana: "Kirana Store", dairy: "Dairy Store",
  fruit_veg: "Fruit & Vegetable Store", tea_pan: "Tea & Pan Shop",
  library: "Library", driving_school: "Driving School",
  coaching: "Coaching Institute", art_class: "Art Classes",
  online_course: "Online Courses", skill_training: "Skill Training Institute",
  personal_coach: "Personal Coach",
  photographer: "Photography Studio", movers: "Packers & Movers",
  car_wash: "Car Wash", device_repair: "Repair Service",
  travel_agent: "Travel Agency", cab_transport: "Cab Service",
};

export function cleanText(value, maxLen) {
  if (value == null) return "";
  let s = String(value).replace(/\s+/g, " ").trim();
  if (maxLen && s.length > maxLen) {
    s = s.slice(0, maxLen).replace(/\s+\S*$/, "").trim();
  }
  return s;
}

// "cloud_kitchen" -> "Cloud Kitchen"; already-human text passes through.
export function humanizeSlug(value) {
  const s = cleanText(value);
  if (!s) return "";
  if (!/[_-]/.test(s) || /\s/.test(s)) return s;
  return s.split(/[_-]+/).filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

// Best available human label: explicit subtype wins (most specific and
// owner-chosen), then the known shop_type label, then sector.
export function businessTypeLabel(shopType, businessSubtype, sector) {
  const subtype = humanizeSlug(businessSubtype);
  if (subtype) return subtype;
  const key = cleanText(shopType).toLowerCase();
  if (key && BUSINESS_TYPE_LABELS[key]) return BUSINESS_TYPE_LABELS[key];
  if (key) return humanizeSlug(key);
  return humanizeSlug(sector);
}

// "Civil Lines, Gorakhpur" — dedupes area == city and area already
// containing the city, so titles never read "Gorakhpur, Gorakhpur".
export function locationLabel(area, city) {
  const a = cleanText(area);
  const c = cleanText(city);
  if (a && c) {
    const al = a.toLowerCase(), cl = c.toLowerCase();
    if (al === cl || al.endsWith(", " + cl) || al.endsWith(" " + cl)) return a;
    return a + ", " + c;
  }
  return a || c;
}

// "Name — Restaurant in Civil Lines, Gorakhpur | ShopBill Pro"
// Degrades gracefully when label/location are missing; never emits
// dangling separators. Very long titles drop the area first.
export function buildShopTitle(opts) {
  const o = opts || {};
  const name = cleanText(o.name) || "Shop";
  const label = cleanText(o.label) ||
    businessTypeLabel(o.shopType, o.businessSubtype, o.sector);
  const area = cleanText(o.area);
  const city = cleanText(o.city);

  function compose(loc) {
    let t = name;
    if (label && loc) t += " — " + label + " in " + loc;
    else if (label) t += " — " + label;
    else if (loc) t += " in " + loc;
    return t + " | ShopBill Pro";
  }

  let title = compose(locationLabel(area, city));
  if (title.length > 75 && area && city) title = compose(city);
  if (title.length > 75 && (area || city)) title = compose("");
  return title;
}

function truncateDescription(s, maxLen) {
  if (s.length <= maxLen) return s;
  const cut = s.slice(0, maxLen - 1).replace(/\s+\S*$/, "").trim();
  return cut.replace(/[,;:]$/, "") + "…";
}

// Meta description. Owner tagline/description wins; otherwise a local
// fallback with business type + area/city + phone call-to-action.
// Offers text is included when present. Capped at ~160 chars.
export function buildShopDescription(opts) {
  const o = opts || {};
  const name = cleanText(o.name) || "Shop";
  const label = cleanText(o.label) ||
    businessTypeLabel(o.shopType, o.businessSubtype, o.sector);
  const loc = locationLabel(o.area, o.city);
  const phone = cleanText(o.phone);
  const offers = cleanText(o.offersText, 70);
  const tagline = cleanText(o.tagline || o.description);

  if (tagline) {
    let d = tagline;
    if (!/[.!?…]$/.test(d)) d += ".";
    const lower = d.toLowerCase();
    if (loc && !lower.includes(cleanText(o.city).toLowerCase() || "\0")) {
      d += " Visit us in " + loc + ".";
    }
    if (phone && !d.includes(phone)) d += " Call " + phone + ".";
    return truncateDescription(d, 160);
  }

  const isPharmacy = /pharmacy|medical store|jan aushadhi/i.test(label || "");
  if (isPharmacy && !tagline) {
    let pd = name + " is a licensed " + label.toLowerCase() + (loc ? " in " + loc : "") +
      ". View drug licence, registered pharmacist, opening hours and weekly medicine stock list.";
    if (phone) pd += " Call " + phone + ".";
    return truncateDescription(pd, 160);
  }
  let d = name;
  if (label && loc) d += " is a " + label + " in " + loc + ".";
  else if (label) d += " is a " + label + ".";
  else if (loc) d += " in " + loc + ".";
  else d += ".";
  if (offers) d += " " + offers.replace(/[.!?…]*$/, "") + ".";
  if (phone) d += " Call " + phone + " for timings, services and directions.";
  else d += " See contact details, address and opening hours.";
  return truncateDescription(d, 160);
}

// Returns a normalized http(s) URL string, or "" for anything unsafe or
// malformed (javascript:, data:, bare words, missing TLD, credentials).
// Bare "www.example.com/x" is accepted and upgraded to https.
export function validHttpUrl(value) {
  let s = cleanText(value);
  if (!s || /\s/.test(s)) return "";
  if (/^www\./i.test(s)) s = "https://" + s;
  let u;
  try { u = new URL(s); } catch (e) { return ""; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "";
  if (!u.hostname.includes(".") || u.hostname.startsWith(".") ||
      u.hostname.endsWith(".")) return "";
  if (u.username || u.password) return "";
  return u.href;
}

// sameAs candidates from wherever the builder may have stored them:
// flat keys on content, or a nested socials/social_links object/array.
export function collectSameAs(source) {
  const s = source || {};
  const candidates = [
    s.google_business_url, s.googleBusinessUrl, s.gbp_url,
    s.instagram_url, s.instagram, s.facebook_url, s.facebook,
    s.youtube_url, s.youtube,
  ];
  const nested = s.socials || s.social_links || s.socialLinks;
  if (Array.isArray(nested)) candidates.push.apply(candidates, nested);
  else if (nested && typeof nested === "object") {
    candidates.push(nested.google_business_url, nested.google, nested.gbp,
      nested.instagram, nested.facebook, nested.youtube);
  }
  const out = [];
  for (const c of candidates) {
    const url = validHttpUrl(c);
    if (url && !out.includes(url)) out.push(url);
  }
  return out;
}

// { latitude, longitude } as numbers, or null. Rejects out-of-range
// values and the classic 0,0 "unset" placeholder.
export function parseGeo(lat, lng) {
  if (lat == null || lng == null || lat === "" || lng === "") return null;
  const la = Number(lat), ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return null;
  if (la < -90 || la > 90 || ln < -180 || ln > 180) return null;
  if (la === 0 && ln === 0) return null;
  return { latitude: la, longitude: ln };
}

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday",
  "Friday", "Saturday", "Sunday"];
const DAY_ALIASES = {
  mon: 0, monday: 0, tue: 1, tues: 1, tuesday: 1, wed: 2, wednesday: 2,
  thu: 3, thur: 3, thurs: 3, thursday: 3, fri: 4, friday: 4,
  sat: 5, saturday: 5, sun: 6, sunday: 6,
};

function parseTimeToken(token) {
  const m = String(token).trim().toLowerCase()
    .match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/);
  if (!m) return null;
  let hour = parseInt(m[1], 10);
  const minute = m[2] ? parseInt(m[2], 10) : 0;
  if (minute > 59) return null;
  if (m[3]) {
    if (hour < 1 || hour > 12) return null;
    if (m[3] === "pm" && hour !== 12) hour += 12;
    if (m[3] === "am" && hour === 12) hour = 0;
  } else if (hour > 23) return null;
  return { hour: hour, minute: minute, meridiem: m[3] || "" };
}

function fmtTime(t) {
  return String(t.hour).padStart(2, "0") + ":" +
    String(t.minute).padStart(2, "0");
}

// Parse free-text opening hours into OpeningHoursSpecification entries.
// Handles: "Mon-Sat 10AM-9PM", "Monday to Saturday: 10:00 AM – 9:00 PM",
// "Daily 9am-10pm", "Mon-Fri 10-8, Sat 10-6, Sun closed", "24x7",
// "Open 24 hours". Returns null when nothing is confidently parseable
// (caller then falls back to the raw openingHours string). A bare time
// range with no days ("10 AM - 9 PM") is NOT assumed to be daily.
export function parseOpeningHours(text) {
  const raw = cleanText(text);
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (/^(open\s+)?24\s*(x|×|\/)\s*7$/.test(lower) ||
      /^(open\s+)?24\s*hours?$/.test(lower)) {
    return [{
      "@type": "OpeningHoursSpecification",
      dayOfWeek: DAY_NAMES.slice(),
      opens: "00:00", closes: "23:59",
    }];
  }

  const specs = [];
  // Segments split on ; newline, or a comma that precedes a day name.
  const segments = raw.split(/[;\n]+|,\s*(?=(?:mon|tue|wed|thu|fri|sat|sun|daily|every\s*day)\b)/i);
  for (const segment of segments) {
    const seg = segment.trim().replace(/^open\s+/i, "");
    if (!seg) continue;
    if (/\bclosed\b/i.test(seg)) continue;

    const m = seg.match(
      /^(.+?)[\s:]+(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?)\s*(?:-|–|—|to)\s*(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?)$/i);
    if (!m) return null; // one unparseable segment -> whole thing untrusted

    const dayPart = m[1].trim().toLowerCase().replace(/:$/, "");
    let days = null;
    if (/^(daily|every\s*day|all\s*days)$/.test(dayPart)) {
      days = DAY_NAMES.slice();
    } else {
      const range = dayPart.match(/^([a-z]+)\s*(?:-|–|—|to)\s*([a-z]+)$/);
      const list = dayPart.split(/\s*(?:,|&|and)\s*/).filter(Boolean);
      if (range && DAY_ALIASES[range[1]] != null && DAY_ALIASES[range[2]] != null) {
        days = [];
        let i = DAY_ALIASES[range[1]];
        const end = DAY_ALIASES[range[2]];
        for (let guard = 0; guard < 7; guard++) {
          days.push(DAY_NAMES[i]);
          if (i === end) break;
          i = (i + 1) % 7;
        }
      } else if (list.length && list.every(d => DAY_ALIASES[d] != null)) {
        days = list.map(d => DAY_NAMES[DAY_ALIASES[d]]);
      }
    }
    if (!days || !days.length) return null;

    const opens = parseTimeToken(m[2]);
    const closes = parseTimeToken(m[3]);
    if (!opens || !closes) return null;
    // "10-9" with no am/pm means 10:00-21:00 in shop-hours shorthand.
    if (!opens.meridiem && !closes.meridiem &&
        closes.hour <= opens.hour && closes.hour < 12) {
      closes.hour += 12;
    }
    if (opens.hour === closes.hour && opens.minute === closes.minute) return null;

    specs.push({
      "@type": "OpeningHoursSpecification",
      dayOfWeek: days,
      opens: fmtTime(opens),
      closes: fmtTime(closes),
    });
  }
  return specs.length ? specs : null;
}

// Defensive extraction of every SEO-relevant field from the RPC payload.
// Data flow: sbp_resolve_shop_slug -> { shop_name, shop_type, content:{...} }.
// New builder keys (area, geo_lat/lng, google_business_url, social urls,
// offers_text, business_subtype, sector) may live in content; older shops
// simply lack them. Aliases cover naming drift without inventing data.
export function extractSeoFields(shop) {
  const s = shop || {};
  let content = s.content || s.content_json || {};
  if (typeof content === "string") {
    try { content = JSON.parse(content); } catch (e) { content = {}; }
  }
  if (!content || typeof content !== "object") content = {};
  const pick = function () {
    for (let i = 0; i < arguments.length; i++) {
      const v = arguments[i];
      if (v != null && String(v).trim() !== "") return v;
    }
    return "";
  };

  const phone = cleanText(pick(content.phone, s.phone));
  const fields = {
    name: cleanText(pick(content.name, s.shop_name, s.name)) || "Shop",
    tagline: cleanText(pick(content.tagline, content.description, s.tagline)),
    shopType: cleanText(pick(s.shop_type, content.shop_type, content.business_type)),
    businessSubtype: cleanText(pick(content.business_subtype, s.business_subtype)),
    sector: cleanText(pick(content.sector, s.sector)),
    area: cleanText(pick(content.area, content.locality, content.neighbourhood, content.neighborhood)),
    city: cleanText(pick(content.city, s.city)),
    state: cleanText(pick(content.state, content.address_region, content.region, s.state)),
    postalCode: cleanText(pick(content.postal_code, content.pincode, content.pin_code, content.zip, s.postal_code)),
    address: cleanText(pick(content.address, s.address)),
    phone: phone,
    whatsapp: cleanText(pick(content.whatsapp, content.wa, s.whatsapp)) || phone,
    email: cleanText(pick(content.email, s.email)),
    hours: cleanText(pick(content.hours, content.opening_hours, s.hours)),
    photoUrl: validHttpUrl(pick(content.photo_url, content.image_url, content.logo_url)),
    offersText: cleanText(pick(content.offers_text, content.offers)),
    priceRange: cleanText(pick(content.price_range, content.priceRange)),
    geo: parseGeo(
      pick(content.geo_lat, content.latitude, content.lat, s.geo_lat),
      pick(content.geo_lng, content.longitude, content.lng, content.lon, s.geo_lng)),
    mapsUrl: validHttpUrl(pick(content.google_business_url, content.google_maps_url,
      content.maps_url, content.map_url)),
    sameAs: collectSameAs(content),
    pharmacy: (content.pharmacy && typeof content.pharmacy === "object") ? content.pharmacy : null,
  };
  fields.label = businessTypeLabel(fields.shopType, fields.businessSubtype, fields.sector);
  return fields;
}

// LocalBusiness-family JSON-LD object. Only fields with real data are
// emitted — no invented ratings, prices or coordinates.
export function buildLocalBusinessJsonLd(fields, schemaType, url, description) {
  const f = fields || {};
  const ld = {
    "@context": "https://schema.org",
    "@type": schemaType || "LocalBusiness",
    name: f.name || "Shop",
    url: url,
  };
  if (description) ld.description = description;
  if (f.phone) ld.telephone = f.phone;
  if (f.email) ld.email = f.email;
  if (f.photoUrl) ld.image = f.photoUrl;
  if (f.priceRange) ld.priceRange = f.priceRange;

  if (f.address || f.area || f.city || f.state || f.postalCode) {
    const street = f.address && f.area &&
      !f.address.toLowerCase().includes(f.area.toLowerCase())
      ? f.address + ", " + f.area
      : (f.address || f.area);
    const addr = { "@type": "PostalAddress", addressCountry: "IN" };
    if (street) addr.streetAddress = street;
    if (f.city) addr.addressLocality = f.city;
    if (f.state) addr.addressRegion = f.state;
    if (f.postalCode) addr.postalCode = f.postalCode;
    ld.address = addr;
  }

  if (f.geo) {
    ld.geo = {
      "@type": "GeoCoordinates",
      latitude: f.geo.latitude,
      longitude: f.geo.longitude,
    };
  }
  if (f.mapsUrl) ld.hasMap = f.mapsUrl;
  if (Array.isArray(f.sameAs) && f.sameAs.length) ld.sameAs = f.sameAs.slice();

  const specs = parseOpeningHours(f.hours);
  if (specs) ld.openingHoursSpecification = specs;
  else if (f.hours) ld.openingHours = f.hours;

  if (f.pharmacy && typeof f.pharmacy === "object") {
    const ph = f.pharmacy;
    const licences = Array.isArray(ph.licences) ? ph.licences.filter(l => l && l.number) : [];
    if (licences.length) {
      ld.identifier = licences.map(l => ({
        "@type": "PropertyValue",
        name: "Drug Licence Form " + String(l.form || "").toUpperCase(),
        value: String(l.number),
      }));
    }
    const pharmacist = Array.isArray(ph.pharmacists) ? ph.pharmacists[0] : null;
    if (pharmacist && pharmacist.name) {
      ld.employee = {
        "@type": "Person", name: String(pharmacist.name),
        jobTitle: "Registered Pharmacist",
      };
      if (pharmacist.registrationNumber) ld.employee.identifier = String(pharmacist.registrationNumber);
      if (pharmacist.qualification) ld.employee.hasCredential = String(pharmacist.qualification);
    }
    if (!ld.openingHours && !ld.openingHoursSpecification && ph.openingHours) {
      ld.openingHours = String(ph.openingHours);
    }
  }
  if (f.whatsapp && f.whatsapp !== f.phone) {
    ld.contactPoint = {
      "@type": "ContactPoint",
      telephone: f.whatsapp,
      contactType: "customer service",
    };
  }
  return ld;
}

// Honest breadcrumb: ShopBill Pro > Shop. No invented city/category
// listing pages that do not exist.
export function buildBreadcrumbJsonLd(fields, url, homeUrl) {
  const f = fields || {};
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem", position: 1,
        name: "ShopBill Pro",
        item: homeUrl || "https://shopbillpro.in/",
      },
      {
        "@type": "ListItem", position: 2,
        name: f.name || "Shop",
        item: url,
      },
    ],
  };
}

// JSON for inline <script type="application/ld+json">: escape <, >, &
// so owner-entered text can never break out of the script element.
export function safeJsonLdStringify(obj) {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}
