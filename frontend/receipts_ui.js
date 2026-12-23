/* =====================================================================
   LEGEND D ERP — طرق الدفع + سندات قبض العملاء + كشف حساب العميل + أعمار الديون
   الشاشات:  payment_methods | customer_payments | customer_statement | ar_aging
   ===================================================================== */
(function () {
  'use strict';
  if (window.CustReceipts) return;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var invLbl = function (n) { return n === 'OPENING' ? 'رصيد افتتاحي' : n; };
  var fmt = function (n) { return (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var S = { pm: null, customers: [], stmtCode: '' };

  function css() {
    if ($('crCss')) return;
    var s = document.createElement('style'); s.id = 'crCss';
    s.textContent = [
      '.cr-wrap{direction:rtl}.cr-card{background:#fff;border:1px solid #e2e8f0;border-radius:16px;box-shadow:0 6px 18px rgba(15,35,60,.06);padding:16px;margin-bottom:14px}',
      '.cr-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px}.cr-head h3{margin:0;color:#12304f;font-size:20px}.cr-head .sp{flex:1}',
      '.cr-btn{background:#fff;border:1px solid #cbd5e1;border-radius:10px;padding:8px 14px;cursor:pointer;font-family:inherit;font-size:14px}.cr-btn:hover{background:#f1f5f9}',
      '.cr-btn.pri{background:#1d4ed8;border-color:#1d4ed8;color:#fff}.cr-btn.pri:hover{background:#1e40af}.cr-btn.dan{color:#dc2626;border-color:#fecaca}.cr-btn.sm{padding:4px 10px;font-size:12px}',
      '.cr-tbl{width:100%;border-collapse:collapse;font-size:13px}.cr-tbl th{background:#eef4fb;color:#17395f;padding:9px 8px;text-align:right;white-space:nowrap}',
      '.cr-tbl td{padding:8px;border-bottom:1px solid #eef2f7;font-variant-numeric:tabular-nums}.cr-tbl tr.tot td{font-weight:800;background:#f8fafc}',
      '.cr-badge{border-radius:999px;padding:2px 10px;font-size:12px;font-weight:700}.cr-badge.ok{background:#dcfce7;color:#166534}.cr-badge.off{background:#e2e8f0;color:#475569}.cr-badge.bad{background:#fee2e2;color:#991b1b}.cr-badge.warn{background:#fef3c7;color:#92400e}',
      '.cr-mask{position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px}',
      '.cr-modal{background:#fff;border-radius:18px;width:100%;max-width:760px;max-height:92vh;overflow:auto;padding:20px;direction:rtl;box-shadow:0 30px 80px rgba(0,0,0,.35)}',
      '.cr-modal h3{margin:0 0 12px;color:#12304f}.cr-f{display:flex;align-items:center;gap:10px;margin:8px 0}.cr-f label{width:150px;color:#334155;font-weight:700;flex-shrink:0}',
      '.cr-f input,.cr-f select,.cr-f textarea{flex:1;padding:8px 10px;border:1px solid #cbd5e1;border-radius:10px;font-family:inherit;font-size:14px;min-width:0}',
      '.cr-err{background:#fef2f2;border:1px solid #fecaca;color:#991b1b;border-radius:10px;padding:9px 12px;margin:8px 0;font-size:13px}',
      '.cr-sum{background:#f8fafc;border-radius:12px;padding:10px 14px;margin:10px 0;display:flex;gap:18px;flex-wrap:wrap}.cr-sum div{min-width:130px}.cr-sum small{display:block;color:#64748b}.cr-sum b{font-size:18px}',
      '.cr-empty{padding:30px;text-align:center;color:#94a3b8}.cr-pos{color:#166534}.cr-neg{color:#b91c1c}',
      '.cr-amt{width:110px;text-align:left}'
    ].join('');
    document.head.appendChild(s);
  }
  function panelOf(id, after) {
    var p = $('panel-' + id);
    if (!p) {
      p = document.createElement('div'); p.className = 'panel'; p.id = 'panel-' + id; p.style.display = 'none';
      var a = $('panel-' + (after || 'customers')); if (a && a.parentNode) a.parentNode.insertBefore(p, a.nextSibling); else document.body.appendChild(p);
    }
    return p;
  }
  function modal(html) {
    close();
    var m = document.createElement('div'); m.className = 'cr-mask'; m.id = 'crMask';
    m.innerHTML = '<div class="cr-modal">' + html + '</div>';
    m.addEventListener('mousedown', function (e) { if (e.target === m) close(); });
    document.body.appendChild(m); return m;
  }
  function close() { var m = $('crMask'); if (m) m.remove(); }
  async function customers(force) {
    if (!S.customers.length || force) S.customers = await window.api('GET', '/api/customers');
    return S.customers;
  }
  function custSelect(id, val, withAll) {
    return '<select id="' + id + '">' + (withAll ? '<option value="">— كل العملاء —</option>' : '<option value="">— اختر العميل —</option>') +
      S.customers.map(function (c) { return '<option value="' + esc(c.code) + '"' + (c.code === val ? ' selected' : '') + '>' + esc(c.name) + ' (' + esc(c.code) + ')</option>'; }).join('') + '</select>';
  }

  /* ================================================================ طرق الدفع */
  async function openMethods() {
    css(); var p = panelOf('payment_methods'); p.innerHTML = '<div class="cr-empty">⏳ جارٍ التحميل…</div>';
    try {
      S.pm = await window.api('GET', '/api/payment-methods');
      p.innerHTML = '<div class="cr-wrap"><div class="cr-card"><div class="cr-head"><h3>💳 طرق الدفع</h3><span class="sp"></span><button class="cr-btn pri" onclick="CustReceipts.editMethod()">＋ طريقة دفع جديدة</button></div>' +
        '<div style="overflow:auto"><table class="cr-tbl"><thead><tr><th>الكود</th><th>الاسم</th><th>النوع</th><th>الحساب المحاسبي</th><th>المزوّد</th><th>مرجع إلزامي</th><th>عمولة %</th><th>الحالة</th><th></th></tr></thead><tbody>' +
        S.pm.methods.map(function (m) {
          return '<tr><td><b>' + esc(m.code) + '</b></td><td>' + esc(m.name) + '</td><td>' + esc(m.kind_label) + '</td><td>' + (m.kind === 'credit' ? '<span class="cr-badge off">على حساب العميل</span>' : (m.ready ? esc(m.effective_account) + ' — ' + esc(m.account_name || '') : '<span class="cr-badge bad">بلا حساب</span>')) + '</td><td>' + esc(m.provider || '') + '</td><td>' + (m.requires_reference ? 'نعم' : '—') + '</td><td>' + (m.fee_percent || '—') + '</td><td><span class="cr-badge ' + (m.is_active ? 'ok' : 'off') + '">' + (m.is_active ? 'مفعّلة' : 'معطّلة') + '</span></td>' +
            '<td><button class="cr-btn sm" onclick="CustReceipts.editMethod(\'' + esc(m.code) + '\')">✏ تعديل</button>' + (m.is_system ? '' : ' <button class="cr-btn sm dan" onclick="CustReceipts.delMethod(\'' + esc(m.code) + '\')">🗑</button>') + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        '<div style="color:#64748b;font-size:12px;margin-top:10px">كل طريقة تُرحَّل مدفوعاتها إلى الحساب المحاسبي المرتبط بها. حقل «المزوّد» وإعداداته مخصّصان للربط لاحقاً بأجهزة الدفع والبوابات (مدى، STC Pay، Apple Pay، Tap…).</div></div></div>';
    } catch (e) { p.innerHTML = '<div class="cr-err">' + esc(e.message || e) + '</div>'; }
  }
  function editMethod(code) {
    var m = code ? S.pm.methods.find(function (x) { return x.code === code; }) : { name: '', kind: 'other', provider: 'manual', requires_reference: false, fee_percent: 0, is_active: true, sort_order: 100 };
    var provs = ['manual', 'mada', 'visa_mc', 'stcpay', 'applepay', 'tap', 'hyperpay', 'other'];
    modal('<h3>' + (code ? 'تعديل طريقة دفع' : 'طريقة دفع جديدة') + '</h3>' +
      '<div class="cr-f"><label>الكود</label><input id="pmCode" value="' + esc(m.code || '') + '" ' + (code ? 'disabled' : 'placeholder="اختياري — يُولَّد تلقائياً"') + ' style="text-align:left;text-transform:uppercase"></div>' +
      '<div class="cr-f"><label>الاسم</label><input id="pmName" value="' + esc(m.name) + '"></div>' +
      '<div class="cr-f"><label>النوع</label><select id="pmKind" onchange="CustReceipts.kindChanged()">' + Object.keys(S.pm.kinds).map(function (k) { return '<option value="' + k + '"' + (k === m.kind ? ' selected' : '') + '>' + esc(S.pm.kinds[k]) + '</option>'; }).join('') + '</select></div>' +
      '<div class="cr-f" id="pmAccRow"><label>الحساب المحاسبي</label><select id="pmAcc"><option value="">— اختر —</option>' + S.pm.accounts.map(function (a) { return '<option value="' + esc(a.code) + '"' + (a.code === m.account_code ? ' selected' : '') + '>' + esc(a.code) + ' — ' + esc(a.name) + '</option>'; }).join('') + '</select></div>' +
      '<div class="cr-f"><label>مزوّد الخدمة</label><select id="pmProv">' + provs.map(function (x) { return '<option' + (x === (m.provider || 'manual') ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></div>' +
      '<div class="cr-f"><label>إعدادات الربط (JSON)</label><textarea id="pmCfg" rows="2" placeholder=\'{"terminal_id":"..."}\' style="text-align:left;direction:ltr">' + esc(m.provider_config ? JSON.stringify(m.provider_config) : '') + '</textarea></div>' +
      '<div class="cr-f"><label>عمولة الجهة %</label><input id="pmFee" type="number" min="0" max="100" step="0.001" value="' + (m.fee_percent || 0) + '"></div>' +
      '<div class="cr-f"><label>الترتيب</label><input id="pmSort" type="number" value="' + (m.sort_order || 100) + '"></div>' +
      '<div class="cr-f"><label></label><label style="width:auto"><input type="checkbox" id="pmRef"' + (m.requires_reference ? ' checked' : '') + ' style="flex:none"> رقم عملية/مرجع إلزامي عند الدفع</label></div>' +
      '<div class="cr-f"><label></label><label style="width:auto"><input type="checkbox" id="pmAct"' + (m.is_active ? ' checked' : '') + (m.is_system ? ' disabled' : '') + ' style="flex:none"> مفعّلة</label></div>' +
      '<div id="pmErr"></div><div style="display:flex;gap:8px;margin-top:10px"><button class="cr-btn pri" style="flex:2" onclick="CustReceipts.saveMethod(' + (code ? "'" + esc(code) + "'" : 'null') + ')">💾 حفظ</button><button class="cr-btn" style="flex:1" onclick="CustReceipts.close()">إلغاء</button></div>');
    kindChanged();
  }
  function kindChanged() { var k = $('pmKind'), r = $('pmAccRow'); if (k && r) r.style.display = k.value === 'credit' ? 'none' : 'flex'; }
  async function saveMethod(code) {
    var cfg = null, raw = $('pmCfg').value.trim();
    if (raw) { try { cfg = JSON.parse(raw); } catch (e) { $('pmErr').innerHTML = '<div class="cr-err">إعدادات الربط ليست JSON صحيحاً</div>'; return; } }
    var body = { code: $('pmCode').value.trim() || null, name: $('pmName').value, kind: $('pmKind').value, account_code: $('pmKind').value === 'credit' ? null : ($('pmAcc').value || null),
      provider: $('pmProv').value, provider_config: cfg, requires_reference: $('pmRef').checked, fee_percent: parseFloat($('pmFee').value) || 0, is_active: $('pmAct').checked, sort_order: parseInt($('pmSort').value, 10) || 100 };
    try { await window.api(code ? 'PUT' : 'POST', '/api/payment-methods' + (code ? '/' + encodeURIComponent(code) : ''), body); close(); openMethods(); }
    catch (e) { $('pmErr').innerHTML = '<div class="cr-err">' + esc(e.message || e) + '</div>'; }
  }
  async function delMethod(code) { if (!confirm('حذف طريقة الدفع ' + code + '؟')) return; try { await window.api('DELETE', '/api/payment-methods/' + encodeURIComponent(code)); openMethods(); } catch (e) { alert(e.message || e); } }

  /* ================================================================ سندات القبض */
  async function openReceipts() {
    css(); var p = panelOf('customer_payments'); p.innerHTML = '<div class="cr-empty">⏳ جارٍ التحميل…</div>';
    try {
      await customers();
      var list = await window.api('GET', '/api/customer-receipts');
      p.innerHTML = '<div class="cr-wrap"><div class="cr-card"><div class="cr-head"><h3>💵 سندات قبض العملاء</h3><span class="sp"></span><button class="cr-btn pri" onclick="CustReceipts.newReceipt()">＋ سند قبض جديد</button></div>' +
        (list.length ? '<div style="overflow:auto"><table class="cr-tbl"><thead><tr><th>السند</th><th>التاريخ</th><th>العميل</th><th>الطريقة</th><th>المبلغ</th><th>الفواتير</th><th>المرجع</th><th>المصدر</th><th>الحالة</th><th></th></tr></thead><tbody>' +
          list.map(function (r) {
            return '<tr><td><b>' + esc(r.receipt_number) + '</b></td><td>' + esc(r.receipt_date) + '</td><td>' + esc(r.customer_name) + '</td><td>' + esc(r.method_name) + '</td><td><b>' + fmt(r.amount) + '</b></td><td>' + r.allocations.map(function (a) { return esc(invLbl(a.inv_number)); }).join('، ') + '</td><td>' + esc(r.reference || '') + '</td><td>' + (r.source === 'pos' ? 'نقاط البيع' : r.source === 'pos_settle' ? 'سداد من الكاشير' : r.source === 'pos_refund' ? 'استرداد مرتجع' : 'يدوي') + '</td><td><span class="cr-badge ' + (r.status === 'posted' ? 'ok' : 'off') + '">' + (r.status === 'posted' ? 'مرحّل' : 'ملغى') + '</span></td>' +
              '<td><button class="cr-btn sm" onclick="PrintEngine.print(\'customer_receipt\',\'' + esc(r.receipt_number) + '\')">🖨️</button> ' + (r.status === 'posted' && r.source.indexOf('pos') !== 0 ? '<button class="cr-btn sm dan" onclick="CustReceipts.cancelReceipt(\'' + esc(r.receipt_number) + '\')">إلغاء</button>' : '') + '</td></tr>';
          }).join('') + '</tbody></table></div>' : '<div class="cr-empty">لا توجد سندات قبض بعد</div>') + '</div></div>';
    } catch (e) { p.innerHTML = '<div class="cr-err">' + esc(e.message || e) + '</div>'; }
  }
  async function newReceipt(code, inv) {
    try { await customers(); S.pm = await window.api('GET', '/api/payment-methods'); } catch (e) { alert(e.message || e); return; }
    var ms = S.pm.methods.filter(function (m) { return m.is_active && m.kind !== 'credit' && m.ready; });
    modal('<h3>💵 سند قبض جديد</h3>' +
      '<div class="cr-f"><label>العميل</label>' + custSelect('rcCust', code || '') + '</div>' +
      '<div class="cr-f"><label>طريقة الدفع</label><select id="rcMethod" onchange="CustReceipts.methodChanged()">' + ms.map(function (m) { return '<option value="' + esc(m.code) + '" data-ref="' + (m.requires_reference ? 1 : 0) + '">' + esc(m.name) + '</option>'; }).join('') + '</select></div>' +
      '<div class="cr-f"><label>التاريخ</label><input id="rcDate" type="date" value="' + new Date().toISOString().slice(0, 10) + '"></div>' +
      '<div class="cr-f" id="rcRefRow"><label>رقم المرجع/العملية</label><input id="rcRef"></div>' +
      '<div class="cr-f"><label>ملاحظات</label><input id="rcNotes"></div>' +
      '<div class="cr-f"><label>المبلغ المستلم</label><input id="rcAmt" type="number" min="0" step="0.01" placeholder="اكتب المبلغ ثم «تخصيص تلقائي»"><button class="cr-btn" onclick="CustReceipts.autoAlloc()">تخصيص تلقائي (الأقدم أولاً)</button></div>' +
      '<div id="rcInv"></div><div class="cr-sum"><div><small>المخصَّص</small><b id="rcAlloc">0.00</b></div><div><small>المتبقي من المبلغ</small><b id="rcLeft">0.00</b></div></div>' +
      '<div id="rcErr"></div><div style="display:flex;gap:8px"><button class="cr-btn pri" style="flex:2" onclick="CustReceipts.saveReceipt()">✔ حفظ وترحيل السند</button><button class="cr-btn" style="flex:1" onclick="CustReceipts.close()">إلغاء</button></div>');
    $('rcCust').addEventListener('change', loadInvoices); methodChanged();
    if (code) await loadInvoices(inv);
  }
  function methodChanged() { var o = $('rcMethod') && $('rcMethod').selectedOptions[0]; $('rcRefRow').style.display = o && o.dataset.ref === '1' ? 'flex' : 'none'; }
  var OPEN = [];
  async function loadInvoices(preselect) {
    var c = $('rcCust').value, box = $('rcInv'); OPEN = [];
    if (!c) { box.innerHTML = ''; return; }
    try { OPEN = await window.api('GET', '/api/customer-receipts/open-invoices/' + encodeURIComponent(c)); } catch (e) { box.innerHTML = '<div class="cr-err">' + esc(e.message || e) + '</div>'; return; }
    box.innerHTML = OPEN.length ? '<table class="cr-tbl"><thead><tr><th>الفاتورة</th><th>التاريخ</th><th>الاستحقاق</th><th>المتبقي</th><th>المبلغ المقبوض</th></tr></thead><tbody>' + OPEN.map(function (i, k) {
      return '<tr><td><b>' + esc(invLbl(i.inv_number)) + '</b></td><td>' + esc(i.inv_date) + '</td><td>' + esc(i.due_date) + (i.days_overdue ? ' <span class="cr-badge bad">متأخرة ' + i.days_overdue + ' يوم</span>' : '') + '</td><td>' + fmt(i.outstanding) + '</td><td><input class="cr-amt rcA" data-k="' + k + '" type="number" min="0" step="0.01" max="' + i.outstanding + '"></td></tr>';
    }).join('') + '</tbody></table>' : '<div class="cr-empty">لا توجد فواتير مفتوحة لهذا العميل</div>';
    Array.prototype.forEach.call(document.querySelectorAll('.rcA'), function (el) { el.addEventListener('input', sumAlloc); });
    if (preselect && typeof preselect === 'string') { var k = OPEN.findIndex(function (i) { return i.inv_number === preselect; }); var el = document.querySelector('.rcA[data-k="' + k + '"]'); if (el) { el.value = OPEN[k].outstanding; $('rcAmt').value = OPEN[k].outstanding; } }
    sumAlloc();
  }
  function autoAlloc() {
    var left = parseFloat($('rcAmt').value) || 0;
    Array.prototype.forEach.call(document.querySelectorAll('.rcA'), function (el) {
      var o = OPEN[parseInt(el.dataset.k, 10)].outstanding, take = Math.min(o, left); el.value = take > 0 ? take.toFixed(2) : ''; left = Math.round((left - take) * 100) / 100;
    });
    sumAlloc();
  }
  function sumAlloc() {
    var t = 0; Array.prototype.forEach.call(document.querySelectorAll('.rcA'), function (el) { t += parseFloat(el.value) || 0; });
    var amt = parseFloat($('rcAmt').value) || 0; $('rcAlloc').textContent = fmt(t); $('rcLeft').textContent = fmt(Math.max(amt - t, 0));
  }
  async function saveReceipt() {
    var allocs = []; Array.prototype.forEach.call(document.querySelectorAll('.rcA'), function (el) { var v = parseFloat(el.value) || 0; if (v > 0) allocs.push({ inv_number: OPEN[parseInt(el.dataset.k, 10)].inv_number, amount: v }); });
    if (!$('rcCust').value) { $('rcErr').innerHTML = '<div class="cr-err">اختر العميل</div>'; return; }
    if (!allocs.length) { $('rcErr').innerHTML = '<div class="cr-err">خصّص مبلغاً على فاتورة واحدة على الأقل</div>'; return; }
    try {
      var r = await window.api('POST', '/api/customer-receipts', { customer_code: $('rcCust').value, method_code: $('rcMethod').value, receipt_date: $('rcDate').value || null, reference: $('rcRef').value || null, notes: $('rcNotes').value || null, allocations: allocs });
      close(); var sb = $('stBody'); if (sb && sb.offsetParent) { loadStatement(); } else { openReceipts(); }
    } catch (e) { $('rcErr').innerHTML = '<div class="cr-err">' + esc(e.message || e) + '</div>'; }
  }
  async function cancelReceipt(no) { if (!confirm('إلغاء السند ' + no + '؟ سيُلغى قيده ويعود المبلغ مستحقاً على العميل.')) return; try { await window.api('POST', '/api/customer-receipts/' + encodeURIComponent(no) + '/cancel'); openReceipts(); } catch (e) { alert(e.message || e); } }

  /* ================================================================ كشف حساب العميل */
  async function openStatement(code) {
    css(); var p = panelOf('customer_statement'); S.stmtCode = code || S.stmtCode || '';
    try { await customers(); } catch (e) { p.innerHTML = '<div class="cr-err">' + esc(e.message || e) + '</div>'; return; }
    p.innerHTML = '<div class="cr-wrap"><div class="cr-card"><div class="cr-head"><h3>📒 كشف حساب العميل</h3><span class="sp"></span>' + custSelect('stCust', S.stmtCode) + '<button class="cr-btn" onclick="CustReceipts.printStmt()">🖨 طباعة</button><button class="cr-btn" onclick="CustReceipts.csvStmt()">⬇ CSV</button></div><div id="stBody"><div class="cr-empty">اختر عميلاً لعرض كشف حسابه</div></div></div></div>';
    $('stCust').addEventListener('change', function () { S.stmtCode = this.value; loadStatement(); });
    if (S.stmtCode) loadStatement();
  }
  var STMT = null;
  async function loadStatement() {
    var b = $('stBody'); if (!S.stmtCode) { b.innerHTML = '<div class="cr-empty">اختر عميلاً لعرض كشف حسابه</div>'; return; }
    b.innerHTML = '<div class="cr-empty">⏳</div>';
    try {
      var d = STMT = await window.api('GET', '/api/customer-receipts/statement/' + encodeURIComponent(S.stmtCode));
      b.innerHTML = '<div class="cr-sum"><div><small>العميل</small><b>' + esc(d.customer_name) + '</b></div><div><small>إجمالي المدين (الفواتير)</small><b>' + fmt(d.total_debit) + '</b></div><div><small>إجمالي الدائن (قبض ومرتجعات)</small><b>' + fmt(d.total_credit) + '</b></div><div><small>الرصيد المستحق</small><b class="' + (d.closing_balance > 0 ? 'cr-neg' : 'cr-pos') + '">' + fmt(d.closing_balance) + '</b></div><div><small>مدة السداد</small><b>' + d.payment_terms_days + ' يوم</b></div></div>' +
        '<div style="margin:8px 0"><button class="cr-btn pri" onclick="CustReceipts.newReceipt(\'' + esc(d.customer_code) + '\')">＋ سند قبض لهذا العميل</button></div>' +
        (d.entries.length ? '<div style="overflow:auto"><table class="cr-tbl"><thead><tr><th>التاريخ</th><th>المستند</th><th>البيان</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr></thead><tbody>' + d.entries.map(function (e) {
          return '<tr><td>' + esc(e.date) + '</td><td><b>' + esc(e.doc_number) + '</b></td><td>' + esc(e.description) + '</td><td>' + (e.debit ? fmt(e.debit) : '') + '</td><td>' + (e.credit ? fmt(e.credit) : '') + '</td><td><b>' + fmt(e.balance) + '</b></td></tr>';
        }).join('') + '<tr class="tot"><td colspan="3">الإجمالي</td><td>' + fmt(d.total_debit) + '</td><td>' + fmt(d.total_credit) + '</td><td>' + fmt(d.closing_balance) + '</td></tr></tbody></table></div>' : '<div class="cr-empty">لا توجد حركات</div>') +
        (d.open_invoices.length ? '<h4 style="margin:16px 0 6px;color:#12304f">الفواتير المفتوحة</h4><table class="cr-tbl"><thead><tr><th>الفاتورة</th><th>التاريخ</th><th>الاستحقاق</th><th>الإجمالي</th><th>المتبقي</th><th></th></tr></thead><tbody>' + d.open_invoices.map(function (i) {
          return '<tr><td><b>' + esc(invLbl(i.inv_number)) + '</b></td><td>' + esc(i.inv_date) + '</td><td>' + esc(i.due_date) + (i.days_overdue ? ' <span class="cr-badge bad">متأخرة ' + i.days_overdue + ' يوم</span>' : '') + '</td><td>' + fmt(i.total) + '</td><td><b>' + fmt(i.outstanding) + '</b></td><td><button class="cr-btn sm" onclick="CustReceipts.newReceipt(\'' + esc(d.customer_code) + '\',\'' + esc(i.inv_number) + '\')">قبض</button></td></tr>';
        }).join('') + '</tbody></table>' : '');
      S.afterSave = null;
    } catch (e) { b.innerHTML = '<div class="cr-err">' + esc(e.message || e) + '</div>'; }
  }
  function printStmt() {
    if (!STMT) return; var f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0'; document.body.appendChild(f);
    var d = f.contentWindow.document; d.open(); d.write('<html dir="rtl"><head><meta charset="utf-8"><style>body{font-family:Tahoma,Arial;font-size:12px;padding:16px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #999;padding:4px 6px;text-align:right}th{background:#eee}h2{margin:0 0 8px}</style></head><body><h2>كشف حساب: ' + esc(STMT.customer_name) + ' (' + esc(STMT.customer_code) + ')</h2><div>الرصيد المستحق: <b>' + fmt(STMT.closing_balance) + '</b> — ' + new Date().toLocaleDateString('ar-EG') + '</div><br><table><tr><th>التاريخ</th><th>المستند</th><th>البيان</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr>' +
      STMT.entries.map(function (e) { return '<tr><td>' + esc(e.date) + '</td><td>' + esc(e.doc_number) + '</td><td>' + esc(e.description) + '</td><td>' + (e.debit ? fmt(e.debit) : '') + '</td><td>' + (e.credit ? fmt(e.credit) : '') + '</td><td>' + fmt(e.balance) + '</td></tr>'; }).join('') + '</table></body></html>'); d.close();
    setTimeout(function () { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(function () { f.remove(); }, 1500); }, 250);
  }
  function csv(rows, name) {
    var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + rows.map(function (r) { return r.map(q).join(','); }).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = name; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1500);
  }
  function csvStmt() { if (STMT) csv([['التاريخ', 'المستند', 'البيان', 'مدين', 'دائن', 'الرصيد']].concat(STMT.entries.map(function (e) { return [e.date, e.doc_number, e.description, e.debit, e.credit, e.balance]; })), 'statement-' + STMT.customer_code + '.csv'); }

  /* ================================================================ أعمار الديون */
  var AG = null;
  async function openAging() {
    css(); var p = panelOf('ar_aging'); p.innerHTML = '<div class="cr-empty">⏳ جارٍ التحميل…</div>';
    try {
      var d = AG = await window.api('GET', '/api/customer-receipts/aging');
      p.innerHTML = '<div class="cr-wrap"><div class="cr-card"><div class="cr-head"><h3>⏳ أعمار الديون (العملاء)</h3><span class="sp"></span><button class="cr-btn" onclick="CustReceipts.csvAging()">⬇ CSV</button></div>' +
        (d.rows.length ? '<div style="overflow:auto"><table class="cr-tbl"><thead><tr><th>العميل</th>' + d.buckets.map(function (b) { return '<th>' + esc(b.label) + '</th>'; }).join('') + '<th>الإجمالي</th><th>فواتير</th></tr></thead><tbody>' +
          d.rows.map(function (r) { return '<tr><td><a href="#" onclick="CustReceipts.goStmt(\'' + esc(r.customer_code) + '\');return false"><b>' + esc(r.customer_name) + '</b></a></td>' + d.buckets.map(function (b) { return '<td' + (b.key !== 'current' && r[b.key] ? ' class="cr-neg"' : '') + '>' + (r[b.key] ? fmt(r[b.key]) : '—') + '</td>'; }).join('') + '<td><b>' + fmt(r.total) + '</b></td><td>' + r.invoices + '</td></tr>'; }).join('') +
          '<tr class="tot"><td>الإجمالي</td>' + d.buckets.map(function (b) { return '<td>' + fmt(d.totals[b.key]) + '</td>'; }).join('') + '<td>' + fmt(d.totals.total) + '</td><td></td></tr></tbody></table></div>' : '<div class="cr-empty">لا توجد ديون مستحقة 🎉</div>') + '</div></div>';
    } catch (e) { p.innerHTML = '<div class="cr-err">' + esc(e.message || e) + '</div>'; }
  }
  function csvAging() { if (AG) csv([['العميل'].concat(AG.buckets.map(function (b) { return b.label; }), ['الإجمالي'])].concat(AG.rows.map(function (r) { return [r.customer_name].concat(AG.buckets.map(function (b) { return r[b.key]; }), [r.total]); })), 'ar-aging.csv'); }
  function goStmt(code) { S.stmtCode = code; if (typeof window.activateTab === 'function') window.activateTab('customer_statement'); }

  /* ================================================================ ربط */
  function hook() {
    var f = window.activateTab;
    if (typeof f === 'function' && !f.__cr) {
      window.activateTab = function (t) {
        var r = f.apply(this, arguments);
        if (t === 'payment_methods') setTimeout(openMethods, 30);
        else if (t === 'customer_payments') setTimeout(openReceipts, 30);
        else if (t === 'customer_statement') setTimeout(function () { openStatement(); }, 30);
        else if (t === 'ar_aging') setTimeout(openAging, 30);
        return r;
      };
      window.activateTab.__cr = true;
    }
    ['customer_statement', 'ar_aging'].forEach(function (id) { panelOf(id); });
  }
  window.CustReceipts = { editMethod: editMethod, kindChanged: kindChanged, saveMethod: saveMethod, delMethod: delMethod, newReceipt: newReceipt, methodChanged: methodChanged,
    autoAlloc: autoAlloc, saveReceipt: saveReceipt, cancelReceipt: cancelReceipt, printStmt: printStmt, csvStmt: csvStmt, csvAging: csvAging, goStmt: goStmt, close: close,
    afterSave: function (fn) { S.afterSave = fn; } };
  document.addEventListener('DOMContentLoaded', function () { setTimeout(hook, 900); });
  if (document.readyState !== 'loading') setTimeout(hook, 900);
})();
