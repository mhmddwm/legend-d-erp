/* v108 — رسوم إضافية على فاتورة المبيعات (شحن / توصيل ...)
   inside  = ضمن الفاتورة وخاضعة للضريبة كأنها بند.
   outside = خارج إجمالي الفاتورة وضريبتها، على ذمة العميل، وتُرحَّل لحساب إيراد آخر. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var rows = [];           // [{type, amount}]
  function S() { return (window.SalesSettings && SalesSettings.get()) || {}; }
  function types() { return S().chargesEnabled ? (S().chargeTypes || []) : []; }
  function tOf(code) { return types().find(function (t) { return t.code === code; }); }
  function num(v) { v = parseFloat(v); return isFinite(v) && v > 0 ? v : 0; }
  function esc(x) { return String(x == null ? '' : x).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function valid() { return rows.filter(function (r) { return tOf(r.type) && num(r.amount) > 0; }); }
  function sum(mode) { return valid().reduce(function (s, r) { return s + (tOf(r.type).mode === mode ? num(r.amount) : 0); }, 0); }
  function inside() { return sum('inside'); }
  function outside() { return sum('outside'); }
  function payload() { var v = valid(); return v.length ? { charges: v.map(function (r) { return { type_code: r.type, amount: num(r.amount) }; }) } : { charges: [] }; }
  function css() {
    if ($('scCss')) return; var s = document.createElement('style'); s.id = 'scCss';
    s.textContent = '#siChargesBox .ch-r{display:flex;gap:8px;align-items:center;padding:5px 0;border-bottom:1px dashed #e3e9f1}#siChargesBox .ch-n{flex:1;min-width:120px}#siChargesBox .ch-m{font-size:11px;padding:1px 8px;border-radius:10px}#siChargesBox .ch-m.in{background:#e8f3ff;color:#1d4a85}#siChargesBox .ch-m.out{background:#fde8e8;color:#9b1c1c}' +
      '#siChargesBox .ch-a{width:110px;padding:5px 8px;border:1px solid #d5dde8;border-radius:8px;font:inherit}#siChargesBox .ch-x{flex:0 0 34px;width:34px;height:30px;border:0;border-radius:8px;background:#fee2e2;color:#b91c1c;cursor:pointer}#siChargesBox select{padding:6px 8px;border:1px solid #d5dde8;border-radius:8px;font:inherit}';
    document.head.appendChild(s);
  }
  function mount() {
    var T = types(), box = $('siChargesBox');
    if (!T.length) { if (box) box.remove(); return; }
    if (!box) {
      var anchor = $('siNotes'); anchor = anchor && (anchor.closest('.field') || anchor.parentNode); if (!anchor) return;
      box = document.createElement('div'); box.className = 'field'; box.id = 'siChargesBox'; anchor.parentNode.insertBefore(box, anchor);
    }
    var cur = box.dataset.sig, sig = JSON.stringify([T.map(function (t) { return t.code + t.name + t.mode; }), rows.map(function (r) { return r.type; })]);
    if (cur === sig && !box.dataset.force) return;
    box.dataset.sig = sig; delete box.dataset.force;
    var focus = document.activeElement && document.activeElement.classList.contains('ch-a') ? [].indexOf.call(box.querySelectorAll('.ch-a'), document.activeElement) : -1;
    box.innerHTML = '<label>🚚 رسوم إضافية (شحن / توصيل …)</label><div id="siChgList">' + rows.map(function (r, i) {
      var t = tOf(r.type); if (!t) return '';
      return '<div class="ch-r" data-i="' + i + '"><span class="ch-n">' + esc(t.name) + '</span><span class="ch-m ' + (t.mode === 'outside' ? 'out' : 'in') + '">' + (t.mode === 'outside' ? 'خارج الفاتورة — على العميل بلا ضريبة' : 'ضمن الفاتورة — خاضع للضريبة') + '</span><input type="number" class="ch-a" min="0" step="any" value="' + (num(r.amount) || '') + '" placeholder="المبلغ"><button type="button" class="ch-x" title="حذف">✕</button></div>';
    }).join('') + '</div><select id="siChgSel"><option value="">➕ إضافة رسم…</option>' + T.map(function (t) { return '<option value="' + esc(t.code) + '">' + esc(t.name) + (t.mode === 'outside' ? ' (خارج الفاتورة)' : '') + '</option>'; }).join('') + '</select>';
    if (focus >= 0) { var el = box.querySelectorAll('.ch-a')[focus]; if (el) { el.focus(); } }
  }
  function paint(total) {
    css(); mount();
    var tb = $('siTotal') && $('siTotal').closest('.totals-box'), o = outside(), r1 = $('siOutRow'), r2 = $('siDueRow');
    if (tb && o > 0.004) {
      var grand = $('siTotal').closest('.row') || $('siTotal').parentNode;
      if (!r1) { r1 = document.createElement('div'); r1.className = 'row'; r1.id = 'siOutRow'; grand.parentNode.insertBefore(r1, grand.nextSibling); }
      if (!r2) { r2 = document.createElement('div'); r2.className = 'row grand'; r2.id = 'siDueRow'; r1.parentNode.insertBefore(r2, r1.nextSibling); }
      var f = (typeof fmt === 'function') ? fmt : function (n) { return (+n).toFixed(2); };
      r1.innerHTML = '<span>رسوم خارج الفاتورة (على العميل)</span><span>' + f(o) + '</span>';
      r2.innerHTML = '<span>المستحق على العميل</span><span>' + f((Number(total) || 0) + o) + '</span>';
    } else { if (r1) r1.remove(); if (r2) r2.remove(); }
  }
  document.addEventListener('change', function (e) {
    var t = e.target; if (!t || t.id !== 'siChgSel' || !t.value) return;
    var ty = tOf(t.value); rows.push({ type: t.value, amount: ty && ty.default_amount ? ty.default_amount : '' });
    $('siChargesBox').dataset.force = '1'; recalcSiTotals();
    var a = $('siChargesBox').querySelectorAll('.ch-a'); if (a.length) a[a.length - 1].focus();
  });
  document.addEventListener('input', function (e) {
    var t = e.target; if (!t || !t.classList || !t.classList.contains('ch-a')) return;
    var i = +t.closest('.ch-r').dataset.i; rows[i].amount = t.value; recalcSiTotals();
  });
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('#siChargesBox .ch-x'); if (!b) return;
    rows.splice(+b.closest('.ch-r').dataset.i, 1); $('siChargesBox').dataset.force = '1'; recalcSiTotals();
  });
  function reset() { rows = []; var b = $('siChargesBox'); if (b) { b.dataset.force = '1'; } var a = $('siOutRow'), c = $('siDueRow'); if (a) a.remove(); if (c) c.remove(); }
  function setFromInvoice(inv) {
    rows = [];
    (inv.charges || []).forEach(function (c) {
      var t = tOf(c.type_code) || types().find(function (x) { return x.name === c.name; });
      if (t) rows.push({ type: t.code, amount: c.amount });
      else if (typeof toast === 'function') toast('نوع الرسم «' + c.name + '» لم يعد معرَّفاً في الإعدادات — لن يُحفظ مع هذا التعديل', 'error');
    });
    var b = $('siChargesBox'); if (b) b.dataset.force = '1';
  }
  function hookToggle() {
    var prev = window.toggleSalesInvoiceNewForm; if (typeof prev !== 'function' || prev.__sc) return;
    var w = function (f) { if (f === false) reset(); return prev.apply(this, arguments); }; w.__sc = true; window.toggleSalesInvoiceNewForm = w; try { toggleSalesInvoiceNewForm = w; } catch (e) { }
  }
  window.SalesCharges = { inside: inside, outside: outside, payload: payload, paint: paint, reset: reset, setFromInvoice: setFromInvoice, state: function () { return rows.slice(); }, load: function (r) { rows = (r || []).slice(); var b = $('siChargesBox'); if (b) b.dataset.force = '1'; } };
  setInterval(hookToggle, 800);
  document.addEventListener('erp:loaded', function () { try { recalcSiTotals(); } catch (e) { } });
})();
