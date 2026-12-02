/* ===== LEGEND D — حالة المستندات عبر دورة المشتريات (v1) =====
   طلب شراء ← طلب عرض سعر ← أمر شراء ← استلام ← فاتورة.
   الحالة المعروضة في قوائم المستندات المحفوظة تتبع تقدّم الدورة فعليًا:
     أمر الشراء : مسودة / معتمد / مستلم جزئيًا / مستلم بالكامل / مفوتر   (من الخادم + الاستلامات + الفواتير)
     عرض السعر  : مسودة / مرسل / ردود واردة n/m / أمر شراء PO-… (الحالة)
     طلب الشراء : مسودة / تم التحويل إلى عرض سعر / أمر شراء (الحالة)
   + شريط في أعلى كل شاشة يوصلك للقائمة المحفوظة ويعرض عدد المستندات.
   ملاحظة: طلبات الشراء وعروض الأسعار ما زالت محفوظة في متصفح المستخدم نفسه (وليس الخادم). */
(function () {
  'use strict';
  var KEYS = { pr: 'purchase_requests', rfq: 'rfq_requests', po: 'purchase_orders_demo' };
  var PO_AR = { draft: 'مسودة', approved: 'معتمد', partial: 'مستلم جزئيًا', received: 'مستلم بالكامل' };
  var g = function (name) { try { return (0, eval)('typeof ' + name + "!=='undefined'?" + name + ':null'); } catch (e) { return null; } };
  var read = function (k) { try { return JSON.parse(localStorage.getItem(k) || '[]') || []; } catch (e) { return []; } };
  var write = function (k, a) { try { localStorage.setItem(k, JSON.stringify(a)); } catch (e) { } };
  var serverPOs = [], running = false;

  /* ---- اشتقاق الحالات (دوال نقية على البيانات) ---- */
  function poLabel(po, grns, invoices) {
    if (!po) return null;
    var mine = (grns || []).filter(function (x) { return x.po_number === po.po_number && x.invoice_status !== 'cancelled'; });
    var invd = new Set((invoices || []).map(function (i) { return i.grn_number; }));
    if (po.status === 'received' && mine.length && mine.every(function (x) { return x.invoice_status === 'invoiced' || invd.has(x.grn_number); })) return 'مفوتر';
    return PO_AR[po.status] || po.status;
  }
  function derive(prs, rfqs, localPOs, serverList, grns, invoices) {
    var srv = {}; (serverList || []).forEach(function (p) { srv[p.po_number] = p; });
    var changes = { pr: 0, rfq: 0, po: 0 };
    localPOs.forEach(function (p) {                                  // أمر الشراء
      var lab = poLabel(srv[p.number], grns, invoices);
      if (lab && p.status !== lab) { p.status = lab; changes.po++; }
    });
    var poBy = function (field, num) { return localPOs.filter(function (p) { return String(p[field]) === String(num); }).pop(); };
    rfqs.forEach(function (r) {                                      // عرض السعر
      var po = poBy('sourceRFQ', r.number), sups = (r.suppliers || []).filter(function (s) { return s.supplierName; }), lab = null;
      if (po) lab = 'أمر شراء ' + po.number + ' (' + po.status + ')';
      else {
        var replied = sups.filter(function (s) { return s.reply === 'تم الرد' || s.status === 'تم الرد'; }).length;
        if (replied) lab = 'ردود واردة ' + replied + '/' + sups.length;
        else if (sups.some(function (s) { return s.status === 'مرسل'; })) lab = 'مرسل';
      }
      if (lab && r.status !== lab) { r.status = lab; changes.rfq++; }
    });
    prs.forEach(function (r) {                                       // طلب الشراء
      var po = poBy('sourcePR', r.number), lab = null;
      if (po) lab = po.status === 'مسودة' ? 'تم إنشاء أمر شراء' : 'أمر شراء ' + po.status;
      else if (rfqs.some(function (x) { return String(x.prRef) === String(r.number); })) lab = 'تم التحويل إلى عرض سعر';
      else if (r.status && r.status !== 'مسودة' && (r.status === 'تم التحويل إلى عرض سعر' || r.status === 'تم إنشاء أمر شراء' || String(r.status).indexOf('أمر شراء') === 0)) lab = 'مسودة';   // لم يعد مرتبطًا بأي مستند لاحق
      if (lab && r.status !== lab) { r.status = lab; changes.pr++; }
    });
    return changes;
  }

  async function sync() {
    if (running) return; running = true;
    try {
      try { serverPOs = await api('GET', '/api/purchase-orders'); } catch (e) { }
      if (window.DocLocks) window.DocLocks.setServerPOs(serverPOs);
      var prs = read(KEYS.pr), rfqs = read(KEYS.rfq), pos = read(KEYS.po);
      var have = {}; pos.forEach(function (p) { have[String(p.number)] = 1; });
      var added = 0;   // أوامر موجودة في الخادم وغير موجودة في هذا المتصفح (أُنشئت من جهاز آخر)
      if (window.DocLocks) (serverPOs || []).forEach(function (sp) { if (!have[sp.po_number]) { pos.unshift(window.DocLocks.stubFromServer(sp)); added++; } });
      var c = derive(prs, rfqs, pos, serverPOs, g('grns') || [], g('invoices') || []);
      c.po += added;
      if (c.pr) write(KEYS.pr, prs); if (c.rfq) write(KEYS.rfq, rfqs); if (c.po) write(KEYS.po, pos);
      if (c.pr && typeof window.renderPurchaseRequestsList === 'function') try { window.renderPurchaseRequestsList(); } catch (e) { }
      if (c.rfq && typeof window.renderRfqList === 'function') try { window.renderRfqList(); } catch (e) { }
      if (c.po && typeof window.renderPurchaseOrders === 'function') try { window.renderPurchaseOrders(); } catch (e) { }
      bars();
    } finally { running = false; }
  }

  /* ---- شريط الوصول للقائمة المحفوظة ---- */
  var SCREENS = [
    { id: 'pr', panel: 'panel-purchase_request', head: '.pr-header-card', list: '#prSavedRequestsCard', label: 'طلبات الشراء المحفوظة', key: KEYS.pr },
    { id: 'rfq', panel: 'panel-quotation_request', head: '.rfq-header-card', list: null, label: 'طلبات عروض الأسعار المحفوظة', key: KEYS.rfq },
    { id: 'po', panel: 'panel-purchase_orders', head: '.po-header-card, .po-page > .formcard', list: '#poSavedBody', label: 'أوامر الشراء المحفوظة', key: KEYS.po }
  ];
  function bars() {
    SCREENS.forEach(function (s) {
      var panel = document.getElementById(s.panel); if (!panel) return;
      var bar = document.getElementById('docBar_' + s.id);
      var all = read(s.key), by = {};
      all.forEach(function (r) { var k = r.status || 'مسودة'; by[k] = (by[k] || 0) + 1; });
      var chips = Object.keys(by).map(function (k) { return '<span class="ds-chip">' + k.replace(/[&<>"]/g, '') + ' · ' + by[k] + '</span>'; }).join('');
      var html = '<div><b>📋 ' + s.label + ':</b> ' + all.length + ' ' + (all.length ? chips : '<small>لا يوجد حتى الآن</small>') + '</div><button class="btn secondary" onclick="docBarGo(\'' + s.id + '\')">عرض القائمة ⬇</button>';
      if (!bar) {
        var head = panel.querySelector(s.head.split(',')[0].trim()) || panel.querySelector('.formcard'); if (!head) return;
        head.insertAdjacentHTML('afterend', '<div class="ds-bar" id="docBar_' + s.id + '"></div>'); bar = document.getElementById('docBar_' + s.id);
      }
      bar.innerHTML = html;
    });
  }
  window.docBarGo = function (id) {
    var s = SCREENS.filter(function (x) { return x.id === id; })[0];
    var el = s && s.list ? document.querySelector(s.list) : document.getElementById('rfqSavedBody');
    if (el) setTimeout(function () { (el.closest('.formcard') || el).scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 0);
  };

  var css = document.createElement('style');
  css.textContent = '.ds-bar{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin:10px 0;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:8px 14px;font-size:13px}.ds-chip{display:inline-block;margin-inline-start:6px;background:#e0ecff;color:#0f3768;border-radius:999px;padding:1px 10px;font-weight:600;font-size:12px}';
  document.head.appendChild(css);

  function hook() {
    var f = window.activateTab;
    if (typeof f === 'function' && !f.__ds) {
      window.activateTab = function (t) { var r = f.apply(this, arguments); if (t === 'purchase_request' || t === 'quotation_request' || t === 'purchase_orders') setTimeout(sync, 150); return r; };
      window.activateTab.__ds = true;
    }
    sync();
  }
  document.addEventListener('DOMContentLoaded', function () { setTimeout(hook, 700); });
  if (document.readyState !== 'loading') setTimeout(hook, 700);
  window.__docStatus = { derive: derive, poLabel: poLabel, sync: sync };
})();
