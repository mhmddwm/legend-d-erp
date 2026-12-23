/* v99 — عرض فاتورة المبيعات كصفحة كاملة في تبويب جديد للمتصفح:  index.html#/sales_invoice_view/<رقم الفاتورة>
   تستعمل نفس محتوى نافذة العرض (بنود بوحدة البيع، ضريبة، قيود، مستندات مرتبطة، سجل النشاط) لكن بعرض الصفحة. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var RE = /^#\/sales_invoice_view\/(.+)$/, shown = null;

  function css() {
    if ($('sivCss')) return; var s = document.createElement('style'); s.id = 'sivCss';
    s.textContent = '#siViewDialog.siv-page{position:static!important;inset:auto!important;background:none!important;display:block!important;padding:0!important;width:auto!important;height:auto!important;overflow:visible!important}' +
      '#siViewDialog.siv-page .box{max-width:1180px!important;width:100%!important;max-height:none!important;overflow:visible!important;margin:0 auto;box-shadow:0 2px 14px rgba(15,39,68,.10)}' +
      '.siv-bar{max-width:1180px;margin:0 auto 10px;display:flex;gap:8px;align-items:center;color:#667}';
    document.head.appendChild(s);
  }
  function numFromHash() { var m = RE.exec(location.hash || ''); return m ? decodeURIComponent(m[1]) : null; }

  function show(num) {
    css();
    var anchor = $('panel-sales_invoices'); if (!anchor) return false;
    var panel = $('panel-sales_invoice_view');
    if (!panel) { panel = document.createElement('div'); panel.className = 'panel'; panel.id = 'panel-sales_invoice_view'; anchor.parentNode.insertBefore(panel, anchor.nextSibling); }
    try { window.activateTab('sales_invoice_view'); } catch (e) { return false; }
    try { history.replaceState(null, '', '#/sales_invoice_view/' + encodeURIComponent(num)); } catch (e) { }
    document.title = 'فاتورة ' + num + ' — LEGEND D ERP';
    var inv = (typeof salesInvoices !== 'undefined' ? salesInvoices : []).find(function (i) { return i.inv_number === num; });
    panel.innerHTML = '<div id="sivHost"></div>';
    if (!inv) { $('sivHost').innerHTML = '<div class="formcard" style="max-width:700px;margin:30px auto;text-align:center">لم يتم العثور على الفاتورة <b>' + num.replace(/</g, '&lt;') + '</b>.<br><br><a class="btn" href="#/sales_invoices" onclick="activateTab(\'sales_invoices\')">فواتير المبيعات</a></div>'; return true; }
    var old = $('siViewDialog'); if (old) old.remove();
    window.openSalesInvoiceView(num);
    var dlg = $('siViewDialog'); if (!dlg) return false;
    dlg.classList.add('siv-page'); $('sivHost').appendChild(dlg);
    var close = dlg.querySelector('.rfq-section-head > button:last-child, .rfq-section-head button:last-of-type');
    var cb = dlg.querySelector('.rfq-section-head button.secondary:not([data-a])'); close = cb || close;
    if (close) { close.textContent = 'إغلاق التبويب'; close.removeAttribute('onclick'); close.onclick = function () { window.close(); setTimeout(function () { try { history.replaceState(null, '', '#/sales_invoices'); window.activateTab('sales_invoices'); } catch (e) { } }, 200); }; }
    return true;
  }
  function tryShow() {
    var n = numFromHash(); if (!n || shown === n) return;
    if (show(n)) shown = n;
  }
  document.addEventListener('erp:loaded', function () { setTimeout(tryShow, 60); });
  window.addEventListener('hashchange', function () { var n = numFromHash(); if (n && n !== shown) { shown = null; tryShow(); } });
  window.SalesViewPage = { open: function (num) { window.open(location.pathname + location.search + '#/sales_invoice_view/' + encodeURIComponent(num), '_blank'); }, show: show };
})();
