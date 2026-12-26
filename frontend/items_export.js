/* v60 — تصدير المنتجات: Excel / CSV / PDF (المحدد، أو نتائج البحث، أو الكل) */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var num = function (v) { var n = parseFloat(v); return isFinite(n) ? n : 0; };
  var r2 = function (n) { return Math.round(n * 100) / 100; };
  var STATUS = { active: 'نشط', paused: 'معطّل', inactive: 'موقوف' };

  function scope() {
    var sel = []; try { sel = getSelectedItemCodes(); } catch (e) {}
    var all = (typeof items !== 'undefined' && items) || [];
    if (sel.length) return { rows: all.filter(function (x) { return sel.indexOf(String(x.code)) >= 0; }), label: 'المنتجات المحددة' };
    if (typeof itemFiltered !== 'undefined' && itemFiltered && itemFiltered.isFiltered) return { rows: itemFiltered.slice(), label: 'نتائج البحث الحالية' };
    return { rows: all.slice(), label: 'كل المنتجات' };
  }
  function nameOf(list, code, f1, f2) {
    var x = (list || []).find(function (b) { return String(b.code) === String(code); }); return x ? (x[f1] || x[f2] || code) : (code || '');
  }
  function model(rows) {
    var cats = (typeof getProductCategories === 'function' && getProductCategories()) || [];
    var br = (typeof brands !== 'undefined' && brands) || [], sup = (typeof suppliers !== 'undefined' && suppliers) || [];
    return rows.map(function (x) {
      var qty = num(x.qty), avg = num(x.avg_cost) || num(x.default_cost);
      var cat = ''; try { cat = findCategoryName(x.category_code, x) || ''; } catch (e) { cat = x.category_code || ''; }
      return {
        code: x.code, name: x.name, name_en: x.name_en || '', cat: cat, brand: x.brand_code ? nameOf(br, x.brand_code, 'name', 'name_ar') : '',
        barcode: x.barcode || '', cashier: x.cashier_code || '', supplier: x.supplier_code ? nameOf(sup, x.supplier_code, 'name') : '', sup_code: x.supplier_item_code || '',
        tpl: x.unit_template || '', unit: x.unit || '', qty: r2(qty), cost: r2(num(x.default_cost)), avg: r2(avg), price: r2(num(x.price)),
        value: r2(qty * avg), reorder: r2(num(x.reorder_level)), status: STATUS[x.status] || x.status || '', low: num(x.reorder_level) > 0 && qty <= num(x.reorder_level)
      };
    });
  }
  var COLS = [['كود الصنف', 'code', 14], ['اسم المنتج', 'name', 34], ['الاسم الإنجليزي', 'name_en', 28], ['التصنيف', 'cat', 18], ['الماركة', 'brand', 14], ['الباركود', 'barcode', 18],
    ['كود الكاشير', 'cashier', 12], ['المورد', 'supplier', 22], ['كود المنتج عند المورد', 'sup_code', 16], ['قالب الوحدات', 'tpl', 16], ['الوحدة الأساسية', 'unit', 12],
    ['الكمية', 'qty', 10], ['سعر الشراء', 'cost', 11], ['متوسط التكلفة', 'avg', 12], ['سعر البيع', 'price', 11], ['قيمة المخزون', 'value', 13], ['حد إعادة الطلب', 'reorder', 12], ['الحالة', 'status', 10]];
  var stamp = function () { return new Date().toISOString().slice(0, 10); };

  function download(blob, name) { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 800); }

  function toCsv(m) {
    var q = function (v) { var t = String(v == null ? '' : v); return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    var lines = [COLS.map(function (c) { return q(c[0]); }).join(',')].concat(m.map(function (r) { return COLS.map(function (c) { return q(r[c[1]]); }).join(','); }));
    return '﻿' + lines.join('\r\n');
  }
  var REF = 'القوائم';
  function loadLib(url, test) {
    return new Promise(function (res, rej) {
      if (test()) return res();
      var sc = document.createElement('script'); sc.src = url;
      sc.onload = function () { test() ? res() : rej(new Error('lib')); }; sc.onerror = function () { rej(new Error('lib')); };
      document.head.appendChild(sc); setTimeout(function () { test() ? res() : rej(new Error('timeout')); }, 12000);
    });
  }
  function colL(n) { var s = ''; n++; while (n > 0) { var r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; }
  function xesc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  async function refLists() {
    var g = async function (u) { try { return await api('GET', u); } catch (e) { return []; } };
    var r = await Promise.all([g('/api/categories'), g('/api/brands'), g('/api/unit-templates')]);
    var nm = function (x) { return x.name_ar || x.name || x.code; };
    var uniq = function (a) { var seen = {}; return a.filter(function (v) { v = String(v || '').trim(); if (!v || seen[v]) return false; seen[v] = 1; return true; }); };
    return { cats: uniq(r[0].map(nm)), brands: uniq(r[1].map(nm)), tpls: uniq(r[2].map(nm)) };
  }
  /* ملف التصدير = ورقة المنتجات + ورقة «القوائم» (التصنيفات/الماركات/القوالب) + قوائم منسدلة للتصنيف والماركة */
  async function toXlsx(m, label) {
    if (!window.XLSX) { try { await loadLib('https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js', function () { return !!window.XLSX; }); } catch (e) { return false; } }
    var L = await refLists();
    var aoa = [COLS.map(function (c) { return c[0]; })].concat(m.map(function (r) { return COLS.map(function (c) { return r[c[1]]; }); }));
    var ws = XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = COLS.map(function (c) { return { wch: c[2] }; }); ws['!views'] = [{ RTL: true }];
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: aoa.length - 1, c: COLS.length - 1 } }) };
    var wb = XLSX.utils.book_new(); wb.Workbook = { Views: [{ RTL: true }] }; XLSX.utils.book_append_sheet(wb, ws, 'المنتجات');
    var cols = [['التصنيفات', L.cats], ['الماركات', L.brands], ['قوالب الوحدات (للاطلاع)', L.tpls]];
    var mx = Math.max.apply(null, cols.map(function (c) { return c[1].length; }).concat([1]));
    var ref = [cols.map(function (c) { return c[0]; })];
    for (var i = 0; i < mx; i++) ref.push(cols.map(function (c) { return c[1][i] || ''; }));
    var wr = XLSX.utils.aoa_to_sheet(ref); wr['!cols'] = cols.map(function () { return { wch: 34 }; }); wr['!views'] = [{ RTL: true }];
    XLSX.utils.book_append_sheet(wb, wr, REF);
    var help = [['تعليمات تحديث المنتجات'], ['1) عدّل في ورقة «المنتجات» فقط. لا تغيّر عمود «كود الصنف» لأنه أساس المطابقة.'],
      ['2) التصنيف والماركة: اختر من القائمة المنسدلة (من المسجَّل في النظام). إن كتبت اسمًا جديدًا فسيُنشأ عند الاستيراد إن فعّلت الخيار.'],
      ['3) الكمية والوحدة والقالب لا تتحدّث بالاستيراد. الخلية الفارغة لا تمسح القيمة الموجودة.'],
      ['4) الرفع: شاشة المنتجات ← «استيراد من نظام آخر» ← الأصناف ← اختر «تحديث» في قواعد التكرار.']];
    var wh = XLSX.utils.aoa_to_sheet(help); wh['!cols'] = [{ wch: 110 }]; XLSX.utils.book_append_sheet(wb, wh, 'تعليمات');
    var data = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }), dd = true;
    try {
      await loadLib('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js', function () { return !!window.JSZip; });
      var zip = await JSZip.loadAsync(data), path = 'xl/worksheets/sheet1.xml', xml = await zip.file(path).async('string');
      var mk = function (c, n, t) { return n ? '<dataValidation type="list" errorStyle="warning" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorTitle="غير مسجَّل" error="هذه القيمة ليست في القائمة. هل تريد المتابعة (ستُنشأ عند الاستيراد)؟" promptTitle="' + t + '" prompt="اختر من القائمة" sqref="' + c + '2:' + c + '6000"><formula1>' + xesc("'" + REF + "'!$" + (t === 'التصنيف' ? 'A' : 'B') + '$2:$' + (t === 'التصنيف' ? 'A' : 'B') + '$' + (n + 1)) + '</formula1></dataValidation>' : ''; };
      var ci = function (k) { for (var j = 0; j < COLS.length; j++) if (COLS[j][1] === k) return colL(j); };
      var dv = mk(ci('cat'), L.cats.length, 'التصنيف') + mk(ci('brand'), L.brands.length, 'الماركة');
      if (dv) {
        var cnt = (dv.match(/<dataValidation /g) || []).length, body = '<dataValidations count="' + cnt + '">' + dv + '</dataValidations>';
        var later = /<(hyperlinks|printOptions|pageMargins|pageSetup|headerFooter|rowBreaks|colBreaks|ignoredErrors|drawing|legacyDrawing|tableParts|extLst)[ >\/]/.exec(xml);
        var at = later ? later.index : xml.lastIndexOf('</worksheet>');
        zip.file(path, xml.slice(0, at) + body + xml.slice(at));
        data = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
      }
    } catch (e) { dd = false; }
    download(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'products_' + stamp() + '.xlsx');
    return dd ? 'dd' : 'nodd';
  }
  function toPdf(m, label) {
    var w = window.open('', '_blank'); if (!w) { alert('يرجى السماح بالنوافذ المنبثقة حتى يمكن إنشاء ملف PDF'); return; }
    var cols = [['الكود', 'code'], ['اسم المنتج', 'name'], ['التصنيف', 'cat'], ['الوحدة', 'unit'], ['الكمية', 'qty'], ['متوسط التكلفة', 'avg'], ['سعر البيع', 'price'], ['قيمة المخزون', 'value'], ['الحالة', 'status']];
    var f = function (n) { return Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
    var numc = { qty: 1, avg: 1, price: 1, value: 1 };
    var total = m.reduce(function (s, r) { return s + r.value; }, 0), low = m.filter(function (r) { return r.low; }).length;
    var body = m.map(function (r, i) {
      return '<tr' + (r.low ? ' class="low"' : '') + '><td class="n">' + (i + 1) + '</td>' + cols.map(function (c) {
        var v = r[c[1]]; return '<td' + (numc[c[1]] ? ' class="num"' : c[1] === 'code' ? ' class="cd"' : '') + '>' + esc(numc[c[1]] ? f(v) : v) + '</td>'; }).join('') + '</tr>'; }).join('');
    w.document.write('<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>تقرير المنتجات</title><style>' +
      '@page{size:A4 landscape;margin:12mm}*{box-sizing:border-box}body{font-family:Tahoma,Arial,sans-serif;color:#0f2742;margin:0;font-size:11px}' +
      'h1{font-size:20px;margin:0 0 4px;color:#0b3d7a}.meta{color:#64748b;margin-bottom:10px}.sum{display:flex;gap:10px;margin:0 0 12px}.sum div{border:1px solid #d6e2f0;border-radius:8px;padding:6px 14px;background:#f5f9ff}.sum b{display:block;font-size:15px;color:#0b3d7a}' +
      'table{width:100%;border-collapse:collapse}th{background:#0b3d7a;color:#fff;padding:6px 7px;text-align:right;font-size:11px}td{padding:5px 7px;border-bottom:1px solid #e3ebf5}tr:nth-child(even) td{background:#f8fbff}' +
      'td.num{text-align:left;direction:ltr;font-variant-numeric:tabular-nums}td.cd{direction:ltr;text-align:left;font-weight:700}td.n{color:#94a3b8;width:28px}tr.low td{background:#fff4f4!important;color:#9b1c1c}thead{display:table-header-group}tr{page-break-inside:avoid}' +
      '.bar{position:fixed;top:8px;left:8px}.bar button{padding:8px 16px;border:0;border-radius:8px;background:#0b5db8;color:#fff;font-family:inherit;cursor:pointer}@media print{.bar{display:none}}' +
      '</style></head><body><div class="bar"><button onclick="print()">🖨️ طباعة / حفظ PDF</button></div><h1>تقرير المنتجات</h1><div class="meta">' + esc(label) + ' — ' + new Date().toLocaleDateString('ar-SA') + '</div>' +
      '<div class="sum"><div>عدد المنتجات<b>' + m.length + '</b></div><div>إجمالي قيمة المخزون<b>' + f(total) + '</b></div><div>تحت حد إعادة الطلب<b>' + low + '</b></div></div>' +
      '<table><thead><tr><th>#</th>' + cols.map(function (c) { return '<th>' + c[0] + '</th>'; }).join('') + '</tr></thead><tbody>' + body + '</tbody></table>' +
      '<script>window.onload=function(){setTimeout(function(){window.print()},400)}<\/script></body></html>');
    w.document.close();
  }

  async function run(kind) {
    var s = scope(); if (!s.rows.length) { alert('لا توجد منتجات للتصدير'); return; }
    var m = model(s.rows); closeMenu();
    if (kind === 'xlsx') { var ok = false; try { ok = await toXlsx(m, s.label); } catch (e) { console.error(e); } if (!ok) { download(new Blob([toCsv(m)], { type: 'text/csv;charset=utf-8' }), 'products_' + stamp() + '.csv'); alert('تعذّر تحميل مكتبة Excel، فتم التصدير بصيغة CSV بدلاً منها (يفتح في Excel).'); } }
    else if (kind === 'csv') download(new Blob([toCsv(m)], { type: 'text/csv;charset=utf-8' }), 'products_' + stamp() + '.csv');
    else toPdf(m, s.label);
  }
  function closeMenu() { var m = $('itemExportMenu'); if (m) m.style.display = 'none'; }
  function toggleMenu(ev) {
    var m = $('itemExportMenu'); if (!m) return; ev && ev.stopPropagation();
    if (m.style.display === 'block') { m.style.display = 'none'; return; }
    var s = scope(); $('itemExportScope').textContent = 'سيُصدَّر: ' + s.label + ' (' + s.rows.length + ')'; m.style.display = 'block';
  }
  document.addEventListener('click', function (e) { if (!e.target.closest || !e.target.closest('#itemExportWrap')) closeMenu(); });
  window.ItemsExport = { run: run, toggle: toggleMenu, model: model, scope: scope };
  // زر التصدير في شريط التحديد يستخدم نفس المحرّك (Excel)
  window.bulkExportItems = function () { run('xlsx'); };
})();
