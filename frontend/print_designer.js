/* v96 — شاشة «قوالب الطباعة»: مصمّم قوالب لكل أنواع المستندات (A4 / A5 / حراري 80 / حراري 58) مع معاينة حية. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var PE = function () { return window.PrintEngine; };
  var S = { type: 'sales_invoice', tpls: [], cur: null, dirty: false, co: {}, docs: [], docId: '', model: null, open: { paper: 1, look: 1 }, timer: null, ready: false };

  var FONTS = [['Tahoma, Arial, sans-serif', 'Tahoma'], ['Arial, sans-serif', 'Arial'], ['"Segoe UI", Tahoma, sans-serif', 'Segoe UI'], ['"Times New Roman", serif', 'Times New Roman'], ['"Courier New", monospace', 'Courier (حراري)']];
  var SWATCH = ['#0f2744', '#1565c0', '#00796b', '#2e7d32', '#6a1b9a', '#c62828', '#ef6c00', '#37474f', '#000000'];

  function css() {
    if ($('pdCss')) return;
    var s = document.createElement('style'); s.id = 'pdCss';
    s.textContent =
      '.pd{display:grid;grid-template-columns:210px 340px minmax(0,1fr);gap:12px;align-items:start}@media(max-width:1250px){.pd{grid-template-columns:190px 320px minmax(0,1fr)}}@media(max-width:1000px){.pd{grid-template-columns:1fr}}' +
      '.pd-side{background:#fff;border:1px solid #e3e8f0;border-radius:12px;padding:8px;position:sticky;top:8px;max-height:88vh;overflow:auto}.pd-g{font-size:11px;color:#8a97a8;margin:8px 6px 3px;font-weight:700}' +
      '.pd-ty{display:flex;align-items:center;gap:7px;width:100%;border:0;background:none;padding:7px 9px;border-radius:9px;cursor:pointer;font:inherit;text-align:right;color:#1b2430}.pd-ty:hover{background:#f1f5fb}.pd-ty.on{background:#e6f0ff;color:#0d47a1;font-weight:800}.pd-ty em{margin-inline-start:auto;font-style:normal;background:#0f2744;color:#fff;border-radius:9px;font-size:10.5px;padding:0 7px}.pd-ty small{color:#a06a00;font-size:10px}' +
      '.pd-ctl{background:#fff;border:1px solid #e3e8f0;border-radius:12px;overflow:hidden}.pd-top{padding:10px 12px;background:#f6f8fc;border-bottom:1px solid #e3e8f0}.pd-tabs{display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px}' +
      '.pd-tab{border:1px solid #cbd5e1;background:#fff;border-radius:16px;padding:3px 12px;font:inherit;font-size:12.5px;cursor:pointer}.pd-tab.on{background:#0f2744;color:#fff;border-color:#0f2744}.pd-tab i{font-style:normal;color:#f5b301}' +
      '.pd-acts{display:flex;gap:5px;flex-wrap:wrap}.pd-acts button,.pd-prevbar button,.pd-prevbar select{border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:4px 10px;font:inherit;font-size:12.5px;cursor:pointer}.pd-acts button:hover{background:#eef3fb}' +
      '.pd-acts .pri{background:#1565c0;color:#fff;border-color:#1565c0;font-weight:800}.pd-acts .pri:disabled{opacity:.5}.pd-dirty{color:#b26a00;font-size:12px;font-weight:700}' +
      '.pd-sec>button{width:100%;text-align:right;border:0;border-bottom:1px solid #eef1f5;background:#fff;padding:10px 12px;font:inherit;font-weight:800;color:#0f2744;cursor:pointer;display:flex;justify-content:space-between}.pd-sec>button:hover{background:#f6f8fc}' +
      '.pd-b{padding:10px 12px;border-bottom:1px solid #eef1f5;background:#fcfdff}.pd-r{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px}.pd-r.one{grid-template-columns:1fr}.pd-r label{display:block;font-size:11.5px;color:#64748b;margin-bottom:2px}' +
      '.pd-b input[type=text],.pd-b input[type=number],.pd-b select,.pd-b textarea{width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:8px;padding:5px 8px;font:inherit;font-size:12.5px;background:#fff}.pd-b textarea{min-height:56px}' +
      '.pd-ck{display:flex;align-items:center;gap:6px;font-size:12.5px;padding:2px 0}.pd-ck input{margin:0}.pd-grid2{display:grid;grid-template-columns:1fr 1fr;gap:0 10px}' +
      '.pd-li{display:grid;grid-template-columns:20px 1fr 54px 24px 24px;gap:4px;align-items:center;margin-bottom:4px}.pd-li.nw{grid-template-columns:20px 1fr 24px 24px}.pd-li input[type=text]{padding:3px 6px!important}.pd-li button{border:1px solid #d5dbe4;background:#fff;border-radius:6px;cursor:pointer;padding:0;height:24px}.pd-li.off input[type=text]{opacity:.5}' +
      '.pd-sw{display:flex;gap:5px;flex-wrap:wrap;margin-top:4px}.pd-sw span{width:22px;height:22px;border-radius:6px;border:2px solid #fff;box-shadow:0 0 0 1px #cbd5e1;cursor:pointer}.pd-sw span.on{box-shadow:0 0 0 2px #1565c0}' +
      '.pd-prev{background:#dfe5ee;border:1px solid #e3e8f0;border-radius:12px;padding:10px;position:sticky;top:8px}.pd-prevbar{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:8px}.pd-prevbar .sp{flex:1}' +
      '.pd-stage{height:76vh;overflow:auto;border-radius:8px;background:#cfd6e2;padding:12px;text-align:center}.pd-stage iframe{border:0;background:#fff;box-shadow:0 4px 20px rgba(0,0,0,.25);transform-origin:top center}.pd-hint{font-size:11.5px;color:#64748b;margin-top:6px}' +
      '.pd-pre{display:flex;gap:5px;flex-wrap:wrap}.pd-pre button{border:1px dashed #1565c0;background:#f1f7ff;color:#0d47a1;border-radius:8px;padding:4px 9px;font:inherit;font-size:12px;cursor:pointer}';
    document.head.appendChild(s);
  }

  /* ---------- مساعدات المسار ---------- */
  function getp(o, p) { return p.split('.').reduce(function (a, k) { return a == null ? a : a[k]; }, o); }
  function setp(o, p, v) { var ks = p.split('.'), l = ks.pop(), t = ks.reduce(function (a, k) { return a[k] = a[k] || {}; }, o); t[l] = v; }
  function cur() { return S.tpls.find(function (t) { return t.id === S.cur; }); }
  function touch() { var t = cur(); if (t) { t.virtual = false; t.updated = new Date().toISOString().slice(0, 10); } S.dirty = true; updBar(); schedule(); }
  function schedule() { clearTimeout(S.timer); S.timer = setTimeout(preview, 120); }

  /* ---------- القوالب الجاهزة ---------- */
  function presets(type) {
    var T = PE().TYPES[type], P = [];
    var mk = function (name, sz, mod) { return { name: name, size: sz, mod: mod }; };
    if (T.thermal !== false) { P.push(mk('حراري 80 مم', 't80')); P.push(mk('حراري 58 مم', 't58')); }
    P.unshift(mk('A4 كلاسيكي', 'a4'));
    P.splice(1, 0, mk('A4 عصري (شريط ملوّن)', 'a4', function (c) { c.style.header = 'banner'; c.style.table = 'striped'; c.style.accent = '#1565c0'; c.style.radius = 10; }));
    P.splice(2, 0, mk('A4 مبسّط', 'a4', function (c) { c.style.header = 'centered'; c.style.table = 'minimal'; c.style.density = 'compact'; c.style.accent = '#37474f'; c.show.bank = false; }));
    P.splice(3, 0, mk('A5', 'a5'));
    return P;
  }
  function newTemplate(type, name, size, mod) {
    var cfg = PE().defaultCfg(type, size); if (mod) mod(cfg);
    return { id: PE().uid(), type: type, name: name, is_default: false, cfg: cfg, updated: new Date().toISOString().slice(0, 10) };
  }

  /* ---------- الواجهة ---------- */
  function ck(path, label) { var v = !!getp(cur().cfg, path); return '<label class="pd-ck"><input type="checkbox" data-p="' + path + '"' + (v ? ' checked' : '') + '>' + label + '</label>'; }
  function num(path, label, o) { o = o || {}; return '<div><label>' + label + '</label><input type="number" data-p="' + path + '" value="' + esc(getp(cur().cfg, path)) + '" min="' + (o.min == null ? 0 : o.min) + '" max="' + (o.max || 99) + '" step="' + (o.step || 1) + '"></div>'; }
  function sel(path, label, opts) { var v = getp(cur().cfg, path); return '<div><label>' + label + '</label><select data-p="' + path + '">' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(v) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select></div>'; }
  function txt(path, label, ph) { return '<div class="' + '"><label>' + label + '</label><input type="text" data-p="' + path + '" value="' + esc(getp(cur().cfg, path)) + '" placeholder="' + esc(ph || '') + '"></div>'; }
  function listEd(key, withW) {
    return getp(cur().cfg, key).map(function (it, i) {
      return '<div class="pd-li' + (withW ? '' : ' nw') + (it.show ? '' : ' off') + '"><input type="checkbox" data-l="' + key + '" data-i="' + i + '" data-f="show"' + (it.show ? ' checked' : '') + '><input type="text" data-l="' + key + '" data-i="' + i + '" data-f="label" value="' + esc(it.label) + '">' +
        (withW ? '<input type="number" data-l="' + key + '" data-i="' + i + '" data-f="w" value="' + (it.w || 0) + '" min="0" max="60" title="العرض % (0 = تلقائي)" style="padding:3px 4px!important">' : '') +
        '<button type="button" data-mv="' + key + '" data-i="' + i + '" data-d="-1">▲</button><button type="button" data-mv="' + key + '" data-i="' + i + '" data-d="1">▼</button></div>';
    }).join('');
  }
  function section(id, title, body) { return '<div class="pd-sec"><button type="button" data-sec="' + id + '"><span>' + title + '</span><span>' + (S.open[id] ? '▾' : '◂') + '</span></button>' + (S.open[id] ? '<div class="pd-b">' + body + '</div>' : '') + '</div>'; }

  function controls() {
    var t = cur(), T = PE().TYPES[S.type], c = t.cfg, th = PE().isThermal(c.paper.size);
    var b = '';
    b += section('paper', '📄 الورق والمقاس', '<div class="pd-r">' + sel('paper.size', 'مقاس الورق', [['a4', 'A4 (210×297)'], ['a5', 'A5 (148×210)'], ['t80', 'حراري 80 مم'], ['t58', 'حراري 58 مم']]) + (th ? '<div></div>' : sel('paper.orient', 'الاتجاه', [['portrait', 'طولي'], ['landscape', 'عرضي']])) + '</div><div class="pd-r">' + num('paper.margin', 'الهامش (مم)', { max: 30 }) + '<div></div></div>' +
      (th ? '<div class="pd-hint">الحراري: عرض الورق ثابت والطول تلقائي، ويُعرض كل صنف في سطرين.</div>' : ''));
    b += section('look', '🎨 المظهر', '<div class="pd-r"><div><label>اللون الأساسي</label><input type="color" data-p="style.accent" value="' + esc(c.style.accent) + '" style="height:32px;padding:2px"><div class="pd-sw">' + SWATCH.map(function (x) { return '<span data-sw="' + x + '" style="background:' + x + '" class="' + (x === c.style.accent ? 'on' : '') + '"></span>'; }).join('') + '</div></div>' + sel('style.font', 'الخط', FONTS) + '</div><div class="pd-r">' +
      num('style.size', 'حجم الخط', { min: 7, max: 18, step: 0.5 }) + sel('style.density', 'كثافة الصفوف', [['compact', 'مضغوطة'], ['normal', 'عادية'], ['cozy', 'مريحة']]) + '</div><div class="pd-r">' + (th ? '' : sel('style.header', 'شكل الترويسة', [['classic', 'كلاسيكي (شعار يمين / عنوان يسار)'], ['centered', 'وسطي'], ['banner', 'شريط ملوّن']])) + (th ? '' : sel('style.table', 'شكل الجدول', [['grid', 'شبكة'], ['striped', 'مخطّط'], ['lines', 'خطوط أفقية'], ['minimal', 'بسيط']])) + '</div>' + (th ? '' : '<div class="pd-r">' + num('style.radius', 'استدارة الإطارات', { max: 20 }) + '<div></div></div>'));
    b += section('head', '🏢 الترويسة (من «معلومات الحساب»)', '<div class="pd-grid2">' + ck('show.logo', 'الشعار') + ck('show.companyEn', 'الاسم الإنجليزي') + ck('show.activity', 'النشاط') + ck('show.vat', 'الرقم الضريبي') + ck('show.cr', 'السجل التجاري') + ck('show.address', 'العنوان') + ck('show.contact', 'الهاتف/البريد') + ck('show.title', 'عنوان المستند') + ck('show.titleEn', 'العنوان الإنجليزي') + '</div><div class="pd-r one" style="margin-top:8px">' +
      txt('texts.title', 'تغيير عنوان المستند', 'مثال: فاتورة بيع') + txt('texts.copyLabel', 'وسم النسخة', 'مثال: نسخة العميل') + '</div><div class="pd-hint">بيانات الشركة والشعار تُعدَّل من الإعدادات العامة ← معلومات الحساب.</div>');
    b += section('meta', '🗂️ بيانات المستند والطرف', ck('show.meta', 'إظهار بيانات المستند') + '<div style="margin:6px 0">' + listEd('meta', false) + '</div>' + (T.partyLabel ? '<div class="pd-grid2">' + ck('show.party', 'بيانات ' + T.partyLabel) + ck('show.partyVat', 'الرقم الضريبي') + ck('show.partyAddress', 'العنوان') + ck('show.partyPhone', 'الهاتف') + '</div>' : ''));
    b += section('lines', '📋 جدول البنود', ck('show.lines', 'إظهار الجدول') + ck('show.rowNumbers', 'ترقيم الصفوف') + '<div style="margin:6px 0"><div class="pd-hint" style="margin:0 0 4px">الأعمدة (✓ إظهار — الاسم — العرض % — الترتيب)</div>' + listEd('cols', true) + '</div>' + (th ? '' : '<div class="pd-r">' + num('texts.emptyRows', 'صفوف فارغة إضافية', { max: 30 }) + '<div></div></div>'));
    b += section('tot', '🧮 الإجماليات والتفقيط والباركود', ck('show.totals', 'إظهار الإجماليات') + '<div style="margin:6px 0">' + listEd('totals', false) + '</div>' + (T.words !== undefined ? ck('show.words', 'المبلغ كتابةً (تفقيط)') : '') + (T.qr ? ck('show.qr', 'رمز QR (هيئة الزكاة والضريبة)') + '<div class="pd-r" style="margin-top:6px">' + sel('qr.pos', 'مكان رمز QR', [['bottom-right', 'أسفل يمين'], ['bottom-left', 'أسفل يسار'], ['bottom-center', 'أسفل وسط'], ['top-right', 'أعلى يمين'], ['top-left', 'أعلى يسار'], ['top-center', 'أعلى وسط'], ['free', 'حر (بالسحب)']]) + num('qr.size', 'حجم الرمز (px)', { min: 60, max: 260 }) + '</div><div class="pd-hint">💡 يمكنك سحب الرمز بالفأرة داخل المعاينة لوضعه في أي مكان.</div>' : ''));
    b += section('foot', '📝 التذييل والتواقيع', '<div class="pd-grid2">' + (th ? '' : ck('show.bank', 'البيانات البنكية') + ck('show.terms', 'الشروط والأحكام')) + ck('show.notes', 'ملاحظات المستند') + ck('show.footer', 'عبارة التذييل') + ck('show.watermark', 'علامة «ملغاة»') + ck('show.status', 'سطر الحالة') + ck('show.signatures', 'خانات التوقيع') + '</div>' +
      '<div class="pd-r one" style="margin-top:8px"><div><label>أسماء خانات التوقيع (سطر لكل خانة)</label><textarea data-sigs="1">' + esc((c.texts.sigs || []).join('\n')) + '</textarea></div>' + num('texts.sigHeight', 'ارتفاع خانة التوقيع (px)', { min: 20, max: 120 }) + txt('texts.top', 'نص أعلى الجدول', '') + txt('texts.bottom', 'نص أسفل الجدول', '') + '</div>');
    return b;
  }

  function sideHtml() {
    var PEn = PE(), out = '';
    PEn.GROUPS.forEach(function (g) {
      var ks = Object.keys(PEn.TYPES).filter(function (k) { return PEn.TYPES[k].group === g; }); if (!ks.length) return;
      out += '<div class="pd-g">' + g + '</div>' + ks.map(function (k) { var T = PEn.TYPES[k], n = S.tpls.filter(function (t) { return t.type === k && !t.virtual; }).length;
        return '<button type="button" class="pd-ty' + (k === S.type ? ' on' : '') + '" data-ty="' + k + '"><span>' + T.icon + '</span><span>' + esc(T.label) + (T.noData ? '<br><small>تصميم فقط حالياً</small>' : '') + '</span>' + (n ? '<em>' + n + '</em>' : '') + '</button>'; }).join('');
    });
    return out;
  }

  function topHtml() {
    var list = S.tpls.filter(function (t) { return t.type === S.type; }), t = cur(), T = PE().TYPES[S.type];
    return '<div class="pd-tabs">' + list.map(function (x) { return '<button type="button" class="pd-tab' + (x.id === S.cur ? ' on' : '') + '" data-tab="' + x.id + '">' + (x.is_default ? '<i>★</i> ' : '') + esc(x.name) + (x.virtual ? ' <small>(غير محفوظ)</small>' : '') + '</button>'; }).join('') + '</div>' +
      '<div class="pd-acts"><button type="button" data-a="new">➕ قالب جديد</button><button type="button" data-a="dup">⧉ نسخ</button><button type="button" data-a="ren">✏️ إعادة تسمية</button><button type="button" data-a="def">★ جعله الافتراضي</button><button type="button" data-a="del">🗑 حذف</button></div>' +
      '<div class="pd-acts" style="margin-top:8px"><button type="button" class="pri" data-a="save" id="pdSave">💾 حفظ كل القوالب</button><span class="pd-dirty" id="pdDirty"></span></div>' +
      (T.noData ? '<div class="pd-hint" style="color:#a06a00">⚠️ هذا المستند ليس له وحدة بيانات في النظام بعد؛ صمّم قالبه الآن وسيُستخدم تلقائياً عند إضافة الوحدة.</div>' : '');
  }
  function updBar() { var d = $('pdDirty'); if (d) d.textContent = S.dirty ? '● تغييرات غير محفوظة' : ''; var b = $('pdSave'); if (b) b.disabled = !S.dirty; }

  function previewBar() {
    var T = PE().TYPES[S.type];
    return '<div class="pd-prevbar"><b>👁️ معاينة</b><select id="pdSrc"><option value="">بيانات تجريبية</option>' + S.docs.map(function (d) { return '<option value="' + esc(d.id) + '"' + (String(d.id) === String(S.docId) ? ' selected' : '') + '>' + esc(d.label) + '</option>'; }).join('') + '</select>' +
      (T.noData ? '' : '<button type="button" id="pdLoadDocs">📂 تحميل مستندات حقيقية</button>') + '<span class="sp"></span><button type="button" id="pdPrint">🖨️ طباعة تجريبية</button></div>';
  }

  function shell() {
    var root = $('panel-print_templates'); if (!root) return;
    css(); var t = cur();
    root.innerHTML = '<div class="formcard" style="padding:12px"><div style="display:flex;align-items:center;gap:10px;margin-bottom:10px"><h3 style="margin:0">🖨️ قوالب الطباعة</h3><span style="color:#64748b;font-size:12.5px">صمّم شكل كل مستند (A4 / A5 / حراري) — يُطبَّق على كل الطباعة من النظام</span></div>' +
      '<div class="pd"><div class="pd-side" id="pdSide">' + sideHtml() + '</div><div class="pd-ctl"><div class="pd-top" id="pdTop">' + topHtml() + '</div><div id="pdCtl">' + (t ? controls() : '') + '</div></div><div class="pd-prev"><div id="pdPBar">' + previewBar() + '</div><div class="pd-stage" id="pdStage"></div><div class="pd-hint" id="pdHint"></div></div></div></div>';
    bind(); updBar(); preview();
  }
  function refreshCtl() { var c = $('pdCtl'); if (c && cur()) c.innerHTML = controls(); $('pdTop').innerHTML = topHtml(); $('pdSide').innerHTML = sideHtml(); updBar(); }

  /* ---------- المعاينة ---------- */
  async function preview() {
    var t = cur(), st = $('pdStage'); if (!t || !st) return;
    try {
      var cfg = PE().mergeCfg(S.type, t.cfg), model = S.docId && S.model ? S.model : PE().sampleModel(S.type);
      var html = PE().render(model, cfg, S.co, { edit: true }), P = PE().PAPER[cfg.paper.size], land = cfg.paper.orient === 'landscape' && !PE().isThermal(cfg.paper.size);
      var wmm = PE().isThermal(cfg.paper.size) ? P.w : (land ? P.h : P.w), wpx = Math.round(wmm * 3.7795), avail = st.clientWidth - 28, k = Math.min(1, avail / wpx);
      var fr = st.querySelector('iframe'); if (!fr) { fr = document.createElement('iframe'); st.appendChild(fr); }
      fr.style.width = wpx + 'px'; fr.style.height = '600px'; fr.style.transform = 'scale(' + k + ')'; fr.style.marginBottom = '0';
      fr.onload = function () { try { var h = fr.contentDocument.body.scrollHeight + 4; fr.style.height = h + 'px'; st.style.minHeight = ''; fr.style.marginBottom = (-(h * (1 - k))) + 'px'; } catch (e) { } };
      fr.srcdoc = html;
      var hint = $('pdHint'); if (hint) hint.textContent = (S.co.name_ar ? '' : '⚠️ بيانات المنشأة غير مكتملة — أدخلها من «معلومات الحساب». ') + (S.docId ? 'معاينة مستند فعلي: ' + S.docId : 'معاينة ببيانات تجريبية — اختر مستنداً حقيقياً من القائمة أعلاه.');
    } catch (e) { st.innerHTML = '<div style="padding:20px;color:#b3261e">تعذّرت المعاينة: ' + esc(e.message || e) + '</div>'; console.error(e); }
  }

  /* ---------- الأحداث ---------- */
  function applySize(sz) {
    var c = cur().cfg, th = PE().isThermal(sz), was = PE().isThermal(c.paper.size); c.paper.size = sz;
    if (th !== was) {
      var d = PE().defaultCfg(S.type, sz); c.paper.margin = d.paper.margin; c.style.size = d.style.size; c.style.header = d.style.header; c.show.signatures = d.show.signatures; c.show.terms = d.show.terms; c.show.bank = d.show.bank;
      c.cols.forEach(function (x) { var dd = d.cols.find(function (y) { return y.key === x.key; }); if (dd) x.show = dd.show; });
    } else if (th) c.style.size = sz === 't58' ? 10 : 11;
  }
  function bind() {
    if (!window._pdQrMsg) { window._pdQrMsg = true; window.addEventListener('message', function (e) { var q = e.data && e.data.pdQr, t = cur(); if (!q || !t || !$('pdStage')) return; t.cfg.qr = t.cfg.qr || {}; t.cfg.qr.pos = 'free'; t.cfg.qr.x = q.x; t.cfg.qr.y = q.y; touch(); var c = $('pdCtl'); if (c) c.innerHTML = controls(); }); }
    var root = $('panel-print_templates');
    root.onclick = function (e) {
      var el;
      if ((el = e.target.closest('[data-ty]'))) { selectType(el.dataset.ty); return; }
      if ((el = e.target.closest('[data-tab]'))) { S.cur = el.dataset.tab; refreshCtl(); preview(); return; }
      if ((el = e.target.closest('[data-sec]'))) { S.open[el.dataset.sec] = !S.open[el.dataset.sec]; refreshCtl(); return; }
      if ((el = e.target.closest('[data-sw]'))) { cur().cfg.style.accent = el.dataset.sw; touch(); refreshCtl(); return; }
      if ((el = e.target.closest('[data-mv]'))) { var l = cur().cfg[el.dataset.mv], i = +el.dataset.i, j = i + +el.dataset.d; if (j >= 0 && j < l.length) { var x = l[i]; l[i] = l[j]; l[j] = x; touch(); refreshCtl(); } return; }
      if ((el = e.target.closest('[data-a]'))) { action(el.dataset.a); return; }
      if (e.target.id === 'pdLoadDocs') { loadDocs(); return; }
      if (e.target.id === 'pdPrint') { printTest(); return; }
    };
    root.oninput = root.onchange = function (e) {
      var el = e.target, t = cur(); if (!t) return;
      if (el.id === 'pdSrc') { pickDoc(el.value); return; }
      if (el.dataset.p) {
        var v = el.type === 'checkbox' ? el.checked : (el.type === 'number' ? (el.value === '' ? 0 : parseFloat(el.value)) : el.value);
        if (el.dataset.p === 'paper.size') { applySize(v); touch(); refreshCtl(); return; }
        setp(t.cfg, el.dataset.p, v); touch(); if (e.type === 'change' && (el.tagName === 'SELECT' || el.type === 'color')) refreshCtl(); return;
      }
      if (el.dataset.l) { var it = t.cfg[el.dataset.l][+el.dataset.i]; it[el.dataset.f] = el.type === 'checkbox' ? el.checked : (el.type === 'number' ? parseFloat(el.value) || 0 : el.value); touch(); if (el.type === 'checkbox' && e.type === 'change') refreshCtl(); return; }
      if (el.dataset.sigs) { t.cfg.texts.sigs = el.value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean); touch(); }
    };
  }

  async function selectType(type) {
    S.type = type; S.docs = []; S.docId = ''; S.model = null;
    var list = S.tpls.filter(function (t) { return t.type === type; });
    if (!list.length) { var t = newTemplate(type, 'القالب الافتراضي', PE().TYPES[type].defaultPaper || 'a4'); t.virtual = true; t.is_default = true; S.tpls.push(t); list = [t]; }
    S.cur = (list.find(function (t) { return t.is_default; }) || list[0]).id;
    shell();
  }
  async function loadDocs() {
    var b = $('pdLoadDocs'); if (b) b.textContent = '⏳ جارٍ التحميل…';
    try { S.docs = await PE().listDocs(S.type); } catch (e) { S.docs = []; }
    $('pdPBar').innerHTML = previewBar(); if (!S.docs.length) $('pdHint').textContent = 'لا توجد مستندات من هذا النوع بعد — تُعرض البيانات التجريبية.';
  }
  async function pickDoc(id) {
    S.docId = id; S.model = null;
    if (id) { try { S.model = await PE().fetchModel(S.type, id); } catch (e) { S.docId = ''; $('pdHint').textContent = 'تعذّر تحميل المستند: ' + (e.message || e); } }
    preview();
  }
  function printTest() {
    var t = cur(), cfg = PE().mergeCfg(S.type, t.cfg), model = S.docId && S.model ? S.model : PE().sampleModel(S.type), html = PE().render(model, cfg, S.co);
    var w = window.open('', '_blank'); if (!w) { alert('يرجى السماح بالنوافذ المنبثقة'); return; }
    w.document.open(); w.document.write(html); w.document.close(); w.onload = function () { setTimeout(function () { w.focus(); w.print(); }, 250); };
  }
  async function action(a) {
    var t = cur();
    if (a === 'new') {
      var P = presets(S.type), m = $('pdPre'); if (m) { m.remove(); return; }
      var d = document.createElement('div'); d.id = 'pdPre'; d.className = 'pd-pre'; d.style.marginTop = '8px'; d.innerHTML = '<span style="font-size:12px;color:#64748b;width:100%">اختر نقطة بداية:</span>' + P.map(function (p, i) { return '<button type="button" data-pi="' + i + '">' + esc(p.name) + '</button>'; }).join('');
      $('pdTop').appendChild(d);
      d.onclick = function (e) { var b = e.target.closest('[data-pi]'); if (!b) return; var p = P[+b.dataset.pi], nt = newTemplate(S.type, p.name, p.size, p.mod); S.tpls.push(nt); S.cur = nt.id; S.dirty = true; refreshCtl(); updBar(); preview(); };
      return;
    }
    if (!t) return;
    if (a === 'dup') { var c = JSON.parse(JSON.stringify(t)); c.id = PE().uid(); c.name = t.name + ' (نسخة)'; c.is_default = false; c.virtual = false; S.tpls.push(c); S.cur = c.id; S.dirty = true; refreshCtl(); preview(); }
    else if (a === 'ren') { var n = prompt('اسم القالب:', t.name); if (n && n.trim()) { t.name = n.trim(); t.virtual = false; S.dirty = true; refreshCtl(); } }
    else if (a === 'def') { S.tpls.forEach(function (x) { if (x.type === S.type) x.is_default = false; }); t.is_default = true; t.virtual = false; S.dirty = true; refreshCtl(); }
    else if (a === 'del') {
      var same = S.tpls.filter(function (x) { return x.type === S.type; });
      if (same.length <= 1 && !t.virtual) { if (!confirm('هذا آخر قالب لهذا المستند — سيعود النظام للقالب الافتراضي المدمج. متابعة؟')) return; }
      else if (!confirm('حذف القالب «' + t.name + '»؟')) return;
      S.tpls = S.tpls.filter(function (x) { return x.id !== t.id; }); S.dirty = true;
      var rest = S.tpls.filter(function (x) { return x.type === S.type; });
      if (!rest.length) { var nt = newTemplate(S.type, 'القالب الافتراضي', PE().TYPES[S.type].defaultPaper || 'a4'); nt.virtual = true; nt.is_default = true; S.tpls.push(nt); rest = [nt]; }
      if (!rest.some(function (x) { return x.is_default; })) rest[0].is_default = true;
      S.cur = (rest.find(function (x) { return x.is_default; }) || rest[0]).id; refreshCtl(); preview();
    }
    else if (a === 'save') { await save(); }
  }
  async function save() {
    var b = $('pdSave'); if (b) b.disabled = true; var d = $('pdDirty'); if (d) d.textContent = '⏳ جارٍ الحفظ…';
    try {
      var list = S.tpls.filter(function (t) { return !t.virtual; }).map(function (t) { return { id: t.id, type: t.type, name: t.name, is_default: !!t.is_default, cfg: t.cfg, updated: t.updated || '' }; });
      var saved = await PE().save(list); var curId = S.cur;
      var keepVirtual = S.tpls.filter(function (t) { return t.virtual; }); S.tpls = saved.concat(keepVirtual);
      if (!S.tpls.find(function (t) { return t.id === curId; })) S.cur = (S.tpls.find(function (t) { return t.type === S.type; }) || {}).id;
      S.dirty = false; refreshCtl(); if (d) { d.style.color = '#2e7d32'; d.textContent = '✅ تم الحفظ'; setTimeout(function () { if (d) { d.style.color = ''; updBar(); } }, 2200); }
    } catch (e) { if (d) { d.style.color = '#b3261e'; d.textContent = e && e.message || String(e); } if (b) b.disabled = false; }
  }

  /* ---------- تشغيل ---------- */
  async function open() {
    css();
    var root = $('panel-print_templates'); if (!root) return;
    if (!S.ready) root.innerHTML = '<div class="formcard"><div class="empty-msg">جارٍ تحميل القوالب…</div></div>';
    await PE().load(true); S.co = await PE().company(true);
    S.tpls = JSON.parse(JSON.stringify(PE().store.templates)); S.dirty = false; S.ready = true;
    await selectType(S.type);
  }
  function hook() {
    var prev = window.activateTab;
    if (typeof prev === 'function' && !prev.__pd) {
      var w = function (tab) { var r = prev.apply(this, arguments); if (tab === 'print_templates' && !S.dirty) open(); return r; };
      w.__pd = true; window.activateTab = w; try { activateTab = w; } catch (e) { }
    }
  }
  window.PrintDesigner = { open: open };
  function init() { hook(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  setTimeout(init, 1000); setTimeout(init, 3000);
})();
