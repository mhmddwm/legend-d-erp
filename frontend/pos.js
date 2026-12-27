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
  var invLbl = function (n) { return n === 'OPENING' ? 'رصيد افتتاحي' : n; };
  var fmt = function (n) { return (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var qfmt = function (n) { return (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 3 }); };
  var AR_DIG = '٠١٢٣٤٥٦٧٨٩', FA_DIG = '۰۱۲۳۴۵۶۷۸۹';
  var norm = function (s) { return String(s == null ? '' : s).replace(/[٠-٩۰-۹]/g, function (d) { var i = AR_DIG.indexOf(d); return i < 0 ? FA_DIG.indexOf(d) : i; }).toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/\s+/g, ' ').trim(); };
  
  var POLS = [['block', 'ممنوع'], ['pin', 'مسموح باعتماد المدير (رمز)'], ['allow', 'مسموح']];
  var tabSeq = 0;
  function newTab() { tabSeq++; return { n: tabSeq, cart: [], cust: null, idt: 'p', idv: 0 }; }
  var S = { catalog: [], byKey: {}, loaded: false, session: null, cfg: null, tabs: [newTab()], cur: 0, results: [], hi: 0, q: '', busy: false, lastSale: null };
  function curTab() { return S.tabs[S.cur] || S.tabs[0]; }
  Object.defineProperty(S, 'cart', { get: function () { return curTab().cart; }, set: function (v) { curTab().cart = v; } });
  Object.defineProperty(S, 'cust', { get: function () { return curTab().cust; }, set: function (v) { curTab().cust = v; } });
  function saveTabs() {
    if (!S.session) return;
    try { localStorage.setItem('pos_tabs', JSON.stringify({ sid: S.session.id, cur: S.cur, seq: tabSeq, tabs: S.tabs })); } catch (e) { }
  }
  function restoreTabs() {
    tabSeq = 0; S.tabs = [newTab()]; S.cur = 0;
    try {
      var d = JSON.parse(localStorage.getItem('pos_tabs') || 'null');
      if (d && S.session && d.sid === S.session.id && d.tabs && d.tabs.length) { S.tabs = d.tabs; S.cur = Math.min(d.cur || 0, d.tabs.length - 1); tabSeq = Math.max(d.seq || 0, tabSeq); return; }
      var held = JSON.parse(localStorage.getItem('pos_held') || '[]');
      if (held.length && S.session) { held.forEach(function (h) { var t = newTab(); t.cart = h.cart || []; S.tabs.push(t); }); if (!S.tabs[0].cart.length && S.tabs.length > 1) S.tabs.shift(); localStorage.removeItem('pos_held'); }
    } catch (e) { }
  }
  function resetTabs() { tabSeq = 0; S.tabs = [newTab()]; S.cur = 0; try { localStorage.removeItem('pos_tabs'); } catch (e) { } }
  function tabLabel(t) {
    var tot = 0; t.cart.forEach(function (l) { var it = S.catalog.find(function (c) { return c.code === l.code; }); if (it) tot += l.qty * lp(l, it); });
    return { name: t.cust ? t.cust.name : 'عميل نقدي', n: t.cart.length, tot: tot };
  }
  function renderTabs() {
    var b = $('posTabs'); if (!b) return;
    b.innerHTML = S.tabs.map(function (t, i) {
      var l = tabLabel(t);
      return '<div class="pos-tab' + (i === S.cur ? ' on' : '') + '" onclick="Pos.tab(' + i + ')"><span class="tn">فاتورة ' + t.n + '</span><span class="tc">' + (t.cust ? '👤 ' : '') + esc(l.name) + '</span>' +
        (l.n ? '<span class="tt">' + l.n + ' صنف · ' + fmt(l.tot) + '</span>' : '<span class="tt">فارغة</span>') +
        (S.tabs.length > 1 ? '<button class="tx" title="إغلاق" onclick="event.stopPropagation();Pos.closeTab(' + i + ')">✕</button>' : '') + '</div>';
    }).join('') + (S.tabs.length < 8 ? '<button class="pos-newtab" onclick="Pos.newTab()">＋ فاتورة جديدة (F4)</button>' : '');
  }
  function addTab() { S.tabs.push(newTab()); S.cur = S.tabs.length - 1; refreshAll(); var q = $('posQ'); if (q) q.focus(); }
  function switchTab(i) { if (i === S.cur || !S.tabs[i]) return; S.cur = i; S.q = ''; S.results = []; var q = $('posQ'); if (q) q.value = ''; refreshAll(); if (q) q.focus(); }
  function closeTab(i) {
    var t = S.tabs[i]; if (!t) return;
    if (t.cart.length && !confirm('هذه الفاتورة بها أصناف غير مدفوعة. إغلاقها؟')) return;
    S.tabs.splice(i, 1); if (!S.tabs.length) S.tabs.push(newTab());
    if (S.cur >= i && S.cur > 0) S.cur--; refreshAll();
  }
  function refreshAll() { renderTabs(); renderCart(); renderResults(); }
  function anyUnpaid() { return S.tabs.some(function (t) { return t.cart.length; }); }

  /* ------------------------------------------------------------ CSS */
  function css() {
    if ($('posCss')) return;
    var s = document.createElement('style'); s.id = 'posCss';
    s.textContent = [
      '.pos-wrap{direction:rtl}.pos-top{display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#12304f;color:#fff;border-radius:14px;padding:10px 16px;margin-bottom:12px}',
      '.pos-top b{font-size:15px}.pos-top .sp{flex:1}.pos-top .tag{background:rgba(255,255,255,.14);border-radius:999px;padding:3px 12px;font-size:12px}',
      '.pos-top button{background:rgba(255,255,255,.14);color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:10px;padding:6px 12px;cursor:pointer;font-family:inherit}',
      '.pos-top button:hover{background:rgba(255,255,255,.25)}',
      '.pos-grid{display:grid;grid-template-columns:minmax(0,1fr) 620px;gap:14px;align-items:start}',
      '@media(max-width:1250px){.pos-grid{grid-template-columns:minmax(0,1fr) 560px}}','@media(max-width:1100px){.pos-grid{grid-template-columns:1fr}}','#posCart{overflow-x:auto}',
      '.pos-card{background:#fff;border:1px solid #e2e8f0;border-radius:16px;box-shadow:0 6px 18px rgba(15,35,60,.06);padding:14px}',
      '.pos-search{width:100%;font-size:20px;padding:14px 16px;border:2px solid #1d4ed8;border-radius:14px;outline:none;box-sizing:border-box;font-family:inherit}',
      '.pos-search:focus{box-shadow:0 0 0 4px rgba(29,78,216,.15)}',
      '.pos-hint{color:#64748b;font-size:12px;margin:6px 2px 10px}',
      '.pos-res{display:flex;flex-direction:column;gap:8px;max-height:calc(100vh - 330px);overflow:auto}',
      '.pos-item{border:1px solid #e2e8f0;border-radius:12px;padding:10px 12px;background:#fff}.pos-item.hi{border-color:#1d4ed8;background:#eff6ff}',
      '.pos-item .nm{font-weight:800;color:#12304f;font-size:15px}.pos-item .mt{color:#64748b;font-size:12px;margin:2px 0 8px;display:flex;gap:12px;flex-wrap:wrap}',
      '.pos-seg{display:inline-flex;border:1px solid #1d4ed8;border-radius:8px;overflow:hidden}.pos-seg button{border:0;background:#fff;color:#1d4ed8;padding:4px 10px;cursor:pointer;font-family:inherit;font-size:13px}.pos-seg button.on{background:#1d4ed8;color:#fff}.pos-seg button:disabled{color:#cbd5e1;cursor:not-allowed}',
      '.sf-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:12px}.sf-f{display:flex;flex-direction:column;gap:5px;min-width:0}',
      '.sf-f label{font-size:12px;font-weight:700;color:#475569}.sf-f input,.sf-f select{width:100%;height:40px;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:10px;padding:0 12px;font-family:inherit;font-size:14px;background:#fff;color:#0f2742;text-align:right;transition:border-color .15s,box-shadow .15s}',
      '.sf-f input:focus,.sf-f select:focus{outline:0;border-color:#1d4ed8;box-shadow:0 0 0 3px rgba(29,78,216,.15)}.sf-f input[type=date]{direction:ltr;text-align:center}',
      '.sm-btn{border:1px solid #cbd5e1;background:#fff;border-radius:10px;width:36px;height:34px;cursor:pointer;font-size:18px;line-height:1;color:#334155}.sm-btn:hover{background:#eff6ff;border-color:#1d4ed8;color:#1d4ed8}',
      '.sm-menu{position:fixed;z-index:100001;background:#fff;border:1px solid #e2e8f0;border-radius:12px;box-shadow:0 12px 32px rgba(15,39,66,.22);padding:6px;min-width:200px;direction:rtl}',
      '.sm-menu button{display:flex;gap:10px;align-items:center;width:100%;border:0;background:none;padding:9px 12px;border-radius:8px;cursor:pointer;font-family:inherit;font-size:14px;color:#0f2742;text-align:right}.sm-menu button:hover{background:#eff6ff}.sm-menu button.dg{color:#b91c1c}.sm-menu button.dg:hover{background:#fef2f2}.sm-menu hr{border:0;border-top:1px solid #eef2f7;margin:4px 0}',
      '.sd-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-bottom:14px}.sd-grid div{background:#f8fafc;border-radius:10px;padding:8px 12px}.sd-grid small{display:block;color:#64748b;font-size:11px}.sd-grid b{color:#12304f}',
      '.sc-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;margin-bottom:12px}.sc-card{display:flex;gap:11px;align-items:center;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:11px 13px}.sc-card .ic{width:40px;height:40px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:19px;flex:none}.sc-card small{display:block;color:#64748b;font-size:12px}.sc-card b{font-size:18px;color:#12304f}.sc-card em{display:block;font-style:normal;font-size:11px;color:#64748b}',
      '.sc-charts{display:grid;grid-template-columns:2fr 1fr;gap:10px;margin-bottom:14px}@media(max-width:900px){.sc-charts{grid-template-columns:1fr}}.sc-box{border:1px solid #e2e8f0;border-radius:14px;padding:12px 14px;background:#fff}.sc-box h4{margin:0 0 10px;font-size:14px;color:#12304f}',
      '.sc-bars{display:flex;align-items:flex-end;gap:5px;height:130px;direction:ltr}.sc-col{flex:1;min-width:10px;height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:3px}.sc-col i{display:block;width:100%;max-width:34px;background:linear-gradient(#3b82f6,#1d4ed8);border-radius:5px 5px 0 0}.sc-col span{font-size:9px;color:#64748b}',
      '.sc-hb{display:grid;grid-template-columns:70px 1fr auto;gap:8px;align-items:center;margin-bottom:7px;font-size:13px}.sc-hb>div{background:#eef2f7;border-radius:6px;height:10px;overflow:hidden;direction:ltr}.sc-hb i{display:block;height:100%;background:#16a34a;border-radius:6px}.sc-hb small{color:#64748b}',
      '.pos-tbl tr.sess-open td{background:#f0fdf4}.pos-tbl .lnk{color:#1d4ed8;cursor:pointer;font-weight:800;text-decoration:none}',
      '.sd-h{margin:16px 0 6px;font-size:15px;color:#12304f;border-right:4px solid #1d4ed8;padding-right:8px}',
      '.pos-chips{display:flex;gap:8px;flex-wrap:wrap}',
      '.pc-cats{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}.pc-cat{border:1px solid #cbd5e1;background:#fff;border-radius:20px;padding:5px 13px;cursor:pointer;font-family:inherit;font-size:13px;color:#334155}.pc-cat.on{background:#1d4ed8;border-color:#1d4ed8;color:#fff}.pc-cat small{opacity:.7;margin-inline-start:4px}',
      '.pc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:9px}.pc-tile{position:relative;border:1px solid #dbe4f0;background:#fff;border-radius:12px;padding:10px 10px 8px;cursor:pointer;text-align:right;font-family:inherit;min-height:84px;display:flex;flex-direction:column;justify-content:space-between;transition:transform .06s,border-color .15s,box-shadow .15s}',
      '.pc-tile:hover{border-color:#1d4ed8;box-shadow:0 4px 14px rgba(29,78,216,.15)}.pc-tile:active{transform:scale(.96)}.pc-tile b{font-size:13px;color:#12304f;line-height:1.35;display:block}.pc-tile .pr{color:#1d4ed8;font-weight:800;font-size:14px}.pc-tile .st{font-size:11px;color:#64748b}.pc-tile.no{background:#fef2f2;border-color:#fecaca}',
      '.pc-badge{position:absolute;top:-7px;left:-7px;background:#16a34a;color:#fff;border-radius:12px;min-width:24px;height:24px;padding:0 6px;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;box-shadow:0 2px 6px rgba(0,0,0,.25)}',
      '.pos-item{cursor:pointer}.pos-cart input.pr{width:74px;padding:5px 6px;border:1px solid #cbd5e1;border-radius:8px;text-align:center;font-family:inherit}.pos-cart input.pr.mod{border-color:#d97706;background:#fffbeb;font-weight:800}.pos-cart .orig{font-size:10px;color:#92400e;cursor:pointer}',
      '.qs{display:inline-flex;align-items:center;gap:3px}.qs button{width:26px;height:30px;border:1px solid #cbd5e1;background:#f8fafc;border-radius:7px;cursor:pointer;font-size:16px;line-height:1;color:#1d4ed8}.qs button:hover{background:#dbeafe}.qs input{width:46px!important;text-align:center}',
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
      '.pos-alarm{background:#fef2f2;border:2px solid #dc2626;color:#991b1b;border-radius:12px;padding:8px 12px;margin-top:8px;font-size:13px;animation:posblink 1s 3}.pos-alarm.warn{background:#fffbeb;border-color:#f59e0b;color:#92400e}',
      '@keyframes posblink{50%{background:#fecaca}}.pos-cart tr.bad td{background:#fff1f2}',
      '.pos-d{display:flex;gap:4px;align-items:center}.pos-d input{width:62px;text-align:center;font-family:inherit;border:1px solid #cbd5e1;border-radius:8px;padding:4px}.pos-d select{font-family:inherit;border:1px solid #cbd5e1;border-radius:8px;padding:3px}',
      '.pos-tabs{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;align-items:stretch}',
      '.pos-tab{background:#fff;border:2px solid #e2e8f0;border-radius:12px;padding:6px 12px;cursor:pointer;display:flex;flex-direction:column;min-width:130px;position:relative}',
      '.pos-tab.on{border-color:#1d4ed8;background:#eff6ff}.pos-tab .tn{font-weight:800;color:#12304f;font-size:13px}.pos-tab .tc{color:#334155;font-size:12px}.pos-tab .tt{color:#64748b;font-size:11px}',
      '.pos-tab .tx{position:absolute;left:6px;top:4px;border:none;background:none;color:#94a3b8;cursor:pointer;font-size:14px}.pos-tab .tx:hover{color:#dc2626}',
      '.pos-newtab{border:2px dashed #94a3b8;background:none;border-radius:12px;padding:6px 14px;color:#475569;cursor:pointer;font-family:inherit}.pos-newtab:hover{border-color:#1d4ed8;color:#1d4ed8}',
      '.pos-cust{display:flex;align-items:center;gap:8px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:8px 12px;margin-bottom:10px}',
      '.pos-cust .nm{font-weight:800;color:#12304f}.pos-cust .sub{color:#64748b;font-size:12px}.pos-cust .sp{flex:1}.pos-cust.cr{background:#fffbeb;border-color:#fde68a}',
      '.pos-crow{display:flex;justify-content:space-between;gap:10px;align-items:center;border:1px solid #e2e8f0;border-radius:10px;padding:8px 12px;margin:6px 0;cursor:pointer}.pos-crow:hover{background:#eff6ff;border-color:#1d4ed8}',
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
      it._nm = norm(it.name); it._en = norm(it.name_en); it._words = (it._nm + ' ' + it._en).split(' ').filter(Boolean);
      it._keys = [it.barcode, it.cashier_code, it.code].filter(Boolean).map(norm);
      return it;
    });
    S.byKey = {};
    S.catalog.forEach(function (it) { it._keys.forEach(function (k) { if (!S.byKey[k]) S.byKey[k] = it; }); });
    S.loaded = true;
  }
  async function loadAll() {
    S.cfg = await window.api('GET', '/api/pos/settings');
    S.session = await curSession();
  }
  function taxInfo() {
    var st = (S.cfg && S.cfg.settings) || {}, t = (S.cfg && S.cfg.tax_types || []).find(function (x) { return x.code === st.tax_type; });
    return { rate: t ? Number(t.rate) : 0, method: st.tax_method || 'inclusive', name: t ? t.name : '' };
  }
  /* بحث ذكي: اسم عربي/إنجليزي، باركود، كود كاشير، كود — بترتيب الأقرب أولاً، مع تحمّل الأخطاء الإملائية البسيطة */
  function ed1(a, b) { /* هل المسافة بين الكلمتين ≤ 1 (استبدال/حذف/إضافة/تبديل حرفين متجاورين) */
    if (a === b) return true; var la = a.length, lb = b.length; if (Math.abs(la - lb) > 1) return false;
    var i = 0; while (i < la && i < lb && a[i] === b[i]) i++;
    if (la === lb) { if (a.slice(i + 1) === b.slice(i + 1)) return true; return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2); }
    return la > lb ? a.slice(i + 1) === b.slice(i) : b.slice(i + 1) === a.slice(i);
  }
  function score(it, toks, fuzzy) {
    var sc = 0;
    for (var j = 0; j < toks.length; j++) {
      var t = toks[j], best = 0;
      if (it._keys.indexOf(t) >= 0) best = 100;
      else if (/^\d+$/.test(t) && t.length >= 3 && it._keys.some(function (k) { return k.slice(-t.length) === t; })) best = 60;   // آخر أرقام الباركود
      else if (it._keys.some(function (k) { return k.indexOf(t) === 0; })) best = 50;
      else if (it._words.indexOf(t) >= 0) best = 40;
      else if (it._words.some(function (w) { return w.indexOf(t) === 0; })) best = 30;
      else if (it._blob.indexOf(t) >= 0) best = 15;
      else if (fuzzy && t.length >= 4 && it._words.some(function (w) { return ed1(w, t) || (w.length > 4 && ed1(w.slice(0, t.length), t)); })) best = 8;
      if (!best) return 0;
      sc += best;
    }
    if (it._nm.indexOf(toks.join(' ')) === 0) sc += 25;   // الاسم يبدأ بما كتبه
    return sc;
  }
  function rank(q, fuzzy) {
    var toks = q.split(' '), out = [];
    for (var i = 0; i < S.catalog.length; i++) { var sc = score(S.catalog[i], toks, fuzzy); if (sc) out.push([sc, S.catalog[i]]); }
    out.sort(function (a, b) { return b[0] - a[0] || (a[1].name < b[1].name ? -1 : 1); });
    return out.slice(0, 30).map(function (x) { return x[1]; });
  }
  S.qty = 1;
  function search(q) {
    S.qty = 1; var n = norm(q); if (!n) return [];
    var exact = S.byKey[n]; if (exact) return [exact];
    var r = rank(n, false);
    if (!r.length) {                                   // «5*اسم» = كمية 5 (فقط إذا لم يُطابق النص كاملاً)
      var m = /^(\d+(?:\.\d+)?)\s*[*x×]\s*(.+)$/.exec(n);
      if (m) { var e2 = S.byKey[m[2].trim()]; r = e2 ? [e2] : rank(m[2].trim(), false); if (r.length) S.qty = parseFloat(m[1]) || 1; }
    }
    return r.length ? r : rank(n, true);
  }

  /* ------------------------------------------------------------ السلة */
  function addToCart(it, unitIdx, qty) {
    unitIdx = unitIdx || 0; qty = qty || 1;
    var ex = S.cart.find(function (l) { return l.code === it.code && l.u === unitIdx; });
    if (ex) ex.qty += qty; else S.cart.push({ code: it.code, u: unitIdx, qty: qty });
    renderCart();
    var w = warnings(); if (w.nostock.length || w.cost.length || w.last.length) beep();
  }
  var AC = null;
  function beep() {
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      var o = AC.createOscillator(), g = AC.createGain(); o.type = 'square'; o.frequency.value = 520; g.gain.value = 0.08;
      o.connect(g); g.connect(AC.destination); o.start(); setTimeout(function () { o.frequency.value = 380; }, 140); setTimeout(function () { o.stop(); }, 300);
    } catch (e) { }
  }
  function pol(k) { var v = S.cfg && S.cfg.settings && S.cfg.settings[k]; return v === 'allow' || v === 'pin' ? v : 'block'; }
  function warnings() {
    var w = { nostock: [], cost: [], last: [], block: [] }, need = {};
    S.cart.forEach(function (l) {
      var it = lineItem(l); if (!it) return; var u = it.units[l.u];
      need[it.code] = (need[it.code] || 0) + l.qty * u.factor;
      if (u.below_cost && w.cost.indexOf(it.name) < 0) w.cost.push(it.name);
      if (u.below_last && w.last.indexOf(it.name) < 0) w.last.push(it.name);
    });
    Object.keys(need).forEach(function (c) { var it = S.catalog.find(function (x) { return x.code === c; }); if (it && need[c] > it.qty + 1e-9) w.nostock.push(it.name + ' (المتاح ' + qfmt(Math.max(it.qty, 0)) + ')'); });
    var cc = calc(); w.disc = null;
    if (cc.disc > 0) {
      var free = parseFloat((S.cfg && S.cfg.settings && S.cfg.settings.discount_free_pct) || 0) || 0, dp = (S.cfg && S.cfg.settings && S.cfg.settings.discount_policy) || 'pin';
      if (cc.eff > free + 1e-9 && dp !== 'allow') { w.disc = { eff: cc.eff, free: free, policy: dp }; if (dp === 'block') w.block.push('الخصم ' + cc.eff.toFixed(1) + '% يتجاوز الحد المسموح (' + free + '%)'); }
    }
    var neg = S.cfg && S.cfg.allow_negative;
    if (w.nostock.length && !neg) w.block.push('رصيد غير كافٍ والبيع بالسالب غير مسموح');
    if (w.cost.length && pol('below_cost_policy') === 'block') w.block.push('البيع أقل من التكلفة غير مسموح');
    if (w.last.length && pol('below_last_policy') === 'block') w.block.push('البيع أقل من آخر سعر شراء غير مسموح');
    return w;
  }
  function warnBox() {
    var w = warnings(), h = '';
    if (w.nostock.length) h += '<div class="pos-alarm">⛔ <b>تنبيه: بلا رصيد كافٍ</b> — ' + w.nostock.map(esc).join('، ') + (S.cfg && S.cfg.allow_negative ? '<br><small>مسموح بالبيع بالسالب في إعدادات المخزون</small>' : '') + '</div>';
    if (w.disc && w.disc.policy === 'pin') h += '<div class="pos-alarm warn">🏷 <b>خصم ' + w.disc.eff.toFixed(1) + '% يتجاوز الحد الحر (' + w.disc.free + '%)</b><br><small>يلزم اعتماد المدير عند الدفع</small></div>';
    if (w.cost.length) h += '<div class="pos-alarm">⚠ <b>سعر أقل من التكلفة</b> — ' + w.cost.map(esc).join('، ') + (pol('below_cost_policy') === 'pin' ? '<br><small>يلزم اعتماد المدير عند الدفع</small>' : '') + '</div>';
    if (w.last.length) h += '<div class="pos-alarm warn">⚠ <b>سعر أقل من آخر سعر شراء</b> — ' + w.last.map(esc).join('، ') + (pol('below_last_policy') === 'pin' ? '<br><small>يلزم اعتماد المدير عند الدفع</small>' : '') + '</div>';
    if (w.block.length) h += '<div class="pos-err">🚫 ' + w.block.map(esc).join(' — ') + '. عدّل السلة لإتمام البيع.</div>';
    return h;
  }
  function lp(l, it) { return (l.p != null && l.p !== '' && isFinite(l.p)) ? parseFloat(l.p) : it.units[l.u].price; }
  function lineItem(l) { return S.catalog.find(function (c) { return c.code === l.code; }); }
  function r2(n) { return Math.round(n * 100) / 100; }
  /* حساب الخصم مطابقاً للخادم: خصم السطر ثم خصم الفاتورة موزَّعاً تناسبياً */
  function calc() {
    var rows = [];
    S.cart.forEach(function (l, i) {
      var it = lineItem(l); if (!it) return; var g = r2(l.qty * lp(l, it)), d = 0, dv = parseFloat(l.dv) || 0;
      if (dv > 0) d = l.dt === 'a' ? Math.min(r2(dv), g) : r2(g * Math.min(dv, 100) / 100);
      rows.push({ i: i, gross: g, net: r2(g - d) });
    });
    var sumNet = r2(rows.reduce(function (a, r) { return a + r.net; }, 0)), iv = parseFloat(curTab().idv) || 0, inv = 0;
    if (iv > 0) inv = curTab().idt === 'a' ? Math.min(r2(iv), sumNet) : r2(sumNet * Math.min(iv, 100) / 100);
    var used = 0;
    rows.forEach(function (r, k) {
      var share = k === rows.length - 1 ? r2(inv - used) : (sumNet > 0 ? r2(inv * r.net / sumNet) : 0);
      used = r2(used + share); r.final = r2(r.net - share); r.disc = r2(r.gross - r.final); r.pct = r.gross ? r.disc / r.gross * 100 : 0;
    });
    var gross = r2(rows.reduce(function (a, r) { return a + r.gross; }, 0)), fin = r2(rows.reduce(function (a, r) { return a + r.final; }, 0));
    var disc = r2(gross - fin), eff = Math.max(gross ? disc / gross * 100 : 0, rows.reduce(function (m, r) { return Math.max(m, r.pct); }, 0));
    return { rows: rows, gross: gross, sum: fin, disc: disc, eff: eff };
  }
  function totals() {
    var c = calc(), sum = c.sum;
    var t = taxInfo(), sub = sum, tax = 0, total = sum;
    if (t.rate) {
      if (t.method === 'inclusive') { sub = Math.round(sum / (1 + t.rate / 100) * 100) / 100; tax = Math.round((sum - sub) * 100) / 100; total = sum; }
      else { tax = Math.round(sum * t.rate) / 100; total = Math.round((sum + tax) * 100) / 100; }
    }
    return { lines: sum, sub: sub, tax: tax, total: total, rate: t.rate, disc: c.disc, gross: c.gross, eff: c.eff };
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
    restoreTabs(); renderCashier(p);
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
      resetTabs(); await openStart();
    } catch (e) { err.innerHTML = '<div class="pos-err">' + esc(e.message || e) + '</div>'; }
  }

  function renderCashier(p) {
    var s = S.session;
    p.innerHTML = '<div class="pos-wrap">' +
      '<div class="pos-top"><b>🧾 ' + esc(s.code) + '</b><span class="tag">' + esc(s.warehouse_name) + '</span><span class="tag">الكاشير: ' + esc(s.opened_by) + '</span>' +
      '<span class="tag">مبيعات الجلسة: ' + fmt(s.sales_total) + ' (' + s.sales_count + ')</span>' + (s.credit_total ? '<span class="tag">منها آجل: ' + fmt(s.credit_total) + '</span>' : '') + (s.discount_total ? '<span class="tag">خصومات: ' + fmt(s.discount_total) + '</span>' : '') + (s.settle_total ? '<span class="tag">تسديدات: ' + fmt(s.settle_total) + '</span>' : '') + (s.returns_count ? '<span class="tag">مرتجعات: ' + fmt(s.returns_total) + ' (' + s.returns_count + ')</span>' : '') + '<span class="sp"></span>' +
      '<button onclick="Pos.settle()">💰 تسديد فواتير آجلة</button><button onclick="Pos.returns()">↩ مرتجع / إلغاء بيع</button><button onclick="Pos.closeDialog()">⏹ إغلاق الجلسة</button></div>' +
      '<div id="posTabs" class="pos-tabs"></div>' +
      '<div class="pos-grid"><div class="pos-card"><input id="posQ" class="pos-search" autocomplete="off" placeholder="🔍 امسح الباركود أو اكتب كود الكاشير / الكود / اسم المنتج…  (F2)">' +
      '<div class="pos-hint">Enter = وحدة أساسية · Shift+Enter = أكبر وحدة (كرتون) · Alt+رقم = الوحدة بالترتيب · «5*اسم» = كمية 5 · أو اضغط الوحدة المطلوبة</div><div id="posRes" class="pos-res"></div></div>' +
      '<div class="pos-card"><div id="posCart"></div></div></div></div>';
    var q = $('posQ');
    q.addEventListener('input', function () { S.q = q.value; S.results = search(q.value); S.hi = 0; renderResults(); });
    q.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); enterPressed(e.shiftKey ? -1 : 0); }
      else if (e.altKey && /^[1-9]$/.test(e.key)) { e.preventDefault(); enterPressed(parseInt(e.key, 10) - 1); }
      else if (e.altKey && /^Digit[1-9]$/.test(e.code)) { e.preventDefault(); enterPressed(parseInt(e.code.slice(5), 10) - 1); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); S.hi = Math.min(S.hi + 1, S.results.length - 1); renderResults(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); S.hi = Math.max(S.hi - 1, 0); renderResults(); }
    });
    renderResults(); renderCart(); q.focus();
  }
  function enterPressed(unit) {      // 0 = الوحدة الأساسية، -1 = أعلى وحدة، k = الوحدة رقم k+1
    var it = S.results[S.hi];
    if (!it) { if (S.q) toast('لا يوجد منتج بهذا الكود/الاسم', true); return; }
    var k = unit === -1 ? it.units.length - 1 : (unit || 0);
    if (!it.units[k]) { toast('هذا المنتج ليس له وحدة رقم ' + (k + 1), true); return; }
    if (!(it.units[k].price > 0)) { toast('لا يوجد سعر بيع لوحدة «' + it.units[k].name + '»', true); return; }
    addToCart(it, k, S.qty || 1); S.qty = 1; S.q = ''; S.results = []; $('posQ').value = ''; renderResults(); $('posQ').focus();
  }
  function toast(msg, bad) {
    var r = $('posRes'); if (!r) return;
    r.innerHTML = '<div class="' + (bad ? 'pos-err' : 'pos-empty') + '">' + esc(msg) + '</div>';
    setTimeout(function () { if (!S.q) renderResults(); }, 1800);
  }
  function inCart(code) { var n = 0; S.cart.forEach(function (l) { if (l.code === code) n += l.qty; }); return n; }
  function renderGrid(r) {
    var cats = {}, n = 0;
    S.catalog.forEach(function (it) { var k = it.category_code || ''; (cats[k] = cats[k] || { code: k, name: it.category_name || 'بدون تصنيف', n: 0 }).n++; n++; });
    var list = Object.keys(cats).map(function (k) { return cats[k]; }).sort(function (a, b) { return b.n - a.n; });
    var items = S.catalog.filter(function (it) { return !S.cat || (it.category_code || '') === S.cat; }), shown = items.slice(0, 90);
    r.innerHTML = '<div class="pc-cats"><button class="pc-cat' + (!S.cat ? ' on' : '') + '" onclick="Pos.cat(\'\')">الكل<small>' + n + '</small></button>' +
      list.slice(0, 40).map(function (c) { return '<button class="pc-cat' + (S.cat === c.code && S.cat ? ' on' : '') + '" onclick="Pos.cat(\'' + esc(c.code).replace(/'/g, '') + '\')">' + esc(c.name) + '<small>' + c.n + '</small></button>'; }).join('') + '</div>' +
      '<div class="pc-grid">' + shown.map(function (it) {
        var ix = S.catalog.indexOf(it), u = it.units[0], inc = inCart(it.code);
        return '<button type="button" class="pc-tile' + (it.qty <= 0 ? ' no' : '') + '" onclick="Pos.tile(' + ix + ')">' + (inc ? '<span class="pc-badge">' + qfmt(inc) + '</span>' : '') +
          '<b>' + esc(it.name) + '</b><div><span class="pr">' + (u.price > 0 ? fmt(u.price) : 'بلا سعر') + '</span> <span class="st">/ ' + esc(u.name) + ' · ' + (it.qty > 0 ? 'متاح ' + qfmt(it.qty) : 'نفد') + '</span></div></button>';
      }).join('') + '</div>' + (items.length > shown.length ? '<div class="pos-hint" style="text-align:center;margin-top:10px">يُعرض ' + shown.length + ' من ' + items.length + ' — اختر تصنيفاً أو اكتب للبحث</div>' : '') + (!items.length ? '<div class="pos-empty">لا منتجات</div>' : '');
  }
  function renderResults() {
    var r = $('posRes'); if (!r) return;
    if (!S.q) { renderGrid(r); return; }
    if (!S.results.length) { r.innerHTML = '<div class="pos-empty">لا توجد نتائج لـ «' + esc(S.q) + '»</div>'; return; }
    r.innerHTML = S.results.map(function (it, i) {
      var ix = S.catalog.indexOf(it), inc = inCart(it.code);
      return '<div class="pos-item' + (i === S.hi ? ' hi' : '') + '" onclick="Pos.card(' + ix + ')" title="اضغط لإضافة وحدة أساسية — كرر الضغط لزيادة الكمية"><div class="nm">' + esc(it.name) + (it.name_en ? ' <small style="color:#64748b;font-weight:400;direction:ltr;display:inline-block">' + esc(it.name_en) + '</small>' : '') + (inc ? ' <span class="tag" style="background:#dcfce7;color:#166534;border-radius:8px;padding:1px 8px;font-size:12px">في السلة × ' + qfmt(inc) + '</span>' : '') + (S.qty > 1 && i === S.hi ? ' <span class="tag" style="background:#fef3c7;color:#92400e;border-radius:8px;padding:1px 8px;font-size:12px">الكمية ' + S.qty + '</span>' : '') + '</div><div class="mt"><span>الكود: ' + esc(it.code) + '</span>' +
        (it.barcode ? '<span>باركود: ' + esc(it.barcode) + '</span>' : '') + (it.cashier_code ? '<span>كاشير: <b>' + esc(it.cashier_code) + '</b></span>' : '') +
        '<span style="color:' + (it.qty > 0 ? '#166534' : '#dc2626') + '">المتاح: ' + qfmt(it.qty) + ' ' + esc(it.units[0].name) + '</span></div><div class="pos-chips">' +
        it.units.map(function (u, k) {
          return '<button class="pos-chip' + (u.is_base ? ' base' : '') + '" onclick="Pos.add(' + ix + ',' + k + ',event)" ' + (u.price > 0 ? 'title="Alt+' + (k + 1) + '"' : 'disabled title="لا يوجد سعر بيع"') + '>' + esc(u.name) +
            '<small>' + (u.price > 0 ? fmt(u.price) : 'بلا سعر') + (u.factor > 1 ? ' · ' + qfmt(u.factor) + ' ' + esc(it.units[0].name) : '') + '</small></button>';
        }).join('') + '</div></div>';
    }).join('');
  }

  function pePol() { var v = S.cfg && S.cfg.settings && S.cfg.settings.price_edit_policy; return v === 'block' || v === 'pin' ? v : 'allow'; }
  function priceCell(l, it, i) {
    var list = it.units[l.u].price, cur = lp(l, it), mod = Math.abs(cur - list) > 1e-9, pp = pePol();
    return '<input class="pr' + (mod ? ' mod' : '') + '" type="number" min="0" step="any" value="' + cur + '"' + (pp === 'block' ? ' disabled title="تعديل السعر غير مسموح"' : (pp === 'pin' ? ' title="تعديل السعر يتطلب اعتماد المدير عند الدفع"' : '')) + ' onchange="Pos.price(' + i + ',this.value)" onfocus="this.select()">' +
      (mod ? '<div class="orig" onclick="Pos.price(' + i + ',\'\')" title="إعادة السعر الأصلي">الأصلي ' + fmt(list) + ' ↺</div>' : '');
  }
  function renderCart() {
    var c = $('posCart'); if (!c) return;
    renderTabs(); saveTabs();
    var t = totals(), CR = calc();
    var rows = S.cart.map(function (l, i) {
      var it = lineItem(l); if (!it) return '';
      var u = it.units[l.u], need = l.qty * u.factor, cr = CR.rows.find(function (r) { return r.i === i; });
      return '<tr' + (need > it.qty + 1e-9 ? ' class="bad"' : '') + '><td><b>' + esc(it.name) + '</b>' + (need > it.qty + 1e-9 ? '<div class="stk">⛔ بلا رصيد كافٍ — المتاح ' + qfmt(Math.max(it.qty, 0)) + ' ' + esc(it.units[0].name) + '</div>' : '') + (u.below_cost ? '<div class="stk">⚠ أقل من التكلفة</div>' : (u.below_last ? '<div class="stk">⚠ أقل من آخر شراء</div>' : '')) + '</td>' +
        '<td>' + (it.units.length <= 4 ? '<div class="pos-seg">' + it.units.map(function (x, k) { return '<button type="button" class="' + (k === l.u ? 'on' : '') + '" ' + (x.price > 0 ? '' : 'disabled ') + 'onclick="Pos.unit(' + i + ',' + k + ')" title="' + fmt(x.price) + '">' + esc(x.name) + '</button>'; }).join('') + '</div><div style="font-size:11px;color:#64748b">' + fmt(u.price) + ' / ' + esc(u.name) + '</div>' :
          '<select onchange="Pos.unit(' + i + ',this.value)">' + it.units.map(function (x, k) { return '<option value="' + k + '"' + (k === l.u ? ' selected' : '') + (x.price > 0 ? '' : ' disabled') + '>' + esc(x.name) + ' — ' + fmt(x.price) + '</option>'; }).join('') + '</select>') + '</td>' +
        '<td>' + priceCell(l, it, i) + '</td>' +
        '<td><div class="qs"><button type="button" onclick="Pos.step(' + i + ',-1)">−</button><input class="q" type="number" min="0.001" step="any" value="' + l.qty + '" onchange="Pos.qty(' + i + ',this.value)"><button type="button" onclick="Pos.step(' + i + ',1)">+</button></div></td>' +
        '<td><div class="pos-d"><input type="number" min="0" step="any" value="' + (l.dv || '') + '" placeholder="خصم" onchange="Pos.lineDisc(' + i + ',this.value,null)"><select onchange="Pos.lineDisc(' + i + ',null,this.value)"><option value="p"' + (l.dt !== 'a' ? ' selected' : '') + '>٪</option><option value="a"' + (l.dt === 'a' ? ' selected' : '') + '>مبلغ</option></select></div></td>' +
        '<td style="font-weight:700">' + (cr && cr.disc > 0 ? '<s style="color:#94a3b8;font-weight:400">' + fmt(cr.gross) + '</s><br>' + fmt(cr.final) : fmt(l.qty * lp(l, it))) + '</td><td><button class="x" title="حذف" onclick="Pos.del(' + i + ')">✕</button></td></tr>';
    }).join('');
    c.innerHTML = custBar() + (S.cart.length ? '<table class="pos-cart"><thead><tr><th>المنتج</th><th>الوحدة</th><th>السعر</th><th>الكمية</th><th>خصم</th><th>الإجمالي</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>' + (S.cart.length ? '<div class="pos-d" style="margin-top:8px"><span style="font-size:13px;color:#334155">خصم الفاتورة:</span><input type="number" min="0" step="any" value="' + (curTab().idv || '') + '" placeholder="0" onchange="Pos.invDisc(this.value,null)"><select onchange="Pos.invDisc(null,this.value)"><option value="p"' + (curTab().idt !== 'a' ? ' selected' : '') + '>٪</option><option value="a"' + (curTab().idt === 'a' ? ' selected' : '') + '>مبلغ</option></select></div>' : '') : '<div class="pos-empty">السلة فارغة</div>') +
      '<div class="pos-tot">' + (t.disc > 0 ? '<div class="r"><span>قبل الخصم</span><span>' + fmt(t.gross) + '</span></div><div class="r" style="color:#b91c1c"><span>الخصم (' + t.eff.toFixed(1).replace('.0', '') + '%)</span><span>-' + fmt(t.disc) + '</span></div>' : '') + (t.rate ? '<div class="r"><span>قبل الضريبة</span><span>' + fmt(t.sub) + '</span></div><div class="r"><span>ضريبة ' + t.rate + '%</span><span>' + fmt(t.tax) + '</span></div>' : '') +
      '<div class="r g"><span>الإجمالي</span><span>' + fmt(t.total) + '</span></div></div>' +
      warnBox() +
      '<button class="pos-pay" ' + (S.cart.length && !warnings().block.length ? '' : 'disabled') + ' onclick="Pos.payDialog()">💳 الدفع (F9)</button>' +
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
    if (!S.cart.length || warnings().block.length) return;
    var t = totals(), ms = S.cfg.methods || [];
    var rows = ms.map(function (m) {
      return '<div class="pos-f"><label>' + esc(m.name) + (m.ready ? '' : ' <small style="color:#dc2626">(بلا حساب)</small>') + '</label><input class="pAmt" data-m="' + esc(m.code) + '" type="number" min="0" step="0.01" inputmode="decimal"' + (m.ready ? '' : ' disabled') + '></div>' +
        (m.requires_reference ? '<div class="pos-f pRefRow" data-m="' + esc(m.code) + '" style="display:none"><label>رقم العملية</label><input class="pRef" data-m="' + esc(m.code) + '" style="text-align:right" placeholder="رقم المرجع / العملية"></div>' : '');
    }).join('');
    var firstCash = ms.find(function (m) { return m.kind === 'cash' && m.ready; }), firstCard = ms.find(function (m) { return m.kind !== 'cash' && m.ready; });
    modal('<h3>💳 الدفع</h3><div class="pos-sum"><div class="r big"><span>المطلوب</span><span id="pTotal">' + fmt(t.total) + '</span></div></div>' + rows +
      '<div style="display:flex;gap:8px;margin:6px 0;flex-wrap:wrap">' + (firstCash ? '<button class="pos-btn" onclick="Pos.fill(\'' + esc(firstCash.code) + '\')">كاملاً ' + esc(firstCash.name) + '</button>' : '') +
      (firstCard ? '<button class="pos-btn" onclick="Pos.fill(\'' + esc(firstCard.code) + '\')">كاملاً ' + esc(firstCard.name) + '</button>' : '') + '</div>' +
      (S.cust ? '<div class="pos-sum" style="background:#fffbeb">👤 <b>' + esc(S.cust.name) + '</b> — رصيده ' + fmt(S.cust.balance) + (S.cust.credit_limit > 0 ? ' · الحد ' + fmt(S.cust.credit_limit) : ' · بلا حد') + '<div style="font-size:12px;color:#92400e;margin-top:4px">أي مبلغ غير مدفوع يُسجَّل آجلاً على حسابه (استحقاق ' + (S.cust.payment_terms_days || 0) + ' يوم)</div></div>' : '') +
      '<div class="pos-sum"><div class="r"><span>المستلم</span><b id="pRec">0.00</b></div><div class="r"><span id="pLbl">المتبقي</span><b id="pRem" class="pos-bad">' + fmt(t.total) + '</b></div></div>' +
      '<div id="pErr"></div><div style="display:flex;gap:8px"><button class="pos-btn pri" id="pGo" style="flex:2;padding:13px;font-size:17px" disabled onclick="Pos.confirmPay()">✔ إتمام البيع</button><button class="pos-btn" style="flex:1" onclick="Pos.closeModal()">إلغاء</button></div>');
    Array.prototype.forEach.call(document.querySelectorAll('.pAmt'), function (el) {
      el.addEventListener('input', recalcPay);
      el.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !$('pGo').disabled) confirmPay(); });
    });
    var f = document.querySelector('.pAmt:not([disabled])'); if (f) f.focus(); recalcPay();
  }
  function payVals() {
    var v = {}; Array.prototype.forEach.call(document.querySelectorAll('.pAmt'), function (el) { var n = parseFloat(el.value) || 0; if (n > 0) v[el.dataset.m] = n; }); return v;
  }
  function kindOf(code) { var m = (S.cfg.methods || []).find(function (x) { return x.code === code; }); return m ? m.kind : ''; }
  function recalcPay() {
    var t = totals(), v = payVals(), rec = 0, cash = 0;
    Object.keys(v).forEach(function (k) { rec += v[k]; if (kindOf(k) === 'cash') cash += v[k]; });
    Array.prototype.forEach.call(document.querySelectorAll('.pRefRow'), function (r) { r.style.display = v[r.dataset.m] ? 'flex' : 'none'; });
    var diff = Math.round((rec - t.total) * 100) / 100, noncash = rec - cash;
    $('pRec').textContent = fmt(rec);
    var rem = $('pRem'), lbl = $('pLbl');
    if (diff >= 0) { lbl.textContent = 'الباقي للعميل'; rem.textContent = fmt(diff); rem.className = 'pos-ok'; }
    else if (S.cust) { lbl.textContent = 'آجل على العميل'; rem.textContent = fmt(-diff); rem.className = 'pos-bad'; }
    else { lbl.textContent = 'المتبقي'; rem.textContent = fmt(-diff); rem.className = 'pos-bad'; }
    $('pGo').disabled = (diff < 0 && !S.cust) || noncash > t.total + 0.001 || diff > cash + 0.001;
    $('pGo').textContent = (diff < 0 && S.cust) ? (rec > 0 ? '✔ إتمام البيع (دفع جزئي + آجل)' : '✔ إتمام البيع آجلاً') : '✔ إتمام البيع';
  }
  function fill(code) {
    var t = totals(); Array.prototype.forEach.call(document.querySelectorAll('.pAmt'), function (el) { el.value = ''; });
    var el = document.querySelector('.pAmt[data-m="' + code + '"]'); if (el) { el.value = t.total.toFixed(2); } recalcPay();
  }
  async function confirmPay() {
    if (S.busy) return; var pin = $('pPin') ? $('pPin').value : null; S.busy = true; $('pGo').disabled = true; $('pErr').innerHTML = '';
    var v = payVals(), payments = [];
    Object.keys(v).forEach(function (k) { var r = document.querySelector('.pRef[data-m="' + k + '"]'); payments.push({ method: k, amount: v[k], reference: r ? r.value : null }); });
    var lines = S.cart.map(function (l) { var it = lineItem(l); return { item_code: it.code, unit_name: it.units[l.u].name, qty: l.qty, unit_price: l.p != null ? l.p : undefined, discount_pct: l.dt !== 'a' ? (parseFloat(l.dv) || 0) : 0, discount_amount: l.dt === 'a' ? (parseFloat(l.dv) || 0) : 0 }; });
    var tb = curTab();
    try {
      var sale = await window.api('POST', '/api/pos/sales', { session_id: S.session.id, lines: lines, payments: payments, customer_code: S.cust ? S.cust.code : null, discount_pct: tb.idt !== 'a' ? (parseFloat(tb.idv) || 0) : 0, discount_amount: tb.idt === 'a' ? (parseFloat(tb.idv) || 0) : 0, override_pin: pin || null });
      if (S.tabs.length > 1) { S.tabs.splice(S.cur, 1); S.cur = Math.max(0, S.cur - 1); } else { S.cart = []; S.cust = null; curTab().idv = 0; }
      S.lastSale = sale; S.busy = false;
      S.session = await curSession();
      loadCatalog(true).catch(function () { });
      showReceipt(sale, true); var p = panel('pos_start'); if (p) renderCashier(p);
    } catch (e) {
      S.busy = false; $('pGo').disabled = false; var m = String(e.message || e);
      if (m.indexOf('CREDIT_LIMIT') >= 0 || m.indexOf('BELOW_') >= 0 || m.indexOf('PRICE') >= 0 || m.indexOf('DISCOUNT') >= 0 || m.indexOf('رمز اعتماد') >= 0) {
        var had = $('pPin') ? $('pPin').value : '';
        $('pErr').innerHTML = '<div class="pos-err">' + esc(m.replace(/\[[A-Z_]+\]/g, '').trim()) + '</div><div class="pos-f"><label>رمز اعتماد المدير</label><input id="pPin" type="password" autocomplete="off" value="' + esc(had) + '"></div>' +
          '<div class="pos-hint">اطلب من المدير إدخال رمزه ثم اضغط إتمام البيع مجدداً.</div>';
        var pi = $('pPin'); if (pi) pi.focus();
      } else $('pErr').innerHTML = '<div class="pos-err">' + esc(m) + '</div>';
    }
  }

  function receiptHtml(sale) {
    var d = new Date(sale.created_at || Date.now());
    return '<div class="rcpt"><h4>LEGEND D</h4><div style="text-align:center">إيصال بيع ' + esc(sale.sale_no) + '</div><div style="text-align:center">' + d.toLocaleString('ar-EG') + '</div><div class="l"></div>' +
      '<table>' + sale.lines.map(function (l) { return '<tr><td colspan="3"><b>' + esc(l.name) + '</b></td></tr><tr><td>' + qfmt(l.qty) + ' ' + esc(l.unit_name) + ' × ' + fmt(l.unit_price) + '</td><td></td><td style="text-align:left">' + fmt(l.line_total + (l.discount || 0)) + '</td></tr>' + (l.discount ? '<tr><td>خصم</td><td></td><td style="text-align:left">-' + fmt(l.discount) + '</td></tr>' : ''); }).join('') + '</table><div class="l"></div>' +
      '<table>' + (sale.tax_amount ? '<tr><td>قبل الضريبة</td><td style="text-align:left">' + fmt(sale.subtotal) + '</td></tr><tr><td>الضريبة</td><td style="text-align:left">' + fmt(sale.tax_amount) + '</td></tr>' : '') +
      (sale.discount_amount ? '<tr><td>إجمالي الخصم</td><td style="text-align:left">-' + fmt(sale.discount_amount) + '</td></tr>' : '') + '<tr><td><b>الإجمالي</b></td><td style="text-align:left"><b>' + fmt(sale.total) + '</b></td></tr>' +
      sale.payments.map(function (p) { return '<tr><td>' + esc(p.label) + '</td><td style="text-align:left">' + fmt(p.received) + '</td></tr>'; }).join('') +
      (sale.change ? '<tr><td>الباقي</td><td style="text-align:left">' + fmt(sale.change) + '</td></tr>' : '') + '</table><div class="l"></div>' +
      (sale.credit_amount > 0 ? '<table><tr><td>العميل</td><td style="text-align:left">' + esc(sale.customer_name) + '</td></tr><tr><td><b>آجل على الحساب</b></td><td style="text-align:left"><b>' + fmt(sale.credit_amount) + '</b></td></tr>' +
        '<tr><td>رصيد العميل الحالي</td><td style="text-align:left">' + fmt(sale.customer_balance) + '</td></tr>' + (sale.due_date ? '<tr><td>تاريخ الاستحقاق</td><td style="text-align:left">' + esc(sale.due_date) + '</td></tr>' : '') + '</table><div class="l"></div>' : (sale.customer_code && sale.customer_code !== 'CASH' ? '<div>العميل: ' + esc(sale.customer_name) + '</div><div class="l"></div>' : '')) +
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

  /* ---- العميل ---- */
  function custBar() {
    var c = S.cust;
    return '<div class="pos-cust' + (c ? ' cr' : '') + '"><div><div class="nm">' + (c ? '👤 ' + esc(c.name) : '👤 عميل نقدي') + '</div>' +
      '<div class="sub">' + (c ? 'رصيده: ' + fmt(c.balance) + (c.credit_limit > 0 ? ' · الحد: ' + fmt(c.credit_limit) : ' · بلا حد') + ' · سداد ' + (c.payment_terms_days || 0) + ' يوم' : 'دفع كامل فوري') + '</div></div><span class="sp"></span>' +
      '<button class="pos-btn" onclick="Pos.pickCust()">' + (c ? 'تغيير العميل' : 'عميل تجاري / آجل') + '</button>' + (c ? '<button class="pos-btn" onclick="Pos.setCust(null)">نقدي</button>' : '') + '</div>';
  }
  async function pickCust(q) {
    modal('<h3>👤 اختيار العميل</h3><input id="cuQ" class="pos-search" style="font-size:16px;padding:10px" placeholder="ابحث بالاسم أو الجوال أو الكود…" value="' + esc(q || '') + '">' +
      '<div id="cuList" style="margin-top:8px;max-height:46vh;overflow:auto"></div>' +
      '<div style="display:flex;gap:8px;margin-top:10px"><button class="pos-btn pri" style="flex:1" onclick="Pos.newCust()">＋ عميل جديد</button><button class="pos-btn" style="flex:1" onclick="Pos.setCust(null)">عميل نقدي</button><button class="pos-btn" onclick="Pos.closeModal()">إغلاق</button></div>');
    var inp = $('cuQ'), tm;
    inp.addEventListener('input', function () { clearTimeout(tm); tm = setTimeout(function () { loadCust(inp.value); }, 250); });
    inp.focus(); loadCust(q || '');
  }
  async function loadCust(q) {
    var box = $('cuList'); if (!box) return;
    try {
      S._custs = await window.api('GET', '/api/pos/customer-search?q=' + encodeURIComponent(q || ''));
      box.innerHTML = S._custs.length ? S._custs.map(function (c, i) {
        return '<div class="pos-crow" onclick="Pos.setCust(' + i + ')"><div><b>' + esc(c.name) + '</b><div style="color:#64748b;font-size:12px">' + esc(c.code) + (c.phone ? ' · ' + esc(c.phone) : '') + '</div></div>' +
          '<div style="text-align:left"><div class="' + (c.balance > 0 ? 'pos-bad' : 'pos-ok') + '">' + fmt(c.balance) + '</div><div style="color:#64748b;font-size:11px">' + (c.credit_limit > 0 ? 'حد ' + fmt(c.credit_limit) : 'بلا حد') + '</div></div></div>';
      }).join('') : '<div class="pos-empty">لا نتائج — يمكنك إضافة عميل جديد</div>';
    } catch (e) { box.innerHTML = '<div class="pos-err">' + esc(e.message || e) + '</div>'; }
  }
  function setCust(i) {
    S.cust = (i === null || i === undefined) ? null : S._custs[i];
    closeModal(); renderCart();
  }
  function newCust() {
    modal('<h3>＋ عميل جديد</h3><div class="pos-form"><div class="pos-f"><label>الاسم</label><input id="ncName" style="text-align:right"></div>' +
      '<div class="pos-f"><label>الجوال</label><input id="ncPhone"></div><div class="pos-f"><label>مدة السداد (يوم)</label><input id="ncTerms" type="number" min="0" value="0"></div>' +
      '<div class="pos-f"><label>حد الائتمان (0=بلا حد)</label><input id="ncLimit" type="number" min="0" step="0.01" value="0"></div></div><div id="ncErr"></div>' +
      '<div style="display:flex;gap:8px"><button class="pos-btn pri" style="flex:2" onclick="Pos.saveCust()">حفظ واختيار العميل</button><button class="pos-btn" style="flex:1" onclick="Pos.closeModal()">إلغاء</button></div>');
    $('ncName').focus();
  }
  async function saveCust() {
    var name = $('ncName').value.trim(); if (name.length < 2) { $('ncErr').innerHTML = '<div class="pos-err">اكتب اسم العميل</div>'; return; }
    try {
      var c = await window.api('POST', '/api/pos/customers', { name: name, phone: $('ncPhone').value || null, payment_terms_days: parseInt($('ncTerms').value, 10) || 0, credit_limit: parseFloat($('ncLimit').value) || 0 });
      S.cust = c; closeModal(); renderCart();
    } catch (e) { $('ncErr').innerHTML = '<div class="pos-err">' + esc(e.message || e) + '</div>'; }
  }

  /* ---- تسديد فواتير آجلة من الجلسة ---- */
  var OPENINV = [];
  function settle() {
    var ms = (S.cfg.methods || []).filter(function (m) { return m.ready && m.kind !== 'credit'; });
    modal('<h3>💰 تسديد فواتير آجلة</h3><input id="stQ" class="pos-search" style="font-size:16px;padding:10px" placeholder="ابحث باسم العميل أو جواله أو رقم الفاتورة…">' +
      '<div id="stList" style="margin-top:8px;max-height:36vh;overflow:auto"></div>' +
      '<div class="pos-f"><label>طريقة الدفع</label><select id="stMethod" style="flex:1;padding:8px;border:1px solid #cbd5e1;border-radius:10px" onchange="Pos.stMethod()">' + ms.map(function (m) { return '<option value="' + esc(m.code) + '" data-ref="' + (m.requires_reference ? 1 : 0) + '">' + esc(m.name) + '</option>'; }).join('') + '</select></div>' +
      '<div class="pos-f" id="stRefRow" style="display:none"><label>رقم العملية</label><input id="stRef" style="text-align:right"></div>' +
      '<div class="pos-sum"><div class="r big"><span>المبلغ المقبوض</span><span id="stTot">0.00</span></div></div><div id="stErr"></div>' +
      '<div style="display:flex;gap:8px"><button class="pos-btn pri" style="flex:2" id="stGo" onclick="Pos.doSettle()">✔ قبض وتسجيل السند</button><button class="pos-btn" style="flex:1" onclick="Pos.closeModal()">إغلاق</button></div>');
    var inp = $('stQ'), tm; inp.addEventListener('input', function () { clearTimeout(tm); tm = setTimeout(loadOpen, 300); }); inp.focus(); stMethod(); loadOpen();
  }
  function stMethod() { var o = $('stMethod') && $('stMethod').selectedOptions[0]; if ($('stRefRow')) $('stRefRow').style.display = o && o.dataset.ref === '1' ? 'flex' : 'none'; }
  async function loadOpen() {
    var box = $('stList'); if (!box) return;
    try {
      OPENINV = await window.api('GET', '/api/customer-receipts/open-invoices?q=' + encodeURIComponent($('stQ').value || ''));
      box.innerHTML = OPENINV.length ? '<table class="pos-tbl"><thead><tr><th>الفاتورة</th><th>العميل</th><th>الاستحقاق</th><th>المتبقي</th><th>يُقبض</th></tr></thead><tbody>' + OPENINV.map(function (i, k) {
        return '<tr><td><b>' + esc(invLbl(i.inv_number)) + '</b></td><td>' + esc(i.customer_name || i.customer_code) + '</td><td>' + esc(i.due_date) + (i.days_overdue ? ' <span class="pos-bad">(' + i.days_overdue + ' يوم)</span>' : '') + '</td><td>' + fmt(i.outstanding) + '</td>' +
          '<td><input class="stA" data-k="' + k + '" type="number" min="0" step="0.01" max="' + i.outstanding + '" style="width:90px"> <button class="pos-btn" style="padding:3px 8px" onclick="Pos.stFull(' + k + ')">كامل</button></td></tr>';
      }).join('') + '</tbody></table>' : '<div class="pos-empty">لا توجد فواتير آجلة مفتوحة' + ($('stQ').value ? ' لهذا البحث' : '') + '</div>';
      Array.prototype.forEach.call(document.querySelectorAll('.stA'), function (el) { el.addEventListener('input', stSum); }); stSum();
    } catch (e) { box.innerHTML = '<div class="pos-err">' + esc(e.message || e) + '</div>'; }
  }
  function stFull(k) { var el = document.querySelector('.stA[data-k="' + k + '"]'); if (el) { el.value = OPENINV[k].outstanding; stSum(); } }
  function stSum() { var t = 0; Array.prototype.forEach.call(document.querySelectorAll('.stA'), function (el) { t += parseFloat(el.value) || 0; }); if ($('stTot')) $('stTot').textContent = fmt(t); }
  async function doSettle() {
    var by = {}, any = false;
    Array.prototype.forEach.call(document.querySelectorAll('.stA'), function (el) {
      var v = parseFloat(el.value) || 0; if (v <= 0) return; var i = OPENINV[parseInt(el.dataset.k, 10)];
      (by[i.customer_code] = by[i.customer_code] || []).push({ inv_number: i.inv_number, amount: v }); any = true;
    });
    if (!any) { $('stErr').innerHTML = '<div class="pos-err">اكتب مبلغاً على فاتورة واحدة على الأقل</div>'; return; }
    var codes = Object.keys(by); if (codes.length > 1) { $('stErr').innerHTML = '<div class="pos-err">اختر فواتير عميل واحد في كل عملية قبض</div>'; return; }
    $('stGo').disabled = true; $('stErr').innerHTML = '';
    try {
      var r = await window.api('POST', '/api/pos/settlements', { session_id: S.session.id, customer_code: codes[0], method: $('stMethod').value, reference: $('stRef') ? $('stRef').value || null : null, allocations: by[codes[0]] });
      S.session = r.session; var p = panel('pos_start'); if (p) renderCashier(p);
      modal('<h3>✅ تم قبض السداد</h3><div class="pos-sum"><div class="r"><span>السند</span><b>' + esc(r.receipt_number) + '</b></div><div class="r"><span>العميل</span><b>' + esc(r.customer_name) + '</b></div>' +
        '<div class="r"><span>المقبوض (' + esc(r.method) + ')</span><b class="pos-ok">' + fmt(r.amount) + '</b></div><div class="r"><span>رصيد العميل المتبقي</span><b>' + fmt(r.balance) + '</b></div></div>' +
        '<button class="pos-btn pri" style="width:100%" onclick="Pos.closeModal()">تم</button>');
    } catch (e) { $('stGo').disabled = false; $('stErr').innerHTML = '<div class="pos-err">' + esc(e.message || e) + '</div>'; }
  }

  /* ---- مرتجع / إلغاء بيع ---- */
  var RS = { list: [], sale: null };
  function returns() {
    modal('<h3>↩ مرتجع / إلغاء بيع</h3><input id="rtQ" class="pos-search" style="font-size:16px;padding:10px" placeholder="رقم العملية PS-… أو رقم الفاتورة أو اسم العميل (اتركه فارغاً لآخر العمليات)">' +
      '<div id="rtBody" style="margin-top:8px"></div>');
    var inp = $('rtQ'), tm; inp.addEventListener('input', function () { clearTimeout(tm); tm = setTimeout(rtSearch, 300); }); inp.focus(); rtSearch();
  }
  async function rtSearch() {
    var b = $('rtBody'); if (!b) return; RS.sale = null;
    try {
      RS.list = await window.api('GET', '/api/pos/sales/lookup?q=' + encodeURIComponent($('rtQ').value || ''));
      b.innerHTML = RS.list.length ? '<div style="max-height:52vh;overflow:auto"><table class="pos-tbl"><thead><tr><th>العملية</th><th>الوقت</th><th>العميل</th><th>الإجمالي</th><th></th></tr></thead><tbody>' + RS.list.map(function (x, i) {
        return '<tr><td><b>' + esc(x.sale_no) + '</b>' + (x.has_returns ? ' <span class="pos-bad" style="font-size:11px">(عليها مرتجع)</span>' : '') + '</td><td>' + new Date(x.created_at).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }) + '</td><td>' + esc(x.customer_name) + '</td><td><b>' + fmt(x.total) + '</b></td><td><button class="pos-btn pri" onclick="Pos.rtPick(' + i + ')">اختيار</button></td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="pos-empty">لا توجد عمليات مطابقة</div>';
      b.insertAdjacentHTML('beforeend', '<div style="margin-top:10px"><button class="pos-btn" onclick="Pos.closeModal()">إغلاق</button></div>');
    } catch (e) { b.innerHTML = '<div class="pos-err">' + esc(e.message || e) + '</div>'; }
  }
  function rtPick(i) {
    var x = RS.sale = RS.list[i], isCash = x.customer_code === 'CASH', mine = x.session_id === S.session.id && !x.has_returns;
    var ms = (S.cfg.methods || []).filter(function (m) { return m.ready && m.kind !== 'credit'; });
    $('rtBody').innerHTML = '<div class="pos-sum"><div class="r"><span>العملية</span><b>' + esc(x.sale_no) + ' — ' + esc(x.inv_number) + '</b></div><div class="r"><span>العميل</span><b>' + esc(x.customer_name) + '</b></div><div class="r"><span>الإجمالي</span><b>' + fmt(x.total) + '</b></div>' +
      x.payments.map(function (p) { return '<div class="r"><span>' + esc(p.label) + '</span><span>' + fmt(p.amount) + '</span></div>'; }).join('') + (x.credit_amount ? '<div class="r"><span>آجل</span><span class="pos-bad">' + fmt(x.credit_amount) + '</span></div>' : '') + '</div>' +
      '<table class="pos-tbl"><thead><tr><th>الصنف</th><th>الوحدة</th><th>المباع</th><th>مرتجع سابق</th><th>يُرجَع الآن</th></tr></thead><tbody>' + x.lines.map(function (l, k) {
        return '<tr><td>' + esc(l.name) + '</td><td>' + esc(l.unit_name) + ' × ' + fmt(l.unit_price) + (l.discount ? '<div style="font-size:11px;color:#b91c1c">خصم ' + fmt(l.discount) + '</div>' : '') + '</td><td>' + qfmt(l.unit_qty) + '</td><td>' + qfmt(l.returned_qty) + '</td><td>' + (l.returnable_qty > 0 ? '<input class="rtA" data-k="' + k + '" type="number" min="0" max="' + l.returnable_qty + '" step="any" style="width:80px"> <button class="pos-btn" style="padding:2px 8px" onclick="Pos.rtAll(' + k + ')">الكل</button>' : '—') + '</td></tr>';
      }).join('') + '</tbody></table>' +
      '<div class="pos-f"><label>صرف المبلغ</label><select id="rtMethod" style="flex:1;padding:8px;border:1px solid #cbd5e1;border-radius:10px" onchange="Pos.rtMethod()">' + (isCash ? '' : '<option value="">— تخفيض رصيد العميل (بلا صرف) —</option>') +
      ms.map(function (m) { return '<option value="' + esc(m.code) + '" data-ref="' + (m.requires_reference ? 1 : 0) + '">' + esc(m.name) + '</option>'; }).join('') + '</select></div>' +
      '<div class="pos-f" id="rtRefRow" style="display:none"><label>رقم العملية</label><input id="rtRef" style="text-align:right"></div>' +
      '<div class="pos-f"><label>السبب</label><input id="rtReason" style="text-align:right"></div><div id="rtErr"></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="pos-btn pri" style="flex:2" id="rtGo" onclick="Pos.rtDo()">↩ تنفيذ المرتجع</button>' +
      (mine ? '<button class="pos-btn dan" style="flex:1" onclick="Pos.rtVoid()">🗑 إلغاء البيع كاملاً</button>' : '') + '<button class="pos-btn" style="flex:1" onclick="Pos.returns()">رجوع</button></div>' +
      (mine ? '' : '<div class="pos-hint" style="margin-top:6px">إلغاء البيع الكامل متاح لعمليات الجلسة الحالية التي لا مرتجع عليها؛ غير ذلك استخدم المرتجع.</div>');
    rtMethod();
  }
  function rtMethod() { var o = $('rtMethod') && $('rtMethod').selectedOptions[0]; if ($('rtRefRow')) $('rtRefRow').style.display = o && o.dataset.ref === '1' ? 'flex' : 'none'; }
  function rtAll(k) { var el = document.querySelector('.rtA[data-k="' + k + '"]'); if (el) el.value = RS.sale.lines[k].returnable_qty; }
  function rtPinBox(m) {
    var had = $('rtPin') ? $('rtPin').value : '';
    $('rtErr').innerHTML = '<div class="pos-err">' + esc(m.replace(/\[[A-Z_]+\]/g, '').trim()) + '</div><div class="pos-f"><label>رمز اعتماد المدير</label><input id="rtPin" type="password" autocomplete="off" value="' + esc(had) + '"></div><div class="pos-hint">أدخل الرمز ثم اضغط التنفيذ مجدداً.</div>';
    var pi = $('rtPin'); if (pi) pi.focus();
  }
  async function rtDo() {
    var x = RS.sale, lines = [];
    Array.prototype.forEach.call(document.querySelectorAll('.rtA'), function (el) { var v = parseFloat(el.value) || 0; if (v > 0) lines.push({ sale_line_id: x.lines[parseInt(el.dataset.k, 10)].id, qty: v }); });
    if (!lines.length) { $('rtErr').innerHTML = '<div class="pos-err">اكتب كمية المرتجع لبند واحد على الأقل</div>'; return; }
    var pin = $('rtPin') ? $('rtPin').value : null; $('rtGo').disabled = true; $('rtErr').innerHTML = $('rtPin') ? $('rtErr').innerHTML : '';
    try {
      var r = await window.api('POST', '/api/pos/returns', { session_id: S.session.id, sale_no: x.sale_no, lines: lines, refund_method: $('rtMethod').value || null, reference: $('rtRef') ? $('rtRef').value || null : null, reason: $('rtReason').value || null, override_pin: pin || null });
      S.session = r.session; var p = panel('pos_start'); if (p) renderCashier(p); loadCatalog(true).catch(function () { });
      S.lastReturn = r; modal('<h3>✅ تم المرتجع ' + esc(r.return_no) + '</h3><div style="border:1px dashed #cbd5e1;border-radius:10px;padding:10px;margin:10px 0;background:#fff">' + returnHtml(r) + '</div>' +
        '<div style="display:flex;gap:8px"><button class="pos-btn pri" style="flex:1" onclick="Pos.printRet()">🖨 طباعة</button><button class="pos-btn" style="flex:1" onclick="Pos.closeModal()">إغلاق</button></div>');
    } catch (e) {
      $('rtGo').disabled = false; var m = String(e.message || e);
      if (m.indexOf('[RETURN]') >= 0 || m.indexOf('رمز اعتماد') >= 0) rtPinBox(m); else $('rtErr').innerHTML = '<div class="pos-err">' + esc(m) + '</div>';
    }
  }
  async function rtVoid() {
    var x = RS.sale; if (!confirm('إلغاء عملية البيع ' + x.sale_no + ' بالكامل؟ ستُلغى فاتورتها وسندات قبضها ويعود المخزون.')) return;
    var pin = $('rtPin') ? $('rtPin').value : null; $('rtErr').innerHTML = $('rtPin') ? $('rtErr').innerHTML : '';
    try {
      var r = await window.api('POST', '/api/pos/sales/' + encodeURIComponent(x.sale_no) + '/void', { session_id: S.session.id, reason: $('rtReason').value || null, override_pin: pin || null });
      S.session = r.session; var p = panel('pos_start'); if (p) renderCashier(p); loadCatalog(true).catch(function () { });
      modal('<h3>✅ أُلغي البيع ' + esc(r.sale_no) + '</h3><div class="pos-sum"><div class="r"><span>الفاتورة الملغاة</span><b>' + esc(r.inv_number) + '</b></div><div class="r"><span>المبلغ</span><b>' + fmt(r.total) + '</b></div></div><div class="pos-hint">أُعيدت الكميات للمخزون وأُلغيت سندات القبض. أعد المبلغ للعميل من الدرج.</div><button class="pos-btn pri" style="width:100%;margin-top:8px" onclick="Pos.closeModal()">تم</button>');
    } catch (e) {
      var m = String(e.message || e);
      if (m.indexOf('[VOID]') >= 0 || m.indexOf('رمز اعتماد') >= 0) rtPinBox(m); else $('rtErr').innerHTML = '<div class="pos-err">' + esc(m) + '</div>';
    }
  }
  function returnHtml(r) {
    var d = new Date(r.created_at || Date.now());
    return '<div class="rcpt"><h4>LEGEND D</h4><div style="text-align:center">إيصال مرتجع ' + esc(r.return_no) + '</div><div style="text-align:center">' + d.toLocaleString('ar-EG') + '</div><div class="l"></div>' +
      '<table>' + r.lines.map(function (l) { return '<tr><td>' + esc(l.name) + ' — ' + qfmt(l.qty) + ' ' + esc(l.unit_name) + '</td><td style="text-align:left">' + fmt(l.line_total) + '</td></tr>'; }).join('') + '</table><div class="l"></div>' +
      '<table><tr><td>عن العملية</td><td style="text-align:left">' + esc(r.sale_no) + '</td></tr><tr><td><b>قيمة المرتجع</b></td><td style="text-align:left"><b>' + fmt(r.total) + '</b></td></tr>' +
      (r.refund_amount ? '<tr><td>المصروف (' + esc(r.refund_method) + ')</td><td style="text-align:left">' + fmt(r.refund_amount) + '</td></tr>' : '') +
      (r.customer_code !== 'CASH' ? '<tr><td>العميل</td><td style="text-align:left">' + esc(r.customer_name) + '</td></tr><tr><td>رصيده بعد المرتجع</td><td style="text-align:left">' + fmt(r.customer_balance) + '</td></tr>' : '') + '</table><div class="l"></div>' +
      '<div style="text-align:center">' + esc(r.created_by || '') + '</div></div>';
  }
  function printReturn() {
    var r = S.lastReturn; if (!r) return;
    var f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden'; document.body.appendChild(f);
    var d = f.contentWindow.document; d.open();
    d.write('<html dir="rtl"><head><meta charset="utf-8"><style>body{margin:0}.rcpt{font-family:monospace;direction:rtl;width:72mm;margin:0 auto;font-size:12px;color:#000}.rcpt h4{text-align:center;margin:4px 0}.rcpt table{width:100%;border-collapse:collapse}.rcpt td{padding:2px 0;vertical-align:top}.rcpt .l{border-top:1px dashed #000;margin:6px 0}@page{margin:3mm}</style></head><body>' + returnHtml(r) + '</body></html>');
    d.close(); f.contentWindow.focus(); setTimeout(function () { f.contentWindow.print(); setTimeout(function () { f.remove(); }, 1500); }, 250);
  }

  /* ---- إغلاق الجلسة ---- */
  function closeDialog() {
    if (anyUnpaid() && !confirm('توجد فواتير مفتوحة بها أصناف غير مدفوعة. متابعة الإغلاق؟')) return;
    modal('<h3>⏹ إغلاق الجلسة ' + esc(S.session.code) + '</h3><div class="pos-sum"><div class="r"><span>عدد الفواتير</span><b>' + S.session.sales_count + '</b></div><div class="r"><span>إجمالي المبيعات</span><b>' + fmt(S.session.sales_total) + '</b></div>' + (S.session.settle_total ? '<div class="r"><span>تسديدات آجل مقبوضة</span><b>' + fmt(S.session.settle_total) + '</b></div>' : '') + (S.session.refund_total ? '<div class="r"><span>مبالغ مرتجعات مصروفة</span><b>' + fmt(S.session.refund_total) + '</b></div>' : '') + '<div class="r"><span>النقدية المتوقعة بالدرج</span><b>' + fmt(S.session.expected_cash) + '</b></div></div>' +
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
  /* الجلسة الحالية: جلسة المستخدم، أو جلسة مفتوحة اختارها من شاشة الجلسات (S.takeId) */
  async function curSession() {
    if (S.takeId) { try { var t = await window.api('GET', '/api/pos/sessions/' + S.takeId); if (t && t.status === 'open') return t; } catch (e) { } S.takeId = null; }
    return await window.api('GET', '/api/pos/sessions/current');
  }
  function afterClose() { S.takeId = null; S.session = null; resetTabs(); S._closeId = null; openStart(); if (panel('pos_sessions') && panel('pos_sessions').style.display !== 'none') openSessions(); }

  /* ------------------------------------------------------------ الجلسات */
  var SF = { q: '', status: '', cashier: '', diff: '', of: '', ot: '', cf: '', ct: '', sort: '', page: 0 }, SPAGE = 20;
  function sfQuery() {
    var q = ['limit=' + SPAGE, 'offset=' + (SF.page * SPAGE)];
    [['q', 'q'], ['status', 'status'], ['cashier', 'cashier'], ['diff', 'diff'], ['of', 'opened_from'], ['ot', 'opened_to'], ['cf', 'closed_from'], ['ct', 'closed_to'], ['sort', 'sort']].forEach(function (k) { if (SF[k[0]]) q.push(k[1] + '=' + encodeURIComponent(SF[k[0]])); });
    return q.join('&');
  }
  function sfRead() {
    ['q', 'status', 'cashier', 'diff', 'of', 'ot', 'cf', 'ct', 'sort'].forEach(function (k) { var e = $('sf_' + k); if (e) SF[k] = e.value; });
  }
  function sessionsFilter(reset) { sfRead(); if (reset !== false) SF.page = 0; openSessions(true); }
  function sessionsClear() { SF = { q: '', status: '', cashier: '', diff: '', of: '', ot: '', cf: '', ct: '', sort: '', page: 0 }; ['q', 'status', 'cashier', 'diff', 'of', 'ot', 'cf', 'ct', 'sort'].forEach(function (k) { var e = $('sf_' + k); if (e) e.value = ''; }); openSessions(true); }
  function sessionsPage(d) { sfRead(); SF.page = Math.max(0, SF.page + d); openSessions(true); }
  function fdt(v) { return v ? new Date(v).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }) : '—'; }
  function diffCell(s) {
    if (s.difference == null) return '<span style="color:#94a3b8">—</span>';
    if (!s.difference) return '<span class="pos-badge open">✔ مطابق</span>';
    return '<span class="pos-badge" style="background:' + (s.difference < 0 ? '#fee2e2;color:#b91c1c' : '#fef3c7;color:#92400e') + '">' + (s.difference < 0 ? 'نقص ' : 'زيادة ') + fmt(Math.abs(s.difference)) + '</span>';
  }
  async function openSessions(keep) {
    css(); var p = panel('pos_sessions'); if (!p) return;
    if (!keep) { sfRead(); }
    var body = $('sessBody');
    if (!body) {
      var opt = function (v, t) { return '<option value="' + v + '">' + t + '</option>'; };
      p.innerHTML = '<div class="pos-wrap"><div class="pos-card"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:14px"><h3 style="margin:0;color:#12304f;flex:1">🧾 جلسات نقاط البيع</h3><button class="pos-btn" style="padding:9px 16px" onclick="Pos.sessExport()">⬇ تصدير Excel (CSV)</button><button class="pos-btn pri" id="newSessBtn" style="padding:9px 20px" onclick="Pos.newSession()">＋ بدء جلسة جديدة</button></div>' +
        '<div class="pc-cats" id="sfQuick">' + [['today', 'اليوم'], ['yest', 'أمس'], ['w7', 'آخر 7 أيام'], ['m', 'هذا الشهر'], ['all', 'كل الفترات']].map(function (x) { return '<button class="pc-cat" onclick="Pos.sessRange(\'' + x[0] + '\')">' + x[1] + '</button>'; }).join('') + '</div>' +
        '<div class="sf-grid">' +
        '<div class="sf-f"><label>رقم الجلسة</label><input id="sf_q" placeholder="POS-000012"></div>' +
        '<div class="sf-f"><label>الحالة</label><select id="sf_status">' + opt('', 'أي حالة') + opt('open', 'مفتوحة') + opt('closed', 'مغلقة') + '</select></div>' +
        '<div class="sf-f"><label>الكاشير</label><select id="sf_cashier">' + opt('', 'الكل') + '</select></div>' +
        '<div class="sf-f"><label>الفرق</label><select id="sf_diff">' + opt('', 'الكل') + opt('any', 'بها فرق') + opt('short', 'نقص') + opt('over', 'زيادة') + opt('ok', 'مطابقة') + '</select></div>' +
        '<div class="sf-f"><label>الترتيب</label><select id="sf_sort">' + opt('', 'الأحدث أولاً') + opt('oldest', 'الأقدم أولاً') + opt('sales', 'الأعلى مبيعاً') + opt('diff', 'الأكبر فرقاً') + '</select></div>' +
        '<div class="sf-f"><label>فُتحت من</label><input id="sf_of" type="date"></div><div class="sf-f"><label>فُتحت إلى</label><input id="sf_ot" type="date"></div>' +
        '<div class="sf-f"><label>أُغلقت من</label><input id="sf_cf" type="date"></div><div class="sf-f"><label>أُغلقت إلى</label><input id="sf_ct" type="date"></div></div>' +
        '<div style="display:flex;gap:8px;margin-bottom:14px"><button class="pos-btn pri" style="padding:9px 26px" onclick="Pos.sessionsFilter()">🔍 بحث</button><button class="pos-btn" style="padding:9px 18px" onclick="Pos.sessionsClear()">إلغاء الفلتر</button></div>' +
        '<div id="sessBody"><div class="pos-empty">⏳ جارٍ التحميل…</div></div></div></div>';
      ['q', 'status', 'diff', 'of', 'ot', 'cf', 'ct', 'sort'].forEach(function (k) { $('sf_' + k).value = SF[k]; });
      $('sf_q').onkeydown = function (e) { if (e.key === 'Enter') sessionsFilter(); };
      body = $('sessBody');
    } else { body.style.opacity = '.5'; }
    try {
      var r = await window.api('GET', '/api/pos/sessions/search?' + sfQuery()), list = r.items, sm = r.summary; S._sess = {}; list.forEach(function (x) { S._sess[x.id] = x; });
      var cs = $('sf_cashier');
      if (cs && cs.options.length <= 1) { r.cashiers.forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c; cs.appendChild(o); }); cs.value = SF.cashier; }
      var card = function (ic, t, v, c, sub) { return '<div class="sc-card"><span class="ic" style="background:' + (c || '#dbeafe') + '">' + ic + '</span><div><small>' + t + '</small><b>' + v + '</b>' + (sub ? '<em>' + sub + '</em>' : '') + '</div></div>'; };
      var pages = Math.max(1, Math.ceil(r.total / SPAGE)), avg = sm.invoices ? sm.sales_total / sm.invoices : 0, avgS = sm.sessions ? sm.sales_total / sm.sessions : 0;
      var dmax = Math.max.apply(null, [1].concat((r.daily || []).map(function (d) { return d.sales; }))), mtot = (r.methods || []).reduce(function (a, m) { return a + m.total; }, 0) || 1;
      var charts = '<div class="sc-charts"><div class="sc-box"><h4>المبيعات اليومية' + ((r.daily || []).length >= 31 ? ' (آخر 31 يوماً)' : '') + '</h4>' + ((r.daily || []).length ? '<div class="sc-bars">' + r.daily.map(function (d) { return '<div class="sc-col" title="' + d.date + ' — ' + fmt(d.sales) + ' (' + d.invoices + ' فاتورة)"><i style="height:' + Math.max(3, Math.round(d.sales / dmax * 100)) + '%"></i><span>' + d.date.slice(5) + '</span></div>'; }).join('') + '</div>' : '<div class="pos-empty">لا مبيعات</div>') + '</div>' +
        '<div class="sc-box"><h4>توزيع طرق الدفع</h4>' + ((r.methods || []).length ? r.methods.map(function (m) { var pc = m.total / mtot * 100; return '<div class="sc-hb"><span>' + esc(m.name) + '</span><div><i style="width:' + pc.toFixed(1) + '%"></i></div><b>' + fmt(m.total) + ' <small>' + pc.toFixed(0) + '%</small></b></div>'; }).join('') : '<div class="pos-empty">—</div>') + '</div></div>';
      body.style.opacity = '';
      body.innerHTML = '<div class="sc-cards">' + card('🧾', 'الجلسات', sm.sessions, '#dbeafe', sm.open ? sm.open + ' مفتوحة' : '') + card('💰', 'إجمالي المبيعات', fmt(sm.sales_total), '#dcfce7', 'متوسط الجلسة ' + fmt(avgS)) + card('🧮', 'الفواتير', sm.invoices, '#e0e7ff', 'متوسط الفاتورة ' + fmt(avg)) +
        card('⬇', 'إجمالي النقص', fmt(Math.abs(sm.short_total)), '#fee2e2', sm.short_total ? '' : 'لا نقص') + card('⬆', 'إجمالي الزيادة', fmt(sm.over_total), '#fef3c7', sm.over_total ? '' : 'لا زيادة') + card('⚖', 'جلسات بها فرق', sm.with_difference, '#f1f5f9', sm.sessions ? Math.round(sm.with_difference / sm.sessions * 100) + '% من الجلسات' : '') + '</div>' + charts +
        (list.length ? '<div style="overflow:auto"><table class="pos-tbl"><thead><tr><th>الجلسة</th><th>الكاشير / المستودع</th><th>الفتح</th><th>الإغلاق</th><th>الحالة</th><th>فواتير</th><th>المبيعات</th><th>حسب طريقة الدفع</th><th>النقدية المتوقعة</th><th>المعدود</th><th>الفرق</th><th></th></tr></thead><tbody>' +
        list.map(function (s) {
          return '<tr class="' + (s.status === 'open' ? 'sess-open' : '') + '"><td><a href="#" class="lnk" onclick="Pos.sessView(' + s.id + ');return false">' + esc(s.code) + '</a></td><td>' + esc(s.opened_by) + '<div style="color:#64748b;font-size:11px">' + esc(s.warehouse_name || '') + '</div></td><td>' + fdt(s.opened_at) + '</td><td>' + fdt(s.closed_at) + (s.closed_by && s.closed_by !== s.opened_by ? '<div style="color:#64748b;font-size:11px">' + esc(s.closed_by) + '</div>' : '') + '</td><td><span class="pos-badge ' + s.status + '">' + (s.status === 'open' ? 'مفتوحة' : 'مغلقة') + '</span></td><td>' + s.sales_count + '</td><td><b>' + fmt(s.sales_total) + '</b>' +
            (s.returns_total ? '<div style="color:#b91c1c;font-size:11px">مرتجعات ' + fmt(s.returns_total) + '</div>' : '') + '</td><td>' + Object.keys(s.by_method).map(function (k) { return esc((s.method_names || {})[k] || k) + ' ' + fmt(s.by_method[k]); }).join(' · ') +
            (s.refund_total ? '<div style="color:#b91c1c;font-size:11px">مرتجعات مصروفة: ' + Object.keys(s.refund_by_method).map(function (k) { return esc((s.method_names || {})[k] || k) + ' ' + fmt(s.refund_by_method[k]); }).join(' · ') + '</div>' : '') +
            (s.settle_total ? '<div style="color:#64748b;font-size:11px">تسديدات: ' + Object.keys(s.settle_by_method).map(function (k) { return esc((s.method_names || {})[k] || k) + ' ' + fmt(s.settle_by_method[k]); }).join(' · ') + '</div>' : '') + '</td><td>' + fmt(s.expected_cash) + '</td><td>' + (s.counted_cash == null ? '—' : fmt(s.counted_cash)) + '</td><td>' + diffCell(s) + (s.notes ? '<div style="color:#64748b;font-size:11px" title="' + esc(s.notes) + '">📝 ملاحظة</div>' : '') + '</td>' +
            '<td style="white-space:nowrap"><button class="sm-btn" title="خيارات" onclick="Pos.sessMenu(' + s.id + ',event)">⋯</button></td></tr>';
        }).join('') + '</tbody></table></div>' +
        '<div style="display:flex;gap:10px;align-items:center;justify-content:center;margin-top:12px"><button class="pos-btn" ' + (SF.page <= 0 ? 'disabled' : '') + ' onclick="Pos.sessionsPage(-1)">السابق</button><span>' + (SF.page * SPAGE + 1) + ' - ' + (SF.page * SPAGE + list.length) + ' من ' + r.total + ' — صفحة ' + (SF.page + 1) + ' من ' + pages + '</span><button class="pos-btn" ' + (SF.page + 1 >= pages ? 'disabled' : '') + ' onclick="Pos.sessionsPage(1)">التالي</button></div>'
        : '<div class="pos-empty">' + (r.total || SF.q || SF.status || SF.cashier || SF.diff || SF.of || SF.cf ? 'لا جلسات مطابقة للبحث' : 'لا توجد جلسات بعد — ابدأ من «بدء الجلسة»') + '</div>');
    } catch (e) { body.style.opacity = ''; body.innerHTML = '<div class="pos-err">' + esc(e.message || e) + '</div>'; }
  }
  function sessRange(k) {
    var d = function (o) { var x = new Date(); x.setDate(x.getDate() + o); return x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2) + '-' + ('0' + x.getDate()).slice(-2); }, f = '', t = '';
    if (k === 'today') { f = t = d(0); } else if (k === 'yest') { f = t = d(-1); } else if (k === 'w7') { f = d(-6); t = d(0); } else if (k === 'm') { f = d(0).slice(0, 8) + '01'; t = d(0); }
    $('sf_of').value = f; $('sf_ot').value = t; sessionsFilter();
    Array.prototype.forEach.call(document.querySelectorAll('#sfQuick .pc-cat'), function (b, i) { b.classList.toggle('on', ['today', 'yest', 'w7', 'm', 'all'][i] === k); });
  }
  async function sessExport() {
    try {
      sfRead(); var all = [], off = 0, tot = 1, base = sfQuery().replace(/limit=\d+&offset=\d+/, '');
      while (off < tot && off < 5000) { var r = await window.api('GET', '/api/pos/sessions/search?limit=100&offset=' + off + '&' + base); tot = r.total; all = all.concat(r.items); off += 100; if (!r.items.length) break; }
      var h = ['الجلسة', 'الحالة', 'الكاشير', 'المستودع', 'الفتح', 'الإغلاق', 'عدد الفواتير', 'إجمالي المبيعات', 'الآجل', 'الخصومات', 'المرتجعات', 'تسديدات', 'عهدة الافتتاح', 'النقدية المتوقعة', 'المعدود', 'الفرق', 'حسب طريقة الدفع'];
      var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
      var rows = all.map(function (x) { return [x.code, x.status === 'open' ? 'مفتوحة' : 'مغلقة', x.opened_by, x.warehouse_name, x.opened_at || '', x.closed_at || '', x.sales_count, x.sales_total, x.credit_total, x.discount_total, x.returns_total, x.settle_total, x.opening_cash, x.expected_cash, x.counted_cash == null ? '' : x.counted_cash, x.difference == null ? '' : x.difference, Object.keys(x.by_method).map(function (k) { return ((x.method_names || {})[k] || k) + ' ' + x.by_method[k]; }).join(' | ')].map(q).join(','); });
      var blob = new Blob(['\ufeff' + [h.map(q).join(',')].concat(rows).join('\r\n')], { type: 'text/csv;charset=utf-8' }), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'pos_sessions_' + new Date().toISOString().slice(0, 10) + '.csv'; document.body.appendChild(a); a.click(); setTimeout(function () { a.remove(); URL.revokeObjectURL(a.href); }, 500);
    } catch (e) { alert(e.message || e); }
  }
  async function newSession() {
    try {
      await loadAll(); var cur = await window.api('GET', '/api/pos/sessions/current');
      if (cur && cur.id) { S.session = cur; modal('<h3>لديك جلسة مفتوحة</h3><div class="pos-sum">الجلسة <b>' + esc(cur.code) + '</b> ما زالت مفتوحة. أغلقها أولاً قبل بدء جلسة جديدة، أو تابع البيع عليها.</div><div style="display:flex;gap:8px;margin-top:12px"><button class="pos-btn pri" onclick="Pos.closeModal();activateTab(\'pos_start\')">متابعة البيع</button><button class="pos-btn" onclick="Pos.closeModal()">إغلاق</button></div>'); return; }
      modal('<h3>🏪 بدء جلسة جديدة</h3><div class="sf-f" style="margin-bottom:10px"><label>المستودع</label><select id="nsWh">' + (S.cfg.warehouses || []).map(function (w) { return '<option value="' + w.id + '"' + (String(w.id) === String(S.cfg.settings.warehouse_id) ? ' selected' : '') + '>' + esc(w.name) + '</option>'; }).join('') + '</select></div>' +
        '<div class="sf-f" style="margin-bottom:10px"><label>العهدة الافتتاحية (نقداً)</label><input id="nsCash" type="number" min="0" step="0.01" value="0"></div><div id="nsErr"></div><div style="display:flex;gap:8px"><button class="pos-btn pri" style="flex:1;padding:11px" onclick="Pos.newSessionGo()">▶ فتح الجلسة والانتقال للكاشير</button><button class="pos-btn" onclick="Pos.closeModal()">إلغاء</button></div>');
      setTimeout(function () { var c = $('nsCash'); if (c) { c.focus(); c.select(); } }, 50);
    } catch (e) { alert(e.message || e); }
  }
  async function newSessionGo() {
    try {
      await window.api('POST', '/api/pos/sessions/open', { warehouse_id: parseInt($('nsWh').value, 10), opening_cash: parseFloat($('nsCash').value) || 0 });
      closeModal(); resetTabs(); S.session = await window.api('GET', '/api/pos/sessions/current'); activateTab('pos_start'); openSessions(true);
    } catch (e) { $('nsErr').innerHTML = '<div class="pos-err">' + esc(e.message || e) + '</div>'; }
  }
  /* ------------------------------------------------------------ خيارات الجلسة: عرض / PDF / حركة المال / حذف */
  function canDelSession(s) { return !s.sales_count && !s.returns_count && !s.settle_total && !s.refund_total; }
  function sessMenu(id, ev) {
    ev.stopPropagation(); var old = $('smMenu'); if (old) { old.remove(); return; }
    var s = S._sess && S._sess[id]; if (!s) return;
    var m = document.createElement('div'); m.className = 'sm-menu'; m.id = 'smMenu';
    m.innerHTML = '<button onclick="Pos.sessView(' + id + ')">👁 عرض تفاصيل الجلسة</button><button onclick="Pos.sessMoney(' + id + ')">💰 حركة المال</button>' +
      '<button onclick="Pos.sessPdf(' + id + ')">📄 طباعة / PDF</button><button onclick="Pos.sessionSales(' + id + ')">🧾 الفواتير</button>' +
      (s.status === 'open' ? '<hr><button onclick="Pos.sessSell(' + id + ')"><b>🛒 فتح شاشة البيع</b></button><button onclick="Pos.closeFromList(' + id + ')">⏹ إغلاق الجلسة</button>' : '') +
      (canDelSession(s) ? '<hr><button class="dg" onclick="Pos.sessDelete(' + id + ')">🗑 حذف (بلا فواتير)</button>' : '');
    document.body.appendChild(m);
    var r = ev.currentTarget.getBoundingClientRect();
    m.style.top = Math.min(r.bottom + 4, window.innerHeight - m.offsetHeight - 8) + 'px'; m.style.left = Math.max(8, r.left) + 'px';
    setTimeout(function () { document.addEventListener('click', function h() { var x = $('smMenu'); if (x) x.remove(); document.removeEventListener('click', h); }); }, 0);
  }
  async function sessSell(id) {
    try {
      var cur = await window.api('GET', '/api/pos/sessions/current'), x = S._sess && S._sess[id];
      if (!(cur && cur.id === id)) {
        if (!confirm('الجلسة ' + (x ? x.code : '') + ' مفتوحة باسم «' + (x ? x.opened_by : '') + '».\nستُسجَّل المبيعات عليها وعلى عهدته. متابعة البيع عليها؟')) return;
        S.takeId = id;
      } else S.takeId = null;
      resetTabs(); activateTab('pos_start');
    } catch (e) { alert(e.message || e); }
  }
  async function sessDelete(id) {
    var s = S._sess && S._sess[id]; if (!s || !confirm('حذف الجلسة ' + s.code + ' نهائياً؟ (لا فواتير عليها)')) return;
    try { await window.api('DELETE', '/api/pos/sessions/' + id); openSessions(true); }
    catch (e) { alert(e.message || e); }
  }
  function moneyTable(d) {
    var mo = d.money, rows = mo.rows.map(function (r) {
      return '<tr><td>' + esc(r.name) + '</td><td>' + fmt(r.sales) + '</td><td>' + fmt(r.collections) + '</td><td style="color:#b91c1c">' + (r.refunds ? '-' + fmt(r.refunds) : '0.00') + '</td><td><b>' + fmt(r.net) + '</b></td></tr>';
    }).join('');
    return '<table class="pos-tbl"><thead><tr><th>طريقة الدفع</th><th>مدفوعات المبيعات</th><th>تحصيلات (تسديد آجل)</th><th>مرتجعات مصروفة</th><th>الصافي</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="5" class="pos-empty">لا حركة مال</td></tr>') + '</tbody><tfoot><tr style="font-weight:800;background:#f1f5f9"><td>الإجمالي</td><td>' + fmt(mo.sales) + '</td><td>' + fmt(mo.collections) + '</td><td>' + (mo.refunds ? '-' : '') + fmt(mo.refunds) + '</td><td>' + fmt(mo.net) + '</td></tr></tfoot></table>' +
      '<div class="sd-grid" style="margin-top:12px"><div><small>رصيد افتتاح الدرج</small><b>' + fmt(mo.opening_cash) + '</b></div><div><small>النقدية المتوقعة بالدرج</small><b>' + fmt(d.expected_cash != null ? d.expected_cash : mo.expected_cash) + '</b></div>' +
      '<div><small>المعدود فعلياً</small><b>' + (d.counted_cash == null ? '—' : fmt(d.counted_cash)) + '</b></div><div><small>الفرق</small><b>' + (d.difference == null ? '—' : fmt(d.difference)) + '</b></div></div>';
  }
  function wide(px) { var m = document.querySelector('#posMask .pos-modal'); if (m) m.style.maxWidth = px + 'px'; }
  async function sessMoney(id) {
    try {
      var d = await window.api('GET', '/api/pos/sessions/' + id + '/details');
      modal('<h3>💰 حركة المال — ' + esc(d.code) + '</h3>' + moneyTable(d) + '<div style="margin-top:12px;display:flex;gap:8px"><button class="pos-btn pri" onclick="Pos.sessPdf(' + id + ')">📄 طباعة / PDF</button><button class="pos-btn" onclick="Pos.closeModal()">إغلاق</button></div>'); wide(760);
    } catch (e) { alert(e.message || e); }
  }
  function detailsHtml(d, forPrint) {
    var dt = function (v) { return v ? new Date(v).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }) : '—'; };
    var info = [['الجلسة', d.code], ['الحالة', d.status === 'open' ? 'مفتوحة' : 'مغلقة'], ['الكاشير', d.opened_by], ['المستودع', d.warehouse_name], ['الفتح', dt(d.opened_at)], ['الإغلاق', dt(d.closed_at)],
      ['أغلقها', d.closed_by || '—'], ['عدد الفواتير', d.sales_count], ['إجمالي المبيعات', fmt(d.sales_total)], ['الآجل', fmt(d.credit_total)], ['الخصومات', fmt(d.discount_total)], ['المرتجعات', fmt(d.returns_total)]];
    var h = '<div class="sd-grid">' + info.map(function (x) { return '<div><small>' + x[0] + '</small><b>' + esc(x[1]) + '</b></div>'; }).join('') + '</div>' +
      '<div class="sd-h">حركة المال</div>' + moneyTable(d);
    h += '<div class="sd-h">الفواتير (' + d.sales.length + ')</div>' + (d.sales.length ? '<table class="pos-tbl"><thead><tr><th>الإيصال</th><th>الوقت</th><th>العميل</th><th>الأصناف</th><th>الإجمالي</th><th>الدفع</th><th>الحالة</th></tr></thead><tbody>' + d.sales.map(function (x) {
      return '<tr' + (x.status === 'voided' ? ' style="color:#94a3b8;text-decoration:line-through"' : '') + '><td>' + esc(x.sale_no) + '</td><td>' + (x.created_at ? new Date(x.created_at).toLocaleTimeString('ar-EG') : '') + '</td><td>' + esc(x.customer_name || x.customer_code || '') + '</td><td style="font-size:12px">' +
        x.lines.map(function (l) { return esc(l.name) + ' ×' + qfmt(l.qty) + ' ' + esc(l.unit_name); }).join('<br>') + '</td><td><b>' + fmt(x.total) + '</b></td><td>' + x.payments.map(function (p) { return esc(p.label) + ' ' + fmt(p.amount); }).join('<br>') + (x.credit_amount ? '<br>آجل ' + fmt(x.credit_amount) : '') + '</td><td>' + (x.status === 'voided' ? 'ملغاة' : 'مكتملة') + '</td></tr>';
    }).join('') + '</tbody></table>' : '<div class="pos-empty">لا فواتير</div>');
    if (d.returns.length) h += '<div class="sd-h">المرتجعات (' + d.returns.length + ')</div><table class="pos-tbl"><thead><tr><th>رقم</th><th>الإيصال</th><th>القيمة</th><th>المصروف</th><th>السبب</th></tr></thead><tbody>' + d.returns.map(function (x) { return '<tr><td>' + esc(x.return_no) + '</td><td>' + esc(x.sale_no || '') + '</td><td>' + fmt(x.total) + '</td><td>' + fmt(x.refund_amount) + '</td><td>' + esc(x.reason || '') + '</td></tr>'; }).join('') + '</tbody></table>';
    if (d.settlements.length) h += '<div class="sd-h">تسديدات فواتير آجلة (' + d.settlements.length + ')</div><table class="pos-tbl"><thead><tr><th>السند</th><th>العميل</th><th>الطريقة</th><th>المبلغ</th></tr></thead><tbody>' + d.settlements.map(function (x) { return '<tr><td>' + esc(x.receipt_number) + '</td><td>' + esc(x.customer || '') + '</td><td>' + esc(x.method) + '</td><td>' + fmt(x.amount) + '</td></tr>'; }).join('') + '</tbody></table>';
    if (d.notes) h += '<div class="sd-h">ملاحظات الإغلاق</div><div>' + esc(d.notes) + '</div>';
    return h;
  }
  async function sessView(id) {
    try {
      var d = await window.api('GET', '/api/pos/sessions/' + id + '/details');
      modal('<h3>🧾 تفاصيل الجلسة ' + esc(d.code) + '</h3>' + detailsHtml(d) + '<div style="margin-top:14px;display:flex;gap:8px"><button class="pos-btn pri" onclick="Pos.sessPdf(' + id + ')">📄 طباعة / PDF</button><button class="pos-btn" onclick="Pos.closeModal()">إغلاق</button></div>'); wide(1000);
    } catch (e) { alert(e.message || e); }
  }
  async function sessPdf(id) {
    var w = window.open('', '_blank'); if (!w) { alert('يرجى السماح بالنوافذ المنبثقة'); return; }
    w.document.write('<p style="font-family:Tahoma;direction:rtl">جارٍ التجهيز…</p>');
    try {
      var d = await window.api('GET', '/api/pos/sessions/' + id + '/details'), co = (S.cfg && S.cfg.company_name) || '';
      w.document.open();
      w.document.write('<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>تقرير الجلسة ' + esc(d.code) + '</title><style>@page{size:A4;margin:12mm}*{box-sizing:border-box}body{font-family:Tahoma,Arial,sans-serif;color:#0f2742;font-size:11px;margin:0}' +
        'h1{font-size:19px;margin:0 0 2px;color:#0b3d7a}.sd-h{margin:14px 0 6px;font-size:13px;font-weight:800;color:#0b3d7a;border-right:4px solid #0b5db8;padding-right:8px}.sd-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:8px}.sd-grid div{border:1px solid #d6e2f0;border-radius:6px;padding:5px 9px}.sd-grid small{display:block;color:#64748b;font-size:9px}' +
        'table{width:100%;border-collapse:collapse}th{background:#0b3d7a;color:#fff;padding:5px 6px;text-align:right;font-size:10px}td{padding:4px 6px;border-bottom:1px solid #e3ebf5;vertical-align:top}tfoot td{font-weight:800;background:#f1f5f9}' +
        '.sig{display:flex;justify-content:space-around;margin-top:40px}.sig div{border-top:1px solid #0f2742;width:30%;text-align:center;padding-top:4px}.bar{position:fixed;top:8px;left:8px}.bar button{padding:8px 16px;border:0;border-radius:8px;background:#0b5db8;color:#fff;font-family:inherit;cursor:pointer}@media print{.bar{display:none}}</style></head><body>' +
        '<div class="bar"><button onclick="window.print()">🖨 طباعة / حفظ PDF</button></div><h1>تقرير جلسة نقطة بيع ' + esc(d.code) + '</h1><div style="color:#64748b;margin-bottom:10px">' + esc(co) + ' — طُبع ' + new Date().toLocaleString('ar-EG') + '</div>' +
        detailsHtml(d, true).replace(/class="pos-tbl"/g, '') + '<div class="sig"><div>الكاشير: ' + esc(d.opened_by) + '</div><div>المدير المالي / المراجع</div></div></body></html>');
      w.document.close(); setTimeout(function () { try { w.focus(); w.print(); } catch (e) { } }, 500);
    } catch (e) { w.close(); alert(e.message || e); }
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
      p.innerHTML = '<div class="pos-wrap"><div class="pos-card pos-form"><h3>⚙️ إعدادات نقاط البيع</h3>' +
        (cfg.problems.length ? '<div class="pos-err">' + cfg.problems.map(esc).join('<br>') + '</div>' : '<div class="pos-sum pos-ok">✔ الإعدادات مكتملة</div>') +
        '<div class="pos-sum"><b>طرق الدفع المتاحة للكاشير</b>' + cfg.methods.map(function (m) { return '<div class="r"><span>' + esc(m.name) + ' <small style="color:#64748b">(' + esc(m.kind_label) + ')</small></span><span class="' + (m.ready ? 'pos-ok' : 'pos-bad') + '">' + (m.ready ? '✔ ' + esc(m.effective_account) + ' ' + esc(m.account_name || '') : '✖ بلا حساب') + '</span></div>'; }).join('') +
        '<div style="margin-top:8px"><a href="#" onclick="activateTab(\'payment_methods\');return false">إدارة طرق الدفع والحسابات ←</a></div></div>' +
        '<div class="pos-f"><label>ضريبة المبيعات</label><select id="psTax"><option value="">— بدون ضريبة —</option>' + cfg.tax_types.map(function (t) { return '<option value="' + esc(t.code) + '"' + (t.code === s.tax_type ? ' selected' : '') + '>' + esc(t.name) + ' (' + t.rate + '%)</option>'; }).join('') + '</select></div>' +
        '<div class="pos-f"><label>أسعار البيع</label><select id="psTm"><option value="inclusive"' + (s.tax_method !== 'exclusive' ? ' selected' : '') + '>شاملة الضريبة (المعتاد في التجزئة)</option><option value="exclusive"' + (s.tax_method === 'exclusive' ? ' selected' : '') + '>غير شاملة — الضريبة تُضاف</option></select></div>' +
        '<div class="pos-f"><label>أعلى خصم بلا اعتماد %</label><input id="psDf" type="number" min="0" max="100" step="any" value="' + esc(s.discount_free_pct || 0) + '"></div>' +
        '<div class="pos-f"><label>خصم يتجاوز هذا الحد</label><select id="psDp">' + POLS.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === s.discount_policy ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
        '<div class="pos-f"><label>إلغاء بيع من الكاشير</label><select id="psVoid">' + POLS.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === s.void_policy ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
        '<div class="pos-f"><label>مرتجع من الكاشير</label><select id="psRet">' + POLS.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === s.return_policy ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
        '<div class="pos-f"><label>البيع أقل من التكلفة</label><select id="psBc">' + POLS.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === s.below_cost_policy ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
        '<div class="pos-f"><label>تعديل سعر البيع يدوياً (الكاشير)</label><select id="psPe">' + POLS.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === (s.price_edit_policy || 'allow') ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
        '<div class="pos-f"><label>البيع أقل من آخر سعر شراء</label><select id="psBl">' + POLS.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === s.below_last_policy ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
        '<div class="pos-f"><label>البيع بلا رصيد كافٍ (بالسالب)</label><label style="display:flex;gap:8px;align-items:center;flex:1"><input type="checkbox" id="psNeg"' + (cfg.allow_negative ? ' checked' : '') + ' onchange="Pos.setNeg(this)"> مسموح — سياسة عامة تشمل المبيعات أيضاً، وتُحفظ فوراً</label></div>' +
        '<div class="pos-f"><label>المستودع الافتراضي</label><select id="psWh"><option value="">— اختيار عند فتح الجلسة —</option>' + cfg.warehouses.map(function (w) { return '<option value="' + w.id + '"' + (String(w.id) === String(s.warehouse_id) ? ' selected' : '') + '>' + esc(w.name) + '</option>'; }).join('') + '</select></div>' +
        '<div class="pos-f"><label>رمز اعتماد المدير</label><input id="psPin" type="password" autocomplete="new-password" placeholder="' + (cfg.has_override_pin ? '●●●● (مضبوط — اكتب رمزاً جديداً لتغييره)' : 'غير مضبوط') + '"></div><div class="pos-hint" style="margin:-4px 0 8px">يُطلب عند تجاوز حد ائتمان العميل في البيع الآجل. اتركه فارغاً بلا تغيير. لحذفه اكتب «-» .</div>' +
        '<div id="psMsg"></div><button class="pos-btn pri" style="width:100%;padding:12px" onclick="Pos.saveSettings()">💾 حفظ الإعدادات</button>' +
        '<div class="pos-hint" style="margin-top:10px">كل عملية بيع تُنشئ فاتورة مبيعات للعميل «عميل نقدي (CASH)» ثم سند قبض لكل طريقة دفع: مدين حساب الطريقة، دائن حساب العملاء.</div></div></div>';
    } catch (e) { p.innerHTML = '<div class="pos-err">' + esc(e.message || e) + '</div>'; }
  }
  async function saveSettings() {
    var v = function (id) { return $(id).value; };
    try {
      var body = { tax_type: v('psTax'), tax_method: v('psTm'), warehouse_id: v('psWh'), below_cost_policy: v('psBc'), below_last_policy: v('psBl'), price_edit_policy: v('psPe'), void_policy: v('psVoid'), return_policy: v('psRet'), discount_policy: v('psDp'), discount_free_pct: String(v('psDf') || 0) }, pin = v('psPin').trim();
      if (pin === '-') body.override_pin = ''; else if (pin) body.override_pin = pin;
      await window.api('PUT', '/api/pos/settings', body);
      await openSettings(); $('psMsg').innerHTML = '<div class="pos-sum pos-ok">✔ تم الحفظ</div>';
    } catch (e) { $('psMsg').innerHTML = '<div class="pos-err">' + esc(e.message || e) + '</div>'; }
  }

  /* ------------------------------------------------------------ تقارير */
  async function openReports() {
    css(); var p = panel('pos_reports'); if (!p) return;
    var to = new Date().toISOString().slice(0, 10), fr = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10);
    p.innerHTML = '<div class="pos-wrap"><div class="pos-card"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px"><h3 style="margin:0;color:#12304f">📊 تقارير نقاط البيع</h3><span style="flex:1"></span>' +
      '<label>من <input id="rpF" type="date" value="' + fr + '"></label><label>إلى <input id="rpT" type="date" value="' + to + '"></label><button class="pos-btn pri" onclick="Pos.runReport()">عرض</button></div><div id="rpBody"><div class="pos-empty">⏳</div></div></div></div>';
    runReport();
  }
  async function runReport() {
    var b = $('rpBody'); if (!b) return;
    try {
      var d = await window.api('GET', '/api/pos/reports?date_from=' + $('rpF').value + '&date_to=' + $('rpT').value), t = d.totals;
      var tbl = function (h, rows) { return '<table class="pos-tbl"><thead><tr>' + h.map(function (x) { return '<th>' + x + '</th>'; }).join('') + '</tr></thead><tbody>' + (rows.length ? rows.join('') : '<tr><td colspan="' + h.length + '" class="pos-empty">لا بيانات</td></tr>') + '</tbody></table>'; };
      b.innerHTML = '<div class="pos-sum" style="display:flex;gap:22px;flex-wrap:wrap"><div>عدد الفواتير<br><b style="font-size:20px">' + t.count + '</b></div><div>إجمالي المبيعات<br><b style="font-size:20px">' + fmt(t.total) + '</b></div><div>الضريبة<br><b style="font-size:20px">' + fmt(t.tax) + '</b></div>' +
        '<div>مبيعات آجلة<br><b style="font-size:20px" class="pos-bad">' + fmt(t.credit) + '</b></div><div>تسديدات مقبوضة<br><b style="font-size:20px" class="pos-ok">' + fmt(t.settlements) + '</b></div><div>مرتجعات (' + t.returns_count + ')<br><b style="font-size:20px" class="pos-bad">' + fmt(t.returns_total) + '</b></div></div>' +
        '<h4>حسب طريقة الدفع</h4>' + tbl(['الطريقة', 'مبيعات', 'تسديدات آجل', 'المجموع'], d.by_method.map(function (m) { return '<tr><td>' + esc(m.name) + '</td><td>' + fmt(m.sales) + '</td><td>' + fmt(m.settlements) + '</td><td><b>' + fmt(m.sales + m.settlements) + '</b></td></tr>'; })) +
        '<h4>حسب الكاشير</h4>' + tbl(['الكاشير', 'الفواتير', 'الإجمالي'], d.by_cashier.map(function (c) { return '<tr><td>' + esc(c.cashier) + '</td><td>' + c.count + '</td><td><b>' + fmt(c.total) + '</b></td></tr>'; })) +
        '<h4>حسب اليوم</h4>' + tbl(['التاريخ', 'الفواتير', 'الإجمالي', 'منها آجل'], d.by_day.map(function (x) { return '<tr><td>' + esc(x.date) + '</td><td>' + x.count + '</td><td><b>' + fmt(x.total) + '</b></td><td>' + fmt(x.credit) + '</td></tr>'; })) +
        '<h4>أكثر الأصناف مبيعاً</h4>' + tbl(['الكود', 'الصنف', 'الكمية (أساسية)', 'القيمة'], d.top_items.map(function (x) { return '<tr><td>' + esc(x.code) + '</td><td>' + esc(x.name) + '</td><td>' + qfmt(x.qty) + '</td><td><b>' + fmt(x.total) + '</b></td></tr>'; }));
    } catch (e) { b.innerHTML = '<div class="pos-err">' + esc(e.message || e) + '</div>'; }
  }

  /* ------------------------------------------------------------ ربط */
  document.addEventListener('keydown', function (e) {
    var p = panel('pos_start'); if (!p || p.style.display === 'none' || !S.session) return;
    if (e.key === 'F2') { e.preventDefault(); var q = $('posQ'); if (q) q.focus(); }
    else if (e.key === 'F9') { e.preventDefault(); if (!$('posMask')) payDialog(); }
    else if (e.key === 'F4') { e.preventDefault(); addTab(); }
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
        else if (t === 'pos_reports') setTimeout(openReports, 30);
        return r;
      };
      window.activateTab.__pos = true;
    }
  }
  window.Pos = {
    openSession: openSession, add: function (ix, u, ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); addToCart(S.catalog[ix], u, 1); renderResults(); var q = $('posQ'); if (q) q.focus(); },
    card: function (ix) { var it = S.catalog[ix]; if (!it) return; if (!(it.units[0].price > 0)) { toast('لا يوجد سعر بيع لوحدة «' + it.units[0].name + '»', true); return; } addToCart(it, 0, 1); renderResults(); var q = $('posQ'); if (q) q.focus(); },
    tile: function (ix) { var it = S.catalog[ix]; if (!it) return; if (!(it.units[0].price > 0)) { toast('لا يوجد سعر بيع لوحدة «' + it.units[0].name + '»', true); return; } addToCart(it, 0, 1); renderResults(); },
    setNeg: function (el) { window.api('PUT', '/api/stock-moves/policy/negative', { allow_negative: el.checked }).then(function (r) { if (S.cfg) S.cfg.allow_negative = !!r.allow_negative; toast(r.allow_negative ? 'البيع بالسالب مسموح الآن' : 'البيع بالسالب غير مسموح الآن'); }).catch(function (e) { el.checked = !el.checked; toast(e.message || 'تعذر الحفظ', true); }); },
    cat: function (c) { S.cat = c; renderResults(); },
    step: function (i, d) { var l = S.cart[i]; if (!l) return; var q = Math.round((l.qty + d) * 1000) / 1000; if (q <= 0) S.cart.splice(i, 1); else l.qty = q; renderCart(); renderResults(); },
    price: function (i, v) { var l = S.cart[i], it = l && lineItem(l); if (!it) return; var n = parseFloat(v); if (v === '' || !(n >= 0) || Math.abs(n - it.units[l.u].price) < 1e-9) l.p = null; else l.p = n; renderCart(); },
    lineDisc: function (i, v, t) { var l = S.cart[i]; if (!l) return; if (v !== null) l.dv = Math.max(0, parseFloat(v) || 0); if (t) l.dt = t; renderCart(); },
    invDisc: function (v, t) { var tb = curTab(); if (v !== null) tb.idv = Math.max(0, parseFloat(v) || 0); if (t) tb.idt = t; renderCart(); },
    unit: function (i, k) {
      var l = S.cart[i]; l.u = parseInt(k, 10); l.p = null;
      var j = S.cart.findIndex(function (x, n) { return n !== i && x.code === l.code && x.u === l.u && !x.dv && !l.dv && x.p == null && l.p == null; });   // نفس الصنف والوحدة → دمج السطرين
      if (j >= 0) { S.cart[j].qty += l.qty; S.cart.splice(i, 1); }
      renderCart();
    },
    qty: function (i, v) { v = parseFloat(v); if (!(v > 0)) { S.cart.splice(i, 1); } else S.cart[i].qty = v; renderCart(); renderResults(); },
    del: function (i) { S.cart.splice(i, 1); renderCart(); renderResults(); },
    clear: function () { if (S.cart.length && confirm('مسح كل السلة؟')) { S.cart = []; curTab().idv = 0; renderCart(); } },
    payDialog: payDialog, fill: fill, confirmPay: confirmPay, closeModal: closeModal, print: printReceipt,
    returns: returns, rtPick: rtPick, rtMethod: rtMethod, rtAll: rtAll, rtDo: rtDo, rtVoid: rtVoid, printRet: printReturn,
    settle: settle, stMethod: stMethod, stFull: stFull, doSettle: doSettle,
    tab: switchTab, newTab: addTab, closeTab: closeTab, pickCust: pickCust, setCust: setCust, newCust: newCust, saveCust: saveCust,
    closeDialog: closeDialog, doClose: doClose, afterClose: afterClose, closeFromList: closeFromList,
    sessionSales: sessionSales, sessMenu: sessMenu, sessSell: sessSell, sessRange: sessRange, sessExport: sessExport, newSession: newSession, newSessionGo: newSessionGo, sessView: sessView, sessMoney: sessMoney, sessPdf: sessPdf, sessDelete: sessDelete, sessionsFilter: sessionsFilter, sessionsClear: sessionsClear, sessionsPage: sessionsPage, reprint: function (i) { showReceipt(S._sales[i], false); },
    saveSettings: saveSettings, runReport: runReport, _state: S
  };
  document.addEventListener('DOMContentLoaded', function () { setTimeout(hook, 800); });
  if (document.readyState !== 'loading') setTimeout(hook, 800);
})();
