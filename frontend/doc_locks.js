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
  var serverPOs = [];

  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (m) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]; }); };
  var read = function (k) { try { return JSON.parse(localStorage.getItem(k) || '[]') || []; } catch (e) { return []; } };
  var write = function (k, a) { try { localStorage.setItem(k, JSON.stringify(a)); } catch (e) { } };
  var g = function (name) { try { return (0, eval)('typeof ' + name + "!=='undefined'?" + name + ':null'); } catch (e) { return null; } };
  var todayIso = function () { return new Date().toISOString().slice(0, 10); };

  async function refreshServer() { try { serverPOs = await api('GET', '/api/purchase-orders'); } catch (e) { } return serverPOs; }

  /* ---------- القواعد ---------- */
  function info(type, num) {
    num = String(num);
    var res = { locked: false, links: [], reason: '' };
    if (type === 'pr') {
      var viaRfq = read(KEYS.rfq).filter(function (x) { return String(x.prRef) === num; }).map(function (x) { return x.number; });
      var viaPo = read(KEYS.po).filter(function (x) { return String(x.sourcePR) === num; }).map(function (x) { return x.number; });
      res.links = viaRfq.concat(viaPo);
      if (res.links.length) { res.locked = true; res.reason = NAME.pr + ' ' + num + ' مرتبط بـ ' + res.links.join('، ') + ' ولا يمكن حذفه أو تعديله. يمكنك نسخه فقط.'; }
    } else if (type === 'rfq') {
      res.links = read(KEYS.po).filter(function (x) { return String(x.sourceRFQ) === num; }).map(function (x) { return x.number; });
      if (res.links.length) { res.locked = true; res.reason = NAME.rfq + ' ' + num + ' مرتبط بأمر الشراء ' + res.links.join('، ') + ' ولا يمكن حذفه أو تعديله. يمكنك نسخه فقط.'; }
    } else if (type === 'po') {
      var srv = serverPOs.filter(function (p) { return p.po_number === num; })[0];
      var grns = (g('grns') || []).filter(function (x) { return x.po_number === num; }).map(function (x) { return x.grn_number; });
      res.links = grns;
      if (grns.length || (srv && (srv.status === 'partial' || srv.status === 'received'))) {
        res.locked = true; res.reason = NAME.po + ' ' + num + ' تم الاستلام عليه' + (grns.length ? ' (' + grns.join('، ') + ')' : '') + ' ولا يمكن حذفه أو تعديله. يمكنك نسخه فقط.';
      }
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
    return { number: po.po_number, serverSynced: true, sourcePR: '', sourceRFQ: '', supplierName: sup ? sup.name : po.supplier_code, supplierCode: po.supplier_code, date: po.po_date, expectedDelivery: '', status: 'مسودة', currency: 'SAR', paymentTerms: '', deliveryTerms: '', lines: lines, subtotal: po.total, tax: 0, total: po.total, decision: {}, attachments: [], notes: '', createdBy: 'الخادم', createdAt: new Date().toISOString() };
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
    var created;
    try { created = await api('POST', '/api/purchase-orders', { po_date: todayIso(), supplier_code: srv.supplier_code, tax_type_code: srv.tax_type_code || null, tax_calc_method: srv.tax_calc_method || 'exclusive', lines: lines }); }
    catch (e) { alert('تعذّر نسخ أمر الشراء: ' + e.message); return; }
    var all = read(KEYS.po), src = all.filter(function (x) { return String(x.number) === String(num); })[0] || stubFromServer(srv);
    var rec = JSON.parse(JSON.stringify(src));
    rec.number = created.po_number; rec.serverSynced = true; rec.status = 'مسودة'; rec.date = todayIso(); rec.copiedFrom = String(num);
    rec.sourcePR = ''; rec.sourceRFQ = ''; rec.createdAt = new Date().toISOString(); rec.createdBy = 'نسخة من ' + num;
    all.unshift(rec); write(KEYS.po, all);
    afterChange('po');
    alert('تم إنشاء ' + created.po_number + ' نسخةً من ' + num + ' (مسودة بانتظار الاعتماد).');
    if (typeof window.openPurchaseOrderByNumber === 'function') window.openPurchaseOrderByNumber(created.po_number);
  }

  /* ---------- أزرار الصفوف ---------- */
  function rowActions(type, num) {
    var n = esc(num), i = info(type, num);
    var copy = '<button class="ds-copy" onclick="DocLocks.copy(\'' + type + '\',\'' + n + '\')">نسخ</button>';
    if (i.locked) return '<button class="ds-lock" disabled title="' + esc(i.reason) + '">🔒 مقفل</button>' + copy;
    return '<button onclick="DocLocks.deleteRow(\'' + type + '\',\'' + n + '\')">حذف</button>' + copy;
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
  css.textContent = '.ds-lock{opacity:.75;cursor:not-allowed!important;background:#f1f5f9!important;color:#64748b!important}.ds-copy{margin-inline-start:4px}';
  document.head.appendChild(css);

  window.DocLocks = { info: info, rowActions: rowActions, deleteRow: deleteRow, deleteSelected: deleteSelected, copy: copy, copyPo: copyPo, blockIfLocked: blockIfLocked, refreshServer: refreshServer, stubFromServer: stubFromServer, setServerPOs: function (a) { serverPOs = a || []; } };
  document.addEventListener('DOMContentLoaded', function () { setTimeout(refreshServer, 600); });
  if (document.readyState !== 'loading') setTimeout(refreshServer, 600);
})();
