/* v93 — شاشة العميل الاحترافية: نوع العميل (فردي/تجاري)، البيانات الضريبية، العنوان الوطني، جهات الاتصال،
   الائتمان، قوائم الأسعار (مع شاشة إدارتها)، وتطبيق قائمة أسعار العميل تلقائياً في فاتورة المبيعات. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (v) { try { return fmt(v); } catch (e) { return (Number(v) || 0).toFixed(2); } };
  var A2E = function (s) { return String(s == null ? '' : s).replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); }); };

  var priceLists = [], plItems = {};   // plItems[code] = {item_code: price}
  var contacts = [];

  function css() {
    if ($('cuCss')) return;
    var s = document.createElement('style'); s.id = 'cuCss';
    s.textContent =
      '.cu-ov{position:fixed;inset:0;background:rgba(15,25,40,.55);z-index:9300;display:flex;align-items:flex-start;justify-content:center;padding:3vh 12px;overflow:auto;direction:rtl}' +
      '.cu-box{background:#f4f6fa;border-radius:16px;width:100%;max-width:980px;box-shadow:0 24px 60px rgba(0,0,0,.35);overflow:hidden}.cu-box.sm{max-width:760px}' +
      '.cu-hd{display:flex;align-items:center;gap:10px;padding:14px 20px;background:#0f2744;color:#fff}.cu-hd h3{margin:0;font-size:16px;flex:1}' +
      '.cu-hd button{background:rgba(255,255,255,.12);color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:9px;padding:6px 12px;font:inherit;cursor:pointer}' +
      '.cu-bd{padding:14px 18px;max-height:78vh;overflow:auto}.cu-sec{background:#fff;border:1px solid #e3e8f0;border-radius:12px;padding:12px 14px;margin-bottom:12px}' +
      '.cu-sec>h4{margin:0 0 10px;font-size:14px;color:#0f2744;display:flex;align-items:center;gap:6px}' +
      '.cu-g{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px 14px}.cu-g label{display:block;font-size:12px;color:#64748b;margin-bottom:3px}' +
      '.cu-g input,.cu-g select,.cu-ct input{width:100%;box-sizing:border-box;height:38px;border:1px solid #cbd5e1;border-radius:9px;padding:0 10px;font:inherit;background:#fff}' +
      '.cu-g input:disabled{background:#eef2f7;color:#475569;font-weight:700}.cu-req{color:#c62828;font-weight:800}' +
      '.cu-seg{display:flex;gap:0;border:1px solid #cbd5e1;border-radius:9px;overflow:hidden;height:38px}.cu-seg button{flex:1;border:0;background:#fff;font:inherit;cursor:pointer;color:#475569}' +
      '.cu-seg button.on{background:#1565c0;color:#fff;font-weight:800}.cu-ft{display:flex;gap:8px;padding:12px 18px;background:#fff;border-top:1px solid #e3e8f0;align-items:center}' +
      '.cu-err{color:#b3261e;font-weight:700;font-size:13px;flex:1}.cu-ct{display:grid;grid-template-columns:1.2fr 1fr 1fr 1fr 1.3fr 34px 38px;gap:6px;margin-bottom:6px;align-items:center}' +
      '.cu-ct.h{font-size:11.5px;color:#64748b;margin-bottom:2px}.cu-ct button{height:36px;border:1px solid #e5b4b4;background:#fff5f5;color:#c62828;border-radius:8px;cursor:pointer}' +
      '.cu-ct .pr{display:flex;justify-content:center;align-items:center}.cu-ct .pr input{height:auto;width:auto}' +
      '.cu-bdg{display:inline-block;padding:2px 9px;border-radius:10px;font-size:11.5px;font-weight:800}.cu-bdg.c{background:#e8f1ff;color:#1d4a85}.cu-bdg.i{background:#eef2f7;color:#475569}' +
      '.cu-tbl{width:100%;border-collapse:collapse;font-size:13px}.cu-tbl th{background:#eaf0f8;padding:7px;text-align:right}.cu-tbl td{padding:6px 7px;border-top:1px solid #e5e9f0;background:#fff}' +
      '.cu-tbl input{width:110px;height:32px;border:1px solid #cbd5e1;border-radius:7px;text-align:center}.cu-note{background:#eef4ff;border-radius:10px;padding:9px 12px;font-size:12.5px;color:#1d4a85;margin-bottom:10px;line-height:1.8}' +
      '.cu-filter{height:38px;border:1px solid #cbd5e1;border-radius:9px;padding:0 8px;font:inherit}@media(max-width:760px){.cu-ct{grid-template-columns:1fr 1fr}}';
    document.head.appendChild(s);
  }

  /* ---------- قوائم الأسعار ---------- */
  async function loadPriceLists() { try { priceLists = await api('GET', '/api/price-lists'); } catch (e) { priceLists = priceLists || []; } return priceLists; }
  async function loadListItems(code) {
    if (!code) return {};
    try { var r = await api('GET', '/api/price-lists/' + encodeURIComponent(code) + '/items'); var m = {}; r.forEach(function (x) { m[x.item_code] = x.price; }); plItems[code] = m; } catch (e) { plItems[code] = plItems[code] || {}; }
    return plItems[code];
  }
  function plOptions(sel) {
    return '<option value="">— بدون (السعر الافتراضي للصنف) —</option>' + priceLists.filter(function (p) { return p.is_active !== false || p.code === sel; })
      .map(function (p) { return '<option value="' + esc(p.code) + '"' + (p.code === sel ? ' selected' : '') + '>' + esc(p.name) + ' (' + esc(p.code) + ')</option>'; }).join('');
  }

  function priceListManager(onClose) {
    css(); var old = $('cuPL'); if (old) old.remove();
    var ov = document.createElement('div'); ov.className = 'cu-ov'; ov.id = 'cuPL'; ov.style.zIndex = 9500;
    ov.innerHTML = '<div class="cu-box sm"><div class="cu-hd"><h3>🏷️ قوائم الأسعار</h3><button type="button" id="plX">✕ إغلاق</button></div><div class="cu-bd" id="plBd"></div></div>';
    document.body.appendChild(ov);
    var close = function () { ov.remove(); if (onClose) onClose(); };
    $('plX').onclick = close;
    var bd = $('plBd');
    async function showLists() {
      await loadPriceLists();
      bd.innerHTML = '<div class="cu-note">قائمة الأسعار تحمل سعراً خاصاً لكل صنف، وتُربط بالعميل فيُطبَّق سعرها تلقائياً في فاتورة المبيعات (والأصناف غير المسعَّرة بالقائمة تأخذ سعرها الافتراضي).</div>' +
        '<div class="cu-sec"><h4>➕ قائمة جديدة</h4><div class="cu-g"><div><label>الاسم *</label><input id="plName" placeholder="مثال: أسعار الجملة"></div><div><label>الكود (اختياري)</label><input id="plCode" placeholder="WHOLESALE" dir="ltr"></div><div style="align-self:end"><button type="button" class="btn" id="plAdd">إضافة</button></div></div><div class="cu-err" id="plErr"></div></div>' +
        '<table class="cu-tbl"><thead><tr><th>الكود</th><th>الاسم</th><th>الحالة</th><th></th></tr></thead><tbody>' +
        (priceLists.length ? priceLists.map(function (p) { return '<tr><td>' + esc(p.code) + '</td><td>' + esc(p.name) + '</td><td>' + (p.is_active === false ? 'موقّفة' : 'نشطة') + '</td><td><button type="button" class="btn secondary" data-ed="' + esc(p.code) + '">✏️ الأسعار</button> <button type="button" class="btn secondary" data-tg="' + esc(p.code) + '">' + (p.is_active === false ? 'تنشيط' : 'إيقاف') + '</button></td></tr>'; }).join('') : '<tr><td colspan="4" style="text-align:center;color:#64748b">لا توجد قوائم أسعار بعد</td></tr>') + '</tbody></table>';
      $('plAdd').onclick = async function () {
        var nm = $('plName').value.trim(), cd = ($('plCode').value.trim() || ('PL-' + String(priceLists.length + 1).padStart(3, '0'))).toUpperCase(), er = $('plErr');
        if (!nm) { er.textContent = 'اكتب اسم القائمة'; return; }
        try { await api('POST', '/api/price-lists', { code: cd, name: nm, is_active: true }); showLists(); } catch (e) { er.textContent = e.message; }
      };
      bd.querySelectorAll('[data-ed]').forEach(function (b) { b.onclick = function () { editPrices(b.dataset.ed); }; });
      bd.querySelectorAll('[data-tg]').forEach(function (b) { b.onclick = async function () { var p = priceLists.find(function (x) { return x.code === b.dataset.tg; }); try { await api('PUT', '/api/price-lists/' + encodeURIComponent(p.code), { name: p.name, is_active: p.is_active === false }); showLists(); } catch (e) { alert(e.message); } }; });
    }
    async function editPrices(code) {
      var pl = priceLists.find(function (p) { return p.code === code; }); var cur = await loadListItems(code);
      var its = (items || []).filter(function (i) { return i.is_active !== false; });
      bd.innerHTML = '<button type="button" class="btn secondary" id="plBack">← القوائم</button> <b style="margin-inline-start:10px">أسعار «' + esc(pl.name) + '»</b>' +
        '<div class="cu-note" style="margin-top:10px">اترك السعر فارغاً ليأخذ الصنف سعره الافتراضي. السعر هنا لوحدة الصنف الأساسية. يمكنك تعبئة كل الأسعار دفعة واحدة بنسبة من السعر الافتراضي:' +
        ' <input id="plPct" type="number" step="0.1" value="-10" style="width:80px;height:30px;text-align:center"> % <button type="button" class="btn secondary" id="plFill" style="padding:3px 10px">تعبئة الفارغ</button></div>' +
        '<input id="plQ" placeholder="بحث عن صنف…" style="width:100%;height:36px;border:1px solid #cbd5e1;border-radius:9px;padding:0 10px;margin-bottom:8px;box-sizing:border-box">' +
        '<div style="max-height:46vh;overflow:auto"><table class="cu-tbl"><thead><tr><th>الصنف</th><th>السعر الافتراضي</th><th>سعر القائمة</th></tr></thead><tbody id="plRows">' +
        its.map(function (i) { return '<tr data-q="' + esc((i.code + ' ' + i.name).toLowerCase()) + '"><td>' + esc(i.code) + ' — ' + esc(i.name) + '</td><td>' + money(i.price) + '</td><td><input type="number" step="0.01" min="0" data-c="' + esc(i.code) + '" data-d="' + (Number(i.price) || 0) + '" value="' + (cur[i.code] != null ? cur[i.code] : '') + '"></td></tr>'; }).join('') + '</tbody></table></div>' +
        '<div style="display:flex;gap:8px;margin-top:10px;align-items:center"><button type="button" class="btn" id="plSave">💾 حفظ الأسعار</button><span class="cu-err" id="plErr2"></span></div>';
      $('plBack').onclick = showLists;
      $('plQ').oninput = function () { var q = this.value.trim().toLowerCase(); bd.querySelectorAll('#plRows tr').forEach(function (r) { r.style.display = !q || r.dataset.q.indexOf(q) >= 0 ? '' : 'none'; }); };
      $('plFill').onclick = function () { var pc = parseFloat($('plPct').value) || 0; bd.querySelectorAll('#plRows input').forEach(function (inp) { if (inp.value === '' && +inp.dataset.d > 0) inp.value = (+inp.dataset.d * (1 + pc / 100)).toFixed(2); }); };
      $('plSave').onclick = async function () {
        var b = this; b.disabled = true; var n = 0, er = $('plErr2'); er.textContent = '';
        try {
          var inputs = [].slice.call(bd.querySelectorAll('#plRows input'));
          for (var k = 0; k < inputs.length; k++) {
            var inp = inputs[k], code2 = inp.dataset.c, had = cur[code2] != null, v = inp.value === '' ? null : parseFloat(inp.value);
            if (v == null && had) { var it = items.find(function (x) { return x.code === code2; }); await api('DELETE', '/api/price-lists/' + encodeURIComponent(code) + '/items/' + it.id); n++; }
            else if (v != null && (!had || Math.abs(cur[code2] - v) > 0.00001)) { await api('POST', '/api/price-lists/' + encodeURIComponent(code) + '/items', { item_code: code2, price: v }); n++; }
          }
          delete plItems[code]; await loadListItems(code); cur = plItems[code];
          er.style.color = '#2e7d32'; er.textContent = 'تم الحفظ (' + n + ' تغيير)';
        } catch (e) { er.style.color = ''; er.textContent = e.message; }
        b.disabled = false;
      };
    }
    showLists();
  }

  /* ---------- نموذج العميل ---------- */
  var state = { type: 'individual', editCode: '' };
  function field(id, label, extra, val, req) { return '<div><label>' + label + (req ? ' <span class="cu-req">*</span>' : '') + '</label><input id="' + id + '" ' + (extra || '') + ' value="' + esc(val == null ? '' : val) + '"></div>'; }
  function ctRow(k, i) {
    return '<div class="cu-ct" data-i="' + i + '"><input data-f="name" placeholder="الاسم" value="' + esc(k.name) + '"><input data-f="phone" placeholder="الهاتف" value="' + esc(k.phone) + '"><input data-f="mobile" placeholder="الجوال" value="' + esc(k.mobile) + '"><input data-f="job_title" placeholder="المسمى الوظيفي" value="' + esc(k.job_title) + '"><input data-f="email" placeholder="البريد الإلكتروني" value="' + esc(k.email) + '">' +
      '<span class="pr" title="جهة الاتصال الرئيسية"><input type="radio" name="cuPrim" ' + (k.is_primary ? 'checked' : '') + '></span><button type="button" data-rm="' + i + '" title="حذف">✕</button></div>';
  }
  function readContacts() {
    var rows = [].slice.call(document.querySelectorAll('#cuCts .cu-ct[data-i]'));
    return rows.map(function (r) { var o = {}; r.querySelectorAll('[data-f]').forEach(function (x) { o[x.dataset.f] = x.value.trim(); }); o.is_primary = r.querySelector('input[type=radio]').checked; return o; });
  }
  function drawContacts() { var b = $('cuCts'); if (b) b.innerHTML = '<div class="cu-ct h"><span>الاسم *</span><span>الهاتف</span><span>الجوال</span><span>المسمى الوظيفي</span><span>البريد الإلكتروني</span><span>رئيسي</span><span></span></div>' + (contacts.length ? contacts.map(ctRow).join('') : '<div style="color:#64748b;font-size:13px;padding:6px">لا توجد جهات اتصال — اضغط «➕ إضافة جهة اتصال».</div>'); }
  function setType(t) {
    state.type = t;
    document.querySelectorAll('#cuSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.t === t); });
    var r = $('cuVatReq'); if (r) r.style.display = t === 'commercial' ? '' : 'none';
    var cr = $('cuCrReq'); if (cr) cr.style.display = 'none';
  }

  async function openForm(code) {
    css(); await loadPriceLists();
    var c = code ? (customers || []).find(function (x) { return x.code === code; }) : null;
    if (code && !c) return;
    state.editCode = code || ''; state.type = (c && c.customer_type) || 'individual';
    contacts = c ? (c.contacts || []).map(function (k) { return Object.assign({}, k); }) : [];
    var nextCode = c ? c.code : '';
    if (!c) { try { nextCode = (await api('GET', '/api/customers/next-code')).code; } catch (e) { nextCode = ''; } }
    var old = $('cuOv'); if (old) old.remove();
    var v = function (k) { return c ? c[k] : ''; };
    var ov = document.createElement('div'); ov.className = 'cu-ov'; ov.id = 'cuOv';
    ov.innerHTML = '<div class="cu-box"><div class="cu-hd"><h3>' + (c ? '✏️ تعديل العميل — ' + esc(c.name) : '👤 عميل جديد') + '</h3><button type="button" id="cuX">✕ إغلاق</button></div><div class="cu-bd">' +
      '<div class="cu-sec" style="background:#f0f6ff;border-color:#bcd3f5"><h4>🤖 تعبئة ذكية <small style="font-weight:400;color:#64748b">ارفع صورة السجل التجاري أو شهادة الضريبة أو العنوان الوطني (JPG / PNG / PDF) وسيُملأ النموذج لتراجعه</small></h4><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button type="button" class="btn secondary" id="cuAiBtn">📄 قراءة من مستند</button><input type="file" id="cuAiFile" accept="image/*,application/pdf" style="display:none"><span id="cuAiMsg" style="font-size:12.5px"></span></div></div>' +
      '<div id="cuDup"></div>' +
      '<div class="cu-sec"><h4>📋 البيانات الأساسية</h4><div class="cu-g">' +
      '<div><label>رقم الكود</label><input id="cuCode" disabled value="' + esc(nextCode) + '"></div>' +
      '<div><label>نوع العميل</label><div class="cu-seg" id="cuSeg"><button type="button" data-t="individual">👤 فردي</button><button type="button" data-t="commercial">🏢 تجاري</button></div></div>' +
      field('cuName', 'اسم العميل', 'autocomplete="off"', v('name'), true) + field('cuNameEn', 'الاسم بالإنجليزي', 'dir="ltr" autocomplete="off"', v('name_en')) + '</div></div>' +
      '<div class="cu-sec"><h4>🧾 البيانات الضريبية</h4><div class="cu-g">' +
      '<div><label>الرقم الضريبي <span class="cu-req" id="cuVatReq">* (إلزامي للعميل التجاري)</span></label><input id="cuVat" inputmode="numeric" maxlength="15" dir="ltr" placeholder="3XXXXXXXXXXXXX3" value="' + esc(v('vat_number')) + '"></div>' +
      field('cuCr', 'السجل التجاري', 'dir="ltr"', v('cr_number')) + '</div></div>' +
      '<div class="cu-sec"><h4>📞 الاتصال</h4><div class="cu-g">' + field('cuPhone', 'رقم الهاتف', 'inputmode="tel" dir="ltr"', v('phone')) + field('cuMobile', 'رقم الجوال', 'inputmode="tel" dir="ltr" placeholder="05XXXXXXXX"', v('mobile')) + field('cuEmail', 'البريد الإلكتروني', 'type="email" dir="ltr"', v('email')) + '</div></div>' +
      '<div class="cu-sec"><h4>📍 العنوان الوطني</h4><div class="cu-g">' + field('cuBld', 'رقم المبنى', 'inputmode="numeric" maxlength="4" placeholder="4 أرقام"', v('building_no')) + field('cuStreet', 'اسم الشارع', '', v('street')) + field('cuAdd', 'الرقم الفرعي', 'inputmode="numeric" maxlength="4" placeholder="4 أرقام"', v('additional_no')) +
      field('cuDist', 'الحي', '', v('district')) + field('cuCity', 'المدينة', '', v('city')) + field('cuPost', 'الرمز البريدي', 'inputmode="numeric" maxlength="5" placeholder="5 أرقام"', v('postal_code')) + field('cuShort', 'العنوان المختصر', 'dir="ltr" maxlength="8" placeholder="RRRD2929"', v('short_address')) + '</div></div>' +
      '<div class="cu-sec"><h4>💳 الائتمان والتسعير</h4><div class="cu-g">' + field('cuLimit', 'الحد الائتماني (0 = بلا حد)', 'type="number" min="0" step="0.01"', c ? c.credit_limit : 0) + field('cuTerms', 'المدة الائتمانية (أيام)', 'type="number" min="0"', c ? c.payment_terms_days : 0) +
      '<div><label>قائمة الأسعار <a href="#" id="cuPlMgr" style="font-size:11.5px;margin-inline-start:6px">⚙️ إدارة القوائم</a></label><select id="cuPl">' + plOptions(v('price_list_code')) + '</select></div>' +
      field('cuOpen', 'الرصيد الافتتاحي (موجب = مستحق على العميل)', 'type="number" step="0.01"', c ? c.opening_balance : 0) + field('cuOpenDt', 'تاريخ الرصيد الافتتاحي', 'type="date"', c ? c.opening_date : '') + field('cuNotes', 'ملاحظات', '', v('notes')) +
      (c ? '<div><label>الحالة</label><select id="cuActive"><option value="1"' + (c.is_active !== false ? ' selected' : '') + '>نشط</option><option value="0"' + (c.is_active === false ? ' selected' : '') + '>موقّف</option></select></div>' : '') + '</div></div>' +
      '<div class="cu-sec"><h4>👥 قوائم الاتصال (جهات الاتصال) <button type="button" class="btn secondary" id="cuAddCt" style="margin-inline-start:auto;padding:4px 12px">➕ إضافة جهة اتصال</button></h4><div id="cuCts"></div></div>' +
      '</div><div class="cu-ft"><button type="button" class="btn" id="cuSave">💾 حفظ العميل</button><button type="button" class="btn secondary" id="cuCancel">إلغاء</button><span class="cu-err" id="cuErr"></span></div></div>';
    document.body.appendChild(ov);
    drawContacts(); setType(state.type);
    var close = function () { ov.remove(); };
    $('cuX').onclick = $('cuCancel').onclick = close;
    document.querySelectorAll('#cuSeg button').forEach(function (b) { b.onclick = function () { setType(b.dataset.t); }; });
    $('cuAddCt').onclick = function () { contacts = readContacts(); contacts.push({ name: '', is_primary: !contacts.length }); drawContacts(); var l = document.querySelectorAll('#cuCts .cu-ct[data-i] input[data-f=name]'); if (l.length) l[l.length - 1].focus(); };
    $('cuCts').onclick = function (e) { var r = e.target.closest('[data-rm]'); if (!r) return; contacts = readContacts(); contacts.splice(+r.dataset.rm, 1); if (contacts.length && !contacts.some(function (k) { return k.is_primary; })) contacts[0].is_primary = true; drawContacts(); };
    $('cuPlMgr').onclick = function (e) { e.preventDefault(); var cur = $('cuPl').value; priceListManager(async function () { await loadPriceLists(); $('cuPl').innerHTML = plOptions(cur); }); };
    ['cuVat', 'cuPost', 'cuBld', 'cuAdd', 'cuMobile', 'cuPhone', 'cuCr'].forEach(function (id) { var e = $(id); e.addEventListener('blur', function () { e.value = A2E(e.value).trim(); }); });
    $('cuShort').addEventListener('blur', function () { this.value = this.value.toUpperCase().replace(/\s/g, ''); });
    $('cuSave').onclick = save;
    wireAi(); wireDup();
    setTimeout(function () { $('cuName').focus(); }, 40);
  }


  /* ---------- كشف التكرار ---------- */
  var dupTimer = null, dupForce = false;
  function dupPayload() {
    var g = function (id) { return A2E((($(id) || {}).value) || '').trim(); };
    return { name: g('cuName'), vat_number: g('cuVat'), mobile: g('cuMobile'), phone: g('cuPhone'), exclude_code: state.editCode || null };
  }
  async function checkDup(show) {
    var p = dupPayload(); var box = $('cuDup'); if (!box) return [];
    if (!p.name && !p.vat_number && !p.mobile && !p.phone) { box.innerHTML = ''; return []; }
    var r = []; try { r = await api('POST', '/api/customers/check-duplicates', p); } catch (e) { return []; }
    if (show !== false) {
      box.innerHTML = r.length ? '<div class="cu-sec" style="background:#fff8e6;border-color:#f0c36d"><h4>⚠️ يوجد عملاء مشابهون — هل هو نفس العميل؟</h4>' + r.map(function (x) {
        return '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:5px 0;border-top:1px solid #f3e2b3"><b>' + esc(x.name) + '</b><span style="color:#64748b;font-size:12px">' + esc(x.code) + (x.vat_number ? ' · ' + esc(x.vat_number) : '') + (x.mobile ? ' · ' + esc(x.mobile) : '') + '</span>' +
          x.reasons.map(function (t) { return '<span class="cu-bdg ' + (x.strong ? 'c' : 'i') + '" style="' + (x.strong ? 'background:#fde8e8;color:#b3261e' : '') + '">' + esc(t) + '</span>'; }).join('') +
          '<button type="button" class="btn secondary" style="margin-inline-start:auto;padding:3px 10px" data-opendup="' + esc(x.code) + '">فتح هذا العميل</button></div>';
      }).join('') + '</div>' : '';
      box.querySelectorAll('[data-opendup]').forEach(function (b) { b.onclick = function () { openForm(b.dataset.opendup); }; });
    }
    return r;
  }
  function wireDup() {
    ['cuName', 'cuVat', 'cuMobile', 'cuPhone'].forEach(function (id) {
      var e = $(id); if (!e) return;
      e.addEventListener('blur', function () { clearTimeout(dupTimer); dupTimer = setTimeout(function () { checkDup(true); }, 250); });
    });
    if (state.editCode) checkDup(true);
  }

  /* ---------- قراءة مستند بالذكاء الاصطناعي ---------- */
  function fileToPayload(file) {
    return new Promise(function (res, rej) {
      if (file.type === 'application/pdf') {
        if (file.size > 5 * 1024 * 1024) return rej(new Error('ملف PDF كبير (الحد 5 ميجا)'));
        var fr = new FileReader(); fr.onload = function () { res({ data: String(fr.result).split(',')[1], type: file.type }); }; fr.onerror = function () { rej(new Error('تعذّرت قراءة الملف')); }; fr.readAsDataURL(file); return;
      }
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var m = 1800, k = Math.min(1, m / Math.max(img.width, img.height)), cv = document.createElement('canvas');
        cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url); res({ data: cv.toDataURL('image/jpeg', 0.85).split(',')[1], type: 'image/jpeg' });
      };
      img.onerror = function () { rej(new Error('تعذّر فتح الصورة')); }; img.src = url;
    });
  }
  function wireAi() {
    var btn = $('cuAiBtn'), inp = $('cuAiFile'), msg = $('cuAiMsg'); if (!btn) return;
    btn.onclick = function () { inp.click(); };
    inp.onchange = async function () {
      var f = inp.files[0]; inp.value = ''; if (!f) return;
      msg.style.color = '#1d4a85'; msg.textContent = '⏳ جارٍ قراءة المستند…'; btn.disabled = true;
      try {
        var p = await fileToPayload(f);
        var r = await api('POST', '/api/ai/extract-customer-doc', { data_base64: p.data, media_type: p.type });
        if (!r.enabled) { msg.style.color = '#b3261e'; msg.textContent = r.message; btn.disabled = false; return; }
        var F = r.fields || {}, n = 0, set = function (id, v) { var e = $(id); if (e && v) { e.value = A2E(v); n++; e.style.background = '#eaffea'; } };
        set('cuName', F.name_ar); set('cuNameEn', F.name_en); set('cuVat', F.vat_number); set('cuCr', F.cr_number); set('cuBld', F.building_no); set('cuStreet', F.street);
        set('cuAdd', F.additional_no); set('cuDist', F.district); set('cuCity', F.city); set('cuPost', F.postal_code); set('cuShort', F.short_address);
        set('cuPhone', F.phone); set('cuMobile', F.mobile); set('cuEmail', F.email);
        if (F.vat_number) setType('commercial');
        msg.style.color = '#2e7d32'; msg.textContent = '✅ تمت تعبئة ' + n + ' حقل (باللون الأخضر) — راجعها قبل الحفظ، فقد تحتاج تصحيحاً.';
        checkDup(true);
      } catch (e) { msg.style.color = '#b3261e'; msg.textContent = e && e.message || String(e); }
      btn.disabled = false;
    };
  }

  async function save() {
    var er = $('cuErr'); er.textContent = '';
    var g = function (id) { return A2E(($(id) || {}).value || '').trim(); };
    var name = ($('cuName').value || '').trim(), vat = g('cuVat'), type = state.type;
    if (!name) { er.textContent = 'اسم العميل إلزامي'; $('cuName').focus(); return; }
    if (type === 'commercial' && !vat) { er.textContent = 'الرقم الضريبي إلزامي للعميل التجاري'; $('cuVat').focus(); return; }
    if (vat && !/^3\d{13}3$/.test(vat)) { er.textContent = 'الرقم الضريبي يجب أن يكون 15 رقماً يبدأ بـ 3 وينتهي بـ 3'; $('cuVat').focus(); return; }
    if (g('cuPost') && !/^\d{5}$/.test(g('cuPost'))) { er.textContent = 'الرمز البريدي 5 أرقام'; return; }
    if (g('cuBld') && !/^\d{4}$/.test(g('cuBld'))) { er.textContent = 'رقم المبنى 4 أرقام'; return; }
    if (g('cuAdd') && !/^\d{4}$/.test(g('cuAdd'))) { er.textContent = 'الرقم الفرعي 4 أرقام'; return; }
    var sa = g('cuShort').toUpperCase(); if (sa && !/^[A-Z]{4}\d{4}$/.test(sa)) { er.textContent = 'العنوان المختصر: 4 أحرف إنجليزية ثم 4 أرقام (مثل RRRD2929)'; return; }
    var cts = readContacts().filter(function (k) { return k.name || k.phone || k.mobile || k.email; });
    if (cts.some(function (k) { return !k.name; })) { er.textContent = 'أدخل اسم كل جهة اتصال'; return; }
    var p = {
      name: name, name_en: g('cuNameEn') || null, customer_type: type, vat_number: vat || null, cr_number: g('cuCr') || null,
      phone: g('cuPhone') || null, mobile: g('cuMobile') || null, email: g('cuEmail') || null,
      building_no: g('cuBld') || null, street: ($('cuStreet').value || '').trim() || null, additional_no: g('cuAdd') || null, district: ($('cuDist').value || '').trim() || null,
      city: ($('cuCity').value || '').trim() || null, postal_code: g('cuPost') || null, short_address: sa || null,
      credit_limit: parseFloat($('cuLimit').value) || 0, payment_terms_days: parseInt($('cuTerms').value) || 0, price_list_code: $('cuPl').value || null,
      opening_balance: parseFloat($('cuOpen').value) || 0, opening_date: $('cuOpenDt').value || null, notes: ($('cuNotes').value || '').trim() || null,
      contacts: cts
    };
    if (!state.editCode && !dupForce) {
      var dups = await checkDup(true), strong = dups.filter(function (x) { return x.strong; });
      if (strong.length && !confirm('يوجد عميل مطابق: «' + strong[0].name + '» (' + strong[0].reasons.join('، ') + ').\nهل تريد إنشاء عميل جديد رغم ذلك؟')) return;
    }
    var b = $('cuSave'); b.disabled = true;
    try {
      var r;
      if (state.editCode) { if ($('cuActive')) p.is_active = $('cuActive').value === '1'; r = await api('PUT', '/api/customers/' + encodeURIComponent(state.editCode), p); }
      else r = await api('POST', '/api/customers', p);
      $('cuOv').remove();
      await loadAll();
      if (window.showSavedBanner) showSavedBanner('تم حفظ العميل ' + (r && r.name || '') + ' (' + (r && r.code || '') + ')');
    } catch (e) { er.textContent = e && e.message || String(e); b.disabled = false; }
  }

  /* ---------- القائمة ---------- */
  var typeFilter = '';
  function renderList() {
    var body = $('custBody'); if (!body) return;
    var q = (($('custSearch') || {}).value || '').trim().toLowerCase();
    var data = Array.isArray(customers) ? customers.slice() : [];
    if (typeFilter) data = data.filter(function (c) { return (c.customer_type || 'individual') === typeFilter; });
    if (q) data = data.filter(function (c) { return [c.name, c.name_en, c.code, c.phone, c.mobile, c.vat_number, c.cr_number, c.city, c.email].some(function (x) { return String(x || '').toLowerCase().indexOf(q) >= 0; }) || (c.contacts || []).some(function (k) { return [k.name, k.mobile, k.phone].some(function (x) { return String(x || '').toLowerCase().indexOf(q) >= 0; }); }); });
    var plName = function (code) { var p = priceLists.find(function (x) { return x.code === code; }); return p ? p.name : code; };
    body.innerHTML = data.map(function (c) {
      var pc = (c.contacts || []).find(function (k) { return k.is_primary; }) || (c.contacts || [])[0];
      return '<tr><td>' + esc(c.code) + '</td><td><b>' + esc(c.name) + '</b>' + (c.name_en ? '<div style="font-size:11px;color:#64748b" dir="ltr">' + esc(c.name_en) + '</div>' : '') + '</td>' +
        '<td><span class="cu-bdg ' + (c.customer_type === 'commercial' ? 'c' : 'i') + '">' + (c.customer_type === 'commercial' ? 'تجاري' : 'فردي') + '</span></td>' +
        '<td dir="ltr" style="text-align:right">' + esc(c.vat_number || '—') + '</td><td>' + esc(c.mobile || c.phone || '—') + (pc ? '<div style="font-size:11px;color:#64748b">👤 ' + esc(pc.name) + '</div>' : '') + '</td>' +
        '<td>' + esc(c.city || '—') + '</td><td>' + (c.price_list_code ? '🏷️ ' + esc(plName(c.price_list_code)) : '—') + '</td>' +
        '<td>' + (c.payment_terms_days || 0) + ' يوم' + (c.credit_limit > 0 ? '<div style="font-size:11px;color:#64748b">حد: ' + money(c.credit_limit) + '</div>' : '') + '</td>' +
        '<td style="font-weight:700;color:' + (c.receivable_balance > 0 ? '#c62828' : '#2e7d32') + '">' + money(c.receivable_balance || 0) + '</td>' +
        '<td>' + (c.is_active === false ? '<span class="badge returned">موقّف</span>' : '<span class="badge posted">نشط</span>') + '</td>' +
        '<td style="text-align:center;white-space:nowrap"><button type="button" class="btn secondary" style="padding:4px 10px;font-size:12px" onclick="editCustomer(\'' + esc(c.code) + '\')">تعديل</button> <button type="button" class="btn secondary" style="padding:4px 10px;font-size:12px;border-color:#c62828;color:#c62828" onclick="deleteCustomer(\'' + esc(c.code) + '\')">حذف</button></td></tr>';
    }).join('');
    var empty = $('custEmpty'); if (empty) empty.style.display = data.length ? 'none' : 'block';
    var cnt = $('custSavedCount'); if (cnt) cnt.textContent = (customers || []).length + ' عميل' + (data.length !== (customers || []).length ? ' — المعروض ' + data.length : '');
  }

  function patchList() {
    var th = document.querySelector('#panel-customers table.po-list-table thead tr');
    if (th && !th.dataset.cu) { th.dataset.cu = 1; th.innerHTML = '<th>الكود</th><th>العميل</th><th>النوع</th><th>الرقم الضريبي</th><th>الجوال / جهة الاتصال</th><th>المدينة</th><th>قائمة الأسعار</th><th>الائتمان</th><th>الرصيد المستحق</th><th>الحالة</th><th style="text-align:center">الإجراءات</th>'; }
    var s = $('custSearch'); if (s && !s.dataset.cu) { s.dataset.cu = 1; s.placeholder = 'بحث بالاسم أو الكود أو الرقم الضريبي أو الجوال أو المدينة'; s.style.minWidth = '280px'; }
    if (s && !$('custTypeFilter')) {
      var f = document.createElement('select'); f.id = 'custTypeFilter'; f.className = 'cu-filter'; f.innerHTML = '<option value="">كل الأنواع</option><option value="individual">فردي</option><option value="commercial">تجاري</option>';
      f.onchange = function () { typeFilter = f.value; renderList(); }; s.before(f);
    }
    var act = document.querySelector('#panel-customers .po-actions');
    if (act && !$('cuPlBtn')) { var b = document.createElement('button'); b.className = 'btn secondary'; b.id = 'cuPlBtn'; b.textContent = '🏷️ قوائم الأسعار'; b.onclick = function () { priceListManager(renderList); }; act.insertBefore(b, act.firstChild); }
    var oldBox = $('custNewFormBox'); if (oldBox) oldBox.remove();
  }

  /* ---------- تطبيق قائمة أسعار العميل في فاتورة المبيعات ---------- */
  function unitFactor(it, unit) { try { return getItemUnitFactor(it, unit) || 1; } catch (e) { return 1; } }
  async function applyListToLine(l, customerCode) {
    var c = (customers || []).find(function (x) { return x.code === customerCode; });
    if (!c || !c.price_list_code || !l.itemCode) return false;
    var m = plItems[c.price_list_code] || await loadListItems(c.price_list_code);
    var it = (items || []).find(function (i) { return i.code === l.itemCode; });
    if (!it || m[l.itemCode] == null) return false;
    l.price = Math.round(m[l.itemCode] * unitFactor(it, l.unit) * 10000) / 10000; l.__pl = true; return true;
  }
  function patchSales() {
    var prev = window.onSiLineChange;
    if (typeof prev === 'function' && !prev.__cu) {
      var w = function (id, field, value) {
        var r = prev.apply(this, arguments);
        if (field === 'itemCode' && value) {
          var l = (siLines || []).find(function (x) { return x.id === id; }), cc = ($('siCustomer') || {}).value;
          if (l && cc) applyListToLine(l, cc).then(function (ok) { if (ok) renderSiLines(); });
        }
        return r;
      };
      w.__cu = true; window.onSiLineChange = w; try { onSiLineChange = w; } catch (e) { }
    }
    var pc = window.onSiCustomerChange;
    if (typeof pc === 'function' && !pc.__cu) {
      var w2 = function () {
        var r = pc.apply(this, arguments);
        var cc = ($('siCustomer') || {}).value, c = (customers || []).find(function (x) { return x.code === cc; });
        if (c && c.price_list_code && (siLines || []).some(function (l) { return l.itemCode; })) {
          Promise.all(siLines.map(function (l) { return applyListToLine(l, cc); })).then(function (rs) { if (rs.some(Boolean)) { renderSiLines(); if (window.showSavedBanner) showSavedBanner('طُبّقت قائمة أسعار العميل على الأسطر'); } });
        }
        return r;
      };
      w2.__cu = true; window.onSiCustomerChange = w2; try { onSiCustomerChange = w2; } catch (e) { }
    }
  }

  /* ---------- ربط الدوال العامة ---------- */
  window.toggleCustomerNewForm = function (open) { if (open === false) { var o = $('cuOv'); if (o) o.remove(); return; } openForm(''); };
  window.editCustomer = function (code) { openForm(code); };
  window.submitCustomer = save;
  window.renderCustomers = renderList;
  try { toggleCustomerNewForm = window.toggleCustomerNewForm; editCustomer = window.editCustomer; submitCustomer = save; renderCustomers = renderList; } catch (e) { }

  function init() { css(); patchList(); patchSales(); if (!priceLists.length) loadPriceLists().then(function () { renderList(); }); renderList(); }
  window.CustomersExt = { openForm: openForm, priceListManager: priceListManager, applyListToLine: applyListToLine, loadPriceLists: loadPriceLists };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  setTimeout(init, 1000); setTimeout(init, 3000); document.addEventListener('erp:loaded', init);
})();
