/* v56 — فاتورة المشتريات المباشرة: تصميم جديد + بحث ذكي عن الأصناف (باركود / اسم / كود كاشير / كود) */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var num = function (v) { var n = parseFloat(typeof v === 'string' && window.latinDigits ? window.latinDigits(v) : v); return isFinite(n) ? n : 0; };
  var warnPct = function () { try { return Number(loadPurchaseSettings().priceVarianceWarnPct) || 0; } catch (e) { return 0; } };
  var allowDup = function () { try { return loadPurchaseSettings().allowDuplicateLines !== false; } catch (e) { return true; } };
  var money = function (v) { return (num(v)).toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var qfmt = function (v) { return num(v).toLocaleString('en', { maximumFractionDigits: 3 }); };

  /* ================= محرك البحث الذكي ================= */
  var AR_DIGITS = '٠١٢٣٤٥٦٧٨٩', FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
  function normChar(ch) {
    var i = AR_DIGITS.indexOf(ch); if (i >= 0) return String(i);
    i = FA_DIGITS.indexOf(ch); if (i >= 0) return String(i);
    if (ch === 'أ' || ch === 'إ' || ch === 'آ' || ch === 'ٱ') return 'ا';
    if (ch === 'ى') return 'ي'; if (ch === 'ة') return 'ه'; if (ch === 'ؤ') return 'و'; if (ch === 'ئ') return 'ي';
    return ch.toLowerCase();
  }
  var SKIP = /[ً-ٰٟـ]/;   // تشكيل + تطويل
  function norm(s) { s = String(s == null ? '' : s); var o = ''; for (var i = 0; i < s.length; i++) { var c = s[i]; if (!SKIP.test(c)) o += normChar(c); } return o.replace(/\s+/g, ' ').trim(); }
  function normMap(s) { s = String(s == null ? '' : s); var o = '', map = []; for (var i = 0; i < s.length; i++) { var c = s[i]; if (!SKIP.test(c)) { o += normChar(c); map.push(i); } } return { t: o, map: map }; }
  function lev1(a, b) {                      // هل المسافة بين الكلمتين ≤ 1 (إدراج/حذف/استبدال/تبديل متجاورين)
    if (a === b) return true; var la = a.length, lb = b.length; if (Math.abs(la - lb) > 1) return false;
    var i = 0; while (i < la && i < lb && a[i] === b[i]) i++;
    if (la === lb) { if (a.slice(i + 1) === b.slice(i + 1)) return true; return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2); }
    return la > lb ? a.slice(i + 1) === b.slice(i) : b.slice(i + 1) === a.slice(i);
  }
  var IDX = { ref: null, len: -1, rows: [] };
  function buildIndex() {
    var list = (typeof items !== 'undefined' && items) || [];
    if (IDX.ref === list && IDX.len === list.length) return IDX.rows;
    IDX.ref = list; IDX.len = list.length;
    IDX.rows = list.filter(function (it) { return it.status !== 'inactive'; }).map(function (it) {
      var name = norm(it.name), en = norm(it.name_en);
      return { it: it, code: norm(it.code), bc: norm(it.barcode), ck: norm(it.cashier_code), sc: norm(it.supplier_item_code),
        name: name, en: en, words: (name + ' ' + en).split(' ').filter(Boolean) };
    });
    return IDX.rows;
  }
  function exactMatches(q) {
    q = norm(q); if (!q) return [];
    return buildIndex().filter(function (r) { return r.bc === q || r.ck === q || r.code === q || r.sc === q; }).map(function (r) { return r.it; });
  }
  function search(query, limit) {
    var q = norm(query); if (!q) return [];
    var toks = q.split(' ').filter(Boolean), rows = buildIndex(), out = [];
    rows.forEach(function (r) {
      var total = 0, ok = true;
      for (var k = 0; k < toks.length; k++) {
        var t = toks[k], best = 0;
        if (r.bc === t || r.ck === t || r.code === t || r.sc === t) best = 100;
        else if (r.bc.indexOf(t) === 0 || r.ck.indexOf(t) === 0 || r.code.indexOf(t) === 0 || r.sc.indexOf(t) === 0) best = 80;
        else if (r.words.some(function (w) { return w.indexOf(t) === 0; })) best = 60;
        else if (r.name.indexOf(t) >= 0 || r.en.indexOf(t) >= 0) best = 35;
        else if (t.length >= 3 && (r.bc.indexOf(t) >= 0 || r.ck.indexOf(t) >= 0 || r.code.indexOf(t) >= 0 || r.sc.indexOf(t) >= 0)) best = 30;
        if (!best) { ok = false; break; }
        total += best;
      }
      if (ok) { if (r.name.indexOf(q) === 0) total += 40; out.push({ it: r.it, score: total - r.name.length * 0.01, fuzzy: false }); }
    });
    if (out.length < 6 && q.replace(/\s/g, '').length >= 3) {            // بحث متسامح مع الأخطاء الإملائية
      var have = {}; out.forEach(function (o) { have[o.it.code] = 1; });
      rows.forEach(function (r) {
        if (have[r.it.code]) return;
        var total = 0;
        for (var k = 0; k < toks.length; k++) {
          var t = toks[k], hit = 0;
          if (r.name.indexOf(t) >= 0 || r.en.indexOf(t) >= 0 || r.bc.indexOf(t) >= 0 || r.ck.indexOf(t) >= 0 || r.code.indexOf(t) >= 0) hit = 30;
          else if (t.length >= 3) { for (var w = 0; w < r.words.length; w++) { var W = r.words[w]; if (lev1(t, W) || (W.length > t.length && lev1(t, W.slice(0, t.length)))) { hit = 10; break; } } }
          if (!hit) return; total += hit;
        }
        out.push({ it: r.it, score: total - 1000, fuzzy: true });
      });
    }
    out.sort(function (a, b) { return b.score - a.score || String(a.it.name).localeCompare(String(b.it.name), 'ar'); });
    return out.slice(0, limit || 25);
  }
  function highlight(text, query) {                                      // تظليل الكلمات المطابقة مع تجاهل التشكيل
    var nm = normMap(text), toks = norm(query).split(' ').filter(Boolean), mark = new Array(String(text).length).fill(false);
    toks.forEach(function (t) { var p = 0, i; while ((i = nm.t.indexOf(t, p)) >= 0) { for (var j = i; j < i + t.length; j++) { var oi = nm.map[j]; if (oi != null) mark[oi] = true; } p = i + t.length; } });
    var o = '', open = false, s = String(text == null ? '' : text);
    for (var i2 = 0; i2 < s.length; i2++) { if (mark[i2] && !open) { o += '<mark>'; open = true; } if (!mark[i2] && open) { o += '</mark>'; open = false; } o += esc(s[i2]); }
    return o + (open ? '</mark>' : '');
  }
  window.ItemSearch = { search: search, exact: exactMatches, normalize: norm, highlight: highlight };

  /* ================= آخر سعر شراء لكل صنف ================= */
  var LAST = { ref: null, len: -1, map: {} };
  function lastCosts() {
    var inv = (typeof invoices !== 'undefined' && invoices) || [];
    if (LAST.ref === inv && LAST.len === inv.length) return LAST.map;
    var best = {};
    inv.forEach(function (v) {
      if (v.status === 'cancelled') return;
      var key = (v.inv_date || '') + '|' + (v.inv_number || '');
      (v.lines || []).forEach(function (l) { var b = best[l.item_id]; if (!b || key > b.key) best[l.item_id] = { key: key, cost: num(l.gross_unit_cost || l.unit_cost), date: v.inv_date }; });
    });
    LAST.ref = inv; LAST.len = inv.length; LAST.map = best; return best;
  }
  function itemOf(code) { return ((typeof items !== 'undefined' && items) || []).find(function (i) { return i.code === code; }); }
  function factorOf(it, unit) { try { return getItemUnitFactor(it, unit) || 1; } catch (e) { return 1; } }

  /* ================= أنماط ================= */
  var css = '' +
    '.dv{--b:#1565c0;--ln:#e2e8f0;--mut:#64748b;direction:rtl}' +
    '.dv-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:10px}.dv-head h3{margin:0 0 3px;font-size:20px}.dv-head small{color:var(--mut)}' +
    '.dv-card{background:#fff;border:1px solid var(--ln);border-radius:14px;padding:14px 16px;margin-bottom:12px}' +
    '.dv-title{font-weight:800;color:#0d47a1;margin-bottom:10px;display:flex;align-items:center;gap:8px;font-size:15px}.dv-title>span{background:#e8f0fe;border-radius:50%;width:24px;height:24px;display:inline-flex;align-items:center;justify-content:center;font-size:13px}' +
    '.dv-badge{background:#1565c0;color:#fff;border-radius:99px;padding:1px 9px;font-size:12px}.dv-tools{margin-inline-start:auto}.dv-link{white-space:nowrap;border:0;background:none;color:#b91c1c;font:inherit;font-size:13px;cursor:pointer;font-weight:700}' +
    '.dv-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px 14px}.dv-grid.dv-g5{grid-template-columns:repeat(5,minmax(0,1fr))}.dv-grid .field{margin:0}' +
    '.dv-warn{color:#b45309;font-weight:700;display:block;margin-top:3px}.dv-hint{color:var(--mut);display:block;margin-top:3px}' +
    '.dv-draft{background:#fff7e0;border:1px solid #f5d98b;border-radius:12px;padding:10px 14px;margin-bottom:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-weight:700;color:#92400e}' +
    '.dv-draft button{border:1px solid #d6a640;background:#fff;border-radius:8px;padding:4px 12px;font:inherit;font-weight:700;cursor:pointer}' +
    '.dv-search{position:relative;display:flex;align-items:center;gap:8px;border:2px solid #93c5fd;background:#f7fbff;border-radius:12px;padding:6px 12px;margin-bottom:12px}.dv-search:focus-within{border-color:var(--b);background:#fff;box-shadow:0 0 0 3px rgba(21,101,192,.12)}' +
    '.dv-search input{flex:1;border:0;outline:0;background:transparent;font:inherit;font-size:16px;padding:8px 2px;min-width:0}.dv-search kbd{background:#eef2f7;border-radius:6px;padding:2px 8px;font-size:12px;color:var(--mut)}.dv-ico{font-size:18px}' +
    '.dv-results{position:absolute;top:calc(100% + 6px);right:0;left:0;background:#fff;border:1px solid var(--ln);border-radius:12px;box-shadow:0 14px 40px rgba(15,39,66,.18);z-index:60;max-height:380px;overflow:auto}' +
    '.dv-r{padding:9px 14px;border-bottom:1px solid #f1f5f9;cursor:pointer;display:flex;gap:12px;align-items:center}.dv-r:last-child{border:0}.dv-r.on,.dv-r:hover{background:#eaf3ff}' +
    '.dv-r .m{flex:1;min-width:0}.dv-r .n{font-weight:800;font-size:14.5px}.dv-r .s{font-size:12px;color:var(--mut);margin-top:2px;display:flex;gap:10px;flex-wrap:wrap}' +
    '.dv-r .p{text-align:left;font-size:12px;color:var(--mut);white-space:nowrap}.dv-r .p b{display:block;font-size:14px;color:#0f2742}' +
    '.dv-r mark{background:#fde68a;border-radius:3px;padding:0 1px}.dv-r .fz{background:#eef2f7;color:#475569;border-radius:99px;padding:1px 8px;font-size:11px}' +
    '.dv-none{padding:14px 18px;text-align:center;color:var(--mut)}' +
    '.dv-ar{padding:10px 14px;cursor:pointer;font-weight:700;border-top:1px solid var(--line,#eee);display:flex;gap:8px;align-items:center}.dv-ar:hover,.dv-ar.on{background:#eef4ff}.dv-ar small{font-weight:400;color:var(--mut)}' +
    '.dv-tw{overflow:auto;border:1px solid var(--ln);border-radius:12px}.dv-t{width:100%;border-collapse:collapse;font-size:14px}' +
    '.dv-t th{background:#f1f5f9;padding:9px 10px;text-align:right;font-weight:800;color:#334155;white-space:nowrap}.dv-t td{padding:8px 10px;border-top:1px solid #eef2f7;vertical-align:middle}' +
    '.dv-t tr.flash td{animation:dvf 1s}@keyframes dvf{0%{background:#fde68a}100%{background:transparent}}' +
    '.dv-t input,.dv-t select{width:100%;border:1px solid var(--ln);border-radius:8px;padding:7px 8px;font:inherit;background:#fff}.dv-t input:focus,.dv-t select:focus{outline:2px solid #93c5fd}' +
    '.dv-t .nm b{display:block}.dv-t .nm small{color:var(--mut);display:flex;gap:10px;flex-wrap:wrap;margin-top:2px}.dv-t .tot{font-weight:800;white-space:nowrap}.dv-t .rm{border:0;background:#fde8e8;color:#b91c1c;border-radius:8px;width:30px;height:30px;cursor:pointer;font-size:14px}' +
    '.dv-chip{white-space:nowrap;font-size:11px;border-radius:99px;padding:1px 8px;font-weight:800;display:inline-block;margin-top:3px}.dv-chip.up{background:#fde8e8;color:#b91c1c}.dv-chip.dn{background:#e6f6ec;color:#166534}.dv-chip.bad{background:#fde8e8;color:#b91c1c}.dv-chip.info{background:#eef2f7;color:#475569}' +
    '.dv-empty{padding:26px;text-align:center;color:var(--mut)}' +
    '.dv-t{table-layout:fixed}.dv-t tbody tr:hover td{background:#f8fbff}.dv-t td.num{font-variant-numeric:tabular-nums}.dv-t input.dv-qty,.dv-t input.dv-cost{text-align:center;font-weight:700;font-size:15px;direction:ltr}.dv-t .tot{font-size:15px;color:#0f2742;text-align:center}' +
    '.dv-t tr.free td{background:#f0fdf4}.dv-t .acts{display:flex;gap:6px;justify-content:center}.dv-t .fr{border:0;background:#e6f6ec;color:#166534;border-radius:8px;height:30px;padding:0 9px;cursor:pointer;font:inherit;font-size:12px;font-weight:800;white-space:nowrap}' +
    '.dv-dc{display:flex;gap:3px;align-items:center}.dv-t input.dv-disc{width:100%;min-width:0;text-align:center;direction:ltr;font-weight:700}.dv-dt{border:1px solid #cfd8e3;background:#f3f6fa;border-radius:7px;height:30px;min-width:34px;padding:0 5px;cursor:pointer;font:inherit;font-size:12px;font-weight:800;color:#1A3257}.dv-dt:hover{background:#e3ebf5}.dv-t select.dv-tax{width:100%;font-size:12.5px;padding:5px 3px}' +
    '.dv-keys{display:flex;gap:6px 16px;flex-wrap:wrap;font-size:12px;color:var(--mut);margin:-4px 2px 10px}.dv-keys kbd{background:#eef2f7;border-radius:5px;padding:1px 6px;font-size:11px;margin-inline:1px}' +
    '#dinvLinesBody tr:focus-within{background:#fff6cc;box-shadow:inset 4px 0 0 #1f78d1}' +
    '.dv-bar{position:sticky;bottom:0;z-index:20;background:#fff;border:1px solid var(--ln);border-top:3px solid var(--b);border-radius:14px;padding:12px 16px;display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;box-shadow:0 -6px 20px rgba(15,39,66,.08)}' +
    '.dv-sum{display:flex;gap:22px;flex-wrap:wrap}.dv-sum small{display:block;color:var(--mut);font-size:12px}.dv-sum b{font-size:17px}.dv-sum .grand b{font-size:24px;color:#0d47a1}.dv-act{display:flex;gap:8px;flex-wrap:wrap}' +
    '@media(max-width:1100px){.dv-grid,.dv-grid.dv-g5{grid-template-columns:repeat(2,1fr)}}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  /* ================= حالة الواجهة ================= */
  var active = -1, results = [], lastQuery = '';
  function beep(ok) { try { var C = window.AudioContext || window.webkitAudioContext, c = new C(), o = c.createOscillator(), g = c.createGain(); o.connect(g); g.connect(c.destination); o.frequency.value = ok ? 880 : 220; g.gain.value = 0.05; o.start(); setTimeout(function () { o.stop(); c.close(); }, ok ? 70 : 220); } catch (e) { } }

  function parseQty(raw) {
    var s = String(raw || '').trim().split('').map(normChar).join('');
    var m = s.match(/^(\d+(?:[.,]\d+)?)\s*[*x×]\s*(.+)$/);
    if (m) return { qty: num(m[1].replace(',', '.')), q: m[2].trim() };
    m = s.match(/^(.+?)\s*[*x×]\s*(\d+(?:[.,]\d+)?)$/);
    if (m) return { qty: num(m[2].replace(',', '.')), q: m[1].trim() };
    return { qty: 1, q: String(raw || '').trim() };
  }
  function costFor(it, unit) {
    var last = lastCosts()[it.id], base = last ? last.cost : (num(it.default_cost) || num(it.avg_cost));
    return +(base * factorOf(it, unit)).toFixed(4);
  }
  function addItem(it, qty, keepFocus, forceNew) {
    var unit = (typeof getDefaultPurchaseUnit === 'function' ? getDefaultPurchaseUnit(it) : (it.unit || '')), line = null;
    if (!forceNew) {
      line = dinvLines.find(function (l) { return l.itemCode === it.code && String(l.unit) === String(unit) && !l.free; });
      if (!line && !allowDup()) {                                   // التكرار غير مسموح: ادمج مع سطر الصنف بأي وحدة
        var any = dinvLines.find(function (l) { return l.itemCode === it.code; });
        if (any) { qty = +(qty * factorOf(it, unit) / (factorOf(it, any.unit) || 1)).toFixed(4); line = any; }
      }
    }
    if (line) line.qty = +(num(line.qty) + qty).toFixed(4);
    else { lineCounter++; line = { id: lineCounter, itemCode: it.code, qty: qty, cost: costFor(it, unit), unit: unit }; dinvLines.push(line); }
    renderDinvLines();
    var tr = document.querySelector('#dinvLinesBody tr[data-id="' + line.id + '"]');
    if (tr) { tr.classList.add('flash'); tr.scrollIntoView({ block: 'nearest' }); if (!keepFocus) { var q = tr.querySelector('.dv-qty'); if (q) { q.focus(); q.select(); } } }
    beep(true); saveDraftSoon();
  }
  function addFree(srcId) {                                         // سطر مجاني لنفس الصنف: كمية 1 وتكلفة صفر
    var i = dinvLines.findIndex(function (l) { return String(l.id) === String(srcId); }); if (i < 0) return;
    var src = dinvLines[i]; lineCounter++;
    var nl = { id: lineCounter, itemCode: src.itemCode, qty: 1, cost: 0, unit: src.unit, free: true };
    dinvLines.splice(i + 1, 0, nl); renderLines();
    var tr = document.querySelector('#dinvLinesBody tr[data-id="' + nl.id + '"]');
    if (tr) { tr.classList.add('flash'); var q = tr.querySelector('.dv-qty'); if (q) { q.focus(); q.select(); } }
    saveDraftSoon();
  }
  function freeAllowed() { try { return !!loadPurchaseSettings().allowFreeTextItems; } catch (e) { return false; } }
  function actionsHtml(q) {
    var h = '<div class="dv-ar" data-act="new">➕ إضافة «' + esc(q) + '» كمنتج جديد <small>— يُفتح نموذج المنتج الكامل</small></div>';
    if (freeAllowed()) h += '<div class="dv-ar" data-act="free">✍️ إدخال حر «' + esc(q) + '» <small>— بدون تسجيل منتج، تُحمَّل تكلفته على تكلفة المبيعات</small></div>';
    return h;
  }
  function addFreeText(text, qty) {
    text = String(text || '').trim();
    if (!freeAllowed()) { var e = $('dinvErr'); if (e) e.textContent = 'الإدخال الحر غير مسموح — فعّله من إعدادات المشتريات (إدخال الفواتير)'; return; }
    if (!text) { text = (prompt('اكتب اسم/وصف البند') || '').trim(); if (!text) return; }
    lineCounter++;
    var line = { id: lineCounter, itemCode: '__FREE__', desc: text, qty: qty || 1, cost: 0, unit: '', freeText: true };
    dinvLines.push(line); renderLines();
    var tr = document.querySelector('#dinvLinesBody tr[data-id="' + line.id + '"]');
    if (tr) { tr.classList.add('flash'); var c = tr.querySelector('.dv-cost'); if (c) { c.focus(); c.select(); } }
    saveDraftSoon();
  }
  function newProduct(name, qty) {
    if (!window.QuickAdd || !QuickAdd.product) return;
    QuickAdd.product({ name: name || '', onDone: function (it) { if (it) { addItem(it, qty || 1, false); var s = $('dvSearch'); if (s) s.value = ''; } } });
  }
  function closeResults() { var r = $('dvResults'); if (r) r.style.display = 'none'; active = -1; results = []; }
  function showResults(q) {
    var box = $('dvResults'); if (!box) return;
    var p = parseQty(q); lastQuery = p.q;
    if (!p.q) { closeResults(); return; }
    results = search(p.q, 25);
    if (!results.length) { box.innerHTML = '<div class="dv-none">لا توجد أصناف مطابقة «' + esc(p.q) + '»</div>' + actionsHtml(p.q); box.style.display = ''; active = -1; return; }
    active = 0; var last = lastCosts();
    box.innerHTML = results.map(function (r, i) {
      var it = r.it, lc = last[it.id];
      return '<div class="dv-r ' + (i === 0 ? 'on' : '') + '" data-i="' + i + '"><div class="m"><div class="n">' + highlight(it.name, p.q) + (r.fuzzy ? ' <span class="fz">تقريبي</span>' : '') + '</div><div class="s"><span>الكود: ' + highlight(it.code, p.q) + '</span>' +
        (it.barcode ? '<span>باركود: ' + highlight(it.barcode, p.q) + '</span>' : '') + (it.cashier_code ? '<span>كاشير: ' + highlight(it.cashier_code, p.q) + '</span>' : '') + '</div></div>' +
        '<div class="p"><b>' + qfmt(it.qty) + '</b>المتاح' + (lc ? '<br>آخر شراء ' + money(lc.cost) : '') + '</div></div>';
    }).join('') + actionsHtml(p.q);
    box.style.display = '';
  }
  function setActive(i) {
    var rows = document.querySelectorAll('#dvResults .dv-r'); if (!rows.length) return;
    active = (i + rows.length) % rows.length;
    rows.forEach(function (r, k) { r.classList.toggle('on', k === active); });
    rows[active].scrollIntoView({ block: 'nearest' });
  }
  function commitSearch(forceNew) {
    var inp = $('dvSearch'), p = parseQty(inp.value); if (!p.q) return;
    var ex = exactMatches(p.q);
    if (ex.length === 1) { addItem(ex[0], p.qty || 1, !forceNew, forceNew); inp.value = ''; closeResults(); if (!forceNew) inp.focus(); return; }   // مسح باركود: يضيف ويبقى المؤشر في البحث
    if (!ex.length) {
      if (results.length && active >= 0) { addItem(results[active].it, p.qty || 1, false, forceNew); inp.value = ''; closeResults(); return; }
      beep(false); var e = $('dinvErr'); if (e) e.textContent = 'لا يوجد صنف بهذا الباركود/الاسم: «' + p.q + '» — اختر «إضافة كمنتج جديد»' + (freeAllowed() ? ' أو «إدخال حر»' : '') + ' من القائمة'; inp.select(); return;
    }
    if (results.length) { addItem(results[Math.max(active, 0)].it, p.qty || 1, false, forceNew); inp.value = ''; closeResults(); }
  }

  /* ================= عرض الأسطر ================= */
  /* خصم وضريبة لكل سطر (نفس منطق الخادم) */
  function taxList() { return (typeof taxTypes !== 'undefined' && taxTypes) ? taxTypes.filter(function (t) { return t.is_active !== false; }) : []; }
  function defTax() {
    var v = ($('dinvTaxType') || {}).value || '';
    // فاتورة جديدة: الافتراضي من إعدادات المشتريات (حتى لو لم تُحمَّل قائمة الضرائب وقت فتح النموذج)
    if (!v && !window.__dinvEditOf) { try { v = loadPurchaseSettings().defaultTaxType || ''; } catch (e) { } }
    return v;
  }
  function lineTax(l) { return l.tax === undefined ? defTax() : (l.tax || ''); }
  function calc(l) {
    var g = +(num(l.qty) * num(l.cost)).toFixed(2), d = l.dtype === 'amt' ? num(l.disc) : +(g * Math.min(num(l.disc), 100) / 100).toFixed(2);
    d = +Math.min(d, g).toFixed(2); var n = +(g - d).toFixed(2), code = lineTax(l), t = taxList().find(function (x) { return x.code === code; }), r = t ? num(t.rate) : 0;
    var incl = (($('dinvTaxCalcMethod') || {}).value === 'inclusive'), sub = n, tax = 0;
    if (t && r) { if (incl) { sub = +(n / (1 + r / 100)).toFixed(2); tax = +(n - sub).toFixed(2); } else tax = +(n * r / 100).toFixed(2); }
    return { g: g, d: d, n: n, sub: sub, tax: tax, code: t ? code : '', t: t, r: r };
  }
  function rowHtml(l, i) {
    var it = itemOf(l.itemCode), units = it ? getTemplateUnitsForItem(it) : [{ value: l.unit, label: l.unit || '—' }];
    var last = it ? lastCosts()[it.id] : null;
    return '<tr data-id="' + l.id + '"' + (l.free ? ' class="free"' : '') + '><td>' + (i + 1) + '</td>' +
      '<td class="nm"><b>' + esc(it ? it.name : (l.freeText ? l.desc : l.itemCode)) + (l.free ? ' <span class="dv-chip info">🎁 مجاني</span>' : '') + (l.freeText ? ' <span class="dv-chip info" title="غير مسجَّل كمنتج: لا يدخل المخزون وتُحمَّل تكلفته على تكلفة المبيعات">🧾 بند حر — تكلفة مبيعات</span>' : '') + '</b><small>' + (l.freeText ? '' : '<span>' + esc(l.itemCode) + '</span>') + (it && it.barcode ? '<span>▮▯ ' + esc(it.barcode) + '</span>' : '') + (it ? '<span>المتاح: ' + qfmt(it.qty) + '</span>' : '') + '</small></td>' +
      '<td><select class="dv-unit">' + units.map(function (u) { return '<option value="' + esc(u.value) + '"' + (String(u.value) === String(l.unit) ? ' selected' : '') + '>' + esc(u.label) + '</option>'; }).join('') + '</select></td>' +
      '<td><input class="dv-qty" type="text" data-num="1" inputmode="decimal" autocomplete="off" value="' + esc(l.qty) + '"></td>' +
      '<td><input class="dv-cost" type="text" data-num="1" inputmode="decimal" autocomplete="off" value="' + esc(l.cost) + '"><div class="dv-cinfo">' + costNote(l, it, last) + '</div></td>' +
      '<td><div class="dv-dc"><input class="dv-disc" type="text" data-num="1" inputmode="decimal" autocomplete="off" placeholder="0" value="' + (num(l.disc) ? esc(l.disc) : '') + '"><button type="button" class="dv-dt" tabindex="-1" title="تبديل نوع الخصم: نسبة % / مبلغ">' + (l.dtype === 'amt' ? 'ر.س' : '%') + '</button></div></td>' +
      '<td><select class="dv-tax" tabindex="-1" title="الضريبة على هذا الصنف"><option value="">معفى</option>' + taxList().map(function (t) { return '<option value="' + esc(t.code) + '"' + (t.code === lineTax(l) ? ' selected' : '') + '>' + esc(window.taxLbl ? taxLbl(t) : (t.name_ar || t.code) + ' ' + t.rate + '%') + '</option>'; }).join('') + '</select></td>' +
      '<td class="tot">' + money(calc(l).n) + '</td><td><div class="acts">' + (allowDup() && !l.freeText ? '<button type="button" class="fr" tabindex="-1" title="إضافة سطر آخر لنفس الصنف بكمية مجانية وتكلفة صفر">＋ مجاني</button>' : '') + '<button type="button" class="rm" tabindex="-1" title="حذف السطر">✕</button></div></td></tr>';
  }
  function costNote(l, it, last) {
    if (l.freeText) return '<span class="dv-chip info">يُحمَّل على تكلفة المبيعات</span>';
    if (num(l.cost) <= 0) return l.free ? '<span class="dv-chip info">هدية — بدون تكلفة</span>' : '<span class="dv-chip bad">بلا تكلفة</span>';
    if (!last || !it) return '<span class="dv-chip info">أول شراء</span>';
    var lc = last.cost * factorOf(it, l.unit), d = lc ? (num(l.cost) - lc) / lc * 100 : 0;
    if (Math.abs(d) < 0.5) return '<span class="dv-chip info">مثل آخر شراء</span>';
    var W = warnPct(), big = W > 0 && Math.abs(d) >= W;                  // حدّ التنبيه من إعدادات المشتريات › رقابة الأسعار
    return '<span class="dv-chip ' + (big ? (d > 0 ? 'up' : 'dn') : 'info') + '" title="آخر شراء ' + money(lc) + '">' + (big ? '⚠ ' : '') + (d > 0 ? '▲' : '▼') + ' ' + Math.abs(d).toFixed(1) + '% · آخر ' + money(lc) + '</span>';
  }
  function renderLines() {
    var body = $('dinvLinesBody'); if (!body) return;
    var shown = dinvLines.filter(function (l) { return l.itemCode; });
    body.innerHTML = shown.map(rowHtml).join('');
    var em = $('dvEmpty'); if (em) em.style.display = shown.length ? 'none' : '';
    var t = body.closest('.dv-tw'); if (t) t.style.display = shown.length ? '' : 'none';
    recalcDinvTotals();
  }
  var origRecalc = window.recalcDinvTotals;
  /* حساب الفاتورة كاملة (نفس منطق الخادم): خصم الأصناف ← توزيع خصم الفاتورة ← الضريبة ← التسوية */
  function computeAll() {
    var A = (window.InvoiceAdjust ? InvoiceAdjust.read('dinv') : { pct: 0, amt: 0, adj: 0 });
    var incl = (($('dinvTaxCalcMethod') || {}).value === 'inclusive');
    var rows = dinvLines.filter(function (l) { return l.itemCode; }).map(function (l) { return { l: l, c: calc(l) }; });
    var base = +rows.reduce(function (a, r) { return a + r.c.n; }, 0).toFixed(2);
    var D = A.pct ? +(base * A.pct / 100).toFixed(2) : +A.amt.toFixed(2); D = Math.min(D, base);
    var left = D, live = rows.filter(function (r) { return r.c.n > 0; }), last = live[live.length - 1];
    var T = { g: 0, ld: 0, id: 0, sub: 0, tax: 0, adj: A.adj || 0, over: A.amt > base + 0.005 && base > 0 }, used = {};
    rows.forEach(function (r) {
      var a = 0; if (D && base > 0 && r.c.n > 0) { a = (r === last) ? left : +(D * r.c.n / base).toFixed(2); a = Math.min(a, r.c.n, left); }
      left = +(left - a).toFixed(2); r.alloc = a;
      var n2 = +(r.c.n - a).toFixed(2), rate = r.c.r, t = r.c.t, sub = n2, tax = 0, gex = r.c.g, nex = r.c.n;
      if (t && rate) { if (incl) { sub = +(n2 / (1 + rate / 100)).toFixed(2); tax = +(n2 - sub).toFixed(2); gex = +(r.c.g / (1 + rate / 100)).toFixed(2); nex = +(r.c.n / (1 + rate / 100)).toFixed(2); } else tax = +(n2 * rate / 100).toFixed(2); }
      r.n2 = n2; r.sub = sub; r.tax = tax; r.gex = gex; r.nex = nex;
    });
    /* ضريبة كل نوع تُحسب على إجمالي أصنافه ثم يُوزَّع فرق التقريب على آخر سطر (فلا يختلف الإجمالي عن نسبة الضريبة × الصافي) */
    var grp = {};
    rows.forEach(function (r) { if (r.c.t && r.c.r) { var g = grp[r.c.code] || (grp[r.c.code] = { n: 0, tax: 0, last: null, rate: r.c.r }); g.n += r.n2; g.tax += r.tax; g.last = r; } });
    Object.keys(grp).forEach(function (k) {
      var g = grp[k], N = +g.n.toFixed(2), target = incl ? +(N - +(N / (1 + g.rate / 100)).toFixed(2)).toFixed(2) : +(N * g.rate / 100).toFixed(2), diff = +(target - g.tax).toFixed(2);
      if (diff && g.last) { g.last.tax = +(g.last.tax + diff).toFixed(2); if (incl) g.last.sub = +(g.last.sub - diff).toFixed(2); }
    });
    rows.forEach(function (r) {
      T.g += r.gex; T.ld += r.gex - r.nex; T.id += r.nex - r.sub; T.sub += r.sub; T.tax += r.tax; if (r.c.t && r.tax) used[r.c.code] = r.c.t;
    });
    T.used = used; T.rows = rows; T.total = +(T.sub + T.tax + T.adj).toFixed(2);
    return T;
  }
  function recalc() {
    if (typeof origRecalc === 'function') origRecalc();
    var valid = dinvLines.filter(function (l) { return l.itemCode; });
    var s = function (id, v) { var e = $(id); if (e) e.textContent = v; };
    var X = computeAll(), used = X.used, T = { g: X.g, d: X.ld + X.id, sub: X.sub, tax: X.tax };
    var ks = Object.keys(used);
    s('dinvGross', money(T.g)); s('dinvDiscount', money(T.d)); s('dinvSubtotal', money(T.sub)); s('dinvTaxAmount', money(T.tax)); s('dinvAdj', (X.adj > 0 ? '+' : '') + money(X.adj)); s('dinvTotal', money(X.total));
    var ad = $('dinvAdj'); if (ad && ad.parentNode) ad.parentNode.style.display = X.adj ? '' : 'none';
    var ie = $('dinvErr'); if (ie && X.over) ie.textContent = 'خصم الفاتورة أكبر من قيمة الأصناف'; else if (ie && /خصم الفاتورة أكبر/.test(ie.textContent)) ie.textContent = '';
    s('dinvTaxLabel', ks.length === 1 ? 'الضريبة (' + (window.taxLbl ? taxLbl(used[ks[0]]) : (used[ks[0]].name_ar || ks[0]) + ' ' + used[ks[0]].rate + '%') + ')' : (ks.length > 1 ? 'الضريبة (' + ks.length + ' أنواع)' : 'الضريبة'));
    var dg = $('dinvDiscount'); if (dg && dg.parentNode) dg.parentNode.style.display = T.d > 0 ? '' : 'none';
    var gg = $('dinvGross'); if (gg && gg.parentNode) gg.parentNode.style.display = T.d > 0 ? '' : 'none';
    /* تنبيه: ضريبة غير مربوطة بحساب → لن تظهر كسطر مستقل في القيد (تُدمج في المخزون) */
    if (window.__inputVatSet === undefined) { window.__inputVatSet = null; try { api('GET', '/api/account-settings').then(function (r) { var ro = (r.roles || []).filter(function (x) { return x.key === 'input_vat'; })[0]; window.__inputVatSet = !!(ro && ro.source === 'custom'); recalc(); }).catch(function () { window.__inputVatSet = true; }); } catch (e) { window.__inputVatSet = true; } }
    var w = $('dvTaxWarn'); if (!w && ie && ie.parentNode) { w = document.createElement('div'); w.id = 'dvTaxWarn'; w.style.cssText = 'background:#fff6cc;border:1px solid #f0d56a;color:#6b4e00;border-radius:10px;padding:8px 12px;margin:8px 0;font-size:12.5px;font-weight:700;line-height:1.8;display:none'; ie.parentNode.insertBefore(w, ie); }
    if (w) { var na = ks.filter(function (k) { return !used[k].account_code; }); var show = na.length && X.tax > 0 && window.__inputVatSet === false; w.style.display = show ? '' : 'none'; if (show) w.textContent = '⚠ الضريبة (' + na.join('، ') + ') غير مربوطة بحساب، لذلك لن تظهر كسطر مستقل في القيد بل تُضاف إلى المخزون. اربط حساب ضريبة المدخلات بنوع الضريبة (إعدادات الضرائب) أو حدّد «ضريبة المشتريات (مدخلات) — الافتراضية» في إعدادات الحسابات.'; }
    s('dvCount', valid.length); s('dvSumItems', valid.length); s('dvSumQty', qfmt(valid.reduce(function (a, l) { return a + num(l.qty); }, 0)));
    var d = $('dinvDate') && $('dinvDate').value ? new Date($('dinvDate').value) : new Date(), terms = parseInt(($('dinvTerms') || {}).value) || 0;
    if (!isNaN(d)) { d.setDate(d.getDate() + terms); s('dvDue', terms > 0 ? 'يستحق السداد في ' + d.toISOString().slice(0, 10) : 'الدفع فوري'); }
  }
  window.recalcDinvTotals = recalcDinvTotals = recalc;
  document.addEventListener('iadj:change', function (e) { if (e.detail === 'dinv') saveDraftSoon(); });
  document.addEventListener('change', function (e) { if (e.target && (e.target.id === 'dinvTaxType' || e.target.id === 'dinvTaxCalcMethod')) { try { renderLines(); saveDraftSoon(); } catch (x) { } } });
  window.renderDinvLines = renderDinvLines = renderLines;
  window.addDinvLine = addDinvLine = function () { var s = $('dvSearch'); if (s && s.offsetParent) s.focus(); };

  /* ================= أحداث الأسطر ================= */
  function lineOf(el) { var tr = el.closest('tr'); return tr ? dinvLines.find(function (l) { return String(l.id) === tr.dataset.id; }) : null; }
  function wire() {
    var body = $('dinvLinesBody'), inp = $('dvSearch'), box = $('dvResults'); if (!body || body.__w) return; body.__w = 1;
    body.addEventListener('input', function (e) {
      var l = lineOf(e.target); if (!l) return;
      if (e.target.classList.contains('dv-disc')) l.disc = num(e.target.value); else if (e.target.classList.contains('dv-qty')) l.qty = num(e.target.value); else if (e.target.classList.contains('dv-cost')) { l.cost = num(e.target.value); if (l.free && l.cost > 0) { l.free = false; var tr0 = e.target.closest('tr'); tr0.classList.remove('free'); var ch = tr0.querySelector('.nm .dv-chip'); if (ch) ch.remove(); } } else return;
      var tr = e.target.closest('tr'); tr.querySelector('.tot').textContent = money(calc(l).n);
      tr.querySelector('.dv-cinfo').innerHTML = costNote(l, itemOf(l.itemCode), itemOf(l.itemCode) ? lastCosts()[itemOf(l.itemCode).id] : null);
      recalc(); saveDraftSoon();
    });
    body.addEventListener('change', function (e) {
      if (e.target.classList.contains('dv-tax')) { var lt = lineOf(e.target); if (lt) { lt.tax = e.target.value; e.target.closest('tr').querySelector('.tot').textContent = money(calc(lt).n); recalc(); saveDraftSoon(); } return; }
      if (!e.target.classList.contains('dv-unit')) return;
      var l = lineOf(e.target), it = l && itemOf(l.itemCode); if (!l) return;
      var of = it ? factorOf(it, l.unit) : 1, nf = it ? factorOf(it, e.target.value) : 1;
      if (of !== nf) l.cost = +(num(l.cost) / of * nf).toFixed(4);
      l.unit = e.target.value; renderLines(); saveDraftSoon();
    });
    body.addEventListener('click', function (e) { var l = lineOf(e.target); if (!l) return; if (e.target.classList.contains('dv-dt')) { l.dtype = l.dtype === 'amt' ? 'pct' : 'amt'; renderLines(); saveDraftSoon(); var di = document.querySelector('#dinvLinesBody tr[data-id="' + l.id + '"] .dv-disc'); if (di) { di.focus(); di.select(); } return; }
      if (e.target.classList.contains('fr')) { addFree(l.id); return; } if (!e.target.classList.contains('rm')) return; dinvLines = dinvLines.filter(function (x) { return x !== l; }); renderLines(); saveDraftSoon(); });
    body.addEventListener('keydown', function (e) {
      var t = e.target, isQ = t.classList.contains('dv-qty'), isC = t.classList.contains('dv-cost'), isD = t.classList.contains('dv-disc'); if (!isQ && !isC && !isD) return;
      var tr = t.closest('tr'), rows = Array.prototype.slice.call(body.querySelectorAll('tr')), i = rows.indexOf(tr);
      var go = function (el) { if (el) { el.focus(); el.select(); } };
      if (e.key === 'Enter') {
        e.preventDefault();
        if (isQ) go(tr.querySelector('.dv-cost')); else { inp.focus(); inp.select(); }
      } else if (e.key === 'Tab' && !e.shiftKey && isD) {                // Tab من التكلفة: السطر التالي (الكمية) أو مربع البحث بعد آخر سطر
        e.preventDefault(); var nx = rows[i + 1]; if (nx) go(nx.querySelector('.dv-qty')); else { inp.focus(); inp.select(); }
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        var tg = rows[i + (e.key === 'ArrowDown' ? 1 : -1)]; if (tg) { e.preventDefault(); go(tg.querySelector(isQ ? '.dv-qty' : isD ? '.dv-disc' : '.dv-cost')); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); inp.focus(); inp.select(); }
      }
    });
    inp.addEventListener('input', function () { var e = $('dinvErr'); if (e) e.textContent = ''; showResults(inp.value); });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive(active + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
      else if (e.key === 'Enter') { e.preventDefault(); commitSearch(e.shiftKey); }
      else if (e.key === 'Tab' && !e.shiftKey && inp.value.trim() && ($('dvResults') || {}).style && $('dvResults').style.display !== 'none') { e.preventDefault(); commitSearch(false); }
      else if (e.key === 'Escape') { closeResults(); }
    });
    inp.addEventListener('blur', function () { setTimeout(closeResults, 160); });
    box.addEventListener('mousedown', function (e) {
      var ac = e.target.closest('.dv-ar');
      if (ac) { e.preventDefault(); var pq = parseQty(inp.value); inp.value = ''; closeResults(); if (ac.dataset.act === 'free') addFreeText(pq.q, pq.qty || 1); else newProduct(pq.q, pq.qty || 1); return; }
      var r = e.target.closest('.dv-r'); if (!r) return; e.preventDefault();
      var p = parseQty(inp.value); addItem(results[+r.dataset.i].it, p.qty || 1, false, e.shiftKey); inp.value = ''; closeResults();
    });
    document.addEventListener('keydown', function (e) {
      var f = $('dinvFormBox'); if (!f || f.style.display === 'none') return;
      if (e.key === 'F2') { e.preventDefault(); inp.focus(); inp.select(); }
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); window.submitDirectPinv(); }
    });
    var form = $('dinvFormBox');
    ['input', 'change'].forEach(function (ev) { form.addEventListener(ev, function (e) {
      if (e.target.id === 'dinvRecvDate' && e.isTrusted !== false && ev === 'input') e.target.dataset.touched = '1';
      if (e.target.id === 'dinvDate') {          // تاريخ الاستلام يتبع تاريخ الفاتورة ما لم يُعدَّل يدوياً
        var rc = $('dinvRecvDate'); if (rc && (!rc.value || !rc.dataset.touched)) rc.value = e.target.value;
      } if (e.target.id === 'dinvDate' || e.target.id === 'dinvTerms') recalc(); if (e.target.id === 'dinvSupNum' || e.target.id === 'dinvSupplier') dupCheck(); if (!e.target.closest('#dinvLinesBody') && e.target.id !== 'dvSearch') saveDraftSoon(); }); });
  }

  /* ================= تكرار رقم فاتورة المورد ================= */
  function dupInvoice() {
    var sup = ($('dinvSupplier') || {}).value, n = (($('dinvSupNum') || {}).value || '').trim();
    if (!sup || !n) return null;
    return ((typeof invoices !== 'undefined' && invoices) || []).find(function (v) { return v.supplier_code === sup && String(v.supplier_inv_number || '').trim() === n && v.status !== 'cancelled'; }) || null;
  }
  function dupCheck() { var w = $('dvDupWarn'), d = dupInvoice(); if (!w) return; w.style.display = d ? '' : 'none'; w.textContent = d ? '⚠ هذا الرقم مسجّل لنفس المورد سابقاً (الفاتورة ' + d.inv_number + ')' : ''; }

  /* ================= المسودة ================= */
  var KEY = 'dinv_draft_v1', timer = null;
  function collect() {
    var g = function (id) { return ($(id) || {}).value || ''; };
    return { sup: g('dinvSupplier'), date: g('dinvDate'), recv: g('dinvRecvDate'), supNum: g('dinvSupNum'), ref: g('dinvRef'), terms: g('dinvTerms'), cc: g('dinvCostCenter'), tax: g('dinvTaxType'), method: g('dinvTaxCalcMethod'), wh: g('dinvWarehouse'), adj: (window.InvoiceAdjust ? InvoiceAdjust.state('dinv') : null),
      lines: dinvLines.filter(function (l) { return l.itemCode; }).map(function (l) { return { itemCode: l.itemCode, qty: l.qty, cost: l.cost, unit: l.unit, free: !!l.free, disc: l.disc, dtype: l.dtype, tax: l.tax, desc: l.desc, freeText: !!l.freeText }; }), at: Date.now() };
  }
  function saveDraft() { try { var d = collect(); if (!d.lines.length) return; localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { } }
  function saveDraftSoon() { clearTimeout(timer); timer = setTimeout(saveDraft, 500); }
  function clearDraft() { try { localStorage.removeItem(KEY); } catch (e) { } var b = $('dvDraftBar'); if (b) b.style.display = 'none'; }
  function loadDraft() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } }
  function offerDraft() {
    var b = $('dvDraftBar'), d = loadDraft(); if (!b) return;
    if (!d || !d.lines || !d.lines.length || dinvLines.some(function (l) { return l.itemCode; })) { b.style.display = 'none'; return; }
    b.style.display = ''; b.innerHTML = '📝 لديك مسودة غير مرحّلة (' + d.lines.length + ' صنف' + (d.at ? '، ' + new Date(d.at).toLocaleString('ar-EG') : '') + ') <button type="button" onclick="DirectInvoice.restore()">استعادة</button><button type="button" onclick="DirectInvoice.discard()">تجاهل</button>';
  }
  function restore(dd) {
    var d = dd || loadDraft(); if (!d) return;
    var set = function (id, v) { var e = $(id); if (e && v != null) e.value = v; };
    set('dinvSupplier', d.sup); set('dinvDate', d.date); set('dinvRecvDate', d.recv || d.date); set('dinvSupNum', d.supNum); set('dinvRef', d.ref); set('dinvTerms', d.terms); set('dinvCostCenter', d.cc); set('dinvTaxType', d.tax); set('dinvTaxCalcMethod', d.method); set('dinvWarehouse', d.wh);
    dinvLines = d.lines.map(function (l) { lineCounter++; return { id: lineCounter, itemCode: l.itemCode, qty: l.qty, cost: l.cost, unit: l.unit, free: !!l.free, disc: l.disc, dtype: l.dtype, tax: l.tax, desc: l.desc, freeText: !!l.freeText }; });
    if (window.InvoiceAdjust) InvoiceAdjust.restore('dinv', d.adj);
    renderLines(); dupCheck(); var b = $('dvDraftBar'); if (b) b.style.display = 'none';
  }

  /* ================= المسودات المحفوظة (متعددة، يدوية) ================= */
  var DKEY = 'dinv_drafts_v2';
  function allDrafts() { try { var a = JSON.parse(localStorage.getItem(DKEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function putDrafts(a) { try { localStorage.setItem(DKEY, JSON.stringify(a)); } catch (e) { alert('تعذّر حفظ المسودة: مساحة التخزين ممتلئة'); } }
  function supName(c) { var s = ((typeof suppliers !== 'undefined' && suppliers) || []).find(function (x) { return x.code === c; }); return s ? s.name : (c || ''); }
  function draftTotal(d) {
    var tot = 0; (d.lines || []).forEach(function (l) { tot += num(l.qty) * num(l.cost); }); return tot;
  }
  function updDraftBtn() { var n = allDrafts().length; document.querySelectorAll('.dv-draftcount').forEach(function (e) { e.textContent = n ? ' (' + n + ')' : ''; }); }
  function saveNamed() {
    var d = collect();
    if (!d.lines.length && !d.sup) { var e = $('dinvErr'); if (e) e.textContent = 'لا يوجد ما يُحفظ كمسودة — أضف مورداً أو صنفاً أولاً'; return; }
    var a = allDrafts(), id = window.__dinvDraftId, i = id ? a.findIndex(function (x) { return x.id === id; }) : -1;
    d.id = id || ('D' + Date.now().toString(36)); d.at = Date.now();
    if (i >= 0) a[i] = d; else a.unshift(d);
    putDrafts(a); clearDraft(); window.__dinvDraftId = null;
    try { clearDinvEditMode(); } catch (e) { }
    resetDirectInvoiceForm(); toggleDirectInvoiceForm(false); updDraftBtn();
    if (window.showSavedBanner) showSavedBanner('تم حفظ الفاتورة كمسودة (' + d.lines.length + ' صنف) — افتحها لاحقاً من زر «المسودات»'); else alert('تم حفظ المسودة');
  }
  function openDraft(id) {
    var d = allDrafts().find(function (x) { return x.id === id; }); if (!d) return;
    var m = $('dvDraftsModal'); if (m) m.remove();
    toggleDirectInvoiceForm(true);
    try { clearDinvEditMode(); } catch (e) { }
    restore(d); window.__dinvDraftId = id;
    var e = $('dinvErr'); if (e) e.textContent = '';
    var bar = $('dvDraftBar'); if (bar) { bar.style.display = ''; bar.innerHTML = '📝 تعمل الآن على مسودة محفوظة — عند الترحيل تُحذف المسودة تلقائياً. <button type="button" onclick="DirectInvoice.saveNamed()">تحديث المسودة</button>'; }
  }
  function delDraft(id) { if (!confirm('حذف هذه المسودة نهائياً؟')) return; putDrafts(allDrafts().filter(function (x) { return x.id !== id; })); updDraftBtn(); listDrafts(); }
  function listDrafts() {
    var old = $('dvDraftsModal'); if (old) old.remove();
    var a = allDrafts(), ov = document.createElement('div'); ov.id = 'dvDraftsModal'; ov.className = 'qa-ov';
    if (window.QuickAdd && QuickAdd.css) QuickAdd.css();
    ov.innerHTML = '<div class="qa-box" style="max-width:760px"><div class="qa-hd"><h3>📂 مسودات فواتير الشراء المباشرة</h3><button type="button" id="dvDX">✕ إغلاق</button></div><div class="qa-bd">' +
      (a.length ? '<table style="width:100%;border-collapse:collapse;font-size:14px"><thead><tr style="text-align:right;color:#64748b"><th>المورد</th><th>الأصناف</th><th>القيمة التقريبية</th><th>آخر حفظ</th><th></th></tr></thead><tbody>' +
        a.map(function (d) { return '<tr style="border-top:1px solid #e5e7eb"><td style="padding:10px 6px"><b>' + esc(supName(d.sup) || '— بدون مورد —') + '</b>' + (d.supNum ? '<br><small>فاتورة المورد: ' + esc(d.supNum) + '</small>' : '') + '</td><td>' + (d.lines || []).length + '</td><td>' + money(draftTotal(d)) + '</td><td>' + new Date(d.at).toLocaleString('ar-EG') + '</td><td style="white-space:nowrap"><button type="button" class="btn" data-open="' + d.id + '">فتح وإكمال</button> <button type="button" class="btn secondary" data-del="' + d.id + '">🗑</button></td></tr>'; }).join('') + '</tbody></table>'
        : '<div class="dv-none">لا توجد مسودات محفوظة. من شاشة الفاتورة اضغط «💾 حفظ كمسودة».</div>') +
      '<div style="margin-top:10px;color:#64748b;font-size:12px">المسودات تُحفظ على هذا المتصفح/الجهاز فقط.</div></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', function (e) {
      if (e.target === ov || e.target.id === 'dvDX') { ov.remove(); return; }
      var o = e.target.closest('[data-open]'); if (o) { openDraft(o.dataset.open); return; }
      var x = e.target.closest('[data-del]'); if (x) delDraft(x.dataset.del);
    });
  }
  document.addEventListener('DOMContentLoaded', updDraftBtn); setTimeout(updDraftBtn, 800);

  /* ================= ربط بالدوال الحالية ================= */
  async function ensureLists(force) {                  // لو فشل تحميل الموردين/المستودعات/الأصناف عند الدخول: أعد جلبها الآن
    var need = missing().length > 0;
    if (!need) return;
    try {
      var keep = ($('dinvSupplier') || {}).value;
      if (!suppliers.length) suppliers = await api('GET', '/api/suppliers');
      if (!warehouses.length) warehouses = await api('GET', '/api/warehouses');
      if (!items.length) items = await api('GET', '/api/items');
      if (typeof refreshSelects === 'function') refreshSelects();
      if (typeof refreshDinvWarehouseOptions === 'function') refreshDinvWarehouseOptions();
      if (keep && $('dinvSupplier')) $('dinvSupplier').value = keep;
      renderLines();
    } catch (e) { var er = $('dinvErr'); if (er && !force) er.textContent = 'تعذّر تحميل البيانات: ' + e.message + ' — سنعيد المحاولة تلقائياً.'; }
    loadStatus();
  }
  /* ---- تحديث حيّ عند وصول البيانات + شريط حالة التحميل ---- */
  var tries = 0, poll = null;
  function formOpen() { var f = $('dinvFormBox'); return !!f && f.style.display !== 'none'; }
  function missing() {
    var m = [];
    if (typeof suppliers === 'undefined' || !suppliers.length) m.push('الموردين');
    if (typeof warehouses === 'undefined' || !warehouses.length) m.push('المستودعات');
    if (typeof items === 'undefined' || !items.length) m.push('الأصناف');
    return m;
  }
  function loadStatus() {
    var f = $('dinvFormBox'); if (!f) return;
    var el = $('dvLoadMsg');
    if (!el) { el = document.createElement('div'); el.id = 'dvLoadMsg'; el.style.cssText = 'display:none;margin:0 0 12px;padding:10px 14px;border-radius:12px;font-weight:700'; var h = f.querySelector('.dv-head'); if (h && h.parentNode) h.parentNode.insertBefore(el, h.nextSibling); else f.insertBefore(el, f.firstChild); }
    var m = missing();
    if (!m.length) { el.style.display = 'none'; return; }
    el.style.display = '';
    if (window.__erpLoading || tries < 6) { el.style.cssText += ';background:#eff6ff;border:1px solid #bfdbfe;color:#1e40af'; el.innerHTML = '⏳ جارٍ تحميل ' + m.join(' و') + '… قد يستغرق ذلك دقيقة عند أول فتح للنظام (الخادم المجاني). يمكنك الانتظار وسيكتمل تلقائياً.'; }
    else { el.style.cssText += ';background:#fef2f2;border:1px solid #fecaca;color:#991b1b'; el.innerHTML = '⚠ تعذّر تحميل ' + m.join(' و') + ' <button type="button" class="dv-link" style="color:#991b1b;text-decoration:underline" onclick="tries=0;loadAll()">إعادة المحاولة</button>'; el.querySelector('button').onclick = function () { tries = 0; loadAll(); }; }
  }
  function livePatch(name) {
    if (!formOpen()) return;
    try {
      if (name === 'suppliers' || name === 'warehouses' || name === 'loaded') {
        var sv = ($('dinvSupplier') || {}).value, wv = ($('dinvWarehouse') || {}).value;
        if (typeof refreshSelects === 'function') refreshSelects();
        if (typeof refreshDinvWarehouseOptions === 'function') refreshDinvWarehouseOptions();
        if (sv && $('dinvSupplier')) $('dinvSupplier').value = sv;
        if (wv && $('dinvWarehouse')) $('dinvWarehouse').value = wv;
      }
      if (name === 'items' || name === 'loaded') renderLines();
    } catch (e) { }
    loadStatus();
  }
  document.addEventListener('erp:list', function (e) { livePatch(e.detail); });
  document.addEventListener('erp:loaded', function () { livePatch('loaded'); });
  function startPoll() {
    if (poll) return; tries = 0;
    poll = setInterval(function () {
      if (!formOpen()) { clearInterval(poll); poll = null; return; }
      loadStatus();
      if (!window.__erpLoading && missing().length && tries < 6) { tries++; ensureLists(true); }
    }, 4000);
  }

  var prevToggle = window.toggleDirectInvoiceForm;
  window.toggleDirectInvoiceForm = toggleDirectInvoiceForm = function (force) {
    var r = prevToggle.apply(this, arguments), f = $('dinvFormBox');
    if (f && f.style.display !== 'none') {
      wire();
      if (window.SmartSelect && $('dinvSupplier')) SmartSelect.enhance($('dinvSupplier'), { placeholder: 'ابحث بالاسم أو الكود أو الهاتف…', extra: function (code) {
        var s = ((typeof suppliers !== 'undefined' && suppliers) || []).find(function (x) { return x.code === code; }); return s ? [s.phone, s.email].filter(Boolean).join(' · ') : ''; } });
      var dt = $('dinvDate'); if (dt && !dt.value) dt.value = new Date().toISOString().slice(0, 10); var rcv = $('dinvRecvDate'); if (rcv && !rcv.value) rcv.value = dt ? dt.value : '';
      renderLines(); offerDraft(); dupCheck();
      loadStatus(); startPoll();
      if (!window.__erpLoading) ensureLists();
      setTimeout(function () { var s = $('dvSearch'); if (s) s.focus(); }, 150);
    }
    return r;
  };
  var prevSup = window.onDinvSupplierChange;
  window.onDinvSupplierChange = onDinvSupplierChange = function () { var r = prevSup.apply(this, arguments); recalc(); return r; };
  var prevSubmit = window.submitDirectPinv;
  window.submitDirectPinv = submitDirectPinv = async function () {
    var btn = $('dvSaveBtn'), f = $('dinvFormBox'), err = $('dinvErr');
    if (btn && btn.disabled) return;
    var d = dupInvoice();
    if (d && d.inv_number !== window.__dinvEditOf && !confirm('رقم فاتورة المورد مسجّل سابقاً لنفس المورد (الفاتورة ' + d.inv_number + ').\nهل تريد الترحيل رغم ذلك؟')) return;
    if (!allowDup()) {
      var seen = {}, dup = null; dinvLines.forEach(function (l) { if (l.itemCode && !l.freeText && num(l.qty) > 0) { if (seen[l.itemCode]) dup = dup || l.itemCode; seen[l.itemCode] = 1; } });
      if (dup) { if (err) err.textContent = 'الصنف ' + dup + ' مكرر في أكثر من سطر — ادمج السطرين أو فعّل «السماح بتكرار الصنف» من إعدادات المشتريات.'; return; }
    }
    try {
      var W = warnPct(), ps = loadPurchaseSettings();
      if (W > 0 && ps.priceVarianceConfirm) {
        var big = dinvLines.filter(function (l) {
          var it = itemOf(l.itemCode), last = it ? lastCosts()[it.id] : null;
          if (!it || !last || l.free || num(l.cost) <= 0) return false;
          var lc = last.cost * factorOf(it, l.unit); return lc && Math.abs((num(l.cost) - lc) / lc * 100) >= W;
        });
        if (big.length && !confirm('تغيّر سعر ' + big.length + ' صنف بنسبة ' + W + '% أو أكثر عن آخر شراء:\n' + big.slice(0, 6).map(function (l) { var it = itemOf(l.itemCode); return '• ' + (it ? it.name : l.itemCode); }).join('\n') + '\n\nهل تريد المتابعة؟')) return;
      }
    } catch (e) { }
    var warn = dinvLines.filter(function (l) { return l.itemCode && !l.free && !l.freeText && num(l.qty) > 0 && num(l.cost) <= 0; }).length;
    if (warn && !confirm('يوجد ' + warn + ' صنف بتكلفة صفر — سيؤثر ذلك على متوسط التكلفة. هل تريد المتابعة؟')) return;
    if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الترحيل…'; }
    try { await prevSubmit.apply(this, arguments); } finally { if (btn) { btn.disabled = false; btn.textContent = 'ترحيل الفاتورة'; } }
    if (f && f.style.display === 'none') { clearDraft(); return true; }
    return false;
  };

  window.DirectInvoice = {
    restore: restore, discard: clearDraft, saveNamed: saveNamed, dropDraft: function () { var id = window.__dinvDraftId; if (id) { putDrafts(allDrafts().filter(function (x) { return x.id !== id; })); window.__dinvDraftId = null; updDraftBtn(); } }, listDrafts: listDrafts, openDraft: openDraft, defTax: defTax, newProduct: function (n) { newProduct(n || ($('dvSearch') || {}).value || ''); }, addFreeText: addFreeText,
    clearLines: function () { if (dinvLines.some(function (l) { return l.itemCode; }) && !confirm('تفريغ كل الأصناف من الفاتورة؟')) return; dinvLines = []; renderLines(); clearDraft(); },
    saveAndNew: async function () {
      var supplier = ($('dinvSupplier') || {}).value, date = ($('dinvDate') || {}).value;
      var ok = await window.submitDirectPinv();
      if (ok) { window.toggleDirectInvoiceForm(true); var s = $('dinvSupplier'), d = $('dinvDate'); if (s) s.value = supplier; if (d) d.value = date; if (typeof onDinvSupplierChange === 'function') onDinvSupplierChange(); recalc(); }
    },
    search: search
  };
})();
