/* v66 — «الخصم والتسوية» أسفل فاتورة المشتريات (المباشرة + من إذن استلام)
   • الخصم: قبل الضريبة (يُوزَّع على الأصناف ويخفّض الوعاء الضريبي وتكلفة الصنف) — نسبة % أو مبلغ.
   • التسوية: بعد الضريبة (+ زيادة / − نقص) — تُقيَّد في حساب «فروقات وتسويات المشتريات». */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var latin = function (s) { return (window.latinDigits ? window.latinDigits(s) : String(s)); };
  var num = function (v) { var n = parseFloat(latin(v == null ? '' : v)); return isFinite(n) ? n : 0; };

  function css() {
    if ($('iadjCss')) return;
    var s = document.createElement('style'); s.id = 'iadjCss';
    s.textContent = '.iadj{background:#fff;border:1px solid #dfe6f0;border-radius:14px;padding:14px 16px;margin:12px 0}' +
      '.iadj-t{font-weight:800;color:#1A3257;font-size:15px;margin-bottom:10px;display:flex;align-items:center;gap:8px}' +
      '.iadj-g{display:grid;grid-template-columns:1fr 1fr;gap:14px 22px}@media(max-width:760px){.iadj-g{grid-template-columns:1fr}}' +
      '.iadj-f label{display:block;font-size:13px;font-weight:700;color:#334;margin-bottom:5px}' +
      '.iadj-f small{display:block;color:#7a8898;font-size:12px;margin-top:4px;line-height:1.7}' +
      '.iadj-r{display:flex;gap:6px;align-items:center}.iadj-r input{flex:1;min-width:0;padding:9px 10px;border:1px solid #cfd8e3;border-radius:9px;font:inherit;font-weight:700}' +
      '.iadj-r input.note{font-weight:400;direction:rtl;text-align:right}' +
      '.iadj-tg{border:1px solid #cfd8e3;background:#f3f6fa;border-radius:9px;min-width:46px;height:38px;cursor:pointer;font:inherit;font-weight:800;color:#1A3257}' +
      '.iadj-tg:hover{background:#e3ebf5}.iadj-pill{display:inline-block;font-size:11px;font-weight:800;padding:2px 8px;border-radius:10px;margin-inline-start:6px}' +
      '.iadj-pill.pre{background:#e8f1ff;color:#1d4a85}.iadj-pill.post{background:#fff3e0;color:#8a5a00}';
    document.head.appendChild(s);
  }

  function html(p) {
    return '<div class="iadj" id="' + p + 'AdjCard"><div class="iadj-t">🧮 الخصم والتسوية</div><div class="iadj-g">' +
      '<div class="iadj-f"><label>خصم على الفاتورة <span class="iadj-pill pre">قبل الضريبة</span></label>' +
      '<div class="iadj-r"><input id="' + p + 'DiscVal" type="text" inputmode="decimal" data-num="1" autocomplete="off" placeholder="0">' +
      '<button type="button" class="iadj-tg" id="' + p + 'DiscType" data-type="amt" title="تبديل: مبلغ / نسبة %">ر.س</button></div>' +
      '<small>يُوزَّع على الأصناف بنسبة قيمتها، فيخفّض الضريبة وتكلفة الصنف.</small></div>' +
      '<div class="iadj-f"><label>تسوية <span class="iadj-pill post">بعد الضريبة</span></label>' +
      '<div class="iadj-r"><input id="' + p + 'AdjVal" type="text" inputmode="decimal" data-num="1" data-neg="1" autocomplete="off" placeholder="0  (سالب = نقص)">' +
      '<input id="' + p + 'AdjNote" class="note" type="text" maxlength="200" placeholder="سبب التسوية (اختياري)"></div>' +
      '<small>موجب = زيادة على المستحق للمورد، سالب = نقص. مثال: تقريب أو فرق شحن. تُسجَّل في حساب فروقات وتسويات المشتريات.</small></div>' +
      '</div></div>';
  }

  function read(p) {
    var v = num(($(p + 'DiscVal') || {}).value), t = ($(p + 'DiscType') || {}).dataset ? $(p + 'DiscType').dataset.type : 'amt';
    return {
      pct: t === 'pct' ? Math.min(Math.max(v, 0), 100) : 0, amt: t === 'amt' ? Math.max(v, 0) : 0,
      adj: +num(($(p + 'AdjVal') || {}).value).toFixed(2), note: (($(p + 'AdjNote') || {}).value || '').trim()
    };
  }
  function payload(p) {
    var a = read(p);
    return { invoice_discount_pct: a.pct, invoice_discount_amount: a.amt, adjustment_amount: a.adj, adjustment_note: a.note || null };
  }
  function state(p) { var d = $(p + 'DiscType'); return { v: ($(p + 'DiscVal') || {}).value || '', t: d ? d.dataset.type : 'amt', a: ($(p + 'AdjVal') || {}).value || '', n: ($(p + 'AdjNote') || {}).value || '' }; }
  function setType(p, t) { var b = $(p + 'DiscType'); if (b) { b.dataset.type = t; b.textContent = t === 'pct' ? '%' : 'ر.س'; } }
  function restore(p, s) { s = s || {}; if ($(p + 'DiscVal')) $(p + 'DiscVal').value = s.v || ''; setType(p, s.t || 'amt'); if ($(p + 'AdjVal')) $(p + 'AdjVal').value = s.a || ''; if ($(p + 'AdjNote')) $(p + 'AdjNote').value = s.n || ''; }
  function reset(p) { restore(p, {}); }
  function fire(p) { var f = { dinv: window.recalcDinvTotals, pinv: window.recalcPinvTotals }[p]; if (typeof f === 'function') try { f(); } catch (e) { } try { document.dispatchEvent(new CustomEvent('iadj:change', { detail: p })); } catch (e) { } }

  function mount(p, anchorSel, where) {
    if ($(p + 'AdjCard')) return;
    var a = document.querySelector(anchorSel); if (!a) return;
    css(); a.insertAdjacentHTML(where || 'beforebegin', html(p));
  }
  function boot() {
    mount('dinv', '#dinvFormBox .dv-bar');
    mount('pinv', '#pinvNewFormBox .totals-box');
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.iadj-tg'); if (!b) return;
    var p = b.id.replace('DiscType', ''); setType(p, b.dataset.type === 'pct' ? 'amt' : 'pct'); fire(p);
  });
  document.addEventListener('input', function (e) {
    var id = e.target && e.target.id || ''; var m = /^(dinv|pinv)(DiscVal|AdjVal|AdjNote)$/.exec(id); if (m) fire(m[1]);
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.InvoiceAdjust = { read: read, payload: payload, state: state, restore: restore, reset: reset, mount: boot };
})();
