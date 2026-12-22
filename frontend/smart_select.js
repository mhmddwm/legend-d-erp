/* v58 — قائمة منسدلة بحث ذكي تحلّ محل <select> العادي (موردون، عملاء، ...): تتجاهل التشكيل والهمزات وتقبل الكلمات بأي ترتيب */
(function () {
  'use strict';
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var norm = function (s) { return (window.ItemSearch && ItemSearch.normalize) ? ItemSearch.normalize(s) : String(s || '').toLowerCase(); };
  var css = '.ss{position:relative}.ss>input{width:100%;box-sizing:border-box;padding-inline-end:30px}' +
    '.ss .ss-x{position:absolute;inset-inline-end:8px;top:50%;transform:translateY(-50%);border:0;background:none;cursor:pointer;color:#94a3b8;font-size:15px;display:none}.ss.has .ss-x{display:block}' +
    '.ss .ss-list{position:absolute;top:calc(100% + 4px);right:0;left:0;background:#fff;border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 14px 36px rgba(15,39,66,.2);z-index:80;max-height:320px;overflow:auto;display:none}' +
    '.ss .ss-o{padding:8px 12px;cursor:pointer;border-bottom:1px solid #f1f5f9;font-size:14px}.ss .ss-o:last-child{border:0}.ss .ss-o.on,.ss .ss-o:hover{background:#eaf3ff}.ss .ss-o small{display:block;color:#64748b;font-size:12px}' +
    '.ss .ss-add{color:#1d4ed8;font-weight:700;background:#f4f8ff}.ss .ss-add:hover,.ss .ss-add.on{background:#dbeafe}.ss .ss-o mark{background:#fde68a;border-radius:3px;padding:0 1px}.ss .ss-n{padding:14px;text-align:center;color:#64748b}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  function lev1(a, b) { if (a === b) return true; var la = a.length, lb = b.length; if (Math.abs(la - lb) > 1) return false; var i = 0; while (i < la && i < lb && a[i] === b[i]) i++; if (la === lb) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)); return la > lb ? a.slice(i + 1) === b.slice(i) : b.slice(i + 1) === a.slice(i); }

  function enhance(sel, opts) {
    if (!sel || sel.__ss) return sel && sel.__ss; opts = opts || {};
    var wrap = document.createElement('div'); wrap.className = 'ss';
    var inp = document.createElement('input'); inp.type = 'text'; inp.autocomplete = 'off'; inp.spellcheck = false; inp.placeholder = opts.placeholder || 'اكتب للبحث…';
    var x = document.createElement('button'); x.type = 'button'; x.tabIndex = -1; x.className = 'ss-x'; x.textContent = '✕'; x.title = 'مسح الاختيار';
    var list = document.createElement('div'); list.className = 'ss-list';
    sel.parentNode.insertBefore(wrap, sel); wrap.appendChild(inp); wrap.appendChild(x); wrap.appendChild(list); wrap.appendChild(sel); sel.style.display = 'none';
    var shown = [], active = -1, typing = false, dirty = false;

    function all() { return Array.prototype.map.call(sel.options, function (o) { return { v: o.value, t: o.textContent.trim(), x: opts.extra ? opts.extra(o.value) : '' }; }); }
    function label() { var o = sel.options[sel.selectedIndex]; return o && o.value ? o.textContent.trim() : ''; }
    function syncView() { if (typing) return; var l = label(); inp.value = l; wrap.classList.toggle('has', !!l); }
    function mark(text, toks) {
      var n = norm(text); var out = esc(text); if (!toks.length || n.length !== String(text).length) return out;   // التظليل فقط حين يتطابق الطول
      var m = new Array(text.length).fill(false);
      toks.forEach(function (t) { var p = 0, i; while ((i = n.indexOf(t, p)) >= 0) { for (var j = i; j < i + t.length; j++) m[j] = true; p = i + t.length; } });
      var o = '', open = false; for (var k = 0; k < text.length; k++) { if (m[k] && !open) { o += '<mark>'; open = true; } if (!m[k] && open) { o += '</mark>'; open = false; } o += esc(text[k]); } return o + (open ? '</mark>' : '');
    }
    function render(q) {
      var toks = norm(q).split(' ').filter(Boolean), items = all().filter(function (o) { return o.v !== ''; }), res;
      if (!toks.length) res = items.slice(0, 80).map(function (o) { return { o: o, s: 0 }; });
      else if (opts.searchFn) {                                            // بحث مخصص (مثلاً بحث الأصناف الذكي: باركود/اسم/كود كاشير)
        var byVal = {}; items.forEach(function (o) { byVal[o.v] = o; });
        res = (opts.searchFn(q) || []).map(function (c, i) { return byVal[c] ? { o: byVal[c], s: 1000 - i } : null; }).filter(Boolean);
      } else {
        res = []; items.forEach(function (o) {
          var h = norm(o.t + ' ' + o.x), words = h.split(' '), sc = 0, ok = true;
          toks.forEach(function (t) { if (!ok) return; if (words.some(function (w) { return w.indexOf(t) === 0; })) sc += 60; else if (h.indexOf(t) >= 0) sc += 30; else ok = false; });
          if (ok) res.push({ o: o, s: sc - o.t.length * 0.01 });
        });
        if (res.length < 4) items.forEach(function (o) {                                  // تسامح مع الأخطاء الإملائية
          if (res.some(function (r) { return r.o === o; })) return; var words = norm(o.t + ' ' + o.x).split(' ');
          if (toks.every(function (t) { return t.length >= 3 && /\D/.test(t) && words.some(function (w) { return lev1(t, w) || (w.length > t.length && lev1(t, w.slice(0, t.length))); }); })) res.push({ o: o, s: -100 });
        });
        res.sort(function (a, b) { return b.s - a.s; });
      }
      shown = res.slice(0, 60).map(function (r) { return r.o; });
      var acts = (opts.actions || []).filter(function (a) { return q.trim() || opts.alwaysActions; }).map(function (a, k) { return { act: a, k: k, t: a.label(q.trim()) }; });
      var exact = q.trim() && items.some(function (o) { return norm(o.t) === norm(q); });         // لا نعرض «إضافة» إن وُجدت ماركة بنفس الاسم تماماً
      if (exact) acts = [];
      var nres = shown.length; shown = shown.concat(acts); active = shown.length ? 0 : -1;
      list.innerHTML = (nres ? shown.slice(0, nres).map(function (o, i) { return '<div class="ss-o ' + (i === 0 ? 'on' : '') + '" data-i="' + i + '">' + mark(o.t, toks) + (o.x ? '<small>' + esc(o.x) + '</small>' : '') + '</div>'; }).join('')
        : '<div class="ss-n">لا نتائج مطابقة «' + esc(q) + '»</div>') +
        acts.map(function (a, k) { return '<div class="ss-o ss-add ' + (!nres && k === 0 ? 'on' : '') + '" data-i="' + (nres + k) + '">' + esc(a.t) + '</div>'; }).join('');
      list.style.display = 'block';
    }
    function nextField() {
      var all = Array.prototype.slice.call(document.querySelectorAll('input:not([type=hidden]):not([disabled]),select:not([disabled]),textarea:not([disabled]),button:not([disabled])')).filter(function (e) { return e.offsetParent !== null && e.tabIndex >= 0 && e !== sel && e.style.display !== 'none'; });
      var i = all.indexOf(inp); return i >= 0 ? all[i + 1] : null;
    }
    function choose(o, advance) { if (o && o.act) { var qq = inp.value; close(); o.act.run(qq.trim(), { select: function (v) { sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true })); syncView(); }, refreshOptions: syncView }); return; } typing = false; dirty = false; sel.value = o ? o.v : ''; sel.dispatchEvent(new Event('change', { bubbles: true })); close(); syncView(); if (advance) { var nf = nextField(); if (nf) { nf.focus(); if (nf.select && nf.tagName === 'INPUT') try { nf.select(); } catch (e) { } } } }
    function close() { list.style.display = 'none'; typing = false; syncView(); }
    function move(d) { var r = list.querySelectorAll('.ss-o'); if (!r.length) return; active = (active + d + r.length) % r.length; r.forEach(function (e, i) { e.classList.toggle('on', i === active); }); r[active].scrollIntoView({ block: 'nearest' }); }

    inp.addEventListener('focus', function () { typing = false; inp.select(); render(''); });   // typing يصبح true عند الكتابة فقط، كي لا تُحجب مزامنة القيمة المحمّلة برمجياً
    inp.addEventListener('input', function () { typing = true; dirty = true; render(inp.value); });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); } else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); if (active >= 0 && shown[active]) choose(shown[active], true); }
      else if (e.key === 'Tab' && !e.shiftKey && dirty && active >= 0 && shown[active]) { choose(shown[active], false); }
      else if (e.key === 'Escape') { close(); inp.blur(); }
    });
    inp.addEventListener('blur', function () { setTimeout(close, 150); });
    list.addEventListener('mousedown', function (e) { var r = e.target.closest('.ss-o'); if (!r) return; e.preventDefault(); choose(shown[+r.dataset.i]); });
    x.addEventListener('mousedown', function (e) { e.preventDefault(); choose(null); inp.focus(); });

    // مزامنة عند تغيير القيمة برمجياً (sel.value = ...) أو تغيّر الخيارات
    var d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
    var di = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');
    Object.defineProperty(sel, 'selectedIndex', { get: function () { return di.get.call(sel); }, set: function (v) { di.set.call(sel, v); syncView(); }, configurable: true });
    Object.defineProperty(sel, 'value', { get: function () { return d.get.call(sel); }, set: function (v) { d.set.call(sel, v); syncView(); }, configurable: true });
    new MutationObserver(function () { syncView(); }).observe(sel, { childList: true, subtree: true, attributes: true });
    sel.addEventListener('change', syncView);
    syncView();
    sel.__ss = { refresh: syncView, input: inp };
    return sel.__ss;
  }
  window.SmartSelect = { enhance: enhance };
})();
