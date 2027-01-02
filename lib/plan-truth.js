/* ══════════════════════════════════════════════════════════════════
   ShopBill Pro — ONE PRICE TRUTH (Batch 1, 2027-01-02)
   TradeCrest Technologies Pvt. Ltd.

   Every price / limit shown or charged anywhere must come from here.
   Vinay-approved truth:
     Free     ₹0        — 100 bills/month, warn at 80, block at 100
     Pro      ₹99/month — ₹999/year, unlimited bills
     Business ₹499/month — ₹4,999/year FOUNDING offer
               (first 20 stores, price locked 12 months)
     NO setup fee. NO add-on charges. Setup, menu setup, training
     and initial support are free with a paid plan. Revenue is the
     subscription only.
   Per-day figures are derived, never typed separately:
     Pro 99/30 → ₹3/day · Business 499/30 → ₹17/day.

   Pro is a real plan in code (cloud sync gate in lib/services.js,
   loyalty gate in lib/loyalty.js, AI website quota 2/month,
   billing cloud-sync isPro() checks) — limits stated in PLANS.

   Usage (any page):
     <script src="lib/plan-truth.js"></script>
     SBPPlanTruth.PLANS.business.monthly            // 499
     SBPPlanTruth.amountFor('business','yearly')    // 4999
     SBPPlanTruth.quotaDecision({plan:'free'}, 80)  // {state:'warn',...}
     await SBPPlanTruth.checkQuota(sb, shop)        // server RPC, fail-open
   Billing-page integration (another batch): include this file +
   upgrade-popup.js, call checkQuota before save; if state==='block'
   show SBPUpgrade.show('hard') and stop; if 'warn' show('warn80').
   Server enforcement lives in db/migrations/128_free_bill_quota.sql
   (trigger on bills insert) — client check is UX, server is truth.
══════════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  var PLANS = {
    free: {
      id: 'free', name: 'Free', monthly: 0, yearly: 0,
      billsPerMonth: 100, warnAt: 80,
      limits: '100 bills/month · 1 user (owner) · local storage · basic reports · "Powered by ShopBill Pro" footer on bills'
    },
    pro: {
      id: 'pro', name: 'Pro', monthly: 99, yearly: 999,
      billsPerMonth: Infinity, warnAt: Infinity,
      limits: 'Unlimited bills · cloud backup & sync · no watermark · smart insights · advanced GST reports · AI website 2 generations/month'
    },
    business: {
      id: 'business', name: 'Business', monthly: 499, yearly: 4999,
      billsPerMonth: Infinity, warnAt: Infinity,
      founding: { yearly: 4999, firstStores: 20, lockMonths: 12 },
      limits: 'Everything in Pro · multi-user & staff roles · all vertical modules (incl. pharmacy) · AI website 5 generations/month · priority support included'
    }
  };

  var NO_SETUP_FEE = true;
  var NO_ADD_ONS = true;

  function normalizePlan(plan) {
    var p = String(plan || 'free').toLowerCase().trim();
    if (p === 'biz' || p === 'enterprise') return 'business';
    if (p === 'pro' || p === 'business') return p;
    return 'free';
  }

  /* Active beta (within expiry or grace) = full Business, quota-exempt.
     Mirrors lib/beta-banner.js / upgrade-popup.js semantics. */
  function isActiveBeta(shop, now) {
    if (!shop || shop.is_beta_signup !== true) return false;
    var t = (now ? new Date(now) : new Date()).getTime();
    var exp = shop.plan_expires_at ? new Date(shop.plan_expires_at).getTime() : null;
    var grace = shop.beta_grace_until ? new Date(shop.beta_grace_until).getTime() : null;
    if (exp && exp > t) return true;
    if (grace && grace > t) return true;
    return false;
  }

  /* Effective plan: expired paid plan falls back to free; beta = business. */
  function effectivePlan(shop, now) {
    if (!shop) return 'free';
    if (isActiveBeta(shop, now)) return 'business';
    var p = normalizePlan(shop.plan);
    if (p !== 'free' && shop.plan_expires_at) {
      var t = (now ? new Date(now) : new Date()).getTime();
      if (new Date(shop.plan_expires_at).getTime() <= t) return 'free';
    }
    return p;
  }

  function amountFor(plan, billing) {
    var p = PLANS[normalizePlan(plan)];
    return billing === 'yearly' ? p.yearly : p.monthly;
  }

  function perDay(plan) {
    return Math.round(PLANS[normalizePlan(plan)].monthly / 30);
  }

  function fmtINR(n) {
    return '₹' + Number(n).toLocaleString('en-IN');
  }

  /* Pure quota decision. count = non-voided bills already created in the
     current IST calendar month. Boundary: 79 ok, 80–99 warn, ≥100 block.
     Paid / active-beta shops are always exempt. */
  function quotaDecision(shop, count, now) {
    var plan = effectivePlan(shop, now);
    var limit = PLANS.free.billsPerMonth;
    var warnAt = PLANS.free.warnAt;
    var used = Math.max(0, parseInt(count, 10) || 0);
    if (plan !== 'free') {
      return { state: 'exempt', plan: plan, used: used, limit: null, warnAt: null, remaining: null, allowed: true };
    }
    var state = used >= limit ? 'block' : (used >= warnAt ? 'warn' : 'ok');
    return {
      state: state, plan: plan, used: used, limit: limit, warnAt: warnAt,
      remaining: Math.max(0, limit - used), allowed: state !== 'block'
    };
  }

  /* Count this IST month's non-voided bills from a local bill list
     (offline/UX fallback; server RPC is authoritative). */
  function countThisMonthIST(bills, now) {
    var ist = new Date((now ? new Date(now) : new Date()).getTime() + 5.5 * 3600 * 1000);
    var y = ist.getUTCFullYear(), m = ist.getUTCMonth();
    return (bills || []).filter(function (b) {
      if (!b || b.voided_at || String(b.status || '').toLowerCase() === 'voided') return false;
      var raw = b.created_at || b.date || b.bill_date;
      if (!raw) return false;
      var d = new Date(new Date(raw).getTime() + 5.5 * 3600 * 1000);
      return d.getUTCFullYear() === y && d.getUTCMonth() === m;
    }).length;
  }

  /* Server check via migration-128 RPC sbp_bill_quota_check(p_shop_id).
     Fail-open on any error (offline / RPC not deployed yet): returns a
     local decision if localBills supplied, else {state:'unknown',allowed:true}.
     The DB trigger still blocks at 100 server-side once 128 is applied. */
  function checkQuota(sb, shop, localBills) {
    var local = function () {
      if (effectivePlan(shop) !== 'free') return quotaDecision(shop, 0);
      if (Array.isArray(localBills)) return quotaDecision(shop, countThisMonthIST(localBills));
      return { state: 'unknown', plan: effectivePlan(shop), allowed: true, used: null, limit: PLANS.free.billsPerMonth, warnAt: PLANS.free.warnAt, remaining: null };
    };
    if (!sb || typeof sb.rpc !== 'function' || !shop || !shop.id) {
      return Promise.resolve(local());
    }
    return sb.rpc('sbp_bill_quota_check', { p_shop_id: shop.id }).then(function (r) {
      if (!r || r.error || !r.data) return local();
      var d = Array.isArray(r.data) ? r.data[0] : r.data;
      if (!d || typeof d.used === 'undefined') return local();
      var dec = quotaDecision({ plan: d.plan, is_beta_signup: d.is_beta === true,
        plan_expires_at: d.plan_expires_at || null, beta_grace_until: d.beta_grace_until || null }, d.used);
      dec.source = 'server';
      return dec;
    }).catch(function () { return local(); });
  }

  var api = {
    PLANS: PLANS, NO_SETUP_FEE: NO_SETUP_FEE, NO_ADD_ONS: NO_ADD_ONS,
    normalizePlan: normalizePlan, isActiveBeta: isActiveBeta,
    effectivePlan: effectivePlan, amountFor: amountFor, perDay: perDay,
    fmtINR: fmtINR, quotaDecision: quotaDecision,
    countThisMonthIST: countThisMonthIST, checkQuota: checkQuota,
    /* Billing-page alias: reads shop/supabase from page globals. */
    checkBillLimit: function () {
      var shop = null;
      try { shop = JSON.parse(localStorage.getItem('sbp_shop') || '{}'); } catch (e) {}
      if (shop && !shop.id) shop.id = localStorage.getItem('sbp_shop_id');
      return checkQuota(global._sb || null, shop).then(function (d) {
        return { blocked: d.state === 'block', allowed: d.allowed !== false,
                 warn: d.state === 'warn', count: d.used, state: d.state };
      });
    }
  };

  global.SBPPlanTruth = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
