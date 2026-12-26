/* v110 — مركز الاستيراد العام: عملاء / موردون / أصناف / أرصدة افتتاحية من أي نظام (Excel أو CSV).
   الخطوات: نوع البيانات ← الملف ← ربط الأعمدة (تلقائي + تعديل + حفظ كقالب) ← قاعدة التكرار ← معاينة ← استيراد. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var META = null, st = null, TPLS = [];
  var ORDER = ['customers', 'suppliers', 'items', 'customer_balances', 'supplier_balances'];
  var ICON = { customers: '👥', suppliers: '🏭', items: '📦', customer_balances: '💰', supplier_balances: '🧾' };
  var HINT = {
    customers: 'الاسم والرقم الضريبي والجوال والعنوان وحد الائتمان',
    suppliers: 'بيانات الموردين وأرصدتهم',
    items: 'الأصناف بأسعارها وكمياتها الافتتاحية وباركودها',
    customer_balances: 'ملف «أرصدة العملاء» يُطابَق على عملاء موجودين بالنظام',
    supplier_balances: 'ملف «أرصدة الموردين» يُطابَق على موردين موجودين بالنظام'
  };

  function css() {
    if ($('icCss')) return;
    var s = document.createElement('style'); s.id = 'icCss';
    s.textContent =
      '.ic-ov{position:fixed;inset:0;background:rgba(15,25,40,.55);z-index:9400;display:flex;align-items:flex-start;justify-content:center;padding:2vh 12px;overflow:auto;direction:rtl}' +
      '.ic-box{background:#f4f6fa;border-radius:16px;width:100%;max-width:1020px;box-shadow:0 24px 60px rgba(0,0,0,.35);overflow:hidden}' +
      '.ic-hd{display:flex;align-items:center;gap:10px;padding:14px 20px;background:#0f2744;color:#fff}.ic-hd h3{margin:0;font-size:16px;flex:1}' +
      '.ic-hd button{background:rgba(255,255,255,.12);color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:9px;padding:6px 12px;font:inherit;cursor:pointer}' +
      '.ic-steps{display:flex;gap:6px;padding:10px 18px 0;flex-wrap:wrap}.ic-st{font-size:12px;padding:4px 12px;border-radius:14px;background:#e5e9f0;color:#64748b;font-weight:700}.ic-st.on{background:#1565c0;color:#fff}.ic-st.done{background:#dcfce7;color:#166534}' +
      '.ic-bd{padding:14px 18px;max-height:72vh;overflow:auto}.ic-sec{background:#fff;border:1px solid #e3e8f0;border-radius:12px;padding:12px 14px;margin-bottom:12px}' +
      '.ic-sec h4{margin:0 0 8px;font-size:14px;color:#0f2744}.ic-note{background:#eef4ff;border-radius:10px;padding:9px 12px;font-size:12.5px;color:#1d4a85;line-height:1.9}' +
      '.ic-ents{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}.ic-ent{background:#fff;border:1.5px solid #d6dde8;border-radius:12px;padding:14px 10px;text-align:center;cursor:pointer;font:inherit}' +
      '.ic-ent:hover{border-color:#1565c0;background:#f0f6ff}.ic-ent.on{border-color:#1565c0;background:#e8f1ff}.ic-ent b{display:block;font-size:15px;margin:4px 0}.ic-ent span{font-size:11.5px;color:#64748b;line-height:1.5;display:block}.ic-ent i{font-size:26px;font-style:normal}' +
      '.ic-tbl{width:100%;border-collapse:collapse;font-size:12.5px}.ic-tbl th{background:#eaf0f8;padding:6px 8px;text-align:right}.ic-tbl td{padding:5px 8px;border-top:1px solid #e5e9f0;vertical-align:middle}' +
      '.ic-tbl select,.ic-in{height:34px;border:1px solid #cbd5e1;border-radius:8px;padding:0 8px;font:inherit;background:#fff;max-width:100%}.ic-tbl select{width:100%}.ic-tbl .smp{color:#64748b;font-size:11.5px;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.ic-req{color:#c62828;font-weight:800}.ic-ok{color:#15803d;font-weight:700}.ic-bad td{background:#fff5f5}' +
      '.ic-badge{display:inline-block;padding:2px 10px;border-radius:12px;font-size:12px;font-weight:800;background:#dcfce7;color:#166534;margin-inline-start:8px}.ic-badge.g{background:#fff7ed;color:#9a3412}.ic-badge.b{background:#e0ecff;color:#1d4a85}' +
      '.ic-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:8px;margin-bottom:12px}.ic-card{background:#fff;border:1px solid #e3e8f0;border-radius:12px;padding:10px;text-align:center}' +
      '.ic-card b{display:block;font-size:22px;color:#0f2744}.ic-card span{font-size:12px;color:#64748b}.ic-card.g b{color:#15803d}.ic-card.o b{color:#b45309}.ic-card.r b{color:#b91c1c}' +
      '.ic-opt{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px 18px}.ic-opt label{display:block;font-size:12.5px;color:#334155;margin-bottom:3px;font-weight:700}.ic-opt .ic-in{width:100%;box-sizing:border-box}' +
      '.ic-chk{display:flex;gap:14px;flex-wrap:wrap}.ic-chk label{font-weight:600;display:flex;gap:5px;align-items:center}' +
      '.ic-keep{background:#ecfdf3}.ic-drop{background:#fff7ed;color:#7c4a03}.ic-ft{display:flex;gap:8px;padding:12px 18px;background:#fff;border-top:1px solid #e3e8f0;align-items:center}' +
      '.ic-msg{flex:1;font-weight:700;font-size:13px}.ic-msg.err{color:#b3261e}.ic-msg.ok{color:#15803d}' +
      '.ic-btn{height:38px;border:0;border-radius:9px;padding:0 18px;font:inherit;font-weight:800;cursor:pointer;background:#1565c0;color:#fff}.ic-btn.sec{background:#e5e9f0;color:#334155}.ic-btn:disabled{opacity:.5;cursor:not-allowed}' +
      '.ic-det{margin-top:6px}.ic-det summary{cursor:pointer;font-weight:700;color:#1d4a85;font-size:13px}.ic-sc{max-height:260px;overflow:auto;margin-top:6px}';
    document.head.appendChild(s);
  }

  /* ---------- قراءة الملف ---------- */
  function parseCSV(text) {
    text = String(text || '').replace(/^\ufeff/, '');
    var first = text.split(/\r?\n/, 1)[0] || '', delim = (first.split(';').length > first.split(',').length) ? ';' : (first.split('\t').length > first.split(',').length ? '\t' : ',');
    var rows = [], row = [], cell = '', q = false, i = 0, c;
    while (i < text.length) {
      c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === delim) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = []; }
      else cell += c;
      i++;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  function toObjects(matrix) {
    if (!matrix.length) return { headers: [], rows: [] };
    var seen = {}, heads = matrix[0].map(function (h, k) {
      h = String(h == null ? '' : h).trim() || ('عمود ' + (k + 1));
      if (seen[h]) { seen[h]++; h = h + ' (' + seen[h] + ')'; } else seen[h] = 1; return h;
    });
    var rows = matrix.slice(1).map(function (r) { var o = {}; heads.forEach(function (h, k) { o[h] = r[k] == null ? '' : String(r[k]); }); return o; })
      .filter(function (o) { return heads.some(function (h) { return String(o[h]).trim() !== ''; }); });
    return { headers: heads, rows: rows };
  }
  function readFile(file, sheetName) {
    return new Promise(function (res, rej) {
      var isCsv = /\.(csv|txt|tsv)$/i.test(file.name || ''), fr = new FileReader();
      fr.onerror = function () { rej(new Error('تعذّرت قراءة الملف')); };
      if (isCsv) { fr.onload = function () { try { res({ data: toObjects(parseCSV(fr.result)), sheets: [] }); } catch (e) { rej(e); } }; fr.readAsText(file, 'utf-8'); return; }
      if (typeof XLSX === 'undefined') { rej(new Error('مكتبة Excel لم تُحمَّل (تحتاج اتصالاً بالإنترنت) — احفظ الملف بصيغة CSV وأعد المحاولة')); return; }
      fr.onload = function () {
        try {
          var wb = XLSX.read(fr.result, { type: 'array', cellText: true, cellDates: false, raw: true });
          var nm = sheetName && wb.SheetNames.indexOf(sheetName) >= 0 ? sheetName : wb.SheetNames[0];
          var m = XLSX.utils.sheet_to_json(wb.Sheets[nm], { header: 1, defval: '', raw: false, blankrows: false });
          res({ data: toObjects(m), sheets: wb.SheetNames, sheet: nm });
        } catch (e) { rej(e); }
      };
      fr.readAsArrayBuffer(file);
    });
  }

  /* ---------- الحالة والواجهة ---------- */
  function fresh(entity) {
    return { step: entity ? 2 : 1, entity: entity || null, file: null, fname: '', headers: [], rows: [], sheets: [], sheet: null, mapping: {}, preset: null, template: null, conf: {},
      opt: { match_fields: null, within_file: 'most_data', existing: 'skip', code_mode: 'auto', flip_sign: false, opening_date: '', source_label: '', drop_shared_phones: true },
      inc: {}, prev: null, busy: false, done: null };
  }
  function close() { var o = $('icOv'); if (o) o.remove(); }
  function msg(t, k) { var m = $('icMsg'); if (m) { m.textContent = t || ''; m.className = 'ic-msg' + (k ? ' ' + k : ''); } }
  function E() { return META.entities[st.entity]; }

  async function open(entity) {
    css(); close();
    try { if (!META) META = await api('GET', '/api/import-center/meta'); } catch (e) { alert(e.message || 'تعذّر فتح مركز الاستيراد'); return; }
    st = fresh(entity && META.entities[entity] ? entity : null);
    if (st.entity) setDefaults();
    var ov = document.createElement('div'); ov.className = 'ic-ov'; ov.id = 'icOv';
    ov.innerHTML = '<div class="ic-box"><div class="ic-hd"><h3>⭱ مركز الاستيراد — انقل بياناتك من أي نظام</h3><button type="button" id="icX">إغلاق ✕</button></div><div class="ic-steps" id="icSteps"></div><div class="ic-bd" id="icBd"></div>' +
      '<div class="ic-ft"><span id="icMsg" class="ic-msg"></span><button type="button" class="ic-btn sec" id="icBack">رجوع</button><button type="button" class="ic-btn" id="icNext">التالي</button></div></div>';
    document.body.appendChild(ov);
    $('icX').onclick = close; $('icBack').onclick = back; $('icNext').onclick = next;
    render();
  }

  function setDefaults() {
    var e = E(), d = { customers: ['vat', 'name'], suppliers: ['vat', 'name'], items: ['code', 'name'], customer_balances: ['code', 'vat', 'name'], supplier_balances: ['code', 'vat', 'name'] };
    st.opt.match_fields = (d[st.entity] || []).filter(function (k) { return e.match.some(function (m) { return m.key === k; }); });
  }

  function steps() {
    var names = ['نوع البيانات', 'الملف', 'ربط الأعمدة', 'قواعد التكرار', 'المعاينة والحفظ'];
    $('icSteps').innerHTML = names.map(function (n, i) { return '<span class="ic-st ' + (st.step === i + 1 ? 'on' : (st.step > i + 1 ? 'done' : '')) + '">' + (i + 1) + ') ' + n + '</span>'; }).join('');
  }

  function render() {
    steps();
    var bd = $('icBd'), nx = $('icNext'), bk = $('icBack');
    bk.style.display = (st.step > 1 && !st.done) ? '' : 'none'; nx.style.display = st.done ? 'none' : '';
    nx.textContent = st.step === 5 ? ('استيراد' + (st.prev && st.prev.kind === 'entity' ? ' ' + (st.prev.summary.to_import + st.prev.summary.to_update) + ' سجل' : (st.prev ? ' ' + st.prev.summary.matched + ' رصيد' : ''))) : (st.step === 4 ? 'معاينة ←' : 'التالي');
    nx.disabled = st.busy || (st.step === 5 && !(st.prev && (st.prev.kind === 'entity' ? (st.prev.summary.to_import + st.prev.summary.to_update) > 0 : st.prev.summary.matched > 0)));
    if (st.done) { bd.innerHTML = doneHtml(); return; }
    if (st.step === 1) bd.innerHTML = step1();
    else if (st.step === 2) bd.innerHTML = step2();
    else if (st.step === 3) bd.innerHTML = step3();
    else if (st.step === 4) bd.innerHTML = step4();
    else bd.innerHTML = step5();
    wire();
  }

  function step1() {
    return '<div class="ic-note" style="margin-bottom:10px">اختر نوع البيانات التي تريد نقلها. يعمل المعالج مع ملفات Excel/CSV من <b>أي نظام</b> (دفترة، قيود، فودكس، أو غيرها): يتعرّف على الأعمدة تلقائياً، وتصحّح أنت أي عمود، ثم تحفظ الربط كقالب لتستخدمه لاحقاً.</div><div class="ic-ents">' +
      ORDER.map(function (k) { return '<button type="button" class="ic-ent ' + (st.entity === k ? 'on' : '') + '" data-e="' + k + '"><i>' + ICON[k] + '</i><b>' + esc(META.entities[k].label) + '</b><span>' + esc(HINT[k]) + '</span></button>'; }).join('') + '</div>' +
      '<div class="ic-note" style="margin-top:12px">ترتيب مقترح للنقل الكامل: <b>الأصناف ← العملاء ← الموردون ← أرصدة العملاء ← أرصدة الموردين</b>. يُنصح بنسخة احتياطية من قاعدة البيانات قبل أي استيراد كبير.</div>';
  }

  function step2() {
    var h = '<div class="ic-sec"><h4>ملف «' + esc(E().label) + '»</h4><div class="ic-note">صدّر القائمة من نظامك القديم بصيغة Excel أو CSV، وتأكد أن الصف الأول يحوي أسماء الأعمدة. الحد الأقصى 5000 صف للملف الواحد.</div>' +
      '<div style="margin-top:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><input type="file" id="icFile" accept=".csv,.txt,.tsv,.xlsx,.xls"><span style="font-size:12.5px;color:#475569">' + esc(st.fname) + '</span>';
    if (st.sheets.length > 1) h += '<label style="font-size:12.5px">الورقة: <select id="icSheet" class="ic-in">' + st.sheets.map(function (s) { return '<option ' + (s === st.sheet ? 'selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></label>';
    h += '</div>';
    if (st.rows.length) h += '<div class="ic-note" style="margin-top:10px">قُرئ <b>' + st.rows.length + '</b> صف و<b>' + st.headers.length + '</b> عمود. اضغط «التالي» لربط الأعمدة.</div>';
    return h + '</div>';
  }

  function sample(col) {
    var out = [];
    for (var i = 0; i < st.rows.length && out.length < 3; i++) { var v = String(st.rows[i][col] || '').trim(); if (v) out.push(v); }
    return out.join(' | ');
  }

  function step3() {
    var e = E(), h = '<div class="ic-sec"><h4>ربط أعمدة الملف بحقول النظام' +
      (st.preset ? '<span class="ic-badge">تعرّفت على: ' + esc(st.preset.label) + '</span>' : (st.template ? '<span class="ic-badge b">قالب محفوظ: ' + esc(st.template) + '</span>' : '<span class="ic-badge g">ربط تلقائي بالتخمين — راجعه</span>')) + '</h4>';
    var mine = TPLS.filter(function (t) { return t.entity === st.entity; });
    if (mine.length) h += '<div style="margin-bottom:8px;font-size:12.5px">قالب محفوظ: <select id="icTplSel" class="ic-in"><option value="">— اختر —</option>' + mine.map(function (t) { return '<option>' + esc(t.name) + '</option>'; }).join('') + '</select></div>';
    h += '<div class="ic-scroll" style="overflow:auto"><table class="ic-tbl"><thead><tr><th style="width:26%">حقل النظام</th><th style="width:30%">عمود الملف</th><th>أمثلة من الملف</th></tr></thead><tbody>';
    e.fields.forEach(function (f) {
      var cur = st.mapping[f.key] || '';
      h += '<tr class="' + (f.required && !cur ? 'ic-bad' : '') + '"><td>' + esc(f.label) + (f.required ? ' <span class="ic-req">*</span>' : '') + '</td><td><select data-f="' + f.key + '"><option value="">— لا شيء —</option>' +
        st.headers.map(function (c) { return '<option value="' + esc(c) + '"' + (c === cur ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></td><td class="smp">' + esc(cur ? sample(cur) : '') + '</td></tr>';
    });
    h += '</tbody></table></div><div style="margin-top:10px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><input id="icTplName" class="ic-in" placeholder="اسم القالب (مثلاً: نظامي القديم)" style="width:220px"><button type="button" class="ic-btn sec" id="icTplSave">💾 احفظ هذا الربط كقالب</button></div></div>';
    var used = {}; Object.keys(st.mapping).forEach(function (k) { if (st.mapping[k]) used[st.mapping[k]] = 1; });
    var unused = st.headers.filter(function (c) { return !used[c]; });
    if (unused.length) h += '<div class="ic-note">أعمدة غير مربوطة (لن تُستورد): ' + unused.map(esc).join('، ') + '</div>';
    return h;
  }

  function step4() {
    var e = E(), o = st.opt, bal = e.balance, party = st.entity === 'customers' || st.entity === 'suppliers';
    var h = '<div class="ic-sec"><h4>' + (bal ? 'كيف نعرف العميل/المورد المقصود في كل سطر؟' : 'قاعدة منع التكرار') + '</h4><div class="ic-note" style="margin-bottom:10px">' +
      (bal ? 'تُطابَق الأسطر مع الموجود بالنظام بأي من الحقول المحددة (يُجرَّب بالترتيب). الأسطر غير المطابقة تُعرض ولا تُحفظ.' : 'السجلات التي تتطابق في <b>أي</b> من الحقول المحددة تُعتبر مكرّرة، سواء داخل الملف أو مع الموجود بالنظام.') + '</div>' +
      '<div class="ic-chk">' + e.match.map(function (m) { return '<label><input type="checkbox" class="icMf" value="' + m.key + '"' + ((o.match_fields || []).indexOf(m.key) >= 0 ? ' checked' : '') + '> ' + esc(m.label) + '</label>'; }).join('') + '</div>';
    if (!bal) {
      h += '<div class="ic-opt" style="margin-top:12px"><div><label>تكرار داخل الملف</label><select id="icWithin" class="ic-in"><option value="most_data"' + (o.within_file === 'most_data' ? ' selected' : '') + '>أنقل السجل الأكثر بياناً (ثم الأحدث)</option><option value="first"' + (o.within_file === 'first' ? ' selected' : '') + '>أنقل أول سجل</option><option value="last"' + (o.within_file === 'last' ? ' selected' : '') + '>أنقل آخر سجل</option><option value="keep_all"' + (o.within_file === 'keep_all' ? ' selected' : '') + '>لا تدمج — استورد الكل</option></select></div>';
      h += '<div><label>إذا وُجد السجل في النظام مسبقاً</label><select id="icExisting" class="ic-in"><option value="skip"' + (o.existing === 'skip' ? ' selected' : '') + '>تخطَّ (لا تغيّر الموجود)</option>' +
        (e.update ? '<option value="fill_empty"' + (o.existing === 'fill_empty' ? ' selected' : '') + '>املأ الحقول الفارغة فقط</option><option value="update"' + (o.existing === 'update' ? ' selected' : '') + '>حدّث بيانات الموجود من الملف</option>' : '') + '</select></div></div>';
    }
    h += '</div><div class="ic-sec"><h4>خيارات أخرى</h4><div class="ic-opt">';
    h += '<div><label>اسم المصدر (يُكتب في الملاحظات وسجل النشاط)</label><input id="icLabel" class="ic-in" placeholder="مثلاً: دفترة" value="' + esc(o.source_label) + '"></div>';
    if (party) h += '<div><label>كود السجل الجديد</label><select id="icCode" class="ic-in"><option value="auto"' + (o.code_mode === 'auto' ? ' selected' : '') + '>تلقائي من النظام (موصى به)</option><option value="source"' + (o.code_mode === 'source' ? ' selected' : '') + '>استخدم كود النظام القديم إن وُجد</option></select></div>';
    if (bal || (party && st.mapping.opening_balance)) h += '<div><label>تاريخ الرصيد الافتتاحي</label><input id="icOpDate" type="date" class="ic-in" value="' + esc(o.opening_date) + '"><small style="color:#64748b">فارغ = اليوم</small></div>' +
      '<div><label>&nbsp;</label><label style="font-weight:600"><input type="checkbox" id="icFlip"' + (o.flip_sign ? ' checked' : '') + '> اعكس إشارة الأرصدة (إذا كان نظامك القديم يرمز للمدين بالسالب)</label></div>';
    if (party) h += '<div><label>&nbsp;</label><label style="font-weight:600"><input type="checkbox" id="icShared"' + (o.drop_shared_phones ? ' checked' : '') + '> تجاهل رقم هاتف يتكرر عند 4 عملاء فأكثر (غالباً رقم افتراضي)</label></div>';
    if (st.entity === 'items') {
      var ck = function (id, key, txt) { return '<div><label>&nbsp;</label><label style="font-weight:600"><input type="checkbox" id="' + id + '"' + (o[key] ? ' checked' : '') + '> ' + txt + '</label></div>'; };
      h += ck('icDetect', 'detect_units', 'اكتشاف قوالب الوحدات (حبة ← كرتون) ودمج نسخ «كرتون» في الصنف الأساسي') +
        ck('icAi', 'use_ai', 'استعن بالذكاء الصناعي للأصناف التي لم تتضح من الاسم (إن كان مفعّلاً على الخادم)') +
        ck('icCats', 'create_categories', 'أنشئ التصنيفات غير الموجودة بالنظام بنفس أسمائها') +
        ck('icBrands', 'create_brands', 'أنشئ الماركات غير الموجودة بالنظام (الماركة اختيارية)') +
        ck('icInactive', 'include_inactive', 'استورد أيضاً الأصناف غير النشطة (الافتراضي: النشطة فقط)');
    }
    return h + '</div></div>';
  }

  function step5() {
    if (!st.prev) return '<div class="ic-note">جاري التحليل…</div>';
    var p = st.prev, s = p.summary, h = '';
    if (p.kind === 'balance') {
      h += '<div class="ic-cards">' + card('أرصدة ستُحفظ', s.matched, 'g') + card('إجمالي الأرصدة', fmtN(s.total)) + card('غير مطابقة', s.unmatched, 'o') + card('أسطر غير صالحة', s.invalid, 'r') + card('أسطر مكررة لنفس الجهة', s.dup_rows) + '</div>';
      if (p.sample.length) h += det('عيّنة مما سيُحدَّث', true, '<table class="ic-tbl"><thead><tr><th>الصف</th><th>الجهة بالنظام</th><th>الكود</th><th>الرصيد الحالي</th><th>الجديد</th></tr></thead><tbody>' +
        p.sample.map(function (w) { return '<tr><td>' + w.row + '</td><td>' + esc(w.name) + '</td><td>' + esc(w.code) + '</td><td>' + fmtN(w.current) + '</td><td>' + fmtN(w.balance) + '</td></tr>'; }).join('') + '</tbody></table>');
      if (p.unmatched.length) h += det('لم أجد لها جهة في النظام (' + s.unmatched + ') — أنشئ الجهة أولاً أو غيّر حقول المطابقة', false, '<table class="ic-tbl"><tbody>' + p.unmatched.map(function (w) { return '<tr><td>' + w.row + '</td><td>' + esc(w.name) + '</td><td>' + fmtN(w.balance) + '</td></tr>'; }).join('') + '</tbody></table>');
      if (p.invalid.length) h += det('أسطر غير صالحة (' + s.invalid + ')', false, invTbl(p.invalid));
      return h;
    }
    h += '<div class="ic-cards">' + card('سيُضاف', s.to_import, 'g') + (s.to_update ? card('سيُحدَّث', s.to_update, 'g') : '') + (s.commercial != null ? card('برقم ضريبي', s.commercial) : '') +
      card('مكرر داخل الملف', s.dropped_dups, 'o') + card('موجود بالنظام', s.already_exists, 'o') + card('أسطر غير صالحة', s.invalid, 'r') + '</div>';
    if (p.changes && p.changes.length) {
      h += det('التغييرات على الأصناف الموجودة (' + p.summary.to_update + ') — القديم ← الجديد', true, '<div style="max-height:260px;overflow:auto"><table class="ic-tbl"><tbody>' +
        p.changes.map(function (c) { return '<tr><td><b>' + esc(c.code) + '</b> ' + esc(c.name) + '</td><td>' + c.ch.map(function (x) { return esc(x.f) + ': <span style="color:#b91c1c">' + esc(x.old == null ? '—' : x.old) + '</span> ← <span style="color:#15803d">' + esc(x.new) + '</span>'; }).join('<br>') + '</td></tr>'; }).join('') + '</tbody></table></div>');
    }
    var ii = p.items_info;
    if (ii) {
      h += '<div class="ic-cards">' + card('بقالب وحدات', ii.with_pack || 0, 'g') + card('قوالب كرتون مختلفة', (ii.templates || []).length) + card('تصنيفات ستُنشأ', (ii.new_categories || []).length, 'g') + card('ماركات ستُنشأ', (ii.new_brands || []).length, 'g') +
        card('نسخ كرتون دُمجت', ii.merged || 0, 'o') + card('غير نشط (تُرك)', ii.inactive || 0, 'o') + card('محذوف في المصدر', ii.deleted || 0, 'o') + card('خدمات (تُركت)', ii.services || 0, 'o') + '</div>';
      var notes = [];
      if (ii.src) notes.push('مصدر عدد الحبات في الكرتون: الاسم ' + (ii.src['الاسم'] || 0) + '، الوصف ' + (ii.src['الوصف'] || 0) + '، نسخة كرتون ' + (ii.src['نسخة كرتون'] || 0) + '، الذكاء الصناعي ' + (ii.src['ذكاء'] || 0));
      if (ii.converted) notes.push(ii.converted + ' صنفاً كان مسجلاً بالكرتون فحُوّل إلى حبة (الكمية والتكلفة والسعر بالحبة، وسعر الكرتون محفوظ)');
      if (ii.dup_codes) notes.push(ii.dup_codes + ' كوداً مكرراً لأصناف مختلفة — يحتفظ الأول بكوده ويُولَّد كود للباقي');
      if (ii.ai === 'no_key') notes.push('الذكاء الصناعي غير مفعّل على الخادم (لا ANTHROPIC_API_KEY) — ' + (ii.ai_asked || 0) + ' صنفاً لم يُحدَّد لها كرتون وستُستورد بوحدتها كما هي');
      else if (ii.ai === 'error') notes.push('تعذّر الاتصال بالذكاء الصناعي الآن — أعد المعاينة لاحقاً');
      else if (ii.ai === 'partial') notes.push('الذكاء الصناعي فحص دفعة أولى؛ اضغط «رجوع» ثم «معاينة» مرة أخرى لإكمال الباقي');
      h += '<div class="ic-note" style="margin-bottom:10px">' + notes.map(esc).join('<br>') + '</div>';
      if ((ii.templates || []).length) h += det('قوالب الوحدات المكتشفة', false, '<table class="ic-tbl"><tbody>' + ii.templates.map(function (t) { return '<tr><td>' + esc(t.name) + '</td><td>' + t.count + ' صنف</td></tr>'; }).join('') + '</tbody></table>');
      if ((ii.new_categories || []).length) h += det('تصنيفات ستُنشأ (' + ii.new_categories.length + ')', false, '<div>' + ii.new_categories.map(esc).join('، ') + '</div>');
      if ((ii.missing_categories || []).length) h += '<div class="ic-note" style="margin-bottom:10px">تصنيفات غير موجودة بالنظام وغير مفعّل إنشاؤها (' + ii.missing_categories.length + ') — ستُترك الأصناف بلا تصنيف</div>';
    }
    h += '<div class="ic-note" style="margin-bottom:10px">إجمالي صفوف الملف: ' + p.total_rows + '</div>';
    if (p.groups.length) {
      h += det('السجلات المكررة داخل الملف (' + p.groups.length + ' مجموعة) — فعّل «أدرجه أيضاً» لإدراج سجل مستبعد (مثلاً فرع مستقل)', true, '<table class="ic-tbl"><thead><tr><th>الصف</th><th>الاسم</th><th>الرقم الضريبي / الكود</th><th>الجوال</th><th>البيانات</th><th>القرار</th></tr></thead><tbody>' +
        p.groups.map(function (g) {
          var r = '<tr class="ic-keep"><td>' + g.keep.row + '</td><td>' + esc(g.keep.name) + '</td><td>' + esc(g.keep.vat || g.keep.code || g.keep.barcode || '') + '</td><td>' + esc(g.keep.mobile || '') + '</td><td>' + g.keep.score + '</td><td>✔ يُنقل</td></tr>';
          g.dropped.forEach(function (d) { r += '<tr class="ic-drop"><td>' + d.row + '</td><td>' + esc(d.name) + '</td><td>' + esc(d.vat || d.code || d.barcode || '') + '</td><td>' + esc(d.mobile || '') + '</td><td>' + d.score + '</td><td><label><input type="checkbox" class="icInc" value="' + d.row + '"' + (st.inc[d.row] ? ' checked' : '') + '> أدرجه أيضاً</label></td></tr>'; });
          return r;
        }).join('') + '</tbody></table>');
    }
    if (p.exists.length) h += det('موجودون بالنظام مسبقاً (' + s.already_exists + ') — تُركوا كما هم', false, '<table class="ic-tbl"><tbody>' + p.exists.map(function (w) { return '<tr><td>' + w.row + '</td><td>' + esc(w.name) + '</td><td>' + esc(w.match || '') + '</td></tr>'; }).join('') + '</tbody></table>');
    if (p.warnings.length) h += det('تنبيهات على بيانات بعض السجلات (' + s.with_warnings + ') — تُستورد دون الحقل المشكوك فيه', false, '<table class="ic-tbl"><tbody>' + p.warnings.map(function (w) { return '<tr><td>' + w.row + '</td><td>' + esc(w.name) + '</td><td>' + esc(w.warnings.join(' • ')) + '</td></tr>'; }).join('') + '</tbody></table>');
    if (p.invalid.length) h += det('أسطر لم تُستورد (' + s.invalid + ')', false, invTbl(p.invalid));
    if (p.sample.length) h += det('عيّنة مما سيُضاف', false, '<table class="ic-tbl"><thead><tr><th>الصف</th><th>الاسم</th><th>الكود</th><th>' + (st.entity === 'items' ? 'الوحدة / القالب' : 'الرقم الضريبي') + '</th><th>' + (st.entity === 'items' ? 'سعر الكرتون' : 'الجوال') + '</th><th>السعر</th><th>الكمية</th></tr></thead><tbody>' +
      p.sample.map(function (w) { return '<tr><td>' + w.row + '</td><td>' + esc(w.name) + '</td><td>' + esc(w.code || '') + '</td><td>' + (st.entity === 'items' ? esc((w.unit || '') + (w.pack ? ' / كرتون ' + w.pack : '')) : esc(w.vat || '')) + '</td><td>' + (st.entity === 'items' ? (w.carton_price || '') : esc(w.mobile || '')) + '</td><td>' + (w.price == null ? '' : w.price) + '</td><td>' + (w.qty == null ? '' : w.qty) + '</td></tr>'; }).join('') + '</tbody></table>');
    return h;
  }
  function invTbl(a) { return '<table class="ic-tbl"><tbody>' + a.map(function (w) { return '<tr><td>' + w.row + '</td><td>' + esc(w.name) + '</td><td>' + esc(w.reason) + '</td></tr>'; }).join('') + '</tbody></table>'; }
  function det(t, open, body) { return '<details class="ic-det ic-sec"' + (open ? ' open' : '') + '><summary>' + t + '</summary><div class="ic-sc">' + body + '</div></details>'; }
  function card(l, v, c) { return '<div class="ic-card ' + (c || '') + '"><b>' + v + '</b><span>' + l + '</span></div>'; }
  function fmtN(v) { try { return Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }); } catch (e) { return v; } }

  function doneHtml() {
    var r = st.done, h = '<div class="ic-sec"><h4>اكتمل الاستيراد ✔</h4><div class="ic-note">' +
      (r.created ? 'أُضيف <b>' + r.created + '</b> سجل' + (r.first_code ? ' (' + esc(r.first_code) + ' … ' + esc(r.last_code) + ')' : '') + '. ' : '') +
      (r.updated ? (st.entity.indexOf('balances') > 0 ? 'حُفظ رصيد <b>' + r.updated + '</b> جهة. ' : 'حُدّث <b>' + r.updated + '</b> سجل. ') : '') +
      (r.brands_created ? 'أُنشئت ' + r.brands_created + ' ماركة. ' : '') + (r.categories_created ? 'أُنشئ ' + r.categories_created + ' تصنيف. ' : '') + (r.templates_created ? 'أُنشئ ' + r.templates_created + ' قالب وحدات. ' : '') + (r.skipped_dups ? 'دُمج ' + r.skipped_dups + ' مكرر. ' : '') + (r.already_exists ? 'تُرك ' + r.already_exists + ' موجود. ' : '') + (r.unmatched ? r.unmatched + ' سطراً لم يُطابَق. ' : '') + '</div>';
    if (r.failed && r.failed.length) h += det('تعذّر ' + r.failed.length + ' سجل', true, invTbl(r.failed.map(function (f) { return { row: f.row, name: f.name, reason: f.reason }; })));
    h += '<div style="margin-top:12px;display:flex;gap:8px"><button class="ic-btn" id="icMore">استيراد نوع آخر</button><button class="ic-btn sec" id="icEnd">إغلاق</button></div></div>';
    return h;
  }

  /* ---------- ربط الأحداث ---------- */
  function wire() {
    var bd = $('icBd');
    bd.querySelectorAll('.ic-ent').forEach(function (b) { b.onclick = function () { st.entity = b.getAttribute('data-e'); st.file = null; st.rows = []; st.headers = []; st.mapping = {}; setDefaults(); st.step = 2; render(); }; });
    var f = $('icFile'); if (f) f.onchange = function () { pick(f.files && f.files[0]); };
    var sh = $('icSheet'); if (sh) sh.onchange = function () { pick(st.file, sh.value); };
    bd.querySelectorAll('select[data-f]').forEach(function (s) { s.onchange = function () { st.mapping[s.getAttribute('data-f')] = s.value; st.preset = null; st.template = null; render(); }; });
    var ts = $('icTplSel'); if (ts) ts.onchange = function () { var t = TPLS.filter(function (x) { return x.name === ts.value && x.entity === st.entity; })[0]; if (t) { applyMapping(t.mapping); if (t.options) Object.keys(t.options).forEach(function (k) { st.opt[k] = t.options[k]; }); st.template = t.name; render(); } };
    var sv = $('icTplSave'); if (sv) sv.onclick = saveTpl;
    bd.querySelectorAll('.icMf').forEach(function (c) { c.onchange = function () { st.opt.match_fields = Array.prototype.map.call(bd.querySelectorAll('.icMf:checked'), function (x) { return x.value; }); }; });
    bd.querySelectorAll('.icInc').forEach(function (c) { c.onchange = function () { st.inc[c.value] = c.checked; reprev(); }; });
    var map = { icWithin: 'within_file', icExisting: 'existing', icCode: 'code_mode' };
    Object.keys(map).forEach(function (id) { var el = $(id); if (el) el.onchange = function () { st.opt[map[id]] = el.value; }; });
    var lb = $('icLabel'); if (lb) lb.oninput = function () { st.opt.source_label = lb.value; };
    var od = $('icOpDate'); if (od) od.onchange = function () { st.opt.opening_date = od.value; };
    var fl = $('icFlip'); if (fl) fl.onchange = function () { st.opt.flip_sign = fl.checked; };
    [['icDetect', 'detect_units'], ['icAi', 'use_ai'], ['icCats', 'create_categories'], ['icBrands', 'create_brands'], ['icInactive', 'include_inactive']].forEach(function (a) { var el = $(a[0]); if (el) el.onchange = function () { st.opt[a[1]] = el.checked; }; });
    var shd = $('icShared'); if (shd) shd.onchange = function () { st.opt.drop_shared_phones = shd.checked; };
    var more = $('icMore'); if (more) more.onclick = function () { st = fresh(null); render(); };
    var en = $('icEnd'); if (en) en.onclick = close;
  }

  function applyMapping(m) { var heads = {}; st.headers.forEach(function (h) { heads[h] = 1; }); st.mapping = {}; Object.keys(m || {}).forEach(function (k) { if (heads[m[k]]) st.mapping[k] = m[k]; }); }

  async function pick(file, sheet) {
    if (!file) return;
    msg('جاري قراءة الملف…'); st.file = file; st.fname = file.name;
    try {
      var r = await readFile(file, sheet);
      if (!r.data.rows.length) throw new Error('الملف فارغ أو الصف الأول لا يحوي أسماء أعمدة');
      st.rows = r.data.rows; st.headers = r.data.headers; st.sheets = r.sheets || []; st.sheet = r.sheet || null;
      var d = await api('POST', '/api/import-center/detect', { entity: st.entity, headers: st.headers });
      st.mapping = d.mapping || {}; st.conf = d.confidence || {}; st.preset = d.preset; st.template = d.template;
      if (d.options) Object.keys(d.options).forEach(function (k) { st.opt[k] = d.options[k]; });
      if (d.preset && !st.opt.source_label) st.opt.source_label = d.preset.label.split(' — ')[0];
      msg(''); render();
    } catch (e) { st.rows = []; render(); msg(e.message || 'تعذّر قراءة الملف', 'err'); }
  }

  async function saveTpl() {
    var n = ($('icTplName').value || '').trim(); if (!n) { msg('اكتب اسماً للقالب', 'err'); return; }
    try { TPLS = await api('PUT', '/api/import-center/templates', { name: n, entity: st.entity, mapping: st.mapping, options: { match_fields: st.opt.match_fields, within_file: st.opt.within_file, existing: st.opt.existing, source_label: st.opt.source_label } }); st.template = n; msg('حُفظ القالب «' + n + '» — سيُستخدم تلقائياً مع ملفات بنفس الأعمدة', 'ok'); render(); }
    catch (e) { msg(e.message || 'تعذّر حفظ القالب', 'err'); }
  }

  function payload() {
    var o = Object.assign({}, st.opt);
    if (st.preset) o.preset = st.preset.id;
    o.include_dups = Object.keys(st.inc).filter(function (k) { return st.inc[k]; });
    return { entity: st.entity, rows: st.rows, mapping: st.mapping, options: o };
  }

  async function reprev() { st.busy = true; try { st.prev = await api('POST', '/api/import-center/preview', payload()); msg(''); } catch (e) { msg(e.message, 'err'); } st.busy = false; render(); }

  async function back() { if (st.step > 1) { st.step--; st.prev = null; render(); } }
  async function next() {
    msg('');
    if (st.step === 1) { if (!st.entity) { msg('اختر نوع البيانات', 'err'); return; } st.step = 2; render(); return; }
    if (st.step === 2) {
      if (!st.rows.length) { msg('اختر ملفاً أولاً', 'err'); return; }
      try { TPLS = await api('GET', '/api/import-center/templates'); } catch (e) { TPLS = []; }
      st.step = 3; render(); return;
    }
    if (st.step === 3) {
      var miss = E().fields.filter(function (f) { return f.required && !st.mapping[f.key]; });
      if (miss.length) { msg('اربط الحقل الإلزامي: ' + miss.map(function (f) { return f.label; }).join('، '), 'err'); return; }
      if (st.entity.indexOf('balances') > 0 && !['code', 'name', 'vat', 'mobile'].some(function (k) { return st.mapping[k]; })) { msg('اربط عموداً واحداً على الأقل يحدد الجهة (الكود/الاسم/الرقم الضريبي/الجوال)', 'err'); return; }
      st.step = 4; render(); return;
    }
    if (st.step === 4) {
      if (!(st.opt.match_fields || []).length && !confirm('لم تحدد أي حقل لمنع التكرار — قد يُنشأ سجلات مكررة عند إعادة الاستيراد. متابعة؟')) return;
      st.step = 5; st.prev = null; st.inc = {}; render(); await reprev(); return;
    }
    if (st.step === 5) await commit();
  }

  async function commit() {
    if (st.busy || !st.prev) return;
    if (!confirm('سيتم الحفظ في النظام. يُنصح بنسخة احتياطية قبل الاستيراد. متابعة؟')) return;
    st.busy = true; render(); msg('جاري الحفظ…');
    try {
      var r = await api('POST', '/api/import-center/commit', payload());
      st.done = r; st.busy = false; msg('');
      try { if (typeof loadAll === 'function') await loadAll(); ['renderCustomers', 'renderSuppliers', 'renderItems'].forEach(function (fn) { if (typeof window[fn] === 'function') try { window[fn](); } catch (e) { /* ignore */ } }); } catch (e) { /* ignore */ }
      render();
    } catch (e) { st.busy = false; render(); msg(e.message || 'فشل الاستيراد', 'err'); }
  }

  window.ImportCenter = { open: open, parseCSV: parseCSV };
})();
