/* v76 — شريط بحث/فلاتر/ترتيب موحّد لشاشات دورة المشتريات (أوامر الشراء، الاستلام، الفواتير، المرتجعات، المدفوعات)
   نفس الحقول والشكل والسلوك في كل شاشة: رقم المستند، المورد، أرقام مرجعية، من/إلى تاريخ، الحالة، الترتيب. */
(function () {
  'use strict';
  var REG = {};
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var lc = function (v) { return String(v == null ? '' : v).toLowerCase(); };
  var numOf = function (v) { return parseInt(String(v || '').replace(/\D/g, ''), 10) || 0; };

  function css() {
    if ($('lbCss')) return;
    var s = document.createElement('style'); s.id = 'lbCss';
    s.textContent = '.lb-bar{display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin:6px 0 12px;padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px}' +
      '.lb-bar .field{margin:0;min-width:130px}.lb-bar .field label{display:block;font-size:12px;color:#64748b;margin-bottom:3px}' +
      '.lb-bar input,.lb-bar select{height:36px;padding:0 9px;border:1px solid #cbd5e1;border-radius:9px;background:#fff;font-family:inherit}' +
      '.lb-bar .lb-n{min-width:150px}.lb-bar .lb-btn{height:36px}' +
      '.lb-smart{flex:1 1 100%;display:flex;gap:8px;align-items:center;background:linear-gradient(90deg,#eef4ff,#f6f0ff);border:1px solid #c9d8f5;border-radius:12px;padding:8px 10px}' +
      '.lb-smart b{white-space:nowrap;color:#4a3fb5;font-size:13px}.lb-smart input{flex:1;min-width:200px;height:38px;border:1px solid #b9c7ea;font-size:14px}' +
      '.lb-chips{flex:1 1 100%;display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:12px;color:#475569}' +
      '.lb-chip{background:#e6efff;color:#1d4a85;border:1px solid #bcd0f5;border-radius:14px;padding:2px 9px;cursor:pointer}.lb-chip:hover{background:#d5e5ff}' +
      '.lb-chip.warn{background:#fff4dc;color:#8a5a00;border-color:#f1d79a}' +
      '.lb-pre{flex:1 1 100%;display:flex;gap:6px;flex-wrap:wrap}.lb-pre button{border:1px solid #cbd5e1;background:#fff;border-radius:16px;padding:3px 11px;font:inherit;font-size:12px;cursor:pointer}.lb-pre button:hover{background:#f1f5f9}' +
      '.lb-adv{flex:1 1 100%;display:none;gap:10px;flex-wrap:wrap;align-items:flex-end;border-top:1px dashed #cbd5e1;padding-top:10px}.lb-adv.open{display:flex}' +
      '.lb-adv .rng{display:flex;gap:4px;align-items:flex-end}.lb-adv .rng input{width:110px}' +
      '.lb-sum{display:flex;gap:16px;flex-wrap:wrap;margin:0 0 10px;padding:8px 12px;background:#fff;border:1px solid #e2e8f0;border-radius:10px;font-size:13px;color:#334155}.lb-sum b{color:#0f2744}.lb-sum .bad{color:#b3261e}';
    document.head.appendChild(s);
  }

  // cfg: {id, search (id الحقل الأصلي لرقم المستند), render (اسم الدالة), numLabel, refs:[{label,get}], num(d), sup(d), date(d), status(d), total(d),
  //       statuses:[[value,label]] | function(all)->[[v,l]], extraSorts:[[key,label,cmpFn]], dateLabel}
  function mount(cfg) {
    REG[cfg.id] = cfg; css();
    var orig = cfg.search ? $(cfg.search) : null;
    if ($('lb-' + cfg.id)) return;
    var host = (orig && orig.closest('.rfq-saved-toolbar')) || (cfg.toolbar && document.querySelector(cfg.toolbar));
    if (!host) return;
    if (orig) orig.style.display = 'none';
    var refs = (cfg.refs || []).map(function (r, i) { return '<div class="field"><label>' + esc(r.label) + '</label><input id="lb-' + cfg.id + '-r' + i + '" placeholder="' + esc(r.label) + '" oninput="LB.go(\'' + cfg.id + '\')"></div>'; }).join('');
    var sorts = [['num_desc', 'الرقم (الأحدث أولاً)'], ['num_asc', 'الرقم (الأقدم أولاً)'], ['date_desc', 'التاريخ (الأحدث)'], ['date_asc', 'التاريخ (الأقدم)'], ['total_desc', 'الإجمالي (الأكبر)']]
      .concat((cfg.extraSorts || []).map(function (x) { return [x[0], x[1]]; }));
    var bar = document.createElement('div'); bar.className = 'lb-bar'; bar.id = 'lb-' + cfg.id;
    bar.innerHTML =
      '<div class="field lb-n"><label>' + esc(cfg.numLabel || 'الرقم') + '</label><input id="lb-' + cfg.id + '-num" placeholder="' + esc(cfg.numLabel || 'الرقم') + '" oninput="LB.num(\'' + cfg.id + '\')"></div>' +
      '<div class="field"><label>' + esc(cfg.supLabel || 'المورد') + '</label><input id="lb-' + cfg.id + '-sup" placeholder="الاسم أو الكود" oninput="LB.go(\'' + cfg.id + '\')"></div>' + refs +
      '<div class="field"><label>من تاريخ</label><input type="date" id="lb-' + cfg.id + '-from" onchange="LB.go(\'' + cfg.id + '\')"></div>' +
      '<div class="field"><label>إلى تاريخ</label><input type="date" id="lb-' + cfg.id + '-to" onchange="LB.go(\'' + cfg.id + '\')"></div>' +
      '<div class="field"><label>الحالة</label><select id="lb-' + cfg.id + '-st" onchange="LB.go(\'' + cfg.id + '\')"><option value="">الكل</option></select></div>' +
      '<div class="field"><label>الترتيب</label><select id="lb-' + cfg.id + '-sort" onchange="LB.go(\'' + cfg.id + '\')">' + sorts.map(function (s) { return '<option value="' + s[0] + '">' + s[1] + '</option>'; }).join('') + '</select></div>' +
      '<button type="button" class="btn secondary lb-btn" id="lb-' + cfg.id + '-rst" onclick="LB.reset(\'' + cfg.id + '\')">إعادة تعيين</button>' +
      ((cfg.extras && cfg.extras.length) ? '<button type="button" class="btn secondary lb-btn" id="lb-' + cfg.id + '-advbtn" onclick="LB.adv(\'' + cfg.id + '\')">⚙️ فلاتر متقدمة</button>' : '') +
      ((cfg.extras && cfg.extras.length) ? '<div class="lb-adv" id="lb-' + cfg.id + '-adv">' + cfg.extras.map(function (e) { return extraHtml(cfg.id, e); }).join('') + '</div>' : '') +
      (cfg.presets ? '<div class="lb-pre" id="lb-' + cfg.id + '-pre">' + cfg.presets.map(function (p, i) { return '<button type="button" onclick="LB.preset(\'' + cfg.id + '\',' + i + ')">' + esc(p.label) + '</button>'; }).join('') + '</div>' : '');
    if (cfg.smart) {
      bar.insertAdjacentHTML('afterbegin', '<div class="lb-smart"><b>✨ بحث ذكي</b><input id="lb-' + cfg.id + '-smart" placeholder="' + esc(cfg.smartHint || 'اكتب ما تريد بلغتك: فواتير مورد الوافي غير المسددة هذا الشهر أكثر من 5000 فيها زيت') + '" oninput="LB.smartGo(\'' + cfg.id + '\')" onkeydown="if(event.key===\'Enter\'){LB.smartGo(\'' + cfg.id + '\',true)}"><button type="button" class="btn lb-btn" onclick="LB.smartGo(\'' + cfg.id + '\',true)">افهم وابحث</button></div><div class="lb-chips" id="lb-' + cfg.id + '-chips"></div>');
    }
    host.insertAdjacentElement('afterend', bar);
    if (cfg.summary) { var sm = document.createElement('div'); sm.id = 'lb-' + cfg.id + '-sum'; sm.className = 'lb-sum'; bar.insertAdjacentElement('afterend', sm); }
    if (orig && orig.value) $('lb-' + cfg.id + '-num').value = orig.value;
  }


  function norm(v) {
    return String(v == null ? '' : v).toLowerCase().replace(/[\u064B-\u065F\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
      .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 1632); }).replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 1776); });
  }
  function extraHtml(id, e) {
    var b = 'lb-' + id + '-x_' + e.key, L = esc(e.label), oc = ' oninput="LB.go(\'' + id + '\')" onchange="LB.go(\'' + id + '\')"';
    if (e.type === 'select') return '<div class="field" id="' + b + '-w"><label>' + L + '</label><select id="' + b + '"' + oc + '><option value="">الكل</option></select></div>';
    if (e.type === 'range') return '<div class="field"><label>' + L + '</label><div class="rng"><input type="number" step="any" id="' + b + '_a" placeholder="من"' + oc + '><input type="number" step="any" id="' + b + '_b" placeholder="إلى"' + oc + '></div></div>';
    if (e.type === 'daterange') return '<div class="field"><label>' + L + '</label><div class="rng"><input type="date" id="' + b + '_a"' + oc + '><input type="date" id="' + b + '_b"' + oc + '></div></div>';
    return '<div class="field"><label>' + L + '</label><input id="' + b + '" placeholder="' + esc(e.placeholder || e.label) + '"' + (e.list ? ' list="' + b + '-dl"' : '') + oc + '></div>' + (e.list ? '<datalist id="' + b + '-dl"></datalist>' : '');
  }
  function val(id, k) { var e = $('lb-' + id + '-' + k); return e ? e.value.trim() : ''; }
  function setv(id, k, v) { var e = $('lb-' + id + '-' + k); if (e) e.value = v == null ? '' : v; }
  function advCount(id) {
    var c = REG[id], n = 0; (c.extras || []).forEach(function (e) {
      if (e.type === 'range' || e.type === 'daterange') { if (val(id, 'x_' + e.key + '_a') || val(id, 'x_' + e.key + '_b')) n++; } else if (val(id, 'x_' + e.key)) n++;
    });
    return n;
  }
  function adv(id, open) {
    var p = $('lb-' + id + '-adv'); if (!p) return;
    p.classList.toggle('open', open == null ? !p.classList.contains('open') : open);
  }
  function clearAll(id) {
    var c = REG[id];
    ['num', 'sup', 'from', 'to', 'st'].concat((c.refs || []).map(function (_, i) { return 'r' + i; })).forEach(function (k) { setv(id, k, ''); });
    (c.extras || []).forEach(function (e) { if (e.type === 'range' || e.type === 'daterange') { setv(id, 'x_' + e.key + '_a', ''); setv(id, 'x_' + e.key + '_b', ''); } else setv(id, 'x_' + e.key, ''); });
    var cb = $('lb-' + id + '-cf'); if (cb) cb.querySelectorAll('[data-k]').forEach(function (e) { e.value = ''; });
    var o = c.search ? $(c.search) : null; if (o) o.value = '';
  }
  // يضبط عدة حقول دفعة واحدة: set = {key: value} (num, sup, from, to, st, sort, x_<key>, x_<key>_a/_b ...)
  function setMany(id, set, keepOthers) {
    if (!keepOthers) clearAll(id);
    Object.keys(set || {}).forEach(function (k) {
      setv(id, k, set[k]);
      if (k === 'num') { var o = REG[id].search ? $(REG[id].search) : null; if (o) o.value = set[k]; }
    });
    go(id);
  }
  function preset(id, i) { var p = REG[id].presets[i]; setMany(id, typeof p.set === 'function' ? p.set() : p.set); var sm = $('lb-' + id + '-smart'); if (sm) sm.value = ''; chips(id, []); }
  function chips(id, notes) {
    var box = $('lb-' + id + '-chips'); if (!box) return;
    if (!notes || !notes.length) { box.innerHTML = ''; return; }
    box.innerHTML = '<span>فهمتُ:</span>' + notes.map(function (n, i) { return '<span class="lb-chip' + (n.warn ? ' warn' : '') + '" title="اضغط لإزالة هذا الشرط" onclick="LB.dropChip(\'' + id + '\',' + i + ')">' + esc(n.label) + ' ✕</span>'; }).join('');
    REG[id].__notes = notes;
  }
  function dropChip(id, i) {
    var n = (REG[id].__notes || [])[i]; if (!n) return;
    (n.keys || []).forEach(function (k) { setv(id, k, ''); if (k === 'num') { var o = REG[id].search ? $(REG[id].search) : null; if (o) o.value = ''; } });
    REG[id].__notes.splice(i, 1); chips(id, REG[id].__notes); go(id);
  }
  var __sT = {};
  function smartGo(id, now) {
    clearTimeout(__sT[id]);
    var run = function () {
      var c = REG[id], t = val(id, 'smart');
      if (!t) { clearAll(id); chips(id, []); go(id); return; }
      var r = (c.smartParse || window.LB.smartParse[id] || function () { return { set: {}, notes: [] }; })(t, c);
      setMany(id, r.set); chips(id, r.notes);
      if (advCount(id)) adv(id, true);
    };
    if (now) run(); else __sT[id] = setTimeout(run, 550);
  }
  function fillExtraOptions(id, data) {
    var c = REG[id];
    (c.extras || []).forEach(function (e) {
      var b = 'lb-' + id + '-x_' + e.key;
      if (e.type === 'select') {
        var sel = $(b); if (!sel) return;
        var opts = typeof e.options === 'function' ? e.options(data) : (e.options || []);
        var counts = {}; if (e.get) data.forEach(function (d) { var g = e.get(d); counts[g] = (counts[g] || 0) + 1; });
        var sig = JSON.stringify(opts) + (e.counts === false ? '' : JSON.stringify(counts));
        var w = $(b + '-w'); if (w) w.style.display = opts.length ? '' : 'none';
        if (sel.dataset.sig === sig) return;
        var cur = sel.value;
        sel.innerHTML = '<option value="">الكل</option>' + opts.map(function (o) { var n = e.counts === false ? '' : (e.count ? e.count(data, o[0]) : counts[o[0]] || 0); return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + (n === '' ? '' : ' (' + n + ')') + '</option>'; }).join('');
        sel.value = cur; sel.dataset.sig = sig;
      } else if (e.list) {
        var dl = $(b + '-dl'); if (!dl || dl.dataset.f) return;
        var arr = typeof e.list === 'function' ? e.list() : e.list; if (!arr || !arr.length) return;
        dl.innerHTML = arr.slice(0, 1500).map(function (x) { return '<option value="' + esc(x) + '">'; }).join(''); dl.dataset.f = '1';
      }
    });
  }
  function extrasPass(id, d) {
    var c = REG[id];
    for (var i = 0; i < (c.extras || []).length; i++) {
      var e = c.extras[i], k = 'x_' + e.key;
      if (e.type === 'select') { var v = val(id, k); if (v && (e.match ? !e.match(d, v) : String(e.get(d)) !== v)) return false; }
      else if (e.type === 'text') { var q = norm(val(id, k)); if (q && !e.match(d, q)) return false; }
      else if (e.type === 'range') {
        var a = val(id, k + '_a'), b = val(id, k + '_b'); if (a === '' && b === '') continue;
        var x = Number(e.get(d)); if (isNaN(x)) return false;
        if (a !== '' && x < Number(a)) return false; if (b !== '' && x > Number(b)) return false;
      } else if (e.type === 'daterange') {
        var a2 = val(id, k + '_a'), b2 = val(id, k + '_b'); if (!a2 && !b2) continue;
        var x2 = String(e.get(d) || ''); if (!x2) return false;
        if (a2 && x2 < a2) return false; if (b2 && x2 > b2) return false;
      }
    }
    return true;
  }

  /* فلاتر الحقول المخصصة: cfg.custom = {defs: function()->defs, get: function(d)->{key:value}} */
  function cfBlock(id) {
    var c = REG[id]; if (!c || !c.custom) return;
    var bar = $('lb-' + id); if (!bar) return;
    var defs = c.custom.defs() || [], sig = JSON.stringify(defs.map(function (d) { return [d.key, d.type, d.label, d.options]; }));
    var box = $('lb-' + id + '-cf');
    if (box && box.dataset.sig === sig) return;
    var keep = {}; if (box) { box.querySelectorAll('[data-k]').forEach(function (e) { keep[e.id] = e.value; }); box.remove(); }
    if (!defs.length) return;
    var h = function (cls) { return ' oninput="LB.go(\'' + id + '\')" onchange="LB.go(\'' + id + '\')"'; };
    var html = defs.map(function (d) {
      var b = 'lb-' + id + '-cf-' + d.key, L = esc(d.label);
      if (d.type === 'select') return '<div class="field"><label>' + L + '</label><select id="' + b + '" data-k="' + d.key + '" data-t="select"' + h() + '><option value="">الكل</option>' + (d.options || []).map(function (o) { return '<option value="' + esc(o) + '">' + esc(o) + '</option>'; }).join('') + '</select></div>';
      if (d.type === 'boolean') return '<div class="field"><label>' + L + '</label><select id="' + b + '" data-k="' + d.key + '" data-t="boolean"' + h() + '><option value="">الكل</option><option value="1">نعم</option><option value="0">لا</option></select></div>';
      if (d.type === 'date') return '<div class="field"><label>' + L + ' — من</label><input type="date" id="' + b + '-a" data-k="' + d.key + '" data-t="dfrom"' + h() + '></div><div class="field"><label>' + L + ' — إلى</label><input type="date" id="' + b + '-b" data-k="' + d.key + '" data-t="dto"' + h() + '></div>';
      if (d.type === 'number' || d.type === 'amount') return '<div class="field" style="min-width:90px"><label>' + L + ' — من</label><input type="number" step="any" id="' + b + '-a" data-k="' + d.key + '" data-t="nfrom"' + h() + '></div><div class="field" style="min-width:90px"><label>' + L + ' — إلى</label><input type="number" step="any" id="' + b + '-b" data-k="' + d.key + '" data-t="nto"' + h() + '></div>';
      return '<div class="field"><label>' + L + '</label><input id="' + b + '" data-k="' + d.key + '" data-t="text" placeholder="' + L + '"' + h() + '></div>';
    }).join('');
    box = document.createElement('div'); box.id = 'lb-' + id + '-cf'; box.dataset.sig = sig; box.style.cssText = 'display:contents'; box.innerHTML = html;
    var rst = $('lb-' + id + '-rst'); bar.insertBefore(box, rst);
    Object.keys(keep).forEach(function (k) { var e = $(k); if (e) e.value = keep[k]; });
  }
  function cfPass(id, d) {
    var c = REG[id], box = $('lb-' + id + '-cf'); if (!c.custom || !box) return true;
    var vals = c.custom.get(d) || {}, ok = true;
    box.querySelectorAll('[data-k]').forEach(function (e) {
      if (!ok || e.value === '') return;
      var v = vals[e.dataset.k], t = e.dataset.t;
      if (t === 'text') ok = lc(v).indexOf(lc(e.value)) >= 0;
      else if (t === 'select') ok = String(v == null ? '' : v) === e.value;
      else if (t === 'boolean') ok = (v === true || v === 1 || v === '1' || v === 'true') === (e.value === '1') && v != null;
      else if (t === 'dfrom') ok = !!v && String(v) >= e.value;
      else if (t === 'dto') ok = !!v && String(v) <= e.value;
      else if (t === 'nfrom') ok = v != null && v !== '' && Number(v) >= Number(e.value);
      else if (t === 'nto') ok = v != null && v !== '' && Number(v) <= Number(e.value);
    });
    return ok;
  }

  function go(id) { var c = REG[id]; if (c && typeof window[c.render] === 'function') window[c.render](); }
  function num(id) { var c = REG[id], o = c.search ? $(c.search) : null; if (o) o.value = $('lb-' + id + '-num').value; go(id); }
  function reset(id) {
    clearAll(id); $('lb-' + id + '-sort').value = 'num_desc';
    var sm = $('lb-' + id + '-smart'); if (sm) sm.value = ''; chips(id, []);
    go(id);
  }

  // يطبّق الفلاتر والترتيب على data (مصفوفة نسخة) ويعيد النتيجة
  function apply(id, data) {
    var c = REG[id]; if (!c || !$('lb-' + id)) return data;
    var v = function (k) { var e = $('lb-' + id + '-' + k); return e ? e.value.trim() : ''; };
    var orig = c.search ? $(c.search) : null, nb = $('lb-' + id + '-num');
    if (orig && nb && orig.value !== nb.value && document.activeElement !== nb) nb.value = orig.value;   // مزامنة عند ضبط الرقم من خارج الشريط (التتبع بين المستندات)
    var qn = lc(orig ? orig.value : v('num')), qs = norm(v('sup')), from = v('from'), to = v('to'), st = v('st');
    var refQ = (c.refs || []).map(function (_, i) { return norm(v('r' + i)); });
    // حالات الفلتر
    var stSel = $('lb-' + id + '-st');
    if (stSel) {
      var opts = typeof c.statuses === 'function' ? c.statuses(data) : (c.statuses || []);
      var sig = JSON.stringify(opts);
      if (stSel.dataset.sig !== sig) { var cur = stSel.value; stSel.innerHTML = '<option value="">الكل</option>' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>'; }).join(''); stSel.value = cur; stSel.dataset.sig = sig; }
    }
    cfBlock(id); fillExtraOptions(id, data);
    var out = data.filter(function (d) {
      if (!cfPass(id, d)) return false;
      if (c.extras && !extrasPass(id, d)) return false;
      if (qn && lc(c.numText ? c.numText(d) : c.num(d)).indexOf(qn) < 0) return false;
      if (qs && norm(c.sup(d)).indexOf(qs) < 0) return false;
      for (var i = 0; i < refQ.length; i++) if (refQ[i] && norm(c.refs[i].get(d)).indexOf(refQ[i]) < 0) return false;
      var dt = String(c.date(d) || '');
      if (from && dt < from) return false;
      if (to && dt > to) return false;
      if (st && String(c.status(d)) !== st) return false;
      return true;
    });
    var key = v('sort') || 'num_desc', extra = (c.extraSorts || []).filter(function (x) { return x[0] === key; })[0];
    var cmp = extra ? extra[2] : ({
      num_desc: function (a, b) { return numOf(c.num(b)) - numOf(c.num(a)); },
      num_asc: function (a, b) { return numOf(c.num(a)) - numOf(c.num(b)); },
      date_desc: function (a, b) { return String(c.date(b) || '').localeCompare(String(c.date(a) || '')) || numOf(c.num(b)) - numOf(c.num(a)); },
      date_asc: function (a, b) { return String(c.date(a) || '').localeCompare(String(c.date(b) || '')) || numOf(c.num(a)) - numOf(c.num(b)); },
      total_desc: function (a, b) { return Number(c.total(b) || 0) - Number(c.total(a) || 0); }
    }[key]);
    out.sort(cmp || function (a, b) { return numOf(c.num(b)) - numOf(c.num(a)); });
    var ab = $('lb-' + id + '-advbtn'); if (ab) { var n = advCount(id); ab.textContent = '⚙️ فلاتر متقدمة' + (n ? ' (' + n + ')' : ''); }
    var sm = $('lb-' + id + '-sum'); if (sm && c.summary) sm.innerHTML = c.summary(out, data);
    return out;
  }

  window.LB = { norm: norm, val: function (id, k) { return val(id, k); }, set: setMany, adv: adv, preset: preset, smartGo: smartGo, dropChip: dropChip, smartParse: {}, cfBlock: cfBlock, mount: mount, apply: apply, go: go, num: num, reset: reset, reg: REG };
})();
