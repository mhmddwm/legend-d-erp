/* v86 — بحث ذكي بلغة طبيعية لقائمة فواتير المشتريات.
   يحوّل جملة عربية مثل: "فواتير الوافي غير المسددة هذا الشهر أكثر من 5000 فيها زيت" إلى شروط الفلاتر الحقيقية
   (تظهر في الحقول ويمكن تعديلها)، ويعرض ما فهمه كشرائح قابلة للإزالة. يعمل داخل المتصفح بالكامل (لا يرسل بياناتك لأي جهة). */
(function () {
  'use strict';
  var N = function (v) { return window.LB.norm(v); };
  var R = function (re) { return new RegExp(N(re.source), re.flags); };   // الأنماط تُكتب بالإملاء العادي وتُوحَّد مثل النص
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var iso = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  var addD = function (d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; };
  var MONTHS = [['يناير', 'كانون الثاني'], ['فبراير', 'شباط'], ['مارس', 'اذار'], ['ابريل', 'نيسان'], ['مايو', 'ايار'], ['يونيو', 'حزيران'], ['يوليو', 'تموز'], ['اغسطس', 'اب'], ['سبتمبر', 'ايلول'], ['اكتوبر', 'تشرين الاول'], ['نوفمبر', 'تشرين الثاني'], ['ديسمبر', 'كانون الاول']];
  var STOP = {};
  ('في من الي الى على عن فواتير فاتوره الفواتير فاتورة التي الذي الذين كل ما هل اعرض اعرضلي اظهر ابحث لي مع و او فيها فيه بها به تحتوي تشمل يحتوي تحتويه صنف منتج اصناف منتجات بضاعه مورد للمورد الموردين عند لدي لدي لدى قبل بعد خلال هي هذه هذا ذلك فقط اللي بدون التي التي كانت تمت تم قد ثم الان حاليا جميع كافه وكل اي ايه شركه شركة مؤسسه مؤسسة ال متبقي المتبقي المتبق رصيد مبلغ قيمه قيمة اجمالي الاجمالي الاجمالى اجمالى ريال').split(' ').forEach(function (w) { STOP[w] = 1; });
  var SUPSTOP = {}; ('شركه مؤسسه مؤسسة شركة للتجاره التجاره للتجارة التجارة المحدوده المحدودة المحدود ذم م ش مصنع محل مكتب العالميه الدوليه الدولية العالمية للمواد المواد الغذائيه الغذائية الشرق الاوسط الاوسط وشركاه وشركاؤه اخوان اولاد ابناء').split(' ').forEach(function (w) { SUPSTOP[N(w)] = 1; });

  function numOf(str, mul) { var n = parseFloat(String(str).replace(R(/[,٬\s]/g), '')); if (isNaN(n)) return null; mul = N(mul || ''); if (mul === 'الف' || mul === 'الاف') n *= 1000; else if (mul === 'مليون') n *= 1e6; return n; }
  var NUM = '([\\d][\\d.,]*)\\s*(الف|الاف|مليون)?';

  function dateRange(t, today) {
    var m, y = today.getFullYear(), mo = today.getMonth();
    var RG = function (a, b, label, re) { return { from: iso(a), to: iso(b), label: label, re: re }; };
    if ((m = R(/من\s*(\d{4}-\d{2}-\d{2})\s*(?:الي|الى|ل)\s*(\d{4}-\d{2}-\d{2})/).exec(t))) return { from: m[1], to: m[2], label: 'من ' + m[1] + ' إلى ' + m[2], re: m[0] };
    if ((m = R(/من\s*(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})\s*(?:الي|الى|ل)\s*(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/).exec(t))) { var f = m[3] + '-' + pad(m[2]) + '-' + pad(m[1]), e = m[6] + '-' + pad(m[5]) + '-' + pad(m[4]); return { from: f, to: e, label: 'من ' + f + ' إلى ' + e, re: m[0] }; }
    if ((m = R(/\b(\d{4}-\d{2}-\d{2})\b/).exec(t))) return { from: m[1], to: m[1], label: m[1], re: m[0] };
    if (R(/\bامس\b/).test(t)) { var d = addD(today, -1); return RG(d, d, 'أمس', 'امس'); }
    if (R(/\bاليوم\b/).test(t)) return RG(today, today, 'اليوم', 'اليوم');
    var wk = addD(today, -((today.getDay() + 1) % 7));
    if ((m = R(/الاسبوع (?:الماضي|السابق)/).exec(t))) return RG(addD(wk, -7), addD(wk, -1), 'الأسبوع الماضي', m[0]);
    if ((m = R(/(?:هذا الاسبوع|الاسبوع الحالي)/).exec(t))) return RG(wk, today, 'هذا الأسبوع', m[0]);
    if ((m = R(/الشهر (?:الماضي|السابق)/).exec(t))) return RG(new Date(y, mo - 1, 1), new Date(y, mo, 0), 'الشهر الماضي', m[0]);
    if ((m = R(/(?:هذا الشهر|الشهر الحالي|الشهر الجاري)/).exec(t))) return RG(new Date(y, mo, 1), today, 'هذا الشهر', m[0]);
    if ((m = R(/(?:السنه|العام) (?:الماضي|الماضيه|السابقه|السابق)/).exec(t))) return RG(new Date(y - 1, 0, 1), new Date(y - 1, 11, 31), 'السنة الماضية', m[0]);
    if ((m = R(/(?:هذه السنه|هذا العام|السنه الحاليه|العام الحالي|السنه الجاريه)/).exec(t))) return RG(new Date(y, 0, 1), today, 'هذه السنة', m[0]);
    if ((m = R(/(?:اخر|الاخيره?|خلال|منذ)\s*(\d+)?\s*(يوم|ايام|اسبوع|اسابيع|شهر|اشهر|شهور|سنه|سنوات)/).exec(t))) {
      var n = parseInt(m[1] || '1', 10), u = m[2], days = R(/يوم|ايام/).test(u) ? n : R(/اسبوع|اسابيع/).test(u) ? n * 7 : R(/شهر|اشهر|شهور/).test(u) ? n * 30 : n * 365;
      if (!m[1] && R(/^(يوم|ايام)$/).test(u)) days = 1;
      return RG(addD(today, -days), today, 'آخر ' + (m[1] || '') + ' ' + u, m[0]);
    }
    for (var i = 0; i < MONTHS.length; i++) {
      for (var k = 0; k < 2; k++) {
        var nm = N(MONTHS[i][k]), re = new RegExp('(?:^|\\s)(?:في |شهر |خلال )?' + nm + '(?:\\s+(\\d{4}))?(?=\\s|$)');
        if ((m = re.exec(t))) { var yy = m[1] ? parseInt(m[1], 10) : y; return RG(new Date(yy, i, 1), new Date(yy, i + 1, 0), MONTHS[i][0] + ' ' + yy, m[0]); }
      }
    }
    if ((m = R(/شهر\s*(\d{1,2})(?:\s+(\d{4}))?(?=\s|$)/).exec(t)) && +m[1] >= 1 && +m[1] <= 12) { var y2 = m[2] ? +m[2] : y; return RG(new Date(y2, +m[1] - 1, 1), new Date(y2, +m[1], 0), 'شهر ' + m[1] + '/' + y2, m[0]); }
    return null;
  }

  function parseInv(text) {
    var orig = N(text).replace(R(/\sغير\s+ال/g), ' غير ').replace(R(/(^|\s)ال(مسدد|متاخر|مدفوع|ملغ|مرتجع|مرفوض|مفتوح|مباشر|مستحق)/g), '$1$2'), t = ' ' + orig + ' ', set = {}, notes = [], today = new Date();
    var take = function (re) { re = R(re); var m = re.exec(t); if (m) t = t.replace(m[0], ' '); return m; };
    var note = function (label, keys, warn) { notes.push({ label: label, keys: keys, warn: !!warn }); };

    // 1) التسليم
    var m;
    if (take(/\s(?:تحت التسليم|قيد التسليم|تسليم جزئي|استلام جزئي|غير مكتمل[ه]?(?: التسليم)?|ناقص[ه]?)(?=\s)/)) { set.x_deliv = 'partial'; note('التسليم: تحت التسليم (جزئي)', ['x_deliv']); }
    else if (take(/\s(?:في الطريق|لم تصل|لم يصل|لم تستلم|لم تسلم)(?=\s)/)) { set.x_deliv = 'in_transit'; note('التسليم: في الطريق', ['x_deliv']); }
    else if (take(/\s(?:مرفوض[ه]?|مرتجع[ه]? (?:كامل[ه]?|بالكامل)|مرتجعه كليا)(?=\s)/)) { set.x_deliv = 'returned'; note('التسليم: مرفوضة/مرتجعة بالكامل', ['x_deliv']); }
    else if (take(/\s(?:مرتجع[ه]? جزئيا|مرتجع جزئي)(?=\s)/)) { set.x_deliv = 'part_returned'; note('التسليم: مرتجع جزئياً', ['x_deliv']); }
    else if (take(/\s(?:مرتجع[ه]?|مرتجعات|فيها مرتجع|عليها مرتجع)(?=\s)/)) { set.x_deliv = 'any_return'; note('التسليم: عليها مرتجع', ['x_deliv']); }
    else if (take(/\s(?:تم التسليم|تم تسليمها|مسلم[ه]?(?: بالكامل| كامل[ه]?)?|تسليم كامل|مستلم[ه]? (?:بالكامل|كامل[ه]?)|تم الاستلام)(?=\s)/)) { set.x_deliv = 'delivered'; note('التسليم: تم كاملاً', ['x_deliv']); }

    // 2) الدفع
    if (take(/\s(?:مدفوع[ه]? بزياد[ه]|مسدد[ه]? بزياد[ه]|زياد[ه] في (?:السداد|الدفع)|مدفوع[ه]? اكثر)(?=\s)/)) { set.x_pay = 'overpaid'; note('السداد: مدفوعة بزيادة', ['x_pay']); }
    else if (take(/\s(?:متاخر[ه]?(?: السداد| الدفع)?|متاخرات|فات موعد(?:ها)?(?: السداد)?|تجاوزت(?: موعد)?(?: الاستحقاق)?|مستحق[ه]? السداد)(?=\s)/)) { set.x_pay = 'overdue'; note('السداد: متأخرة', ['x_pay']); }
    else if (take(/\s(?:مفتوح[ه]?|عليها رصيد|عليها متبقي|لم تسدد بالكامل|غير مسدد[ه]? بالكامل|غير مكتمل[ه]? السداد|رصيدها مفتوح|بها متبقي)(?=\s)/)) { set.x_pay = 'open'; note('السداد: عليها رصيد (غير مسددة أو جزئية)', ['x_pay']); }
    else if (take(/\s(?:غير مسدد[ه]?|لم تسدد|لم يسدد|غير مدفوع[ه]?|بدون سداد|دون سداد|لم تدفع)(?=\s)/)) { set.x_pay = 'unpaid'; note('السداد: غير مسددة', ['x_pay']); }
    else if (take(/\s(?:مسدد[ه]? جزئيا|مدفوع[ه]? جزئيا|سداد جزئي|دفع جزئي|جزئي[ه]? السداد|جزئيا)(?=\s)/)) { set.x_pay = 'partial'; note('السداد: مسددة جزئياً', ['x_pay']); }
    else if (take(/\s(?:مسدد[ه]? بالكامل|تم السداد|مسدد[ه]?|مدفوع[ه]?(?: بالكامل)?|مدفوعه كامل[ه]?)(?=\s)/)) { set.x_pay = 'paid'; note('السداد: تم السداد', ['x_pay']); }

    // 3) المصدر
    if (take(/\s(?:فاتور[ه] مباشر[ه]|فواتير مباشر[ه]|مباشر[ه]|بدون (?:دور[ه] شراء|امر شراء|طلب شراء|استلام))(?=\s)/)) { set.x_src = 'direct'; note('المصدر: فاتورة مباشرة', ['x_src']); }
    else if (take(/\s(?:من (?:امر|طلب) شراء|عن طريق (?:امر|طلب) شراء|امر شراء|طلب شراء|مرتبط[ه]? بامر)(?=\s)/)) { set.x_src = 'po'; note('المصدر: من أمر شراء', ['x_src']); }
    else if (take(/\s(?:من اذن استلام|من استلام|اذن استلام)(?=\s)/)) { set.x_src = 'grn'; note('المصدر: من إذن استلام', ['x_src']); }
    if ((m = take(/\s(po-?\d+)(?=\s)/))) { set.x_po = m[1].toUpperCase(); note('أمر الشراء: ' + m[1].toUpperCase(), ['x_po']); }

    // 4) الحالة
    if (take(/\s(?:ملغا[ةه]|ملغي[ه]?|الملغيه|الملغاه)(?=\s)/)) { set.st = 'cancelled'; note('الحالة: ملغاة', ['st']); }

    // 5) التواريخ
    var ctxDeliv = R(/(?:سلمت|استلمت|وصلت|تم تسليمها|تم استلامها|تاريخ التسليم|تاريخ الاستلام|تسليمها|استلامها|تسليم)/).test(orig),
      ctxDue = R(/(?:استحقاق|مستحق[ه]?|تستحق)/).test(orig), ctxBal = R(/متبق|المتبقي|رصيد/).test(orig);
    var dr = dateRange(t, today);
    if (dr) {
      t = t.replace(dr.re, ' ');
      var pre = ctxDeliv ? 'x_delivdate' : (ctxDue ? 'x_duedate' : null);
      if (pre) { set[pre + '_a'] = dr.from; set[pre + '_b'] = dr.to; note((ctxDeliv ? 'تاريخ التسليم: ' : 'تاريخ الاستحقاق: ') + dr.label, [pre + '_a', pre + '_b']); }
      else { set.from = dr.from; set.to = dr.to; note('تاريخ الفاتورة: ' + dr.label, ['from', 'to']); }
    }

    // 6) المبالغ
    var tgt = ctxBal ? 'x_bal' : 'x_total', tl = ctxBal ? 'المتبقي' : 'الإجمالي', am = function (a, b, label) { if (a != null) set[tgt + '_a'] = a; if (b != null) set[tgt + '_b'] = b; note(tl + ' ' + label, [tgt + '_a', tgt + '_b']); };
    if ((m = new RegExp('\\sبين\\s*' + NUM + '\\s*و\\s*' + NUM).exec(t))) { t = t.replace(m[0], ' '); var a1 = numOf(m[1], m[2]), b1 = numOf(m[3], m[4]); if (a1 != null && b1 != null) am(Math.min(a1, b1), Math.max(a1, b1), 'بين ' + Math.min(a1, b1) + ' و' + Math.max(a1, b1)); }
    else if ((m = new RegExp('\\s(?:اكثر من|اكثر|اعلي من|اعلي|فوق|يزيد عن|يزيد علي|اكبر من|لا يقل عن|لا تقل عن|ابتداء من)\\s*' + NUM).exec(t))) { t = t.replace(m[0], ' '); var v1 = numOf(m[1], m[2]); if (v1 != null) am(v1, null, 'أكثر من ' + v1); }
    else if ((m = new RegExp('\\s(?:اقل من|اقل|دون|تحت|اصغر من|لا يزيد عن|لا تزيد عن|حتي)\\s*' + NUM).exec(t))) { t = t.replace(m[0], ' '); var v2 = numOf(m[1], m[2]); if (v2 != null) am(null, v2, 'أقل من ' + v2); }
    else if ((m = new RegExp('\\s(?:بقيمه|بمبلغ|مبلغ|قيمتها|قيمه|بقيمة)\\s*' + NUM).exec(t))) { t = t.replace(m[0], ' '); var v3 = numOf(m[1], m[2]); if (v3 != null) am(v3, v3, 'يساوي ' + v3); }

    // 7) المنشئ والفرع (من قيم موجودة فعلاً)
    var words = function () { return t.split(/\s+/).filter(Boolean); };
    var distinct = function (key) { var o = {}; (typeof invoices !== 'undefined' ? invoices : []).forEach(function (i) { if (i[key]) o[i[key]] = 1; }); return Object.keys(o); };
    var wordsHas = function (arr, toks) { return toks.every(function (k) { return arr.indexOf(k) >= 0; }); };
    var hasBy = R(/(?:انشاء|انشا|انشاها|انشاه|من قبل|بواسطه|اضافه|ادخال|ادخلها|كتبها|سجلها|المستخدم)/).test(orig), byFound = false;
    distinct('created_by').forEach(function (u) {
      if (byFound) return; var toks = N(u).split(/\s+/).filter(function (x) { return x.length > 1; }), W = words();
      if (toks.length && (wordsHas(W, toks) || (toks.length > 1 && W.indexOf(toks[0]) >= 0 && hasBy))) { set.x_by = u; byFound = true; toks.forEach(function (k) { t = t.replace(new RegExp('(?:^|\\s)' + k + '(?=\\s|$)'), ' '); }); note('المنشئ: ' + u, ['x_by']); }
    });
    t = t.replace(R(/\s(?:انشاء|انشا|انشاها|انشاه|من قبل|بواسطه|اضافه|ادخال|ادخلها|كتبها|سجلها|المستخدم)(?=\s)/g), ' ');
    distinct('branch_name').forEach(function (b) {
      var toks = N(b).split(/\s+/).filter(function (x) { return x.length > 1 && !STOP[x]; }), W = words();
      if (toks.length && wordsHas(W, toks)) { set.x_branch = b; toks.forEach(function (k) { t = t.replace(new RegExp('(?:^|\\s)' + k + '(?=\\s|$)'), ' '); }); t = t.replace(R(/\sفرع(?=\s)/), ' '); note('الفرع: ' + b, ['x_branch']); }
    });

    // 8) المورد
    var trig = R(/(?:مورد|للمورد|الموردين|عند|لدي|لدى|من شركه|من مؤسسه|شركه|مؤسسه)/).test(orig), W2 = words().map(function (w) { return w.replace(R(/^ال/), ''); });
    var best = null, bestScore = 0, tie = false, bestToks = [], tokCount = {}, itemWords = {};
    var supToks = function (s) { return N(s.name || '').split(/\s+/).map(function (x) { return x.replace(R(/^ال/), ''); }).filter(function (x) { return x.length > 2 && !SUPSTOP[x] && !SUPSTOP['ال' + x]; }); };
    (typeof suppliers !== 'undefined' ? suppliers : []).forEach(function (s) { supToks(s).forEach(function (k) { tokCount[k] = (tokCount[k] || 0) + 1; }); });
    (typeof items !== 'undefined' ? items : []).forEach(function (i) { N(i.name || '').split(/\s+/).forEach(function (k) { itemWords[k.replace(R(/^ال/), '')] = 1; }); });
    (typeof suppliers !== 'undefined' ? suppliers : []).forEach(function (s) {
      var toks = supToks(s);
      var hit = toks.filter(function (k) { return W2.some(function (w) { return w === k || (w.length > 3 && k.length > 3 && (w.indexOf(k) === 0 || k.indexOf(w) === 0)); }); });
      var codeHit = s.code && words().indexOf(N(s.code)) >= 0;
      var score = codeHit ? 99 : hit.length;
      var distinctive = hit.length === 1 && tokCount[hit[0]] === 1 && !itemWords[hit[0]];
      var need = (toks.length <= 1 || trig || distinctive) ? 1 : 2;
      if (!codeHit && score < need) return;
      if (score > bestScore) { best = s; bestScore = score; tie = false; bestToks = hit; } else if (score === bestScore && best && best.code !== s.code) tie = true;
    });
    if (best) {
      var toks2 = bestToks.length ? bestToks : [];
      toks2.forEach(function (k) { t = t.replace(new RegExp('(?:^|\\s)(?:ال)?' + k.replace(R(/[.*+?^${}()|[\]\\]/g), '\\$&') + '[^\\s]*(?=\\s|$)'), ' '); });
      if (bestScore === 99) t = t.replace(new RegExp('(?:^|\\s)' + N(best.code).replace(R(/[.*+?^${}()|[\]\\]/g), '\\$&') + '(?=\\s|$)'), ' ');
      set.sup = tie ? (toks2[0] || best.code) : best.code;
      note('المورد: ' + (tie ? toks2[0] : best.name), ['sup'], tie);
    }

    // 9) الباقي: رقم مستند أو "تحتوي على صنف"
    var rest = words().filter(function (w) { return !STOP[w] && !STOP[w.replace(R(/^ال/), '')] && w.length > 1; });
    var nums = rest.filter(function (w) { return R(/^\d{3,}$/).test(w) || R(/^(?:inv|pinv)-?\d+$/).test(w); });
    if (nums.length) { set.num = nums[0].replace(R(/^(?:inv|pinv)-?/), ''); note('رقم الفاتورة: ' + nums[0], ['num']); rest = rest.filter(function (w) { return nums.indexOf(w) < 0; }); }
    rest = rest.filter(function (w) { return !R(/^\d+$/).test(w); });
    if (rest.length) { set.x_has = rest.join(' '); note('تحتوي على: ' + rest.join(' '), ['x_has']); }
    return { set: set, notes: notes };
  }
  window.LB.smartParse.inv = function (text) { return parseInv(text); };
  window.SmartSearch = { parseInv: parseInv, dateRange: dateRange, numOf: numOf, NUM: NUM, R: R, N: N, STOP: STOP, SUPSTOP: SUPSTOP };
})();
