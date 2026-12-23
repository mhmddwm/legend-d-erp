/* v99 — شريط البحث والفلاتر الاحترافي لفواتير المبيعات (نفس شريط المشتريات) + بحث ذكي بلغة طبيعية. */
(function () {
  'use strict';
  var custOf = function (code) { var c = (typeof customers !== 'undefined' ? customers : []).find(function (x) { return x.code === code; }); return (c ? c.name : '') + ' ' + (code || ''); };
  var pad = function (n) { return String(n).padStart(2, '0'); };

  function parseSi(text) {
    var SS = window.SmartSearch, N = SS.N, R = SS.R, NUM = SS.NUM, numOf = SS.numOf, set = {}, notes = [];
    var orig = N(text), t = ' ' + orig.replace(R(/(^|\s)ال(ملغ|مباشر|مرتجع)/g), '$1$2') + ' ';
    var take = function (re) { re = R(re); var m = re.exec(t); if (m) t = t.replace(m[0], ' '); return m; };
    var note = function (label, keys, warn) { notes.push({ label: label, keys: keys, warn: !!warn }); };
    var m;
    if (take(/\s(?:ملغا[ةه]|ملغي[ه]?|الملغيه|الملغاه)(?=\s)/)) { set.st = 'cancelled'; note('الحالة: ملغاة', ['st']); }
    if (take(/\s(?:بدون ضريب[ةه]|دون ضريب[ةه]|غير خاضع[ةه]?|معفا[ةه]|معفي[ةه]?)(?=\s)/)) { set.x_tax = 'none'; note('الضريبة: بدون ضريبة', ['x_tax']); }
    else if (take(/\s(?:مع ضريب[ةه]|بضريب[ةه]|خاضع[ةه]? للضريب[ةه]|فيها ضريب[ةه]|عليها ضريب[ةه])(?=\s)/)) { set.x_tax = 'with'; note('الضريبة: مع ضريبة', ['x_tax']); }
    if (take(/\s(?:من (?:اذن|إذن) (?:تسليم|صرف)|اذن تسليم|مرتبط[ه]? باذن)(?=\s)/)) { set.x_src = 'delivery'; note('المصدر: من إذن تسليم', ['x_src']); }
    else if (take(/\s(?:فاتور[ه] مباشر[ه]|فواتير مباشر[ه]|مباشر[ه]|بدون (?:اذن تسليم|إذن تسليم))(?=\s)/)) { set.x_src = 'direct'; note('المصدر: فاتورة مباشرة', ['x_src']); }
    var today = new Date(), ctxDue = R(/(?:استحقاق|مستحق[ه]?|تستحق)/).test(orig), dr = SS.dateRange(t, today);
    if (dr) {
      t = t.replace(dr.re, ' ');
      if (ctxDue) { set.x_duedate_a = dr.from; set.x_duedate_b = dr.to; note('تاريخ الاستحقاق: ' + dr.label, ['x_duedate_a', 'x_duedate_b']); }
      else { set.from = dr.from; set.to = dr.to; note('تاريخ الفاتورة: ' + dr.label, ['from', 'to']); }
    }
    var am = function (a, b, label) { if (a != null) set.x_total_a = a; if (b != null) set.x_total_b = b; note('الإجمالي ' + label, ['x_total_a', 'x_total_b']); };
    if ((m = new RegExp('\\sبين\\s*' + NUM + '\\s*و\\s*' + NUM).exec(t))) { t = t.replace(m[0], ' '); var a1 = numOf(m[1], m[2]), b1 = numOf(m[3], m[4]); if (a1 != null && b1 != null) am(Math.min(a1, b1), Math.max(a1, b1), 'بين ' + a1 + ' و ' + b1); }
    else if ((m = new RegExp('\\s(?:اكثر من|اكثر|اعلي من|اعلي|فوق|يزيد عن|اكبر من)\\s*' + NUM).exec(t))) { t = t.replace(m[0], ' '); var v1 = numOf(m[1], m[2]); if (v1 != null) am(v1, null, 'أكثر من ' + v1); }
    else if ((m = new RegExp('\\s(?:اقل من|اقل|دون|تحت|اصغر من)\\s*' + NUM).exec(t))) { t = t.replace(m[0], ' '); var v2 = numOf(m[1], m[2]); if (v2 != null) am(null, v2, 'أقل من ' + v2); }
    else if ((m = new RegExp('\\s(?:بقيمه|بمبلغ|مبلغ|قيمتها|قيمه)\\s*' + NUM).exec(t))) { t = t.replace(m[0], ' '); var v3 = numOf(m[1], m[2]); if (v3 != null) am(v3, v3, 'يساوي ' + v3); }
    t = (' ' + t + ' ').replace(/\s(?:حال[ةه]|حالات)\s(?=\S)/g, ' ');
    ((window.SalesSettings && SalesSettings.get().specialCases) || []).forEach(function (cs) { var nc = ' ' + N(cs) + ' '; if (!set.x_case && (' ' + t + ' ').indexOf(nc) >= 0) { set.x_case = cs; t = (' ' + t + ' ').replace(nc, ' '); note('حالة خاصة: ' + cs, ['x_case']); } });
    // العميل
    var words = function () { return t.split(/\s+/).filter(Boolean); }, W = words().map(function (w) { return w.replace(R(/^ال/), ''); });
    var trig = R(/(?:عميل|للعميل|العملاء|عند|لدي|لدى|من شركه|من مؤسسه|شركه|مؤسسه)/).test(orig), best = null, bestScore = 0, tie = false, bestToks = [], tokCount = {}, itemWords = {};
    var toksOf = function (c) { return N(c.name || '').split(/\s+/).map(function (x) { return x.replace(R(/^ال/), ''); }).filter(function (x) { return x.length > 2 && !SS.SUPSTOP[x] && !SS.SUPSTOP['ال' + x]; }); };
    var CU = typeof customers !== 'undefined' ? customers : [];
    CU.forEach(function (c) { toksOf(c).forEach(function (k) { tokCount[k] = (tokCount[k] || 0) + 1; }); });
    (typeof items !== 'undefined' ? items : []).forEach(function (i) { N(i.name || '').split(/\s+/).forEach(function (k) { itemWords[k.replace(R(/^ال/), '')] = 1; }); });
    CU.forEach(function (c) {
      var toks = toksOf(c), hit = toks.filter(function (k) { return W.some(function (w) { return w === k || (w.length > 3 && k.length > 3 && (w.indexOf(k) === 0 || k.indexOf(w) === 0)); }); });
      var codeHit = c.code && words().indexOf(N(c.code)) >= 0, score = codeHit ? 99 : hit.length;
      var distinctive = hit.length === 1 && tokCount[hit[0]] === 1 && !itemWords[hit[0]], need = (toks.length <= 1 || trig || distinctive) ? 1 : 2;
      if (!codeHit && score < need) return;
      if (score > bestScore) { best = c; bestScore = score; tie = false; bestToks = hit; } else if (score === bestScore && best && best.code !== c.code) tie = true;
    });
    if (best) {
      bestToks.forEach(function (k) { t = t.replace(new RegExp('(?:^|\\s)(?:ال)?' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^\\s]*(?=\\s|$)'), ' '); });
      if (bestScore === 99) t = t.replace(new RegExp('(?:^|\\s)' + N(best.code).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=\\s|$)'), ' ');
      set.sup = tie ? (bestToks[0] || best.code) : best.code; note('العميل: ' + (tie ? bestToks[0] : best.name), ['sup'], tie);
    }
    var rest = words().filter(function (w) { return !SS.STOP[w] && !SS.STOP[w.replace(R(/^ال/), '')] && w.length > 1; });
    var nums = rest.filter(function (w) { return R(/^\d{3,}$/).test(w) || R(/^(?:sinv|inv)-?\d+$/).test(w); });
    if (nums.length) { set.num = nums[0].replace(R(/^(?:sinv|inv)-?/), ''); note('رقم الفاتورة: ' + nums[0], ['num']); rest = rest.filter(function (w) { return nums.indexOf(w) < 0; }); }
    rest = rest.filter(function (w) { return !R(/^\d+$/).test(w); });
    if (rest.length) { set.x_has = rest.join(' '); note('تحتوي على: ' + rest.join(' '), ['x_has']); }
    return { set: set, notes: notes };
  }

  function mount() {
    if (!window.LB || !window.SmartSearch || window.__siLbMounted) return;
    var tb = document.querySelector('#panel-sales_invoices .rfq-saved-toolbar'); if (!tb) return;
    window.LB.smartParse.si = parseSi; window.__siLbMounted = true;
    LB.mount({
      id: 'si', search: 'siSearch', render: 'renderSalesInvoices', numLabel: 'رقم الفاتورة', supLabel: 'العميل',
      refs: [{ label: 'رقم أمر البيع', get: function (d) { return d.so_number; } }, { label: 'رقم إذن التسليم', get: function (d) { return d.delivery_number; } }, { label: 'مرجع العميل', get: function (d) { return d.customer_ref_number; } }],
      num: function (d) { return d.inv_number; }, sup: function (d) { return custOf(d.customer_code); }, date: function (d) { return d.inv_date; }, status: function (d) { return d.status; }, total: function (d) { return d.total; },
      statuses: [['posted', 'مرحّلة'], ['cancelled', 'ملغاة']],
      extraSorts: [['due_asc', 'الاستحقاق (الأقرب)', function (a, b) { return String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')); }],
        ['tax_desc', 'الضريبة (الأكبر)', function (a, b) { return Number(b.tax_amount || 0) - Number(a.tax_amount || 0); }],
        ['profit_desc', 'الربح التقديري (الأكبر)', function (a, b) { return ((b.subtotal || 0) - (b.cogs_total || 0)) - ((a.subtotal || 0) - (a.cogs_total || 0)); }]],
      smart: true, smartHint: 'اسأل بلغتك، مثال: فواتير مؤسسة عرب تست هذا الشهر أكثر من 5000 فيها زيت — أو: الملغاة بدون ضريبة',
      presets: [
        { label: '🧾 مع ضريبة', set: { x_tax: 'with' } }, { label: '🚫 بدون ضريبة', set: { x_tax: 'none' } },
        { label: '🚚 من إذن تسليم', set: { x_src: 'delivery' } }, { label: '📝 فواتير مباشرة', set: { x_src: 'direct' } }, { label: '❌ الملغاة', set: { st: 'cancelled' } },
        { label: '📅 هذا الشهر', set: function () { var n = new Date(); return { from: n.getFullYear() + '-' + pad(n.getMonth() + 1) + '-01', to: n.getFullYear() + '-' + pad(n.getMonth() + 1) + '-' + pad(n.getDate()) }; } }
      ],
      extras: [
        { key: 'tax', label: 'الضريبة', type: 'select', get: function (d) { return Number(d.tax_amount) > 0 ? 'with' : 'none'; }, options: function () { return [['with', 'مع ضريبة'], ['none', 'بدون ضريبة']]; } },
        { key: 'case', label: 'حالة خاصة', type: 'select', get: function (d) { return (d.special_cases || []).join('|'); }, match: function (d, v) { return (d.special_cases || []).indexOf(v) >= 0; }, options: function (data) { var s = {}; ((window.SalesSettings && SalesSettings.get().specialCases) || []).forEach(function (x) { s[x] = 1; }); data.forEach(function (d) { (d.special_cases || []).forEach(function (x) { s[x] = 1; }); }); return Object.keys(s).map(function (u) { return [u, u]; }); } },
        { key: 'src', label: 'المصدر', type: 'select', get: function (d) { return d.delivery_number ? 'delivery' : 'direct'; }, options: function () { return [['direct', 'فاتورة مباشرة'], ['delivery', 'من إذن تسليم']]; } },
        { key: 'cc', label: 'مركز التكلفة', type: 'select', get: function (d) { return d.cost_center_code || ''; }, options: function (data) { return Array.from(new Set(data.map(function (d) { return d.cost_center_code; }).filter(Boolean))).sort().map(function (u) { return [u, u]; }); } },
        { key: 'duedate', label: 'تاريخ الاستحقاق', type: 'daterange', get: function (d) { return d.due_date; } },
        { key: 'total', label: 'إجمالي الفاتورة', type: 'range', get: function (d) { return d.total; } },
        { key: 'has', label: 'تحتوي على (صنف)', type: 'text', placeholder: 'اسم أو كود أو باركود الصنف…', list: function () { return (items || []).map(function (i) { return i.name; }); },
          match: function (d, q) { var toks = q.split(/\s+/).filter(Boolean); return (d.lines || []).some(function (l) { var it = (items || []).find(function (i) { return i.id === l.item_id; }); var txt = LB.norm(it ? it.code + ' ' + it.name + ' ' + (it.barcode || '') : String(l.item_id)); return toks.every(function (k) { return txt.indexOf(k) >= 0; }); }); } }
      ],
      summary: function (out) {
        var f = function (n) { return fmt(n); }, act = out.filter(function (d) { return d.status !== 'cancelled'; }), s = function (k) { return act.reduce(function (a, d) { return a + Number(d[k] || 0); }, 0); };
        return '<span>📄 <b>' + out.length + '</b> فاتورة</span><span>الإجمالي <b>' + f(s('total')) + '</b></span><span>الضريبة <b>' + f(s('tax_amount')) + '</b></span>' + (out.some(function (d) { return d.profit_visible; }) ? '<span>الربح التقديري <b>' + f(s('subtotal') - s('cogs_total')) + '</b></span>' : '');
      }
    });
  }
  function boot() { mount(); if (!window.__siLbMounted) setTimeout(mount, 800); }
  if (document.readyState !== 'loading') setTimeout(boot, 200); else document.addEventListener('DOMContentLoaded', function () { setTimeout(boot, 200); });
})();
