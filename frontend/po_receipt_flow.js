/* ===== LEGEND D — أمر الشراء ← الاستلام (v1) =====
   1) شريط حالة أمر الشراء في شاشة PO: اعتماد + تحويل إلى استلام.
   2) شاشة الاستلام عند اختيار أمر شراء:
      - المورد والأصناف والتكلفة مقفلة (من الأمر)، والكمية المستلمة فقط قابلة للتعديل.
      - أعمدة: المطلوب / سبق استلامه / المتبقي.
      - زيادة عن المتبقي، أو صنف خارج الأمر: ملاحظة واضحة + تتطلب صلاحية «اعتماد المشتريات» + سبب مكتوب.
      - الخادم هو من يفرض القواعد؛ الواجهة تعرضها وتمنع الخطأ مبكرًا فقط. */
(function () {
  'use strict';
  var EPS = 1e-6;
  var STATUS = { draft: ['مسودة', '#64748b'], approved: ['معتمد', '#15803d'], partial: ['مستلم جزئيًا', '#c2410c'], received: ['مستلم بالكامل', '#1d4ed8'] };
  var policy = { over_receipt_max_pct: 10, can_approve_exceptions: false };
  var mode = null; // { po, rows:[...] } عند الاستلام على أمر
  var serverPOs = [];

  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (m) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]; }); };
  var num = function (v) { var n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) ? n : 0; };
  var fmt = function (n, d) { return isFinite(n) ? Number(n).toLocaleString('en-US', { maximumFractionDigits: d == null ? 2 : d }) : '-'; };
  var g = function (name) { try { return (0, eval)('typeof ' + name + "!=='undefined'?" + name + ':null'); } catch (e) { return null; } };
  var items = function () { return g('items') || []; };
  var supplierName = function (code) { var s = (g('suppliers') || []).find(function (x) { return x.code === code; }); return s ? (s.trade_name || s.name || code) : code; };
  var unitsOf = function (it) { try { return window.getTemplateUnitsForItem(it) || []; } catch (e) { return []; } };
  var factorOf = function (it, u) { try { var f = Number(window.getItemUnitFactor(it, u)); return f > 0 ? f : 1; } catch (e) { return 1; } };

  /* أنسب وحدة للعرض: أكبر وحدة تقسم الكمية بدون كسور (مثلاً 2000 حبة = 20 كرتون) */
  function bestUnit(it, qtyBase, line) {
    if (line && line.entry_unit && Number(line.entry_factor) > 1 && factorOf(it, line.entry_unit) === Number(line.entry_factor))
      return { value: line.entry_unit, label: line.entry_unit, f: Number(line.entry_factor) };   // الوحدة التي أُدخل بها السطر
    var us = unitsOf(it).map(function (u) { return { value: u.value, label: u.label || u.value, f: factorOf(it, u.value) }; });
    if (!us.length) return { value: (it && it.unit) || '', label: (it && it.unit) || '', f: 1 };
    us.sort(function (a, b) { return b.f - a.f; });
    var pick = us.find(function (u) { return u.f > 1 && qtyBase >= u.f - EPS && Math.abs(qtyBase / u.f - Math.round(qtyBase / u.f)) < 1e-6; });
    return pick || us[us.length - 1];
  }

  async function loadPolicy() { try { var p = await api('GET', '/api/grn/policy'); policy = { over_receipt_max_pct: p.over_receipt_max_pct, can_approve_exceptions: !!p.can_approve_exceptions }; } catch (e) { } }
  async function loadPOs() {
    try { serverPOs = await api('GET', '/api/purchase-orders'); var arr = g('purchaseOrders'); if (Array.isArray(arr)) { arr.length = 0; serverPOs.forEach(function (p) { arr.push(p); }); } } catch (e) { }
    return serverPOs;
  }

  /* ================= 1) شريط أمر الشراء ================= */
  var currentPo = '';
  function barEl() {
    var b = document.getElementById('poServerBar'); if (b) return b;
    var box = document.getElementById('poEditorBox'); if (!box) return null;
    box.insertAdjacentHTML('beforebegin', '<div class="formcard po-flow-card" id="poServerBar" style="margin-top:14px"></div>');
    return document.getElementById('poServerBar');
  }
  async function renderBar() {
    var b = barEl(); if (!b) return;
    if (!currentPo) { b.innerHTML = ''; return; }
    b.innerHTML = '<div class="po-flow-line">⏳ جارٍ تحميل حالة الأمر…</div>';
    await Promise.all([loadPOs(), loadPolicy()]);
    var po = serverPOs.find(function (p) { return p.po_number === currentPo; });
    if (!po) { b.innerHTML = '<div class="po-flow-line"><b>' + esc(currentPo) + '</b> أمر محلي فقط (غير محفوظ في الخادم)، ولا يمكن اعتماده أو الاستلام عليه. أنشئ أمرًا جديدًا من طلب عرض السعر.</div>'; return; }
    var st = STATUS[po.status] || [po.status, '#64748b'];
    var rows = (po.lines || []).map(function (l) {
      var it = items().find(function (i) { return i.id === l.item_id; });
      var rem = Math.max(0, l.qty - (l.received_qty || 0)); var bu = it ? bestUnit(it, l.qty, l) : { f: 1, label: '' };
      var q = function (v) { return fmt(v / bu.f, 3) + ' ' + esc(bu.label); };
      return '<tr><td>' + esc(it ? it.name : l.item_id) + '</td><td>' + q(l.qty) + '</td><td>' + q(l.received_qty || 0) + '</td><td>' + q(rem) + '</td></tr>';
    }).join('');
    var act = '<button class="btn secondary" onclick="DocTrace.open(\'po\',\'' + esc(po.po_number) + '\')">🔗 مسار المستند</button> ';
    if (po.status === 'draft') act += policy.can_approve_exceptions ? '<button class="btn" onclick="poFlowApprove()">✅ اعتماد أمر الشراء</button>' : '<span class="po-flow-hint">بانتظار اعتماد من صاحب صلاحية «اعتماد» على المشتريات.</span>';
    else if (po.status === 'approved' || po.status === 'partial') act += '<button class="btn" onclick="poFlowReceive(\'' + esc(po.po_number) + '\')">📦 تحويل إلى استلام</button>';
    b.innerHTML = '<div class="po-flow-line"><div><b>' + esc(po.po_number) + '</b> · ' + esc(supplierName(po.supplier_code)) + ' <span class="po-flow-badge" style="background:' + st[1] + '">' + st[0] + '</span>' + (po.approved_by ? ' <small>اعتمده: ' + esc(po.approved_by) + '</small>' : '') + '</div><div>' + act + '</div></div>'
      + '<div class="scrollx"><table class="grid"><thead><tr><th>الصنف</th><th>المطلوب</th><th>المستلم</th><th>المتبقي</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }
  window.poFlowApprove = async function () {
    if (!confirm('اعتماد أمر الشراء ' + currentPo + '؟ بعد الاعتماد يمكن الاستلام عليه.')) return;
    try { await api('POST', '/api/purchase-orders/' + encodeURIComponent(currentPo) + '/approve'); } catch (e) { alert('تعذّر الاعتماد: ' + e.message); return; }
    renderBar(); refreshGrnPoUi();
  };
  window.poFlowReceive = async function (number) {
    await loadPOs();
    if (typeof window.activateTab === 'function') window.activateTab('goods_receipt');
    setTimeout(function () {
      if (typeof window.refreshGrnPoOptions === 'function') window.refreshGrnPoOptions();
      var sel = document.getElementById('grnPO'); if (sel) { sel.value = number; window.onGrnPoChange(); }
    }, 150);
  };

  /* ================= 2) شاشة الاستلام ================= */
  function grnTable() { var body = document.getElementById('grnLinesBody'); return body ? body.closest('table') : null; }
  function panelEl() {
    var p = document.getElementById('grnPoPanel'); if (p) return p;
    var t = grnTable(); if (!t) return null;
    t.insertAdjacentHTML('beforebegin', '<div id="grnPoPanel" style="display:none"></div>');
    return document.getElementById('grnPoPanel');
  }
  function toggleDirectUi(show) {
    var t = grnTable(); if (t) t.style.display = show ? '' : 'none';
    var add = document.querySelector('#panel-goods_receipt .add-line-btn'); if (add) add.style.display = show ? '' : 'none';
    var p = panelEl(); if (p) p.style.display = show ? 'none' : '';
    var sup = document.getElementById('grnSupplier'); if (sup) sup.disabled = !show;
  }
  function exitMode() { mode = null; toggleDirectUi(true); }

  function rowBase(r) { var it = r.item; return it ? num(r.qty) * factorOf(it, r.unit) : 0; }
  function rowCostPerUnit(r) { return r.costBase * (r.item ? factorOf(r.item, r.unit) : 1); }
  function rowAnalysis(r) {
    var q = rowBase(r), cap = policy.over_receipt_max_pct;
    if (r.extra) return { kind: 'extra', exc: true, block: !policy.can_approve_exceptions, text: 'خارج أمر الشراء — يتطلب اعتماد المشتريات' + (policy.can_approve_exceptions ? '' : ' (لا تملك الصلاحية)') };
    if (q <= EPS) return { kind: 'none', text: '' };
    var over = q - r.remaining;
    if (over > EPS) {
      var total = r.received + q, maxTotal = cap == null ? Infinity : r.ordered * (1 + cap / 100);
      if (total > maxTotal + EPS) return { kind: 'cap', exc: true, block: true, text: 'تجاوز الحد المسموح (+' + cap + '%): الحد ' + fmt(maxTotal / (r.item ? factorOf(r.item, r.unit) : 1), 3) + ' — عدّل أمر الشراء أولاً' };
      return { kind: 'over', exc: true, block: !policy.can_approve_exceptions, text: 'زيادة ' + fmt(over / (r.item ? factorOf(r.item, r.unit) : 1), 3) + ' ' + esc(r.unit) + ' عن المتبقي' + (policy.can_approve_exceptions ? ' — تُسجَّل كاستثناء معتمد' : ' — تتطلب صلاحية اعتماد') };
    }
    if (over < -EPS) return { kind: 'part', text: 'استلام جزئي — يتبقى ' + fmt((r.remaining - q) / (r.item ? factorOf(r.item, r.unit) : 1), 3) + ' ' + esc(r.unit) };
    return { kind: 'ok', text: 'مطابق للمتبقي' };
  }

  function render() {
    var p = panelEl(); if (!p || !mode) return;
    var itemOpts = '<option value="">— اختر صنفًا —</option>' + items().map(function (i) { return '<option value="' + esc(i.code) + '">' + esc(i.code) + ' — ' + esc(i.name) + '</option>'; }).join('');
    var anyExc = false, anyBlock = false, total = 0;
    var body = mode.rows.map(function (r, i) {
      var a = rowAnalysis(r); if (a.exc) anyExc = true; if (a.block) anyBlock = true;
      var f = r.item ? factorOf(r.item, r.unit) : 1, lineTotal = rowBase(r) * r.costBase; total += lineTotal;
      var us = r.item ? unitsOf(r.item).map(function (u) { return '<option value="' + esc(u.value) + '" ' + (String(u.value) === String(r.unit) ? 'selected' : '') + '>' + esc(u.label || u.value) + '</option>'; }).join('') : '<option value="">-</option>';
      var nameCell = r.extra
        ? '<select onchange="grnPoSet(' + i + ',\'code\',this.value)">' + itemOpts.replace('value="' + esc(r.code) + '"', 'value="' + esc(r.code) + '" selected') + '</select><small class="po-tag warn">خارج الأمر</small>'
        : esc(r.name);
      var cls = a.kind === 'cap' || (a.block && a.exc) ? 'bad' : (a.exc ? 'warn' : (a.kind === 'part' ? 'info' : 'ok'));
      return '<tr class="' + (a.exc ? 'po-row-exc' : '') + '"><td>' + nameCell + '</td>'
        + '<td>' + (r.extra ? '-' : fmt(r.ordered / f, 3)) + '</td><td>' + (r.extra ? '-' : fmt(r.received / f, 3)) + '</td><td>' + (r.extra ? '-' : fmt(r.remaining / f, 3)) + '</td>'
        + '<td><input type="number" step="any" min="0" value="' + (r.qty === '' ? '' : r.qty) + '" onchange="grnPoSet(' + i + ',\'qty\',this.value)"></td>'
        + '<td><select onchange="grnPoSet(' + i + ',\'unit\',this.value)" ' + (r.item ? '' : 'disabled') + '>' + us + '</select></td>'
        + '<td>' + (r.extra ? '<input type="number" step="any" min="0" value="' + Number((r.costBase * f).toFixed(4)) + '" onchange="grnPoSet(' + i + ',\'cost\',this.value)">' : '<span class="po-locked">' + fmt(r.costBase * f, 4) + ' 🔒</span>') + '</td>'
        + '<td class="linetotal">' + fmt(lineTotal) + '</td>'
        + '<td>' + (a.text ? '<span class="po-note ' + cls + '">' + a.text + '</span>' : '') + '</td>'
        + '<td>' + (r.extra ? '<button class="rm-line" onclick="grnPoRemove(' + i + ')">✕</button>' : '') + '</td></tr>';
    }).join('');
    var capTxt = policy.over_receipt_max_pct == null ? 'بلا سقف' : '+' + policy.over_receipt_max_pct + '%';
    var head = '<div class="po-flow-line" style="margin:6px 0 10px"><div>📎 استلام على أمر الشراء <b>' + esc(mode.po.po_number) + '</b> — المورد: <b>' + esc(supplierName(mode.po.supplier_code)) + '</b> <small>(المورد والأصناف والتكلفة من الأمر؛ عدّل الكمية المستلمة فقط)</small></div>'
      + '<div><small>الزيادة المسموحة: ' + capTxt + ' · ' + (policy.can_approve_exceptions ? 'تملك صلاحية اعتماد الاستثناءات' : 'لا تملك صلاحية اعتماد الاستثناءات') + '</small></div></div>';
    var reason = anyExc ? '<div class="po-exc-box"><b>⚠ يوجد استثناء في هذا الاستلام</b><div>اكتب سبب الاستثناء؛ يُحفظ في إذن الاستلام مع اسم المعتمِد.</div><textarea id="grnExceptionReason" rows="2" placeholder="مثال: وصلت الشاحنة بزيادة من المورد / صنف إضافي بطلب من المدير">' + esc(mode.reason || '') + '</textarea></div>' : '';
    p.innerHTML = head + '<div class="scrollx"><table class="line-items po-grn-table"><thead><tr><th>الصنف</th><th>المطلوب</th><th>سبق استلامه</th><th>المتبقي</th><th>الكمية المستلمة</th><th>الوحدة</th><th>تكلفة الوحدة</th><th>الإجمالي</th><th>ملاحظة</th><th></th></tr></thead><tbody>' + body + '</tbody></table></div>'
      + '<button class="add-line-btn" onclick="grnPoAddExtra()">+ إضافة صنف خارج أمر الشراء</button>' + reason;
    var tot = document.getElementById('grnTotal'); if (tot) tot.textContent = fmt(total);
    var ta = document.getElementById('grnExceptionReason'); if (ta) ta.oninput = function () { mode.reason = ta.value; };
    mode.anyExc = anyExc; mode.anyBlock = anyBlock;
  }

  window.grnPoSet = function (i, field, value) {
    if (!mode) return; var r = mode.rows[i]; if (!r) return;
    if (field === 'qty') r.qty = value === '' ? '' : num(value);
    else if (field === 'unit') { var oldF = r.item ? factorOf(r.item, r.unit) : 1, newF = r.item ? factorOf(r.item, value) : 1; var base = num(r.qty) * oldF; r.unit = value; r.qty = Number((base / newF).toFixed(4)); }
    else if (field === 'cost') r.costBase = num(value) / (r.item ? factorOf(r.item, r.unit) : 1);
    else if (field === 'code') {
      var it = items().find(function (x) { return x.code === value; }); r.item = it || null; r.code = value; r.name = it ? it.name : '';
      if (it) { var us = unitsOf(it); r.unit = us[0] ? us[0].value : (it.unit || ''); r.costBase = num(it.default_cost || it.avg_cost || 0); }
    }
    render();
  };
  window.grnPoRemove = function (i) { if (mode) { mode.rows.splice(i, 1); render(); } };
  window.grnPoAddExtra = function () { if (mode) { mode.rows.push({ extra: true, item: null, code: '', name: '', unit: '', qty: 1, costBase: 0, ordered: 0, received: 0, remaining: 0 }); render(); } };

  /* اختيار أمر شراء */
  var origOnChange = window.onGrnPoChange;
  window.onGrnPoChange = async function () {
    var sel = document.getElementById('grnPO'); var number = sel ? sel.value : '';
    if (!number) { var wasMode = !!mode; exitMode(); if (wasMode) { try { window.grnLines = []; } catch (e) { } try { grnLines = []; addGrnLine(); } catch (e) { } } return; }
    await Promise.all([loadPOs(), loadPolicy()]);
    var po = serverPOs.find(function (p) { return p.po_number === number; });
    if (!po) { if (typeof origOnChange === 'function') origOnChange(); return; }
    var rows = (po.lines || []).map(function (l) {
      var it = items().find(function (i) { return i.id === l.item_id; });
      var received = num(l.received_qty), remaining = Math.max(0, num(l.qty) - received);
      var bu = it ? bestUnit(it, remaining > EPS ? remaining : num(l.qty), l) : { value: '', f: 1 };
      return { extra: false, item: it || null, code: it ? it.code : '', name: it ? it.name : ('صنف ' + l.item_id), ordered: num(l.qty), received: received, remaining: remaining, costBase: num(l.net_unit_price != null ? l.net_unit_price : l.unit_price), unit: bu.value, qty: Number((remaining / bu.f).toFixed(4)) };
    });
    mode = { po: po, rows: rows, reason: '' };
    var sup = document.getElementById('grnSupplier'); if (sup) sup.value = po.supplier_code;
    toggleDirectUi(false); render();
  };

  /* تعديل قائمة الأوامر: المعتمدة والمستلمة جزئيًا فقط */
  window.refreshGrnPoOptions = function () {
    var sel = document.getElementById('grnPO'); if (!sel) return;
    var current = sel.value, list = g('purchaseOrders') || [];
    var open = list.filter(function (p) { return p.status === 'approved' || p.status === 'partial'; });
    sel.innerHTML = '<option value="">— استلام مباشر —</option>' + open.map(function (p) { return '<option value="' + esc(p.po_number) + '">' + esc(p.po_number) + ' — ' + esc(supplierName(p.supplier_code)) + ' — ' + esc((STATUS[p.status] || [p.status])[0]) + '</option>'; }).join('');
    if (current && open.some(function (p) { return p.po_number === current; })) sel.value = current;
  };

  /* تأكيد الاستلام */
  var origSubmit = window.submitGRN;
  window.submitGRN = async function () {
    if (!mode) return origSubmit.apply(this, arguments);
    var err = document.getElementById('grnErr'); err.style.color = '#b91c1c';
    var date = document.getElementById('grnDate').value; if (!date) { err.textContent = 'يرجى إدخال التاريخ'; return; }
    var rows = mode.rows.filter(function (r) { return r.item && num(r.qty) > 0; });
    if (!rows.length) { err.textContent = 'أدخل كمية مستلمة لصنف واحد على الأقل'; return; }
    if (mode.rows.some(function (r) { return r.extra && !r.item; })) { err.textContent = 'اختر الصنف في السطر المضاف خارج الأمر أو احذفه'; return; }
    render();
    if (mode.anyBlock) { err.textContent = 'يوجد سطر لا يمكن اعتماده (راجع الملاحظات الحمراء): تجاوز الحد المسموح أو لا تملك صلاحية الاستثناء.'; return; }
    var reason = (mode.reason || '').trim();
    if (mode.anyExc && !reason) { err.textContent = 'اكتب سبب الاستثناء قبل التأكيد'; var ta = document.getElementById('grnExceptionReason'); if (ta) ta.focus(); return; }
    err.textContent = '';
    var wh = document.getElementById('grnWarehouse'); var body = {
      grn_date: date, supplier_code: mode.po.supplier_code, po_number: mode.po.po_number,
      reference: (document.getElementById('grnRef').value || '').trim() || null,
      warehouse_id: wh && wh.value ? parseInt(wh.value, 10) : null, exception_reason: reason || null,
      lines: rows.map(function (r) { return { item_code: r.item.code, qty: Number(rowBase(r).toFixed(4)), unit_cost: Number(r.costBase.toFixed(4)), entry_unit: r.unit || null, entry_factor: factorOf(r.item, r.unit) }; })
    };
    try {
      var res = await api('POST', '/api/grn', body);
      err.style.color = '#166534'; err.innerHTML = '✅ تم الاستلام ' + esc(res.grn_number || '') + (res.exception_notes ? ' — سُجّلت الاستثناءات: ' + esc(res.exception_notes) : '') + (res.grn_number && typeof window.pinvStartFromGrn === 'function' ? ' &nbsp;<a href="#" style="font-weight:600" onclick="pinvStartFromGrn(\'' + esc(res.grn_number) + '\');return false">🧾 إنشاء فاتورة لهذا الاستلام</a>' : '');
      exitMode(); var sel = document.getElementById('grnPO'); if (sel) sel.value = '';
      try { grnLines = []; addGrnLine(); } catch (e) { }
      var ref = document.getElementById('grnRef'); if (ref) ref.value = '';
      if (typeof window.loadAll === 'function') await window.loadAll();
      if (currentPo) renderBar();
    } catch (e) { err.textContent = e.message; }
  };

  /* قائمة أوامر الاستلام لا تتحدث إلا عند تحميل الصفحة؛ نحدّثها عند فتح الشاشة وبعد الاعتماد */
  function grnHint() {
    var sel = document.getElementById('grnPO'); if (!sel) return;
    var h = document.getElementById('grnPoHint');
    if (!h) { sel.insertAdjacentHTML('afterend', '<small id="grnPoHint" class="po-flow-hint" style="display:block;margin-top:6px"></small>'); h = document.getElementById('grnPoHint'); }
    var drafts = serverPOs.filter(function (p) { return p.status === 'draft'; });
    h.textContent = drafts.length ? ('⚠ ' + drafts.length + ' أمر شراء بانتظار الاعتماد (' + drafts.map(function (p) { return p.po_number; }).join('، ') + ') ولا يظهر هنا قبل اعتماده من شاشة أوامر الشراء.') : '';
  }
  var refreshing = false;
  async function refreshGrnPoUi() {
    if (refreshing) return; refreshing = true;
    try { var sel = document.getElementById('grnPO'), keep = sel ? sel.value : ''; await loadPOs(); window.refreshGrnPoOptions(); grnHint(); if (sel && keep && !mode) sel.value = ''; } finally { refreshing = false; }
  }
  function hookGrnScreen() {
    var f = window.activateTab;
    if (typeof f === 'function' && !f.__poFlow) {
      window.activateTab = function (t) { var r = f.apply(this, arguments); if (t === 'goods_receipt') setTimeout(refreshGrnPoUi, 80); return r; };
      window.activateTab.__poFlow = true;
    }
    var panel = document.getElementById('panel-goods_receipt');
    if (panel && !panel.__poObs && window.MutationObserver) {
      var was = false;
      new MutationObserver(function () { var vis = panel.classList.contains('active') || (panel.offsetParent !== null); if (vis && !was) refreshGrnPoUi(); was = vis; })
        .observe(panel, { attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
      panel.__poObs = true;
    }
  }

  /* ================= ربط شاشة PO ================= */
  function hookPoScreen() {
    var f = window.openPurchaseOrderByNumber; if (typeof f !== 'function' || f.__poFlow) return false;
    window.openPurchaseOrderByNumber = function (n) { var r = f.apply(this, arguments); currentPo = String(n || ''); setTimeout(renderBar, 60); return r; };
    window.openPurchaseOrderByNumber.__poFlow = true; return true;
  }

  var css = document.createElement('style');
  css.textContent = '.po-flow-card{padding:14px 18px}.po-flow-line{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:8px}.po-flow-badge{color:#fff;border-radius:999px;padding:2px 12px;font-size:12px;font-weight:600}.po-flow-hint{color:#92400e;font-size:13px;font-weight:600}'
    + '.po-grn-table input[type=number]{width:110px;text-align:center}.po-grn-table th,.po-grn-table td{text-align:center;white-space:nowrap}.po-grn-table td:first-child,.po-grn-table td:nth-child(9){text-align:right;white-space:normal}'
    + '.po-locked{color:#475569;font-weight:600}.po-tag{display:inline-block;margin-inline-start:6px;border-radius:6px;padding:1px 8px;font-size:11px;font-weight:600}.po-tag.warn{background:#ffedd5;color:#9a3412}'
    + '.po-note{display:inline-block;border-radius:8px;padding:3px 9px;font-size:12px;font-weight:600;line-height:1.6}.po-note.ok{background:#f0fdf4;color:#166534}.po-note.info{background:#eff6ff;color:#1d4ed8}.po-note.warn{background:#fff7ed;color:#9a3412;border:1px solid #fed7aa}.po-note.bad{background:#fef2f2;color:#b91c1c;border:1px solid #fecaca}'
    + '.po-row-exc td{background:#fffbf5}.po-exc-box{margin-top:12px;background:#fff7ed;border:1px solid #fed7aa;border-radius:12px;padding:10px 14px;color:#9a3412}.po-exc-box textarea{width:100%;margin-top:8px;border:1px solid #fdba74;border-radius:10px;padding:8px;font-family:inherit}';
  document.head.appendChild(css);

  function init() { hookPoScreen(); hookGrnScreen(); }
  document.addEventListener('DOMContentLoaded', function () { setTimeout(init, 400); });
  if (document.readyState !== 'loading') setTimeout(init, 400);
  window.__poFlow = { bestUnit: bestUnit, rowAnalysis: rowAnalysis };
})();
