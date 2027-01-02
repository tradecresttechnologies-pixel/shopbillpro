/* ══════════════════════════════════════════════════════════════════
   ShopBill Pro — Upgrade Popup (Batch 1 pricing/quota, 2027-01-02)
   TradeCrest Technologies Pvt. Ltd.

   Free-plan quota UX: warn at 80 bills, hard gate at 100 bills in the
   current IST calendar month (non-voided). Prices/limits come from
   lib/plan-truth.js (window.SBPPlanTruth) — include it BEFORE this file.
   Server truth is db/migrations/128_free_bill_quota.sql (trigger);
   this popup is the friendly face, not the enforcement.

   Usage (billing integration = another batch):
     <script src="lib/plan-truth.js"></script>
     <script src="upgrade-popup.js"></script>
     // before saving a bill:
     const q = await SBPPlanTruth.checkQuota(window._sb, shop, localBills);
     if (q.state === 'block') { SBPUpgrade.show('hard', q); return; }
     if (q.state === 'warn')  SBPUpgrade.show('warn80', q); // dismissible
     // or legacy local-only: SBPUpgrade.check('bill_saved') → true = block
══════════════════════════════════════════════════════════════════ */

window.SBPUpgrade = (function () {
  'use strict';

  var PT = window.SBPPlanTruth || null;
  var FREE_LIMIT = PT ? PT.PLANS.free.billsPerMonth : 100;
  var WARN_AT = PT ? PT.PLANS.free.warnAt : 80;
  var PRO_MONTHLY = PT ? PT.PLANS.pro.monthly : 99;
  var DISMISS_WARN_KEY = 'sbp_upgrade_warn80_dismissed_month';

  function shop() {
    try { return JSON.parse(localStorage.getItem('sbp_shop') || '{}'); } catch (e) { return {}; }
  }
  function isPaid() {
    var s = shop();
    if (PT) return PT.effectivePlan(s) !== 'free';
    return s.plan === 'pro' || s.plan === 'business' || s.plan === 'enterprise';
  }
  /* Monthly (IST) non-voided count from local cache — NOT lifetime. */
  function monthlyBillCount() {
    try {
      var bills = JSON.parse(localStorage.getItem('sbp_bills') || '[]');
      if (PT) return PT.countThisMonthIST(bills);
      return bills.length;
    } catch (e) { return 0; }
  }
  function istMonthKey() {
    var d = new Date(Date.now() + 5.5 * 3600 * 1000);
    return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1);
  }

  var _cssInjected = false;
  function injectCSS() {
    if (_cssInjected) return;
    _cssInjected = true;
    var style = document.createElement('style');
    style.textContent = `
.sbp-up-overlay{position:fixed;inset:0;background:rgba(0,0,0,.72);z-index:99999;display:flex;align-items:flex-end;justify-content:center;opacity:0;transition:opacity .25s ease;pointer-events:none}
.sbp-up-overlay.open{opacity:1;pointer-events:all}
.sbp-up-sheet{background:var(--surf,#13131C);border-radius:24px 24px 0 0;padding:0 0 max(16px,env(safe-area-inset-bottom));width:100%;max-width:480px;transform:translateY(100%);transition:transform .3s cubic-bezier(.4,0,.2,1)}
.sbp-up-overlay.open .sbp-up-sheet{transform:translateY(0)}
.sbp-up-handle{width:36px;height:4px;background:var(--bord,#2A2A3A);border-radius:2px;margin:12px auto 0}
.sbp-up-body{padding:20px 20px 8px}
.sbp-up-badge{display:inline-flex;align-items:center;gap:6px;background:linear-gradient(135deg,rgba(245,166,35,.2),rgba(255,138,0,.15));border:1px solid rgba(245,166,35,.4);border-radius:100px;padding:5px 12px;font-size:11px;font-weight:700;color:#FF8A00;letter-spacing:.5px;margin-bottom:14px}
.sbp-up-emoji{font-size:40px;margin-bottom:10px;display:block}
.sbp-up-title{font-family:var(--font-h,'Outfit'),sans-serif;font-size:21px;font-weight:800;color:var(--text,#F0EFF8);line-height:1.2;margin-bottom:8px}
.sbp-up-sub{font-size:13px;color:var(--t2,#8A8AA8);line-height:1.6;margin-bottom:18px}
.sbp-up-perks{display:flex;flex-direction:column;gap:8px;margin-bottom:20px}
.sbp-up-perk{display:flex;align-items:center;gap:10px;font-size:13px;color:var(--text,#F0EFF8)}
.sbp-up-perk-dot{width:20px;height:20px;border-radius:50%;background:rgba(245,166,35,.2);display:flex;align-items:center;justify-content:center;font-size:10px;flex-shrink:0}
.sbp-up-price{background:var(--surf2,#1C1C28);border:1px solid var(--bord,#2A2A3A);border-radius:14px;padding:14px;margin-bottom:16px;display:flex;align-items:center;justify-content:space-between}
.sbp-up-price-main{font-family:var(--font-h,'Outfit'),sans-serif;font-size:28px;font-weight:900;color:var(--text,#F0EFF8)}
.sbp-up-price-per{font-size:11px;color:var(--t2,#8A8AA8);margin-top:2px}
.sbp-up-price-tag{background:rgba(16,185,129,.15);border:1px solid rgba(16,185,129,.3);border-radius:8px;padding:4px 10px;font-size:11px;font-weight:700;color:#10B981}
.sbp-up-btn-pri{width:100%;padding:15px;border-radius:14px;background:linear-gradient(135deg,#F5A623,#FF8A00);border:none;color:#0A0E1A;font-family:var(--font-h,'Outfit'),sans-serif;font-size:16px;font-weight:800;cursor:pointer;margin-bottom:8px;letter-spacing:.3px}
.sbp-up-btn-sec{width:100%;padding:12px;border-radius:12px;background:transparent;border:1px solid var(--bord,#2A2A3A);color:var(--t2,#8A8AA8);font-size:14px;cursor:pointer}
.sbp-up-trust{text-align:center;font-size:11px;color:var(--t2,#8A8AA8);padding:10px 0 0}
@media(min-width:600px){.sbp-up-sheet{border-radius:20px;margin-bottom:40px;max-width:400px}}
    `;
    document.head.appendChild(style);
  }

  function buildHTML(c) {
    return '<div class="sbp-up-overlay" id="sbp-up-overlay" onclick="SBPUpgrade._onOverlayClick(event)">'
      + '<div class="sbp-up-sheet"><div class="sbp-up-handle"></div><div class="sbp-up-body">'
      + '<div class="sbp-up-badge">' + c.badge + '</div>'
      + '<span class="sbp-up-emoji">' + c.emoji + '</span>'
      + '<div class="sbp-up-title">' + c.title + '</div>'
      + '<div class="sbp-up-sub">' + c.sub + '</div>'
      + '<div class="sbp-up-perks">' + c.perks.map(function (p) {
          return '<div class="sbp-up-perk"><div class="sbp-up-perk-dot">✓</div><span>' + p + '</span></div>';
        }).join('') + '</div>'
      + '<div class="sbp-up-price"><div><div class="sbp-up-price-main">₹' + PRO_MONTHLY + '/month</div>'
      + '<div class="sbp-up-price-per">Pro plan · cancel anytime · no setup fee</div></div>'
      + '<div class="sbp-up-price-tag">Unlimited bills</div></div>'
      + '<button class="sbp-up-btn-pri" onclick="SBPUpgrade._goUpgrade()">Upgrade to Pro</button>'
      + (c.blockDismiss
          ? '<button class="sbp-up-btn-sec" onclick="SBPUpgrade._goUpgrade()">See all plans</button>'
          : '<button class="sbp-up-btn-sec" onclick="SBPUpgrade.close(\'dismissed\')">Not now</button>')
      + '<div class="sbp-up-trust">' + c.trust + '</div>'
      + '</div></div></div>';
  }

  function configs(q) {
    var used = q && typeof q.used === 'number' ? q.used : monthlyBillCount();
    var left = Math.max(0, FREE_LIMIT - used);
    return {
      warn80: {
        badge: 'Free plan', emoji: '⚠️',
        title: used + ' of ' + FREE_LIMIT + ' free bills used this month',
        sub: 'You have ' + left + ' free bill' + (left === 1 ? '' : 's') + ' left this month. '
           + 'Upgrade to Pro for unlimited bills so billing never stops at the counter.',
        perks: ['Unlimited bills', 'Cloud backup & sync', 'No watermark on bills', 'Advanced GST reports'],
        trust: 'No setup fee · setup and training free with a paid plan',
        blockDismiss: false
      },
      hard: {
        badge: 'Free limit reached', emoji: '🚫',
        title: 'Free plan limit reached',
        sub: 'The Free plan includes ' + FREE_LIMIT + ' bills per month and this month\'s limit is complete. '
           + 'Upgrade to Pro (₹' + PRO_MONTHLY + '/month) or Business to keep billing. '
           + 'Your existing bills and data stay safe either way.',
        perks: ['Unlimited bills', 'Cloud backup & sync', 'No watermark on bills', 'Priority support included'],
        trust: 'No setup fee · no add-on charges · cancel anytime',
        blockDismiss: true
      },
      soft: {
        badge: 'ShopBill Pro', emoji: '💎',
        title: 'Grow beyond the Free plan',
        sub: 'Pro removes the ' + FREE_LIMIT + '-bill monthly limit and adds cloud backup, so your data is safe even if the phone is lost.',
        perks: ['Unlimited bills', 'Cloud backup & sync', 'No watermark on bills', '1-tap WhatsApp bill sharing'],
        trust: 'No setup fee · cancel anytime',
        blockDismiss: false
      }
    };
  }

  var _currentTrigger = null;

  function show(trigger, quota) {
    if (isPaid()) return;
    injectCSS();
    var all = configs(quota);
    var config = all[trigger] || all.soft;
    _currentTrigger = trigger;
    var existing = document.getElementById('sbp-up-overlay');
    if (existing) existing.remove();
    document.body.insertAdjacentHTML('beforeend', buildHTML(config));
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        var el = document.getElementById('sbp-up-overlay');
        if (el) el.classList.add('open');
      });
    });
  }

  /* Legacy local check. Returns true when billing must be blocked. */
  function check(trigger) {
    if (isPaid()) return false;
    if (trigger === 'bill_saved' || trigger === 'before_bill') {
      var used = monthlyBillCount();
      var dec = PT ? PT.quotaDecision(shop(), used)
                   : { state: used >= FREE_LIMIT ? 'block' : (used >= WARN_AT ? 'warn' : 'ok'), used: used };
      if (dec.state === 'block') { show('hard', dec); return true; }
      if (dec.state === 'warn'
          && localStorage.getItem(DISMISS_WARN_KEY) !== istMonthKey()) {
        show('warn80', dec);
      }
      return false;
    }
    return false;
  }

  function close(reason) {
    var el = document.getElementById('sbp-up-overlay');
    if (!el) return;
    el.classList.remove('open');
    setTimeout(function () { el.remove(); }, 300);
    if (reason === 'dismissed' && _currentTrigger === 'warn80') {
      try { localStorage.setItem(DISMISS_WARN_KEY, istMonthKey()); } catch (e) {}
    }
    _currentTrigger = null;
  }

  function _onOverlayClick(e) {
    if (e.target.id === 'sbp-up-overlay' && _currentTrigger !== 'hard') close('dismissed');
  }
  function _goUpgrade() {
    close();
    window.location.href = 'subscription.html';
  }

  return { check: check, show: show, close: close, _goUpgrade: _goUpgrade, _onOverlayClick: _onOverlayClick };
})();
