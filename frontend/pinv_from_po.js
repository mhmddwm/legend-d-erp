/* ===== LEGEND D — فاتورة المشتريات المرتبطة بأمر الشراء (v1) =====
   1) لوحة «استلامات بانتظار الفوترة» أعلى شاشة الفواتير: زر واحد يفتح الفاتورة وقد عُبّئت من الاستلام.
   2) عند اختيار استلام مرتبط بأمر شراء: يعرض النموذج بيانات الأمر والمورد، وجدول مطابقة
      (المطلوب في الأمر ↔ المستلم ↔ سعر الأمر ↔ سعر الفاتورة) بوحدة الطلب (كرتون)، مع تنبيهات
      الزيادة والصنف الخارج عن الأمر وفرق السعر.
   الاستلامات المباشرة/الافتتاحية تبقى بالسلوك الأصلي. لا تغيير في منطق الترحيل أو الحسابات. */
(function () {
  'use strict';
  var EPS = 1e-6, PRICE_TOL = 0.005; // فرق السعر المسموح به قبل التنبيه (0.5%)
  var cachePOs = [];

  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (m) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]; }); };
  var fmt = function (n, d) { return isFinite(n) ? Number(n).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: d == null ? 2 : d }) : '-'; };
  var g = function (name) { try { return (0, eval)('typeof ' + name + "!=='undefined'?" + name + ':null'); } catch (e) { return null; } };
  var $ = function (id) { return document.getElementById(id); };
  var items = function () { return g('items') || []; };
  var grns = function () { return g('grns') || []; };
  var supplierOf = function (code) { return (g('suppliers') || []).find(function (s) { return s.code === code; }) || null; };

  function bestUnit(it, qty, line) {
    try { if (window.__poFlow && it) return window.__poFlow.bestUnit(it, qty, line); } catch (e) { }
    return { value: (it && it.unit) || '', label: (it && it.unit) || '', f: 1 };
  }
  async function fetchPOs() {
    try { cachePOs = await api('GET', '/api/purchase-orders'); } catch (e) { }
    return cachePOs;
  }
  function pendingGrns() {
    var invoiced = new Set((g('invoices') || []).map(function (i) { return i.grn_number; }));
    return grns().filter(function (x) { return x.invoice_status !== 'invoiced' && x.invoice_status !== 'opening' && x.invoice_status !== 'cancelled' && !invoiced.has(x.grn_number); })
      .sort(function (a, b) { return (b.po_number ? 1 : 0) - (a.po_number ? 1 : 0) || String(b.grn_date).localeCompare(String(a.grn_date)); });
  }

  /* ---------- ضريبة أمر الشراء ---------- */
  var lastTaxGrn = '';
  function localPo(num) { try { return (JSON.parse(localStorage.getItem('purchase_orders_demo') || '[]') || []).find(function (p) { return String(p.number) === String(num); }) || null; } catch (e) { return null; } }
  function resolvePoTax(po, grn) {
    var types = g('taxTypes') || [];
    if (po && po.tax_type_code) { var t = types.find(function (x) { return x.code === po.tax_type_code; }); if (t) return { type: t, rate: Number(t.rate) || 0 }; }
    var lp = localPo(grn.po_number), rate = 0;   // أوامر أُنشئت قبل حفظ الضريبة في الخادم
    if (lp) { rate = Number((lp.lines || []).map(function (l) { return Number(l.taxRate) || 0; }).find(function (r) { return r > 0; }) || 0); if (!rate && Number(lp.tax) > 0 && Number(lp.subtotal) > 0) rate = Math.round(Number(lp.tax) / Number(lp.subtotal) * 10000) / 100; }
    if (rate > 0) {
      var m = types.find(function (x) { return Number(x.rate) === rate && /القيمة|VAT/i.test((x.name_ar || '') + ' ' + x.code); }) || types.find(function (x) { return Number(x.rate) === rate; });
      return { type: m || null, rate: rate };
    }
    return { type: null, rate: 0 };
  }

  /* ---------- مطابقة فاتورة المورد الورقية (مطابقة ثلاثية) ---------- */
  function ensureMatchBox() {
    var b = $('pinvMatchBox'); if (b) return b;
    var wrap = $('pinvLinesWrap'); if (!wrap) return null;
    wrap.insertAdjacentHTML('afterend', '<div id="pinvMatchBox" class="pf-match"><div class="pf-match-row"><label>إجمالي فاتورة المورد الورقية (للمطابقة)'
      + '<input type="number" step="any" min="0" id="pinvSupplierTotal" oninput="PinvMatch.update()" placeholder="اتركه فارغًا إن لم تتوفر"></label><div id="pinvMatchState" class="pf-match-state"></div></div>'
      + '<div id="pinvMatchReasonWrap" style="display:none"><label>سبب الفرق (مطلوب لاعتماد الفرق)<textarea id="pinvMatchReason" rows="2" placeholder="مثال: أضاف المورد رسوم نقل لم تكن في الأمر"></textarea></label></div></div>');
    setTimeout(updateMatch, 0);
    return $('pinvMatchBox');
  }
  function systemTotal() { var t = ($('pinvTotal') || {}).textContent || ''; var n = parseFloat(t.replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : 0; }
  function updateMatch() {
    if (!ensureMatchBox()) return;
    var inp = $('pinvSupplierTotal'), st = $('pinvMatchState'), rw = $('pinvMatchReasonWrap');
    if (inp.value === '') { st.className = 'pf-match-state'; st.textContent = '⚪ لم يُدخل: تُرحَّل الفاتورة «غير مطابَقة» بفاتورة المورد'; rw.style.display = 'none'; return; }
    var pol = (window.DocLocks && window.DocLocks.policy && window.DocLocks.policy()) || {}, tol = pol.invoice_match_tolerance_pct != null ? pol.invoice_match_tolerance_pct : 0.5;
    var sys = systemTotal(), sup = Number(inp.value), diff = Math.round((sup - sys) * 100) / 100, allowed = Math.max(0.05, Math.abs(sys) * tol / 100);
    if (Math.abs(diff) <= allowed + 1e-6) { st.className = 'pf-match-state ok'; st.textContent = '✅ مطابقة: إجمالي النظام ' + fmt(sys) + ' (الفرق ' + fmt(diff) + ' ضمن المسموح)'; rw.style.display = 'none'; }
    else {
      st.className = 'pf-match-state bad';
      st.textContent = '⚠ فرق ' + (diff > 0 ? '+' : '') + fmt(diff) + ' عن إجمالي النظام ' + fmt(sys) + (pol.can_approve_exceptions ? ' — اكتب سبب الفرق ليُعتمد' : ' — اعتماد الفرق يتطلب صلاحية «اعتماد» على المشتريات');
      rw.style.display = '';
    }
  }
  window.PinvMatch = { update: updateMatch };

  /* ---------- 1) لوحة الاستلامات بانتظار الفوترة ---------- */
  function pendingBox() {
    var b = $('pinvPending'); if (b) return b;
    var main = document.querySelector('#panel-purchase_invoices .pinv-list-main'); if (!main) return null;
    main.insertAdjacentHTML('beforebegin', '<div class="formcard rfq-card" id="pinvPending" style="margin-top:14px"></div>');
    return $('pinvPending');
  }
  function renderPending() {
    var b = pendingBox(); if (!b) return;
    var list = pendingGrns();
    if (!list.length) { b.style.display = 'none'; return; }
    b.style.display = '';
    b.innerHTML = '<div class="rfq-section-head"><h3>🧾 استلامات بانتظار الفوترة</h3><small>' + list.length + ' استلام — اضغط «إنشاء فاتورة» لتُعبَّأ بيانات المورد والأصناف والكميات تلقائيًا</small></div>'
      + '<div class="scrollx"><table class="grid"><thead><tr><th>الاستلام</th><th>أمر الشراء</th><th>المورد</th><th>التاريخ</th><th>الإجمالي</th><th></th></tr></thead><tbody>'
      + list.slice(0, 15).map(function (x) {
        var s = supplierOf(x.supplier_code);
        return '<tr><td>' + esc(x.grn_number) + (x.exception_notes ? ' <span class="pf-tag warn" title="' + esc(x.exception_notes) + '">استثناء</span>' : '') + '</td><td>' + (x.po_number ? esc(x.po_number) : '<small>مباشر</small>') + '</td><td>' + esc(s ? s.name : x.supplier_code) + '</td><td>' + esc(x.grn_date || '') + '</td><td>' + fmt(x.total) + '</td>'
          + '<td><button class="btn" onclick="pinvStartFromGrn(\'' + esc(x.grn_number) + '\')">إنشاء فاتورة</button></td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  window.pinvStartFromGrn = function (grnNumber) {
    if (typeof window.activateTab === 'function') window.activateTab('purchase_invoices');
    setTimeout(function () {
      if (typeof window.renderInvoices === 'function') window.renderInvoices();
      if (typeof window.togglePinvNewForm === 'function') window.togglePinvNewForm(true);
      var sel = $('pinvGrn'); if (!sel) return;
      sel.value = grnNumber; window.onPinvGrnChange();
      var d = $('pinvDate'); if (d && !d.value) d.value = new Date().toISOString().slice(0, 10);
    }, 150);
  };

  /* ---------- 2) نموذج الفاتورة المرتبط بالأمر ---------- */
  var origChange = window.onPinvGrnChange;
  window.onPinvGrnChange = function () {
    ensureMatchBox();
    var grn = grns().find(function (x) { return x.grn_number === ($('pinvGrn') || {}).value; });
    if (!grn || !grn.po_number) { if (typeof origChange === 'function') return origChange.apply(this, arguments); return; }
    var render = function () { paint(grn); };
    render();
    if (!cachePOs.some(function (p) { return p.po_number === grn.po_number; })) fetchPOs().then(render);
  };

  function paint(grn) {
    var wrap = $('pinvLinesWrap'); if (!wrap) return;
    var po = cachePOs.find(function (p) { return p.po_number === grn.po_number; }) || (g('purchaseOrders') || []).find(function (p) { return p.po_number === grn.po_number; }) || null;
    var sup = supplierOf(grn.supplier_code);
    var supEl = $('pinvSupplier'); if (supEl) supEl.value = sup ? sup.name : grn.supplier_code;
    var terms = $('pinvTerms'); if (terms) terms.value = sup ? (sup.payment_terms_days || 0) : 0;

    var priceFlags = 0, extra = 0, over = 0;
    var rows = (grn.lines || []).map(function (l) {
      var it = items().find(function (i) { return i.id === l.item_id; });
      var pl = po ? (po.lines || []).find(function (x) { return x.item_id === l.item_id; }) : null;
      var bu = it ? bestUnit(it, l.qty, l) : { f: 1, label: '' };
      var f = bu.f || 1, unit = esc(bu.label || '');
      var poPrice = pl ? Number(pl.net_unit_price != null ? pl.net_unit_price : pl.unit_price) * f : null, invPrice = Number(l.unit_cost) * f;
      var diff = poPrice ? (invPrice - poPrice) / poPrice : 0, flags = [];
      if (l.is_extra) { extra++; flags.push('<span class="pf-tag warn">خارج أمر الشراء</span>'); }
      if (Number(l.over_qty) > EPS) { over++; flags.push('<span class="pf-tag warn">زيادة ' + fmt(l.over_qty / f, 3) + ' ' + unit + '</span>'); }
      if (poPrice && Math.abs(diff) > PRICE_TOL) { priceFlags++; flags.push('<span class="pf-tag bad">فرق سعر ' + (diff > 0 ? '+' : '') + fmt(diff * 100, 1) + '%</span>'); }
      if (!flags.length) flags.push('<span class="pf-tag ok">مطابق</span>');
      return '<tr><td>' + esc(it ? it.code + ' — ' + it.name : l.item_id) + '</td>'
        + '<td>' + (pl ? fmt(pl.qty / f, 3) + ' ' + unit : '-') + '</td>'
        + '<td>' + fmt(l.qty / f, 3) + ' ' + unit + '</td>'
        + '<td>' + (poPrice != null ? fmt(poPrice, 4) : '-') + '</td><td>' + fmt(invPrice, 4) + '</td>'
        + '<td>' + fmt(Number(l.qty) * Number(l.unit_cost)) + '</td><td>' + flags.join(' ') + '</td></tr>';
    }).join('');

    var ti = resolvePoTax(po, grn), selT = $('pinvTaxType'), selM = $('pinvTaxCalcMethod');
    if (selT && selT.options.length <= 1 && typeof window.populatePinvTaxTypeSelects === 'function') window.populatePinvTaxTypeSelects();
    if (ti.type && selT && lastTaxGrn !== grn.grn_number) { selT.value = ti.type.code; if (selM) selM.value = 'exclusive'; }
    lastTaxGrn = grn.grn_number;
    var taxNote = ti.type ? '🧮 الضريبة: <b>' + esc(window.taxLbl ? taxLbl(ti.type) : (ti.type.name_ar || ti.type.code) + ' ' + fmt(ti.rate) + '%') + '</b> — من أمر الشراء، وتُحسب فوق إجمالي الاستلام قبل الضريبة'
      : (ti.rate ? '<span class="pf-exc" style="display:inline-block;margin:0">⚠ ضريبة الأمر ' + fmt(ti.rate) + '% ولا يوجد نوع ضريبة مطابق في إعدادات الضرائب — اختر نوع الضريبة يدويًا</span>' : 'أمر الشراء بدون ضريبة');
    var meta = [];
    meta.push('<b>المورد:</b> ' + esc(sup ? sup.name : grn.supplier_code) + ' <small>(' + esc(grn.supplier_code) + ')</small>');
    if (sup && sup.phone) meta.push('<b>الهاتف:</b> ' + esc(sup.phone));
    meta.push('<b>سداد:</b> ' + (sup ? (sup.payment_terms_days || 0) : 0) + ' يوم');
    meta.push(taxNote);
    var banner = '<div class="pf-banner"><div class="pf-title">🔗 فاتورة مرتبطة بأمر الشراء <b>' + esc(grn.po_number) + '</b> · الاستلام <b>' + esc(grn.grn_number) + '</b>'
      + ' <a href="#" onclick="DocTrace.open(\'grn\',\'' + esc(grn.grn_number) + '\');return false" style="font-weight:600;font-size:12px">🔗 مسار المستند</a>'
      + (po ? ' <span class="pf-tag ok">' + esc(({ draft: 'مسودة', approved: 'معتمد', partial: 'مستلم جزئيًا', received: 'مستلم بالكامل' })[po.status] || po.status) + '</span>' : '') + '</div>'
      + '<div class="pf-meta">' + meta.join(' · ') + '</div>'
      + (grn.exception_notes ? '<div class="pf-exc">⚠ استثناءات الاستلام' + (grn.exceptions_approved_by ? ' (اعتمدها: ' + esc(grn.exceptions_approved_by) + ')' : '') + ': ' + esc(grn.exception_notes) + '</div>' : '')
      + (priceFlags ? '<div class="pf-exc">⚠ ' + priceFlags + ' بند بسعر يختلف عن سعر أمر الشراء — راجع قبل الترحيل.</div>' : '') + '</div>';

    wrap.innerHTML = banner + '<div class="scrollx"><table class="line-items pf-table"><thead><tr><th>الصنف</th><th>المطلوب في الأمر</th><th>المستلم</th><th>سعر الأمر</th><th>سعر الفاتورة</th><th>الإجمالي</th><th>المطابقة</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
      + '<small class="pf-note">الكميات بوحدة الطلب، والأسعار قبل الضريبة. الفاتورة تُرحَّل بكميات الاستلام الفعلية وتكلفته.</small>';
    if (typeof window.recalcPinvTotals === 'function') window.recalcPinvTotals();
    updateMatch();
  }

  /* تحديث اللوحة مع كل رسم لشاشة الفواتير */
  function hook() {
    var r = window.renderInvoices;
    if (typeof r === 'function' && !r.__pf) {
      window.renderInvoices = function () { var x = r.apply(this, arguments); try { renderPending(); } catch (e) { } return x; };
      window.renderInvoices.__pf = true;
    }
    var f = window.activateTab;
    if (typeof f === 'function' && !f.__pfInv) {
      window.activateTab = function (t) { var x = f.apply(this, arguments); if (t === 'purchase_invoices') setTimeout(function () { try { renderPending(); } catch (e) { } }, 100); return x; };
      window.activateTab.__pfInv = true;
    }
    var rc = window.recalcPinvTotals;
    if (typeof rc === 'function' && !rc.__pm) { window.recalcPinvTotals = function () { var x = rc.apply(this, arguments); try { updateMatch(); } catch (e) { } return x; }; window.recalcPinvTotals.__pm = true; }
    fetchPOs();
  }

  var css = document.createElement('style');
  css.textContent = '.pf-banner{background:#f0f7ff;border:1px solid #cfe4ff;border-radius:12px;padding:10px 14px;margin:10px 0}.pf-title{font-weight:600;color:#0f3768}.pf-meta{margin-top:4px;font-size:13px;color:#334155}'
    + '.pf-exc{margin-top:6px;background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;border-radius:10px;padding:6px 10px;font-size:13px;font-weight:600}'
    + '.pf-table th,.pf-table td{text-align:center;white-space:nowrap}.pf-table td:first-child{text-align:right;white-space:normal}.pf-note{display:block;margin-top:6px;color:#64748b}'
    + '.pf-tag{display:inline-block;border-radius:8px;padding:1px 8px;font-size:11px;font-weight:600}.pf-tag.ok{background:#dcfce7;color:#166534}.pf-tag.warn{background:#ffedd5;color:#9a3412}.pf-tag.bad{background:#fee2e2;color:#b91c1c}';
  css.textContent += '.pf-match{margin:12px 0;border:1px dashed #cbd5e1;border-radius:12px;padding:10px 14px;background:#fcfdff}.pf-match-row{display:flex;gap:14px;align-items:flex-end;flex-wrap:wrap}.pf-match label{display:block;font-size:12.5px;font-weight:600;color:#475569}'
    + '.pf-match input,.pf-match textarea{display:block;margin-top:4px;border:1px solid #d3dcea;border-radius:9px;padding:7px 10px;font-family:inherit;min-width:260px}.pf-match textarea{width:100%}.pf-match-state{font-size:13px;font-weight:600;color:#64748b;padding-bottom:8px}.pf-match-state.ok{color:#166534}.pf-match-state.bad{color:#b45309}';
  document.head.appendChild(css);

  document.addEventListener('DOMContentLoaded', function () { setTimeout(hook, 450); });
  if (document.readyState !== 'loading') setTimeout(hook, 450);
})();
