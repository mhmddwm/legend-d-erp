/* ===== LEGEND D — حقول مخصصة لفاتورة المشتريات (v1) =====
   • التعريفات تُحفظ على الخادم (GET/PUT /api/app-settings/purchase-fields) وتُدار من: إعدادات المشتريات › الحقول المخصصة.
   • القيم تُحفظ مع كل فاتورة (custom_fields) وتظهر: في نموذج الفاتورة (مباشرة / من استلام)، صفحة عرض الفاتورة والطباعة،
     أعمدة قائمة الفواتير، وفلاتر شريط البحث (LB). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var TYPE_LBL = { text: 'نص قصير', textarea: 'نص طويل', number: 'رقم', amount: 'مبلغ', date: 'تاريخ', select: 'قائمة اختيار', boolean: 'نعم / لا', email: 'بريد إلكتروني', phone: 'هاتف', url: 'رابط' };
  var POS_LBL = { top: 'أعلى الفاتورة', bottom: 'أسفل الفاتورة', right: 'يمين (مع بيانات الفاتورة)', left: 'يسار (مع بيانات الفاتورة)' };
  var WIDTH_LBL = { sm: 'صغير', md: 'عادي', lg: 'عريض' };
  var PCF = window.PCF = { defs: [], loaded: false, TYPE_LBL: TYPE_LBL, POS_LBL: POS_LBL };

  PCF.active = function () { return PCF.defs.filter(function (d) { return d.active !== false; }); };
  PCF.fmt = function (d, v) {
    if (v == null || v === '') return '';
    if (d.type === 'boolean') return v ? 'نعم' : 'لا';
    if (d.type === 'amount') return Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return String(v);
  };

  /* ---------- أنماط ---------- */
  function css() {
    if ($('pcfCss')) return;
    var s = document.createElement('style'); s.id = 'pcfCss';
    s.textContent = '.pcf-slot .pcf-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.pcf-f.w-lg{grid-column:span 2}.pcf-f.w-sm{grid-column:span 1}' +
      '.pcf-f label{display:block;font-size:12px;color:#64748b;margin-bottom:3px}.pcf-f input,.pcf-f select,.pcf-f textarea{width:100%;box-sizing:border-box}.pcf-f small{display:block;color:#8a95a8;font-size:11px;margin-top:2px}.pcf-f .req{color:#dc2626}' +
      '.pcfs-card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;margin:14px 0;overflow:hidden;direction:rtl}.pcfs-head{display:flex;gap:10px;align-items:center;padding:14px 18px;border-bottom:1px solid #eef2f7}.pcfs-head h3{margin:0;font-size:16px}.pcfs-head small{color:#64748b;display:block}.pcfs-head .sp{flex:1}' +
      '.pcfs-row{display:flex;gap:10px;align-items:center;padding:10px 18px;border-bottom:1px solid #f1f5f9}.pcfs-row.off{opacity:.5}.pcfs-row b{min-width:140px}.pcfs-chip{font-size:11px;background:#eef2f7;color:#334155;border-radius:7px;padding:2px 8px;white-space:nowrap}.pcfs-chip.on{background:#dcfce7;color:#166534}' +
      '.pcfs-row .sp{flex:1}.pcfs-row button,.pcfs-head button{cursor:pointer}.pcfs-ib{border:1px solid #e2e8f0;background:#fff;border-radius:8px;padding:3px 8px}.pcfs-empty{padding:22px;text-align:center;color:#8a95a8}' +
      '.pcfm{position:fixed;inset:0;background:rgba(15,39,68,.5);z-index:10060;display:flex;align-items:flex-start;justify-content:center;padding:4vh 12px;overflow:auto;direction:rtl}.pcfm>div{background:#fff;border-radius:16px;width:min(760px,100%);box-shadow:0 20px 50px rgba(0,0,0,.35)}' +
      '.pcfm h3{margin:0;padding:16px 20px;border-bottom:1px solid #eef2f7}.pcfm .bd{padding:16px 20px;display:grid;grid-template-columns:1fr 1fr;gap:12px 16px}.pcfm .bd .full{grid-column:1/-1}.pcfm label{display:block;font-size:12px;color:#64748b;margin-bottom:3px}' +
      '.pcfm input[type=text],.pcfm input[type=number],.pcfm select,.pcfm textarea{width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #cbd5e1;border-radius:9px;font-family:inherit}.pcfm .chk{display:flex;gap:14px;flex-wrap:wrap}.pcfm .chk label{display:flex;gap:6px;align-items:center;font-size:13px;color:#0f2744;margin:0}' +
      '.pcfm .ft{padding:14px 20px;border-top:1px solid #eef2f7;display:flex;gap:10px;justify-content:flex-start}@media print{.no-print{display:none!important}}';
    document.head.appendChild(s);
  }

  /* ---------- حقول النموذج ---------- */
  var FORMS = {
    dinv: {
      form: '#dinvFormBox', grid: function () { var e = $('dinvWarehouse'); return e && e.closest('.dv-grid'); },
      top: function () { var f = document.querySelector('#dinvFormBox'); return f && f.querySelector('.dv-card'); },
      bottom: function () { return document.querySelector('#dinvFormBox .dv-bar'); }, cardCls: 'dv-card', titleCls: 'dv-title'
    },
    pinv: {
      form: '#pinvNewFormBox', grid: function () { var e = $('pinvDate'); return e && e.closest('.frow'); },
      top: function () { var f = document.querySelector('#pinvNewFormBox'); return f && f.querySelector('.frow'); },
      bottom: function () { return document.querySelector('#pinvNewFormBox .totals-box'); }, cardCls: 'formcard', titleCls: 'rfq-section-head'
    }
  };

  function fieldHtml(prefix, d) {
    var id = 'pcf-' + prefix + '-' + d.key, a = ' id="' + id + '" data-cf="' + prefix + ':' + d.key + '"', ph = d.placeholder ? ' placeholder="' + esc(d.placeholder) + '"' : '', inp;
    var ml = d.maxlength ? ' maxlength="' + d.maxlength + '"' : '';
    switch (d.type) {
      case 'textarea': inp = '<textarea' + a + ph + ml + ' rows="2"></textarea>'; break;
      case 'number': case 'amount': inp = '<input type="text" inputmode="decimal" data-num="1" autocomplete="off"' + a + ph + '>'; break;
      case 'date': inp = '<input type="date"' + a + '>'; break;
      case 'select': inp = '<select' + a + '><option value="">— اختر —</option>' + (d.options || []).map(function (o) { return '<option value="' + esc(o) + '">' + esc(o) + '</option>'; }).join('') + '</select>'; break;
      case 'boolean': inp = '<label style="display:flex;gap:8px;align-items:center;margin:6px 0;font-size:13px;color:#0f2744"><input type="checkbox"' + a + '> نعم</label>'; break;
      case 'email': inp = '<input type="text" dir="ltr" inputmode="email"' + a + ph + '>'; break;
      case 'url': inp = '<input type="text" dir="ltr" inputmode="url"' + a + (ph || ' placeholder="https://"') + '>'; break;
      case 'phone': inp = '<input type="text" dir="ltr" inputmode="tel"' + a + ph + ml + '>'; break;
      default: inp = '<input type="text" autocomplete="off"' + a + ph + ml + '>';
    }
    return '<div class="field pcf-f w-' + (d.width || 'md') + '"><label>' + esc(d.label) + (d.required ? ' <span class="req">*</span>' : '') + '</label>' + inp + (d.help ? '<small>' + esc(d.help) + '</small>' : '') + '</div>';
  }

  function refresh(prefix) {
    var F = FORMS[prefix]; if (!F || !document.querySelector(F.form)) return;
    css();
    var vals = PCF.read(prefix);
    document.querySelectorAll('[data-pcfs="' + prefix + '"]').forEach(function (e) { e.remove(); });
    var act = PCF.active(), made = false;
    ['top', 'bottom'].forEach(function (pos) {
      var fs = act.filter(function (d) { return d.position === pos; }); if (!fs.length) return;
      var ref = F[pos](); if (!ref || !ref.parentNode) return;
      var c = document.createElement('div'); c.className = F.cardCls + ' pcf-slot'; c.setAttribute('data-pcfs', prefix);
      c.innerHTML = '<div class="' + F.titleCls + '"><span>＋</span> بيانات إضافية</div><div class="pcf-grid">' + fs.map(function (d) { return fieldHtml(prefix, d); }).join('') + '</div>';
      if (pos === 'top') ref.parentNode.insertBefore(c, ref); else ref.parentNode.insertBefore(c, ref);
      made = true;
    });
    var grid = F.grid();
    if (grid) {
      var tmp = document.createElement('div');
      ['right', 'left'].forEach(function (pos) {
        var fs = act.filter(function (d) { return d.position === pos; }); if (!fs.length) return;
        tmp.innerHTML = fs.map(function (d) { return fieldHtml(prefix, d); }).join('');
        Array.prototype.slice.call(tmp.children).reverse().forEach(function (el) {
          el.setAttribute('data-pcfs', prefix);
          if (pos === 'right') grid.insertBefore(el, grid.firstChild); else grid.appendChild(el);
        });
        made = true;
      });
    }
    PCF.setValues(prefix, vals, { keep: true });
  }

  PCF.read = function (prefix) {
    var out = {};
    document.querySelectorAll('[data-cf^="' + prefix + ':"]').forEach(function (el) {
      var k = el.getAttribute('data-cf').split(':')[1];
      out[k] = el.type === 'checkbox' ? el.checked : el.value;
    });
    return out;
  };
  PCF.setValues = function (prefix, values, opt) {
    opt = opt || {};
    PCF.active().forEach(function (d) {
      var el = $('pcf-' + prefix + '-' + d.key); if (!el) return;
      var v;
      if (values == null) v = d.default || '';
      else { v = values[d.key]; if (v == null) v = opt.keep ? '' : (d.default && !opt.edit ? d.default : ''); }
      if (opt.copy && d.unique) v = '';
      if (el.type === 'checkbox') el.checked = v === true || v === 'true' || v === '1'; else el.value = v;
    });
  };
  PCF.set = function (prefix, values, opt) { if (!PCF.loaded) { PCF._pending = PCF._pending || {}; PCF._pending[prefix] = [values, opt]; return; } PCF.setValues(prefix, values, opt); };
  /* حمولة الإرسال: تُرجع كل القيم (الخادم يتحقق ويُسقط الفارغ) */
  PCF.payload = function (prefix) { return PCF.read(prefix); };

  /* ---------- العرض (صفحة الفاتورة / الطباعة) ---------- */
  PCF.viewHtml = function (inv, pos) {
    var vals = (inv && inv.custom_fields) || {};
    var items = PCF.active().filter(function (d) { return d.position === pos && vals[d.key] != null && vals[d.key] !== ''; }).map(function (d) {
      var v = PCF.fmt(d, vals[d.key]), html = d.type === 'url' ? '<a href="' + esc(v) + '" target="_blank" rel="noopener">' + esc(v) + '</a>' : esc(v);
      return '<div' + (d.show_in_print === false ? ' class="no-print"' : '') + '><label>' + esc(d.label) + '</label>' + html + '</div>';
    });
    return items.join('');
  };

  /* ---------- قائمة الفواتير: أعمدة ---------- */
  PCF.listDefs = function () { return PCF.active().filter(function (d) { return d.show_in_list; }); };
  PCF.listCells = function (inv) {
    var v = inv.custom_fields || {};
    return PCF.listDefs().map(function (d) { return '<td data-pcf="1">' + esc(PCF.fmt(d, v[d.key])) + '</td>'; }).join('');
  };
  PCF.syncListHead = function () {
    var body = $('pinvBody'); if (!body) return; var tr = body.closest('table').querySelector('thead tr'); if (!tr) return;
    var sig = PCF.listDefs().map(function (d) { return d.key; }).join(',');
    if (tr.dataset.pcfsig === sig) return;
    tr.querySelectorAll('th[data-pcf]').forEach(function (e) { e.remove(); });
    var last = tr.lastElementChild;
    PCF.listDefs().forEach(function (d) { var th = document.createElement('th'); th.setAttribute('data-pcf', '1'); th.textContent = d.label; tr.insertBefore(th, last); });
    tr.dataset.pcfsig = sig;
  };

  /* ---------- تحميل ---------- */
  PCF.refreshAll = function () {
    Object.keys(FORMS).forEach(refresh);
    if (PCF._pending) { Object.keys(PCF._pending).forEach(function (p) { PCF.setValues(p, PCF._pending[p][0], PCF._pending[p][1]); }); PCF._pending = null; }
    if (typeof window.renderInvoices === 'function' && $('pinvBody')) { try { window.renderInvoices(); } catch (e) { } }
    if (!dirty) draft = null;
    var h = $('pcfsRoot'); if (h) renderSettings();
  };
  PCF.load = function () {
    if (typeof window.api !== 'function' || !localStorage.getItem('legend_token')) return Promise.resolve(false);
    return window.api('GET', '/api/app-settings/purchase-fields').then(function (r) {
      PCF.defs = r.fields || []; PCF.loaded = true; PCF.refreshAll(); return true;
    }).catch(function () { return false; });
  };
  (function boot() {
    var n = 0, t = setInterval(function () { n++; PCF.load().then(function (ok) { if (ok || n > 25) clearInterval(t); }); if (PCF.loaded) clearInterval(t); }, 1800);
  })();

  /* ====================== شاشة الإعدادات ====================== */
  var draft = null, dirty = false;
  function renderSettings() {
    var root = $('pcfsRoot'); if (!root) return;
    if (draft === null) draft = JSON.parse(JSON.stringify(PCF.defs));
    var rows = draft.map(function (d, i) {
      var fl = [['required', 'مطلوب'], ['unique', 'غير مكرر'], ['filterable', 'بحث وتصفية'], ['show_in_list', 'عمود بالقائمة'], ['show_in_print', 'يُطبع']]
        .filter(function (c) { return c[0] === 'show_in_print' ? d[c[0]] !== false : d[c[0]]; }).map(function (c) { return c[1]; });
      var hint = TYPE_LBL[d.type] + ' · ' + POS_LBL[d.position].replace(/ \(.*\)/, '') + (fl.length ? ' · ' + fl.join('، ') : '');
      return '<div class="ps-row" style="' + (d.active === false ? 'opacity:.55' : '') + '"><div class="ps-lab"><b>' + esc(d.label) + '</b><small>' + esc(hint) + '</small></div><div class="ps-ctl">' +
        '<label class="ps-sw" title="تفعيل / إيقاف"><input type="checkbox" data-a="act" data-i="' + i + '"' + (d.active !== false ? ' checked' : '') + '><span></span></label>' +
        '<div class="ps-seg"><button type="button" data-a="up" data-i="' + i + '" title="أعلى">↑</button><button type="button" data-a="dn" data-i="' + i + '" title="أسفل">↓</button><button type="button" data-a="ed" data-i="' + i + '">✎ تعديل</button><button type="button" data-a="del" data-i="' + i + '">🗑</button></div></div></div>';
    }).join('') || '<div class="ps-row"><div class="ps-lab"><small>لا توجد حقول بعد. اضغط «＋ حقل جديد» لإضافة أول حقل (مثل: رقم أمر العميل، تاريخ التسليم، درجة الأولوية).</small></div></div>';
    root.innerHTML = rows + '<div class="ps-row"><div class="ps-lab"><small>تُحفظ الحقول بزر «حفظ الحقول» (مستقل عن زر حفظ السياسات).</small></div><div class="ps-ctl">' +
      (dirty ? '<span class="st dirty" style="color:#b45f00;font-weight:600;font-size:13px">● تعديلات غير محفوظة</span>' : '') +
      '<button type="button" class="btn secondary" data-a="add">＋ حقل جديد</button><button type="button" class="btn primary" data-a="save"' + (dirty ? '' : ' style="opacity:.65"') + '>💾 حفظ الحقول</button></div></div>';
  }
  function mountSettings() {
    var wrap = document.querySelector('#psetRoot .ps-wrap'); if (!wrap) return;
    if ($('pcfsCard')) return;
    var c = document.createElement('div'); c.id = 'pcfsCard'; c.className = 'ps-sec';
    c.innerHTML = '<div class="ps-sh"><b>🧩 حقول متخصصة</b><div>عرّف حقولك الخاصة لفاتورة المشتريات؛ تظهر في نموذج الفاتورة وصفحتها والطباعة، ويمكن البحث والتصفية بها من قائمة الفواتير.</div></div><div id="pcfsRoot"></div>';
    var soon = wrap.querySelector('.ps-sec:last-of-type');
    if (soon && /قريباً/.test(soon.textContent)) wrap.insertBefore(c, soon); else wrap.appendChild(c);
    renderSettings();
    c.addEventListener('click', onClick);
    c.addEventListener('change', function (e) { var t = e.target; if (t.dataset && t.dataset.a === 'act') { draft[+t.dataset.i].active = t.checked; dirty = true; renderSettings(); } });
  }
  function onClick(e) {
    var b = e.target.closest('[data-a]'); if (!b || b.tagName === 'INPUT' || b.tagName === 'LABEL') return;
    var a = b.dataset.a, i = +b.dataset.i;
    if (a === 'add') edit(null);
    else if (a === 'ed') edit(i);
    else if (a === 'up' && i > 0) { var x = draft[i]; draft[i] = draft[i - 1]; draft[i - 1] = x; dirty = true; renderSettings(); }
    else if (a === 'dn' && i < draft.length - 1) { var y = draft[i]; draft[i] = draft[i + 1]; draft[i + 1] = y; dirty = true; renderSettings(); }
    else if (a === 'del') { if (confirm('حذف الحقل «' + draft[i].label + '»؟ تبقى قيمه المحفوظة في الفواتير القديمة لكنها لن تظهر.')) { draft.splice(i, 1); dirty = true; renderSettings(); } }
    else if (a === 'save') save();
  }
  function save() {
    window.api('PUT', '/api/app-settings/purchase-fields', { fields: draft }).then(function (r) {
      PCF.defs = r.fields || []; draft = JSON.parse(JSON.stringify(PCF.defs)); dirty = false; PCF.refreshAll();
      if (window.toast) window.toast('تم حفظ الحقول المخصصة'); else alert('تم حفظ الحقول المخصصة');
    }).catch(function (err) { alert(err && err.message ? err.message : 'تعذّر الحفظ'); });
  }
  function edit(i) {
    var d = i == null ? { key: 'cf_' + Math.random().toString(36).slice(2, 8), label: '', type: 'text', options: [], required: false, active: true, unique: false, default: '', placeholder: '', help: '', position: 'bottom', width: 'md', show_in_list: false, filterable: true, show_in_print: true, min: null, max: null, maxlength: null } : JSON.parse(JSON.stringify(draft[i]));
    var o = document.createElement('div'); o.className = 'pcfm';
    var sel = function (id, map, cur) { return '<select id="' + id + '">' + Object.keys(map).map(function (k) { return '<option value="' + k + '"' + (k === cur ? ' selected' : '') + '>' + map[k] + '</option>'; }).join('') + '</select>'; };
    var ck = function (id, label, v) { return '<label><input type="checkbox" id="' + id + '"' + (v ? ' checked' : '') + '> ' + label + '</label>'; };
    o.innerHTML = '<div><h3>' + (i == null ? 'حقل مخصص جديد' : 'تعديل الحقل') + '</h3><div class="bd">' +
      '<div class="full"><label>اسم الحقل (يظهر للمستخدم) *</label><input type="text" id="pf_label" value="' + esc(d.label) + '" maxlength="60"></div>' +
      '<div><label>نوع الحقل</label>' + sel('pf_type', TYPE_LBL, d.type) + '</div>' +
      '<div><label>مكان الظهور في الفاتورة</label>' + sel('pf_pos', POS_LBL, d.position) + '</div>' +
      '<div class="full" id="pf_optw"><label>خيارات القائمة (خيار في كل سطر) *</label><textarea id="pf_opts" rows="4">' + esc((d.options || []).join('\n')) + '</textarea></div>' +
      '<div id="pf_minw"><label>الحد الأدنى</label><input type="number" id="pf_min" value="' + (d.min == null ? '' : d.min) + '"></div><div id="pf_maxw"><label>الحد الأعلى</label><input type="number" id="pf_max" value="' + (d.max == null ? '' : d.max) + '"></div>' +
      '<div id="pf_mlw"><label>أقصى عدد أحرف</label><input type="number" id="pf_ml" min="1" value="' + (d.maxlength || '') + '"></div>' +
      '<div><label>القيمة الافتراضية</label><input type="text" id="pf_def" value="' + esc(d.default) + '"></div>' +
      '<div><label>نص مساعد داخل الحقل</label><input type="text" id="pf_ph" value="' + esc(d.placeholder) + '"></div>' +
      '<div><label>عرض الحقل</label>' + sel('pf_w', WIDTH_LBL, d.width) + '</div>' +
      '<div class="full"><label>ملاحظة تحت الحقل (اختياري)</label><input type="text" id="pf_help" value="' + esc(d.help) + '"></div>' +
      '<div class="full chk">' + ck('pf_req', 'مطلوب (لا تُحفظ الفاتورة بدونه)', d.required) + ck('pf_uni', 'لا يتكرر في فاتورتين', d.unique) + ck('pf_flt', 'متاح للبحث والتصفية في قائمة الفواتير', d.filterable) + ck('pf_lst', 'عمود في قائمة الفواتير', d.show_in_list) + ck('pf_prt', 'يظهر عند الطباعة', d.show_in_print !== false) + ck('pf_act', 'مفعّل', d.active !== false) + '</div>' +
      '</div><div class="ft"><button class="btn" id="pf_ok">موافق</button><button class="btn secondary" id="pf_no">إلغاء</button></div></div>';
    document.body.appendChild(o);
    var g = function (id) { return o.querySelector('#' + id); };
    function vis() {
      var t = g('pf_type').value;
      g('pf_optw').style.display = t === 'select' ? '' : 'none';
      var n = t === 'number' || t === 'amount'; g('pf_minw').style.display = g('pf_maxw').style.display = n ? '' : 'none';
      g('pf_mlw').style.display = (t === 'text' || t === 'textarea' || t === 'phone') ? '' : 'none';
      g('pf_uni').parentNode.style.display = ['text', 'number', 'amount', 'email', 'phone', 'url'].indexOf(t) >= 0 ? '' : 'none';
    }
    g('pf_type').onchange = vis; vis();
    g('pf_no').onclick = function () { o.remove(); };
    g('pf_ok').onclick = function () {
      var label = g('pf_label').value.trim(); if (!label) { alert('اسم الحقل مطلوب'); return; }
      var t = g('pf_type').value, opts = g('pf_opts').value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
      if (t === 'select' && !opts.length) { alert('أضف خياراً واحداً على الأقل للقائمة'); return; }
      var num = function (id) { var v = g(id).value; return v === '' ? null : Number(v); };
      var nd = { key: d.key, label: label, type: t, options: t === 'select' ? opts : [], required: g('pf_req').checked, active: g('pf_act').checked, unique: g('pf_uni').checked && g('pf_uni').parentNode.style.display !== 'none',
        default: g('pf_def').value, placeholder: g('pf_ph').value, help: g('pf_help').value, position: g('pf_pos').value, width: g('pf_w').value, show_in_list: g('pf_lst').checked, filterable: g('pf_flt').checked, show_in_print: g('pf_prt').checked,
        min: (t === 'number' || t === 'amount') ? num('pf_min') : null, max: (t === 'number' || t === 'amount') ? num('pf_max') : null, maxlength: g('pf_ml').value ? Number(g('pf_ml').value) : null };
      if (i == null) draft.push(nd); else draft[i] = nd;
      dirty = true; o.remove(); renderSettings();
    };
  }
  /* تُحقن بطاقة الإعدادات بعد أن تعرض الشاشة محتواها */
  (function watch() {
    var host = $('psetRoot');
    if (!host) { setTimeout(watch, 1000); return; }
    new MutationObserver(function () { if (!$('pcfsCard')) mountSettings(); }).observe(host, { childList: true });
    mountSettings();
  })();

  /* ---------- مساعدات لشريط الفلاتر (LB) ---------- */
  PCF.filterDefs = function () { return PCF.active().filter(function (d) { return d.filterable; }); };
})();
