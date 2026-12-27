/* v92 — شاشة فاتورة المبيعات: إضافة عميل سريعة، تضييق الحقول، إخفاء ضريبة الصفر، مسودات، سجل نشاط، مرتجع من الفاتورة،
   وطباعة الفاتورة برمز QR مطابق لمتطلبات هيئة الزكاة والضريبة والجمارك (المرحلة الأولى — الفاتورة الضريبية المبسطة). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (v) { try { return fmt(v); } catch (e) { return (Number(v) || 0).toFixed(2); } };
  var r2 = function (n) { return Math.round((Number(n) || 0) * 100) / 100; };

  /* ================= CSS ================= */
  function css() {
    if ($('seCss')) return;
    var s = document.createElement('style'); s.id = 'seCss';
    s.textContent =
      /* حقول الأسطر أضيق */
      '#siManualLinesWrap table.line-items{table-layout:fixed;width:100%}' +
      '#siManualLinesWrap thead th:nth-child(1){width:auto!important}#siManualLinesWrap thead th:nth-child(2){width:92px!important}' +
      '#siManualLinesWrap thead th:nth-child(3){width:118px!important}#siManualLinesWrap thead th:nth-child(4){width:78px!important}' +
      '#siManualLinesWrap thead th:nth-child(5){width:112px!important}#siManualLinesWrap thead th:nth-child(6){width:108px!important}#siManualLinesWrap thead th:nth-child(7){width:46px!important}' +
      '#siLinesBody td{vertical-align:middle}#siLinesBody input[type=number]{width:100%;max-width:100px;text-align:center;box-sizing:border-box}' +
      '#siLinesBody select.unit-line-select{width:100%;max-width:112px}' +
      /* نوافذ */
      '.se-ov{position:fixed;inset:0;background:rgba(15,25,40,.5);z-index:9400;display:flex;align-items:flex-start;justify-content:center;padding:5vh 12px;overflow:auto;direction:rtl}' +
      '.se-box{background:#fff;border-radius:16px;width:100%;max-width:520px;box-shadow:0 24px 60px rgba(0,0,0,.3);overflow:hidden}.se-box.wide{max-width:860px}' +
      '.se-hd{display:flex;align-items:center;gap:10px;padding:13px 18px;background:#0f2744;color:#fff}.se-hd h3{margin:0;font-size:15px;flex:1}' +
      '.se-hd button{background:rgba(255,255,255,.12);color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:9px;padding:5px 11px;font:inherit;cursor:pointer}' +
      '.se-bd{padding:16px 18px}.se-bd label{display:block;font-size:12px;color:#64748b;margin:8px 0 4px}' +
      '.se-bd input,.se-bd select{width:100%;box-sizing:border-box;height:40px;border:1px solid #cbd5e1;border-radius:9px;padding:0 10px;font:inherit}' +
      '.se-err{color:#b3261e;font-size:12.5px;min-height:18px;margin-top:8px;font-weight:700}.se-ft{display:flex;gap:8px;margin-top:12px}' +
      '.se-g2{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}.se-tbl{width:100%;border-collapse:collapse;font-size:13.5px}.se-tbl th{background:#f3f6fb;text-align:right;padding:8px 6px;color:#475569}.se-tbl td{padding:8px 6px;border-top:1px solid #e5e7eb}' +
      '.se-tbl .n{text-align:center}.se-tbl input{height:34px;max-width:110px;text-align:center}.se-note{background:#eef4ff;border-radius:10px;padding:9px 12px;font-size:12.5px;color:#1d4a85;margin-bottom:10px;line-height:1.8}' +
      '.se-draftbar{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}';
    document.head.appendChild(s);
  }

  /* ================= إخفاء الضريبة عند الصفر ================= */
  function wrapTotals() {
    var prev = window.recalcSiTotals; if (typeof prev !== 'function' || prev.__se) return;
    var w = function () {
      var r = prev.apply(this, arguments);
      try {
        var row = $('siTaxAmount') && $('siTaxAmount').parentElement;
        var tax = parseFloat(String(($('siTaxAmount') || {}).textContent || '0').replace(/,/g, '')) || 0;
        if (row) row.style.display = tax > 0 ? '' : 'none';
        var sub = $('siSubtotal') && $('siSubtotal').parentElement;
        if (sub) sub.style.display = tax > 0 ? '' : 'none';        // بدون ضريبة: الصافي = الإجمالي فلا داعي لتكراره
      } catch (e) { }
      return r;
    };
    w.__se = true; window.recalcSiTotals = w; try { recalcSiTotals = w; } catch (e) { }
  }

  /* ================= إضافة عميل جديد ================= */
  function customerQuickAdd(name, done) {
    css();
    var ov = document.createElement('div'); ov.className = 'se-ov'; ov.id = 'seCust';
    ov.innerHTML = '<div class="se-box"><div class="se-hd"><h3>👤 إضافة عميل جديد</h3><button type="button" id="seCX">✕</button></div><div class="se-bd">' +
      '<label>اسم العميل *</label><input id="seCName" autocomplete="off" value="' + esc(name || '') + '">' +
      '<div class="se-g2"><div><label>الجوال / الهاتف</label><input id="seCPhone" inputmode="tel" autocomplete="off"></div><div><label>مدة السداد (أيام)</label><input id="seCTerms" type="number" min="0" value="0"></div></div>' +
      '<label>البريد الإلكتروني</label><input id="seCEmail" type="email" autocomplete="off">' +
      '<div class="se-err" id="seCErr"></div><div class="se-ft"><button type="button" class="btn" id="seCSave">💾 حفظ واختيار العميل</button><button type="button" class="btn secondary" id="seCCancel">إلغاء</button></div></div></div>';
    document.body.appendChild(ov);
    var close = function () { ov.remove(); };
    $('seCX').onclick = $('seCCancel').onclick = close;
    var save = async function () {
      var nm = $('seCName').value.trim(), er = $('seCErr'); er.textContent = '';
      if (!nm) { er.textContent = 'اكتب اسم العميل'; return; }
      var norm = function (s) { return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase(); };
      var dup = (customers || []).find(function (c) { return norm(c.name) === norm(nm); });
      if (dup) { close(); if (done) done(dup); return; }                     // موجود بنفس الاسم: نختاره فقط
      var btn = $('seCSave'); btn.disabled = true;
      try {
        var c = await api('POST', '/api/customers', {
          name: nm, phone: $('seCPhone').value.trim() || null, email: $('seCEmail').value.trim() || null,
          payment_terms_days: parseInt($('seCTerms').value) || 0
        });
        if (typeof customers !== 'undefined' && customers) customers.push(c);
        close(); if (done) done(c);
        if (typeof loadAll === 'function') loadAll();
      } catch (e) { er.textContent = 'تعذر الحفظ: ' + (e && e.message || e); btn.disabled = false; }
    };
    $('seCSave').onclick = save;
    $('seCName').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); save(); } else if (e.key === 'Escape') close(); });
    setTimeout(function () { var i = $('seCName'); i.focus(); i.select(); }, 30);
  }
  window.customerActions = function () {
    return {
      alwaysActions: true,
      actions: [{
        label: function (q) { return q ? '➕ إضافة «' + q + '» كعميل جديد' : '➕ إضافة عميل جديد…'; },
        run: function (q, h) {
          customerQuickAdd(q, function (c) {
            var sels = ['siCustomer', 'soCustomer', 'sqCustomer', 'srCustomer', 'dnCustomer'].map($).filter(Boolean);
            sels.forEach(function (s) {
              if (![].some.call(s.options, function (o) { return o.value === c.code; })) s.add(new Option(c.name + ' (' + c.code + ')', c.code));
              if (s.__ss) s.__ss.refresh();
            });
            if (h && h.refreshOptions) h.refreshOptions();
            if (h && h.select) h.select(c.code);
            if (typeof onSiCustomerChange === 'function') try { onSiCustomerChange(); } catch (e) { }
          });
        }
      }]
    };
  };

  /* ================= بيانات المنشأة ================= */
  var company = null;
  async function getCompany(force) {
    if (company && !force) return company;
    try { company = await api('GET', '/api/app-settings/company'); } catch (e) { company = company || {}; }
    return company;
  }
  function companyForm(done, why) {
    if (why) { try { alert(why); } catch (e) { } }
    if (window.CompanyProfile) window.CompanyProfile.open();       // شاشة «معلومات الحساب» هي المصدر الرسمي لبيانات المنشأة
  }

  /* ================= ZATCA TLV / QR (المرحلة الأولى) ================= */
  function utf8(str) { return new TextEncoder().encode(String(str)); }
  function tlv(tag, value) { var v = utf8(value); if (v.length > 255) v = v.slice(0, 255); var out = new Uint8Array(v.length + 2); out[0] = tag; out[1] = v.length; out.set(v, 2); return out; }
  function zatcaBase64(seller, vat, ts, total, vatAmt) {
    var parts = [tlv(1, seller), tlv(2, vat), tlv(3, ts), tlv(4, total), tlv(5, vatAmt)];
    var len = parts.reduce(function (a, p) { return a + p.length; }, 0), buf = new Uint8Array(len), o = 0;
    parts.forEach(function (p) { buf.set(p, o); o += p.length; });
    var bin = ''; for (var i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
    return btoa(bin);
  }
  function qrSvg(text, px) {
    if (typeof qrcode !== 'function') return '';
    var q = qrcode(0, 'M'); q.addData(text, 'Byte'); q.make();
    var n = q.getModuleCount(), cell = Math.max(2, Math.floor((px || 150) / (n + 2)));
    return q.createSvgTag({ cellSize: cell, margin: cell, scalable: true });
  }
  function invTimestamp(inv) {
    var d = String(inv.inv_date || '').slice(0, 10), t = '00:00:00';
    if (inv.created_at) { var s = String(inv.created_at); if (!/[zZ]|[+-]\d\d:?\d\d$/.test(s)) s += 'Z'; var x = new Date(s); if (!isNaN(x)) { var p = function (n) { return String(n).padStart(2, '0'); }; t = p(x.getUTCHours()) + ':' + p(x.getUTCMinutes()) + ':' + p(x.getUTCSeconds()); } }
    return d + 'T' + t + 'Z';
  }

  /* حساب أسطر الفاتورة للعرض (الخاضع للضريبة / الضريبة / الشامل) بما يطابق إجماليات الفاتورة المخزَّنة */
  function allLines(inv) {   // بنود الفاتورة + الرسوم «داخل الفاتورة» كبنود (خاضعة للضريبة)
    var ch = (inv.charges || []).filter(function (c) { return c.mode !== 'outside'; }).map(function (c) { return { item_id: 0, description: c.name, qty: 1, unit_price: Number(c.amount) || 0, tax_exempt: false, unit_factor: 1, __charge: true }; });
    return (inv.lines || []).concat(ch);
  }
  function computeLines(inv) {
    var L = allLines(inv).map(function (l) { return { l: l, ex: !!l.tax_exempt, gross: (Number(l.qty) || 0) * (Number(l.unit_price) || 0) }; });
    var sub = Number(inv.subtotal) || 0, tax = Number(inv.tax_amount) || 0, total = Number(inv.total) || 0;
    var sum = L.reduce(function (a, x) { return a + x.gross; }, 0), exSum = L.reduce(function (a, x) { return a + (x.ex ? x.gross : 0); }, 0);
    var rate = (sub - exSum) > 0 ? tax / (sub - exSum) : 0, incl = tax > 0 && Math.abs(sum - total) < Math.abs(sum - sub);
    var lastT = -1; L.forEach(function (x, i) { if (!x.ex) lastT = i; });
    var taxSum = 0, subSum = 0;
    L.forEach(function (x, i) {
      var taxable = (incl && !x.ex) ? x.gross / (1 + rate) : x.gross;
      x.taxable = r2(taxable); x.vat = x.ex ? 0 : r2(taxable * rate);
      if (i === lastT || (lastT < 0 && i === L.length - 1)) { x.taxable = r2(sub - subSum - L.slice(i + 1).reduce(function (a, y) { return a + y.gross; }, 0)); x.vat = r2(tax - taxSum); }   // فروق التقريب على آخر سطر خاضع
      subSum += x.taxable; taxSum += x.vat; x.total = r2(x.taxable + x.vat);
      x.unitEx = (Number(x.l.qty) || 0) ? r2(x.taxable / Number(x.l.qty)) : 0;
    });
    return { rows: L, rate: rate, incl: incl };
  }

  async function printInvoice(invNumber) {
    if (window.PrintEngine) { var c0 = await getCompany(true); if (!c0.name_ar || !c0.vat_number) { companyForm(null, 'لطباعة فاتورة مطابقة لمتطلبات هيئة الزكاة والضريبة والجمارك أدخل اسم المنشأة والرقم الضريبي في «الإعدادات العامة ← معلومات الحساب» ثم أعد الطباعة.'); return; } return window.PrintEngine.print('sales_invoice', invNumber); }
    var inv = (salesInvoices || []).find(function (i) { return i.inv_number === invNumber; });
    if (!inv) { alert('تعذّر العثور على الفاتورة'); return; }
    var co = await getCompany(true);
    if (!co.name_ar || !co.vat_number) {
      companyForm(null, 'لطباعة فاتورة مطابقة لمتطلبات هيئة الزكاة والضريبة والجمارك أدخل اسم المنشأة والرقم الضريبي في «الإعدادات العامة ← معلومات الحساب» ثم أعد الطباعة.');
      return;
    }
    var w = window.open('', '_blank');
    if (!w) { alert('يرجى السماح بفتح النوافذ المنبثقة للطباعة'); return; }
    w.document.open(); w.document.write(buildPrintHtml(inv, co)); w.document.close();
  }

  function buildPrintHtml(inv, co) {
    var cust = (customers || []).find(function (c) { return c.code === inv.customer_code; });
    var CP = window.CompanyProfile; var cl = computeLines(inv), hasTax = Number(inv.tax_amount) > 0;
    var b64 = zatcaBase64(co.name_ar, co.vat_number, invTimestamp(inv), r2(inv.total).toFixed(2), r2(inv.tax_amount).toFixed(2));
    var qr = qrSvg(b64, 170);
    var rows = cl.rows.map(function (x, i) {
      var it = (items || []).find(function (k) { return k.id === x.l.item_id; });
      return '<tr><td class="c">' + (i + 1) + '</td><td>' + esc(it ? it.name : (x.l.description || x.l.item_id)) + (it ? '<small>' + esc(it.code) + '</small>' : '') + '</td>' +
        '<td class="n">' + money(x.l.qty) + '</td><td class="c">' + esc(it ? it.unit : '') + '</td><td class="n">' + money(x.unitEx) + '</td>' +
        '<td class="n">' + money(x.taxable) + '</td>' + (hasTax ? '<td class="n">' + money(x.vat) + '</td>' : '') + '<td class="n">' + money(x.total) + '</td></tr>';
    }).join('');
    var title = hasTax ? ((cust && cust.customer_type === 'commercial') ? 'فاتورة ضريبية' : 'فاتورة ضريبية مبسطة') : 'فاتورة مبيعات';
    var tsShow = String(inv.inv_date || '') + (inv.created_at ? ' ' + new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(inv.created_at) ? inv.created_at : inv.created_at + 'Z').toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' }) : '');
    return '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>' + CP.PRINT_CSS + '</style><title>' + esc(title) + ' ' + esc(inv.inv_number) + '</title><style>' +
      '*{box-sizing:border-box}body{font-family:Tahoma,Arial,sans-serif;margin:0;background:#eef1f5;color:#111;font-size:13px}' +
      '.bar{position:sticky;top:0;background:#0f2744;padding:10px 16px;display:flex;gap:10px}.bar button{background:#1565c0;color:#fff;border:0;border-radius:8px;padding:8px 18px;font:inherit;cursor:pointer;font-weight:700}' +
      '.page{width:210mm;min-height:297mm;margin:14px auto;background:#fff;padding:14mm 13mm;position:relative}' +
      '.hd{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #0f2744;padding-bottom:10px;margin-bottom:12px}' +
      '.co h1{margin:0 0 4px;font-size:20px;color:#0f2744}.co div{color:#334;line-height:1.7}.tt{text-align:left}.tt h2{margin:0;font-size:19px;color:#0f2744}.tt .en{color:#667;font-size:11px;letter-spacing:.5px}' +
      '.meta{display:grid;grid-template-columns:1fr 1fr;gap:6px 18px;border:1px solid #cfd6e0;border-radius:8px;padding:10px 12px;margin-bottom:12px}.meta b{color:#555;font-weight:600;margin-inline-end:6px}' +
      'table{width:100%;border-collapse:collapse;margin-top:6px}th{background:#0f2744;color:#fff;padding:7px 5px;font-size:12px}td{border:1px solid #d5dbe4;padding:6px 5px}td small{display:block;color:#889;font-size:10px}' +
      '.n{text-align:left;direction:ltr;white-space:nowrap}.c{text-align:center}' +
      '.bot{display:flex;justify-content:space-between;align-items:flex-end;margin-top:16px;gap:20px}.qr{text-align:center;width:180px}.qr svg{width:170px;height:170px}.qr small{display:block;color:#667;font-size:10px;margin-top:3px}' +
      '.tot{min-width:280px}.tot div{display:flex;justify-content:space-between;padding:6px 10px;border-bottom:1px solid #e3e7ee}.tot .g{background:#0f2744;color:#fff;font-weight:800;font-size:15px;border:0}' +
      '.foot{margin-top:18px;color:#778;font-size:11px;text-align:center;border-top:1px dashed #cbd}.wm{position:absolute;top:42%;right:18%;font-size:90px;color:rgba(200,30,30,.18);transform:rotate(-24deg);font-weight:900;pointer-events:none}' +
      '@media print{body{background:#fff}.bar{display:none}.page{margin:0;box-shadow:none;width:auto;min-height:0;padding:8mm}@page{size:A4;margin:8mm}}' +
      '</style></head><body><div class="bar"><button onclick="window.print()">🖨️ طباعة / حفظ PDF</button></div><div class="page">' +
      (inv.status === 'cancelled' ? '<div class="wm">ملغاة</div>' : '') +
      CP.printHeaderHtml(co, title, (hasTax ? ((cust && cust.customer_type === 'commercial') ? 'Tax Invoice' : 'Simplified Tax Invoice') : 'Sales Invoice')) +
      '<div class="meta"><div><b>رقم الفاتورة:</b>' + esc(inv.inv_number) + '</div><div><b>التاريخ والوقت:</b>' + esc(tsShow) + '</div>' +
      '<div><b>العميل:</b>' + esc(cust ? cust.name : inv.customer_code) + '</div>' + (cust && cust.vat_number ? '<div><b>الرقم الضريبي للعميل:</b>' + esc(cust.vat_number) + '</div>' : '') + (cust && (cust.street || cust.city) ? '<div><b>عنوان العميل:</b>' + esc([cust.building_no, cust.street, cust.district, cust.city, cust.postal_code].filter(Boolean).join('، ')) + '</div>' : '') + '<div><b>تاريخ الاستحقاق:</b>' + esc(inv.due_date || inv.inv_date) + '</div>' +
      (inv.customer_ref_number ? '<div><b>مرجع العميل:</b>' + esc(inv.customer_ref_number) + '</div>' : '') + '</div>' +
      '<table><thead><tr><th>#</th><th>الصنف / الوصف</th><th>الكمية</th><th>الوحدة</th><th>سعر الوحدة' + (hasTax ? ' (بدون ضريبة)' : '') + '</th><th>' + (hasTax ? 'الخاضع للضريبة' : 'الإجمالي') + '</th>' + (hasTax ? '<th>الضريبة ' + (cl.rate ? '(' + (+(cl.rate * 100).toFixed(2)) + '%)' : '') + '</th>' : '') + '<th>' + (hasTax ? 'الإجمالي شامل الضريبة' : 'المجموع') + '</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="bot"><div class="qr">' + (inv.status === 'cancelled' ? '' : qr + '<small>رمز QR — هيئة الزكاة والضريبة والجمارك</small>') + '</div>' +
      '<div class="tot">' + (hasTax ? '<div><span>الإجمالي بدون ضريبة</span><b>' + money(inv.subtotal) + '</b></div><div><span>ضريبة القيمة المضافة</span><b>' + money(inv.tax_amount) + '</b></div>' : '') +
      '<div class="g"><span>' + (hasTax ? 'إجمالي الفاتورة شامل الضريبة' : 'إجمالي الفاتورة') + '</span><b>' + money(inv.total) + ' ر.س</b></div></div></div>' +
      CP.printFooterHtml(co) + (co.invoice_footer ? '' : '<div class="foot">' + esc(co.name_ar) + ' — الرقم الضريبي ' + esc(co.vat_number) + ' — شكراً لتعاملكم معنا</div>') + '</div></body></html>';
  }

  /* ================= المسودات ================= */
  var DKEY = 'si_drafts_v1';
  function allDrafts() { try { var a = JSON.parse(localStorage.getItem(DKEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function putDrafts(a) { try { localStorage.setItem(DKEY, JSON.stringify(a)); } catch (e) { alert('تعذّر حفظ المسودة: مساحة التخزين ممتلئة'); } }
  function g(id) { var e = $(id); return e ? e.value : ''; }
  function setv(id, v) { var e = $(id); if (!e) return; e.value = v == null ? '' : v; e.dispatchEvent(new Event('change', { bubbles: true })); }
  function updCount() { var n = allDrafts().length; document.querySelectorAll('.si-draftcount').forEach(function (e) { e.textContent = n ? ' (' + n + ')' : ''; }); }
  function custName(c) { var x = (customers || []).find(function (k) { return k.code === c; }); return x ? x.name : (c || ''); }
  function saveDraft() {
    var lines = (siLines || []).filter(function (l) { return l.itemCode || l.free; }).map(function (l) { return { itemCode: l.itemCode, free: !!l.free, description: l.description || '', revAcc: l.revAcc || '', qty: l.qty, price: l.price, unit: l.unit, exempt: !!l.exempt, dpct: l.dpct || 0, damt: l.damt || 0 }; });
    var d = { dn: g('siDeliveryNote'), cust: g('siCustomer'), ref: g('siCustomerRef'), date: g('siDate'), terms: g('siTerms'), cc: g('siCostCenter'), wh: g('siWarehouse'), tax: g('siTaxType'), method: g('siTaxCalcMethod'), lines: lines, invd: window.SalesDisc ? SalesDisc.inv() : null, chg: window.SalesCharges ? SalesCharges.state() : [] };
    if (!d.cust && !lines.length) { var er = $('siErr'); if (er) er.textContent = 'لا يوجد ما يُحفظ كمسودة — اختر عميلاً أو أضف صنفاً أولاً'; return; }
    var a = allDrafts(), id = window.__siDraftId, i = id ? a.findIndex(function (x) { return x.id === id; }) : -1;
    d.id = id || ('S' + Date.now().toString(36)); d.at = Date.now();
    if (i >= 0) a[i] = d; else a.unshift(d);
    putDrafts(a); window.__siDraftId = null; siLines = [];
    toggleSalesInvoiceNewForm(false); updCount();
    if (window.showSavedBanner) showSavedBanner('تم حفظ فاتورة المبيعات كمسودة — افتحها من زر «المسودات»'); else alert('تم حفظ المسودة');
  }
  function totalOf(d) { return (d.lines || []).reduce(function (a, l) { return a + (Number(l.qty) || 0) * (Number(l.price) || 0); }, 0); }
  function openDraft(id) {
    var d = allDrafts().find(function (x) { return x.id === id; }); if (!d) return;
    var m = $('seDrafts'); if (m) m.remove();
    toggleSalesInvoiceNewForm(true);
    setv('siDeliveryNote', d.dn); setv('siCustomer', d.cust); setv('siCustomerRef', d.ref); setv('siDate', d.date); setv('siTerms', d.terms);
    setv('siCostCenter', d.cc); setv('siWarehouse', d.wh); setv('siTaxType', d.tax); setv('siTaxCalcMethod', d.method || 'exclusive');
    if (!d.dn) { var base = (typeof lineCounter !== 'undefined') ? lineCounter : 0; siLines = (d.lines || []).map(function (l, i) { return { id: ++lineCounter, itemCode: l.itemCode, free: !!l.free, description: l.description || '', revAcc: l.revAcc || '', qty: l.qty, price: l.price, unit: l.unit, exempt: !!l.exempt, dpct: l.dpct || 0, damt: l.damt || 0 }; }); if (window.SalesDisc && d.invd) SalesDisc.setInv(d.invd.pct, d.invd.amt); if (window.SalesCharges) SalesCharges.load(d.chg || []); if (!siLines.length) addSiLine(); else renderSiLines(); }
    window.__siDraftId = id;
    var er = $('siErr'); if (er) er.textContent = '';
    try { recalcSiTotals(); } catch (e) { }
  }
  function delDraft(id) { if (!confirm('حذف هذه المسودة نهائياً؟')) return; putDrafts(allDrafts().filter(function (x) { return x.id !== id; })); updCount(); listDrafts(); }
  function listDrafts() {
    css(); var old = $('seDrafts'); if (old) old.remove();
    var a = allDrafts(), ov = document.createElement('div'); ov.id = 'seDrafts'; ov.className = 'se-ov';
    ov.innerHTML = '<div class="se-box wide"><div class="se-hd"><h3>📂 مسودات فواتير المبيعات</h3><button type="button" id="seDX">✕ إغلاق</button></div><div class="se-bd">' +
      (a.length ? '<table class="se-tbl"><thead><tr><th>العميل</th><th>الأصناف</th><th>القيمة التقريبية</th><th>آخر حفظ</th><th></th></tr></thead><tbody>' +
        a.map(function (d) { return '<tr><td><b>' + esc(custName(d.cust) || '— بدون عميل —') + '</b></td><td>' + (d.lines || []).length + '</td><td>' + money(totalOf(d)) + '</td><td>' + new Date(d.at).toLocaleString('ar-EG') + '</td><td style="white-space:nowrap"><button type="button" class="btn" data-open="' + d.id + '">فتح وإكمال</button> <button type="button" class="btn secondary" data-del="' + d.id + '">🗑</button></td></tr>'; }).join('') + '</tbody></table>'
        : '<div style="padding:18px;text-align:center;color:#64748b">لا توجد مسودات. من نموذج الفاتورة اضغط «💾 حفظ كمسودة».</div>') +
      '<div style="margin-top:10px;color:#64748b;font-size:12px">المسودات تُحفظ على هذا المتصفح/الجهاز فقط.</div></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', function (e) {
      if (e.target === ov || e.target.id === 'seDX') { ov.remove(); return; }
      var o = e.target.closest('[data-open]'); if (o) { openDraft(o.dataset.open); return; }
      var x = e.target.closest('[data-del]'); if (x) delDraft(x.dataset.del);
    });
  }
  function wrapSubmit() {
    var prev = window.submitSalesInvoice; if (typeof prev !== 'function' || prev.__se) return;
    var w = async function () {
      var before = (salesInvoices || []).length, id = window.__siDraftId;
      var r = await prev.apply(this, arguments);
      if (id && (salesInvoices || []).length > before) { putDrafts(allDrafts().filter(function (x) { return x.id !== id; })); window.__siDraftId = null; updCount(); }
      return r;
    };
    w.__se = true; window.submitSalesInvoice = w; try { submitSalesInvoice = w; } catch (e) { }
  }

  /* ================= مرتجع من الفاتورة ================= */
  function returnModal(invNumber) {
    css();
    var inv = (salesInvoices || []).find(function (i) { return i.inv_number === invNumber; });
    if (!inv) return;
    if (inv.status === 'cancelled') { alert('لا يمكن إنشاء مرتجع على فاتورة ملغاة'); return; }
    var by = {};
    (inv.lines || []).forEach(function (l) {
      var it = (items || []).find(function (i) { return i.id === l.item_id; });
      var o = by[l.item_id] || (by[l.item_id] = { item: it, id: l.item_id, qty: 0, val: 0, ret: 0, q: 0 });
      o.qty += Number(l.qty) || 0; o.val += (Number(l.qty) || 0) * (Number(l.unit_price) || 0);
    });
    (salesReturns || []).filter(function (r) { return r.inv_number === invNumber && r.status !== 'cancelled'; })
      .forEach(function (r) { (r.lines || []).forEach(function (l) { if (by[l.item_id]) by[l.item_id].ret += Number(l.qty) || 0; }); });
    var G = Object.keys(by).map(function (k) { var o = by[k]; o.price = o.qty ? o.val / o.qty : 0; o.avail = Math.max(0, +(o.qty - o.ret).toFixed(4)); return o; }).filter(function (o) { return o.item; });
    var old = $('seRet'); if (old) old.remove();
    var ov = document.createElement('div'); ov.className = 'se-ov'; ov.id = 'seRet';
    ov.innerHTML = '<div class="se-box wide"><div class="se-hd"><h3>↩️ مرتجع من الفاتورة ' + esc(invNumber) + '</h3><button type="button" id="seRX">✕ إغلاق</button></div><div class="se-bd">' +
      '<div class="se-note">أدخل الكمية المرتجعة لكل صنف (حتى المتاح). تعود الكمية للمخزون ويُرحَّل قيد عكسي تناسبي مع الضريبة.</div>' +
      '<div style="max-width:220px"><label>تاريخ المرتجع</label><input type="date" id="seRDate" value="' + new Date().toISOString().slice(0, 10) + '"></div>' +
      '<table class="se-tbl" style="margin-top:10px"><thead><tr><th>الصنف</th><th class="n">بالفاتورة</th><th class="n">أُرجع سابقاً</th><th class="n">المتاح</th><th class="n">كمية المرتجع</th><th class="n">السعر</th><th class="n">القيمة</th></tr></thead><tbody>' +
      G.map(function (g, i) { return '<tr><td>' + esc(g.item.code) + ' — ' + esc(g.item.name) + '</td><td class="n">' + money(g.qty) + '</td><td class="n">' + money(g.ret) + '</td><td class="n">' + money(g.avail) + '</td><td class="n"><input class="se-rin" data-i="' + i + '" type="number" step="any" min="0" max="' + g.avail + '" placeholder="0"' + (g.avail <= 0 ? ' disabled' : '') + '></td><td class="n">' + money(g.price) + '</td><td class="n" id="seRV' + i + '">0.00</td></tr>'; }).join('') +
      '</tbody></table><div style="margin-top:10px;display:flex;justify-content:space-between;align-items:center"><button type="button" class="btn secondary" id="seRAll">إرجاع الكل</button><b id="seRTot">قيمة المرتجع: 0.00</b></div>' +
      '<div class="se-err" id="seRErr"></div><div class="se-ft"><button type="button" class="btn" id="seRSave">💾 حفظ المرتجع</button><button type="button" class="btn secondary" id="seRCancel">إلغاء</button></div></div></div>';
    document.body.appendChild(ov);
    var close = function () { ov.remove(); };
    var tot = function () { var t = G.reduce(function (a, g) { return a + g.q * g.price; }, 0); $('seRTot').textContent = 'قيمة المرتجع (قبل الضريبة عند اختلافها): ' + money(t); };
    $('seRX').onclick = $('seRCancel').onclick = close;
    ov.addEventListener('input', function (e) {
      var el = e.target; if (!el.classList.contains('se-rin')) return;
      var g = G[+el.dataset.i], v = parseFloat(el.value) || 0; if (v < 0) v = 0; if (v > g.avail) { v = g.avail; el.value = v; }
      g.q = v; $('seRV' + el.dataset.i).textContent = money(v * g.price); tot();
    });
    $('seRAll').onclick = function () { ov.querySelectorAll('.se-rin:not([disabled])').forEach(function (el) { el.value = el.max; el.dispatchEvent(new Event('input', { bubbles: true })); }); };
    $('seRSave').onclick = async function () {
      var er = $('seRErr'); er.textContent = '';
      var lines = G.filter(function (g) { return g.q > 0; }).map(function (g) { return { item_code: g.item.code, qty: g.q }; });
      if (!$('seRDate').value) { er.textContent = 'أدخل تاريخ المرتجع'; return; }
      if (!lines.length) { er.textContent = 'أدخل كمية مرتجع لصنف واحد على الأقل'; return; }
      var b = $('seRSave'); b.disabled = true;
      try {
        var r = await api('POST', '/api/sales-returns', { rt_date: $('seRDate').value, inv_number: invNumber, lines: lines });
        close(); var v = $('siViewDialog'); if (v) v.remove();
        await loadAll();
        if (window.showSavedBanner) showSavedBanner('تم حفظ المرتجع ' + (r && r.rt_number || '') + ' بنجاح'); else alert('تم حفظ المرتجع');
      } catch (e) { er.textContent = e && e.message || String(e); b.disabled = false; }
    };
  }

  /* ================= نافذة عرض الفاتورة: أزرار + مستندات مرتبطة + قيد + سجل نشاط ================= */
  function wrapView() {
    var prev = window.openSalesInvoiceView; if (typeof prev !== 'function' || prev.__se) return;
    var w = function (invNumber) {
      var r = prev.apply(this, arguments);
      try { decorateView(invNumber); } catch (e) { console.warn(e); }
      return r;
    };
    w.__se = true; window.openSalesInvoiceView = w; try { openSalesInvoiceView = w; } catch (e) { }
  }
  function decorateView(invNumber) {
    var dlg = $('siViewDialog'); if (!dlg) return;
    var inv = (salesInvoices || []).find(function (i) { return i.inv_number === invNumber; }); if (!inv) return;
    var head = dlg.querySelector('.rfq-section-head'), close = head && head.querySelector('button');
    if (head && close) {
      var wrap = document.createElement('span'); wrap.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
      wrap.innerHTML = '<button class="btn" data-a="print">🖨️ طباعة</button>' + (inv.status !== 'cancelled' ? '<button class="btn secondary" data-a="ret">↩️ مرتجع</button>' : '');
      close.parentNode.insertBefore(wrap, close); wrap.appendChild(close);
      wrap.addEventListener('click', function (e) { var a = e.target.closest('[data-a]'); if (!a) return; if (a.dataset.a === 'print') printInvoice(invNumber); else returnModal(invNumber); });
    }
    var box = dlg.querySelector('.box'); if (!box) return;
    box.style.maxWidth = box.style.maxWidth || '980px';
    box.insertAdjacentHTML('beforeend', '<div id="siVLinks"></div><div id="siVJournal"></div><div class="dl-sec">🕘 سجل النشاط (من فعل ماذا ومتى)</div><div id="siVAudit"><div class="dl-empty">جارٍ تحميل سجل النشاط…</div></div>');
    var DL = window.DocLinks; if (!DL) return; DL.css();
    dlg.addEventListener('click', function (e) { if (e.target.closest('a.doclink')) dlg.remove(); });
    api('GET', '/api/doc-links/sales_invoice/' + encodeURIComponent(invNumber)).then(function (c) {
      var links = c.links || [], b = $('siVLinks'); if (!b) return;
      var grp = {}, order = []; links.forEach(function (l) { var gg = l.group || 'مرتبطة'; if (!grp[gg]) { grp[gg] = []; order.push(gg); } grp[gg].push(l); });
      b.innerHTML = order.length ? '<div class="dl-sec">🔗 المستندات المرتبطة</div>' + order.map(function (gg) {
        return '<div class="dl-grp"><b>' + esc(gg) + '</b>' + grp[gg].map(function (l) {
          return '<div class="dl-lk"><span class="rel">' + esc(l.relation) + '</span>' + DL.link(l.type, l.ref, esc(l.label)) + '<span class="meta">' + [l.date, l.status ? '<span class="dl-st' + (l.status_raw === 'cancelled' ? ' bad' : '') + '">' + esc(l.status) + '</span>' : '', l.amount != null ? DL.money(l.amount) : ''].filter(Boolean).join(' · ') + '</span></div>';
        }).join('') + '</div>';
      }).join('') : '';
      var js = links.filter(function (l) { return l.type === 'journal_entry'; });
      return Promise.all(js.map(function (l) { return api('GET', '/api/doc-links/journal_entry/' + l.ref).then(function (j) { return { l: l, j: j }; }).catch(function () { return null; }); })).then(function (list) {
        list = list.filter(Boolean); var jb = $('siVJournal'); if (!jb || !list.length) return;
        jb.innerHTML = '<div class="dl-sec">📒 القيود المحاسبية</div>' + list.map(function (x) {
          var d = 0, cr = 0;
          return '<div class="dl-grp"><b>' + DL.link('journal_entry', x.l.ref, esc(x.l.label)) + (x.l.status ? ' <span class="dl-st' + (x.l.status_raw === 'cancelled' ? ' bad' : '') + '">' + esc(x.l.status) + '</span>' : '') + '</b>' +
            '<table class="dl-t"><thead><tr><th>الحساب</th><th>البيان</th><th>مدين</th><th>دائن</th></tr></thead><tbody>' +
            (x.j.lines || []).map(function (r) { d += r.debit; cr += r.credit; return '<tr><td>' + esc(r.account) + ' — ' + esc(r.account_name) + '</td><td>' + esc(r.description || '') + '</td><td class="n">' + (r.debit ? DL.money(r.debit) : '') + '</td><td class="n">' + (r.credit ? DL.money(r.credit) : '') + '</td></tr>'; }).join('') +
            '<tr><th colspan="2">الإجمالي</th><th class="n">' + DL.money(d) + '</th><th class="n">' + DL.money(cr) + '</th></tr></tbody></table></div>';
        }).join('<div style="height:10px"></div>');
      });
    }).catch(function () { });
    api('GET', '/api/audit/sales_invoice/' + encodeURIComponent(invNumber)).then(function (a) { var b = $('siVAudit'); if (b) b.innerHTML = DL.auditHtml(a); })
      .catch(function () { var b = $('siVAudit'); if (b) b.innerHTML = '<div class="dl-empty">تعذّر تحميل سجل النشاط.</div>'; });
  }

  /* ================= أزرار في القائمة والنموذج ================= */
  function wrapMenu() {
    var prev = window.toggleSiActionsMenu;
    if (typeof prev === 'function' && !prev.__se) {
      var w = function () {
        var r = prev.apply(this, arguments);
        var m = $('siActionsMenu');
        if (m && !m.querySelector('[data-se]')) {
          var b = document.createElement('button'); b.setAttribute('data-se', '1'); b.textContent = '🖨️ طباعة / PDF'; b.setAttribute('onclick', "siMenuRun('print')");
          var hr=m.querySelector('hr'); m.insertBefore(b, hr);
        }
        return r;
      };
      w.__se = true; window.toggleSiActionsMenu = w; try { toggleSiActionsMenu = w; } catch (e) { }
    }
    var pm = window.siMenuRun;
    if (typeof pm === 'function' && !pm.__se) {
      var w2 = function (action) {
        if (action === 'print') { var n = siMenuCurrentInv; closeSiActionsMenu(); if (n) printInvoice(n); return; }
        return pm.apply(this, arguments);
      };
      w2.__se = true; window.siMenuRun = w2; try { siMenuRun = w2; } catch (e) { }
    }
    var sr = window.startSalesReturnFromInvoice;
    if (typeof sr === 'function' && !sr.__se) {
      var w3 = function (n) { returnModal(n); }; w3.__se = true; window.startSalesReturnFromInvoice = w3; try { startSalesReturnFromInvoice = w3; } catch (e) { }
    }
  }
  function injectButtons() {
    var submit = document.querySelector('#siNewFormBox button[onclick="submitSalesInvoice()"]');
    if (submit && !$('siSaveDraft')) {
      var p = submit.parentNode; p.style.display = 'flex'; p.style.gap = '8px'; p.style.flexWrap = 'wrap';
      var b1 = document.createElement('button'); b1.type = 'button'; b1.className = 'btn secondary'; b1.id = 'siSaveDraft'; b1.textContent = '💾 حفظ كمسودة'; b1.onclick = saveDraft;
      var b2 = document.createElement('button'); b2.type = 'button'; b2.className = 'btn secondary'; b2.id = 'siOpenDrafts'; b2.innerHTML = '📂 المسودات<span class="si-draftcount"></span>'; b2.onclick = listDrafts;
      submit.after(b1); b1.after(b2);
    }
    var act = document.querySelector('#panel-sales_invoices .po-actions');
    if (act && !$('siDraftsTop')) {
      var b1 = document.createElement('button'); b1.className = 'btn secondary'; b1.id = 'siDraftsTop'; b1.innerHTML = '📂 المسودات<span class="si-draftcount"></span>'; b1.onclick = listDrafts;
      var b2 = document.createElement('button'); b2.className = 'btn secondary'; b2.id = 'siCompanyBtn'; b2.textContent = '🏢 بيانات المنشأة'; b2.title = 'تعديل بيانات المنشأة الرسمية (معلومات الحساب)'; b2.onclick = function () { companyForm(); };
      act.insertBefore(b1, act.firstChild);
      /* بيانات المنشأة واحدة للنظام كله ومحفوظة على الخادم: الزر لمن يملك تعديلها فقط (الآخرون يستخدمونها تلقائياً في الطباعة) */
      if (!window.LegendAuth || window.LegendAuth.can('gen_account', 'edit')) act.insertBefore(b2, act.firstChild);
    }
    updCount();
  }

  /* ================= الحفاظ على موضع المؤشر عند إعادة رسم أسطر الفاتورة (يمنع قفزة Tab إلى أول السطر) ================= */
  function wrapRender() {
    var prev = window.renderSiLines || (typeof renderSiLines === 'function' ? renderSiLines : null); if (typeof prev !== 'function' || prev.__se) return;
    function ctl(tr) { return Array.prototype.filter.call(tr.querySelectorAll('input:not([type=hidden]):not([type=checkbox]),select'), function (x) { return !x.disabled && x.offsetParent !== null; }); }
    var w = function () {
      var body = $('siLinesBody'), a = document.activeElement, info = null;
      try { if (body && a && a !== document.body && body.contains(a) && !(a.closest && a.closest('.ss'))) { var tr = a.closest('tr'), rows = Array.prototype.slice.call(body.querySelectorAll('tr')); info = { r: rows.indexOf(tr), c: ctl(tr).indexOf(a), ex: a.classList && a.classList.contains('si-ex') }; } } catch (e) { }
      var res = prev.apply(this, arguments);
      if (info && info.r >= 0 && info.c >= 0) setTimeout(function () {
        var b = $('siLinesBody'); if (!b) return; var cur = document.activeElement; if (cur && cur !== document.body && b.contains(cur)) return;
        var rows = b.querySelectorAll('tr'), tr = rows[info.r]; if (!tr) return;
        var el = info.ex ? tr.querySelector('.si-ex') : ctl(tr)[info.c]; if (el) { el.focus(); if (el.select && el.tagName === 'INPUT' && el.type !== 'checkbox') { try { el.select(); } catch (e) { } } }
      }, 40);
      return res;
    };
    w.__se = true; window.renderSiLines = w; try { renderSiLines = w; } catch (e) { }
  }

  function init() {
    css(); wrapRender(); wrapTotals(); wrapView(); wrapMenu(); wrapSubmit(); injectButtons();
    try { recalcSiTotals(); } catch (e) { }
  }
  window.SalesExt = { allLines: allLines, printInvoice: printInvoice, returnModal: returnModal, customerQuickAdd: customerQuickAdd, companyForm: companyForm, zatcaBase64: zatcaBase64, saveDraft: saveDraft, listDrafts: listDrafts, computeLines: computeLines, buildPrintHtml: buildPrintHtml };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  setTimeout(init, 1200); setTimeout(init, 3500);
  document.addEventListener('erp:loaded', init);
})();
