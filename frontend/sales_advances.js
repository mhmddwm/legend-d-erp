/* v102 — الدفعات المقدمة (العربون) من العملاء:
   • شاشة «💰 دفعات مقدمة»: تسجيل دفعة، عرض المتبقي، تسويتها على فاتورة، إلغاء التسوية، إلغاء الدفعة.
   • في نموذج فاتورة المبيعات: إن كان للعميل دفعة مقدمة متاحة تظهر خانة خصمها من الفاتورة عند الحفظ.
   المحاسبة: عند القبض مدين الصندوق/البنك دائن «دفعات مقدمة من العملاء» (التزام)؛ عند التسوية مدين الدفعات المقدمة دائن حساب العميل. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (n) { return (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var methods = null, cache = {};

  function css() {
    if ($('advCss')) return; var s = document.createElement('style'); s.id = 'advCss';
    s.textContent = '.adv-mod{position:fixed;inset:0;background:rgba(15,39,68,.55);z-index:9998;display:flex;align-items:center;justify-content:center}.adv-bx{background:#fff;border-radius:12px;width:min(1000px,96vw);max-height:92vh;overflow:auto;padding:16px 18px}' +
      '.adv-bx h3{margin:0 0 10px}.adv-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;align-items:end;margin-bottom:12px}.adv-grid label{display:block;font-size:12px;color:#64748b;margin-bottom:3px}.adv-grid input,.adv-grid select{width:100%;height:36px;padding:0 8px;border:1px solid #cbd5e1;border-radius:8px;font:inherit}' +
      '.adv-t{width:100%;border-collapse:collapse;font-size:13px}.adv-t th{background:#f1f5f9;padding:6px;text-align:right}.adv-t td{border-bottom:1px solid #e5eaf1;padding:6px;vertical-align:top}.adv-ap{display:inline-flex;gap:4px;background:#eef4ff;border-radius:10px;padding:1px 8px;margin:1px;font-size:12px}.adv-ap a{color:#c62828;cursor:pointer}' +
      '#siAdvBox{margin-top:10px;background:#eefbf1;border:1px solid #b9e3c4;border-radius:10px;padding:8px 12px;display:none;gap:10px;align-items:center;flex-wrap:wrap}#siAdvBox input[type=number]{width:120px;height:32px;padding:0 6px;border:1px solid #cbd5e1;border-radius:8px}';
    document.head.appendChild(s);
  }
  async function getMethods() {
    if (methods) return methods;
    try { var r = await api('GET', '/api/payment-methods'); methods = (r.methods || []).filter(function (m) { return m.is_active !== false && m.kind !== 'credit'; }); } catch (e) { methods = []; }
    return methods;
  }
  function custOpts(sel) { return '<option value="">— اختر عميلاً —</option>' + (typeof customers !== 'undefined' ? customers : []).filter(function (c) { return c.is_active !== false; }).map(function (c) { return '<option value="' + esc(c.code) + '"' + (c.code === sel ? ' selected' : '') + '>' + esc(c.name) + ' (' + esc(c.code) + ')</option>'; }).join(''); }

  async function openModal() {
    css(); var ms = await getMethods();
    var m = document.createElement('div'); m.className = 'adv-mod'; m.id = 'advModal';
    m.innerHTML = '<div class="adv-bx"><div style="display:flex;justify-content:space-between;align-items:center"><h3>💰 الدفعات المقدمة من العملاء (عربون)</h3><button class="btn secondary" id="advClose">إغلاق</button></div>' +
      '<div class="adv-grid"><div><label>العميل</label><select id="advCust">' + custOpts('') + '</select></div><div><label>المبلغ</label><input id="advAmt" type="number" min="0" step="0.01"></div>' +
      '<div><label>طريقة الدفع</label><select id="advPm">' + ms.map(function (x) { return '<option value="' + esc(x.code) + '">' + esc(x.name) + '</option>'; }).join('') + '</select></div>' +
      '<div><label>التاريخ</label><input id="advDate" type="date" value="' + new Date().toISOString().slice(0, 10) + '"></div><div><label>مرجع / رقم عملية</label><input id="advRef"></div><div><button class="btn" id="advSave">+ تسجيل دفعة مقدمة</button></div></div>' +
      '<div class="err" id="advErr" style="color:#c62828;min-height:18px"></div><div id="advList"></div></div>';
    document.body.appendChild(m);
    m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
    $('advClose').onclick = function () { m.remove(); };
    $('advCust').onchange = list;
    $('advSave').onclick = async function () {
      var err = $('advErr'); err.textContent = '';
      try {
        if (!$('advCust').value) throw new Error('اختر العميل');
        await api('POST', '/api/customer-receipts/advance', { customer_code: $('advCust').value, method_code: $('advPm').value, amount: parseFloat($('advAmt').value) || 0, receipt_date: $('advDate').value || null, reference: $('advRef').value.trim() || null });
        $('advAmt').value = ''; $('advRef').value = ''; cache = {}; await list(); try { if (typeof loadAll === 'function') loadAll(); } catch (e) { }
      } catch (e) { err.textContent = e.message; }
    };
    list();
  }
  async function list() {
    var box = $('advList'); if (!box) return; var cu = ($('advCust') || {}).value || '';
    var rows = []; try { rows = await api('GET', '/api/customer-receipts/advances' + (cu ? '?customer_code=' + encodeURIComponent(cu) : '')); } catch (e) { box.innerHTML = '<div style="color:#c62828">' + esc(e.message) + '</div>'; return; }
    if (!rows.length) { box.innerHTML = '<div style="color:#64748b;padding:14px;text-align:center">لا توجد دفعات مقدمة' + (cu ? ' لهذا العميل' : '') + '</div>'; return; }
    box.innerHTML = '<table class="adv-t"><thead><tr><th>السند</th><th>التاريخ</th><th>العميل</th><th>المبلغ</th><th>المُسوّى</th><th>المتبقي</th><th>التسويات</th><th></th></tr></thead><tbody>' + rows.map(function (r) {
      var cancelled = r.status === 'cancelled';
      return '<tr' + (cancelled ? ' style="opacity:.5"' : '') + '><td>' + esc(r.receipt_number) + (cancelled ? ' <small>(ملغاة)</small>' : '') + '</td><td>' + esc(r.receipt_date) + '</td><td>' + esc(r.customer_name || r.customer_code) + '</td><td>' + money(r.amount) + '</td><td>' + money(r.applied) + '</td><td><b>' + money(r.remaining) + '</b></td>' +
        '<td>' + (r.applications || []).map(function (a) { return '<span class="adv-ap">' + esc(a.inv_number) + ' · ' + money(a.amount) + ' <a data-un="' + a.id + '" title="إلغاء التسوية">✕</a></span>'; }).join('') + '</td>' +
        '<td style="white-space:nowrap">' + (!cancelled && r.remaining > 0.005 ? '<button class="btn secondary" data-ap="' + esc(r.receipt_number) + '" data-c="' + esc(r.customer_code) + '" data-r="' + r.remaining + '">تسوية على فاتورة</button> ' : '') + (!cancelled && !(r.applications || []).length ? '<button class="btn secondary" data-cx="' + esc(r.receipt_number) + '" style="color:#c62828">إلغاء الدفعة</button>' : '') + '</td></tr>';
    }).join('') + '</tbody></table>';
  }
  document.addEventListener('click', async function (e) {
    var t = e.target; if (!t.closest || !t.closest('#advModal')) return; var err = $('advErr'); if (!err) return; err.textContent = '';
    try {
      var un = t.closest('[data-un]'); if (un) { if (!confirm('إلغاء هذه التسوية؟ سيعود المبلغ لرصيد الدفعة المقدمة وتصبح الفاتورة غير مسددة بهذا الجزء.')) return; await api('DELETE', '/api/customer-receipts/advance/applications/' + un.dataset.un); await list(); try { loadAll(); } catch (x) { } return; }
      var cx = t.closest('[data-cx]'); if (cx) { if (!confirm('إلغاء الدفعة المقدمة ' + cx.dataset.cx + '؟')) return; await api('POST', '/api/customer-receipts/' + encodeURIComponent(cx.dataset.cx) + '/cancel'); await list(); try { loadAll(); } catch (x) { } return; }
      var ap = t.closest('[data-ap]'); if (ap) {
        var open = await api('GET', '/api/customer-receipts/open-invoices/' + encodeURIComponent(ap.dataset.c));
        open = (open || []).filter(function (x) { return !x.is_opening; });
        if (!open.length) { err.textContent = 'لا توجد فواتير مفتوحة لهذا العميل'; return; }
        var txt = open.map(function (x, i) { return (i + 1) + ') ' + x.inv_number + ' — المتبقي ' + money(x.outstanding); }).join('\n');
        var pick = prompt('اختر رقم الفاتورة للتسوية:\n' + txt, '1'); if (!pick) return;
        var inv = open[parseInt(pick, 10) - 1] || open.find(function (x) { return x.inv_number === pick.trim(); }); if (!inv) { err.textContent = 'اختيار غير صحيح'; return; }
        var def = Math.min(Number(ap.dataset.r), Number(inv.outstanding));
        var amt = parseFloat(prompt('مبلغ التسوية (الحد الأقصى ' + money(def) + '):', def.toFixed(2))); if (!amt) return;
        await api('POST', '/api/customer-receipts/advance/apply', { receipt_number: ap.dataset.ap, inv_number: inv.inv_number, amount: amt }); await list(); try { loadAll(); } catch (x) { }
      }
    } catch (x) { err.textContent = x.message || 'تعذّر التنفيذ'; }
  });

  /* ---------- صندوق الخصم داخل نموذج الفاتورة ---------- */
  async function refreshBox() {
    css(); var form = $('siNewFormBox'); if (!form) return;
    var box = $('siAdvBox');
    if (!box) { box = document.createElement('div'); box.id = 'siAdvBox'; var tb = form.querySelector('.totals-box'); if (!tb) return; tb.parentNode.insertBefore(box, tb.nextSibling); }
    var cu = ($('siCustomer') || {}).value || '';
    if (!cu || window.__siEditing || ($('siDeliveryNote') || {}).value === undefined && false) { box.style.display = 'none'; box.innerHTML = ''; return; }
    var rows = []; try { rows = cache[cu] || (cache[cu] = await api('GET', '/api/customer-receipts/advances?customer_code=' + encodeURIComponent(cu) + '&only_open=true')); } catch (e) { rows = []; }
    rows = rows.filter(function (r) { return r.remaining > 0.005; });
    if (!rows.length) { box.style.display = 'none'; box.innerHTML = ''; return; }
    var total = Number(String(($('siTotal') || {}).textContent).replace(/[^\d.\-]/g, '')) || 0, keepOn = box.querySelector('#siAdvOn') ? box.querySelector('#siAdvOn').checked : true, keepRc = box.querySelector('#siAdvRc') ? box.querySelector('#siAdvRc').value : '';
    var sel = rows.find(function (r) { return r.receipt_number === keepRc; }) || rows[0];
    box.style.display = 'flex';
    box.innerHTML = '<label><input type="checkbox" id="siAdvOn"' + (keepOn ? ' checked' : '') + '> 💰 خصم من دفعة مقدمة</label><select id="siAdvRc">' + rows.map(function (r) { return '<option value="' + esc(r.receipt_number) + '"' + (r.receipt_number === sel.receipt_number ? ' selected' : '') + '>' + esc(r.receipt_number) + ' — متبقي ' + money(r.remaining) + '</option>'; }).join('') + '</select><span>المبلغ:</span><input type="number" id="siAdvAmt" min="0" step="0.01" value="' + Math.max(0, Math.min(sel.remaining, total)).toFixed(2) + '"><small style="color:#2e7d32">تُسوّى تلقائياً عند الحفظ</small>';
    box.dataset.max = sel.remaining;
  }
  function advancePayload() {
    var box = $('siAdvBox'); if (!box || box.style.display === 'none' || !$('siAdvOn') || !$('siAdvOn').checked) return {};
    var amt = parseFloat($('siAdvAmt').value) || 0; if (amt <= 0) return {};
    return { advance_receipt: $('siAdvRc').value, advance_amount: amt };
  }
  document.addEventListener('change', function (e) { if (e.target && (e.target.id === 'siCustomer' || e.target.id === 'siAdvRc')) { setTimeout(refreshBox, 50); } });
  function wrap() {
    var rc = window.recalcSiTotals; if (typeof rc === 'function' && !rc.__adv && !window.__advrc) { window.__advrc = true; var w = function () { var r = rc.apply(this, arguments); try { var b = $('siAdvBox'); if (b && b.style.display !== 'none' && $('siAdvAmt')) { var tot = Number(String(($('siTotal') || {}).textContent).replace(/[^\d.\-]/g, '')) || 0, mx = Number(b.dataset.max) || 0; $('siAdvAmt').value = Math.max(0, Math.min(mx, tot)).toFixed(2); } } catch (e) { } return r; }; w.__adv = true; window.recalcSiTotals = w; try { recalcSiTotals = w; } catch (e) { } }
    var sb = window.submitSalesInvoice;
    if (typeof sb === 'function' && !sb.__adv) {
      var s2 = function () { window.__advPayload = advancePayload(); var r = sb.apply(this, arguments); return Promise.resolve(r).then(function (x) { cache = {}; setTimeout(refreshBox, 600); return x; }); }; s2.__adv = true; window.submitSalesInvoice = s2; try { submitSalesInvoice = s2; } catch (e) { }
    }
    var t = window.toggleSalesInvoiceNewForm;
    if (typeof t === 'function' && !t.__adv) { var w3 = function () { var r = t.apply(this, arguments); cache = {}; setTimeout(refreshBox, 80); return r; }; w3.__adv = true; window.toggleSalesInvoiceNewForm = w3; try { toggleSalesInvoiceNewForm = w3; } catch (e) { } }
    var act = document.querySelector('#panel-sales_invoices .po-actions');
    if (act && !$('siAdvBtn')) { var b = document.createElement('button'); b.className = 'btn secondary'; b.id = 'siAdvBtn'; b.textContent = '💰 دفعات مقدمة'; b.onclick = openModal; act.insertBefore(b, act.firstChild); }
  }
  document.addEventListener('erp:loaded', function () { setTimeout(wrap, 120); });
  if (document.readyState !== 'loading') setTimeout(wrap, 400); else document.addEventListener('DOMContentLoaded', function () { setTimeout(wrap, 400); });
  window.SalesAdvances = { open: openModal, refresh: refreshBox };
})();
