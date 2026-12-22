/* v87 — إضافة سريعة من داخل الشاشات: ماركة جديدة (من حقل الماركة)، ومنتج جديد (من شاشة الفاتورة) بنفس نموذج شاشة المنتجات. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var norm = function (s) { return (window.LB && LB.norm) ? LB.norm(s).replace(/\s+/g, ' ').trim() : String(s || '').trim().toLowerCase(); };

  function css() {
    if ($('qaCss')) return;
    var s = document.createElement('style'); s.id = 'qaCss';
    s.textContent = '.qa-ov{position:fixed;inset:0;background:rgba(15,25,40,.5);z-index:9500;display:flex;align-items:flex-start;justify-content:center;padding:5vh 12px;overflow:auto;direction:rtl}' +
      '.qa-box{background:#fff;border-radius:16px;width:100%;max-width:420px;box-shadow:0 24px 60px rgba(0,0,0,.3);overflow:hidden}' +
      '.qa-hd{display:flex;align-items:center;gap:10px;padding:13px 18px;background:#0f2744;color:#fff}.qa-hd h3{margin:0;font-size:15px;flex:1}' +
      '.qa-hd button{background:rgba(255,255,255,.12);color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:9px;padding:5px 11px;font:inherit;cursor:pointer}' +
      '.qa-bd{padding:16px 18px}.qa-bd label{display:block;font-size:12px;color:#64748b;margin-bottom:4px}.qa-bd input{width:100%;box-sizing:border-box;height:40px;border:1px solid #cbd5e1;border-radius:9px;padding:0 10px;font:inherit}' +
      '.qa-err{color:#b3261e;font-size:12.5px;min-height:18px;margin-top:6px}.qa-ft{display:flex;gap:8px;margin-top:12px}' +
      /* نموذج المنتج داخل نافذة */
      '.qa-prod{max-width:1100px}.qa-prod .qa-bd{padding:12px 14px;max-height:80vh;overflow:auto}.qa-prod #itemFormBox{margin:0!important;box-shadow:none!important;border:0!important}';
    document.head.appendChild(s);
  }

  /* ---------- ماركة جديدة ---------- */
  function brandQuickAdd(name, done) {
    css();
    var ov = document.createElement('div'); ov.className = 'qa-ov'; ov.id = 'qaBrand';
    ov.innerHTML = '<div class="qa-box"><div class="qa-hd"><h3>🏷️ إضافة ماركة جديدة</h3><button type="button" id="qaBX">✕</button></div><div class="qa-bd"><label>اسم الماركة *</label><input id="qaBName" autocomplete="off" value="' + esc(name || '') + '"><div class="qa-err" id="qaBErr"></div><div class="qa-ft"><button type="button" class="btn" id="qaBSave">💾 حفظ واختيار</button><button type="button" class="btn secondary" id="qaBCancel">إلغاء</button></div></div></div>';
    document.body.appendChild(ov);
    var close = function () { ov.remove(); };
    $('qaBX').onclick = $('qaBCancel').onclick = close;
    var save = async function () {
      var nm = $('qaBName').value.trim(), er = $('qaBErr'); er.textContent = '';
      if (!nm) { er.textContent = 'اكتب اسم الماركة'; return; }
      var list = (typeof brands !== 'undefined' && brands) || [];
      var dup = list.find(function (b) { return norm(b.name_ar) === norm(nm); });
      if (dup) { close(); if (done) done(dup.code, dup); return; }                   // موجودة بنفس الاسم: نختارها فقط
      try {
        var code = (typeof slugifyBrandCode === 'function') ? slugifyBrandCode(nm) : ('BRD-' + Date.now());
        var b = await api('POST', '/api/brands', { code: code, name_ar: nm });
        if (typeof brands !== 'undefined' && brands) brands.push(b);
        if (typeof populateProductBrandDropdowns === 'function') populateProductBrandDropdowns(b.code);
        if (typeof refreshBrandDropdown === 'function') refreshBrandDropdown();
        close(); if (done) done(b.code, b);
        if (typeof loadAll === 'function') loadAll();
      } catch (e) { er.textContent = 'تعذر الحفظ: ' + (e && e.message || e); }
    };
    $('qaBSave').onclick = save;
    $('qaBName').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); save(); } else if (e.key === 'Escape') close(); });
    setTimeout(function () { var i = $('qaBName'); i.focus(); i.select(); }, 30);
  }

  function enhanceBrand() {
    var sel = $('itemBrand'); if (!sel || sel.__ss || !window.SmartSelect) return;
    SmartSelect.enhance(sel, {
      placeholder: 'ابحث عن ماركة… أو اكتب اسماً جديداً لإضافته', alwaysActions: true,
      actions: [{ label: function (q) { return q ? '➕ إضافة «' + q + '» كماركة جديدة' : '➕ إضافة ماركة جديدة…'; }, run: function (q, h) { brandQuickAdd(q, function (code) { h.select(code); }); } }]
    });
  }

  /* ---------- إلزام سعر البيع (الوحدة الأساسية + الأعلى) عند إضافة منتج جديد ---------- */
  function priceCheck() {
    var editing = ($('itemEditCode') || {}).value; if (editing) return '';
    var unitSel = $('itemUnit'); if (!unitSel || !unitSel.value) return '';
    var tpl = null; try { tpl = findUnitTemplateByValue(unitSel.value); } catch (e) { }
    var base = tpl ? String(tpl.base || tpl.name || '') : '';
    var bad = [], msg = [];
    var bp = $('itemPrice'); if (bp && !(parseFloat(String(bp.value).replace(/,/g, '')) > 0)) { bad.push(bp); msg.push('سعر بيع الوحدة الأساسية' + (base ? ' (' + base + ')' : '')); }
    var ins = document.querySelectorAll('#unitSalePricesBox .unit-sale-price-input');
    if (ins.length) {
      var top = ins[ins.length - 1];                       // الوحدة الأعلى = آخر مستوى في القالب
      if (!(parseFloat(String(top.value).replace(/,/g, '')) > 0)) { bad.push(top); msg.push('سعر بيع الوحدة الأعلى (' + (top.getAttribute('data-unit') || '') + ')'); }
    }
    document.querySelectorAll('#itemFormBox .qa-bad').forEach(function (e) { e.classList.remove('qa-bad'); });
    bad.forEach(function (e) { e.classList.add('qa-bad'); e.style.outline = '2px solid #d93025'; e.addEventListener('input', function f() { e.style.outline = ''; e.classList.remove('qa-bad'); e.removeEventListener('input', f); }); });
    if (bad.length) { try { bad[0].focus(); bad[0].scrollIntoView({ block: 'center' }); } catch (e) { } }
    return msg.length ? 'حقول إلزامية: ' + msg.join(' + ') : '';
  }
  function wrapSubmit() {
    var prev = window.submitItem; if (typeof prev !== 'function' || prev.__qaWrapped) return;
    var w = async function () {
      var m = priceCheck();
      if (m) { var er = $('itemErr'); if (er) er.textContent = m; return; }
      return prev.apply(this, arguments);
    };
    w.__qaWrapped = true; window.submitItem = w; try { submitItem = w; } catch (e) { }
  }
  /* ---------- منتج جديد من شاشة الفاتورة: نفس نموذج شاشة المنتجات داخل نافذة ---------- */
  var prodBusy = false;
  function productQuickAdd(opts) {
    opts = opts || {};
    var form = $('itemFormBox'); if (!form || prodBusy) return;
    prodBusy = true; css();
    var before = {}; ((typeof items !== 'undefined' && items) || []).forEach(function (i) { before[i.code] = 1; });
    var holder = document.createComment('qa-item-form'); form.parentNode.insertBefore(holder, form);
    var ov = document.createElement('div'); ov.className = 'qa-ov'; ov.id = 'qaProd';
    ov.innerHTML = '<div class="qa-box qa-prod"><div class="qa-hd"><h3>➕ إضافة منتج جديد — ثم يُضاف تلقائياً لسطور الفاتورة</h3><button type="button" id="qaPX">✕ إغلاق</button></div><div class="qa-bd"></div></div>';
    document.body.appendChild(ov);
    ov.querySelector('.qa-bd').appendChild(form);
    if (typeof openNewItem === 'function') openNewItem();
    form.style.display = 'block';
    var nm = String(opts.name || '').trim();
    if (nm) {
      var digits = /^[0-9]{6,}$/.test(nm.replace(/\s/g, ''));
      var el = $(digits ? 'itemBarcode' : 'itemName'); if (el) { el.value = nm; el.dispatchEvent(new Event('input', { bubbles: true })); }
    }
    var done = false, mo = null;
    function finish(created) {
      if (done) return; done = true;
      try { mo && mo.disconnect(); } catch (e) { }
      if (holder.parentNode) holder.parentNode.insertBefore(form, holder);
      holder.remove(); ov.remove(); form.style.display = 'none'; prodBusy = false;
      document.removeEventListener('keydown', onKey, true);
      if (opts.onDone) opts.onDone(created || null);
    }
    function newItem() {
      var list = (typeof items !== 'undefined' && items) || [];
      return list.find(function (i) { return !before[i.code]; }) || null;
    }
    function check() {
      if (form.style.display !== 'none') return;
      // أُغلق النموذج: نجاح الحفظ (ظهر صنف جديد) أو إلغاء
      var tries = 0;
      (function wait() { var it = newItem(); if (it || ++tries > 20) finish(it); else setTimeout(wait, 150); })();
    }
    mo = new MutationObserver(check); mo.observe(form, { attributes: true, attributeFilter: ['style'] });
    function cancel() { try { if (typeof cancelItemEdit === 'function') cancelItemEdit(); } catch (e) { } finish(newItem()); }
    function onKey(e) { if (e.key === 'Escape' && !document.querySelector('#qaBrand')) { e.stopPropagation(); cancel(); } }
    document.addEventListener('keydown', onKey, true);
    $('qaPX').onclick = cancel;
    var cb = $('itemCancelBtn'); if (cb) cb.style.display = 'inline-block';
    setTimeout(function () { var f = $('itemName'); if (f && !nm) f.focus(); else { var p = $('itemPrice'); if (p) p.focus(); } }, 50);
  }

  window.QuickAdd = { brand: brandQuickAdd, product: productQuickAdd, css: css, priceCheck: priceCheck };
  wrapSubmit(); setTimeout(wrapSubmit, 1500);
  var tries = 0;
  (function wait() { enhanceBrand(); if (!($('itemBrand') && $('itemBrand').__ss) && tries++ < 40) setTimeout(wait, 500); })();
})();
