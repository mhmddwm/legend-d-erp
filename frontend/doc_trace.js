/* ===== LEGEND D — مسار المستند (v1) =====
   يعرض سلسلة أي مستند كاملة: طلب شراء ← عرض سعر ← أمر شراء ← استلام ← فاتورة، بأرقامها وحالاتها
   وقيمها، ويشرح ما يمنع حذفه (بالترتيب العكسي). السلسلة تُبنى في الخادم من قاعدة البيانات،
   فهي واحدة لكل المستخدمين. */
(function () {
  'use strict';
  var COLS = [['pr', 'طلب شراء'], ['rfq', 'عرض سعر'], ['po', 'أمر شراء'], ['grn', 'استلام'], ['inv', 'فاتورة'], ['pay', 'دفعة']];
  var NAME = { pr: 'طلب الشراء', rfq: 'طلب عرض السعر', po: 'أمر الشراء', grn: 'إذن الاستلام', inv: 'الفاتورة', pay: 'سند الصرف' };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (m) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]; }); };
  var money = function (n) { return isFinite(n) ? Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'; };
  var ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="5" cy="6" r="2"/><circle cx="19" cy="12" r="2"/><circle cx="5" cy="18" r="2"/><path d="M7 6h4a4 4 0 0 1 4 4v0M7 18h4a4 4 0 0 0 4-4v0"/></svg>';

  function tone(status, cancelled) {
    var s = String(status || '');
    if (cancelled || /ملغ/.test(s)) return 'dt-gray';
    if (/مفوتر|مرحّل|بالكامل|معتمد/.test(s)) return 'dt-green';
    if (/جزئي|بانتظار|أمر شراء|عرض|ردود|مرسل/.test(s)) return 'dt-amber';
    return 'dt-slate';
  }

  function nodeHtml(kind, n, focus) {
    var isFocus = focus && focus.type === kind && String(focus.number) === String(n.number);
    var meta = [];
    if (n.date) meta.push('<span>📅 ' + esc(n.date) + '</span>');
    if (kind === 'po') {
      meta.push('<span>المطلوب ' + money(n.ordered_value) + '</span>', '<span>المستلم ' + money(n.received_value) + '</span>', '<span>المفوتر ' + money(n.invoiced_value) + '</span>', '<span>المدفوع ' + money(n.paid_value || 0) + '</span>');
    } else if (kind === 'pay') {
      meta.push('<span>' + money(n.total) + '</span>', '<span>على الفاتورة ' + esc(n.invoice) + '</span>');
    } else if (kind === 'grn' || kind === 'inv') {
      meta.push('<span>' + money(n.total) + '</span>');
      if (kind === 'inv') {
        if (n.supplier_inv_number) meta.push('<span>فاتورة المورد ' + esc(n.supplier_inv_number) + '</span>');
        if (!n.cancelled) {
          meta.push('<span>المدفوع ' + money(n.paid) + ' · المتبقي <b>' + money(n.outstanding) + '</b></span>');
          if (n.due_date) meta.push('<span>الاستحقاق ' + esc(n.due_date) + '</span>');
          var m = n.match_status === 'matched' ? '<span class="dt-badge dt-green">طابقت فاتورة المورد</span>'
            : n.match_status === 'variance' ? '<span class="dt-badge dt-amber" title="' + esc(n.match_notes || '') + '">فرق مطابقة ' + (n.match_diff > 0 ? '+' : '') + money(n.match_diff) + '</span>'
            : '<span class="dt-badge dt-slate">لم تُطابق بفاتورة المورد</span>';
          meta.push(m);
        }
      }
      if (kind === 'grn' && n.exception) meta.push('<span class="dt-exc">⚠ استثناء</span>');
    } else if (n.title && n.title !== n.number) meta.push('<span>' + esc(n.title) + '</span>');
    return '<div class="dt-card' + (isFocus ? ' dt-focus' : '') + (n.cancelled ? ' dt-cancelled' : '') + '">'
      + '<div class="dt-num">' + esc(n.number) + (isFocus ? ' <small>(هذا المستند)</small>' : '') + '</div>'
      + '<span class="dt-badge ' + tone(n.status, n.cancelled) + '">' + esc(n.status || '') + '</span>'
      + '<div class="dt-meta">' + meta.join('') + '</div>'
      + '<button type="button" class="dt-open" onclick="DocTrace.go(\'' + kind + '\',\'' + esc(n.number) + '\')">فتح</button></div>';
  }

  function reconcile(po) {
    var paid = po.paid_value || 0;
    var diffs = [];
    if (Math.abs(po.received_value - po.ordered_value) > 0.01) diffs.push(po.received_value < po.ordered_value ? 'لم يُستلم كل المطلوب' : 'المستلم أكبر من المطلوب');
    if (Math.abs(po.invoiced_value - po.received_value) > 0.01) diffs.push(po.invoiced_value < po.received_value ? 'جزء من المستلم لم يُفوتر' : 'المفوتر أكبر من المستلم');
    return '<tr><td>' + esc(po.number) + '</td><td>' + money(po.ordered_value) + '</td><td>' + money(po.received_value) + '</td><td>' + money(po.invoiced_value) + '</td><td>' + money(paid) + '</td><td>'
      + (diffs.length ? '<span class="dt-badge dt-amber">' + diffs.join(' · ') + '</span>' : '<span class="dt-badge dt-green">متطابق</span>') + '</td></tr>';
  }

  function render(data) {
    var f = data.focus, nodes = data.nodes;
    var cols = COLS.map(function (c, i) {
      var list = nodes[c[0]] || [];
      var body = list.length ? list.map(function (n) { return nodeHtml(c[0], n, f); }).join('') : '<div class="dt-empty">لم يُنشأ بعد</div>';
      return '<div class="dt-col"><div class="dt-title">' + c[1] + '</div>' + body + '</div>' + (i < COLS.length - 1 ? '<div class="dt-arrow">←</div>' : '');
    }).join('');
    var steps = (data.blocking_steps || []).map(function (s) { return s.label + ' ' + s.numbers.join('، '); });
    var del = data.deletable
      ? '<div class="dt-del ok">✅ لا توجد مستندات لاحقة نشطة: يمكن حذف/إلغاء ' + NAME[f.type] + ' ' + esc(f.number) + ' الآن.</div>'
      : '<div class="dt-del lock">🔒 لحذف ' + NAME[f.type] + ' ' + esc(f.number) + ' امسح بالترتيب العكسي: <b>' + esc(steps.join(' ← ')) + '</b> ← ثم هذا المستند. (أو انسخه فقط.)</div>';
    var pos = (nodes.po || []).length
      ? '<h4>مطابقة الأمر: المطلوب ← المستلم ← المفوتر (قبل الضريبة) ← المدفوع (شامل الضريبة)</h4><div class="dt-scroll"><table class="grid"><thead><tr><th>الأمر</th><th>المطلوب</th><th>المستلم</th><th>المفوتر</th><th>المدفوع</th><th>الحالة</th></tr></thead><tbody>' + nodes.po.map(reconcile).join('') + '</tbody></table></div>' : '';
    return '<div class="dt-chain">' + cols + '</div>' + del + pos;
  }

  function dialog() {
    var d = document.getElementById('docTraceDialog');
    if (!d) { d = document.createElement('div'); d.id = 'docTraceDialog'; d.className = 'dt-overlay'; document.body.appendChild(d); d.addEventListener('click', function (e) { if (e.target === d) close(); }); }
    return d;
  }
  function close() { var d = document.getElementById('docTraceDialog'); if (d) d.remove(); }

  async function open(type, number) {
    var d = dialog();
    d.innerHTML = '<div class="dt-box"><div class="dt-head"><h3>🔗 مسار المستند — ' + NAME[type] + ' ' + esc(number) + '</h3><button type="button" class="btn secondary" onclick="DocTrace.close()">إغلاق</button></div><div id="dtBody" class="dt-loading">⏳ جارٍ تحميل المسار…</div></div>';
    try {
      var data = await api('GET', '/api/purchase-docs/trace/' + type + '/' + encodeURIComponent(number));
      var b = document.getElementById('dtBody'); if (b) { b.className = ''; b.innerHTML = render(data); }
    } catch (e) { var b2 = document.getElementById('dtBody'); if (b2) b2.innerHTML = '<div class="dt-del lock">تعذّر تحميل المسار: ' + esc(e.message) + '</div>'; }
  }

  function go(kind, number) {
    close();
    var tab = { pr: 'purchase_request', rfq: 'quotation_request', po: 'purchase_orders', grn: 'goods_receipt', inv: 'purchase_invoices', pay: 'supplier_payments' }[kind];
    if (typeof window.activateTab === 'function') window.activateTab(tab);
    setTimeout(function () {
      if (kind === 'pr' && typeof window.openPurchaseRequestByNumber === 'function') window.openPurchaseRequestByNumber(number);
      else if (kind === 'rfq' && typeof window.openRfqByNumber === 'function') window.openRfqByNumber(number);
      else if (kind === 'po' && typeof window.openPurchaseOrderByNumber === 'function') window.openPurchaseOrderByNumber(number);
      else if (kind === 'inv' && typeof window.openPurchaseInvoiceView === 'function') window.openPurchaseInvoiceView(number);
      else if (kind === 'grn') { var s = document.getElementById('grnSearch'); if (s) { s.value = number; if (typeof window.renderGRNs === 'function') window.renderGRNs(); } }
    }, 220);
  }

  /* زر المسار في صفوف الفواتير (قائمتها مبنية في script.js) */
  function decorateInvoices() {
    var invs = (function () { try { return (0, eval)("typeof invoices!=='undefined'?invoices:[]"); } catch (e) { return []; } })();
    document.querySelectorAll('#pinvBody tr').forEach(function (tr) {
      var m = /openPurchaseInvoiceView\('([^']+)'\)/.exec(tr.getAttribute('onclick') || ''); if (!m) return;
      var cell = tr.querySelector('td:last-child'); if (!cell || cell.querySelector('.ds-trace')) return;
      cell.insertAdjacentHTML('beforeend', ' <span class="ds-trace" onclick="event.stopPropagation()"><button type="button" class="ds-btn icon" title="مسار المستند" onclick="DocTrace.open(\'inv\',\'' + esc(m[1]) + '\')">' + ICON + '</button></span>');
    });
  }
  function hook() {
    var f = window.renderInvoices;
    if (typeof f === 'function' && !f.__dt) { window.renderInvoices = function () { var r = f.apply(this, arguments); try { decorateInvoices(); } catch (e) { } return r; }; window.renderInvoices.__dt = true; }
  }

  var css = document.createElement('style');
  css.textContent = '.dt-overlay{position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:9998;display:flex;align-items:flex-start;justify-content:center;padding:40px 16px;overflow:auto}'
    + '.dt-box{background:#fff;border-radius:16px;max-width:1180px;width:100%;padding:20px 24px;box-shadow:0 20px 50px rgba(0,0,0,.3)}.dt-head{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px}.dt-head h3{margin:0;font-size:17px;color:#0f2748}'
    + '.dt-loading{padding:30px;text-align:center;color:#64748b}.dt-chain{display:flex;align-items:flex-start;gap:6px;overflow-x:auto;padding-bottom:6px}.dt-col{flex:1 1 0;min-width:165px}'
    + '.dt-title{font-weight:700;color:#475569;font-size:13px;margin-bottom:8px;text-align:center;background:#f1f5f9;border-radius:8px;padding:5px}.dt-arrow{align-self:center;color:#94a3b8;font-size:20px;padding-top:26px}'
    + '.dt-card{border:1px solid #dbe3ef;border-radius:12px;padding:10px;margin-bottom:8px;background:#fff}.dt-focus{border:2px solid #0f3768;box-shadow:0 0 0 3px #dbeafe}.dt-cancelled{opacity:.6;background:#f8fafc}.dt-cancelled .dt-num{text-decoration:line-through}'
    + '.dt-num{font-weight:700;color:#0f2748;font-size:13.5px}.dt-num small{font-weight:600;color:#1d4ed8;font-size:11px}.dt-meta{display:flex;flex-direction:column;gap:2px;margin:6px 0;font-size:12px;color:#475569}.dt-exc{color:#b45309;font-weight:700}'
    + '.dt-badge{display:inline-block;border-radius:999px;padding:2px 10px;font-size:11.5px;font-weight:600;margin-top:4px}.dt-green{background:#dcfce7;color:#166534}.dt-amber{background:#ffedd5;color:#9a3412}.dt-slate{background:#e2e8f0;color:#334155}.dt-gray{background:#e5e7eb;color:#6b7280}'
    + '.dt-empty{border:1px dashed #cbd5e1;border-radius:12px;padding:16px 8px;text-align:center;color:#94a3b8;font-size:12.5px}.dt-open{width:100%;margin-top:4px;height:28px;border:1px solid #d3dcea;border-radius:8px;background:#fff;color:#1e3a5f;font:600 12px inherit;font-family:inherit;cursor:pointer}.dt-open:hover{background:#f0f5fc}'
    + '.dt-del{margin:14px 0;border-radius:12px;padding:10px 14px;font-size:13.5px;font-weight:600}.dt-del.ok{background:#f0fdf4;color:#166534;border:1px solid #bbf7d0}.dt-del.lock{background:#fff7ed;color:#9a3412;border:1px solid #fed7aa}'
    + '.dt-box h4{margin:16px 0 8px;font-size:14px;color:#0f2748}.dt-scroll{overflow-x:auto}';
  document.head.appendChild(css);

  document.addEventListener('DOMContentLoaded', function () { setTimeout(hook, 700); });
  if (document.readyState !== 'loading') setTimeout(hook, 700);
  window.DocTrace = { open: open, close: close, go: go, icon: ICON };
})();
