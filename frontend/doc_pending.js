/* ===== LEGEND D — الصفحة الرئيسية: «بانتظار إجرائك» (v1) =====
   تعرض ما يحتاج متابعة في دورة المشتريات، محسوبًا في الخادم:
   أوامر بانتظار الاعتماد، معتمدة لم تُستلم (والمتأخر منها)، مستلمة جزئيًا، استلامات بانتظار الفوترة،
   فواتير متأخرة/قريبة الاستحقاق/غير مطابقة بفاتورة المورد، عروض أسعار بلا أمر، طلبات شراء بلا عرض.
   كل بند يفتح مستنده، وبجانبه زر «المسار»، ويمكن اعتماد الأمر من هنا لمن يملك الصلاحية. */
(function () {
  'use strict';
  var SEV = { alert: ['#fef2f2', '#b91c1c', '#fecaca'], warn: ['#fffbeb', '#b45309', '#fde68a'], action: ['#eff6ff', '#1d4ed8', '#bfdbfe'], info: ['#f8fafc', '#475569', '#e2e8f0'] };
  var open = {};                                   // المجموعات الموسّعة
  var canApprove = false, loading = false, lastData = null;

  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (m) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]; }); };
  var money = function (n) { return isFinite(n) ? Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'; };
  var suppliers = function () { try { return (0, eval)("typeof suppliers!=='undefined'?suppliers:[]"); } catch (e) { return []; } };
  var supName = function (c) { var s = suppliers().filter(function (x) { return x.code === c; })[0]; return s ? s.name : c; };

  function panel() {
    var p = document.getElementById('panel-home'); if (p) return p;
    var anchor = document.getElementById('panel-tree'); if (!anchor) return null;
    anchor.insertAdjacentHTML('beforebegin', '<div class="panel" id="panel-home" style="display:none"></div>');
    return document.getElementById('panel-home');
  }

  function itemHtml(g, it) {
    var meta = [];
    if (it.label) meta.push(esc(g.target === 'po' || g.target === 'inv' ? supName(it.label) : it.label));
    if (it.days_overdue) meta.push('<b style="color:#b91c1c">متأخرة ' + it.days_overdue + ' يوم</b>');
    else if (it.days_left != null) meta.push('تستحق بعد ' + it.days_left + ' يوم');
    else if (it.late) meta.push('<b style="color:#b45309">متأخر ' + it.age_days + ' يوم</b>');
    else if (it.age_days) meta.push('منذ ' + it.age_days + ' يوم');
    if (it.replies) meta.push(it.replies + ' رد وارد');
    var amount = it.amount != null ? '<span class="hp-amt">' + money(it.amount) + '</span>' : '';
    var approve = g.key === 'po_draft' && canApprove ? '<button type="button" class="hp-btn hp-ok" onclick="HomePending.approve(\'' + esc(it.number) + '\')">اعتماد</button>' : '';
    return '<div class="hp-item"><a href="#" class="hp-num" onclick="DocTrace.go(\'' + it.type + '\',\'' + esc(it.number) + '\');return false">' + esc(it.number) + '</a>'
      + '<span class="hp-meta">' + meta.join(' · ') + '</span>' + amount + approve
      + '<button type="button" class="hp-btn" title="مسار المستند" onclick="DocTrace.open(\'' + it.type + '\',\'' + esc(it.number) + '\')">مسار</button></div>';
  }

  function render(data) {
    var p = panel(); if (!p) return;
    var groups = (data.groups || []).filter(function (g) { return g.count > 0; });
    var cards = groups.map(function (g) {
      var c = SEV[g.severity] || SEV.action, expanded = !!open[g.key], shown = expanded ? g.items : g.items.slice(0, 4);
      return '<div class="hp-card" style="border-color:' + c[2] + '"><div class="hp-head" style="background:' + c[0] + ';color:' + c[1] + '"><div><b>' + esc(g.title) + '</b><small>' + esc(g.hint || '') + '</small></div><span class="hp-count" style="background:' + c[1] + '">' + g.count + '</span></div>'
        + '<div class="hp-list">' + shown.map(function (it) { return itemHtml(g, it); }).join('') + '</div>'
        + (g.count > 4 ? '<button type="button" class="hp-more" onclick="HomePending.toggle(\'' + g.key + '\')">' + (expanded ? 'عرض أقل' : 'عرض الكل (' + g.count + ')') + '</button>' : '') + '</div>';
    }).join('');
    p.innerHTML = '<div class="formcard hp-wrap"><div class="hp-top"><div><h2>بانتظار إجرائك</h2><small>دورة المشتريات — آخر تحديث ' + esc(data.generated || '') + '</small></div>'
      + '<button type="button" class="btn secondary" onclick="HomePending.refresh()">تحديث</button></div>'
      + (cards ? '<div class="hp-grid">' + cards + '</div>' : '<div class="hp-empty">✅ لا يوجد شيء معلّق في دورة المشتريات.</div>') + '</div>';
  }

  async function refresh() {
    var p = panel(); if (!p || loading || typeof window.api !== 'function') return; loading = true;
    if (!p.innerHTML.trim()) p.innerHTML = '<div class="formcard hp-wrap"><div class="hp-empty">⏳ جارٍ التحميل…</div></div>';
    try {
      try { var pol = await api('GET', '/api/grn/policy'); canApprove = !!pol.can_approve_exceptions; } catch (e) { }
      lastData = await api('GET', '/api/purchase-docs/pending/summary'); render(lastData);
    } catch (e) { p.innerHTML = '<div class="formcard hp-wrap"><div class="hp-empty">تعذّر تحميل المتابعة: ' + esc(e.message) + '</div></div>'; }
    finally { loading = false; }
  }
  async function approve(num) {
    if (!confirm('اعتماد أمر الشراء ' + num + '؟')) return;
    try { await api('POST', '/api/purchase-orders/' + encodeURIComponent(num) + '/approve'); } catch (e) { alert('تعذّر الاعتماد: ' + e.message); return; }
    refresh();
  }
  function show() { var p = panel(); if (!p) return; document.querySelectorAll('.panel').forEach(function (x) { if (x !== p) { x.classList.remove('active'); x.style.display = 'none'; } }); p.classList.add('active'); p.style.display = 'block'; refresh(); }

  var css = document.createElement('style');
  css.textContent = '.hp-wrap{padding:18px 22px}.hp-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px}.hp-top h2{margin:0;font-size:21px;color:#0f2748}.hp-top small{color:#64748b}'
    + '.hp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:14px}.hp-card{border:1px solid;border-radius:14px;overflow:hidden;background:#fff}'
    + '.hp-head{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 14px}.hp-head small{display:block;font-weight:500;opacity:.85;margin-top:2px;font-size:12px}.hp-count{color:#fff;border-radius:999px;min-width:28px;text-align:center;padding:2px 9px;font-weight:700;font-size:13px}'
    + '.hp-list{padding:6px 10px}.hp-item{display:flex;align-items:center;gap:8px;padding:7px 4px;border-bottom:1px solid #f1f5f9;font-size:13px}.hp-item:last-child{border-bottom:0}.hp-num{font-weight:700;color:#0f3768;text-decoration:none}.hp-num:hover{text-decoration:underline}'
    + '.hp-meta{flex:1;color:#64748b;font-size:12px}.hp-amt{font-weight:600;color:#0f2748;font-size:12.5px}.hp-btn{height:26px;padding:0 10px;border:1px solid #d3dcea;border-radius:8px;background:#fff;color:#1e3a5f;font:600 11.5px inherit;font-family:inherit;cursor:pointer}.hp-btn:hover{background:#f0f5fc}.hp-ok{background:#16a34a;border-color:#16a34a;color:#fff}.hp-ok:hover{background:#15803d}'
    + '.hp-more{width:100%;border:0;border-top:1px solid #f1f5f9;background:#fafbfc;padding:8px;color:#1d4ed8;font:600 12.5px inherit;font-family:inherit;cursor:pointer}.hp-empty{padding:40px;text-align:center;color:#166534;font-weight:600;background:#f0fdf4;border-radius:12px}';
  document.head.appendChild(css);

  function hook() {
    var f = window.activateTab;
    if (typeof f === 'function' && !f.__home) {
      window.activateTab = function (t) { var r = f.apply(this, arguments); if (t === 'home') show(); return r; };
      window.activateTab.__home = true;
    }
    var any = Array.prototype.some.call(document.querySelectorAll('.panel'), function (x) { return x.id !== 'panel-home' && x.style.display === 'block'; });
    if (!any) show();                                  // أول دخول: الصفحة الرئيسية
  }
  document.addEventListener('DOMContentLoaded', function () { setTimeout(hook, 900); });
  if (document.readyState !== 'loading') setTimeout(hook, 900);
  window.HomePending = { refresh: refresh, approve: approve, show: show, toggle: function (k) { open[k] = !open[k]; if (lastData) render(lastData); } };
})();
