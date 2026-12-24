/* v96 — محرّك قوالب الطباعة: يحوّل أي مستند إلى «نموذج عرض» موحّد ثم يرسمه حسب القالب (A4 / A5 / حراري 80 / حراري 58).
   - TYPES: أنواع المستندات (أعمدة، بيانات، إجماليات، بيانات تجريبية، ومحوّل من سجل النظام).
   - القوالب تُخزَّن على الخادم (/api/app-settings/print-templates) وتُستخدم في كل شاشات الطباعة. */
(function () {
  'use strict';
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var n2 = function (v) { var x = Number(v); if (!isFinite(x)) x = 0; return x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var nq = function (v) { var x = Number(v); if (!isFinite(x)) x = 0; return x.toLocaleString('en-US', { maximumFractionDigits: 3 }); };
  var r2 = function (n) { return Math.round((Number(n) || 0) * 100) / 100; };
  var today = function () { return new Date().toISOString().slice(0, 10); };
  var G = function (name) { try { return (new Function('return typeof ' + name + '!=="undefined"?' + name + ':undefined'))(); } catch (e) { return undefined; } };

  /* ================= تفقيط المبلغ (ريال سعودي) ================= */
  var ONES = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
  var TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
  var HUND = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];
  function below1000(n) {
    var p = [], h = Math.floor(n / 100), r = n % 100;
    if (h) p.push(HUND[h]);
    if (r) { if (r < 20) p.push(ONES[r]); else { var o = r % 10, t = Math.floor(r / 10); p.push(o ? ONES[o] + ' و' + TENS[t] : TENS[t]); } }
    return p.join(' و');
  }
  function scale(n, one, two, few, many) { // اسم المرتبة (ألف/مليون…) مع العدد
    if (n === 1) return one; if (n === 2) return two; if (n >= 3 && n <= 10) return below1000(n) + ' ' + few; return below1000(n) + ' ' + many + (n % 100 >= 11 ? 'اً' : '');
  }
  function intWords(n) {
    if (n === 0) return 'صفر';
    var parts = [], b = Math.floor(n / 1e9), m = Math.floor((n % 1e9) / 1e6), t = Math.floor((n % 1e6) / 1e3), r = n % 1e3;
    if (b) parts.push(scale(b, 'مليار', 'ملياران', 'مليارات', 'مليار'));
    if (m) parts.push(scale(m, 'مليون', 'مليونان', 'ملايين', 'مليون'));
    if (t) parts.push(scale(t, 'ألف', 'ألفان', 'آلاف', 'ألف'));
    if (r) parts.push(below1000(r));
    return parts.join(' و');
  }
  function tafqeet(amount) {
    var a = Math.abs(Number(amount) || 0), ri = Math.floor(a + 1e-9), ha = Math.round((a - ri) * 100);
    if (ha >= 100) { ri += 1; ha = 0; }
    var unit = function (n, one, two, few, many) { return n === 1 ? one : n === 2 ? two : (n >= 3 && n <= 10) ? intWords(n) + ' ' + few : intWords(n) + ' ' + many; };
    var s = ri ? (ri === 1 ? 'ريال سعودي واحد' : ri === 2 ? 'ريالان سعوديان' : intWords(ri) + ((ri % 100 >= 3 && ri % 100 <= 10) ? ' ريالات سعودية' : (ri % 100 === 0 ? ' ريال سعودي' : ' ريالاً سعودياً'))) : '';
    if (ha) { var h = ha === 1 ? 'هللة واحدة' : ha === 2 ? 'هللتان' : intWords(ha) + (ha <= 10 ? ' هللات' : ' هللة'); s = s ? s + ' و' + h : h; }
    return 'فقط ' + (s || 'صفر ريال') + ' لا غير';
  }

  /* ================= ZATCA TLV/QR ================= */
  function tlv(tag, value) { var v = new TextEncoder().encode(String(value)); if (v.length > 255) v = v.slice(0, 255); var o = new Uint8Array(v.length + 2); o[0] = tag; o[1] = v.length; o.set(v, 2); return o; }
  function zatcaB64(seller, vat, ts, total, vatAmt) {
    var ps = [tlv(1, seller), tlv(2, vat), tlv(3, ts), tlv(4, total), tlv(5, vatAmt)], len = ps.reduce(function (a, p) { return a + p.length; }, 0), buf = new Uint8Array(len), o = 0;
    ps.forEach(function (p) { buf.set(p, o); o += p.length; }); var s = ''; for (var i = 0; i < buf.length; i++) s += String.fromCharCode(buf[i]); return btoa(s);
  }
  function qrSvg(text) { if (typeof qrcode !== 'function') return ''; var q = qrcode(0, 'M'); q.addData(text, 'Byte'); q.make(); return q.createSvgTag({ cellSize: 3, margin: 3, scalable: true }); }
  function tsOf(date, created) {
    var t = '00:00:00';
    if (created) { var s = String(created); if (!/[zZ]|[+-]\d\d:?\d\d$/.test(s)) s += 'Z'; var x = new Date(s); if (!isNaN(x)) { var p = function (n) { return String(n).padStart(2, '0'); }; t = p(x.getUTCHours()) + ':' + p(x.getUTCMinutes()) + ':' + p(x.getUTCSeconds()); } }
    return String(date || today()).slice(0, 10) + 'T' + t + 'Z';
  }

  /* ================= أدوات النموذج ================= */
  var itemById = function (id) { return (G('items') || []).find(function (i) { return i.id === id; }) || null; };
  var custByCode = function (c) { return (G('customers') || []).find(function (x) { return x.code === c; }) || null; };
  var supByCode = function (c) { return (G('suppliers') || []).find(function (x) { return x.code === c; }) || null; };
  var accName = function (code) { var a = (G('accounts') || []).find(function (x) { return x.code === code; }); return a ? (a.name_ar || a.name || '') : ''; };
  function custParty(code, label) {
    var c = custByCode(code); if (!c) return { label: label || 'العميل', name: code || '' };
    var addr = [c.building_no, c.street, c.district, c.city, c.postal_code].filter(Boolean).join('، ');
    return { label: label || 'العميل', name: c.name, nameEn: c.name_en, vat: c.vat_number, cr: c.cr_number, address: addr, phone: c.mobile || c.phone, code: c.code };
  }
  function supParty(code, label) {
    var s = supByCode(code); if (!s) return { label: label || 'المورد', name: code || '' };
    return { label: label || 'المورد', name: s.name, vat: s.vat_no || s.vat_number, phone: s.phone || s.mobile, address: [s.city, s.address].filter(Boolean).join('، '), code: s.code };
  }
  var itCode = function (l) { if (l.description && l.revenue_account_code !== undefined) return ''; var it = itemById(l.item_id); return it ? it.code : (l.item_code || ''); };
  var itName = function (l) { if (l.description && l.revenue_account_code !== undefined) return l.description; var it = itemById(l.item_id); return it ? it.name : (l.name || l.description || l.item_code || ''); };
  var itUnit = function (l) { var it = itemById(l.item_id); return (l.entry_unit || l.unit_name || (it && it.unit) || l.unit || ''); };

  /* ================= أنواع المستندات ================= */
  var COLS = {
    no: ['#', 'c', 5], code: ['الكود', 'r', 12], name: ['الصنف / الوصف', 'r', 0], unit: ['الوحدة', 'c', 8], qty: ['الكمية', 'n', 9], price: ['سعر الوحدة', 'n', 12],
    disc: ['الخصم', 'n', 9], taxable: ['الخاضع للضريبة', 'n', 13], vat: ['الضريبة', 'n', 10], total: ['الإجمالي', 'n', 13],
    account: ['الحساب', 'r', 14], acname: ['اسم الحساب', 'r', 0], desc: ['البيان', 'r', 22], debit: ['مدين', 'n', 14], credit: ['دائن', 'n', 14],
    doc: ['المستند', 'r', 0], amount: ['المبلغ', 'n', 16], date: ['التاريخ', 'c', 14],
    sys: ['رصيد النظام', 'n', 12], counted: ['الكمية المعدودة', 'n', 14], diff: ['الفرق', 'n', 10], notes: ['ملاحظات', 'r', 16], cost: ['التكلفة', 'n', 11]
  };
  function colDefs(list, hidden) { return list.map(function (k) { var d = COLS[k]; return { key: k, label: d[0], align: d[1], w: d[2], show: !(hidden || []).includes(k) }; }); }
  var META = function (arr) { return arr.map(function (a) { return { key: a[0], label: a[1], show: a[2] !== false }; }); };
  var TOT = function (arr) { return arr.map(function (a) { return { key: a[0], label: a[1], show: a[2] !== false }; }); };

  var TYPES = {};
  function reg(key, o) { o.key = key; TYPES[key] = o; }

  /* ---- المبيعات ---- */
  function lineRows(lines, f) { return (lines || []).map(function (l, i) { var r = f(l, i); r.no = i + 1; return r; }); }
  reg('sales_invoice', {
    label: 'فاتورة مبيعات', en: 'Sales Invoice', icon: '🧾', group: 'المبيعات', endpoint: '/api/sales-invoices', idKey: 'inv_number', global: 'salesInvoices',
    partyLabel: 'العميل', qr: true, words: true, thermal: true, titleTax: true,
    cols: colDefs(['no', 'code', 'name', 'unit', 'qty', 'price', 'taxable', 'vat', 'total'], ['disc']),
    meta: META([['number', 'رقم الفاتورة'], ['date', 'التاريخ'], ['time', 'الوقت', false], ['due', 'الاستحقاق'], ['terms', 'مدة السداد', false], ['ref', 'مرجع العميل', false], ['so', 'أمر البيع', false]]),
    totals: TOT([['disc', 'إجمالي الخصم (مُطبَّق على الأسعار)'], ['subtotal', 'الإجمالي بدون ضريبة'], ['vat', 'ضريبة القيمة المضافة'], ['total', 'الإجمالي شامل الضريبة'], ['outside', 'رسوم أخرى على العميل (خارج الفاتورة)'], ['due', 'المستحق على العميل']]),
    sigs: ['المستلم', 'البائع'],
    sample: function () { return { title: 'فاتورة ضريبية مبسطة', titleEn: 'Simplified Tax Invoice', number: 'INV-000123', meta: { number: 'INV-000123', date: today(), time: '14:35', due: today(), terms: '30 يوم', ref: 'PO-778', so: 'SO-000045' },
      party: { label: 'العميل', name: 'شركة الأفق التجارية', vat: '310122393500003', address: '1234 الملك فهد، العليا، الرياض 12345', phone: '0501234567' },
      rows: [{ no: 1, code: 'SKU-1001', name: 'أرز بسمتي 5 كجم', unit: 'كيس', qty: 10, price: 45, taxable: 450, vat: 67.5, total: 517.5 }, { no: 2, code: 'SKU-1002', name: 'زيت عباد الشمس 1.5 لتر', unit: 'حبة', qty: 24, price: 12.5, taxable: 300, vat: 45, total: 345 }, { no: 3, code: 'SKU-1003', name: 'سكر ناعم 2 كجم', unit: 'كيس', qty: 12, price: 8, taxable: 96, vat: 14.4, total: 110.4 }],
      totals: [{ key: 'subtotal', value: 846 }, { key: 'vat', value: 126.9 }, { key: 'total', value: 972.9, strong: true }], amount: 972.9, vatAmount: 126.9, date: today(), qrOn: true, notes: 'ملاحظة تجريبية على الفاتورة' }; },
    build: function (inv) {
      var SE = window.SalesExt, cl = SE && SE.computeLines ? SE.computeLines(inv) : null, tax = Number(inv.tax_amount) || 0, cust = custParty(inv.customer_code);
      var rows = (window.SalesExt && SalesExt.allLines ? SalesExt.allLines(inv) : (inv.lines || [])).map(function (l, i) { var x = cl ? cl.rows[i] : null, q = Number(l.qty) || 0, p = Number(l.unit_price) || 0;
        var f = Number(l.unit_factor) || 1, mu = l.unit_name && f > 1; return { no: i + 1, code: itCode(l), name: itName(l), unit: mu ? l.unit_name : itUnit(l), qty: mu ? q / f : q, price: (x ? x.unitEx : p) * (mu ? f : 1), taxable: x ? x.taxable : q * p, vat: x ? x.vat : 0, total: x ? x.total : q * p }; });
      var commercial = (custByCode(inv.customer_code) || {}).customer_type === 'commercial';
      return { title: tax > 0 ? (commercial ? 'فاتورة ضريبية' : 'فاتورة ضريبية مبسطة') : 'فاتورة مبيعات', titleEn: tax > 0 ? (commercial ? 'Tax Invoice' : 'Simplified Tax Invoice') : 'Sales Invoice', number: inv.inv_number,
        meta: { number: inv.inv_number, date: inv.inv_date, time: inv.created_at ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(inv.created_at) ? inv.created_at : inv.created_at + 'Z').toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' }) : '', due: inv.due_date, terms: inv.payment_terms_days ? inv.payment_terms_days + ' يوم' : '', ref: inv.customer_ref_number, so: inv.so_number },
        party: cust, rows: rows, hasTax: tax > 0,
        totals: [{ key: 'disc', value: inv.discount_total, hideIfZero: true }, { key: 'subtotal', value: inv.subtotal, hideIfNoTax: true }, { key: 'vat', value: tax, hideIfNoTax: true }, { key: 'total', value: inv.total, strong: true }, { key: 'outside', value: inv.outside_charges_total, hideIfZero: true }, { key: 'due', value: (Number(inv.total) || 0) + (Number(inv.outside_charges_total) || 0), strong: true, hideIfZero: !(Number(inv.outside_charges_total) > 0) }],
        amount: Number(inv.total) || 0, vatAmount: tax, date: inv.inv_date, created: inv.created_at, qrOn: inv.status !== 'cancelled', status: inv.status, notes: inv.notes }; }
  });
  reg('sales_return', {
    label: 'مرتجع مبيعات (إشعار دائن)', en: 'Sales Return / Credit Note', icon: '↩️', group: 'المبيعات', endpoint: '/api/sales-returns', idKey: 'rt_number', global: 'salesReturns',
    partyLabel: 'العميل', qr: true, words: true, thermal: true,
    cols: colDefs(['no', 'code', 'name', 'unit', 'qty', 'price', 'total'], ['disc', 'vat', 'taxable']),
    meta: META([['number', 'رقم المرتجع'], ['date', 'التاريخ'], ['inv', 'الفاتورة الأصلية']]),
    totals: TOT([['subtotal', 'الإجمالي بدون ضريبة'], ['vat', 'ضريبة القيمة المضافة'], ['total', 'إجمالي المرتجع']]), sigs: ['المستلم', 'المحاسب'],
    sample: function () { return { title: 'إشعار دائن / مرتجع مبيعات', titleEn: 'Credit Note', number: 'SRT-000007', meta: { number: 'SRT-000007', date: today(), inv: 'INV-000123' }, party: TYPES.sales_invoice.sample().party,
      rows: [{ no: 1, code: 'SKU-1001', name: 'أرز بسمتي 5 كجم', unit: 'كيس', qty: 2, price: 45, total: 103.5 }], totals: [{ key: 'subtotal', value: 90 }, { key: 'vat', value: 13.5 }, { key: 'total', value: 103.5, strong: true }], amount: 103.5, vatAmount: 13.5, date: today(), qrOn: true }; },
    build: function (r) { var tax = Number(r.tax_amount) || 0;
      return { title: 'إشعار دائن / مرتجع مبيعات', titleEn: 'Credit Note', number: r.rt_number, meta: { number: r.rt_number, date: r.rt_date, inv: r.inv_number }, party: custParty(r.customer_code),
        rows: lineRows(r.lines, function (l) { var q = Number(l.qty) || 0, p = Number(l.unit_price) || 0; return { code: itCode(l), name: itName(l), unit: itUnit(l), qty: q, price: p, total: q * p }; }),
        totals: [{ key: 'subtotal', value: r.subtotal, hideIfNoTax: true }, { key: 'vat', value: tax, hideIfNoTax: true }, { key: 'total', value: r.total, strong: true }], hasTax: tax > 0, amount: Number(r.total) || 0, vatAmount: tax, date: r.rt_date, created: r.created_at, qrOn: r.status !== 'cancelled', status: r.status }; }
  });
  reg('sales_quote', {
    label: 'عرض سعر', en: 'Quotation', icon: '📝', group: 'المبيعات', endpoint: '/api/sales-quotes', idKey: 'quote_number', global: 'salesQuotes', partyLabel: 'العميل', words: false, thermal: false,
    cols: colDefs(['no', 'code', 'name', 'unit', 'qty', 'price', 'total'], ['disc', 'vat', 'taxable']),
    meta: META([['number', 'رقم العرض'], ['date', 'التاريخ'], ['valid', 'صالح حتى']]), totals: TOT([['total', 'إجمالي العرض']]), sigs: ['المعتمد'],
    sample: function () { return { title: 'عرض سعر', titleEn: 'Quotation', number: 'SQ-000012', meta: { number: 'SQ-000012', date: today(), valid: today() }, party: TYPES.sales_invoice.sample().party, rows: TYPES.sales_invoice.sample().rows.map(function (r) { return { no: r.no, code: r.code, name: r.name, unit: r.unit, qty: r.qty, price: r.price, total: r.qty * r.price }; }), totals: [{ key: 'total', value: 846, strong: true }], amount: 846, notes: 'الأسعار لا تشمل ضريبة القيمة المضافة' }; },
    build: function (q) { return { title: 'عرض سعر', titleEn: 'Quotation', number: q.quote_number, meta: { number: q.quote_number, date: q.quote_date, valid: q.valid_until }, party: custParty(q.customer_code),
      rows: lineRows(q.lines, function (l) { var a = Number(l.qty) || 0, p = Number(l.unit_price) || 0; return { code: itCode(l), name: itName(l), unit: itUnit(l), qty: a, price: p, total: a * p }; }), totals: [{ key: 'total', value: q.total, strong: true }], amount: Number(q.total) || 0, status: q.status, notes: q.notes }; }
  });
  reg('sales_order', {
    label: 'أمر بيع', en: 'Sales Order', icon: '📦', group: 'المبيعات', endpoint: '/api/sales-orders', idKey: 'so_number', global: 'salesOrders', partyLabel: 'العميل',
    cols: colDefs(['no', 'code', 'name', 'unit', 'qty', 'price', 'total'], ['disc', 'vat', 'taxable']), meta: META([['number', 'رقم الأمر'], ['date', 'التاريخ']]), totals: TOT([['total', 'إجمالي الأمر']]), sigs: ['العميل', 'المبيعات'],
    sample: function () { var q = TYPES.sales_quote.sample(); return Object.assign({}, q, { title: 'أمر بيع', titleEn: 'Sales Order', number: 'SO-000045', meta: { number: 'SO-000045', date: today() } }); },
    build: function (o) { return { title: 'أمر بيع', titleEn: 'Sales Order', number: o.so_number, meta: { number: o.so_number, date: o.so_date }, party: custParty(o.customer_code),
      rows: lineRows(o.lines, function (l) { var a = Number(l.qty) || 0, p = Number(l.unit_price) || 0; return { code: itCode(l), name: itName(l), unit: itUnit(l), qty: a, price: p, total: a * p }; }), totals: [{ key: 'total', value: o.total, strong: true }], amount: Number(o.total) || 0, status: o.status }; }
  });
  reg('delivery_note', {
    label: 'إذن صرف / تسليم بضاعة', en: 'Delivery Note', icon: '🚚', group: 'المخزون', endpoint: '/api/delivery-notes', idKey: 'dn_number', global: 'deliveryNotes', partyLabel: 'العميل',
    cols: colDefs(['no', 'code', 'name', 'unit', 'qty', 'price', 'total'], ['price', 'total']), meta: META([['number', 'رقم الإذن'], ['date', 'التاريخ'], ['so', 'أمر البيع'], ['wh', 'المستودع', false]]), totals: [], sigs: ['المستلم', 'أمين المستودع', 'السائق'],
    sample: function () { var q = TYPES.sales_invoice.sample(); return { title: 'إذن صرف بضاعة', titleEn: 'Delivery Note', number: 'DN-000031', meta: { number: 'DN-000031', date: today(), so: 'SO-000045', wh: 'المستودع الرئيسي' }, party: q.party, rows: q.rows.map(function (r) { return { no: r.no, code: r.code, name: r.name, unit: r.unit, qty: r.qty }; }), totals: [] }; },
    build: function (d) { var wh = (G('warehouses') || []).find(function (w) { return w.id === d.warehouse_id; });
      return { title: 'إذن صرف بضاعة', titleEn: 'Delivery Note', number: d.dn_number, meta: { number: d.dn_number, date: d.dn_date, so: d.so_number, wh: wh ? wh.name : '' }, party: custParty(d.customer_code),
        rows: lineRows(d.lines, function (l) { return { code: itCode(l), name: itName(l), unit: itUnit(l), qty: Number(l.qty) || 0, price: Number(l.unit_price) || 0, total: (Number(l.qty) || 0) * (Number(l.unit_price) || 0) }; }), totals: [] }; }
  });
  reg('pos_receipt', {
    label: 'إيصال نقاط البيع', en: 'POS Receipt', icon: '🧾', group: 'المبيعات', endpoint: '/api/pos/sales', idKey: 'sale_no', partyLabel: 'العميل', qr: true, thermal: true, defaultPaper: 't80',
    cols: colDefs(['no', 'name', 'qty', 'price', 'total'], []), meta: META([['number', 'رقم الإيصال'], ['date', 'التاريخ'], ['cashier', 'الكاشير'], ['inv', 'الفاتورة', false]]),
    totals: TOT([['subtotal', 'الإجمالي'], ['disc', 'الخصم', false], ['vat', 'الضريبة'], ['total', 'المطلوب'], ['received', 'المدفوع'], ['change', 'الباقي']]), sigs: [],
    sample: function () { return { title: 'فاتورة ضريبية مبسطة', titleEn: 'Simplified Tax Invoice', number: 'POS-000518', meta: { number: 'POS-000518', date: today(), cashier: 'أحمد', inv: 'INV-000124' }, party: null,
      rows: [{ no: 1, name: 'عصير برتقال 1 لتر', qty: 2, price: 7.5, total: 15 }, { no: 2, name: 'خبز توست', qty: 1, price: 6, total: 6 }, { no: 3, name: 'حليب طويل الأجل', qty: 3, price: 5.25, total: 15.75 }],
      totals: [{ key: 'subtotal', value: 31.96 }, { key: 'vat', value: 4.79 }, { key: 'total', value: 36.75, strong: true }, { key: 'received', value: 50 }, { key: 'change', value: 13.25 }], amount: 36.75, vatAmount: 4.79, date: today(), qrOn: true }; },
    build: function (s) { return { title: 'فاتورة ضريبية مبسطة', titleEn: 'Simplified Tax Invoice', number: s.sale_no, meta: { number: s.sale_no, date: s.sale_date, cashier: s.created_by, inv: s.inv_number }, party: s.customer_name ? { label: 'العميل', name: s.customer_name } : null,
      rows: lineRows(s.lines, function (l) { return { name: l.name, qty: l.qty, price: l.unit_price, total: l.line_total }; }),
      totals: [{ key: 'subtotal', value: s.subtotal }, { key: 'disc', value: s.discount_amount, hideIfZero: true }, { key: 'vat', value: s.tax_amount, hideIfZero: true }, { key: 'total', value: s.total, strong: true }, { key: 'received', value: s.received }, { key: 'change', value: s.change, hideIfZero: true }],
      amount: Number(s.total) || 0, vatAmount: Number(s.tax_amount) || 0, date: s.sale_date, created: s.created_at, qrOn: s.status !== 'voided', status: s.status }; }
  });
  /* ---- النقدية ---- */
  function voucher(kind) {
    var isR = kind === 'receipt';
    return {
      label: isR ? 'سند قبض' : 'سند صرف', en: isR ? 'Receipt Voucher' : 'Payment Voucher', icon: isR ? '💵' : '💸', group: 'النقدية', endpoint: isR ? '/api/customer-receipts' : '/api/supplier-payments', idKey: isR ? 'receipt_number' : 'payment_number', global: isR ? '' : 'supplierPayments',
      partyLabel: isR ? 'استلمنا من' : 'صرفنا إلى', words: true, voucher: true, thermal: true,
      cols: colDefs(['no', 'doc', 'amount'], []), meta: META([['number', isR ? 'رقم السند' : 'رقم السند'], ['date', 'التاريخ'], ['method', 'طريقة الدفع'], ['ref', 'المرجع', false], ['by', 'أنشأه', false]]),
      totals: TOT([['total', 'المبلغ']]), sigs: isR ? ['المستلم (أمين الصندوق)', 'المحاسب', 'المدفوع منه'] : ['المستلم', 'المحاسب', 'المدير المالي'],
      sample: function () { return { title: isR ? 'سند قبض' : 'سند صرف', titleEn: isR ? 'Receipt Voucher' : 'Payment Voucher', number: isR ? 'RC-000088' : 'SP-000052', meta: { number: isR ? 'RC-000088' : 'SP-000052', date: today(), method: 'تحويل بنكي', ref: 'TRX-99812', by: 'المحاسب' },
        party: { label: isR ? 'استلمنا من' : 'صرفنا إلى', name: isR ? 'شركة الأفق التجارية' : 'مؤسسة النور للتجارة' }, rows: [{ no: 1, doc: 'INV-000101', amount: 500 }, { no: 2, doc: 'INV-000108', amount: 750 }], totals: [{ key: 'total', value: 1250, strong: true }], amount: 1250, notes: 'سداد دفعة من الحساب' }; },
      build: function (r) { var amt = Number(r.amount) || 0, al = r.allocations || [];
        return { title: isR ? 'سند قبض' : 'سند صرف', titleEn: isR ? 'Receipt Voucher' : 'Payment Voucher', number: isR ? r.receipt_number : r.payment_number,
          meta: { number: isR ? r.receipt_number : r.payment_number, date: isR ? r.receipt_date : r.payment_date, method: isR ? r.method_name : r.payment_method, ref: r.reference, by: r.created_by },
          party: isR ? { label: 'استلمنا من', name: r.customer_name || r.customer_code } : supParty(r.supplier_code, 'صرفنا إلى'),
          rows: al.map(function (a, i) { return { no: i + 1, doc: a.inv_number, amount: a.amount }; }), totals: [{ key: 'total', value: amt, strong: true }], amount: amt, status: r.status, notes: r.notes }; }
    };
  }
  reg('customer_receipt', voucher('receipt')); reg('supplier_payment', voucher('payment'));
  /* ---- المشتريات ---- */
  function purchaseDoc(o) { return o; }
  reg('purchase_order', {
    label: 'أمر شراء', en: 'Purchase Order', icon: '🛒', group: 'المشتريات', endpoint: '/api/purchase-orders', idKey: 'po_number', global: 'purchaseOrders', partyLabel: 'المورد', words: false,
    cols: colDefs(['no', 'code', 'name', 'unit', 'qty', 'price', 'disc', 'vat', 'total'], ['disc', 'vat']), meta: META([['number', 'رقم الأمر'], ['date', 'التاريخ'], ['status', 'الحالة', false], ['details', 'ملاحظات', false]]),
    totals: TOT([['disc', 'الخصم', false], ['vat', 'الضريبة', false], ['total', 'إجمالي الأمر']]), sigs: ['المشتريات', 'المدير'],
    sample: function () { return { title: 'أمر شراء', titleEn: 'Purchase Order', number: 'PO-000210', meta: { number: 'PO-000210', date: today(), status: 'معتمد', details: '' }, party: { label: 'المورد', name: 'مؤسسة النور للتجارة', vat: '300000000000003', phone: '0112345678' },
      rows: [{ no: 1, code: 'SKU-1001', name: 'أرز بسمتي 5 كجم', unit: 'كيس', qty: 100, price: 38, total: 3800 }, { no: 2, code: 'SKU-1002', name: 'زيت عباد الشمس 1.5 لتر', unit: 'حبة', qty: 200, price: 10, total: 2000 }], totals: [{ key: 'total', value: 5800, strong: true }], amount: 5800 }; },
    build: function (o) { return { title: 'أمر شراء', titleEn: 'Purchase Order', number: o.po_number, meta: { number: o.po_number, date: o.po_date, status: o.status, details: o.details }, party: supParty(o.supplier_code),
      rows: lineRows(o.lines, function (l) { var q = Number(l.qty) || 0, p = Number(l.unit_price) || 0; return { code: itCode(l), name: itName(l), unit: itUnit(l), qty: q, price: p, disc: l.discount_amount, vat: l.tax_amount, total: l.net_amount != null ? Number(l.net_amount) + Number(l.tax_amount || 0) : q * p }; }),
      totals: [{ key: 'disc', value: o.discount_total, hideIfZero: true }, { key: 'vat', value: o.tax_total, hideIfZero: true }, { key: 'total', value: o.total, strong: true }], amount: Number(o.total) || 0, status: o.status }; }
  });
  reg('grn', {
    label: 'إذن إضافة (استلام بضاعة)', en: 'Goods Receipt Note', icon: '📥', group: 'المخزون', endpoint: '/api/grn', idKey: 'grn_number', global: 'grns', partyLabel: 'المورد',
    cols: colDefs(['no', 'code', 'name', 'unit', 'qty', 'price', 'total'], ['price', 'total']), meta: META([['number', 'رقم الإذن'], ['date', 'التاريخ'], ['po', 'أمر الشراء'], ['ref', 'مرجع المورد', false]]),
    totals: [], sigs: ['أمين المستودع', 'المورد / المندوب', 'المحاسب'],
    sample: function () { return { title: 'إذن إضافة مخزون', titleEn: 'Goods Receipt Note', number: 'GRN-000067', meta: { number: 'GRN-000067', date: today(), po: 'PO-000210', ref: 'INV-9921' }, party: TYPES.purchase_order.sample().party, rows: TYPES.purchase_order.sample().rows, totals: [] }; },
    build: function (g) { return { title: 'إذن إضافة مخزون', titleEn: 'Goods Receipt Note', number: g.grn_number, meta: { number: g.grn_number, date: g.grn_date, po: g.po_number, ref: g.reference }, party: supParty(g.supplier_code),
      rows: lineRows(g.lines, function (l) { var q = Number(l.qty) || 0, p = Number(l.unit_cost) || 0; return { code: itCode(l), name: itName(l), unit: itUnit(l), qty: q, price: p, total: q * p }; }), totals: [] }; }
  });
  reg('purchase_invoice', {
    label: 'فاتورة مشتريات', en: 'Purchase Invoice', icon: '🧾', group: 'المشتريات', endpoint: '/api/purchase-invoices', idKey: 'inv_number', global: 'invoices', partyLabel: 'المورد', words: true,
    cols: colDefs(['no', 'code', 'name', 'unit', 'qty', 'price', 'disc', 'total'], ['disc']), meta: META([['number', 'رقم الفاتورة'], ['date', 'التاريخ'], ['sup', 'فاتورة المورد'], ['due', 'الاستحقاق'], ['grn', 'إذن الاستلام', false]]),
    totals: TOT([['gross', 'الإجمالي قبل الخصم', false], ['disc', 'الخصم', false], ['subtotal', 'الصافي قبل الضريبة'], ['vat', 'الضريبة'], ['total', 'الإجمالي']]), sigs: ['المحاسب', 'المدير المالي'],
    sample: function () { var p = TYPES.purchase_order.sample(); return { title: 'فاتورة مشتريات', titleEn: 'Purchase Invoice', number: 'INV-000020', meta: { number: 'INV-000020', date: today(), sup: '007510626', due: today(), grn: 'GRN-000067' }, party: p.party, rows: p.rows, totals: [{ key: 'subtotal', value: 5800 }, { key: 'vat', value: 870 }, { key: 'total', value: 6670, strong: true }], amount: 6670 }; },
    build: function (v) { return { title: 'فاتورة مشتريات', titleEn: 'Purchase Invoice', number: v.inv_number, meta: { number: v.inv_number, date: v.inv_date, sup: v.supplier_inv_number, due: v.due_date, grn: v.grn_number }, party: supParty(v.supplier_code),
      rows: lineRows(v.lines, function (l) { var q = Number(l.qty) || 0, p = Number(l.unit_cost) || 0; return { code: itCode(l), name: itName(l), unit: itUnit(l), qty: q, price: p, disc: l.discount_amount, total: q * p }; }),
      totals: [{ key: 'gross', value: v.gross_total, hideIfZero: true }, { key: 'disc', value: v.discount_total, hideIfZero: true }, { key: 'subtotal', value: v.subtotal }, { key: 'vat', value: v.tax_amount, hideIfZero: true }, { key: 'total', value: v.total, strong: true }], amount: Number(v.total) || 0, status: v.status, notes: v.notes }; }
  });
  reg('purchase_return', {
    label: 'مرتجع مشتريات (إشعار مدين)', en: 'Purchase Return / Debit Note', icon: '↪️', group: 'المشتريات', endpoint: '/api/purchase-returns', idKey: 'rt_number', global: 'returns_', partyLabel: 'المورد', words: true,
    cols: colDefs(['no', 'code', 'name', 'unit', 'qty', 'price', 'total'], []), meta: META([['number', 'رقم المرتجع'], ['date', 'التاريخ'], ['inv', 'الفاتورة الأصلية']]),
    totals: TOT([['subtotal', 'الإجمالي بدون ضريبة'], ['vat', 'الضريبة'], ['total', 'إجمالي المرتجع']]), sigs: ['المحاسب', 'المدير'],
    sample: function () { var p = TYPES.purchase_order.sample(); return { title: 'إشعار مدين / مرتجع مشتريات', titleEn: 'Debit Note', number: 'PRT-000011', meta: { number: 'PRT-000011', date: today(), inv: 'INV-000020' }, party: p.party, rows: [p.rows[0]], totals: [{ key: 'subtotal', value: 380 }, { key: 'vat', value: 57 }, { key: 'total', value: 437, strong: true }], amount: 437 }; },
    build: function (r) { return { title: 'إشعار مدين / مرتجع مشتريات', titleEn: 'Debit Note', number: r.rt_number, meta: { number: r.rt_number, date: r.rt_date, inv: r.inv_number }, party: supParty(r.supplier_code),
      rows: lineRows(r.lines, function (l) { var q = Number(l.qty) || 0, p = Number(l.unit_cost) || 0; return { code: itCode(l), name: itName(l), unit: itUnit(l), qty: q, price: p, total: q * p }; }),
      totals: [{ key: 'subtotal', value: r.subtotal, hideIfZero: true }, { key: 'vat', value: r.tax_amount, hideIfZero: true }, { key: 'total', value: r.total, strong: true }], amount: Number(r.total) || 0, status: r.status }; }
  });
  /* ---- المحاسبة ---- */
  reg('journal_entry', {
    label: 'قيد يومية', en: 'Journal Voucher', icon: '📒', group: 'المحاسبة', endpoint: '/api/journal', idKey: 'id', global: 'entries', partyLabel: '', words: false,
    cols: colDefs(['no', 'account', 'acname', 'desc', 'debit', 'credit'], []), meta: META([['number', 'رقم القيد'], ['date', 'التاريخ'], ['src', 'المصدر', false], ['ref', 'المرجع', false], ['by', 'أنشأه', false], ['desc', 'البيان']]),
    totals: TOT([['debit', 'إجمالي المدين'], ['credit', 'إجمالي الدائن']]), sigs: ['أعدّه', 'راجعه', 'اعتمده'],
    sample: function () { return { title: 'قيد يومية', titleEn: 'Journal Voucher', number: 'JE-000342', meta: { number: 'JE-000342', date: today(), src: 'يدوي', ref: '', by: 'المحاسب', desc: 'إثبات مصروف إيجار الشهر' }, party: null,
      rows: [{ no: 1, account: '5201', acname: 'مصروف الإيجار', desc: 'إيجار ديسمبر', debit: 8000, credit: 0 }, { no: 2, account: '1101', acname: 'الصندوق', desc: 'إيجار ديسمبر', debit: 0, credit: 8000 }], totals: [{ key: 'debit', value: 8000 }, { key: 'credit', value: 8000, strong: true }], amount: 8000 }; },
    build: function (e) { var L = e.lines || [], d = 0, c = 0; L.forEach(function (l) { d += Number(l.debit) || 0; c += Number(l.credit) || 0; });
      return { title: 'قيد يومية', titleEn: 'Journal Voucher', number: 'JE-' + String(e.id).padStart(6, '0'), meta: { number: 'JE-' + String(e.id).padStart(6, '0'), date: e.entry_date, src: e.source_type, ref: e.source_ref, by: e.created_by_name, desc: e.description }, party: null,
        rows: lineRows(L, function (l) { return { account: l.account_code, acname: accName(l.account_code), desc: l.line_description, debit: l.debit, credit: l.credit }; }), totals: [{ key: 'debit', value: d }, { key: 'credit', value: c, strong: true }], amount: d, status: e.status }; }
  });
  reg('stocktake', {
    label: 'ورقة جرد', en: 'Stocktake Sheet', icon: '📋', group: 'المخزون', endpoint: '/api/stocktakes', idKey: 'id', detail: true, partyLabel: '', words: false,
    cols: colDefs(['no', 'code', 'name', 'unit', 'sys', 'counted', 'diff', 'notes'], ['sys', 'diff']), meta: META([['number', 'رقم الجرد'], ['date', 'تاريخ الجرد'], ['wh', 'المستودع'], ['scope', 'النطاق', false], ['by', 'أنشأه', false]]),
    totals: [], sigs: ['المعدّ', 'المراجع', 'أمين المستودع'],
    sample: function () { return { title: 'ورقة جرد', titleEn: 'Stocktake Sheet', number: 'ST-000009', meta: { number: 'ST-000009', date: today(), wh: 'المستودع الرئيسي', scope: 'كل الأصناف', by: 'أمين المستودع' }, party: null,
      rows: [{ no: 1, code: 'SKU-1001', name: 'أرز بسمتي 5 كجم', unit: 'كيس', sys: 120, counted: '', diff: '' }, { no: 2, code: 'SKU-1002', name: 'زيت عباد الشمس 1.5 لتر', unit: 'حبة', sys: 340, counted: '', diff: '' }, { no: 3, code: 'SKU-1003', name: 'سكر ناعم 2 كجم', unit: 'كيس', sys: 85, counted: '', diff: '' }], totals: [] }; },
    build: function (s) { return { title: 'ورقة جرد', titleEn: 'Stocktake Sheet', number: s.number, meta: { number: s.number, date: s.count_date, wh: s.warehouse, scope: s.scope, by: s.created_by }, party: null,
      rows: lineRows(s.lines, function (l) { return { code: l.code, name: l.name, unit: l.unit, sys: l.system_qty == null ? '' : l.system_qty, counted: l.counted_qty == null ? '' : l.counted_qty, diff: l.diff == null ? '' : l.diff, notes: l.notes || l.reason || '' }; }), totals: [], status: s.status, notes: s.notes }; }
  });
  /* ---- مستندات بلا وحدة بيانات بعد: القالب جاهز ويُربط عند توفر الوحدة ---- */
  function stub(key, label, en, icon, group, tp) {
    reg(key, { label: label, en: en, icon: icon, group: group, noData: true, partyLabel: tp.party || '', words: !!tp.words, thermal: true,
      cols: colDefs(tp.cols, tp.hide || []), meta: META(tp.meta), totals: TOT(tp.totals), sigs: tp.sigs || [], sample: tp.sample, build: null });
  }
  stub('expense_voucher', 'سند مصروف', 'Expense Voucher', '🧾', 'النقدية', { party: 'صُرف إلى', words: true, cols: ['no', 'desc', 'amount'], meta: [['number', 'رقم السند'], ['date', 'التاريخ'], ['acc', 'حساب المصروف'], ['method', 'طريقة الدفع'], ['cc', 'مركز التكلفة', false]], totals: [['total', 'إجمالي المصروف']], sigs: ['المستلم', 'المحاسب', 'المدير'],
    sample: function () { return { title: 'سند مصروف', titleEn: 'Expense Voucher', number: 'EX-000031', meta: { number: 'EX-000031', date: today(), acc: 'مصروف الكهرباء', method: 'نقداً', cc: 'الإدارة' }, party: { label: 'صُرف إلى', name: 'شركة الكهرباء' }, rows: [{ no: 1, desc: 'فاتورة كهرباء شهر ديسمبر', amount: 1850 }], totals: [{ key: 'total', value: 1850, strong: true }], amount: 1850 }; } });
  stub('debit_note', 'إشعار مدين', 'Debit Note', '📄', 'المحاسبة', { party: 'الطرف', words: true, cols: ['no', 'desc', 'amount'], meta: [['number', 'رقم الإشعار'], ['date', 'التاريخ'], ['ref', 'المرجع']], totals: [['total', 'قيمة الإشعار']], sigs: ['المحاسب', 'المدير المالي'],
    sample: function () { return { title: 'إشعار مدين', titleEn: 'Debit Note', number: 'DN-000004', meta: { number: 'DN-000004', date: today(), ref: 'INV-000101' }, party: { label: 'الطرف', name: 'شركة الأفق التجارية', vat: '310122393500003' }, rows: [{ no: 1, desc: 'غرامة تأخير سداد', amount: 300 }], totals: [{ key: 'total', value: 300, strong: true }], amount: 300 }; } });
  stub('credit_note', 'إشعار دائن', 'Credit Note', '📄', 'المحاسبة', { party: 'الطرف', words: true, cols: ['no', 'desc', 'amount'], meta: [['number', 'رقم الإشعار'], ['date', 'التاريخ'], ['ref', 'المرجع']], totals: [['total', 'قيمة الإشعار']], sigs: ['المحاسب', 'المدير المالي'],
    sample: function () { return { title: 'إشعار دائن', titleEn: 'Credit Note', number: 'CN-000002', meta: { number: 'CN-000002', date: today(), ref: 'INV-000101' }, party: { label: 'الطرف', name: 'شركة الأفق التجارية', vat: '310122393500003' }, rows: [{ no: 1, desc: 'خصم تجاري ممنوح', amount: 150 }], totals: [{ key: 'total', value: 150, strong: true }], amount: 150 }; } });
  stub('stock_transfer', 'إذن تحويل مخزني', 'Stock Transfer', '🔁', 'المخزون', { cols: ['no', 'code', 'name', 'unit', 'qty'], meta: [['number', 'رقم الإذن'], ['date', 'التاريخ'], ['from', 'من مستودع'], ['to', 'إلى مستودع']], totals: [], sigs: ['المرسل', 'المستلم', 'أمين المستودع'],
    sample: function () { var q = TYPES.delivery_note.sample(); return { title: 'إذن تحويل مخزني', titleEn: 'Stock Transfer', number: 'TR-000015', meta: { number: 'TR-000015', date: today(), from: 'المستودع الرئيسي', to: 'مستودع الفرع' }, party: null, rows: q.rows, totals: [] }; } });
  var GROUP_ORDER = ['المبيعات', 'المشتريات', 'المخزون', 'النقدية', 'المحاسبة'];

  /* ================= الإعدادات الافتراضية للقالب ================= */
  var PAPER = { a4: { w: 210, h: 297, label: 'A4' }, a5: { w: 148, h: 210, label: 'A5' }, t80: { w: 80, h: 0, label: 'حراري 80 مم' }, t58: { w: 58, h: 0, label: 'حراري 58 مم' } };
  function isThermal(sz) { return sz === 't80' || sz === 't58'; }
  function defaultCfg(type, size) {
    var T = TYPES[type], sz = size || T.defaultPaper || 'a4', th = isThermal(sz);
    var cfg = {
      paper: { size: sz, orient: 'portrait', margin: th ? 3 : 12 },
      style: { accent: '#0f2744', font: 'Tahoma, Arial, sans-serif', size: th ? (sz === 't58' ? 10 : 11) : (sz === 'a5' ? 10.5 : 12), header: th ? 'centered' : 'classic', table: 'grid', density: 'normal', radius: 6, boldTotals: true },
      show: { logo: true, companyEn: true, activity: false, vat: true, cr: true, address: true, contact: true, title: true, titleEn: true, meta: true, party: true, partyVat: true, partyAddress: true, partyPhone: true, lines: true, rowNumbers: true, totals: true, words: !!T.words || !!T.voucher, qr: !!T.qr, bank: !T.voucher && !th, terms: !th, footer: true, signatures: !!(T.voucher || T.key === 'journal_entry' || T.key === 'stocktake' || T.key === 'grn' || T.key === 'delivery_note') && !th, notes: true, watermark: true, status: false },
      qr: { pos: th ? 'bottom-center' : 'bottom-right', size: th ? (sz === 't58' ? 128 : 151) : 150, x: 600, y: 40 },
      texts: { title: '', top: '', bottom: '', copyLabel: '', sigs: (T.sigs || []).slice(), emptyRows: 0, sigHeight: 38 },
      meta: T.meta.map(function (m) { return Object.assign({}, m); }), cols: T.cols.map(function (c) { return Object.assign({}, c); }), totals: T.totals.map(function (m) { return Object.assign({}, m); })
    };
    if (th) { cfg.cols.forEach(function (c) { if (['code', 'unit', 'disc', 'taxable', 'vat'].includes(c.key)) c.show = false; }); }
    if (type === 'stocktake') { cfg.show.totals = false; }
    return cfg;
  }
  function mergeCfg(type, saved) { // دمج قالب محفوظ مع الافتراضي (يضيف أي عناصر جديدة ويحافظ على ترتيب المستخدم)
    var base = defaultCfg(type, saved && saved.paper && saved.paper.size), out = JSON.parse(JSON.stringify(base)); if (!saved) return out;
    ['paper', 'style', 'show', 'texts', 'qr'].forEach(function (k) { Object.assign(out[k], saved[k] || {}); });
    ['meta', 'cols', 'totals'].forEach(function (k) {
      var sv = saved[k]; if (!Array.isArray(sv)) return; var res = [];
      sv.forEach(function (s) { var b = base[k].find(function (x) { return x.key === s.key; }); if (b) res.push(Object.assign({}, b, s)); });
      base[k].forEach(function (b) { if (!res.find(function (x) { return x.key === b.key; })) res.push(b); });
      out[k] = res;
    });
    return out;
  }

  /* ================= رسم المستند ================= */
  var TITLE_COL = { n: 'left', c: 'center', r: 'right' };
  function cellHtml(c, v) {
    if (v === '' || v == null) return '';
    if (c.key === 'qty' || c.key === 'sys' || c.key === 'counted' || c.key === 'diff') return nq(v);
    if (c.align === 'n') return n2(v); return esc(v);
  }
  var DRAG_JS = '<script>(function(){var q=document.querySelector(".qr");if(!q)return;q.style.cursor="move";q.style.outline="1px dashed #1a73e8";q.title="اسحب لتحريك الرمز";var pg=document.querySelector(".pg"),d=null;' +
    'q.addEventListener("mousedown",function(e){e.preventDefault();var r=q.getBoundingClientRect(),p=pg.getBoundingClientRect();d={dx:e.clientX-r.left,dy:e.clientY-r.top,px:p.left,py:p.top,w:r.width,h:r.height};q.style.position="absolute";q.style.margin="0";q.style.zIndex=5;q.style.left=(r.left-p.left)+"px";q.style.top=(r.top-p.top)+"px"});' +
    'document.addEventListener("mousemove",function(e){if(!d)return;var x=Math.max(0,Math.min(pg.offsetWidth-d.w,e.clientX-d.px-d.dx)),y=Math.max(0,e.clientY-d.py-d.dy);q.style.left=x+"px";q.style.top=y+"px"});' +
    'document.addEventListener("mouseup",function(){if(!d)return;d=null;parent.postMessage({pdQr:{x:Math.round(parseFloat(q.style.left)),y:Math.round(parseFloat(q.style.top))}},"*")})})();<\/script>';
  function render(model, cfg, co, opt) {
    opt = opt || {}; co = co || {};
    var sz = cfg.paper.size, th = isThermal(sz), P = PAPER[sz], st = cfg.style, sh = cfg.show, tx = cfg.texts, acc = st.accent || '#0f2744';
    var pad = { compact: 3, normal: 6, cozy: 9 }[st.density] || 6, fs = Number(st.size) || 12, land = cfg.paper.orient === 'landscape' && !th;
    var pageW = th ? P.w : (land ? P.h : P.w), mar = th ? Number(cfg.paper.margin) || 3 : Number(cfg.paper.margin) || 12;
    var T = TYPES[model.type] || {}, hasTax = model.hasTax !== false;
    var title = (tx.title || model.title || ''), titleEn = model.titleEn;
    /* --- الترويسة --- */
    var addr = (window.CompanyProfile ? window.CompanyProfile.addressLine(co) : (co.address || ''));
    var logo = sh.logo && co.logo ? '<img class="lg" src="' + co.logo + '" alt="">' : '';
    var cobody = '<div class="cn">' + esc(co.name_ar || 'اسم المنشأة') + '</div>' + (sh.companyEn && co.name_en ? '<div class="en" dir="ltr">' + esc(co.name_en) + '</div>' : '') + (sh.activity && co.activity ? '<div>' + esc(co.activity) + '</div>' : '') +
      ((sh.vat && co.vat_number) || (sh.cr && co.cr_number) ? '<div>' + [sh.vat && co.vat_number ? 'الرقم الضريبي: <b>' + esc(co.vat_number) + '</b>' : '', sh.cr && co.cr_number ? 'س.ت: <b>' + esc(co.cr_number) + '</b>' : ''].filter(Boolean).join(th ? '<br>' : ' &nbsp;|&nbsp; ') + '</div>' : '') +
      (sh.address && (addr || co.short_address) ? '<div>' + esc(addr) + (co.short_address ? ' <span dir="ltr">(' + esc(co.short_address) + ')</span>' : '') + '</div>' : '') +
      (sh.contact && (co.phone || co.mobile || co.email) ? '<div>' + [co.phone && 'هاتف: <span dir="ltr">' + esc(co.phone) + '</span>', co.mobile && 'جوال: <span dir="ltr">' + esc(co.mobile) + '</span>', co.email && '<span dir="ltr">' + esc(co.email) + '</span>'].filter(Boolean).join(th ? '<br>' : ' &nbsp;|&nbsp; ') + '</div>' : '');
    var tblock = sh.title ? '<div class="ti"><h2>' + esc(title) + '</h2>' + (sh.titleEn && titleEn && !tx.title ? '<div class="en" dir="ltr">' + esc(titleEn) + '</div>' : '') + (tx.copyLabel ? '<div class="cp">' + esc(tx.copyLabel) + '</div>' : '') + '</div>' : '';
    var head;
    if (st.header === 'centered' || th) head = '<div class="hd c">' + (logo ? '<div>' + logo + '</div>' : '') + '<div class="co">' + cobody + '</div>' + (tblock ? '<div class="tc">' + tblock + '</div>' : '') + '</div>';
    else if (st.header === 'banner') head = '<div class="hd b"><div class="co">' + (logo ? '<div class="lgw">' + logo + '</div>' : '') + '<div>' + cobody + '</div></div>' + tblock + '</div>';
    else head = '<div class="hd"><div class="co">' + (logo ? '<div class="lgw">' + logo + '</div>' : '') + '<div>' + cobody + '</div></div>' + tblock + '</div>';
    /* --- بيانات المستند --- */
    var metaItems = (cfg.meta || []).filter(function (m) { return m.show && model.meta && model.meta[m.key] != null && model.meta[m.key] !== ''; });
    var meta = '';
    if (sh.meta && metaItems.length) meta = th ? '<div class="mt">' + metaItems.map(function (m) { return '<div class="kv"><span>' + esc(m.label) + '</span><b>' + esc(model.meta[m.key]) + '</b></div>'; }).join('') + '</div>'
      : '<div class="mg">' + metaItems.map(function (m) { return '<div><span>' + esc(m.label) + ':</span> <b>' + esc(model.meta[m.key]) + '</b></div>'; }).join('') + '</div>';
    var party = '';
    if (sh.party && model.party && model.party.name) { var p = model.party;
      party = '<div class="pt"><div class="pl">' + esc(p.label || '') + '</div><div class="pn">' + esc(p.name) + (p.nameEn ? ' <span class="en" dir="ltr">' + esc(p.nameEn) + '</span>' : '') + '</div>' + [sh.partyVat && p.vat ? 'الرقم الضريبي: <b>' + esc(p.vat) + '</b>' : '', sh.partyAddress && p.address ? esc(p.address) : '', sh.partyPhone && p.phone ? 'هاتف: <span dir="ltr">' + esc(p.phone) + '</span>' : ''].filter(Boolean).map(function (x) { return '<div>' + x + '</div>'; }).join('') + '</div>'; }
    /* --- البنود --- */
    var cols = (cfg.cols || []).filter(function (c) { return c.show && !(c.key === 'no' && !sh.rowNumbers); });
    if (!hasTax) cols = cols.filter(function (c) { return !['vat', 'taxable'].includes(c.key); });
    var rows = (model.rows || []).slice(), lines = '';
    if (sh.lines && cols.length) {
      if (th) {
        var numK = cols.filter(function (c) { return ['qty', 'price', 'disc', 'vat', 'total', 'amount', 'debit', 'credit'].includes(c.key); }), nameC = cols.find(function (c) { return c.key === 'name' || c.key === 'desc' || c.key === 'doc' || c.key === 'acname'; }), oth = cols.filter(function (c) { return ['code', 'unit', 'account'].includes(c.key); });
        lines = '<div class="ln">' + rows.map(function (r, i) {
          var l1 = (sh.rowNumbers ? (i + 1) + '. ' : '') + (nameC ? esc(r[nameC.key]) : '') + (oth.length ? ' <small>' + oth.map(function (c) { return esc(r[c.key]); }).filter(Boolean).join(' · ') + '</small>' : '');
          var totC = numK.find(function (c) { return c.key === 'total' || c.key === 'amount'; }), mid = numK.filter(function (c) { return c !== totC && (r[c.key] !== '' && r[c.key] != null); });
          var qp = mid.find(function (c) { return c.key === 'qty'; }) && mid.find(function (c) { return c.key === 'price'; });
          var midTxt = qp ? nq(r.qty) + ' × ' + n2(r.price) + mid.filter(function (c) { return c.key !== 'qty' && c.key !== 'price'; }).map(function (c) { return ' · ' + esc(c.label) + ' ' + n2(r[c.key]); }).join('') : mid.map(function (c) { return esc(c.label) + ' ' + cellHtml(c, r[c.key]); }).join(' · ');
          return '<div class="it"><div class="n1">' + l1 + '</div><div class="n2"><span>' + midTxt + '</span><b>' + (totC ? n2(r[totC.key]) : '') + '</b></div></div>';
        }).join('') + '</div>';
      } else {
        var blank = Math.max(0, Number(tx.emptyRows) || 0); for (var z = 0; z < blank; z++) rows.push({});
        var autoW = cols.filter(function (c) { return !c.w; }).length;
        lines = '<table class="tb ' + (st.table || 'grid') + '"><colgroup>' + cols.map(function (c) { return '<col' + (c.w ? ' style="width:' + c.w + '%"' : '') + '>'; }).join('') + '</colgroup><thead><tr>' + cols.map(function (c) { return '<th class="' + c.align + '">' + esc(c.label) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          rows.map(function (r, i) { return '<tr>' + cols.map(function (c) { return '<td class="' + c.align + '">' + (r.no === undefined && Object.keys(r).length === 0 ? '&nbsp;' : cellHtml(c, c.key === 'no' ? (r.no != null ? r.no : i + 1) : r[c.key])) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>';
      }
    }
    /* --- الإجماليات --- */
    var tot = '';
    if (sh.totals) {
      var tl = (model.totals || []).map(function (t) { var d = (cfg.totals || []).find(function (x) { return x.key === t.key; }); return d && d.show !== false ? Object.assign({}, t, { label: d.label }) : null; }).filter(Boolean)
        .filter(function (t) { return !(t.hideIfNoTax && !hasTax) && !(t.hideIfZero && !Number(t.value)); });
      if (tl.length === 1 && tl[0].strong === undefined) tl[0].strong = true;
      if (tl.length) tot = '<div class="tt">' + tl.map(function (t) { return '<div class="' + (t.strong ? 'g' : '') + '"><span>' + esc(t.label) + '</span><b>' + n2(t.value) + (t.strong ? ' ر.س' : '') + '</b></div>'; }).join('') + '</div>';
    }
    var words = sh.words && model.amount ? '<div class="wd"><b>المبلغ كتابةً:</b> ' + esc(tafqeet(model.amount)) + '</div>' : '';
    var qr = '', qrTop = '', qrFree = '', qc = cfg.qr || {}, qpos = qc.pos || (th ? 'bottom-center' : 'bottom-right'), qsz = Number(qc.size) || (th ? (sz === 't58' ? 128 : 151) : 150);
    if (sh.qr && T.qr && model.qrOn !== false && co.vat_number && co.name_ar && model.amount !== undefined) {
      var b64 = zatcaB64(co.name_ar, co.vat_number, tsOf(model.date, model.created), r2(model.amount).toFixed(2), r2(model.vatAmount || 0).toFixed(2));
      var qsvg = qrSvg(b64), qbox = function (extra) { return '<div class="qr" style="width:' + qsz + 'px;' + (extra || '') + '">' + qsvg + '</div>'; };
      if (qpos === 'free') qrFree = qbox('position:absolute;margin:0;left:' + (Number(qc.x) || 0) + 'px;top:' + (Number(qc.y) || 0) + 'px;z-index:5');
      else if (/^top-/.test(qpos)) qrTop = '<div style="text-align:' + (qpos === 'top-left' ? 'left' : qpos === 'top-right' ? 'right' : 'center') + ';margin-bottom:8px">' + qbox('display:inline-block;margin:0') + '</div>';
      else qr = qbox(th || qpos === 'bottom-center' ? 'margin:8px auto' : 'margin:0');
    }
    var below;
    if (th) below = tot + words + qr;
    else if (qpos === 'bottom-center') below = '<div class="bt">' + (tot || '<div></div>') + '</div>' + words + (qr ? '<div style="margin-top:10px">' + qr + '</div>' : '');
    else if (qpos === 'bottom-left') below = '<div class="bt">' + tot + (qr || '<div></div>') + '</div>' + words;
    else below = '<div class="bt">' + (qr || '<div></div>') + tot + '</div>' + words;
    var bank = sh.bank && (co.bank_name || co.iban) ? '<div class="bk"><b>البيانات البنكية:</b> ' + [co.bank_name && esc(co.bank_name), co.bank_account_name && 'اسم الحساب: ' + esc(co.bank_account_name), co.iban && 'الآيبان: <b dir="ltr">' + esc(co.iban) + '</b>'].filter(Boolean).join(' &nbsp;|&nbsp; ') + '</div>' : '';
    var notes = sh.notes && model.notes ? '<div class="nt"><b>ملاحظات:</b> ' + esc(model.notes) + '</div>' : '';
    var terms = sh.terms && co.invoice_terms ? '<div class="tm"><b>الشروط والأحكام:</b>\n' + esc(co.invoice_terms) + '</div>' : '';
    var sigs = '';
    if (sh.signatures && (tx.sigs || []).filter(Boolean).length) sigs = '<div class="sg">' + tx.sigs.filter(Boolean).map(function (s) { return '<div style="height:' + (Number(tx.sigHeight) || 38) + 'px"><span>' + esc(s) + '</span></div>'; }).join('') + '</div>';
    var foot = sh.footer && co.invoice_footer ? '<div class="ft">' + esc(co.invoice_footer) + '</div>' : '';
    var wm = sh.watermark && (model.status === 'cancelled' || model.status === 'voided') ? '<div class="wm">ملغاة</div>' : '';
    var stl = sh.status && model.status ? '<div class="stl">الحالة: ' + esc(model.status) + '</div>' : '';
    /* --- CSS --- */
    var css = '*{box-sizing:border-box}html,body{margin:0;padding:0}body{font-family:' + st.font + ';font-size:' + fs + 'px;color:#1b2430;direction:rtl;background:#fff}' +
      '.pg{width:' + pageW + 'mm;margin:0 auto;padding:' + mar + 'mm;position:relative;' + (th ? '' : 'min-height:' + ((land ? P.w : P.h)) + 'mm;') + '}' +
      '.en{color:#667;font-size:.85em}.lg{max-height:' + (th ? 46 : 70) + 'px;max-width:' + (th ? 150 : 160) + 'px;object-fit:contain}.lgw{margin-inline-end:12px}' +
      '.hd{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;border-bottom:3px solid ' + acc + ';padding-bottom:9px;margin-bottom:11px}.hd .co{display:flex;gap:6px;align-items:flex-start;line-height:1.7}.hd .co>div:last-child{line-height:1.7}.cn{font-size:1.55em;font-weight:800;color:' + acc + '}' +
      '.hd .co{flex-wrap:nowrap}.ti{text-align:left}.ti h2{margin:0;font-size:1.5em;color:' + acc + '}.cp{margin-top:4px;font-size:.85em;border:1px solid ' + acc + ';border-radius:4px;display:inline-block;padding:0 8px;color:' + acc + '}' +
      '.hd.c{flex-direction:column;align-items:center;text-align:center;gap:4px;border-bottom:' + (th ? '1px dashed #000' : '3px solid ' + acc) + '}.hd.c .co{flex-direction:column;align-items:center;text-align:center}.hd.c .ti{text-align:center}' + (th ? '.cn{font-size:1.25em}.ti h2{font-size:1.15em;color:#000}' : '') +
      '.hd.b{background:' + acc + ';color:#fff;padding:12px 14px;border:0;border-radius:' + st.radius + 'px}.hd.b .cn,.hd.b .ti h2,.hd.b .en,.hd.b .cp{color:#fff;border-color:#fff}' +
      '.mg{display:grid;grid-template-columns:1fr 1fr 1fr;gap:5px 14px;border:1px solid #d5dbe4;border-radius:' + st.radius + 'px;padding:8px 10px;margin-bottom:9px}.mg span{color:#667}' +
      '.mt{border-bottom:1px dashed #000;padding-bottom:5px;margin-bottom:5px}.kv{display:flex;justify-content:space-between;gap:6px}.kv span{color:#444}' +
      '.pt{border:1px solid #d5dbe4;border-radius:' + st.radius + 'px;padding:8px 10px;margin-bottom:10px;line-height:1.7}.pl{font-size:.82em;color:#667}.pn{font-weight:800;font-size:1.1em}' +
      '.tb{width:100%;border-collapse:collapse;table-layout:fixed}.tb th{background:' + acc + ';color:#fff;padding:' + pad + 'px 5px;font-size:.92em}.tb td{padding:' + pad + 'px 5px;overflow-wrap:anywhere}.tb .n{text-align:left;direction:ltr;white-space:nowrap}.tb .c{text-align:center}.tb .r{text-align:right}.tb th.n{text-align:center}' +
      '.tb.grid td{border:1px solid #d5dbe4}.tb.striped td{border-bottom:1px solid #e6eaf0}.tb.striped tbody tr:nth-child(even){background:#f4f7fb}.tb.lines td{border-bottom:1px solid #d5dbe4}.tb.minimal th{background:#fff;color:' + acc + ';border-bottom:2px solid ' + acc + '}.tb.minimal td{border-bottom:1px solid #eef1f5}' +
      '.ln{border-top:1px dashed #000;margin:4px 0}.it{padding:3px 0;border-bottom:1px dotted #999}.n1{font-weight:700}.n1 small{font-weight:400;color:#555}.n2{display:flex;justify-content:space-between;direction:rtl}.n2 b{direction:ltr}' +
      '.bt{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin-top:12px;break-inside:avoid}.qr{text-align:center;width:' + (th ? (sz === 't58' ? 34 : 40) + 'mm' : '150px') + ';margin:' + (th ? '8px auto' : '0') + '}.qr svg{width:100%;height:auto}.qr small{display:block;color:#667;font-size:.72em}' +
      '.tt{min-width:' + (th ? '100%' : '270px') + ';margin-top:' + (th ? '6px' : '0') + '}.tt div{display:flex;justify-content:space-between;padding:5px 9px;border-bottom:1px solid #e3e7ee}.tt .g{background:' + (th ? '#fff' : acc) + ';color:' + (th ? '#000' : '#fff') + ';font-weight:800;font-size:1.08em;' + (th ? 'border-top:1px solid #000;border-bottom:1px solid #000;' : 'border:0;') + '}.tt b{direction:ltr}' +
      '.wd{margin-top:9px;padding:7px 10px;background:#f4f7fb;border-radius:' + st.radius + 'px;' + (th ? 'font-size:.9em;text-align:center;' : '') + '}.bk{margin-top:10px;border:1px solid #d5dbe4;border-radius:' + st.radius + 'px;padding:7px 10px;font-size:.92em}.nt{margin-top:8px;font-size:.95em}.tm{margin-top:9px;font-size:.82em;color:#556;white-space:pre-line;line-height:1.7}' +
      '.sg{display:flex;gap:16px;margin-top:22px;break-inside:avoid}.sg div{flex:1;border-top:1px solid #333;text-align:center;padding-top:4px;font-size:.9em;color:#334}.ft{margin-top:14px;text-align:center;color:#778;font-size:.82em;border-top:1px dashed #cbd;padding-top:7px}.stl{margin-top:6px;color:#667;font-size:.85em}' +
      '.wm{position:absolute;top:38%;right:16%;font-size:90px;color:rgba(200,30,30,.16);transform:rotate(-24deg);font-weight:900;pointer-events:none}.cut{height:10mm}' +
      '@page{size:' + (th ? P.w + 'mm auto' : (sz.toUpperCase() + (land ? ' landscape' : ''))) + ';margin:0}@media print{.pg{margin:0}}';
    var top = tx.top ? '<div class="nt" style="margin-bottom:8px">' + esc(tx.top) + '</div>' : '', bottom = tx.bottom ? '<div class="nt">' + esc(tx.bottom) + '</div>' : '';
    return '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>' + esc(title) + ' ' + esc(model.number || '') + '</title><style>' + css + '</style></head><body><div class="pg">' + wm + qrFree + qrTop + head + top + meta + party + lines + below + notes + bottom + bank + terms + sigs + stl + foot + (th ? '<div class="cut"></div>' : '') + '</div>' + (opt.edit ? DRAG_JS : '') + '</body></html>';
  }

  /* ================= التخزين ================= */
  var store = { loaded: false, templates: [] };
  var LS = 'print_templates_cache_v1';
  function loadTemplates(force) {
    if (store.loaded && !force) return Promise.resolve(store.templates);
    return api('GET', '/api/app-settings/print-templates').then(function (r) { store.templates = r.templates || []; store.loaded = true; try { localStorage.setItem(LS, JSON.stringify(store.templates)); } catch (e) { } return store.templates; })
      .catch(function () { try { store.templates = JSON.parse(localStorage.getItem(LS) || '[]'); } catch (e) { store.templates = []; } store.loaded = true; return store.templates; });
  }
  function saveTemplates(list) {
    return api('PUT', '/api/app-settings/print-templates', { templates: list }).then(function (r) { store.templates = r.templates; store.loaded = true; try { localStorage.setItem(LS, JSON.stringify(store.templates)); } catch (e) { } return store.templates; });
  }
  function templatesFor(type) { return store.templates.filter(function (t) { return t.type === type; }); }
  function pickDefault(type) { var l = templatesFor(type); return l.find(function (t) { return t.is_default; }) || l[0] || null; }
  var uid = function () { return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); };

  /* ================= جلب المستند وطباعته ================= */
  function sampleModel(type) { var m = TYPES[type].sample(); m.type = type; return m; }
  async function fetchModel(type, id) {
    var T = TYPES[type]; if (!T || !T.build) throw new Error('هذا النوع لا يحتوي بيانات فعلية بعد');
    var rec = null, g = T.global ? G(T.global) : null;
    if (g && Array.isArray(g)) rec = g.find(function (x) { return String(x[T.idKey]) === String(id); });
    if (T.detail) rec = await api('GET', T.endpoint + '/' + encodeURIComponent(id));
    else if (type === 'journal_entry') { try { rec = await api('GET', T.endpoint + '/' + encodeURIComponent(id)); } catch (e) { if (!rec) throw e; } }
    else if (!rec || !(rec.lines || rec.allocations || type === 'customer_receipt' || type === 'supplier_payment')) { var all = await api('GET', T.endpoint); rec = (all || []).find(function (x) { return String(x[T.idKey]) === String(id); }) || rec; }
    if (!rec) throw new Error('تعذّر العثور على المستند ' + id);
    var m = T.build(rec); m.type = type; return m;
  }
  async function listDocs(type) {
    var T = TYPES[type]; if (!T || !T.endpoint) return [];
    var r = await api('GET', T.endpoint); if (!Array.isArray(r)) return [];
    return r.slice(0, 60).map(function (x) { var id = x[T.idKey]; var lbl = type === 'journal_entry' ? 'JE-' + String(id).padStart(6, '0') : (type === 'stocktake' ? x.number : id); return { id: id, label: lbl + (x.customer_name ? ' — ' + x.customer_name : '') + (x.total != null ? ' — ' + n2(x.total) : (x.amount != null ? ' — ' + n2(x.amount) : '')) }; });
  }
  function companyData(force) { return window.CompanyProfile ? window.CompanyProfile.get(!!force) : Promise.resolve({}); }

  async function print(type, id, opts) {
    opts = opts || {};
    var w = window.open('', '_blank'); if (!w) { alert('يرجى السماح بفتح النوافذ المنبثقة للطباعة'); return; }
    w.document.write('<p style="font-family:Tahoma;padding:20px;direction:rtl">جارٍ تجهيز المستند…</p>');
    try {
      await loadTemplates(); var co = await companyData();
      if (TYPES[type].qr && !(co.vat_number && co.name_ar)) { /* الطباعة تعمل بدون QR إن لم تكتمل البيانات */ }
      var model = await fetchModel(type, id), tpls = templatesFor(type);
      var list = tpls.length ? tpls : [{ id: '_def', name: 'القالب الافتراضي', cfg: defaultCfg(type) }];
      var start = Math.max(0, list.findIndex(function (t) { return opts.templateId ? t.id === opts.templateId : t.is_default; }));
      var htmls = list.map(function (t) { return render(model, mergeCfg(type, t.cfg), co); });
      var sizes = list.map(function (t) { var s = (t.cfg.paper || {}).size || 'a4'; return PAPER[s] ? PAPER[s].w : 210; });
      var shell = '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>' + esc(model.title) + ' ' + esc(model.number || '') + '</title><style>body{margin:0;background:#e9edf3;font-family:Tahoma,Arial}.bar{position:sticky;top:0;z-index:5;background:#0f2744;padding:9px 14px;display:flex;gap:10px;align-items:center;color:#fff}.bar button,.bar select{border:0;border-radius:8px;padding:8px 16px;font:inherit}.bar button{background:#1565c0;color:#fff;cursor:pointer;font-weight:700}.fr{display:block;margin:14px auto;background:#fff;border:0;box-shadow:0 4px 20px rgba(0,0,0,.2)}@media print{.bar{display:none}}</style></head><body><div class="bar"><button id="pb">🖨️ طباعة</button><span>القالب:</span><select id="ts">' + list.map(function (t, i) { return '<option value="' + i + '"' + (i === start ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('') + '</select></div><iframe id="fr" class="fr"></iframe>' +
        '<script>var H=' + JSON.stringify(htmls).replace(/</g, '\\u003c') + ',S=' + JSON.stringify(sizes) + ';var fr=document.getElementById("fr");function show(i){fr.style.width=(S[i]*3.78+30)+"px";fr.onload=function(){try{var d=fr.contentDocument;fr.style.height=Math.max(d.body.scrollHeight,300)+10+"px"}catch(e){}};fr.srcdoc=H[i]}document.getElementById("ts").onchange=function(){show(+this.value)};document.getElementById("pb").onclick=function(){fr.contentWindow.focus();fr.contentWindow.print()};show(' + start + ');<\/script></body></html>';
      w.document.open(); w.document.write(shell); w.document.close();
    } catch (e) { try { w.document.body.innerHTML = '<p style="font-family:Tahoma;padding:20px;direction:rtl;color:#b3261e">تعذّرت الطباعة: ' + esc(e && e.message || e) + '</p>'; } catch (x) { } }
  }

  window.PrintEngine = { TYPES: TYPES, GROUPS: GROUP_ORDER, PAPER: PAPER, isThermal: isThermal, defaultCfg: defaultCfg, mergeCfg: mergeCfg, render: render, sampleModel: sampleModel, fetchModel: fetchModel, listDocs: listDocs, load: loadTemplates, save: saveTemplates,
    templatesFor: templatesFor, pickDefault: pickDefault, uid: uid, print: print, tafqeet: tafqeet, zatcaB64: zatcaB64, company: companyData, store: store };
})();
