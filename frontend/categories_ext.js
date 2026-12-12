/* =====================================================================
   LEGEND D ERP — شاشة التصنيفات: ترقيم سريال + عرض شجري + بحث + استيراد/تصدير Excel
   • عمود «م» وعمود «الكود» (تلقائي CAT-0001 للجديد) وعدد الأصناف لكل تصنيف.
   • العرض شجري (الرئيسي ثم فروعه) مع إزاحة للفروع.
   • استيراد Excel بمعاينة: الرئيسي بالكود أو الاسم، ويجوز أن يكون صفاً جديداً بالملف نفسه.
   • لا يحذف شيئاً أبداً. يعتمد على unit_templates_ext.js (نافذة المعاينة المشتركة).
   ===================================================================== */
(function () {
  'use strict';
  if (window.CategoriesXls) return;
  var S = { q: '', page: 1, size: 25, imp: null };
  var root = window;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var X = function () { return root.UnitTemplatesXls || {}; };
  var LABEL = { new: 'جديد', update: 'تحديث', unchanged: 'بلا تغيير', skip: 'تخطي', error: 'خطأ' };

  function cats() { try { if (Array.isArray(categories)) return categories; } catch (e) { /* */ } return []; }
  function itemList() { try { if (Array.isArray(items)) return items; } catch (e) { /* */ } return []; }
  function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function nat(a, b) { return String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' }); }
  function toast(text, bad) {
    var b = document.createElement('div');
    b.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:100001;padding:10px 20px;border-radius:10px;font-size:14px;direction:rtl;color:#fff;box-shadow:0 6px 18px rgba(0,0,0,.28);background:' + (bad ? '#b91c1c' : '#15803d');
    b.textContent = text; document.body.appendChild(b); setTimeout(function () { b.remove(); }, bad ? 6500 : 3000);
  }
  function normHead(h) {
    return String(h == null ? '' : h).toLowerCase().replace(/[ً-ٟـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[*\s_\-–—:()\/]/g, '');
  }

  // ------------------------------------------------------------ ترتيب شجري
  function treeOrder(list) {
    var byParent = {}, codes = {};
    list.forEach(function (c) { codes[c.code] = true; });
    list.forEach(function (c) { var k = c.parent_code && codes[c.parent_code] ? c.parent_code : ''; (byParent[k] = byParent[k] || []).push(c); });
    Object.keys(byParent).forEach(function (k) { byParent[k].sort(function (a, b) { return nat(a.code, b.code); }); });
    var out = [], seen = {};
    (function walk(k, depth) {
      (byParent[k] || []).forEach(function (c) {
        if (seen[c.code]) return; seen[c.code] = true; out.push({ c: c, depth: depth }); walk(c.code, depth + 1);
      });
    })('', 0);
    return out;
  }
  function counts() {
    var m = {}; itemList().forEach(function (i) { if (i.category_code) m[i.category_code] = (m[i.category_code] || 0) + 1; }); return m;
  }
  function nameOf(code) { var c = cats().find(function (x) { return x.code === code; }); return c ? c.name_ar : ''; }

  // ------------------------------------------------------------ العرض
  function filtered() {
    var q = S.q.trim().toLowerCase(), all = treeOrder(cats());
    if (!q) return all;
    return all.filter(function (r) { var c = r.c; return [c.code, c.name_ar, c.name_en, c.description, nameOf(c.parent_code)].join(' ').toLowerCase().indexOf(q) >= 0; });
  }
  function render() {
    var body = $('categoryBody'); if (!body) return;
    if (X().css) X().css();
    var list = filtered(), total = list.length, pages = Math.max(1, Math.ceil(total / S.size)), cnt = counts();
    S.page = Math.min(Math.max(1, S.page), pages);
    var start = (S.page - 1) * S.size, part = list.slice(start, start + S.size);
    body.innerHTML = part.length ? part.map(function (r, i) {
      var c = r.c, ind = S.q ? 0 : r.depth;
      return '<tr ondblclick="CategoriesXls.edit(this.querySelector(\'.catCheck\').value)" title="انقر مرتين للتعديل"><td><input type="checkbox" class="catCheck" value="' + esc(c.code) + '" onchange="showCatActions()"></td>' +
        '<td class="utx-serial">' + (start + i + 1) + '</td><td><span class="utx-code">' + esc(c.code) + '</span></td>' +
        '<td style="padding-inline-start:' + (10 + ind * 22) + 'px">' + (ind ? '<span style="color:#94a3b8">↳ </span>' : '') + '<b style="font-weight:' + (ind ? 500 : 700) + '">' + esc(c.name_ar) + '</b>' +
        (c.is_active === false ? ' <span class="utx-b skip">موقوف</span>' : '') + '</td>' +
        '<td>' + (c.parent_code ? esc(nameOf(c.parent_code)) : '<span style="color:#64748b">تصنيف رئيسي</span>') + '</td>' +
        '<td>' + esc(c.description || '') + '</td><td style="text-align:center">' + (cnt[c.code] || 0) + '</td>' +
        '<td style="white-space:nowrap"><button type="button" class="btn secondary" style="padding:4px 12px" onclick="CategoriesXls.edit(\'' + esc(c.code).replace(/&#39;/g, '') + '\')">✏ تعديل</button> ' +
        '<button type="button" class="btn danger" style="padding:4px 10px" onclick="CategoriesXls.del(\'' + esc(c.code).replace(/&#39;/g, '') + '\')" title="حذف">🗑</button></td></tr>';
    }).join('') : '<tr><td colspan="8" class="empty-msg">' + (S.q ? 'لا توجد نتائج مطابقة للبحث' : 'لا توجد تصنيفات') + '</td></tr>';
    var info = $('catIndexInfo');
    if (info) info.textContent = total ? 'عرض ' + (start + 1) + ' - ' + (start + part.length) + ' من إجمالي ' + total + (S.q ? ' (بعد البحث)' : '') : 'لا توجد صفوف';
    var pv = $('catPrevBtn'), nx = $('catNextBtn');
    if (pv) pv.disabled = S.page <= 1; if (nx) nx.disabled = S.page >= pages;
    var all = $('catSelectAll'); if (all) all.checked = false;
    if (typeof showCatActions === 'function') showCatActions();
  }
  function mountToolbar() {
    if ($('catxToolbar')) return;
    var anchor = $('catIndexToolbar'); if (!anchor) return;
    if (X().css) X().css();
    var head = document.querySelector('#panel-categories table.grid thead tr');
    if (head) head.innerHTML = '<th><input type="checkbox" id="catSelectAll" onchange="CategoriesXls.toggleAll(this)"></th><th class="utx-c">م</th><th>الكود</th><th>اسم التصنيف</th><th>الرئيسي</th><th>الوصف</th><th class="utx-c">الأصناف</th><th>إجراءات</th>';
    var bar = document.createElement('div'); bar.id = 'catxToolbar'; bar.className = 'utx-bar';
    bar.innerHTML =
      '<input class="utx-search" id="catxSearch" type="search" placeholder="🔍 بحث بالاسم أو الكود أو الرئيسي" autocomplete="off">' +
      '<select class="utx-size" id="catxSize" title="عدد الصفوف بالصفحة"><option>10</option><option selected>25</option><option>50</option><option>100</option></select>' +
      '<span class="grow"></span>' +
      '<button type="button" class="btn secondary" onclick="CategoriesXls.template()" title="ملف Excel فارغ بتعليمات وأمثلة">📄 نموذج الاستيراد</button>' +
      '<button type="button" class="btn secondary" onclick="CategoriesXls.pick()">⬆ استيراد من Excel</button>' +
      '<button type="button" class="btn secondary" onclick="CategoriesXls.exportXlsx()" title="يصدّر المحدد، وإن لم يوجد تحديد فكل التصنيفات">⬇ تصدير Excel</button>' +
      '<input type="file" id="catxFile" accept=".xlsx,.xls,.csv,.txt" style="display:none">';
    anchor.parentNode.insertBefore(bar, anchor);
    $('catxSearch').addEventListener('input', function (e) { S.q = e.target.value; S.page = 1; render(); });
    $('catxSize').addEventListener('change', function (e) { S.size = Number(e.target.value) || 25; S.page = 1; render(); });
    $('catxFile').addEventListener('change', function (e) { var f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) importFile(f); });
  }

  // ------------------------------------------------------------ Excel
  var HEAD = ['م', 'كود التصنيف', 'اسم التصنيف *', 'الاسم بالإنجليزية', 'التصنيف الرئيسي (كود أو اسم)', 'الوصف', 'الحالة (نشط / موقوف)'];
  function instructions() {
    return [
      ['تعليمات استيراد التصنيفات'], [''],
      ['• كل صف = تصنيف. المطلوب فقط «اسم التصنيف».'],
      ['• «كود التصنيف» اختياري: اتركه فارغاً لتصنيف جديد فيُولَّد تلقائياً (CAT-0001 ...). كود موجود = تعديل ذلك التصنيف.'],
      ['• «التصنيف الرئيسي»: اكتب كوده أو اسمه. اتركه فارغاً ليكون تصنيفاً رئيسياً. يجوز أن يكون الرئيسي صفاً جديداً في الملف نفسه (بأي ترتيب).'],
      ['• الفروع المتداخلة: كل تصنيف يشير لرئيسه فقط، والنظام يبني الشجرة. لا يُسمح بأن يصبح التصنيف أصلاً لنفسه.'],
      ['• «الحالة»: نشط أو موقوف (فارغ = بلا تغيير للموجود، ونشط للجديد).'],
      ['• عمودا «م» و«عدد الأصناف» للاطلاع فقط ويُتجاهلان.'],
      ['• المطابقة مع الموجود: بالكود أولاً ثم بالاسم. تختار في المعاينة «تخطي الموجود» أو «تحديث الموجود».'],
      ['• عند التحديث: الرئيسي الفارغ يعني نقل التصنيف إلى المستوى الرئيسي. الاستيراد لا يحذف أي تصنيف أبداً.'],
      ['• الأصناف مرتبطة بالتصنيف بكوده، فتغيير اسم التصنيف أو موقعه لا يفقدها ارتباطها.']
    ];
  }
  function bookOf(rowsAoa, widths) {
    var wb = root.XLSX.utils.book_new(); wb.Workbook = { Views: [{ RTL: true }] };
    var ws = root.XLSX.utils.aoa_to_sheet(rowsAoa); ws['!cols'] = widths;
    root.XLSX.utils.book_append_sheet(wb, ws, 'التصنيفات');
    root.XLSX.utils.book_append_sheet(wb, root.XLSX.utils.aoa_to_sheet(instructions()), 'تعليمات');
    return wb;
  }
  function save(wb, name) {
    var data = root.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  function csv(rows, name) {
    var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + rows.map(function (r) { return r.map(q).join(','); }).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  var WIDTHS = [{ wch: 5 }, { wch: 12 }, { wch: 30 }, { wch: 24 }, { wch: 28 }, { wch: 40 }, { wch: 16 }, { wch: 14 }];

  async function exportXlsx() {
    var sel = [].map.call(document.querySelectorAll('.catCheck:checked'), function (x) { return x.value; });
    var cnt = counts();
    var list = treeOrder(cats()).map(function (r) { return r.c; });
    if (sel.length) list = list.filter(function (c) { return sel.indexOf(c.code) >= 0; });
    if (!list.length) return toast('لا توجد تصنيفات للتصدير', true);
    var rows = list.map(function (c, i) { return [i + 1, c.code, c.name_ar, c.name_en || '', c.parent_code || '', c.description || '', c.is_active === false ? 'موقوف' : 'نشط', cnt[c.code] || 0]; });
    var head = HEAD.concat(['عدد الأصناف (للاطلاع فقط)']), name = 'categories_' + today();
    try {
      await X().ensureXlsx(); save(bookOf([head].concat(rows), WIDTHS), name + '.xlsx');
      toast('تم تصدير ' + list.length + ' تصنيف' + (sel.length ? ' (المحدد)' : ''));
    } catch (e) { csv([head].concat(rows), name + '.csv'); toast('تعذر تحميل مكتبة Excel فصُدّر CSV: ' + e.message, true); }
  }
  async function template() {
    var ex = [[1, '', 'مشروبات', 'Beverages', '', 'كل المشروبات', 'نشط'], [2, '', 'عصائر', 'Juices', 'مشروبات', '', 'نشط'], [3, '', 'عصائر طبيعية', '', 'عصائر', '', 'نشط']];
    try { await X().ensureXlsx(); save(bookOf([HEAD].concat(ex), WIDTHS), 'categories_import_template.xlsx'); toast('تم تنزيل النموذج — احذف الأمثلة قبل الرفع'); }
    catch (e) { csv([HEAD].concat(ex), 'categories_import_template.csv'); toast('نُزّل النموذج CSV: ' + e.message, true); }
  }
  function pick() { var f = $('catxFile'); if (f) f.click(); }

  function mapCols(row) {
    var m = { code: -1, name: -1, en: -1, parent: -1, desc: -1, status: -1 };
    row.forEach(function (cell, idx) {
      var h = normHead(cell); if (!h) return;
      if (/(انجليزي|english|nameen)/.test(h)) { if (m.en < 0) m.en = idx; }
      else if (/(رئيسي|parent|الاب$|^اب)/.test(h)) { if (m.parent < 0) m.parent = idx; }
      else if (/(الحاله|status|نشط)/.test(h)) { if (m.status < 0) m.status = idx; }
      else if (/(وصف|desc|ملاحظ)/.test(h)) { if (m.desc < 0) m.desc = idx; }
      else if (/اصناف|count/.test(h)) { /* للاطلاع */ }
      else if (/^(كود|رمز|code)/.test(h)) { if (m.code < 0) m.code = idx; }
      else if (/^(اسمالتصنيف|التصنيف|اسم|name|category)/.test(h)) { if (m.name < 0) m.name = idx; }
    });
    return m;
  }
  function parseStatus(v) {
    var s = String(v == null ? '' : v).trim().toLowerCase(); if (!s) return null;
    if (/^(نشط|فعال|مفعل|1|yes|true|active|y)$/.test(s)) return true;
    if (/^(موقوف|معطل|غير نشط|غيرنشط|ايقاف|0|no|false|inactive|n)$/.test(s)) return false;
    return undefined;
  }
  async function readRows(file) {
    await X().ensureXlsx();
    var wb = /\.(csv|txt)$/i.test(file.name) ? root.XLSX.read(await file.text(), { type: 'string' }) : root.XLSX.read(await file.arrayBuffer(), { type: 'array' });
    var sheet = wb.SheetNames.indexOf('التصنيفات') >= 0 ? 'التصنيفات' : wb.SheetNames[0];
    return root.XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: '', raw: false });
  }
  function buildPayload(raw) {
    var hi = -1, map = null;
    for (var i = 0; i < Math.min(raw.length, 15); i++) { var m = mapCols(raw[i]); if (m.name >= 0) { hi = i; map = m; break; } }
    if (!map) throw new Error('لم أجد صف العناوين: يلزم عمود «اسم التصنيف». نزّل «نموذج الاستيراد» واستخدمه.');
    var rows = [], bad = [];
    for (var r = hi + 1; r < raw.length; r++) {
      var line = raw[r], g = function (c) { return c >= 0 && line[c] != null ? String(line[c]).trim() : ''; };
      var name = g(map.name), code = g(map.code), parent = g(map.parent), st = parseStatus(g(map.status));
      if (!name && !code && !parent && !g(map.desc)) continue;
      if (st === undefined) { bad.push({ row: r + 1, status: 'error', code: code || null, name: name, message: 'قيمة «الحالة» غير مفهومة: استخدم نشط أو موقوف', linked: 0 }); continue; }
      rows.push({ row: r + 1, code: code || null, name_ar: name, name_en: g(map.en) || null, parent: parent || null, description: g(map.desc) || null, is_active: st });
    }
    return { rows: rows, clientErrors: bad };
  }
  async function importFile(file) {
    var payload;
    try { if (file.size > 5 * 1024 * 1024) throw new Error('الملف كبير (أكثر من 5MB)'); payload = buildPayload(await readRows(file)); }
    catch (e) { return toast(e.message, true); }
    if (!payload.rows.length && !payload.clientErrors.length) return toast('لا توجد صفوف بيانات في الملف', true);
    if (payload.rows.length > 2000) return toast('الحد الأقصى 2000 صف في الاستيراد الواحد', true);
    S.imp = { file: file.name, payload: payload, mode: 'skip', result: null, filter: 'all' };
    openDialog(); await preview();
  }

  // ------------------------------------------------------------ نافذة المعاينة
  function openDialog() {
    if (X().css) X().css(); var old = $('catxDlg'); if (old) old.remove();
    var d = document.createElement('div'); d.className = 'utx-dlg'; d.id = 'catxDlg'; d.innerHTML = '<div class="utx-box" id="catxBox"></div>';
    d.addEventListener('mousedown', function (e) { if (e.target === d && !S.imp.busy) closeDialog(); });
    document.body.appendChild(d); paint();
  }
  function closeDialog() { var d = $('catxDlg'); if (d) d.remove(); S.imp = null; }
  async function preview() {
    var im = S.imp; if (!im) return; im.busy = true; im.result = null; paint();
    try { var r = await window.api('POST', '/api/categories/import', { rows: im.payload.rows, mode: im.mode, dry_run: true }); if (S.imp !== im) return; im.result = r; }
    catch (e) { toast('تعذر فحص الملف: ' + e.message, true); }
    im.busy = false; paint();
  }
  function allRows() { var im = S.imp; return (im.result ? im.result.rows : []).concat(im.payload.clientErrors).sort(function (a, b) { return a.row - b.row; }); }
  function paint() {
    var im = S.imp, box = $('catxBox'); if (!im || !box) return;
    var rows = allRows(), c = { all: rows.length, new: 0, update: 0, unchanged: 0, skip: 0, error: 0 };
    rows.forEach(function (x) { c[x.status]++; });
    var canGo = (c.new + c.update) > 0 && !im.busy;
    var shown = rows.filter(function (x) { return im.filter === 'all' || x.status === im.filter; });
    var chips = ['all', 'new', 'update', 'unchanged', 'skip', 'error'].filter(function (k) { return k === 'all' || c[k]; }).map(function (k) {
      return '<button type="button" class="utx-chip ' + (im.filter === k ? 'on' : '') + '" onclick="CategoriesXls.filter(\'' + k + '\')">' + (k === 'all' ? 'الكل' : LABEL[k]) + '<b>' + c[k] + '</b></button>';
    }).join('');
    box.innerHTML = '<h3>⬆ استيراد التصنيفات</h3><div class="utx-sub">الملف: ' + esc(im.file) + ' — ' + (im.payload.rows.length + im.payload.clientErrors.length) + ' صف</div>' +
      '<div class="utx-mode"><label><input type="radio" name="catxMode" value="skip"' + (im.mode === 'skip' ? ' checked' : '') + (im.busy ? ' disabled' : '') + '> تخطي الموجود (إضافة الجديد فقط)</label>' +
      '<label><input type="radio" name="catxMode" value="update"' + (im.mode === 'update' ? ' checked' : '') + (im.busy ? ' disabled' : '') + '> تحديث الموجود (الاسم والرئيسي والوصف والحالة)</label></div>' +
      (im.busy && !im.result ? '<div class="utx-sub" style="padding:30px;text-align:center">جارٍ فحص الملف…</div>' :
        '<div class="utx-chips">' + chips + '</div><div class="utx-wrap"><table class="utx-tbl"><thead><tr><th>الصف</th><th>الحالة</th><th>الكود</th><th>اسم التصنيف</th><th>ملاحظة</th></tr></thead><tbody>' +
        (shown.slice(0, 400).map(function (x) {
          return '<tr class="' + x.status + '"><td>' + x.row + '</td><td><span class="utx-b ' + x.status + '">' + LABEL[x.status] + '</span></td><td>' + (x.code ? '<span class="utx-code">' + esc(x.code) + '</span>' : '—') +
            '</td><td>' + esc(x.name) + '</td><td>' + esc(x.message) + (x.linked && x.status !== 'error' ? ' <span style="color:#64748b">(' + x.linked + ' صنف)</span>' : '') + '</td></tr>';
        }).join('') || '<tr><td colspan="5" class="utx-sub" style="text-align:center;padding:20px">لا توجد صفوف</td></tr>') + '</tbody></table></div>' +
        (shown.length > 400 ? '<div class="utx-sub">يُعرض أول 400 صف من ' + shown.length + '.</div>' : '')) +
      '<div class="utx-note">لا يُحذف أي تصنيف بالاستيراد. الصفوف الخاطئة تُتخطّى ولا تمنع حفظ الصحيحة.</div>' +
      '<div class="utx-row">' + (c.error ? '<button type="button" class="btn secondary" onclick="CategoriesXls.errors()">⬇ تقرير الأخطاء (' + c.error + ')</button>' : '') +
      '<button type="button" class="btn secondary" onclick="CategoriesXls.close()"' + (im.busy ? ' disabled' : '') + '>إلغاء</button>' +
      '<button type="button" class="btn" id="catxGo" onclick="CategoriesXls.commit()"' + (canGo ? '' : ' disabled') + '>' + (im.busy && im.result ? 'جارٍ الحفظ…' : 'استيراد ' + (c.new + c.update) + ' تصنيف (' + c.new + ' جديد' + (c.update ? ' + ' + c.update + ' تحديث' : '') + ')') + '</button></div>';
    box.querySelectorAll('input[name=catxMode]').forEach(function (r) { r.addEventListener('change', function () { im.mode = r.value; preview(); }); });
  }
  async function commit() {
    var im = S.imp; if (!im || im.busy) return; im.busy = true; paint();
    try {
      var r = await window.api('POST', '/api/categories/import', { rows: im.payload.rows, mode: im.mode, dry_run: false }), s = r.summary;
      closeDialog();
      toast('تم الاستيراد: ' + s.new + ' جديد' + (s.update ? '، ' + s.update + ' محدّث' : '') + (s.error ? '، ' + s.error + ' صف بخطأ تُرك' : ''));
      if (typeof loadAll === 'function') await loadAll(); else render();
      S.page = 1; render();
      if (typeof loadProductDropdowns === 'function') { try { loadProductDropdowns(); } catch (e) { /* */ } }
    } catch (e) { im.busy = false; paint(); toast('تعذر الحفظ: ' + e.message, true); }
  }
  async function errors() {
    var data = [['الصف', 'اسم التصنيف', 'سبب الخطأ']].concat(allRows().filter(function (x) { return x.status === 'error'; }).map(function (x) { return [x.row, x.name, x.message]; }));
    try { await X().ensureXlsx(); var wb = root.XLSX.utils.book_new(), ws = root.XLSX.utils.aoa_to_sheet(data); ws['!cols'] = [{ wch: 8 }, { wch: 30 }, { wch: 80 }]; root.XLSX.utils.book_append_sheet(wb, ws, 'الأخطاء'); save(wb, 'categories_import_errors.xlsx'); }
    catch (e) { csv(data, 'categories_import_errors.csv'); }
  }

  // ------------------------------------------------------------ التعديل والحذف
  function descendants(code) {
    var out = {}, stack = [code];
    while (stack.length) { var cur = stack.pop(); cats().forEach(function (c) { if (c.parent_code === cur && !out[c.code]) { out[c.code] = true; stack.push(c.code); } }); }
    return out;
  }
  function parentOptions(editCode) {
    var skip = editCode ? descendants(editCode) : {}; if (editCode) skip[editCode] = true;
    var sel = $('catParent'); if (!sel) return;
    sel.innerHTML = '<option value="">تصنيف رئيسي</option>' + treeOrder(cats()).filter(function (r) { return !skip[r.c.code]; }).map(function (r) {
      return '<option value="' + esc(r.c.code) + '">' + '\u00a0\u00a0'.repeat(r.depth) + (r.depth ? '↳ ' : '') + esc(r.c.name_ar) + '</option>';
    }).join('');
  }
  function augmentForm() {
    if ($('catNameEn')) return;
    var name = $('catName'); if (!name) return;
    var f = name.closest('.field');
    var en = document.createElement('div'); en.className = 'field'; en.innerHTML = '<label>الاسم بالإنجليزية (اختياري)</label><input id="catNameEn" dir="ltr">';
    var st = document.createElement('div'); st.className = 'field'; st.innerHTML = '<label>الحالة</label><select id="catStatus"><option value="1">نشط</option><option value="0">موقوف</option></select>';
    f.parentNode.insertBefore(en, f.nextSibling); en.parentNode.insertBefore(st, en.nextSibling);
    var form = $('catForm'), h = document.createElement('h4'); h.id = 'catFormTitle'; h.style.cssText = 'margin:0 0 10px;color:#12304f'; h.textContent = 'إضافة تصنيف';
    form.insertBefore(h, form.firstChild);
  }
  function resetExtra() { if ($('catNameEn')) $('catNameEn').value = ''; if ($('catStatus')) $('catStatus').value = '1'; if ($('catFormTitle')) $('catFormTitle').textContent = 'إضافة تصنيف'; }
  function edit(code) {
    var c = cats().find(function (x) { return x.code === code; }); if (!c) return;
    augmentForm();
    try { editingCategoryId = c.code; } catch (e) { root.editingCategoryId = c.code; }
    $('catForm').style.display = 'block';
    $('catEditCode').value = c.code; $('catCode').value = c.code; $('catCode').disabled = true;
    $('catName').value = c.name_ar || ''; $('catNameEn').value = c.name_en || ''; $('catDesc').value = c.description || '';
    $('catStatus').value = c.is_active === false ? '0' : '1';
    parentOptions(c.code); $('catParent').value = c.parent_code || '';
    $('catFormTitle').textContent = 'تعديل التصنيف: ' + c.name_ar + ' (' + c.code + ')';
    $('catForm').scrollIntoView({ behavior: 'smooth', block: 'center' }); $('catName').focus();
  }
  async function del(code) {
    var c = cats().find(function (x) { return x.code === code; }); if (!c) return;
    var n = counts()[code] || 0;
    if (n) return alert('لا يمكن حذف «' + c.name_ar + '» لأنه مرتبط بـ ' + n + ' صنف. انقل الأصناف لتصنيف آخر أو أوقف التصنيف بدلاً من حذفه (تعديل ← الحالة: موقوف).');
    if (cats().some(function (x) { return x.parent_code === code; })) return alert('لا يمكن حذف «' + c.name_ar + '» لأن له تصنيفات فرعية.');
    if (!confirm('حذف التصنيف «' + c.name_ar + '»؟')) return;
    try { await window.api('DELETE', '/api/categories/' + encodeURIComponent(code)); toast('تم حذف التصنيف'); if (typeof loadAll === 'function') await loadAll(); render(); }
    catch (e) { alert('تعذر الحذف: ' + e.message); }
  }
  async function saveCat() {
    augmentForm();
    var name = $('catName').value.trim(), editing = $('catEditCode').value.trim();
    if (!name) { alert('يرجى إدخال اسم التصنيف'); return; }
    var body = { name_ar: name, name_en: $('catNameEn').value.trim() || null, parent_code: $('catParent').value || null,
                 description: $('catDesc').value.trim() || null, is_active: $('catStatus').value !== '0' };
    try {
      if (editing) await window.api('PUT', '/api/categories/' + encodeURIComponent(editing), body);
      else { body.code = $('catCode').value.trim() || null; await window.api('POST', '/api/categories', body); }
      if (typeof closeCategoryForm === 'function') closeCategoryForm();
      resetExtra();
      if (typeof loadAll === 'function') await loadAll();
      if (typeof loadProductDropdowns === 'function') { try { loadProductDropdowns(); } catch (e) { /* */ } }
      if (typeof loadSearchCategories === 'function') { try { loadSearchCategories(); } catch (e) { /* */ } }
      render(); toast(editing ? 'تم حفظ التعديلات' : 'تم إضافة التصنيف');
    } catch (e) { alert('تعذر حفظ التصنيف: ' + e.message); }
  }

  // ------------------------------------------------------------ الربط بالشاشة
  function install() {
    augmentForm();
    var origClose = root.closeCategoryForm;
    if (typeof origClose === 'function' && !origClose.__ext) {
      root.closeCategoryForm = function () { origClose(); resetExtra(); }; root.closeCategoryForm.__ext = true;
      try { closeCategoryForm = root.closeCategoryForm; } catch (e) { /* */ }
    }
    var origOpen = root.openCategoryForm;
    if (typeof origOpen === 'function' && !origOpen.__ext) {
      root.openCategoryForm = function () { origOpen(); parentOptions($('catEditCode').value.trim()); if (!$('catEditCode').value) resetExtra(); }; root.openCategoryForm.__ext = true;
      try { openCategoryForm = root.openCategoryForm; } catch (e) { /* */ }
    }
    root.loadCategoryParents = function () { parentOptions(($('catEditCode') || {}).value || ''); };
    try { loadCategoryParents = root.loadCategoryParents; } catch (e) { /* */ }
    root.saveCategory = saveCat; try { saveCategory = saveCat; } catch (e) { /* */ }
    root.editSelectedCategory = function () { var c = document.querySelector('.catCheck:checked'); if (c) edit(c.value); };
    try { editSelectedCategory = root.editSelectedCategory; } catch (e) { /* */ }
    if (!$('categoryBody')) return;
    root.openCategories = render; root.renderCategoriesList = render;
    try { openCategories = render; } catch (e) { /* */ }
    try { renderCategoriesList = render; } catch (e) { /* */ }
    root.prevCategoryPage = function () { S.page--; render(); };
    root.nextCategoryPage = function () { S.page++; render(); };
    root.exportCategories = exportXlsx;
    try { exportCategories = exportXlsx; } catch (e) { /* */ }
    mountToolbar(); render();
  }
  root.CategoriesXls = {
    edit: edit, del: del, exportXlsx: exportXlsx, template: template, pick: pick, commit: commit, close: closeDialog, errors: errors, render: render,
    filter: function (k) { if (S.imp) { S.imp.filter = k; paint(); } },
    toggleAll: function (el) { document.querySelectorAll('#categoryBody .catCheck').forEach(function (c) { c.checked = el.checked; }); if (typeof showCatActions === 'function') showCatActions(); }
  };
  document.addEventListener('DOMContentLoaded', function () { setTimeout(install, 0); });
  if (document.readyState !== 'loading') setTimeout(install, 0);
  window.addEventListener('load', function () { setTimeout(install, 300); });
})();
