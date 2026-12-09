/* ===== LEGEND D — قفل المستندات حسب تقدّم دورة المشتريات (v1) =====
   الدورة:  طلب شراء ← طلب عرض سعر ← أمر شراء ← استلام البضاعة ← فاتورة
   القاعدة: المستند الذي ارتبط بخطوة لاحقة لا يُحذف ولا يُعدَّل؛ يُنسخ فقط.
     - طلب الشراء   : مقفل إذا ارتبط بطلب عرض سعر أو أمر شراء.
     - طلب عرض السعر: مقفل إذا ارتبط بأمر شراء.
     - أمر الشراء   : مقفل بعد أي استلام (جزئي أو كامل) أو إذا ارتبطت به فاتورة. ويُفرض ذلك في الخادم أيضًا.
   ملاحظة: طلبات الشراء وعروض الأسعار محفوظة في متصفح المستخدم، لذا يُفرض قفلها في الواجهة فقط. */
(function () {
  'use strict';
  var KEYS = { pr: 'purchase_requests', rfq: 'rfq_requests', po: 'purchase_orders_demo' };
  var NAME = { pr: 'طلب الشراء', rfq: 'طلب عرض السعر', po: 'أمر الشراء' };
  var RENDER = { pr: 'renderPurchaseRequestsList', rfq: 'renderRfqList', po: 'renderPurchaseOrders' };
  var CLEAR = { pr: 'clearPrSelection', rfq: 'clearRfqSelection', po: 'clearPoSelection' };
  var DELETE_BTN = { pr: 'deletePurchaseRequestByNumber', rfq: 'deleteRfqByNumber' };
  var serverPOs = [], policy = { purge_enabled: false };
  window.__showCancelledDocs = localStorage.getItem('show_cancelled_docs') === '1';

  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (m) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]; }); };
  var read = function (k) { try { return JSON.parse(localStorage.getItem(k) || '[]') || []; } catch (e) { return []; } };
  var write = function (k, a) { try { localStorage.setItem(k, JSON.stringify(a)); } catch (e) { } };
  var g = function (name) { try { return (0, eval)('typeof ' + name + "!=='undefined'?" + name + ':null'); } catch (e) { return null; } };
  var todayIso = function () { return new Date().toISOString().slice(0, 10); };

  async function refreshServer() { try { serverPOs = await api('GET', '/api/purchase-orders'); } catch (e) { } try { policy = await api('GET', '/api/grn/policy'); } catch (e) { } return serverPOs; }

  /* أوامر الشراء: السجل المحلي + أوامر الخادم (مع مراجع المصدر) دون تكرار */
  function allPOs() {
    var local = read(KEYS.po), have = {}; local.forEach(function (p) { have[String(p.number)] = 1; });
    var extra = serverPOs.filter(function (p) { return !have[p.po_number]; }).map(function (p) { return { number: p.po_number, sourcePR: p.source_pr || '', sourceRFQ: p.source_rfq || '' }; });
    local = local.map(function (p) { var s = serverPOs.filter(function (x) { return x.po_number === String(p.number); })[0]; return s ? Object.assign({}, p, { sourcePR: p.sourcePR || s.source_pr || '', sourceRFQ: p.sourceRFQ || s.source_rfq || '' }) : p; });
    return local.concat(extra);
  }

  /* ---------- سلسلة المستندات اللاحقة ---------- */
  var ACTIVE = function (x) { return String(x.status || '').toLowerCase() !== 'cancelled'; };
  function downstream(type, num) {
    num = String(num);
    var rfqs = read(KEYS.rfq), pos = allPOs(), grns = (g('grns') || []).filter(function (x) { return x.invoice_status !== 'cancelled'; }), invs = (g('invoices') || []).filter(ACTIVE);
    var chain = { rfq: [], po: [], grn: [], inv: [] };
    if (type === 'pr') chain.rfq = rfqs.filter(function (x) { return String(x.prRef) === num; }).map(function (x) { return x.number; });
    var rfqNums = type === 'rfq' ? [num] : chain.rfq;
    if (type === 'pr' || type === 'rfq') {
      chain.po = pos.filter(function (x) { return (type === 'pr' && String(x.sourcePR) === num) || rfqNums.indexOf(String(x.sourceRFQ)) >= 0; }).map(function (x) { return x.number; });
    } else if (type === 'po') chain.po = [num];
    var poSet = chain.po.map(String);
    chain.grn = grns.filter(function (x) { return poSet.indexOf(String(x.po_number)) >= 0; }).map(function (x) { return x.grn_number; });
    chain.inv = invs.filter(function (x) { return chain.grn.indexOf(x.grn_number) >= 0; }).map(function (x) { return x.inv_number; });
    if (type === 'po') chain.po = [];
    return chain;
  }
  /* نص الترتيب العكسي: الأحدث أولًا */
  function reverseSteps(chain) {
    var out = [];
    if (chain.inv.length) out.push('فاتورة ' + chain.inv.join('، '));
    if (chain.grn.length) out.push('استلام ' + chain.grn.join('، '));
    if (chain.po.length) out.push('أمر الشراء ' + chain.po.join('، '));
    if (chain.rfq.length) out.push('عرض السعر ' + chain.rfq.join('، '));
    return out;
  }

  /* ---------- القواعد ---------- */
  function info(type, num) {
    num = String(num);
    var ch = downstream(type, num), res = { locked: false, links: [], reason: '', chain: ch };
    res.links = ch.rfq.concat(ch.po, ch.grn, ch.inv);
    res.locked = type === 'po' ? ch.grn.length > 0 : res.links.length > 0;
    if (res.locked) {
      var steps = reverseSteps(ch);
      res.reason = NAME[type] + ' ' + num + ' مرتبط بمستندات لاحقة، فلا يُحذف الآن. لحذفه امسح بالترتيب العكسي: ' + steps.join(' ← ') + ' ← ثم ' + NAME[type] + '. (أو انسخه فقط.)';
    }
    return res;
  }

  /* ---------- حذف (واحد أو عدة) ---------- */
  async function bulkDelete(type, nums) {
    nums = (nums || []).map(String); if (!nums.length) return { deleted: [], blocked: [] };
    if (type === 'po') await refreshServer();
    var ok = [], blocked = [];
    nums.forEach(function (n) { var i = info(type, n); if (i.locked) blocked.push({ num: n, reason: i.reason }); else ok.push(n); });
    if (ok.length && !confirm('هل تريد حذف ' + ok.length + ' من ' + NAME[type] + ' (' + ok.join('، ') + ')؟')) return { deleted: [], blocked: blocked, cancelled: true };
    var deleted = [];
    for (var k = 0; k < ok.length; k++) {
      var n = ok[k];
      if (type === 'po' && serverPOs.some(function (p) { return p.po_number === n; })) {
        try { await api('DELETE', '/api/purchase-orders/' + encodeURIComponent(n)); } catch (e) { blocked.push({ num: n, reason: e.message }); continue; }
      }
      deleted.push(n);
    }
    if (deleted.length) write(KEYS[type], read(KEYS[type]).filter(function (x) { return deleted.indexOf(String(x.number)) < 0; }));
    if (blocked.length) alert('لم يُحذف:\n' + blocked.map(function (b) { return '• ' + b.num + ': ' + b.reason; }).join('\n'));
    return { deleted: deleted, blocked: blocked };
  }
  function afterChange(type) {
    var c = window[CLEAR[type]]; if (typeof c === 'function') try { c(); } catch (e) { }
    var r = window[RENDER[type]]; if (typeof r === 'function') try { r(); } catch (e) { }
    if (window.__docStatus) try { window.__docStatus.sync(); } catch (e) { }
  }
  async function deleteRow(type, num) { await bulkDelete(type, [num]); afterChange(type); }
  async function deleteSelected(type, nums) { var r = await bulkDelete(type, nums); afterChange(type); return r; }

  /* ---------- نسخ أمر الشراء (حفظ أمر جديد مسودة في الخادم) ---------- */
  function stubFromServer(po) {
    var items = g('items') || [], sup = (g('suppliers') || []).filter(function (s) { return s.code === po.supplier_code; })[0];
    var lines = (po.lines || []).map(function (l) {
      var it = items.filter(function (i) { return i.id === l.item_id; })[0];
      return { productCode: it ? it.code : '', productName: it ? it.name : 'صنف ' + l.item_id, qty: l.qty, unit: it ? (it.unit || '') : '', unitPrice: l.unit_price, discount: 0, taxName: '', taxRate: 0, taxIncluded: 'غير متضمنة', total: l.qty * l.unit_price };
    });
    if (po.details && typeof po.details === 'object') {     // التفاصيل الكاملة محفوظة في الخادم: نفس ما يراه من أنشأ الأمر
      var rich = JSON.parse(JSON.stringify(po.details));
      rich.number = po.po_number; rich.serverSynced = true; rich.sourcePR = po.source_pr || rich.sourcePR || ''; rich.sourceRFQ = po.source_rfq || rich.sourceRFQ || ''; rich.status = rich.status || 'مسودة';
      if (!Array.isArray(rich.lines) || !rich.lines.length) rich.lines = lines;
      return rich;
    }
    return { number: po.po_number, serverSynced: true, sourcePR: po.source_pr || '', sourceRFQ: po.source_rfq || '', supplierName: sup ? sup.name : po.supplier_code, supplierCode: po.supplier_code, date: po.po_date, expectedDelivery: '', status: 'مسودة', currency: 'SAR', paymentTerms: '', deliveryTerms: '', lines: lines, subtotal: po.total, tax: 0, total: po.total, decision: {}, attachments: [], notes: '', createdBy: 'الخادم', createdAt: new Date().toISOString() };
  }
  async function copyPo(num) {
    await refreshServer();
    var srv = serverPOs.filter(function (p) { return p.po_number === String(num); })[0];
    if (!srv) { alert('هذا الأمر غير محفوظ في الخادم، ولا يمكن نسخه. أنشئ أمرًا جديدًا من طلب عرض السعر.'); return; }
    var items = g('items') || [], lines = [];
    for (var i = 0; i < srv.lines.length; i++) {
      var l = srv.lines[i], it = items.filter(function (x) { return x.id === l.item_id; })[0];
      if (!it) { alert('تعذّر النسخ: صنف غير موجود في المنتجات.'); return; }
      lines.push({ item_code: it.code, qty: l.qty, unit_price: l.unit_price });
    }
    var all = read(KEYS.po), src = all.filter(function (x) { return String(x.number) === String(num); })[0] || stubFromServer(srv);
    var rec = JSON.parse(JSON.stringify(src));
    rec.number = ''; rec.serverSynced = true; rec.status = 'مسودة'; rec.date = todayIso(); rec.copiedFrom = String(num);
    rec.sourcePR = ''; rec.sourceRFQ = ''; rec.createdAt = new Date().toISOString(); rec.createdBy = 'نسخة من ' + num;
    var created;
    try { created = await api('POST', '/api/purchase-orders', { po_date: todayIso(), supplier_code: srv.supplier_code, tax_type_code: srv.tax_type_code || null, tax_calc_method: srv.tax_calc_method || 'exclusive', details: rec, lines: lines }); }
    catch (e) { alert('تعذّر نسخ أمر الشراء: ' + e.message); return; }
    rec.number = created.po_number;
    all.unshift(rec); write(KEYS.po, all);
    afterChange('po');
    alert('تم إنشاء ' + created.po_number + ' نسخةً من ' + num + ' (مسودة بانتظار الاعتماد).');
    if (typeof window.openPurchaseOrderByNumber === 'function') window.openPurchaseOrderByNumber(created.po_number);
  }

  /* ---------- الحذف النهائي للملغى (بيئة تجربة) + إظهار/إخفاء الملغاة ---------- */
  async function purge(kind, num) {
    var word = 'حذف نهائي', what = kind === 'inv' ? 'الفاتورة' : 'الاستلام';
    var typed = prompt('⚠ حذف نهائي للمستند الملغى ' + num + ' (' + what + '): لا يمكن التراجع عنه، ويُحذف معه قيده الملغى.\nاكتب «' + word + '» للتأكيد:');
    if (typed === null) return; if (typed.trim() !== word) { alert('لم يُنفَّذ: النص المكتوب غير مطابق.'); return; }
    try { await api('DELETE', (kind === 'inv' ? '/api/purchase-invoices/' : '/api/grn/') + encodeURIComponent(num) + '/purge'); }
    catch (e) { alert('تعذّر الحذف النهائي: ' + e.message); return; }
    if (typeof window.loadAll === 'function') await window.loadAll();
    if (typeof window.renderInvoices === 'function') window.renderInvoices();
    if (typeof window.renderGRNs === 'function') window.renderGRNs();
  }
  function toggleHtml(n, id) { return (id === 'toggleCancelledGrn' ? '<button type="button" class="ds-btn" style="margin-inline-start:12px" title="أذون رصيد افتتاحي بقيت بعد حذف منتجاتها" onclick="DocLocks.checkOrphans()">🧹 فحص بقايا الأرصدة الافتتاحية</button>' : '') + '<label class="ds-toggle" id="' + id + '"><input type="checkbox" ' + (window.__showCancelledDocs ? 'checked' : '') + ' onchange="DocLocks.setShowCancelled(this.checked)"> إظهار الملغاة' + (n ? ' (' + n + ')' : '') + '</label>'; }
  function setShowCancelled(v) {
    window.__showCancelledDocs = !!v; localStorage.setItem('show_cancelled_docs', v ? '1' : '0');
    if (typeof window.renderInvoices === 'function') window.renderInvoices();
    if (typeof window.renderGRNs === 'function') window.renderGRNs();
  }
  function decorate(kind) {
    var searchId = kind === 'inv' ? 'pinvSearch' : 'grnSearch', toggleId = kind === 'inv' ? 'toggleCancelledInv' : 'toggleCancelledGrn';
    var list = kind === 'inv' ? (g('invoices') || []) : (g('grns') || []);
    var n = list.filter(function (x) { return (kind === 'inv' ? x.status : x.invoice_status) === 'cancelled'; }).length;
    var search = document.getElementById(searchId); if (!search) return;
    var old = document.getElementById(toggleId), host = search.parentElement;
    var html = toggleHtml(n, toggleId);
    if (old) old.outerHTML = html; else host.insertAdjacentHTML('afterend', html);
    if (kind === 'inv' && policy.purge_enabled && window.__showCancelledDocs) {      // زر الحذف النهائي في صفوف الفواتير الملغاة
      document.querySelectorAll('#pinvBody tr').forEach(function (tr) {
        var m = /openPurchaseInvoiceView\('([^']+)'\)/.exec(tr.getAttribute('onclick') || ''); if (!m) return;
        var inv = list.filter(function (x) { return x.inv_number === m[1]; })[0];
        var cell = tr.querySelector('td:last-child'); if (inv && inv.status === 'cancelled' && cell && !cell.querySelector('.ds-purge'))
          cell.insertAdjacentHTML('beforeend', ' <span class="ds-purge" onclick="event.stopPropagation()">' + btn('danger', ICON.trash, 'حذف نهائي', 'حذف نهائي (بيئة تجربة)', 'DocLocks.purge(\'inv\',\'' + esc(inv.inv_number) + '\')') + '</span>');
      });
    }
  }
  function hookLists() {
    ['renderInvoices:inv', 'renderGRNs:grn'].forEach(function (pair) {
      var name = pair.split(':')[0], kind = pair.split(':')[1], f = window[name];
      if (typeof f === 'function' && !f.__cx) {
        window[name] = function () { var r = f.apply(this, arguments); try { decorate(kind); } catch (e) { } return r; };
        window[name].__cx = true;
      }
    });
  }

  /* ---------- أزرار الصفوف ---------- */
  var ICON = {
    eye: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    copy: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
    trash: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg>',
    lock: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
    send: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>',
    route: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="5" cy="6" r="2"/><circle cx="19" cy="12" r="2"/><circle cx="5" cy="18" r="2"/><path d="M7 6h4a4 4 0 0 1 4 4M7 18h4a4 4 0 0 0 4-4"/></svg>',
    undo: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/></svg>'
  };
  var OPEN = { pr: 'openPurchaseRequestByNumber', rfq: 'openRfqByNumber', po: 'openPurchaseOrderByNumber' };
  var btn = function (cls, icon, label, title, onclick, disabled) {
    return '<button type="button" class="ds-btn ' + cls + '"' + (disabled ? ' disabled' : '') + ' title="' + esc(title || label) + '"' + (onclick ? ' onclick="' + onclick + '"' : '') + '>' + icon + (label ? '<span>' + label + '</span>' : '') + '</button>';
  };
  function rowActions(type, num) {
    var n = esc(num), i = info(type, num), h = [];
    h.push(btn('view', ICON.eye, 'عرض', 'عرض ' + NAME[type], OPEN[type] + '(\'' + n + '\')'));
    h.push(btn('icon', ICON.route, '', 'مسار المستند (السلسلة الكاملة)', 'DocTrace.open(\'' + type + '\',\'' + n + '\')'));
    if (type === 'pr' && !i.locked) h.push(btn('send', ICON.send, 'إلى عرض سعر', 'تحويل إلى طلب عرض سعر', 'window.sendPurchaseRequestToRFQ(\'' + n + '\')'));
    h.push(btn('icon', ICON.copy, '', 'نسخ كمسودة جديدة', 'DocLocks.copy(\'' + type + '\',\'' + n + '\')'));
    if (i.locked) h.push(btn('icon locked', ICON.lock, '', i.reason, null, true));
    else h.push(btn('icon danger', ICON.trash, '', 'حذف', 'DocLocks.deleteRow(\'' + type + '\',\'' + n + '\')'));
    return '<div class="ds-actions">' + h.join('') + '</div>';
  }

  /* ---------- إلغاء الاستلام (الحلقة بين الفاتورة وأمر الشراء) ---------- */
  function grnActions(grn) {
    var st = grn.invoice_status, n = esc(grn.grn_number);
    var trace = btn('icon', ICON.route, '', 'مسار المستند (السلسلة الكاملة)', 'DocTrace.open(\'grn\',\'' + n + '\')');
    if (st === 'cancelled') return '<div class="ds-actions">' + trace + '<span class="ds-muted">ملغي</span>' + (policy.purge_enabled ? btn('danger', ICON.trash, 'حذف نهائي', 'حذف نهائي (بيئة تجربة)', 'DocLocks.purge(\'grn\',\'' + n + '\')') : '') + '</div>';
    if (st === 'opening') return '<div class="ds-actions">' + trace + btn('danger', ICON.trash, 'حذف الإذن وأصنافه', 'يحذف إذن الرصيد الافتتاحي مع كل أصنافه ومبلغها من القيد ورصيد المخزون', 'DocLocks.deleteOpening(\'' + n + '\')') + '</div>';
    if (st === 'invoiced') {
      var inv = (g('invoices') || []).filter(function (x) { return x.grn_number === grn.grn_number && ACTIVE(x); })[0];
      return '<div class="ds-actions">' + trace + btn('locked', ICON.lock, 'مفوتر', 'مرتبط بفاتورة' + (inv ? ' ' + inv.inv_number : '') + '. ألغِ الفاتورة أولًا ثم يمكن إلغاء الاستلام.', null, true) + '</div>';
    }
    return '<div class="ds-actions">' + trace + btn('danger', ICON.undo, 'إلغاء الاستلام', 'يعكس المخزون والتكلفة والقيد المحاسبي', 'DocLocks.cancelGrn(\'' + n + '\')') + '</div>';
  }
  async function deleteOpening(num) {
    var pv;
    try { pv = await api('GET', '/api/items/opening-receipts/' + encodeURIComponent(num) + '/delete-preview'); }
    catch (e) { alert('تعذّر فحص الإذن: ' + e.message); return; }
    if (!pv.can_delete) { alert(pv.message); return; }
    if (!confirm(pv.message + '\n\nلا يمكن التراجع عن هذا الحذف.')) return;
    try { await api('DELETE', '/api/items/opening-receipts/' + encodeURIComponent(num) + '?confirm=true'); }
    catch (e) { alert('تعذّر الحذف: ' + e.message); return; }
    if (typeof window.loadAll === 'function') await window.loadAll();
    if (typeof window.renderGRNs === 'function') window.renderGRNs();
    alert('تم حذف الإذن ' + num + ' مع أصنافه.');
  }
  async function checkOrphans() {
    var rep;
    try { rep = await api('GET', '/api/items/opening-orphans'); } catch (e) { alert('تعذّر الفحص: ' + e.message); return; }
    var r = rep.receipts_without_items || [], en = rep.entries_without_receipt || [];
    if (!r.length && !en.length) { alert('✅ لا توجد بقايا: كل أذون الرصيد الافتتاحي لها أصناف وقيودها مرتبطة.'); return; }
    var msg = '';
    if (r.length) msg += 'أذون رصيد افتتاحي بلا أصناف (' + r.length + '): ' + r.map(function (x) { return x.grn_number + ' (' + Number(x.total).toFixed(2) + ')'; }).join('، ') + '\n';
    if (en.length) msg += '\nقيود افتتاحية بلا إذن (' + en.length + ') — تُراجَع يدويًا من شاشة القيود ولا تُحذف تلقائيًا: ' + en.map(function (x) { return '#' + x.id + ' (' + Number(x.total).toFixed(2) + ')'; }).join('، ') + '\n';
    if (!r.length) { alert(msg); return; }
    if (!confirm(msg + '\nحذف الأذون الفارغة مع أثرها على القيد الافتتاحي الآن؟')) return;
    var res;
    try { res = await api('POST', '/api/items/opening-orphans/cleanup'); }
    catch (e) { alert('تعذّر التنظيف: ' + e.message); return; }
    if (typeof window.loadAll === 'function') await window.loadAll();
    if (typeof window.renderGRNs === 'function') window.renderGRNs();
    alert('تم حذف ' + res.removed.length + ' إذن فارغ.' + (res.entries_without_receipt.length ? ' لا تزال ' + res.entries_without_receipt.length + ' قيود افتتاحية بلا إذن تحتاج مراجعة يدوية.' : ''));
  }
  async function cancelGrn(num) {
    if (!confirm('إلغاء الاستلام ' + num + '؟\nسيُعكس أثره على المخزون والتكلفة المتوسطة والقيد المحاسبي، ويعود أمر الشراء المرتبط به إلى حالته قبل الاستلام.')) return;
    try { await api('POST', '/api/grn/' + encodeURIComponent(num) + '/cancel', {}); }
    catch (e) { alert('تعذّر إلغاء الاستلام: ' + e.message); return; }
    if (typeof window.loadAll === 'function') await window.loadAll();
    await refreshServer();
    afterChange('po');
    if (typeof window.renderGRNs === 'function') window.renderGRNs();
    if (window.__docStatus) window.__docStatus.sync();
    alert('تم إلغاء الاستلام ' + num + '. يمكنك الآن حذف أمر الشراء إن لم يكن له استلام آخر.');
  }
  function copy(type, num) {
    if (type === 'po') return copyPo(num);
    var fn = type === 'pr' ? window.copyPurchaseRequestByNumber : window.copyRfqByNumber;
    if (typeof fn === 'function') return fn(num);
  }
  /* منع الحفظ/التعديل: يرجع true إن كان مقفلًا (ويعرض السبب) */
  function blockIfLocked(type, num, msgEl) {
    if (!num) return false; var i = info(type, num); if (!i.locked) return false;
    if (msgEl && msgEl.style) { msgEl.style.color = '#b91c1c'; msgEl.textContent = '🔒 ' + i.reason; } else alert(i.reason);
    return true;
  }

  var css = document.createElement('style');
  css.textContent = '.ds-actions{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}'
    + '.ds-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 12px;border:1px solid #d3dcea;border-radius:9px;background:#fff;color:#1e3a5f;font:600 12.5px inherit;font-family:inherit;cursor:pointer;transition:background .15s,border-color .15s,color .15s;line-height:1}'
    + '.ds-btn:hover:not(:disabled){background:#f0f5fc;border-color:#9db8dd}.ds-btn.icon{width:32px;padding:0}'
    + '.ds-btn.view{background:#0f3768;border-color:#0f3768;color:#fff}.ds-btn.view:hover:not(:disabled){background:#14478a;border-color:#14478a}'
    + '.ds-btn.send{color:#0f5132;border-color:#b7dfc7;background:#f3fbf6}.ds-btn.send:hover:not(:disabled){background:#e3f6ea;border-color:#86c9a3}'
    + '.ds-btn.danger{color:#b42318;border-color:#f1c4bf;background:#fff}.ds-btn.danger:hover:not(:disabled){background:#fdeeed;border-color:#e59a92}'
    + '.ds-btn.locked{background:#f3f5f8;border-style:dashed;border-color:#cdd5e0;color:#8795a8;cursor:not-allowed}'
    + '.ds-muted{color:#94a3b8;font-size:12.5px}.ds-toggle{display:inline-flex;align-items:center;gap:6px;margin-inline-start:12px;font-size:12.5px;color:#475569;font-weight:600;cursor:pointer}'
    + 'td:has(>.ds-actions){width:1%}';
  document.head.appendChild(css);

  window.DocLocks = { checkOrphans: checkOrphans, deleteOpening: deleteOpening, policy: function () { return policy; }, info: info, purge: purge, setShowCancelled: setShowCancelled, rowActions: rowActions, grnActions: grnActions, cancelGrn: cancelGrn, deleteRow: deleteRow, deleteSelected: deleteSelected, copy: copy, copyPo: copyPo, blockIfLocked: blockIfLocked, refreshServer: refreshServer, stubFromServer: stubFromServer, setServerPOs: function (a) { serverPOs = a || []; } };
  function init() { hookLists(); refreshServer().then(function () { try { if (typeof window.renderInvoices === 'function') window.renderInvoices(); if (typeof window.renderGRNs === 'function') window.renderGRNs(); } catch (e) { } }); }
  document.addEventListener('DOMContentLoaded', function () { setTimeout(init, 600); });
  if (document.readyState !== 'loading') setTimeout(init, 600);
})();
