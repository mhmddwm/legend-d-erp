/* RFQ tabs (v16): يقسّم شاشة طلب عرض السعر إلى 4 خطوات دون تغيير أي منطق أو معرّفات. */
(function () {
  'use strict';
  var STEPS = [['request', 'بيانات الطلب'], ['followup', 'الإرسال والعروض'], ['compare', 'المقارنة والقرار']];   // السجلات تبقى ظاهرة دائمًا أسفل الشاشة
  var current = 'request';
  function page() { return document.querySelector('#panel-quotation_request .rfq-page'); }
  function classify(el) {
    if (el.id === 'rfqOfferCard') return 'followup';
    if (el.id === 'rfqCompareCard') return 'compare';
    if (el.id === 'rfqSmartCard' || el.classList.contains('rfq-main-grid') || el.classList.contains('rfq-bottom-grid')) return 'request';
    var h = (el.querySelector('h3') || {}).textContent || '';
    if (h.indexOf('بيانات طلب عرض السعر') > -1) return 'request';
    if (h.indexOf('إرسال ومتابعة') > -1) return 'followup';
    return 'records';
  }
  function build() {
    var p = page(); if (!p || p.querySelector('.rfq-tabs')) return false;
    var kids = Array.prototype.slice.call(p.children);
    var anchor = document.getElementById('rfqWorkflowBar'); if (!anchor) return false;
    var start = kids.indexOf(anchor) + 1;
    var groups = {};
    STEPS.forEach(function (s) { var d = document.createElement('div'); d.className = 'rfq-step'; d.dataset.step = s[0]; groups[s[0]] = d; });
    var rec = document.createElement('div'); rec.className = 'rfq-records'; groups.records = rec;
    kids.slice(start).forEach(function (el) { if (el.tagName === 'STYLE' || el.tagName === 'SCRIPT' || el.classList.contains('rfq-watermark')) return; groups[classify(el)].appendChild(el); });
    var bar = document.createElement('div'); bar.className = 'rfq-tabs';
    bar.innerHTML = STEPS.map(function (s, i) { return '<button type="button" data-step="' + s[0] + '"><i>' + (i + 1) + '</i>' + s[1] + '</button>'; }).join('');
    anchor.insertAdjacentElement('afterend', bar);
    var ref = bar; STEPS.forEach(function (s) { ref.insertAdjacentElement('afterend', groups[s[0]]); ref = groups[s[0]]; }); ref.insertAdjacentElement('afterend', rec);
    bar.addEventListener('click', function (e) { var b = e.target.closest('button[data-step]'); if (b) show(b.dataset.step, true); });
    show(current);
    return true;
  }
  function show(step, fromTab) {
    current = step;
    document.querySelectorAll('#panel-quotation_request .rfq-step').forEach(function (g) { g.hidden = g.dataset.step !== step; });
    document.querySelectorAll('#panel-quotation_request .rfq-tabs button').forEach(function (b) { b.classList.toggle('active', b.dataset.step === step); });
    if (fromTab && step === 'compare') {
      var c = document.getElementById('rfqCompareCard');
      if (c && c.style.display === 'none' && typeof window.openRfqComparison === 'function') { try { window.openRfqComparison(); } catch (e) { } }
    }
    if (fromTab) { var p = page(); if (p) p.scrollIntoView({ block: 'start' }); }
  }
  function wrap(name, step) {
    var f = window[name]; if (typeof f !== 'function' || f.__rfqUi) return;
    window[name] = function () { var r = f.apply(this, arguments); show(step); return r; };
    window[name].__rfqUi = true;
  }
  window.rfqUiShowStep = show;
  function init() {
    if (!build()) return;
    wrap('openRfqOffer', 'followup'); wrap('openRfqComparison', 'compare');
    wrap('openRfqByNumber', 'request'); wrap('resetRfqForm', 'request'); wrap('loadRfqFromPurchaseRequest', 'request'); wrap('markRfqSent', 'followup');
  }
  document.addEventListener('DOMContentLoaded', function () { setTimeout(init, 250); });
  if (document.readyState !== 'loading') setTimeout(init, 250);
})();
