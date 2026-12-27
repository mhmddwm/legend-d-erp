/* LEGEND D ERP — طبقة المصادقة بالواجهة (PF-01.3)
   تُحمَّل أولاً في <head> لكل صفحة محمية. وظائفها:
   1) إن لم يوجد رمز دخول ← تحويل فوري إلى login.html.
   2) تغليف fetch لإضافة Authorization: Bearer تلقائياً لطلبات الـ API.
   3) عند الرد 401 (جلسة منتهية) ← مسح الجلسة والعودة لصفحة الدخول.
   4) عرض اسم المستخدم وزر الخروج في الهيدر، وإخفاء الوحدات غير المسموحة (شكلي فقط —
      الفرض الحقيقي بالخادم). */
(function () {
  'use strict';
  var TOKEN_KEY = 'legend_token';
  var USER_KEY = 'legend_user';
  // نفس منطق script.js: محلياً يشير للباك إند 127.0.0.1:8080، وعند النشر نفس الـ origin.
  var API = (['127.0.0.1', 'localhost'].indexOf(location.hostname) !== -1) ? 'http://127.0.0.1:8080' : '';

  function getToken() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function getUser() { try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch (e) { return null; } }
  function setSession(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    // يستخدمها script.js كاسم "المنشئ" في القيود والمستندات
    localStorage.setItem('legend_current_user', user.full_name || user.email || '');
  }
  function clearSession() {
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
      localStorage.removeItem('legend_current_user');
    } catch (e) { /* ignore */ }
  }
  function toLogin() {
    var next = location.pathname.split('/').pop() + location.search + (/^#\/([\w\-]+|(?:act|view)\/[\w\-]+\/[\w\-.%]+(?:\/print)?)$/.test(location.hash) ? location.hash : '');
    location.replace('login.html?next=' + encodeURIComponent(next));
  }
  function can(module, action) {
    var u = getUser();
    if (!u) return false;
    if (u.role && u.role.code === 'admin') return true;
    var p = (u.permissions || {})[module] || [];
    return p.indexOf(action || 'view') !== -1;
  }
  function logout() { clearSession(); location.replace('login.html'); }

  window.LegendAuth = { API: API, getToken: getToken, getUser: getUser, setSession: setSession,
                        clearSession: clearSession, can: can, logout: logout };

  var isLoginPage = /login\.html$/i.test(location.pathname);
  if (isLoginPage) return;

  if (!getToken()) { toLogin(); return; }
  var _u0 = getUser();
  if (_u0 && _u0.must_change_password) { location.replace('login.html'); return; }

  // ---- تغليف fetch ----
  var origFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var isApi = url.indexOf('/api/') !== -1 &&
      (url.charAt(0) === '/' || url.indexOf(location.origin) === 0 || (API && url.indexOf(API) === 0));
    if (isApi) {
      init = init || {};
      var h = new Headers(init.headers || (typeof input !== 'string' && input.headers) || {});
      if (!h.has('Authorization')) h.set('Authorization', 'Bearer ' + getToken());
      init.headers = h;
    }
    return origFetch(input, init).then(function (res) {
      if (isApi && res.status === 401 && url.indexOf('/api/auth/login') === -1) {
        clearSession(); toLogin();
      }
      if (isApi && res.status === 403 && res.headers.get('X-Must-Change-Password')) {
        location.replace('login.html');
      }
      return res;
    });
  };

  // ---- الهيدر + إخفاء الوحدات ----
  var SUB_TO_MODULE = {
    accountsSub: 'accounts', purchaseSub: 'purchasing', salesSub: 'sales', posSub: 'pos',
    customersSub: 'customers', financeSub: 'finance', assetsSub: 'assets', reportsSub: 'reports',
    inventorySub: 'inventory', printTemplatesSub: 'print_templates', generalSettingsSub: 'general_settings'
  };

  var TAB_MODULES = {"tree":"acc_tree","journal":"acc_journal","entry":"acc_journal","cost":"acc_cost","settings":"acc_settings","tax_settings":"acc_taxes","purchase_request":"pur_request","quotation_request":"pur_rfq","purchase_orders":"pur_orders","goods_receipt":"pur_grn","purchase_invoices":"pur_invoices","purchase_returns":"pur_returns","suppliers":"pur_suppliers","supplier_payments":"pur_payments","purchase_settings":"pur_settings","sales_quote":"sal_quotes","sales_order":"sal_orders","delivery_note":"sal_delivery","sales_invoice_create":"sal_invoices","sales_invoices":"sal_invoices","credit_notes":"sal_invoices","sales_returns":"sal_returns","customer_payments":"sal_payments","sales_settings":"sal_settings","pos_start":"pos_cashier","pos_sessions":"pos_sessions","pos_reports":"pos_reports","pos_settings":"pos_settings","customers":"cus_manage","customer_add":"cus_manage","customer_statement":"cus_statement","ar_aging":"cus_aging","contact_lists":"cus_contacts","customer_settings":"cus_settings","expenses":"fin_expenses","receipts":"fin_receipts","payments":"fin_payments","cash_banks":"fin_banks","payment_methods":"fin_methods","finance_settings":"fin_settings","asset_add":"ast_add","assets_list":"ast_list","items":"inv_items","services":"inv_services","stockmoves":"inv_moves","stocktake":"inv_stocktake","healthcheck":"inv_health","warehouses":"inv_warehouses","prices":"inv_prices","tracking":"inv_tracking","productsettings":"inv_settings","sales_reports":"rep_sales","purchase_reports":"rep_purchase","gl_reports":"rep_gl","customer_reports":"rep_customers","inventory_reports":"rep_inventory","activity_reports":"rep_activity","print_templates":"ptm_print","whatsapp_templates":"ptm_whatsapp","email_templates":"ptm_email","auto_send_rules":"ptm_rules","account_info":"gen_account","account_settings_general":"gen_account","sequence_settings":"gen_sequence","apps_management":"gen_apps","themes_backgrounds":"gen_themes","core_architecture":"gen_core","users_list":"usr_users","roles_permissions":"usr_roles"};
  function hideDenied() {
    var u = getUser(); if (!u || (u.role && u.role.code === 'admin')) return;
    document.querySelectorAll('.nav-dd-item[data-tab]').forEach(function (b) {
      var mod = TAB_MODULES[b.getAttribute('data-tab')];
      if (mod && !can(mod, 'view')) b.style.display = 'none';
    });
    document.querySelectorAll('.nav-item[data-group]').forEach(function (g) {
      var its = g.querySelectorAll('.nav-dd-item[data-tab]'); if (!its.length) return;
      var any = Array.prototype.some.call(its, function (b) { return b.style.display !== 'none'; });
      g.style.display = any ? '' : 'none';
    });
  }
  function decorate() {
    var u = getUser();
    if (!u) return;
    var slot = document.querySelector('header .header-left');
    if (slot && !document.getElementById('legendUserChip')) {
      var chip = document.createElement('div');
      chip.id = 'legendUserChip';
      chip.style.cssText = 'display:flex;align-items:center;gap:10px;color:#fff;font-size:13px;font-family:inherit';
      var name = document.createElement('span');
      name.textContent = (u.full_name || u.email) + (u.role ? ' — ' + u.role.name_ar : '');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'تسجيل الخروج';
      btn.style.cssText = 'background:transparent;color:#fff;border:1px solid rgba(255,255,255,.45);' +
        'border-radius:6px;padding:4px 10px;cursor:pointer;font-family:inherit;font-size:12px';
      btn.onclick = logout;
      chip.appendChild(name); chip.appendChild(btn);
      slot.appendChild(chip);
    }
    hideDenied(); setTimeout(hideDenied, 1500);
    document.querySelectorAll('.erp-module-card[onclick]').forEach(function (card) {
      var m = /toggleERPModule\('(\w+)'\)/.exec(card.getAttribute('onclick') || '');
      var mod = m && SUB_TO_MODULE[m[1]];
      if (mod && !can(mod, 'view')) card.style.display = 'none';
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    decorate();
    // تحديث الصلاحيات من الخادم (قد تتغير دور المستخدم بعد تسجيل دخوله)
    fetch(API + '/api/auth/me').then(function (r) { return r.ok ? r.json() : null; }).then(function (me) {
      if (me) { localStorage.setItem(USER_KEY, JSON.stringify(me)); decorate(); }
    }).catch(function () { /* ignore */ });
  });
})();
