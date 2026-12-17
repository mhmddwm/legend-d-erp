/* v54 — صفحة المنتج: ترويسة وصورة، مؤشرات، سجل حركات برصيد جارٍ، مستودعات وأسعار + تنظيم نموذج الإضافة/التعديل */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var n2 = function (v) { return (parseFloat(v) || 0).toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var qf = function (v) { return (parseFloat(v) || 0).toLocaleString('en', { maximumFractionDigits: 3 }); };
  var STATUS = { active: ['نشط', 'ok'], paused: ['موقوف مؤقتاً', 'warn'], inactive: ['غير نشط', 'off'] };

  var css = '' +
    '.ip{--b:#1565c0;--ink:#0f2742;--mut:#64748b;--ln:#e2e8f0;direction:rtl;font-family:inherit;color:var(--ink)}' +
    '.ip *{box-sizing:border-box}' +
    '.ip-top{display:flex;gap:8px;align-items:center;margin-bottom:12px;flex-wrap:wrap}' +
    '.ip-btn{border:1px solid var(--ln);background:#fff;border-radius:10px;padding:8px 14px;font:inherit;font-weight:700;cursor:pointer;color:var(--ink)}' +
    '.ip-btn:hover{background:#f1f5f9}.ip-btn.pri{background:var(--b);border-color:var(--b);color:#fff}.ip-btn.pri:hover{background:#0d4f9a}' +
    '.ip-hero{display:flex;gap:20px;background:linear-gradient(135deg,#fff 0%,#f4f8ff 100%);border:1px solid var(--ln);border-radius:16px;padding:18px;margin-bottom:14px;align-items:stretch}' +
    '.ip-img{width:190px;height:190px;border-radius:14px;border:1px solid var(--ln);background:#eef3fb;position:relative;overflow:hidden;flex:none;display:flex;align-items:center;justify-content:center}' +
    '.ip-img img{width:100%;height:100%;object-fit:contain;background:#fff}' +
    '.ip-img .ph{font-size:64px;font-weight:800;color:#fff;width:100%;height:100%;display:flex;align-items:center;justify-content:center}' +
    '.ip-img .ov{position:absolute;inset:auto 0 0 0;background:rgba(15,39,66,.78);display:flex;gap:6px;justify-content:center;padding:8px;opacity:0;transition:.15s}' +
    '.ip-img:hover .ov,.ip-img.drag .ov{opacity:1}.ip-img.drag{outline:3px dashed var(--b)}' +
    '.ip-img .ov button{border:0;background:#fff;border-radius:8px;padding:5px 10px;font:inherit;font-size:12px;font-weight:700;cursor:pointer}' +
    '.ip-hd{flex:1;min-width:0;display:flex;flex-direction:column;gap:8px}' +
    '.ip-hd h2{margin:0;font-size:24px;line-height:1.35}.ip-hd .en{color:var(--mut);font-size:14px;direction:ltr;text-align:right}' +
    '.ip-tags{display:flex;gap:6px;flex-wrap:wrap}' +
    '.ip-tag{background:#e8f0fe;color:#0d47a1;border-radius:999px;padding:3px 11px;font-size:12px;font-weight:700}' +
    '.ip-tag.ok{background:#e6f6ec;color:#166534}.ip-tag.warn{background:#fff4d6;color:#92400e}.ip-tag.off{background:#eceff3;color:#475569}.ip-tag.mono{font-family:monospace;direction:ltr}' +
    '.ip-chips{display:flex;gap:8px;flex-wrap:wrap;margin-top:auto}' +
    '.ip-chip{border-radius:10px;padding:7px 12px;font-size:13px;font-weight:700;display:flex;gap:6px;align-items:center;cursor:default}' +
    '.ip-chip.good{background:#e6f6ec;color:#166534}.ip-chip.warn{background:#fff4d6;color:#92400e}.ip-chip.bad{background:#fde8e8;color:#b91c1c}.ip-chip.info{background:#e8f0fe;color:#0d47a1}' +
    '.ip-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:12px}' +
    '.ip-k{background:#fff;border:1px solid var(--ln);border-top:4px solid var(--c,#1565c0);border-radius:14px;padding:14px 16px;min-width:0}' +
    '.ip-k .l{font-size:13px;color:var(--mut);font-weight:700}.ip-k .v{font-size:30px;font-weight:800;margin:4px 0 2px;line-height:1.1}' +
    '.ip-k .v small{font-size:13px;color:var(--mut);font-weight:700;margin-inline-start:6px}.ip-k .s{font-size:12px;color:var(--mut)}' +
    '.ip-bar{height:7px;background:#eef2f7;border-radius:99px;margin-top:8px;overflow:hidden}.ip-bar i{display:block;height:100%;background:var(--c,#1565c0);border-radius:99px}' +
    '.ip-mini{display:grid;grid-template-columns:repeat(6,1fr);gap:10px;margin-bottom:14px}' +
    '.ip-m{background:#fff;border:1px solid var(--ln);border-radius:12px;padding:10px 12px}.ip-m .l{font-size:12px;color:var(--mut);font-weight:700}.ip-m .v{font-size:17px;font-weight:800;margin-top:2px}.ip-m .s{font-size:11px;color:var(--mut)}' +
    '.ip-tabs{display:flex;gap:4px;border-bottom:2px solid var(--ln);margin-bottom:14px}' +
    '.ip-tab{border:0;background:none;padding:10px 18px;font:inherit;font-weight:800;color:var(--mut);cursor:pointer;border-bottom:3px solid transparent;margin-bottom:-2px}' +
    '.ip-tab.on{color:var(--b);border-color:var(--b)}.ip-tab b{background:#e8f0fe;color:var(--b);border-radius:99px;padding:1px 8px;font-size:12px;margin-inline-start:6px}' +
    '.ip-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:14px}' +
    '.ip-card{background:#fff;border:1px solid var(--ln);border-radius:14px;padding:16px}.ip-card h4{margin:0 0 10px;font-size:15px;color:var(--b)}' +
    '.ip-card.wide{grid-column:1/-1}' +
    '.ip-dl{display:grid;grid-template-columns:150px 1fr;gap:8px 12px;font-size:14px}.ip-dl dt{color:var(--mut);font-weight:700}.ip-dl dd{margin:0;font-weight:700;word-break:break-word}' +
    '.ip-wh{display:flex;align-items:center;gap:10px;margin:8px 0;font-size:14px}.ip-wh .n{width:190px;font-weight:700}.ip-wh .bar{flex:1}.ip-wh .q{width:80px;text-align:left;font-weight:800}' +
    '.ip-note{background:#fff4d6;color:#92400e;border-radius:10px;padding:8px 12px;font-size:13px;margin-top:8px;font-weight:700}.ip-note.ok{background:#e6f6ec;color:#166534}' +
    '.ip-tool{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px}' +
    '.ip-f{border:1px solid var(--ln);background:#fff;border-radius:99px;padding:6px 14px;font:inherit;font-size:13px;font-weight:700;cursor:pointer}.ip-f.on{background:var(--b);color:#fff;border-color:var(--b)}' +
    '.ip-tool input{border:1px solid var(--ln);border-radius:10px;padding:7px 10px;font:inherit;font-size:13px}' +
    '.ip-tw{overflow:auto;border:1px solid var(--ln);border-radius:12px;max-height:620px;background:#fff}' +
    '.ip-t{width:100%;border-collapse:collapse;font-size:13.5px}.ip-t th{position:sticky;top:0;background:#f1f5f9;padding:10px 12px;text-align:right;font-weight:800;color:#334155;white-space:nowrap;z-index:1}' +
    '.ip-t td{padding:9px 12px;border-top:1px solid #eef2f7;white-space:nowrap}.ip-t tr:hover td{background:#f8fbff}' +
    '.ip-t .in{color:#15803d;font-weight:800}.ip-t .out{color:#b91c1c;font-weight:800}.ip-t .bal{font-weight:800;background:#f8fafc}.ip-t .neg{color:#b91c1c}' +
    '.ip-t tfoot td{position:sticky;bottom:0;background:#f1f5f9;font-weight:800}' +
    '.ip-bd{border-radius:8px;padding:3px 10px;font-size:12px;font-weight:800}.ip-bd.in{background:#e6f6ec;color:#166534}.ip-bd.out{background:#fde8e8;color:#b91c1c}.ip-bd.count{background:#e8f0fe;color:#0d47a1}' +
    '.ip-sub{display:block;font-size:11px;color:var(--mut);font-weight:600}' +
    '.ip-empty{padding:30px;text-align:center;color:var(--mut)}' +
    '@media(max-width:1100px){.ip-kpis{grid-template-columns:repeat(2,1fr)}.ip-mini{grid-template-columns:repeat(3,1fr)}.ip-grid{grid-template-columns:1fr}.ip-hero{flex-direction:column}}' +
    /* نموذج الإضافة/التعديل */
    '.item-frow{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px 16px}' +
    '.item-frow .item-sec{grid-column:1/-1;font-weight:800;font-size:15px;color:#0d47a1;background:#eef4fd;border-radius:10px;padding:8px 14px;margin-top:8px}' +
    '.item-frow .item-wide{grid-column:span 2}.item-frow .field textarea{min-height:64px}' +
    '.item-img-pick{grid-column:1/-1;display:flex;gap:16px;align-items:center;border:2px dashed #cbd5e1;border-radius:14px;padding:12px 16px;background:#fafcff}' +
    '.item-img-pick.drag{border-color:#1565c0;background:#eaf2ff}' +
    '.item-img-prev{width:104px;height:104px;border-radius:12px;background:#eef3fb;display:flex;align-items:center;justify-content:center;font-size:34px;overflow:hidden;flex:none;border:1px solid #e2e8f0}' +
    '.item-img-prev img{width:100%;height:100%;object-fit:contain;background:#fff}' +
    '.item-img-act{display:flex;flex-direction:column;gap:6px}.item-img-act small{color:#64748b}' +
    '@media(max-width:900px){.item-frow{grid-template-columns:1fr 1fr}}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  /* ---------- صور: تصغير في المتصفح ---------- */
  function shrink(file) {
    return new Promise(function (res, rej) {
      if (!file || !/^image\//.test(file.type)) { rej(new Error('اختر ملف صورة')); return; }
      var fr = new FileReader();
      fr.onerror = function () { rej(new Error('تعذّرت قراءة الملف')); };
      fr.onload = function () {
        var im = new Image();
        im.onerror = function () { rej(new Error('الصورة غير صالحة')); };
        im.onload = function () {
          var M = 800, w = im.width, h = im.height, k = Math.min(1, M / Math.max(w, h));
          var cv = document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
          var cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(im, 0, 0, cv.width, cv.height);
          res(cv.toDataURL('image/jpeg', 0.84));
        };
        im.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }
  function hue(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; return h; }

  /* ---------- نموذج الإضافة/التعديل: الصورة ---------- */
  var pending;           // undefined = بلا تغيير، '' = إزالة، 'data:' = صورة جديدة
  function setPrev(d) {
    var p = $('itemImgPrev'), rm = $('itemImgRm'); if (!p) return;
    p.innerHTML = d ? '<img src="' + d + '" alt="">' : '<span>📷</span>';
    if (rm) rm.style.display = d ? '' : 'none';
  }
  async function formPick(file) {
    try { pending = await shrink(file); setPrev(pending); var e = $('itemErr'); if (e) e.textContent = ''; }
    catch (e) { if ($('itemErr')) $('itemErr').textContent = e.message; }
  }
  function wireForm() {
    var inp = $('itemImage'), box = $('itemImgPick'); if (!inp || inp.__w) return; inp.__w = 1;
    inp.addEventListener('change', function () { if (inp.files && inp.files[0]) formPick(inp.files[0]); inp.value = ''; });
    ['dragover', 'dragenter'].forEach(function (ev) { box.addEventListener(ev, function (e) { e.preventDefault(); box.classList.add('drag'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { box.addEventListener(ev, function (e) { e.preventDefault(); box.classList.remove('drag'); if (ev === 'drop' && e.dataTransfer.files[0]) formPick(e.dataTransfer.files[0]); }); });
    var f = $('itemFormBox');
    if (f) new MutationObserver(function () {
      if (f.style.display === 'none') return;
      pending = undefined; setPrev(null);
      var code = ($('itemEditCode') || {}).value;
      if (code) api('GET', '/api/items/' + encodeURIComponent(code) + '/overview').then(function (o) { if (pending === undefined) setPrev(o.image); }).catch(function () {});
    }).observe(f, { attributes: true, attributeFilter: ['style'] });
  }
  var prevSubmit = window.submitItem;
  if (typeof prevSubmit === 'function') {
    window.submitItem = submitItem = async function () {
      var editCode = ($('itemEditCode') || {}).value || '', code = editCode || (($('itemCode') || {}).value || '').trim();
      var nm = (($('itemName') || {}).value || '').trim();
      var r = await prevSubmit.apply(this, arguments);
      var f = $('itemFormBox');
      if (code && f && f.style.display === 'none' && typeof window.showSavedBanner === 'function') {   // نجح الحفظ
        window.showSavedBanner((editCode ? 'تم حفظ تعديلات المنتج' : 'تمت إضافة المنتج') + ' «' + nm + '» (' + code + ') بنجاح');
        if (typeof window.flashItemRow === 'function') window.flashItemRow(code);
      }
      if (pending !== undefined && code && f && f.style.display === 'none') {      // نجح الحفظ
        try { await api('PUT', '/api/items/' + encodeURIComponent(code) + '/image', { data_url: pending || '' }); } catch (e) { alert('حُفظ المنتج لكن تعذّر حفظ الصورة: ' + e.message); }
        pending = undefined;
      }
      return r;
    };
  }

  /* ---------- صفحة المنتج ---------- */
  var S = null;   // { o, card, tab, filter, hidden }
  function panel() { return $('panel-items'); }
  function host() {
    var h = $('itemPage');
    if (!h) { h = document.createElement('div'); h.id = 'itemPage'; h.className = 'ip'; panel().appendChild(h); }
    return h;
  }
  function open(code, tab) {
    var p = panel(); if (!p) return;
    if (p.offsetParent === null && typeof prevTab === 'function') prevTab('items');
    close(true);
    S = { code: code, tab: tab || 'ov', filter: 'all', q: '', from: '', to: '', hidden: [] };
    Array.prototype.forEach.call(p.children, function (c) { if (c.id !== 'itemPage') { S.hidden.push([c, c.style.display]); c.style.display = 'none'; } });
    host().style.display = ''; host().innerHTML = '<div class="ip-empty">جارٍ تحميل بيانات المنتج…</div>';
    try { window.scrollTo({ top: 0 }); } catch (e) { }
    Promise.all([api('GET', '/api/items/' + encodeURIComponent(code) + '/overview'), api('GET', '/api/items/' + encodeURIComponent(code) + '/card')])
      .then(function (r) { if (!S || S.code !== code) return; S.o = r[0]; S.card = r[1]; render(); })
      .catch(function (e) { host().innerHTML = '<div class="ip-empty">تعذّر تحميل المنتج: ' + esc(e.message) + '</div>'; });
  }
  function close(silent) {
    if (!S) return;
    S.hidden.forEach(function (x) { x[0].style.display = x[1]; });
    var h = $('itemPage'); if (h) h.innerHTML = '';
    var f = $('itemFormBox'); if (f && !silent) f.style.display = 'none';
    S = null;
  }
  function spark(daily) {
    var W = 150, H = 38, max = Math.max.apply(null, daily.map(function (d) { return d.qty; }).concat([1]));
    var bw = W / daily.length;
    return '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" style="margin-top:6px">' + daily.map(function (d, i) {
      var h = d.qty > 0 ? Math.max(3, d.qty / max * (H - 2)) : 1.5;
      return '<rect x="' + (i * bw + 0.6) + '" y="' + (H - h) + '" width="' + (bw - 1.4) + '" height="' + h + '" rx="1.5" fill="' + (d.qty > 0 ? '#2563eb' : '#cbd5e1') + '"><title>' + d.date + ': ' + qf(d.qty) + '</title></rect>';
    }).join('') + '</svg>';
  }
  function render() {
    var o = S.o, h = host(), stt = STATUS[o.status] || STATUS.active;
    var qty = o.qty, reorder = o.reorder_level;
    var qc = qty <= 0 ? '#dc2626' : (reorder > 0 && qty <= reorder) ? '#d97706' : '#16a34a';
    var pct = reorder > 0 ? Math.min(100, qty / (reorder * 2) * 100) : (qty > 0 ? 100 : 0);
    var cvc = o.cover_days == null ? '#64748b' : o.cover_days < 7 ? '#dc2626' : o.cover_days < 15 ? '#d97706' : '#16a34a';
    var img = o.image ? '<img src="' + o.image + '" alt="">' : '<div class="ph" style="background:hsl(' + hue(o.code) + ',55%,52%)">' + esc((o.name || '?').trim().charAt(0)) + '</div>';
    var chips = (o.indicators || []).map(function (i) { return '<span class="ip-chip ' + i.kind + '" title="' + esc(i.hint || '') + '">' + ({ good: '✔', warn: '⚠', bad: '⛔', info: 'ℹ' }[i.kind] || '') + ' ' + esc(i.label) + '</span>'; }).join('');
    var rows = S.card && S.card.rows ? S.card.rows : [];
    h.innerHTML =
      '<div class="ip-top"><button class="ip-btn" onclick="ItemPage.close()">→ رجوع للقائمة</button>' +
      '<button class="ip-btn pri" onclick="ItemPage.edit()">✎ تعديل المنتج</button>' +
      '<button class="ip-btn" onclick="ItemPage.tab(\'mv\')">📒 سجل الحركات</button>' +
      '<button class="ip-btn" onclick="ItemPage.refresh()">⟳ تحديث</button></div>' +
      '<div class="ip-hero"><div class="ip-img" id="ipImg">' + img + '<div class="ov"><button onclick="ItemPage.upload()">' + (o.image ? 'تغيير الصورة' : 'إضافة صورة') + '</button>' + (o.image ? '<button onclick="ItemPage.removeImg()">حذف</button>' : '') + '</div>' +
      '<input type="file" id="ipFile" accept="image/*" style="display:none"></div>' +
      '<div class="ip-hd"><h2>' + esc(o.name) + '</h2>' + (o.name_en ? '<div class="en">' + esc(o.name_en) + '</div>' : '') +
      '<div class="ip-tags"><span class="ip-tag mono">' + esc(o.code) + '</span><span class="ip-tag ' + stt[1] + '">' + stt[0] + '</span>' +
      (o.category ? '<span class="ip-tag">📂 ' + esc(o.category) + '</span>' : '') + (o.brand ? '<span class="ip-tag">🏷 ' + esc(o.brand) + '</span>' : '') +
      '<span class="ip-tag">📏 ' + esc(o.unit) + '</span>' + (o.barcode ? '<span class="ip-tag mono">▮▯ ' + esc(o.barcode) + '</span>' : '') + '</div>' +
      '<div class="ip-chips">' + chips + '</div></div></div>' +
      '<div class="ip-kpis">' +
      '<div class="ip-k" style="--c:' + qc + '"><div class="l">المتاح الآن</div><div class="v" style="color:' + qc + '">' + qf(qty) + '<small>' + esc(o.unit) + '</small></div><div class="s">' + (reorder > 0 ? 'حد إعادة الطلب: ' + qf(reorder) : 'لم يُحدَّد حد لإعادة الطلب') + '</div><div class="ip-bar"><i style="width:' + pct + '%"></i></div></div>' +
      '<div class="ip-k" style="--c:#7c3aed"><div class="l">الكمية المباعة (الإجمالي)</div><div class="v">' + qf(o.sold_total) + '<small>' + esc(o.unit) + '</small></div><div class="s">المستلم إجمالاً: ' + qf(o.received_total) + ' · آخر بيع: ' + (o.last_sale_date || '—') + '</div></div>' +
      '<div class="ip-k" style="--c:#2563eb"><div class="l">مبيعات آخر 30 يوماً</div><div class="v">' + qf(o.sold_30) + '<small>' + esc(o.unit) + '</small></div><div class="s">بقيمة ' + n2(o.revenue_30) + '</div>' + spark(o.daily_30) + '</div>' +
      '<div class="ip-k" style="--c:' + cvc + '"><div class="l">أيام التغطية</div><div class="v" style="color:' + cvc + '">' + (o.cover_days == null ? '—' : qf(o.cover_days) + '<small>يوم</small>') + '</div><div class="s">' + (o.per_day_30 ? 'معدل البيع: ' + qf(o.per_day_30) + ' ' + esc(o.unit) + ' / يوم' : 'لا مبيعات لحساب المعدل') + '</div></div></div>' +
      '<div class="ip-mini">' +
      m('قيمة المخزون', n2(o.stock_value), 'المتاح × متوسط التكلفة') + m('متوسط التكلفة', n2(o.avg_cost), '') + m('سعر البيع', n2(o.price), 'للوحدة ' + esc(o.unit)) +
      m('هامش الربح', o.margin_pct == null ? '—' : qf(o.margin_pct) + '%', 'سعر البيع − التكلفة') + m('آخر سعر شراء', o.last_purchase_cost == null ? '—' : n2(o.last_purchase_cost), o.last_purchase_date || '') +
      m('عدد الحركات', rows.length, S.card && S.card.reconciled ? 'الكارت مطابق للرصيد ✔' : 'راجع مطابقة الكارت') + '</div>' +
      '<div class="ip-tabs"><button class="ip-tab" data-t="ov" onclick="ItemPage.tab(\'ov\')">نظرة عامة</button>' +
      '<button class="ip-tab" data-t="mv" onclick="ItemPage.tab(\'mv\')">سجل الحركات<b>' + rows.length + '</b></button>' +
      '<button class="ip-tab" data-t="wh" onclick="ItemPage.tab(\'wh\')">المستودعات والأسعار</button></div>' +
      '<div id="ipBody"></div>';
    var fi = $('ipFile'); if (fi) fi.addEventListener('change', function () { if (fi.files[0]) upload2(fi.files[0]); });
    var im = $('ipImg');
    if (im) { im.addEventListener('dragover', function (e) { e.preventDefault(); im.classList.add('drag'); }); im.addEventListener('dragleave', function () { im.classList.remove('drag'); });
      im.addEventListener('drop', function (e) { e.preventDefault(); im.classList.remove('drag'); if (e.dataTransfer.files[0]) upload2(e.dataTransfer.files[0]); }); }
    tab(S.tab);
  }
  function m(l, v, s) { return '<div class="ip-m"><div class="l">' + l + '</div><div class="v">' + v + '</div><div class="s">' + (s || '&nbsp;') + '</div></div>'; }
  function dl(pairs) { return '<dl class="ip-dl">' + pairs.map(function (p) { return '<dt>' + p[0] + '</dt><dd>' + (p[1] == null || p[1] === '' ? '—' : esc(p[1])) + '</dd>'; }).join('') + '</dl>'; }
  function tab(t) {
    if (!S) return; S.tab = t;
    Array.prototype.forEach.call(document.querySelectorAll('#itemPage .ip-tab'), function (b) { b.classList.toggle('on', b.dataset.t === t); });
    var b = $('ipBody'); if (!b) return; var o = S.o;
    if (t === 'ov') {
      b.innerHTML = '<div class="ip-grid">' +
        '<div class="ip-card"><h4>بيانات المنتج</h4>' + dl([['الكود (SKU)', o.code], ['الباركود', o.barcode], ['كود الكاشير', o.cashier_code], ['التصنيف', o.category], ['الماركة', o.brand], ['قالب الوحدات', o.unit_template || o.unit], ['الحالة', (STATUS[o.status] || STATUS.active)[0]]]) + '</div>' +
        '<div class="ip-card"><h4>التوريد والتكلفة</h4>' + dl([['المورد الافتراضي', o.supplier], ['كود المنتج عند المورد', o.supplier_item_code], ['سعر الشراء المحدد', n2(o.default_cost)], ['متوسط التكلفة', n2(o.avg_cost)], ['آخر سعر شراء', o.last_purchase_cost == null ? '' : n2(o.last_purchase_cost) + ' (' + (o.last_purchase_date || '') + ')']]) + '</div>' +
        (o.description ? '<div class="ip-card wide"><h4>الوصف</h4><div style="line-height:1.9">' + esc(o.description) + '</div></div>' : '') + '</div>';
    } else if (t === 'wh') {
      var max = Math.max.apply(null, o.warehouses.map(function (w) { return Math.abs(w.qty); }).concat([1]));
      var ups = Object.keys(o.unit_sale_prices || {});
      b.innerHTML = '<div class="ip-grid"><div class="ip-card"><h4>الكميات حسب المستودع</h4>' +
        (o.warehouses.length ? o.warehouses.map(function (w) { return '<div class="ip-wh"><span class="n">' + esc(w.warehouse) + '</span><span class="bar"><div class="ip-bar" style="--c:' + (w.qty < 0 ? '#dc2626' : '#2563eb') + '"><i style="width:' + Math.abs(w.qty) / max * 100 + '%"></i></div></span><span class="q">' + qf(w.qty) + '</span></div>'; }).join('') : '<div class="ip-empty">لا أرصدة مسجلة في المستودعات</div>') +
        (o.warehouses.length ? (o.warehouses_match ? '<div class="ip-note ok">مجموع المستودعات (' + qf(o.warehouses_total) + ') يطابق المتاح ✔</div>' : '<div class="ip-note">مجموع المستودعات (' + qf(o.warehouses_total) + ') لا يطابق المتاح (' + qf(o.qty) + ') — راجع «فحص سلامة النظام».</div>') : '') + '</div>' +
        '<div class="ip-card"><h4>أسعار البيع</h4>' + dl([['الوحدة الصغرى (' + o.unit + ')', n2(o.price)]].concat(ups.map(function (u) { return ['الوحدة: ' + u, n2(o.unit_sale_prices[u])]; }))) +
        '<div class="ip-note ok" style="margin-top:12px">هامش الربح على الوحدة الصغرى: ' + (o.margin_pct == null ? '—' : qf(o.margin_pct) + '%') + '</div></div></div>';
    } else { renderMoves(); }
  }
  /* ---------- سجل الحركات ---------- */
  function moveRows() {
    var rows = (S.card && S.card.rows || []).slice().reverse(), q = (S.q || '').trim().toLowerCase();
    return rows.filter(function (r) {
      if (S.filter !== 'all' && r.category !== S.filter) return false;
      if (S.from && r.date < S.from) return false; if (S.to && r.date > S.to) return false;
      if (q && (r.doc_no + ' ' + (r.invoice_no || '') + ' ' + r.warehouse + ' ' + r.type).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }
  function renderMoves() {
    var b = $('ipBody'); if (!b) return; var c = S.card, rows = moveRows(), all = c.rows || [];
    var cnt = function (k) { return all.filter(function (r) { return k === 'all' || r.category === k; }).length; };
    var chip = function (k, l) { return '<button class="ip-f ' + (S.filter === k ? 'on' : '') + '" onclick="ItemPage.filter(\'' + k + '\')">' + l + ' (' + cnt(k) + ')</button>'; };
    var tin = 0, tout = 0; rows.forEach(function (r) { tin += r.qty_in; tout += r.qty_out; });
    var keepQ = document.activeElement && document.activeElement.id === 'ipQ';
    b.innerHTML = '<div class="ip-tool">' + chip('all', 'الكل') + chip('in', '⬇ إضافات') + chip('out', '⬆ صرف') + chip('count', '📋 جرد وتسويات') +
      '<span style="flex:1"></span><label>من <input type="date" id="ipFrom" value="' + S.from + '"></label><label>إلى <input type="date" id="ipTo" value="' + S.to + '"></label>' +
      '<input type="search" id="ipQ" placeholder="بحث برقم المستند أو المستودع" value="' + esc(S.q) + '"><button class="ip-btn" onclick="ItemPage.csv()">⭳ تصدير CSV</button></div>' +
      '<div class="ip-note ' + (c.reconciled ? 'ok' : '') + '" style="margin:0 0 10px">' + (c.reconciled ? 'الرصيد الأخير في السجل (' + qf(c.last_balance) + ') يطابق المتاح الآن ✔' : 'تنبيه: الرصيد الأخير في السجل (' + qf(c.last_balance) + ') لا يطابق المتاح (' + qf(c.item.qty) + ').') + ' الأحدث أولاً، والعمود الأخير هو الرصيد بعد كل حركة.</div>' +
      '<div class="ip-tw"><table class="ip-t"><thead><tr><th>التاريخ</th><th>الحركة</th><th>المستند</th><th>المستودع</th><th>وارد</th><th>صادر</th><th>تكلفة الوحدة</th><th>الرصيد بعد الحركة</th></tr></thead><tbody>' +
      (rows.length ? rows.map(function (r) {
        var bd = r.category, ic = bd === 'in' ? '⬇' : bd === 'out' ? '⬆' : '📋';
        return '<tr><td>' + esc(r.date) + '</td><td><span class="ip-bd ' + bd + '">' + ic + ' ' + esc(r.type) + '</span></td><td><b>' + esc(r.doc_no || '—') + '</b>' + (r.doc_kind ? '<span class="ip-sub">' + esc(r.doc_kind) + (r.invoice_no ? ' · فاتورة ' + esc(r.invoice_no) : '') + '</span>' : '') + '</td><td>' + esc(r.warehouse || '—') + '</td>' +
          '<td class="in">' + (r.qty_in ? '+' + qf(r.qty_in) : '') + '</td><td class="out">' + (r.qty_out ? '−' + qf(r.qty_out) : '') + '</td><td>' + n2(r.unit_cost) + '</td><td class="bal ' + (r.balance_after < 0 ? 'neg' : '') + '">' + qf(r.balance_after) + '</td></tr>';
      }).join('') : '<tr><td colspan="8" class="ip-empty">لا حركات مطابقة</td></tr>') +
      '</tbody>' + (rows.length ? '<tfoot><tr><td colspan="4">الإجمالي (' + rows.length + ' حركة)</td><td class="in">+' + qf(tin) + '</td><td class="out">−' + qf(tout) + '</td><td></td><td></td></tr></tfoot>' : '') + '</table></div>';
    ['ipFrom', 'ipTo'].forEach(function (id) { $(id).addEventListener('change', function () { S[id === 'ipFrom' ? 'from' : 'to'] = this.value; renderMoves(); }); });
    var qi = $('ipQ'); qi.addEventListener('input', function () { S.q = this.value; renderMoves(); var n = $('ipQ'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); });
  }
  function csv() {
    var rows = moveRows(); if (!rows.length) return;
    var lines = [['التاريخ', 'الحركة', 'المستند', 'نوع المستند', 'فاتورة', 'المستودع', 'وارد', 'صادر', 'تكلفة الوحدة', 'الرصيد بعد'].join(',')].concat(rows.map(function (r) {
      return [r.date, r.type, r.doc_no, r.doc_kind, r.invoice_no || '', r.warehouse, r.qty_in, r.qty_out, r.unit_cost, r.balance_after].map(function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }).join(',');
    }));
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = 'حركات-' + S.o.code + '.csv'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1500);
  }
  async function upload2(file) {
    try { var d = await shrink(file); await api('PUT', '/api/items/' + encodeURIComponent(S.code) + '/image', { data_url: d }); S.o.image = d; render(); }
    catch (e) { alert(e.message); }
  }
  async function removeImg() {
    if (!confirm('حذف صورة المنتج؟')) return;
    try { await api('PUT', '/api/items/' + encodeURIComponent(S.code) + '/image', { data_url: '' }); S.o.image = null; render(); } catch (e) { alert(e.message); }
  }

  window.ItemPage = {
    open: open, close: function () { close(); }, tab: tab, csv: csv, removeImg: removeImg,
    upload: function () { var f = $('ipFile'); if (f) f.click(); },
    filter: function (k) { S.filter = k; renderMoves(); },
    refresh: function () { var c = S && S.code, t = S && S.tab; if (c) open(c, t); },
    edit: function () { var c = S.code; close(true); if (typeof editItem === 'function') editItem(c); },
    pickRemove: function () { pending = ''; setPrev(null); }
  };
  window.viewItem = viewItem = function (code) { open(code); };
  window.openItemStockCard = openItemStockCard = function (code) { open(code, 'mv'); };
  var prevTab = window.activateTab;
  if (typeof prevTab === 'function') window.activateTab = activateTab = function () { if (S) close(true); return prevTab.apply(this, arguments); };
  // v59 — كود الصنف يُولَّد تلقائياً (SKU-NNNN) عند إضافة منتج جديد، ويبقى قابلاً للتعديل
  function fillNextCode(force) {
    var c = $('itemCode'), e = $('itemEditCode');
    if (!c || (e && e.value)) return Promise.resolve();
    if (c.value && !force) return Promise.resolve();
    return api('GET', '/api/items/next-code').then(function (r) {
      if (r && r.code && (!c.value || force) && !(e && e.value)) { c.value = r.code; c.dataset.auto = r.code; }
    }).catch(function () {});
  }
  function codeHint() {
    var c = $('itemCode'); if (!c || $('itemCodeHint')) return;
    var h = document.createElement('small'); h.id = 'itemCodeHint'; h.style.cssText = 'display:block;color:#64748b;font-size:12px;margin-top:3px';
    h.textContent = 'يُولَّد تلقائياً ويمكنك تعديله'; c.parentNode.appendChild(h);
  }
  ['openNewItem', 'copyItem'].forEach(function (n) {
    var f = window[n]; if (typeof f !== 'function') return;
    var w = function () { var r = f.apply(this, arguments); codeHint(); var cp = n === 'copyItem'; setTimeout(function () { var c = $('itemCode'); if (cp && c) c.value = ''; fillNextCode(); }, 0); return r; };
    window[n] = w;
  });
  var prevSubmit2 = window.submitItem;
  if (typeof prevSubmit2 === 'function') {
    var ws = async function () { var c = $('itemCode'), e = $('itemEditCode'); if (c && !(e && e.value) && !c.value.trim()) await fillNextCode(); return prevSubmit2.apply(this, arguments); };
    window.submitItem = ws;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wireForm); else wireForm();
})();
