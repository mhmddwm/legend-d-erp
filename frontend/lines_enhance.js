/* v63 — تعميم البحث الذكي والتنقل بالكيبورد على شاشات: أمر الشراء، الاستلام، فاتورة/عرض/أمر/تسليم المبيعات + قوائم الموردين والعملاء */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var ADD = { poLinesBody: 'addPoLine', grnLinesBody: 'addGrnLine', siLinesBody: 'addSiLine', sqLinesBody: 'addSqLine', soLinesBody: 'addSoLine', dnLinesBody: 'addDnLine' };
  var pending = null;

  /* ---------- قوائم الموردين والعملاء ---------- */
  var PARTY = { poSupplier: 'S', grnSupplier: 'S', prtSupplier: 'S', spaySupplier: 'S', siCustomer: 'C', soCustomer: 'C', sqCustomer: 'C', srCustomer: 'C', dnCustomer: 'C' };
  function partyExtra(kind) {
    return function (code) {
      var list = kind === 'S' ? (typeof suppliers !== 'undefined' ? suppliers : []) : (typeof customers !== 'undefined' ? customers : []);
      var x = (list || []).find(function (r) { return String(r.code) === String(code); });
      return x ? [x.phone, x.mobile, x.email].filter(Boolean).join(' · ') : '';
    };
  }
  function enhanceParties() {
    if (!window.SmartSelect) return;
    Object.keys(PARTY).forEach(function (id) {
      var el = $(id); if (el && el.tagName === 'SELECT' && !el.__ss) { var o = { placeholder: PARTY[id] === 'S' ? 'ابحث عن مورد بالاسم أو الكود أو الهاتف…' : 'ابحث عن عميل بالاسم أو الكود أو الهاتف…', extra: partyExtra(PARTY[id]) };
      if (PARTY[id] === 'C' && typeof window.customerActions === 'function') { var ca = window.customerActions(); o.actions = ca.actions; o.alwaysActions = true; }
      SmartSelect.enhance(el, o); }
    });
  }

  /* ---------- أسطر الأصناف ---------- */
  function itemSearchFn(q) { return (window.ItemSearch ? ItemSearch.search(q, 40) : []).map(function (r) { return r.it.code; }); }
  function itemExtra(code) {
    var it = ((typeof items !== 'undefined' && items) || []).find(function (i) { return i.code === code; });
    return it ? [it.barcode, it.cashier_code].filter(Boolean).join(' · ') + (it.barcode || it.cashier_code ? ' · ' : '') + 'المتاح ' + (Number(it.qty) || 0) : '';
  }
  function controls(tr) {
    return Array.prototype.filter.call(tr.querySelectorAll('input:not([type=hidden]):not([type=checkbox]),select'), function (e) { return !e.disabled && e.offsetParent !== null; });
  }
  function enhanceBody(body) {
    Array.prototype.forEach.call(body.querySelectorAll('tr'), function (tr) {
      var sel = tr.querySelector('td:first-child select');
      if (sel && !sel.__ss && sel.options.length > 1 && /صنف/.test(sel.options[0].textContent)) SmartSelect.enhance(sel, { placeholder: 'ابحث بالاسم أو الباركود أو كود الكاشير…', searchFn: itemSearchFn, extra: itemExtra });
    });
  }
  function focusAt(body, row, col) {
    var rows = body.querySelectorAll('tr');
    if (row >= rows.length) {                                              // بعد آخر سطر: أضف سطراً جديداً إن كان آخر سطر مكتملاً
      var last = rows[rows.length - 1], fn = ADD[body.id];
      var filled = last && last.querySelector('td:first-child select') && last.querySelector('td:first-child select').value;
      if (fn && filled && typeof window[fn] === 'function') { pending = { id: body.id, row: row, col: 0, t: Date.now(), force: true }; window[fn](); }
      return;
    }
    var cs = controls(rows[row]), el = cs[col] || cs[0]; if (!el) return;
    el.focus(); if (el.select && el.tagName === 'INPUT') { try { el.select(); } catch (e) { } }
  }
  function applyPending() {
    if (!pending || Date.now() - pending.t > 2500) { pending = null; return; }
    var body = $(pending.id); if (!body) { pending = null; return; }
    var a = document.activeElement;
    if (!pending.force && a && a !== document.body && body.contains(a) && a.tagName !== 'BUTTON') { pending = null; return; }   // التركيز سليم: لا تتدخل
    var p = pending; pending = null; focusAt(body, p.row, p.col);
  }
  function wireBody(body) {
    if (body.__le) return; body.__le = 1;
    var obs = new MutationObserver(function () { enhanceBody(body); if (pending) setTimeout(applyPending, 25); });
    obs.observe(body, { childList: true }); enhanceBody(body);

    body.addEventListener('change', function (e) {                         // اختيار صنف ← الانتقال لحقل الكمية بعد إعادة الرسم
      var s = e.target; if (s.tagName !== 'SELECT' || !s.__ss) return;
      var tr = s.closest('tr'); if (!tr) return;
      pending = { id: body.id, row: Array.prototype.indexOf.call(body.querySelectorAll('tr'), tr), col: 1, t: Date.now(), force: true };
      setTimeout(applyPending, 60);
    }, true);                                                              // مرحلة الالتقاط: قبل أن تُعيد الدالة المضمّنة رسم الجدول
    body.addEventListener('keydown', function (e) {
      var t = e.target; if (!t || t.closest('.ss')) return;
      if (t.tagName !== 'INPUT' && t.tagName !== 'SELECT') return;
      var tr = t.closest('tr'), rows = Array.prototype.slice.call(body.querySelectorAll('tr')), r = rows.indexOf(tr), cs = controls(tr), c = cs.indexOf(t);
      if (r < 0 || c < 0) return;
      if ((e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) && t.tagName === 'INPUT') {
        var nr = c + 1 < cs.length ? r : r + 1, nc = c + 1 < cs.length ? c + 1 : 0;
        if (e.key === 'Enter' || nr >= rows.length) e.preventDefault();
        pending = { id: body.id, row: nr, col: nc, t: Date.now(), force: e.key === 'Enter' || nr >= rows.length };
        if (e.key === 'Enter' || nr >= rows.length) { t.blur(); setTimeout(applyPending, 40); }   // إن لم تُعَد الرسم نقل التركيز يدوياً
        else setTimeout(applyPending, 60);
      } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && t.tagName === 'INPUT') {
        var tg = rows[r + (e.key === 'ArrowDown' ? 1 : -1)]; if (tg) { e.preventDefault(); var tc = controls(tg)[c]; if (tc) { tc.focus(); try { tc.select(); } catch (er) { } } }
      }
    });
  }
  function boot() {
    enhanceParties();
    Object.keys(ADD).forEach(function (id) { var b = $(id); if (b) wireBody(b); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(boot, 0); }); else setTimeout(boot, 0);
  document.addEventListener('erp:loaded', enhanceParties);
  window.LinesEnhance = { boot: boot };
})();
