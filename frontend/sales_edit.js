/* v100 — تعديل وحذف فاتورة المبيعات (ما دامت غير مرتبطة بهيئة الزكاة والضريبة والجمارك)
   التعديل يستعمل نفس نموذج الفاتورة الجديدة، ويحافظ على نوع الضريبة وطريقة الاحتساب الأصلية للفاتورة. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var LINKED = { reported: 1, cleared: 1, accepted: 1, submitted: 1 };
  function find(n) { return (typeof salesInvoices !== 'undefined' ? salesInvoices : []).find(function (i) { return i.inv_number === n; }); }
  function linked(inv) { return !!(inv && LINKED[String(inv.zatca_status || '').toLowerCase()]); }
  function canChange(inv) { return !!inv && inv.status !== 'cancelled' && !linked(inv); }

  function banner(on, num) {
    var b = $('siEditBanner'), box = $('siNewFormBox'); if (!box) return;
    if (!on) { if (b) b.remove(); var sb = box.querySelector('button[onclick="submitSalesInvoice()"]'); if (sb && sb.dataset.orig) { sb.textContent = sb.dataset.orig; delete sb.dataset.orig; } return; }
    if (!b) { b = document.createElement('div'); b.id = 'siEditBanner'; b.style.cssText = 'background:#fff7e0;border:1px solid #f0d58a;color:#7a5a00;border-radius:8px;padding:8px 12px;margin-bottom:10px;font-weight:600'; box.insertBefore(b, box.firstChild); }
    b.textContent = '✏️ تعديل الفاتورة ' + num + ' — ستُعاد القيود وحركات المخزون تلقائياً عند الحفظ';
    var sb2 = box.querySelector('button[onclick="submitSalesInvoice()"]'); if (sb2) { if (!sb2.dataset.orig) sb2.dataset.orig = sb2.textContent; sb2.textContent = '💾 حفظ التعديل'; }
  }
  function endEdit() { if (window.__siEditing) { window.__siEditing = null; window.__siEditOwn = null; banner(false); var i = $('siTaxInfo'); if (i) i.style.display = ''; } }

  function edit(num) {
    var inv = find(num);
    if (!inv) return;
    if (!canChange(inv)) { alert(linked(inv) ? 'لا يمكن تعديل الفاتورة لأنها مرتبطة بهيئة الزكاة والضريبة والجمارك' : 'لا يمكن تعديل فاتورة ملغاة'); return; }
    try { activateTab('sales_invoices'); } catch (e) { }
    endEdit(); siLines = [];
    window.toggleSalesInvoiceNewForm(true);
    window.__siEditing = num;
    var dn = inv.delivery_number;
    var ds = $('siDeliveryNote');
    if (ds) { if (dn && ![].some.call(ds.options, function (o) { return o.value === dn; })) { var op = document.createElement('option'); op.value = dn; op.textContent = dn; ds.appendChild(op); } ds.value = dn || ''; ds.disabled = true; }
    var set = function (id, v) { var e = $(id); if (e) e.value = v == null ? '' : v; };
    set('siCustomer', inv.customer_code); set('siDate', inv.inv_date); set('siCustomerRef', inv.customer_ref_number); set('siTerms', inv.payment_terms_days || 0);
    set('siCostCenter', inv.cost_center_code || ''); set('siWarehouse', inv.warehouse_id || '');
    var tt = $('siTaxType');
    if (tt) { if (inv.tax_type_code && ![].some.call(tt.options, function (o) { return o.value === inv.tax_type_code; })) { var o2 = document.createElement('option'); o2.value = inv.tax_type_code; o2.textContent = inv.tax_type_code; tt.appendChild(o2); } tt.value = inv.tax_type_code || ''; }
    var incl = false; try { incl = !!(window.SalesExt && SalesExt.computeLines && SalesExt.computeLines(inv).incl); } catch (e) { }
    set('siTaxCalcMethod', incl ? 'inclusive' : 'exclusive');
    var info = $('siTaxInfo'); if (info) info.innerHTML = '🧾 الضريبة محفوظة كما في الفاتورة الأصلية: <b>' + (inv.tax_type_code || 'بدون ضريبة') + '</b> — ' + (incl ? 'شاملة' : 'غير شاملة');
    window.__siEditOwn = {};
    if (dn) { try { onSiDeliveryChange(); } catch (e) { } }
    else {
      siLines = (inv.lines || []).map(function (l) {
        var it = (items || []).find(function (x) { return x.id === l.item_id; }) || {};
        if (l.description) return { id: ++lineCounter, free: true, itemCode: '', description: l.description, revAcc: l.revenue_account_code || '', dpct: Number(l.discount_pct) || 0, damt: Number(l.discount_amount) || 0, qty: Number(l.qty) || 0, price: Number(l.list_price != null ? l.list_price : l.unit_price) || 0, unit: '', exempt: !!l.tax_exempt };
        var v = siLineView(l.list_price != null ? Object.assign({}, l, { unit_price: l.list_price }) : l, it);
        window.__siEditOwn[it.code] = (window.__siEditOwn[it.code] || 0) + (Number(l.qty) || 0);
        return { id: ++lineCounter, itemCode: it.code || '', qty: v.qty, price: v.price, unit: v.unit || '', exempt: !!l.tax_exempt, dpct: Number(l.discount_pct) || 0, damt: Number(l.discount_amount) || 0 };
      });
      if (window.SalesCharges) SalesCharges.setFromInvoice(inv);
      if (window.SalesDisc) SalesDisc.setInv(inv.invoice_discount_pct, inv.invoice_discount_amount);
      if (!siLines.length) addSiLine(); else renderSiLines();
    }
    banner(true, num);
    if (window.SalesV101) SalesV101.fillForEdit(inv);
    try { recalcSiTotals(); } catch (e) { }
    var box = $('siNewFormBox'); if (box && box.scrollIntoView) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function remove(num) {
    var inv = find(num); if (!inv) return;
    if (!canChange(inv)) { alert(linked(inv) ? 'لا يمكن حذف الفاتورة لأنها مرتبطة بهيئة الزكاة والضريبة والجمارك' : 'الفاتورة الملغاة لا تُحذف من هنا'); return; }
    if (!confirm('حذف الفاتورة ' + num + ' نهائياً؟\n\nسيتم: حذف قيودها المحاسبية، وإرجاع الكميات للمخزون، وتسجيل الحذف في سجل النشاط.\nلا يمكن التراجع.')) return;
    try { await api('DELETE', '/api/sales-invoices/' + encodeURIComponent(num)); await loadAll(); try { var d = $('siViewDialog'); if (d) d.remove(); } catch (e) { } if (/sales_invoice_view/.test(location.hash)) { try { window.close(); } catch (e) { } location.hash = '#/sales_invoices'; } }
    catch (e) { alert(e.message || 'تعذّر الحذف'); }
  }

  /* أزرار التعديل/الحذف في نافذة العرض (وصفحة التبويب) */
  function addViewButtons() {
    var dlg = $('siViewDialog'); if (!dlg || dlg.dataset.se) return;
    var m = /SINV-?\S+|[A-Z]{2,5}-\d+/.exec((dlg.querySelector('h3,h2,.rfq-section-head') || {}).textContent || '');
    var num = dlg.dataset.inv || (m && m[0]); var inv = find(num); if (!inv) return;
    dlg.dataset.se = '1';
    var head = dlg.querySelector('.rfq-section-head'); if (!head) return;
    var host = document.createElement('span'); host.style.cssText = 'display:inline-flex;gap:6px';
    if (canChange(inv)) {
      var b1 = document.createElement('button'); b1.className = 'btn secondary'; b1.textContent = '✏️ تعديل'; b1.onclick = function () { dlg.remove(); if (/sales_invoice_view/.test(location.hash)) { location.hash = '#/sales_invoices'; } edit(num); };
      var b2 = document.createElement('button'); b2.className = 'btn secondary'; b2.style.color = '#b42318'; b2.textContent = '🗑️ حذف'; b2.onclick = function () { remove(num); };
      host.appendChild(b1); host.appendChild(b2);
    } else if (linked(inv)) { host.innerHTML = '<span class="badge" title="لا تعديل ولا حذف">🔒 مرتبطة بهيئة الزكاة</span>'; }
    head.insertBefore(host, head.firstChild.nextSibling || null);
  }
  var mo = new MutationObserver(function () { addViewButtons(); });
  function init() {
    mo.observe(document.body, { childList: true, subtree: true });
    var prev = window.toggleSalesInvoiceNewForm;
    if (typeof prev === 'function' && !prev.__se2) {
      var w = function (f) { var r = prev.apply(this, arguments); var box = $('siNewFormBox'); if (box && box.style.display === 'none') { var ds = $('siDeliveryNote'); if (ds) ds.disabled = false; endEdit(); } return r; };
      w.__se2 = true; window.toggleSalesInvoiceNewForm = w; try { toggleSalesInvoiceNewForm = w; } catch (e) { }
    }
    /* إخفاء "تعديل/حذف" من قائمة ⋮ للفواتير المرتبطة أو الملغاة */
    var t = window.toggleSiActionsMenu;
    if (typeof t === 'function' && !t.__se2) {
      var w2 = function (e, n) { var r = t.apply(this, arguments); var inv = find(n), m = $('siActionsMenu'); if (m) [].forEach.call(m.querySelectorAll('[data-act]'), function (b) { b.style.display = canChange(inv) ? '' : 'none'; }); return r; };
      w2.__se2 = true; window.toggleSiActionsMenu = w2; try { toggleSiActionsMenu = w2; } catch (e) { }
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.SalesEdit = { edit: edit, remove: remove, canChange: canChange };
})();
