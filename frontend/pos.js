/* =====================================================================
   LEGEND D ERP — نقاط البيع (الكاشير)
   • بدء الجلسة  = شاشة الكاشير (بحث بالباركود/كود الكاشير/الكود/الاسم، سلة، وحدات متعددة، دفع، إيصال)
   • الجلسات      = قائمة الجلسات + الإغلاق بجرد النقدية + إعادة طباعة الإيصالات
   • الإعدادات    = حسابات الصندوق/الشبكة/التحويل، الضريبة، المستودع
   كل الأسعار والتحويل بين الوحدات يحسبها الخادم؛ الواجهة للعرض والإدخال فقط.
   ===================================================================== */
(function () {
  'use strict';
  if (window.Pos) return;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var fmt = function (n) { return (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var qfmt = function (n) { return (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 3 }); };
  var norm = function (s) { return String(s == null ? '' : s).toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').trim(); };
  var METHODS = { cash: 'نقدي', card: 'شبكة / بطاقة', transfer: 'تحويل بنكي' };

  var S = { catalog: [], byKey: {}, loaded: false, session: null, cfg: null, cart: [], results: [], hi: 0, q: '', busy: false, lastSale: null };

  /* ------------------------------------------------------------ CSS */
  function css() {
    if ($('posCss')) return;
    var s = document.createElement('style'); s.id = 'posCss';
    s.textContent = [
      '.pos-wrap{direction:rtl}.pos-top{display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#12304f;color:#fff;border-radius:14px;padding:10px 16px;margin-bottom:12px}',
      '.pos-top b{font-size:15px}.pos-top .sp{flex:1}.pos-top .tag{background:rgba(255,255,255,.14);border-radius:999px;padding:3px 12px;font-size:12px}',
      '.pos-top button{background:rgba(255,255,255,.14);color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:10px;padding:6px 12px;cursor:pointer;font-family:inherit}',
      '.pos-top button:hover{background:rgba(255,255,255,.25)}',
      '.pos-grid{display:grid;grid-template-columns:minmax(0,1fr) 470px;gap:14px;align-items:start}',
      '@media(max-width:1100px){.pos-grid{grid-template-columns:1fr}}',
      '.pos-card{background:#fff;border:1px solid #e2e8f0;border-radius:16px;box-shadow:0 6px 18px rgba(15,35,60,.06);padding:14px}',
      '.pos-search{width:100%;font-size:20px;padding:14px 16px;border:2px solid #1d4ed8;border-radius:14px;outline:none;box-sizing:border-box;font-family:inherit}',
      '.pos-search:focus{box-shadow:0 0 0 4px rgba(29,78,216,.15)}',
      '.pos-hint{color:#64748b;font-size:12px;margin:6px 2px 10px}',
      '.pos-res{display:flex;flex-direction:column;gap:8px;max-height:calc(100vh - 330px);overflow:auto}',
      '.pos-item{border:1px solid #e2e8f0;border-radius:12px;padding:10px 12px;background:#fff}.pos-item.hi{border-color:#1d4ed8;background:#eff6ff}',
      '.pos-item .nm{font-weight:800;color:#12304f;font-size:15px}.pos-item .mt{color:#64748b;font-size:12px;margin:2px 0 8px;display:flex;gap:12px;flex-wrap:wrap}',
      '.pos-chips{display:flex;gap:8px;flex-wrap:wrap}',
      '.pos-chip{border:1px solid #1d4ed8;color:#1d4ed8;background:#fff;border-radius:10px;padding:7px 14px;cursor:pointer;font-family:inherit;font-size:14px;line-height:1.3}',
      '.pos-chip:hover{background:#1d4ed8;color:#fff}.pos-chip small{display:block;opacity:.8;font-size:11px}',
      '.pos-chip.base{border-color:#16a34a;color:#166534}.pos-chip.base:hover{background:#16a34a;color:#fff}',
      '.pos-cart{width:100%;border-collapse:collapse;font-size:13px}.pos-cart th{background:#eef4fb;color:#17395f;padding:7px 6px;text-align:right;font-size:12px}',
      '.pos-cart td{padding:6px;border-bottom:1px solid #eef2f7;vertical-align:middle}',
      '.pos-cart select,.pos-cart input{font-family:inherit;border:1px solid #cbd5e1;border-radius:8px;padding:5px 6px;font-size:13px}',
      '.pos-cart input.q{width:62px;text-align:center}.pos-cart .x{border:none;background:none;color:#dc2626;font-size:18px;cursor:pointer}',
      '.pos-cart .stk{color:#dc2626;font-size:11px}',
      '.pos-tot{margin-top:10px;border-top:2px dashed #cbd5e1;padding-top:10px}.pos-tot .r{display:flex;justify-content:space-between;padding:3px 0;color:#475569}',
      '.pos-tot .g{font-size:26px;font-weight:900;color:#12304f}.pos-pay{width:100%;margin-top:10px;background:#16a34a;color:#fff;border:none;border-radius:14px;padding:15px;font-size:20px;font-weight:800;cursor:pointer;font-family:inherit}',
      '.pos-pay:disabled{background:#94a3b8;cursor:not-allowed}.pos-sub{display:flex;gap:8px;margin-top:8px}.pos-sub button{flex:1}',
      '.pos-btn{background:#fff;border:1px solid #cbd5e1;border-radius:10px;padding:9px 12px;cursor:pointer;font-family:inherit}.pos-btn:hover{background:#f1f5f9}',
      '.pos-btn.pri{background:#1d4ed8;color:#fff;border-color:#1d4ed8}.pos-btn.dan{color:#dc2626;border-color:#fecaca}',
      '.pos-mask{position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px}',
      '.pos-modal{background:#fff;border-radius:18px;width:100%;max-width:520px;max-height:92vh;overflow:auto;padding:20px;direction:rtl;box-shadow:0 30px 80px rgba(0,0,0,.35)}',
      '.pos-modal h3{margin:0 0 12px;color:#12304f}.pos-f{display:flex;align-items:center;gap:10px;margin:8px 0}.pos-f label{width:120px;color:#334155;font-weight:700}',
      '.pos-f input{flex:1;font-size:18px;padding:9px 12px;border:1px solid #cbd5e1;border-radius:10px;font-family:inherit;text-align:left}',
      '.pos-sum{background:#f8fafc;border-radius:12px;padding:10px 14px;margin:10px 0}.pos-sum .r{display:flex;justify-content:space-between;padding:3px 0}',
      '.pos-sum .big{font-size:22px;font-weight:900}.pos-ok{color:#166534}.pos-bad{color:#b91c1c}',
      '.pos-err{background:#fef2f2;border:1px solid #fecaca;color:#991b1b;border-radius:10px;padding:9px 12px;margin:8px 0;font-size:13px}',
      '.pos-empty{padding:34px;text-align:center;color:#94a3b8}',
      '.pos-tbl{width:100%;border-collapse:collapse;font-size:13px}.pos-tbl th{background:#eef4fb;color:#17395f;padding:8px;text-align:right}.pos-tbl td{padding:7px 8px;border-bottom:1px solid #eef2f7;font-variant-numeric:tabular-nums}',
      '.pos-badge{border-radius:999px;padding:2px 10px;font-size:12px;font-weight:700}.pos-badge.open{background:#dcfce7;color:#166534}.pos-badge.closed{background:#e2e8f0;color:#475569}',
      '.pos-form{max-width:560px}.pos-form .pos-f label{width:170px}.pos-form select,.pos-form input{flex:1;padding:9px 10px;border:1px solid #cbd5e1;border-radius:10px;font-family:inherit;font-size:14px;text-align:right}',
      '.rcpt{font-family:monospace;direction:rtl;width:300px;margin:0 auto;font-size:12px;color:#000}.rcpt h4{text-align:center;margin:4px 0}',
      '.rcpt table{width:100%;border-collapse:collapse}.rcpt td{padding:2px 0;vertical-align:top}.rcpt .l{border-top:1px dashed #000;margin:6px 0}'
    ].join('');
    document.head.appendChild(s);
  }

  /* ------------------------------------------------------------ بيانات */
  async function loadCatalog(force) {
    if (S.loaded && !force) return;
    var list = await window.api('GET', '/api/pos/catalog');
    S.catalog = list.map(function (it) {
      it._blob = norm([it.name, it.name_en, it.code, it.barcode, it.cashier_code].join(' '));
      it._keys = [it.barcode, it.cashier_code, it.code].filter(Boolean).map(norm);
      return it;
    });
    S.byKey = {};
    S.catalog.forEach(function (it) { it._keys.forEach(function (k) { if (!S.byKey[k]) S.byKey[k] = it; }); });
    S.loaded = true;
  }
  async function loadAll() {
    S.cfg = await window.api('GET', '/api/pos/settings');
    S.session = await window.api('GET', '/api/pos/sessions/current');
  }
  function taxInfo() {
    var st = (S.cfg && S.cfg.settings) || {}, t = (S.cfg && S.cfg.tax_types || []).find(function (x) { return x.code === st.tax_type; });
    return { rate: t ? Number(t.rate) : 0, method: st.tax_method || 'inclusive', name: t ? t.name : '' };
  }
  function search(q) {
    var n = norm(q); if (!n) return [];
    var exact = S.byKey[n]; if (exact) return [exact];
    var toks = n.split(/\s+/);
    var out = [];
    for (var i = 0; i < S.catalog.length && out.length < 40; i++) {
      var it = S.catalog[i], ok = true;
      for (var j = 0; j < toks.length; j++) if (it._blob.indexOf(toks[j]) < 0) { ok = false; break; }
      if (ok) out.push(it);
    }
    return out;
  }

  /* ------------------------------------------------------------ السلة */
  function addToCart(it, unitIdx, qty) {
    unitIdx = unitIdx || 0; qty = qty || 1;
    var ex = S.cart.find(function (l) { return l.code === it.code && l.u === unitIdx; });
    if (ex) ex.qty += qty; else S.cart.push({ code: it.code, u: unitIdx, qty: qty });
    renderCart();
  }
  function lineItem(l) { return S.catalog.find(function (c) { return c.code === l.code; }); }
  function totals() {
    var sum = 0;
    S.cart.forEach(function (l) { var it = lineItem(l); if (it) sum += l.qty * it.units[l.u].price; });
    sum = Math.round(sum * 100) / 100;
    var t = taxInfo(), sub = sum, tax = 0, total = sum;
    if (t.rate) {
      if (t.method === 'inclusive') { sub = Math.round(sum / (1 + t.rate / 100) * 100) / 100; tax = Math.round((sum - sub) * 100) / 100; total = sum; }
      else { tax = Math.round(sum * t.rate) / 100; total = Math.round((sum + tax) * 100) / 100; }
    }
    return { lines: sum, sub: sub, tax: tax, total: total, rate: t.rate };
  }

  /* ------------------------------------------------------------ شاشة الكاشير */
  function panel(id) { return $('panel-' + id); }

  async function openStart() {
    css();
    var p = panel('pos_start'); if (!p) return;
    p.innerHTML = '<div class="pos-empty">⏳ جارٍ التحميل…</div>';
    try { await loadAll(); } catch (e) { p.innerHTML = '<div class="pos-err">تعذر التحميل: ' + esc(e.message || e) + '</div>'; return; }
    if (!S.session) return renderOpenForm(p);
    try { await loadCatalog(true); } catch (e) { p.innerHTML = '<div class="pos-err">تعذر تحميل المنتجات: ' + esc(e.message || e) + '</div>'; return; }
    renderCashier(p);
  }

  function renderOpenForm(p) {
    var probs = (S.cfg.problems || []);
    p.innerHTML = '<div class="pos-wrap"><div class="pos-card pos-form"><h3>🏪 بدء جلسة كاشير</h3>' +
      (probs.length ? '<div class="pos-err">⚠ إعدادات نقاط البيع غير مكتملة:<br>' + probs.map(esc).join('<br>') + '<br><a href="#" onclick="activateTab(\'pos_settings\');return false">افتح إعدادات نقاط البيع</a></div>' : '') +
      '<div class="pos-f"><label>المستودع</label><select id="posOpWh">' + (S.cfg.warehouses || []).map(function (w) { return '<option value="' + w.id + '"' + (String(w.id) === String(S.cfg.settings.warehouse_id) ? ' selected' : '') + '>' + esc(w.name) + '</option>'; }).join('') + '</select></div>' +
      '<div class="pos-f"><label>العهدة الافتتاحية (نقداً)</label><input id="posOpCash" type="number" min="0" step="0.01" value="0"></div>' +
      '<div id="posOpErr"></div><button class="pos-btn pri" style="width:100%;padding:13px;font-size:16px" onclick="Pos.openSession()">▶ فتح الجلسة</button></div></div>';
  }
  async function openSession() {
    var err = $('posOpErr'); err.innerHTML = '';
    try {
      await window.api('POST', '/api/pos/sessions/open', { warehouse_id: parseInt($('posOpWh').value, 10), opening_cash: parseFloat($('posOpCash').value) || 0 });
      S.cart = []; await openStart();
    } catch (e) { err.innerHTML = '<div class="pos-err">' + esc(e.message || e) + '</div>'; }
  }

  function renderCashier(p) {
    var s = S.session;
    p.innerHTML = '<div class="pos-wrap">' +
      '<div class="pos-top"><b>🧾 ' + esc(s.code) + '</b><span class="tag">' + esc(s.warehouse_name) + '</span><span class="tag">الكاشير: ' + esc(s.opened_by) + '</span>' +
      '<span class="tag">مبيعات الجلسة: ' + fmt(s.sales_total) + ' (' + s.sales_count + ')</span><span class="sp"></span>' +
      '<button onclick="Pos.hold()">⏸ تعليق (F4)</button><button onclick="Pos.showHeld()">📂 المعلّقة</button><button onclick="Pos.closeDialog()">⏹ إغلاق الجلسة</button></div>' +
      '<div class="pos-grid"><div class="pos-card"><input id="posQ" class="pos-search" autocomplete="off" placeholder="🔍 امسح الباركود أو اكتب كود الكاشير / الكود / اسم المنتج…  (F2)">' +
      '<div class="pos-hint">Enter: إضافة المنتج المحدد بوحدته الأساسية — أو اضغط على الوحدة المطلوبة (حبة / شدة / كرتون…)</div><div id="posRes" class="pos-res"></div></div>' +
      '<div class="pos-card"><div id="posCart"></div></div></div></div>';
    var q = $('posQ');
    q.addEventListener('input', function () { S.q = q.value; S.results = search(q.value); S.hi = 0; renderResults(); });
    q.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); enterPressed(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); S.hi = Math.min(S.hi + 1, S.results.length - 1); renderResults(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); S.hi = Math.max(S.hi - 1, 0); renderResults(); }
    });
    renderResults(); renderCart(); q.focus();
  }
  function enterPressed() {
    var it = S.results[S.hi];
    if (!it) { if (S.q) toast('لا يوجد منتج بهذا الكود/الاسم', true); return; }
    addToCart(it, 0, 1); S.q = ''; S.results = []; $('posQ').value = ''; renderResults(); $('posQ').focus();
  }
  function toast(msg, bad) {
    var r = $('posRes'); if (!r) return;
    r.innerHTML = '<div class="' + (bad ? 'pos-err' : 'pos-empty') + '">' + esc(msg) + '</div>';
    setTimeout(function () { if (!S.q) renderResults(); }, 1800);
  }
  function renderResults() {
    var r = $('posRes'); if (!r) return;
    if (!S.q) { r.innerHTML = '<div class="pos-empty">ابدأ بمسح الباركود أو كتابة اسم المنتج</div>'; return; }
    if (!S.results.length) { r.innerHTML = '<div class="pos-empty">لا توجد نتائج لـ «' + esc(S.q) + '»</div>'; return; }
    r.innerHTML = S.results.map(function (it, i) {
      var ix = S.catalog.indexOf(it);
      return '<div class="pos-item' + (i === S.hi ? ' hi' : '') + '"><div class="nm">' + esc(it.name) + '</div><div class="mt"><span>الكود: ' + esc(it.code) + '</span>' +
        (it.barcode ? '<span>باركود: ' + esc(it.barcode) + '</span>' : '') + (it.cashier_code ? '<span>كاشير: <b>' + esc(it.cashier_code) + '</b></span>' : '') +
        '<span style="color:' + (it.qty > 0 ? '#166534' : '#dc2626') + '">المتاح: ' + qfmt(it.qty) + ' ' + esc(it.units[0].name) + '</span></div><div class="pos-chips">' +
        it.units.map(function (u, k) {
          return '<button class="pos-chip' + (u.is_base ? ' base' : '') + '" onclick="Pos.add(' + ix + ',' + k + ')" ' + (u.price > 0 ? '' : 'disabled title="لا يوجد سعر بيع"') + '>' + esc(u.name) +
            '<small>' + (u.price > 0 ? fmt(u.price) : 'بلا سعر') + (u.factor > 1 ? ' · ' + qfmt(u.factor) + ' ' + esc(it.units[0].name) : '') + '</small></button>';
        }).join('') + '</div></div>';
    }).join('');
  }

  function renderCart() {
    var c = $('posCart'); if (!c) return;
    var t = totals();
    var rows = S.cart.map(function (l, i) {
      var it = lineItem(l); if (!it) return '';
      var u = it.units[l.u], need = l.qty * u.factor;
      return '<tr><td><b>' + esc(it.name) + '</b>' + (need > it.qty ? '<div class="stk">⚠ المتاح ' + qfmt(it.qty) + ' ' + esc(it.units[0].name) + '</div>' : '') + '</td>' +
        '<td><select onchange="Pos.unit(' + i + ',this.value)">' + it.units.map(function (x, k) { return '<option value="' + k + '"' + (k === l.u ? ' selected' : '') + (x.price > 0 ? '' : ' disabled') + '>' + esc(x.name) + ' — ' + fmt(x.price) + '</option>'; }).join('') + '</select></td>' +
        '<td><input class="q" type="number" min="0.001" step="any" value="' + l.qty + '" onchange="Pos.qty(' + i + ',this.value)"></td>' +
        '<td style="font-weight:700">' + fmt(l.qty * u.price) + '</td><td><button class="x" title="حذف" onclick="Pos.del(' + i + ')">✕</button></td></tr>';
    }).join('');
    c.innerHTML = (S.cart.length ? '<table class="pos-cart"><thead><tr><th>المنتج</th><th>الوحدة</th><th>الكمية</th><th>الإجمالي</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>' : '<div class="pos-empty">السلة فارغة</div>') +
      '<div class="pos-tot">' + (t.rate ? '<div class="r"><span>قبل الضريبة</span><span>' + fmt(t.sub) + '</span></div><div class="r"><span>ضريبة ' + t.rate + '%</span><span>' + fmt(t.tax) + '</span></div>' : '') +
      '<div class="r g"><span>الإجمالي</span><span>' + fmt(t.total) + '</span></div></div>' +
      '<button class="pos-pay" ' + (S.cart.length ? '' : 'disabled') + ' onclick="Pos.payDialog()">💳 الدفع (F9)</button>' +
      '<div class="pos-sub"><button class="pos-btn dan" onclick="Pos.clear()">🗑 مسح السلة</button></div>';
  }

  /* ------------------------------------------------------------ نوافذ */
  function modal(html) {
    closeModal();
    var m = document.createElement('div'); m.className = 'pos-mask'; m.id = 'posMask';
    m.innerHTML = '<div class="pos-modal">' + html + '</div>';
    m.addEventListener('mousedown', function (e) { if (e.target === m && !m.dataset.lock) closeModal(); });
    document.body.appendChild(m); return m;
  }
  function closeModal() { var m = $('posMask'); if (m) m.remove(); var q = $('posQ'); if (q) q.focus(); }

  function payDialog() {
    if (!S.cart.length) return;
    var t = totals(), cfg = S.cfg.settings;
    var m = modal('<h3>💳 الدفع</h3><div class="pos-sum"><div class="r big"><span>المطلوب</span><span id="pTotal">' + fmt(t.total) + '</span></div></div>' +
      '<div class="pos-f"><label>نقدي</label><input id="pCash" type="number" min="0" step="0.01" inputmode="decimal"></div>' +
      (cfg.card_account ? '<div class="pos-f"><label>شبكة / بطاقة</label><input id="pCard" type="number" min="0" step="0.01"></div>' : '') +
      (cfg.transfer_account ? '<div class="pos-f"><label>تحويل بنكي</label><input id="pTr" type="number" min="0" step="0.01"></div>' : '') +
      '<div style="display:flex;gap:8px;margin:6px 0"><button class="pos-btn" onclick="Pos.fill(\'cash\')">المبلغ كاملاً نقداً</button>' + (cfg.card_account ? '<button class="pos-btn" onclick="Pos.fill(\'card\')">كاملاً شبكة</button>' : '') + '</div>' +
      '<div class="pos-sum"><div class="r"><span>المستلم</span><b id="pRec">0.00</b></div><div class="r"><span id="pLbl">المتبقي</span><b id="pRem" class="pos-bad">' + fmt(t.total) + '</b></div></div>' +
      '<div id="pErr"></div><div style="display:flex;gap:8px"><button class="pos-btn pri" id="pGo" style="flex:2;padding:13px;font-size:17px" disabled onclick="Pos.confirmPay()">✔ إتمام البيع</button><button class="pos-btn" style="flex:1" onclick="Pos.closeModal()">إلغاء</button></div>');
    ['pCash', 'pCard', 'pTr'].forEach(function (id) {
      var el = $(id); if (!el) return;
      el.addEventListener('input', recalcPay);
      el.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !$('pGo').disabled) confirmPay(); });
    });
    $('pCash').focus(); recalcPay();
  }
  function payVals() { var g = function (id) { var el = $(id); return el ? (parseFloat(el.value) || 0) : 0; }; return { cash: g('pCash'), card: g('pCard'), transfer: g('pTr') }; }
  function recalcPay() {
    var t = totals(), v = payVals(), rec = v.cash + v.card + v.transfer, diff = Math.round((rec - t.total) * 100) / 100;
    $('pRec').textContent = fmt(rec);
    var rem = $('pRem'), lbl = $('pLbl');
    if (diff >= 0) { lbl.textContent = 'الباقي للعميل'; rem.textContent = fmt(diff); rem.className = 'pos-ok'; }
    else { lbl.textContent = 'المتبقي'; rem.textContent = fmt(-diff); rem.className = 'pos-bad'; }
    var bad = diff < 0 || (v.card + v.transfer) > t.total + 0.001 || diff > v.cash + 0.001;
    $('pGo').disabled = bad;
  }
  function fill(method) {
    var t = totals(); ['pCash', 'pCard', 'pTr'].forEach(function (id) { var el = $(id); if (el) el.value = ''; });
    $(method === 'cash' ? 'pCash' : 'pCard').value = t.total.toFixed(2); recalcPay();
  }
  async function confirmPay() {
    if (S.busy) return; S.busy = true; $('pGo').disabled = true; $('pErr').innerHTML = '';
    var v = payVals(), payments = [];
    Object.keys(v).forEach(function (k) { if (v[k] > 0) payments.push({ method: k, amount: v[k] }); });
    var lines = S.cart.map(function (l) { var it = lineItem(l); return { item_code: it.code, unit_name: it.units[l.u].name, qty: l.qty }; });
    try {
      var sale = await window.api('POST', '/api/pos/sales', { session_id: S.session.id, lines: lines, payments: payments });
      S.cart = []; S.lastSale = sale; S.busy = false;
      S.session = await window.api('GET', '/api/pos/sessions/current');
      loadCatalog(true).catch(function () { });
      showReceipt(sale, true); var p = panel('pos_start'); if (p) renderCashier(p);
    } catch (e) { S.busy = false; $('pGo').disabled = false; $('pErr').innerHTML = '<div class="pos-err">' + esc(e.message || e) + '</div>'; }
  }

  function receiptHtml(sale) {
    var d = new Date(sale.created_at || Date.now());
    return '<div class="rcpt"><h4>LEGEND D</h4><div style="text-align:center">إيصال بيع ' + esc(sale.sale_no) + '</div><div style="text-align:center">' + d.toLocaleString('ar-EG') + '</div><div class="l"></div>' +
      '<table>' + sale.lines.map(function (l) { return '<tr><td colspan="3"><b>' + esc(l.name) + '</b></td></tr><tr><td>' + qfmt(l.qty) + ' ' + esc(l.unit_name) + ' × ' + fmt(l.unit_price) + '</td><td></td><td style="text-align:left">' + fmt(l.line_total) + '</td></tr>'; }).join('') + '</table><div class="l"></div>' +
      '<table>' + (sale.tax_amount ? '<tr><td>قبل الضريبة</td><td style="text-align:left">' + fmt(sale.subtotal) + '</td></tr><tr><td>الضريبة</td><td style="text-align:left">' + fmt(sale.tax_amount) + '</td></tr>' : '') +
      '<tr><td><b>الإجمالي</b></td><td style="text-align:left"><b>' + fmt(sale.total) + '</b></td></tr>' +
      sale.payments.map(function (p) { return '<tr><td>' + esc(p.label) + '</td><td style="text-align:left">' + fmt(p.received) + '</td></tr>'; }).join('') +
      (sale.change ? '<tr><td>الباقي</td><td style="text-align:left">' + fmt(sale.change) + '</td></tr>' : '') + '</table><div class="l"></div>' +
      '<div style="text-align:center">فاتورة ' + esc(sale.inv_number) + ' — ' + esc(sale.created_by || '') + '<br>شكراً لزيارتكم</div></div>';
  }
  function showReceipt(sale, afterSale) {
    var m = modal('<h3>' + (afterSale ? '✅ تمت عملية البيع' : 'إيصال') + '</h3>' + (afterSale && sale.change ? '<div class="pos-sum"><div class="r big"><span>الباقي للعميل</span><span class="pos-ok">' + fmt(sale.change) + '</span></div></div>' : '') +
      '<div style="border:1px dashed #cbd5e1;border-radius:10px;padding:10px;margin:10px 0;background:#fff">' + receiptHtml(sale) + '</div>' +
      '<div style="display:flex;gap:8px"><button class="pos-btn pri" style="flex:1" onclick="Pos.print()">🖨 طباعة</button><button class="pos-btn" style="flex:1" onclick="Pos.closeModal()">بيع جديد (Esc)</button></div>');
    S.lastSale = sale; return m;
  }
  function printReceipt() {
    var sale = S.lastSale; if (!sale) return;
    var f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden'; document.body.appendChild(f);
    var d = f.contentWindow.document; d.open();
    d.write('<html dir="rtl"><head><meta charset="utf-8"><style>body{margin:0}.rcpt{font-family:monospace;direction:rtl;width:72mm;margin:0 auto;font-size:12px;color:#000}.rcpt h4{text-align:center;margin:4px 0}.rcpt table{width:100%;border-collapse:collapse}.rcpt td{padding:2px 0;vertical-align:top}.rcpt .l{border-top:1px dashed #000;margin:6px 0}@page{margin:3mm}</style></head><body>' + receiptHtml(sale) + '</body></html>');
    d.close(); f.contentWindow.focus(); setTimeout(function () { f.contentWindow.print(); setTimeout(function () { f.remove(); }, 1500); }, 250);
  }

  /* ---- تعليق/استرجاع ---- */
  function heldList() { try { return JSON.parse(localStorage.getItem('pos_held') || '[]'); } catch (e) { return []; } }
  function saveHeld(a) { try { localStorage.setItem('pos_held', JSON.stringify(a)); } catch (e) { } }
  function hold() {
    if (!S.cart.length) return;
    var a = heldList(); a.push({ id: Date.now(), at: new Date().toISOString(), cart: S.cart, total: totals().total }); saveHeld(a);
    S.cart = []; renderCart(); toast('تم تعليق الفاتورة');
  }
  function showHeld() {
    var a = heldList();
    modal('<h3>📂 الفواتير المعلّقة</h3>' + (a.length ? '<table class="pos-tbl"><tbody>' + a.map(function (h) {
      return '<tr><td>' + new Date(h.at).toLocaleTimeString('ar-EG') + '</td><td>' + h.cart.length + ' صنف</td><td><b>' + fmt(h.total) + '</b></td><td><button class="pos-btn pri" onclick="Pos.resume(' + h.id + ')">استرجاع</button> <button class="pos-btn dan" onclick="Pos.dropHeld(' + h.id + ')">حذف</button></td></tr>';
    }).join('') + '</tbody></table>' : '<div class="pos-empty">لا توجد فواتير معلّقة</div>') + '<div style="margin-top:12px"><button class="pos-btn" onclick="Pos.closeModal()">إغلاق</button></div>');
  }
  function resume(id) {
    var a = heldList(), h = a.find(function (x) { return x.id === id; }); if (!h) return;
    if (S.cart.length) { var b = heldList(); b.push({ id: Date.now(), at: new Date().toISOString(), cart: S.cart, total: totals().total }); a = b.filter(function (x) { return x.id !== id; }); saveHeld(a); }
    else saveHeld(a.filter(function (x) { return x.id !== id; }));
    S.cart = h.cart.filter(function (l) { return lineItem(l); }); closeModal(); renderCart();
  }
  function dropHeld(id) { saveHeld(heldList().filter(function (x) { return x.id !== id; })); showHeld(); }

  /* ---- إغلاق الجلسة ---- */
  function closeDialog() {
    if (S.cart.length && !confirm('السلة بها أصناف غير مدفوعة. متابعة الإغلاق؟')) return;
    modal('<h3>⏹ إغلاق الجلسة ' + esc(S.session.code) + '</h3><div class="pos-sum"><div class="r"><span>عدد الفواتير</span><b>' + S.session.sales_count + '</b></div><div class="r"><span>إجمالي المبيعات</span><b>' + fmt(S.session.sales_total) + '</b></div></div>' +
      '<div class="pos-f"><label>النقدية بالدرج (عدّ فعلي)</label><input id="cCash" type="number" min="0" step="0.01"></div><div class="pos-f"><label>ملاحظات</label><input id="cNote" style="text-align:right"></div><div id="cErr"></div>' +
      '<div style="display:flex;gap:8px"><button class="pos-btn pri" style="flex:2" onclick="Pos.doClose()">إغلاق وإظهار الفرق</button><button class="pos-btn" style="flex:1" onclick="Pos.closeModal()">إلغاء</button></div>');
    $('cCash').focus();
  }
  async function doClose(fromSessions) {
    var v = parseFloat($('cCash').value); if (isNaN(v)) { $('cErr').innerHTML = '<div class="pos-err">أدخل مبلغ النقدية بالدرج</div>'; return; }
    try {
      var id = S._closeId || S.session.id;
      var r = await window.api('POST', '/api/pos/sessions/' + id + '/close', { counted_cash: v, notes: $('cNote').value || null });
      var dif = r.difference || 0;
      modal('<h3>✅ أُغلقت الجلسة ' + esc(r.code) + '</h3><div class="pos-sum"><div class="r"><span>العهدة + المبيعات النقدية (المتوقع)</span><b>' + fmt(r.expected_cash) + '</b></div><div class="r"><span>المعدود فعلياً</span><b>' + fmt(r.counted_cash) + '</b></div>' +
        '<div class="r big"><span>' + (dif === 0 ? 'مطابق' : dif < 0 ? 'عجز' : 'زيادة') + '</span><span class="' + (dif === 0 ? 'pos-ok' : 'pos-bad') + '">' + fmt(Math.abs(dif)) + '</span></div></div><button class="pos-btn pri" onclick="Pos.closeModal();Pos.afterClose()">تم</button>');
    } catch (e) { $('cErr').innerHTML = '<div class="pos-err">' + esc(e.message || e) + '</div>'; }
  }
  function afterClose() { S.session = null; S.cart = []; S._closeId = null; openStart(); if (panel('pos_sessions') && panel('pos_sessions').style.display !== 'none') openSessions(); }

  /* ------------------------------------------------------------ الجلسات */
  async function openSessions() {
    css(); var p = panel('pos_sessions'); if (!p) return;
    p.innerHTML = '<div class="pos-empty">⏳ جارٍ التحميل…</div>';
    try {
      var list = await window.api('GET', '/api/pos/sessions');
      p.innerHTML = '<div class="pos-wrap"><div class="pos-card"><h3 style="margin:0 0 10px;color:#12304f">🧾 جلسات نقاط البيع</h3>' + (list.length ?
        '<div style="overflow:auto"><table class="pos-tbl"><thead><tr><th>الجلسة</th><th>الكاشير</th><th>الفتح</th><th>الحالة</th><th>فواتير</th><th>المبيعات</th><th>نقدي</th><th>شبكة</th><th>تحويل</th><th>المتوقع</th><th>المعدود</th><th>الفرق</th><th></th></tr></thead><tbody>' +
        list.map(function (s) {
          return '<tr><td><b>' + esc(s.code) + '</b></td><td>' + esc(s.opened_by) + '</td><td>' + new Date(s.opened_at).toLocaleString('ar-EG') + '</td><td><span class="pos-badge ' + s.status + '">' + (s.status === 'open' ? 'مفتوحة' : 'مغلقة') + '</span></td><td>' + s.sales_count + '</td><td>' + fmt(s.sales_total) + '</td><td>' + fmt(s.by_method.cash) + '</td><td>' + fmt(s.by_method.card) + '</td><td>' + fmt(s.by_method.transfer) + '</td><td>' + fmt(s.expected_cash) + '</td><td>' + (s.counted_cash == null ? '—' : fmt(s.counted_cash)) + '</td><td class="' + (s.difference ? 'pos-bad' : '') + '">' + (s.difference == null ? '—' : fmt(s.difference)) + '</td>' +
            '<td><button class="pos-btn" onclick="Pos.sessionSales(' + s.id + ')">الفواتير</button>' + (s.status === 'open' ? ' <button class="pos-btn dan" onclick="Pos.closeFromList(' + s.id + ')">إغلاق</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<div class="pos-empty">لا توجد جلسات بعد — ابدأ من «بدء الجلسة»</div>') + '</div></div>';
    } catch (e) { p.innerHTML = '<div class="pos-err">' + esc(e.message || e) + '</div>'; }
  }
  async function sessionSales(id) {
    try {
      var l = await window.api('GET', '/api/pos/sales?session_id=' + id); S._sales = l;
      modal('<h3>فواتير الجلسة</h3>' + (l.length ? '<table class="pos-tbl"><thead><tr><th>الإيصال</th><th>الوقت</th><th>الإجمالي</th><th>الدفع</th><th></th></tr></thead><tbody>' + l.map(function (s, i) {
        return '<tr><td>' + esc(s.sale_no) + '</td><td>' + new Date(s.created_at).toLocaleTimeString('ar-EG') + '</td><td><b>' + fmt(s.total) + '</b></td><td>' + s.payments.map(function (p) { return esc(p.label); }).join('، ') + '</td><td><button class="pos-btn" onclick="Pos.reprint(' + i + ')">إيصال</button></td></tr>';
      }).join('') + '</tbody></table>' : '<div class="pos-empty">لا فواتير</div>') + '<div style="margin-top:12px"><button class="pos-btn" onclick="Pos.closeModal()">إغلاق</button></div>');
    } catch (e) { alert(e.message || e); }
  }
  function closeFromList(id) {
    S._closeId = id;
    modal('<h3>⏹ إغلاق الجلسة</h3><div class="pos-f"><label>النقدية بالدرج (عدّ فعلي)</label><input id="cCash" type="number" min="0" step="0.01"></div><div class="pos-f"><label>ملاحظات</label><input id="cNote" style="text-align:right"></div><div id="cErr"></div>' +
      '<div style="display:flex;gap:8px"><button class="pos-btn pri" style="flex:2" onclick="Pos.doClose()">إغلاق وإظهار الفرق</button><button class="pos-btn" style="flex:1" onclick="Pos.closeModal()">إلغاء</button></div>');
    $('cCash').focus();
  }

  /* ------------------------------------------------------------ الإعدادات */
  async function openSettings() {
    css(); var p = panel('pos_settings'); if (!p) return;
    p.innerHTML = '<div class="pos-empty">⏳ جارٍ التحميل…</div>';
    try {
      var cfg = await window.api('GET', '/api/pos/settings'); S.cfg = cfg; var s = cfg.settings;
      var accSel = function (id, val, optional) { return '<select id="' + id + '"><option value="">' + (optional ? '— غير مستخدم —' : '— اختر —') + '</option>' + cfg.accounts.map(function (a) { return '<option value="' + esc(a.code) + '"' + (a.code === val ? ' selected' : '') + '>' + esc(a.code) + ' — ' + esc(a.name) + '</option>'; }).join('') + '</select>'; };
      p.innerHTML = '<div class="pos-wrap"><div class="pos-card pos-form"><h3>⚙️ إعدادات نقاط البيع</h3>' +
        (cfg.problems.length ? '<div class="pos-err">' + cfg.problems.map(esc).join('<br>') + '</div>' : '<div class="pos-sum pos-ok">✔ الإعدادات مكتملة</div>') +
        '<div class="pos-f"><label>حساب الصندوق (نقدي)</label>' + accSel('psCash', s.cash_account) + '</div>' +
        '<div class="pos-f"><label>حساب الشبكة / البطاقات</label>' + accSel('psCard', s.card_account, true) + '</div>' +
        '<div class="pos-f"><label>حساب التحويل البنكي</label>' + accSel('psTr', s.transfer_account, true) + '</div>' +
        '<div class="pos-f"><label>ضريبة المبيعات</label><select id="psTax"><option value="">— بدون ضريبة —</option>' + cfg.tax_types.map(function (t) { return '<option value="' + esc(t.code) + '"' + (t.code === s.tax_type ? ' selected' : '') + '>' + esc(t.name) + ' (' + t.rate + '%)</option>'; }).join('') + '</select></div>' +
        '<div class="pos-f"><label>أسعار البيع</label><select id="psTm"><option value="inclusive"' + (s.tax_method !== 'exclusive' ? ' selected' : '') + '>شاملة الضريبة (المعتاد في التجزئة)</option><option value="exclusive"' + (s.tax_method === 'exclusive' ? ' selected' : '') + '>غير شاملة — الضريبة تُضاف</option></select></div>' +
        '<div class="pos-f"><label>المستودع الافتراضي</label><select id="psWh"><option value="">— اختيار عند فتح الجلسة —</option>' + cfg.warehouses.map(function (w) { return '<option value="' + w.id + '"' + (String(w.id) === String(s.warehouse_id) ? ' selected' : '') + '>' + esc(w.name) + '</option>'; }).join('') + '</select></div>' +
        '<div id="psMsg"></div><button class="pos-btn pri" style="width:100%;padding:12px" onclick="Pos.saveSettings()">💾 حفظ الإعدادات</button>' +
        '<div class="pos-hint" style="margin-top:10px">كل عملية بيع تُنشئ فاتورة مبيعات للعميل «عميل نقدي (CASH)» ثم قيد قبض: مدين الصندوق/الشبكة، دائن حساب العملاء.</div></div></div>';
    } catch (e) { p.innerHTML = '<div class="pos-err">' + esc(e.message || e) + '</div>'; }
  }
  async function saveSettings() {
    var v = function (id) { return $(id).value; };
    try {
      await window.api('PUT', '/api/pos/settings', { cash_account: v('psCash'), card_account: v('psCard'), transfer_account: v('psTr'), tax_type: v('psTax'), tax_method: v('psTm'), warehouse_id: v('psWh') });
      await openSettings(); $('psMsg').innerHTML = '<div class="pos-sum pos-ok">✔ تم الحفظ</div>';
    } catch (e) { $('psMsg').innerHTML = '<div class="pos-err">' + esc(e.message || e) + '</div>'; }
  }

  /* ------------------------------------------------------------ ربط */
  document.addEventListener('keydown', function (e) {
    var p = panel('pos_start'); if (!p || p.style.display === 'none' || !S.session) return;
    if (e.key === 'F2') { e.preventDefault(); var q = $('posQ'); if (q) q.focus(); }
    else if (e.key === 'F9') { e.preventDefault(); if (!$('posMask')) payDialog(); }
    else if (e.key === 'F4') { e.preventDefault(); hold(); }
    else if (e.key === 'Escape') { if ($('posMask')) closeModal(); }
  });
  function hook() {
    var f = window.activateTab;
    if (typeof f === 'function' && !f.__pos) {
      window.activateTab = function (t) {
        var r = f.apply(this, arguments);
        if (t === 'pos_start') setTimeout(openStart, 30);
        else if (t === 'pos_sessions') setTimeout(openSessions, 30);
        else if (t === 'pos_settings') setTimeout(openSettings, 30);
        return r;
      };
      window.activateTab.__pos = true;
    }
  }
  window.Pos = {
    openSession: openSession, add: function (ix, u) { addToCart(S.catalog[ix], u, 1); var q = $('posQ'); if (q) { q.value = ''; q.focus(); } S.q = ''; S.results = []; renderResults(); },
    unit: function (i, k) { S.cart[i].u = parseInt(k, 10); renderCart(); },
    qty: function (i, v) { v = parseFloat(v); if (!(v > 0)) { S.cart.splice(i, 1); } else S.cart[i].qty = v; renderCart(); },
    del: function (i) { S.cart.splice(i, 1); renderCart(); },
    clear: function () { if (S.cart.length && confirm('مسح كل السلة؟')) { S.cart = []; renderCart(); } },
    payDialog: payDialog, fill: fill, confirmPay: confirmPay, closeModal: closeModal, print: printReceipt,
    hold: hold, showHeld: showHeld, resume: resume, dropHeld: dropHeld,
    closeDialog: closeDialog, doClose: doClose, afterClose: afterClose, closeFromList: closeFromList,
    sessionSales: sessionSales, reprint: function (i) { showReceipt(S._sales[i], false); },
    saveSettings: saveSettings, _state: S
  };
  document.addEventListener('DOMContentLoaded', function () { setTimeout(hook, 800); });
  if (document.readyState !== 'loading') setTimeout(hook, 800);
})();
