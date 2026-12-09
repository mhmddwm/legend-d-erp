/* ===== LEGEND D — روابط الشاشات وفتحها في تبويب جديد (v1) =====
   النظام صفحة واحدة، وعناصر القائمة كانت أزرارًا تبدّل الشاشة بجافاسكربت دون رابط، فلم يكن ممكنًا فتح شاشة في
   تبويب جديد. الآن:
     - كل عنصر قائمة (جانبية/أفقية) رابط حقيقي  index.html#/<الشاشة> : Ctrl+نقر، النقر الأوسط، والزر الأيمن ← «فتح في تبويب جديد».
     - عنوان الصفحة يتبع الشاشة الحالية فيمكن نسخه وإرساله، والرجوع/التقدّم في المتصفح يعملان.
     - فتح رابط فيه #/<الشاشة> يفتح الشاشة مباشرة (وبعد تسجيل الدخول يعود إليها).
   الجلسة مشتركة بين التبويبات (الرمز في localStorage)، فلا يُطلب الدخول من جديد. */
(function () {
  'use strict';
  var internal = false;
  var tabOf = function (h) { var m = /^#\/([\w\-]+)$/.exec(h || ''); return m ? m[1] : null; };
  var titleBase = 'LEGEND D ERP';

  function exists(tab) { return tab === 'home' || tab === 'sales_invoice_create' || !!document.getElementById('panel-' + tab); }
  function label(tab) { var it = document.querySelector('[data-tab="' + tab + '"]'); return it ? (it.textContent || '').trim() : ''; }
  function setTitle(tab) { var l = tab && tab !== 'home' ? label(tab) : ''; document.title = (l ? l + ' — ' : '') + titleBase; }
  function setHash(tab) {
    var h = tab === 'home' ? '#/home' : '#/' + tab;
    if (location.hash === h) return;
    try { history.pushState(null, '', h); } catch (e) { location.hash = h; }
  }
  function openSection(tab) {
    var it = document.querySelector('.sb-item[data-tab="' + tab + '"]'), s = it && it.closest('.sb-section');
    if (s) s.classList.add('open');
  }
  function go(tab) {
    if (typeof window.activateTab !== 'function' || !exists(tab)) return false;
    internal = true; try { window.activateTab(tab); } finally { internal = false; }
    openSection(tab); setTitle(tab); return true;
  }

  /* أزرار القائمة ← روابط حقيقية (تحتفظ بنفس الفئات والتنسيق) */
  function convert() {
    document.querySelectorAll('button.sb-item[data-tab], button.nav-dd-item[data-tab]').forEach(function (btn) {
      if (btn.getAttribute('onclick')) return;
      var a = document.createElement('a');
      Array.prototype.forEach.call(btn.attributes, function (at) { if (at.name !== 'type') a.setAttribute(at.name, at.value); });
      a.href = '#/' + btn.dataset.tab;
      a.innerHTML = btn.innerHTML;
      btn.replaceWith(a);
    });
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest ? e.target.closest('a.sb-item[data-tab], a.nav-dd-item[data-tab]') : null;
    if (!a || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;   // التبويب الجديد يتولاه المتصفح
    e.preventDefault();
    if (a.classList.contains('nav-dd-item')) document.querySelectorAll('.nav-item.open').forEach(function (n) { n.classList.remove('open'); });
    window.activateTab(a.dataset.tab);
    var sec = a.closest('.sb-section'); if (sec) sec.classList.add('open');
  });

  function hook() {
    var f = window.activateTab;
    if (typeof f === 'function' && !f.__dl) {
      window.activateTab = function (t) { var r = f.apply(this, arguments); if (!internal && typeof t === 'string') { setHash(t); setTitle(t); } return r; };
      window.activateTab.__dl = true;
    }
    convert();
    var t = tabOf(location.hash); if (t && t !== 'home') go(t);
  }
  window.addEventListener('popstate', function () { var t = tabOf(location.hash); go(t || 'home'); });

  var css = document.createElement('style');
  css.textContent = 'a.sb-item,a.nav-dd-item{text-decoration:none;box-sizing:border-box}a.sb-item{display:block}';
  document.head.appendChild(css);

  document.addEventListener('DOMContentLoaded', function () { setTimeout(hook, 350); });
  if (document.readyState !== 'loading') setTimeout(hook, 350);
  window.DeepLinks = { go: go, convert: convert };
})();
