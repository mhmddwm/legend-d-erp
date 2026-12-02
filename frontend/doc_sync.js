/* ===== LEGEND D — مزامنة طلبات الشراء وعروض الأسعار مع قاعدة البيانات (v1) =====
   الشاشات الحالية تقرأ وتكتب في localStorage بشكل متزامن. هذه الطبقة تجعل الخادم هو المصدر الحقيقي دون
   تغيير تلك الشاشات:
     - عند فتح الصفحة/الشاشة: تُحمَّل المستندات من الخادم إلى الذاكرة المحلية (تظهر لكل المستخدمين).
     - عند أي حفظ/حذف محلي: يُرسَل الفرق إلى الخادم (إنشاء/تحديث/حذف) بعد لحظة.
     - الخادم يرفض الحذف/التعديل لمستند مرتبط بخطوة لاحقة، فيُعاد المستند ويُعرض السبب.
     - أول تشغيل: المستندات المحلية القديمة غير الموجودة في الخادم تُرفع مرة واحدة (استيراد).
     - ترقيم: العدّادات المحلية تُرفع فوق أكبر رقم في الخادم، وتكرار الرقم بين مستخدمين يُحلّه الخادم. */
(function () {
  'use strict';
  var TYPES = {
    pr: { key: 'purchase_requests', render: 'renderPurchaseRequestsList', seq: 'pr_next_no', serial: ['طلب شراء', 'purchase_request'] },
    rfq: { key: 'rfq_requests', render: 'renderRfqList', seq: 'rfq_next_no', serial: ['طلب عرض سعر', 'quotation_request'] }
  };
  var IMPORT_FLAG = 'doc_sync_imported_v1';
  var snapshot = { pr: {}, rfq: {} };
  var suppress = false, pushing = false, again = false, timer = null, pulling = false, started = false;

  var read = function (k) { try { return JSON.parse(localStorage.getItem(k) || '[]') || []; } catch (e) { return []; } };
  var rawSet = Storage.prototype.setItem;
  var write = function (k, a) { suppress = true; try { rawSet.call(localStorage, k, JSON.stringify(a)); } finally { suppress = false; } };
  var uid = function () { return 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); };
  var canon = function (o) {
    if (Array.isArray(o)) return '[' + o.map(canon).join(',') + ']';
    if (o && typeof o === 'object') return '{' + Object.keys(o).sort().map(function (k) { return JSON.stringify(k) + ':' + canon(o[k]); }).join(',') + '}';
    return JSON.stringify(o === undefined ? null : o);
  };
  var apiOk = function () { return typeof window.api === 'function'; };

  /* ---------- إشعار صغير ---------- */
  function toast(msg, kind) {
    var el = document.getElementById('docSyncToast');
    if (!el) {
      el = document.createElement('div'); el.id = 'docSyncToast';
      el.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:9999;padding:7px 14px;border-radius:10px;font:600 12.5px inherit;font-family:inherit;box-shadow:0 4px 14px rgba(0,0,0,.18);transition:opacity .3s;opacity:0';
      document.body.appendChild(el);
    }
    var c = { ok: ['#ecfdf3', '#166534'], busy: ['#eff6ff', '#1d4ed8'], bad: ['#fef2f2', '#b91c1c'] }[kind || 'ok'];
    el.style.background = c[0]; el.style.color = c[1]; el.textContent = msg; el.style.opacity = '1';
    clearTimeout(el.__t); if (kind !== 'busy') el.__t = setTimeout(function () { el.style.opacity = '0'; }, kind === 'bad' ? 6000 : 1800);
  }

  function rerender(t) { var r = window[TYPES[t].render]; if (typeof r === 'function') try { r(); } catch (e) { } if (window.__docStatus) try { window.__docStatus.sync(); } catch (e) { } }

  /* ---------- ترقيم: لا نكرر رقمًا موجودًا في الخادم ---------- */
  function bumpCounters(t, docs) {
    var max = 0; docs.forEach(function (d) { var m = /(\d+)$/.exec(d.doc_number || ''); if (m) max = Math.max(max, parseInt(m[1], 10)); });
    var want = max + 1, cfg = TYPES[t];
    var cur = Number(localStorage.getItem(cfg.seq) || 1); if (cur < want) rawSet.call(localStorage, cfg.seq, String(want));
    try {
      var s = JSON.parse(localStorage.getItem('serial_settings') || '{}') || {}, name = cfg.serial.filter(function (n) { return s[n]; })[0];
      if (name) { var n0 = Number(s[name].next || s[name].nextNumber || 1); if (n0 < want) { s[name].next = want; s[name].nextNumber = want; rawSet.call(localStorage, 'serial_settings', JSON.stringify(s)); } }
    } catch (e) { }
  }

  /* ---------- تحميل من الخادم ---------- */
  async function fetchType(t) { return await api('GET', '/api/purchase-docs/' + t); }
  function applyServer(t, docs) {
    var arr = docs.map(function (d) { var p = Object.assign({}, d.payload || {}); p.number = d.doc_number; if (d.client_uid && !p._uid) p._uid = d.client_uid; return p; });
    var snap = {}; docs.forEach(function (d, i) { snap[d.doc_number] = { json: canon(arr[i]), version: d.version }; });
    write(TYPES[t].key, arr); snapshot[t] = snap; bumpCounters(t, docs);
  }
  async function importLegacy() {
    if (localStorage.getItem(IMPORT_FLAG)) return;
    for (var t in TYPES) {
      var serverNums = new Set((await fetchType(t)).map(function (d) { return d.doc_number; }));
      var local = read(TYPES[t].key), sent = 0;
      for (var i = local.length - 1; i >= 0; i--) {
        var d = local[i]; if (!d || !d.number || serverNums.has(String(d.number))) continue;
        d._uid = d._uid || uid();
        try { await api('POST', '/api/purchase-docs/' + t, { doc_number: String(d.number), client_uid: d._uid, payload: d }); sent++; } catch (e) { console.warn('import', t, d.number, e.message); }
      }
      if (sent) toast('تم رفع ' + sent + ' مستند محلي قديم إلى النظام', 'ok');
    }
    rawSet.call(localStorage, IMPORT_FLAG, '1');
  }
  async function pull() {
    if (!apiOk() || pulling) return; pulling = true;
    try {
      await flush();
      await importLegacy();
      for (var t in TYPES) { applyServer(t, await fetchType(t)); rerender(t); }
    } catch (e) { console.warn('doc_sync pull', e.message); }
    finally { pulling = false; }
  }

  /* ---------- إرسال الفرق ---------- */
  function schedule() { clearTimeout(timer); timer = setTimeout(function () { timer = null; push(); }, 450); }
  async function flush() { if (timer) { clearTimeout(timer); timer = null; await push(); } while (pushing) await new Promise(function (r) { setTimeout(r, 60); }); }

  async function push() {
    if (!apiOk()) return;
    if (pushing) { again = true; return; }
    pushing = true; var failed = false, restore = false, msgs = [];
    try {
      for (var t in TYPES) {
        var cfg = TYPES[t], local = read(cfg.key), dirty = false;
        local.forEach(function (d) { if (d && !d._uid) { d._uid = uid(); dirty = true; } });
        if (dirty) write(cfg.key, local);
        var byNum = {};
        for (var i = local.length - 1; i >= 0; i--) {           // الأقدم أولًا ليحصل على أرقامه
          var d = local[i]; if (!d || !d.number) continue; byNum[String(d.number)] = 1;
          var snap = snapshot[t][String(d.number)], json = canon(d);
          if (snap && snap.json === json) continue;
          toast('⏳ جارٍ الحفظ في النظام…', 'busy');
          try {
            var res = await api('POST', '/api/purchase-docs/' + t, { doc_number: String(d.number), client_uid: d._uid, expected_version: snap ? snap.version : null, payload: d });
            var finalNo = res.doc_number, p = Object.assign({}, res.payload || d);
            if (finalNo !== String(d.number)) {                     // الخادم منح رقمًا جديدًا (تكرار مع مستخدم آخر)
              d.number = finalNo; local[i] = d; write(cfg.key, local); msgs.push('تغيّر رقم المستند إلى ' + finalNo + ' لأن الرقم السابق استُخدم من مستخدم آخر');
              delete snapshot[t][String(res.renumbered_from)]; byNum[finalNo] = 1;
            }
            snapshot[t][finalNo] = { json: canon(d), version: res.version };
          } catch (e) { failed = true; restore = restore || /409|403|مرتبط|صلاحية|مستخدم آخر/.test(e.message + ''); msgs.push(d.number + ': ' + e.message); break; }
        }
        for (var num in snapshot[t]) {                              // محذوف محليًا → احذفه من الخادم
          if (byNum[num] || failed) continue;
          try { await api('DELETE', '/api/purchase-docs/' + t + '/' + encodeURIComponent(num)); delete snapshot[t][num]; }
          catch (e) { failed = true; restore = true; msgs.push(num + ': ' + e.message); }
        }
        if (failed) break;
      }
    } finally { pushing = false; }
    if (failed) {
      toast('⚠ ' + msgs[0], 'bad');
      if (restore) { alert('لم تُحفظ العملية في النظام:\n' + msgs.join('\n') + '\n\nتمت استعادة النسخة المحفوظة.'); pulling = false; await pull(); }
    } else if (msgs.length) { alert(msgs.join('\n')); toast('✓ محفوظ في النظام', 'ok'); for (var k in TYPES) rerender(k); }
    else if (started) toast('✓ محفوظ في النظام', 'ok');
    if (again) { again = false; schedule(); }
  }

  /* ---------- اعتراض الكتابة المحلية ---------- */
  Storage.prototype.setItem = function (k, v) {
    rawSet.apply(this, arguments);
    if (suppress || this !== window.localStorage) return;
    for (var t in TYPES) if (k === TYPES[t].key) { schedule(); break; }
  };
  window.addEventListener('beforeunload', function (e) { if (timer || pushing) { e.preventDefault(); e.returnValue = ''; } });

  function hook() {
    var f = window.activateTab;
    if (typeof f === 'function' && !f.__sync) {
      window.activateTab = function (t) { var r = f.apply(this, arguments); if (t === 'purchase_request' || t === 'quotation_request' || t === 'purchase_orders') setTimeout(pull, 120); return r; };
      window.activateTab.__sync = true;
    }
    pull().then(function () { started = true; });
  }
  document.addEventListener('DOMContentLoaded', function () { setTimeout(hook, 500); });
  if (document.readyState !== 'loading') setTimeout(hook, 500);
  window.DocSync = { pull: pull, flush: flush, push: push, canon: canon };
})();
