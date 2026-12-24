/* v106 — خانة «مسموح بيعه بأقل من التكلفة» في شاشة المنتج (القائمة نفسها في إعدادات المبيعات، وتتطلب صلاحية خاصة) */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var ST = { items: [], can: false, allow: true, loaded: false }, initial = false;
  function load() {
    return api('GET', '/api/sales-smart/below-cost').then(function (r) { ST = { items: r.items || [], can: !!r.can_edit, allow: r.allow !== false, loaded: true }; }).catch(function () { });
  }
  function ensureField() {
    if ($('itemBelowCost')) return;
    var mp = $('itemMinPrice'); if (!mp || !mp.parentNode) return;
    var d = document.createElement('div'); d.className = 'field'; d.id = 'itemBcField';
    d.innerHTML = '<label>البيع بأقل من التكلفة</label><label style="display:flex;gap:6px;align-items:center;font-weight:normal"><input type="checkbox" id="itemBelowCost" style="width:auto"> مسموح ببيع هذا الصنف بأقل من تكلفته</label><small id="itemBcNote" style="color:#889"></small>';
    mp.parentNode.parentNode.insertBefore(d, mp.parentNode.nextSibling);
  }
  function paint(code) {
    ensureField(); var cb = $('itemBelowCost'); if (!cb) return;
    cb.checked = !!code && ST.items.indexOf(code) >= 0; initial = cb.checked; cb.disabled = !ST.can;
    var n = $('itemBcNote');
    if (n) n.textContent = !ST.can ? 'تعديل هذه الخاصية يحتاج صلاحية «إدارة الأصناف المسموح بيعها بأقل من التكلفة».' : (ST.allow ? 'السماح العام مفعّل حالياً في إعدادات المبيعات، فلا أثر لهذه الخانة إلا عند إيقافه.' : 'السماح العام موقوف — هذه الخانة تستثني هذا الصنف.');
  }
  function wrap(name, fn) { var o = window[name]; if (typeof o !== 'function' || o.__bc) return; var w = fn(o); w.__bc = true; window[name] = w; try { eval(name + ' = w'); } catch (e) { } }
  function init() {
    wrap('editItem', function (o) { return function (code) { var r = o.apply(this, arguments); load().then(function () { paint(String(code)); }); return r; }; });
    wrap('cancelItemEdit', function (o) { return function () { var r = o.apply(this, arguments); var cb = $('itemBelowCost'); if (cb) { cb.checked = false; initial = false; } return r; }; });
    wrap('submitItem', function (o) {
      return async function () {
        var cb = $('itemBelowCost'), want = cb ? cb.checked : false, can = ST.can && cb && !cb.disabled, ch = can && want !== initial;
        var code = (($('itemEditCode') || {}).value || ($('itemCode') || {}).value || '').trim();
        var r = await o.apply(this, arguments);
        var closed = $('itemFormBox') && getComputedStyle($('itemFormBox')).display === 'none';
        if (ch && closed && code && (typeof items !== 'undefined' ? items : []).some(function (i) { return String(i.code) === code; })) {
          try { var x = await api('PUT', '/api/sales-smart/below-cost-item', { code: code, allowed: want }); ST.items = x.items || ST.items; if (window.SalesSettings && SalesSettings.reload) SalesSettings.reload(); } catch (e) { alert(e.message || 'تعذّر تعديل السماح بالبيع بأقل من التكلفة'); }
        }
        return r;
      };
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(init, 300); }); else setTimeout(init, 300);
  document.addEventListener('erp:loaded', function () { init(); });
  setInterval(init, 800);   // بعض الشاشات تعيد تعريف الدوال لاحقاً؛ نُعيد اللف عند الحاجة
})();
