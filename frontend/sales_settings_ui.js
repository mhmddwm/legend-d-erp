/* v98 — إعدادات المبيعات: نوع الضريبة الافتراضي وطريقة الاحتساب (تُطبَّق تلقائياً على فاتورة المبيعات)
   + تأكيد قبل حفظ فاتورة فيها بنود معفاة من الضريبة. تُحفظ على الخادم (/api/app-settings/sales). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var S = { settings: { defaultTaxType: '', taxCalcMethod: 'exclusive', confirmExempt: true }, loaded: false, saved: false, updated_by: '' }, draft = null;

  function load(force) {
    if (S.loaded && !force) return Promise.resolve(S.settings);
    return api('GET', '/api/app-settings/sales').then(function (r) { S.settings = Object.assign(S.settings, r.settings || {}); S.saved = !!r.saved; S.updated_by = r.updated_by || ''; S.loaded = true; return S.settings; })
      .catch(function () { return S.settings; });
  }
  function taxLabel(code) {
    var t = (typeof taxTypes !== 'undefined' ? taxTypes : []).find(function (x) { return x.code === code; });
    return t ? (typeof taxLbl === 'function' ? taxLbl(t) : (t.name_ar || t.code)) : code;
  }

  /* ---------- تطبيق الافتراضيات على نموذج الفاتورة ---------- */
  function info() {
    var el = $('siTaxInfo'); if (!el) return; var s = S.settings;
    el.innerHTML = s.defaultTaxType
      ? '🧾 الضريبة: <b>' + esc(taxLabel(s.defaultTaxType)) + '</b> — الأسعار <b>' + (s.taxCalcMethod === 'inclusive' ? 'شاملة الضريبة' : 'غير شاملة الضريبة') + '</b>. لاستثناء بند من الضريبة أشّر خانة «معفى» بجانبه. <small>(يُضبط من إعدادات المبيعات)</small>'
      : '🧾 الفاتورة بدون ضريبة. لتفعيل ضريبة افتراضية حدّدها من «المبيعات ← إعدادات المبيعات».';
  }
  function applyToForm() {
    var t = $('siTaxType'), m = $('siTaxCalcMethod'); if (!t || !m || window.__siEditing) return;
    var code = S.settings.defaultTaxType || '';
    if (code && ![].some.call(t.options, function (o) { return o.value === code; })) { var op = document.createElement('option'); op.value = code; op.textContent = taxLabel(code); t.appendChild(op); }
    t.value = code; m.value = S.settings.taxCalcMethod || 'exclusive';
    info(); try { recalcSiTotals(); } catch (e) { }
  }
  function wrapToggle() {
    var prev = window.toggleSalesInvoiceNewForm; if (typeof prev !== 'function' || prev.__ss) return;
    var w = function () {
      var r = prev.apply(this, arguments), box = $('siNewFormBox');
      if (box && box.style.display !== 'none') { if (S.loaded) applyToForm(); else load().then(applyToForm); }
      return r;
    };
    w.__ss = true; window.toggleSalesInvoiceNewForm = w; try { toggleSalesInvoiceNewForm = w; } catch (e) { }
  }
  /* ---------- تأكيد قبل الحفظ عند وجود بنود معفاة ---------- */
  function wrapSubmit() {
    var prev = window.submitSalesInvoice; if (typeof prev !== 'function' || prev.__ssx) return;
    var w = async function () {
      var self = this, args = arguments;
      try { if (!S.loaded) await load(true); applyToForm(); } catch (e) { }    // الحقلان مخفيان: تُفرض الإعدادات دائماً عند الحفظ (حتى لو فُتح النموذج من مسار آخر)
      try {
        var tax = ($('siTaxType') || {}).value, dn = ($('siDeliveryNote') || {}).value;
        if (tax && !dn && S.settings.confirmExempt !== false) {
          var ex = (siLines || []).filter(function (l) { return l.exempt && (l.itemCode || l.free) && l.qty > 0; });
          if (ex.length) {
            var names = ex.map(function (l) { if (l.free) return '• ' + (l.description || 'بند حر'); var it = (items || []).find(function (i) { return i.code === l.itemCode; }); return '• ' + (it ? it.name : l.itemCode); }).join('\n');
            if (!window.confirm('⚠️ تنبيه: في الفاتورة ' + ex.length + ' بند معفى من الضريبة:\n\n' + names + '\n\nلن تُحتسب ضريبة على هذه البنود. هل تريد حفظ الفاتورة؟')) return;
          }
        }
      } catch (e) { }
      return prev.apply(self, args);
    };
    w.__ssx = true; window.submitSalesInvoice = w; try { submitSalesInvoice = w; } catch (e) { }
  }

  /* ---------- شاشة الإعدادات ---------- */
  function css() {
    if ($('ssCss')) return; var s = document.createElement('style'); s.id = 'ssCss';
    s.textContent = '.ss2-wrap{max-width:820px;margin:0 auto;padding:18px 14px 70px;direction:rtl}.ss2-wrap h2{margin:0 0 4px;font-size:22px;color:var(--ink-2,#1A3257)}.ss2-wrap>p{margin:0 0 14px;color:#5b6b80;font-size:14px}' +
      '.ss2-sec{background:#fff;border:1px solid #e3e9f1;border-radius:14px;margin-bottom:14px;overflow:hidden}.ss2-sh{padding:13px 18px;background:#f7f9fc;border-bottom:1px solid #e3e9f1}.ss2-sh b{font-size:16px}.ss2-sh div{font-size:13px;color:#667789;margin-top:3px}' +
      '.ss2-row{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:13px 18px;border-bottom:1px solid #f0f3f8}.ss2-row:last-child{border:0}.ss2-row b{display:block;font-size:14.5px}.ss2-row small{display:block;color:#7a8898;font-size:12.5px;margin-top:2px;line-height:1.6}' +
      '.ss2-row select{padding:8px 10px;border:1px solid #d5dde8;border-radius:9px;font:inherit;min-width:220px;background:#fff}.ss2-seg{display:inline-flex;border:1px solid #d5dde8;border-radius:9px;overflow:hidden}.ss2-seg button{border:0;background:#fff;padding:8px 14px;font:inherit;cursor:pointer}.ss2-seg button.on{background:#1565c0;color:#fff}' +
      '.ss2-bar{display:flex;gap:10px;align-items:center;margin-top:6px}.ss2-st{font-size:13px}.ss2-st.ok{color:#2e7d32}.ss2-st.err{color:#c62828}';
    document.head.appendChild(s);
  }
  function render() {
    var root = $('panel-sales_settings'); if (!root) return; css();
    if (!draft) draft = Object.assign({}, S.settings);
    var opts = '<option value="">— بدون ضريبة —</option>' + (typeof taxTypes !== 'undefined' ? taxTypes : []).map(function (t) { return '<option value="' + esc(t.code) + '"' + (t.code === draft.defaultTaxType ? ' selected' : '') + '>' + esc(typeof taxLbl === 'function' ? taxLbl(t) : t.code) + '</option>'; }).join('');
    root.innerHTML = '<div class="ss2-wrap" id="ssRoot"><h2>⚙️ إعدادات المبيعات</h2><p>تُطبَّق تلقائياً على كل فاتورة مبيعات جديدة، ولا حاجة لاختيارها في كل فاتورة.</p>' +
      '<div class="ss2-sec"><div class="ss2-sh"><b>🧾 الضريبة</b><div>الافتراضي لكل فاتورة. يمكن استثناء بند بعينه من داخل الفاتورة بخانة «معفى».</div></div>' +
      '<div class="ss2-row"><div><b>نوع الضريبة الافتراضي</b><small>اتركه «بدون ضريبة» إن كانت مبيعاتك غير خاضعة.</small></div><select id="ssTax">' + opts + '</select></div>' +
      '<div class="ss2-row"><div><b>طريقة احتساب الضريبة</b><small>«شاملة»: السعر المكتوب يتضمن الضريبة. «غير شاملة»: تُضاف الضريبة فوق السعر.</small></div><div class="ss2-seg" id="ssMethod"><button type="button" data-v="exclusive" class="' + (draft.taxCalcMethod !== 'inclusive' ? 'on' : '') + '">غير شاملة</button><button type="button" data-v="inclusive" class="' + (draft.taxCalcMethod === 'inclusive' ? 'on' : '') + '">شاملة</button></div></div></div>' +
      '<div class="ss2-sec"><div class="ss2-sh"><b>🔔 التنبيهات</b></div><div class="ss2-row"><div><b>تأكيد قبل حفظ فاتورة فيها بنود معفاة من الضريبة</b><small>تظهر رسالة بأسماء البنود المعفاة قبل الحفظ لتفادي الخطأ.</small></div><input type="checkbox" id="ssConfirm" ' + (draft.confirmExempt !== false ? 'checked' : '') + ' style="width:20px;height:20px"></div></div>' +
      '<div class="ss2-sec"><div class="ss2-sh"><b>🔢 تقريب الأرقام العشرية</b><div>يُقرَّب إجمالي الفاتورة النهائي، ويُرحَّل الفرق في سطر مستقل «فرق تقريب» بالقيد (على حساب إيرادات المبيعات). الضريبة لا تُقرَّب.</div></div>' +
      '<div class="ss2-row"><div><b>نمط التقريب</b></div><select id="ssRoundMode">' + [['none', 'بدون تقريب'], ['nearest', 'لأقرب قيمة'], ['up', 'للأعلى دائماً'], ['down', 'للأسفل دائماً']].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === (draft.roundMode || 'none') ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
      '<div class="ss2-row"><div><b>خطوة التقريب</b><small>مثال: 0.05 ← 12.33 تصبح 12.35</small></div><select id="ssRoundStep">' + [0.01, 0.05, 0.1, 0.25, 0.5, 1].map(function (v) { return '<option value="' + v + '"' + (Number(draft.roundStep) === v ? ' selected' : '') + '>' + v + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="ss2-sec"><div class="ss2-sh"><b>🏷️ الحالات الخاصة للفواتير</b><div>وسوم تختارها على الفاتورة وتفلتر وتبحث بها من قائمة الفواتير (سطر لكل حالة).</div></div>' +
      '<div class="ss2-row" style="display:block"><textarea id="ssCases" rows="5" style="width:100%;padding:8px;border:1px solid #d5dde8;border-radius:9px;font:inherit">' + esc((draft.specialCases || []).join('\n')) + '</textarea></div></div>' +
      '<div class="ss2-sec"><div class="ss2-sh"><b>🧩 فصل القيود القديمة</b></div><div class="ss2-row"><div><b>فصل قيد التكلفة عن قيد المبيعات للفواتير والمرتجعات السابقة</b><small>الفواتير المنشأة قبل التحديث قيدها واحد مدمج. تُعاين الأعداد أولاً ثم تؤكد التنفيذ. الفترات المقفلة تُتخطّى والعملية آمنة للتكرار.</small></div><div><button type="button" class="btn secondary" id="ssSplitPrev">👁️ معاينة</button> <span id="ssSplitOut" style="margin-inline-start:8px"></span></div></div></div>' +
      '<div class="ss2-bar"><button type="button" class="btn" id="ssSave">💾 حفظ الإعدادات</button><span class="ss2-st" id="ssStat">' + (S.saved && S.updated_by ? 'آخر تعديل: ' + esc(S.updated_by) : '') + '</span></div></div>';
  }
  function stat(t, c) { var e = $('ssStat'); if (e) { e.textContent = t; e.className = 'ss2-st ' + (c || ''); } }
  async function splitFlow() {
    var out = $('ssSplitOut'), say = function (m) { if (out) out.textContent = m; };
    try {
      say('جارٍ المعاينة…');
      var p = await api('POST', '/api/sales-invoices/split-legacy-journals?dry_run=true');
      var n = (p.invoices || 0) + (p.returns || 0) + (p.vat_fixed || 0);
      if (!n) { say('✅ لا توجد قيود تحتاج فصلاً' + (p.skipped_locked ? ' (' + p.skipped_locked + ' في فترة مقفلة)' : '')); return; }
      var msg = 'سيتم فصل: ' + p.invoices + ' فاتورة، ' + p.returns + ' مرتجع' + (p.vat_fixed ? '، وإظهار الضريبة منفصلة في ' + p.vat_fixed : '') + (p.skipped_locked ? '\n(سيُتخطّى ' + p.skipped_locked + ' في فترة مقفلة)' : '') + '\n\nيُنصح بنسخة احتياطية قبل التنفيذ. متابعة؟';
      if (!confirm(msg)) { say('أُلغي'); return; }
      say('جارٍ التنفيذ…');
      var r = await api('POST', '/api/sales-invoices/split-legacy-journals?dry_run=false');
      say('✅ تم: ' + r.invoices + ' فاتورة، ' + r.returns + ' مرتجع'); try { await loadAll(); } catch (e) { }
    } catch (e) { say('❌ ' + ((e && e.message) || 'تعذّر التنفيذ')); }
  }
  async function save() {
    var b = $('ssSave'); if (b) b.disabled = true; stat('جارٍ الحفظ…');
    try {
      var r = await api('PUT', '/api/app-settings/sales', { settings: draft });
      S.settings = Object.assign(S.settings, r.settings); S.saved = true; S.loaded = true; draft = null; render(); stat('✅ تم الحفظ' + (r.changed && r.changed.length ? ' (' + r.changed.length + ' تغيير)' : ''), 'ok');
    } catch (e) { var m = (e && e.message) || 'تعذّر الحفظ'; if (/403|صلاح/.test(m)) m = 'لا تملك صلاحية تعديل إعدادات المبيعات (تحتاج صلاحية «اعتماد» في المبيعات)'; stat('⚠ ' + m, 'err'); if (b) b.disabled = false; }
  }
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t.closest || !t.closest('#ssRoot')) return;
    var sg = t.closest('#ssMethod button'); if (sg) { draft.taxCalcMethod = sg.dataset.v; render(); return; }
    if (t.closest('#ssSave')) save();
    if (t.closest('#ssSplitPrev')) splitFlow();
  });
  document.addEventListener('change', function (e) {
    var t = e.target; if (!t.closest || !t.closest('#ssRoot') || !draft) return;
    if (t.id === 'ssTax') draft.defaultTaxType = t.value; else if (t.id === 'ssConfirm') draft.confirmExempt = t.checked; else if (t.id === 'ssRoundMode') draft.roundMode = t.value; else if (t.id === 'ssRoundStep') draft.roundStep = Number(t.value); else if (t.id === 'ssCases') draft.specialCases = t.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
  });
  function wrapTab() {
    var prev = window.activateTab; if (typeof prev !== 'function' || prev.__ss) return;
    var w = function (tab) { var r = prev.apply(this, arguments); if (tab === 'sales_settings') { draft = null; load(true).then(render); } return r; };
    w.__ss = true; window.activateTab = w; try { activateTab = w; } catch (e) { }
  }
  function watchForm() {
    var box = $('siNewFormBox'); if (!box || box.__ssw) return; box.__ssw = 1;
    new MutationObserver(function () { if (box.style.display !== 'none' && box.style.display !== '') { if (S.loaded) applyToForm(); else load().then(applyToForm); } }).observe(box, { attributes: true, attributeFilter: ['style', 'class'] });
  }
  function init() { wrapToggle(); wrapSubmit(); wrapTab(); watchForm(); load(); }
  window.SalesSettings = { load: load, get: function () { return S.settings; }, apply: applyToForm };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(init, 0); }); else setTimeout(init, 0);
  document.addEventListener('erp:loaded', function () { load(true).then(function () { var b = $('siNewFormBox'); if (b && b.style.display === 'block') info(); }); });
})();
