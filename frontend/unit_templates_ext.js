/* =====================================================================
   LEGEND D ERP — شاشة قوالب الوحدات: ترقيم سريال + بحث + استيراد وتصدير Excel
   ---------------------------------------------------------------------
   • عمود «م» (سريال العرض) وعمود «الكود» التسلسلي (UT-0001) وبحث وحجم صفحة.
   • تصدير Excel (المحدد أو الكل) + تنزيل نموذج فارغ بتعليمات.
   • استيراد Excel/CSV بمعاينة قبل الحفظ: جديد / تحديث / بلا تغيير / تخطي / أخطاء،
     مع خيار «تخطي الموجود» أو «تحديث الموجود»، وتقرير أخطاء قابل للتنزيل.
   • الاستيراد لا يحذف شيئاً أبداً. الصفوف الخاطئة تُتخطّى والصحيحة تُحفظ.
   يعتمد على: api() و unitTemplates و unitLevelsOf و utChainText و syncUnitTemplates من script.js.
   ===================================================================== */
(function () {
  'use strict';
  if (window.UnitTemplatesXls) return;

  var MAX_LEVELS = 6;
  var S = { q: '', page: 1, size: 25, imp: null };
  var root = window;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var nf = function (n) { return Number(n).toLocaleString('en-US', { maximumFractionDigits: 4 }); };

  // ------------------------------------------------------------ أدوات
  function templates() {
    try { if (Array.isArray(unitTemplates)) return unitTemplates; } catch (e) { /* غير معرّف */ }
    return Array.isArray(root.unitTemplates) ? root.unitTemplates : [];
  }
  function codeOf(t) { return String(t.code != null ? t.code : t.id); }
  function naturalSort(a, b) { return codeOf(a).localeCompare(codeOf(b), 'en', { numeric: true, sensitivity: 'base' }); }
  function levelsOf(t) { return typeof unitLevelsOf === 'function' ? unitLevelsOf(t) : []; }
  function productsCount(t) { try { return typeof utpProductsOf === 'function' ? utpProductsOf(t).length : 0; } catch (e) { return 0; } }
  function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  function toast(text, bad) {
    var b = document.createElement('div');
    b.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:100001;padding:10px 20px;border-radius:10px;font-size:14px;direction:rtl;color:#fff;box-shadow:0 6px 18px rgba(0,0,0,.28);background:' + (bad ? '#b91c1c' : '#15803d');
    b.textContent = text; document.body.appendChild(b); setTimeout(function () { b.remove(); }, bad ? 6500 : 3000);
  }
  function loadScript(url, test) {
    return new Promise(function (resolve, reject) {
      if (test()) return resolve();
      var sc = document.createElement('script'); sc.src = url;
      sc.onload = function () { test() ? resolve() : reject(new Error('تعذر تحميل مكتبة Excel')); };
      sc.onerror = function () { reject(new Error('تعذر تحميل مكتبة Excel (تحقق من الاتصال بالإنترنت)')); };
      document.head.appendChild(sc);
      setTimeout(function () { if (!test()) reject(new Error('انتهت مهلة تحميل مكتبة Excel')); }, 12000);
    });
  }
  function ensureXlsx() { return loadScript('https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js', function () { return !!root.XLSX; }); }

  // أرقام عربية/هندية + فاصلة عشرية عربية → رقم
  function parseNum(v) {
    if (v == null || v === '') return null;
    var s = String(v).trim().replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 1632); })
      .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 1776); })
      .replace(/٫/g, '.').replace(/[,٬\s]/g, '');
    if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
    return Number(s);
  }
  function normHead(h) {
    return String(h == null ? '' : h).toLowerCase().replace(/[ً-ٟـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/[*\s_\-–—:()\/]/g, '');
  }

  // ------------------------------------------------------------ التنسيق
  function css() {
    if ($('utxCss')) return;
    var s = document.createElement('style'); s.id = 'utxCss';
    s.textContent = [
      '.utx-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:12px 0}',
      '.utx-bar .grow{flex:1}',
      '.utx-search{padding:8px 12px;border:1px solid #cbd5e1;border-radius:10px;min-width:230px;font-family:inherit;font-size:14px}',
      '.utx-size{padding:7px 8px;border:1px solid #cbd5e1;border-radius:10px;font-family:inherit}',
      '.utx-serial{color:#64748b;font-variant-numeric:tabular-nums;text-align:center;width:46px}',
      '.utx-code{font-family:Consolas,monospace;direction:ltr;display:inline-block;background:#eef4ff;color:#1a3257;border-radius:8px;padding:2px 9px;font-size:12px;font-weight:700}',
      '#panel-unit_templates table.grid th.utx-c,#panel-unit_templates table.grid td.utx-c{text-align:center}',
      '.utx-dlg{position:fixed;inset:0;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;z-index:100000;direction:rtl;padding:14px}',
      '.utx-box{background:#fff;border-radius:18px;padding:20px;width:min(980px,100%);max-height:92vh;display:flex;flex-direction:column;box-shadow:0 30px 80px rgba(0,0,0,.35)}',
      '.utx-box h3{margin:0 0 4px;color:#12304f;font-size:19px}.utx-sub{color:#64748b;font-size:13px;margin-bottom:12px}',
      '.utx-chips{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}',
      '.utx-chip{border:1px solid #cbd5e1;background:#fff;border-radius:999px;padding:5px 14px;font-size:13px;cursor:pointer;font-family:inherit}',
      '.utx-chip.on{background:#12304f;color:#fff;border-color:#12304f}',
      '.utx-chip b{margin-inline-start:4px}',
      '.utx-wrap{overflow:auto;border:1px solid #e2e8f0;border-radius:12px;flex:1;min-height:120px}',
      '.utx-tbl{width:100%;border-collapse:separate;border-spacing:0;font-size:13px}',
      '.utx-tbl th{position:sticky;top:0;background:#f1f5f9;color:#334155;padding:9px 8px;text-align:right;border-bottom:1px solid #e2e8f0;z-index:1}',
      '.utx-tbl td{padding:7px 8px;border-bottom:1px solid #eef2f7;vertical-align:top}',
      '.utx-tbl tr.error td{background:#fff5f5}',
      '.utx-b{display:inline-block;padding:2px 11px;border-radius:999px;font-size:12px;white-space:nowrap}',
      '.utx-b.new{background:#dcfce7;color:#166534}.utx-b.update{background:#dbeafe;color:#1d4ed8}.utx-b.unchanged{background:#f1f5f9;color:#475569}',
      '.utx-b.skip{background:#fef3c7;color:#92400e}.utx-b.error{background:#fee2e2;color:#991b1b}',
      '.utx-row{display:flex;gap:10px;justify-content:flex-end;align-items:center;margin-top:14px;flex-wrap:wrap}',
      '.utx-mode{display:flex;gap:10px;flex-wrap:wrap;margin:6px 0}',
      '.utx-mode label{display:flex;align-items:center;gap:6px;border:1px solid #cbd5e1;border-radius:10px;padding:7px 12px;cursor:pointer;font-size:13px}',
      '.utx-mode input{width:auto}',
      '.utx-note{background:#eff6ff;border:1px solid #bfdbfe;color:#1e40af;border-radius:10px;padding:8px 12px;font-size:13px;margin-top:8px}'
    ].join('');
    document.head.appendChild(s);
  }

  // ------------------------------------------------------------ العرض (سريال + كود + بحث + ترقيم صفحات)
  function filtered() {
    var q = S.q.trim().toLowerCase();
    var list = templates().slice().sort(naturalSort);
    if (!q) return list;
    return list.filter(function (t) {
      var hay = [t.name, t.base, codeOf(t)].concat(levelsOf(t).map(function (l) { return l.unit; })).join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function render() {
    var body = $('unitTemplatesBody'); if (!body) return;
    css();
    var list = filtered(), total = list.length, pages = Math.max(1, Math.ceil(total / S.size));
    S.page = Math.min(Math.max(1, S.page), pages);
    var start = (S.page - 1) * S.size, part = list.slice(start, start + S.size);
    body.innerHTML = part.length ? part.map(function (t, i) {
      var lv = levelsOf(t), id = esc(t.id != null ? t.id : codeOf(t));
      return '<tr><td><input type="checkbox" class="utCheck" value="' + id + '" onchange="showUnitActions()"></td>' +
        '<td class="utx-serial">' + (start + i + 1) + '</td>' +
        '<td><span class="utx-code">' + esc(codeOf(t)) + '</span></td>' +
        '<td>' + esc(t.name) + '</td><td>' + esc(t.base) + '</td>' +
        '<td>' + esc(typeof utChainText === 'function' ? utChainText(t) : '') + '</td>' +
        '<td class="utx-c">' + (lv.length ? esc(nf(lv[lv.length - 1].factor)) : '') + '</td>' +
        '<td class="utx-c">' + (typeof utpCountCell === 'function' ? utpCountCell(t) : productsCount(t)) + '</td></tr>';
    }).join('') : '<tr><td colspan="8" class="empty-msg">' + (S.q ? 'لا توجد نتائج مطابقة للبحث' : 'لا توجد قوالب وحدات') + '</td></tr>';
    var info = $('unitIndexInfo');
    if (info) info.textContent = total ? 'عرض ' + (start + 1) + ' - ' + (start + part.length) + ' من إجمالي ' + total + (S.q ? ' (بعد البحث)' : '') : 'لا توجد صفوف';
    var pv = $('unitPrevBtn'), nx = $('unitNextBtn');
    if (pv) pv.disabled = S.page <= 1; if (nx) nx.disabled = S.page >= pages;
    var all = document.querySelector('#panel-unit_templates thead input[type=checkbox]'); if (all) all.checked = false;
    root.unitTemplates = templates();
    if (typeof loadProductDropdowns === 'function') { try { loadProductDropdowns(); } catch (e) { /* اختياري */ } }
  }
  function mountToolbar() {
    if ($('utxToolbar')) return;
    var anchor = $('unitIndexToolbar'); if (!anchor) return;
    css();
    var bar = document.createElement('div'); bar.id = 'utxToolbar'; bar.className = 'utx-bar';
    bar.innerHTML =
      '<input class="utx-search" id="utxSearch" type="search" placeholder="🔍 بحث بالاسم أو الكود أو الوحدة" autocomplete="off">' +
      '<select class="utx-size" id="utxSize" title="عدد الصفوف بالصفحة"><option>10</option><option selected>25</option><option>50</option><option>100</option></select>' +
      '<span class="grow"></span>' +
      '<button type="button" class="btn secondary" onclick="UnitTemplatesXls.template()" title="ملف Excel فارغ بتعليمات وأمثلة">📄 نموذج الاستيراد</button>' +
      '<button type="button" class="btn secondary" onclick="UnitTemplatesXls.pick()">⬆ استيراد من Excel</button>' +
      '<button type="button" class="btn secondary" onclick="UnitTemplatesXls.exportXlsx()" title="يصدّر المحدد، وإن لم يوجد تحديد فكل القوالب">⬇ تصدير Excel</button>' +
      '<input type="file" id="utxFile" accept=".xlsx,.xls,.csv,.txt" style="display:none">';
    anchor.parentNode.insertBefore(bar, anchor);
    $('utxSearch').addEventListener('input', function (e) { S.q = e.target.value; S.page = 1; render(); });
    $('utxSize').addEventListener('change', function (e) { S.size = Number(e.target.value) || 25; S.page = 1; render(); });
    $('utxFile').addEventListener('change', function (e) { var f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) importFile(f); });
  }

  // ------------------------------------------------------------ بناء الأعمدة
  function headers() {
    var h = ['م', 'كود القالب', 'اسم القالب *', 'الوحدة الأساسية *'];
    for (var i = 1; i <= MAX_LEVELS; i++) { h.push('المستوى ' + i + ' — الوحدة'); h.push('المستوى ' + i + ' — تحوي كم'); }
    return h;
  }
  function tplRow(t, serial, withCount) {
    var row = [serial, codeOf(t), t.name || '', t.base || ''];
    var lv = levelsOf(t);
    for (var i = 0; i < MAX_LEVELS; i++) { row.push(lv[i] ? lv[i].unit : ''); row.push(lv[i] ? (lv[i].per_parent || lv[i].factor) : ''); }
    if (withCount) row.push(productsCount(t));
    return row;
  }
  function colWidths(n) {
    var w = [{ wch: 5 }, { wch: 12 }, { wch: 30 }, { wch: 16 }];
    for (var i = 0; i < MAX_LEVELS; i++) { w.push({ wch: 16 }); w.push({ wch: 14 }); }
    while (w.length < n) w.push({ wch: 16 });
    return w;
  }
  function download(wb, name) {
    var data = root.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  function csvDownload(rows, name) {
    var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + rows.map(function (r) { return r.map(q).join(','); }).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  function newBook() {
    var wb = root.XLSX.utils.book_new(); wb.Workbook = { Views: [{ RTL: true }] }; return wb;
  }

  // ------------------------------------------------------------ التصدير والنموذج
  async function exportXlsx() {
    var ids = (typeof selectedUnitTemplates === 'function') ? selectedUnitTemplates() : [];
    var all = templates().slice().sort(naturalSort);
    var list = ids.length ? all.filter(function (t) { return ids.indexOf(String(t.id)) >= 0; }) : all;
    if (!list.length) return toast('لا توجد قوالب للتصدير', true);
    var head = headers().concat(['عدد المنتجات (للاطلاع فقط)']);
    var rows = list.map(function (t, i) { return tplRow(t, i + 1, true); });
    var name = 'unit_templates_' + today() + '.xlsx';
    try {
      await ensureXlsx();
      var wb = newBook(), ws = root.XLSX.utils.aoa_to_sheet([head].concat(rows));
      ws['!cols'] = colWidths(head.length);
      ws['!autofilter'] = { ref: root.XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: head.length - 1 } }) };
      root.XLSX.utils.book_append_sheet(wb, ws, 'القوالب');
      root.XLSX.utils.book_append_sheet(wb, root.XLSX.utils.aoa_to_sheet(instructions()), 'تعليمات');
      download(wb, name);
      toast('تم تصدير ' + list.length + ' قالب' + (ids.length ? ' (المحدد)' : ''));
    } catch (e) {
      csvDownload([head].concat(rows), name.replace('.xlsx', '.csv'));
      toast('تعذر تحميل مكتبة Excel فصُدّر الملف بصيغة CSV: ' + e.message, true);
    }
  }
  function instructions() {
    return [
      ['تعليمات استيراد قوالب الوحدات'],
      [''],
      ['• كل صف = قالب واحد. الأعمدة المطلوبة: «اسم القالب» و«الوحدة الأساسية».'],
      ['• «كود القالب» اختياري: اتركه فارغاً لقالب جديد فيُولَّد تلقائياً (UT-0001 ...). إن كتبت كوداً موجوداً فالصف يعدّل ذلك القالب.'],
      ['• المستويات (الوحدات الأعلى): املأها بالترتيب من الأصغر للأكبر، ولا تترك مستوى فارغاً بين مستويين.'],
      ['• «تحوي كم» = كم وحدة من المستوى السابق تحويها هذه الوحدة (رقم أكبر من 1).'],
      ['   مثال: حبة ← شدة (تحوي 12 حبة) ← كرتون (تحوي 6 شدات = 72 حبة).'],
      ['• الحد الأقصى ' + MAX_LEVELS + ' مستويات. القالب بوحدة واحدة: اترك أعمدة المستويات فارغة.'],
      ['• عمود «م» وعمود «عدد المنتجات» للاطلاع فقط ويُتجاهلان عند الاستيراد.'],
      ['• المطابقة مع الموجود: بالكود أولاً ثم باسم القالب. في المعاينة تختار «تخطي الموجود» أو «تحديث الموجود».'],
      ['• لا يمكن تغيير الوحدة الأساسية لقالب مرتبط بمنتجات. الاستيراد لا يحذف أي قالب أبداً.'],
      ['• تظهر معاينة بكل صف (جديد / تحديث / بلا تغيير / تخطي / خطأ) قبل الحفظ، ولا يُحفظ شيء قبل تأكيدك.']
    ];
  }
  async function template() {
    var head = headers();
    var ex = [
      ['1', '', 'حبة فقط', 'حبة'],
      ['2', '', 'كرتون 12 حبة', 'حبة', 'كرتون', 12],
      ['3', '', 'شدة وكرتون', 'حبة', 'شدة', 12, 'كرتون', 6]
    ];
    try {
      await ensureXlsx();
      var wb = newBook(), ws = root.XLSX.utils.aoa_to_sheet([head].concat(ex));
      ws['!cols'] = colWidths(head.length);
      root.XLSX.utils.book_append_sheet(wb, ws, 'القوالب');
      root.XLSX.utils.book_append_sheet(wb, root.XLSX.utils.aoa_to_sheet(instructions()), 'تعليمات');
      download(wb, 'unit_templates_import_template.xlsx');
      toast('تم تنزيل نموذج الاستيراد — احذف الأمثلة قبل الرفع');
    } catch (e) { csvDownload([head].concat(ex), 'unit_templates_import_template.csv'); toast('نُزّل النموذج بصيغة CSV: ' + e.message, true); }
  }

  // ------------------------------------------------------------ قراءة ملف الاستيراد
  function pick() { var f = $('utxFile'); if (f) f.click(); }

  function mapColumns(row) {
    var map = { code: -1, name: -1, base: -1, lv: [] };
    for (var i = 0; i < MAX_LEVELS; i++) map.lv.push({ unit: -1, per: -1 });
    row.forEach(function (cell, idx) {
      var h = normHead(cell); if (!h) return;
      var m = h.match(/^(?:المستوي|level|lvl)(\d)/);
      if (m) {
        var n = Number(m[1]) - 1; if (n < 0 || n >= MAX_LEVELS) return;
        if (/تحوي|كم|عدد|per|qty|معامل|factor/.test(h)) map.lv[n].per = idx; else map.lv[n].unit = idx;
        return;
      }
      if (/^(كود|رمز|code)/.test(h) && map.code < 0) map.code = idx;
      else if (/^(اسمالقالب|القالب|اسم|name|template)/.test(h) && map.name < 0) map.name = idx;
      else if (/(الوحدهالاساسيه|وحدهاساسيه|الاساسيه|اساسي|base)/.test(h) && map.base < 0) map.base = idx;
    });
    return map;
  }
  async function readRows(file) {
    await ensureXlsx();
    var wb;
    if (/\.(csv|txt)$/i.test(file.name)) wb = root.XLSX.read(await file.text(), { type: 'string' });
    else wb = root.XLSX.read(await file.arrayBuffer(), { type: 'array' });
    var sheet = wb.SheetNames.indexOf('القوالب') >= 0 ? 'القوالب' : wb.SheetNames[0];
    return root.XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: '', raw: false });
  }
  function buildPayload(raw) {
    var hi = -1, map = null;
    for (var i = 0; i < Math.min(raw.length, 15); i++) { var m = mapColumns(raw[i]); if (m.name >= 0 && m.base >= 0) { hi = i; map = m; break; } }
    if (!map) throw new Error('لم أجد صف العناوين: يلزم عمودا «اسم القالب» و«الوحدة الأساسية». نزّل «نموذج الاستيراد» واستخدمه.');
    var rows = [], clientErrors = [];
    for (var r = hi + 1; r < raw.length; r++) {
      var line = raw[r], rowNo = r + 1;
      var g = function (c) { return c >= 0 && line[c] != null ? String(line[c]).trim() : ''; };
      var name = g(map.name), base = g(map.base), code = g(map.code), levels = [], bad = null, gap = false;
      for (var k = 0; k < MAX_LEVELS; k++) {
        var u = g(map.lv[k].unit), pRaw = g(map.lv[k].per);
        if (!u && !pRaw) { gap = true; continue; }
        if (gap) { bad = 'المستوى ' + (k + 1) + ' معبأ بينما مستوى سابق فارغ — رتّب المستويات دون فراغات'; break; }
        var p = parseNum(pRaw);
        var uNum = parseNum(u);
        if (u && uNum !== null && !isNaN(uNum) && !pRaw) {
          bad = 'المستوى ' + (k + 1) + ': كتبت الرقم «' + u + '» في عمود الوحدة. اكتب اسم الوحدة (مثل: كرتون) في عمود «المستوى ' + (k + 1) + ' — الوحدة» والرقم ' + u + ' في العمود المجاور «المستوى ' + (k + 1) + ' — تحوي كم»';
          break;
        }
        if (!u) { bad = 'المستوى ' + (k + 1) + ': اسم الوحدة فارغ'; break; }
        if (p === null || isNaN(p)) { bad = 'المستوى ' + (k + 1) + ' («' + u + '»): «تحوي كم» يجب أن يكون رقماً أكبر من 1'; break; }
        levels.push({ unit: u, per_parent: p });
      }
      if (!name && !base && !code && !levels.length && !bad) continue;
      if (bad) clientErrors.push({ row: rowNo, status: 'error', code: code || null, name: name, message: bad, linked: 0 });
      else rows.push({ row: rowNo, code: code || null, name: name, base_unit: base, levels: levels });
    }
    return { rows: rows, clientErrors: clientErrors };
  }

  async function importFile(file) {
    var payload;
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('الملف كبير (أكثر من 5MB)');
      payload = buildPayload(await readRows(file));
    } catch (e) { return toast(e.message, true); }
    if (!payload.rows.length && !payload.clientErrors.length) return toast('لا توجد صفوف بيانات في الملف', true);
    if (payload.rows.length > 2000) return toast('الحد الأقصى 2000 صف في الاستيراد الواحد', true);
    S.imp = { file: file.name, payload: payload, mode: 'skip', result: null, filter: 'all' };
    openDialog(); await preview();
  }

  // ------------------------------------------------------------ نافذة المعاينة
  function openDialog() {
    css(); var old = $('utxDlg'); if (old) old.remove();
    var d = document.createElement('div'); d.className = 'utx-dlg'; d.id = 'utxDlg';
    d.innerHTML = '<div class="utx-box" id="utxBox"></div>';
    d.addEventListener('mousedown', function (e) { if (e.target === d && !S.imp.busy) closeDialog(); });
    document.body.appendChild(d); paint();
  }
  function closeDialog() { var d = $('utxDlg'); if (d) d.remove(); S.imp = null; }
  async function preview() {
    var im = S.imp; if (!im) return;
    im.busy = true; im.result = null; paint();
    try {
      var r = await window.api('POST', '/api/unit-templates/import', { rows: im.payload.rows, mode: im.mode, dry_run: true });
      if (S.imp !== im) return; im.result = r;
    } catch (e) { toast('تعذر فحص الملف: ' + e.message, true); }
    im.busy = false; paint();
  }
  function allRows() {
    var im = S.imp, srv = im.result ? im.result.rows : [];
    return srv.concat(im.payload.clientErrors).sort(function (a, b) { return a.row - b.row; });
  }
  function counts() {
    var c = { all: 0, new: 0, update: 0, unchanged: 0, skip: 0, error: 0 };
    allRows().forEach(function (x) { c.all++; c[x.status] = (c[x.status] || 0) + 1; });
    return c;
  }
  var LABEL = { new: 'جديد', update: 'تحديث', unchanged: 'بلا تغيير', skip: 'تخطي', error: 'خطأ' };
  function paint() {
    var im = S.imp, box = $('utxBox'); if (!im || !box) return;
    var c = counts(), rows = allRows(), canGo = (c.new + c.update) > 0 && !im.busy;
    var shown = rows.filter(function (x) { return im.filter === 'all' || x.status === im.filter; });
    var chips = ['all', 'new', 'update', 'unchanged', 'skip', 'error'].filter(function (k) { return k === 'all' || c[k]; }).map(function (k) {
      return '<button type="button" class="utx-chip ' + (im.filter === k ? 'on' : '') + '" onclick="UnitTemplatesXls.filter(\'' + k + '\')">' + (k === 'all' ? 'الكل' : LABEL[k]) + '<b>' + c[k] + '</b></button>';
    }).join('');
    box.innerHTML = '<h3>⬆ استيراد قوالب الوحدات</h3><div class="utx-sub">الملف: ' + esc(im.file) + ' — ' + (im.payload.rows.length + im.payload.clientErrors.length) + ' صف</div>' +
      '<div class="utx-mode"><label><input type="radio" name="utxMode" value="skip"' + (im.mode === 'skip' ? ' checked' : '') + (im.busy ? ' disabled' : '') + '> تخطي القوالب الموجودة (إضافة الجديد فقط)</label>' +
      '<label><input type="radio" name="utxMode" value="update"' + (im.mode === 'update' ? ' checked' : '') + (im.busy ? ' disabled' : '') + '> تحديث القوالب الموجودة (الاسم والمستويات)</label></div>' +
      (im.busy && !im.result ? '<div class="utx-sub" style="padding:30px;text-align:center">جارٍ فحص الملف…</div>' :
        '<div class="utx-chips">' + chips + '</div><div class="utx-wrap"><table class="utx-tbl"><thead><tr><th>الصف</th><th>الحالة</th><th>الكود</th><th>اسم القالب</th><th>ملاحظة</th></tr></thead><tbody>' +
        (shown.slice(0, 400).map(function (x) {
          return '<tr class="' + x.status + '"><td>' + x.row + '</td><td><span class="utx-b ' + x.status + '">' + LABEL[x.status] + '</span></td><td>' + (x.code ? '<span class="utx-code">' + esc(x.code) + '</span>' : '—') +
            '</td><td>' + esc(x.name) + '</td><td>' + esc(x.message) + (x.linked && x.status !== 'error' ? ' <span style="color:#64748b">(مرتبط بـ ' + x.linked + ' منتج)</span>' : '') + '</td></tr>';
        }).join('') || '<tr><td colspan="5" class="utx-sub" style="text-align:center;padding:20px">لا توجد صفوف</td></tr>') + '</tbody></table></div>' +
        (shown.length > 400 ? '<div class="utx-sub">يُعرض أول 400 صف من ' + shown.length + '.</div>' : '')) +
      '<div class="utx-note">لا يُحذف أي قالب بالاستيراد. الصفوف الخاطئة تُتخطّى ولا تمنع حفظ الصحيحة.</div>' +
      '<div class="utx-row">' + (c.error ? '<button type="button" class="btn secondary" onclick="UnitTemplatesXls.errors()">⬇ تقرير الأخطاء (' + c.error + ')</button>' : '') +
      '<button type="button" class="btn secondary" onclick="UnitTemplatesXls.close()"' + (im.busy ? ' disabled' : '') + '>إلغاء</button>' +
      '<button type="button" class="btn" id="utxGo" onclick="UnitTemplatesXls.commit()"' + (canGo ? '' : ' disabled') + '>' + (im.busy && im.result ? 'جارٍ الحفظ…' : 'استيراد ' + (c.new + c.update) + ' قالب (' + c.new + ' جديد' + (c.update ? ' + ' + c.update + ' تحديث' : '') + ')') + '</button></div>';
    box.querySelectorAll('input[name=utxMode]').forEach(function (r) {
      r.addEventListener('change', function () { im.mode = r.value; preview(); });
    });
  }
  async function commit() {
    var im = S.imp; if (!im || im.busy) return;
    im.busy = true; paint();
    try {
      var r = await window.api('POST', '/api/unit-templates/import', { rows: im.payload.rows, mode: im.mode, dry_run: false });
      var s = r.summary; var renamed = r.rows.some(function (x) { return x.status === 'update'; });
      closeDialog();
      toast('تم الاستيراد: ' + s.new + ' جديد' + (s.update ? '، ' + s.update + ' محدّث' : '') + (s.error ? '، ' + s.error + ' صف بخطأ تُرك' : ''), false);
      if (typeof window.syncUnitTemplates === 'function') await window.syncUnitTemplates(true);
      if (renamed && typeof loadAll === 'function') { try { await loadAll(); } catch (e) { /* يحدّث الأصناف */ } }
      S.page = 1; render();
    } catch (e) { im.busy = false; paint(); toast('تعذر الحفظ: ' + e.message, true); }
  }
  async function errors() {
    var rows = allRows().filter(function (x) { return x.status === 'error'; });
    var data = [['الصف', 'اسم القالب', 'سبب الخطأ']].concat(rows.map(function (x) { return [x.row, x.name, x.message]; }));
    try {
      await ensureXlsx(); var wb = newBook(), ws = root.XLSX.utils.aoa_to_sheet(data);
      ws['!cols'] = [{ wch: 8 }, { wch: 30 }, { wch: 80 }]; root.XLSX.utils.book_append_sheet(wb, ws, 'الأخطاء');
      download(wb, 'unit_templates_import_errors.xlsx');
    } catch (e) { csvDownload(data, 'unit_templates_import_errors.csv'); }
  }

  // ------------------------------------------------------------ الربط بالشاشة
  function install() {
    if (!$('unitTemplatesBody')) return;
    root.renderUnitTemplates = render;
    try { renderUnitTemplates = render; } catch (e) { /* ربط الاسم العام */ }
    root.prevUnitTemplatePage = function () { S.page--; render(); };
    root.nextUnitTemplatePage = function () { S.page++; render(); };
    root.exportUnitTemplates = exportXlsx;
    try { exportUnitTemplates = exportXlsx; } catch (e) { /* ربط الاسم العام */ }
    root.toggleAllUnitTemplates = function (el) {
      document.querySelectorAll('#unitTemplatesBody .utCheck').forEach(function (c) { c.checked = el.checked; });
      if (typeof showUnitActions === 'function') showUnitActions();
    };
    mountToolbar(); render();
  }

  root.UnitTemplatesXls = {
    exportXlsx: exportXlsx, template: template, pick: pick, commit: commit, close: closeDialog, errors: errors,
    filter: function (k) { if (S.imp) { S.imp.filter = k; paint(); } }, render: render, css: css, ensureXlsx: ensureXlsx
  };
  document.addEventListener('DOMContentLoaded', function () { setTimeout(install, 0); });
  if (document.readyState !== 'loading') setTimeout(install, 0);
  window.addEventListener('load', function () { setTimeout(install, 200); });
})();

/* سياسة الرصيد السالب (شاشة حركات المخزون) */
(function(){
  window.saveNegPolicy = async function(el){
    try{ await api('PUT','/api/stock-moves/policy/negative',{allow_negative:el.checked}); }
    catch(e){ el.checked=!el.checked; alert('تعذر حفظ الإعداد: '+e.message); }
  };
  async function load(){
    var el=document.getElementById('negPolicy'); if(!el) return;
    try{ var r=await api('GET','/api/stock-moves/policy/negative'); el.checked=!!r.allow_negative; }catch(e){}
  }
  window.addEventListener('load',function(){ setTimeout(load,800); });
  document.addEventListener('click',function(e){ if(e.target.closest&&e.target.closest('[data-tab="stockmoves"]')) setTimeout(load,300); });
})();
