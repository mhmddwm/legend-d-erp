/* v95 — شاشة «معلومات الحساب»: بيانات المنشأة الرسمية (مصدر واحد لقوالب الطباعة).
   تحتوي: الهوية والشعار، البيانات الضريبية/النظامية، العنوان الوطني، الاتصال، البيانات البنكية، نصوص الفاتورة، معاينة الترويسة، سجل التغييرات. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var A2E = function (s) { return String(s == null ? '' : s).replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); }); };
  var FIELDS = ['name_ar', 'name_en', 'activity', 'vat_number', 'cr_number', 'building_no', 'street', 'additional_no', 'district', 'city', 'postal_code', 'short_address',
    'phone', 'mobile', 'email', 'website', 'bank_name', 'bank_account_name', 'iban', 'invoice_footer', 'invoice_terms'];
  var LABELS = { name_ar: 'اسم المنشأة', name_en: 'الاسم بالإنجليزي', activity: 'النشاط', vat_number: 'الرقم الضريبي', cr_number: 'السجل التجاري', building_no: 'رقم المبنى', street: 'الشارع', additional_no: 'الرقم الفرعي', district: 'الحي', city: 'المدينة', postal_code: 'الرمز البريدي', short_address: 'العنوان المختصر', phone: 'الهاتف', mobile: 'الجوال', email: 'البريد', website: 'الموقع', bank_name: 'البنك', bank_account_name: 'اسم الحساب', iban: 'الآيبان', invoice_footer: 'تذييل الفاتورة', invoice_terms: 'الشروط والأحكام', logo: 'الشعار', address: 'العنوان' };
  var cur = {}, logo = '', dirty = false, canEdit = true;

  /* ===== API عام لقوالب الطباعة ===== */
  var cache = null;
  function get(force) {
    if (cache && !force) return Promise.resolve(cache);
    return api('GET', '/api/app-settings/company').then(function (r) { cache = r || {}; return cache; }).catch(function () { return cache || {}; });
  }
  function addressLine(co) {
    var parts = [co.building_no, co.street, co.district, co.city, co.postal_code && ('الرمز البريدي ' + co.postal_code), co.additional_no && ('الرقم الفرعي ' + co.additional_no)].filter(Boolean);
    return parts.length ? parts.join('، ') : (co.address || '');
  }
  function isComplete(co) { return !!(co && co.name_ar && co.vat_number); }
  /* ترويسة جاهزة للطباعة (HTML + CSS صغير) — تُستعمل في كل القوالب */
  function printHeaderHtml(co, title, titleEn) {
    var logoImg = co.logo ? '<img src="' + co.logo + '" alt="" style="max-height:74px;max-width:150px;object-fit:contain">' : '';
    var addr = addressLine(co);
    return '<div class="ph-hd"><div class="ph-co">' + (logoImg ? '<div class="ph-logo">' + logoImg + '</div>' : '') + '<div><h1>' + esc(co.name_ar) + '</h1>' + (co.name_en ? '<div class="ph-en" dir="ltr">' + esc(co.name_en) + '</div>' : '') + (co.activity ? '<div>' + esc(co.activity) + '</div>' : '') +
      '<div>الرقم الضريبي: <b>' + esc(co.vat_number) + '</b>' + (co.cr_number ? ' &nbsp;|&nbsp; السجل التجاري: <b>' + esc(co.cr_number) + '</b>' : '') + '</div>' +
      (addr ? '<div>' + esc(addr) + (co.short_address ? ' &nbsp;|&nbsp; العنوان المختصر: <b dir="ltr">' + esc(co.short_address) + '</b>' : '') + '</div>' : '') +
      ((co.phone || co.mobile || co.email || co.website) ? '<div>' + [co.phone && ('هاتف: <span dir="ltr">' + esc(co.phone) + '</span>'), co.mobile && ('جوال: <span dir="ltr">' + esc(co.mobile) + '</span>'), co.email && ('<span dir="ltr">' + esc(co.email) + '</span>'), co.website && ('<span dir="ltr">' + esc(co.website) + '</span>')].filter(Boolean).join(' &nbsp;|&nbsp; ') + '</div>' : '') +
      '</div></div>' + (title ? '<div class="ph-tt"><h2>' + esc(title) + '</h2>' + (titleEn ? '<div class="ph-en" dir="ltr">' + esc(titleEn) + '</div>' : '') + '</div>' : '') + '</div>';
  }
  var PRINT_CSS = '.ph-hd{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #0f2744;padding-bottom:10px;margin-bottom:12px;gap:16px}.ph-co{display:flex;gap:14px;align-items:flex-start}.ph-co h1{margin:0 0 4px;font-size:20px;color:#0f2744}.ph-co div{color:#334;line-height:1.7}.ph-en{color:#667;font-size:11px}.ph-tt{text-align:left}.ph-tt h2{margin:0;font-size:19px;color:#0f2744}.ph-bank{margin-top:12px;border:1px solid #d5dbe4;border-radius:8px;padding:8px 12px;font-size:12px;line-height:1.8}.ph-terms{margin-top:10px;font-size:11px;color:#556;white-space:pre-line;line-height:1.7}';
  function printFooterHtml(co) {
    var bank = (co.bank_name || co.iban) ? '<div class="ph-bank"><b>البيانات البنكية:</b> ' + [co.bank_name && esc(co.bank_name), co.bank_account_name && ('اسم الحساب: ' + esc(co.bank_account_name)), co.iban && ('الآيبان: <b dir="ltr">' + esc(co.iban) + '</b>')].filter(Boolean).join(' &nbsp;|&nbsp; ') + '</div>' : '';
    return bank + (co.invoice_terms ? '<div class="ph-terms"><b>الشروط والأحكام:</b>\n' + esc(co.invoice_terms) + '</div>' : '') + (co.invoice_footer ? '<div style="margin-top:14px;text-align:center;color:#778;font-size:11px;border-top:1px dashed #cbd;padding-top:8px">' + esc(co.invoice_footer) + '</div>' : '');
  }

  /* ===== CSS ===== */
  function css() {
    if ($('coCss')) return;
    var s = document.createElement('style'); s.id = 'coCss';
    s.textContent =
      '.co-wrap{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:14px;align-items:start}@media(max-width:1100px){.co-wrap{grid-template-columns:1fr}}' +
      '.co-hero{display:flex;gap:16px;align-items:center;background:linear-gradient(135deg,#0f2744,#1a4a7a);color:#fff;border-radius:14px;padding:16px 20px;margin-bottom:14px}' +
      '.co-hero .lg{width:84px;height:84px;border-radius:14px;background:rgba(255,255,255,.12);display:flex;align-items:center;justify-content:center;overflow:hidden;flex:none}.co-hero .lg img{max-width:100%;max-height:100%}' +
      '.co-hero h2{margin:0 0 4px;font-size:20px}.co-hero .s{opacity:.85;font-size:13px}.co-meter{flex:1;max-width:260px;margin-inline-start:auto}.co-bar{height:8px;background:rgba(255,255,255,.2);border-radius:8px;overflow:hidden;margin:6px 0}.co-bar i{display:block;height:100%;background:#5be28a}' +
      '.co-sec{background:#fff;border:1px solid #e3e8f0;border-radius:12px;padding:14px 16px;margin-bottom:12px}.co-sec>h4{margin:0 0 4px;font-size:15px;color:#0f2744}.co-sec>p{margin:0 0 10px;font-size:12px;color:#64748b}' +
      '.co-g{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:9px 14px}.co-g label{display:block;font-size:12px;color:#64748b;margin-bottom:3px}.co-g .full{grid-column:1/-1}' +
      '.co-g input,.co-g textarea{width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:9px;padding:0 10px;font:inherit;background:#fff}.co-g input{height:38px}.co-g textarea{padding:8px 10px;min-height:74px;resize:vertical}' +
      '.co-g input:disabled,.co-g textarea:disabled{background:#f1f4f8}.co-g .bad{border-color:#c62828!important;background:#fff6f6}.co-req{color:#c62828}.co-hint{font-size:11px;color:#8a97a8;margin-top:2px}' +
      '.co-savebar{position:sticky;bottom:0;background:#fff;border:1px solid #e3e8f0;border-radius:12px;padding:10px 14px;display:flex;gap:10px;align-items:center;box-shadow:0 -6px 18px rgba(0,0,0,.06);z-index:5}.co-msg{font-weight:700;font-size:13px;flex:1}' +
      '.co-prev{background:#fff;border:1px solid #e3e8f0;border-radius:12px;padding:12px;position:sticky;top:8px}.co-prev h4{margin:0 0 8px;font-size:14px;color:#0f2744}.co-prev .pg{border:1px solid #d5dbe4;border-radius:6px;padding:10px;font-size:10.5px;background:#fff;zoom:.78}' +
      '.co-prev .ph-co h1{font-size:15px}.co-hist{margin-top:12px;font-size:12px}.co-hist div{padding:5px 0;border-top:1px solid #eef1f5;color:#475569}.co-hist b{color:#0f2744}' +
      '.co-logo-act{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.co-chk{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.co-chk span{font-size:11.5px;padding:2px 9px;border-radius:10px;background:rgba(255,255,255,.14)}.co-chk span.ok{background:rgba(91,226,138,.25)}';
    document.head.appendChild(s);
  }

  function f(id, label, o) {
    o = o || {};
    return '<div' + (o.full ? ' class="full"' : '') + '><label>' + label + (o.req ? ' <span class="co-req">*</span>' : '') + '</label><input id="co_' + id + '" ' + (o.attr || '') + ' value="' + esc(cur[id] || '') + '"' + (canEdit ? '' : ' disabled') + '>' + (o.hint ? '<div class="co-hint">' + o.hint + '</div>' : '') + '</div>';
  }

  function render() {
    var root = $('panel-account_info'); if (!root) return;
    css();
    root.innerHTML = '<div class="formcard" style="padding:14px"><div id="coHero"></div>' +
      '<div class="co-wrap"><div>' +
      '<div class="co-sec"><h4>🏢 هوية المنشأة</h4><p>تظهر في ترويسة كل المستندات المطبوعة (فواتير، مرتجعات، سندات…).</p><div class="co-g">' +
      f('name_ar', 'اسم المنشأة (كما في السجل التجاري / شهادة الضريبة)', { req: 1, full: 1 }) + f('name_en', 'الاسم بالإنجليزي', { attr: 'dir="ltr"' }) + f('activity', 'النشاط التجاري', { attr: 'placeholder="مثال: تجارة المواد الغذائية بالجملة"' }) +
      '<div class="full"><label>الشعار</label><div class="co-logo-act"><button type="button" class="btn secondary" id="coLogoBtn"' + (canEdit ? '' : ' disabled') + '>🖼️ رفع شعار</button><button type="button" class="btn secondary" id="coLogoDel"' + (canEdit ? '' : ' disabled') + '>🗑 حذف</button><input type="file" id="coLogoFile" accept="image/png,image/jpeg,image/webp" style="display:none"><span class="co-hint" id="coLogoMsg">PNG أو JPG، يُصغَّر تلقائياً</span></div></div></div></div>' +
      '<div class="co-sec"><h4>🧾 البيانات الضريبية والنظامية</h4><p>الرقم الضريبي والسجل التجاري هما المعتمدان في الفواتير ورمز QR (هيئة الزكاة والضريبة والجمارك).</p><div class="co-g">' +
      f('vat_number', 'الرقم الضريبي', { req: 1, attr: 'inputmode="numeric" maxlength="15" dir="ltr" placeholder="3XXXXXXXXXXXXX3"', hint: '15 رقماً يبدأ وينتهي بـ 3' }) + f('cr_number', 'السجل التجاري', { attr: 'dir="ltr"' }) + '</div></div>' +
      '<div class="co-sec"><h4>📍 العنوان الوطني</h4><p>كما في خدمة «العنوان الوطني» من سبل.</p><div class="co-g">' +
      f('building_no', 'رقم المبنى', { attr: 'inputmode="numeric" maxlength="4" placeholder="4 أرقام"' }) + f('street', 'اسم الشارع') + f('additional_no', 'الرقم الفرعي', { attr: 'inputmode="numeric" maxlength="4" placeholder="4 أرقام"' }) +
      f('district', 'الحي') + f('city', 'المدينة') + f('postal_code', 'الرمز البريدي', { attr: 'inputmode="numeric" maxlength="5" placeholder="5 أرقام"' }) + f('short_address', 'العنوان المختصر', { attr: 'dir="ltr" maxlength="8" placeholder="RRRD2929"' }) + '</div></div>' +
      '<div class="co-sec"><h4>📞 الاتصال</h4><div class="co-g">' + f('phone', 'الهاتف', { attr: 'dir="ltr" inputmode="tel"' }) + f('mobile', 'الجوال', { attr: 'dir="ltr" inputmode="tel"' }) + f('email', 'البريد الإلكتروني', { attr: 'dir="ltr" type="email"' }) + f('website', 'الموقع الإلكتروني', { attr: 'dir="ltr" placeholder="www.example.com"' }) + '</div></div>' +
      '<div class="co-sec"><h4>🏦 البيانات البنكية</h4><p>تُطبع أسفل الفاتورة ليحوّل العملاء عليها.</p><div class="co-g">' + f('bank_name', 'اسم البنك') + f('bank_account_name', 'اسم صاحب الحساب') + f('iban', 'رقم الآيبان (IBAN)', { attr: 'dir="ltr" maxlength="24" placeholder="SA00 0000 0000 0000 0000 0000"' }) + '</div></div>' +
      '<div class="co-sec"><h4>📝 نصوص الفاتورة</h4><div class="co-g"><div class="full"><label>الشروط والأحكام (تُطبع أسفل الفاتورة)</label><textarea id="co_invoice_terms"' + (canEdit ? '' : ' disabled') + ' placeholder="مثال: البضاعة المباعة لا ترد ولا تستبدل بعد 7 أيام من التسليم">' + esc(cur.invoice_terms || '') + '</textarea></div>' +
      f('invoice_footer', 'عبارة التذييل', { full: 1, attr: 'maxlength="300" placeholder="شكراً لتعاملكم معنا"' }) + '</div></div>' +
      '<div class="co-savebar"><button type="button" class="btn" id="coSave"' + (canEdit ? '' : ' disabled') + '>💾 حفظ بيانات المنشأة</button><button type="button" class="btn secondary" id="coReset">↩︎ تراجع</button><span class="co-msg" id="coMsg">' + (canEdit ? '' : 'ليس لديك صلاحية التعديل') + '</span></div>' +
      '</div><div><div class="co-prev"><h4>👁️ معاينة ترويسة الفاتورة</h4><div class="pg" id="coPrev"></div><div class="co-hist" id="coHist"></div></div></div></div></div>';
    $('coSave').onclick = save; $('coReset').onclick = function () { load(true); };
    FIELDS.forEach(function (k) {
      var e = $('co_' + k); if (!e) return;
      e.addEventListener('input', function () { dirty = true; e.classList.remove('bad'); preview(); });
      if (/vat_number|cr_number|building_no|additional_no|postal_code|phone|mobile|iban/.test(k)) e.addEventListener('blur', function () { e.value = A2E(e.value).replace(/\s/g, ''); if (k === 'iban') e.value = e.value.toUpperCase(); preview(); });
      if (k === 'short_address') e.addEventListener('blur', function () { e.value = e.value.toUpperCase().replace(/\s/g, ''); });
    });
    $('coLogoBtn').onclick = function () { $('coLogoFile').click(); };
    $('coLogoDel').onclick = function () { logo = ''; dirty = true; preview(); };
    $('coLogoFile').onchange = function () { var fl = this.files[0]; this.value = ''; if (fl) readLogo(fl); };
    preview(); history();
  }

  function readLogo(file) {
    var img = new Image(), url = URL.createObjectURL(file);
    img.onload = function () {
      var m = 420, k = Math.min(1, m / Math.max(img.width, img.height)), cv = document.createElement('canvas');
      cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      var ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
      var data = cv.toDataURL('image/png'); if (data.length > 400000) data = cv.toDataURL('image/jpeg', 0.85);
      if (data.length > 440000) { $('coLogoMsg').textContent = 'الصورة كبيرة — اختر شعاراً أبسط'; return; }
      logo = data; dirty = true; $('coLogoMsg').textContent = 'تم اختيار الشعار — اضغط حفظ'; preview();
    };
    img.onerror = function () { $('coLogoMsg').textContent = 'تعذّر فتح الصورة'; }; img.src = url;
  }

  function collect() {
    var o = {}; FIELDS.forEach(function (k) { var e = $('co_' + k); if (e) o[k] = e.value.trim(); }); o.logo = logo; return o;
  }
  function preview() {
    var o = collect(), p = $('coPrev'); if (!p) return;
    p.innerHTML = '<style>' + PRINT_CSS + '</style>' + printHeaderHtml(Object.assign({}, o, { name_ar: o.name_ar || 'اسم المنشأة', vat_number: o.vat_number || '3XXXXXXXXXXXXX3' }), 'فاتورة ضريبية مبسطة', 'Simplified Tax Invoice') + '<div style="color:#9aa6b8;text-align:center;padding:10px">… محتوى الفاتورة …</div>' + printFooterHtml(o);
    // hero
    var chk = [['name_ar', 'الاسم'], ['vat_number', 'الرقم الضريبي'], ['cr_number', 'السجل التجاري'], ['city', 'المدينة'], ['building_no', 'العنوان الوطني'], ['phone', 'التواصل'], ['iban', 'الآيبان']]
      .map(function (c) { var v = c[0] === 'phone' ? (o.phone || o.mobile) : o[c[0]]; return [c[1], !!v]; }).concat([['الشعار', !!o.logo]]);
    var done = chk.filter(function (c) { return c[1]; }).length, pct = Math.round(done / chk.length * 100);
    $('coHero').innerHTML = '<div class="co-hero"><div class="lg">' + (o.logo ? '<img src="' + o.logo + '" alt="">' : '<span style="font-size:34px">🏢</span>') + '</div><div><h2>' + esc(o.name_ar || 'بيانات المنشأة') + '</h2><div class="s">' + (o.vat_number ? 'الرقم الضريبي ' + esc(o.vat_number) : 'أدخل بيانات منشأتك الرسمية') + '</div></div>' +
      '<div class="co-meter"><div style="font-size:12.5px">اكتمال البيانات <b>' + pct + '%</b></div><div class="co-bar"><i style="width:' + pct + '%"></i></div><div class="co-chk">' + chk.map(function (c) { return '<span class="' + (c[1] ? 'ok' : '') + '">' + (c[1] ? '✓ ' : '○ ') + c[0] + '</span>'; }).join('') + '</div></div></div>';
  }

  function history() {
    api('GET', '/api/audit/company_profile/company').then(function (a) {
      var h = $('coHist'); if (!h) return; if (!a || !a.length) { h.innerHTML = ''; return; }
      h.innerHTML = '<b>🕘 آخر التغييرات</b>' + a.slice(0, 5).map(function (r) {
        var t = r.created_at || ''; var d = ''; try { d = new Date(t).toLocaleString('ar-EG'); } catch (e) { }
        var keys = r.summary ? [String(r.summary).replace('تعديل بيانات المنشأة: ', '')] : [];
        return '<div><b>' + esc(r.actor || r.user || '') + '</b> — ' + esc(d) + (keys.length ? '<br>' + esc(keys.slice(0, 6).join('، ')) : '') + '</div>';
      }).join('');
    }).catch(function () { });
  }

  async function save() {
    var m = $('coMsg'); m.style.color = '#b3261e'; m.textContent = '';
    var o = collect(), bad = null;
    var chk = function (id, ok, msg) { if (!bad && !ok) { bad = [id, msg]; } };
    chk('name_ar', o.name_ar, 'اسم المنشأة إجباري');
    chk('vat_number', /^3\d{13}3$/.test(A2E(o.vat_number)), 'الرقم الضريبي إلزامي: 15 رقماً يبدأ وينتهي بـ 3');
    chk('postal_code', !o.postal_code || /^\d{5}$/.test(A2E(o.postal_code)), 'الرمز البريدي 5 أرقام');
    chk('building_no', !o.building_no || /^\d{4}$/.test(A2E(o.building_no)), 'رقم المبنى 4 أرقام');
    chk('additional_no', !o.additional_no || /^\d{4}$/.test(A2E(o.additional_no)), 'الرقم الفرعي 4 أرقام');
    chk('short_address', !o.short_address || /^[A-Za-z]{4}\d{4}$/.test(o.short_address), 'العنوان المختصر: 4 أحرف إنجليزية ثم 4 أرقام');
    chk('iban', !o.iban || /^SA\d{22}$/i.test(A2E(o.iban).replace(/\s/g, '')), 'الآيبان: SA يتبعها 22 رقماً');
    if (bad) { var e = $('co_' + bad[0]); if (e) { e.classList.add('bad'); e.focus(); } m.textContent = bad[1]; return; }
    var b = $('coSave'); b.disabled = true;
    try {
      var r = await api('PUT', '/api/app-settings/company', { settings: o });
      cache = r; cur = r; logo = r.logo || ''; dirty = false;
      m.style.color = '#2e7d32'; m.textContent = '✅ تم حفظ بيانات المنشأة — تُطبَّق على كل المطبوعات';
      preview(); history();
    } catch (e) { m.textContent = e && e.message || String(e); }
    b.disabled = false;
  }

  async function load(force) {
    var r = await get(true); cur = r || {}; logo = cur.logo || ''; dirty = false; render();
  }

  function open() { if (typeof activateTab === 'function') activateTab('account_info'); load(); }
  function hook() {
    var prev = window.activateTab;
    if (typeof prev === 'function' && !prev.__co) {
      var w = function (tab) { var r = prev.apply(this, arguments); if (tab === 'account_info' && !dirty) load(); return r; };
      w.__co = true; window.activateTab = w; try { activateTab = w; } catch (e) { }
    }
  }
  window.CompanyProfile = { get: get, open: open, addressLine: addressLine, isComplete: isComplete, printHeaderHtml: printHeaderHtml, printFooterHtml: printFooterHtml, PRINT_CSS: PRINT_CSS, reload: load };
  function init() { hook(); css(); var p = $('panel-account_info'); if (p && p.classList.contains('active')) load(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  setTimeout(init, 1000); setTimeout(init, 3000);
})();
