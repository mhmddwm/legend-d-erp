/* v103 — الحفظ والإرسال + ذكاء الفاتورة
   • «بعد الحفظ»: بدون إجراء / طباعة / تحميل PDF / واتساب / إيميل / مشاركة — ويُحفظ اختيارك.
   • زر «📤 إرسال» في قائمة ⋮ ونافذة العرض لأي فاتورة سابقة.
   • ✨ مسودة من نص حر (Claude إن فُعّل المفتاح وإلا مطابقة محلية).
   • 🧠 تنبيهات ذكية قبل الحفظ (حد ائتماني، متأخرات، تكرار، سعر أقل من الأدنى/التكلفة، سعر شاذ). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (n) { return (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var LSK = 'si_after_action', ACTIONS = [['none', 'بدون إجراء'], ['print', '🖨️ طباعة'], ['pdf', '⬇️ تحميل PDF'], ['whatsapp', '🟢 واتساب'], ['email', '✉️ إيميل'], ['share', '📤 مشاركة']];
  var lastWarn = [], warnTimer = null, mailEnabled = null;

  function css() {
    if ($('shCss')) return; var s = document.createElement('style'); s.id = 'shCss';
    s.textContent = '#siAfterWrap{display:inline-flex;align-items:center;gap:6px;margin-inline-start:10px;font-size:13px;color:#475569}#siAfterWrap select{height:34px;border:1px solid #cbd5e1;border-radius:8px;padding:0 6px;font:inherit}' +
      '#siWarn{margin-top:10px;display:none}#siWarn .w{padding:6px 10px;border-radius:8px;margin-bottom:5px;font-size:13px;border:1px solid}#siWarn .w.danger{background:#fdecec;border-color:#f3b1b1;color:#9b1c1c}#siWarn .w.warn{background:#fff7e0;border-color:#f0d58a;color:#7a5a00}#siWarn .w.info{background:#eef4ff;border-color:#c5d6f5;color:#1d4a85}' +
      '.sh-mod{position:fixed;inset:0;background:rgba(15,39,68,.55);z-index:9999;display:flex;align-items:center;justify-content:center}.sh-bx{background:#fff;border-radius:12px;width:min(460px,94vw);padding:16px 18px}.sh-bx h3{margin:0 0 10px}.sh-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}.sh-grid button{padding:12px 8px;font-size:14px}' +
      '.sh-ai textarea{width:100%;min-height:90px;padding:8px;border:1px solid #cbd5e1;border-radius:8px;font:inherit}.sh-st{margin-top:8px;font-size:13px;min-height:18px}';
    document.head.appendChild(s);
  }
  function modal(html) { css(); var m = document.createElement('div'); m.className = 'sh-mod'; m.innerHTML = '<div class="sh-bx">' + html + '</div>'; m.addEventListener('click', function (e) { if (e.target === m) m.remove(); }); document.body.appendChild(m); return m; }
  function toast(msg, bad) { var t = document.createElement('div'); t.textContent = msg; t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:' + (bad ? '#9b1c1c' : '#0f2744') + ';color:#fff;padding:10px 18px;border-radius:10px;z-index:10000;font-size:14px;max-width:90vw'; document.body.appendChild(t); setTimeout(function () { t.remove(); }, 4200); }
  var findInv = function (n) { return (typeof salesInvoices !== 'undefined' ? salesInvoices : []).find(function (i) { return i.inv_number === n; }); };
  var custOf = function (code) { return (typeof customers !== 'undefined' ? customers : []).find(function (c) { return c.code === code; }) || {}; };

  /* ---------- PDF ---------- */
  function loadLib() {
    if (window.html2pdf) return Promise.resolve(true);
    return new Promise(function (res) { var s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/html2pdf.js@0.10.1/dist/html2pdf.bundle.min.js'; s.onload = function () { res(!!window.html2pdf); }; s.onerror = function () { res(false); }; document.head.appendChild(s); });
  }
  async function invoiceHtml(num) {
    await api('GET', '/api/app-settings/print-templates').then(function (x) { PrintEngine.store.templates = x.templates || []; PrintEngine.store.loaded = true; }).catch(function () { });
    var model = await PrintEngine.fetchModel('sales_invoice', num), co = await PrintEngine.company(), d = PrintEngine.pickDefault('sales_invoice');
    var cfg = PrintEngine.mergeCfg('sales_invoice', d ? d.cfg : PrintEngine.defaultCfg('sales_invoice'));
    var w = (PrintEngine.PAPER[(cfg.paper || {}).size || 'a4'] || { w: 210 }).w;
    return { html: PrintEngine.render(model, cfg, co), widthMm: w, model: model };
  }
  async function pdfBlob(num) {
    if (!(await loadLib())) throw new Error('تعذّر تحميل مكتبة PDF (تحقق من الاتصال) — استخدم «طباعة» ثم «حفظ كـ PDF»');
    var r = await invoiceHtml(num), fr = document.createElement('iframe');
    fr.style.cssText = 'position:fixed;left:-99999px;top:0;width:' + Math.round(r.widthMm * 3.78 + 30) + 'px;height:1400px;border:0'; document.body.appendChild(fr);
    try {
      await new Promise(function (res) { fr.onload = res; fr.srcdoc = r.html; });
      await new Promise(function (res) { setTimeout(res, 500); });
      var body = fr.contentDocument.body;
      var blob = await window.html2pdf().set({ margin: 0, image: { type: 'jpeg', quality: 0.95 }, html2canvas: { scale: 2, useCORS: true }, jsPDF: { unit: 'mm', format: r.widthMm > 100 ? 'a4' : [r.widthMm, 297], orientation: 'portrait' } }).from(body).outputPdf('blob');
      return blob;
    } finally { fr.remove(); }
  }
  function download(blob, name) { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500); }
  function b64(blob) { return new Promise(function (res, rej) { var f = new FileReader(); f.onload = function () { res(String(f.result).split(',')[1]); }; f.onerror = rej; f.readAsDataURL(blob); }); }
  function waNumber(raw) {
    var d = String(raw || '').replace(/[٠-٩]/g, function (x) { return String(x.charCodeAt(0) - 1632); }).replace(/\D/g, '');
    if (d.indexOf('00') === 0) d = d.slice(2); else if (d.length === 10 && d[0] === '0') d = '966' + d.slice(1); else if (d.length === 9 && d[0] === '5') d = '966' + d;
    return d;
  }
  function msgText(inv, co) {
    var c = custOf(inv.customer_code); co = co || '';
    return 'السلام عليكم ' + (c.name || '') + '،\nنرفق لكم فاتورة رقم ' + inv.inv_number + ' بتاريخ ' + inv.inv_date + '\nالإجمالي: ' + money(inv.total) + ' ريال' + (co ? '\n' + co : '') + '\nشكراً لتعاملكم معنا.';
  }

  /* ---------- الإجراءات ---------- */
  async function act(kind, num) {
    var inv = findInv(num); if (!inv) { toast('تعذّر العثور على الفاتورة', true); return; }
    try {
      if (kind === 'none') return;
      if (kind === 'print') return PrintEngine.print('sales_invoice', num);
      var blob = await pdfBlob(num), fname = num.replace(/[^A-Za-z0-9._-]/g, '_') + '.pdf', file = null;
      try { file = new File([blob], fname, { type: 'application/pdf' }); } catch (e) { }
      var c = custOf(inv.customer_code), coName = ''; try { coName = ((await CompanyProfile.get()) || {}).name_ar || ''; } catch (e) { } var text = msgText(inv, coName);
      if (kind === 'pdf') { download(blob, fname); toast('تم تحميل الفاتورة PDF'); return; }
      if (kind === 'share') {
        if (file && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'فاتورة ' + num, text: text }); return; }
        download(blob, fname); try { await navigator.clipboard.writeText(text); } catch (e) { } toast('نُزِّل الملف ونُسخ نص الرسالة — أرفقه في التطبيق الذي تريده'); return;
      }
      if (kind === 'whatsapp') {
        var no = waNumber(c.mobile || c.phone);
        if (!no) { no = waNumber(prompt('لا يوجد رقم جوال للعميل. أدخل الرقم (مثال 05xxxxxxxx):', '') || ''); if (!no) return; }
        if (file && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text: text }); return; }
        download(blob, fname); window.open('https://wa.me/' + no + '?text=' + encodeURIComponent(text + '\n(الفاتورة PDF مرفقة)'), '_blank'); toast('نُزِّل ملف PDF — أرفقه في محادثة واتساب المفتوحة'); return;
      }
      if (kind === 'email') {
        var to = prompt('إرسال الفاتورة إلى الإيميل:', c.email || ''); if (!to) return; to = to.trim();
        if (mailEnabled === null) { try { mailEnabled = (await api('GET', '/api/sales-smart/email-status')).enabled; } catch (e) { mailEnabled = false; } }
        var subject = 'فاتورة مبيعات رقم ' + num;
        if (mailEnabled) { await api('POST', '/api/sales-smart/send-email', { to: to, subject: subject, body: text, filename: fname, pdf_base64: await b64(blob), inv_number: num }); toast('✅ تم إرسال الفاتورة إلى ' + to); return; }
        download(blob, fname); window.location.href = 'mailto:' + encodeURIComponent(to) + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(text + '\n\n(أرفق ملف الفاتورة PDF الذي نُزِّل على جهازك)'); toast('نُزِّل ملف PDF — أرفقه برسالة الإيميل'); return;
      }
    } catch (e) { if (e && e.name === 'AbortError') return; toast(e.message || 'تعذّر تنفيذ الإجراء', true); }
  }
  function openShare(num) {
    var m = modal('<h3>📤 إرسال الفاتورة ' + esc(num) + '</h3><div class="sh-grid">' + ACTIONS.filter(function (a) { return a[0] !== 'none'; }).map(function (a) { return '<button class="btn secondary" data-a="' + a[0] + '">' + a[1] + '</button>'; }).join('') + '</div><div class="sh-st" style="color:#64748b">واتساب/إيميل: يُرفق ملف PDF للفاتورة. الإرسال المباشر بالإيميل يتطلب ضبط RESEND_API_KEY على الخادم، وإلا يُفتح برنامج البريد.</div><div style="margin-top:10px;text-align:left"><button class="btn secondary" id="shX">إغلاق</button></div>');
    m.querySelector('#shX').onclick = function () { m.remove(); };
    m.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-a]'); if (b) { m.remove(); act(b.dataset.a, num); } });
  }

  /* ---------- بعد الحفظ ---------- */
  function injectAfter() {
    css(); var submit = document.querySelector('#siNewFormBox button[onclick="submitSalesInvoice()"]');
    if (submit && !$('siAfterWrap')) {
      var w = document.createElement('span'); w.id = 'siAfterWrap'; var cur = 'none'; try { cur = localStorage.getItem(LSK) || 'none'; } catch (e) { }
      w.innerHTML = 'بعد الحفظ: <select id="siAfter">' + ACTIONS.map(function (a) { return '<option value="' + a[0] + '"' + (a[0] === cur ? ' selected' : '') + '>' + a[1] + '</option>'; }).join('') + '</select>';
      var anchor = $('siPrevBtn') || submit; anchor.after(w); $('siAfter').onchange = function () { try { localStorage.setItem(LSK, this.value); } catch (e) { } };
      var ai = document.createElement('button'); ai.type = 'button'; ai.className = 'btn secondary'; ai.id = 'siAiBtn'; ai.textContent = '✨ مسودة من نص'; ai.style.marginInlineStart = '8px'; ai.onclick = aiDraft; w.after(ai);
    }
    if (!$('siWarn')) { var tb = document.querySelector('#siNewFormBox .totals-box'); if (tb) { var d = document.createElement('div'); d.id = 'siWarn'; (($('siAdvBox') || tb).nextSibling ? ($('siAdvBox') || tb).parentNode.insertBefore(d, ($('siAdvBox') || tb).nextSibling) : tb.parentNode.appendChild(d)); } }
  }

  /* ---------- التنبيهات الذكية ---------- */
  function scheduleWarn() { clearTimeout(warnTimer); warnTimer = setTimeout(runWarn, 700); }
  async function runWarn() {
    var box = $('siWarn'); if (!box) return; var cu = ($('siCustomer') || {}).value;
    if (!cu || ($('siNewFormBox') || {}).style && $('siNewFormBox').style.display === 'none') { box.style.display = 'none'; lastWarn = []; return; }
    var lines = [], L = (typeof siLines !== 'undefined' ? siLines : []);
    L.forEach(function (l) { if (!l.itemCode || !(l.qty > 0)) return; var it = (items || []).find(function (i) { return i.code === l.itemCode; }), f = (it && typeof getItemUnitFactor === 'function' ? getItemUnitFactor(it, l.unit) : 1) || 1; lines.push({ item_code: l.itemCode, qty: l.qty * f, unit_price: (window.SalesDisc && SalesDisc.on() ? SalesDisc.netOf(l) / (l.qty || 1) : l.price) / f }); });
    var total = Number(String(($('siTotal') || {}).textContent).replace(/[^\d.\-]/g, '')) || 0;
    try {
      var r = await api('POST', '/api/sales-smart/check', { customer_code: cu, inv_date: ($('siDate') || {}).value || null, total: total, editing: window.__siEditing || null, lines: lines });
      lastWarn = r.warnings || [];
    } catch (e) { lastWarn = []; }
    box.innerHTML = lastWarn.map(function (w) { return '<div class="w ' + w.level + '">' + (w.level === 'danger' ? '⛔ ' : (w.level === 'warn' ? '⚠️ ' : 'ℹ️ ')) + esc(w.text) + '</div>'; }).join('');
    box.style.display = lastWarn.length ? 'block' : 'none';
  }

  /* ---------- مسودة بالذكاء الاصطناعي ---------- */
  function aiDraft() {
    var m = modal('<div class="sh-ai"><h3>✨ مسودة فاتورة من نص حر</h3><p style="margin:0 0 8px;color:#64748b;font-size:13px">اكتب أو الصق طلب العميل بلغتك، مثال: «لمؤسسة عرب تست ٢ كرتون زيت و ١ فلتر، وأجور تركيب ١٠٠ ريال».</p><textarea id="shAiTxt" placeholder="اكتب هنا…"></textarea><div class="sh-st" id="shAiSt"></div><div style="margin-top:10px;display:flex;gap:8px"><button class="btn" id="shAiGo">✨ تحليل وتعبئة</button><button class="btn secondary" id="shAiX">إغلاق</button></div></div>');
    m.querySelector('#shAiX').onclick = function () { m.remove(); };
    m.querySelector('#shAiGo').onclick = async function () {
      var st = m.querySelector('#shAiSt'); st.textContent = 'جارٍ التحليل…';
      try { var r = await api('POST', '/api/sales-smart/draft', { text: m.querySelector('#shAiTxt').value }); applyDraft(r); m.remove(); toast((r.engine === 'ai' ? '✨ تمت التعبئة بالذكاء الاصطناعي' : 'تمت التعبئة بمطابقة محلية') + ' — راجع البيانات قبل الحفظ'); }
      catch (e) { st.style.color = '#b42318'; st.textContent = e.message || 'تعذّر التحليل'; }
    };
  }
  function applyDraft(r) {
    if (r.customer_code && $('siCustomer')) { $('siCustomer').value = r.customer_code; $('siCustomer').dispatchEvent(new Event('change', { bubbles: true })); }
    if (!(r.lines || []).length && !(r.free_lines || []).length && !r.customer_code) throw new Error('لم أتعرّف على عميل أو أصناف في النص — اكتب أسماء الأصناف كما هي في النظام');
    var fresh = (typeof siLines !== 'undefined') && siLines.length === 1 && !siLines[0].itemCode && !siLines[0].free;
    if (fresh) siLines.length = 0;
    (r.lines || []).forEach(function (x) {
      addSiLine(); var id = siLines[siLines.length - 1].id; onSiLineChange(id, 'itemCode', x.item_code);
      var it = (items || []).find(function (i) { return i.code === x.item_code; });
      if (x.unit && it && typeof getTemplateUnitsForItem === 'function') { var u = getTemplateUnitsForItem(it).find(function (z) { return String(z.value).indexOf(x.unit) >= 0 || String(x.unit).indexOf(z.value) >= 0; }); if (u) onSiLineChange(id, 'unit', u.value); }
      onSiLineChange(id, 'qty', String(x.qty)); if (x.price) onSiLineChange(id, 'price', String(x.price));
    });
    (r.free_lines || []).forEach(function (x) { addSiFreeLine(); var id = siLines[siLines.length - 1].id; onSiLineChange(id, 'description', x.description); onSiLineChange(id, 'qty', String(x.qty || 1)); onSiLineChange(id, 'price', String(x.price || 0)); });
    if (!siLines.length) addSiLine(); else renderSiLines();
    if (r.notes && $('siNotes') && !$('siNotes').value) $('siNotes').value = r.notes;
  }

  /* ---------- ربط ---------- */
  function wrap() {
    injectAfter();
    var sb = window.submitSalesInvoice;
    if (typeof sb === 'function' && !sb.__sh) {
      var w = async function () {
        var self = this, args = arguments, editing = !!window.__siEditing, before = new Set((typeof salesInvoices !== 'undefined' ? salesInvoices : []).map(function (i) { return i.inv_number; }));
        var dg = lastWarn.filter(function (x) { return x.level === 'danger'; });
        if (dg.length && !window.confirm('⛔ تنبيهات مهمة:\n\n' + dg.map(function (x) { return '• ' + x.text; }).join('\n') + '\n\nهل تريد المتابعة والحفظ؟')) return;
        var kind = ($('siAfter') || {}).value || 'none', r = await sb.apply(self, args);
        try { if (!editing && kind !== 'none') { var n = (typeof salesInvoices !== 'undefined' ? salesInvoices : []).find(function (i) { return !before.has(i.inv_number); }); if (n) setTimeout(function () { act(kind, n.inv_number); }, 300); } } catch (e) { }
        return r;
      };
      w.__sh = true; window.submitSalesInvoice = w; try { submitSalesInvoice = w; } catch (e) { }
    }
    var rc = window.recalcSiTotals;
    if (typeof rc === 'function' && !rc.__sh && !window.__shrc) { window.__shrc = true; var w2 = function () { var r = rc.apply(this, arguments); scheduleWarn(); return r; }; w2.__sh = true; window.recalcSiTotals = w2; try { recalcSiTotals = w2; } catch (e) { } }
    var t = window.toggleSalesInvoiceNewForm;
    if (typeof t === 'function' && !t.__sh) { var w3 = function () { var r = t.apply(this, arguments); setTimeout(function () { injectAfter(); scheduleWarn(); }, 120); return r; }; w3.__sh = true; window.toggleSalesInvoiceNewForm = w3; try { toggleSalesInvoiceNewForm = w3; } catch (e) { } }
    var mr = window.siMenuRun;
    if (typeof mr === 'function' && !mr.__sh) { var w4 = function (a) { if (a === 'share') { var n = (typeof siMenuCurrentInv !== 'undefined') ? siMenuCurrentInv : null; try { closeSiActionsMenu(); } catch (e) { } if (n) openShare(n); return; } return mr.apply(this, arguments); }; w4.__sh = true; window.siMenuRun = w4; try { siMenuRun = w4; } catch (e) { } }
  }
  document.addEventListener('change', function (e) { if (e.target && (e.target.id === 'siCustomer' || e.target.id === 'siDate')) scheduleWarn(); });
  /* زر الإرسال داخل نافذة العرض */
  new MutationObserver(function () {
    var dlg = $('siViewDialog'); if (!dlg || dlg.dataset.sh) return; var head = dlg.querySelector('.rfq-section-head'); if (!head) return; dlg.dataset.sh = '1';
    var num = dlg.dataset.inv; if (!num) return; var b = document.createElement('button'); b.className = 'btn secondary'; b.textContent = '📤 إرسال'; b.onclick = function () { openShare(num); }; head.insertBefore(b, head.lastElementChild);
  }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('erp:loaded', function () { setTimeout(wrap, 150); });
  if (document.readyState !== 'loading') setTimeout(wrap, 500); else document.addEventListener('DOMContentLoaded', function () { setTimeout(wrap, 500); });
  window.SalesShare = { act: act, open: openShare, applyDraft: applyDraft, warnings: function () { return lastWarn.slice(); }, pdfBlob: pdfBlob, waNumber: waNumber };
})();
