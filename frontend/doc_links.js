/* v66 — ربط المستندات بروابط (هايبرلينك) + بطاقة المستند + سجل النشاط
   رابط مباشر لأي مستند:  index.html#/doc/<النوع>/<الرقم>
   الأنواع: purchase_invoice, goods_receipt, purchase_order, purchase_return, supplier_payment, journal_entry, supplier */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var T = {
    purchase_invoice: ['فاتورة مشتريات', '🧾'], goods_receipt: ['إذن استلام', '📦'], purchase_order: ['أمر شراء', '📋'],
    purchase_return: ['مرتجع مشتريات', '↩️'], supplier_payment: ['سداد مورد', '💳'], journal_entry: ['قيد محاسبي', '📒'], supplier: ['مورد', '🏢'],
    sales_invoice: ['فاتورة مبيعات', '🧾'], sales_return: ['مرتجع مبيعات', '↩️'], customer_receipt: ['سند قبض', '💵'], delivery_note: ['إذن تسليم', '🚚'], customer: ['عميل', '👤']
  };
  var ACT = {
    created: ['✅', 'إنشاء'], edited: ['✏️', 'تعديل'], cancelled: ['🗑️', 'إلغاء'], approved: ['👍', 'اعتماد'], deleted: ['❌', 'حذف'],
    purged: ['🧹', 'مسح نهائي'], return_created: ['↩️', 'مرتجع'], return_edited: ['↩️', 'تعديل مرتجع'], return_cancelled: ['↩️', 'إلغاء مرتجع'], payment_received: ['💳', 'سداد'], payment_cancelled: ['💳', 'إلغاء سداد'], repriced: ['💲', 'إعادة تسعير']
  };

  function href(type, ref) { return location.origin + location.pathname + '#/doc/' + type + '/' + encodeURIComponent(ref); }
  function link(type, ref, text) {
    return '<a class="doclink" href="' + esc(href(type, ref)) + '" data-doc="' + type + '" data-ref="' + esc(ref) + '">' + (text == null ? esc(ref) : text) + '</a>';
  }
  function fmtTime(iso) {
    if (!iso) return '—';
    var s = String(iso); if (!/[zZ]|[+-]\d\d:?\d\d$/.test(s)) s += 'Z';
    var d = new Date(s); if (isNaN(d)) return esc(iso);
    var p = function (n) { return String(n).padStart(2, '0'); };
    return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + '  ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  function money(v) { try { return (typeof fmt === 'function') ? fmt(v) : Number(v).toFixed(2); } catch (e) { return v; } }
  function val(v) { return (typeof v === 'number') ? money(v) : esc(v == null || v === '' ? '—' : v); }

  function auditHtml(list) {
    if (!list || !list.length) return '<div class="dl-empty">لا يوجد سجل نشاط لهذا المستند بعد.</div>';
    return list.map(function (a) {
      var m = ACT[a.action] || ['•', a.action];
      var rows = '';
      if (a.before || a.after) {
        var keys = Object.keys(Object.assign({}, a.before || {}, a.after || {}));
        rows = '<table class="dl-diff"><thead><tr><th>الحقل</th><th>قبل</th><th>بعد</th></tr></thead><tbody>' + keys.map(function (k) {
          return '<tr><td>' + esc(k) + '</td><td>' + (a.before && k in a.before ? val(a.before[k]) : '—') + '</td><td>' + (a.after && k in a.after ? '<b>' + val(a.after[k]) + '</b>' : '—') + '</td></tr>';
        }).join('') + '</tbody></table>';
      }
      var lk = (a.links || []).map(function (l) { return link(l.type, l.ref, (T[l.type] ? T[l.type][0] : l.type) + ' ' + esc(l.ref)); }).join(' · ');
      return '<div class="dl-act"><div class="dl-dot"></div><div class="dl-ab"><div class="dl-ah">' + m[0] + ' <b>' + m[1] + '</b> — ' + esc(a.summary || '') + '</div>' +
        '<div class="dl-am">👤 ' + esc(a.actor || 'مستخدم النظام') + ' &nbsp;·&nbsp; 🕒 ' + fmtTime(a.created_at) + '</div>' + rows + (lk ? '<div class="dl-al">🔗 ' + lk + '</div>' : '') + '</div></div>';
    }).join('');
  }

  function css() {
    if ($('dlCss')) return;
    var s = document.createElement('style'); s.id = 'dlCss';
    s.textContent = 'a.doclink{color:#1565c0;text-decoration:none;border-bottom:1px dotted #1565c0;font-weight:700;cursor:pointer}a.doclink:hover{background:#e8f1ff}' +
      '.dl-ov{position:fixed;inset:0;background:rgba(15,25,40,.5);z-index:9000;display:flex;align-items:flex-start;justify-content:center;padding:4vh 12px;overflow:auto;direction:rtl}' +
      '.dl-box{background:#fff;border-radius:16px;width:100%;max-width:860px;box-shadow:0 24px 60px rgba(0,0,0,.3);overflow:hidden}' +
      '.dl-hd{display:flex;align-items:center;gap:10px;padding:14px 18px;background:#0f2744;color:#fff}.dl-hd h3{margin:0;font-size:16px;flex:1}' +
      '.dl-hd button{background:rgba(255,255,255,.12);color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:9px;padding:6px 12px;font:inherit;cursor:pointer}' +
      '.dl-bd{padding:16px 18px}.dl-st{display:inline-block;background:#e8f1ff;color:#1d4a85;border-radius:10px;padding:2px 10px;font-size:12px;font-weight:800;margin-inline-start:8px}' +
      '.dl-st.bad{background:#fde8e8;color:#b3261e}.dl-sum{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px 18px;margin-bottom:14px}' +
      '.dl-sum div{font-size:13px}.dl-sum small{display:block;color:#8a95a8;font-size:11px}' +
      '.dl-sec{font-weight:800;color:#0f2744;margin:16px 0 8px;font-size:14px}.dl-grp{margin-bottom:10px}.dl-grp>b{display:block;color:#667;font-size:12px;margin-bottom:4px}' +
      '.dl-lk{display:flex;align-items:center;gap:10px;padding:7px 10px;border:1px solid #e6eaf0;border-radius:10px;margin-bottom:5px;font-size:13px;flex-wrap:wrap}' +
      '.dl-lk .rel{color:#667;font-size:12px;min-width:140px}.dl-lk .meta{margin-inline-start:auto;color:#667;font-size:12px}' +
      'table.dl-t,table.dl-diff{width:100%;border-collapse:collapse;font-size:13px}.dl-t th,.dl-t td,.dl-diff th,.dl-diff td{border:1px solid #e6eaf0;padding:6px 9px;text-align:right}' +
      '.dl-t th,.dl-diff th{background:#f4f6fa}.dl-t td.n{text-align:left;font-family:monospace}.dl-diff{margin-top:6px;width:auto;min-width:50%}' +
      '.dl-act{display:flex;gap:10px;padding:9px 0;border-bottom:1px solid #f0f2f6}.dl-dot{width:9px;height:9px;border-radius:50%;background:#1f78d1;margin-top:7px;flex:none}' +
      '.dl-ah{font-size:13px}.dl-am{color:#8a95a8;font-size:12px;margin-top:2px}.dl-al{font-size:12px;margin-top:4px}.dl-empty{color:#9aa5b5;font-size:13px}';
    document.head.appendChild(s);
  }

  var stack = [];
  function close() { var o = $('dlOverlay'); if (o) o.remove(); stack = []; }
  function render(card, audit) {
    css(); close.keep = true;
    var o = $('dlOverlay'); if (o) o.remove();
    var t = T[card.type] || [card.type, '📄'];
    var grp = {}, order = [];
    (card.links || []).forEach(function (l) { var g = l.group || 'مرتبطة'; if (!grp[g]) { grp[g] = []; order.push(g); } grp[g].push(l); });
    var links = order.map(function (g) {
      return '<div class="dl-grp"><b>' + esc(g) + '</b>' + grp[g].map(function (l) {
        return '<div class="dl-lk"><span class="rel">' + esc(l.relation) + '</span>' + link(l.type, l.ref, (T[l.type] ? T[l.type][1] + ' ' : '') + esc(l.label)) +
          '<span class="meta">' + [l.date, l.status ? '<span class="dl-st' + (l.status_raw === 'cancelled' ? ' bad' : '') + '">' + esc(l.status) + '</span>' : '', l.amount != null ? money(l.amount) : ''].filter(Boolean).join(' · ') + '</span></div>';
      }).join('') + '</div>';
    }).join('');
    var lines = '';
    if (card.lines && card.lines.length) {
      var d = 0, c = 0;
      lines = '<div class="dl-sec">بنود القيد</div><table class="dl-t"><thead><tr><th>الحساب</th><th>البيان</th><th>مدين</th><th>دائن</th></tr></thead><tbody>' + card.lines.map(function (l) {
        d += l.debit; c += l.credit;
        return '<tr><td>' + esc(l.account) + ' — ' + esc(l.account_name) + '</td><td>' + esc(l.description || '') + '</td><td class="n">' + (l.debit ? money(l.debit) : '') + '</td><td class="n">' + (l.credit ? money(l.credit) : '') + '</td></tr>';
      }).join('') + '<tr><th colspan="2">الإجمالي</th><th class="n">' + money(d) + '</th><th class="n">' + money(c) + '</th></tr></tbody></table>';
    }
    var hasOpen = { supplier_payment: 'openSupplierPaymentView', purchase_return: 'openPurchaseReturnView', purchase_invoice: 'openPinvPrintTab', sales_invoice: 'openSalesInvoiceView' }[card.type];
    var h = '<div class="dl-ov" id="dlOverlay"><div class="dl-box"><div class="dl-hd"><h3>' + t[1] + ' ' + esc(card.title) +
      (card.status ? '<span class="dl-st' + (card.status_raw === 'cancelled' ? ' bad' : '') + '">' + esc(card.status) + '</span>' : '') + '</h3>' +
      (stack.length > 1 ? '<button type="button" id="dlBack">← رجوع</button>' : '') +
      (hasOpen && typeof window[hasOpen] === 'function' ? '<button type="button" id="dlOpen">فتح المستند</button>' : '') +
      '<button type="button" id="dlClose">✕ إغلاق</button></div><div class="dl-bd">' +
      '<div class="dl-sum">' + (card.summary || []).map(function (s) { return '<div><small>' + esc(s.label) + '</small>' + val(s.value) + '</div>'; }).join('') + '</div>' +
      lines + (links ? '<div class="dl-sec">🔗 المستندات المرتبطة</div>' + links : '') +
      '<div class="dl-sec">🕘 سجل النشاط</div><div id="dlAudit">' + (audit === undefined ? '<div class="dl-empty">جارٍ التحميل…</div>' : auditHtml(audit)) + '</div></div></div></div>';
    document.body.insertAdjacentHTML('beforeend', h);
    $('dlClose').onclick = close;
    $('dlOverlay').addEventListener('mousedown', function (e) { if (e.target.id === 'dlOverlay') close(); });
    if ($('dlBack')) $('dlBack').onclick = function () { stack.pop(); var p = stack.pop(); if (p) open(p[0], p[1]); };
    if ($('dlOpen')) $('dlOpen').onclick = function () { var fn = window[hasOpen]; close(); if (card.type === 'purchase_invoice') fn(card.ref, { autoPrint: false }); else fn(card.ref); };
  }

  async function card(type, ref) {
    stack.push([type, ref]);
    try {
      var c = await api('GET', '/api/doc-links/' + type + '/' + encodeURIComponent(ref));
      render(c, undefined);
      var a = await api('GET', '/api/audit/' + (type === 'journal_entry' ? 'journal_entry' : type) + '/' + encodeURIComponent(ref)).catch(function () { return []; });
      var box = $('dlAudit'); if (box) box.innerHTML = auditHtml(a);
    } catch (e) { stack.pop(); alert('تعذّر فتح المستند: ' + (e && e.message || e)); }
  }

  function open(type, ref) {
    if (!T[type]) return;
    if (type === 'purchase_invoice' && typeof window.openPinvPrintTab === 'function' && (window.invoices || []).some(function (i) { return i.inv_number === ref; })) { close(); window.openPinvPrintTab(ref, { autoPrint: false }); return; }
    return card(type, ref);
  }

  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a.doclink'); if (!a) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;      // فتح في تبويب جديد (الرابط المباشر يعمل)
    e.preventDefault(); open(a.dataset.doc, a.dataset.ref);
  });

  function route() {
    var m = /^#\/doc\/([a-z_]+)\/(.+)$/.exec(location.hash || ''); if (!m) return;
    var type = m[1], ref = decodeURIComponent(m[2]);
    if (!localStorage.getItem('legend_token')) return;
    var go = function () { open(type, ref); try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { } };
    if (window.__erpLoading) document.addEventListener('erp:loaded', go, { once: true }); else go();
  }
  window.addEventListener('hashchange', route);
  if (document.readyState === 'complete') setTimeout(route, 600); else window.addEventListener('load', function () { setTimeout(route, 900); });

  window.DocLinks = { css: css, money: money, href: href, link: link, open: open, card: card, auditHtml: auditHtml, fmtTime: fmtTime };
})();
