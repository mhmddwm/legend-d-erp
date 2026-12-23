/* =====================================================================
   LEGEND D ERP — شاشة الجرد المخزني (Stocktake UI)
   ---------------------------------------------------------------------
   • قائمة الجلسات + إنشاء جلسة (كل الأصناف / تصنيف / أصناف محددة / جرد أعمى).
   • شاشة العدّ: إدخال سريع (Enter للتالي) + حفظ تلقائي + فروقات لحظية + سبب الفرق.
   • مراجعة واعتماد (ترحيل حركات وقيد) + إلغاء المعتمد + طباعة ورقة العدّ + تصدير CSV.
   يعتمد على: api() و API من script.js، ومسارات /api/stocktakes.
   ===================================================================== */
(function () {
  'use strict';
  if (window.StockTake) return;

  var S = { list: [], cur: null, filter: 'all', q: '', timer: null, dirty: {}, reveal: false, wh: null, cats: null, saving: false };
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var nf = function (n) { return n == null || n === '' ? '' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 3 }); };
  var mf = function (n) { return Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var today = function () { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  var REASONS = ['تالف', 'منتهي الصلاحية', 'سرقة / فقد', 'خطأ تسجيل سابق', 'خطأ في العدّ', 'بضاعة غير مسجلة', 'أخرى'];
  var STATUS = { draft: ['مسودة — جارٍ العدّ', 'draft'], posted: ['معتمد', 'posted'], cancelled: ['ملغى', 'cancelled'] };

  // ------------------------------------------------------------ التنسيق
  function css() {
    if ($('stCss')) return;
    var s = document.createElement('style'); s.id = 'stCss';
    s.textContent = [
      '#panel-stocktake{direction:rtl}',
      '.st-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px}',
      '.st-head h2{margin:0;font-size:22px;color:#12304f}.st-head p{margin:4px 0 0;color:#64748b;font-size:13px}',
      '.st-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:16px}',
      '.st-kpi{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:12px 14px;box-shadow:0 4px 14px rgba(15,35,60,.05)}',
      '.st-kpi small{display:block;color:#64748b;font-size:12px;margin-bottom:4px}.st-kpi b{font-size:20px;font-variant-numeric:tabular-nums;direction:ltr;display:inline-block}',
      '.st-kpi.g b{color:#15803d}.st-kpi.r b{color:#c62828}.st-kpi.a b{color:#b45309}.st-kpi.b b{color:#0f4c81}',
      '.st-card{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:14px;box-shadow:0 6px 20px rgba(15,35,60,.06)}',
      '.st-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px}',
      '.st-chip{border:1px solid #cbd5e1;background:#fff;border-radius:999px;padding:5px 14px;cursor:pointer;font-size:13px;font-family:inherit}',
      '.st-chip.on{background:#12304f;color:#fff;border-color:#12304f}',
      '.st-badge{display:inline-block;padding:3px 12px;border-radius:999px;font-size:12px;white-space:nowrap}',
      '.st-badge.draft{background:#fef3c7;color:#92400e}.st-badge.posted{background:#dcfce7;color:#166534}.st-badge.cancelled{background:#fee2e2;color:#991b1b}',
      '.st-prog{height:8px;background:#e2e8f0;border-radius:99px;overflow:hidden;min-width:90px}.st-prog i{display:block;height:100%;background:linear-gradient(90deg,#0f4c81,#2f80c4)}',
      '.st-num{direction:ltr;text-align:right;font-variant-numeric:tabular-nums}',
      '.st-pos{color:#15803d;font-weight:700}.st-neg{color:#c62828;font-weight:700}.st-zero{color:#64748b}',
      '.st-in{width:110px;text-align:center;font-size:15px;font-weight:700;padding:7px 8px;border:1.5px solid #cbd5e1;border-radius:10px;direction:ltr;font-family:inherit}',
      '.st-in:focus{outline:none;border-color:#0f4c81;box-shadow:0 0 0 3px rgba(15,76,129,.15)}',
      '.st-in.ok{background:#f0fdf4;border-color:#86efac}.st-in.var{background:#fffbeb;border-color:#fcd34d}',
      '.st-sel,.st-note{padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;font-family:inherit;font-size:12px;max-width:150px}',
      '.st-note{width:150px}',
      '.st-tbl{width:100%;border-collapse:separate;border-spacing:0;font-size:13px}',
      '.st-tbl th{position:sticky;top:0;background:#f1f5f9;color:#334155;padding:10px 8px;text-align:right;border-bottom:1px solid #e2e8f0;white-space:nowrap;z-index:1}',
      '.st-tbl td{padding:7px 8px;border-bottom:1px solid #eef2f7;vertical-align:middle}',
      '.st-tbl tr.stale td{background:#fff7ed}.st-tbl tr:hover td{background:#f8fafc}',
      '.st-wrap{max-height:62vh;overflow:auto;border:1px solid #e2e8f0;border-radius:12px}',
      '.st-save{font-size:12px;color:#64748b}.st-save.ok{color:#15803d}.st-save.err{color:#c62828}',
      '.st-warn{background:#fff7ed;border:1px solid #fdba74;color:#9a3412;border-radius:10px;padding:9px 12px;margin:0 0 12px;font-size:13px}',
      '.st-info{background:#eff6ff;border:1px solid #bfdbfe;color:#1e40af;border-radius:10px;padding:9px 12px;margin:0 0 12px;font-size:13px}',
      '.st-dlg{position:fixed;inset:0;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;z-index:9999;direction:rtl;padding:14px}',
      '.st-box{background:#fff;border-radius:18px;padding:20px;width:min(560px,100%);max-height:92vh;overflow:auto;box-shadow:0 30px 80px rgba(0,0,0,.35)}',
      '.st-box h3{margin:0 0 12px;color:#12304f}.st-f{margin-bottom:12px}.st-f label{display:block;font-size:12px;color:#475569;margin-bottom:4px;font-weight:600}',
      '.st-f input,.st-f select,.st-f textarea{width:100%;padding:9px 10px;border:1px solid #cbd5e1;border-radius:10px;font-family:inherit;font-size:14px;box-sizing:border-box}',
      '.st-seg{display:flex;gap:8px;flex-wrap:wrap}.st-seg label{display:flex;align-items:center;gap:6px;border:1px solid #cbd5e1;border-radius:10px;padding:7px 12px;cursor:pointer;font-size:13px;margin:0}',
      '.st-seg input{width:auto}.st-row{display:flex;gap:10px;justify-content:flex-end;margin-top:14px;flex-wrap:wrap}',
      '.st-toast{position:fixed;bottom:22px;left:50%;transform:translateX(-50%);background:#12304f;color:#fff;padding:10px 18px;border-radius:12px;z-index:10000;font-size:14px;box-shadow:0 10px 30px rgba(0,0,0,.3)}',
      '.st-toast.err{background:#b91c1c}',
      '.st-empty{text-align:center;color:#94a3b8;padding:34px 10px}',
      '.st-act{display:flex;gap:6px;flex-wrap:wrap}',
      '@media print{.st-noprint{display:none!important}}'
    ].join('');
    document.head.appendChild(s);
  }

  function toast(msg, err) {
    var t = document.createElement('div'); t.className = 'st-toast' + (err ? ' err' : ''); t.textContent = msg;
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, err ? 5200 : 2600);
  }
  function dialog(html) {
    var d = document.createElement('div'); d.className = 'st-dlg';
    d.innerHTML = '<div class="st-box">' + html + '</div>';
    d.addEventListener('mousedown', function (e) { if (e.target === d) d.remove(); });
    document.body.appendChild(d); return d;
  }
  var close = function (el) { var d = el.closest ? el.closest('.st-dlg') : null; if (d) d.remove(); };
  function call(method, path, body) { return window.api(method, path, body); }

  // ------------------------------------------------------------ اللوحة
  function ensurePanel() {
    css();
    var p = $('panel-stocktake');
    if (!p) {
      var anchor = $('panel-stockmoves');
      p = document.createElement('div'); p.className = 'panel'; p.id = 'panel-stocktake'; p.style.display = 'none';
      if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(p, anchor.nextSibling); else document.body.appendChild(p);
    }
    return p;
  }

  async function open() {
    var p = ensurePanel();
    if (S.cur && S.cur.status === 'draft') { p.innerHTML = '<div class="st-empty">جارٍ التحميل…</div>'; return view(S.cur.id); }
    p.innerHTML = '<div class="st-empty">جارٍ التحميل…</div>';
    try { S.list = await call('GET', '/api/stocktakes'); S.cur = null; renderList(); }
    catch (e) { p.innerHTML = '<div class="st-warn">تعذر تحميل الجرد: ' + esc(e.message) + '</div>'; }
  }

  // ------------------------------------------------------------ قائمة الجلسات
  function renderList() {
    var p = ensurePanel(), L = S.list;
    var open_ = L.filter(function (x) { return x.status === 'draft'; }).length;
    var posted = L.filter(function (x) { return x.status === 'posted'; });
    var sur = posted.reduce(function (a, x) { return a + x.surplus_value; }, 0), sho = posted.reduce(function (a, x) { return a + x.shortage_value; }, 0);
    var rows = L.length ? L.map(function (x) {
      var pc = x.items_total ? Math.round(x.items_counted * 100 / x.items_total) : 0, st = STATUS[x.status] || [x.status, x.status];
      return '<tr><td><b>' + esc(x.number) + '</b></td><td>' + esc(x.count_date) + '</td><td>' + esc(x.warehouse) + (x.blind ? ' <span title="جرد أعمى">🙈</span>' : '') + '</td>' +
        '<td><span class="st-badge ' + st[1] + '">' + st[0] + '</span></td>' +
        '<td><div class="st-prog"><i style="width:' + pc + '%"></i></div><small class="st-save">' + x.items_counted + ' / ' + x.items_total + '</small></td>' +
        '<td class="st-num st-pos">' + (x.status === 'posted' ? mf(x.surplus_value) : '—') + '</td><td class="st-num st-neg">' + (x.status === 'posted' ? mf(x.shortage_value) : '—') + '</td>' +
        '<td>' + esc(x.created_by || '') + '</td>' +
        '<td><div class="st-act"><button class="btn secondary" onclick="StockTake.view(' + x.id + ')">' + (x.status === 'draft' ? '✎ متابعة العدّ' : '👁 عرض') + '</button>' +
        (x.status === 'draft' ? '<button class="btn danger" onclick="StockTake.del(' + x.id + ')">🗑</button>' : '') + '</div></td></tr>';
    }).join('') : '<tr><td colspan="9" class="st-empty">لا توجد جلسات جرد بعد — ابدأ بإنشاء أول جلسة.</td></tr>';
    p.innerHTML = '<div class="st-head"><div><h2>📋 الجرد المخزني</h2><p>عدّ فعلي للمخزون ومطابقته بالنظام، مع ترحيل الفروقات تلقائياً (حركات مخزون + قيد).</p></div>' +
      '<button class="btn" onclick="StockTake.openNew()">＋ جلسة جرد جديدة</button></div>' +
      '<div class="st-kpis"><div class="st-kpi a"><small>جلسات جارية</small><b>' + open_ + '</b></div><div class="st-kpi b"><small>جلسات معتمدة</small><b>' + posted.length + '</b></div>' +
      '<div class="st-kpi g"><small>إجمالي الزيادات المعتمدة</small><b>' + mf(sur) + '</b></div><div class="st-kpi r"><small>إجمالي العجز المعتمد</small><b>' + mf(sho) + '</b></div></div>' +
      '<div class="st-card"><div class="st-wrap"><table class="st-tbl"><thead><tr><th>رقم الجرد</th><th>التاريخ</th><th>المستودع</th><th>الحالة</th><th>التقدم</th><th>زيادة (قيمة)</th><th>عجز (قيمة)</th><th>أنشأه</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  }

  // ------------------------------------------------------------ إنشاء جلسة
  async function openNew() {
    try {
      if (!S.wh) S.wh = await call('GET', '/api/warehouses');
      if (!S.cats) S.cats = await call('GET', '/api/categories').catch(function () { return []; });
    } catch (e) { return toast('تعذر تحميل المستودعات: ' + e.message, true); }
    var d = dialog('<h3>＋ جلسة جرد جديدة</h3>' +
      '<div class="st-f"><label>المستودع</label><select id="stWh">' + S.wh.filter(function (w) { return w.is_active !== false; }).map(function (w) { return '<option value="' + w.id + '">' + esc(w.code + ' — ' + w.name) + '</option>'; }).join('') + '</select></div>' +
      '<div class="st-f"><label>تاريخ الجرد</label><input type="date" id="stDate" value="' + today() + '"></div>' +
      '<div class="st-f"><label>نطاق الجرد</label><div class="st-seg"><label><input type="radio" name="stScope" value="all" checked> كل الأصناف</label><label><input type="radio" name="stScope" value="category"> تصنيف معيّن</label><label><input type="radio" name="stScope" value="selected"> أصناف محددة</label></div></div>' +
      '<div class="st-f" id="stCatBox" style="display:none"><label>التصنيف</label><select id="stCat"><option value="">— اختر —</option>' + (S.cats || []).map(function (c) { return '<option value="' + esc(c.code) + '">' + esc(c.name_ar || c.code) + '</option>'; }).join('') + '</select></div>' +
      '<div class="st-f" id="stSelBox" style="display:none"><label>أكواد الأصناف (كود في كل سطر أو مفصولة بفاصلة)</label><textarea id="stCodes" rows="3" placeholder="SKU-1046&#10;SKU-1047"></textarea></div>' +
      '<div class="st-f" id="stZeroBox"><label style="display:flex;gap:8px;align-items:center;font-weight:500"><input type="checkbox" id="stZero" style="width:auto"> تضمين الأصناف ذات الرصيد صفر (لاكتشاف بضاعة غير مسجلة)</label></div>' +
      '<div class="st-f"><label style="display:flex;gap:8px;align-items:center;font-weight:500"><input type="checkbox" id="stBlind" style="width:auto"> 🙈 جرد أعمى — إخفاء كميات النظام عن العادّ لضمان عدّ محايد</label></div>' +
      '<div class="st-f"><label>ملاحظات</label><input id="stNotes" placeholder="مثال: جرد نهاية الشهر"></div>' +
      '<div class="st-row"><button class="btn secondary" onclick="this.closest(\'.st-dlg\').remove()">إلغاء</button><button class="btn" id="stGo" onclick="StockTake.create(this)">إنشاء وبدء العدّ</button></div>');
    d.querySelectorAll('input[name=stScope]').forEach(function (r) {
      r.addEventListener('change', function () {
        var v = d.querySelector('input[name=stScope]:checked').value;
        $('stCatBox').style.display = v === 'category' ? '' : 'none'; $('stSelBox').style.display = v === 'selected' ? '' : 'none'; $('stZeroBox').style.display = v === 'all' ? '' : 'none';
      });
    });
  }

  async function create(btn) {
    var scope = document.querySelector('input[name=stScope]:checked').value;
    var body = {
      warehouse_id: Number($('stWh').value), count_date: $('stDate').value || today(), scope: scope,
      category_code: scope === 'category' ? ($('stCat').value || null) : null,
      item_codes: scope === 'selected' ? $('stCodes').value.split(/[\s,;،]+/).map(function (x) { return x.trim(); }).filter(Boolean) : [],
      include_zero: $('stZero').checked, blind: $('stBlind').checked, notes: $('stNotes').value.trim() || null
    };
    btn.disabled = true; btn.textContent = 'جارٍ الإنشاء…';
    try { var r = await call('POST', '/api/stocktakes', body); close(btn); toast('تم إنشاء ' + r.number); S.filter = 'all'; S.q = ''; view(r.id); }
    catch (e) { btn.disabled = false; btn.textContent = 'إنشاء وبدء العدّ'; toast(e.message, true); }
  }

  async function del(id) {
    if (!confirm('حذف مسودة الجرد نهائياً؟ لن يتأثر المخزون.')) return;
    try { await call('DELETE', '/api/stocktakes/' + id); toast('تم حذف المسودة'); S.cur = null; open(); } catch (e) { toast(e.message, true); }
  }

  // ------------------------------------------------------------ شاشة العدّ
  async function view(id, reveal) {
    var p = ensurePanel();
    S.reveal = !!reveal; S.dirty = {};
    try { S.cur = await call('GET', '/api/stocktakes/' + id + (reveal ? '?reveal=true' : '')); }
    catch (e) { toast(e.message, true); S.cur = null; return open(); }
    renderDetail();
  }

  function lineOf(id) { return S.cur.lines.filter(function (l) { return l.item_id === id; })[0]; }
  function calc(l) {
    if (S.cur.hidden || l.counted_qty == null || l.system_qty == null) { l.diff = null; l.diff_value = null; return; }
    l.diff = Math.round((l.counted_qty - l.system_qty) * 10000) / 10000; l.diff_value = Math.round(l.diff * l.unit_cost * 100) / 100;
  }
  function kinds(l) { return l.counted_qty == null ? 'new' : (l.diff == null ? 'cnt' : (Math.abs(l.diff) < 0.0001 ? 'ok' : 'var')); }
  function visible() {
    var q = S.q.trim().toLowerCase();
    return S.cur.lines.filter(function (l) {
      var k = kinds(l);
      if (S.filter === 'new' && k !== 'new') return false;
      if (S.filter === 'var' && k !== 'var') return false;
      if (S.filter === 'ok' && k !== 'ok') return false;
      if (S.filter === 'stale' && !l.stale) return false;
      return !q || (l.code + ' ' + l.name).toLowerCase().indexOf(q) >= 0;
    });
  }
  function stats() {
    var c = S.cur, L = c.lines, cnt = L.filter(function (l) { return l.counted_qty != null; }), v = c.hidden ? [] : cnt.filter(function (l) { return l.diff != null && Math.abs(l.diff) > 0.0001; });
    var sur = 0, sho = 0; v.forEach(function (l) { if (l.diff > 0) sur += l.diff_value; else sho -= l.diff_value; });
    if (c.status === 'posted') { sur = c.surplus_value; sho = c.shortage_value; }
    return { total: L.length, counted: cnt.length, vars: v.length, sur: sur, sho: sho, stale: L.filter(function (l) { return l.stale; }).length };
  }

  function rowHtml(l) {
    var c = S.cur, edit = c.status === 'draft', k = kinds(l), diff = l.diff;
    var dcls = diff == null ? 'st-zero' : (Math.abs(diff) < 0.0001 ? 'st-zero' : (diff > 0 ? 'st-pos' : 'st-neg'));
    return '<tr data-id="' + l.item_id + '" class="' + (l.stale ? 'stale' : '') + '"><td><b>' + esc(l.code) + '</b></td><td>' + esc(l.name) + '</td><td>' + esc(l.unit || '') + '</td>' +
      (c.hidden ? '' : '<td class="st-num">' + nf(l.system_qty) + (l.stale ? ' <span title="تغيّر رصيد النظام منذ اللقطة — الرصيد الحالي ' + nf(l.current_qty) + '">⚠</span>' : '') + '</td>') +
      '<td>' + (edit ? '<input class="st-in ' + (k === 'ok' ? 'ok' : k === 'var' ? 'var' : '') + '" type="number" step="any" min="0" inputmode="decimal" data-id="' + l.item_id + '" value="' + (l.counted_qty == null ? '' : l.counted_qty) + '" placeholder="—">'
        : '<b class="st-num">' + (l.counted_qty == null ? '<span class="st-zero">لم يُعدّ</span>' : nf(l.counted_qty)) + '</b>') + '</td>' +
      (c.hidden ? '' : '<td class="st-num ' + dcls + '" data-d="diff">' + (diff == null ? '' : (diff > 0 ? '+' : '') + nf(diff)) + '</td>' +
        '<td class="st-num" data-d="cost">' + mf(l.unit_cost) + '</td><td class="st-num ' + dcls + '" data-d="val">' + (l.diff_value == null ? '' : mf(l.diff_value)) + '</td>') +
      '<td data-d="reason">' + reasonCell(l, edit) + '</td></tr>';
  }
  function reasonCell(l, edit) {
    var need = l.diff != null && Math.abs(l.diff) > 0.0001;
    if (!edit) return esc((l.reason || '') + (l.notes ? ' — ' + l.notes : ''));
    if (!need && !l.reason) return '';
    return '<select class="st-sel" data-r="' + l.item_id + '"><option value="">السبب…</option>' + REASONS.map(function (r) { return '<option' + (l.reason === r ? ' selected' : '') + '>' + r + '</option>'; }).join('') + '</select> ' +
      '<input class="st-note" data-n="' + l.item_id + '" placeholder="ملاحظة" value="' + esc(l.notes || '') + '">';
  }

  function renderDetail() {
    var p = ensurePanel(), c = S.cur, edit = c.status === 'draft', st = STATUS[c.status] || [c.status, c.status], s = stats();
    var net = s.sur - s.sho;
    p.innerHTML = '<div class="st-head"><div><button class="btn secondary" onclick="StockTake.back()">→ رجوع</button> &nbsp;<b style="font-size:20px;color:#12304f">' + esc(c.number) + '</b> <span class="st-badge ' + st[1] + '">' + st[0] + '</span>' +
      (c.blind ? ' <span class="st-badge draft">🙈 جرد أعمى</span>' : '') +
      '<p>' + esc(c.warehouse) + ' · ' + esc(c.count_date) + (c.notes ? ' · ' + esc(c.notes) : '') + (c.posted_by ? ' · اعتمده ' + esc(c.posted_by) : '') + '</p></div>' +
      '<div class="st-act st-noprint">' + (edit ? '<button class="btn secondary" onclick="StockTake.refresh()">⟳ تحديث كميات النظام</button>' : '') +
      '<button class="btn secondary" onclick="StockTake.printSheet()">🖨 ورقة العدّ</button><button class="btn secondary" onclick="StockTake.exportCsv()">⬇ تصدير</button>' +
      (edit && c.hidden ? '<button class="btn secondary" onclick="StockTake.view(' + c.id + ',true)">👁 كشف الكميات (للمراجع)</button>' : '') +
      (edit ? '<button class="btn" onclick="StockTake.approve()">✔ مراجعة واعتماد</button>' : '') +
      (c.status === 'posted' ? '<button class="btn danger" onclick="StockTake.cancel()">↩ إلغاء الجرد</button>' : '') + '</div></div>' +
      (c.hidden ? '<div class="st-info">🙈 هذا جرد أعمى: كميات النظام والفروقات مخفية أثناء العدّ. يظهرها المراجع صاحب صلاحية الاعتماد.</div>' : '') +
      '<div class="st-kpis" id="stKpis"></div>' +
      '<div class="st-card"><div class="st-bar st-noprint"><span id="stChips" style="display:contents"></span>' +
      '<span style="flex:1"></span>' + (edit ? '<span class="st-save" id="stSave"></span>' : '') +
      (edit ? '<input list="stItemsDl" id="stAdd" placeholder="＋ أضف صنفاً (كود)" style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:10px;font-family:inherit"><datalist id="stItemsDl">' + (typeof items !== 'undefined' && Array.isArray(items) ? items : []).slice(0, 3000).map(function (i) { return '<option value="' + esc(i.code) + '">' + esc(i.name) + '</option>'; }).join('') + '</datalist><button class="btn secondary" onclick="StockTake.addItem()">إضافة</button>' : '') +
      '<input type="search" id="stQ" placeholder="بحث بالكود أو الاسم" value="' + esc(S.q) + '" style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:10px;min-width:200px;font-family:inherit"></div>' +
      '<div class="st-wrap"><table class="st-tbl"><thead><tr><th>الكود</th><th>الصنف</th><th>الوحدة</th>' + (c.hidden ? '' : '<th>رصيد النظام</th>') + '<th>الكمية الفعلية</th>' +
      (c.hidden ? '' : '<th>الفرق</th><th>التكلفة</th><th>قيمة الفرق</th>') + '<th>' + (edit ? 'سبب الفرق' : 'السبب') + '</th></tr></thead><tbody id="stBody"></tbody></table></div></div>';
    fillBody(); fillKpis();
    $('stQ').addEventListener('input', function (e) { S.q = e.target.value; fillBody(); });
    if (edit) bindBody();
  }

  function fillChips() {
    var s = stats(), c = S.cur, el = $('stChips'); if (!el) return;
    var chips = [['all', 'الكل (' + s.total + ')'], ['new', 'لم يُعدّ (' + (s.total - s.counted) + ')']].concat(c.hidden ? [] : [['var', 'فروقات (' + s.vars + ')'], ['ok', 'مطابق (' + (s.counted - s.vars) + ')'], ['stale', 'تغيّر الرصيد (' + s.stale + ')']]);
    el.innerHTML = chips.map(function (x) { return '<button class="st-chip ' + (S.filter === x[0] ? 'on' : '') + '" onclick="StockTake.setFilter(\'' + x[0] + '\')">' + x[1] + '</button>'; }).join('');
  }
  function fillKpis() {
    fillChips();
    var s = stats(), c = S.cur, el = $('stKpis'); if (!el) return;
    var net = s.sur - s.sho, pc = s.total ? Math.round(s.counted * 100 / s.total) : 0;
    el.innerHTML = '<div class="st-kpi b"><small>التقدم</small><b>' + s.counted + ' / ' + s.total + '</b><div class="st-prog" style="margin-top:6px"><i style="width:' + pc + '%"></i></div></div>' +
      (c.hidden ? '' : '<div class="st-kpi a"><small>أصناف بها فروقات</small><b>' + s.vars + '</b></div><div class="st-kpi g"><small>قيمة الزيادة</small><b>' + mf(s.sur) + '</b></div><div class="st-kpi r"><small>قيمة العجز</small><b>' + mf(s.sho) + '</b></div>' +
        '<div class="st-kpi ' + (net < 0 ? 'r' : 'g') + '"><small>صافي الأثر على المخزون</small><b>' + (net > 0 ? '+' : '') + mf(net) + '</b></div>');
  }
  function fillBody() {
    var b = $('stBody'); if (!b) return; var v = visible();
    b.innerHTML = v.length ? v.map(rowHtml).join('') : '<tr><td colspan="9" class="st-empty">لا توجد أصناف مطابقة</td></tr>';
    if (S.cur.status === 'draft') bindBody();
  }
  function bindBody() {
    var b = $('stBody'); if (!b || b.__b) return; b.__b = true;
    b.addEventListener('input', function (e) {
      var t = e.target, id = Number(t.dataset.id || t.dataset.r || t.dataset.n); if (!id) return;
      var l = lineOf(id);
      if (t.classList.contains('st-in')) { l.counted_qty = t.value === '' ? null : Math.max(0, Number(t.value)); calc(l); refreshRow(l, t); }
      else if (t.dataset.r) l.reason = t.value || null; else if (t.dataset.n) l.notes = t.value || null;
      S.dirty[id] = true; queueSave(); fillKpis();
    });
    b.addEventListener('keydown', function (e) {
      if (!e.target.classList.contains('st-in')) return;
      var k = e.key; if (k !== 'Enter' && k !== 'ArrowDown' && k !== 'ArrowUp') return; e.preventDefault();
      var all = Array.prototype.slice.call(b.querySelectorAll('.st-in')), i = all.indexOf(e.target), n = all[k === 'ArrowUp' ? i - 1 : i + 1];
      if (n) { n.focus(); n.select(); }
    });
    b.addEventListener('focusin', function (e) { if (e.target.classList.contains('st-in')) e.target.select(); });
  }
  function refreshRow(l, input) {
    var tr = input.closest('tr'), d = l.diff, cls = d == null || Math.abs(d) < 0.0001 ? 'st-zero' : (d > 0 ? 'st-pos' : 'st-neg'), k = kinds(l);
    input.className = 'st-in ' + (k === 'ok' ? 'ok' : k === 'var' ? 'var' : '');
    ['diff', 'val'].forEach(function (n) {
      var td = tr.querySelector('[data-d=' + n + ']'); if (!td) return;
      td.className = 'st-num ' + cls; td.textContent = d == null ? '' : (n === 'diff' ? (d > 0 ? '+' : '') + nf(d) : mf(l.diff_value));
    });
    var rc = tr.querySelector('[data-d=reason]'); if (rc) {
      var had = rc.querySelector('select'), need = d != null && Math.abs(d) > 0.0001;
      if (need && !had) rc.innerHTML = reasonCell(l, true); else if (!need && had && !l.reason) rc.innerHTML = '';
    }
  }

  function queueSave() { var s = $('stSave'); if (s) { s.className = 'st-save'; s.textContent = 'تعديلات غير محفوظة…'; } clearTimeout(S.timer); S.timer = setTimeout(flush, 800); }
  async function flush() {
    clearTimeout(S.timer); var ids = Object.keys(S.dirty); if (!ids.length || !S.cur || S.cur.status !== 'draft') return true;
    var lines = ids.map(function (i) { var l = lineOf(Number(i)); return { item_id: l.item_id, counted_qty: l.counted_qty, reason: l.reason || null, notes: l.notes || null }; });
    var sv = $('stSave'); if (sv) { sv.className = 'st-save'; sv.textContent = 'جارٍ الحفظ…'; }
    try { await call('PUT', '/api/stocktakes/' + S.cur.id + '/lines', { lines: lines }); ids.forEach(function (i) { delete S.dirty[i]; }); sv = $('stSave'); if (sv) { sv.className = 'st-save ok'; sv.textContent = '✓ تم الحفظ'; } return true; }
    catch (e) { sv = $('stSave'); if (sv) { sv.className = 'st-save err'; sv.textContent = 'تعذر الحفظ: ' + e.message; } return false; }
  }

  function setFilter(f) { S.filter = f; renderDetail(); }
  async function back() { if (S.cur && S.cur.status === 'draft' && !(await flush())) { if (!confirm('تعذر حفظ آخر التعديلات. المتابعة دون حفظ؟')) return; } S.cur = null; open(); }
  async function addItem() {
    var code = ($('stAdd').value || '').trim(); if (!code) return;
    try { await flush(); await call('POST', '/api/stocktakes/' + S.cur.id + '/add-item', { code: code }); toast('أُضيف الصنف'); view(S.cur.id, S.reveal); } catch (e) { toast(e.message, true); }
  }
  async function refresh() {
    if (!confirm('تحديث كميات النظام يعيد التقاط الأرصدة والتكلفة الحالية لكل الأصناف (الكميات المعدودة تبقى). المتابعة؟')) return;
    try { await flush(); var r = await call('POST', '/api/stocktakes/' + S.cur.id + '/refresh'); toast('حُدّث ' + r.updated + ' صنفاً'); view(S.cur.id, S.reveal); } catch (e) { toast(e.message, true); }
  }

  // ------------------------------------------------------------ الاعتماد والإلغاء
  async function approve() {
    if (!(await flush())) return toast('تعذر حفظ التعديلات — حاول مجدداً', true);
    var c = await call('GET', '/api/stocktakes/' + S.cur.id + '?reveal=true').catch(function () { return null; }); if (!c) return;
    if (c.hidden) return toast('الاعتماد يتطلب صلاحية «اعتماد» لكشف الفروقات', true);
    S.cur = c; var s = stats(), un = s.total - s.counted;
    var top = c.lines.filter(function (l) { return l.counted_qty != null && l.diff != null && Math.abs(l.diff) > 0.0001; }).sort(function (a, b) { return Math.abs(b.diff_value) - Math.abs(a.diff_value); }).slice(0, 8);
    var d = dialog('<h3>✔ مراجعة واعتماد الجرد ' + esc(c.number) + '</h3>' +
      '<div class="st-kpis" style="grid-template-columns:repeat(2,1fr)"><div class="st-kpi g"><small>زيادة</small><b>' + mf(s.sur) + '</b></div><div class="st-kpi r"><small>عجز</small><b>' + mf(s.sho) + '</b></div></div>' +
      '<p style="margin:0 0 8px;font-size:13px;color:#475569">' + s.counted + ' صنف معدود، منها <b>' + s.vars + '</b> بفرق.</p>' +
      (un ? '<div class="st-warn">⚠ ' + un + ' صنف لم يُعدّ — سيُتجاهل ولن يُصفَّر رصيده.</div>' : '') +
      (s.stale ? '<div class="st-warn">⚠ تغيّر رصيد النظام لـ ' + s.stale + ' صنف منذ اللقطة (حركات أثناء العدّ). يُنصح بتحديث الكميات أولاً.</div>' : '') +
      (top.length ? '<table class="st-tbl"><thead><tr><th>الصنف</th><th>الفرق</th><th>القيمة</th></tr></thead><tbody>' + top.map(function (l) { return '<tr><td>' + esc(l.code + ' — ' + l.name) + '</td><td class="st-num ' + (l.diff > 0 ? 'st-pos' : 'st-neg') + '">' + (l.diff > 0 ? '+' : '') + nf(l.diff) + '</td><td class="st-num">' + mf(l.diff_value) + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="st-zero">لا توجد فروقات — سيُعتمد الجرد دون حركات.</p>') +
      '<p style="font-size:12px;color:#64748b;margin-top:10px">عند الاعتماد: تُسجَّل حركات «جرد» في كارت كل صنف، ويُنشأ قيد (مخزون ↔ فروقات جرد 52) بمتوسط التكلفة الحالي دون تغيير المتوسط.</p>' +
      '<div class="st-row"><button class="btn secondary" onclick="this.closest(\'.st-dlg\').remove()">رجوع</button><button class="btn" id="stOk" onclick="StockTake.doApprove(this,false)">اعتماد وترحيل</button></div>');
  }
  async function doApprove(btn, confirmStale) {
    btn.disabled = true; btn.textContent = 'جارٍ الترحيل…';
    try { await call('POST', '/api/stocktakes/' + S.cur.id + '/approve', { confirm_stale: !!confirmStale }); close(btn); toast('تم اعتماد الجرد وترحيل الفروقات'); view(S.cur.id); }
    catch (e) {
      btn.disabled = false; btn.textContent = 'اعتماد وترحيل';
      if (/تغيّر رصيد النظام/.test(e.message)) {
        var box = btn.closest('.st-box'); var w = document.createElement('div'); w.className = 'st-warn'; w.textContent = e.message; box.insertBefore(w, box.querySelector('.st-row'));
        btn.textContent = 'تأكيد الاعتماد رغم التغيّر'; btn.onclick = function () { doApprove(btn, true); };
      } else toast(e.message, true);
    }
  }
  async function cancel() {
    if (!confirm('إلغاء الجرد ' + S.cur.number + '؟ سيُعكس أثره على المخزون ويُلغى قيده، ويبقى المستند بحالة «ملغى».')) return;
    try { await call('POST', '/api/stocktakes/' + S.cur.id + '/cancel'); toast('تم إلغاء الجرد'); view(S.cur.id); } catch (e) { toast(e.message, true); }
  }

  // ------------------------------------------------------------ طباعة وتصدير
  function printSheet() {
    if (window.PrintEngine && S.cur) return PrintEngine.print('stocktake', S.cur.id);
    var c = S.cur, w = window.open('', '_blank'); if (!w) return toast('اسمح بالنوافذ المنبثقة للطباعة', true);
    var show = !c.hidden;
    w.document.write('<!doctype html><html dir="rtl" lang="ar"><meta charset="utf-8"><title>ورقة جرد ' + esc(c.number) + '</title><style>body{font-family:Cairo,Tahoma,Arial;margin:18px;color:#111}h2{margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:12px;font-size:13px}th,td{border:1px solid #444;padding:6px 8px;text-align:right}th{background:#eee}.box{width:90px}.m{color:#444;font-size:12px}</style>' +
      '<h2>ورقة جرد مخزني — ' + esc(c.number) + '</h2><div class="m">المستودع: ' + esc(c.warehouse) + ' · التاريخ: ' + esc(c.count_date) + ' · عدد الأصناف: ' + c.lines.length + '</div>' +
      '<table><thead><tr><th>#</th><th>الكود</th><th>الصنف</th><th>الوحدة</th>' + (show ? '<th>رصيد النظام</th>' : '') + '<th class="box">الكمية الفعلية</th><th>ملاحظات</th></tr></thead><tbody>' +
      c.lines.map(function (l, i) { return '<tr><td>' + (i + 1) + '</td><td>' + esc(l.code) + '</td><td>' + esc(l.name) + '</td><td>' + esc(l.unit || '') + '</td>' + (show ? '<td>' + nf(l.system_qty) + '</td>' : '') + '<td>' + (l.counted_qty == null ? '' : nf(l.counted_qty)) + '</td><td></td></tr>'; }).join('') +
      '</tbody></table><p class="m" style="margin-top:30px">العادّ: ____________ &nbsp;&nbsp; المراجع: ____________ &nbsp;&nbsp; أمين المخزن: ____________</p><script>window.onload=function(){window.print()}<\/script></html>');
    w.document.close();
  }
  function exportCsv() {
    var c = S.cur, head = ['الكود', 'الصنف', 'الوحدة'].concat(c.hidden ? [] : ['رصيد النظام']).concat(['الكمية الفعلية']).concat(c.hidden ? [] : ['الفرق', 'التكلفة', 'قيمة الفرق']).concat(['السبب', 'ملاحظات']);
    var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var rows = c.lines.map(function (l) { return [l.code, l.name, l.unit].concat(c.hidden ? [] : [l.system_qty]).concat([l.counted_qty]).concat(c.hidden ? [] : [l.diff, l.unit_cost, l.diff_value]).concat([l.reason, l.notes]); });
    var csv = '﻿' + [head].concat(rows).map(function (r) { return r.map(q).join(','); }).join('\r\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = 'stocktake-' + c.number + '.csv'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1500);
  }

  // ------------------------------------------------------------ ربط التبويب
  function hook() {
    var f = window.activateTab;
    if (typeof f === 'function' && !f.__st) {
      window.activateTab = function (t) { var r = f.apply(this, arguments); if (t === 'stocktake') setTimeout(open, 30); return r; };
      window.activateTab.__st = true;
    }
    ensurePanel();
  }
  window.addEventListener('beforeunload', function (e) { if (Object.keys(S.dirty).length) { e.preventDefault(); e.returnValue = ''; } });
  window.StockTake = { open: open, openNew: openNew, create: create, view: view, del: del, back: back, setFilter: setFilter, addItem: addItem, refresh: refresh,
    approve: approve, doApprove: doApprove, cancel: cancel, printSheet: printSheet, exportCsv: exportCsv };
  ensurePanel();   // يُنشأ فوراً حتى يعمل الفتح المباشر بالرابط (#/stocktake)
  document.addEventListener('DOMContentLoaded', function () { ensurePanel(); setTimeout(hook, 500); });
  if (document.readyState !== 'loading') setTimeout(hook, 500);
})();
