/* ===== LEGEND D — تنقّل احترافي بين الشاشات (v2) =====
   1) صفحة الفاتورة لها رابط حقيقي:  index.html#/view/pinv/<رقم>   (وللطباعة: .../print)
      تُفتح داخل التطبيق فوق الشاشة، فيعمل التحديث F5 وزر الرجوع وإرسال الرابط، وإجراءاتها (تعديل/نسخ/مرتجع/دفع) تُنفَّذ في نفس التبويب.
   2) روابط إجراءات:  index.html#/act/<pinv-edit|pinv-copy|pinv-credit|pinv-pay>/<رقم>
   3) اختصارات:  Ctrl+K بحث سريع (شاشات + فواتير + استلام + أوامر شراء + مرتجعات) ، Alt+H الرئيسية ، Esc يغلق العرض/البحث. */
(function () {
  'use strict';
  var ACTS = {
    'pinv-edit':   { fn: 'openPinvFullEditDialog',  label: 'تعديل الفاتورة' },
    'pinv-copy':   { fn: 'copyPinvToNewInvoice',    label: 'نسخ الفاتورة' },
    'pinv-credit': { fn: 'startReturnFromInvoice',  label: 'مرتجع / إشعار دائن' },
    'pinv-pay':    { fn: 'startPaymentFromInvoice', label: 'دفع للفاتورة' }
  };
  var TAB = 'purchase_invoices';
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var invs = function () { return typeof invoices !== 'undefined' ? invoices : []; };

  function setHash(h) { try { history.replaceState(null, '', location.pathname + h); } catch (e) { } }
  function pushHash(h) { try { history.pushState(null, '', location.pathname + h); } catch (e) { location.hash = h; } }

  /* ---------- عرض الفاتورة (iframe فوق التطبيق) ---------- */
  function closeView(keepHash) {
    var f = document.getElementById('navView');
    if (f) f.remove();
    document.body.style.overflow = '';
    if (!keepHash && /^#\/view\//.test(location.hash)) setHash('#/' + TAB);
    setTimeout(function () { crumb(); }, 0);
  }
  function openView(ref, print) {
    var inv = invs().find(function (i) { return i.inv_number === ref; });
    if (!inv || typeof window.buildPinvDetailPageHtml !== 'function') { if (window.toast) window.toast('تعذّر العثور على الفاتورة ' + ref, true); return; }
    closeView(true);
    var f = document.createElement('iframe');
    f.id = 'navView';
    f.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;background:#fff;z-index:9990';
    f.srcdoc = window.buildPinvDetailPageHtml(inv);
    if (print) f.onload = function () { setTimeout(function () { try { f.contentWindow.print(); } catch (e) { } }, 500); };
    document.body.appendChild(f);
    document.body.style.overflow = 'hidden';
    var h = '#/view/pinv/' + encodeURIComponent(ref) + (print ? '/print' : '');
    if (location.hash !== h) pushHash(h);
    document.title = 'فاتورة ' + ref + ' — LEGEND D ERP'; crumb(TAB);
  }
  function go(tab) {
    closeView();
    if (window.activateTab) window.activateTab(tab);
    var b = document.getElementById('navCtxBar'); if (b && tab === 'home') b.remove();
  }

  /* ---------- إجراء على فاتورة ---------- */
  function banner(a, ref) {
    var old = document.getElementById('navCtxBar'); if (old) old.remove();
    var d = document.createElement('div');
    d.id = 'navCtxBar';
    d.style.cssText = 'position:fixed;bottom:16px;left:16px;z-index:9980;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.3);background:#0f2744;color:#eaf1fb;font:700 13px Cairo,sans-serif;padding:8px 14px;display:flex;gap:10px;align-items:center;direction:rtl';
    var bs = 'color:#fff;text-decoration:none;border:1px solid rgba(255,255,255,.3);border-radius:8px;padding:4px 10px;cursor:pointer;background:none;font:inherit';
    d.innerHTML = '<span>' + a.label + ' — <b>' + esc(ref) + '</b></span><span style="flex:1"></span>' +
      '<button style="' + bs + '" id="navCtxHome">🏠 الرئيسية</button><button style="' + bs + '" id="navCtxView">📄 عرض الفاتورة</button>' +
      '<button id="navCtxX" style="background:none;border:0;color:#fff;cursor:pointer;font-size:16px">✖</button>';
    document.body.appendChild(d);
    document.getElementById('navCtxX').onclick = function () { d.remove(); };
    document.getElementById('navCtxHome').onclick = function () { go('home'); };
    document.getElementById('navCtxView').onclick = function () { openView(ref); };
  }
  function act(name, ref) {
    var a = ACTS[name]; if (!a || typeof window[a.fn] !== 'function') return;
    closeView(true); setHash('#/' + TAB);
    if (window.activateTab) window.activateTab(TAB);
    banner(a, ref);
    window[a.fn](ref);
  }

  /* ---------- المسارات ---------- */
  var routed = '';
  function route() {
    var h = location.hash || '';
    var mv = /^#\/view\/pinv\/([\w\-.%]+)(\/print)?$/.exec(h), ma = /^#\/act\/([\w\-]+)\/([\w\-.%]+)$/.exec(h);
    if (!mv && !ma) { if (document.getElementById('navView')) closeView(true); routed = ''; return; }
    if (!localStorage.getItem('legend_token') || routed === h) return;
    routed = h;
    var ref = decodeURIComponent((mv || ma)[ma ? 2 : 1]);
    var cover = null;
    if (mv) {                                   // شاشة انتظار بدل ظهور الصفحة الرئيسية أثناء تحميل الخادم المجاني
      cover = document.createElement('div');
      cover.id = 'navLoading';
      cover.style.cssText = 'position:fixed;inset:0;z-index:9995;background:#f4f7fb;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:10px;font:700 16px Cairo,sans-serif;color:#0f2744;direction:rtl';
      cover.innerHTML = '<div>⏳ جارٍ فتح الفاتورة <b>' + esc(ref) + '</b>…</div><div style="font-size:12px;color:#7a8898;font-weight:600">قد يستغرق التحميل دقيقة عند أول فتح (الخادم المجاني)</div>';
      document.body.appendChild(cover);
    }
    var tries = 0, t = setInterval(function () {
      tries++;
      var have = typeof window.buildPinvDetailPageHtml === 'function' && invs().some(function (i) { return i.inv_number === ref; });
      // العرض يكفيه وصول قائمة الفواتير والموردين؛ الإجراءات تنتظر اكتمال التحميل
      var ready = have && (mv ? (!window.__erpLoading || tries > 40) : !window.__erpLoading);
      if (!ready && tries < 450) return;
      clearInterval(t); if (cover) cover.remove();
      if (!ready) { setHash('#/' + TAB); if (window.toast) window.toast('تعذّر العثور على الفاتورة ' + ref, true); return; }
      if (mv) { if (window.activateTab) window.activateTab(TAB); openView(ref, !!mv[2]); }
      else act(ma[1], ref);
    }, 400);
  }
  window.addEventListener('hashchange', route);
  window.addEventListener('popstate', route);
  if (document.readyState === 'complete') setTimeout(route, 500); else window.addEventListener('load', function () { setTimeout(route, 700); });


  /* ---------- مسار التنقّل (breadcrumb) أعلى كل شاشة ---------- */
  function trail(tab) {
    var it = document.querySelector('.sb-item[data-tab="' + tab + '"]') || document.querySelector('[data-tab="' + tab + '"]'); if (!it) return null;
    var sec = it.closest ? it.closest('.sb-section') : null, sb = sec && sec.querySelector('.sb-section-btn span');
    var label = (it.textContent || '').trim();
    return { section: sb ? sb.textContent.trim() : '', secEl: sec, label: label };
  }
  function openSection(sec) { if (sec) { sec.classList.add('open'); try { sec.scrollIntoView({ block: 'nearest' }); } catch (e) { } } }
  var curTab = '';
  function crumb(tab) {
    if (tab) curTab = tab;
    var wrap = document.querySelector('.wrap'); if (!wrap) return;
    var bar = document.getElementById('navCrumb');
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'navCrumb';
      bar.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:6px;font:600 12.5px Cairo,sans-serif;color:#7a8898;margin:0 0 10px;direction:rtl';
      wrap.insertBefore(bar, wrap.firstChild);
      bar.addEventListener('click', function (e) {
        var a = e.target.closest('[data-c]'); if (!a) return; e.preventDefault();
        var c = a.dataset.c;
        if (c === 'home') go('home');
        else if (c === 'sec') { var t = trail(curTab); if (t) openSection(t.secEl); }
        else if (c === 'tab') go(curTab);
      });
    }
    var t = curTab && curTab !== 'home' ? trail(curTab) : null;
    if (!t || !t.label) { bar.style.display = 'none'; return; }
    var m = /^#\/view\/pinv\/([\w\-.%]+)/.exec(location.hash || ''), last = m ? decodeURIComponent(m[1]) : '';
    var lk = function (c, txt) { return '<a href="#" data-c="' + c + '" style="color:#1f5fbf;text-decoration:none">' + esc(txt) + '</a>'; };
    var parts = [lk('home', '🏠 الرئيسية')];
    if (t.section) parts.push(lk('sec', t.section));
    parts.push(last ? lk('tab', t.label) : '<b style="color:#0f2744">' + esc(t.label) + '</b>');
    if (last) parts.push('<b style="color:#0f2744">' + esc(last) + '</b>');
    bar.innerHTML = parts.join(' <span style="opacity:.6">‹</span> ');
    bar.style.display = 'flex';
  }
  function hookCrumb() {
    var f = window.activateTab;
    if (typeof f !== 'function') return setTimeout(hookCrumb, 400);
    if (!f.__crumb) {
      var g = function (t) { var r = f.apply(this, arguments); if (typeof t === 'string') crumb(t); return r; };
      g.__crumb = true; for (var k in f) { try { g[k] = f[k]; } catch (e) { } } window.activateTab = g;
    }
    var m = /^#\/([\w\-]+)$/.exec(location.hash || ''); if (m) crumb(m[1]);
  }
  setTimeout(hookCrumb, 900);

  /* ---------- البحث السريع Ctrl+K ---------- */
  function sources() {
    var out = [], seen = {};
    document.querySelectorAll('[data-tab]').forEach(function (el) {
      var t = el.dataset.tab, l = (el.textContent || '').trim();
      if (!t || !l || seen[t] || l.length > 40) return; seen[t] = 1;
      out.push({ k: 'شاشة', t: l, s: '', run: function () { go(t); } });
    });
    var sup = function (c) { try { var s = suppliers.find(function (x) { return x.code === c; }); return s ? s.name : c || ''; } catch (e) { return c || ''; } };
    invs().forEach(function (i) { out.push({ k: 'فاتورة', t: i.inv_number, s: sup(i.supplier_code) + ' ' + (i.supplier_inv_number || '') + ' ' + (i.inv_date || ''), run: function () { openView(i.inv_number); } }); });
    var dl = function (type, ref) { return function () { if (window.DocLinks) window.DocLinks.open(type, ref); }; };
    try { grns.forEach(function (g) { out.push({ k: 'استلام', t: g.grn_number, s: sup(g.supplier_code) + ' ' + (g.po_number || ''), run: dl('goods_receipt', g.grn_number) }); }); } catch (e) { }
    try { purchaseOrders.forEach(function (p) { var n = p.po_number || p.number; if (n) out.push({ k: 'أمر شراء', t: n, s: sup(p.supplier_code) + ' ' + (p.supplierName || ''), run: dl('purchase_order', n) }); }); } catch (e) { }
    try { returns_.forEach(function (r) { out.push({ k: 'مرتجع', t: r.rt_number, s: sup(r.supplier_code) + ' ' + (r.inv_number || ''), run: dl('purchase_return', r.rt_number) }); }); } catch (e) { }
    return out;
  }
  function closePalette() { var p = document.getElementById('navPal'); if (p) p.remove(); }
  function palette() {
    if (document.getElementById('navPal')) { closePalette(); return; }
    var all = sources(), sel = 0, cur = [];
    var o = document.createElement('div');
    o.id = 'navPal';
    o.style.cssText = 'position:fixed;inset:0;background:rgba(15,39,68,.45);z-index:10050;display:flex;justify-content:center;align-items:flex-start;padding-top:12vh;direction:rtl;font-family:Cairo,sans-serif';
    o.innerHTML = '<div style="background:#fff;width:min(620px,92vw);border-radius:14px;box-shadow:0 20px 50px rgba(0,0,0,.35);overflow:hidden">' +
      '<input id="navPalIn" autocomplete="off" placeholder="ابحث عن شاشة أو رقم فاتورة / استلام / أمر شراء / مرتجع / اسم مورد…" style="width:100%;box-sizing:border-box;border:0;border-bottom:1px solid #e3e8ef;padding:16px 18px;font:700 15px Cairo,sans-serif;outline:none">' +
      '<div id="navPalList" style="max-height:52vh;overflow:auto"></div>' +
      '<div style="padding:7px 14px;font-size:11px;color:#7a8898;background:#f6f8fb">↑↓ تنقّل · Enter فتح · Esc إغلاق</div></div>';
    document.body.appendChild(o);
    var inp = document.getElementById('navPalIn'), list = document.getElementById('navPalList');
    function draw() {
      var q = inp.value.trim().toLowerCase();
      cur = (q ? all.filter(function (x) { return (x.t + ' ' + x.s).toLowerCase().indexOf(q) !== -1; }) : all.filter(function (x) { return x.k === 'شاشة'; })).slice(0, 40);
      if (sel >= cur.length) sel = 0;
      list.innerHTML = cur.length ? cur.map(function (x, i) {
        return '<div data-i="' + i + '" style="display:flex;gap:10px;padding:9px 18px;cursor:pointer;align-items:center;' + (i === sel ? 'background:#e8f0fb' : '') + '">' +
          '<span style="font-size:11px;background:#0f2744;color:#fff;border-radius:6px;padding:2px 8px;min-width:48px;text-align:center">' + x.k + '</span><b>' + esc(x.t) + '</b><span style="color:#7a8898;font-size:12px">' + esc(x.s.trim()) + '</span></div>';
      }).join('') : '<div style="padding:18px;color:#7a8898;text-align:center">لا نتائج</div>';
    }
    function pick(i) { var x = cur[i]; if (!x) return; closePalette(); x.run(); }
    inp.oninput = function () { sel = 0; draw(); };
    inp.onkeydown = function (e) {
      if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, cur.length - 1); draw(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); draw(); e.preventDefault(); }
      else if (e.key === 'Enter') { pick(sel); e.preventDefault(); }
    };
    list.onclick = function (e) { var r = e.target.closest('[data-i]'); if (r) pick(+r.dataset.i); };
    o.onmousedown = function (e) { if (e.target === o) closePalette(); };
    draw(); inp.focus();
  }
  function onKey(e) {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); palette(); }
    else if (e.altKey && !e.ctrlKey && (e.key === 'h' || e.key === 'H')) { e.preventDefault(); closePalette(); go('home'); }
    else if (e.key === 'Escape') {
      if (document.getElementById('navPal')) { closePalette(); return; }
      if (document.getElementById('navView') && !document.querySelector('.modal.show,.inline-modal-backdrop')) closeView();
    }
  }
  document.addEventListener('keydown', onKey);
  window.NavExt = { trail: trail, openSection: openSection, crumb: crumb, openView: openView, closeView: closeView, act: act, go: go, palette: palette };
})();
