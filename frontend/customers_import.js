/* v109 — استيراد العملاء من نظام آخر (دفترة الآن؛ قيود وفودكس لاحقاً بنفس الإطار).
   يقرأ ملف CSV/Excel في المتصفح، يعرض معاينة (مكرر/موجود/تحذيرات) ثم يحفظ بعد التأكيد. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var st = { rows: null, fname: '', prev: null, inc: {}, exc: {}, busy: false, source: 'daftra' };
  var SRC = { daftra: 'دفترة', qoyod: 'قيود', foodics: 'فودكس' };

  function css() {
    if ($('ciCss')) return;
    var s = document.createElement('style'); s.id = 'ciCss';
    s.textContent =
      '.ci-ov{position:fixed;inset:0;background:rgba(15,25,40,.55);z-index:9400;display:flex;align-items:flex-start;justify-content:center;padding:3vh 12px;overflow:auto;direction:rtl}' +
      '.ci-box{background:#f4f6fa;border-radius:16px;width:100%;max-width:960px;box-shadow:0 24px 60px rgba(0,0,0,.35);overflow:hidden}' +
      '.ci-hd{display:flex;align-items:center;gap:10px;padding:14px 20px;background:#0f2744;color:#fff}.ci-hd h3{margin:0;font-size:16px;flex:1}' +
      '.ci-hd button{background:rgba(255,255,255,.12);color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:9px;padding:6px 12px;font:inherit;cursor:pointer}' +
      '.ci-bd{padding:14px 18px;max-height:76vh;overflow:auto}.ci-sec{background:#fff;border:1px solid #e3e8f0;border-radius:12px;padding:12px 14px;margin-bottom:12px}' +
      '.ci-sec h4{margin:0 0 8px;font-size:14px;color:#0f2744}.ci-note{background:#eef4ff;border-radius:10px;padding:9px 12px;font-size:12.5px;color:#1d4a85;line-height:1.9}' +
      '.ci-src{display:flex;gap:8px;flex-wrap:wrap}.ci-src button{border:1.5px solid #cbd5e1;background:#fff;border-radius:10px;padding:8px 16px;font:inherit;cursor:pointer;font-weight:700}' +
      '.ci-src button.on{border-color:#1565c0;background:#e8f1ff;color:#1d4a85}.ci-src button:disabled{opacity:.45;cursor:not-allowed}' +
      '.ci-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin-bottom:12px}' +
      '.ci-card{background:#fff;border:1px solid #e3e8f0;border-radius:12px;padding:10px;text-align:center}.ci-card b{display:block;font-size:22px;color:#0f2744}' +
      '.ci-card span{font-size:12px;color:#64748b}.ci-card.g b{color:#15803d}.ci-card.o b{color:#b45309}.ci-card.r b{color:#b91c1c}' +
      '.ci-tbl{width:100%;border-collapse:collapse;font-size:12.5px}.ci-tbl th{background:#eaf0f8;padding:6px 8px;text-align:right}.ci-tbl td{padding:5px 8px;border-top:1px solid #e5e9f0;vertical-align:top}' +
      '.ci-keep{background:#ecfdf3}.ci-drop{background:#fff7ed;color:#7c4a03}.ci-ft{display:flex;gap:8px;padding:12px 18px;background:#fff;border-top:1px solid #e3e8f0;align-items:center}' +
      '.ci-msg{flex:1;font-weight:700;font-size:13px}.ci-msg.err{color:#b3261e}.ci-msg.ok{color:#15803d}' +
      '.ci-btn{height:38px;border:0;border-radius:9px;padding:0 18px;font:inherit;font-weight:800;cursor:pointer;background:#1565c0;color:#fff}.ci-btn.sec{background:#e5e9f0;color:#334155}.ci-btn:disabled{opacity:.5;cursor:not-allowed}' +
      '.ci-det{margin-top:6px}.ci-det summary{cursor:pointer;font-weight:700;color:#1d4a85;font-size:13px}.ci-sc{max-height:260px;overflow:auto;margin-top:6px}';
    document.head.appendChild(s);
  }

  /* ---------- قراءة الملف ---------- */
  function parseCSV(text) {
    text = String(text || '').replace(/^\ufeff/, '');
    var rows = [], row = [], cell = '', q = false, i = 0, c;
    while (i < text.length) {
      c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = []; }
      else cell += c;
      i++;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    if (!rows.length) return [];
    var head = rows[0].map(function (h) { return String(h).trim(); });
    return rows.slice(1).map(function (r) { var o = {}; head.forEach(function (h, k) { o[h] = r[k] == null ? '' : r[k]; }); return o; });
  }

  function readFile(file) {
    return new Promise(function (res, rej) {
      var isCsv = /\.(csv|txt)$/i.test(file.name || '');
      var fr = new FileReader();
      fr.onerror = function () { rej(new Error('تعذّرت قراءة الملف')); };
      if (isCsv) { fr.onload = function () { try { res(parseCSV(fr.result)); } catch (e) { rej(e); } }; fr.readAsText(file, 'utf-8'); }
      else {
        if (typeof XLSX === 'undefined') { rej(new Error('مكتبة Excel لم تُحمَّل — استخدم ملف CSV أو أعد تحميل الصفحة')); return; }
        fr.onload = function () {
          try {
            var wb = XLSX.read(fr.result, { type: 'array', raw: true, cellText: true, cellDates: false });
            var ws = wb.Sheets[wb.SheetNames[0]];
            res(XLSX.utils.sheet_to_json(ws, { defval: '', raw: false }));
          } catch (e) { rej(e); }
        };
        fr.readAsArrayBuffer(file);
      }
    });
  }

  /* ---------- الواجهة ---------- */
  function close() { var o = $('ciOv'); if (o) o.remove(); }
  function msg(t, kind) { var m = $('ciMsg'); if (m) { m.textContent = t || ''; m.className = 'ci-msg' + (kind ? ' ' + kind : ''); } }

  function open() {
    css(); close();
    st = { rows: null, fname: '', prev: null, inc: {}, exc: {}, busy: false, source: 'daftra' };
    var ov = document.createElement('div'); ov.className = 'ci-ov'; ov.id = 'ciOv';
    ov.innerHTML =
      '<div class="ci-box"><div class="ci-hd"><h3>⭱ استيراد عملاء من نظام آخر</h3><button type="button" id="ciX">إغلاق ✕</button></div>' +
      '<div class="ci-bd" id="ciBd"></div>' +
      '<div class="ci-ft"><span id="ciMsg" class="ci-msg"></span><button type="button" class="ci-btn sec" id="ciCancel">إلغاء</button><button type="button" class="ci-btn" id="ciGo" disabled>استيراد</button></div></div>';
    document.body.appendChild(ov);
    $('ciX').onclick = close; $('ciCancel').onclick = close;
    $('ciGo').onclick = commit;
    render();
  }

  function payload() {
    return { source: st.source, rows: st.rows,
      include_dups: Object.keys(st.inc).filter(function (k) { return st.inc[k]; }),
      exclude: Object.keys(st.exc).filter(function (k) { return st.exc[k]; }) };
  }

  function render() {
    var bd = $('ciBd'); if (!bd) return;
    var h = '<div class="ci-sec"><h4>1) المصدر</h4><div class="ci-src">' +
      ['daftra', 'qoyod', 'foodics'].map(function (k) {
        return '<button type="button" data-s="' + k + '"' + (k === 'daftra' ? '' : ' disabled title="قريباً"') + ' class="' + (st.source === k ? 'on' : '') + '">' + SRC[k] + (k === 'daftra' ? '' : ' (قريباً)') + '</button>';
      }).join('') + '</div></div>';
    h += '<div class="ci-sec"><h4>2) ملف التصدير</h4>' +
      '<div class="ci-note">من دفترة: العملاء ← تصدير/نسخ احتياطي ← ملف <b>Backup_Clients…csv</b> (أو Excel). لا حاجة لأي مفتاح ربط.<br>' +
      'عند تكرار الرقم الضريبي لأكثر من سجل يُنقل <b>سجل واحد فقط</b> (الأكثر بياناً ثم الأحدث)، وتظهر المستبعدات أدناه لتراجعها.</div>' +
      '<div style="margin-top:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><input type="file" id="ciFile" accept=".csv,.txt,.xlsx,.xls">' +
      '<span style="font-size:12.5px;color:#475569">' + esc(st.fname) + '</span></div></div>';
    if (st.prev) h += previewHtml(st.prev);
    bd.innerHTML = h;
    $('ciFile').onchange = function () { pick(this.files && this.files[0]); };
    bd.querySelectorAll('[data-s]').forEach(function (b) { b.onclick = function () { st.source = b.getAttribute('data-s'); }; });
    bd.querySelectorAll('.ci-inc').forEach(function (cb) { cb.onchange = function () { st.inc[cb.value] = cb.checked; refresh(); }; });
    var go = $('ciGo');
    if (go) { var n = st.prev ? st.prev.summary.to_import : 0; go.disabled = !n || st.busy; go.textContent = n ? 'استيراد ' + n + ' عميل' : 'استيراد'; }
  }

  function previewHtml(p) {
    var s = p.summary, h = '<div class="ci-cards">' +
      card('سيُستورد', s.to_import, 'g') + card('تجاري (برقم ضريبي)', s.commercial) + card('فردي (بلا رقم ضريبي)', s.individual) +
      card('مكرر مُستبعد', s.dropped_dups, 'o') + card('موجود مسبقاً', s.already_exists, 'o') + card('سجلات نظام', s.skipped) + '</div>';
    h += '<div class="ci-note" style="margin-bottom:10px">إجمالي صفوف الملف: ' + p.total_rows + ' — ' + esc(p.note_active || '') + '</div>';
    if (p.dup_groups.length) {
      h += '<details class="ci-det ci-sec" open><summary>الأرقام الضريبية المكررة (' + p.dup_groups.length + ' مجموعة) — فعّل المربع لإدراج سجل مستبعد أيضاً (مثلاً فرع مستقل)</summary><div class="ci-sc"><table class="ci-tbl"><thead><tr><th>الرقم الضريبي</th><th>السجل</th><th>رقم دفترة</th><th>الجوال</th><th>البيانات</th><th>القرار</th></tr></thead><tbody>';
      p.dup_groups.forEach(function (g) {
        h += '<tr class="ci-keep"><td>' + esc(g.vat) + '</td><td>' + esc(g.keep.name) + '</td><td>' + esc(g.keep.src_id) + '</td><td>' + esc(g.keep.mobile || '') + '</td><td>' + g.keep.score + '</td><td>✔ يُنقل</td></tr>';
        g.dropped.forEach(function (d) {
          h += '<tr class="ci-drop"><td></td><td>' + esc(d.name) + '</td><td>' + esc(d.src_id) + '</td><td>' + esc(d.mobile || '') + '</td><td>' + d.score + '</td><td><label><input type="checkbox" class="ci-inc" value="' + esc(d.src_id) + '"' + (st.inc[d.src_id] ? ' checked' : '') + '> أدرجه أيضاً</label></td></tr>';
        });
      });
      h += '</tbody></table></div></details>';
    }
    if (p.warnings.length) {
      h += '<details class="ci-det ci-sec"><summary>تنبيهات على بيانات بعض العملاء (' + p.summary.with_warnings + ') — تُستورد دون الحقل المشكوك فيه</summary><div class="ci-sc"><table class="ci-tbl"><tbody>' +
        p.warnings.map(function (w) { return '<tr><td>' + esc(w.src_id) + '</td><td>' + esc(w.name) + '</td><td>' + esc(w.warnings.join(' • ')) + '</td></tr>'; }).join('') + '</tbody></table></div></details>';
    }
    if (p.skipped.length) {
      h += '<details class="ci-det ci-sec"><summary>سجلات لم تُستورد (' + p.skipped.length + ')</summary><div class="ci-sc"><table class="ci-tbl"><tbody>' +
        p.skipped.map(function (w) { return '<tr><td>' + esc(w.src_id) + '</td><td>' + esc(w.name) + '</td><td>' + esc(w.reason) + '</td></tr>'; }).join('') + '</tbody></table></div></details>';
    }
    if (p.sample.length) {
      h += '<details class="ci-det ci-sec"><summary>عيّنة مما سيُستورد</summary><div class="ci-sc"><table class="ci-tbl"><thead><tr><th>رقم دفترة</th><th>الاسم</th><th>الرقم الضريبي</th><th>الجوال</th><th>المدينة</th></tr></thead><tbody>' +
        p.sample.map(function (w) { return '<tr><td>' + esc(w.src_id) + '</td><td>' + esc(w.name) + '</td><td>' + esc(w.vat || '—') + '</td><td>' + esc(w.mobile || '') + '</td><td>' + esc(w.city || '') + '</td></tr>'; }).join('') + '</tbody></table></div></details>';
    }
    return h;
  }
  function card(l, v, c) { return '<div class="ci-card ' + (c || '') + '"><b>' + v + '</b><span>' + l + '</span></div>'; }

  async function pick(file) {
    if (!file) return;
    msg('جاري قراءة الملف…'); st.prev = null; st.inc = {}; st.fname = file.name;
    try {
      st.rows = await readFile(file);
      if (!st.rows.length) throw new Error('الملف فارغ أو غير مقروء');
      await refresh();
    } catch (e) { st.rows = null; render(); msg(e.message || 'تعذّر تحليل الملف', 'err'); }
  }

  async function refresh() {
    if (!st.rows) return;
    msg('جاري التحليل…');
    try {
      st.prev = await api('POST', '/api/customers/import/preview', payload());
      render(); msg('');
    } catch (e) { st.prev = null; render(); msg(e.message || 'فشل التحليل', 'err'); }
  }

  async function commit() {
    if (st.busy || !st.prev) return;
    var n = st.prev.summary.to_import;
    if (!confirm('سيتم إنشاء ' + n + ' عميل جديد. يُنصح بنسخة احتياطية قبل الاستيراد. متابعة؟')) return;
    st.busy = true; $('ciGo').disabled = true; msg('جاري الحفظ…');
    try {
      var r = await api('POST', '/api/customers/import/commit', payload());
      msg('تم استيراد ' + r.created + ' عميل (' + (r.first_code || '') + ' … ' + (r.last_code || '') + ')' + (r.failed && r.failed.length ? ' — تعذّر ' + r.failed.length : ''), 'ok');
      st.prev = null; st.rows = null;
      try { if (typeof loadAll === 'function') await loadAll(); if (typeof renderCustomers === 'function') renderCustomers(); } catch (e) { /* ignore */ }
      var bd = $('ciBd');
      bd.innerHTML = '<div class="ci-sec"><h4>اكتمل الاستيراد ✔</h4><div class="ci-note">أُنشئ <b>' + r.created + '</b> عميل، وتخطّى النظام ' + r.skipped_dups + ' مكرراً و' + r.already_exists + ' موجوداً مسبقاً.' +
        (r.failed && r.failed.length ? '<br>تعذّر: ' + r.failed.map(function (f) { return esc(f.src_id + ' ' + f.error); }).join(' • ') : '') +
        '<br>الأرصدة المستحقة لا تُنقل من ملف العملاء؛ أدخلها لاحقاً كأرصدة افتتاحية أو من كشوف الحسابات.</div></div>';
      $('ciGo').style.display = 'none';
    } catch (e) { st.busy = false; $('ciGo').disabled = false; msg(e.message || 'فشل الاستيراد', 'err'); }
  }

  window.CustomerImport = { open: open, parseCSV: parseCSV };
})();
