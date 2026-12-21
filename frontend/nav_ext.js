/* ===== LEGEND D — تنقّل احترافي بين التبويبات (v1) =====
   الصفحات التي تُفتح في تبويب جديد (عرض الفاتورة...) صارت تنفّذ إجراءاتها (تعديل، نسخ، مرتجع، دفع) داخل نفس التبويب
   بدل إرسالها للتبويب الأصلي، عبر رابط:  index.html#/act/<الإجراء>/<المرجع>
   ويظهر شريط علوي صغير فيه «الرئيسية» و«عرض المستند» للرجوع. */
(function () {
  'use strict';
  var ACTS = {
    'pinv-edit':   { fn: 'openPinvFullEditDialog', tab: 'purchase_invoices', label: 'تعديل الفاتورة' },
    'pinv-copy':   { fn: 'copyPinvToNewInvoice',   tab: 'purchase_invoices', label: 'نسخ الفاتورة' },
    'pinv-credit': { fn: 'startReturnFromInvoice', tab: 'purchase_invoices', label: 'مرتجع / إشعار دائن' },
    'pinv-pay':    { fn: 'startPaymentFromInvoice', tab: 'purchase_invoices', label: 'دفع للفاتورة' }
  };
  var done = false;

  function banner(a, ref) {
    if (document.getElementById('navCtxBar')) return;
    var d = document.createElement('div');
    d.id = 'navCtxBar';
    d.style.cssText = 'background:#0f2744;color:#eaf1fb;font:700 13px Cairo,sans-serif;padding:8px 16px;display:flex;gap:10px;align-items:center;direction:rtl';
    d.innerHTML = '<span>' + a.label + ' — <b>' + ref.replace(/[<>&"]/g, '') + '</b></span><span style="flex:1"></span>' +
      '<a href="#/home" style="color:#fff;text-decoration:none;border:1px solid rgba(255,255,255,.3);border-radius:8px;padding:4px 10px">🏠 الرئيسية</a>' +
      '<a href="#" id="navCtxView" style="color:#fff;text-decoration:none;border:1px solid rgba(255,255,255,.3);border-radius:8px;padding:4px 10px">📄 عرض الفاتورة</a>' +
      '<button id="navCtxX" style="background:none;border:0;color:#fff;cursor:pointer;font-size:16px">✖</button>';
    document.body.insertBefore(d, document.body.firstChild);
    document.getElementById('navCtxX').onclick = function () { d.remove(); };
    document.getElementById('navCtxView').onclick = function (e) {
      e.preventDefault();
      if (typeof window.openPinvPrintTab === 'function') window.openPinvPrintTab(ref, { autoPrint: false });
    };
  }

  function run() {
    if (done) return;
    var m = /^#\/act\/([\w\-]+)\/([\w\-.%]+)$/.exec(location.hash || '');
    if (!m) return;
    var a = ACTS[m[1]], ref = decodeURIComponent(m[2]);
    if (!a || !localStorage.getItem('legend_token')) return;
    done = true;
    var tries = 0, t = setInterval(function () {
      tries++;
      var ready = !window.__erpLoading && typeof window[a.fn] === 'function' && (typeof invoices !== 'undefined' ? invoices : []).some(function (i) { return i.inv_number === ref; });
      if (!ready && tries < 100) return;
      clearInterval(t);
      try { history.replaceState(null, '', location.pathname + '#/' + a.tab); } catch (e) { }
      if (!ready) { if (window.toast) window.toast('تعذّر العثور على الفاتورة ' + ref, true); return; }
      if (window.activateTab) window.activateTab(a.tab);
      banner(a, ref);
      window[a.fn](ref);
    }, 400);
  }
  window.addEventListener('hashchange', function () { done = false; run(); });
  if (document.readyState === 'complete') setTimeout(run, 500); else window.addEventListener('load', function () { setTimeout(run, 700); });
})();
