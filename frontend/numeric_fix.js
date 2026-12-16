/* v62 — حقول الأرقام: أرقام إنجليزية دائماً (0-9) وبدون عجلة/أسهم تغيّر القيمة بالخطأ.
   Chrome يعرض <input type=number> بأرقام عربية (٠١٢) حسب لغة المتصفح ولا يفيد فيه lang، فنحوّلها إلى حقول نصية بلوحة أرقام عشرية. */
(function () {
  'use strict';
  var AR = '٠١٢٣٤٥٦٧٨٩', FA = '۰۱۲۳۴۵۶۷۸۹';
  function latin(s) { return String(s).replace(/[٠-٩۰-۹]/g, function (c) { var i = AR.indexOf(c); return String(i >= 0 ? i : FA.indexOf(c)); }).replace(/[٫،]/g, '.').replace(/[٬ ]/g, ''); }
  function convert(el) {
    if (!el || el.tagName !== 'INPUT' || el.type !== 'number' || el.dataset.keepNumber) return;
    var v = el.value, step = el.getAttribute('step'), allowNeg = el.getAttribute('min') === null || parseFloat(el.getAttribute('min')) < 0;
    el.dataset.num = '1'; if (allowNeg) el.dataset.neg = '1';
    el.type = 'text'; el.setAttribute('inputmode', (step && /^\d+$/.test(step) && step !== '0') || step === '1' ? 'numeric' : 'decimal');
    el.setAttribute('autocomplete', 'off'); el.value = v;
  }
  function scan(root) { try { (root || document).querySelectorAll('input[type="number"]').forEach(convert); } catch (e) { } }
  function clean(el) {
    var t = latin(el.value), neg = el.dataset.neg && t.charAt(0) === '-';
    t = t.replace(/[^0-9.]/g, ''); var i = t.indexOf('.'); if (i >= 0) t = t.slice(0, i + 1) + t.slice(i + 1).replace(/\./g, '');
    t = (neg ? '-' : '') + t; if (t !== el.value) { var p = el.selectionStart; el.value = t; try { el.setSelectionRange(p, p); } catch (e) { } }
  }
  document.addEventListener('input', function (e) { if (e.target && e.target.dataset && e.target.dataset.num) clean(e.target); }, true);
  document.addEventListener('focusin', function (e) { var el = e.target; if (el && el.dataset && el.dataset.num) { try { el.select(); } catch (er) { } } });
  document.addEventListener('paste', function (e) {
    var el = e.target; if (!el || !el.dataset || !el.dataset.num) return;
    var tx = (e.clipboardData || window.clipboardData).getData('text'); e.preventDefault(); document.execCommand('insertText', false, latin(tx));
  }, true);
  var st = document.createElement('style');
  st.textContent = 'input[data-num]{direction:ltr;text-align:center;font-variant-numeric:tabular-nums}';
  document.head.appendChild(st);
  function boot() {
    scan(document);
    new MutationObserver(function (ms) { ms.forEach(function (m) { m.addedNodes.forEach(function (n) { if (n.nodeType !== 1) return; if (n.matches && n.matches('input[type="number"]')) convert(n); if (n.querySelectorAll) scan(n); }); }); }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.latinDigits = latin;
})();
