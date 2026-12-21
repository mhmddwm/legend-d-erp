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
      '.lb-bar .lb-n{min-width:150px}.lb-bar .lb-btn{height:36px}';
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
      '<div class="field"><label>المورد</label><input id="lb-' + cfg.id + '-sup" placeholder="الاسم أو الكود" oninput="LB.go(\'' + cfg.id + '\')"></div>' + refs +
      '<div class="field"><label>من تاريخ</label><input type="date" id="lb-' + cfg.id + '-from" onchange="LB.go(\'' + cfg.id + '\')"></div>' +
      '<div class="field"><label>إلى تاريخ</label><input type="date" id="lb-' + cfg.id + '-to" onchange="LB.go(\'' + cfg.id + '\')"></div>' +
      '<div class="field"><label>الحالة</label><select id="lb-' + cfg.id + '-st" onchange="LB.go(\'' + cfg.id + '\')"><option value="">الكل</option></select></div>' +
      '<div class="field"><label>الترتيب</label><select id="lb-' + cfg.id + '-sort" onchange="LB.go(\'' + cfg.id + '\')">' + sorts.map(function (s) { return '<option value="' + s[0] + '">' + s[1] + '</option>'; }).join('') + '</select></div>' +
      '<button type="button" class="btn secondary lb-btn" onclick="LB.reset(\'' + cfg.id + '\')">إعادة تعيين</button>';
    host.insertAdjacentElement('afterend', bar);
    if (orig && orig.value) $('lb-' + cfg.id + '-num').value = orig.value;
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
    var rst = bar.querySelector('button.lb-btn'); bar.insertBefore(box, rst);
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
    var c = REG[id];
    ['num', 'sup', 'from', 'to', 'st'].concat((c.refs || []).map(function (_, i) { return 'r' + i; })).forEach(function (k) { var e = $('lb-' + id + '-' + k); if (e) e.value = ''; });
    $('lb-' + id + '-sort').value = 'num_desc';
    var cb = $('lb-' + id + '-cf'); if (cb) cb.querySelectorAll('[data-k]').forEach(function (e) { e.value = ''; });
    var o = c.search ? $(c.search) : null; if (o) o.value = '';
    go(id);
  }

  // يطبّق الفلاتر والترتيب على data (مصفوفة نسخة) ويعيد النتيجة
  function apply(id, data) {
    var c = REG[id]; if (!c || !$('lb-' + id)) return data;
    var v = function (k) { var e = $('lb-' + id + '-' + k); return e ? e.value.trim() : ''; };
    var orig = c.search ? $(c.search) : null, nb = $('lb-' + id + '-num');
    if (orig && nb && orig.value !== nb.value && document.activeElement !== nb) nb.value = orig.value;   // مزامنة عند ضبط الرقم من خارج الشريط (التتبع بين المستندات)
    var qn = lc(orig ? orig.value : v('num')), qs = lc(v('sup')), from = v('from'), to = v('to'), st = v('st');
    var refQ = (c.refs || []).map(function (_, i) { return lc(v('r' + i)); });
    // حالات الفلتر
    var stSel = $('lb-' + id + '-st');
    if (stSel) {
      var opts = typeof c.statuses === 'function' ? c.statuses(data) : (c.statuses || []);
      var sig = JSON.stringify(opts);
      if (stSel.dataset.sig !== sig) { var cur = stSel.value; stSel.innerHTML = '<option value="">الكل</option>' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>'; }).join(''); stSel.value = cur; stSel.dataset.sig = sig; }
    }
    cfBlock(id);
    var out = data.filter(function (d) {
      if (!cfPass(id, d)) return false;
      if (qn && lc(c.numText ? c.numText(d) : c.num(d)).indexOf(qn) < 0) return false;
      if (qs && lc(c.sup(d)).indexOf(qs) < 0) return false;
      for (var i = 0; i < refQ.length; i++) if (refQ[i] && lc(c.refs[i].get(d)).indexOf(refQ[i]) < 0) return false;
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
    return out.sort(cmp || function (a, b) { return numOf(c.num(b)) - numOf(c.num(a)); });
  }

  window.LB = { cfBlock: cfBlock, mount: mount, apply: apply, go: go, num: num, reset: reset, reg: REG };
})();
