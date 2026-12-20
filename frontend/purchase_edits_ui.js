/* v71 — تقرير «تعديلات المشتريات وأثرها»: كل تعديل لفاتورة مشتريات وأثره على المخزون وتكلفة المبيعات وقيد التسوية. */
(function () {
  'use strict';
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var fmt = function (n) { return (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var ROWS = [];

  function css() {
    if (document.getElementById('peCss')) return;
    var s = document.createElement('style'); s.id = 'peCss';
    s.textContent = '#peOv{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:9999;display:flex;align-items:flex-start;justify-content:center;padding:30px 12px;overflow:auto}' +
      '#peBox{background:#fff;border-radius:16px;max-width:1150px;width:100%;padding:18px 20px;direction:rtl;box-shadow:0 20px 60px rgba(0,0,0,.25)}' +
      '#peBox h3{margin:0 0 12px;font-size:18px}#peBox .pe-f{display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin-bottom:12px}' +
      '#peBox .pe-f label{font-size:12px;color:#475569;display:block;margin-bottom:3px}#peBox .pe-f input{padding:7px 9px;border:1px solid #cbd5e1;border-radius:8px}' +
      '#peBox table{width:100%;border-collapse:collapse;font-size:13px}#peBox th{background:#f1f5f9;padding:8px;text-align:right}#peBox td{padding:7px 8px;border-bottom:1px solid #e2e8f0;vertical-align:top}' +
      '#peBox .pe-neg{color:#15803d}#peBox .pe-pos{color:#b91c1c}#peBox .pe-d{background:#f8fafc;padding:10px 14px;line-height:1.9}' +
      '#peBox .pe-tag{background:#fef3c7;color:#92400e;border-radius:6px;padding:1px 6px;font-size:11px}#peBox .pe-lock{background:#f1f5f9;border-radius:10px;padding:8px 12px;margin-top:12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}';
    document.head.appendChild(s);
  }
  function get(path) { return fetch((window.API || '') + path).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.detail || 'خطأ'); return j; }); }); }
  function send(method, path, body) { return fetch((window.API || '') + path, { method: method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.detail || 'خطأ'); return j; }); }); }
  function q(id) { return document.getElementById(id); }

  function open() {
    css(); close();
    var ov = document.createElement('div'); ov.id = 'peOv';
    ov.innerHTML = '<div id="peBox"><div style="display:flex;justify-content:space-between;align-items:center"><h3>🧾 تعديلات فواتير المشتريات وأثرها</h3><button class="btn" id="peClose">✕ إغلاق</button></div>' +
      '<div class="pe-f"><div><label>من تاريخ</label><input type="date" id="peFrom"></div><div><label>إلى تاريخ</label><input type="date" id="peTo"></div>' +
      '<div><label>المورد (الكود)</label><input id="peSup" placeholder="S1"></div><div><label>المستخدم</label><input id="peUser"></div><div><label>رقم الفاتورة</label><input id="peInv" placeholder="INV-"></div>' +
      '<button class="btn" id="peGo">بحث</button><button class="btn" id="peCsv">⬇️ تصدير Excel/CSV</button></div>' +
      '<div id="peSum" style="margin-bottom:8px;font-weight:700"></div><div id="peTbl">جارٍ التحميل…</div>' +
      '<div class="pe-lock"><b>🔒 قفل الفترة المحاسبية حتى:</b><input type="date" id="peLock"><button class="btn" id="peLockSave">حفظ</button>' +
      '<span style="font-size:12px;color:#64748b">قيد التسوية لا يُرحَّل بتاريخ داخل فترة مقفلة؛ يُنقل لأول يوم مفتوح ويمكنك تغيير تاريخه لاحقاً.</span></div></div>';
    document.body.appendChild(ov);
    q('peClose').onclick = close; ov.addEventListener('mousedown', function (e) { if (e.target === ov) close(); });
    q('peGo').onclick = load; q('peCsv').onclick = csv;
    q('peLockSave').onclick = function () {
      send('PUT', '/api/purchase-edits/lock', { locked_until: q('peLock').value || null }).then(function () { alert('تم حفظ تاريخ القفل'); }).catch(function (e) { alert(e.message); });
    };
    load();
  }
  function close() { var o = q('peOv'); if (o) o.remove(); }

  function load() {
    var p = [];
    [['peFrom', 'date_from'], ['peTo', 'date_to'], ['peSup', 'supplier'], ['peUser', 'user'], ['peInv', 'inv']].forEach(function (x) { var v = q(x[0]).value.trim(); if (v) p.push(x[1] + '=' + encodeURIComponent(v)); });
    get('/api/purchase-edits' + (p.length ? '?' + p.join('&') : '')).then(function (d) {
      ROWS = d.rows; if (d.locked_until) q('peLock').value = d.locked_until;
      q('peSum').innerHTML = 'عدد التعديلات: ' + d.totals.count + ' — أثر على قيمة المشتريات: <span dir="ltr">' + fmt(d.totals.inventory_delta) + '</span> — أثر على تكلفة المبيعات: <span dir="ltr">' + fmt(d.totals.cogs_delta) + '</span>';
      if (!ROWS.length) { q('peTbl').innerHTML = '<div style="padding:20px;color:#64748b">لا توجد تعديلات مطابقة.</div>'; return; }
      q('peTbl').innerHTML = '<table><thead><tr><th>#</th><th>التاريخ/الوقت</th><th>الفاتورة</th><th>المورد</th><th>المستخدم</th><th>الإجمالي (قبل ← بعد)</th><th>أثر المخزون</th><th>أثر تكلفة المبيعات</th><th>قيد التسوية</th><th></th></tr></thead><tbody>' +
        ROWS.map(function (r) {
          return '<tr><td>' + r.id + '</td><td>' + esc((r.created_at || '').replace('T', ' ').slice(0, 16)) + '</td><td><b>' + esc(r.inv_number) + '</b></td><td>' + esc(r.supplier_code) + '</td><td>' + esc(r.edited_by) + '</td>' +
            '<td dir="ltr">' + fmt(r.old_total) + ' ← ' + fmt(r.new_total) + '</td><td dir="ltr">' + fmt(r.inventory_delta) + '</td>' +
            '<td dir="ltr" class="' + (r.cogs_delta > 0 ? 'pe-pos' : r.cogs_delta < 0 ? 'pe-neg' : '') + '">' + fmt(r.cogs_delta) + '</td>' +
            '<td>' + (r.settlement_entry_id ? ('#' + r.settlement_entry_id + ' · ' + esc(r.settlement_date || '') + (r.moved_by_lock ? ' <span class="pe-tag">نُقل لأول يوم مفتوح</span>' : '')) : '—') + '</td>' +
            '<td><button class="btn" data-pe="' + r.id + '">تفاصيل</button>' + (r.settlement_entry_id ? ' <button class="btn" data-pd="' + esc(r.inv_number) + '">📅 تاريخ التسوية</button>' : '') + '</td></tr><tr id="peD' + r.id + '" style="display:none"><td colspan="10" class="pe-d"></td></tr>';
        }).join('') + '</tbody></table>';
      q('peTbl').onclick = function (e) {
        var b = e.target.closest('button'); if (!b) return;
        if (b.dataset.pe) detail(b.dataset.pe);
        if (b.dataset.pd) changeDate(b.dataset.pd);
      };
    }).catch(function (e) { q('peTbl').textContent = e.message; });
  }

  function detail(id) {
    var tr = q('peD' + id); if (tr.style.display !== 'none') { tr.style.display = 'none'; return; }
    tr.style.display = ''; var td = tr.firstChild; td.textContent = 'جارٍ التحميل…';
    get('/api/purchase-edits/' + id).then(function (d) {
      var h = '<b>التغييرات:</b><ul style="margin:4px 0">';
      Object.keys(d.changes || {}).forEach(function (k) { h += '<li>' + esc(k) + ': ' + esc(JSON.stringify(d.changes[k][0])) + ' ← ' + esc(JSON.stringify(d.changes[k][1])) + '</li>'; });
      h += '</ul>';
      var a = d.affected || {};
      if ((a.items || []).length) h += '<b>الأصناف:</b> ' + a.items.map(function (i) { return esc(i.item) + ' (متوسط ' + i.old_avg + ' ← ' + i.new_avg + ')'; }).join(' ، ') + '<br>';
      if ((a.sales || []).length) h += '<b>مبيعات أُعيدت تكلفتها:</b><ul style="margin:4px 0">' + a.sales.map(function (s) { return '<li>' + esc(s.ref) + ' — ' + esc(s.item) + ' × ' + s.qty + ' : ' + s.old_cost + ' ← ' + s.new_cost + ' (فرق ' + fmt(s.delta) + ')</li>'; }).join('') + '</ul>';
      if ((a.returns || []).length) h += '<b>مرتجعات أُعيد تسعيرها:</b> ' + a.returns.map(function (r) { return esc(r.rt) + ' ' + fmt(r.old_total) + ' ← ' + fmt(r.new_total); }).join(' ، ');
      td.innerHTML = h;
    }).catch(function (e) { td.textContent = e.message; });
  }

  function changeDate(inv) {
    var d = prompt('التاريخ الجديد لقيد التسوية (YYYY-MM-DD):'); if (!d) return;
    var reason = prompt('السبب (اختياري):') || '';
    send('PUT', '/api/purchase-edits/settlement/' + encodeURIComponent(inv) + '/date', { new_date: d, reason: reason }).then(load).catch(function (e) { alert(e.message); });
  }

  function csv() {
    var head = ['#', 'الوقت', 'الفاتورة', 'المورد', 'المستخدم', 'الإجمالي قبل', 'الإجمالي بعد', 'أثر المخزون', 'أثر تكلفة المبيعات', 'قيد التسوية', 'تاريخ التسوية'];
    var lines = [head].concat(ROWS.map(function (r) { return [r.id, r.created_at, r.inv_number, r.supplier_code, r.edited_by, r.old_total, r.new_total, r.inventory_delta, r.cogs_delta, r.settlement_entry_id || '', r.settlement_date || '']; }));
    var txt = lines.map(function (l) { return l.map(function (c) { return '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"'; }).join(','); }).join('\r\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + txt], { type: 'text/csv;charset=utf-8' })); a.download = 'purchase_edits.csv'; a.click();
  }

  function inject() {
    if (q('peBtn')) return;
    var b = document.querySelector('button[onclick*="toggleDirectInvoiceForm"]'); if (!b) return;
    var n = document.createElement('button'); n.className = 'btn'; n.id = 'peBtn'; n.textContent = '🧾 تعديلات المشتريات'; n.style.marginInlineStart = '6px';
    n.onclick = open; b.parentNode.insertBefore(n, b.nextSibling);
  }
  window.openPurchaseEdits = open;
  if (document.readyState !== 'loading') inject(); else document.addEventListener('DOMContentLoaded', inject);
  setTimeout(inject, 1500);
})();
