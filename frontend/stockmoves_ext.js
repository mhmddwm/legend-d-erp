/* =====================================================================
   LEGEND D ERP — شاشة «الإذون المخزنية»:
   • إذن الرصيد الافتتاحي (المنشأ من استيراد المنتجات) يظهر كسطر واحد للإذن
     (رقمه + عدد أصنافه + إجمالي قيمته) ويُفتح بالنقر لعرض أصنافه، بدل سطر لكل صنف.
   • رقم المرجع يُعرض صحيحاً (GRN-000046 بدل GRN-GRN-000046).
   ===================================================================== */
(function () {
  'use strict';
  var OPEN = 'افتتاحي';
  var openRefs = {};                                   // المراجع المفتوحة حالياً
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var num = function (v) { return typeof fmt === 'function' ? fmt(v) : Number(v || 0).toFixed(2); };
  var refText = function (r) { return String(r || '').replace(/^GRN-GRN-/, 'GRN-') || '-'; };

  function itemLabel(id) {
    var it = (typeof items !== 'undefined' ? items : []).find(function (i) { return i.id === id; });
    return it ? it.code + ' — ' + it.name : (id || '');
  }
  function row(m, indent) {
    return '<tr' + (indent ? ' class="smx-child"' : '') + '><td>' + esc(m.move_date || '') + '</td>' +
      '<td' + (indent ? ' style="padding-inline-start:34px"' : '') + '>' + (indent ? '<span style="color:#94a3b8">↳ </span>' : '') + esc(itemLabel(m.item_id)) + '</td>' +
      '<td>' + esc(m.move_type || '') + '</td><td>' + esc(refText(m.reference)) + '</td>' +
      '<td class="num ' + (m.qty > 0 ? 'stock-pos' : 'stock-neg') + '">' + num(m.qty) + '</td>' +
      '<td class="num">' + num(m.unit_cost) + '</td><td class="num">' + num(m.balance_after) + '</td></tr>';
  }
  function render() {
    var body = document.getElementById('stockBody'), empty = document.getElementById('stockEmpty');
    if (!body) return;
    var moves = (typeof stockMoves !== 'undefined' && Array.isArray(stockMoves)) ? stockMoves : [];
    if (!moves.length) { body.innerHTML = ''; if (empty) empty.style.display = 'block'; return; }
    if (empty) empty.style.display = 'none';
    var groups = {};
    moves.forEach(function (m) { if (m.move_type === OPEN && m.reference) (groups[m.reference] = groups[m.reference] || []).push(m); });
    var done = {}, html = '';
    moves.forEach(function (m) {
      var g = (m.move_type === OPEN && m.reference) ? groups[m.reference] : null;
      if (!g) { html += row(m, false); return; }
      if (done[m.reference]) return;
      done[m.reference] = true;
      var ref = m.reference, isOpen = !!openRefs[ref];
      var qty = g.reduce(function (s, x) { return s + Number(x.qty || 0); }, 0);
      var val = g.reduce(function (s, x) { return s + Number(x.qty || 0) * Number(x.unit_cost || 0); }, 0);
      html += '<tr class="smx-group" style="background:#eef4ff;cursor:pointer;font-weight:700" onclick="StockMovesGroup.toggle(this.getAttribute(\'data-ref\'))" data-ref="' + esc(ref) + '" title="انقر لعرض/إخفاء أصناف الإذن">' +
        '<td>' + esc(g[0].move_date || '') + '</td>' +
        '<td>' + (isOpen ? '▾' : '◂') + ' 📄 إذن رصيد افتتاحي — ' + g.length + ' صنف · إجمالي القيمة ' + num(val) + '</td>' +
        '<td>' + OPEN + '</td><td>' + esc(refText(ref)) + '</td>' +
        '<td class="num stock-pos">' + num(qty) + '</td><td class="num">—</td><td class="num">—</td></tr>';
      if (isOpen) g.forEach(function (x) { html += row(x, true); });
    });
    body.innerHTML = html;
  }
  window.StockMovesGroup = { toggle: function (ref) { openRefs[ref] = !openRefs[ref]; render(); }, render: render };
  function install() { window.renderStock = render; try { renderStock = render; } catch (e) { /* ربط الاسم العام */ } render(); }
  document.addEventListener('DOMContentLoaded', function () { setTimeout(install, 0); });
  if (document.readyState !== 'loading') setTimeout(install, 0);
  window.addEventListener('load', function () { setTimeout(install, 400); });
})();
