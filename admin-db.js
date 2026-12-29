/* ════════════════════════════════════════════════════════════════
   ShopBill Pro Admin — Data Layer (Real Supabase RPCs)

   Updated for Batch 1A (May 2026):
   - Added SEO Manager methods (global, pages, blog, redirects)
   - Added business categories methods
   - Added beta stats method
   - All existing methods preserved unchanged
══════════════════════════════════════════════════════════════════ */

class AdminDB {
  constructor() {
    if (AdminDB.instance) return AdminDB.instance;
    const SB_URL = 'https://jfqeirfrkjdkqqixivru.supabase.co';
    const SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpmcWVpcmZya2pka3FxaXhpdnJ1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQzNzQ4MzgsImV4cCI6MjA4OTk1MDgzOH0.akd4E0nil8ypLR4WOykkeYIL8g4uuNU6XdSVh_Y1utk';
    this.sb = (typeof supabase !== 'undefined') ? supabase.createClient(SB_URL, SB_KEY) : null;
    AdminDB.instance = this;
  }
  static getInstance() { return AdminDB.instance || new AdminDB(); }

  _token() { return sessionStorage.getItem('sbp_admin_token') || ''; }

  // ─────────────────────────────────────────────────────────
  // EXISTING METHODS (unchanged from previous build)
  // ─────────────────────────────────────────────────────────

  async getMetrics() {
    if (!this.sb) {
      this._flagBackendError('Supabase library failed to load on this page.');
      return this._mock();
    }
    try {
      const { data, error } = await this.sb.rpc('admin_metrics', { p_admin_token: this._token() });
      if (error) {
        console.warn('Metrics RPC error:', error);
        this._flagBackendError('Admin backend rejected the request — your session token may be invalid or expired. Log out and sign in again.');
        return this._mock();
      }
      this._clearBackendError();
      return data;
    } catch (e) {
      console.warn(e);
      this._flagBackendError('Could not reach the admin backend: ' + (e && e.message ? e.message : e));
      return this._mock();
    }
  }

  // Visible failure banner — replaces the old silent all-zero mock.
  // Idempotent: one fixed banner, injected once, updated in place.
  _flagBackendError(msg) {
    try {
      let el = document.getElementById('admin-backend-error');
      if (!el) {
        el = document.createElement('div');
        el.id = 'admin-backend-error';
        el.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;'
          + 'background:#7f1d1d;color:#fff;font:600 13px/1.4 Outfit,system-ui,sans-serif;'
          + 'padding:10px 16px;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,.4)';
        (document.body || document.documentElement).prepend(el);
      }
      el.textContent = '⚠️ ' + msg + '  (Showing placeholder zeros — data is NOT live.)';
      el.style.display = 'block';
    } catch (_) { /* DOM not ready — console.warn already fired */ }
  }
  _clearBackendError() {
    try {
      const el = document.getElementById('admin-backend-error');
      if (el) el.style.display = 'none';
    } catch (_) {}
  }

  async listShops({ search='', plan='all', limit=100, offset=0 } = {}) {
    if (!this.sb) { this._flagBackendError('Supabase library failed to load on this page.'); return []; }
    try {
      const { data, error } = await this.sb.rpc('admin_list_shops', {
        p_admin_token: this._token(), p_search: search, p_plan_filter: plan, p_limit: limit, p_offset: offset
      });
      if (error) { console.warn('Shops list error:', error); this._flagBackendError('Could not load data — backend error or invalid session token.'); return []; }
      return data || [];
    } catch (e) { console.warn(e); this._flagBackendError('Could not reach the admin backend.'); return []; }
  }

  // Recent signups incl. ones with no shops row yet (migration 070)
  async listSignups({ search='', limit=100 } = {}) {
    if (!this.sb) { this._flagBackendError('Supabase library failed to load on this page.'); return { signups: [], pending_count: 0 }; }
    try {
      const { data, error } = await this.sb.rpc('admin_list_signups', {
        p_admin_token: this._token(), p_limit: limit, p_search: search
      });
      if (error) { console.warn('Signups list error:', error); this._flagBackendError('Could not load signups — backend error or invalid session token.'); return { signups: [], pending_count: 0 }; }
      if (!data || data.ok !== true) { this._flagBackendError('Signups request rejected: ' + ((data && data.error) || 'unknown')); return { signups: [], pending_count: 0 }; }
      this._clearBackendError();
      return { signups: data.signups || [], pending_count: data.pending_count || 0 };
    } catch (e) { console.warn(e); this._flagBackendError('Could not reach the admin backend.'); return { signups: [], pending_count: 0 }; }
  }

  // Full per-user / per-shop detail for the admin click-through.
  // Pass { userId } from the Recent Signups table, or { shopId }
  // from the Users & Shops table (that view has no auth user id).
  async getUserDetail({ userId=null, shopId=null } = {}) {
    if (!this.sb) { this._flagBackendError('Supabase library failed to load on this page.'); return null; }
    try {
      const { data, error } = await this.sb.rpc('admin_user_detail', {
        p_admin_token: this._token(), p_user_id: userId, p_shop_id: shopId
      });
      if (error) { console.warn('User detail error:', error); this._flagBackendError('Could not load user detail — backend error or invalid session token.'); return null; }
      if (!data || data.ok !== true) { this._flagBackendError('User detail rejected: ' + ((data && data.error) || 'unknown')); return null; }
      this._clearBackendError();
      return data;
    } catch (e) { console.warn(e); this._flagBackendError('Could not reach the admin backend.'); return null; }
  }

  async listSubscriptions({ status='all', limit=200 } = {}) {
    if (!this.sb) { this._flagBackendError('Supabase library failed to load on this page.'); return []; }
    try {
      const { data, error } = await this.sb.rpc('admin_list_subscriptions', {
        p_admin_token: this._token(), p_status_filter: status, p_limit: limit
      });
      if (error) { console.warn('Subs list error:', error); this._flagBackendError('Could not load data — backend error or invalid session token.'); return []; }
      return data || [];
    } catch (e) { console.warn(e); this._flagBackendError('Could not reach the admin backend.'); return []; }
  }

  async approveSubscription(subscriptionId, notes='') {
    const { data, error } = await this.sb.rpc('admin_approve_subscription', {
      p_admin_token: this._token(), p_subscription_id: subscriptionId, p_notes: notes
    });
    if (error) throw new Error(error.message);
    return data;
  }

  async rejectSubscription(subscriptionId, notes='') {
    const { data, error } = await this.sb.rpc('admin_reject_subscription', {
      p_admin_token: this._token(), p_subscription_id: subscriptionId, p_notes: notes
    });
    if (error) throw new Error(error.message);
    return data;
  }

  async changePlan(shopId, newPlan, expiresAt=null, notes='') {
    const { data, error } = await this.sb.rpc('admin_change_plan', {
      p_admin_token: this._token(), p_shop_id: shopId, p_new_plan: newPlan,
      p_expires_at: expiresAt, p_notes: notes
    });
    if (error) throw new Error(error.message);
    return data;
  }

  async suspendShop(shopId, suspend, reason='') {
    const { data, error } = await this.sb.rpc('admin_suspend_shop', {
      p_admin_token: this._token(), p_shop_id: shopId, p_suspend: suspend, p_reason: reason
    });
    if (error) throw new Error(error.message);
    return data;
  }

  async getSettings() {
    if (!this.sb) { this._flagBackendError('Supabase library failed to load on this page.'); return []; }
    try {
      const { data, error } = await this.sb.rpc('admin_get_all_settings', { p_admin_token: this._token() });
      if (error) throw new Error(error.message);
      return data || [];
    } catch (e) { console.warn('getSettings:', e); throw e; }
  }

  async setSetting(key, value, isSecret=false) {
    const { data, error } = await this.sb.rpc('admin_set_setting', {
      p_admin_token: this._token(), p_key: key, p_value: value, p_is_secret: isSecret
    });
    if (error) throw new Error(error.message);
    return data;
  }

  async getWebhookEvents(limit=50) {
    if (!this.sb) { this._flagBackendError('Supabase library failed to load on this page.'); return []; }
    const { data, error } = await this.sb.from('webhook_events')
      .select('*').order('created_at', {ascending:false}).limit(limit);
    if (error) { console.warn('webhook_events:', error); this._flagBackendError('Could not load webhook events — direct table read blocked or backend error.'); return []; }
    return data || [];
  }

  async getAuditLog(limit=100) {
    if (!this.sb) { this._flagBackendError('Supabase library failed to load on this page.'); return []; }
    const { data, error } = await this.sb.from('admin_audit_log')
      .select('*').order('created_at', {ascending:false}).limit(limit);
    if (error) { console.warn('admin_audit_log:', error); this._flagBackendError('Could not load audit log — direct table read blocked or backend error.'); return []; }
    return data || [];
  }

  async getRevenueChart(days=30) {
    if (!this.sb) { this._flagBackendError('Supabase library failed to load on this page.'); return []; }
    const since = new Date(Date.now() - days*86400000).toISOString();
    const { data, error } = await this.sb.from('subscriptions')
      .select('amount, created_at, plan, billing_cycle')
      .eq('status', 'active')
      .gte('created_at', since)
      .order('created_at');
    if (error || !data) { console.warn('subscriptions revenue:', error); this._flagBackendError('Could not load revenue chart — direct table read blocked or backend error.'); return []; }
    const buckets = {};
    data.forEach(r => {
      const d = (r.created_at||'').slice(0,10);
      if(!buckets[d]) buckets[d] = { date:d, total:0, pro:0, business:0 };
      buckets[d].total += parseFloat(r.amount||0);
      if(r.plan === 'pro') buckets[d].pro += parseFloat(r.amount||0);
      else if(r.plan === 'business' || r.plan === 'enterprise') buckets[d].business += parseFloat(r.amount||0);
    });
    return Object.values(buckets).sort((a,b)=>a.date.localeCompare(b.date));
  }

  // ─────────────────────────────────────────────────────────
  // Technical health — REAL probes only, never invented numbers.
  // latency = measured admin_metrics RPC round-trip.
  // webhook/audit counts = head-count queries (null if RLS/table
  // blocks the read -> page shows "Not connected yet", not a guess).
  // supportUnread = admin_support_unread RPC (null on failure).
  // No uptime / sessions / req-per-min / cache source exists, so
  // this method deliberately does not return any.
  // ─────────────────────────────────────────────────────────
  async getTechnicalHealth() {
    if (!this.sb) return { reachable: false, responded: false, latencyMs: null, metrics: null,
      error: 'Supabase library failed to load on this page.',
      webhookTotal24h: null, webhookErrors24h: null, webhookUnprocessed: null,
      auditActions24h: null, supportUnread: null };
    const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    let metrics = null, error = null, responded = false, health = null;
    // Primary: admin_health RPC (migration 111) — all counts real, one call.
    try {
      const { data, error: e } = await this.sb.rpc('admin_health', { p_token: this._token() });
      responded = true; // server answered, even if it rejected the token
      if (!e && data) health = data;
      else if (e && !/admin_health|schema cache|Could not find/i.test(e.message || '')) {
        error = e.message || String(e);
      }
    } catch (e) { error = (e && e.message) ? e.message : String(e); }
    if (health) {
      const latencyMs = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
      const wh = health.webhook || {}, sup = health.support || {}, aud = health.audit || {};
      return { reachable: true, responded: true, latencyMs, health, migration111: true,
        metrics: { total_shops: health.shops_total, active_paid: health.active_paid,
                   today_signups: health.shops_today },
        error: null,
        webhookTotal24h: wh.total_24h ?? null, webhookErrors24h: wh.errors_24h ?? null,
        webhookUnprocessed: wh.unprocessed ?? null,
        auditActions24h: aud.actions_24h ?? null,
        supportUnread: sup.unread ?? null };
    }
    // Fallback (migration 111 not run yet): basic real probes only.
    error = null; responded = false;
    try {
      const { data, error: e } = await this.sb.rpc('admin_metrics', { p_admin_token: this._token() });
      responded = true;
      if (e) error = e.message || String(e); else metrics = data;
    } catch (e) { error = (e && e.message) ? e.message : String(e); }
    const latencyMs = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
    const since = new Date(Date.now() - 86400000).toISOString();
    const count = async (q) => {
      try { const { count: c, error: e } = await q; return e ? null : c; }
      catch (_) { return null; }
    };
    const [webhookTotal24h, webhookErrors24h, webhookUnprocessed, auditActions24h] = await Promise.all([
      count(this.sb.from('webhook_events').select('id', { count: 'exact', head: true }).gte('created_at', since)),
      count(this.sb.from('webhook_events').select('id', { count: 'exact', head: true }).gte('created_at', since).not('process_error', 'is', null)),
      count(this.sb.from('webhook_events').select('id', { count: 'exact', head: true }).eq('processed', false)),
      count(this.sb.from('admin_audit_log').select('id', { count: 'exact', head: true }).gte('created_at', since))
    ]);
    let supportUnread = null;
    try {
      const { data, error: e } = await this.sb.rpc('admin_support_unread', { p_token: this._token() });
      if (!e && typeof data === 'number') supportUnread = data;
    } catch (_) { /* stays null -> honest dash */ }
    return { reachable: !!metrics, responded, latencyMs, metrics, error, health: null,
      migration111: false,
      webhookTotal24h, webhookErrors24h, webhookUnprocessed, auditActions24h, supportUnread };
  }

  // Recent browser errors from client_error_log (migration 111).
  // Returns null when the RPC is missing/blocked -> page shows honest dash.
  async getClientErrors(limit = 10) {
    if (!this.sb) return null;
    try {
      const { data, error } = await this.sb.rpc('admin_client_errors',
        { p_token: this._token(), p_limit: limit });
      if (error) return null;
      return Array.isArray(data) ? data : [];
    } catch (_) { return null; }
  }

  _mock() {
    return {
      total_shops: 0, pro_shops: 0, business_shops: 0, free_shops: 0,
      active_paid: 0, today_revenue: 0, week_revenue: 0, month_revenue: 0,
      mrr: 0, arr: 0, pending_subscriptions: 0, total_bills: 0,
      today_signups: 0, week_signups: 0, conversion_rate: 0
    };
  }

  // ═════════════════════════════════════════════════════════
  // NEW METHODS — Batch 1A additions (May 2026)
  // ═════════════════════════════════════════════════════════

  // ─────────────────────────────────────────────────────────
  // SEO Global (singleton)
  // ─────────────────────────────────────────────────────────
  async getSEOGlobal() {
    if (!this.sb) return null;
    const { data, error } = await this.sb.rpc('admin_get_seo_global', { p_token: this._token() });
    if (error) throw new Error(error.message);
    return data;
  }

  async updateSEOGlobal(patch) {
    if (!this.sb) throw new Error('Supabase not initialized');
    const { data, error } = await this.sb.rpc('admin_update_seo_global', {
      p_token: this._token(), p_patch: patch
    });
    if (error) throw new Error(error.message);
    return data;
  }

  // ─────────────────────────────────────────────────────────
  // SEO Pages (per-page settings)
  // ─────────────────────────────────────────────────────────
  async listSEOPages() {
    if (!this.sb) { this._flagBackendError('Supabase library failed to load on this page.'); return []; }
    const { data, error } = await this.sb.rpc('admin_list_seo_pages', { p_token: this._token() });
    if (error) throw new Error(error.message);
    return data || [];
  }

  async upsertSEOPage(pageData) {
    if (!this.sb) throw new Error('Supabase not initialized');
    const { data, error } = await this.sb.rpc('admin_upsert_seo_page', {
      p_token: this._token(), p_data: pageData
    });
    if (error) throw new Error(error.message);
    return data;
  }

  async deleteSEOPage(path) {
    if (!this.sb) throw new Error('Supabase not initialized');
    const { data, error } = await this.sb.rpc('admin_delete_seo_page', {
      p_token: this._token(), p_path: path
    });
    if (error) throw new Error(error.message);
    return data;
  }

  // ─────────────────────────────────────────────────────────
  // Blog Posts CMS
  // ─────────────────────────────────────────────────────────
  async listBlogPosts(status=null) {
    if (!this.sb) { this._flagBackendError('Supabase library failed to load on this page.'); return []; }
    const { data, error } = await this.sb.rpc('admin_list_blog_posts', {
      p_token: this._token(), p_status: status
    });
    if (error) throw new Error(error.message);
    return data || [];
  }

  async upsertBlogPost(postData) {
    if (!this.sb) throw new Error('Supabase not initialized');
    const { data, error } = await this.sb.rpc('admin_upsert_blog_post', {
      p_token: this._token(), p_data: postData
    });
    if (error) throw new Error(error.message);
    return data;
  }

  async deleteBlogPost(slug) {
    if (!this.sb) throw new Error('Supabase not initialized');
    const { data, error } = await this.sb.rpc('admin_delete_blog_post', {
      p_token: this._token(), p_slug: slug
    });
    if (error) throw new Error(error.message);
    return data;
  }

  // ─────────────────────────────────────────────────────────
  // SEO Redirects
  // ─────────────────────────────────────────────────────────
  async listRedirects() {
    if (!this.sb) { this._flagBackendError('Supabase library failed to load on this page.'); return []; }
    const { data, error } = await this.sb.rpc('admin_list_redirects', { p_token: this._token() });
    if (error) throw new Error(error.message);
    return data || [];
  }

  async upsertRedirect(redirectData) {
    if (!this.sb) throw new Error('Supabase not initialized');
    const { data, error } = await this.sb.rpc('admin_upsert_redirect', {
      p_token: this._token(), p_data: redirectData
    });
    if (error) throw new Error(error.message);
    return data;
  }

  async deleteRedirect(fromPath) {
    if (!this.sb) throw new Error('Supabase not initialized');
    const { data, error } = await this.sb.rpc('admin_delete_redirect', {
      p_token: this._token(), p_from_path: fromPath
    });
    if (error) throw new Error(error.message);
    return data;
  }

  // ─────────────────────────────────────────────────────────
  // Business Categories (read-only — admins edit via SQL/seed)
  // ─────────────────────────────────────────────────────────
  async listMacroCategories() {
    if (!this.sb) { this._flagBackendError('Supabase library failed to load on this page.'); return []; }
    const { data, error } = await this.sb.rpc('get_macro_categories');
    if (error) { console.warn('macro cats:', error); this._flagBackendError('Could not load data — backend error or invalid session token.'); return []; }
    return data || [];
  }

  async listBusinessCategories(macroCode=null) {
    if (!this.sb) { this._flagBackendError('Supabase library failed to load on this page.'); return []; }
    if (macroCode) {
      const { data, error } = await this.sb.rpc('get_business_categories', { p_macro: macroCode });
      if (error) { console.warn('biz cats:', error); this._flagBackendError('Could not load data — backend error or invalid session token.'); return []; }
      return data || [];
    } else {
      // No macro filter — fetch all directly from table for admin page
      const { data, error } = await this.sb.from('sbp_business_categories')
        .select('*').order('macro_code').order('display_order');
      if (error) { console.warn('all biz cats:', error); this._flagBackendError('Could not load data — backend error or invalid session token.'); return []; }
      return data || [];
    }
  }

  // ─────────────────────────────────────────────────────────
  // Beta Stats
  // ─────────────────────────────────────────────────────────
  async getBetaStats() {
    if (!this.sb) return null;
    try {
      const { data, error } = await this.sb.rpc('admin_get_beta_stats', { p_token: this._token() });
      if (error) { console.warn('beta stats:', error); return null; }
      // RPC returns table — Supabase returns array of one row
      return Array.isArray(data) ? data[0] : data;
    } catch (e) { console.warn(e); return null; }
  }

  async getBetaConfig() {
    if (!this.sb) return null;
    const { data, error } = await this.sb.rpc('get_beta_config');
    if (error) { console.warn('beta config:', error); return null; }
    return Array.isArray(data) ? data[0] : data;
  }

  // ─────────────────────────────────────────────────────────
  // Notifications (migration 069 — sbp_admin_notifications)
  // Returns an ARRAY shaped to what admin-notifications.html
  // already renders ({type,sentAt,title,message,sentBy,status}).
  // ─────────────────────────────────────────────────────────
  async getNotifications(limit = 20) {
    if (!this.sb) { this._flagBackendError('Supabase library failed to load on this page.'); return []; }
    try {
      const { data, error } = await this.sb.rpc('admin_list_notifications', {
        p_admin_token: this._token(), p_limit: limit
      });
      if (error) { console.warn('Notifications list error:', error); this._flagBackendError('Could not load notifications — backend error or invalid session token.'); return []; }
      if (!data || data.ok !== true) { this._flagBackendError('Notifications request rejected: ' + ((data && data.error) || 'unknown')); return []; }
      this._clearBackendError();
      return data.notifications || [];
    } catch (e) { console.warn(e); this._flagBackendError('Could not reach the admin backend.'); return []; }
  }

  async sendNotification(title, message, type = 'info', target = 'all', priority = 'normal') {
    if (!this.sb) throw new Error('Supabase not initialized on this page');
    const { data, error } = await this.sb.rpc('admin_send_notification', {
      p_admin_token: this._token(),
      p_title: title, p_message: message, p_type: type,
      p_target: target, p_priority: priority
    });
    if (error) throw new Error(error.message);
    if (!data || data.ok !== true) throw new Error((data && data.error) || 'send_failed');
    return data;
  }

  // ─────────────────────────────────────────────────────────
  // Admin audit log (migration 069 — platform-wide view over
  // sbp_audit_log). Returns ARRAY shaped to admin-audit.html
  // ({timestamp,action,email,details}).
  // ─────────────────────────────────────────────────────────
  async listAuditLog({ limit = 500, offset = 0, search = '' } = {}) {
    if (!this.sb) { this._flagBackendError('Supabase library failed to load on this page.'); return []; }
    try {
      const { data, error } = await this.sb.rpc('admin_list_audit_log', {
        p_admin_token: this._token(), p_limit: limit, p_offset: offset, p_search: search
      });
      if (error) { console.warn('Audit log error:', error); this._flagBackendError('Could not load audit log — backend error or invalid session token.'); return []; }
      if (!data || data.ok !== true) { this._flagBackendError('Audit log request rejected: ' + ((data && data.error) || 'unknown')); return []; }
      this._clearBackendError();
      return data.logs || [];
    } catch (e) { console.warn(e); this._flagBackendError('Could not reach the admin backend.'); return []; }
  }
  // ── Phase C+D (migration 112) ──
  async _cdRpc(name, args={}) {
    if (!this.sb) { this._flagBackendError('Supabase library failed to load on this page.'); throw new Error('supabase_not_loaded'); }
    const { data, error } = await this.sb.rpc(name, { p_token: this._token(), ...args });
    if (error) {
      if (/admin_|schema cache|Could not find/i.test(error.message||''))
        throw new Error('Migration 112 not run yet — run db/migrations/112_admin_phase_cd.sql in Supabase SQL Editor first.');
      throw new Error(error.message);
    }
    return data;
  }
  shop360(shopId){ return this._cdRpc('admin_shop_360',{p_shop:shopId}); }
  listShopsPage({search='',plan='all',limit=25,offset=0}={}){ return this._cdRpc('admin_list_shops_page',{p_search:search,p_plan:plan,p_limit:limit,p_offset:offset}); }
  billingOverview(){ return this._cdRpc('admin_billing_overview'); }
  createRefund(shopId,subId,amount,reason){ return this._cdRpc('admin_create_refund',{p_shop:shopId,p_subscription:subId,p_amount:amount,p_reason:reason}); }
  setRefundStatus(id,status,gatewayRef){ return this._cdRpc('admin_set_refund_status',{p_id:id,p_status:status,p_gateway_ref:gatewayRef||null}); }
  listFlags(){ return this._cdRpc('admin_list_flags'); }
  setFlag(key,desc,enabled,rollout,target){ return this._cdRpc('admin_set_flag',{p_key:key,p_description:desc,p_enabled:enabled,p_rollout:rollout,p_target_plan:target}); }
  healthAlerts(){ return this._cdRpc('admin_health_alerts'); }
  metricsHistory(days=30){ return this._cdRpc('admin_metrics_history',{p_days:days}); }
  snapshotMetrics(){ return this._cdRpc('admin_snapshot_metrics'); }
  metricsCached(ttl=60){ return this._cdRpc('admin_metrics_cached',{p_ttl_seconds:ttl}); }
  listActions({limit=25,offset=0,shopId=null}={}){ return this._cdRpc('admin_list_actions',{p_limit:limit,p_offset:offset,p_shop:shopId}); }
  logAction(action,shopId,target,reason,status='done',detail={}){ return this._cdRpc('admin_log_action',{p_action:action,p_shop:shopId,p_target:target,p_reason:reason,p_status:status,p_detail:detail}); }
  listAdminUsers(){ return this._cdRpc('admin_list_admin_users'); }
  upsertAdminUser(userId,email,role,active=true){ return this._cdRpc('admin_upsert_admin_user',{p_user:userId,p_email:email,p_role:role,p_active:active}); }
  pushStatus(){ return this._cdRpc('admin_push_status'); }
  pushLog(limit=20){ return this._cdRpc('admin_push_log',{p_limit:limit}); }
  setVapidPublic(key){ return this._cdRpc('admin_set_vapid_public',{p_key:key}); }
  savePushSubscription(endpoint,keys,ua){ return this._cdRpc('admin_save_push_subscription',{p_endpoint:endpoint,p_keys:keys,p_user_agent:ua}); }
}

window.AdminDB = AdminDB;
