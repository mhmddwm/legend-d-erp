/* v104 — خصومات المبيعات: على البند و/أو على كامل الفاتورة (بحسب إعدادات المبيعات) */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var cache = {};                         // id البند ← الصافي النهائي بعد الخصمين
  var INV = { pct: 0, amt: 0 };
  function S() { return (window.SalesSettings && SalesSettings.get()) || {}; }
  function dn() { return !!(($('siDeliveryNote') || {}).value); }
  function on() { return !!S().discountsEnabled && !dn(); }
  function lineOk() { return on() && S().discountScope !== 'invoice'; }
  function invOk() { return on() && S().discountScope !== 'line'; }
  function num(v) { v = parseFloat(v); return isFinite(v) && v > 0 ? v : 0; }
  function lines() { return (typeof siLines !== 'undefined' ? siLines : []) || []; }
  function lineDisc(l) {
    if (!lineOk()) return 0; var g = (l.qty || 0) * (l.price || 0);
    var d = num(l.dpct) > 0 ? g * Math.min(num(l.dpct), 100) / 100 : num(l.damt);
    return Math.min(d, g);
  }
  function calc() {
    var L = lines(), rows = L.map(function (l) { return { l: l, net: (l.qty || 0) * (l.price || 0) - lineDisc(l) }; });
    var sum = rows.reduce(function (s, r) { return s + r.net; }, 0), gross = L.reduce(function (s, l) { return s + (l.qty || 0) * (l.price || 0); }, 0);
    var invD = 0; if (invOk() && sum > 0) { invD = INV.pct > 0 ? sum * Math.min(INV.pct, 100) / 100 : INV.amt; invD = Math.min(invD, sum); }
    var total = 0, exempt = 0; cache = {};
    rows.forEach(function (r) { var f = sum > 0 ? r.net - invD * r.net / sum : r.net; cache[r.l.id] = f; total += f; if (r.l.exempt) exempt += f; });
    return { total: total, exempt: exempt, gross: gross, invDisc: invD, discTotal: gross - total, rows: rows };
  }
  function netOf(l) { if (!(l.id in cache)) calc(); return cache[l.id] != null ? cache[l.id] : (l.qty || 0) * (l.price || 0); }
  function payload() {
    var c = on(); return {
      invoice_discount_pct: c && invOk() ? INV.pct : 0, invoice_discount_amount: c && invOk() && !(INV.pct > 0) ? INV.amt : 0
    };
  }
  function linePayload(l) { if (!lineOk()) return {}; return { discount_pct: num(l.dpct), discount_amount: num(l.dpct) > 0 ? 0 : num(l.damt) }; }
  function css() {
    if ($('sdCss')) return; var s = document.createElement('style'); s.id = 'sdCss';
    s.textContent = '.sd-box{display:flex;gap:4px;align-items:center;margin-top:4px;font-size:11.5px;color:#7a5c00}.sd-box input{width:62px!important;padding:3px 5px!important;font-size:12px!important;border:1px solid #e6c36a!important;background:#fffbea!important}' +
      'table:has(> #siLinesBody){table-layout:auto!important}#siLinesBody td.linetotal{white-space:nowrap;min-width:118px;font-variant-numeric:tabular-nums}#siLinesBody td:last-child{width:44px;min-width:44px;white-space:nowrap}' +
      '#siDiscRow .sdi{display:flex;gap:6px;align-items:center}#siDiscRow input{width:80px;padding:4px 6px;border:1px solid #e6c36a;background:#fffbea;border-radius:6px;font:inherit}';
    document.head.appendChild(s);
  }
  function fmtm(n) { return (typeof fmt === 'function') ? fmt(n) : (+n).toFixed(2); }
  function paint() {
    css(); var body = $('siLinesBody'), L = lines(), c = calc();
    if (body) Array.prototype.forEach.call(body.rows || [], function (tr, i) {
      var l = L[i]; if (!l) return; var td = tr.cells[4], lt = tr.querySelector('.linetotal'), box = tr.querySelector('.sd-box');
      if (lineOk() && td) {
        if (!box) {
          box = document.createElement('div'); box.className = 'sd-box'; box.innerHTML = 'خصم <input type="number" class="sd-p" min="0" max="100" step="any" placeholder="%"> <input type="number" class="sd-a" min="0" step="any" placeholder="مبلغ">'; td.appendChild(box);
        }
        var p = box.querySelector('.sd-p'), a = box.querySelector('.sd-a');
        if (document.activeElement !== p) p.value = num(l.dpct) > 0 ? l.dpct : ''; if (document.activeElement !== a) a.value = num(l.dpct) > 0 ? '' : (num(l.damt) > 0 ? l.damt : '');
        if (lt) lt.textContent = fmtm((l.qty || 0) * (l.price || 0) - lineDisc(l));
      } else if (box) { box.remove(); if (lt) lt.textContent = fmtm((l.qty || 0) * (l.price || 0)); }
    });
    var tb = $('siSubtotal') && $('siSubtotal').closest('.totals-box'), row = $('siDiscRow');
    if (tb && invOk()) {
      if (!row) {
        row = document.createElement('div'); row.className = 'row'; row.id = 'siDiscRow';
        row.innerHTML = '<span>خصم على الفاتورة</span><span class="sdi"><input type="number" id="siDiscPct" min="0" max="100" step="any" placeholder="%"> <input type="number" id="siDiscAmt" min="0" step="any" placeholder="مبلغ"></span>';
        tb.insertBefore(row, tb.firstChild);
      }
      var p2 = $('siDiscPct'), a2 = $('siDiscAmt');
      if (document.activeElement !== p2) p2.value = INV.pct > 0 ? INV.pct : ''; if (document.activeElement !== a2) a2.value = INV.pct > 0 ? '' : (INV.amt > 0 ? INV.amt : '');
    } else if (row) row.remove();
    var sum = $('siDiscSum');
    if (tb && on() && c.discTotal > 0.004) {
      if (!sum) { sum = document.createElement('div'); sum.className = 'row'; sum.id = 'siDiscSum'; sum.style.color = '#b45309'; tb.insertBefore(sum, $('siDiscRow') ? $('siDiscRow').nextSibling : tb.firstChild); }
      sum.innerHTML = '<span>إجمالي الخصومات</span><span>- ' + fmtm(c.discTotal) + '</span>';
    } else if (sum) sum.remove();
  }
  document.addEventListener('input', function (e) {
    var t = e.target; if (!t || !t.classList) return;
    if (t.id === 'siDiscPct' || t.id === 'siDiscAmt') {
      if (t.id === 'siDiscPct') { INV.pct = num(t.value); if (INV.pct > 0) INV.amt = 0; } else { INV.amt = num(t.value); if (INV.amt > 0) INV.pct = 0; }
      recalcSiTotals(); return;
    }
    if (t.classList.contains('sd-p') || t.classList.contains('sd-a')) {
      var tr = t.closest('tr'), body = $('siLinesBody'), i = Array.prototype.indexOf.call(body.rows, tr), l = lines()[i]; if (!l) return;
      if (t.classList.contains('sd-p')) { l.dpct = num(t.value); if (l.dpct > 0) { l.damt = 0; var a = tr.querySelector('.sd-a'); if (a) a.value = ''; } }
      else { l.damt = num(t.value); if (l.damt > 0) { l.dpct = 0; var p = tr.querySelector('.sd-p'); if (p) p.value = ''; } }
      recalcSiTotals();
    }
  });
  function hookToggle() {
    var prev = window.toggleSalesInvoiceNewForm; if (typeof prev !== 'function' || prev.__sd) return;
    var w = function (f) { if (f === false) reset(); return prev.apply(this, arguments); }; w.__sd = true; window.toggleSalesInvoiceNewForm = w; try { toggleSalesInvoiceNewForm = w; } catch (e) { }
  }
  function reset() { INV.pct = 0; INV.amt = 0; var r = $('siDiscRow'); if (r) r.remove(); }
  function setInv(p, a) { INV.pct = num(p); INV.amt = num(p) > 0 ? 0 : num(a); }
  window.SalesDisc = { calc: calc, netOf: netOf, payload: payload, linePayload: linePayload, paint: paint, reset: reset, setInv: setInv, on: on, lineOk: lineOk, invOk: invOk, inv: function () { return INV; } };
  function init() { hookToggle(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(init, 0); }); else setTimeout(init, 0);
  document.addEventListener('erp:loaded', function () { init(); try { recalcSiTotals(); } catch (e) { } });
})();
