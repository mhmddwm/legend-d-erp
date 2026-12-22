/* v64 — شاشة سياسات المشتريات: تُحفظ على الخادم وتُطبَّق على الخادم نفسه.
   كل عنصر هنا له أثر فعلي؛ الأفكار غير المنفَّذة بعد مذكورة في قسم «قريباً» فقط. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  var SECTIONS = [
    { id: 'defaults', icon: '🧾', title: 'القيم الافتراضية', sub: 'تُعبَّأ تلقائياً عند فتح أي مستند شراء جديد، ويمكن تغييرها داخل المستند.', f: [
      { k: 'defaultBranch', t: 'select', src: 'branches', label: 'الفرع الافتراضي' },
      { k: 'defaultWarehouseId', t: 'select', src: 'warehouses', label: 'المخزن الافتراضي' },
      { k: 'defaultCostCenter', t: 'select', src: 'costCenters', label: 'مركز التكلفة الافتراضي' },
      { k: 'defaultPaymentTerms', t: 'num', label: 'مدة السداد الافتراضية', unit: 'يوم', hint: 'تُستخدم لحساب تاريخ استحقاق الفاتورة.' },
      { k: 'defaultTaxType', t: 'select', src: 'taxTypes', label: 'نوع الضريبة الافتراضي' },
      { k: 'taxCalcMethod', t: 'seg', label: 'طريقة احتساب الضريبة', opts: [['exclusive', 'السعر لا يشمل الضريبة'], ['inclusive', 'السعر شامل الضريبة']] }
    ] },
    { id: 'entry', icon: '⌨️', title: 'إدخال الفواتير', sub: 'ضوابط تُطبَّق عند حفظ الفاتورة، ولا يمكن تجاوزها من المتصفح.', f: [
      { k: 'directInvoiceEnabled', t: 'bool', label: 'السماح بالفاتورة المباشرة', hint: 'فاتورة شراء بدون أمر شراء ولا إذن استلام منفصل. عند الإيقاف يجب المرور بدورة الشراء الكاملة.' },
      { k: 'allowDuplicateLines', t: 'bool', label: 'السماح بتكرار الصنف في أكثر من سطر', hint: 'مفيد لإضافة الكمية المجانية في سطر مستقل.' },
      { k: 'allowZeroCostLines', t: 'bool', label: 'السماح بسطر بتكلفة صفرية', hint: 'عند الإيقاف يُرفض أي سطر تكلفته صفر، حتى لو كان هدية.' },
      { k: 'allowFreeTextItems', t: 'bool', label: 'السماح بالإدخال الحر اليدوي للمنتجات', hint: 'عند التفعيل تظهر في فاتورة الشراء المباشرة خانة «إدخال حر»: اكتب أي كلمة أو جملة لمنتج غير مسجَّل فيُحفظ البند ولا يدخل المخزون، وتُحمَّل تكلفته على حساب تكلفة المبيعات. البنود الحرة لا تُرجَع كمرتجع.' },
      { k: 'requireSupplierInvoiceNo', t: 'bool', label: 'رقم فاتورة المورد إلزامي' },
      { k: 'duplicateSupplierInvoice', t: 'seg', label: 'تكرار رقم فاتورة المورد لنفس المورد', opts: [['warn', 'مسموح'], ['block', 'ممنوع']] }
    ] },
    { id: 'dates', icon: '📅', title: 'التواريخ', sub: 'للحد من الأخطاء ومنع تعديل الأرقام بأثر رجعي.', f: [
      { k: 'maxBackdateDays', t: 'num', label: 'أقصى رجوع بتاريخ المستند', unit: 'يوم', hint: '٠ يعني بلا حد.' },
      { k: 'allowFutureDates', t: 'bool', label: 'السماح بتاريخ مستقبلي' }
    ] },
    { id: 'po', icon: '✅', title: 'اعتماد أوامر الشراء', sub: 'متى يصبح أمر الشراء معتمداً؟', f: [
      { k: 'poApprovalMode', t: 'seg', label: 'سياسة الاعتماد', opts: [['always', 'كل أمر يحتاج اعتماداً'], ['threshold', 'اعتماد تلقائي تحت مبلغ'], ['never', 'اعتماد تلقائي دائماً']] },
      { k: 'poAutoApproveBelow', t: 'num', label: 'يُعتمد تلقائياً إذا كان الإجمالي حتى', unit: 'ريال', showIf: function (v) { return v.poApprovalMode === 'threshold'; } }
    ] },
    { id: 'recv', icon: '📦', title: 'الاستلام والمطابقة', sub: 'ما الفرق المقبول بين المطلوب والمستلم والمفوتر.', f: [
      { k: 'overReceiptMaxPct', t: 'num', label: 'أقصى زيادة في الاستلام عن أمر الشراء', unit: '%', showIf: function (v) { return !v.overReceiptUnlimited; } },
      { k: 'overReceiptUnlimited', t: 'bool', label: 'بدون حد لزيادة الاستلام', hint: 'ما زال سبب الاستثناء مطلوباً عند الزيادة.' },
      { k: 'invoiceMatchTolerancePct', t: 'num', label: 'فرق مقبول بين الفاتورة والاستلام', unit: '%', hint: 'يُستخدم في المطابقة عند فوترة إذن استلام.' }
    ] },
    { id: 'price', icon: '📈', title: 'رقابة الأسعار', sub: 'تنبيه عند اختلاف سعر الشراء عن آخر سعر.', f: [
      { k: 'priceVarianceWarnPct', t: 'num', label: 'نسبة التغيّر التي تُظهر تنبيهاً', unit: '%', hint: '٠ يعني إيقاف التنبيه.' },
      { k: 'priceVarianceConfirm', t: 'bool', label: 'طلب تأكيد قبل اعتماد الفاتورة عند تجاوز النسبة' }
    ] }
  ];
  var SOON = ['تكاليف إضافية على الاستلام (شحن وجمارك)', 'تقييم الموردين تلقائياً', 'القائمة السوداء للموردين', 'حد أدنى لعروض الأسعار قبل أمر الشراء', 'مستويات اعتماد متعددة', 'تنبيهات استحقاق الأوامر والفواتير'];
  var state = {}, base = {}, q = '';

  function css() {
    if ($('psetCss')) return;
    var s = document.createElement('style'); s.id = 'psetCss';
    s.textContent = '\
.ps-wrap{max-width:980px;margin:0 auto;padding:18px 14px 90px;direction:rtl}\
.ps-head h2{margin:0 0 4px;font-size:22px;color:var(--ink-2,#1A3257)}.ps-head p{margin:0;color:#5b6b80;font-size:14px}\
.ps-tools{display:flex;gap:10px;align-items:center;margin:16px 0;flex-wrap:wrap}\
.ps-search{flex:1;min-width:220px;padding:10px 14px;border:1px solid #d5dde8;border-radius:10px;font:inherit;background:#fff}\
.ps-note{padding:10px 14px;border-radius:10px;font-size:13px;margin-bottom:12px}.ps-note.info{background:#eef5ff;color:#1d4a85}.ps-note.warn{background:#fff6e5;color:#8a5a00}\
.ps-sec{background:#fff;border:1px solid #e3e9f1;border-radius:14px;margin-bottom:14px;overflow:hidden}\
.ps-sh{padding:14px 18px;background:#f7f9fc;border-bottom:1px solid #e3e9f1}.ps-sh b{font-size:16px;color:var(--ink-2,#1A3257)}.ps-sh div{font-size:13px;color:#667789;margin-top:3px}\
.ps-row{display:flex;justify-content:space-between;align-items:center;gap:18px;padding:13px 18px;border-bottom:1px solid #f0f3f8}.ps-row:last-child{border-bottom:0}\
.ps-lab{flex:1;min-width:0}.ps-lab b{display:block;font-weight:600;font-size:14.5px;color:#1c2a3d}.ps-lab small{display:block;color:#7a8898;font-size:12.5px;margin-top:2px;line-height:1.6}\
.ps-ctl{display:flex;align-items:center;gap:8px}.ps-ctl select,.ps-ctl input[type=text]{padding:8px 10px;border:1px solid #d5dde8;border-radius:9px;font:inherit;min-width:150px;background:#fff}.ps-ctl input[type=text]{width:110px;min-width:0;text-align:center}\
.ps-unit{color:#667789;font-size:13px}\
.ps-sw{position:relative;width:46px;height:26px;display:inline-block}.ps-sw input{opacity:0;width:0;height:0}.ps-sw span{position:absolute;inset:0;background:#c9d2de;border-radius:26px;cursor:pointer;transition:.2s}.ps-sw span:before{content:"";position:absolute;width:20px;height:20px;top:3px;right:3px;background:#fff;border-radius:50%;transition:.2s;box-shadow:0 1px 3px #0003}.ps-sw input:checked+span{background:#1f7a4d}.ps-sw input:checked+span:before{transform:translateX(-20px)}.ps-sw input:focus-visible+span{outline:2px solid #2E4D7A;outline-offset:2px}\
.ps-seg{display:inline-flex;border:1px solid #d5dde8;border-radius:10px;overflow:hidden;background:#fff}.ps-seg button{border:0;background:transparent;padding:8px 13px;font:inherit;font-size:13px;cursor:pointer;color:#455468}.ps-seg button+button{border-right:1px solid #e3e9f1}.ps-seg button.on{background:#1A3257;color:#fff}\
.ps-soon{display:flex;flex-wrap:wrap;gap:8px;padding:14px 18px}.ps-soon span{background:#f1f4f9;color:#6b7a8d;border-radius:20px;padding:5px 12px;font-size:12.5px}\
.ps-bar{position:fixed;bottom:0;left:0;right:0;background:#fff;border-top:1px solid #e3e9f1;padding:11px 20px;display:flex;gap:10px;justify-content:flex-start;align-items:center;z-index:50;box-shadow:0 -4px 16px #0000000d;direction:rtl}\
body.vertical-layout .ps-bar{right:var(--sidebar-w,0)}body.vertical-layout .ps-bar .st{margin-inline-start:auto}@media(max-width:720px){body.vertical-layout .ps-bar{right:0}}\
.ps-bar .st{margin-inline-start:auto;font-size:13px;color:#667789}.ps-bar .st.dirty{color:#b45f00;font-weight:600}.ps-bar .st.ok{color:#1f7a4d}.ps-bar .st.err{color:#c62828}\
@media(max-width:640px){.ps-row{flex-direction:column;align-items:stretch}.ps-ctl{justify-content:space-between}}';
    document.head.appendChild(s);
  }

  function norm(t) { return String(t || '').replace(/[ً-ٟـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase(); }
  function sources(name) {
    var g = function (n) { try { return (0, eval)(n) || []; } catch (e) { return []; } };
    if (name === 'branches') return g('branches').map(function (b) { return [b.code, b.name_ar || b.name || b.code]; });
    if (name === 'warehouses') return g('warehouses').filter(function (w) { return w.is_active !== false; }).map(function (w) { return [String(w.id), (w.code ? w.code + ' — ' : '') + w.name]; });
    if (name === 'costCenters') return g('costCenters').map(function (c) { return [c.code, c.code + ' — ' + (c.name_ar || c.name || '')]; });
    if (name === 'taxTypes') return g('taxTypes').map(function (t) { return [t.code, window.taxLbl ? taxLbl(t) : (t.name_ar || t.code) + ' (' + t.rate + '%)']; });
    return [];
  }
  function ctl(f) {
    var v = state[f.k], id = 'ps_' + f.k;
    if (f.t === 'bool') return '<label class="ps-sw"><input type="checkbox" id="' + id + '" data-k="' + f.k + '"' + (v ? ' checked' : '') + '><span></span></label>';
    if (f.t === 'num') return '<input type="text" inputmode="decimal" data-num id="' + id + '" data-k="' + f.k + '" value="' + esc(v) + '">' + (f.unit ? '<span class="ps-unit">' + f.unit + '</span>' : '');
    if (f.t === 'seg') return '<div class="ps-seg" data-k="' + f.k + '">' + f.opts.map(function (o) { return '<button type="button" data-v="' + o[0] + '" class="' + (String(v) === o[0] ? 'on' : '') + '">' + o[1] + '</button>'; }).join('') + '</div>';
    var o = sources(f.src), cur = String(v == null ? '' : v);
    return '<select id="' + id + '" data-k="' + f.k + '"><option value="">— بدون تحديد —</option>' + o.map(function (x) { return '<option value="' + esc(x[0]) + '"' + (x[0] === cur ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join('') + '</select>';
  }
  function dirty() { return Object.keys(state).some(function (k) { return String(state[k]) !== String(base[k]); }); }
  function stat(msg, cls) { var e = $('psStat'); if (!e) return; e.className = 'st ' + (cls || ''); e.textContent = msg; }
  function refreshDirty() { if (dirty()) stat('● تعديلات غير محفوظة', 'dirty'); else stat('', ''); }

  function render() {
    var root = $('psetRoot'); if (!root) return; css();
    var meta = window.__psetMeta || {}, nq = norm(q), html = '';
    html += '<div class="ps-wrap"><div class="ps-head"><h2>سياسات المشتريات</h2><p>إعدادات مشتركة لكل المستخدمين، تُحفظ على الخادم وتُطبَّق عند الحفظ في أي جهاز.</p></div>';
    html += '<div class="ps-tools"><input class="ps-search" id="psSearch" type="search" placeholder="ابحث عن إعداد… مثال: تكرار، تاريخ، اعتماد" value="' + esc(q) + '"></div>';
    if (!meta.saved) html += '<div class="ps-note info">لم تُحفظ سياسات المشتريات على الخادم بعد — القيم المعروضة افتراضية. اضغط «حفظ» لتثبيتها.</div>';
    else if (meta.updated_by) html += '<div class="ps-note info">آخر تعديل بواسطة ' + esc(meta.updated_by) + (meta.updated_at ? ' · ' + esc(String(meta.updated_at).replace('T', ' ').slice(0, 16)) : '') + '</div>';
    var shown = 0;
    SECTIONS.forEach(function (sec) {
      var rows = sec.f.filter(function (f) { return (!f.showIf || f.showIf(state)) && (!nq || norm(f.label + ' ' + (f.hint || '') + ' ' + sec.title).indexOf(nq) >= 0); });
      if (!rows.length) return; shown++;
      html += '<div class="ps-sec"><div class="ps-sh"><b>' + sec.icon + ' ' + sec.title + '</b><div>' + sec.sub + '</div></div>' + rows.map(function (f) {
        return '<div class="ps-row"><div class="ps-lab"><b>' + f.label + '</b>' + (f.hint ? '<small>' + f.hint + '</small>' : '') + '</div><div class="ps-ctl">' + ctl(f) + '</div></div>';
      }).join('') + '</div>';
    });
    if (!shown) html += '<div class="ps-note warn">لا توجد إعدادات مطابقة للبحث.</div>';
    if (!nq) html += '<div class="ps-sec"><div class="ps-sh"><b>🕒 قريباً</b><div>أفكار قيد التجهيز — لا تظهر كخيارات حتى تعمل فعلياً.</div></div><div class="ps-soon">' + SOON.map(function (t) { return '<span>' + t + '</span>'; }).join('') + '</div></div>';
    html += '</div><div class="ps-bar"><button type="button" class="btn primary" id="psSave">💾 حفظ السياسات</button><button type="button" class="btn secondary" id="psReset">استعادة الافتراضي</button><span class="st" id="psStat"></span></div>';
    root.innerHTML = html; refreshDirty();
    var se = $('psSearch'); if (q && se) { se.focus(); se.setSelectionRange(q.length, q.length); }
  }

  function load() {
    var m = window.__psetMeta || {}, d = m.defaults || {}, s = window.__psetServer || {};
    state = Object.assign({}, d, s);
    if (!m.saved) { try { var l = JSON.parse(localStorage.getItem('legend_purchase_settings_v1') || '{}'); ['defaultBranch', 'defaultWarehouseId', 'defaultCostCenter', 'defaultPaymentTerms', 'defaultTaxType', 'taxCalcMethod', 'directInvoiceEnabled', 'allowDuplicateLines'].forEach(function (k) { if (l[k] !== undefined && l[k] !== '') state[k] = l[k]; }); } catch (e) { } }
    SECTIONS.forEach(function (sec) { sec.f.forEach(function (f) { if (state[f.k] === undefined) state[f.k] = f.t === 'bool' ? false : ''; }); });
    base = Object.assign({}, m.saved ? state : {}); if (!m.saved) base = Object.assign({}, s);
  }

  async function save() {
    var btn = $('psSave'); if (btn) btn.disabled = true; stat('جارٍ الحفظ…', '');
    try {
      var r = await api('PUT', '/api/app-settings/purchase', { settings: state });
      window.__psetServer = r.settings; window.__psetMeta = Object.assign(window.__psetMeta || {}, { saved: true });
      try { var g = await api('GET', '/api/app-settings/purchase'); window.__psetMeta = { saved: g.saved, updated_by: g.updated_by, updated_at: g.updated_at, defaults: g.defaults }; } catch (e) { }
      load(); base = Object.assign({}, state); render(); stat('✅ تم الحفظ' + (r.changed && r.changed.length ? ' (' + r.changed.length + ' تغيير)' : ''), 'ok');
      setTimeout(function () { var e = $('psStat'); if (e && /تم الحفظ/.test(e.textContent)) stat('', ''); }, 3500);
    } catch (e) {
      var msg = (e && e.message) || 'تعذّر الحفظ'; if (/403|صلاح/.test(msg)) msg = 'لا تملك صلاحية تعديل سياسات المشتريات (تحتاج صلاحية «اعتماد» في المشتريات)';
      stat('⚠ ' + msg, 'err');
    } finally { var b = $('psSave'); if (b) b.disabled = false; }
  }

  document.addEventListener('click', function (e) {
    var t = e.target; if (!t.closest || !t.closest('#psetRoot')) return;
    var sg = t.closest('.ps-seg button');
    if (sg) { var k = sg.parentNode.getAttribute('data-k'); state[k] = sg.getAttribute('data-v'); var y = window.scrollY; render(); window.scrollTo(0, y); return; }
    if (t.closest('#psSave')) save();
    if (t.closest('#psReset')) { if (!confirm('استعادة كل السياسات إلى القيم الافتراضية؟ (لن تُحفظ إلا بعد الضغط على حفظ)')) return; Object.assign(state, (window.__psetMeta || {}).defaults || {}); render(); refreshDirty(); }
  });
  document.addEventListener('input', function (e) {
    var t = e.target; if (!t || !t.closest || !t.closest('#psetRoot')) return;
    if (t.id === 'psSearch') { q = t.value; var y = window.scrollY; render(); window.scrollTo(0, y); return; }
    var k = t.getAttribute && t.getAttribute('data-k'); if (!k) return;
    if (t.type === 'checkbox') return;
    if (t.tagName === 'INPUT') { var n = String(t.value).replace(/[^0-9.]/g, ''); state[k] = n === '' ? 0 : parseFloat(n); } else state[k] = t.value;
    refreshDirty();
  });
  document.addEventListener('change', function (e) {
    var t = e.target; if (!t || !t.closest || !t.closest('#psetRoot')) return;
    var k = t.getAttribute('data-k'); if (!k) return;
    if (t.type === 'checkbox') { state[k] = t.checked; var y = window.scrollY; render(); window.scrollTo(0, y); }
  });
  window.addEventListener('beforeunload', function (e) { if ($('psetRoot') && $('psetRoot').offsetParent && dirty()) { e.preventDefault(); e.returnValue = ''; } });

  window.populatePurchaseSettingsForm = function () { load(); q = ''; render(); };
  window.savePurchaseSettings = save;
  window.resetPurchaseSettingsToDefault = function () { var b = $('psReset'); if (b) b.click(); };
  document.addEventListener('erp:list', function (e) { if (e.detail === 'purchaseSettings' && $('psetRoot') && $('psetRoot').offsetParent && !dirty()) { load(); render(); } });
})();
