/* ShopBillPro — Manual staff access authorities (2027-01-02).
   One catalogue + role presets shared by the Team picker UI and
   (identical lists) the server in migration 135. A role gives a
   preset; owner/manager may then tick/untick individual access
   authorities per staff member (shop_users.permissions).
   plans.manage is owner-only: shown locked, never grantable.
   UMD-style like lib/staff-invite.js so Node tests can require it. */
(function (global) {
  'use strict';

  /* ── Catalogue: grouped, plain English + Hindi labels ── */
  var GROUPS = [
    { id: 'billing', en: 'Billing', hi: 'बिलिंग', perms: [
      { key: 'billing.create', en: 'Create bills', hi: 'बिल बनाना' },
      { key: 'billing.edit', en: 'Edit bills', hi: 'बिल बदलना' },
      { key: 'billing.void', en: 'Void / cancel bills', hi: 'बिल रद्द करना' },
      { key: 'billing.discount', en: 'Give discount', hi: 'छूट देना' },
      { key: 'billing.khata_settle', en: 'Settle khata (udhaar)', hi: 'खाता / उधार चुकता करना' }
    ]},
    { id: 'stock', en: 'Stock', hi: 'स्टॉक', perms: [
      { key: 'stock.view', en: 'View stock', hi: 'स्टॉक देखना' },
      { key: 'stock.edit', en: 'Add / edit items', hi: 'आइटम जोड़ना / बदलना' },
      { key: 'stock.purchase', en: 'Purchase entry', hi: 'खरीद दर्ज करना' },
      { key: 'stock.ai', en: 'AI stock update (photo/scan)', hi: 'AI स्टॉक अपडेट (फोटो/स्कैन)' }
    ]},
    { id: 'customers', en: 'Customers', hi: 'ग्राहक', perms: [
      { key: 'customers.view', en: 'View customers', hi: 'ग्राहक देखना' },
      { key: 'customers.edit', en: 'Add / edit customers', hi: 'ग्राहक जोड़ना / बदलना' }
    ]},
    { id: 'reports', en: 'Reports', hi: 'रिपोर्ट', perms: [
      { key: 'reports.sales', en: 'Sales reports', hi: 'बिक्री रिपोर्ट' },
      { key: 'reports.gst', en: 'GST reports', hi: 'GST रिपोर्ट' },
      { key: 'reports.profit', en: 'Profit reports', hi: 'मुनाफ़ा रिपोर्ट' }
    ]},
    { id: 'pharmacy', en: 'Pharmacy', hi: 'मेडिकल स्टोर', perms: [
      { key: 'pharmacy.registers', en: 'Registers (H1 / prescription)', hi: 'रजिस्टर (H1 / पर्चा)' },
      { key: 'pharmacy.prescription', en: 'Prescription billing', hi: 'पर्चे से बिल बनाना' },
      { key: 'pharmacy.publish_stock', en: 'Publish stock on website', hi: 'वेबसाइट पर स्टॉक दिखाना' }
    ]},
    { id: 'website', en: 'Website & Marketing', hi: 'वेबसाइट और मार्केटिंग', perms: [
      { key: 'website.manage', en: 'Manage shop website', hi: 'दुकान की वेबसाइट संभालना' },
      { key: 'marketing.manage', en: 'Marketing & offers', hi: 'मार्केटिंग और ऑफ़र' }
    ]},
    { id: 'team', en: 'Team', hi: 'टीम', perms: [
      { key: 'team.invite', en: 'Invite staff', hi: 'स्टाफ़ जोड़ना' },
      { key: 'team.permissions', en: 'Edit staff access', hi: 'स्टाफ़ की पहुँच बदलना' }
    ]},
    { id: 'settings', en: 'Settings', hi: 'सेटिंग्स', perms: [
      { key: 'settings.manage', en: 'Shop settings', hi: 'दुकान की सेटिंग्स' }
    ]},
    { id: 'plans', en: 'Plans', hi: 'प्लान', perms: [
      { key: 'plans.manage', en: 'Plan & subscription (owner only)', hi: 'प्लान और सब्सक्रिप्शन (केवल मालिक)', ownerOnly: true }
    ]},
    { id: 'hotel', en: 'Hotel', hi: 'होटल', perms: [
      { key: 'hotel.frontdesk', en: 'Front desk / rooms', hi: 'फ्रंट डेस्क / कमरे' },
      { key: 'hotel.housekeeping', en: 'Housekeeping', hi: 'हाउसकीपिंग' }
    ]},
    { id: 'restaurant', en: 'Restaurant', hi: 'रेस्टोरेंट', perms: [
      { key: 'restaurant.tables', en: 'Tables & KOT', hi: 'टेबल और KOT' },
      { key: 'restaurant.menu', en: 'Edit menu', hi: 'मेनू बदलना' }
    ]},
    { id: 'appointments', en: 'Appointments', hi: 'अपॉइंटमेंट', perms: [
      { key: 'appointments.manage', en: 'Manage appointments', hi: 'अपॉइंटमेंट संभालना' }
    ]},
    { id: 'recurring', en: 'Recurring Fees', hi: 'मासिक फ़ीस', perms: [
      { key: 'recurring.manage', en: 'Recurring fees', hi: 'मासिक / दोहराई जाने वाली फ़ीस' }
    ]},
    { id: 'enquiries', en: 'Enquiries & Reminders', hi: 'पूछताछ और रिमाइंडर', perms: [
      { key: 'enquiries.manage', en: 'Manage enquiries', hi: 'पूछताछ संभालना' },
      { key: 'reminders.send', en: 'Send reminders', hi: 'रिमाइंडर भेजना' }
    ]}
  ];

  var ALL = [];
  var BY_KEY = {};
  GROUPS.forEach(function (g) {
    g.perms.forEach(function (p) { ALL.push(p.key); BY_KEY[p.key] = p; });
  });
  var OWNER_ONLY = ALL.filter(function (k) { return BY_KEY[k].ownerOnly; });

  /* ── Presets: identical to server (migration 135) ── */
  var PRESETS = {
    owner: ALL.slice(),
    manager: ALL.filter(function (k) { return k !== 'plans.manage'; }),
    cashier: ['billing.create', 'billing.discount', 'customers.view', 'customers.edit',
      'stock.view', 'pharmacy.prescription', 'reminders.send'],
    pharmacist: ['billing.create', 'stock.view', 'stock.edit', 'stock.purchase', 'stock.ai',
      'pharmacy.registers', 'pharmacy.prescription', 'pharmacy.publish_stock',
      'customers.view', 'customers.edit', 'reports.sales', 'reminders.send'],
    viewer: ['stock.view', 'customers.view', 'reports.sales'],
    receptionist: ['billing.create', 'customers.view', 'customers.edit',
      'hotel.frontdesk', 'appointments.manage', 'enquiries.manage', 'reminders.send'],
    kitchen: ['restaurant.tables'],
    housekeeper: ['hotel.housekeeping']
  };

  function normRole(role) {
    var r = String(role == null ? '' : role).trim().toLowerCase();
    if (r === 'admin' || r === 'superadmin' || r === 'super_admin') return 'owner';
    if (r === 'housekeeping') return 'housekeeper';
    return r;
  }
  function isOwnerRole(role) { return normRole(role) === 'owner'; }

  /* Custom JSON may arrive as: null/undefined (use preset), an array
     of keys (explicit custom set, even empty), an object map
     {key:true} (non-empty = custom; empty object = DB default, so
     preset), or a JSON string of any of those. Unknown keys and
     plans.manage for non-owners are dropped. */
  function normalizeCustom(custom) {
    if (custom == null) return null;
    var v = custom;
    if (typeof v === 'string') {
      var s = v.trim();
      if (!s) return null;
      try { v = JSON.parse(s); } catch (e) {
        v = s.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
      }
    }
    if (Array.isArray(v)) {
      return v.filter(function (k) { return BY_KEY[k]; });
    }
    if (v && typeof v === 'object') {
      var keys = Object.keys(v).filter(function (k) { return BY_KEY[k] && v[k]; });
      return keys.length ? keys : null;
    }
    return null;
  }

  function presetFor(role) {
    var p = PRESETS[normRole(role)];
    return p ? p.slice() : [];
  }

  function effective(role, custom) {
    var r = normRole(role);
    if (r === 'owner') return ALL.slice();
    var c = normalizeCustom(custom);
    var base = c === null ? presetFor(r) : c;
    /* Keep catalogue order, drop owner-only for staff. */
    return ALL.filter(function (k) {
      return base.indexOf(k) !== -1 && OWNER_ONLY.indexOf(k) === -1;
    });
  }

  /* ── Current-user check: localStorage sbp_permissions + sbp_role ── */
  function storage() {
    try { return global.localStorage || null; } catch (e) { return null; }
  }
  function currentRole() {
    var ls = storage();
    return normRole(ls ? ls.getItem('sbp_role') : '');
  }
  function currentPerms() {
    var ls = storage();
    var role = currentRole();
    var isStaff = ls && (ls.getItem('sbp_is_staff') === '1' || ls.getItem('sbp_is_staff') === 'true');
    if (role === 'owner' || (!role && !isStaff)) return ALL.slice(); /* owner-class session */
    var raw = ls ? ls.getItem('sbp_permissions') : null;
    return effective(role, raw == null ? null : raw);
  }
  function has(perm) {
    if (!BY_KEY[perm]) return false;
    var role = currentRole();
    var ls = storage();
    var isStaff = ls && (ls.getItem('sbp_is_staff') === '1' || ls.getItem('sbp_is_staff') === 'true');
    if (perm === 'plans.manage') return role === 'owner' || (!role && !isStaff);
    return currentPerms().indexOf(perm) !== -1;
  }

  /* ── Actor limits (manager cannot grant what they don't hold) ── */
  function actorSet(actorRole, actorPerms) {
    if (isOwnerRole(actorRole)) return ALL.slice();
    if (actorPerms != null) return effective(actorRole, actorPerms);
    return presetFor(actorRole);
  }
  function canGrant(actorRole, actorPerms, perm) {
    if (!BY_KEY[perm]) return false;
    if (OWNER_ONLY.indexOf(perm) !== -1) return false; /* never grantable to staff */
    if (isOwnerRole(actorRole)) return true;
    return actorSet(actorRole, actorPerms).indexOf(perm) !== -1;
  }
  function canEditAccess(actorRole, actorPerms) {
    return isOwnerRole(actorRole) || canGrant(actorRole, actorPerms, 'team.permissions');
  }
  /* Strip a fresh selection down to what the actor may grant. */
  function sanitizeForActor(selected, actorRole, actorPerms) {
    return ALL.filter(function (k) {
      return (selected || []).indexOf(k) !== -1 && canGrant(actorRole, actorPerms, k);
    });
  }

  function label(key, lang) {
    var p = BY_KEY[key];
    if (!p) return key;
    return lang === 'hi' ? p.hi : p.en;
  }
  function lang() {
    var ls = storage();
    return (ls && ls.getItem('sbp_lang') === 'hi') ? 'hi' : 'en';
  }

  /* ── Picker UI ── */
  var STR = {
    en: { on: 'on', lockedOwner: 'Owner only — cannot be given to staff',
      notHeld: 'You do not have this access, so you cannot give it',
      noEdit: 'You cannot change staff access',
      ownerFull: 'Owner has full access. This cannot be changed.',
      hint: 'Tick what this person can do. Role preset is pre-ticked — change any tick.' },
    hi: { on: 'चालू', lockedOwner: 'केवल मालिक के लिए — स्टाफ़ को नहीं दिया जा सकता',
      notHeld: 'यह पहुँच आपके पास नहीं है, इसलिए आप इसे नहीं दे सकते',
      noEdit: 'आप स्टाफ़ की पहुँच नहीं बदल सकते',
      ownerFull: 'मालिक के पास पूरी पहुँच है। यह बदला नहीं जा सकता।',
      hint: 'चुनें कि यह व्यक्ति क्या कर सकता है। भूमिका की पहुँच पहले से चुनी है — कोई भी बदल सकते हैं।' }
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  }

  function injectCss() {
    if (typeof document === 'undefined' || document.getElementById('sbp-perm-css')) return;
    var st = document.createElement('style');
    st.id = 'sbp-perm-css';
    st.textContent =
      '.sbp-perm{font-family:inherit;color:var(--prem-text,var(--text,#F0EFF8))}' +
      '.sbp-perm-hint{font-size:12px;color:var(--prem-t2,var(--t2,#8A8AA8));line-height:1.5;margin:2px 0 10px}' +
      '.sbp-perm-group{margin:0 0 12px}' +
      '.sbp-perm-gh{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 7px}' +
      '.sbp-perm-gt{font-family:var(--font-h,\'Outfit\',sans-serif);font-size:11px;font-weight:800;' +
        'text-transform:uppercase;letter-spacing:.07em;color:var(--prem-t2,var(--t2,#8A8AA8))}' +
      '.sbp-perm-count{font-size:11px;font-weight:700;color:var(--prem-acc,var(--acc,#F5A623));' +
        'background:rgba(245,166,35,.12);border:1px solid rgba(245,166,35,.35);border-radius:999px;padding:2px 9px}' +
      '.sbp-perm-grid{display:grid;grid-template-columns:1fr;gap:8px}' +
      '@media(min-width:560px){.sbp-perm-grid{grid-template-columns:1fr 1fr}}' +
      '.sbp-perm-card{display:flex;align-items:center;gap:10px;width:100%;min-height:52px;text-align:left;' +
        'padding:10px 12px;border-radius:14px;cursor:pointer;' +
        'background:var(--prem-card-bg,var(--prem-surf,var(--surf,#13131C)));' +
        'border:1px solid var(--prem-bord,var(--bord,#2A2A3A));color:inherit;' +
        'box-shadow:var(--prem-inset,none);transition:border-color .15s ease,background .15s ease}' +
      '.sbp-perm-card.on{border-color:var(--prem-acc,var(--acc,#F5A623));' +
        'background:linear-gradient(135deg,rgba(245,166,35,.16),rgba(255,138,0,.06))}' +
      '.sbp-perm-card:disabled{opacity:.55;cursor:not-allowed}' +
      '.sbp-perm-lb{flex:1;min-width:0;font-size:13px;font-weight:700;line-height:1.35}' +
      '.sbp-perm-why{display:block;font-size:11px;font-weight:600;color:var(--prem-t2,var(--t2,#8A8AA8));margin-top:2px;line-height:1.4}' +
      '.sbp-perm-sw{flex:none;width:44px;height:26px;border-radius:999px;position:relative;' +
        'background:var(--prem-surf2,var(--surf2,#1C1C28));border:1px solid var(--prem-bord,var(--bord,#2A2A3A));transition:background .15s ease}' +
      '.sbp-perm-sw::after{content:\'\';position:absolute;top:2px;left:2px;width:20px;height:20px;border-radius:50%;' +
        'background:var(--prem-t2,var(--t2,#8A8AA8));transition:left .15s ease,background .15s ease}' +
      '.sbp-perm-card.on .sbp-perm-sw{background:var(--prem-grad,linear-gradient(135deg,#F5A623,#FF8A00));border-color:transparent}' +
      '.sbp-perm-card.on .sbp-perm-sw::after{left:20px;background:#0A0E1A}' +
      '.sbp-perm-lock{flex:none;font-size:14px}';
    document.head.appendChild(st);
  }

  /* renderPicker(container, {role, custom, actorRole, actorPerms,
     onChange, preserveLocked})
     - custom null/undefined → role preset pre-ticked.
     - preserveLocked: keep existing ticks the actor cannot grant
       (editing existing staff); otherwise they start unticked
       (fresh invite). Either way they are disabled with a reason.
     Returns {getSelected, setRole, setSelected, refresh}. */
  function renderPicker(container, opts) {
    opts = opts || {};
    injectCss();
    var role = normRole(opts.role || 'cashier');
    var actorRole = normRole(opts.actorRole || currentRole());
    var actorPerms = opts.actorPerms != null ? opts.actorPerms : null;
    var editable = canEditAccess(actorRole, actorPerms);
    var selected = {};
    function seed(perms) {
      selected = {};
      perms.forEach(function (k) {
        /* Read-only actor: show the true preset ticks (all locked).
           Editable actor on a fresh invite: start only with ticks
           they may grant. Editing existing staff: preserve ticks. */
        if (!editable || opts.preserveLocked || canGrant(actorRole, actorPerms, k)) selected[k] = true;
      });
    }
    seed(effective(role, opts.custom != null ? opts.custom : null));

    function getSelected() {
      return ALL.filter(function (k) { return selected[k] && OWNER_ONLY.indexOf(k) === -1; });
    }
    function reasonFor(key) {
      var t = STR[lang()];
      if (role === 'owner') return t.ownerFull;
      if (OWNER_ONLY.indexOf(key) !== -1) return t.lockedOwner;
      if (!editable) return t.noEdit;
      if (!canGrant(actorRole, actorPerms, key)) return t.notHeld;
      return '';
    }
    function render() {
      var L = lang(), t = STR[L];
      var html = '<div class="sbp-perm"><div class="sbp-perm-hint">' +
        esc(role === 'owner' ? t.ownerFull : t.hint) + '</div>';
      GROUPS.forEach(function (g) {
        var onCount = g.perms.filter(function (p) { return selected[p.key]; }).length;
        html += '<div class="sbp-perm-group"><div class="sbp-perm-gh">' +
          '<span class="sbp-perm-gt">' + esc(L === 'hi' ? g.hi : g.en) + '</span>' +
          '<span class="sbp-perm-count">' + onCount + '/' + g.perms.length + ' ' + esc(t.on) + '</span></div>' +
          '<div class="sbp-perm-grid">';
        g.perms.forEach(function (p) {
          var on = role === 'owner' ? true : !!selected[p.key];
          var why = reasonFor(p.key);
          var disabled = !!why;
          html += '<button type="button" class="sbp-perm-card' + (on ? ' on' : '') + '"' +
            ' role="switch" aria-checked="' + (on ? 'true' : 'false') + '"' +
            ' data-perm="' + esc(p.key) + '"' + (disabled ? ' disabled' : '') +
            (why ? ' title="' + esc(why) + '"' : '') + '>' +
            '<span class="sbp-perm-lb">' + esc(L === 'hi' ? p.hi : p.en) +
            (why ? '<span class="sbp-perm-why">' + esc(why) + '</span>' : '') + '</span>' +
            (disabled ? '<span class="sbp-perm-lock" aria-hidden="true">🔒</span>' : '') +
            '<span class="sbp-perm-sw" aria-hidden="true"></span></button>';
        });
        html += '</div></div>';
      });
      container.innerHTML = html + '</div>';
    }
    container.addEventListener('click', function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('[data-perm]') : null;
      if (!btn || btn.disabled || !container.contains(btn)) return;
      var key = btn.getAttribute('data-perm');
      if (reasonFor(key)) return;
      if (selected[key]) delete selected[key]; else selected[key] = true;
      render();
      if (typeof opts.onChange === 'function') opts.onChange(getSelected());
    });
    render();
    return {
      getSelected: getSelected,
      /* Role change re-ticks that role's preset. */
      setRole: function (newRole) {
        role = normRole(newRole);
        seed(presetFor(role));
        render();
        if (typeof opts.onChange === 'function') opts.onChange(getSelected());
      },
      setSelected: function (perms) { seed(effective(role, perms || [])); render(); },
      refresh: render
    };
  }

  var api = {
    GROUPS: GROUPS, ALL: ALL, OWNER_ONLY: OWNER_ONLY, PRESETS: PRESETS,
    normRole: normRole, isOwnerRole: isOwnerRole, presetFor: presetFor,
    allKeys: function () { return ALL.slice(); },
    effective: effective, normalizeCustom: normalizeCustom,
    has: has, currentRole: currentRole, currentPerms: currentPerms,
    canGrant: canGrant, canEditAccess: canEditAccess,
    sanitizeForActor: sanitizeForActor, label: label, renderPicker: renderPicker
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SBPPermissions = api;
})(typeof window !== 'undefined' ? window : globalThis);
