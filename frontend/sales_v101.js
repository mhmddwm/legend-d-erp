/* v101 — تطوير شاشة المبيعات:
   رقم فاتورة يدوي • حالات خاصة (وسوم) • تلميحات الأسعار (أدنى سعر / آخر سعر للعميل / آخر سعر عام) •
   معاينة قبل الحفظ • ملاحظات تُنسخ من دورة المبيعات • الربح (بصلاحية «أرباح المبيعات») • تقريب الإجمالي */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (n) { return (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var sel = [];                       // الحالات الخاصة المختارة في النموذج
  var hints = {};                     // كاش تلميحات الأسعار: item|customer
  var profitOK = false;               // يُحدَّد من استجابة الخادم

  function css() {
    if ($('v101Css')) return; var s = document.createElement('style'); s.id = 'v101Css';
    s.textContent = '.sc-dd{position:relative}.sc-btn{width:100%;min-height:38px;display:flex;align-items:center;gap:4px;flex-wrap:wrap;text-align:right;background:#fff;border:1px solid #d5dde8;border-radius:8px;padding:4px 10px;font:inherit;cursor:pointer}.sc-btn .si-badge{margin:0}.sc-car{margin-inline-start:auto;color:#667}.sc-pop{position:absolute;z-index:50;inset-inline:0;top:100%;margin-top:2px;background:#fff;border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 8px 24px rgba(15,39,68,.18);max-height:260px;overflow:auto}.sc-pop[hidden]{display:none}.sc-it{display:flex;align-items:center;gap:7px;padding:8px 12px;cursor:pointer;font-size:13px}.sc-it:hover{background:#f3f7fc}.sc-it.on{background:#fff8e6}.sc-dot{width:11px;height:11px;border-radius:50%;display:inline-block}.sc-add{padding:9px 12px;border-top:1px solid #e3e9f1;color:#1d4a85;font-weight:600;cursor:pointer;position:sticky;bottom:0;background:#fff}.sc-add:hover{background:#f3f7fc}' +
      '.si-cases{display:flex;flex-wrap:wrap;gap:6px}.si-case{border:1px solid #cbd5e1;background:#fff;border-radius:16px;padding:3px 11px;font:inherit;font-size:12.5px;cursor:pointer}.si-case.on{background:#fff4dc;border-color:#e8b84a;color:#7a5200;font-weight:700}' +
      '.si-h{font-size:11.5px;color:#64748b;margin-top:3px;line-height:1.7}.si-h a{color:#1d4a85;cursor:pointer;text-decoration:underline;margin-inline-end:6px}.si-h .w{color:#c62828;font-weight:700}.si-h .pf{color:#2e7d32;font-weight:700}' +
      '.si-badge{display:inline-block;background:#fff4dc;color:#7a5200;border:1px solid #f1d79a;border-radius:10px;padding:0 7px;font-size:11px;margin-inline-start:4px}' +
      '#siPrevBtn{margin-inline-start:8px}.v101-mod{position:fixed;inset:0;background:rgba(15,39,68,.55);z-index:9999;display:flex;align-items:center;justify-content:center}.v101-mod .bx{background:#fff;border-radius:12px;width:min(900px,96vw);height:92vh;display:flex;flex-direction:column;overflow:hidden}.v101-mod .hd{display:flex;justify-content:space-between;align-items:center;padding:10px 16px;border-bottom:1px solid #e3e9f1}.v101-mod iframe{flex:1;border:0;background:#eef1f5}';
    document.head.appendChild(s);
  }
  function settings() { return (window.SalesSettings && SalesSettings.get && SalesSettings.get()) || {}; }
  function isEdit() { return !!window.__siEditing; }

  /* ---------- الحالات الخاصة ---------- */
  var ddOpen = false, PALX = ['#e11d48', '#f97316', '#eab308', '#16a34a', '#0ea5e9', '#6366f1', '#a855f7', '#64748b'];
  function badgeOf(x) { return (window.SalesSettings && SalesSettings.badge) ? SalesSettings.badge(x) : '<span class="si-badge">' + esc(x) + '</span>'; }
  function renderCases() {
    var box = $('siCases'); if (!box) return;
    var all = (settings().specialCases || []).slice(); sel.forEach(function (x) { if (all.indexOf(x) < 0) all.push(x); });
    var st = settings().specialCaseStyles || {};
    box.innerHTML = '<div class="sc-dd"><button type="button" class="sc-btn">' + (sel.length ? sel.map(badgeOf).join('') : '<span style="color:#889">اختر الحالة الخاصة…</span>') + '<i class="sc-car">▾</i></button>' +
      '<div class="sc-pop"' + (ddOpen ? '' : ' hidden') + '>' + (all.length ? all.map(function (x) {
        var s1 = st[x] || {}, on = sel.indexOf(x) >= 0;
        return '<label class="sc-it' + (on ? ' on' : '') + '" data-c="' + esc(x) + '"><input type="checkbox"' + (on ? ' checked' : '') + '> <span class="sc-dot" style="background:' + (s1.color || '#b45309') + '"></span> ' + (s1.icon ? esc(s1.icon) + ' ' : '') + esc(x) + '</label>';
      }).join('') : '<div style="padding:8px;color:#889;font-size:12px">لا توجد حالات بعد.</div>') +
      '<div class="sc-add" role="button">➕ إضافة حالة جديدة</div></div></div>';
  }
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t.closest) return;
    var cont = t.closest('#siCases');
    if (!cont) { if (ddOpen) { ddOpen = false; var p = document.querySelector('#siCases .sc-pop'); if (p) p.hidden = true; } return; }
    if (t.closest('.sc-btn')) { ddOpen = !ddOpen; var pp = cont.querySelector('.sc-pop'); if (pp) pp.hidden = !ddOpen; return; }
    var it = t.closest('.sc-it');
    if (it) { e.preventDefault(); var c = it.dataset.c, k = sel.indexOf(c); if (k >= 0) sel.splice(k, 1); else sel.push(c); renderCases(); return; }
    if (t.closest('.sc-add')) {
      var nm = (prompt('اسم الحالة الجديدة:') || '').trim().slice(0, 30); if (!nm) return;
      var cur = (settings().specialCases || []).slice(); if (cur.indexOf(nm) >= 0) { if (sel.indexOf(nm) < 0) sel.push(nm); renderCases(); return; }
      var styles = Object.assign({}, settings().specialCaseStyles || {}); styles[nm] = { color: PALX[cur.length % PALX.length], icon: '', shape: 'pill' };
      api('PUT', '/api/app-settings/sales', { settings: { specialCases: cur.concat(nm), specialCaseStyles: styles } })
        .then(function () { sel.push(nm); return window.SalesSettings && SalesSettings.reload ? SalesSettings.reload() : null; })
        .then(function () { renderCases(); }).catch(function (er) { alert(er.message || 'تعذّرت إضافة الحالة (يلزم صلاحية تعديل إعدادات المبيعات)'); });
    }
  });

  /* ---------- تلميحات الأسعار على الأسطر ---------- */
  function custCode() { return ($('siCustomer') || {}).value || ''; }
  function fetchHint(code) {
    var k = code + '|' + custCode(); if (hints[k]) return Promise.resolve(hints[k]);
    return api('GET', '/api/sales-invoices/price-hints?item_code=' + encodeURIComponent(code) + (custCode() ? '&customer_code=' + encodeURIComponent(custCode()) : ''))
      .then(function (h) { hints[k] = h; if (h.profit_visible) profitOK = true; return h; }).catch(function () { return null; });
  }
  function hintHtml(l, h) {
    var it = (items || []).find(function (i) { return i.code === l.itemCode; }); if (!it || !h) return '';
    var f = (typeof getItemUnitFactor === 'function' ? getItemUnitFactor(it, l.unit) : 1) || 1, parts = [];
    var pr = function (x) { return money(x * f); };
    if (h.min_price != null) parts.push('أدنى سعر: <b>' + pr(h.min_price) + '</b>');
    if (h.last_customer) parts.push('آخر سعر للعميل: <a data-set="' + (h.last_customer.price * f) + '" data-l="' + l.id + '">' + pr(h.last_customer.price) + '</a><small>(' + esc(h.last_customer.date) + ')</small>');
    if (h.last_any) parts.push('آخر سعر عام: <a data-set="' + (h.last_any.price * f) + '" data-l="' + l.id + '">' + pr(h.last_any.price) + '</a>');
    var out = parts.join(' · ');
    if (h.min_price != null && Number(l.price) > 0 && Number(l.price) < h.min_price * f - 0.0001) out += '<div class="w">⚠️ السعر أقل من الحد الأدنى (' + pr(h.min_price) + ')</div>';
    if (h.profit_visible && h.avg_cost != null && Number(l.price) > 0) {
      var cost = h.avg_cost * f, pf = Number(l.price) - cost, pc = Number(l.price) ? pf / Number(l.price) * 100 : 0;
      out += '<div class="' + (pf < 0 ? 'w' : 'pf') + '">' + (pf < 0 ? '⚠️ بيع بخسارة: ' : 'ربح الوحدة: ') + money(pf) + ' (' + pc.toFixed(1) + '%)</div>';
    }
    return out;
  }
  function paintHints() {
    var body = $('siLinesBody'); if (!body) return;
    [].forEach.call(body.querySelectorAll('tr'), function (tr, i) {
      var l = ((typeof siLines!=="undefined"?siLines:[]) || [])[i]; if (!l || !l.itemCode) { var o = tr.querySelector('.si-h'); if (o) o.remove(); return; }
      var td = tr.querySelectorAll('td')[4]; if (!td) return;
      var d = td.querySelector('.si-h'); if (!d) { d = document.createElement('div'); d.className = 'si-h'; td.appendChild(d); }
      var k = l.itemCode + '|' + custCode();
      if (hints[k]) d.innerHTML = hintHtml(l, hints[k]);
      else fetchHint(l.itemCode).then(function (h) { var dd = d.isConnected ? d : null; if (dd && h) dd.innerHTML = hintHtml(l, h); try { profitPart(); } catch (e) { } });
    });
    profitPart();
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('.si-h a[data-set]'); if (!a) return;
    onSiLineChange(parseInt(a.dataset.l, 10), 'price', String(+(+a.dataset.set).toFixed(4)));
  });

  /* ---------- التقريب والربح في الإجماليات ---------- */
  function roundTotal(t) {
    var s = settings(), m = s.roundMode || 'none', st = Number(s.roundStep) || 0.05; if (m === 'none') return t;
    var q = t / st, r = m === 'up' ? Math.ceil(+q.toFixed(9)) : (m === 'down' ? Math.floor(+q.toFixed(9)) : Math.floor(q + 0.5));
    return +(r * st).toFixed(2);
  }
  function totalsExtra() { roundPart(); profitPart(); }
  function roundPart() {
    var tot = $('siTotal'), box = tot && tot.closest('.totals-box'); if (!box) return;
    var cur = Number(String(tot.textContent).replace(/[^\d.\-]/g, '')) || 0;
    if (tot.dataset.out && tot.textContent === tot.dataset.out) cur = Number(tot.dataset.raw);   // سبق تقريبها (تفادي التطبيق المزدوج)
    var r = roundTotal(cur), adj = +(r - cur).toFixed(2), row = $('siRoundRow');
        if (Math.abs(adj) >= 0.005) {
      if (!row) { row = document.createElement('div'); row.className = 'row'; row.id = 'siRoundRow'; row.innerHTML = '<span>فرق التقريب</span><span id="siRoundAmt"></span>'; tot.parentNode.parentNode.insertBefore(row, tot.parentNode); }
      $('siRoundAmt').textContent = (adj > 0 ? '+' : '') + money(adj); tot.textContent = money(r); tot.dataset.raw = cur; tot.dataset.out = tot.textContent;
    } else { if (row) row.remove(); delete tot.dataset.out; }
  }
  function profitPart() {
    var tot = $('siTotal'), box = tot && tot.closest('.totals-box'); if (!box) return;
    var pr = $('siProfitRow');
    if (profitOK) {
      var sub = Number(String(($('siSubtotal') || {}).textContent).replace(/[^\d.\-]/g, '')) || 0, cost = 0, ok = true;
      if (($('siDeliveryNote') || {}).value) ok = false;
      ((typeof siLines!=="undefined"?siLines:[]) || []).forEach(function (l) { if (!l.itemCode) return; var h = hints[l.itemCode + '|' + custCode()], it = (items || []).find(function (i) { return i.code === l.itemCode; }); if (!h || h.avg_cost == null) { ok = false; return; } cost += h.avg_cost * l.qty * ((typeof getItemUnitFactor === 'function' ? getItemUnitFactor(it, l.unit) : 1) || 1); });
      if (ok) {
        var p = sub - cost; if (!pr) { pr = document.createElement('div'); pr.className = 'row'; pr.id = 'siProfitRow'; pr.style.cssText = 'color:#2e7d32;font-weight:700'; box.appendChild(pr); }
        pr.style.color = p < 0 ? '#c62828' : '#2e7d32'; pr.innerHTML = '<span>الربح التقديري' + (p < 0 ? ' (خسارة)' : '') + '</span><span>' + money(p) + (sub ? ' (' + (p / sub * 100).toFixed(1) + '%)' : '') + '</span>';
      } else if (pr) pr.remove();
    } else if (pr) pr.remove();
  }

  /* ---------- المعاينة قبل الحفظ ---------- */
  async function preview() {
    var err = $('siErr'); err.textContent = '';
    if (!window.PrintEngine) { err.textContent = 'محرك الطباعة غير محمّل'; return; }
    var cust = custCode(), dnNo = ($('siDeliveryNote') || {}).value || '';
    if (!cust) { err.textContent = 'اختر العميل أولاً لعرض المعاينة'; return; }
    var tax = ($('siTaxType') || {}).value || '', method = ($('siTaxCalcMethod') || {}).value || 'exclusive', lines = [], lt = 0, ex = 0;
    if (dnNo) {
      var dn = (deliveryNotes || []).find(function (x) { return x.dn_number === dnNo; }); if (!dn) return;
      (dn.lines || []).forEach(function (l) { lines.push({ item_id: l.item_id, qty: l.qty, unit_price: l.unit_price, unit_cost: 0, tax_exempt: false, description: l.description }); lt += l.qty * l.unit_price; });
    } else {
      ((typeof siLines!=="undefined"?siLines:[]) || []).filter(function (l) { return (l.itemCode || (l.free && l.description)) && l.qty > 0; }).forEach(function (l) {
        var SD = window.SalesDisc, fn = SD && SD.on() ? SD.netOf(l) : l.qty * l.price;
        if (l.free) { var ex0 = !!(l.exempt && tax); lines.push({ item_id: 0, description: l.description, revenue_account_code: l.revAcc || null, qty: l.qty, unit_price: fn / l.qty, unit_cost: 0, tax_exempt: ex0, unit_factor: 1 }); lt += fn; if (ex0) ex += fn; return; }
        var it = (items || []).find(function (i) { return i.code === l.itemCode; }) || {}, f = (typeof getItemUnitFactor === 'function' ? getItemUnitFactor(it, l.unit) : 1) || 1, exm = !!(l.exempt && tax);
        lines.push({ item_id: it.id, qty: l.qty * f, unit_price: fn / (l.qty * f), unit_cost: 0, tax_exempt: exm, unit_name: l.unit || null, unit_factor: f }); lt += fn; if (exm) ex += fn;
      });
    }
    if (!lines.length) { err.textContent = 'أضف صنفاً واحداً على الأقل لعرض المعاينة'; return; }
    if (window.SalesCharges) lt += SalesCharges.inside();
    var r0 = (typeof pinvTaxPreview === 'function') ? pinvTaxPreview(lt - ex, tax, method) : { subtotal: lt - ex, tax: 0, total: lt - ex };
    var sub = r0.subtotal + ex, tot = r0.total + ex, rt = roundTotal(tot);
    var due = new Date(($('siDate') || {}).value || Date.now()); due.setDate(due.getDate() + (parseInt(($('siTerms') || {}).value, 10) || 0));
    var inv = { inv_number: (($('siManualNo') || {}).value || '').trim() || (isEdit() ? window.__siEditing : 'معاينة'), inv_date: ($('siDate') || {}).value, customer_code: cust, customer_ref_number: ($('siCustomerRef') || {}).value || null,
      delivery_number: dnNo || null, subtotal: sub, tax_amount: r0.tax, total: rt, status: 'posted', payment_terms_days: parseInt(($('siTerms') || {}).value, 10) || 0, notes: ($('siNotes') || {}).value || '', lines: lines, discount_total: (window.SalesDisc && SalesDisc.on() ? SalesDisc.calc().discTotal : 0), charges: (window.SalesCharges ? SalesCharges.state().filter(function (r) { return +r.amount > 0; }).map(function (r) { var t = ((settings().chargeTypes || []).find(function (x) { return x.code === r.type; })) || {}; return { name: t.name || '', mode: t.mode || 'inside', amount: +r.amount }; }) : []), outside_charges_total: (window.SalesCharges ? SalesCharges.outside() : 0), created_at: new Date().toISOString(), tax_type_code: tax || null, due_date: due.toISOString().slice(0, 10) };
    try {
      var T = PrintEngine.TYPES.sales_invoice, model = T.build(inv), co = await PrintEngine.company(), cfg; await PrintEngine.store && PrintEngine.templatesFor;
      try { await api('GET', '/api/app-settings/print-templates').then(function (x) { PrintEngine.store.templates = x.templates || []; PrintEngine.store.loaded = true; }); } catch (e) { }
      var d = PrintEngine.pickDefault('sales_invoice'); cfg = PrintEngine.mergeCfg('sales_invoice', d ? d.cfg : PrintEngine.defaultCfg('sales_invoice'));
      model.number = inv.inv_number; model.qrOn = false;
      var html = PrintEngine.render(model, cfg, co);
      var m = document.createElement('div'); m.className = 'v101-mod';
      m.innerHTML = '<div class="bx"><div class="hd"><b>👁️ معاينة الفاتورة قبل الحفظ (غير محفوظة بعد)</b><span><button class="btn secondary" id="v101PrevSave">✔ حفظ الآن</button> <button class="btn secondary" id="v101PrevClose">إغلاق</button></span></div><iframe></iframe></div>';
      document.body.appendChild(m); m.querySelector('iframe').srcdoc = html;
      m.querySelector('#v101PrevClose').onclick = function () { m.remove(); };
      m.querySelector('#v101PrevSave').onclick = function () { m.remove(); submitSalesInvoice(); };
      m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
    } catch (e) { err.textContent = 'تعذّرت المعاينة: ' + (e && e.message || e); }
  }

  /* ---------- ربط بنموذج الفاتورة ---------- */
  function reset() { sel = []; var m = $('siManualNo'); if (m) { m.value = ''; m.disabled = false; } var n = $('siNotes'); if (n) n.value = ''; renderCases(); }
  function injectBtn() {
    var submit = document.querySelector('#siNewFormBox button[onclick="submitSalesInvoice()"]');
    if (submit && !$('siPrevBtn')) { var b = document.createElement('button'); b.type = 'button'; b.className = 'btn secondary'; b.id = 'siPrevBtn'; b.textContent = '👁️ معاينة'; b.onclick = preview; submit.after(b); }
  }
  function wrapAll() {
    var t = window.toggleSalesInvoiceNewForm;
    if (typeof t === 'function' && !t.__v101) {
      var w = function (f) { var was = ($('siNewFormBox') || {}).style ? $('siNewFormBox').style.display : ''; var r = t.apply(this, arguments); var open = $('siNewFormBox') && $('siNewFormBox').style.display !== 'none';
        if (open && !isEdit() && (was === 'none' || !was)) reset(); if (!open) reset(); renderCases(); injectBtn(); setTimeout(paintHints, 30); return r; };
      w.__v101 = true; window.toggleSalesInvoiceNewForm = w; try { toggleSalesInvoiceNewForm = w; } catch (e) { }
    }
    var rl = window.renderSiLines || (typeof renderSiLines === 'function' ? renderSiLines : null);
    if (typeof rl === 'function' && !rl.__v101) {
      var w2 = function () { var r = rl.apply(this, arguments); try { paintHints(); } catch (e) { } return r; };
      w2.__v101 = true; w2.__se = rl.__se; window.renderSiLines = w2; try { renderSiLines = w2; } catch (e) { }
    }
    var rc = window.recalcSiTotals;
    if (typeof rc === 'function' && !rc.__v101 && !window.__v101rc) {
      window.__v101rc = true;
      var w3 = function () { var r = rc.apply(this, arguments); try { totalsExtra(); } catch (e) { } return r; };
      w3.__v101 = true; window.recalcSiTotals = w3; try { recalcSiTotals = w3; } catch (e) { }
    }
    var dc = window.onSiDeliveryChange;
    if (typeof dc === 'function' && !dc.__v101) {
      var w4 = function () { var r = dc.apply(this, arguments); var no = ($('siDeliveryNote') || {}).value, n = $('siNotes');
        if (no && n && !n.value.trim()) { var dn = (deliveryNotes || []).find(function (x) { return x.dn_number === no; }); if (dn && dn.notes) n.value = dn.notes; } return r; };
      w4.__v101 = true; window.onSiDeliveryChange = w4; try { onSiDeliveryChange = w4; } catch (e) { }
    }
    var cc = window.onSiCustomerChange;
    if (typeof cc === 'function' && !cc.__v101) { var w5 = function () { var r = cc.apply(this, arguments); try { paintHints(); } catch (e) { } return r; }; w5.__v101 = true; window.onSiCustomerChange = w5; try { onSiCustomerChange = w5; } catch (e) { } }
  }
  /* عند التعديل: تعبئة الرقم والحالات والملاحظات */
  function fillForEdit(inv) { sel = (inv.special_cases || []).slice(); var m = $('siManualNo'); if (m) { m.value = inv.inv_number; m.disabled = true; } var n = $('siNotes'); if (n) n.value = inv.notes || ''; renderCases(); }

  function boot() { css(); wrapAll(); injectBtn(); renderCases(); if (window.SalesSettings && SalesSettings.load) { SalesSettings.load().then(function () { renderCases(); }).catch(function () { }); } }
  document.addEventListener('erp:loaded', function () { setTimeout(boot, 80); });
  if (document.readyState !== 'loading') setTimeout(boot, 300); else document.addEventListener('DOMContentLoaded', function () { setTimeout(boot, 300); });
  window.SalesV101 = { roundPart: roundPart, cases: function () { return sel.slice(); }, fillForEdit: fillForEdit, roundTotal: roundTotal, preview: preview, setProfit: function (v) { profitOK = !!v; } };
})();
