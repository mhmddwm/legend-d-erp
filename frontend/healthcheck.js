/* =====================================================================
   LEGEND D ERP — شاشة «فحص سلامة النظام»
   قراءة فقط: تستدعي GET /api/health-check وتعرض كل فحص بحالته (سليم/تنبيه/خطأ)
   مع جدول التفاصيل وتوصية، وتصدير CSV. لا تغيّر أي بيانات.
   ===================================================================== */
(function () {
  'use strict';
  if (window.HealthCheck) return;
  var S = { data: null, open: {}, busy: false, at: null };
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var SEV = { ok: ['✔', 'سليم', 'ok'], warn: ['⚠', 'تنبيه', 'warn'], error: ['✖', 'خطأ', 'error'], info: ['ℹ', 'معلومة', 'info'], skipped: ['⏭', 'تعذّر', 'skipped'] };
  var OVERALL = { ok: ['النظام سليم', 'كل الفحوص اجتازت بنجاح.'], warn: ['يوجد ما يستحق المراجعة', 'لا أخطاء جسيمة، لكن هناك تنبيهات.'], error: ['يوجد أخطاء تحتاج معالجة', 'راجع الفحوص الحمراء أولاً.'] };

  function css() {
    if ($('hcCss')) return;
    var s = document.createElement('style'); s.id = 'hcCss';
    s.textContent = [
      '#panel-healthcheck{direction:rtl}',
      '.hc-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px}',
      '.hc-head h2{margin:0;font-size:22px;color:#12304f}.hc-head p{margin:4px 0 0;color:#64748b;font-size:13px}',
      '.hc-banner{display:flex;align-items:center;gap:16px;border-radius:16px;padding:16px 20px;margin-bottom:16px;border:1px solid}',
      '.hc-banner .ic{font-size:34px;line-height:1}.hc-banner h3{margin:0;font-size:19px}.hc-banner p{margin:4px 0 0;font-size:13px}',
      '.hc-banner.ok{background:#f0fdf4;border-color:#bbf7d0;color:#166534}.hc-banner.warn{background:#fffbeb;border-color:#fde68a;color:#92400e}.hc-banner.error{background:#fef2f2;border-color:#fecaca;color:#991b1b}',
      '.hc-pills{display:flex;gap:8px;flex-wrap:wrap;margin-inline-start:auto}.hc-pill{background:#fff;border-radius:999px;padding:4px 12px;font-size:12px;border:1px solid currentColor}',
      '.hc-list{display:flex;flex-direction:column;gap:10px}',
      '.hc-item{background:#fff;border:1px solid #e2e8f0;border-radius:14px;box-shadow:0 4px 14px rgba(15,35,60,.05);overflow:hidden}',
      '.hc-row{display:flex;align-items:center;gap:12px;padding:12px 16px;cursor:pointer}',
      '.hc-badge{min-width:68px;text-align:center;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:700}',
      '.hc-badge.ok{background:#dcfce7;color:#166534}.hc-badge.warn{background:#fef3c7;color:#92400e}.hc-badge.error{background:#fee2e2;color:#991b1b}.hc-badge.info{background:#e0f2fe;color:#075985}.hc-badge.skipped{background:#e2e8f0;color:#475569}',
      '.hc-title{font-weight:800;color:#12304f}.hc-sum{color:#64748b;font-size:13px;margin-top:2px}',
      '.hc-body{padding:0 16px 14px;border-top:1px dashed #e2e8f0}',
      '.hc-hint{background:#f8fafc;border-radius:10px;padding:10px 12px;margin:12px 0;color:#334155;font-size:13px}',
      '.hc-tbl{width:100%;border-collapse:collapse;font-size:13px}.hc-tbl th{background:#eef4fb;color:#17395f;text-align:right;padding:8px 10px}',
      '.hc-tbl td{padding:7px 10px;border-bottom:1px solid #eef2f7;font-variant-numeric:tabular-nums}',
      '.hc-more{color:#64748b;font-size:12px;margin-top:6px}.hc-empty{padding:30px;text-align:center;color:#64748b}',
      '.hc-warn{background:#fef2f2;border:1px solid #fecaca;color:#991b1b;border-radius:12px;padding:12px 16px}'
    ].join('');
    document.head.appendChild(s);
  }

  function ensurePanel() {
    css();
    var p = $('panel-healthcheck');
    if (!p) {
      var anchor = $('panel-stocktake') || $('panel-stockmoves');
      p = document.createElement('div'); p.className = 'panel'; p.id = 'panel-healthcheck'; p.style.display = 'none';
      if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(p, anchor.nextSibling); else document.body.appendChild(p);
    }
    return p;
  }

  async function run() {
    var p = ensurePanel();
    if (S.busy) return; S.busy = true;
    p.innerHTML = '<div class="hc-empty">⏳ جارٍ فحص النظام… (قراءة فقط)</div>';
    try { S.data = await window.api('GET', '/api/health-check'); S.at = new Date(); S.open = {}; render(); }
    catch (e) { p.innerHTML = '<div class="hc-warn">تعذر تنفيذ الفحص: ' + esc(e.message || e) + '</div>'; }
    S.busy = false;
  }

  function table(rows) {
    if (!rows || !rows.length) return '';
    var cols = Object.keys(rows[0]);
    return '<div style="overflow:auto"><table class="hc-tbl"><thead><tr>' + cols.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr>' + cols.map(function (c) { var v = r[c]; return '<td>' + esc(typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 4 }) : v) + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody></table></div>';
  }

  function render() {
    var p = ensurePanel(), d = S.data; if (!d) return;
    var ov = OVERALL[d.overall] || OVERALL.ok, ic = d.overall === 'ok' ? '✅' : d.overall === 'warn' ? '⚠️' : '❌';
    var order = { error: 0, warn: 1, skipped: 2, info: 3, ok: 4 };
    var res = d.results.slice().sort(function (a, b) { return (order[a.severity] - order[b.severity]); });
    var pills = ['error', 'warn', 'info', 'ok', 'skipped'].filter(function (k) { return d.counts[k]; })
      .map(function (k) { return '<span class="hc-pill">' + SEV[k][1] + ': ' + d.counts[k] + '</span>'; }).join('');
    var items = res.map(function (r) {
      var sv = SEV[r.severity] || SEV.info, op = !!S.open[r.key], can = r.rows && r.rows.length;
      return '<div class="hc-item"><div class="hc-row" onclick="HealthCheck.toggle(\'' + esc(r.key) + '\')">' +
        '<span class="hc-badge ' + sv[2] + '">' + sv[0] + ' ' + sv[1] + '</span>' +
        '<div style="flex:1"><div class="hc-title">' + esc(r.title) + '</div><div class="hc-sum">' + esc(r.summary) + '</div></div>' +
        (can ? '<span style="color:#94a3b8">' + (op ? '▲' : '▼') + '</span>' : '') + '</div>' +
        (op && (can || r.hint) ? '<div class="hc-body">' + (r.hint ? '<div class="hc-hint">💡 ' + esc(r.hint) + '</div>' : '') + table(r.rows) +
          (r.truncated ? '<div class="hc-more">يُعرض أول ' + r.rows.length + ' من ' + r.count + ' — صدّر CSV لرؤية الكل المعروض.</div>' : '') + '</div>' : '') + '</div>';
    }).join('');
    p.innerHTML = '<div class="hc-head"><div><h2>🩺 فحص سلامة النظام</h2><p>يقارن الأرقام من أكثر من طريق (المخزون ↔ المستودعات ↔ الحركات ↔ الأستاذ، الموردون، القيود). قراءة فقط — لا يغيّر أي بيانات.</p></div>' +
      '<div><button class="btn secondary" onclick="HealthCheck.exportCsv()">⬇ تصدير CSV</button> <button class="btn" onclick="HealthCheck.run()">↻ فحص الآن</button></div></div>' +
      '<div class="hc-banner ' + d.overall + '"><span class="ic">' + ic + '</span><div><h3>' + ov[0] + '</h3><p>' + ov[1] + (S.at ? ' — آخر فحص: ' + S.at.toLocaleTimeString('ar-EG') : '') + '</p></div><div class="hc-pills">' + pills + '</div></div>' +
      '<div class="hc-list">' + items + '</div>';
  }

  function toggle(k) { S.open[k] = !S.open[k]; render(); }

  function exportCsv() {
    if (!S.data) return;
    var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }, out = [['الفحص', 'الحالة', 'الملخص', 'التفاصيل']];
    S.data.results.forEach(function (r) {
      if (!r.rows.length) out.push([r.title, (SEV[r.severity] || [])[1], r.summary, '']);
      r.rows.forEach(function (row) { out.push([r.title, (SEV[r.severity] || [])[1], r.summary, Object.keys(row).map(function (k) { return k + ': ' + row[k]; }).join(' | ')]); });
    });
    var csv = '﻿' + out.map(function (r) { return r.map(q).join(','); }).join('\r\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'health-check-' + new Date().toISOString().slice(0, 10) + '.csv'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1500);
  }

  function hook() {
    var f = window.activateTab;
    if (typeof f === 'function' && !f.__hc) {
      var g = window.activateTab;
      window.activateTab = function (t) { var r = g.apply(this, arguments); if (t === 'healthcheck') setTimeout(run, 30); return r; };
      window.activateTab.__hc = true;
    }
    ensurePanel();
  }
  window.HealthCheck = { run: run, toggle: toggle, exportCsv: exportCsv };
  ensurePanel();
  document.addEventListener('DOMContentLoaded', function () { ensurePanel(); setTimeout(hook, 700); });
  if (document.readyState !== 'loading') setTimeout(hook, 700);
})();
