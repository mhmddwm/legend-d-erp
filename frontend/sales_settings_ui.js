/* v98 — إعدادات المبيعات: نوع الضريبة الافتراضي وطريقة الاحتساب (تُطبَّق تلقائياً على فاتورة المبيعات)
   + تأكيد قبل حفظ فاتورة فيها بنود معفاة من الضريبة. تُحفظ على الخادم (/api/app-settings/sales). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var S = { settings: { defaultTaxType: '', taxCalcMethod: 'exclusive', confirmExempt: true }, loaded: false, saved: false, updated_by: '' }, draft = null;

  var canBc = true, negOn = null;
  function load(force) {
    api('GET', '/api/stock-moves/policy/negative').then(function (r) { negOn = !!r.allow_negative; if ($('ssNegOn')) $('ssNegOn').checked = negOn; }).catch(function () { });
    api('GET', '/api/sales-smart/below-cost').then(function (r) { canBc = !!r.can_edit; }).catch(function () { });
    if (S.loaded && !force) return Promise.resolve(S.settings);
    return api('GET', '/api/app-settings/sales').then(function (r) { S.settings = Object.assign(S.settings, r.settings || {}); S.saved = !!r.saved; S.updated_by = r.updated_by || ''; S.loaded = true; applyCases(); return S.settings; })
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
      '.ss2-sw{position:relative;display:inline-block;width:46px;height:26px}.ss2-sw input{opacity:0;width:0;height:0}.ss2-sw i{position:absolute;inset:0;background:#cbd5e1;border-radius:26px;cursor:pointer;transition:.2s}.ss2-sw i:before{content:"";position:absolute;width:20px;height:20px;top:3px;right:3px;background:#fff;border-radius:50%;transition:.2s}.ss2-sw input:checked+i{background:#16a34a}.ss2-sw input:checked+i:before{right:23px}' +
      '.ssbc-chip{background:#eef2ff;border:1px solid #c7d2fe;border-radius:999px;padding:3px 10px;font-size:12.5px}.ssbc-chip b{cursor:pointer;color:#b91c1c;margin-inline-start:6px}' +
      '.ssc-r{display:flex;gap:6px;align-items:center;flex-wrap:wrap;padding:7px 0;border-bottom:1px dashed #e3e9f1}.ssc-r select,.ssc-r input.ssc-nm{padding:6px 8px;border:1px solid #d5dde8;border-radius:8px;font:inherit}.ssc-nm{width:150px}.ssc-co{width:38px;height:32px;padding:0;border:1px solid #d5dde8;border-radius:8px;background:#fff}.ssc-sw i{display:inline-block;width:16px;height:16px;border-radius:50%;margin:0 2px;cursor:pointer;border:1px solid #fff;box-shadow:0 0 0 1px #cbd5e1}.ssc-pv{min-width:110px}.ssc-rm{border:0;background:#fee2e2;color:#b91c1c;border-radius:8px;padding:5px 9px;cursor:pointer}body.no-si-cases #siCasesField,body.no-si-cases [id$="x_case-w"]{display:none!important}' +
      '.ss2-bar{display:flex;gap:10px;align-items:center;margin-top:6px}.ss2-st{font-size:13px}.ss2-st.ok{color:#2e7d32}.ss2-st.err{color:#c62828}';
    document.head.appendChild(s);
  }

  var chgOpen = false, bcOpen = false, casesOpen = false, ICONS = ['', '⭐', '🔥', '⚠️', '✅', '❗', '💎', '🕒', '🎁', '🔒', '📌', '🚩', '❤️', '🛑'], PAL = ['#e11d48', '#f97316', '#eab308', '#16a34a', '#0ea5e9', '#6366f1', '#a855f7', '#64748b'],
    SHAPES = [['pill', 'كبسولة'], ['square', 'مربع'], ['outline', 'إطار'], ['tag', 'علم']];
  function styleOf(name, st) {
    st = st || (S.settings.specialCaseStyles || {})[name] || {}; var c = st.color || '#b45309', sh = st.shape || 'pill';
    if (sh === 'square') return 'background:' + c + ';color:#fff;border:1px solid ' + c + ';border-radius:3px';
    if (sh === 'outline') return 'background:#fff;color:' + c + ';border:2px solid ' + c + ';border-radius:7px;font-weight:700';
    if (sh === 'tag') return 'background:' + c + '1f;color:' + c + ';border:1px solid ' + c + '55;border-inline-start:5px solid ' + c + ';border-radius:2px 10px 10px 2px';
    return 'background:' + c + '22;color:' + c + ';border:1px solid ' + c + '66;border-radius:999px';
  }
  function badge(name, st) {
    if (S.settings.specialCasesEnabled === false) return '';
    var x = st || (S.settings.specialCaseStyles || {})[name] || {};
    return '<span class="si-badge" style="' + styleOf(name, x) + ';display:inline-block;padding:1px 8px;font-size:11.5px;margin-inline-start:4px;font-weight:600">' + (x.icon ? esc(x.icon) + ' ' : '') + esc(name) + '</span>';
  }
  function chargeRows() {
    var accs = (typeof accounts !== 'undefined' ? accounts : []).filter(function (a) { return !a.is_header && a.account_type !== 'assets' || true; });
    var opt = function (sel) { return '<option value="">' + (sel === 'outside' ? '— اختر الحساب —' : '— إيرادات المبيعات الافتراضي —') + '</option>' + accs.map(function (a) { return '<option value="' + esc(a.code) + '">' + esc(a.code + ' — ' + (a.name_ar || a.name || '')) + '</option>'; }).join(''); };
    return (draft.chargeTypes || []).map(function (t, i) {
      return '<div class="ssc-r ssch-r" data-i="' + i + '"><input class="ssch-nm" maxlength="60" value="' + esc(t.name) + '" placeholder="اسم الرسم (مثل: رسوم شحن)" style="width:170px;padding:6px 8px;border:1px solid #d5dde8;border-radius:8px;font:inherit">' +
        '<select class="ssch-mo"><option value="inside"' + (t.mode === 'inside' ? ' selected' : '') + '>ضمن الفاتورة (بضريبة)</option><option value="outside"' + (t.mode === 'outside' ? ' selected' : '') + '>خارج الفاتورة (على العميل)</option></select>' +
        '<select class="ssch-ac" style="max-width:260px">' + opt(t.mode).replace('value="' + esc(t.account || '') + '"', 'value="' + esc(t.account || '') + '" selected') + '</select>' +
        '<input type="number" class="ssch-da" min="0" step="any" value="' + (t.default_amount || '') + '" placeholder="مبلغ افتراضي" style="width:110px;padding:6px 8px;border:1px solid #d5dde8;border-radius:8px;font:inherit"><button type="button" class="ssc-rm ssch-rm" title="حذف">✕</button></div>';
    }).join('') || '<small style="color:#889">لا توجد أنواع — أضف نوع رسم جديد.</small>';
  }
  function caseRows() {
    draft.specialCaseStyles = draft.specialCaseStyles || {};
    return (draft.specialCases || []).map(function (n, i) {
      var st = draft.specialCaseStyles[n] || (draft.specialCaseStyles[n] = { color: PAL[i % PAL.length], icon: '', shape: 'pill' });
      return '<div class="ssc-r" data-i="' + i + '"><select class="ssc-ic" title="الأيقونة">' + ICONS.map(function (ic) { return '<option value="' + ic + '"' + (ic === (st.icon || '') ? ' selected' : '') + '>' + (ic || '— بلا —') + '</option>'; }).join('') + '</select>' +
        '<input class="ssc-nm" maxlength="30" value="' + esc(n) + '" placeholder="اسم الحالة">' +
        '<input type="color" class="ssc-co" value="' + esc(st.color || '#64748b') + '" title="اللون"><span class="ssc-sw">' + PAL.map(function (c) { return '<i data-c="' + c + '" style="background:' + c + '"></i>'; }).join('') + '</span>' +
        '<select class="ssc-sh" title="الشكل">' + SHAPES.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === (st.shape || 'pill') ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
        '<span class="ssc-pv">' + badge(n, st) + '</span><button type="button" class="ssc-rm" title="حذف">✕</button></div>';
    }).join('') || '<small style="color:#889">لا توجد حالات — أضف حالة جديدة.</small>';
  }
  function applyCases() {
    var on = S.settings.specialCasesEnabled !== false; document.body.classList.toggle('no-si-cases', !on);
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
      '<div class="ss2-sec"><div class="ss2-sh"><b>🏷️ الحالات الخاصة للفواتير</b><div>وسوم تختارها على الفاتورة وتفلتر وتبحث بها من قائمة الفواتير. لكل حالة لون وأيقونة وشكل مختلف لتسهيل الملاحظة.</div></div>' +
      '<div class="ss2-row"><div><b>تفعيل الحالات الخاصة</b><small>عند الإيقاف تختفي من نموذج الفاتورة والقائمة والفلاتر (لا تُحذف الحالات المحفوظة على الفواتير).</small></div>' +
      '<div style="display:flex;gap:10px;align-items:center"><label class="ss2-sw"><input type="checkbox" id="ssCasesOn"' + (draft.specialCasesEnabled !== false ? ' checked' : '') + '><i></i></label>' +
      '<button type="button" class="btn secondary" id="ssCasesBtn"' + (draft.specialCasesEnabled === false ? ' disabled' : '') + '>🏷️ قائمة الحالات (' + (draft.specialCases || []).length + ') ' + (casesOpen ? '▴' : '▾') + '</button></div></div>' +
      (casesOpen && draft.specialCasesEnabled !== false ? '<div class="ss2-row" style="display:block"><div id="ssCaseList">' + caseRows() + '</div><button type="button" class="btn secondary" id="ssCaseAdd" style="margin-top:8px">➕ حالة جديدة</button></div>' : '') + '</div>' +
      '<div class="ss2-sec"><div class="ss2-sh"><b>💸 الخصومات</b><div>خصم النسبة أو المبلغ على كل بند، أو على كامل الفاتورة قبل الضريبة. يظهر الخصم في الفاتورة المطبوعة وتُحتسب الضريبة على الصافي.</div></div>' +
      '<div class="ss2-row"><div><b>تفعيل الخصومات</b><small>عند الإيقاف لا تظهر حقول الخصم في الفاتورة ويرفضها النظام.</small></div><label class="ss2-sw"><input type="checkbox" id="ssDiscOn"' + (draft.discountsEnabled ? ' checked' : '') + '><i></i></label></div>' +
      (draft.discountsEnabled ? '<div class="ss2-row"><div><b>نطاق الخصم</b><small>«على البند»: حقل خصم لكل بند. «على الفاتورة»: خصم واحد على الإجمالي يُوزَّع على البنود.</small></div><div class="ss2-seg" id="ssDiscScope">' + [['line', 'على البند'], ['invoice', 'على الفاتورة'], ['both', 'الاثنان']].map(function (o) { return '<button type="button" data-v="' + o[0] + '"' + ((draft.discountScope || 'both') === o[0] ? ' class="on"' : '') + '>' + o[1] + '</button>'; }).join('') + '</div></div>' : '') + '</div>' +
      '<div class="ss2-sec"><div class="ss2-sh"><b>🚚 الرسوم الإضافية (شحن / توصيل …)</b><div>تعرّف أنواع الرسوم هنا ثم تضيفها على الفاتورة. «ضمن الفاتورة»: تدخل في الإجمالي وتخضع للضريبة كأنها بند. «خارج الفاتورة»: على ذمة العميل لكنها لا تدخل في إجمالي الفاتورة ولا ضريبتها، وتُرحَّل لحساب إيراد تختاره (مثل إيرادات أخرى).</div></div>' +
      '<div class="ss2-row"><div><b>تفعيل الرسوم الإضافية</b><small>عند الإيقاف لا يظهر حقل الرسوم في الفاتورة ويرفضها النظام.</small></div>' +
      '<div style="display:flex;gap:10px;align-items:center"><label class="ss2-sw"><input type="checkbox" id="ssChgOn"' + (draft.chargesEnabled ? ' checked' : '') + '><i></i></label>' +
      '<button type="button" class="btn secondary" id="ssChgBtn"' + (draft.chargesEnabled ? '' : ' disabled') + '>📋 أنواع الرسوم (' + (draft.chargeTypes || []).length + ') ' + (chgOpen ? '▴' : '▾') + '</button></div></div>' +
      (chgOpen && draft.chargesEnabled ? '<div class="ss2-row" style="display:block"><div id="ssChgList">' + chargeRows() + '</div><button type="button" class="btn secondary" id="ssChgAdd" style="margin-top:8px">➕ نوع رسم جديد</button></div>' : '') + '</div>' +
      '<div class="ss2-sec"><div class="ss2-sh"><b>📉 البيع بأقل من التكلفة</b><div>عند الإيقاف يرفض النظام حفظ فاتورة فيها صنف سعره الفعلي (بعد الخصم) أقل من متوسط تكلفته، إلا الأصناف التي تضيفها في قائمة المسموح لها.</div></div>' +
      '<div class="ss2-row"><div><b>السماح بالبيع بأقل من التكلفة</b><small>' + (canBc ? '' : '🔒 للعرض فقط — تعديلها يحتاج صلاحية خاصة. ') + (draft.allowBelowCost === false ? 'غير مسموح إلا للأصناف في القائمة.' : 'مسموح لكل الأصناف (يظهر تنبيه فقط).') + '</small></div>' +
      '<div style="display:flex;gap:10px;align-items:center"><label class="ss2-sw"><input type="checkbox" id="ssBcOn"' + (draft.allowBelowCost !== false ? ' checked' : '') + (canBc ? '' : ' disabled') + '><i></i></label>' +
      '<button type="button" class="btn secondary" id="ssBcBtn"' + (draft.allowBelowCost !== false ? ' disabled title="القائمة تُستخدم عند إيقاف السماح العام"' : '') + '>📋 الأصناف المسموحة (' + (draft.belowCostItems || []).length + ') ' + (bcOpen ? '▴' : '▾') + '</button></div></div>' +
      (bcOpen && draft.allowBelowCost === false ? '<div class="ss2-row" style="display:block"><div style="display:flex;gap:6px;flex-wrap:wrap"><input id="ssBcIn" list="ssBcDl" placeholder="ابحث بكود أو اسم الصنف…" style="flex:1;min-width:220px;padding:7px 9px;border:1px solid #d5dde8;border-radius:8px;font:inherit"><datalist id="ssBcDl">' + (typeof items !== 'undefined' ? items : []).filter(function (i) { return !i.is_free_text; }).slice(0, 3000).map(function (i) { return '<option value="' + esc(i.code) + '">' + esc(i.name) + '</option>'; }).join('') + '</datalist><button type="button" class="btn secondary" id="ssBcAdd">➕ إضافة</button></div>' +
        '<div id="ssBcList" style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">' + ((draft.belowCostItems || []).map(function (c) { var it = (typeof items !== 'undefined' ? items : []).find(function (x) { return x.code === c; }); return '<span class="ssbc-chip">' + esc(c) + (it ? ' — ' + esc(it.name) : '') + ' <b data-c="' + esc(c) + '">✕</b></span>'; }).join('') || '<small style="color:#889">لا توجد أصناف مستثناة.</small>') + '</div></div>' : '') + '</div>' +
      '<div class="ss2-sec"><div class="ss2-sh"><b>📦 البيع بدون رصيد (البيع بالسالب)</b><div>سياسة عامة للمخزون تسري على فواتير المبيعات ونقاط البيع معاً. عند الإيقاف يرفض النظام بيع كمية أكبر من الرصيد المتاح.</div></div>' +
      '<div class="ss2-row"><div><b>السماح بالبيع عند عدم كفاية الرصيد</b><small>عند التفعيل يصبح رصيد الصنف بالسالب ويُسجَّل بتكلفته المتوسطة. يظهر تنبيه للكاشير فقط. يُحفظ فوراً عند التغيير.</small></div><label class="ss2-sw"><input type="checkbox" id="ssNegOn"' + (negOn ? ' checked' : '') + '><i></i></label></div></div>' +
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
      S.settings = Object.assign(S.settings, r.settings); S.saved = true; S.loaded = true; draft = null; applyCases(); render(); stat('✅ تم الحفظ' + (r.changed && r.changed.length ? ' (' + r.changed.length + ' تغيير)' : ''), 'ok');
    } catch (e) { var m = (e && e.message) || 'تعذّر الحفظ'; if (/403|صلاح/.test(m)) m = 'لا تملك صلاحية تعديل إعدادات المبيعات (تحتاج صلاحية «اعتماد» في المبيعات)'; stat('⚠ ' + m, 'err'); if (b) b.disabled = false; }
  }
  document.addEventListener('change', function (e) {
    var el = e.target; if (!el || el.id !== 'ssNegOn') return;
    api('PUT', '/api/stock-moves/policy/negative', { allow_negative: el.checked }).then(function (r) { negOn = !!r.allow_negative; stat(negOn ? '✅ البيع بالسالب مسموح الآن' : '✅ البيع بالسالب غير مسموح الآن', 'ok'); })
      .catch(function (err) { el.checked = !el.checked; stat('⚠ تعذر الحفظ: ' + ((err && err.message) || ''), 'err'); });
  });
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t.closest || !t.closest('#ssRoot')) return;
    var sg = t.closest('#ssMethod button'); if (sg) { draft.taxCalcMethod = sg.dataset.v; render(); return; }
    if (t.closest('#ssSave')) save();
    if (!canBc && t.closest('#ssBcAdd, #ssBcList b')) { if (typeof toast === 'function') toast('ليس لديك صلاحية تعديل هذه القائمة', 'error'); return; }
    if (t.closest('#ssChgBtn')) { chgOpen = !chgOpen; render(); return; }
    if (t.closest('#ssChgAdd')) { (draft.chargeTypes = draft.chargeTypes || []).push({ code: '', name: 'رسوم شحن', mode: 'inside', account: '', default_amount: 0 }); render(); return; }
    var chrm = t.closest('.ssch-rm'); if (chrm) { draft.chargeTypes.splice(+chrm.closest('.ssch-r').dataset.i, 1); render(); return; }
    if (t.closest('#ssBcBtn')) { bcOpen = !bcOpen; render(); return; }
    if (t.closest('#ssBcAdd')) {
      var inp = $('ssBcIn'), v = (inp.value || '').trim(), it = (typeof items !== 'undefined' ? items : []).find(function (x) { return x.code === v || x.name === v; });
      if (!it) { if (typeof toast === 'function') toast('اختر صنفاً موجوداً من القائمة', 'error'); return; }
      draft.belowCostItems = draft.belowCostItems || []; if (draft.belowCostItems.indexOf(it.code) < 0) draft.belowCostItems.push(it.code); render(); return;
    }
    var bx = t.closest('#ssBcList b'); if (bx) { draft.belowCostItems = (draft.belowCostItems || []).filter(function (c) { return c !== bx.dataset.c; }); render(); return; }
    if (t.closest('#ssCasesBtn')) { casesOpen = !casesOpen; render(); return; }
    if (t.closest('#ssCaseAdd')) { var k = (draft.specialCases || []).length + 1, nm = 'حالة ' + k; while ((draft.specialCases || []).indexOf(nm) >= 0) nm += '+'; draft.specialCases = (draft.specialCases || []).concat(nm); (draft.specialCaseStyles = draft.specialCaseStyles || {})[nm] = { color: PAL[(k - 1) % PAL.length], icon: '', shape: 'pill' }; render(); return; }
    var rm = t.closest('.ssc-rm'); if (rm) { var ri = +rm.closest('.ssc-r').dataset.i, rn = draft.specialCases[ri]; draft.specialCases.splice(ri, 1); delete (draft.specialCaseStyles || {})[rn]; render(); return; }
    var sw = t.closest('.ssc-sw i'); if (sw) { var rw = sw.closest('.ssc-r'); caseSet(rw, { color: sw.dataset.c }); rw.querySelector('.ssc-co').value = sw.dataset.c; return; }
    var sc = t.closest('#ssDiscScope button'); if (sc) { draft.discountScope = sc.dataset.v; render(); return; }
    if (t.closest('#ssSplitPrev')) splitFlow();
  });
  function caseSet(row, patch) {
    var i = +row.dataset.i, n = draft.specialCases[i]; draft.specialCaseStyles = draft.specialCaseStyles || {};
    var st = Object.assign({}, draft.specialCaseStyles[n] || {}, patch); draft.specialCaseStyles[n] = st; row.querySelector('.ssc-pv').innerHTML = badge(n, st);
  }
  document.addEventListener('input', function (e) {
    var t = e.target; if (!t.closest || !t.closest('#ssRoot') || !draft) return;
    if (t.classList.contains('ssc-co')) caseSet(t.closest('.ssc-r'), { color: t.value });
  });
  document.addEventListener('change', function (e) {
    var t = e.target; if (!t.closest || !t.closest('#ssRoot') || !draft) return;
    if (t.id === 'ssCasesOn') { draft.specialCasesEnabled = t.checked; render(); return; }
    if (t.id === 'ssChgOn') { draft.chargesEnabled = t.checked; if (t.checked) chgOpen = true; render(); return; }
    var chr = t.closest('.ssch-r');
    if (chr) {
      var ct = draft.chargeTypes[+chr.dataset.i];
      if (t.classList.contains('ssch-nm')) ct.name = t.value.trim(); else if (t.classList.contains('ssch-mo')) { ct.mode = t.value; render(); } else if (t.classList.contains('ssch-ac')) ct.account = t.value; else if (t.classList.contains('ssch-da')) ct.default_amount = parseFloat(t.value) || 0;
      return;
    }
    if (t.id === 'ssBcOn') { draft.allowBelowCost = t.checked; if (!t.checked) bcOpen = true; render(); return; }
    if (t.id === 'ssDiscOn') { draft.discountsEnabled = t.checked; render(); return; }
    var rw = t.closest('.ssc-r');
    if (rw) {
      if (t.classList.contains('ssc-ic')) caseSet(rw, { icon: t.value }); else if (t.classList.contains('ssc-sh')) caseSet(rw, { shape: t.value }); else if (t.classList.contains('ssc-co')) caseSet(rw, { color: t.value });
      else if (t.classList.contains('ssc-nm')) {
        var i = +rw.dataset.i, old = draft.specialCases[i], nn = t.value.trim().slice(0, 30);
        if (!nn || (draft.specialCases.indexOf(nn) >= 0 && nn !== old)) { t.value = old; return; }
        draft.specialCases[i] = nn; draft.specialCaseStyles[nn] = draft.specialCaseStyles[old]; if (nn !== old) delete draft.specialCaseStyles[old]; rw.querySelector('.ssc-pv').innerHTML = badge(nn, draft.specialCaseStyles[nn]);
      }
      return;
    }
    if (t.id === 'ssTax') draft.defaultTaxType = t.value; else if (t.id === 'ssConfirm') draft.confirmExempt = t.checked; else if (t.id === 'ssRoundMode') draft.roundMode = t.value; else if (t.id === 'ssRoundStep') draft.roundStep = Number(t.value);;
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
  window.SalesSettings = { reload: function () { return load(true); }, badge: badge, caseStyle: styleOf, applyCases: applyCases, load: load, get: function () { return S.settings; }, apply: applyToForm };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(init, 0); }); else setTimeout(init, 0);
  document.addEventListener('erp:loaded', function () { load(true).then(function () { var b = $('siNewFormBox'); if (b && b.style.display === 'block') info(); }); });
})();
