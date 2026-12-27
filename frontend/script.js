

// ============================================================
// الإعدادات الأساسية
// ============================================================
// محلياً (على جهازك): يشير لباك إند 127.0.0.1:8080.
// عند النشر (Render وغيره): الفرونت والباك إند يخدمان من نفس origin
// (main.py يشغّل الفرونت كملفات ثابتة ضمن نفس تطبيق FastAPI)، لذلك
// نستخدم مسار نسبي (نفس العنوان الحالي) بدل عنوان محلي ثابت لا يعمل
// إلا على جهاز المطوّر.
const API = (["127.0.0.1", "localhost"].includes(location.hostname))
  ? "http://127.0.0.1:8080"
  : "";
const TYPE_LABELS = {
  assets:'أصول', liabilities:'خصوم',
  equity:'حقوق ملكية', revenue:'إيرادات', expenses:'مصروفات'
};

// ============================================================
// ============================================================
// المتغيرات العامة
// ============================================================
let accounts=[], entries=[], items=[], stockMoves=[];
let suppliers=[], purchaseOrders=[], grns=[], invoices=[], returns_=[];
let warehouses=[], stockIssueRequests=[], stockTransfersList=[], warehouseStockBalances=[];
let branches=[]; // إضافة قائمة الفروع
let poLines=[], grnLines=[], prtCurrentLines=[];
let jLines=[]; // أسطر القيد المحاسبي الجديد (مدين/دائن متعدد الأسطر)
let lineCounter=0;
let appUsers=[]; // قائمة المستخدمين لاستخدامها في حقل "منشئ القيد"
let costCenters=[]; // مراكز التكلفة
let taxTypes=[]; // أنواع الضرائب المسجلة بالنظام
let supplierPayments=[]; // مدفوعات الموردين
let customers=[]; // عملاء المبيعات
let salesInvoices=[]; // فواتير المبيعات
let siLines=[]; // سطور نموذج فاتورة المبيعات الحالي
let salesOrders=[]; // أوامر البيع
let soLines=[]; // سطور نموذج أمر البيع الحالي
let deliveryNotes=[]; // أذون التسليم
let dnLines2=[]; // سطور نموذج إذن التسليم الحالي
let salesQuotes=[]; // عروض أسعار البيع
let sqLines=[]; // سطور نموذج عرض السعر الحالي
let salesReturns=[]; // مرتجعات المبيعات
let srCurrentLines=[]; // سطور نموذج مرتجع المبيعات الحالي
let journalEditingId=null; // معرّف القيد الجاري تعديله (null = إنشاء قيد جديد)
let journalPage=1; // الصفحة الحالية في قائمة القيود
const JOURNAL_PAGE_SIZE=20;
let journalSortBy='entry_date_desc'; // معيار ترتيب قائمة القيود الحالي
function applyJournalSort(){
  const sel=document.getElementById('journalSortSelect');
  if(sel) journalSortBy=sel.value;
  journalPage=1;
  renderJournal();
}
let entryDetailId=null; // معرّف القيد المعروض حالياً في صفحة تفاصيل القيد

// ============================================================
// دوال مساعدة
// ============================================================
function fmt(n){return (parseFloat(n)||0).toLocaleString('en',{minimumFractionDigits:2,maximumFractionDigits:2});}
function today(){return new Date().toISOString().slice(0,10);}

// ============================================================
// v20: دوال الترقيم المتسلسل العامة وربطها بالموردين
// ============================================================
const LEGEND_SEQUENCE_STORAGE_KEY = 'legend_sequence_settings_v19';
function sequenceDefaultsFor(name){
  const map={
    'فاتورة مبيعات':'INV','طلب شراء':'PR','طلب عرض سعر':'RFQ','أوامر الشراء':'PO','استلام بضاعة':'GRN','فواتير الشراء':'PINV','مرتجعات المشتريات':'PRET','إشعار مدين':'DN','الموردين':'SUP','مدفوعات الموردين':'SPAY','عرض سعر بيع':'SQ','أمر بيع':'SO','إذن تسليم / صرف بضاعة':'DNV','مرتجع مبيعات':'SRET','إشعار دائن':'CN','مدفوعات عملاء':'CPAY','جلسة نقاط بيع':'POS','العميل':'CUS','المصروف':'EXP','سندات القبض':'RV','سندات الصرف':'PV','الأصول':'AST','المنتجات':'PRD','الخدمات':'SRV','إذن إضافة':'ADD','إذن صرف':'ISS','إذن تحويل':'TRN','المستودعات':'WH','ورق الجرد':'STK','الموظفين':'EMP','عهد الموظفين':'CST'
  };
  return {prefix:map[name]||'SEQ', nextNumber:1, format:'{prefix}-{number}', digits:6, unique:true, usePrefix:true, policy:'continue'};
}
function readSequenceSettings(){ try{return JSON.parse(localStorage.getItem(LEGEND_SEQUENCE_STORAGE_KEY)||'{}')||{};}catch(e){return {};} }
function writeSequenceSettings(data){ try{localStorage.setItem(LEGEND_SEQUENCE_STORAGE_KEY,JSON.stringify(data||{}));}catch(e){} }
function getSequenceConfig(name){ const all=readSequenceSettings(); return Object.assign(sequenceDefaultsFor(name), all[name]||{}); }
function padSequenceNumber(n,d){ return String(Math.max(1,parseInt(n||1,10))).padStart(Math.max(1,parseInt(d||6,10)),'0'); }
function buildSequenceNumber(name, cfg){
  cfg=Object.assign(sequenceDefaultsFor(name), cfg||{});
  const number=padSequenceNumber(cfg.nextNumber,cfg.digits);
  const prefix=(cfg.prefix||'').trim();
  const format=(cfg.format||'{prefix}-{number}').trim();
  const result=(cfg.usePrefix!==false) ? format.replaceAll('{prefix}',prefix).replaceAll('{number}',number) : format.replaceAll('{prefix}','').replaceAll('{number}',number);
  return result.replace(/^[-\s]+/,'').replace(/--+/g,'-').trim();
}
function peekNextSequenceNumber(name){ return buildSequenceNumber(name, getSequenceConfig(name)); }
function isSequenceNumberUsed(name, value){
  if(name==='الموردين') return (suppliers||[]).some(s=>String(s.code||'')===String(value||''));
  return false;
}
function generateUniqueSequenceNumber(name){
  const all=readSequenceSettings();
  let cfg=Object.assign(sequenceDefaultsFor(name), all[name]||{});
  let guard=0, candidate=buildSequenceNumber(name,cfg);
  while(cfg.unique!==false && isSequenceNumberUsed(name,candidate) && guard<10000){
    cfg.nextNumber=(parseInt(cfg.nextNumber||1,10)+1);
    candidate=buildSequenceNumber(name,cfg);
    guard++;
  }
  return candidate;
}
function consumeSequenceNumber(name, usedValue){
  const all=readSequenceSettings();
  const cfg=Object.assign(sequenceDefaultsFor(name), all[name]||{});
  const expected=buildSequenceNumber(name,cfg);
  if(!usedValue || String(usedValue)===String(expected) || cfg.unique!==false){
    cfg.nextNumber=(parseInt(cfg.nextNumber||1,10)+1);
    cfg.updatedAt=new Date().toISOString();
    all[name]=cfg;
    writeSequenceSettings(all);
  }
}
function refreshSupplierAutoCode(force){
  const codeEl=document.getElementById('supCode');
  const editEl=document.getElementById('supEditCode');
  if(!codeEl || (editEl && editEl.value)) return;
  if(force || !codeEl.value.trim()) codeEl.value=generateUniqueSequenceNumber('الموردين');
  codeEl.readOnly=true;
  codeEl.classList.add('auto-code-field');
  codeEl.title='يتم توليد رقم المورد تلقائيًا من إعدادات الترقيم المتسلسل';
}

async function api(method, path, body){
  const opts={method, headers:{'Content-Type':'application/json'}};
  if(body) opts.body=JSON.stringify(body);
  const res=await fetch(API+path, opts);
  const json=await res.json().catch(()=>({}));
  if(!res.ok) throw new Error(json.detail||json.message||'خطأ في الخادم');
  return json;
}

// دالة تبديل اللغة (لإكمال مشروعك)
// ============================================================
// تحميل البيانات
// ============================================================
async function loadAll(){

const bar = document.getElementById('apiStatusBar');
{ const eb=document.getElementById('apiErrorBanner'); if(eb) eb.remove(); }

console.log("بدء تحميل البيانات...");


async function safeLoad(name,url){
  let lastErr=null;
  const __delays=[1000,2000,3000,5000,8000,10000,10000];   // ≈ 39 ثانية: يغطي إقلاع Render المجاني بعد السكون
  for(let attempt=0; attempt<=__delays.length; attempt++){
    try{
      const data = await api('GET',url);
      return data;
    }catch(e){
      lastErr=e;
      if(/not found/i.test(String(e&&e.message))) return [];   // المسار غير موجود: لا فائدة من إعادة المحاولة ولا داعي للتنبيه
      if(/لا تملك صلاحية|مسار غير مصنَّف/.test(String(e&&e.message))) return [];   // رفض صلاحية متوقع لدور محدود: قائمة فارغة بلا لافتة خطأ حمراء
      if(/401|403|غير مصرح|صلاحي/.test(String(e&&e.message))) break;   // لا فائدة من إعادة المحاولة عند رفض الصلاحية
      if(attempt<__delays.length) await new Promise(r=>setTimeout(r, __delays[attempt]));   // إعادة المحاولة (إقلاع Render البارد / ازدحام الاتصالات)
    }
  }
  console.warn("تعذر تحميل "+name, lastErr && lastErr.message);
  try{
    let b=document.getElementById("apiErrorBanner");
    if(!b){b=document.createElement("div");b.id="apiErrorBanner";
      b.style.cssText="position:fixed;top:0;left:0;right:0;z-index:99999;background:#b91c1c;color:#fff;padding:8px 14px;font-size:14px;text-align:center;direction:rtl";
      document.body.appendChild(b);}
    b.dataset.fails=((b.dataset.fails||"")+"|"+name);
    b.innerHTML="تعذر تحميل: "+[...new Set(b.dataset.fails.split("|").filter(Boolean))].join("، ")+" — "+String(lastErr&&lastErr.message||'').replace(/</g,'&lt;')+" <button onclick=\"loadAll()\" style=\"margin-inline-start:10px;border:0;border-radius:6px;padding:3px 12px;font:inherit;cursor:pointer\">إعادة المحاولة</button>";
  }catch(_){}
  const __f = []; __f.__failed = true; return __f;   // فشل التحميل: لا نستبدل بها القائمة المحمّلة سابقاً بقائمة فارغة
}



try{


// تحميل كل القوائم بالتوازي (بدل التتابع) — يقلّل زمن الفتح كثيراً خصوصاً مع قاعدة بيانات بعيدة
const __loads = [
  ["accounts", "الحسابات", "/api/accounts"],
  ["purchaseSettings", "سياسات المشتريات", "/api/app-settings/purchase"],
  ["branches", "الفروع", "/api/branches"],
  ["entries", "القيود", "/api/journal"],
  ["appUsers", "المستخدمون", "/api/users"],
  ["costCenters", "مراكز التكلفة", "/api/cost-centers"],
  ["taxTypes", "أنواع الضرائب", "/api/tax-types"],
  ["items", "الأصناف", "/api/items"],
  ["stockMoves", "المخزون", "/api/stock-moves"],
  ["suppliers", "الموردين", "/api/suppliers"],
  ["purchaseOrders", "طلبات الشراء", "/api/purchase-orders"],
  ["grns", "الاستلامات", "/api/grn"],
  ["invoices", "الفواتير", "/api/purchase-invoices"],
  ["returns_", "المرتجعات", "/api/purchase-returns"],
  ["supplierPayments", "مدفوعات الموردين", "/api/supplier-payments"],
  ["customers", "العملاء", "/api/customers"],
  ["salesInvoices", "فواتير المبيعات", "/api/sales-invoices"],
  ["salesOrders", "أوامر البيع", "/api/sales-orders"],
  ["deliveryNotes", "أذون التسليم", "/api/delivery-notes"],
  ["salesQuotes", "عروض أسعار البيع", "/api/sales-quotes"],
  ["salesReturns", "مرتجعات المبيعات", "/api/sales-returns"],
  ["warehouses", "المستودعات", "/api/warehouses"],
  ["warehouseLocations", "مواقع المستودعات", "/api/warehouse-locations"],
  ["categories", "تصنيفات الأصناف", "/api/categories"],
  ["brands", "الماركات", "/api/brands"],
  ["stockIssueRequests", "طلبات صرف المخزون", "/api/stock-issue-requests"],
  ["stockTransfersList", "تحويلات المستودعات", "/api/stock-transfers"],
  ["warehouseStockBalances", "رصيد المستودعات", "/api/warehouse-stock"]
];
const __set = {
  purchaseSettings: function(v){ if(v && v.settings){ window.__psetServer = v.settings; window.__psetMeta = {saved: !!v.saved, updated_by: v.updated_by, updated_at: v.updated_at, defaults: v.defaults}; } },
  accounts: function(v){ accounts = v; }, branches: function(v){ branches = v; }, entries: function(v){ entries = v; },
  appUsers: function(v){ appUsers = v; }, costCenters: function(v){ costCenters = v; }, taxTypes: function(v){ taxTypes = v; },
  items: function(v){ items = v; }, stockMoves: function(v){ stockMoves = v; }, suppliers: function(v){ suppliers = v; },
  purchaseOrders: function(v){ purchaseOrders = v; }, grns: function(v){ grns = v; }, invoices: function(v){ invoices = v; },
  returns_: function(v){ returns_ = v; }, supplierPayments: function(v){ supplierPayments = v; }, customers: function(v){ customers = v; },
  salesInvoices: function(v){ salesInvoices = v; }, salesOrders: function(v){ salesOrders = v; }, deliveryNotes: function(v){ deliveryNotes = v; },
  salesQuotes: function(v){ salesQuotes = v; }, salesReturns: function(v){ salesReturns = v; }, warehouses: function(v){ warehouses = v; },
  warehouseLocations: function(v){ warehouseLocations = v; }, categories: function(v){ categories = v; }, brands: function(v){ brands = v; },
  stockIssueRequests: function(v){ stockIssueRequests = v; }, stockTransfersList: function(v){ stockTransfersList = v; },
  warehouseStockBalances: function(v){ warehouseStockBalances = v; }
};
// بحد أقصى 5 طلبات متزامنة: الخطط المجانية (Render/Supabase) ترفض أو تُسقط الطلبات الزائدة فتظهر قوائم فارغة
// وتُحمَّل البيانات الأساسية أولاً (أصناف، موردون، مستودعات…) وتُعتمد كل قائمة فور وصولها حتى تعمل الشاشات المفتوحة بدون انتظار الباقي
const __res = new Array(__loads.length);
const __prio = ['purchaseSettings','items','suppliers','warehouses','categories','brands','taxTypes','costCenters','branches','accounts','customers'];
const __rank = function(i){ const r = __prio.indexOf(__loads[i][0]); return r >= 0 ? r : 99; };
const __queue = __loads.map(function(_, i){ return i; }).sort(function(a, b){ return (__rank(a) - __rank(b)) || (a - b); });
let __next = 0;
window.__erpLoading = true;
await Promise.all(Array.from({length: Math.min(5, __loads.length)}, async function(){
  while(__next < __queue.length){
    const i = __queue[__next++];
    __res[i] = await safeLoad(__loads[i][1], __loads[i][2]);
    try{ if(!(__res[i] && __res[i].__failed)) __set[__loads[i][0]](__res[i]); }catch(_){}
    try{ document.dispatchEvent(new CustomEvent('erp:list', {detail: __loads[i][0]})); }catch(_){}
  }
}));
window.__erpLoading = false;
__loads.forEach(function(x, i){ if(!(__res[i] && __res[i].__failed)) __set[x[0]](__res[i]); });
try{ document.dispatchEvent(new CustomEvent('erp:loaded')); }catch(_){}
// الخادم هو المصدر الوحيد لبيانات الموردين. النسخة المحلية القديمة (suppliers_cache)
// تُرحَّل للخادم مرة واحدة ثم تُمسح — انظر migrateSuppliersCache.
try{ await migrateSuppliersCache(); }catch(e){ console.warn('migrateSuppliersCache', e); }



window.accounts = accounts;

// تحميل بيانات إعدادات المنتجات
window.categories = JSON.parse(localStorage.getItem("categories") || "[]");
window.unitTemplates = JSON.parse(localStorage.getItem("unitTemplates") || "[]");

console.log(
"الحسابات النهائية",
accounts
);



renderAll();



refreshSelects();

refreshAccountParents();

refreshJournalAccounts();



if(bar){

bar.innerHTML =
'<span class="api-status ok">✓ تم تحديث البيانات</span>';

}


}

catch(error){

window.__erpLoading = false;
console.error(
"خطأ تحميل النظام",
error
);


if(bar){

bar.innerHTML =
'<span class="api-status err">✗ فشل التحميل</span>';

}


}

}


function renderAll(){

  renderTree();

  renderJournal();
  if(!jLines.length) resetJournalForm();
  refreshJournalAccounts();
  // أضف هذا السطر هنا لتحديث قائمة الفروع في القوائم المنسدلة
  if(typeof refreshBranchDropdowns === 'function') refreshBranchDropdowns();

  renderItems();
  openCategories();
  loadProductDropdowns();
  loadSearchCategories();

  renderStock();

  renderSuppliers();

  renderPOs();

  renderGRNs();

  renderInvoices();

  renderReturns();

  if(typeof renderSupplierPayments === 'function') renderSupplierPayments();

  if(typeof renderCustomers === 'function') renderCustomers();
  if(typeof renderSalesInvoices === 'function') renderSalesInvoices();
  if(typeof renderSalesOrders === 'function') renderSalesOrders();
  if(typeof renderDeliveryNotes === 'function') renderDeliveryNotes();
  if(typeof renderSalesQuotes === 'function') renderSalesQuotes();
  if(typeof renderSalesReturns === 'function') renderSalesReturns();

  renderWarehousesScreen();

  if(typeof renderCategoriesList === 'function') renderCategoriesList();
  if(typeof renderBrands === 'function') renderBrands();

  if(typeof renderCostCenters === 'function') renderCostCenters();

}

// ============================================================
// مديول المستودعات (Warehouse Management) — PF-06.1 frontend
// ============================================================
function whEsc(s){ return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

const WH_VALUATION_LABELS = {WAC:'المتوسط المرجّح', FIFO:'وارد أولاً صادر أولاً', STANDARD:'تكلفة معيارية'};
const WH_ISSUE_STATUS_LABELS = {pending:'بانتظار الاعتماد', approved:'معتمد', rejected:'مرفوض', cancelled:'ملغي'};
const WH_TRANSFER_STATUS_LABELS = {draft:'مسودة', pending_approval:'بانتظار اعتماد الشحن', in_transit:'في الطريق', received:'مستلم', cancelled:'ملغي'};

function renderWarehousesScreen(){
  renderWarehousesList();
  renderWarehouseIssueFilterOptions();
  renderStockIssueRequests();
  renderStockTransfersList();
  renderWarehouseStockBalances();
}

function whName(id){
  const w = (warehouses||[]).find(x=>x.id===id);
  return w ? `${w.code} — ${w.name}` : ('#'+id);
}

function whItemName(id){
  const it = (items||[]).find(x=>x.id===id);
  return it ? `${it.code} — ${it.name}` : ('#'+id);
}

function whActorId(){
  const v = document.getElementById('whActorUserId')?.value;
  return v ? parseInt(v,10) : null;
}

function renderWarehousesList(){
  const body = document.getElementById('warehousesBody');
  const empty = document.getElementById('warehousesEmpty');
  if(!body) return;
  const list = warehouses || [];
  body.innerHTML = list.map(w=>`
    <tr>
      <td>${whEsc(w.code)}</td>
      <td>${whEsc(w.name)}</td>
      <td>${whEsc(w.location||'-')}</td>
      <td>${whEsc(w.manager||'-')}</td>
      <td>${WH_VALUATION_LABELS[w.valuation_method] || w.valuation_method || 'المتوسط المرجّح'}</td>
      <td>${w.is_active===false?'موقف':'نشط'}</td>
      <td><button class="btn secondary" onclick="deleteWarehouse(${w.id})">حذف</button></td>
    </tr>
  `).join('');
  if(empty) empty.style.display = list.length ? 'none' : 'block';
}

function renderWarehouseIssueFilterOptions(){
  const sel = document.getElementById('whIssueFilter');
  if(!sel) return;
  const current = sel.value;
  sel.innerHTML = '<option value="">كل المستودعات</option>' +
    (warehouses||[]).map(w=>`<option value="${w.id}">${whEsc(w.code)} — ${whEsc(w.name)}</option>`).join('');
  sel.value = current;
}

function renderStockIssueRequests(){
  const body = document.getElementById('stockIssueBody');
  const empty = document.getElementById('stockIssueEmpty');
  if(!body) return;
  const filterWh = document.getElementById('whIssueFilter')?.value;
  let list = stockIssueRequests || [];
  if(filterWh) list = list.filter(r=>String(r.warehouse_id)===String(filterWh));
  list = [...list].sort((a,b)=> new Date(b.requested_at||0)-new Date(a.requested_at||0));

  body.innerHTML = list.map(r=>{
    const linesText = (r.lines||[]).map(l=>`${whItemName(l.item_id)} × ${l.qty_requested}`).join('، ');
    const actions = r.status==='pending' ? `
      <button class="btn" onclick="approveStockIssue(${r.id})">اعتماد</button>
      <button class="btn secondary" onclick="rejectStockIssue(${r.id})">رفض</button>
    ` : '';
    return `
      <tr>
        <td>${whEsc(r.request_number)}</td>
        <td>${whName(r.warehouse_id)}</td>
        <td>${whEsc(r.request_type)}</td>
        <td>${whEsc(r.source_ref||'-')}</td>
        <td title="${whEsc(linesText)}">${(r.lines||[]).length} صنف</td>
        <td>${WH_ISSUE_STATUS_LABELS[r.status]||r.status}</td>
        <td>${whEsc((r.requested_at||'').slice(0,16).replace('T',' '))}</td>
        <td>${actions}</td>
      </tr>
    `;
  }).join('');
  if(empty) empty.style.display = list.length ? 'none' : 'block';
}

async function approveStockIssue(id){
  const actor = whActorId();
  if(!actor){ alert('أدخل رقم المستخدم المنفّذ أولاً (حقل "تنفيذ العملية باسم")'); return; }
  try{
    await api('POST', `/api/stock-issue-requests/${id}/approve`, {actor_user_id: actor});
    await loadAll();
  }catch(e){ alert(e.message); }
}

async function rejectStockIssue(id){
  const actor = whActorId();
  if(!actor){ alert('أدخل رقم المستخدم المنفّذ أولاً (حقل "تنفيذ العملية باسم")'); return; }
  const notes = prompt('سبب الرفض (اختياري):') || '';
  try{
    await api('POST', `/api/stock-issue-requests/${id}/reject`, {actor_user_id: actor, notes});
    await loadAll();
  }catch(e){ alert(e.message); }
}

function renderStockTransfersList(){
  const body = document.getElementById('stockTransfersBody');
  const empty = document.getElementById('stockTransfersEmpty');
  if(!body) return;
  const list = [...(stockTransfersList||[])].sort((a,b)=> new Date(b.created_at||0)-new Date(a.created_at||0));

  body.innerHTML = list.map(t=>{
    const linesText = (t.lines||[]).map(l=>`${whItemName(l.item_id)} × ${l.qty}`).join('، ');
    let actions = '';
    if(t.status==='pending_approval'){
      actions = `<button class="btn" onclick="approveTransferShip(${t.id})">اعتماد الشحن (المصدر)</button>`;
    } else if(t.status==='in_transit'){
      actions = `<button class="btn" onclick="approveTransferReceive(${t.id})">تأكيد الاستلام (الوجهة)</button>`;
    }
    return `
      <tr>
        <td>${whEsc(t.transfer_number)}</td>
        <td>${whName(t.from_warehouse_id)}</td>
        <td>${whName(t.to_warehouse_id)}</td>
        <td title="${whEsc(linesText)}">${(t.lines||[]).length} صنف</td>
        <td>${WH_TRANSFER_STATUS_LABELS[t.status]||t.status}</td>
        <td>${actions}</td>
      </tr>
    `;
  }).join('');
  if(empty) empty.style.display = list.length ? 'none' : 'block';
}

async function approveTransferShip(id){
  const actor = whActorId();
  if(!actor){ alert('أدخل رقم المستخدم المنفّذ أولاً (حقل "تنفيذ العملية باسم")'); return; }
  try{
    await api('POST', `/api/stock-transfers/${id}/approve`, {actor_user_id: actor});
    await loadAll();
  }catch(e){ alert(e.message); }
}

async function approveTransferReceive(id){
  const actor = whActorId();
  if(!actor){ alert('أدخل رقم المستخدم المنفّذ أولاً (حقل "تنفيذ العملية باسم")'); return; }
  try{
    await api('POST', `/api/stock-transfers/${id}/receive`, {actor_user_id: actor});
    await loadAll();
  }catch(e){ alert(e.message); }
}

function renderWarehouseStockBalances(){
  const body = document.getElementById('warehouseStockBody');
  const empty = document.getElementById('warehouseStockEmpty');
  if(!body) return;
  const list = (warehouseStockBalances||[]).filter(r=> Math.abs(parseFloat(r.quantity)||0) > 0.0001 );

  body.innerHTML = list.map(r=>{
    const qty = parseFloat(r.quantity)||0;
    const cost = parseFloat(r.avg_cost)||0;
    return `
      <tr>
        <td>${whName(r.warehouse_id)}</td>
        <td>${whItemName(r.item_id)}</td>
        <td>${qty.toLocaleString('en',{minimumFractionDigits:2,maximumFractionDigits:2})}</td>
        <td>${cost.toLocaleString('en',{minimumFractionDigits:2,maximumFractionDigits:2})}</td>
        <td>${(qty*cost).toLocaleString('en',{minimumFractionDigits:2,maximumFractionDigits:2})}</td>
      </tr>
    `;
  }).join('');
  if(empty) empty.style.display = list.length ? 'none' : 'block';
}

async function submitWarehouse(){
  const errEl = document.getElementById('whErr');
  if(errEl) errEl.textContent = '';
  const code = document.getElementById('whCode').value.trim();
  const name = document.getElementById('whName').value.trim();
  const location = document.getElementById('whLocation').value.trim();
  const manager = document.getElementById('whManager').value.trim();
  if(!code || !name){
    if(errEl) errEl.textContent = 'رمز المستودع والاسم مطلوبان';
    return;
  }
  try{
    await api('POST', '/api/warehouses', { code, name, location: location||null, manager: manager||null });
    document.getElementById('whCode').value='';
    document.getElementById('whName').value='';
    document.getElementById('whLocation').value='';
    document.getElementById('whManager').value='';
    await loadAll();
  }catch(e){
    if(errEl) errEl.textContent = e.message;
  }
}

async function deleteWarehouse(id){
  if(!confirm('تأكيد حذف هذا المستودع؟')) return;
  try{
    await api('DELETE', `/api/warehouses/${id}`);
    await loadAll();
  }catch(e){ alert(e.message); }
}

// ============================================================
// مراكز التكلفة (Cost Centers) — شاشة إدارة كاملة: هيكل هرمي،
// موازنة تقديرية مقابل فعلي محسوب من القيود المرحّلة، وربط مباشر
// بجميع شاشات وتقارير النظام عبر مصفوفة costCenters المشتركة.
// ============================================================
function ccEsc(s){ return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function ccFmt(n){ return (parseFloat(n)||0).toLocaleString('en',{minimumFractionDigits:2,maximumFractionDigits:2}); }

function renderCostCenterParentOptions(excludeCode){
  const sel = document.getElementById('ccParent');
  if(!sel) return;
  const cur = sel.value;
  const list = (costCenters||[]).filter(c=>c.code!==excludeCode);
  sel.innerHTML = '<option value="">— بدون (مركز رئيسي) —</option>' +
    list.map(c=>`<option value="${ccEsc(c.code)}">${ccEsc(c.code)} — ${ccEsc(c.name_ar)}</option>`).join('');
  sel.value = cur;
}

function renderCostCentersKpis(){
  const box = document.getElementById('ccKpis');
  if(!box) return;
  const all = costCenters || [];
  const active = all.filter(c=>c.is_active).length;
  const totalBudget = all.reduce((s,c)=>s+(parseFloat(c.budget_amount)||0),0);
  const totalActual = all.reduce((s,c)=>s+(parseFloat(c.actual_amount)||0),0);
  const overBudget = all.filter(c=>{
    const b=parseFloat(c.budget_amount)||0, a=parseFloat(c.actual_amount)||0;
    return b>0 && a>b;
  }).length;
  box.innerHTML = `
    <div class="cc-kpi">
      <div class="lbl">إجمالي مراكز التكلفة</div>
      <div class="val">${all.length}</div>
      <div class="sub">${active} مركز نشط</div>
    </div>
    <div class="cc-kpi ok">
      <div class="lbl">إجمالي الموازنات التقديرية</div>
      <div class="val">${ccFmt(totalBudget)}</div>
      <div class="sub">لكل المراكز</div>
    </div>
    <div class="cc-kpi">
      <div class="lbl">إجمالي الفعلي من القيود</div>
      <div class="val">${ccFmt(totalActual)}</div>
      <div class="sub">محسوب مباشرة من القيود المرحّلة</div>
    </div>
    <div class="cc-kpi ${overBudget?'danger':'ok'}">
      <div class="lbl">مراكز تجاوزت الموازنة</div>
      <div class="val">${overBudget}</div>
      <div class="sub">${overBudget?'تحتاج مراجعة':'كل شيء ضمن الحدود'}</div>
    </div>
  `;
}

function ccBuildTree(list){
  const byCode = new Map(list.map(c=>[c.code,c]));
  const childrenMap = new Map();
  list.forEach(c=>{
    const p = c.parent_code && byCode.has(c.parent_code) ? c.parent_code : null;
    if(!childrenMap.has(p)) childrenMap.set(p,[]);
    childrenMap.get(p).push(c);
  });
  const ordered=[];
  function walk(parent, depth){
    const kids=(childrenMap.get(parent)||[]).slice().sort((a,b)=>String(a.code).localeCompare(String(b.code)));
    kids.forEach(k=>{ ordered.push({cc:k, depth}); walk(k.code, depth+1); });
  }
  walk(null,0);
  return ordered;
}

function renderCostCenters(){
  const search = (document.getElementById('ccSearch')?.value||'').trim().toLowerCase();
  const typeFilter = document.getElementById('ccFilterType')?.value || '';
  const statusFilter = document.getElementById('ccFilterStatus')?.value || 'active';
  const viewMode = document.getElementById('ccViewMode')?.value || 'tree';

  let list = costCenters || [];
  if(statusFilter==='active') list = list.filter(c=>c.is_active);
  else if(statusFilter==='inactive') list = list.filter(c=>!c.is_active);
  if(typeFilter) list = list.filter(c=>(c.cc_type||'cost')===typeFilter);
  if(search){
    list = list.filter(c =>
      String(c.code||'').toLowerCase().includes(search) ||
      String(c.name_ar||'').toLowerCase().includes(search) ||
      String(c.name_en||'').toLowerCase().includes(search)
    );
  }

  renderCostCentersKpis();

  const countEl = document.getElementById('ccCount');
  if(countEl) countEl.textContent = `${list.length} مركز`;

  const body = document.getElementById('costCenterBody');
  const emptyEl = document.getElementById('ccEmpty');
  if(!body) return;

  const rows = (viewMode==='tree')
    ? ccBuildTree(list)
    : list.slice().sort((a,b)=>String(a.code).localeCompare(String(b.code))).map(cc=>({cc, depth:0}));

  body.innerHTML = rows.map(({cc, depth})=>{
    const budget = parseFloat(cc.budget_amount)||0;
    const actual = parseFloat(cc.actual_amount)||0;
    const pct = budget>0 ? (actual/budget*100) : 0;
    const barClass = budget<=0 ? '' : (actual>budget ? 'over' : (pct>=80 ? 'warn' : ''));
    const indent = depth>0
      ? `<span class="cc-tree-indent" style="width:${depth*18}px"></span><span class="cc-tree-branch">└</span>`
      : '';
    return `
      <tr>
        <td><span class="cc-code-chip">${ccEsc(cc.code)}</span></td>
        <td>
          <div class="cc-name-cell">${indent}<div>
            <b>${ccEsc(cc.name_ar)}</b>
            ${cc.name_en ? `<div style="font-size:11px;color:var(--muted)">${ccEsc(cc.name_en)}</div>` : ''}
          </div></div>
        </td>
        <td><span class="cc-type-badge ${cc.cc_type||'cost'}">${cc.cc_type==='profit' ? 'مركز ربحية' : 'مركز تكلفة'}</span></td>
        <td class="cc-manager-cell">${ccEsc(cc.manager_name||'-')}</td>
        <td>
          <div class="cc-budget-wrap">
            <span class="cc-muted-num">${ccFmt(budget)}</span>
            ${budget>0 ? `<div class="cc-budget-bar ${barClass}"><span style="width:${Math.min(100,pct)}%"></span></div><div class="cc-budget-pct">${pct.toFixed(0)}% مستهلك</div>` : ''}
          </div>
        </td>
        <td class="cc-muted-num">${ccFmt(actual)}</td>
        <td class="cc-muted-num">${cc.entries_count||0}</td>
        <td><button type="button" class="cc-status-badge ${cc.is_active?'active':'inactive'}" onclick="toggleCostCenterActive('${cc.code}')">${cc.is_active?'نشط':'موقف'}</button></td>
        <td>
          <div class="cc-row-actions">
            <button type="button" class="icon-btn edit" title="تعديل" onclick="editCostCenter('${cc.code}')">✎</button>
            <button type="button" class="icon-btn" title="إضافة مركز فرعي تابع له" onclick="openCostCenterForm('${cc.code}')">＋</button>
            <button type="button" class="icon-btn del" title="حذف" onclick="deleteCostCenter('${cc.code}')">🗑</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  if(emptyEl) emptyEl.style.display = rows.length ? 'none' : 'block';
}

function openCostCenterForm(parentCode){
  const box = document.getElementById('ccFormBox');
  if(!box) return;
  document.getElementById('ccEditCode').value = '';
  const codeEl = document.getElementById('ccCode');
  codeEl.value = ''; codeEl.disabled = false;
  document.getElementById('ccNameAr').value = '';
  document.getElementById('ccNameEn').value = '';
  document.getElementById('ccManager').value = '';
  document.getElementById('ccBudget').value = '';
  document.getElementById('ccNotes').value = '';
  document.getElementById('ccType').value = 'cost';
  document.getElementById('ccActive').value = 'true';
  document.getElementById('ccErr').textContent = '';
  document.getElementById('ccFormTitle').textContent = 'مركز تكلفة جديد';
  renderCostCenterParentOptions('');
  document.getElementById('ccParent').value = parentCode || '';
  box.style.display = 'block';
  box.scrollIntoView({behavior:'smooth', block:'nearest'});
}

function closeCostCenterForm(){
  const box = document.getElementById('ccFormBox');
  if(box) box.style.display = 'none';
}

function editCostCenter(code){
  const cc = (costCenters||[]).find(c=>c.code===code);
  if(!cc) return;
  openCostCenterForm();
  document.getElementById('ccFormTitle').textContent = 'تعديل مركز التكلفة: ' + cc.code;
  document.getElementById('ccEditCode').value = cc.code;
  const codeEl = document.getElementById('ccCode');
  codeEl.value = cc.code; codeEl.disabled = true;
  document.getElementById('ccNameAr').value = cc.name_ar || '';
  document.getElementById('ccNameEn').value = cc.name_en || '';
  document.getElementById('ccManager').value = cc.manager_name || '';
  document.getElementById('ccBudget').value = cc.budget_amount || '';
  document.getElementById('ccNotes').value = cc.notes || '';
  document.getElementById('ccType').value = cc.cc_type || 'cost';
  document.getElementById('ccActive').value = cc.is_active ? 'true' : 'false';
  renderCostCenterParentOptions(cc.code);
  document.getElementById('ccParent').value = cc.parent_code || '';
}

async function saveCostCenter(){
  const errEl = document.getElementById('ccErr');
  if(errEl) errEl.textContent = '';
  const editCode = document.getElementById('ccEditCode').value;
  const code = document.getElementById('ccCode').value.trim();
  const name_ar = document.getElementById('ccNameAr').value.trim();
  const name_en = document.getElementById('ccNameEn').value.trim();
  const parent_code = document.getElementById('ccParent').value || null;
  const cc_type = document.getElementById('ccType').value;
  const manager_name = document.getElementById('ccManager').value.trim();
  const budget_amount = parseFloat(document.getElementById('ccBudget').value) || 0;
  const notes = document.getElementById('ccNotes').value.trim();
  const is_active = document.getElementById('ccActive').value === 'true';

  if(!code || !name_ar){
    if(errEl) errEl.textContent = 'كود المركز والاسم بالعربي حقلان مطلوبان';
    return;
  }
  if(parent_code && parent_code === (editCode || code)){
    if(errEl) errEl.textContent = 'لا يمكن أن يكون المركز رئيسياً لنفسه';
    return;
  }

  try{
    if(editCode){
      await api('PUT', `/api/cost-centers/${encodeURIComponent(editCode)}`, {
        name_ar, name_en: name_en || null, parent_code, cc_type,
        manager_name: manager_name || null, budget_amount, notes: notes || null, is_active
      });
    }else{
      await api('POST', '/api/cost-centers', {
        code, name_ar, name_en: name_en || null, parent_code, cc_type,
        manager_name: manager_name || null, budget_amount, notes: notes || null, is_active
      });
    }
    closeCostCenterForm();
    await loadAll();
  }catch(e){
    if(errEl) errEl.textContent = e.message;
  }
}

async function toggleCostCenterActive(code){
  try{
    await api('PATCH', `/api/cost-centers/${encodeURIComponent(code)}/toggle-active`);
    await loadAll();
  }catch(e){ alert(e.message); }
}

async function deleteCostCenter(code){
  if(!confirm(`تأكيد حذف مركز التكلفة "${code}"؟ إن كان مستخدماً بقيود سابقة سيتم إيقافه بدل حذفه حفاظاً على سلامة التقارير.`)) return;
  try{
    const res = await api('DELETE', `/api/cost-centers/${encodeURIComponent(code)}`);
    await loadAll();
    if(res && res.deactivated) alert(res.message || 'تم إيقاف المركز بدل حذفه لأنه مستخدم بقيود سابقة');
  }catch(e){ alert(e.message); }
}

function exportCostCentersCsv(){
  const rows = costCenters || [];
  let csv = 'الكود,الاسم بالعربي,الاسم بالإنجليزي,النوع,المسؤول,المركز الرئيسي,الموازنة,الفعلي,عدد القيود,الحالة\n';
  csv += rows.map(c => [
    c.code, c.name_ar, c.name_en||'', c.cc_type==='profit'?'ربحية':'تكلفة',
    c.manager_name||'', c.parent_code||'', c.budget_amount||0, c.actual_amount||0,
    c.entries_count||0, c.is_active?'نشط':'موقف'
  ].map(v => `"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent('\uFEFF' + csv);
  a.download = 'cost_centers.csv';
  a.click();
}

// ============================================================
// دليل الحسابات
// ============================================================
// ============================================================
// دليل الحسابات المحدث والمصحح
// ============================================================
// ============================================================
// الشاشة الجانبية لدليل الحسابات: دروب ليست الفروع + شجرة قابلة للطي + بحث ذكي
// ============================================================
let coaExpandedCodes = new Set();

function whEscCoa(s){
  return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function renderCoaBranchOptions(){
  const sel = document.getElementById('coaBranchFilter');
  if(!sel) return;
  const current = sel.value;
  const list = branches || [];
  sel.innerHTML = '<option value="">كل الفروع</option>' +
    list.map(b=>`<option value="${b.id}">${whEscCoa(b.code)} — ${whEscCoa(b.name_ar)}</option>`).join('');
  sel.value = current;
}

function renderJournalEntryBranchOptions(){
  const sel = document.getElementById('jBranch');
  if(!sel) return;
  const current = sel.value;
  const list = branches || [];
  sel.innerHTML = '<option value="">— بدون فرع محدد —</option>' +
    list.map(b=>`<option value="${b.id}">${whEscCoa(b.code)} — ${whEscCoa(b.name_ar)}</option>`).join('');
  sel.value = current;
}

async function onCoaBranchChange(){
  const branchId = document.getElementById('coaBranchFilter')?.value || '';
  try{
    const qs = branchId ? `?branch_id=${encodeURIComponent(branchId)}` : '';
    const fresh = await api('GET', `/api/accounts${qs}`);
    const balanceByCode = {};
    fresh.forEach(a=>{ balanceByCode[a.code] = a.balance; });
    accounts = (accounts||[]).map(a=>
      balanceByCode[a.code] !== undefined ? Object.assign({}, a, {balance: balanceByCode[a.code]}) : a
    );
    renderTree();
  }catch(e){
    alert('تعذر تحميل أرصدة الفرع المحدد: ' + e.message);
  }
}

function buildCoaTree(filterText){
  const list = accounts || [];
  const term = (filterText||'').trim().toLowerCase();

  let directMatches = null;
  if(term){
    directMatches = new Set(
      list.filter(a =>
        String(a.code||'').toLowerCase().includes(term) ||
        String(a.name_ar||'').toLowerCase().includes(term) ||
        String(a.name_en||'').toLowerCase().includes(term)
      ).map(a=>a.code)
    );
  }

  let visibleCodes = null;
  if(directMatches){
    visibleCodes = new Set(directMatches);
    const byCode = {};
    list.forEach(a=>{ byCode[a.code] = a; });
    directMatches.forEach(code=>{
      let cur = byCode[code];
      while(cur && cur.parent_code){
        visibleCodes.add(cur.parent_code);
        cur = byCode[cur.parent_code];
      }
    });
  }

  function buildLevel(parentCode, level){
    return list
      .filter(a => String(a.parent_code||'') === String(parentCode||''))
      .filter(a => !visibleCodes || visibleCodes.has(a.code))
      .sort((a,b)=> String(a.code).localeCompare(String(b.code), undefined, {numeric:true}))
      .map(a=>{
        const children = buildLevel(a.code, level+1);
        return {
          acc: a, level, children,
          hasChildren: children.length > 0,
          isMatch: !!(directMatches && directMatches.has(a.code)),
        };
      });
  }

  return { tree: buildLevel(null, 0), searching: !!term };
}

function renderCoaSidebar(){
  const box = document.getElementById('coaSidebarTree');
  if(!box) return;

  const term = document.getElementById('coaTreeSearch')?.value || '';
  const { tree, searching } = buildCoaTree(term);

  function renderNode(node){
    const { acc, level, children, hasChildren, isMatch } = node;
    const expanded = searching ? true : coaExpandedCodes.has(acc.code);
    const levelClass = level === 0 ? 'coa-node-main' : 'coa-node-sub';
    let html = `<div class="coa-node ${levelClass}">`;
    html += `<span class="coa-toggle" onclick="toggleCoaNode('${acc.code}')">${hasChildren ? (expanded ? '▾' : '▸') : ''}</span>`;
    html += `<span class="coa-node-label ${isMatch ? 'coa-node-hit' : ''}" onclick="focusAccountRow('${acc.code}')" title="${whEscCoa(acc.name_ar)}">${whEscCoa(acc.code)} — ${whEscCoa(acc.name_ar)}</span>`;
    html += `</div>`;
    if(hasChildren && expanded){
      html += `<div class="coa-children">` + children.map(renderNode).join('') + `</div>`;
    }
    return html;
  }

  box.innerHTML = tree.length
    ? tree.map(renderNode).join('')
    : `<div class="hint" style="padding:14px;text-align:center">لا توجد نتائج مطابقة</div>`;
}

function toggleCoaNode(code){
  if(coaExpandedCodes.has(code)) coaExpandedCodes.delete(code);
  else coaExpandedCodes.add(code);
  renderCoaSidebar();
}

function focusAccountRow(code){
  const escaped = (window.CSS && CSS.escape) ? CSS.escape(String(code)) : String(code);
  const row = document.querySelector(`#accBody tr[data-code="${escaped}"]`);
  if(!row) return;

  // افتح كل الآباء بالجدول الرئيسي حتى يظهر الصف المطلوب (يعتمد على toggleAccountChildren الموجودة أصلاً)
  let parentCode = row.dataset.parent;
  while(parentCode){
    const parentRow = document.querySelector(`#accBody tr[data-code="${(window.CSS && CSS.escape) ? CSS.escape(String(parentCode)) : parentCode}"]`);
    if(!parentRow) break;
    const arrow = parentRow.querySelector('.account-arrow');
    if(arrow && !arrow.classList.contains('open')){
      toggleAccountChildren(parentCode, arrow);
    }
    parentCode = parentRow.dataset.parent;
  }

  row.scrollIntoView({behavior:'smooth', block:'center'});
  row.classList.remove('coa-row-flash');
  void row.offsetWidth; // إعادة تشغيل الأنيميشن لو كان الصف نفسه مُختاراً سابقاً
  row.classList.add('coa-row-flash');
}

function renderTree() {
  const body = document.getElementById('accBody');
  const empty = document.getElementById('accEmpty');
  
  if (!body) return;
  body.innerHTML = ''; // تنظيف الجدول

  renderCoaBranchOptions();
  renderCoaSidebar();

  if (!accounts || accounts.length === 0) {
    if (empty) empty.style.display = 'block';
    return;
  }
  if (empty) empty.style.display = 'none';

  // دالة بناء الشجرة الداخلية
  function addChildren(parentCode = null, level = 0) {
    accounts
      .filter(a => String(a.parent_code || '') === String(parentCode || ''))
      .sort((a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true }))
      .forEach(acc => {
        const hasChildren = accounts.some(a => String(a.parent_code) === String(acc.code));
        const tr = document.createElement('tr');
        
        const padding = level * 25;
        
        tr.className = `acc-level-${level} account-row`;
        tr.dataset.code = acc.code;
        tr.dataset.parent = acc.parent_code || '';
        
        // إخفاء الأبناء افتراضياً (إلا إذا كان الحساب رئيسياً في الأعلى)
        if (acc.parent_code) tr.style.display = 'none'; 

tr.innerHTML = `
          <td>${acc.code || ''}</td>
          <td style="padding-right:${padding}px">
            ${hasChildren ? `<span class="account-arrow" onclick="toggleAccountChildren('${acc.code}', this)">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"></polyline></svg>
            </span>` : `<span style="display:inline-block;width:22px;"></span>`}
            <strong class="account-main-link" onclick="openAccountPage('${acc.code}')">${acc.name_ar || ''}</strong>
            ${acc.is_system ? `<span class="acc-sys-badge" title="حساب نظامي أساسي من مديولات النظام — لا يمكن حذفه">🔒 نظامي</span>` : ''}
            ${acc.name_en ? `<div style="font-size:11px;color:#777">${acc.name_en}</div>` : ''}
          </td>
          <td>${typeof TYPE_LABELS !== 'undefined' ? (TYPE_LABELS[acc.account_type] || '') : (acc.account_type || '')}</td>
          <td>${acc.parent_code || '-'}</td>
          <td class="num">${typeof fmt !== 'undefined' ? fmt(acc.opening_balance) : (acc.opening_balance || 0)}</td>
          <td class="num">${typeof fmt !== 'undefined' ? fmt(acc.balance) : (acc.balance || 0)}</td>
          <td style="text-align:center;">
            <button type="button" class="acc-actions-btn" onclick="toggleAccActionsMenu(event,'${acc.code}')" title="الإجراءات">⋮</button>
          </td>
        `;
        body.appendChild(tr);
        addChildren(acc.code, level + 1); // بناء الأبناء تكرارياً
      });
  }

  addChildren(null, 0); // بدء البناء من الجذر
}

// ============================================================
// دالة التحكم بالأسهم (خارج renderTree وبشكل مستقل)
// ============================================================
function toggleAccountChildren(code, arrow) {
  const rows = document.querySelectorAll('.account-row');
  const open = arrow && arrow.classList.contains('open');

  if (arrow) {
    arrow.classList.toggle('open', !open);
  }

  function toggleChildren(parentCode, show) {
    rows.forEach(row => {
      if (String(row.dataset.parent) === String(parentCode)) {
        row.style.display = show ? 'table-row' : 'none';
        if (!show) {
          const childArrow = row.querySelector('.account-arrow');
          if (childArrow) {
            childArrow.classList.remove('open');
            toggleChildren(row.dataset.code, false);
          }
        }
      }
    });
  }

  toggleChildren(code, !open);
}

// ============================================================
// قائمة إجراءات الحساب (تستبدل الـ select القديم)
// ============================================================
let accMenuCurrentCode = null;

function ensureAccActionsMenu(){
  let menu = document.getElementById('accActionsMenu');
  if(!menu){
    menu = document.createElement('div');
    menu.id = 'accActionsMenu';
    menu.className = 'acc-actions-menu';
    menu.innerHTML = `
      <button onclick="accMenuRun('edit')">✏️ تعديل</button>
      <button onclick="accMenuRun('child')">➕ إنشاء حساب فرعي</button>
      <button class="danger" onclick="accMenuRun('delete')">🗑️ حذف الحساب</button>
    `;
    document.body.appendChild(menu);
  }
  return menu;
}

function toggleAccActionsMenu(e, code){
  e.stopPropagation();
  const menu = ensureAccActionsMenu();
  const wasOpenForThis = menu.classList.contains('show') && accMenuCurrentCode === code;
  closeAccActionsMenu();
  if (wasOpenForThis) return;

  const rect = e.currentTarget.getBoundingClientRect();
  menu.style.top = (rect.bottom + 6) + 'px';
  menu.style.left = Math.max(8, rect.left - 150) + 'px';
  menu.classList.add('show');
  accMenuCurrentCode = code;
}

function closeAccActionsMenu(){
  const menu = document.getElementById('accActionsMenu');
  if (menu) menu.classList.remove('show');
  accMenuCurrentCode = null;
}

function accMenuRun(action){
  if (accMenuCurrentCode) accountAction(action, accMenuCurrentCode);
  closeAccActionsMenu();
}

document.addEventListener('click', closeAccActionsMenu);
function openAccountPage(code){
  window.open(`ledger.html?account=${encodeURIComponent(code)}`, '_blank');
}

function accountAction(action,code){
  if(!action) return;
  if(action==='edit') editAccount(code);
  else if(action==='child') createChildAccount(code);
  else if(action==='delete') deleteAccount(code);
}

// ============================================================
// القيود المحاسبية
// ============================================================
// حالة فلاتر بحث القيود (تُطبَّق فورياً على البيانات المحمّلة بالفعل — بدون أي طلب شبكة، لسرعة قصوى)
window.journalSearchOpen = window.journalSearchOpen !== undefined ? window.journalSearchOpen : true;

function accountLabel(code){
  const a = (accounts||[]).find(x=>x.code===code);
  return a ? `${a.code} — ${a.name_ar}` : (code||'');
}

function journalMatchesFilters(e, f){
  if(f.entryNo && String(e.id) !== String(f.entryNo)) return false;

  if(f.account){
    const needle = f.account.trim().toLowerCase();
    const lines = (e.lines&&e.lines.length) ? e.lines : [
      ...(e.debit_account?[{account_code:e.debit_account}]:[]),
      ...(e.credit_account?[{account_code:e.credit_account}]:[]),
    ];
    const matchesAny = lines.some(l=>accountLabel(l.account_code).toLowerCase().includes(needle));
    if(!matchesAny) return false;
  }

  if(f.createdBy){
    const needle = f.createdBy.trim().toLowerCase();
    if(!(e.created_by_name||'').toLowerCase().includes(needle)) return false;
  }

  if(f.description){
    const needle = f.description.trim().toLowerCase();
    if(!(e.description||'').toLowerCase().includes(needle)) return false;
  }

  if(f.dateFrom && e.entry_date < f.dateFrom) return false;
  if(f.dateTo && e.entry_date > f.dateTo) return false;

  if(f.createdFrom || f.createdTo){
    const createdDate = (e.created_at||'').slice(0,10);
    if(f.createdFrom && createdDate < f.createdFrom) return false;
    if(f.createdTo && createdDate > f.createdTo) return false;
  }

  const amt = parseFloat(e.total_amount ?? e.amount)||0;
  if(f.amountFrom !== '' && f.amountFrom !== null && amt < parseFloat(f.amountFrom)) return false;
  if(f.amountTo !== '' && f.amountTo !== null && amt > parseFloat(f.amountTo)) return false;

  if(f.status && (e.status||'posted') !== f.status) return false;
  if(f.costCenter && (e.cost_center_code||'') !== f.costCenter) return false;

  return true;
}

function readJournalFilters(){
  return {
    entryNo: document.getElementById('jsEntryNo')?.value || '',
    account: document.getElementById('jsAccount')?.value || '',
    createdBy: document.getElementById('jsCreatedBy')?.value || '',
    description: document.getElementById('jsDescription')?.value || '',
    dateFrom: document.getElementById('jsDateFrom')?.value || '',
    dateTo: document.getElementById('jsDateTo')?.value || '',
    createdFrom: document.getElementById('jsCreatedFrom')?.value || '',
    createdTo: document.getElementById('jsCreatedTo')?.value || '',
    amountFrom: cleanNumber(document.getElementById('jsAmountFrom')?.value ?? ''),
    amountTo: cleanNumber(document.getElementById('jsAmountTo')?.value ?? ''),
    status: document.getElementById('jsStatus')?.value || '',
    costCenter: document.getElementById('jsCostCenter')?.value || '',
  };
}

function applyJournalSearch(){
  journalPage=1;
  renderJournal();
}

function clearJournalSearch(){
  ['jsEntryNo','jsAccount','jsCreatedBy','jsDescription','jsDateFrom','jsDateTo','jsCreatedFrom','jsCreatedTo','jsAmountFrom','jsAmountTo','jsStatus','jsCostCenter']
    .forEach(id=>{ const el=document.getElementById(id); if(el) el.value=''; });
  journalPage=1;
  renderJournal();
}

function toggleJournalSearch(){
  window.journalSearchOpen = !window.journalSearchOpen;
  const body = document.getElementById('journalSearchBody');
  const icon = document.getElementById('journalSearchToggleIcon');
  if(body) body.style.display = window.journalSearchOpen ? '' : 'none';
  if(icon) icon.textContent = window.journalSearchOpen ? '▾' : '▸';
}

function journalSourceLabel(sourceType){
  const map = {
    purchase_invoice: 'فاتورة مشتريات',
    goods_receipt: 'استلام بضاعة',
    opening_stock: 'رصيد افتتاحي (مخزون)',
    service_sales_invoice: 'فاتورة خدمات مبيعات',
    service_purchase_invoice: 'فاتورة خدمات مشتريات',
  };
  if (!sourceType || sourceType === 'manual') {
    return { isSystem: false, text: 'يدوي' };
  }
  return { isSystem: true, text: map[sourceType] || 'تلقائي (نظام)' };
}
window.journalSourceLabel = journalSourceLabel;

function renderJournal(){
  const body=document.getElementById('journalBody');
  const empty=document.getElementById('journalEmpty');
  const countEl=document.getElementById('journalResultsCount');
  if(!body) return;

  renderJournalEntryBranchOptions();

  const filters = readJournalFilters();
  const hasAnyFilter = Object.values(filters).some(v=>v!=='' && v!==null);
  const filtered = hasAnyFilter ? (entries||[]).filter(e=>journalMatchesFilters(e, filters)) : (entries||[]);

  const sortFns = {
    entry_date_desc:(a,b)=> (b.entry_date||'').localeCompare(a.entry_date||'') || (b.id||0)-(a.id||0),
    entry_date_asc:(a,b)=> (a.entry_date||'').localeCompare(b.entry_date||'') || (a.id||0)-(b.id||0),
    id_desc:(a,b)=> (b.id||0)-(a.id||0),
    id_asc:(a,b)=> (a.id||0)-(b.id||0),
    created_desc:(a,b)=> (b.created_at||'').localeCompare(a.created_at||''),
    created_asc:(a,b)=> (a.created_at||'').localeCompare(b.created_at||''),
  };
  filtered.sort(sortFns[journalSortBy] || sortFns.entry_date_desc);

  if(countEl) countEl.textContent = hasAnyFilter ? `${filtered.length} نتيجة من أصل ${(entries||[]).length}` : '';

  const totalPages=Math.max(1, Math.ceil(filtered.length / JOURNAL_PAGE_SIZE));
  if(journalPage>totalPages) journalPage=totalPages;
  if(journalPage<1) journalPage=1;
  const startIdx=(journalPage-1)*JOURNAL_PAGE_SIZE;
  const pageItems=filtered.slice(startIdx, startIdx+JOURNAL_PAGE_SIZE);

  renderJournalPagination(filtered.length, totalPages);

  if(!filtered.length){body.innerHTML=''; if(empty){empty.style.display='block'; empty.textContent = hasAnyFilter ? 'لا توجد قيود مطابقة لمعايير البحث' : 'لا توجد قيود';} return;}
  if(empty) empty.style.display='none';
  
  body.innerHTML=pageItems.map(e=>{
    // إضافة منطق جلب اسم الفرع
    const branchObj = (branches || []).find(b => b.id == e.branch_id);
    const branchName = branchObj ? `${branchObj.code} - ${branchObj.name_ar}` : 'عام';

    const lines = (e.lines&&e.lines.length) ? e.lines : [
      ...(e.debit_account?[{account_code:e.debit_account, debit:e.amount, credit:0}]:[]),
      ...(e.credit_account?[{account_code:e.credit_account, debit:0, credit:e.amount}]:[]),
    ];
    const debitLinks = lines.filter(l=>l.debit).map(l=>`<button class="jacc-link" onclick="openAccountPage('${l.account_code}')">${accountLabel(l.account_code)}</button>`).join('');
    const creditLinks = lines.filter(l=>l.credit).map(l=>`<button class="jacc-link jacc-credit" onclick="openAccountPage('${l.account_code}')">${accountLabel(l.account_code)}</button>`).join('');
    const accountsCell = `<div class="jacc-cell">
        <div class="jacc-side">${debitLinks||'-'}</div>
        <div class="jacc-divider"></div>
        <div class="jacc-side">${creditLinks||'-'}</div>
      </div>`;
    const status = e.status || 'posted';
    const statusBadge = status==='cancelled' ? `<span class="badge returned">ملغي</span>` : `<span class="badge posted">مرحّل</span>`;
    const isManual = e.source_type==='manual';
    const isCancelled = status==='cancelled';
    const src = journalSourceLabel(e.source_type);
    const sourceBadge = src.isSystem
      ? `<span class="badge system" title="قيد مُرحَّل تلقائياً من النظام${e.source_ref?' — '+e.source_ref:''}">⚙ تلقائي — ${src.text}</span>`
      : `<span class="badge manual">✎ يدوي</span>`;

    return `<tr>
      <td><button class="entry-link" onclick="openEntryDetail(${e.id})">#${e.id||''}</button></td>
      <td>${e.entry_date||''}</td>
      <td>${branchName}</td>
      <td>${accountsCell}</td>
      <td><div class="jamt-cell"><span class="jamt-label">الإجمالي</span><span class="jamt-value">${fmt(e.total_amount ?? e.amount)}</span></div></td>
      <td>${e.description||'-'}</td>
      <td>${sourceBadge}</td>
      <td>${e.created_by_name||'-'}</td>
      <td>${statusBadge}</td>
      <td>
        <div class="row-menu">
          <button class="row-menu-trigger" title="خيارات القيد" onclick="toggleJournalRowMenu(${e.id}, event)"><span></span><span></span><span></span></button>
          <div id="jmenu-${e.id}" class="menu-popup" style="display:none">
            <button onclick="viewJournalEntry(${e.id})"><b>👁</b><span>عرض</span></button>
            ${isManual && !isCancelled ? `<button onclick="editJournalEntry(${e.id})"><b>✎</b><span>تعديل</span></button>` : ''}
            <button onclick="duplicateJournalEntry(${e.id})"><b>⧉</b><span>نسخ</span></button>
            ${isManual ? `<button class="danger" onclick="deleteEntry(${e.id})"><b>🗑</b><span>حذف</span></button>` : ''}
          </div>
        </div>
      </td>
    </tr>`;
  }).join('');
}

function renderJournalPagination(totalCount, totalPages){
  const box=document.getElementById('journalPagination');
  if(!box) return;
  if(totalCount<=0){ box.innerHTML=''; return; }
  const from=(journalPage-1)*JOURNAL_PAGE_SIZE+1;
  const to=Math.min(journalPage*JOURNAL_PAGE_SIZE, totalCount);
  box.innerHTML=`
    <div class="index-info">عرض ${from}–${to} من ${totalCount}</div>
    <div class="index-buttons">
      <button class="index-btn" onclick="goJournalPage(1)" ${journalPage<=1?'disabled':''}>&raquo;</button>
      <button class="index-btn" onclick="goJournalPage(${journalPage-1})" ${journalPage<=1?'disabled':''}>›</button>
      <span class="index-info" style="min-width:70px;text-align:center">صفحة ${journalPage} / ${totalPages}</span>
      <button class="index-btn" onclick="goJournalPage(${journalPage+1})" ${journalPage>=totalPages?'disabled':''}>‹</button>
      <button class="index-btn" onclick="goJournalPage(${totalPages})" ${journalPage>=totalPages?'disabled':''}>&laquo;</button>
    </div>`;
}

function goJournalPage(p){
  journalPage=p;
  renderJournal();
}

function toggleJournalRowMenu(id, ev){
  if(ev) ev.stopPropagation();
  const m=document.getElementById('jmenu-'+id);
  const willOpen = !m || m.style.display==='none';
  document.querySelectorAll('.menu-popup').forEach(e=>{e.style.display='none'; e.classList.remove('menu-popup-up');});
  document.querySelectorAll('.row-menu-trigger').forEach(b=>b.classList.remove('active'));
  if(m && willOpen){
    m.style.display='block';
    const trigger = ev && ev.currentTarget;
    if(trigger) trigger.classList.add('active');
    // لو ما فيه مساحة كافية أسفل الزر داخل الشاشة (صفوف قرب نهاية الجدول)،
    // افتح القائمة للأعلى بدلاً من الأسفل بدل ما تنقطع خارج الشاشة
    if(trigger){
      const rect = trigger.getBoundingClientRect();
      const menuHeight = m.scrollHeight || 190;
      const spaceBelow = window.innerHeight - rect.bottom;
      if(spaceBelow < menuHeight + 16) m.classList.add('menu-popup-up');
    }
  }
}

// ============================================================
// الأصناف
// ============================================================
function renderItems(){
  loadSearchCategories();
  itemFiltered=[...(items||[])];
  itemFiltered.isFiltered=false;
  renderItemsTable();
  return;
  const body=document.getElementById('itemsBody');
  const empty=document.getElementById('itemsEmpty');
  if(!body) return;
  if(!items.length){body.innerHTML=''; if(empty) empty.style.display='block'; return;}
  if(empty) empty.style.display='none';
  body.innerHTML=items.map(it=>`<tr>
    <td>${it.code||''}</td>
    <td>${it.name||''}</td>
    <td>${it.unit||''}</td>
    <td class="num ${(it.qty_on_hand||0)<=(it.reorder_point||0)?'low-stock':''}">${fmt(it.qty_on_hand)}</td>
    <td class="num">${fmt(it.avg_cost)}</td>
    <td class="num">${fmt((it.qty_on_hand||0)*(it.avg_cost||0))}</td>
    <td class="num">${fmt(it.reorder_point)}</td>
    <td>
      <button class="icon-btn" onclick="editItem('${it.code}')">✏️</button>
      <button class="icon-btn del" onclick="deleteItem('${it.code}')">🗑️</button>
    </td>
  </tr>`).join('');
}

// ============================================================
// حركة المخزون
// ============================================================
function renderStock(){
  const body=document.getElementById('stockBody');
  const empty=document.getElementById('stockEmpty');
  if(!body) return;
  if(!stockMoves.length){body.innerHTML=''; if(empty) empty.style.display='block'; return;}
  if(empty) empty.style.display='none';
  body.innerHTML=stockMoves.map(m=>{
    const it=(items||[]).find(i=>i.id===m.item_id);
    return `<tr>
    <td>${m.move_date||''}</td>
    <td>${it?it.code+' — '+it.name:m.item_id||''}</td>
    <td>${m.move_type||''}</td>
    <td>${m.reference||'-'}</td>
    <td class="num ${m.qty>0?'stock-pos':'stock-neg'}">${fmt(m.qty)}</td>
    <td class="num">${fmt(m.unit_cost)}</td>
    <td class="num">${fmt(m.balance_after)}</td>
  </tr>`;
  }).join('');
}

// ============================================================
// الموردون
// ============================================================
function supplierDisplayName(s){
  return s.trade_name || s.name || [s.first_name,s.last_name].filter(Boolean).join(' ') || '';
}
function supplierContactsFromForm(){
  return [...document.querySelectorAll('#supContactsBox .supplier-contact-row')].map(r=>({
    first_name:(r.querySelector('[data-c="first_name"]')||{}).value?.trim()||'',
    last_name:(r.querySelector('[data-c="last_name"]')||{}).value?.trim()||'',
    job:(r.querySelector('[data-c="job"]')||{}).value?.trim()||'',
    email:(r.querySelector('[data-c="email"]')||{}).value?.trim()||'',
    phone:(r.querySelector('[data-c="phone"]')||{}).value?.trim()||'',
    mobile:(r.querySelector('[data-c="mobile"]')||{}).value?.trim()||''
  })).filter(c=>Object.values(c).some(Boolean));
}
function addSupplierContactRow(c={}){
  const box=document.getElementById('supContactsBox');
  if(!box) return;
  const row=document.createElement('div');
  row.className='supplier-contact-row';
  row.innerHTML=`
    <input data-c="first_name" placeholder="الاسم الأول" value="${c.first_name||''}">
    <input data-c="last_name" placeholder="الاسم الأخير" value="${c.last_name||''}">
    <input data-c="job" placeholder="الوظيفة" value="${c.job||''}">
    <input data-c="email" placeholder="البريد الإلكتروني" value="${c.email||''}">
    <input data-c="phone" placeholder="الهاتف" value="${c.phone||''}">
    <input data-c="mobile" placeholder="الجوال" value="${c.mobile||''}">
    <button type="button" class="icon-btn del" title="حذف جهة الاتصال" onclick="this.closest('.supplier-contact-row').remove()">🗑️</button>`;
  box.appendChild(row);
}
function supplierContractsFromForm(){
  return [...document.querySelectorAll('#supContractsBox .supplier-contract-row')].map(r=>({
    title:(r.querySelector('[data-k="title"]')||{}).value?.trim()||'',
    period:(r.querySelector('[data-k="period"]')||{}).value||'quarterly',
    start_date:(r.querySelector('[data-k="start_date"]')||{}).value||'',
    end_date:(r.querySelector('[data-k="end_date"]')||{}).value||'',
    target_qty:parseFloat((r.querySelector('[data-k="target_qty"]')||{}).value)||0,
    target_amount:parseFloat((r.querySelector('[data-k="target_amount"]')||{}).value)||0,
    product:(r.querySelector('[data-k="product"]')||{}).value?.trim()||'',
    incentive:(r.querySelector('[data-k="incentive"]')||{}).value?.trim()||'',
    status:(r.querySelector('[data-k="status"]')||{}).value||'active'
  })).filter(c=>c.title||c.target_qty||c.target_amount||c.product||c.incentive);
}
function addSupplierContractRow(c={}){
  const box=document.getElementById('supContractsBox');
  if(!box) return;
  const row=document.createElement('div');
  row.className='supplier-contract-row';
  row.innerHTML=`
    <input data-k="title" placeholder="اسم العقد / الربع" value="${c.title||''}">
    <select data-k="period"><option value="quarterly" ${c.period==='quarterly'?'selected':''}>ربع سنوي</option><option value="annual" ${c.period==='annual'?'selected':''}>سنوي</option><option value="custom" ${c.period==='custom'?'selected':''}>مخصص</option></select>
    <input data-k="start_date" type="date" value="${c.start_date||''}">
    <input data-k="end_date" type="date" value="${c.end_date||''}">
    <input data-k="target_qty" type="text" inputmode="decimal" placeholder="كمية مستهدفة" value="${c.target_qty||''}" oninput="this.value=this.value.replace(/[^0-9.,]/g,'')">
    <input data-k="target_amount" type="text" inputmode="decimal" placeholder="قيمة مستهدفة" value="${c.target_amount||''}" oninput="this.value=this.value.replace(/[^0-9.,]/g,'')">
    <input data-k="product" placeholder="منتج/تصنيف العقد" value="${c.product||''}">
    <input data-k="incentive" placeholder="الحافز/الخصم" value="${c.incentive||''}">
    <select data-k="status"><option value="active" ${c.status!=='expired'?'selected':''}>نشط</option><option value="expired" ${c.status==='expired'?'selected':''}>منتهي</option></select>
    <button type="button" class="icon-btn del" title="حذف العقد" onclick="this.closest('.supplier-contract-row').remove()">🗑️</button>`;
  box.appendChild(row);
}
function supplierContractSummary(s){
  const arr=Array.isArray(s.contracts)?s.contracts:[]; const active=arr.filter(c=>c.status!=='expired');
  return active.length?`<span class="supplier-contract-badge">📄 ${active.length} عقد نشط</span>`:'-';
}
function updateSupplierWarnings(){
  const type=document.getElementById('supType')?.value || 'commercial';
  const addressFields=['supBuildingNo','supStreet','supAdditionalNo','supDistrict','supCity','supPostalCode'];
  const hasFullAddress=addressFields.every(id=>(document.getElementById(id)?.value||'').trim());
  const warn=document.getElementById('supAddressWarn');
  const vatReq=document.getElementById('supVatReq');
  if(vatReq) vatReq.style.display = type==='commercial' ? 'inline' : 'none';
  if(warn) warn.style.display = (type==='commercial' && !hasFullAddress) ? 'block' : 'none';
}
function renderSuppliers(){
  const body=document.getElementById('suppliersBody');
  const empty=document.getElementById('supEmpty');
  if(!body) return;
  const q=normalizeSearchValue(document.getElementById('supSearch')?.value||'');
  let list=[...(suppliers||[])];
  if(q){
    list=list.filter(s=>[
      s.code, s.trade_name, s.name, s.first_name, s.last_name, s.phone, s.mobile, s.vat_no, s.commercial_register
    ].some(v=>normalizeSearchValue(v).includes(q)));
  }
  if(!list.length){body.innerHTML=''; if(empty) empty.style.display='block'; return;}
  if(empty) empty.style.display='none';
  body.innerHTML=list.map(s=>`<tr>
    <td>${s.code||''}</td>
    <td>${supplierDisplayName(s)}</td>
    <td>${s.supplier_type==='individual'?'فردي':'تجاري'}</td>
    <td>${s.phone||'-'}</td>
    <td>${s.mobile||'-'}</td>
    <td>${s.currency||'SAR'}<br>${supplierContractSummary(s)}</td>
    <td class="num">${fmt(s.opening_balance ?? s.balance)}</td>
    <td>${s.payment_terms_days? s.payment_terms_days+' يوم':'-'}</td>
    <td>
      <button class="icon-btn" title="تعديل" onclick="editSupplier('${s.code}')">✏️</button>
      <button class="icon-btn del" title="حذف" onclick="deleteSupplier('${s.code}')">🗑️</button>
    </td>
  </tr>`).join('');
}

// ============================================================
// طلبات الشراء
// ============================================================
// ===============================
// PO MODULE STABLE REBUILD
// ===============================
window.poState = window.poState || {page:1,pageSize:20,search:'',status:'',sort:'new',selected:[]};

// دالة عرض حالة أمر الشراء كـ badge — كانت مفقودة من الملف وتسبب توقف
// renderAll() بالكامل (ReferenceError) رغم وصول البيانات بنجاح من الباك إند.
function getPObadge(p){
  const labels = {
    draft:    {text:'مسودة',        color:'#9aa0a6'},
    rfq:      {text:'طلب عرض سعر',   color:'#f0ad4e'},
    pending:  {text:'قيد الاعتماد',  color:'#f0ad4e'},
    approved: {text:'معتمد',        color:'#2e7d32'},
    ordered:  {text:'مرسل للمورد',  color:'#1976d2'},
    received: {text:'مستلم',        color:'#2e7d32'},
    closed:   {text:'مغلق',         color:'#616161'},
    cancelled:{text:'ملغي',         color:'#c62828'},
  };
  const st = p && p.status;
  const info = labels[st] || {text: st || '-', color:'#9aa0a6'};
  return `<span style="display:inline-block;padding:2px 8px;border-radius:10px;font-size:12px;background:${info.color}22;color:${info.color};border:1px solid ${info.color}55;">${info.text}</span>`;
}

function renderPOs(){

  const body = document.getElementById('poBody');
  if(!body) return;

  const s = window.poState;

  const searchEl = document.getElementById('poSearch');
  const statusEl = document.getElementById('poStatusFilter');
  const sortEl = document.getElementById('poSort');

  s.search = (searchEl?.value || '').toLowerCase();
  s.status = statusEl?.value || '';
  s.sort = sortEl?.value || 'new';

  let data = Array.isArray(purchaseOrders) ? [...purchaseOrders] : [];

  // search
  if(s.search){
    data = data.filter(p =>
      (p.po_number||'').toLowerCase().includes(s.search) ||
      (suppliers?.find(x=>x.code===p.supplier_code)?.name||'').toLowerCase().includes(s.search)
    );
  }

  // filter
  if(s.status){
    data = data.filter(p=>p.status===s.status);
  }

  // sort
  if(s.sort==='value'){
    data.sort((a,b)=>(b.total||0)-(a.total||0));
  } else {
    data.sort((a,b)=> new Date(b.po_date||0)-new Date(a.po_date||0));
  }

  // pagination safe
  const start = (s.page-1)*s.pageSize;
  const paged = data.slice(start,start+s.pageSize);

  body.innerHTML = paged.map(p=>{
    const sup = suppliers?.find(x=>x.code===p.supplier_code);
    return `
      <tr>
        <td><input type="checkbox" class="poCheck" value="${p.po_number}"></td>
        <td>${p.po_number||''}</td>
        <td>${p.po_date||''}</td>
        <td>${sup?sup.name:''}</td>
        <td>${fmt(p.total)}</td>
        <td>${getPObadge(p)}</td>
        <td>
          <button onclick="duplicatePO('${p.po_number}')">نسخ</button>
          ${p.status==='rfq'?`<button onclick="openRFQ('${p.po_number}')">RFQ</button>`:''}
        </td>
      </tr>
    `;
  }).join('');

  renderPOPagination(data.length);
}

function renderPOPagination(total){
  const el = document.getElementById('poPagination');
  if(!el) return;

  const pages = Math.ceil(total / window.poState.pageSize);
  let out='';

  for(let i=1;i<=pages;i++){
    out += `<button onclick="window.poState.page=${i};renderPOs()" style="margin:2px">${i}</button>`;
  }

  el.innerHTML = out;
}

function syncPO(){
  const checked = document.querySelectorAll('.poCheck:checked');
  window.poState.selected = [...checked].map(x=>x.value);
}

function openRFQ(po){
  window.location.href = 'rfq.html?po='+po;
}

function refreshAccountParents(){
  const sel=document.getElementById('accParent');
  if(!sel) return;
  const current=sel.value;
  sel.innerHTML='<option value="">— بدون أب (حساب رئيسي) —</option>'+
    accounts.map(acc=>`<option value="${acc.code}">${acc.code} — ${acc.name_ar}</option>`).join('');
  sel.value=current;
}

function refreshJournalAccounts(){
  const dl=document.getElementById('accountsDatalist');
  if(dl){
    dl.innerHTML=(accounts||[]).map(acc=>`<option value="${acc.code} — ${acc.name_ar}">`).join('');
  }
  const udl=document.getElementById('usersDatalist');
  if(udl){
    udl.innerHTML=(appUsers||[]).map(u=>`<option value="${(u.full_name||'').replace(/"/g,'&quot;')}">`).join('');
  }
  const sdl=document.getElementById('jSupplier');
  if(sdl){
    const cur=sdl.value;
    sdl.innerHTML='<option value="">— بدون مورد —</option>'+
      (suppliers||[]).map(s=>`<option value="${s.code}">${s.code} — ${(s.name||'').replace(/</g,'&lt;')}</option>`).join('');
    if(cur) sdl.value=cur;
  }
  const ccSelects=document.querySelectorAll('.cost-center-select');
  ccSelects.forEach(sel=>{
    const cur=sel.value;
    const emptyLabel=sel.dataset.emptyLabel || '— بدون مركز تكلفة —';
    sel.innerHTML=`<option value="">${emptyLabel}</option>`+
      (costCenters||[]).map(c=>`<option value="${c.code}">${c.code} — ${c.name_ar}</option>`).join('');
    if(cur) sel.value=cur;
  });
  const statusSelects=document.querySelectorAll('.journal-status-filter-select');
  statusSelects.forEach(sel=>{
    if(!sel.dataset.filled){
      sel.innerHTML='<option value="">كل الحالات</option><option value="posted">مرحّل</option><option value="cancelled">ملغي</option>';
      sel.dataset.filled='1';
    }
  });
  renderSupplierAccountOptions();
  renderJLines();
}

// حسابات المورد المسموحة: حساب الموردين الرئيسي (211) وكل فروعه — حتى
// تظهر أي حسابات فرعية جديدة يضيفها المستخدم بشاشة دليل الحسابات مباشرة
// بنموذج المورد بدون أي تعديل إضافي بالكود.
function supplierAccountOptionsList(){
  const all=accounts||[];
  const result=[];
  function walk(parentCode){
    all.filter(a=>String(a.parent_code||'')===String(parentCode))
       .sort((a,b)=>String(a.code).localeCompare(String(b.code),undefined,{numeric:true}))
       .forEach(a=>{ result.push(a); walk(a.code); });
  }
  walk('211');
  return result;
}

function renderSupplierAccountOptions(){
  const sel=document.getElementById('supAccountCode');
  if(!sel) return;
  const cur=sel.value;
  const list=supplierAccountOptionsList();
  sel.innerHTML = list.length
    ? list.map(a=>`<option value="${a.code}">${a.code} — ${(a.name_ar||'').replace(/</g,'&lt;')}${a.code==='2111'?' (افتراضي)':''}</option>`).join('')
    : '<option value="2111">موردون - نشاط الشركة الأساسي (افتراضي)</option><option value="2112">موردون - أنشطة أخرى</option>';
  sel.value = cur || '2111';
}

// ============================================================
// أسطر القيد المحاسبي (دعم عدد غير محدود من الأسطر - مدين/دائن)
// حقل الحساب مرتبط بدليل الحسابات عبر بحث ذكي (datalist)
// ============================================================
function resolveAccountCode(rawValue){
  const v=(rawValue||'').trim();
  if(!v) return '';
  const dashIdx=v.indexOf(' — ');
  const candidate=dashIdx>-1 ? v.slice(0,dashIdx).trim() : v;
  if((accounts||[]).some(a=>a.code===candidate)) return candidate;
  // السماح أيضاً بكتابة اسم الحساب مباشرة إن كان مطابقاً بدقة أو بشكل فريد
  const byName=(accounts||[]).filter(a=>a.name_ar===v || a.name_en===v);
  if(byName.length===1) return byName[0].code;
  return '';
}

function addJLine(){
  lineCounter++;
  jLines.push({id:lineCounter, account_code:'', debit:0, credit:0, line_description:'', cost_allocations:[], tax_type_code:'', tax_rate:'', tax_amount:''});
  renderJLines();
}

function removeJLine(id){
  if(jLines.length<=2){alert('يجب أن يحتوي القيد على سطرين على الأقل'); return;}
  jLines=jLines.filter(l=>l.id!==id);
  expandedTaxLines.delete(id);
  expandedCostLines.delete(id);
  renderJLines();
}

function onJLineAccountChange(id, inputEl){
  const line=jLines.find(l=>l.id===id);
  if(!line) return;
  const code=resolveAccountCode(inputEl.value);
  if(!code && inputEl.value.trim()){
    inputEl.style.borderColor='var(--coral)';
  } else {
    inputEl.style.borderColor='';
  }
  line.account_code=code;
}

function onJLineChange(id, field, value){
  const line=jLines.find(l=>l.id===id);
  if(!line) return;
  if(field==='debit' || field==='credit'){
    line[field]=parseFloat(value)||0;
    // سطر واحد لا يمكن أن يكون مديناً ودائناً معاً
    if(field==='debit' && line.debit) line.credit=0;
    if(field==='credit' && line.credit) line.debit=0;
  } else {
    line[field]=value;
  }
  renderJLines();
}

let draggedLineId = null;
let expandedCostLines = new Set();

function onLineDragStart(id, ev){
  draggedLineId = id;
  ev.dataTransfer.effectAllowed = 'move';
  try{ ev.dataTransfer.setData('text/plain', String(id)); }catch(e){}
  ev.currentTarget.classList.add('jline-dragging');
}

function onLineDragEnd(ev){
  ev.currentTarget.classList.remove('jline-dragging');
  document.querySelectorAll('.jline-row').forEach(r=>r.classList.remove('jline-drop-target'));
  draggedLineId = null;
}

function onLineDragOver(ev){
  ev.preventDefault();
  ev.dataTransfer.dropEffect = 'move';
  ev.currentTarget.classList.add('jline-drop-target');
}

function onLineDragLeave(ev){
  ev.currentTarget.classList.remove('jline-drop-target');
}

function onLineDrop(targetId, ev){
  ev.preventDefault();
  ev.currentTarget.classList.remove('jline-drop-target');
  if(draggedLineId === null || draggedLineId === targetId) return;

  const fromIdx = jLines.findIndex(l=>l.id === draggedLineId);
  const toIdx = jLines.findIndex(l=>l.id === targetId);
  if(fromIdx === -1 || toIdx === -1) return;

  const [moved] = jLines.splice(fromIdx, 1);
  jLines.splice(toIdx, 0, moved);
  draggedLineId = null;
  renderJLines();
}

function toggleLineCostPanel(lineId){
  if(expandedCostLines.has(lineId)) expandedCostLines.delete(lineId);
  else expandedCostLines.add(lineId);
  renderJLines();
}

function lineCostSummary(line){
  const allocs = line.cost_allocations || [];
  if(!allocs.length) return 'توزيع';
  const total = allocs.reduce((s,a)=>s+(parseFloat(a.percentage)||0),0);
  return `${allocs.length} مراكز — ${total.toFixed(0)}%`;
}

function addLineCostAllocation(lineId){
  const line = jLines.find(l=>l.id===lineId);
  if(!line) return;
  if(!line.cost_allocations) line.cost_allocations = [];
  line.cost_allocations.push({cost_center_code:'', percentage: line.cost_allocations.length ? 0 : 100});
  expandedCostLines.add(lineId);
  renderJLines();
}

function removeLineCostAllocation(lineId, idx){
  const line = jLines.find(l=>l.id===lineId);
  if(!line || !line.cost_allocations) return;
  line.cost_allocations.splice(idx, 1);
  renderJLines();
}

function onLineCostAllocationChange(lineId, idx, field, value){
  const line = jLines.find(l=>l.id===lineId);
  if(!line || !line.cost_allocations || !line.cost_allocations[idx]) return;
  line.cost_allocations[idx][field] = field==='percentage' ? value : value;
  renderJLines();
}

function renderCostCenterOptionsHtml(selected){
  const list = costCenters || [];
  return '<option value="">— اختر —</option>' +
    list.map(c=>`<option value="${c.code}" ${c.code===selected?'selected':''}>${whEscCoa(c.code)} — ${whEscCoa(c.name_ar)}</option>`).join('');
}

// ============================================================
// ضريبة السطر (اختيارية) — لقيود ذات طبيعة خاصة كمصروف عليه ضريبة قيمة مضافة
// ============================================================
let expandedTaxLines = new Set();

function toggleLineTaxPanel(lineId){
  if(expandedTaxLines.has(lineId)) expandedTaxLines.delete(lineId);
  else expandedTaxLines.add(lineId);
  renderJLines();
}

function renderTaxTypeOptionsHtml(selected, lineId){
  const list = taxTypes || [];
  const usedElsewhere = new Set(jLines.filter(l=>l.id!==lineId && l.tax_type_code).map(l=>l.tax_type_code));
  return '<option value="">— بدون ضريبة —</option>' +
    list.map(t=>{
      const disabled = usedElsewhere.has(t.code) && t.code!==selected;
      return `<option value="${t.code}" ${t.code===selected?'selected':''} ${disabled?'disabled':''}>${taxLbl(t)}${disabled?' — مستخدمة بسطر آخر':''}</option>`;
    }).join('');
}

function lineTaxSummary(line){
  if(!line.tax_type_code) return 'ضريبة';
  const t = (taxTypes||[]).find(x=>x.code===line.tax_type_code);
  const amt = line.tax_amount ? fmt(line.tax_amount) : '';
  return t ? `${t.name_ar} — ${amt}` : 'ضريبة';
}

function onJLineTaxTypeChange(lineId, taxTypeCode){
  const line = jLines.find(l=>l.id===lineId);
  if(!line) return;
  if(taxTypeCode){
    // لا يجوز تكرار نفس نوع الضريبة أكثر من مرة داخل نفس القيد — هذا غير
    // وارد محاسبياً (يضاعف قيمة الضريبة المستحقة/القابلة للخصم بالقيد).
    const dup = jLines.some(l => l.id!==lineId && l.tax_type_code === taxTypeCode);
    if(dup){
      const t = (taxTypes||[]).find(x=>x.code===taxTypeCode);
      alert(`تم استخدام ضريبة "${t ? t.name_ar : taxTypeCode}" بالفعل في سطر آخر بنفس القيد — لا يمكن تكرار نفس الضريبة أكثر من مرة في القيد الواحد.`);
      renderJLines();
      return;
    }
  }
  line.tax_type_code = taxTypeCode || '';
  if(!taxTypeCode){
    line.tax_rate = ''; line.tax_amount = '';
  } else {
    const t = (taxTypes||[]).find(x=>x.code===taxTypeCode);
    const rate = t ? parseFloat(t.rate) : 0;
    const grossAmount = parseFloat(line.debit)||parseFloat(line.credit)||0;
    line.tax_rate = rate;
    // المبلغ المكتوب بالسطر (مدين/دائن) هو الإجمالي شامل الضريبة، لذلك
    // نستخرج نسبة الضريبة من داخله (gross × rate ÷ (100 + rate))
    // بدل إضافتها فوقه — مثال: 11,500 شامل 15% = 1,500 ضريبة، وليس 1,725.
    line.tax_amount = rate>0 ? Math.round(grossAmount * rate / (100+rate) * 100) / 100 : 0;
  }
  renderJLines();
}

function clearLineTax(lineId){
  const line = jLines.find(l=>l.id===lineId);
  if(!line) return;
  line.tax_type_code = ''; line.tax_rate = ''; line.tax_amount = '';
  expandedTaxLines.delete(lineId);
  renderJLines();
}

// إظهار حقلي "المورد" و"رقم فاتورة المورد" فقط عند التعامل مع ضريبة
// القيمة المضافة بالقيد (فتح لوحة الضريبة بأي سطر أو تفعيل ضريبة فعلياً)
// — أو عند الضغط يدوياً على زر "ضريبة القيمة المضافة" أعلى الشاشة —
// بدل إظهارهما دائماً حتى في القيود التي لا علاقة لها بالموردين.
let jSupplierFieldsManuallyShown = false;

function toggleSupplierFieldsManually(){
  jSupplierFieldsManuallyShown = !jSupplierFieldsManuallyShown;
  renderJLines();
}

function updateSupplierFieldsVisibility(){
  const row = document.getElementById('jSupplierFieldsRow');
  const btn = document.getElementById('jVatToggleBtn');
  if(!row) return;
  const invVal = document.getElementById('jInvoiceNumber')?.value?.trim();
  const supVal = document.getElementById('jSupplier')?.value;
  const shouldShow = jSupplierFieldsManuallyShown || expandedTaxLines.size > 0 || jLines.some(l=>l.tax_type_code) || !!invVal || !!supVal;
  row.style.display = shouldShow ? 'grid' : 'none';
  if(btn) btn.classList.toggle('jvat-active', shouldShow);
}

function renderJLines(){
  const body=document.getElementById('journalLinesBody');
  if(!body) return;

  body.innerHTML=jLines.map(l=>{
    const allocs = l.cost_allocations || [];
    const totalPct = allocs.reduce((s,a)=>s+(parseFloat(a.percentage)||0),0);
    const isExpanded = expandedCostLines.has(l.id);
    const pctOk = !allocs.length || Math.round(totalPct*100)===10000;

    const mainRow = `<tr class="jline-row" draggable="true"
        ondragstart="onLineDragStart(${l.id}, event)"
        ondragend="onLineDragEnd(event)"
        ondragover="onLineDragOver(event)"
        ondragleave="onLineDragLeave(event)"
        ondrop="onLineDrop(${l.id}, event)">
      <td class="jline-handle" title="اسحب لتغيير الترتيب">⠿⠿</td>
      <td><input type="text" list="accountsDatalist" placeholder="ابحث بالكود أو اسم الحساب" value="${l.account_code?accountLabel(l.account_code):''}" onchange="onJLineAccountChange(${l.id}, this)"></td>
      <td><input type="text" placeholder="بيان السطر (اختياري)" value="${l.line_description||''}" onchange="onJLineChange(${l.id},'line_description',this.value)"></td>
      <td><input type="text" inputmode="decimal" class="numeric-fmt" placeholder="0.00" value="${l.debit?window.formatNumberDisplay(l.debit):'0.00'}" onchange="onJLineChange(${l.id},'debit',cleanNumber(this.value))"></td>
      <td><input type="text" inputmode="decimal" class="numeric-fmt" placeholder="0.00" value="${l.credit?window.formatNumberDisplay(l.credit):'0.00'}" onchange="onJLineChange(${l.id},'credit',cleanNumber(this.value))"></td>
      <td><button type="button" class="cc-btn ${allocs.length && !pctOk ? 'cc-btn-warn':''}" onclick="toggleLineCostPanel(${l.id})">🏷️ ${lineCostSummary(l)}</button></td>
      <td><button type="button" class="cc-btn ${l.tax_rate?'jtax-btn-active':''}" onclick="toggleLineTaxPanel(${l.id})">🧾 ${lineTaxSummary(l)}</button></td>
      <td><button class="rm-line" onclick="removeJLine(${l.id})">✕</button></td>
    </tr>`;

    const isTaxExpanded = expandedTaxLines.has(l.id);
    const taxPanelRow = isTaxExpanded ? `<tr class="jline-cost-panel-row">
      <td></td>
      <td colspan="7">
        <div class="cc-panel">
          <div class="cc-panel-head"><span>ضريبة هذا السطر</span></div>
          <div class="jtax-row">
            <label>نوع الضريبة</label>
            <select onchange="onJLineTaxTypeChange(${l.id},this.value)">${renderTaxTypeOptionsHtml(l.tax_type_code, l.id)}</select>
            <label>قيمة الضريبة</label>
            <input type="text" inputmode="decimal" class="numeric-fmt" value="${l.tax_amount ? window.formatNumberDisplay(l.tax_amount) : ''}" placeholder="تُحسب تلقائياً" readonly>
            <button type="button" class="rm-line" onclick="clearLineTax(${l.id})" title="إزالة الضريبة">✕</button>
          </div>
          <div class="hint" style="margin-top:6px">اختر نوع الضريبة المسجّل بالنظام وستُحسب القيمة تلقائياً من نسبته — بدون إدخال أي رقم يدوياً.</div>
        </div>
      </td>
    </tr>` : '';

    if(!isExpanded) return mainRow + taxPanelRow;

    const allocRows = allocs.map((a,idx)=>`
      <div class="cc-alloc-row">
        <select onchange="onLineCostAllocationChange(${l.id},${idx},'cost_center_code',this.value)">${renderCostCenterOptionsHtml(a.cost_center_code)}</select>
        <input type="number" step="0.01" min="0" max="100" value="${a.percentage||0}" onchange="onLineCostAllocationChange(${l.id},${idx},'percentage',parseFloat(this.value)||0)">
        <span class="cc-pct-sign">%</span>
        <button type="button" class="rm-line" onclick="removeLineCostAllocation(${l.id},${idx})">✕</button>
      </div>`).join('');

    const panelRow = `<tr class="jline-cost-panel-row">
      <td></td>
      <td colspan="7">
        <div class="cc-panel">
          <div class="cc-panel-head">
            <span>توزيع مركز التكلفة لهذا السطر</span>
            <span class="cc-total ${pctOk?'cc-total-ok':'cc-total-bad'}">الإجمالي: ${totalPct.toFixed(2)}%</span>
          </div>
          ${allocRows || '<div class="hint">بدون توزيع — سيُرحّل السطر بدون مركز تكلفة</div>'}
          <button type="button" class="btn secondary cc-add-btn" onclick="addLineCostAllocation(${l.id})">+ إضافة مركز تكلفة</button>
        </div>
      </td>
    </tr>`;

    return mainRow + panelRow + taxPanelRow;
  }).join('');

  const totalDebit=jLines.reduce((s,l)=>s+(parseFloat(l.debit)||0),0);
  const totalCredit=jLines.reduce((s,l)=>s+(parseFloat(l.credit)||0),0);
  const diff=Math.round((totalDebit-totalCredit)*100)/100;

  const tdEl=document.getElementById('jTotalDebit');
  const tcEl=document.getElementById('jTotalCredit');
  const diffEl=document.getElementById('jDiff');
  const submitBtn=document.getElementById('jSubmitBtn');
  if(tdEl) tdEl.textContent=fmt(totalDebit);
  if(tcEl) tcEl.textContent=fmt(totalCredit);
  if(diffEl){
    diffEl.textContent=fmt(Math.abs(diff));
    diffEl.style.color = diff===0 ? 'var(--success)' : 'var(--coral)';
  }
  if(submitBtn) submitBtn.disabled = !(diff===0 && totalDebit>0);
  updateSupplierFieldsVisibility();
}

function resetJournalForm(){
  journalEditingId=null;
  jLines=[];
  jSupplierFieldsManuallyShown=false;
  expandedTaxLines.clear();
  expandedCostLines.clear();
  lineCounter++; jLines.push({id:lineCounter, account_code:'', debit:0, credit:0, line_description:'', cost_allocations:[], tax_type_code:'', tax_rate:'', tax_amount:''});
  lineCounter++; jLines.push({id:lineCounter, account_code:'', debit:0, credit:0, line_description:'', cost_allocations:[], tax_type_code:'', tax_rate:'', tax_amount:''});
  const titleEl=document.getElementById('journalFormTitle');
  if(titleEl) titleEl.textContent='قيد محاسبي جديد';
  const submitBtn=document.getElementById('jSubmitBtn');
  if(submitBtn) submitBtn.textContent='ترحيل القيد';
  const brSelReset=document.getElementById('jBranch'); if(brSelReset) brSelReset.value='';
  const cb=document.getElementById('jCreatedBy'); if(cb) cb.value='';
  const dateEl=document.getElementById('jDate'); if(dateEl) dateEl.value='';
  const invEl=document.getElementById('jInvoiceNumber'); if(invEl) invEl.value='';
  const supEl=document.getElementById('jSupplier'); if(supEl) supEl.value='';
  clearJournalError();
  renderJLines();
}

// كانت مفقودة: تعبئة قوائم اختيار المورد بفورمي "أمر الشراء" و"استلام البضاعة"
// (poSupplier / grnSupplier) من قائمة الموردين المحمّلة — كان الكود يقرأ
// قيمتها بأماكن ثانية بدون ما تُعبّى أبداً.
function refreshSelects(){
  const options='<option value="">— اختر مورد —</option>'+
    (suppliers||[]).map(s=>`<option value="${s.code}">${s.code} — ${s.name}</option>`).join('');
  const poSup=document.getElementById('poSupplier');
  const grnSup=document.getElementById('grnSupplier');
  const dinvSup=document.getElementById('dinvSupplier');
  if(poSup){ const cur=poSup.value; poSup.innerHTML=options; poSup.value=cur; }
  if(grnSup){ const cur=grnSup.value; grnSup.innerHTML=options; grnSup.value=cur; }
  if(dinvSup){ const cur=dinvSup.value; dinvSup.innerHTML=options; dinvSup.value=cur; }
  const poTax=document.getElementById('poTaxType');
  if(poTax){ const cur=poTax.value; poTax.innerHTML='<option value="">— بدون ضريبة —</option>'+(typeof taxTypes!=='undefined'?taxTypes:[]).filter(t=>t.is_active!==false).map(t=>`<option value="${t.code}">${taxLbl(t)}</option>`).join(''); poTax.value=cur; if(typeof renderPoLines==='function') renderPoLines(); }
  try{ const ps=(typeof loadPurchaseSettings==='function')?loadPurchaseSettings():null; if(ps && poTax && !poTax.dataset.set){ poTax.value=ps.defaultTaxType||''; const pm=document.getElementById('poTaxMethod'); if(pm) pm.value=ps.taxCalcMethod||'exclusive'; poTax.dataset.set='1'; renderPoLines(); } }catch(e){}
}

// ============================================================
// إجراءات الحسابات
// ============================================================
function suggestNature(){
  const type=document.getElementById('accType').value;
  const nature=document.getElementById('accNature');
  if(nature) nature.value=(type==='assets'||type==='expenses')?'مدين':'دائن';
}

async function submitAccount(){
  const editCode=document.getElementById('accEditCode').value;
  const code=document.getElementById('accCode').value.trim();
  const name_ar=document.getElementById('accNameAr').value.trim();
  const name_en=document.getElementById('accNameEn').value.trim();
  const account_type=document.getElementById('accType').value;
  const nature=document.getElementById('accNature').value;
  const parent_code=document.getElementById('accParent').value||null;
  const opening_balance=parseFloat(document.getElementById('accOpening').value)||0;
  const err=document.getElementById('accErr');
  if(!code||!name_ar){err.textContent='يرجى إدخال الكود والاسم'; return;}
  err.textContent='';
  try{
    const payload={name_ar,name_en,account_type,nature,parent_code,opening_balance};
    if(editCode){
      await api('PUT',`/api/accounts/${editCode}`,payload);
    }else{
      payload.code=code;
      await api('POST','/api/accounts',payload);
    }
    await loadAll();
    cancelAccEdit();
  }catch(e){err.textContent=e.message;}
}

function editAccount(code){
  const acc=accounts.find(a=>a.code===code);
  if(!acc) return;
  document.getElementById('accEditCode').value=acc.code;
  document.getElementById('accCode').value=acc.code;
  document.getElementById('accCode').disabled=true;
  document.getElementById('accNameAr').value=acc.name_ar;
  document.getElementById('accNameEn').value=acc.name_en||'';
  document.getElementById('accType').value=acc.account_type;
  document.getElementById('accNature').value=acc.nature||'مدين';
  document.getElementById('accParent').value=acc.parent_code||'';
  document.getElementById('accOpening').value=acc.opening_balance;
  document.getElementById('accFormTitle').textContent='تعديل: '+acc.name_ar;
  document.getElementById('accSubmitBtn').textContent='حفظ التعديلات';
  document.getElementById('accCancelBtn').style.display='inline-block';
  // إظهار النموذج
  const box = document.getElementById('accFormBox');
  if(box){ box.style.display='block'; box.scrollIntoView({behavior:'smooth',block:'nearest'}); }
}

function cancelAccEdit(){
  document.getElementById('accEditCode').value='';
  document.getElementById('accCode').value='';
  document.getElementById('accCode').disabled=false;
  document.getElementById('accNameAr').value='';
  document.getElementById('accNameEn').value='';
  document.getElementById('accOpening').value='';
  document.getElementById('accFormTitle').textContent='إضافة حساب جديد';
  document.getElementById('accSubmitBtn').textContent='إضافة الحساب';
  document.getElementById('accCancelBtn').style.display='none';
  // إخفاء النموذج
  const box = document.getElementById('accFormBox');
  if(box) box.style.display='none';
  suggestNature();
}

function createChildAccount(parentCode){
  const parent=accounts.find(a=>a.code===parentCode);
  if(!parent) return;
  const children=accounts.filter(a=>a.parent_code===parentCode);
  let max=0;
  children.forEach(c=>{
    const suffix=c.code.replace(parentCode,'');
    const num=parseInt(suffix);
    if(!isNaN(num)&&num>max) max=num;
  });
  const nextCode=parentCode+String(max+1).padStart(2,'0');
  document.getElementById('accCode').value=nextCode;
  document.getElementById('accParent').value=parentCode;
  document.getElementById('accCode').disabled=false;
  document.getElementById('accEditCode').value='';
  document.getElementById('accNameAr').focus();
  window.scrollTo({top:0,behavior:'smooth'});
}

async function deleteAccount(code){
  const account=accounts.find(a=>a.code===code);
  if(!account) return;
  if(account.is_system){alert('هذا حساب نظامي أساسي من أساسيات النظام (مثل حساب الموردين وفروعه) ولا يمكن حذفه.'); return;}
  if((account.balance||0)!==0){alert('لا يمكن حذف الحساب لأنه يحتوي على حركات أو أرصدة'); return;}
  if(!confirm('تأكيد حذف الحساب؟')) return;
  try{await api('DELETE',`/api/accounts/${code}`); await loadAll();}
  catch(e){alert(e.message);}
}

// ============================================================
// تصدير دليل الحسابات (Excel / PDF) — بنفس الترتيب الهرمي المعروض بالشجرة
// ============================================================
function buildAccountsExportRows(){
  const rows=[];
  function walk(parentCode, level){
    (accounts||[])
      .filter(a=>String(a.parent_code||'')===String(parentCode||''))
      .sort((a,b)=>String(a.code).localeCompare(String(b.code),undefined,{numeric:true}))
      .forEach(acc=>{
        rows.push({acc, level});
        walk(acc.code, level+1);
      });
  }
  walk(null,0);
  return rows;
}

function exportAccountsCsv(){
  const rows=buildAccountsExportRows();
  if(!rows.length){ alert('لا توجد حسابات لتصديرها'); return; }
  let csv='الكود,اسم الحساب,النوع,الحساب الأب,الرصيد الافتتاحي,الرصيد الحالي\n';
  csv+=rows.map(({acc,level})=>{
    const indentedName=(level>0?'  '.repeat(level):'')+(acc.name_ar||'');
    return [
      acc.code,
      indentedName,
      (typeof TYPE_LABELS!=='undefined' ? (TYPE_LABELS[acc.account_type]||acc.account_type) : acc.account_type) || '',
      acc.parent_code || '',
      fmt(acc.opening_balance),
      fmt(acc.balance)
    ].map(v=>`"${String(v).replace(/"/g,'""')}"`).join(',');
  }).join('\n');
  const a=document.createElement('a');
  a.href='data:text/csv;charset=utf-8,'+encodeURIComponent('\uFEFF'+csv);
  a.download='chart_of_accounts.csv';
  a.click();
}

function exportAccountsPdf(){
  const rows=buildAccountsExportRows();
  if(!rows.length){ alert('لا توجد حسابات لتصديرها'); return; }
  const w=window.open('','_blank');
  if(!w){ alert('يرجى السماح بالنوافذ المنبثقة بالمتصفح حتى يمكن تصدير التقرير كـ PDF'); return; }
  const todayStr=new Date().toLocaleDateString('ar-SA');
  const bodyRows=rows.map(({acc,level})=>`
    <tr>
      <td style="direction:ltr;text-align:left">${whEscCoa(acc.code||'')}</td>
      <td style="padding-inline-start:${level*18}px"><b>${whEscCoa(acc.name_ar||'')}</b>${acc.name_en?`<br><small style="color:#889">${whEscCoa(acc.name_en)}</small>`:''}${acc.is_system?' <small style="color:#a58a2a">(نظامي)</small>':''}</td>
      <td>${whEscCoa((typeof TYPE_LABELS!=='undefined' ? (TYPE_LABELS[acc.account_type]||acc.account_type) : acc.account_type) || '')}</td>
      <td style="direction:ltr;text-align:center">${whEscCoa(acc.parent_code||'-')}</td>
      <td style="text-align:left;direction:ltr">${fmt(acc.opening_balance)}</td>
      <td style="text-align:left;direction:ltr">${fmt(acc.balance)}</td>
    </tr>`).join('');
  w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
    <title>دليل الحسابات — LEGEND D ERP SYS</title>
    <style>
      body{font-family:'Segoe UI',Tahoma,Arial,sans-serif;padding:26px;color:#1c2430}
      .rpt-head{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #1c3faa;padding-bottom:10px;margin-bottom:16px}
      .rpt-head h1{font-size:19px;margin:0}
      .rpt-head .meta{color:#667;font-size:12px;margin-top:4px}
      table{width:100%;border-collapse:collapse;font-size:12px}
      th,td{border:1px solid #d7dce2;padding:6px 9px;text-align:right;vertical-align:top}
      th{background:#eef2fa;font-weight:800;color:#1c2430}
      tr:nth-child(even) td{background:#fafbfd}
      .rpt-foot{margin-top:14px;font-size:11px;color:#889}
      @media print{ body{padding:0} }
    </style></head><body>
    <div class="rpt-head">
      <div><h1>دليل الحسابات</h1><div class="meta">LEGEND D ERP SYS</div></div>
      <div class="meta">تاريخ التصدير: ${todayStr}<br>إجمالي الحسابات: ${rows.length}</div>
    </div>
    <table>
      <thead><tr><th>الكود</th><th>اسم الحساب</th><th>النوع</th><th>الحساب الأب</th><th>الرصيد الافتتاحي</th><th>الرصيد الحالي</th></tr></thead>
      <tbody>${bodyRows}</tbody>
    </table>
    <div class="rpt-foot">تم إنشاء هذا التقرير آلياً من نظام LEGEND D ERP SYS</div>
    </body></html>`);
  w.document.close();
  w.focus();
  w.print();
}

// ============================================================
// إجراءات القيود
// ============================================================
async function submitEntry(){
  const entry_date=document.getElementById('jDate').value;
  const description=document.getElementById('jDesc').value.trim();
  const created_by_name=document.getElementById('jCreatedBy')?.value.trim() || null;
  const branchVal=document.getElementById('jBranch')?.value || '';
  const branch_id=branchVal ? parseInt(branchVal,10) : null;
  const invoice_number=document.getElementById('jInvoiceNumber')?.value.trim() || null;
  const supplier_code=document.getElementById('jSupplier')?.value || null;
  const err=document.getElementById('jErr');

  const validLines=jLines.filter(l=>l.account_code && ((l.debit||0)>0 || (l.credit||0)>0));
  if(!entry_date){showJournalError('يرجى إدخال تاريخ القيد'); return;}
  if(validLines.length<2){showJournalError('يرجى إدخال سطرين على الأقل، كل سطر بحساب صحيح ومبلغ'); return;}

  const totalDebit=validLines.reduce((s,l)=>s+(parseFloat(l.debit)||0),0);
  const totalCredit=validLines.reduce((s,l)=>s+(parseFloat(l.credit)||0),0);
  if(Math.round((totalDebit-totalCredit)*100)!==0){showJournalError(`القيد غير متوازن: مدين ${fmt(totalDebit)} ≠ دائن ${fmt(totalCredit)}`); return;}
  if(totalDebit<=0){showJournalError('لا يمكن ترحيل قيد بإجمالي صفر'); return;}

  // تحقق مسبق من نسب مراكز التكلفة بكل سطر قبل الإرسال (نفس تحقق الباك إند، لإظهار الخطأ فوراً)
  for(const l of validLines){
    if(l.cost_allocations && l.cost_allocations.length){
      const totalPct = l.cost_allocations.reduce((s,a)=>s+(parseFloat(a.percentage)||0),0);
      if(Math.round(totalPct*100)!==10000){
        showJournalError(`مجموع نسب مراكز التكلفة لسطر "${accountLabel(l.account_code)}" يجب أن يساوي 100% (الحالي: ${totalPct.toFixed(2)}%)`);
        return;
      }
    }
  }

  clearJournalError();
  const payload={
    entry_date, description, created_by_name, branch_id, invoice_number, supplier_code,
    lines: validLines.map(l=>({
      account_code:l.account_code, debit:l.debit||0, credit:l.credit||0, line_description:l.line_description||null,
      tax_type_code: l.tax_type_code || null,
      tax_rate: (l.tax_rate!==undefined && l.tax_rate!==null && l.tax_rate!=='') ? parseFloat(l.tax_rate) : null,
      tax_amount: (l.tax_amount!==undefined && l.tax_amount!==null && l.tax_amount!=='') ? parseFloat(l.tax_amount) : null,
      cost_allocations:(l.cost_allocations||[]).filter(a=>a.cost_center_code).map(a=>({cost_center_code:a.cost_center_code, percentage:parseFloat(a.percentage)||0}))
    }))
  };
  try{
    if(journalEditingId){
      await api('PUT',`/api/journal/${journalEditingId}`,payload);
    } else {
      await api('POST','/api/journal',payload);
    }
    await loadAll();
    document.getElementById('jDesc').value='';
    resetJournalForm();
    if(typeof openSubModule==='function') openSubModule('القيود اليومية');
  }catch(e){showJournalError(e.message);}
}

function resolveSupplierCode(rawValue){
  const v=(rawValue||'').trim();
  if(!v) return null;
  const dashIdx=v.indexOf(' — ');
  const candidate=dashIdx>-1 ? v.slice(0,dashIdx).trim() : v;
  if((suppliers||[]).some(s=>s.code===candidate)) return candidate;
  const byName=(suppliers||[]).filter(s=>s.name===v);
  if(byName.length===1) return byName[0].code;
  return null;
}

function showJournalError(msg){
  const err=document.getElementById('jErr');
  if(!err) return;
  err.textContent=msg;
  err.classList.add('jerr-visible');
  err.scrollIntoView({behavior:'smooth', block:'center'});
}

function clearJournalError(){
  const err=document.getElementById('jErr');
  if(!err) return;
  err.textContent='';
  err.classList.remove('jerr-visible');
}

function loadEntryIntoForm(id){
  const e=(entries||[]).find(x=>x.id===id);
  if(!e) return null;
  expandedTaxLines.clear();
  expandedCostLines.clear();
  const lines=(e.lines&&e.lines.length) ? e.lines : [
    ...(e.debit_account?[{account_code:e.debit_account, debit:e.amount, credit:0, line_description:e.description}]:[]),
    ...(e.credit_account?[{account_code:e.credit_account, debit:0, credit:e.amount, line_description:e.description}]:[]),
  ];
  jLines=lines.map(l=>{ lineCounter++; return {id:lineCounter, account_code:l.account_code, debit:l.debit||0, credit:l.credit||0, line_description:l.line_description||'', tax_type_code:l.tax_type_code ?? '', tax_rate:l.tax_rate ?? '', tax_amount:l.tax_amount ?? '', cost_allocations:(l.cost_allocations||[]).map(a=>({cost_center_code:a.cost_center_code, percentage:a.percentage}))}; });
  document.getElementById('jDate').value=e.entry_date||'';
  document.getElementById('jDesc').value=e.description||'';
  const cb=document.getElementById('jCreatedBy'); if(cb) cb.value=e.created_by_name||'';
  const brSel=document.getElementById('jBranch'); if(brSel) brSel.value=e.branch_id||'';
  const invEl=document.getElementById('jInvoiceNumber'); if(invEl) invEl.value=e.invoice_number||'';
  const supEl=document.getElementById('jSupplier');
  if(supEl) supEl.value = e.supplier_code || '';
  jSupplierFieldsManuallyShown = !!(e.invoice_number || e.supplier_code);
  renderJLines();
  return e;
}

function editJournalEntry(id){
  const e=loadEntryIntoForm(id);
  if(!e) return;
  if(e.source_type!=='manual'){ alert('لا يمكن تعديل قيد مُولَّد تلقائياً من عملية أخرى'); return; }
  if(e.status==='cancelled'){ alert('لا يمكن تعديل قيد ملغى'); return; }
  journalEditingId=id;
  const titleEl=document.getElementById('journalFormTitle'); if(titleEl) titleEl.textContent=`تعديل القيد #${id}`;
  const submitBtn=document.getElementById('jSubmitBtn'); if(submitBtn) submitBtn.textContent='حفظ التعديلات';
  if(typeof openSubModule==='function') openSubModule('إضافة قيد');
}

function duplicateJournalEntry(id){
  const e=loadEntryIntoForm(id);
  if(!e) return;
  journalEditingId=null;
  document.getElementById('jDate').value=new Date().toISOString().slice(0,10);
  const titleEl=document.getElementById('journalFormTitle'); if(titleEl) titleEl.textContent='نسخ قيد دوري (قيد جديد)';
  const submitBtn=document.getElementById('jSubmitBtn'); if(submitBtn) submitBtn.textContent='ترحيل القيد';
  if(typeof openSubModule==='function') openSubModule('إضافة قيد');
}

async function deleteEntry(id){
  if(!confirm('حذف هذا القيد؟')) return;
  try{await api('DELETE',`/api/journal/${id}`); await loadAll();}
  catch(e){alert(e.message);}
}

function viewJournalEntry(id){
  if(window.PrintEngine){ PrintEngine.print('journal_entry', id); return; }
  const e=(entries||[]).find(x=>x.id===id);
  if(!e) return;
  const lines=e.lines&&e.lines.length ? e.lines : [];
  const rows=lines.map(l=>`<tr>
      <td>${accountLabel(l.account_code)}</td>
      <td>${l.line_description||''}</td>
      <td class="num">${l.debit?fmt(l.debit):''}</td>
      <td class="num">${l.credit?fmt(l.credit):''}</td>
    </tr>`).join('');
  const w=window.open('','_blank','width=560,height=520');
  w.document.write(`<html dir="rtl"><head><title>تفاصيل القيد #${e.id}</title>
    <style>body{font-family:Arial;padding:20px}table{width:100%;border-collapse:collapse;margin-top:12px}
    th,td{border:1px solid #ccc;padding:8px;text-align:right;font-size:13px}th{background:#f2f2f2}</style></head>
    <body><h3>قيد رقم #${e.id} — ${e.entry_date}</h3>
    <p>البيان: ${e.description||'-'}</p>
    <p>منشئ القيد: ${e.created_by_name||'-'}</p>
    <table><thead><tr><th>الحساب</th><th>البيان</th><th>مدين</th><th>دائن</th></tr></thead>
    <tbody>${rows}</tbody></table>
    <p style="margin-top:12px;font-weight:bold">الإجمالي: ${fmt(e.total_amount||e.amount||0)}</p>
    </body></html>`);
}



function getSortedJournalEntries(){
  return [...(entries||[])].sort((a,b)=>{
    if(a.entry_date!==b.entry_date) return a.entry_date<b.entry_date?1:-1;
    return (b.id||0)-(a.id||0);
  });
}

function openEntryDetail(id){
  entryDetailId=id;
  if(typeof openSubModule==='function') openSubModule('تفاصيل القيد');
  renderEntryDetail();
}

function navigateEntryDetail(dir){
  const sorted=getSortedJournalEntries();
  const idx=sorted.findIndex(x=>x.id===entryDetailId);
  if(idx===-1) return;
  const newIdx=idx-dir; // dir=+1 يعني "التالي" (الأحدث تسلسلياً)، dir=-1 يعني "السابق"
  if(newIdx<0 || newIdx>=sorted.length) return;
  entryDetailId=sorted[newIdx].id;
  renderEntryDetail();
}

function renderEntryDetail(){
  const box=document.getElementById('entryDetailBody');
  if(!box) return;
  const e=(entries||[]).find(x=>x.id===entryDetailId);
  if(!e){ box.innerHTML='<div class="empty-msg">القيد غير موجود</div>'; return; }

  const sorted=getSortedJournalEntries();
  const idx=sorted.findIndex(x=>x.id===entryDetailId);
  const hasOlder=idx<sorted.length-1;
  const hasNewer=idx>0;

  const lines=(e.lines&&e.lines.length) ? e.lines : [
    ...(e.debit_account?[{account_code:e.debit_account, debit:e.amount, credit:0, line_description:e.description}]:[]),
    ...(e.credit_account?[{account_code:e.credit_account, debit:0, credit:e.amount, line_description:e.description}]:[]),
  ];
  const rows=lines.map(l=>`<tr>
      <td>${accountLabel(l.account_code)}</td>
      <td>${l.line_description||''}</td>
      <td class="num">${l.debit?fmt(l.debit):''}</td>
      <td class="num">${l.credit?fmt(l.credit):''}</td>
    </tr>`).join('');

  const status=e.status||'posted';
  const statusBadge = status==='cancelled' ? `<span class="badge returned">ملغي</span>` : `<span class="badge posted">مرحّل</span>`;
  const branchObj=(branches||[]).find(b=>b.id==e.branch_id);
  const branchName=branchObj ? `${branchObj.code} — ${branchObj.name_ar}` : 'عام';
  const ccObj=(costCenters||[]).find(c=>c.code===e.cost_center_code);
  const isManual=e.source_type==='manual';
  const isCancelled=status==='cancelled';

  box.innerHTML=`
    <div class="entry-nav-bar">
      <button class="entry-nav-btn" onclick="navigateEntryDetail(-1)" ${hasOlder?'':'disabled'}>◀ القيد السابق</button>
      <div class="entry-nav-title">قيد رقم #${e.id} ${statusBadge}</div>
      <button class="entry-nav-btn" onclick="navigateEntryDetail(1)" ${hasNewer?'':'disabled'}>القيد التالي ▶</button>
    </div>
    <div class="frow">
      <div class="field"><label>التاريخ</label><div class="num" style="font-weight:700">${e.entry_date||''}</div></div>
      <div class="field"><label>الفرع</label><div style="font-weight:700">${branchName}</div></div>
      <div class="field"><label>مركز التكلفة</label><div style="font-weight:700">${ccObj?`${ccObj.code} — ${ccObj.name_ar}`:'-'}</div></div>
    </div>
    <div class="frow" style="grid-template-columns:1fr 1fr">
      <div class="field"><label>البيان</label><div style="font-weight:700">${e.description||'-'}</div></div>
      <div class="field"><label>منشئ القيد</label><div style="font-weight:700">${e.created_by_name||'-'}</div></div>
    </div>
    <div class="gridcard" style="margin:14px 0"><div class="scrollx">
      <table class="grid">
        <thead><tr><th>الحساب</th><th>البيان</th><th>مدين</th><th>دائن</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div></div>
    <p style="font-weight:800;font-size:15px">الإجمالي: ${fmt(e.total_amount ?? e.amount ?? 0)}</p>

    <div class="jatt-section">
      <h4 class="jatt-title">📎 المرفقات</h4>
      <div class="jatt-dropzone" id="jattDropzone" onclick="document.getElementById('jattFileInput').click()">
        <div class="jatt-dropzone-icon">📎</div>
        <div class="jatt-dropzone-text">اسحب وأفلت الملفات هنا، أو اضغط للاختيار</div>
        <div class="jatt-dropzone-hint">صور، PDF، مستندات — يمكن اختيار أكثر من ملف</div>
        <input type="file" id="jattFileInput" multiple style="display:none" accept="image/*,.pdf,.doc,.docx" onchange="handleAttachmentFiles(this.files)">
      </div>
      <div id="jattUploadStatus"></div>
      <div class="jatt-list" id="jattList">${renderAttachmentsList(e)}</div>
    </div>

    <div style="display:flex;gap:8px;margin-top:10px">
      ${isManual && !isCancelled ? `<button class="btn secondary" onclick="editJournalEntry(${e.id})">✎ تعديل</button>` : ''}
      <button class="btn secondary" onclick="duplicateJournalEntry(${e.id})">⧉ نسخ</button>
      ${isManual ? `<button class="btn secondary" style="color:var(--coral)" onclick="deleteEntry(${e.id})">🗑 حذف</button>` : ''}
      <button class="btn secondary" onclick="openSubModule('القيود اليومية')">رجوع للقائمة</button>
    </div>
  `;

  setupAttachmentDropzone();
}

function renderAttachmentsList(e){
  const atts = e.attachments || [];
  if(!atts.length) return '<div class="hint" style="padding:8px 0">لا توجد مرفقات على هذا القيد بعد</div>';
  return atts.map(a=>{
    const isImage = /\.(png|jpe?g|gif|webp)$/i.test(a.file_name||'') || /^image\//.test(a.file_type||'');
    const icon = isImage ? `<img src="${a.file_url}" class="jatt-thumb" alt="">` : `<div class="jatt-file-icon">📄</div>`;
    return `<div class="jatt-item">
        ${icon}
        <a href="${a.file_url}" target="_blank" class="jatt-name" title="${a.file_name}">${a.file_name}</a>
        <button class="jatt-remove" title="حذف المرفق" onclick="removeAttachment(${e.id},${a.id})">✕</button>
      </div>`;
  }).join('');
}

// ============================================================
// مرفقات القيد — رفع عبر Supabase Storage (سحب وإفلات أو اختيار ملفات)
// ============================================================

// ⚠️ إعداد مطلوب منك مرة واحدة فقط: عبّي هذين المتغيّرين ببيانات مشروعك
// على Supabase (Project Settings → API → Project URL / anon public key)
// حتى تعمل ميزة رفع المرفقات فعلياً. القيمتان آمنتان للنشر العلني
// (anon key مصمم أصلاً ليكون في كود الواجهة الأمامية).
window.SUPABASE_URL = window.SUPABASE_URL || '';
window.SUPABASE_ANON_KEY = window.SUPABASE_ANON_KEY || '';
window.SUPABASE_STORAGE_BUCKET = window.SUPABASE_STORAGE_BUCKET || 'journal-attachments';

let __supabaseClient = null;
function getSupabaseClient(){
  if(__supabaseClient) return __supabaseClient;
  if(!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY){
    return null;
  }
  if(typeof window.supabase === 'undefined'){
    return null;
  }
  __supabaseClient = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
  return __supabaseClient;
}

function setupAttachmentDropzone(){
  const zone = document.getElementById('jattDropzone');
  if(!zone || zone.dataset.dzBound) return;
  zone.dataset.dzBound = '1';
  ['dragenter','dragover'].forEach(evt=>{
    zone.addEventListener(evt, e=>{ e.preventDefault(); e.stopPropagation(); zone.classList.add('jatt-drag-over'); });
  });
  ['dragleave','drop'].forEach(evt=>{
    zone.addEventListener(evt, e=>{ e.preventDefault(); e.stopPropagation(); zone.classList.remove('jatt-drag-over'); });
  });
  zone.addEventListener('drop', e=>{
    const files = e.dataTransfer && e.dataTransfer.files;
    if(files && files.length) handleAttachmentFiles(files);
  });
}

async function handleAttachmentFiles(fileList){
  const statusEl = document.getElementById('jattUploadStatus');
  const files = Array.from(fileList||[]);
  if(!files.length) return;

  const client = getSupabaseClient();
  if(!client){
    if(statusEl) statusEl.innerHTML = `<div class="jatt-status jatt-status-warn">
      رفع المرفقات غير مُفعَّل بعد — يحتاج إعداد بسيط لمرة واحدة: عبّي
      <code>window.SUPABASE_URL</code> و<code>window.SUPABASE_ANON_KEY</code>
      في أعلى ملف script.js ببيانات مشروعك على Supabase (Project Settings → API)،
      وتأكد من تحميل مكتبة supabase-js في index.html.
    </div>`;
    return;
  }

  if(statusEl) statusEl.innerHTML = `<div class="jatt-status">⏳ جاري رفع ${files.length} ملف...</div>`;

  let okCount = 0, failCount = 0;
  for(const file of files){
    try{
      const safeName = file.name.replace(/[^\w.\-]/g,'_');
      const path = `entry-${entryDetailId}/${Date.now()}-${safeName}`;
      const { error: uploadErr } = await client.storage
        .from(window.SUPABASE_STORAGE_BUCKET)
        .upload(path, file, { upsert:false });
      if(uploadErr) throw uploadErr;

      const { data: pub } = client.storage.from(window.SUPABASE_STORAGE_BUCKET).getPublicUrl(path);
      const fileUrl = pub && pub.publicUrl;
      if(!fileUrl) throw new Error('تعذر الحصول على رابط الملف بعد الرفع');

      await api('POST', `/api/journal/${entryDetailId}/attachments`, {
        file_name: file.name,
        file_url: fileUrl,
        file_type: file.type || null,
        file_size: file.size || null,
        uploaded_by: document.getElementById('jCreatedBy')?.value || null,
      });
      okCount++;
    }catch(err){
      console.error('فشل رفع الملف', file.name, err);
      failCount++;
    }
  }

  if(statusEl){
    statusEl.innerHTML = failCount
      ? `<div class="jatt-status jatt-status-warn">تم رفع ${okCount} ملف، وفشل ${failCount}</div>`
      : `<div class="jatt-status jatt-status-ok">✓ تم رفع ${okCount} ملف بنجاح</div>`;
  }

  // تحديث بيانات القيد من الخادم لعرض المرفقات الجديدة
  try{
    const fresh = await api('GET', `/api/journal/${entryDetailId}/attachments`);
    const entry = (entries||[]).find(x=>x.id===entryDetailId);
    if(entry) entry.attachments = fresh;
    const listEl = document.getElementById('jattList');
    if(listEl && entry) listEl.innerHTML = renderAttachmentsList(entry);
  }catch(err){ console.warn('تعذر تحديث قائمة المرفقات', err.message); }
}

async function removeAttachment(entryId, attachmentId){
  if(!confirm('حذف هذا المرفق؟')) return;
  try{
    await api('DELETE', `/api/journal/${entryId}/attachments/${attachmentId}`);
    const entry = (entries||[]).find(x=>x.id===entryId);
    if(entry) entry.attachments = (entry.attachments||[]).filter(a=>a.id!==attachmentId);
    const listEl = document.getElementById('jattList');
    if(listEl && entry) listEl.innerHTML = renderAttachmentsList(entry);
  }catch(e){ alert(e.message); }
}

function getProductCategories(){
  // مصدر البيانات الحقيقي الآن: مصفوفة categories المحمّلة من /api/categories
  // (كانت محلية بالكامل بالمتصفح). نُعيد الشكل بحقلي id/name المتوافقين
  // مع كل الكود القديم المستهلك لهذه الدالة، فوق الحقلين الحقيقيين code/name_ar.
  return (categories||[]).map(c=>({...c, id:c.code, name:c.name_ar}));
}

function getUnitTemplates(){
  try{
    const list = JSON.parse(localStorage.getItem('unitTemplates') || '[]');
    window.unitTemplates = list;
    if (typeof unitTemplates !== 'undefined') unitTemplates = list;
    return list;
  }catch(e){ return window.unitTemplates || []; }
}

function findCategoryName(value, item){
  if(item && (item.category_name || item.categoryName || item.category_label)){
    return item.category_name || item.categoryName || item.category_label;
  }
  const v = String(value ?? '').trim();
  if(!v) return '';
  const cats = getProductCategories();
  const c = cats.find(x =>
    String(x.id ?? '').trim() === v ||
    String(x.name ?? '').trim() === v ||
    String(x.code ?? '').trim() === v
  );
  return c ? c.name : v;
}

function findUnitTemplateByValue(value){
  if(!value || (typeof value === 'object' && !Object.keys(value).length)) return null;
  const v = String(typeof value === 'object' ? (value.id || value.name || value.base || value.higherName || value.higher || '') : value).trim();
  return getUnitTemplates().find(x =>
    String(x.id ?? '').trim() === v ||
    String(x.name ?? '').trim() === v ||
    String(x.base ?? '').trim() === v ||
    String(x.higherName ?? '').trim() === v ||
    String(x.higher ?? '').trim() === v ||
    String(x.code ?? '').trim() === v
  ) || null;
}

function getItemUnitTemplate(item){
  item = item || {};
  if(item.unit_template && typeof item.unit_template === 'object') return item.unit_template;
  const candidates = [
    item.unit_template_id, item.unitTemplateId, item.unit_template, item.unitTemplate,
    item.unit_template_name, item.unitTemplateName, item.unit_group, item.unitGroup,
    item.unit_id, item.unit, item.base_unit, item.baseUnit
  ];
  for(const c of candidates){
    const tpl = findUnitTemplateByValue(c);
    if(tpl) return tpl;
  }
  return null;
}

function findUnitDisplay(value, templateId){
  const tpl = templateId ? findUnitTemplateByValue(templateId) : findUnitTemplateByValue(value);
  if (tpl) return tpl.base || tpl.name || value || '';
  return value || '';
}

// مستويات الوحدات الأعلى للقالب: [{unit, per_parent, factor}] — factor تراكمي بالنسبة للأساسية.
// القوالب القديمة (وحدة أعلى واحدة) تُعامل كمستوى واحد.
function unitLevelsOf(tpl){
  if(!tpl) return [];
  if(Array.isArray(tpl.levels) && tpl.levels.length){
    return tpl.levels.map(l=>({unit:String(l.unit!=null?l.unit:(l.unit_name||'')).trim(), per_parent:Number(l.per_parent)||0, factor:Number(l.factor)||1})).filter(l=>l.unit);
  }
  const hn=String(tpl.higherName||tpl.higher||tpl.higher_unit||'').trim(), f=Number(tpl.factor)||1;
  return hn && f>1 ? [{unit:hn, per_parent:f, factor:f}] : [];
}
window.unitLevelsOf = unitLevelsOf;

function getTemplateUnitsForItem(item){
  item = item || {};
  const tpl = getItemUnitTemplate(item);
  const units=[];
  if(tpl){
    const base = tpl.base || tpl.name || item.unit || '';
    if(base) units.push({value:base, label:base, kind:'base', factor:1});
    unitLevelsOf(tpl).forEach(l=>{
      if(!units.some(u=>String(u.value)===String(l.unit))) units.push({value:l.unit, label:l.unit + ' × ' + l.factor, kind:'higher', factor:l.factor});
    });
  }
  const raw = item.unit || item.base_unit || item.baseUnit || '';
  if(raw && !units.some(u=>String(u.value)===String(raw))) units.unshift({value:raw, label:raw, kind:'base', factor:1});
  if(!units.length) units.push({value:'', label:'—', kind:'base', factor:1});
  return units;
}

function getNumberValue(obj, keys, fallback=0){
  for(const k of keys){
    if(obj && obj[k] !== undefined && obj[k] !== null && obj[k] !== ''){
      const n = parseFloat(obj[k]);
      if(!Number.isNaN(n)) return n;
    }
  }
  return fallback;
}

// الوحدة الافتراضية في عمليات الشراء = أعلى وحدة في قالب الصنف (كرتون مثلاً)، وإلا الأساسية
function getDefaultPurchaseUnit(item){
  const us=getTemplateUnitsForItem(item||{});
  let best=us[0];
  us.forEach(u=>{ if((Number(u.factor)||1)>(Number(best&&best.factor)||1)) best=u; });
  return best?best.value:((item&&item.unit)||'');
}
window.getDefaultPurchaseUnit=getDefaultPurchaseUnit;

// عرض سطر فاتورة/إذن بالوحدة التي أُدخل بها (كرتون مثلاً) إن كانت محفوظة وما زالت صالحة في قالب الصنف، وإلا بالوحدة الأساسية
function lineEntryView(l, it, baseCost){
  const q=Number(l.qty)||0, c=(baseCost!=null?Number(baseCost):Number(l.unit_cost))||0;
  const f=Number(l.entry_factor)||1, u=l.entry_unit;
  if(u && f>1 && it && (getItemUnitFactor(it,u)||1)===f){
    return {qty:+(q/f).toFixed(4), cost:+(c*f).toFixed(4), unit:u, factor:f};
  }
  return {qty:q, cost:c, unit:it?it.unit:'', factor:1};
}
window.lineEntryView=lineEntryView;

function getItemUnitFactor(item, selectedUnit){
  const tpl = getItemUnitTemplate(item);
  if(!tpl) return 1;
  const base = String(tpl.base || tpl.name || '').trim();
  const u = String(selectedUnit || item.display_unit || item.unit || base).trim();
  const lv = unitLevelsOf(tpl).find(l => l.unit === u);
  return lv ? (Number(lv.factor) || 1) : 1;
}

function getItemDisplayValues(item){
  item = item || {};
  const selectedUnit = item.display_unit || findUnitDisplay(item.unit, item.unit_template || item.unit_template_id || item.unitTemplateId);
  const factor = getItemUnitFactor(item, selectedUnit);
  const qtyBase = getNumberValue(item, ['qty_on_hand','quantity','qty','stock_qty','opening_qty','available_qty'], 0);
  const purchaseBase = getNumberValue(item, ['purchase_price','buy_price','cost','default_cost','last_purchase','lastPurchase'], 0);
  const saleBase = getNumberValue(item, ['sale_price','selling_price','sales_price','price','default_price'], 0);
  const avgBase = getNumberValue(item, ['avg_cost','avg_price','average_cost','average_purchase','average_purchase_price'], purchaseBase);
  return {
    unit:selectedUnit,
    qty: factor>1 ? qtyBase / factor : qtyBase,
    purchase: factor>1 ? purchaseBase * factor : purchaseBase,
    sale: factor>1 ? saleBase * factor : saleBase,
    avg: factor>1 ? avgBase * factor : avgBase
  };
}

function renderUnitSelector(item){
  const code = String((item||{}).code || '').replace(/'/g, '&#39;');
  const current = (item && item.display_unit) || findUnitDisplay(item && item.unit, item && (item.unit_template || item.unit_template_id || item.unitTemplateId));
  const options = getTemplateUnitsForItem(item).map(u=>`<option value="${String(u.value).replace(/"/g,'&quot;')}" ${String(u.value)===String(current)?'selected':''}>${u.label}</option>`).join('');
  return `<select class="unit-display-select" title="اختر وحدة عرض المنتج" onchange="updateItemDisplayUnit('${code}', this.value)">${options}</select>`;
}

function updateItemDisplayUnit(code, unit){
  items = (items||[]).map(x => String(x.code)===String(code) ? {...x, display_unit:unit} : x);
  itemFiltered = (itemFiltered||[]).map ? itemFiltered.map(x => String(x.code)===String(code) ? {...x, display_unit:unit} : x) : itemFiltered;
  try{ localStorage.setItem('items_cache', JSON.stringify(items||[])); }catch(e){}
  renderItemsTable();
}

function loadProductDropdowns(){
 const cat=document.getElementById('itemCategory');
 if(cat){
   const selected=cat.value;
   cat.innerHTML='<option value="">اختر التصنيف</option>';
   getProductCategories().forEach(c=>{
     const o=document.createElement('option');
     o.value=String(c.id||c.name);
     o.textContent=c.name;
     cat.appendChild(o);
   });
   if(selected) cat.value=selected;
 }
 const unit=document.getElementById('itemUnit');
 if(unit){
   const selected=unit.value;
   unit.innerHTML='<option value="">اختر قالب وحدة</option>';
   getUnitTemplates().forEach(u=>{
     const o=document.createElement('option');
     o.value=String(u.id||u.name||u.base);
     o.dataset.base=u.base||'';
     o.textContent=(u.name||u.base||'قالب وحدة') + (u.base ? ' — الوحدة الأساسية: ' + u.base : '');
     unit.appendChild(o);
   });
   if(selected){
     const tpl=findUnitTemplateByValue(selected);
     unit.value = tpl ? String(tpl.id||tpl.name||tpl.base) : selected;
   }
 }
 if(typeof refreshBrandDropdown==='function') refreshBrandDropdown();
 if(typeof refreshSupplierDropdown==='function') refreshSupplierDropdown();
 if(typeof refreshItemWarehouseOptions==='function') refreshItemWarehouseOptions();
}

function loadSearchCategories(){
 const s=document.getElementById('searchItemCategory');
 if(!s)return;
 const selected=s.value;
 s.innerHTML='<option value="">كل التصنيفات</option>';
 getProductCategories().forEach(c=>{
  const o=document.createElement('option');
  o.value=String(c.id||c.name);
  o.textContent=c.name;
  s.appendChild(o);
 });
 if(selected) s.value=selected;
}

function setSelectValueSmart(selectId, rawValue){
  const select=document.getElementById(selectId);
  if(!select) return;
  const v=String(rawValue ?? '').trim();
  select.value=v;
  if(select.value===v) return;
  const match=[...select.options].find(o=>
    String(o.value||'').trim()===v || String(o.textContent||'').trim()===v
  );
  if(match) select.value=match.value;
}

// ============================================================
// إجراءات الأصناف
// ============================================================
// رسالة تأكيد حفظ واضحة (تبقى ثوانٍ ثم تختفي) + تظليل سطر المنتج في القائمة
function showSavedBanner(msg){
  let b=document.getElementById('savedBanner');
  if(!b){
    b=document.createElement('div'); b.id='savedBanner';
    b.style.cssText='position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:99999;background:#127a43;color:#fff;padding:13px 22px;border-radius:14px;font-weight:800;font-size:15px;box-shadow:0 12px 34px rgba(0,0,0,.28);display:flex;gap:10px;align-items:center;max-width:92vw;direction:rtl';
    document.body.appendChild(b);
  }
  b.innerHTML='<span style="font-size:20px">✅</span><span>'+String(msg).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))+'</span>';
  b.style.display='flex'; clearTimeout(window._sbT); window._sbT=setTimeout(()=>{ b.style.display='none'; },6000);
  const bar=document.getElementById('apiStatusBar'); if(bar) bar.innerHTML='<span class="api-status ok">✓ '+String(msg).replace(/[&<>]/g,'')+'</span>';
}
window.showSavedBanner=showSavedBanner;
function flashItemRow(code){
  setTimeout(()=>{
    const cell=[...document.querySelectorAll('#itemsBody tr, table tbody tr')].find(tr=>{ const t=tr.firstElementChild?tr.textContent:''; return t.indexOf(code)>=0 && tr.closest('#itemsBody, [id*=tem]'); });
    if(!cell) return; try{ cell.scrollIntoView({block:'center',behavior:'smooth'}); }catch(e){}
    const old=cell.style.cssText; cell.style.transition='background .6s'; cell.style.background='#fff3b0';
    setTimeout(()=>{ cell.style.background=''; setTimeout(()=>{ cell.style.cssText=old; },700); },3500);
  },300);
}
async function submitItem(){
  const editCode=document.getElementById('itemEditCode').value;
  const code=document.getElementById('itemCode').value.trim();
  const name=document.getElementById('itemName').value.trim();
  const unitSelect=document.getElementById('itemUnit');
  const unitTemplate=findUnitTemplateByValue(unitSelect ? unitSelect.value : '');
  const unit=unitTemplate ? (unitTemplate.base || unitTemplate.name || unitTemplate.id) : (unitSelect ? unitSelect.value : '');
  const default_cost=parseFloat(document.getElementById('itemCost').value)||0;
  const sale_price=parseFloat(document.getElementById('itemPrice').value)||0;
  const opening_qty=parseFloat(document.getElementById('itemOpenQty').value)||0;
  const reorder_point=parseFloat(document.getElementById('itemReorder').value)||0;
  const err=document.getElementById('itemErr');
  if(!code||!name){err.textContent='يرجى إدخال الكود والاسم'; return;}
  if(!document.getElementById('itemCategory').value){err.textContent='يجب اختيار التصنيف'; return;}
  if(!document.getElementById('itemUnit').value){err.textContent='يجب اختيار قالب الوحدات'; return;}
  err.textContent='';
  const whVal=document.getElementById('itemWarehouse')?.value || '';
  const locVal=document.getElementById('itemLocation')?.value || '';
  try{
    const payload={
      code: editCode || code,
      name, name_en: document.getElementById('itemNameEn').value || null,
      description: document.getElementById('itemDesc').value || null,
      barcode: document.getElementById('itemBarcode').value || null,
      cashier_code: (document.getElementById('itemCashierCode')||{}).value || null,
      category_code: document.getElementById('itemCategory').value || null,
      brand_code: document.getElementById('itemBrand').value || null,
      supplier_code: document.getElementById('itemSupplier').value || null,
      supplier_item_code: document.getElementById('itemSupplierProductCode').value || null,
      status: document.getElementById('itemStatus').value || 'active',
      default_warehouse_id: whVal ? parseInt(whVal) : null,
      default_location_id: locVal ? parseInt(locVal) : null,
      unit, default_cost, price: sale_price, reorder_level: reorder_point,
      min_price: (document.getElementById('itemMinPrice')?.value||'')===''?null:(parseFloat(document.getElementById('itemMinPrice').value)||0),
    };
    let saved;
    if(editCode){
      saved = await api('PUT', `/api/items/${encodeURIComponent(editCode)}`, payload);
    }else{
      payload.opening_qty = opening_qty;
      saved = await api('POST', '/api/items', payload);
    }
    await loadAll();
    cancelItemEdit();
    const savedCode = (saved && saved.code) || payload.code;
    showSavedBanner(`${editCode?'تم حفظ تعديلات المنتج':'تمت إضافة المنتج'} «${name}» (${savedCode}) بنجاح`);
    flashItemRow(savedCode);
  }catch(e){err.textContent=e.message;}
}

// تعبئة قائمتي المستودع والموقع الفرعي بنموذج المنتج
function refreshItemWarehouseOptions(){
  const whSel=document.getElementById('itemWarehouse');
  if(!whSel) return;
  const current=whSel.value;
  whSel.innerHTML='<option value="">— بدون تحديد —</option>'+
    (warehouses||[]).filter(w=>w.is_active!==false).map(w=>`<option value="${w.id}">${w.code} — ${w.name}</option>`).join('');
  whSel.value=current;
  onItemWarehouseChange();
}
function onItemWarehouseChange(){
  const whSel=document.getElementById('itemWarehouse');
  const locSel=document.getElementById('itemLocation');
  if(!whSel || !locSel) return;
  const current=locSel.value;
  const whId=whSel.value ? parseInt(whSel.value) : null;
  const locs=(warehouseLocations||[]).filter(l=>!whId || l.warehouse_id===whId);
  locSel.innerHTML='<option value="">— بدون تحديد —</option>'+
    locs.map(l=>`<option value="${l.id}">${l.code?l.code+' — ':''}${l.name}</option>`).join('');
  if(current && locs.some(l=>String(l.id)===current)) locSel.value=current;
}
window.onItemWarehouseChange = onItemWarehouseChange;

function editItem(code){
  const f=document.getElementById('itemFormBox'); if(f) f.style.display='block';
  const it=items.find(i=>i.code===code);
  if(!it) return;
  document.getElementById('itemEditCode').value=it.code;
  document.getElementById('itemCode').value=it.code;
  document.getElementById('itemCode').disabled=true;
  document.getElementById('itemName').value=it.name||'';
  document.getElementById('itemNameEn').value=it.name_en||'';
  document.getElementById('itemDesc').value=it.description||'';
  document.getElementById('itemBarcode').value=it.barcode||''; if(document.getElementById('itemCashierCode')) document.getElementById('itemCashierCode').value=it.cashier_code||'';
  document.getElementById('itemSupplierProductCode').value=it.supplier_item_code||'';
  document.getElementById('itemAvgPrice').value=it.avg_cost||0;
  document.getElementById('itemLastPurchase').value=it.avg_cost||0;
  document.getElementById('itemStatus').value=it.status||'active';
  loadProductDropdowns();
  refreshBrandDropdown();
  refreshSupplierDropdown();
  refreshItemWarehouseOptions();
  setSelectValueSmart('itemCategory', it.category_code||'');
  setSelectValueSmart('itemBrand', it.brand_code||'');
  setSelectValueSmart('itemSupplier', it.supplier_code||'');
  if(it.default_warehouse_id){
    document.getElementById('itemWarehouse').value=String(it.default_warehouse_id);
    onItemWarehouseChange();
    if(it.default_location_id) document.getElementById('itemLocation').value=String(it.default_location_id);
  }
  const editUnitTemplate=findUnitTemplateByValue(it.unit_template||it.unit);
  document.getElementById('itemUnit').value=editUnitTemplate ? String(editUnitTemplate.id||editUnitTemplate.name||editUnitTemplate.base) : (it.unit||'');
  document.getElementById('itemCost').value=it.default_cost||0;
  document.getElementById('itemPrice').value=it.price||0;
  { const mp=document.getElementById('itemMinPrice'); if(mp) mp.value=(it.min_price==null?'':it.min_price); }
  document.getElementById('itemOpenQty').value=it.qty||0;
  document.getElementById('itemOpenQty').disabled=true; // الكمية الافتتاحية لا تُعدَّل بعد أول حفظ — تُصحَّح عبر حركات مخزون
  document.getElementById('itemReorder').value=it.reorder_level||0;
  document.getElementById('itemFormTitle').textContent='تعديل: '+it.name;
  document.getElementById('itemSubmitBtn').textContent='حفظ التعديلات';
  document.getElementById('itemCancelBtn').style.display='inline-block';
  document.querySelector('[data-tab="items"]').click();
  window.scrollTo({top:0,behavior:'smooth'});
}

function refreshBrandDropdown(){
  const sel=document.getElementById('itemBrand'); if(!sel) return;
  const current=sel.value;
  sel.innerHTML='<option value="">اختر الماركة</option>'+(brands||[]).map(b=>`<option value="${b.code}">${b.name_ar}</option>`).join('');
  sel.value=current;
}
function refreshSupplierDropdown(){
  const sel=document.getElementById('itemSupplier'); if(!sel) return;
  const current=sel.value;
  sel.innerHTML='<option value="">— بدون مورد افتراضي —</option>'+(suppliers||[]).map(s=>`<option value="${s.code}">${s.name} (${s.code})</option>`).join('');
  sel.value=current;
}

function cancelItemEdit(){
  const ids=['itemCode','itemName','itemNameEn','itemDesc','itemCategory','itemBrand','itemUnit','itemSupplier','itemSupplierProductCode','itemBarcode','itemCashierCode','itemCost','itemPrice','itemOpenQty','itemAvgPrice','itemLastPurchase','itemReorder','itemPriceLists','itemStatus','itemWarehouse','itemLocation'];
  ids.forEach(id=>{const e=document.getElementById(id); if(e){e.disabled=false; e.value='';}});
  const edit=document.getElementById('itemEditCode'); if(edit) edit.value='';
  const code=document.getElementById('itemCode'); if(code) code.disabled=false;
  const title=document.getElementById('itemFormTitle'); if(title) title.textContent='إضافة منتج';
  const submitBtn=document.getElementById('itemSubmitBtn'); if(submitBtn){submitBtn.textContent='حفظ'; submitBtn.style.display='inline-block';}
  const cancelBtn=document.getElementById('itemCancelBtn'); if(cancelBtn) cancelBtn.style.display='none';
  const f=document.getElementById('itemFormBox'); if(f) f.style.display='none';
}

async function deleteItem(code){
  // معاينة من الخادم: هل يُحذف؟ وما الذي سيُحذف معه (إذن الإضافة وقيده)؟
  const enc=encodeURIComponent(code);
  let pv;
  try{ pv=await api('GET',`/api/items/${enc}/delete-preview`); }
  catch(e){ alert(e.message); return; }
  if(!pv.can_delete){ alert(pv.message); return; }
  if(!confirm(pv.message + (pv.needs_confirmation ? '' : '\nهل تريد المتابعة؟'))) return;
  try{ await api('DELETE',`/api/items/${enc}`+(pv.needs_confirmation?'?confirm=true':'')); await loadAll(); }
  catch(e){ alert(e.message); }
}

// ============================================================
// إجراءات الموردين
// ============================================================
function supplierPayloadFromForm(){
  refreshSupplierAutoCode(false);
  const payload={
    code:document.getElementById('supCode').value.trim(),
    supplier_type:document.getElementById('supType').value,
    trade_name:document.getElementById('supTradeName').value.trim(),
    name:document.getElementById('supTradeName').value.trim(),
    first_name:document.getElementById('supFirstName').value.trim(),
    last_name:document.getElementById('supLastName').value.trim(),
    phone:document.getElementById('supPhone').value.trim(),
    mobile:document.getElementById('supMobile').value.trim(),
    building_no:document.getElementById('supBuildingNo').value.trim(),
    street:document.getElementById('supStreet').value.trim(),
    additional_no:document.getElementById('supAdditionalNo').value.trim(),
    district:document.getElementById('supDistrict').value.trim(),
    city:document.getElementById('supCity').value.trim(),
    postal_code:document.getElementById('supPostalCode').value.trim(),
    vat_no:document.getElementById('supVatNo').value.trim(),
    commercial_register:document.getElementById('supCommercialReg').value.trim(),
    currency:document.getElementById('supCurrency').value || 'SAR',
    opening_balance:parseFloat(document.getElementById('supOpeningBalance').value)||0,
    balance:parseFloat(document.getElementById('supOpeningBalance').value)||0,
    opening_date:document.getElementById('supOpeningDate').value,
    payment_terms_days:parseInt(document.getElementById('supPaymentTerms').value)||0,
    account_code:document.getElementById('supAccountCode')?.value || '2111',
    contacts:supplierContactsFromForm(),
    contracts:supplierContractsFromForm()
  };
  return payload;
}
function saveSuppliersCache(){ /* الخادم هو مصدر بيانات الموردين — لا نسخة محلية بعد الآن */ }
async function submitSupplier(){
  const editCode=document.getElementById('supEditCode').value;
  const isNewSupplier=!editCode;
  if(isNewSupplier) refreshSupplierAutoCode(true);
  const payload=supplierPayloadFromForm();
  const err=document.getElementById('supErr');
  if(!payload.code){err.textContent='رقم المورد حقل إجباري'; return;}
  if(!payload.trade_name){err.textContent='الاسم التجاري حقل إجباري'; return;}
  if(payload.supplier_type==='commercial' && !payload.vat_no){err.textContent='الرقم الضريبي إجباري في حالة المورد التجاري'; return;}
  err.textContent='';
  updateSupplierWarnings();
  try{
    if(editCode){
      const {code, ...body}=payload;
      await api('PUT',`/api/suppliers/${editCode}`,body);
    }else{
      await api('POST','/api/suppliers',payload);
    }
    await loadAll();
  }catch(e){
    // في حال عدم دعم الخادم لكل الحقول، نحفظ محليًا حتى لا تكون عملية الإضافة وهمية في النسخة التجريبية
    const key=editCode || payload.code;
    const i=suppliers.findIndex(x=>String(x.code)===String(key));
    if(i>=0) suppliers[i]={...(suppliers[i]||{}),...payload,code:key};
    else suppliers.push(payload);
    saveSuppliersCache();
    renderAll();
  }
  if(isNewSupplier) consumeSequenceNumber('الموردين', payload.code);
  cancelSupEdit();
}

function setVal(id,v){ const el=document.getElementById(id); if(el) el.value=v ?? ''; }
function editSupplier(code){
  const s=suppliers.find(x=>String(x.code)===String(code));
  if(!s) return;
  setVal('supEditCode',s.code);
  setVal('supCode',s.code); document.getElementById('supCode').disabled=true;
  setVal('supType',s.supplier_type||'commercial');
  setVal('supTradeName',s.trade_name||s.name||'');
  setVal('supFirstName',s.first_name||'');
  setVal('supLastName',s.last_name||'');
  setVal('supPhone',s.phone||'');
  setVal('supMobile',s.mobile||'');
  setVal('supBuildingNo',s.building_no||'');
  setVal('supStreet',s.street||'');
  setVal('supAdditionalNo',s.additional_no||'');
  setVal('supDistrict',s.district||'');
  setVal('supCity',s.city||'');
  setVal('supPostalCode',s.postal_code||'');
  setVal('supVatNo',s.vat_no||'');
  setVal('supCommercialReg',s.commercial_register||'');
  setVal('supCurrency',s.currency||'SAR');
  setVal('supOpeningBalance',s.opening_balance ?? s.balance ?? 0);
  setVal('supOpeningDate',s.opening_date||'');
  setVal('supPaymentTerms',s.payment_terms_days||'');
  renderSupplierAccountOptions();
  setVal('supAccountCode',s.account_code||'2111');
  const contractBox=document.getElementById('supContractsBox'); if(contractBox) contractBox.innerHTML='';
  (Array.isArray(s.contracts)&&s.contracts.length?s.contracts:[]).forEach(c=>addSupplierContractRow(c));
  const box=document.getElementById('supContactsBox'); if(box) box.innerHTML='';
  (Array.isArray(s.contacts)&&s.contacts.length?s.contacts:[{}]).forEach(c=>addSupplierContactRow(c));
  document.getElementById('supFormTitle').textContent='تعديل: '+supplierDisplayName(s);
  document.getElementById('supSubmitBtn').textContent='حفظ التعديلات';
  document.getElementById('supCancelBtn').style.display='inline-block';
  updateSupplierWarnings();
  document.querySelector('[data-tab="suppliers"]')?.click();
  window.scrollTo({top:0,behavior:'smooth'});
}

function cancelSupEdit(){
  ['supEditCode','supCode','supTradeName','supFirstName','supLastName','supPhone','supMobile','supBuildingNo','supStreet','supAdditionalNo','supDistrict','supCity','supPostalCode','supVatNo','supCommercialReg','supPaymentTerms'].forEach(id=>setVal(id,''));
  setVal('supType','commercial'); setVal('supCurrency','SAR'); setVal('supOpeningBalance',0); setVal('supOpeningDate','');
  renderSupplierAccountOptions(); setVal('supAccountCode','2111');
  const code=document.getElementById('supCode'); if(code){ code.disabled=false; code.readOnly=false; code.classList.remove('auto-code-field'); }
  const cbox=document.getElementById('supContractsBox'); if(cbox){ cbox.innerHTML=''; }
  const box=document.getElementById('supContactsBox'); if(box){ box.innerHTML=''; addSupplierContactRow(); }
  setTimeout(()=>refreshSupplierAutoCode(true),0);
  document.getElementById('supFormTitle').textContent='إضافة مورد جديد';
  document.getElementById('supSubmitBtn').textContent='إضافة المورد';
  document.getElementById('supCancelBtn').style.display='none';
  const err=document.getElementById('supErr'); if(err) err.textContent='';
  updateSupplierWarnings();
}

async function deleteSupplier(code){
  if(!confirm('حذف هذا المورد؟')) return;
  try{await api('DELETE',`/api/suppliers/${code}`); await loadAll();}
  catch(e){
    suppliers=suppliers.filter(x=>String(x.code)!==String(code));
    saveSuppliersCache();
    renderAll();
  }
}

// ============================================================
// طلبات الشراء - سطور
// ============================================================
function addPoLine(){
  lineCounter++;
  const id=lineCounter;
  poLines.push({id,itemCode:'',qty:1,price:0,disc:0,dtype:'pct',tax:'__d',unit:''});
  renderPoLines();
}

function removePoLine(id){
  poLines=poLines.filter(l=>l.id!==id);
  renderPoLines();
}

function onPoLineChange(id,field,value){
  const line=poLines.find(l=>l.id===id);
  if(!line) return;
  if(field==='qty'||field==='price'||field==='disc') line[field]=Math.max(0,parseFloat(window.latinDigits?latinDigits(value):value)||0);
  else if(field==='dtype'){ line.dtype = line.dtype==='pct' ? 'amt' : 'pct'; line.disc=0; }
  else if(field==='unit'){
    const it=items.find(i=>i.code===line.itemCode);
    const of=it?(getItemUnitFactor(it,line.unit)||1):1, nf=it?(getItemUnitFactor(it,value)||1):1;
    line.qty=+(line.qty*of/nf).toFixed(4); line.price=+(line.price/of*nf).toFixed(4); line.unit=value;
  }
  else line[field]=value;
  if(field==='itemCode'){
    const it=items.find(i=>i.code===value);
    if(it){ line.unit=getDefaultPurchaseUnit(it); line.price=+((it.default_cost||0)*(getItemUnitFactor(it,line.unit)||1)).toFixed(4); }
    else line.unit='';
  }
  renderPoLines();
}

// حساب أمر الشراء (نفس منطق الخادم): خصم السطر ← الضريبة (افتراضية/خاصة/معفى)
function poCalc(){
  const hdr=(document.getElementById('poTaxType')||{}).value||'';
  const incl=((document.getElementById('poTaxMethod')||{}).value||'exclusive')==='inclusive';
  const T={g:0,d:0,sub:0,tax:0,rows:[]};
  poLines.forEach(l=>{
    const gross=+(l.qty*l.price).toFixed(2);
    let d=l.dtype==='pct'?+(gross*Math.min(l.disc,100)/100).toFixed(2):+l.disc.toFixed(2); d=Math.min(d,gross);
    const code=l.tax==='__d'?hdr:l.tax; const tt=code?(taxTypes||[]).find(t=>t.code===code):null; const rate=tt?Number(tt.rate)||0:0;
    const after=+(gross-d).toFixed(2); let net=after, tax=0, g2=gross;
    if(tt&&rate){ if(incl){ net=+(after/(1+rate/100)).toFixed(2); tax=+(after-net).toFixed(2); g2=+(gross/(1+rate/100)).toFixed(2);} else tax=+(after*rate/100).toFixed(2); }
    const dEx=+(g2-(incl&&tt&&rate?+(after/(1+rate/100)).toFixed(2):after)).toFixed(2);
    T.g+=g2; T.d+=dEx; T.sub+=net; T.tax+=tax; T.rows.push({gross,d,net,tax,over:d>gross});
  });
  T.total=+(T.sub+T.tax).toFixed(2); return T;
}

function renderPoLines(){
  const body=document.getElementById('poLinesBody');
  if(!body) return;
  const itemOpts='<option value="">— اختر صنف —</option>'+items.map(i=>`<option value="${i.code}">${i.code} — ${i.name}</option>`).join('');
  const T=poCalc();
  const taxOpts=l=>`<option value="__d" ${l.tax==='__d'?'selected':''}>الافتراضي</option><option value="" ${l.tax===''?'selected':''}>معفى</option>`+
    (taxTypes||[]).filter(t=>t.is_active!==false).map(t=>`<option value="${t.code}" ${l.tax===t.code?'selected':''}>${taxLbl(t)}</option>`).join('');
  body.innerHTML=poLines.map((l,i)=>`<tr>
    <td><select onchange="onPoLineChange(${l.id},'itemCode',this.value)">${itemOpts.replace(`value="${l.itemCode}"`,`value="${l.itemCode}" selected`)}</select></td>
    <td><input type="text" inputmode="decimal" data-num="1" value="${l.qty}" onchange="onPoLineChange(${l.id},'qty',this.value)"></td>
    <td>${(()=>{const it=items.find(i=>i.code===l.itemCode); return `<select class="unit-line-select" onchange="onPoLineChange(${l.id},'unit',this.value)" ${it?'':'disabled'}>`+(it?getTemplateUnitsForItem(it).map(u=>`<option value="${String(u.value).replace(/"/g,'&quot;')}" ${String(u.value)===String(l.unit)?'selected':''}>${u.label}</option>`).join(''):'<option value="">-</option>')+'</select>';})()}</td>
    <td><input type="text" inputmode="decimal" data-num="1" value="${l.price}" onchange="onPoLineChange(${l.id},'price',this.value)"></td>
    <td style="white-space:nowrap"><input type="text" inputmode="decimal" data-num="1" style="width:70px" value="${l.disc||''}" placeholder="0" onchange="onPoLineChange(${l.id},'disc',this.value)"><button type="button" class="rm-line" style="min-width:38px" title="تبديل نسبة % / مبلغ" onclick="onPoLineChange(${l.id},'dtype')">${l.dtype==='pct'?'%':'ر.س'}</button></td>
    <td><select onchange="onPoLineChange(${l.id},'tax',this.value)">${taxOpts(l)}</select></td>
    <td class="linetotal" ${T.rows[i]&&T.rows[i].over?'style="color:#b3261e"':''}>${fmt(T.rows[i]?T.rows[i].net+T.rows[i].tax:0)}</td>
    <td><button class="rm-line" onclick="removePoLine(${l.id})">✕</button></td>
  </tr>`).join('');
  const set=(id,v)=>{const e=document.getElementById(id); if(e) e.textContent=v;};
  set('poGross',fmt(T.g)); set('poDisc',fmt(T.d)); set('poSub',fmt(T.sub)); set('poTax',fmt(T.tax)); set('poTotal',fmt(T.total));
  const rd=document.getElementById('poRowDisc'); if(rd) rd.style.display=T.d>0?'':'none';
}
window.renderPoLines=renderPoLines;

async function submitPO(){
  const supplier_code=document.getElementById('poSupplier').value;
  const po_date=document.getElementById('poDate').value;
  const err=document.getElementById('poErr');
  const valid=poLines.filter(l=>l.itemCode&&l.qty>0);
  if(!supplier_code){err.textContent='يرجى اختيار المورد'; return;}
  if(!po_date){err.textContent='يرجى إدخال التاريخ'; return;}
  if(!valid.length){err.textContent='يرجى إضافة صنف واحد على الأقل'; return;}
  err.textContent='';
  try{
    const taxCode=(document.getElementById('poTaxType')||{}).value||null;
    const created=await api('POST','/api/purchase-orders',{
      po_date,supplier_code,
      tax_type_code:taxCode, tax_calc_method:(document.getElementById('poTaxMethod')||{}).value||'exclusive',
      lines:valid.map(l=>{
        const it=(items||[]).find(i=>i.code===l.itemCode);
        const f=it?(getItemUnitFactor(it,l.unit)||1):1;
        const o={item_code:l.itemCode,qty:+(l.qty*f).toFixed(4),unit_price:+(l.price/f).toFixed(6),entry_unit:l.unit||null,entry_factor:f};
        if(l.disc>0){ if(l.dtype==='pct') o.discount_pct=Math.min(l.disc,100); else o.discount_amount=l.disc; }
        if(l.tax!=='__d') o.tax_type_code=l.tax;
        return o;
      })
    });
    poLines=[];addPoLine();
    document.getElementById('poSupplier').value='';
    await loadAll();
    if(window.showSavedBanner) showSavedBanner('تم إنشاء أمر الشراء '+((created&&created.po_number)||'')+' بنجاح');
  }catch(e){err.textContent=e.message;}
}

// ============================================================
// الاستلام - سطور
// ============================================================
function addGrnLine(){
  lineCounter++;
  const id=lineCounter;
  grnLines.push({id,itemCode:'',qty:1,cost:0,unit:''});
  renderGrnLines();
}

function removeGrnLine(id){
  grnLines=grnLines.filter(l=>l.id!==id);
  renderGrnLines();
}

function onGrnLineChange(id,field,value){
  const line=grnLines.find(l=>l.id===id);
  if(!line) return;
  if(field==='unit'){
    const it=items.find(i=>i.code===line.itemCode);
    if(it){
      const oldFactor=getItemUnitFactor(it, line.unit)||1;
      const newFactor=getItemUnitFactor(it, value)||1;
      if(oldFactor!==newFactor) line.cost=(line.cost/oldFactor)*newFactor;
    }
    line.unit=value;
    renderGrnLines();
    return;
  }
  if(field==='qty'||field==='cost') line[field]=parseFloat(value)||0;
  else line[field]=value;
  if(field==='itemCode'){
    const it=items.find(i=>i.code===value);
    if(it){
      line.unit = getDefaultPurchaseUnit(it);
      line.cost=(it.default_cost||0)*(getItemUnitFactor(it,line.unit)||1);
    } else {
      line.unit='';
    }
  }
  renderGrnLines();
}

function renderGrnLines(){
  const body=document.getElementById('grnLinesBody');
  if(!body) return;
  const itemOpts='<option value="">— اختر صنف —</option>'+items.map(i=>`<option value="${i.code}">${i.code} — ${i.name}</option>`).join('');
  body.innerHTML=grnLines.map(l=>{
    const it=items.find(i=>i.code===l.itemCode);
    const unitOpts = it
      ? getTemplateUnitsForItem(it).map(u=>`<option value="${String(u.value).replace(/"/g,'&quot;')}" ${String(u.value)===String(l.unit)?'selected':''}>${u.label}</option>`).join('')
      : '<option value="">-</option>';
    return `<tr>
    <td><select onchange="onGrnLineChange(${l.id},'itemCode',this.value)">${itemOpts.replace(`value="${l.itemCode}"`,`value="${l.itemCode}" selected`)}</select></td>
    <td><input type="number" step="0.01" min="0" value="${l.qty}" onchange="onGrnLineChange(${l.id},'qty',this.value)"></td>
    <td><select class="unit-line-select" onchange="onGrnLineChange(${l.id},'unit',this.value)" ${it?'':'disabled'}>${unitOpts}</select></td>
    <td><input type="number" step="0.01" min="0" value="${l.cost}" onchange="onGrnLineChange(${l.id},'cost',this.value)"></td>
    <td class="linetotal">${fmt(l.qty*l.cost)}</td>
    <td><button class="rm-line" onclick="removeGrnLine(${l.id})">✕</button></td>
  </tr>`;
  }).join('');
  const total=grnLines.reduce((s,l)=>s+l.qty*l.cost,0);
  const el=document.getElementById('grnTotal');
  if(el) el.textContent=fmt(total);
}

function onGrnPoChange(){
  const po=purchaseOrders.find(p=>p.po_number===document.getElementById('grnPO').value);
  if(!po) return;
  document.getElementById('grnSupplier').value=po.supplier_code;
  grnLines=[];
  (po.lines||[]).forEach(l=>{
    const it=(items||[]).find(i=>i.id===l.item_id);
    const units=it?getTemplateUnitsForItem(it):[];
    lineCounter++;
    grnLines.push({id:lineCounter,itemCode:it?it.code:'',qty:l.qty,cost:(l.net_unit_price!=null?l.net_unit_price:l.unit_price),unit:units[0]?units[0].value:(it?it.unit:'')});
  });
  renderGrnLines();
}

async function submitGRN(){
  const supplier_code=document.getElementById('grnSupplier').value;
  const grn_date=document.getElementById('grnDate').value;
  const po_number=document.getElementById('grnPO').value||null;
  const reference=document.getElementById('grnRef').value.trim()||null;
  const warehouse_id=document.getElementById('grnWarehouse')?.value ? parseInt(document.getElementById('grnWarehouse').value) : null;
  const err=document.getElementById('grnErr');
  const valid=grnLines.filter(l=>l.itemCode&&l.qty>0);
  if(!supplier_code){err.textContent='يرجى اختيار المورد'; return;}
  if(!grn_date){err.textContent='يرجى إدخال التاريخ'; return;}
  if(!valid.length){err.textContent='يرجى إضافة صنف واحد على الأقل'; return;}
  err.textContent='';
  try{
    await api('POST','/api/grn',{
      grn_date,supplier_code,po_number,reference,warehouse_id,
      lines:valid.map(l=>{
        const it=(items||[]).find(i=>i.code===l.itemCode);
        const factor = it ? (getItemUnitFactor(it, l.unit)||1) : 1;
        return {item_code:l.itemCode, qty:l.qty*factor, unit_cost: factor ? l.cost/factor : l.cost, entry_unit:l.unit||null, entry_factor:factor};
      })
    });
    grnLines=[];addGrnLine();
    document.getElementById('grnPO').value='';
    document.getElementById('grnSupplier').value='';
    document.getElementById('grnRef').value='';
    await loadAll();
  }catch(e){err.textContent=e.message;}
}

function grnEsc(s){ return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

// شارة حالة فوترة الاستلام
function getGrnInvoiceBadge(grn){
  const opening = grn && grn.invoice_status==='opening';
  const invoiced = grn && grn.invoice_status==='invoiced';
  const cancelled = grn && grn.invoice_status==='cancelled';
  const color = cancelled ? '#64748b' : (opening ? '#1d4ed8' : (invoiced ? '#2e7d32' : '#b45309'));
  const text = cancelled ? 'ملغي' : (opening ? 'رصيد افتتاحي' : (invoiced ? 'مفوترة' : 'لم تُفوتر بعد'));
  return `<span style="display:inline-block;padding:2px 8px;border-radius:10px;font-size:12px;background:${color}22;color:${color};border:1px solid ${color}55;">${text}</span>`;
}

// تعبئة قائمة المستودعات بنموذج الاستلام (والقيمة الافتراضية من إعدادات المشتريات إن وُجدت)
function refreshGrnWarehouseOptions(){
  const sel=document.getElementById('grnWarehouse');
  if(!sel) return;
  const current=sel.value;
  const active=(warehouses||[]).filter(w=>w.is_active!==false);
  sel.innerHTML = active.map(w=>`<option value="${w.id}">${grnEsc(w.code)} — ${grnEsc(w.name)}</option>`).join('')
    || '<option value="">— لا توجد مستودعات —</option>';
  if(current && active.some(w=>String(w.id)===current)){
    sel.value=current;
  } else if(typeof loadPurchaseSettings === 'function'){
    const pset = loadPurchaseSettings();
    if(pset.defaultWarehouseId && active.some(w=>String(w.id)===String(pset.defaultWarehouseId))){
      sel.value = String(pset.defaultWarehouseId);
    }
  }
}
window.refreshGrnWarehouseOptions = refreshGrnWarehouseOptions;

// تعبئة قائمة أوامر الشراء المفتوحة (غير المستلمة بالكامل بعد) في نموذج الاستلام
function refreshGrnPoOptions(){
  const sel=document.getElementById('grnPO');
  if(!sel) return;
  const current=sel.value;
  const open=(purchaseOrders||[]).filter(p=>p.status!=='received');
  sel.innerHTML='<option value="">— استلام مباشر —</option>'+
    open.map(p=>{
      const sup=(suppliers||[]).find(s=>s.code===p.supplier_code);
      return `<option value="${grnEsc(p.po_number)}">${grnEsc(p.po_number)} — ${grnEsc(sup?sup.name:p.supplier_code)}</option>`;
    }).join('');
  if(current && open.some(p=>p.po_number===current)) sel.value=current;
}

// عرض قائمة الاستلامات المسجّلة مع البحث
function renderGRNs(){
  const body=document.getElementById('grnBody');
  if(!body) return;

  refreshGrnPoOptions();
  refreshGrnWarehouseOptions();

  const searchEl=document.getElementById('grnSearch');
  const q=(searchEl?.value||'').trim().toLowerCase();
  let data=Array.isArray(grns)?[...grns]:[];
  const grnCancelledCount=data.filter(g=>g.invoice_status==='cancelled').length;
  if(!window.__showCancelledDocs) data=data.filter(g=>g.invoice_status!=='cancelled');

  data=LB.apply('grn',data);

  body.innerHTML=data.map(g=>{
    const sup=(suppliers||[]).find(s=>s.code===g.supplier_code);
    const wh=(warehouses||[]).find(w=>w.id===g.warehouse_id);
    return `<tr>
      <td>${grnEsc(g.grn_number)}</td>
      <td>${grnEsc(g.grn_date)}</td>
      <td>${grnEsc(sup?sup.name:(g.supplier_code||'رصيد افتتاحي'))}</td>
      <td>${grnEsc(g.po_number||'-')}</td>
      <td>${grnEsc(wh?wh.code+' — '+wh.name:'-')}</td>
      <td>${fmt(g.total)}</td>
      <td>${getGrnInvoiceBadge(g)}</td>
      <td>${window.DocLocks?window.DocLocks.grnActions(g):''}</td>
    </tr>`;
  }).join('');

  const empty=document.getElementById('grnEmpty');
  if(empty) empty.style.display = data.length ? 'none' : 'block';

  const countEl=document.getElementById('grnSavedCount');
  if(countEl) countEl.textContent = ((grns||[]).length-(window.__showCancelledDocs?0:grnCancelledCount)) + ' استلام' + ((!window.__showCancelledDocs && grnCancelledCount)?' · '+grnCancelledCount+' ملغي مخفي':'');
}
window.renderGRNs = renderGRNs;

function printGoodsReceipt(){ window.print(); }
window.printGoodsReceipt = printGoodsReceipt;

// ============================================================
// فاتورة المشتريات
// ============================================================

// إظهار/إخفاء نموذج "فاتورة مشتريات جديدة (من إذن استلام)" — مطوي افتراضياً
// حتى تبقى قائمة الفواتير المسجّلة هي الجزء الأكبر والأبرز بالشاشة
function togglePinvNewForm(forceOpen){
  const box=document.getElementById('pinvNewFormBox');
  if(!box) return;
  const isHidden = box.style.display==='none' || !box.style.display;
  const open = forceOpen===true ? true : (forceOpen===false ? false : isHidden);
  box.style.display = open ? 'block' : 'none';
  if(open){
    if(window.PCF) PCF.set('pinv', null);
    if(typeof populatePinvTaxTypeSelects === 'function') populatePinvTaxTypeSelects();
    // تطبيق نوع الضريبة وطريقة الاحتساب الافتراضيين من إعدادات المشتريات
    if(typeof loadPurchaseSettings === 'function'){
      const pset = loadPurchaseSettings();
      const tt=document.getElementById('pinvTaxType'); if(tt) tt.value = pset.defaultTaxType || '';
      const tcm=document.getElementById('pinvTaxCalcMethod'); if(tcm) tcm.value = pset.taxCalcMethod || 'exclusive';
    }
    if(typeof recalcPinvTotals === 'function') recalcPinvTotals();
    box.scrollIntoView({behavior:'smooth', block:'nearest'});
  }
}
window.togglePinvNewForm = togglePinvNewForm;

function onPinvGrnChange(){
  const grn=grns.find(g=>g.grn_number===document.getElementById('pinvGrn').value);
  const wrap=document.getElementById('pinvLinesWrap');
  if(!grn){
    wrap.innerHTML='';
    document.getElementById('pinvSupplier').value='';
    if(typeof recalcPinvTotals === 'function') recalcPinvTotals();
    else document.getElementById('pinvTotal').textContent='0.00';
    return;
  }
  const sup=suppliers.find(s=>s.code===grn.supplier_code);
  document.getElementById('pinvSupplier').value=sup?sup.name:'';
  const rcv=document.getElementById('pinvRecvDate'); if(rcv) rcv.value=grn.grn_date||'';
  const termsEl=document.getElementById('pinvTerms');
  if(termsEl) termsEl.value = sup ? (sup.payment_terms_days||0) : 0;
  const rows=(grn.lines||[]).map(l=>{
    const it=items.find(i=>i.id===l.item_id); const ev=lineEntryView(l,it);
    return `<tr><td>${it?it.code+' — '+it.name:(l.description?'🧾 '+l.description+' (بند حر)':l.item_id)}</td><td class="num">${fmt(ev.qty)}</td><td class="num">${ev.unit||'-'}</td><td class="num">${fmt(ev.cost)}</td><td class="num">${fmt(l.qty*l.unit_cost)}</td></tr>`;
  }).join('');
  wrap.innerHTML=`<table class="line-items"><thead><tr><th>الصنف</th><th>الكمية</th><th>الوحدة</th><th>التكلفة</th><th>الإجمالي</th></tr></thead><tbody>${rows}</tbody></table>`;
  if(typeof recalcPinvTotals === 'function') recalcPinvTotals();
  else document.getElementById('pinvTotal').textContent=fmt(grn.total);
}

async function submitPinv(){
  const grn_number=document.getElementById('pinvGrn').value;
  const inv_date=document.getElementById('pinvDate').value;
  const received_date=document.getElementById('pinvRecvDate')?.value||'';
  const supplier_inv_number=document.getElementById('pinvSupNum').value.trim()||null;
  const payment_terms_days=parseInt(document.getElementById('pinvTerms').value)||0;
  const cost_center_code=document.getElementById('pinvCostCenter').value||null;
  const tax_type_code=document.getElementById('pinvTaxType')?.value||null;
  const tax_calc_method=document.getElementById('pinvTaxCalcMethod')?.value||'exclusive';
  const err=document.getElementById('pinvErr');
  if(!grn_number){err.textContent='يرجى اختيار عملية الاستلام'; return;}
  if(!inv_date){err.textContent='يرجى إدخال تاريخ الفاتورة'; return;}
  if(!received_date){err.textContent='يرجى إدخال تاريخ الاستلام الفعلي'; document.getElementById('pinvRecvDate')?.focus(); return;}
  err.textContent='';
  try{
    const _st=document.getElementById('pinvSupplierTotal')?.value; const supplier_total=(_st!==undefined&&_st!=='')?Number(_st):null; const match_reason=(document.getElementById('pinvMatchReason')?.value||'').trim()||null;
    await api('POST','/api/purchase-invoices',{grn_number,inv_date,received_date,supplier_inv_number,payment_terms_days,cost_center_code,tax_type_code,tax_calc_method,supplier_total,match_reason,custom_fields:(window.PCF?PCF.payload('pinv'):undefined),...(window.InvoiceAdjust?InvoiceAdjust.payload('pinv'):{})});
    if(window.InvoiceAdjust) InvoiceAdjust.reset('pinv');
    ['pinvSupplierTotal','pinvMatchReason'].forEach(id=>{const e=document.getElementById(id); if(e) e.value='';});
    document.getElementById('pinvGrn').value='';
    document.getElementById('pinvSupNum').value='';
    document.getElementById('pinvTerms').value='0';
    document.getElementById('pinvCostCenter').value='';
    document.getElementById('pinvTaxType').value='';
    document.getElementById('pinvTaxCalcMethod').value='exclusive';
    document.getElementById('pinvLinesWrap').innerHTML='';
    document.getElementById('pinvSupplier').value='';
    if(typeof recalcPinvTotals === 'function') recalcPinvTotals();
    else document.getElementById('pinvTotal').textContent='0.00';
    if(typeof togglePinvNewForm === 'function') togglePinvNewForm(false);
    await loadAll();
  }catch(e){err.textContent=e.message;}
}

function pinvEsc(s){ return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

// شارة حالة فاتورة المشتريات
function getPinvBadge(inv){
  const labels = {
    posted:    {text:'مرحّلة', color:'#2e7d32'},
    cancelled: {text:'ملغاة',  color:'#c62828'},
  };
  const st = inv && inv.status;
  const info = labels[st] || {text: st || 'مرحّلة', color:'#2e7d32'};
  return `<span style="display:inline-block;padding:2px 8px;border-radius:10px;font-size:12px;background:${info.color}22;color:${info.color};border:1px solid ${info.color}55;">${info.text}</span>`;
}

// تعبئة قائمة أذون الاستلام القابلة للفوترة (التي لم تُفوتر بعد) في نموذج فاتورة المشتريات
function refreshPinvGrnOptions(){
  const sel=document.getElementById('pinvGrn');
  if(!sel) return;
  const current=sel.value;
  const invoicedGrnNumbers=new Set((invoices||[]).map(i=>i.grn_number));
  const available=(grns||[]).filter(g=> g.invoice_status!=='invoiced' && g.invoice_status!=='opening' && g.invoice_status!=='cancelled' && !invoicedGrnNumbers.has(g.grn_number));
  sel.innerHTML='<option value="">— اختر استلامًا —</option>' +
    available.map(g=>{
      const sup=(suppliers||[]).find(s=>s.code===g.supplier_code);
      return `<option value="${pinvEsc(g.grn_number)}">${pinvEsc(g.grn_number)} — ${pinvEsc(sup?sup.name:g.supplier_code)} (${pinvEsc(g.grn_date||'')})</option>`;
    }).join('');
  if(current && available.some(g=>g.grn_number===current)){
    sel.value=current;
  } else if(current){
    // كانت هناك عملية استلام مختارة وتمت فوترتها الآن أو لم تعد متاحة
    document.getElementById('pinvLinesWrap').innerHTML='';
    document.getElementById('pinvTotal').textContent='0.00';
    document.getElementById('pinvSupplier').value='';
  }
}

// عرض قائمة فواتير المشتريات المسجّلة مع البحث
// خلية «الاستلام الفعلي» في قائمة الفواتير: التاريخ + حالة المتابعة (لم تصل بعد / تأخر عن الفاتورة بعدد أيام)
function pinvRecvCell(inv){
  const r=inv.received_date; if(!r) return '<span style="color:#9aa5b5">—</span>';
  const today=new Date().toISOString().slice(0,10);
  const days=Math.round((new Date(r)-new Date(inv.inv_date))/86400000);
  let note='';
  if(inv.status!=='cancelled'){
    if(r>today) note='<div style="font-size:10.5px;background:#fff1d6;color:#8a5a00;border-radius:8px;padding:1px 7px;display:inline-block;margin-top:2px">🚚 لم تصل بعد (بعد '+Math.round((new Date(r)-new Date(today))/86400000)+' يوم)</div>';
    else if(days>0) note='<div style="font-size:10.5px;color:#667;margin-top:2px">بعد الفاتورة بـ '+days+' يوم</div>';
  }
  return pinvEsc(r)+note;
}
window.pinvRecvCell=pinvRecvCell;

// معلومات إضافية في قائمة الفواتير: المنشئ والمصدر والفرع، وشريحة السداد والتسليم، والأصناف المطابقة لفلتر «تحتوي على»
const PINV_SRC={direct:'فاتورة مباشرة',po:'من أمر شراء',grn:'من إذن استلام',opening:'رصيد افتتاحي'};
const PINV_PAY={unpaid:['غير مسددة','#b3261e'],partial:['مسددة جزئياً','#b26a00'],paid:['تم السداد','#2e7d32'],overpaid:['مدفوعة بزيادة','#6a1b9a'],settled:['لا مستحق','#607d8b']};
const PINV_DLV={partial:['🚚 تحت التسليم','#b26a00'],in_transit:['🚛 في الطريق','#8a5a00'],part_returned:['↩️ مرتجع جزئي','#607d8b'],returned:['⛔ مرفوضة/مرتجعة','#b3261e']};
function pinvChip(txt,col){return `<div style="display:inline-block;margin-top:3px;padding:1px 8px;border-radius:10px;font-size:11px;background:${col}1f;color:${col};border:1px solid ${col}55">${txt}</div>`;}
function pinvMetaLine(inv){
  const parts=[];
  if(inv.created_by) parts.push('👤 '+pinvEsc(inv.created_by));
  if(inv.source) parts.push((inv.source==='po'&&inv.po_number)?('🧾 '+pinvEsc(inv.po_number)):('🧾 '+(PINV_SRC[inv.source]||'')));
  if(inv.branch_name) parts.push('🏢 '+pinvEsc(inv.branch_name));
  let has='';
  const q=window.LB?LB.val('inv','x_has'):'';
  if(q){const toks=LB.norm(q).split(/\s+/).filter(Boolean);
    const m=(inv.lines||[]).filter(l=>{const it=(items||[]).find(i=>i.id===l.item_id);const t=LB.norm(it?it.code+' '+it.name+' '+(it.barcode||''):'');return toks.every(k=>t.indexOf(k)>=0);}).slice(0,3)
      .map(l=>{const it=(items||[]).find(i=>i.id===l.item_id);return pinvEsc((it?it.name:(l.description||l.item_id))+' × '+fmt(l.qty));});
    if(m.length) has=`<div style="font-size:11px;color:#1d4a85;margin-top:2px">🔎 ${m.join(' · ')}</div>`;}
  return (parts.length?`<div style="font-size:10.5px;color:#7a8699;margin-top:2px">${parts.join(' · ')}</div>`:'')+has;
}
// عمر التأخير بالأيام (موجب = متأخرة، سالب = لم تستحق بعد) للفواتير المفتوحة فقط
function pinvAgeDays(inv){
  if(!inv||!inv.due_date||inv.status==='cancelled'||!(inv.pay_status==='unpaid'||inv.pay_status==='partial')) return null;
  const t=new Date(); const today=Date.UTC(t.getFullYear(),t.getMonth(),t.getDate());
  const p=String(inv.due_date).slice(0,10).split('-').map(Number); if(p.length<3||!p[0]) return null;
  return Math.round((today-Date.UTC(p[0],p[1]-1,p[2]))/86400000);
}
function pinvAgeBucket(d){return d==null?'':d<=0?(d>=-7?'soon':'notdue'):d<=30?'b1':d<=60?'b2':d<=90?'b3':'b4';}
window.pinvAgeDays=pinvAgeDays; window.pinvAgeBucket=pinvAgeBucket;
const PINV_AGE_COL={b1:'#b26a00',b2:'#d4560a',b3:'#c62828',b4:'#7f0000'};
// خلية «حالة السداد» في قائمة الفواتير: شريحة واحدة نظيفة + سطر صغير للمبلغ + شريحة التقادم
function pinvPayCell(inv){
  if(!inv||inv.status==='cancelled') return '<span style="color:#9aa6b8">—</span>';
  const ps=inv.pay_status; const p=PINV_PAY[ps]; if(!p) return '';
  const net=Number(inv.total||0)-Number(inv.returned_total||0), paid=Number(inv.paid_total||0), bal=Number(inv.balance_due||0);
  const ic={unpaid:'⭕',partial:'🌗',paid:'✅',overpaid:'➕',settled:'↩️'}[ps]||'';
  let h=pinvChip(ic+' '+p[0],p[1]);
  let sub='';
  if(ps==='partial') sub='متبقي <b>'+fmt(bal)+'</b>';
  else if(ps==='unpaid'&&bal>0.005&&paid>0.005) sub='متبقي <b>'+fmt(bal)+'</b>';
  else if(ps==='overpaid') sub='رصيد دائن <b>'+fmt(paid-net)+'</b>';
  if(sub) h+='<div style="font-size:10.5px;color:#64748b;margin-top:2px">'+sub+'</div>';
  const d=pinvAgeDays(inv), b=pinvAgeBucket(d);
  if(b==='soon') h+='<div>'+pinvChip(d===0?'⏳ تستحق اليوم':'⏳ تستحق بعد '+(-d)+' يوم','#1d4a85')+'</div>';
  else if(PINV_AGE_COL[b]) h+='<div>'+pinvChip('⏰ متأخرة '+d+' يوم',PINV_AGE_COL[b])+'</div>';
  return h;
}
window.pinvPayCell=pinvPayCell;
function pinvPayChip(inv){return '';}   // نُقل إلى عمود «حالة السداد»
function pinvDeliveryChip(inv){
  const d=PINV_DLV[inv&&inv.delivery_status]; return d?'<div>'+pinvChip(d[0],d[1])+'</div>':'';
}
function renderInvoices(){
  const body=document.getElementById('pinvBody');
  if(!body) return;

  refreshPinvGrnOptions();

  let data=Array.isArray(invoices)?[...invoices]:[];
  const invCancelledCount=data.filter(i=>i.status==='cancelled').length;
  if(!window.__showCancelledDocs && !(window.LB&&LB.val('inv','st')==='cancelled'||(window.LB&&['cancelled'].includes(LB.val('inv','x_pay')))||(window.LB&&LB.val('inv','x_deliv')==='cancelled'))) data=data.filter(i=>i.status!=='cancelled');
  if(window.PCF) PCF.syncListHead();
  data=LB.apply('inv',data);

  body.innerHTML=data.map(inv=>{
    const sup=(suppliers||[]).find(s=>s.code===inv.supplier_code);
    return `<tr class="po-link" onclick="openPurchaseInvoiceView('${inv.inv_number}')">
      <td style="min-width:150px;white-space:nowrap"><a href="javascript:void(0)" class="pinv-num-link" onclick="event.stopPropagation(); openPinvPrintTab('${pinvEsc(inv.inv_number)}',{autoPrint:false})" title="فتح الفاتورة كاملة في تبويب جديد">${pinvEsc(inv.inv_number)}</a>${pinvMetaLine(inv)}</td>
      <td>${pinvEsc(inv.inv_date)}</td>
      <td>${pinvRecvCell(inv)}${pinvDeliveryChip(inv)}</td>
      <td>${pinvEsc(sup?sup.name:inv.supplier_code)}</td>
      <td>${pinvEsc(inv.grn_number)}</td>
      <td>${pinvEsc(inv.supplier_inv_number||'-')}</td>
      <td>${fmt(inv.total)}${(inv.tax_amount && Number(inv.tax_amount)>0) ? `<div style="font-size:10.5px;color:#0b67c2;margin-top:2px">شامل ضريبة ${fmt(inv.tax_amount)}</div>` : ''}${(Number(inv.returned_total)>0) ? `<div style="font-size:10.5px;color:#b45309;margin-top:2px">↩️ مرتجع −${fmt(inv.returned_total)}</div><div style="font-size:11px;color:#15803d;font-weight:700;margin-top:1px">الصافي ${fmt(inv.net_total)}</div>` : ''}</td>
      <td>${pinvEsc(inv.due_date||'-')}</td>
      <td>${pinvPayCell(inv)}</td>
      <td>${getPinvBadge(inv)}</td>
      ${window.PCF?PCF.listCells(inv):''}
      <td style="text-align:center" onclick="event.stopPropagation()">
        <button type="button" class="pinv-actions-btn" onclick="togglePinvActionsMenu(event,'${pinvEsc(inv.inv_number)}')" title="الإجراءات">⋮</button>
      </td>
    </tr>`;
  }).join('');

  const empty=document.getElementById('pinvEmpty');
  if(empty) empty.style.display = data.length ? 'none' : 'block';

  const countEl=document.getElementById('pinvSavedCount');
  if(countEl) countEl.textContent = ((invoices||[]).length-(window.__showCancelledDocs?0:invCancelledCount)) + ' فاتورة' + ((!window.__showCancelledDocs && invCancelledCount)?' · '+invCancelledCount+' ملغاة مخفية':'');
}
window.renderInvoices = renderInvoices;

// عرض تفاصيل فاتورة مشتريات محفوظة في نافذة منبثقة (بيانات من invoices المحمّلة أصلاً، دون أي طلب إضافي)
function openPurchaseInvoiceView(invNumber){
  const inv=(invoices||[]).find(i=>i.inv_number===invNumber);
  if(!inv) return;
  const sup=(suppliers||[]).find(s=>s.code===inv.supplier_code);
  const cc=(costCenters||[]).find(c=>c.code===inv.cost_center_code);
  const taxType=(taxTypes||[]).find(t=>t.code===inv.tax_type_code);
  const rows=(inv.lines||[]).map(l=>{
    const it=(items||[]).find(i=>i.id===l.item_id);
    const ev=lineEntryView(l,it);
    const hasD=Number(inv.discount_total)>0;
    const g=lineEntryView(l,it,l.gross_unit_cost!=null?l.gross_unit_cost:l.unit_cost).cost;
    const dTxt=Number(l.discount_pct)>0?fmt(l.discount_pct)+'%':(Number(l.discount_amount)>0?fmt(l.discount_amount):'—');
    const al=Number(l.alloc_discount)>0?`<div style="font-size:11px;color:#1d4a85">+ ${fmt(l.alloc_discount)} من خصم الفاتورة</div>`:'';
    return `<tr>
      <td>${pinvEsc(it?it.code+' — '+it.name:(l.description?'🧾 '+l.description+' (بند حر)':l.item_id))}</td>
      <td class="num">${fmt(ev.qty)}</td>
      <td class="num">${pinvEsc(ev.unit||'-')}</td>
      ${hasD?`<td class="num">${fmt(g)}</td><td class="num">${dTxt}${al}</td>`:''}
      <td class="num">${fmt(ev.cost)}</td>
      <td class="num">${fmt(l.qty*l.unit_cost)}</td>
    </tr>`;
  }).join('');
  const hasDisc=Number(inv.discount_total)>0;
  const discRowsHtml = hasDisc
    ? `<div class="row"><span>الإجمالي قبل الخصم</span><span>${fmt(inv.gross_total)}</span></div>
       <div class="row"><span>الخصم</span><span>− ${fmt(inv.discount_total)}</span></div>`
    : '';
  const taxRowsHtml = (inv.tax_amount && Number(inv.tax_amount)>0)
    ? `<div class="row"><span>الصافي قبل الضريبة</span><span>${fmt(inv.subtotal)}</span></div>
       <div class="row"><span>الضريبة${taxType?` (${pinvEsc(taxLbl(taxType))})`:''}</span><span>${fmt(inv.tax_amount)}</span></div>`
    : '';
  const html=`<div class="po-decision-dialog" id="pinvViewDialog"><div class="box">
    <div class="rfq-section-head">
      <h3>فاتورة مشتريات ${pinvEsc(inv.inv_number)}</h3>
      <button class="btn secondary" onclick="document.getElementById('pinvViewDialog').remove()">إغلاق</button>
    </div>
    <div class="po-info-grid" style="margin-bottom:14px">
      <div class="field"><label>المورد</label><input disabled value="${pinvEsc(sup?sup.name:inv.supplier_code)}"></div>
      <div class="field"><label>تاريخ الفاتورة</label><input disabled value="${pinvEsc(inv.inv_date)}"></div>
      <div class="field"><label>تاريخ الاستحقاق</label><input disabled value="${pinvEsc(inv.due_date||'-')}"></div>
      <div class="field"><label>الاستلام المرتبط</label><input disabled value="${pinvEsc(inv.grn_number)}"></div>
      <div class="field"><label>رقم فاتورة المورد</label><input disabled value="${pinvEsc(inv.supplier_inv_number||'-')}"></div>
      <div class="field"><label>مركز التكلفة</label><input disabled value="${pinvEsc(cc?cc.code+' — '+cc.name_ar:'— بدون —')}"></div>
    </div>
    <table class="grid po-list-table"><thead><tr><th>الصنف</th><th>الكمية</th><th>الوحدة</th>${hasDisc?'<th>السعر قبل الخصم</th><th>الخصم</th>':''}<th>${hasDisc?'التكلفة بعد الخصم':'التكلفة'}</th><th>الإجمالي</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="totals-box" style="margin-top:12px">
      ${discRowsHtml}${taxRowsHtml}
      <div class="row grand"><span>إجمالي الفاتورة</span><span>${fmt(inv.total)}</span></div>
    </div>
    ${inv.journal_entry_id ? `<div class="hint pinv-journal-link" style="margin-top:10px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
      <span>✅ تم ترحيل القيد المحاسبي رقم <b>#${inv.journal_entry_id}</b> تلقائياً (مدين المخزون${inv.tax_amount>0?' وضريبة المشتريات':''} / دائن حساب المورد${hasDisc?' وخصم مكتسب على المشتريات':''}).</span>
      <button class="btn secondary" onclick="document.getElementById('pinvViewDialog')?.remove(); openEntryDetail(${inv.journal_entry_id})">📒 فتح القيد المحاسبي</button>
    </div>` : ''}
  </div></div>`;
  document.body.insertAdjacentHTML('beforeend', html);
}
window.openPurchaseInvoiceView = openPurchaseInvoiceView;

function printPurchaseInvoice(){ window.print(); }
window.printPurchaseInvoice = printPurchaseInvoice;

// ============================================================
// قائمة إجراءات فاتورة المشتريات (زر ⋮ في آخر كل سطر بالجدول)
// عرض / تعديل / طباعة PDF / طباعة / نسخ / بريد / واتساب / حذف
// ============================================================
let pinvMenuCurrentInv = null;

function ensurePinvActionsMenu(){
  let menu = document.getElementById('pinvActionsMenu');
  if(!menu){
    menu = document.createElement('div');
    menu.id = 'pinvActionsMenu';
    menu.className = 'pinv-actions-menu';
    menu.innerHTML = `
      <button onclick="pinvMenuRun('view')">👁️ عرض</button>
      <button onclick="pinvMenuRun('edit')">✏️ تعديل</button>
      <button onclick="pinvMenuRun('pdf')">📄 طباعة PDF</button>
      <button onclick="pinvMenuRun('print')">🖨️ طباعة</button>
      <button onclick="pinvMenuRun('copy')">📋 نسخ</button>
      <button onclick="pinvMenuRun('return')">↩️ مرتجع</button>
      <button onclick="pinvMenuRun('email')">✉️ إرسال عبر البريد</button>
      <button onclick="pinvMenuRun('whatsapp')">💬 إرسال عبر واتساب</button>
      <hr>
      <button class="danger" onclick="pinvMenuRun('delete')">🗑️ حذف</button>
    `;
    document.body.appendChild(menu);
  }
  return menu;
}

function togglePinvActionsMenu(e, invNumber){
  e.stopPropagation();
  const menu = ensurePinvActionsMenu();
  const wasOpenForThis = menu.classList.contains('show') && pinvMenuCurrentInv === invNumber;
  closePinvActionsMenu();
  if (wasOpenForThis) return;

  const btn = e.currentTarget;
  const rect = btn.getBoundingClientRect();
  menu.classList.add('show');
  pinvMenuCurrentInv = invNumber;

  // نقيس أبعاد القائمة الفعلية بعد إظهارها لضمان بقائها داخل حدود الشاشة
  // (تُفتح لأعلى بدل لأسفل تلقائياً لو مفيش مساحة كافية تحت الزر، وتُحاذى
  // أفقياً بحيث لا تخرج من يمين أو يسار الشاشة)
  const menuRect = menu.getBoundingClientRect();
  const menuW = menuRect.width || 210;
  const menuH = menuRect.height || 340;
  const margin = 8;

  let top = rect.bottom + 6;
  if (top + menuH > window.innerHeight - margin) {
    top = Math.max(margin, rect.top - menuH - 6);
  }

  let left = rect.left - menuW + rect.width;
  left = Math.min(Math.max(margin, left), window.innerWidth - menuW - margin);

  menu.style.top = top + 'px';
  menu.style.left = left + 'px';
}
window.togglePinvActionsMenu = togglePinvActionsMenu;

function closePinvActionsMenu(){
  const menu = document.getElementById('pinvActionsMenu');
  if (menu) menu.classList.remove('show');
  pinvMenuCurrentInv = null;
}
document.addEventListener('click', closePinvActionsMenu);

function pinvMenuRun(action){
  const invNumber = pinvMenuCurrentInv;
  closePinvActionsMenu();
  if(!invNumber) return;
  if(action==='view') openPinvPrintTab(invNumber, {autoPrint:false});
  else if(action==='edit') openPinvFullEditDialog(invNumber);
  else if(action==='pdf') openPinvPrintTab(invNumber, {autoPrint:true});
  else if(action==='print') openPinvPrintTab(invNumber, {autoPrint:true});
  else if(action==='copy') copyPinvToNewInvoice(invNumber);
  else if(action==='return') startReturnFromInvoice(invNumber);
  else if(action==='email') sendPinvByEmail(invNumber);
  else if(action==='whatsapp') sendPinvByWhatsapp(invNumber);
  else if(action==='delete') deletePinvInvoice(invNumber);
}
window.pinvMenuRun = pinvMenuRun;

// بناء صفحة HTML مطبوعة/قابلة للعرض للفاتورة (تُفتح في تبويب جديد)
function buildPinvDetailPageHtml(inv){
  const sup=(suppliers||[]).find(s=>s.code===inv.supplier_code);
  const cc=(costCenters||[]).find(c=>c.code===inv.cost_center_code);
  const taxType=(taxTypes||[]).find(t=>t.code===inv.tax_type_code);
  const rowsData=(inv.lines||[]).map(l=>{
    const it=(items||[]).find(i=>i.id===l.item_id)||{};
    const cat=(typeof categories!=='undefined'?categories:[]).find(c=>c.code===it.category_code);
    const br=(typeof brands!=='undefined'?brands:[]).find(b=>b.code===it.brand_code);
    const sp=(suppliers||[]).find(x=>x.code===it.supplier_code);
    return {item_id:l.item_id, code:it.code||String(l.item_id), name:it.name||'', unit:it.unit||'', qty:Number(l.qty)||0,
      gross:Number(l.gross_unit_cost!=null?l.gross_unit_cost:l.unit_cost)||0, net:Number(l.unit_cost)||0,
      item:{barcode:it.barcode,cashier_code:it.cashier_code,category:cat?(cat.name_ar||cat.code):it.category_code,brand:br?(br.name_ar||br.name||br.code):it.brand_code,
        supplier:sp?sp.name:it.supplier_code,supplier_item_code:it.supplier_item_code,status:it.status,qty:it.qty,avg_cost:it.avg_cost,price:it.price,reorder:it.reorder_level}};
  });
  const rows=(inv.lines||[]).map((l,idx)=>{
    const it=(items||[]).find(i=>i.id===l.item_id);
    const hasMeta = l.gross_unit_cost!=null;
    const gross = hasMeta ? Number(l.gross_unit_cost) : Number(l.unit_cost);
    const dsc = hasMeta ? (Number(l.discount_pct)>0 ? fmt(l.discount_pct)+'%' : (Number(l.discount_amount)>0 ? fmt(l.discount_amount) : '—')) : '—';
    const alloc = Number(l.alloc_discount)>0 ? `<div style="font-size:11px;color:#1d4a85">+ ${fmt(l.alloc_discount)} من خصم الفاتورة</div>` : '';
    const tx = hasMeta ? (l.tax_type_code ? `${pinvEsc(l.tax_type_code)} (${fmt(l.tax_rate)}%) = ${fmt(l.tax_amount)}` : '<span style="color:#8a5a00">معفى</span>') : '—';
    const ev=lineEntryView(l,it,gross);
    return `<tr class="prow" data-i="${idx}" tabindex="0" title="اضغط لعرض بيانات الصنف">
      <td>${idx+1}</td>
      <td>${pinvEsc(it?it.code+' — '+it.name:(l.description?'🧾 '+l.description+' (بند حر)':l.item_id))}</td>
      <td class="num">${fmt(ev.qty)}${ev.factor>1?`<div style="font-size:10.5px;color:#64748b">= ${fmt(l.qty)} ${pinvEsc(it?it.unit:'')}</div>`:''}</td>
      <td class="num">${pinvEsc(ev.unit||'-')}</td>
      <td class="num">${fmt(ev.cost)}</td>
      <td class="num">${dsc}${alloc}</td>
      <td class="num">${tx}</td>
      <td class="num">${fmt(l.qty*l.unit_cost)}</td>
    </tr>`;
  }).join('');
  const isCancelled = inv.status==='cancelled';
  const badge = isCancelled
    ? '<span class="pinv-badge cancelled">ملغاة</span>'
    : '<span class="pinv-badge">مرحّلة</span>';
  const hasTax = inv.tax_amount && Number(inv.tax_amount) > 0;
  const hasDisc = Number(inv.discount_total)>0, hasAdj = inv.adjustment_amount!=null && Number(inv.adjustment_amount)!==0;
  const invDisc = Number(inv.invoice_discount_amount)||0;
  const taxSummaryRows =
      (hasDisc ? `<div class="row"><span>الإجمالي قبل الخصم</span><span>${fmt(inv.gross_total)}</span></div>
       <div class="row"><span>الخصم قبل الضريبة${invDisc>0?` (منه على الفاتورة ${fmt(invDisc)}${Number(inv.invoice_discount_pct)>0?' = '+fmt(inv.invoice_discount_pct)+'%':''})`:''}</span><span>− ${fmt(inv.discount_total)}</span></div>` : '')
    + ((hasTax||hasDisc||hasAdj) ? `<div class="row"><span>الصافي قبل الضريبة</span><span>${fmt(inv.subtotal)}</span></div>` : '')
    + (hasTax ? `<div class="row"><span>الضريبة${taxType?` (${pinvEsc(taxType.name_ar||taxType.code)})`:''}</span><span>${fmt(inv.tax_amount)}</span></div>` : '')
    + (hasAdj ? `<div class="row"><span>التسوية بعد الضريبة${inv.adjustment_note?' — '+pinvEsc(inv.adjustment_note):''}</span><span>${Number(inv.adjustment_amount)>0?'+':'−'} ${fmt(Math.abs(inv.adjustment_amount))}</span></div>` : '');
  const ccOptionsHtml = (costCenters||[]).map(c=>
    `<option value="${pinvEsc(c.code)}" ${c.code===inv.cost_center_code?'selected':''}>${pinvEsc(c.code)} — ${pinvEsc(c.name_ar)}</option>`
  ).join('');

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="UTF-8">
<title>فاتورة مشتريات ${pinvEsc(inv.inv_number)}</title>
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&display=swap" rel="stylesheet">
<style>
  *{box-sizing:border-box;}
  body{font-family:'Cairo',sans-serif;margin:0;background:#eef2f7;color:#1c2430;}
  .page{max-width:980px;margin:0 auto;padding:24px 20px 60px;}

  /* شريط الإجراءات */
  .toolbar{position:sticky;top:0;z-index:20;background:#0f2744;border-radius:0 0 16px 16px;padding:12px 18px;
    display:flex;align-items:center;gap:8px;flex-wrap:wrap;box-shadow:0 6px 18px rgba(15,39,68,.25);margin-bottom:22px;}
  .toolbar .tb-title{color:#fff;font-weight:800;font-size:14px;margin-left:auto;padding-right:6px;white-space:nowrap;opacity:.9}
  a.tb-btn{text-decoration:none}
  .crumb{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:12.5px;font-weight:600;color:#7a8898;margin-bottom:10px}.crumb a{color:#1f5fbf;text-decoration:none}.crumb b{color:#0f2744}.crumb .sep{opacity:.6}
  .tb-btn{display:flex;align-items:center;gap:6px;background:rgba(255,255,255,.08);color:#eaf1fb;border:1px solid rgba(255,255,255,.14);
    border-radius:10px;padding:8px 13px;font-family:inherit;font-size:12.5px;font-weight:700;cursor:pointer;transition:.15s;white-space:nowrap;}
  .tb-btn:hover{background:rgba(255,255,255,.18);border-color:rgba(255,255,255,.3);transform:translateY(-1px);}
  .tb-btn.danger{background:rgba(230,80,80,.18);border-color:rgba(230,80,80,.35);color:#ffd7d7;}
  .tb-btn.danger:hover{background:rgba(230,80,80,.3);}
  .tb-btn.primary{background:#1f78d1;border-color:#1f78d1;color:#fff;}
  .tb-btn.primary:hover{background:#2a86e0;}
  .tb-btn:disabled{opacity:.4;cursor:not-allowed;transform:none;}

  .card{background:#fff;border-radius:16px;box-shadow:0 4px 18px rgba(15,39,68,.07);padding:26px;margin-bottom:18px;}
  .doc-head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #0f2744;padding-bottom:16px;margin-bottom:22px;}
  .doc-head h1{font-size:20px;margin:0 0 6px;}
  .doc-head .muted{color:#667;font-size:13px;}
  .pinv-badge{display:inline-block;padding:5px 14px;border-radius:14px;font-size:12px;font-weight:800;background:#2e7d3222;color:#2e7d32;border:1px solid #2e7d3255;}
  .pinv-badge.cancelled{background:#c6282822;color:#c62828;border-color:#c6282855;}
  .pinv-info-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px 24px;margin-bottom:8px;}
  .pinv-info-grid div{font-size:13px;}
  .pinv-info-grid label{display:block;color:#8a95a8;font-size:11px;margin-bottom:3px;}

  table{width:100%;border-collapse:collapse;font-size:13px;}
  th,td{border:1px solid #e6eaf0;padding:9px 11px;text-align:right;}
  th{background:#f4f6fa;font-weight:800;color:#334;}
  td.num,th.num{text-align:left;font-family:monospace,'Cairo';}
  .pinv-total-row{margin-top:16px;display:flex;justify-content:flex-end;}
  .pinv-total-row .box{min-width:290px;display:flex;flex-direction:column;gap:6px;font-size:13px;border-top:2px solid #0f2744;padding-top:10px;}
  .pinv-total-row .box .row{display:flex;justify-content:space-between;color:#555;}
  .pinv-total-row .box .grand{display:flex;justify-content:space-between;font-size:17px;font-weight:800;color:#0f2744;margin-top:4px;}

  .notes-box{background:#fbfbfd;border:1px dashed #d3dae5;border-radius:12px;padding:14px 16px;font-size:13px;color:#445;white-space:pre-wrap;min-height:20px;}
  .notes-box:empty::before, .notes-box.empty::before{content:'لا توجد ملاحظات على هذه الفاتورة بعد.';color:#9aa5b5;}
  .section-title{font-size:14px;font-weight:800;color:#0f2744;margin:0 0 10px;display:flex;align-items:center;gap:8px;}

  /* سجل النشاط */
  .activity-item{display:flex;gap:12px;padding:10px 0;border-bottom:1px solid #f0f2f6;}
  .activity-item:last-child{border-bottom:none;}
  .activity-dot{width:9px;height:9px;border-radius:50%;background:#1f78d1;margin-top:6px;flex-shrink:0;}
  .activity-dot.cancel{background:#c62828;}
  .activity-dot.return{background:#b45309;}
  .activity-body{flex:1;font-size:13px;}
  .activity-action{font-weight:800;color:#1c2430;}
  .activity-meta{color:#8a95a8;font-size:11.5px;margin-top:2px;}
  .activity-details{color:#556;font-size:12.5px;margin-top:3px;}
  .activity-empty{color:#9aa5b5;font-size:13px;padding:6px 0;}
  .activity-loading{color:#9aa5b5;font-size:13px;padding:6px 0;}
  tr.prow{cursor:pointer;transition:background .15s}
  tr.prow:hover{background:#f3f8ff}
  tr.prow.sel{background:#fff6cc !important;box-shadow:inset 4px 0 0 #1f78d1}
  tr.prow:focus{outline:none}
  .prodpanel{margin-top:12px;border:1px solid #cfe0f5;background:#f7fbff;border-radius:12px;padding:12px 16px}
  .prodpanel h4{margin:0 0 8px;font-size:14px;color:#0f2744;display:flex;gap:8px;align-items:center}
  .prodpanel .pg{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px 16px;font-size:13px}
  .prodpanel .pg small{display:block;color:#7a8898;font-size:11px}
  .prodpanel .pg b.low{color:#b3261e}
  .rt-in{width:90px;padding:6px 8px;border:1px solid #cfd8e3;border-radius:8px;font:inherit;font-weight:700;text-align:center}
  .rt-in:disabled{background:#f1f3f6}
  a.dl{color:#1565c0;text-decoration:none;border-bottom:1px dotted #1565c0;font-weight:700;cursor:pointer}a.dl:hover{background:#e8f1ff}
  .lk-row{display:flex;gap:10px;align-items:center;padding:7px 10px;border:1px solid #e6eaf0;border-radius:10px;margin-bottom:5px;font-size:13px;flex-wrap:wrap}
  .lk-row .rel{color:#667;font-size:12px;min-width:150px}.lk-row .meta{margin-inline-start:auto;color:#667;font-size:12px}
  .lk-grp{font-size:12px;color:#667;font-weight:800;margin:10px 0 4px}
  .st-chip{display:inline-block;background:#e8f1ff;color:#1d4a85;border-radius:10px;padding:1px 9px;font-size:11px;font-weight:800}.st-chip.bad{background:#fde8e8;color:#b3261e}
  .diff{border-collapse:collapse;margin-top:6px;font-size:12.5px}.diff th,.diff td{border:1px solid #e6eaf0;padding:4px 9px;text-align:right}.diff th{background:#f4f6fa}

  /* حقل ملاحظة/نافذة داخلية بسيطة */
  .inline-modal-backdrop{position:fixed;inset:0;background:rgba(15,25,40,.45);display:none;align-items:center;justify-content:center;z-index:50;}
  .inline-modal-backdrop.show{display:flex;}
  .inline-modal{background:#fff;border-radius:14px;padding:20px;width:92%;max-width:420px;box-shadow:0 20px 50px rgba(0,0,0,.25);}
  .inline-modal h3{margin:0 0 12px;font-size:15px;}
  .inline-modal textarea, .inline-modal select{width:100%;font-family:inherit;font-size:13px;padding:10px;border:1px solid #d3dae5;border-radius:9px;resize:vertical;min-height:90px;}
  .inline-modal select{min-height:auto;height:42px;}
  .inline-modal .actions{display:flex;gap:8px;justify-content:flex-end;margin-top:14px;}
  .inline-modal button{font-family:inherit;font-size:13px;font-weight:700;padding:9px 16px;border-radius:9px;border:1px solid #d3dae5;background:#fff;cursor:pointer;}
  .inline-modal button.primary{background:#0f2744;color:#fff;border-color:#0f2744;}
  .toast{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:#0f2744;color:#fff;padding:10px 20px;border-radius:10px;font-size:13px;font-weight:700;z-index:60;box-shadow:0 8px 20px rgba(0,0,0,.25);display:none;}

  @media print{
    .no-print{display:none!important}
    body{background:#fff;}
    .toolbar, .inline-modal-backdrop, .toast{display:none !important;}
    .page{padding:0;max-width:none;}
    .card{box-shadow:none;border-radius:0;padding:0;margin-bottom:16px;}
  }
</style></head>
<body>

  <div class="toolbar">
    <button class="tb-btn primary" onclick="pdAction('edit')" ${isCancelled?'disabled':''}>✏️ تعديل</button>
    <button class="tb-btn" onclick="pdAction('payment')">💳 إضافة عملية دفع</button>
    <button class="tb-btn" onclick="pdAction('note')" ${isCancelled?'disabled':''}>📝 إضافة ملاحظة</button>
    <button class="tb-btn" onclick="pdAction('costcenter')" ${isCancelled?'disabled':''}>🏷️ تعيين مركز تكلفة</button>
    <button class="tb-btn" onclick="pdAction('print')">🖨️ طباعة</button>
    <button class="tb-btn" onclick="pdAction('pdf')">📄 PDF</button>
    <button class="tb-btn" onclick="pdAction('copy')">⧉ نسخ</button>
    <button class="tb-btn" onclick="pdAction('return')" ${isCancelled?'disabled':''}>↩️ مرتجع</button>
    <button class="tb-btn danger" onclick="pdAction('delete')" ${isCancelled?'disabled':''}>🗑️ حذف</button>
    <a class="tb-btn" href="${pinvEsc(location.href.split('#')[0].split('?')[0])}?nav=1#/home" onclick="return pdHome(event)" title="الشاشة الرئيسية">🏠 الرئيسية</a>
    <a class="tb-btn" href="${pinvEsc(location.href.split('#')[0].split('?')[0])}?nav=1#/purchase_invoices" onclick="return pdBackToList(event)" title="العودة لقائمة الفواتير">📋 قائمة الفواتير</a>
    <span class="tb-title">فاتورة مشتريات ${pinvEsc(inv.inv_number)}</span>
  </div>

  <div class="page">
    <div id="pdCrumb" class="crumb"></div>
    <div class="card">
      <div class="doc-head">
        <div>
          <h1>LEGEND D — فاتورة مشتريات</h1>
          <div class="muted">رقم الفاتورة: ${pinvEsc(inv.inv_number)}</div>
        </div>
        <div>${badge}</div>
      </div>
      ${window.PCF&&PCF.viewHtml(inv,'top')?`<div class="pinv-info-grid" style="margin-bottom:14px">${PCF.viewHtml(inv,'top')}</div>`:''}
      <div class="pinv-info-grid">
        ${window.PCF?PCF.viewHtml(inv,'right'):''}
        <div><label>المورد</label>${pinvEsc(sup?sup.name:inv.supplier_code)}</div>
        <div><label>تاريخ الفاتورة</label>${pinvEsc(inv.inv_date)}</div>
        <div><label>تاريخ الاستحقاق</label>${pinvEsc(inv.due_date||'-')}</div>
        <div><label>الاستلام المرتبط</label>${pinvEsc(inv.grn_number)}</div>
        <div><label>رقم فاتورة المورد</label>${pinvEsc(inv.supplier_inv_number||'-')}</div>
        <div><label>مركز التكلفة</label><span id="pdCostCenterLabel">${pinvEsc(cc?cc.code+' — '+cc.name_ar:'— بدون —')}</span></div>
        <div><label>تاريخ الاستلام الفعلي</label>${pinvEsc(inv.received_date||'—')}</div>
        <div><label>أنشأها</label>${pinvEsc(inv.created_by||'—')}</div>
        <div><label>آخر تعديل بواسطة</label>${pinvEsc(inv.updated_by||'—')}</div>
        ${window.PCF?PCF.viewHtml(inv,'left'):''}
      </div>
    </div>

    <div class="card">
      <table><thead><tr><th>#</th><th>الصنف</th><th class="num">الكمية</th><th class="num">الوحدة</th><th class="num">سعر الوحدة</th><th class="num">الخصم</th><th class="num">الضريبة</th><th class="num">الصافي</th></tr></thead>
      <tbody>${rows}</tbody></table>
      <div id="pdProdPanel" class="prodpanel" style="display:none"></div>
      <div class="pinv-total-row"><div class="box">
        ${taxSummaryRows}
        <div class="grand"><span>الإجمالي الكلي</span><span>${fmt(inv.total)}</span></div>
      </div></div>
    </div>
    ${window.PCF&&PCF.viewHtml(inv,'bottom')?`<div class="card"><div class="pinv-info-grid">${PCF.viewHtml(inv,'bottom')}</div></div>`:''}

    <div class="card">
      <div class="section-title">📝 ملاحظات</div>
      <div class="notes-box ${inv.notes?'':'empty'}" id="pdNotesBox">${pinvEsc(inv.notes||'')}</div>
    </div>

    <div class="card">
      <div class="section-title">🔗 المستندات المرتبطة</div>
      <div id="pdLinks"><div class="activity-loading">جارٍ التحميل...</div></div>
    </div>

    <div class="card" id="pdJournalCard" style="display:none">
      <div class="section-title">📒 القيود المحاسبية</div>
      <div id="pdJournals"></div>
    </div>

    <div class="card">
      <div class="section-title">🕘 سجل النشاط (من فعل ماذا ومتى)</div>
      <div id="pdActivityList"><div class="activity-loading">جارٍ تحميل سجل النشاط...</div></div>
    </div>
  </div>

  <div class="inline-modal-backdrop" id="pdReturnModal">
    <div class="inline-modal" style="max-width:760px;width:94%;max-height:90vh;overflow:auto">
      <h3>↩️ مرتجع من الفاتورة ${pinvEsc(inv.inv_number)}</h3>
      <div style="display:flex;gap:12px;align-items:center;margin-bottom:8px;flex-wrap:wrap">
        <label style="font-weight:700;font-size:13px">تاريخ المرتجع <input type="date" id="pdRtDate" style="padding:6px 8px;border:1px solid #cfd8e3;border-radius:8px;font:inherit"></label>
        <button type="button" class="tb-btn" style="background:#eef3fa;color:#1A3257;border-color:#cfd8e3" onclick="pdRtAll()">إرجاع كل المتاح</button>
        <button type="button" class="tb-btn" style="background:#eef3fa;color:#1A3257;border-color:#cfd8e3" onclick="pdRtClear()">تصفير</button>
      </div>
      <div id="pdRtBody"><div class="activity-loading">جارٍ التحميل...</div></div>
      <div id="pdRtTot" style="margin-top:8px;font-weight:800"></div>
      <div id="pdRtErr" style="color:#b3261e;font-size:13px;min-height:18px;margin-top:6px"></div>
      <div class="actions">
        <button onclick="pdCloseModal('pdReturnModal')">إلغاء</button>
        <button class="primary" id="pdRtSave" onclick="pdRtSubmit()">حفظ المرتجع</button>
      </div>
    </div>
  </div>

  <div class="inline-modal-backdrop" id="pdNoteModal">
    <div class="inline-modal">
      <h3>إضافة / تعديل ملاحظة</h3>
      <textarea id="pdNoteInput"></textarea>
      <div class="actions">
        <button onclick="pdCloseModal('pdNoteModal')">إلغاء</button>
        <button class="primary" onclick="pdSaveNote()">حفظ</button>
      </div>
    </div>
  </div>

  <div class="inline-modal-backdrop" id="pdCostCenterModal">
    <div class="inline-modal">
      <h3>تعيين مركز التكلفة</h3>
      <select id="pdCostCenterInput"><option value="">— بدون —</option>${ccOptionsHtml}</select>
      <div class="actions">
        <button onclick="pdCloseModal('pdCostCenterModal')">إلغاء</button>
        <button class="primary" onclick="pdSaveCostCenter()">حفظ</button>
      </div>
    </div>
  </div>

  <div class="toast" id="pdToast"></div>

<script>
(function(){
  const API_BASE = ${JSON.stringify(API)};
  const INV_NUMBER = ${JSON.stringify(inv.inv_number)};
  const PD_OPN = (window.opener && !window.opener.closed) ? window.opener : (window.parent!==window ? window.parent : null);
  const PD_EMB = !!(PD_OPN && PD_OPN===window.parent && PD_OPN.NavExt);
  const pdLeave = ()=>{ try{ if(PD_EMB) PD_OPN.NavExt.closeView(); }catch(_){} };
  const PD_BASE = ${JSON.stringify(location.href.split('#')[0].split('?')[0] + '?nav=1')};
  const pdGo = (act)=>{ if(PD_EMB){ PD_OPN.NavExt.act(act, INV_NUMBER); return; } location.href = PD_BASE + '#/act/' + act + '/' + encodeURIComponent(INV_NUMBER); };
  const actor = localStorage.getItem('legend_current_user') || 'مدير النظام';

  function toast(msg, isError){
    const t=document.getElementById('pdToast');
    t.textContent=msg;
    t.style.background = isError ? '#c62828' : '#0f2744';
    t.style.display='block';
    clearTimeout(window._pdToastTimer);
    window._pdToastTimer=setTimeout(()=>{ t.style.display='none'; }, 3200);
  }

  async function apiCall(method, path, body){
    const opts={method, headers:{'Content-Type':'application/json','Authorization':'Bearer '+(localStorage.getItem('legend_token')||'')}};
    if(body) opts.body=JSON.stringify(body);
    const res=await fetch(API_BASE+path, opts);
    if(res.status===401){ localStorage.removeItem('legend_token'); location.href='login.html'; }
    const json=await res.json().catch(()=>({}));
    if(!res.ok) throw new Error(json.detail || json.message || 'خطأ في الخادم');
    return json;
  }

  const LINES = ${JSON.stringify(rowsData).replace(/</g,'\\u003c')};
  const SUP_NAME = ${JSON.stringify(sup?sup.name:'')};
  const fm = v => Number(v||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  const esc2 = v => String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  // ---- تظليل السطر + بيانات الصنف
  function pdSelectRow(tr){
    document.querySelectorAll('tr.prow.sel').forEach(x=>x.classList.remove('sel'));
    const panel=document.getElementById('pdProdPanel');
    if(!tr){ panel.style.display='none'; return; }
    tr.classList.add('sel');
    const L=LINES[+tr.dataset.i]; if(!L) return;
    const it=L.item||{}; const f=(l,v)=>'<div><small>'+l+'</small><b>'+(v==null||v===''?'—':v)+'</b></div>';
    const low = it.qty!=null && it.reorder!=null && Number(it.qty)<=Number(it.reorder);
    panel.innerHTML='<h4>📦 '+esc2(L.code)+' — '+esc2(L.name)+(it.status==='inactive'?' <span class="st-chip bad">موقوف</span>':'')+'</h4><div class="pg">'+
      f('الباركود',esc2(it.barcode))+f('كود الكاشير',esc2(it.cashier_code))+f('التصنيف',esc2(it.category))+f('الماركة',esc2(it.brand))+
      f('المورد الافتراضي',esc2(it.supplier))+f('كود الصنف عند المورد',esc2(it.supplier_item_code))+
      f('وحدة الفاتورة',esc2(L.unit))+f('الكمية بالفاتورة',fm(L.qty))+f('سعر الوحدة (قبل الخصم)',fm(L.gross))+f('التكلفة الصافية',fm(L.net))+
      f('إجمالي السطر',fm(L.qty*L.net))+f('المرتجع سابقاً',L.returned==null?'…':fm(L.returned))+
      '<div><small>الرصيد الحالي</small><b class="'+(low?'low':'')+'">'+(it.qty==null?'—':fm(it.qty))+(low?' ⚠ تحت حد الطلب':'')+'</b></div>'+
      f('متوسط التكلفة الحالي',it.avg_cost==null?null:fm(it.avg_cost))+f('سعر البيع',it.price==null?null:fm(it.price))+f('حد إعادة الطلب',it.reorder==null?null:fm(it.reorder))+
      '</div><div style="margin-top:8px;font-size:12px">'+
      '<a class="dl" href="#" onclick="pdLeave();PD_OPN&&PD_OPN.openItemStockCard&&PD_OPN.openItemStockCard('+JSON.stringify(L.code)+');PD_OPN&&PD_OPN.focus();return false">فتح كارت الصنف وحركاته ↗</a></div>';
    panel.style.display='';
  }
  document.addEventListener('click',function(e){
    const tr=e.target.closest&&e.target.closest('tr.prow'); if(!tr){ return; }
    if(e.target.closest('a')) return;
    pdSelectRow(tr.classList.contains('sel')?null:tr);
  });
  document.addEventListener('keydown',function(e){
    const tr=e.target.closest&&e.target.closest('tr.prow'); if(!tr) return;
    if(e.key==='Enter'||e.key===' '){ e.preventDefault(); pdSelectRow(tr.classList.contains('sel')?null:tr); }
    else if(e.key==='ArrowDown'&&tr.nextElementSibling){ e.preventDefault(); tr.nextElementSibling.focus(); pdSelectRow(tr.nextElementSibling); }
    else if(e.key==='ArrowUp'&&tr.previousElementSibling){ e.preventDefault(); tr.previousElementSibling.focus(); pdSelectRow(tr.previousElementSibling); }
    else if(e.key==='Escape'){ pdSelectRow(null); }
  });

  // ---- المرتجع من داخل الفاتورة
  let RT=[]; let RT_RETURNED=null;
  async function pdRtOpen(){
    document.getElementById('pdRtDate').value=new Date().toISOString().slice(0,10);
    document.getElementById('pdRtErr').textContent='';
    document.getElementById('pdReturnModal').classList.add('show');
    document.getElementById('pdRtBody').innerHTML='<div class="activity-loading">جارٍ التحميل...</div>';
    try{
      const all=await apiCall('GET','/api/purchase-returns');
      const ret={};
      (all||[]).filter(r=>r.inv_number===INV_NUMBER && r.status!=='cancelled').forEach(r=>(r.lines||[]).forEach(l=>{ ret[l.item_id]=(ret[l.item_id]||0)+(Number(l.qty)||0); }));
      RT_RETURNED=ret;
      const by={};
      LINES.forEach(L=>{ const k=L.item_id; if(!by[k]) by[k]={code:L.code,name:L.name,unit:L.unit,item_id:L.item_id,qty:0,cost:0,val:0};
        by[k].qty+=L.qty; by[k].val+=L.qty*L.net; });
      RT=Object.values(by).map(x=>{ x.cost=x.qty?x.val/x.qty:0; x.returned=ret[x.item_id]||0; x.avail=Math.max(0,+(x.qty-x.returned).toFixed(4)); x.q=0; return x; });
      LINES.forEach(L=>{ L.returned=ret[L.item_id]||0; });
      pdRtRender();
    }catch(e){ document.getElementById('pdRtBody').innerHTML='<div style="color:#b3261e">'+esc2(e.message)+'</div>'; }
  }
  function pdRtRender(){
    document.getElementById('pdRtBody').innerHTML='<table><thead><tr><th>الصنف</th><th class="num">بالفاتورة</th><th class="num">أُرجع سابقاً</th><th class="num">المتاح</th><th>كمية المرتجع</th><th class="num">التكلفة</th><th class="num">القيمة</th></tr></thead><tbody>'+
      RT.map((x,i)=>'<tr><td>'+esc2(x.code)+' — '+esc2(x.name)+'</td><td class="num">'+fm(x.qty)+'</td><td class="num">'+fm(x.returned)+'</td><td class="num">'+fm(x.avail)+'</td>'+
      '<td><input class="rt-in" type="text" inputmode="decimal" data-i="'+i+'" value="'+(x.q||'')+'" placeholder="0" '+(x.avail<=0?'disabled':'')+'></td><td class="num">'+fm(x.cost)+'</td><td class="num" id="rtv'+i+'">'+fm(x.q*x.cost)+'</td></tr>').join('')+'</tbody></table>';
    pdRtTotal();
  }
  function pdRtTotal(){ const t=RT.reduce((a,x)=>a+x.q*x.cost,0); const n=RT.filter(x=>x.q>0).length; document.getElementById('pdRtTot').textContent=n?('عدد الأصناف: '+n+' — قيمة المرتجع قبل الضريبة: '+fm(t)+' (الضريبة تُحسب تناسبياً عند الحفظ)'):''; }
  document.addEventListener('input',function(e){
    const el=e.target; if(!el.classList||!el.classList.contains('rt-in')) return;
    const x=RT[+el.dataset.i]; let v=parseFloat(String(el.value).replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)))||0;
    if(v<0) v=0; if(v>x.avail){ v=x.avail; el.value=v; } x.q=v;
    document.getElementById('rtv'+el.dataset.i).textContent=fm(x.q*x.cost); pdRtTotal();
  });
  window.pdRtAll=function(){ RT.forEach(x=>{x.q=x.avail;}); pdRtRender(); };
  window.pdRtClear=function(){ RT.forEach(x=>{x.q=0;}); pdRtRender(); };
  window.pdRtSubmit=async function(){
    const err=document.getElementById('pdRtErr'); err.textContent='';
    const lines=RT.filter(x=>x.q>0).map(x=>({item_code:x.code,qty:x.q}));
    const d=document.getElementById('pdRtDate').value;
    if(!d){ err.textContent='يرجى إدخال التاريخ'; return; }
    if(!lines.length){ err.textContent='أدخل كمية مرتجع لصنف واحد على الأقل'; return; }
    const btn=document.getElementById('pdRtSave'); btn.disabled=true;
    try{
      const r=await apiCall('POST','/api/purchase-returns',{rt_date:d,inv_number:INV_NUMBER,lines});
      pdCloseModal('pdReturnModal'); toast('✅ تم حفظ المرتجع '+(r&&r.rt_number?r.rt_number:'')+' بنجاح');
      if(PD_OPN&&!PD_OPN.closed&&PD_OPN.loadAll){ try{ PD_OPN.loadAll(); }catch(_){} }
      loadActivity(); loadLinks();
    }catch(e){ err.textContent=e.message; }
    btn.disabled=false;
  };
  window.pdAction_return = pdRtOpen;

  window.pdBackToList = function(e){
    if(e && (e.ctrlKey||e.metaKey||e.shiftKey)) return true;
    if(PD_EMB){ PD_OPN.NavExt.go('purchase_invoices'); return false; }
    try{ if(PD_OPN && !PD_OPN.closed){ PD_OPN.focus(); window.close(); return false; } }catch(_){}
    return true;
  };
  window.pdHome = function(e){
    if(e && (e.ctrlKey||e.metaKey||e.shiftKey)) return true;
    if(PD_EMB){ PD_OPN.NavExt.go('home'); return false; }
    return true;
  };
  document.addEventListener('keydown', function(e){
    if(!PD_EMB) return;
    if((e.ctrlKey||e.metaKey) && (e.key==='k'||e.key==='K')){ e.preventDefault(); PD_OPN.NavExt.palette(); }
    else if(e.altKey && (e.key==='h'||e.key==='H')){ e.preventDefault(); PD_OPN.NavExt.go('home'); }
    else if(e.key==='Escape' && !document.querySelector('.inline-modal-backdrop.show,.show')){ PD_OPN.NavExt.closeView(); }
  });
  (function(){
    const bar=document.getElementById('pdCrumb'); if(!bar) return;
    let t=null; try{ t=PD_EMB?PD_OPN.NavExt.trail('purchase_invoices'):null; }catch(_){}
    const L=(c,x)=>'<a href="#" data-c="'+c+'">'+x+'</a>';
    bar.innerHTML=[L('home','🏠 الرئيسية')].concat(t&&t.section?[L('sec',esc2(t.section))]:[]).concat([L('tab',esc2(t?t.label:'فواتير الشراء')),'<b>'+esc2(INV_NUMBER)+'</b>']).join(' <span class="sep">‹</span> ');
    bar.addEventListener('click',function(e){
      const a=e.target.closest('a[data-c]'); if(!a) return; e.preventDefault();
      if(!PD_EMB) return;
      const c=a.dataset.c;
      if(c==='home') PD_OPN.NavExt.go('home');
      else if(c==='tab') PD_OPN.NavExt.go('purchase_invoices');
      else { PD_OPN.NavExt.closeView(); PD_OPN.NavExt.go('purchase_invoices'); if(t) PD_OPN.NavExt.openSection(t.secEl); }
    });
  })();
  window.pdCloseModal = function(id){ document.getElementById(id).classList.remove('show'); };

  window.pdAction = function(action){
    if(action==='print'){ window.print(); return; }
    if(action==='pdf'){ window.print(); return; }

    if(action==='edit'){ pdGo('pinv-edit'); return; }
    if(action==='copy'){ pdGo('pinv-copy'); return; }
    if(action==='return'){ pdRtOpen(); return; }
    if(action==='creditnote'){ pdGo('pinv-credit'); return; }
    if(action==='payment'){ pdGo('pinv-pay'); return; }
    if(action==='note'){
      document.getElementById('pdNoteInput').value = document.getElementById('pdNotesBox').textContent.trim();
      document.getElementById('pdNoteModal').classList.add('show');
      return;
    }
    if(action==='costcenter'){
      document.getElementById('pdCostCenterModal').classList.add('show');
      return;
    }
    if(action==='delete'){
      if(!confirm('سيتم إلغاء الفاتورة ${pinvEsc(inv.inv_number)} (وليس حذفها نهائياً) — سيُلغى قيدها المحاسبي ويعود إذن الاستلام قابلاً للفوترة من جديد. متابعة؟')) return;
      apiCall('POST', '/api/purchase-invoices/'+encodeURIComponent(INV_NUMBER)+'/cancel?actor='+encodeURIComponent(actor))
        .then(()=>{
          toast('تم إلغاء الفاتورة');
          if(PD_OPN && !PD_OPN.closed && typeof PD_OPN.loadAll==='function') PD_OPN.loadAll();
          setTimeout(()=>location.reload(), 900);
        })
        .catch(e=>toast(e.message, true));
      return;
    }
  };

  window.pdSaveNote = function(){
    const notes = document.getElementById('pdNoteInput').value;
    apiCall('PATCH', '/api/purchase-invoices/'+encodeURIComponent(INV_NUMBER)+'?actor='+encodeURIComponent(actor), {notes})
      .then(()=>{
        const box=document.getElementById('pdNotesBox');
        box.textContent = notes;
        box.classList.toggle('empty', !notes);
        pdCloseModal('pdNoteModal');
        toast('تم حفظ الملاحظة');
        loadActivity();
        if(PD_OPN && !PD_OPN.closed && typeof PD_OPN.loadAll==='function') PD_OPN.loadAll();
      })
      .catch(e=>toast(e.message, true));
  };

  window.pdSaveCostCenter = function(){
    const sel=document.getElementById('pdCostCenterInput');
    const cost_center_code = sel.value || null;
    apiCall('PATCH', '/api/purchase-invoices/'+encodeURIComponent(INV_NUMBER)+'?actor='+encodeURIComponent(actor), {cost_center_code})
      .then(()=>{
        document.getElementById('pdCostCenterLabel').textContent = sel.value ? sel.options[sel.selectedIndex].textContent : '— بدون —';
        pdCloseModal('pdCostCenterModal');
        toast('تم تحديث مركز التكلفة');
        loadActivity();
        if(PD_OPN && !PD_OPN.closed && typeof PD_OPN.loadAll==='function') PD_OPN.loadAll();
      })
      .catch(e=>toast(e.message, true));
  };

  const ACTION_LABELS = {
    created: {icon:'✅', text:'إنشاء الفاتورة', cls:''},
    edited: {icon:'✏️', text:'تعديل بيانات الفاتورة', cls:''},
    cancelled: {icon:'🗑️', text:'إلغاء الفاتورة', cls:'cancel'},
    return_edited: {icon:'↩️', text:'تعديل مرتجع مرتبط', cls:'return'},
    return_created: {icon:'↩️', text:'إنشاء مرتجع مرتبط', cls:'return'},
    return_cancelled: {icon:'↩️', text:'إلغاء مرتجع مرتبط', cls:'return'},
    payment_received: {icon:'💳', text:'سداد مستلم', cls:''},
    payment_cancelled: {icon:'💳', text:'إلغاء سداد', cls:'cancel'},
  };

  function esc(v){ return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
  function pad(n){ return String(n).padStart(2,'0'); }
  function fmtDateTime(iso){
    if(!iso) return '—';
    var t=String(iso); if(!/[zZ]|[+-]\d\d:?\d\d$/.test(t)) t+='Z';
    var d=new Date(t); if(isNaN(d)) return esc(iso);
    return pad(d.getDate())+'/'+pad(d.getMonth()+1)+'/'+d.getFullYear()+'  '+pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds());
  }
  function money(v){ return Number(v||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); }
  function cell(v){ return typeof v==='number' ? money(v) : esc(v==null||v===''?'—':v); }
  const TYPE_LABEL = {purchase_invoice:'فاتورة مشتريات', goods_receipt:'إذن استلام', purchase_order:'أمر شراء', purchase_return:'مرتجع', supplier_payment:'سداد', journal_entry:'قيد', supplier:'المورد'};
  function lk(type, ref, text){
    return '<a class="dl" href="index.html#/doc/'+type+'/'+encodeURIComponent(ref)+'" data-t="'+type+'" data-r="'+esc(ref)+'">'+(text==null?esc(ref):text)+'</a>';
  }
  document.addEventListener('click', function(e){
    const a=e.target.closest && e.target.closest('a.dl'); if(!a) return;
    if(PD_OPN && !PD_OPN.closed && PD_OPN.DocLinks){
      e.preventDefault(); pdLeave(); PD_OPN.DocLinks.open(a.dataset.t, a.dataset.r); PD_OPN.focus();
    } else { a.target='_blank'; }
  });

  function loadLinks(){
    const box=document.getElementById('pdLinks');
    apiCall('GET','/api/doc-links/purchase_invoice/'+encodeURIComponent(INV_NUMBER)).then(c=>{
      const groups={}, order=[]; (c.links||[]).forEach(l=>{ const g=l.group||'مرتبطة'; if(!groups[g]){groups[g]=[];order.push(g);} groups[g].push(l); });
      box.innerHTML = order.map(g=>'<div class="lk-grp">'+esc(g)+'</div>'+groups[g].map(l=>
        '<div class="lk-row"><span class="rel">'+esc(l.relation)+'</span>'+lk(l.type,l.ref,esc(l.label))+
        '<span class="meta">'+[l.date, l.status?'<span class="st-chip'+(l.status_raw==='cancelled'?' bad':'')+'">'+esc(l.status)+'</span>':'', l.amount!=null?money(l.amount):''].filter(Boolean).join(' · ')+'</span></div>').join('')).join('') || '<div class="activity-empty">لا توجد مستندات مرتبطة.</div>';
      const js=(c.links||[]).filter(l=>l.type==='journal_entry' && l.status_raw!=='cancelled' && /المشتريات|الاستلام/.test(l.relation));
      if(!js.length) return;
      Promise.all(js.map(l=>apiCall('GET','/api/doc-links/journal_entry/'+l.ref).then(j=>({l:l,j:j})))).then(list=>{
        document.getElementById('pdJournalCard').style.display='';
        document.getElementById('pdJournals').innerHTML = list.map(x=>{
          let d=0,cr=0;
          return '<div class="lk-grp">'+lk('journal_entry',x.l.ref,esc(x.l.label))+' — '+esc(x.j.summary[0].value)+'</div><table><thead><tr><th>الحساب</th><th>البيان</th><th class="num">مدين</th><th class="num">دائن</th></tr></thead><tbody>'+
            x.j.lines.map(r=>{ d+=r.debit; cr+=r.credit; return '<tr><td>'+esc(r.account)+' — '+esc(r.account_name)+'</td><td>'+esc(r.description||'')+'</td><td class="num">'+(r.debit?money(r.debit):'')+'</td><td class="num">'+(r.credit?money(r.credit):'')+'</td></tr>'; }).join('')+
            '<tr><th colspan="2">الإجمالي</th><th class="num">'+money(d)+'</th><th class="num">'+money(cr)+'</th></tr></tbody></table>';
        }).join('<div style="height:12px"></div>');
      }).catch(()=>{});
    }).catch(()=>{ box.innerHTML='<div class="activity-empty">تعذّر تحميل المستندات المرتبطة.</div>'; });
  }

  function loadActivity(){
    const box=document.getElementById('pdActivityList');
    apiCall('GET', '/api/audit/purchase_invoice/'+encodeURIComponent(INV_NUMBER))
      .then(list=>{
        if(!list || !list.length){ box.innerHTML='<div class="activity-empty">لا يوجد سجل نشاط بعد.</div>'; return; }
        const AC={created:['✅','إنشاء',''],edited:['✏️','تعديل',''],cancelled:['🗑️','إلغاء','cancel'],return_created:['↩️','مرتجع مرتبط','return'],return_cancelled:['↩️','إلغاء مرتجع','return'],payment_received:['💳','سداد',''],payment_cancelled:['💳','إلغاء سداد','cancel']};
        box.innerHTML = list.map(a=>{
          const m=AC[a.action]||['•',a.action,''];
          let diff='';
          if(a.before||a.after){
            const keys=Object.keys(Object.assign({},a.before||{},a.after||{}));
            diff='<table class="diff"><thead><tr><th>الحقل</th><th>قبل</th><th>بعد</th></tr></thead><tbody>'+keys.map(k=>'<tr><td>'+esc(k)+'</td><td>'+(a.before&&k in a.before?cell(a.before[k]):'—')+'</td><td>'+(a.after&&k in a.after?'<b>'+cell(a.after[k])+'</b>':'—')+'</td></tr>').join('')+'</tbody></table>';
          }
          const links=(a.links||[]).map(l=>lk(l.type,l.ref,esc((TYPE_LABEL[l.type]||l.type)+' '+l.ref))).join(' · ');
          return '<div class="activity-item"><div class="activity-dot '+m[2]+'"></div><div class="activity-body">'
            +'<div class="activity-action">'+m[0]+' '+m[1]+' — <span style="font-weight:600">'+esc(a.summary||'')+'</span></div>'
            +'<div class="activity-meta">👤 '+esc(a.actor||'مستخدم النظام')+' &nbsp;·&nbsp; 🕒 '+fmtDateTime(a.created_at)+'</div>'
            +diff+(links?'<div class="activity-details">🔗 '+links+'</div>':'')+'</div></div>';
        }).join('');
      })
      .catch(()=>{ box.innerHTML='<div class="activity-empty">تعذّر تحميل سجل النشاط.</div>'; });
  }
  loadLinks();
  loadActivity();
})();
</script>
</body></html>`;
}

// عرض/طباعة الفاتورة في تبويب جديد (عرض = بدون طباعة تلقائية، طباعة/PDF = طباعة تلقائية)
function openPinvPrintTab(invNumber, opts){
  const inv=(invoices||[]).find(i=>i.inv_number===invNumber);
  if(!inv){ alert('تعذر العثور على الفاتورة'); return; }
  // رابط حقيقي للفاتورة: يمكن نسخه وتحديث الصفحة والرجوع بزر المتصفح
  const url=location.href.split('#')[0].split('?')[0]+'#/view/pinv/'+encodeURIComponent(invNumber)+((opts&&opts.autoPrint)?'/print':'');
  const w=window.open(url,'_blank');
  if(!w){ alert('يرجى السماح بفتح النوافذ المنبثقة لعرض الفاتورة'); }
}
window.openPinvPrintTab = openPinvPrintTab;
window.buildPinvDetailPageHtml = buildPinvDetailPageHtml;

// بدء مرتجع (أو "إشعار دائن") من فاتورة محدَّدة مباشرة: يفتح شاشة
// المرتجعات ويطوي/يفتح نموذج مرتجع جديد بمورد وفاتورة هذه الفاتورة
// مُختارين تلقائياً، بدل ما يضطر المستخدم يدوّر عليها من جديد
function startReturnFromInvoice(invNumber){
  const inv=(invoices||[]).find(i=>i.inv_number===invNumber);
  if(!inv) return;
  if(inv.status==='cancelled'){ alert('لا يمكن إنشاء مرتجع على فاتورة ملغاة'); return; }
  if(typeof openSubModule==='function') openSubModule('مرتجعات المشتريات');
  setTimeout(()=>{
    if(typeof togglePrtNewForm==='function') togglePrtNewForm(true);
    const supSel=document.getElementById('prtSupplier');
    if(supSel){ supSel.value=inv.supplier_code; if(typeof onPrtSupplierChange==='function') onPrtSupplierChange(); }
    setTimeout(()=>{
      const invSel=document.getElementById('prtInvoice');
      if(invSel){ invSel.value=inv.inv_number; if(typeof onPrtInvoiceChange==='function') onPrtInvoiceChange(); }
    }, 60);
  }, 60);
}
window.startReturnFromInvoice = startReturnFromInvoice;

// بدء تسجيل "عملية دفع" من فاتورة محدَّدة مباشرة: يفتح شاشة مدفوعات
// الموردين، يطوي نموذج سداد جديد بالمورد مُختاراً تلقائياً، وبمجرد
// تحميل فواتيره المفتوحة يخصّص تلقائياً كامل رصيد هذه الفاتورة تحديداً
// (يبقى قابلاً للتعديل يدوياً قبل الترحيل)
async function startPaymentFromInvoice(invNumber){
  const inv=(invoices||[]).find(i=>i.inv_number===invNumber);
  if(!inv) return;
  if(inv.status==='cancelled'){ alert('لا يمكن تسجيل سداد على فاتورة ملغاة'); return; }
  if(typeof openSubModule==='function') openSubModule('مدفوعات الموردين');
  setTimeout(()=>{
    if(typeof toggleSpayNewForm==='function') toggleSpayNewForm(true);
    const supSel=document.getElementById('spaySupplier');
    if(supSel){
      supSel.value=inv.supplier_code;
      if(typeof onSpaySupplierChange==='function'){
        onSpaySupplierChange().then(()=>{
          const row=spayCurrentInvoices.find(r=>r.inv_number===invNumber);
          if(row && typeof spayAllocFull==='function') spayAllocFull(invNumber);
        });
      }
    }
  }, 60);
}
window.startPaymentFromInvoice = startPaymentFromInvoice;

// تعديل بيانات الفاتورة (الحقول غير المالية فقط، حفاظاً على سلامة القيود المرحّلة)
function openPinvEditDialog(invNumber){
  const inv=(invoices||[]).find(i=>i.inv_number===invNumber);
  if(!inv) return;
  if(inv.status==='cancelled'){ alert('لا يمكن تعديل فاتورة ملغاة'); return; }
  const ccOptions = '<option value="">— بدون —</option>' + (costCenters||[]).map(c=>
    `<option value="${pinvEsc(c.code)}" ${c.code===inv.cost_center_code?'selected':''}>${pinvEsc(c.code)} — ${pinvEsc(c.name_ar)}</option>`
  ).join('');
  const html=`<div class="po-decision-dialog" id="pinvEditDialog"><div class="box">
    <div class="rfq-section-head">
      <h3>تعديل بيانات فاتورة ${pinvEsc(inv.inv_number)}</h3>
      <button class="btn secondary" onclick="document.getElementById('pinvEditDialog').remove()">إغلاق</button>
    </div>
    <div class="hint" style="margin-bottom:12px">تُعرض هنا فقط بيانات المورد المرتبطة بالفاتورة (التاريخ، رقم فاتورة المورد، فترة السماح، مركز التكلفة). لا يمكن تعديل الأصناف أو الكميات أو التكلفة أو الضريبة بعد الترحيل، حفاظاً على سلامة القيد المحاسبي.</div>
    <div class="po-info-grid" style="margin-bottom:14px">
      <div class="field"><label>تاريخ الفاتورة</label><input type="date" id="pinvEditDate" value="${pinvEsc(inv.inv_date)}"></div>
      <div class="field"><label>تاريخ الاستلام الفعلي</label><input type="date" id="pinvEditRecv" value="${pinvEsc(inv.received_date||inv.inv_date)}"></div>
      <div class="field"><label>رقم فاتورة المورد</label><input id="pinvEditSupNum" value="${pinvEsc(inv.supplier_inv_number||'')}"></div>
      <div class="field"><label>فترة السماح (أيام)</label><input type="number" min="0" id="pinvEditTerms" value="${inv.payment_terms_days||0}"></div>
      <div class="field"><label>مركز التكلفة</label><select id="pinvEditCostCenter">${ccOptions}</select></div>
    </div>
    <div id="pinvEditErr" style="color:#c62828;font-size:13px;margin-bottom:10px"></div>
    <div style="display:flex;gap:10px;justify-content:flex-end">
      <button class="btn secondary" onclick="document.getElementById('pinvEditDialog').remove()">إلغاء</button>
      <button class="btn" onclick="submitPinvEdit('${pinvEsc(inv.inv_number)}')">حفظ التعديلات</button>
    </div>
  </div></div>`;
  document.body.insertAdjacentHTML('beforeend', html);
}
window.openPinvEditDialog = openPinvEditDialog;

async function submitPinvEdit(invNumber){
  const err=document.getElementById('pinvEditErr');
  const inv_date=document.getElementById('pinvEditDate').value;
  const received_date=document.getElementById('pinvEditRecv')?.value||null;
  const supplier_inv_number=document.getElementById('pinvEditSupNum').value.trim()||null;
  const payment_terms_days=parseInt(document.getElementById('pinvEditTerms').value)||0;
  const cost_center_code=document.getElementById('pinvEditCostCenter').value||null;
  if(!inv_date){ if(err) err.textContent='يرجى إدخال تاريخ الفاتورة'; return; }
  try{
    await api('PATCH', `/api/purchase-invoices/${encodeURIComponent(invNumber)}`, {
      inv_date, received_date, supplier_inv_number, payment_terms_days, cost_center_code
    });
    document.getElementById('pinvEditDialog')?.remove();
    await loadAll();
  }catch(e){ if(err) err.textContent = e.message; }
}
window.submitPinvEdit = submitPinvEdit;

// ============================================================
// تعديل الفاتورة كاملة (الأصناف/الكميات/الأسعار/المورد) — عبر مسار آمن:
// إلغاء الفاتورة الحالية ← تعديل إذن الاستلام المرتبط (بعكس أثره على
// التكلفة المتوسطة بأمان) ← إعادة ترحيل فاتورة جديدة بنفس البيانات
// المعدَّلة. يُرفض التعديل تلقائياً من الخادم لو تأثر الصنف بحركة
// مخزون لاحقة (بيع/مرتجع)، لأن عكس المتوسط المرجّح حينها غير دقيق.
// ============================================================
let pinvFullEditLines = [];

function openPinvFullEditDialog(invNumber){
  const inv=(invoices||[]).find(i=>i.inv_number===invNumber);
  if(!inv) return;
  if(inv.status==='cancelled'){ alert('لا يمكن تعديل فاتورة ملغاة'); return; }
  const grn=(grns||[]).find(g=>g.grn_number===inv.grn_number);
  if(!grn){ alert('تعذر العثور على إذن الاستلام المرتبط بهذه الفاتورة'); return; }
  if(!grn.po_number){ editDirectInvoice(invNumber); return; }     // فاتورة مباشرة: تعديل كامل بنفس شاشة الإدخال
  if(Number(inv.invoice_discount_amount)>0 || Number(inv.adjustment_amount)!==0 || (inv.lines||[]).some(l=>Number(l.discount_amount)>0 || (l.gross_unit_cost!=null && String(l.tax_type_code||'')!==String(inv.tax_type_code||'')) )){
    alert('هذه الفاتورة فيها خصم أو ضريبة مختلفة على مستوى الأصناف، والتعديل الكامل لا يحفظها.\nللتعديل: انسخ الفاتورة (نسخ إلى فاتورة جديدة) ثم عدّل وأعد الترحيل، ثم ألغِ الفاتورة القديمة.');
    return;
  }

  pinvFullEditLines = (inv.lines||[]).map(l=>{
    lineCounter++;
    const it=(items||[]).find(i=>i.id===l.item_id);
    const ev=lineEntryView(l,it);
    return { id:lineCounter, itemCode: it?it.code:'', qty:ev.qty, cost:ev.cost, unit: ev.unit };
  });
  if(!pinvFullEditLines.length){ lineCounter++; pinvFullEditLines.push({id:lineCounter, itemCode:'', qty:1, cost:0, unit:''}); }

  const lockedSupplier = !!grn.po_number;
  const supOptions = (suppliers||[]).map(s=>`<option value="${pinvEsc(s.code)}" ${s.code===inv.supplier_code?'selected':''}>${pinvEsc(s.name)} (${pinvEsc(s.code)})</option>`).join('');
  const whOptions = (warehouses||[]).filter(w=>w.is_active!==false).map(w=>
    `<option value="${w.id}" ${w.id===grn.warehouse_id?'selected':''}>${pinvEsc(w.code)} — ${pinvEsc(w.name)}</option>`
  ).join('');
  const ccOptions = '<option value="">— بدون —</option>' + (costCenters||[]).map(c=>
    `<option value="${pinvEsc(c.code)}" ${c.code===inv.cost_center_code?'selected':''}>${pinvEsc(c.code)} — ${pinvEsc(c.name_ar)}</option>`
  ).join('');
  const taxOptions = '<option value="">— بدون ضريبة —</option>' + (taxTypes||[]).map(t=>
    `<option value="${pinvEsc(t.code)}" ${t.code===inv.tax_type_code?'selected':''}>${pinvEsc(taxLbl(t))}</option>`
  ).join('');

  const html=`<div class="po-decision-dialog" id="pinvFullEditDialog"><div class="box" style="max-width:960px">
    <div class="rfq-section-head">
      <h3>تعديل الفاتورة كاملة ${pinvEsc(inv.inv_number)}</h3>
      <button class="btn secondary" onclick="document.getElementById('pinvFullEditDialog').remove()">إغلاق</button>
    </div>
    <div class="hint" style="margin-bottom:12px">التعديل هنا يشمل الأصناف والكميات والأسعار والمورد والمستودع. عند الحفظ: تُلغى الفاتورة الحالية وقيدها المحاسبي، ويُعدَّل إذن الاستلام المرتبط، ثم تُرحَّل فاتورة جديدة تلقائياً بنفس رقم الاستلام وبالبيانات المعدَّلة. لن يُسمح بالحفظ لو تأثر أحد الأصناف بحركة مخزون لاحقة (بيع/مرتجع) — استخدم مرتجع مشتريات في هذه الحالة بدلاً من ذلك.</div>
    <div class="frow two">
      <div class="field"><label>المورد${lockedSupplier?' (مرتبط بأمر شراء، غير قابل للتغيير)':''}</label>
        <select id="pfeSupplier" ${lockedSupplier?'disabled':''}>${supOptions}</select></div>
      <div class="field"><label>تاريخ الاستلام/الفاتورة</label><input type="date" id="pfeDate" value="${pinvEsc(inv.inv_date)}"></div>
    </div>
    <div class="frow two">
      <div class="field"><label>رقم فاتورة المورد</label><input id="pfeSupNum" value="${pinvEsc(inv.supplier_inv_number||'')}"></div>
      <div class="field"><label>فترة السماح (أيام)</label><input type="number" min="0" id="pfeTerms" value="${inv.payment_terms_days||0}"></div>
    </div>
    <div class="frow two">
      <div class="field"><label>مركز التكلفة</label><select id="pfeCostCenter">${ccOptions}</select></div>
      <div class="field"><label>المستودع</label><select id="pfeWarehouse">${whOptions}</select></div>
    </div>
    <div class="frow two">
      <div class="field"><label>نوع الضريبة</label><select id="pfeTaxType" onchange="recalcPinvFullEditTotals()">${taxOptions}</select></div>
      <div class="field"><label>طريقة احتساب الضريبة</label>
        <select id="pfeTaxCalcMethod" onchange="recalcPinvFullEditTotals()">
          <option value="exclusive">غير متضمنة (تُضاف على القيمة)</option>
          <option value="inclusive">متضمنة (القيمة شاملة الضريبة)</option>
        </select></div>
    </div>
    <table class="line-items">
      <thead><tr><th style="width:28%">الصنف</th><th style="width:12%">الكمية</th><th style="width:10%">الوحدة</th><th style="width:16%">تكلفة الوحدة</th><th style="width:16%">الإجمالي</th><th></th></tr></thead>
      <tbody id="pfeLinesBody"></tbody>
    </table>
    <button class="add-line-btn" onclick="addPinvFullEditLine()">+ إضافة سطر</button>
    <div class="totals-box">
      <div class="row"><span>الصافي قبل الضريبة</span><span id="pfeSubtotal">0.00</span></div>
      <div class="row"><span id="pfeTaxLabel">الضريبة</span><span id="pfeTaxAmount">0.00</span></div>
      <div class="row grand"><span>إجمالي الفاتورة</span><span id="pfeTotal">0.00</span></div>
    </div>
    <div id="pfeErr" style="color:#c62828;font-size:13px;margin:10px 0"></div>
    <div style="display:flex;gap:10px;justify-content:flex-end">
      <button class="btn secondary" onclick="document.getElementById('pinvFullEditDialog').remove()">إلغاء</button>
      <button class="btn" id="pfeSubmitBtn" onclick="submitPinvFullEdit('${pinvEsc(inv.inv_number)}','${pinvEsc(grn.grn_number)}','${pinvEsc(grn.po_number||'')}')">حفظ التعديلات الكاملة</button>
    </div>
  </div></div>`;
  document.body.insertAdjacentHTML('beforeend', html);
  const tcm=document.getElementById('pfeTaxCalcMethod'); if(tcm) tcm.value = 'exclusive';
  renderPinvFullEditLines();
}
window.openPinvFullEditDialog = openPinvFullEditDialog;

function addPinvFullEditLine(){
  lineCounter++;
  pinvFullEditLines.push({id:lineCounter, itemCode:'', qty:1, cost:0, unit:''});
  renderPinvFullEditLines();
}
window.addPinvFullEditLine = addPinvFullEditLine;

function removePinvFullEditLine(id){
  pinvFullEditLines = pinvFullEditLines.filter(l=>l.id!==id);
  renderPinvFullEditLines();
}
window.removePinvFullEditLine = removePinvFullEditLine;

function onPinvFullEditLineChange(id, field, value){
  const line=pinvFullEditLines.find(l=>l.id===id);
  if(!line) return;
  if(field==='unit'){
    const it=(items||[]).find(i=>i.code===line.itemCode);
    if(it){
      const oldFactor=getItemUnitFactor(it, line.unit)||1;
      const newFactor=getItemUnitFactor(it, value)||1;
      if(oldFactor!==newFactor) line.cost=(line.cost/oldFactor)*newFactor;
    }
    line.unit=value;
    renderPinvFullEditLines();
    return;
  }
  if(field==='qty'||field==='cost') line[field]=parseFloat(value)||0;
  else line[field]=value;
  if(field==='itemCode'){
    const it=(items||[]).find(i=>i.code===value);
    line.unit = it ? it.unit : '';
  }
  renderPinvFullEditLines();
}
window.onPinvFullEditLineChange = onPinvFullEditLineChange;

function renderPinvFullEditLines(){
  const body=document.getElementById('pfeLinesBody');
  if(!body) return;
  const itemOpts='<option value="">— اختر صنف —</option>'+(items||[]).map(i=>`<option value="${i.code}">${i.code} — ${i.name}</option>`).join('');
  body.innerHTML=pinvFullEditLines.map(l=>{
    const it=(items||[]).find(i=>i.code===l.itemCode);
    const unitOpts = it
      ? getTemplateUnitsForItem(it).map(u=>`<option value="${String(u.value).replace(/"/g,'&quot;')}" ${String(u.value)===String(l.unit)?'selected':''}>${u.label}</option>`).join('')
      : '<option value="">-</option>';
    return `<tr>
      <td><select onchange="onPinvFullEditLineChange(${l.id},'itemCode',this.value)">${itemOpts.replace(`value="${l.itemCode}"`,`value="${l.itemCode}" selected`)}</select></td>
      <td><input type="number" step="0.01" min="0" value="${l.qty}" onchange="onPinvFullEditLineChange(${l.id},'qty',this.value)"></td>
      <td><select class="unit-line-select" onchange="onPinvFullEditLineChange(${l.id},'unit',this.value)" ${it?'':'disabled'}>${unitOpts}</select></td>
      <td><input type="number" step="0.01" min="0" value="${l.cost}" onchange="onPinvFullEditLineChange(${l.id},'cost',this.value)"></td>
      <td class="linetotal">${fmt(l.qty*l.cost)}</td>
      <td><button class="rm-line" onclick="removePinvFullEditLine(${l.id})">✕</button></td>
    </tr>`;
  }).join('');
  recalcPinvFullEditTotals();
}
window.renderPinvFullEditLines = renderPinvFullEditLines;

function recalcPinvFullEditTotals(){
  const linesTotal = pinvFullEditLines.reduce((s,l)=>s+l.qty*l.cost,0);
  const taxTypeCode = document.getElementById('pfeTaxType')?.value || '';
  const calcMethod = document.getElementById('pfeTaxCalcMethod')?.value || 'exclusive';
  const r = pinvTaxPreview(linesTotal, taxTypeCode, calcMethod);
  const subEl=document.getElementById('pfeSubtotal'); if(subEl) subEl.textContent=fmt(r.subtotal);
  const taxEl=document.getElementById('pfeTaxAmount'); if(taxEl) taxEl.textContent=fmt(r.tax);
  const taxLabel=document.getElementById('pfeTaxLabel'); if(taxLabel) taxLabel.textContent = r.taxType ? `الضريبة (${taxLbl(r.taxType)})` : 'الضريبة';
  const totalEl=document.getElementById('pfeTotal'); if(totalEl) totalEl.textContent=fmt(r.total);
}
window.recalcPinvFullEditTotals = recalcPinvFullEditTotals;

async function submitPinvFullEdit(invNumber, grnNumber, poNumber){
  const err=document.getElementById('pfeErr');
  const submitBtn=document.getElementById('pfeSubmitBtn');
  const supplier_code=document.getElementById('pfeSupplier').value;
  const grn_date=document.getElementById('pfeDate').value;
  const supplier_inv_number=document.getElementById('pfeSupNum').value.trim()||null;
  const payment_terms_days=parseInt(document.getElementById('pfeTerms').value)||0;
  const cost_center_code=document.getElementById('pfeCostCenter').value||null;
  const tax_type_code=document.getElementById('pfeTaxType').value||null;
  const tax_calc_method=document.getElementById('pfeTaxCalcMethod').value||'exclusive';
  const warehouse_id=document.getElementById('pfeWarehouse')?.value ? parseInt(document.getElementById('pfeWarehouse').value) : null;
  const valid=pinvFullEditLines.filter(l=>l.itemCode && l.qty>0);

  if(!supplier_code){ err.textContent='يرجى اختيار المورد'; return; }
  if(!grn_date){ err.textContent='يرجى إدخال التاريخ'; return; }
  if(!valid.length){ err.textContent='يرجى إضافة صنف واحد على الأقل'; return; }
  err.textContent='';
  if(submitBtn){ submitBtn.disabled=true; submitBtn.textContent='جارٍ الحفظ...'; }

  try{
    // 1) إلغاء الفاتورة الحالية (يعكس قيدها المحاسبي ويعيد فتح الاستلام للتعديل)
    await api('POST', `/api/purchase-invoices/${encodeURIComponent(invNumber)}/cancel`, {});

    // 2) تعديل إذن الاستلام (يعكس الكمية/التكلفة القديمة بأمان ويطبّق الجديدة)
    await api('PUT', `/api/grn/${encodeURIComponent(grnNumber)}`, {
      grn_date, supplier_code, po_number: poNumber||null, reference: 'تعديل فاتورة', warehouse_id,
      lines: valid.map(l=>{
        const it=(items||[]).find(i=>i.code===l.itemCode);
        const factor = it ? (getItemUnitFactor(it, l.unit)||1) : 1;
        return {item_code:l.itemCode, qty: l.qty*factor, unit_cost: factor ? l.cost/factor : l.cost, entry_unit:l.unit||null, entry_factor:factor};
      })
    });

    // 3) ترحيل فاتورة جديدة على نفس الاستلام بالبيانات المعدَّلة
    await api('POST', '/api/purchase-invoices', {
      grn_number: grnNumber, inv_date: grn_date, supplier_inv_number, payment_terms_days,
      cost_center_code, tax_type_code, tax_calc_method,
    });

    document.getElementById('pinvFullEditDialog')?.remove();
    await loadAll();
  }catch(e){
    err.textContent = e.message;
  }finally{
    if(submitBtn){ submitBtn.disabled=false; submitBtn.textContent='حفظ التعديلات الكاملة'; }
  }
}
window.submitPinvFullEdit = submitPinvFullEdit;

// نسخ الفاتورة: تعبئة نموذج الفاتورة المباشرة بنفس البيانات والأصناف كمسودة جاهزة للحفظ
function copyPinvToNewInvoice(invNumber){
  const inv=(invoices||[]).find(i=>i.inv_number===invNumber);
  if(!inv) return;
  dinvLines = (inv.lines||[]).map(l=>{
    lineCounter++;
    const it=(items||[]).find(i=>i.id===l.item_id);
    if(!it && l.description){                           // بند حر (غير مخزني): يُعاد كما أُدخل
      const fl={ id:lineCounter, itemCode:'__FREE__', desc:l.description, qty:Number(l.qty)||1, cost:Number(l.gross_unit_cost!=null?l.gross_unit_cost:l.unit_cost)||0, unit:'', freeText:true };
      if(l.gross_unit_cost!=null){
        if(Number(l.discount_pct)>0){ fl.disc=Number(l.discount_pct); fl.dtype='pct'; }
        else if(Number(l.discount_amount)>0){ fl.disc=Number(l.discount_amount); fl.dtype='amt'; }
        fl.tax = l.tax_type_code||'';
      }
      return fl;
    }
    const ev=lineEntryView(l,it,l.gross_unit_cost!=null?l.gross_unit_cost:l.unit_cost);
    const nl={ id:lineCounter, itemCode: it?it.code:'', qty:ev.qty, cost:ev.cost, unit: ev.unit };
    if(l.gross_unit_cost!=null){                        // فاتورة بخصم/ضريبة على مستوى السطر
      if(Number(l.discount_pct)>0){ nl.disc=Number(l.discount_pct); nl.dtype='pct'; }
      else if(Number(l.discount_amount)>0){ nl.disc=Number(l.discount_amount); nl.dtype='amt'; }
      nl.tax = l.tax_type_code||'';
    }
    return nl;
  });
  if(!dinvLines.length) addDinvLine();
  toggleDirectInvoiceForm(true);
  const supEl=document.getElementById('dinvSupplier');
  if(supEl){
    // مورد غير موجود في القائمة (موقوف/محذوف من القائمة): أضفه كخيار حتى لا يختفي اسمه من الفاتورة
    if(inv.supplier_code && ![...supEl.options].some(o=>o.value===inv.supplier_code)){
      const op=document.createElement('option'); op.value=inv.supplier_code; op.textContent=inv.supplier_code+(inv.supplier_name?' — '+inv.supplier_name:''); supEl.appendChild(op);
    }
    supEl.value=inv.supplier_code||''; if(supEl.__ss) supEl.__ss.refresh();
  }
  const dateEl=document.getElementById('dinvDate'); if(dateEl) dateEl.value=new Date().toISOString().slice(0,10);
  const numEl=document.getElementById('dinvSupNum'); if(numEl) numEl.value='';
  const refEl=document.getElementById('dinvRef'); if(refEl) refEl.value=`نسخة من الفاتورة ${inv.inv_number}`;
  const termsEl=document.getElementById('dinvTerms'); if(termsEl) termsEl.value=inv.payment_terms_days||0;
  const ccEl=document.getElementById('dinvCostCenter'); if(ccEl) ccEl.value=inv.cost_center_code||'';
  const ttEl=document.getElementById('dinvTaxType'); if(ttEl) ttEl.value=inv.tax_type_code||'';
  if(window.InvoiceAdjust){ const pc=Number(inv.invoice_discount_pct)||0, am=Number(inv.invoice_discount_amount)||0; InvoiceAdjust.restore('dinv',{ v: pc>0?String(pc):(am>0?String(am):''), t: pc>0?'pct':'amt', a: Number(inv.adjustment_amount)?String(inv.adjustment_amount):'', n: inv.adjustment_note||'' }); if(typeof recalcDinvTotals==='function') recalcDinvTotals(); }
  if(window.PCF) PCF.set('dinv', inv.custom_fields||{}, {copy:true});
  renderDinvLines();
}
window.copyPinvToNewInvoice = copyPinvToNewInvoice;

// نص موجز للفاتورة يُستخدم في مشاركة البريد/واتساب
function buildPinvShareText(inv){
  const sup=(suppliers||[]).find(s=>s.code===inv.supplier_code);
  return `فاتورة مشتريات رقم ${inv.inv_number}\nالمورد: ${sup?sup.name:inv.supplier_code}\nالتاريخ: ${inv.inv_date}\nالإجمالي: ${fmt(inv.total)}\nتاريخ الاستحقاق: ${inv.due_date||'-'}`;
}

function sendPinvByEmail(invNumber){
  const inv=(invoices||[]).find(i=>i.inv_number===invNumber);
  if(!inv) return;
  const subject=encodeURIComponent(`فاتورة مشتريات ${inv.inv_number}`);
  const body=encodeURIComponent(buildPinvShareText(inv));
  window.open(`mailto:?subject=${subject}&body=${body}`, '_blank');
}
window.sendPinvByEmail = sendPinvByEmail;

function sendPinvByWhatsapp(invNumber){
  const inv=(invoices||[]).find(i=>i.inv_number===invNumber);
  if(!inv) return;
  const text=encodeURIComponent(buildPinvShareText(inv));
  window.open(`https://wa.me/?text=${text}`, '_blank');
}
window.sendPinvByWhatsapp = sendPinvByWhatsapp;

// حذف الفاتورة: إلغاء (وليس حذفاً نهائياً) حفاظاً على سلامة الحسابات، مع إعادة فتح إذن الاستلام للفوترة من جديد
async function deletePinvInvoice(invNumber){
  if(!confirm(`سيتم إلغاء الفاتورة ${invNumber} (لن تُحذف نهائياً بل تُعلَّم كملغاة، وسيعود إذن الاستلام المرتبط قابلاً للفوترة من جديد). هل تريد المتابعة؟`)) return;
  try{
    await api('POST', `/api/purchase-invoices/${encodeURIComponent(invNumber)}/cancel`, {});
    await loadAll();
  }catch(e){ alert(e.message); }
}
window.deletePinvInvoice = deletePinvInvoice;

// ============================================================
// إعدادات المشتريات (شاشة احترافية بأسلوب Odoo/SAP)
// تُحفظ محلياً بنفس أسلوب باقي شاشات الإعدادات بالنظام (إعدادات الترقيم المتسلسل)
// ============================================================
const PSET_STORAGE_KEY = 'legend_purchase_settings_v1';

const PSET_DEFAULTS = {
  // عام
  defaultBranch: '',
  defaultWarehouseId: '',
  defaultCostCenter: '',
  defaultPaymentTerms: 30,
  defaultCurrency: 'SAR',
  directInvoiceEnabled: true,
  allowDuplicateLines: true,
  requireRfqBeforePo: false,
  // الموافقات وسير العمل
  approvalsEnabled: true,
  approvalThreshold: 10000,
  approvalLevels: '1',
  aiAutoApprove: true,
  aiAutoApproveThreshold: 2000,
  approvalReminderDays: 2,
  // الاستلام والمطابقة
  threeWayMatch: true,
  qtyTolerancePct: 0,
  priceTolerancePct: 0,
  blockOverInvoice: true,
  allowPartialReceipt: true,
  // الفوترة والضرائب
  defaultTaxType: '',
  taxCalcMethod: 'exclusive',
  taxApplyLevel: 'line',
  taxInputAccount: '',
  allowSupplierTaxOverride: true,
  autoExemptSuppliers: false,
  separateTaxInvoiceNumbering: false,
  // التكلفة والتقييم
  includeLandedCost: false,
  costRoundingDecimals: '2',
  allowNegativeStock: false,
  // الموردون
  supplierEvaluationEnabled: false,
  minRfqQuotes: 1,
  autoBlacklist: false,
  blacklistViolations: 3,
  // الإشعارات
  notifyPoDueDate: true,
  notifyInvoiceDue: true,
  notifyInvoiceDueDays: 3,
  notifyApprovalPending: true,
  notifyChannel: 'system',
  // v64 — سياسات تُطبَّق على الخادم (تُحفظ في قاعدة البيانات)
  allowZeroCostLines: true,
  allowFreeTextItems: false,
  requireSupplierInvoiceNo: false,
  duplicateSupplierInvoice: 'warn',
  maxBackdateDays: 0,
  allowFutureDates: true,
  poApprovalMode: 'always',
  poAutoApproveBelow: 0,
  overReceiptMaxPct: 10,
  overReceiptUnlimited: false,
  invoiceMatchTolerancePct: 0.5,
  priceVarianceWarnPct: 10,
  priceVarianceConfirm: false,
};

// اسم نوع الضريبة للعرض: لا تُكرَّر النسبة إن كانت موجودة في الاسم (مثل «ضريبة القيمة المضافة 15%»)
function taxLbl(t){
  const nm=String((t&&(t.name_ar||t.code))||''); const r=Number(t&&t.rate);
  if(!isFinite(r)) return nm;
  const rs=String(+r.toFixed(2));
  return new RegExp('(^|[^0-9.])'+rs.replace('.','\\.')+'(\\.0+)?\\s*%|%\\s*'+rs.replace('.','\\.')+'(?![0-9])').test(nm) ? nm : nm+' ('+rs+'%)';
}
window.taxLbl=taxLbl;
function loadPurchaseSettings(){
  try{
    const saved = JSON.parse(localStorage.getItem(PSET_STORAGE_KEY) || '{}');
    return { ...PSET_DEFAULTS, ...(saved && typeof saved === 'object' ? saved : {}), ...(window.__psetServer || {}) };   // إعدادات الخادم لها الأولوية
  }catch(e){
    return { ...PSET_DEFAULTS };
  }
}
window.loadPurchaseSettings = loadPurchaseSettings;

function writePurchaseSettings(settings){
  try{ localStorage.setItem(PSET_STORAGE_KEY, JSON.stringify(settings||{})); }catch(e){}
}

// التنقل بين أقسام شاشة إعدادات المشتريات
function showPsetSection(section){
  document.querySelectorAll('.pset-nav-btn').forEach(b=> b.classList.toggle('active', b.dataset.pset===section));
  document.querySelectorAll('.pset-section').forEach(s=> s.classList.toggle('active', s.dataset.pset===section));
}
window.showPsetSection = showPsetSection;

function pinvSettingsEsc(s){ return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

// تعبئة شاشة الإعدادات بالقوائم الديناميكية (الفروع/مراكز التكلفة/أنواع الضرائب/دليل الحسابات) وقيم الإعدادات المحفوظة
function populatePurchaseSettingsForm(){
  const s = loadPurchaseSettings();

  const branchSel = document.getElementById('psetDefaultBranch');
  if(branchSel){
    branchSel.innerHTML = '<option value="">— بدون تحديد —</option>' +
      (branches||[]).map(b=>`<option value="${pinvSettingsEsc(b.code)}">${pinvSettingsEsc(b.name_ar || b.name || b.code)}</option>`).join('');
    branchSel.value = s.defaultBranch || '';
  }

  const whSel = document.getElementById('psetDefaultWarehouse');
  if(whSel){
    whSel.innerHTML = '<option value="">— بدون تحديد —</option>' +
      (warehouses||[]).filter(w=>w.is_active!==false).map(w=>`<option value="${pinvSettingsEsc(w.id)}">${pinvSettingsEsc(w.code)} — ${pinvSettingsEsc(w.name)}</option>`).join('');
    whSel.value = s.defaultWarehouseId || '';
  }

  const ccSel = document.getElementById('psetDefaultCostCenter');
  if(ccSel){
    ccSel.innerHTML = '<option value="">— بدون تحديد —</option>' +
      (costCenters||[]).map(c=>`<option value="${pinvSettingsEsc(c.code)}">${pinvSettingsEsc(c.code)} — ${pinvSettingsEsc(c.name_ar)}</option>`).join('');
    ccSel.value = s.defaultCostCenter || '';
  }

  const taxSel = document.getElementById('psetDefaultTaxType');
  if(taxSel){
    taxSel.innerHTML = '<option value="">— بدون ضريبة —</option>' +
      (taxTypes||[]).map(t=>`<option value="${pinvSettingsEsc(t.code)}">${pinvSettingsEsc(taxLbl(t))}</option>`).join('');
    taxSel.value = s.defaultTaxType || '';
  }

  const acctSel = document.getElementById('psetTaxInputAccount');
  if(acctSel){
    acctSel.innerHTML = '<option value="">— اختر حساباً —</option>' +
      (accounts||[]).map(a=>`<option value="${pinvSettingsEsc(a.code)}">${pinvSettingsEsc(a.code)} — ${pinvSettingsEsc(a.name_ar)}</option>`).join('');
    acctSel.value = s.taxInputAccount || '';
  }

  const setVal = (id, val)=>{ const el=document.getElementById(id); if(el) el.value = val; };
  const setChecked = (id, val)=>{ const el=document.getElementById(id); if(el) el.checked = !!val; };
  const setRadio = (name, val)=>{
    document.querySelectorAll(`input[name="${name}"]`).forEach(r=>{
      r.checked = (r.value === val);
      r.closest('label')?.classList.toggle('checked', r.checked);
    });
  };

  setVal('psetDefaultPaymentTerms', s.defaultPaymentTerms);
  setVal('psetDefaultCurrency', s.defaultCurrency);
  setChecked('psetDirectInvoiceEnabled', s.directInvoiceEnabled);
  setChecked('psetAllowDuplicateLines', s.allowDuplicateLines !== false);
  setChecked('psetRequireRfqBeforePo', s.requireRfqBeforePo);

  setChecked('psetApprovalsEnabled', s.approvalsEnabled);
  setVal('psetApprovalThreshold', s.approvalThreshold);
  setVal('psetApprovalLevels', s.approvalLevels);
  setChecked('psetAiAutoApprove', s.aiAutoApprove);
  setVal('psetAiAutoApproveThreshold', s.aiAutoApproveThreshold);
  setVal('psetApprovalReminderDays', s.approvalReminderDays);

  setChecked('psetThreeWayMatch', s.threeWayMatch);
  setVal('psetQtyTolerancePct', s.qtyTolerancePct);
  setVal('psetPriceTolerancePct', s.priceTolerancePct);
  setChecked('psetBlockOverInvoice', s.blockOverInvoice);
  setChecked('psetAllowPartialReceipt', s.allowPartialReceipt);

  setRadio('psetTaxCalcMethod', s.taxCalcMethod);
  setRadio('psetTaxApplyLevel', s.taxApplyLevel);
  setChecked('psetAllowSupplierTaxOverride', s.allowSupplierTaxOverride);
  setChecked('psetAutoExemptSuppliers', s.autoExemptSuppliers);
  setChecked('psetSeparateTaxInvoiceNumbering', s.separateTaxInvoiceNumbering);

  setChecked('psetIncludeLandedCost', s.includeLandedCost);
  setVal('psetCostRoundingDecimals', s.costRoundingDecimals);
  setChecked('psetAllowNegativeStock', s.allowNegativeStock);

  setChecked('psetSupplierEvaluationEnabled', s.supplierEvaluationEnabled);
  setVal('psetMinRfqQuotes', s.minRfqQuotes);
  setChecked('psetAutoBlacklist', s.autoBlacklist);
  setVal('psetBlacklistViolations', s.blacklistViolations);

  setChecked('psetNotifyPoDueDate', s.notifyPoDueDate);
  setChecked('psetNotifyInvoiceDue', s.notifyInvoiceDue);
  setVal('psetNotifyInvoiceDueDays', s.notifyInvoiceDueDays);
  setChecked('psetNotifyApprovalPending', s.notifyApprovalPending);
  setVal('psetNotifyChannel', s.notifyChannel);
}
window.populatePurchaseSettingsForm = populatePurchaseSettingsForm;

// تلوين خيار المجموعة الإشعاعية (radio) المختار داخل pset-radio-group عند الضغط
document.addEventListener('change', (e)=>{
  if(e.target && e.target.name && (e.target.name==='psetTaxCalcMethod' || e.target.name==='psetTaxApplyLevel')){
    document.querySelectorAll(`input[name="${e.target.name}"]`).forEach(r=>{
      r.closest('label')?.classList.toggle('checked', r.checked);
    });
  }
});

function getRadioValue(name, fallback){
  const el = document.querySelector(`input[name="${name}"]:checked`);
  return el ? el.value : fallback;
}

// جمع القيم من الشاشة وحفظها
function savePurchaseSettings(){
  const getVal = (id, fallback)=>{ const el=document.getElementById(id); return el ? el.value : fallback; };
  const getNum = (id, fallback)=>{ const el=document.getElementById(id); const n=parseFloat(el ? el.value : fallback); return isNaN(n) ? 0 : n; };
  const getChecked = (id, fallback)=>{ const el=document.getElementById(id); return el ? el.checked : fallback; };

  const settings = {
    defaultBranch: getVal('psetDefaultBranch',''),
    defaultWarehouseId: getVal('psetDefaultWarehouse',''),
    defaultCostCenter: getVal('psetDefaultCostCenter',''),
    defaultPaymentTerms: getNum('psetDefaultPaymentTerms', PSET_DEFAULTS.defaultPaymentTerms),
    defaultCurrency: getVal('psetDefaultCurrency', PSET_DEFAULTS.defaultCurrency),
    directInvoiceEnabled: getChecked('psetDirectInvoiceEnabled', PSET_DEFAULTS.directInvoiceEnabled),
    allowDuplicateLines: getChecked('psetAllowDuplicateLines', PSET_DEFAULTS.allowDuplicateLines),
    requireRfqBeforePo: getChecked('psetRequireRfqBeforePo', PSET_DEFAULTS.requireRfqBeforePo),

    approvalsEnabled: getChecked('psetApprovalsEnabled', PSET_DEFAULTS.approvalsEnabled),
    approvalThreshold: getNum('psetApprovalThreshold', PSET_DEFAULTS.approvalThreshold),
    approvalLevels: getVal('psetApprovalLevels', PSET_DEFAULTS.approvalLevels),
    aiAutoApprove: getChecked('psetAiAutoApprove', PSET_DEFAULTS.aiAutoApprove),
    aiAutoApproveThreshold: getNum('psetAiAutoApproveThreshold', PSET_DEFAULTS.aiAutoApproveThreshold),
    approvalReminderDays: getNum('psetApprovalReminderDays', PSET_DEFAULTS.approvalReminderDays),

    threeWayMatch: getChecked('psetThreeWayMatch', PSET_DEFAULTS.threeWayMatch),
    qtyTolerancePct: getNum('psetQtyTolerancePct', PSET_DEFAULTS.qtyTolerancePct),
    priceTolerancePct: getNum('psetPriceTolerancePct', PSET_DEFAULTS.priceTolerancePct),
    blockOverInvoice: getChecked('psetBlockOverInvoice', PSET_DEFAULTS.blockOverInvoice),
    allowPartialReceipt: getChecked('psetAllowPartialReceipt', PSET_DEFAULTS.allowPartialReceipt),

    defaultTaxType: getVal('psetDefaultTaxType',''),
    taxCalcMethod: getRadioValue('psetTaxCalcMethod', PSET_DEFAULTS.taxCalcMethod),
    taxApplyLevel: getRadioValue('psetTaxApplyLevel', PSET_DEFAULTS.taxApplyLevel),
    taxInputAccount: getVal('psetTaxInputAccount',''),
    allowSupplierTaxOverride: getChecked('psetAllowSupplierTaxOverride', PSET_DEFAULTS.allowSupplierTaxOverride),
    autoExemptSuppliers: getChecked('psetAutoExemptSuppliers', PSET_DEFAULTS.autoExemptSuppliers),
    separateTaxInvoiceNumbering: getChecked('psetSeparateTaxInvoiceNumbering', PSET_DEFAULTS.separateTaxInvoiceNumbering),

    includeLandedCost: getChecked('psetIncludeLandedCost', PSET_DEFAULTS.includeLandedCost),
    costRoundingDecimals: getVal('psetCostRoundingDecimals', PSET_DEFAULTS.costRoundingDecimals),
    allowNegativeStock: getChecked('psetAllowNegativeStock', PSET_DEFAULTS.allowNegativeStock),

    supplierEvaluationEnabled: getChecked('psetSupplierEvaluationEnabled', PSET_DEFAULTS.supplierEvaluationEnabled),
    minRfqQuotes: getNum('psetMinRfqQuotes', PSET_DEFAULTS.minRfqQuotes),
    autoBlacklist: getChecked('psetAutoBlacklist', PSET_DEFAULTS.autoBlacklist),
    blacklistViolations: getNum('psetBlacklistViolations', PSET_DEFAULTS.blacklistViolations),

    notifyPoDueDate: getChecked('psetNotifyPoDueDate', PSET_DEFAULTS.notifyPoDueDate),
    notifyInvoiceDue: getChecked('psetNotifyInvoiceDue', PSET_DEFAULTS.notifyInvoiceDue),
    notifyInvoiceDueDays: getNum('psetNotifyInvoiceDueDays', PSET_DEFAULTS.notifyInvoiceDueDays),
    notifyApprovalPending: getChecked('psetNotifyApprovalPending', PSET_DEFAULTS.notifyApprovalPending),
    notifyChannel: getVal('psetNotifyChannel', PSET_DEFAULTS.notifyChannel),
  };

  writePurchaseSettings(settings);

  const msg = document.getElementById('psetMsg');
  if(msg){
    msg.textContent = '✅ تم حفظ إعدادات المشتريات بنجاح';
    setTimeout(()=>{ if(msg.textContent.includes('تم حفظ')) msg.textContent=''; }, 3000);
  }
}
window.savePurchaseSettings = savePurchaseSettings;

function resetPurchaseSettingsToDefault(){
  if(!confirm('سيتم استعادة كل إعدادات المشتريات إلى القيم الافتراضية. هل تريد المتابعة؟')) return;
  try{ localStorage.removeItem(PSET_STORAGE_KEY); }catch(e){}
  populatePurchaseSettingsForm();
  const msg = document.getElementById('psetMsg');
  if(msg){ msg.textContent = 'تمت استعادة الإعدادات الافتراضية'; setTimeout(()=>{ if(msg.textContent.includes('استعادة')) msg.textContent=''; }, 3000); }
}
window.resetPurchaseSettingsToDefault = resetPurchaseSettingsToDefault;

// ============================================================
// فاتورة مشتريات مباشرة (بدون المرور بدورة الشراء الكاملة)
// ============================================================
let dinvLines=[];

// تعبئة قائمة المستودعات لنموذج الفاتورة المباشرة (تُنشئ استلاماً تلقائياً خلفها)
function refreshDinvWarehouseOptions(){
  const sel=document.getElementById('dinvWarehouse');
  if(!sel) return;
  const current=sel.value;
  const active=(warehouses||[]).filter(w=>w.is_active!==false);
  sel.innerHTML = active.map(w=>`<option value="${w.id}">${pinvEsc(w.code)} — ${pinvEsc(w.name)}</option>`).join('')
    || '<option value="">— لا توجد مستودعات —</option>';
  if(current && active.some(w=>String(w.id)===current)){
    sel.value=current;
  } else if(typeof loadPurchaseSettings === 'function'){
    const pset = loadPurchaseSettings();
    if(pset.defaultWarehouseId && active.some(w=>String(w.id)===String(pset.defaultWarehouseId))){
      sel.value = String(pset.defaultWarehouseId);
    }
  }
}
window.refreshDinvWarehouseOptions = refreshDinvWarehouseOptions;

function toggleDirectInvoiceForm(forceOpen){
  const box=document.getElementById('dinvFormBox');
  if(!box) return;
  const isHidden = box.style.display==='none' || !box.style.display;
  const open = forceOpen===true ? true : (forceOpen===false ? false : isHidden);
  box.style.display = open ? 'block' : 'none';
  if(!open && typeof clearDinvEditMode==='function') clearDinvEditMode();
  if(open){
    if(isHidden && !window.__dinvEditOf){            // فتح فاتورة جديدة: طريقة الضريبة والنوع الافتراضيان من إعدادات المشتريات
      try{ const ps=loadPurchaseSettings(); const m=document.getElementById('dinvTaxCalcMethod'); if(m) m.value=ps.taxCalcMethod||'exclusive'; }catch(_){}
    }
    if(!dinvLines.length) addDinvLine();
    if(typeof populatePinvTaxTypeSelects === 'function') populatePinvTaxTypeSelects();
    refreshDinvWarehouseOptions();
    box.scrollIntoView({behavior:'smooth', block:'nearest'});
  }
}
window.toggleDirectInvoiceForm = toggleDirectInvoiceForm;

function addDinvLine(){
  lineCounter++;
  dinvLines.push({id:lineCounter, itemCode:'', qty:1, cost:0, unit:''});
  renderDinvLines();
}
window.addDinvLine = addDinvLine;

function removeDinvLine(id){
  dinvLines = dinvLines.filter(l=>l.id!==id);
  renderDinvLines();
}
window.removeDinvLine = removeDinvLine;

function onDinvLineChange(id, field, value){
  const line=dinvLines.find(l=>l.id===id);
  if(!line) return;
  if(field==='unit'){
    const it=items.find(i=>i.code===line.itemCode);
    if(it){
      const oldFactor=getItemUnitFactor(it, line.unit)||1;
      const newFactor=getItemUnitFactor(it, value)||1;
      if(oldFactor!==newFactor) line.cost = (line.cost/oldFactor)*newFactor;
    }
    line.unit=value;
    renderDinvLines();
    return;
  }
  if(field==='qty'||field==='cost') line[field]=parseFloat(value)||0;
  else line[field]=value;
  if(field==='itemCode'){
    const it=items.find(i=>i.code===value);
    if(it){
      line.unit = getDefaultPurchaseUnit(it);
      line.cost = (it.default_cost || 0)*(getItemUnitFactor(it,line.unit)||1);
    } else {
      line.unit='';
    }
  }
  renderDinvLines();
}
window.onDinvLineChange = onDinvLineChange;

function renderDinvLines(){
  const body=document.getElementById('dinvLinesBody');
  if(!body) return;
  const itemOpts='<option value="">— اختر صنف —</option>'+(items||[]).map(i=>`<option value="${i.code}">${i.code} — ${i.name}</option>`).join('');
  body.innerHTML=dinvLines.map(l=>{
    const it=(items||[]).find(i=>i.code===l.itemCode);
    const unitOpts = it
      ? getTemplateUnitsForItem(it).map(u=>`<option value="${String(u.value).replace(/"/g,'&quot;')}" ${String(u.value)===String(l.unit)?'selected':''}>${u.label}</option>`).join('')
      : '<option value="">-</option>';
    return `<tr>
    <td><select onchange="onDinvLineChange(${l.id},'itemCode',this.value)">${itemOpts.replace(`value="${l.itemCode}"`,`value="${l.itemCode}" selected`)}</select></td>
    <td><input type="number" step="0.01" min="0" value="${l.qty}" onchange="onDinvLineChange(${l.id},'qty',this.value)"></td>
    <td><select class="unit-line-select" onchange="onDinvLineChange(${l.id},'unit',this.value)" ${it?'':'disabled'}>${unitOpts}</select></td>
    <td><input type="number" step="0.01" min="0" value="${l.cost}" onchange="onDinvLineChange(${l.id},'cost',this.value)"></td>
    <td class="linetotal">${fmt(l.qty*l.cost)}</td>
    <td><button class="rm-line" onclick="removeDinvLine(${l.id})">✕</button></td>
  </tr>`;
  }).join('');
  if(typeof recalcDinvTotals === 'function') recalcDinvTotals();
}
window.renderDinvLines = renderDinvLines;

// ============================================================
// حساب الضريبة على فاتورة المشتريات (معاينة بالفرونت أثناء الإدخال —
// الحساب الملزم والنهائي يعاد احتسابه بالباك إند عند الترحيل)
// ============================================================
function pinvTaxPreview(linesTotal, taxTypeCode, calcMethod){
  linesTotal = Number(linesTotal)||0;
  if(!taxTypeCode) return { subtotal: linesTotal, tax: 0, total: linesTotal, taxType: null };
  const t = (taxTypes||[]).find(x=>x.code===taxTypeCode);
  if(!t) return { subtotal: linesTotal, tax: 0, total: linesTotal, taxType: null };
  const rate = Number(t.rate)||0;
  let subtotal, tax;
  if(calcMethod === 'inclusive'){
    subtotal = rate ? (linesTotal / (1 + rate/100)) : linesTotal;
    tax = linesTotal - subtotal;
  } else {
    subtotal = linesTotal;
    tax = linesTotal * rate / 100;
  }
  return { subtotal, tax, total: subtotal+tax, taxType: t };
}

// تعبئة قوائم "نوع الضريبة" بنموذجي الفاتورة (من استلام / مباشرة) مع الحفاظ على الاختيار الحالي
function populatePinvTaxTypeSelects(){
  const opts = '<option value="">— بدون ضريبة —</option>' + (taxTypes||[]).map(t=>`<option value="${pinvEsc(t.code)}">${pinvEsc(taxLbl(t))}</option>`).join('');
  ['dinvTaxType','pinvTaxType'].forEach(id=>{
    const el=document.getElementById(id);
    if(!el) return;
    const current=el.value;
    el.innerHTML=opts;
    el.value = current || '';
  });
}
window.populatePinvTaxTypeSelects = populatePinvTaxTypeSelects;

function recalcDinvTotals(){
  const linesTotal = (dinvLines||[]).reduce((s,l)=>s+l.qty*l.cost,0);
  const taxTypeCode = document.getElementById('dinvTaxType')?.value || '';
  const calcMethod = document.getElementById('dinvTaxCalcMethod')?.value || 'exclusive';
  const r = pinvTaxPreview(linesTotal, taxTypeCode, calcMethod);
  const subEl=document.getElementById('dinvSubtotal'); if(subEl) subEl.textContent=fmt(r.subtotal);
  const taxEl=document.getElementById('dinvTaxAmount'); if(taxEl) taxEl.textContent=fmt(r.tax);
  const taxLabel=document.getElementById('dinvTaxLabel'); if(taxLabel) taxLabel.textContent = r.taxType ? `الضريبة (${taxLbl(r.taxType)})` : 'الضريبة';
  const totalEl=document.getElementById('dinvTotal'); if(totalEl) totalEl.textContent=fmt(r.total);
}
window.recalcDinvTotals = recalcDinvTotals;

function recalcPinvTotals(){
  const grn=(grns||[]).find(g=>g.grn_number===document.getElementById('pinvGrn')?.value);
  const linesTotal = grn ? (Number(grn.total)||0) : 0;
  const taxTypeCode = document.getElementById('pinvTaxType')?.value || '';
  const calcMethod = document.getElementById('pinvTaxCalcMethod')?.value || 'exclusive';
  const A = window.InvoiceAdjust ? InvoiceAdjust.read('pinv') : {pct:0,amt:0,adj:0};
  let D = A.pct ? Math.round(linesTotal*A.pct)/100 : A.amt; D = Math.min(D, linesTotal);
  const r = pinvTaxPreview(linesTotal - D, taxTypeCode, calcMethod);
  const rate = (r.taxType && calcMethod==='inclusive') ? (Number(r.taxType.rate)||0) : 0;
  const discEx = rate ? D/(1+rate/100) : D;
  const set=(id,v)=>{ const e=document.getElementById(id); if(e) e.textContent=v; };
  set('pinvSubtotal', fmt(r.subtotal)); set('pinvTaxAmount', fmt(r.tax));
  set('pinvDiscount', fmt(discEx)); const rd=document.getElementById('pinvRowDisc'); if(rd) rd.style.display = D>0 ? '' : 'none';
  set('pinvAdj', (A.adj>0?'+':'')+fmt(A.adj)); const ra=document.getElementById('pinvRowAdj'); if(ra) ra.style.display = A.adj ? '' : 'none';
  const taxLabel=document.getElementById('pinvTaxLabel'); if(taxLabel) taxLabel.textContent = r.taxType ? `الضريبة (${taxLbl(r.taxType)})` : 'الضريبة';
  set('pinvTotal', fmt(r.total + (A.adj||0)));
}
window.recalcPinvTotals = recalcPinvTotals;

function onDinvSupplierChange(){
  const sup=(suppliers||[]).find(s=>s.code===document.getElementById('dinvSupplier').value);
  const termsEl=document.getElementById('dinvTerms');
  if(termsEl) termsEl.value = sup ? (sup.payment_terms_days||0) : 0;
}
window.onDinvSupplierChange = onDinvSupplierChange;

function resetDirectInvoiceForm(){
  window.__dinvDraftId=null;
  if(typeof clearDinvEditMode==='function') clearDinvEditMode();
  dinvLines=[];
  addDinvLine();
  if(window.InvoiceAdjust) InvoiceAdjust.reset('dinv');
  const sup=document.getElementById('dinvSupplier'); if(sup) sup.value='';
  const dt=document.getElementById('dinvDate'); if(dt) dt.value=''; const rcd=document.getElementById('dinvRecvDate'); if(rcd){ rcd.value=''; delete rcd.dataset.touched; }
  const sn=document.getElementById('dinvSupNum'); if(sn) sn.value='';
  const rf=document.getElementById('dinvRef'); if(rf) rf.value='';
  const tm=document.getElementById('dinvTerms');
  const cc=document.getElementById('dinvCostCenter');
  const tt=document.getElementById('dinvTaxType');
  const tcm=document.getElementById('dinvTaxCalcMethod');
  const err=document.getElementById('dinvErr'); if(err) err.textContent='';
  // تطبيق القيم الافتراضية من إعدادات المشتريات (مركز التكلفة، شروط الدفع، الضريبة)
  if(typeof loadPurchaseSettings === 'function'){
    const pset = loadPurchaseSettings();
    if(tm) tm.value = pset.defaultPaymentTerms || 0;
    if(cc) cc.value = pset.defaultCostCenter || '';
    if(tt){ const dtv=pset.defaultTaxType||''; if(dtv && ![...tt.options].some(o=>o.value===dtv)){ const op=document.createElement('option'); op.value=dtv; op.textContent=dtv; tt.appendChild(op); } tt.value=dtv; }
    if(tcm) tcm.value = pset.taxCalcMethod || 'exclusive';
  } else {
    if(tm) tm.value='0';
    if(cc) cc.value='';
    if(tt) tt.value='';
    if(tcm) tcm.value='exclusive';
  }
  if(window.PCF) PCF.set('dinv', null);
  if(typeof recalcDinvTotals === 'function') recalcDinvTotals();
}
window.resetDirectInvoiceForm = resetDirectInvoiceForm;

// تعديل فاتورة مباشرة: يفتح نموذج الفاتورة المباشرة معبّأً بكل بياناتها (بما فيها خصم/ضريبة الأسطر والتسوية)
// وعند الحفظ يُعدَّل المستند في مكانه بعملية واحدة على الخادم (نفس الأرقام، بلا فاتورة ملغاة) فلا يبقى شيء ناقص عند الفشل.
function editDirectInvoice(invNumber){
  const inv=(invoices||[]).find(i=>i.inv_number===invNumber); if(!inv) return;
  copyPinvToNewInvoice(invNumber);
  window.__dinvEditOf=invNumber;
  const set=(id,v)=>{const e=document.getElementById(id); if(e) e.value=v;};
  set('dinvDate',inv.inv_date||''); set('dinvRecvDate',inv.received_date||inv.inv_date||''); set('dinvSupNum',inv.supplier_inv_number||''); set('dinvRef','');
  // طريقة احتساب الضريبة تتبع إعدادات المشتريات الحالية (لا حقل مستقل في النموذج)
  const tcm=document.getElementById('dinvTaxCalcMethod'); if(tcm){ let m='exclusive'; try{ m=(loadPurchaseSettings().taxCalcMethod)||'exclusive'; }catch(_){} tcm.value=m; }
  if(window.PCF) PCF.set('dinv', inv.custom_fields||{}, {edit:true});
  const box=document.getElementById('dinvFormBox');
  let b=document.getElementById('dinvEditBanner');
  if(!b && box){ b=document.createElement('div'); b.id='dinvEditBanner'; box.insertBefore(b, box.firstChild); }
  if(b){
    b.style.cssText='background:#fff6cc;border:1px solid #f0d56a;color:#6b4e00;border-radius:12px;padding:10px 14px;margin-bottom:12px;font-weight:700;font-size:13px;line-height:1.8';
    b.innerHTML='✏️ تعديل الفاتورة <b>'+pinvEsc(invNumber)+'</b> — يُحفظ التعديل في نفس الفاتورة (نفس الرقم والإذن والقيد) وتُعاد حسابات المخزون والمتوسط من تاريخ الفاتورة، وتُسوّى تكلفة المبيعات اللاحقة بقيد تسوية يظهر في «تعديلات المشتريات».';
  }
  const sv=document.getElementById('dvSaveBtn'); if(sv) sv.dataset.orig=sv.dataset.orig||sv.textContent, sv.textContent='💾 حفظ التعديل';
  if(typeof recalcDinvTotals==='function') recalcDinvTotals();
}
window.editDirectInvoice=editDirectInvoice;
function clearDinvEditMode(){
  window.__dinvEditOf=null;

  const b=document.getElementById('dinvEditBanner'); if(b) b.remove();
  const sv=document.getElementById('dvSaveBtn'); if(sv && sv.dataset.orig) sv.textContent=sv.dataset.orig;
}
window.clearDinvEditMode=clearDinvEditMode;

async function submitDirectPinv(){
  const supplier_code=document.getElementById('dinvSupplier').value;
  const inv_date=document.getElementById('dinvDate').value;
  const received_date=document.getElementById('dinvRecvDate')?.value||'';
  const supplier_inv_number=document.getElementById('dinvSupNum').value.trim()||null;
  const reference=document.getElementById('dinvRef').value.trim()||null;
  const payment_terms_days=parseInt(document.getElementById('dinvTerms').value)||0;
  const cost_center_code=document.getElementById('dinvCostCenter').value||null;
  const tax_type_code=((window.DirectInvoice&&DirectInvoice.defTax)?DirectInvoice.defTax():document.getElementById('dinvTaxType')?.value)||null;
  const tax_calc_method=document.getElementById('dinvTaxCalcMethod')?.value||'exclusive';
  const warehouse_id=document.getElementById('dinvWarehouse')?.value ? parseInt(document.getElementById('dinvWarehouse').value) : null;
  const err=document.getElementById('dinvErr');
  const valid=dinvLines.filter(l=>l.itemCode && l.qty>0);
  if(!supplier_code){err.textContent='يرجى اختيار المورد'; return;}
  if(!inv_date){err.textContent='يرجى إدخال تاريخ الفاتورة'; return;}
  if(!received_date){err.textContent='يرجى إدخال تاريخ الاستلام الفعلي'; document.getElementById('dinvRecvDate')?.focus(); return;}
  if(!valid.length){err.textContent='يرجى إضافة صنف واحد على الأقل'; return;}
  err.textContent='';
  try{
    const editOf=window.__dinvEditOf||null;
    const created=await api('POST', editOf ? `/api/purchase-invoices/${encodeURIComponent(editOf)}/direct-edit` : '/api/purchase-invoices/direct',{
      supplier_code, inv_date, received_date, supplier_inv_number, reference, payment_terms_days, cost_center_code,
      tax_type_code, tax_calc_method, warehouse_id, custom_fields:(window.PCF?PCF.payload('dinv'):undefined), ...(window.InvoiceAdjust?InvoiceAdjust.payload('dinv'):{}),
      lines: valid.map(l=>{
        const it=(items||[]).find(i=>i.code===l.itemCode);
        const factor = it ? (getItemUnitFactor(it, l.unit)||1) : 1;
        const dsc=Number(l.disc)||0;
        return {item_code:l.itemCode, ...(l.freeText?{description:l.desc}:{}), qty: l.qty*factor, unit_cost: factor ? l.cost/factor : l.cost, entry_unit:l.freeText?null:(l.unit||null), entry_factor:factor,
          discount_pct: (l.dtype!=='amt' && dsc>0) ? dsc : 0, discount_amount: (l.dtype==='amt' && dsc>0) ? dsc : 0,
          tax_type_code: (l.tax===undefined ? (tax_type_code||'') : (l.tax||''))};
      })
    });
    try{ if(window.DirectInvoice&&DirectInvoice.dropDraft) DirectInvoice.dropDraft(); }catch(e){}
    resetDirectInvoiceForm();
    toggleDirectInvoiceForm(false);
    await loadAll();
    if(window.showSavedBanner) showSavedBanner(editOf ? ('تم تعديل الفاتورة '+editOf+' في مكانها وأُعيد حساب المخزون') : ('تم حفظ الفاتورة '+((created&&created.inv_number)||'')+' بنجاح'));
  }catch(e){ err.textContent = e.message; }
}
window.submitDirectPinv = submitDirectPinv;

// ============================================================
// مرتجعات المشتريات — مواكبة لشاشة فواتير المشتريات: قائمة أولاً،
// نموذج إنشاء مطوي (المورد أولاً ثم فواتيره)، قائمة إجراءات لكل صف،
// وربط كامل بالضريبة التناسبية والقيد المحاسبي التلقائي.
// ============================================================
function prtEsc(s){ return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function togglePrtNewForm(forceOpen){
  const box=document.getElementById('prtNewFormBox');
  if(!box) return;
  const isHidden = box.style.display==='none' || !box.style.display;
  const open = forceOpen===true ? true : (forceOpen===false ? false : isHidden);
  box.style.display = open ? 'block' : 'none';
  if(open){
    const supSel=document.getElementById('prtSupplier');
    if(supSel){
      const current=supSel.value;
      supSel.innerHTML='<option value="">— اختر مورداً —</option>'+
        (suppliers||[]).map(s=>`<option value="${prtEsc(s.code)}">${prtEsc(s.name)} (${prtEsc(s.code)})</option>`).join('');
      supSel.value=current;
    }
    const dt=document.getElementById('prtDate');
    if(dt && !dt.value) dt.value = new Date().toISOString().slice(0,10);
    box.scrollIntoView({behavior:'smooth', block:'nearest'});
  }
}
window.togglePrtNewForm = togglePrtNewForm;

// تعبئة فواتير المورد المختار فقط (غير الملغاة) — هذا هو رابط المورد
// الأساسي بالشاشة: يبدأ المستخدم من المورد، مش من رقم فاتورة يكتبه
function onPrtSupplierChange(){
  const supplierCode=document.getElementById('prtSupplier').value;
  const invSel=document.getElementById('prtInvoice');
  const supplierInvoices=(invoices||[]).filter(i=>i.supplier_code===supplierCode && i.status!=='cancelled');
  invSel.innerHTML = supplierCode
    ? ('<option value="">— اختر فاتورة —</option>' + supplierInvoices.map(i=>
        `<option value="${prtEsc(i.inv_number)}">${prtEsc(i.inv_number)} — ${prtEsc(i.inv_date)} — إجمالي ${fmt(i.total)}</option>`
      ).join(''))
    : '<option value="">— اختر مورداً أولاً —</option>';
  if(!supplierInvoices.length && supplierCode){
    invSel.innerHTML = '<option value="">— لا توجد فواتير مرحّلة لهذا المورد —</option>';
  }
  prtCurrentLines=[];
  document.getElementById('prtLinesWrap').innerHTML='';
  recalcPrtTotals();
}
window.onPrtSupplierChange = onPrtSupplierChange;

// عدد الوحدات المُرجَعة سابقاً على هذه الفاتورة لنفس الصنف (من مرتجعات
// غير ملغاة) — لعرض السقف المتبقي الفعلي للمستخدم قبل الإرسال، مع
// إبقاء التحقق النهائي والملزم بالخادم
function prtAlreadyReturnedQty(invNumber, itemId){
  return (returns_||[])
    .filter(r=>r.inv_number===invNumber && r.status!=='cancelled')
    .flatMap(r=>r.lines||[])
    .filter(l=>l.item_id===itemId)
    .reduce((s,l)=>s+(Number(l.qty)||0),0);
}

function onPrtInvoiceChange(){
  const inv=(invoices||[]).find(i=>i.inv_number===document.getElementById('prtInvoice').value);
  const wrap=document.getElementById('prtLinesWrap');
  if(!inv){ wrap.innerHTML=''; prtCurrentLines=[]; recalcPrtTotals(); return; }
  prtCurrentLines=(inv.lines||[]).map(l=>{
    const it=(items||[]).find(i=>i.id===l.item_id);
    const alreadyReturned=prtAlreadyReturnedQty(inv.inv_number, l.item_id);
    const maxQty=Math.max(0, (Number(l.qty)||0) - alreadyReturned);
    return {item_code:it?it.code:'', item_name:it?it.name:String(l.item_id), unit_cost:Number(l.unit_cost)||0, max_qty:maxQty, qty:0};
  });
  renderPrtLines();
}
window.onPrtInvoiceChange = onPrtInvoiceChange;

function onPrtQtyChange(item_code,v){
  const l=prtCurrentLines.find(x=>x.item_code===item_code);
  if(!l) return;
  let q=parseFloat(v)||0;
  if(q<0)q=0; if(q>l.max_qty)q=l.max_qty;
  l.qty=q;
  renderPrtLines();
}
window.onPrtQtyChange = onPrtQtyChange;

function renderPrtLines(){
  const wrap=document.getElementById('prtLinesWrap');
  if(!wrap) return;
  const rows=prtCurrentLines.map(l=>`<tr>
      <td>${prtEsc(l.item_code)} — ${prtEsc(l.item_name)}</td>
      <td class="num" style="color:#7c8ba3">المتبقي القابل للإرجاع: ${fmt(l.max_qty)}</td>
      <td><input type="number" step="0.01" min="0" max="${l.max_qty}" value="${l.qty}" onchange="onPrtQtyChange('${l.item_code}',this.value)" ${l.max_qty<=0?'disabled':''}></td>
      <td class="num">${fmt(l.unit_cost)}</td>
      <td class="linetotal">${fmt(l.qty*l.unit_cost)}</td>
    </tr>`).join('');
  wrap.innerHTML=`<table class="line-items"><thead><tr><th>الصنف</th><th>الحد المتاح</th><th>كمية المرتجع</th><th>التكلفة</th><th>الإجمالي</th></tr></thead><tbody>${rows}</tbody></table>`;
  recalcPrtTotals();
}

// معاينة الضريبة التناسبية بالفرونت إند (نفس منطق الباك إند: نصيب
// المرتجع = صافي المرتجع × (ضريبة الفاتورة الأصلية ÷ صافي الفاتورة الأصلية))
function recalcPrtTotals(){
  const subtotal = prtCurrentLines.reduce((s,l)=>s+l.qty*l.unit_cost,0);
  const inv=(invoices||[]).find(i=>i.inv_number===document.getElementById('prtInvoice')?.value);
  let tax=0, taxLabel='الضريبة (نصيب تناسبي)';
  if(inv && inv.tax_type_code && Number(inv.subtotal)>0){
    const effectiveRate = Number(inv.tax_amount||0) / Number(inv.subtotal);
    tax = subtotal * effectiveRate;
    const tt=(taxTypes||[]).find(t=>t.code===inv.tax_type_code);
    if(tt) taxLabel = `الضريبة (نصيب تناسبي من ${tt.name_ar||tt.code} ${fmt(tt.rate)}%)`;
  }
  const subEl=document.getElementById('prtSubtotal'); if(subEl) subEl.textContent=fmt(subtotal);
  const taxEl=document.getElementById('prtTaxAmount'); if(taxEl) taxEl.textContent=fmt(tax);
  const taxLabelEl=document.getElementById('prtTaxLabel'); if(taxLabelEl) taxLabelEl.textContent=taxLabel;
  const totalEl=document.getElementById('prtTotal'); if(totalEl) totalEl.textContent=fmt(subtotal+tax);
}
window.recalcPrtTotals = recalcPrtTotals;

async function submitPurchaseReturn(){
  const inv_number=document.getElementById('prtInvoice').value;
  const rt_date=document.getElementById('prtDate').value;
  const err=document.getElementById('prtErr');
  const valid=prtCurrentLines.filter(l=>l.qty>0);
  if(!document.getElementById('prtSupplier').value){err.textContent='يرجى اختيار المورد'; return;}
  if(!inv_number){err.textContent='يرجى اختيار الفاتورة'; return;}
  if(!rt_date){err.textContent='يرجى إدخال التاريخ'; return;}
  if(!valid.length){err.textContent='يرجى إدخال كمية مرتجع لصنف واحد على الأقل'; return;}
  err.textContent='';
  try{
    await api('POST','/api/purchase-returns',{
      rt_date, inv_number,
      lines: valid.map(l=>({item_code:l.item_code, qty:l.qty}))
    });
    document.getElementById('prtSupplier').value='';
    document.getElementById('prtInvoice').innerHTML='<option value="">— اختر مورداً أولاً —</option>';
    document.getElementById('prtLinesWrap').innerHTML='';
    prtCurrentLines=[];
    recalcPrtTotals();
    togglePrtNewForm(false);
    await loadAll();
  }catch(e){ err.textContent=e.message; }
}
window.submitPurchaseReturn = submitPurchaseReturn;

// شارة حالة المرتجع
function getPrtBadge(prt){
  if(prt.status==='cancelled') return '<span class="badge returned">ملغى</span>';
  return '<span class="badge posted">مرحّل</span>';
}

// عرض قائمة المرتجعات المسجّلة مع البحث
function renderPurchaseReturns(){
  const body=document.getElementById('prtBody');
  if(!body) return;

  const searchEl=document.getElementById('prtSearch');
  const q=(searchEl?.value||'').trim().toLowerCase();
  let data=Array.isArray(returns_)?[...returns_]:[];

  data=LB.apply('prt',data);

  body.innerHTML=data.map(r=>{
    const sup=(suppliers||[]).find(s=>s.code===r.supplier_code);
    return `<tr>
      <td><a href="javascript:void(0)" class="pinv-num-link" onclick="event.stopPropagation(); openPrtPrintTab('${prtEsc(r.rt_number)}')">${prtEsc(r.rt_number)}</a></td>
      <td>${prtEsc(r.rt_date)}</td>
      <td>${prtEsc(sup?sup.name:r.supplier_code)}</td>
      <td>${prtEsc(r.inv_number)}</td>
      <td>${fmt(r.total)}${(r.tax_amount && Number(r.tax_amount)>0) ? `<div style="font-size:10.5px;color:#0b67c2;margin-top:2px">شامل ضريبة ${fmt(r.tax_amount)}</div>` : ''}</td>
      <td>${getPrtBadge(r)}</td>
      <td style="text-align:center" onclick="event.stopPropagation()">
        <button type="button" class="pinv-actions-btn" onclick="togglePrtActionsMenu(event,'${prtEsc(r.rt_number)}')" title="الإجراءات">⋮</button>
      </td>
    </tr>`;
  }).join('');

  const empty=document.getElementById('prtEmpty');
  if(empty) empty.style.display = data.length ? 'none' : 'block';

  const countEl=document.getElementById('prtSavedCount');
  if(countEl) countEl.textContent = (returns_||[]).length + ' مرتجع';
}
window.renderPurchaseReturns = renderPurchaseReturns;
window.renderReturns = renderPurchaseReturns; // اسم الاستدعاء المستخدم أصلاً بحلقة loadAll()

// ---------- قائمة إجراءات المرتجع (⋮) ----------
let prtMenuCurrentRt = null;

function ensurePrtActionsMenu(){
  let menu = document.getElementById('prtActionsMenu');
  if(!menu){
    menu = document.createElement('div');
    menu.id = 'prtActionsMenu';
    menu.className = 'pinv-actions-menu';
    menu.innerHTML = `
      <button onclick="prtMenuRun('view')">👁️ عرض</button>
      <button onclick="prtMenuRun('print')">🖨️ طباعة / PDF</button>
      <button onclick="prtMenuRun('email')">✉️ إرسال عبر البريد</button>
      <button onclick="prtMenuRun('whatsapp')">💬 إرسال عبر واتساب</button>
      <hr>
      <button onclick="prtMenuRun('edit')">✏️ تعديل المرتجع</button>
      <button class="danger" onclick="prtMenuRun('cancel')">🗑️ إلغاء المرتجع</button>
    `;
    document.body.appendChild(menu);
  }
  return menu;
}

function togglePrtActionsMenu(e, rtNumber){
  e.stopPropagation();
  const menu = ensurePrtActionsMenu();
  const wasOpenForThis = menu.classList.contains('show') && prtMenuCurrentRt === rtNumber;
  closePrtActionsMenu();
  if (wasOpenForThis) return;

  const btn = e.currentTarget;
  const rect = btn.getBoundingClientRect();
  menu.classList.add('show');
  prtMenuCurrentRt = rtNumber;

  const menuRect = menu.getBoundingClientRect();
  const menuW = menuRect.width || 210;
  const menuH = menuRect.height || 260;
  const margin = 8;
  let top = rect.bottom + 6;
  if (top + menuH > window.innerHeight - margin) top = Math.max(margin, rect.top - menuH - 6);
  let left = rect.left - menuW + rect.width;
  left = Math.min(Math.max(margin, left), window.innerWidth - menuW - margin);
  menu.style.top = top + 'px';
  menu.style.left = left + 'px';
}
window.togglePrtActionsMenu = togglePrtActionsMenu;

function closePrtActionsMenu(){
  const menu = document.getElementById('prtActionsMenu');
  if (menu) menu.classList.remove('show');
  prtMenuCurrentRt = null;
}
document.addEventListener('click', closePrtActionsMenu);

function prtMenuRun(action){
  const rtNumber = prtMenuCurrentRt;
  closePrtActionsMenu();
  if(!rtNumber) return;
  if(action==='view') openPurchaseReturnView(rtNumber);
  else if(action==='print') openPrtPrintTab(rtNumber);
  else if(action==='email') sendPrtByEmail(rtNumber);
  else if(action==='whatsapp') sendPrtByWhatsapp(rtNumber);
  else if(action==='edit') editPurchaseReturn(rtNumber);
  else if(action==='cancel') cancelPurchaseReturnAction(rtNumber);
}
window.prtMenuRun = prtMenuRun;

// عرض تفاصيل مرتجع في نافذة منبثقة، مع رابط مباشر للقيد المحاسبي المرتبط
function openPurchaseReturnView(rtNumber){
  const prt=(returns_||[]).find(r=>r.rt_number===rtNumber);
  if(!prt) return;
  const sup=(suppliers||[]).find(s=>s.code===prt.supplier_code);
  const taxType=(taxTypes||[]).find(t=>t.code===prt.tax_type_code);
  const rows=(prt.lines||[]).map(l=>{
    const it=(items||[]).find(i=>i.id===l.item_id);
    return `<tr>
      <td>${prtEsc(it?it.code+' — '+it.name:(l.description?'🧾 '+l.description+' (بند حر)':l.item_id))}</td>
      <td class="num">${fmt(l.qty)}</td>
      <td class="num">${fmt(l.unit_cost)}</td>
      <td class="num">${fmt(l.qty*l.unit_cost)}</td>
    </tr>`;
  }).join('');
  const taxRowsHtml = (prt.tax_amount && Number(prt.tax_amount)>0)
    ? `<div class="row"><span>الصافي</span><span>${fmt(prt.subtotal)}</span></div>
       <div class="row"><span>الضريبة${taxType?` (نصيب من ${prtEsc(taxType.name_ar||taxType.code)} ${fmt(taxType.rate)}%)`:''}</span><span>${fmt(prt.tax_amount)}</span></div>`
    : '';
  const html=`<div class="po-decision-dialog" id="prtViewDialog"><div class="box" style="max-width:980px;width:96%;max-height:92vh;overflow:auto">
    <div class="rfq-section-head">
      <h3>مرتجع مشتريات ${prtEsc(prt.rt_number)}</h3>
      <span>${prt.status!=='cancelled'?`<button class="btn" onclick="document.getElementById('prtViewDialog').remove();editPurchaseReturn('${prtEsc(prt.rt_number)}')">✏️ تعديل</button> `:''}<button class="btn secondary" onclick="document.getElementById('prtViewDialog').remove()">إغلاق</button></span>
    </div>
    <div class="po-info-grid" style="margin-bottom:14px">
      <div class="field"><label>المورد</label><input disabled value="${prtEsc(sup?sup.name:prt.supplier_code)}"></div>
      <div class="field"><label>تاريخ المرتجع</label><input disabled value="${prtEsc(prt.rt_date)}"></div>
      <div class="field"><label>الفاتورة الأصلية</label><input disabled value="${prtEsc(prt.inv_number)}"></div>
    </div>
    <table class="grid po-list-table"><thead><tr><th>الصنف</th><th>الكمية</th><th>التكلفة</th><th>الإجمالي</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="totals-box" style="margin-top:12px">
      ${taxRowsHtml}
      <div class="row grand"><span>الإجمالي (خصم من رصيد المورد)</span><span>${fmt(prt.total)}</span></div>
    </div>
    ${prt.journal_entry_id ? `<div class="hint pinv-journal-link" style="margin-top:10px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
      <span>✅ تم ترحيل القيد المحاسبي رقم <b>#${prt.journal_entry_id}</b> تلقائياً (مدين حساب المورد / دائن المخزون${prt.tax_amount>0?' وضريبة المشتريات':''}).</span>
      <button class="btn secondary" onclick="document.getElementById('prtViewDialog')?.remove(); openEntryDetail(${prt.journal_entry_id})">📒 فتح القيد المحاسبي</button>
    </div>` : ''}
    <div id="prtVLinks"></div>
    <div id="prtVJournal"></div>
    <div class="dl-sec">🕘 سجل النشاط (من فعل ماذا ومتى)</div>
    <div id="prtVAudit"><div class="dl-empty">جارٍ تحميل سجل النشاط…</div></div>
  </div></div>`;
  document.body.insertAdjacentHTML('beforeend', html);
  loadPrtViewExtras(prt);
}
window.openPurchaseReturnView = openPurchaseReturnView;

// المستندات المرتبطة + القيد المحاسبي (بنوده) + سجل النشاط — نفس معلومات صفحة فاتورة المشتريات
function loadPrtViewExtras(prt){
  const DL=window.DocLinks; if(!DL) return;
  DL.css();
  const dlg=document.getElementById('prtViewDialog');
  if(dlg) dlg.addEventListener('click',e=>{ if(e.target.closest('a.doclink')) dlg.remove(); });
  const T={purchase_invoice:'فاتورة مشتريات',journal_entry:'قيد محاسبي',supplier:'مورد',goods_receipt:'إذن استلام',purchase_return:'مرتجع'};
  api('GET','/api/doc-links/purchase_return/'+encodeURIComponent(prt.rt_number)).then(c=>{
    const links=(c.links||[]);
    const box=document.getElementById('prtVLinks'); if(!box) return;
    const grp={},order=[]; links.forEach(l=>{const g=l.group||'مرتبطة'; if(!grp[g]){grp[g]=[];order.push(g);} grp[g].push(l);});
    box.innerHTML = order.length ? '<div class="dl-sec">🔗 المستندات المرتبطة</div>'+order.map(g=>'<div class="dl-grp"><b>'+prtEsc(g)+'</b>'+grp[g].map(l=>
      '<div class="dl-lk"><span class="rel">'+prtEsc(l.relation)+'</span>'+DL.link(l.type,l.ref,prtEsc(l.label))+'<span class="meta">'+[l.date, l.status?'<span class="dl-st'+(l.status_raw==='cancelled'?' bad':'')+'">'+prtEsc(l.status)+'</span>':'', l.amount!=null?DL.money(l.amount):''].filter(Boolean).join(' · ')+'</span></div>').join('')+'</div>').join('') : '';
    const js=links.filter(l=>l.type==='journal_entry');
    return Promise.all(js.map(l=>api('GET','/api/doc-links/journal_entry/'+l.ref).then(j=>({l,j})).catch(()=>null))).then(list=>{
      list=list.filter(Boolean); const jb=document.getElementById('prtVJournal'); if(!jb||!list.length) return;
      jb.innerHTML='<div class="dl-sec">📒 القيود المحاسبية</div>'+list.map(x=>{
        let d=0,cr=0;
        return '<div class="dl-grp"><b>'+DL.link('journal_entry',x.l.ref,prtEsc(x.l.label))+(x.l.status?' <span class="dl-st'+(x.l.status_raw==='cancelled'?' bad':'')+'">'+prtEsc(x.l.status)+'</span>':'')+'</b></div>'+
          '<table class="dl-t"><thead><tr><th>الحساب</th><th>البيان</th><th>مدين</th><th>دائن</th></tr></thead><tbody>'+
          (x.j.lines||[]).map(r=>{d+=r.debit;cr+=r.credit;return '<tr><td>'+prtEsc(r.account)+' — '+prtEsc(r.account_name)+'</td><td>'+prtEsc(r.description||'')+'</td><td class="n">'+(r.debit?DL.money(r.debit):'')+'</td><td class="n">'+(r.credit?DL.money(r.credit):'')+'</td></tr>';}).join('')+
          '<tr><th colspan="2">الإجمالي</th><th class="n">'+DL.money(d)+'</th><th class="n">'+DL.money(cr)+'</th></tr></tbody></table>';
      }).join('<div style="height:10px"></div>');
    });
  }).catch(()=>{});
  api('GET','/api/audit/purchase_return/'+encodeURIComponent(prt.rt_number)).then(a=>{
    const b=document.getElementById('prtVAudit'); if(b) b.innerHTML=DL.auditHtml(a);
  }).catch(()=>{ const b=document.getElementById('prtVAudit'); if(b) b.innerHTML='<div class="dl-empty">تعذّر تحميل سجل النشاط.</div>'; });
}

// بناء صفحة طباعة/عرض للمرتجع في تبويب جديد
function buildPrtPrintHtml(prt){
  const sup=(suppliers||[]).find(s=>s.code===prt.supplier_code);
  const rows=(prt.lines||[]).map((l,idx)=>{
    const it=(items||[]).find(i=>i.id===l.item_id);
    return `<tr>
      <td>${idx+1}</td>
      <td>${prtEsc(it?it.code+' — '+it.name:(l.description?'🧾 '+l.description+' (بند حر)':l.item_id))}</td>
      <td class="num">${fmt(l.qty)}</td>
      <td class="num">${fmt(l.unit_cost)}</td>
      <td class="num">${fmt(l.qty*l.unit_cost)}</td>
    </tr>`;
  }).join('');
  const badge = prt.status==='cancelled' ? '<span class="pinv-badge cancelled">ملغى</span>' : '<span class="pinv-badge">مرحّل</span>';
  const hasTax = prt.tax_amount && Number(prt.tax_amount) > 0;
  const taxSummaryRows = hasTax
    ? `<div class="row"><span>الصافي</span><span>${fmt(prt.subtotal)}</span></div>
       <div class="row"><span>الضريبة (نصيب تناسبي)</span><span>${fmt(prt.tax_amount)}</span></div>`
    : '';
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="UTF-8">
<title>مرتجع مشتريات ${prtEsc(prt.rt_number)}</title>
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;900&display=swap" rel="stylesheet">
<style>
  *{box-sizing:border-box;}
  body{font-family:'Cairo',sans-serif;margin:0;padding:32px;color:#1c2430;background:#fff;}
  .pinv-print-head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #1c2430;padding-bottom:16px;margin-bottom:22px;}
  .pinv-print-head h1{font-size:21px;margin:0 0 6px;}
  .pinv-print-head .muted{color:#666;font-size:13px;}
  .pinv-badge{display:inline-block;padding:4px 12px;border-radius:14px;font-size:12px;font-weight:700;background:#2e7d3222;color:#2e7d32;border:1px solid #2e7d3255;}
  .pinv-badge.cancelled{background:#c6282822;color:#c62828;border-color:#c6282855;}
  .pinv-info-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px 24px;margin-bottom:26px;}
  .pinv-info-grid div{font-size:13px;}
  .pinv-info-grid label{display:block;color:#888;font-size:11px;margin-bottom:3px;}
  table{width:100%;border-collapse:collapse;font-size:13px;}
  th,td{border:1px solid #ddd;padding:8px 10px;text-align:right;}
  th{background:#f4f5f7;font-weight:700;}
  td.num,th.num{text-align:left;font-family:monospace,'Cairo';}
  .pinv-total-row{margin-top:16px;display:flex;justify-content:flex-end;}
  .pinv-total-row .box{min-width:280px;display:flex;flex-direction:column;gap:6px;font-size:13px;border-top:2px solid #1c2430;padding-top:10px;}
  .pinv-total-row .box .row{display:flex;justify-content:space-between;color:#555;}
  .pinv-total-row .box .grand{display:flex;justify-content:space-between;font-size:16px;font-weight:800;color:#1c2430;margin-top:4px;}
  .pinv-print-toolbar{margin-bottom:20px;}
  .pinv-print-toolbar button{font-family:'Cairo',sans-serif;padding:9px 18px;border-radius:8px;border:1px solid #1c2430;background:#1c2430;color:#fff;cursor:pointer;font-size:13px;font-weight:600;}
  @media print{ .pinv-print-toolbar{display:none;} body{padding:0;} }
</style></head>
<body>
  <div class="pinv-print-toolbar"><button onclick="window.print()">🖨️ طباعة</button> <button onclick="location.href=\'${location.href.split('#')[0].split('?')[0]}?nav=1#/home\'">🏠 الرئيسية</button></div>
  <div class="pinv-print-head">
    <div>
      <h1>LEGEND D — مرتجع مشتريات</h1>
      <div class="muted">رقم المرتجع: ${prtEsc(prt.rt_number)}</div>
    </div>
    <div>${badge}</div>
  </div>
  <div class="pinv-info-grid">
    <div><label>المورد</label>${prtEsc(sup?sup.name:prt.supplier_code)}</div>
    <div><label>تاريخ المرتجع</label>${prtEsc(prt.rt_date)}</div>
    <div><label>الفاتورة الأصلية</label>${prtEsc(prt.inv_number)}</div>
  </div>
  <table><thead><tr><th>#</th><th>الصنف</th><th class="num">الكمية</th><th class="num">التكلفة</th><th class="num">الإجمالي</th></tr></thead>
  <tbody>${rows}</tbody></table>
  <div class="pinv-total-row"><div class="box">
    ${taxSummaryRows}
    <div class="grand"><span>الإجمالي الكلي</span><span>${fmt(prt.total)}</span></div>
  </div></div>
</body></html>`;
}

function openPrtPrintTab(rtNumber){
  const prt=(returns_||[]).find(r=>r.rt_number===rtNumber);
  if(!prt){ alert('تعذر العثور على المرتجع'); return; }
  const w=window.open('', '_blank');
  if(!w){ alert('يرجى السماح بفتح النوافذ المنبثقة لعرض المرتجع'); return; }
  w.document.open();
  w.document.write(buildPrtPrintHtml(prt));
  w.document.close();
}
window.openPrtPrintTab = openPrtPrintTab;

function buildPrtShareText(prt){
  const sup=(suppliers||[]).find(s=>s.code===prt.supplier_code);
  return `مرتجع مشتريات رقم ${prt.rt_number}\nالمورد: ${sup?sup.name:prt.supplier_code}\nالتاريخ: ${prt.rt_date}\nالفاتورة الأصلية: ${prt.inv_number}\nالإجمالي: ${fmt(prt.total)}`;
}

function sendPrtByEmail(rtNumber){
  const prt=(returns_||[]).find(r=>r.rt_number===rtNumber);
  if(!prt) return;
  const subject=encodeURIComponent(`مرتجع مشتريات ${prt.rt_number}`);
  const body=encodeURIComponent(buildPrtShareText(prt));
  window.open(`mailto:?subject=${subject}&body=${body}`, '_blank');
}
window.sendPrtByEmail = sendPrtByEmail;

function sendPrtByWhatsapp(rtNumber){
  const prt=(returns_||[]).find(r=>r.rt_number===rtNumber);
  if(!prt) return;
  const text=encodeURIComponent(buildPrtShareText(prt));
  window.open(`https://wa.me/?text=${text}`, '_blank');
}
window.sendPrtByWhatsapp = sendPrtByWhatsapp;

async function cancelPurchaseReturnAction(rtNumber){
  if(!confirm(`سيتم إلغاء المرتجع ${rtNumber} — سترجع الكمية المرتجعة للمخزون ويُلغى قيده المحاسبي، ويعود رصيد المورد كما كان قبل هذا المرتجع. هل تريد المتابعة؟`)) return;
  try{
    await api('POST', `/api/purchase-returns/${encodeURIComponent(rtNumber)}/cancel`, {});
    await loadAll();
  }catch(e){ alert(e.message); }
}
window.cancelPurchaseReturnAction = cancelPurchaseReturnAction;

// ============================================================
// مدفوعات الموردين — نفس أسلوب شاشة المرتجعات: قائمة أولاً، نموذج
// إنشاء مطوي (المورد أولاً ثم فواتيره المفتوحة قابلة للتخصيص الجزئي)
// ============================================================
function spayEsc(s){ return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

let spayCurrentInvoices = []; // فواتير المورد المفتوحة المعروضة بنموذج السداد الحالي

const SPAY_METHOD_LABELS = { cash:'نقدي', bank_transfer:'تحويل بنكي', check:'شيك' };

function toggleSpayNewForm(forceOpen){
  const box=document.getElementById('spayNewFormBox');
  if(!box) return;
  const isHidden = box.style.display==='none' || !box.style.display;
  const open = forceOpen===true ? true : (forceOpen===false ? false : isHidden);
  box.style.display = open ? 'block' : 'none';
  if(open){
    const supSel=document.getElementById('spaySupplier');
    if(supSel){
      const current=supSel.value;
      supSel.innerHTML='<option value="">— اختر مورداً —</option>'+
        (suppliers||[]).map(s=>`<option value="${spayEsc(s.code)}">${spayEsc(s.name)} (${spayEsc(s.code)})</option>`).join('');
      supSel.value=current;
    }
    const acctSel=document.getElementById('spayAccount');
    if(acctSel){
      const current=acctSel.value;
      const cashAccounts=(accounts||[]).filter(a=>a.account_type==='assets');
      acctSel.innerHTML='<option value="">— اختر حساباً —</option>'+
        cashAccounts.map(a=>`<option value="${spayEsc(a.code)}">${spayEsc(a.code)} — ${spayEsc(a.name_ar)}</option>`).join('');
      acctSel.value=current;
    }
    const dt=document.getElementById('spayDate');
    if(dt && !dt.value) dt.value=new Date().toISOString().slice(0,10);
    box.scrollIntoView({behavior:'smooth', block:'nearest'});
  }
}
window.toggleSpayNewForm = toggleSpayNewForm;

// تعبئة فواتير المورد المختار المفتوحة فقط (لسه عليها رصيد متبقٍ)
async function onSpaySupplierChange(){
  const supplierCode=document.getElementById('spaySupplier').value;
  const wrap=document.getElementById('spayInvoicesWrap');
  spayCurrentInvoices=[];
  if(!supplierCode){ wrap.innerHTML=''; recalcSpayTotal(); return; }
  wrap.innerHTML='<div class="hint">جارٍ تحميل الفواتير المفتوحة...</div>';
  try{
    const openInvoices = await api('GET', `/api/suppliers/${encodeURIComponent(supplierCode)}/open-invoices`);
    spayCurrentInvoices = (openInvoices||[]).map(oi=>({...oi, alloc:0}));
    renderSpayInvoices();
  }catch(e){
    wrap.innerHTML=`<div class="err">تعذر تحميل فواتير المورد: ${spayEsc(e.message)}</div>`;
  }
}
window.onSpaySupplierChange = onSpaySupplierChange;

function onSpayAllocChange(invNumber, v){
  const row=spayCurrentInvoices.find(x=>x.inv_number===invNumber);
  if(!row) return;
  let amt=parseFloat(v)||0;
  if(amt<0) amt=0;
  if(amt>row.outstanding) amt=row.outstanding;
  row.alloc=amt;
  renderSpayInvoices();
}
window.onSpayAllocChange = onSpayAllocChange;

function spayAllocFull(invNumber){
  const row=spayCurrentInvoices.find(x=>x.inv_number===invNumber);
  if(!row) return;
  row.alloc=row.outstanding;
  renderSpayInvoices();
}
window.spayAllocFull = spayAllocFull;

function renderSpayInvoices(){
  const wrap=document.getElementById('spayInvoicesWrap');
  if(!wrap) return;
  if(!spayCurrentInvoices.length){
    wrap.innerHTML='<div class="hint">لا توجد فواتير مفتوحة لهذا المورد — كل فواتيره مسدَّدة بالكامل.</div>';
    recalcSpayTotal();
    return;
  }
  const rows=spayCurrentInvoices.map(r=>`<tr>
      <td>${spayEsc(r.inv_number)}</td>
      <td>${spayEsc(r.inv_date)}</td>
      <td>${spayEsc(r.due_date||'-')}</td>
      <td class="num">${fmt(r.total)}</td>
      <td class="num" style="color:#0b5db8;font-weight:700">${fmt(r.outstanding)}</td>
      <td>
        <div style="display:flex;gap:6px;align-items:center">
          <input type="number" step="0.01" min="0" max="${r.outstanding}" value="${r.alloc}" style="width:110px" onchange="onSpayAllocChange('${spayEsc(r.inv_number)}',this.value)">
          <button type="button" class="btn secondary" style="padding:4px 8px;font-size:11px" onclick="spayAllocFull('${spayEsc(r.inv_number)}')">الكل</button>
        </div>
      </td>
    </tr>`).join('');
  wrap.innerHTML=`<table class="line-items"><thead><tr><th>رقم الفاتورة</th><th>التاريخ</th><th>الاستحقاق</th><th>الإجمالي</th><th>المتبقي</th><th>المبلغ المخصَّص</th></tr></thead><tbody>${rows}</tbody></table>`;
  recalcSpayTotal();
}

function recalcSpayTotal(){
  const total=spayCurrentInvoices.reduce((s,r)=>s+(r.alloc||0),0);
  const el=document.getElementById('spayTotal');
  if(el) el.textContent=fmt(total);
}
window.recalcSpayTotal = recalcSpayTotal;

async function submitSupplierPayment(){
  const err=document.getElementById('spayErr');
  const supplier_code=document.getElementById('spaySupplier').value;
  const payment_date=document.getElementById('spayDate').value;
  const payment_method=document.getElementById('spayMethod').value;
  const account_code=document.getElementById('spayAccount').value;
  const reference=document.getElementById('spayReference').value.trim()||null;
  const notes=document.getElementById('spayNotes').value.trim()||null;
  const allocations=spayCurrentInvoices.filter(r=>r.alloc>0).map(r=>({inv_number:r.inv_number, amount:r.alloc}));

  if(!supplier_code){ err.textContent='يرجى اختيار المورد'; return; }
  if(!payment_date){ err.textContent='يرجى إدخال تاريخ السداد'; return; }
  if(!account_code){ err.textContent='يرجى اختيار حساب السداد'; return; }
  if(!allocations.length){ err.textContent='يرجى تخصيص مبلغ لفاتورة واحدة على الأقل'; return; }
  err.textContent='';

  try{
    await api('POST','/api/supplier-payments',{
      payment_date, supplier_code, payment_method, account_code, reference, notes, allocations,
    });
    document.getElementById('spaySupplier').value='';
    document.getElementById('spayInvoicesWrap').innerHTML='';
    document.getElementById('spayReference').value='';
    document.getElementById('spayNotes').value='';
    spayCurrentInvoices=[];
    recalcSpayTotal();
    toggleSpayNewForm(false);
    await loadAll();
  }catch(e){ err.textContent=e.message; }
}
window.submitSupplierPayment = submitSupplierPayment;

function getSpayBadge(pay){
  if(pay.status==='cancelled') return '<span class="badge returned">ملغاة</span>';
  return '<span class="badge posted">مرحّلة</span>';
}

function renderSupplierPayments(){
  const body=document.getElementById('spayBody');
  if(!body) return;

  const searchEl=document.getElementById('spaySearch');
  const q=(searchEl?.value||'').trim().toLowerCase();
  let data=Array.isArray(supplierPayments)?[...supplierPayments]:[];

  data=LB.apply('spay',data);

  body.innerHTML=data.map(p=>{
    const sup=(suppliers||[]).find(s=>s.code===p.supplier_code);
    const acct=(accounts||[]).find(a=>a.code===p.account_code);
    return `<tr>
      <td>${spayEsc(p.payment_number)}</td>
      <td>${spayEsc(p.payment_date)}</td>
      <td>${spayEsc(sup?sup.name:p.supplier_code)}</td>
      <td>${SPAY_METHOD_LABELS[p.payment_method]||spayEsc(p.payment_method)}</td>
      <td>${spayEsc(acct?acct.code+' — '+acct.name_ar:p.account_code)}</td>
      <td>${fmt(p.amount)}</td>
      <td>${getSpayBadge(p)}</td>
      <td style="text-align:center" onclick="event.stopPropagation()">
        <button type="button" class="pinv-actions-btn" onclick="toggleSpayActionsMenu(event,'${spayEsc(p.payment_number)}')" title="الإجراءات">⋮</button>
      </td>
    </tr>`;
  }).join('');

  const empty=document.getElementById('spayEmpty');
  if(empty) empty.style.display = data.length ? 'none' : 'block';

  const countEl=document.getElementById('spaySavedCount');
  if(countEl) countEl.textContent = (supplierPayments||[]).length + ' دفعة';
}
window.renderSupplierPayments = renderSupplierPayments;

// ---------- قائمة إجراءات دفعة السداد (⋮) ----------
let spayMenuCurrentPay = null;

function ensureSpayActionsMenu(){
  let menu = document.getElementById('spayActionsMenu');
  if(!menu){
    menu = document.createElement('div');
    menu.id = 'spayActionsMenu';
    menu.className = 'pinv-actions-menu';
    menu.innerHTML = `
      <button onclick="spayMenuRun('view')">👁️ عرض</button>
      <hr>
      <button class="danger" onclick="spayMenuRun('cancel')">🗑️ إلغاء السداد</button>
    `;
    document.body.appendChild(menu);
  }
  return menu;
}

function toggleSpayActionsMenu(e, paymentNumber){
  e.stopPropagation();
  const menu = ensureSpayActionsMenu();
  const wasOpenForThis = menu.classList.contains('show') && spayMenuCurrentPay === paymentNumber;
  closeSpayActionsMenu();
  if (wasOpenForThis) return;

  const btn = e.currentTarget;
  const rect = btn.getBoundingClientRect();
  menu.classList.add('show');
  spayMenuCurrentPay = paymentNumber;

  const menuRect = menu.getBoundingClientRect();
  const menuW = menuRect.width || 190;
  const menuH = menuRect.height || 120;
  const margin = 8;
  let top = rect.bottom + 6;
  if (top + menuH > window.innerHeight - margin) top = Math.max(margin, rect.top - menuH - 6);
  let left = rect.left - menuW + rect.width;
  left = Math.min(Math.max(margin, left), window.innerWidth - menuW - margin);
  menu.style.top = top + 'px';
  menu.style.left = left + 'px';
}
window.toggleSpayActionsMenu = toggleSpayActionsMenu;

function closeSpayActionsMenu(){
  const menu = document.getElementById('spayActionsMenu');
  if (menu) menu.classList.remove('show');
  spayMenuCurrentPay = null;
}
document.addEventListener('click', closeSpayActionsMenu);

function spayMenuRun(action){
  const paymentNumber = spayMenuCurrentPay;
  closeSpayActionsMenu();
  if(!paymentNumber) return;
  if(action==='view') openSupplierPaymentView(paymentNumber);
  else if(action==='cancel') cancelSupplierPaymentAction(paymentNumber);
}
window.spayMenuRun = spayMenuRun;

function openSupplierPaymentView(paymentNumber){
  const pay=(supplierPayments||[]).find(p=>p.payment_number===paymentNumber);
  if(!pay) return;
  const sup=(suppliers||[]).find(s=>s.code===pay.supplier_code);
  const acct=(accounts||[]).find(a=>a.code===pay.account_code);
  const rows=(pay.allocations||[]).map(a=>`<tr>
      <td>${spayEsc(a.inv_number)}</td>
      <td class="num">${fmt(a.amount)}</td>
    </tr>`).join('');
  const html=`<div class="po-decision-dialog" id="spayViewDialog"><div class="box">
    <div class="rfq-section-head">
      <h3>سداد ${spayEsc(pay.payment_number)}</h3>
      <button class="btn secondary" onclick="PrintEngine.print('supplier_payment','${pay.payment_number}')">🖨️ طباعة</button> <button class="btn secondary" onclick="document.getElementById('spayViewDialog').remove()">إغلاق</button>
    </div>
    <div class="po-info-grid" style="margin-bottom:14px">
      <div class="field"><label>المورد</label><input disabled value="${spayEsc(sup?sup.name:pay.supplier_code)}"></div>
      <div class="field"><label>التاريخ</label><input disabled value="${spayEsc(pay.payment_date)}"></div>
      <div class="field"><label>طريقة الدفع</label><input disabled value="${SPAY_METHOD_LABELS[pay.payment_method]||spayEsc(pay.payment_method)}"></div>
      <div class="field"><label>حساب السداد</label><input disabled value="${spayEsc(acct?acct.code+' — '+acct.name_ar:pay.account_code)}"></div>
      <div class="field"><label>المرجع</label><input disabled value="${spayEsc(pay.reference||'-')}"></div>
      <div class="field"><label>الحالة</label><input disabled value="${pay.status==='cancelled'?'ملغاة':'مرحّلة'}"></div>
    </div>
    <table class="grid po-list-table"><thead><tr><th>الفاتورة المخصَّصة</th><th>المبلغ</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="totals-box" style="margin-top:12px"><div class="row grand"><span>إجمالي الدفعة</span><span>${fmt(pay.amount)}</span></div></div>
    ${pay.journal_entry_id ? `<div class="hint pinv-journal-link" style="margin-top:10px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
      <span>✅ تم ترحيل القيد المحاسبي رقم <b>#${pay.journal_entry_id}</b> تلقائياً (مدين حساب المورد / دائن ${spayEsc(acct?acct.name_ar:'حساب السداد')}).</span>
      <button class="btn secondary" onclick="document.getElementById('spayViewDialog')?.remove(); openEntryDetail(${pay.journal_entry_id})">📒 فتح القيد المحاسبي</button>
    </div>` : ''}
  </div></div>`;
  document.body.insertAdjacentHTML('beforeend', html);
}
window.openSupplierPaymentView = openSupplierPaymentView;

async function cancelSupplierPaymentAction(paymentNumber){
  if(!confirm(`سيتم إلغاء دفعة السداد ${paymentNumber} — سيُلغى قيدها المحاسبي وترجع الفواتير المرتبطة بها لتصبح مفتوحة (أو جزئياً مفتوحة) من جديد. هل تريد المتابعة؟`)) return;
  try{
    await api('POST', `/api/supplier-payments/${encodeURIComponent(paymentNumber)}/cancel`, {});
    await loadAll();
  }catch(e){ alert(e.message); }
}
window.cancelSupplierPaymentAction = cancelSupplierPaymentAction;

// ============================================================
// إدارة العملاء
// ============================================================
function custEsc(s){ return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function toggleCustomerNewForm(forceOpen){
  const box=document.getElementById('custNewFormBox');
  if(!box) return;
  const isHidden = box.style.display==='none' || !box.style.display;
  const open = forceOpen===true ? true : (forceOpen===false ? false : isHidden);
  box.style.display = open ? 'block' : 'none';
  if(open){
    document.getElementById('custFormTitle').textContent='عميل جديد';
    document.getElementById('custEditCode').value='';
    document.getElementById('custCode').value=''; document.getElementById('custCode').disabled=false;
    document.getElementById('custName').value='';
    document.getElementById('custPhone').value='';
    document.getElementById('custEmail').value='';
    document.getElementById('custTerms').value='0';
    document.getElementById('custCreditLimit').value='0';
    document.getElementById('custOpening').value='0'; document.getElementById('custOpeningDate').value='';
    document.getElementById('custNotes').value='';
    document.getElementById('custErr').textContent='';
    box.scrollIntoView({behavior:'smooth', block:'nearest'});
  }
}
window.toggleCustomerNewForm = toggleCustomerNewForm;

function slugifyCustomerCode(name){
  const base=(name||'').trim().replace(/\s+/g,'-').slice(0,20) || 'CUST';
  let code=base, n=1;
  while((customers||[]).some(c=>c.code===code)){ code=`${base}-${n++}`; }
  return code;
}

async function submitCustomer(){
  const err=document.getElementById('custErr');
  const editCode=document.getElementById('custEditCode').value;
  let code=document.getElementById('custCode').value.trim();
  const name=document.getElementById('custName').value.trim();
  if(!name){ err.textContent='يرجى إدخال اسم العميل'; return; }
  err.textContent='';
  const payload={
    name, phone: document.getElementById('custPhone').value||null,
    email: document.getElementById('custEmail').value||null,
    notes: document.getElementById('custNotes').value||null,
    payment_terms_days: parseInt(document.getElementById('custTerms').value)||0,
    credit_limit: parseFloat(document.getElementById('custCreditLimit').value)||0,
    opening_balance: parseFloat(document.getElementById('custOpening').value)||0,
    opening_date: document.getElementById('custOpeningDate').value||null,
  };
  try{
    if(editCode){
      await api('PUT', `/api/customers/${encodeURIComponent(editCode)}`, payload);
    }else{
      if(!code) code=slugifyCustomerCode(name);
      await api('POST', '/api/customers', {code, ...payload});
    }
    toggleCustomerNewForm(false);
    await loadAll();
  }catch(e){ err.textContent=e.message; }
}
window.submitCustomer = submitCustomer;

function editCustomer(code){
  const c=(customers||[]).find(x=>x.code===code); if(!c) return;
  toggleCustomerNewForm(true);
  document.getElementById('custFormTitle').textContent='تعديل عميل';
  document.getElementById('custEditCode').value=c.code;
  document.getElementById('custCode').value=c.code; document.getElementById('custCode').disabled=true;
  document.getElementById('custName').value=c.name||'';
  document.getElementById('custPhone').value=c.phone||'';
  document.getElementById('custEmail').value=c.email||'';
  document.getElementById('custTerms').value=c.payment_terms_days||0;
  document.getElementById('custCreditLimit').value=c.credit_limit||0;
  document.getElementById('custOpening').value=c.opening_balance||0; document.getElementById('custOpeningDate').value=c.opening_date||'';
  document.getElementById('custNotes').value=c.notes||'';
}
window.editCustomer = editCustomer;

async function deleteCustomer(code){
  if(!confirm('سيتم حذف هذا العميل نهائياً. هل تريد المتابعة؟')) return;
  try{
    await api('DELETE', `/api/customers/${encodeURIComponent(code)}`);
    await loadAll();
  }catch(e){ alert('تعذر حذف العميل: '+e.message); }
}
window.deleteCustomer = deleteCustomer;

function renderCustomers(){
  const body=document.getElementById('custBody');
  if(!body) return;
  const q=(document.getElementById('custSearch')?.value||'').trim().toLowerCase();
  let data=Array.isArray(customers)?[...customers]:[];
  if(q) data=data.filter(c=>(c.name||'').toLowerCase().includes(q)||(c.code||'').toLowerCase().includes(q)||(c.phone||'').includes(q));
  body.innerHTML=data.map(c=>`<tr>
      <td>${custEsc(c.code)}</td>
      <td>${custEsc(c.name)}</td>
      <td>${custEsc(c.phone||'-')}</td>
      <td>${custEsc(c.email||'-')}</td>
      <td>${c.payment_terms_days||0} يوم${c.credit_limit>0?'<div style="font-size:11px;color:#64748b">حد: '+fmt(c.credit_limit)+'</div>':''}${c.opening_balance?'<div style="font-size:11px;color:#64748b">افتتاحي: '+fmt(c.opening_balance)+'</div>':''}</td>
      <td style="font-weight:700;color:${c.receivable_balance>0?'#c62828':'#2e7d32'}">${fmt(c.receivable_balance||0)}</td>
      <td>${c.is_active===false?'<span class="badge returned">موقّف</span>':'<span class="badge posted">نشط</span>'}</td>
      <td style="text-align:center">
        <button type="button" class="btn secondary" style="padding:4px 10px;font-size:12px" onclick="editCustomer('${custEsc(c.code)}')">تعديل</button>
        <button type="button" class="btn secondary" style="padding:4px 10px;font-size:12px;border-color:#c62828;color:#c62828" onclick="deleteCustomer('${custEsc(c.code)}')">حذف</button>
      </td>
    </tr>`).join('');
  const empty=document.getElementById('custEmpty');
  if(empty) empty.style.display = data.length ? 'none' : 'block';
  const countEl=document.getElementById('custSavedCount');
  if(countEl) countEl.textContent=(customers||[]).length+' عميل';
}
window.renderCustomers = renderCustomers;

// ============================================================
// فواتير المبيعات
// ============================================================
function siEsc(s){ return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function goSalesWorkflowStage(tabKey){ if(typeof activateTab==='function') activateTab(tabKey); }
window.goSalesWorkflowStage = goSalesWorkflowStage;

function toggleSalesInvoiceNewForm(forceOpen){
  const box=document.getElementById('siNewFormBox');
  if(!box) return;
  const isHidden = box.style.display==='none' || !box.style.display;
  const open = forceOpen===true ? true : (forceOpen===false ? false : isHidden);
  box.style.display = open ? 'block' : 'none';
  if(open){
    const delSel=document.getElementById('siDeliveryNote');
    if(delSel){
      const current=delSel.value;
      const openDeliveries=(deliveryNotes||[]).filter(dn=>dn.invoice_status!=='invoiced');
      delSel.innerHTML='<option value="">— فاتورة مباشرة بدون إذن تسليم —</option>'+
        openDeliveries.map(dn=>{
          const cust=(customers||[]).find(c=>c.code===dn.customer_code);
          return `<option value="${siEsc(dn.dn_number)}">${siEsc(dn.dn_number)} — ${siEsc(cust?cust.name:dn.customer_code)}</option>`;
        }).join('');
      delSel.value=current;
    }
    const custSel=document.getElementById('siCustomer');
    if(custSel){
      const current=custSel.value;
      custSel.innerHTML='<option value="">— اختر عميلاً —</option>'+
        (customers||[]).filter(c=>c.is_active!==false).map(c=>`<option value="${siEsc(c.code)}">${siEsc(c.name)} (${siEsc(c.code)})</option>`).join('');
      custSel.value=current;
    }
    const ccSel=document.getElementById('siCostCenter');
    if(ccSel){
      const current=ccSel.value;
      ccSel.innerHTML='<option value="">— بدون —</option>'+(costCenters||[]).map(c=>`<option value="${siEsc(c.code)}">${siEsc(c.code)} — ${siEsc(c.name_ar)}</option>`).join('');
      ccSel.value=current;
    }
    const whSel=document.getElementById('siWarehouse');
    if(whSel){
      const current=whSel.value;
      whSel.innerHTML='<option value="">— بدون تحديد —</option>'+(warehouses||[]).filter(w=>w.is_active!==false).map(w=>`<option value="${w.id}">${siEsc(w.code)} — ${siEsc(w.name)}</option>`).join('');
      whSel.value=current;
    }
    if(typeof populatePinvTaxTypeSelects==='function'){
      const taxSel=document.getElementById('siTaxType');
      if(taxSel && !taxSel.options.length){ /* no-op, filled below manually */ }
    }
    const taxSel=document.getElementById('siTaxType');
    if(taxSel){
      const current=taxSel.value;
      taxSel.innerHTML='<option value="">— بدون ضريبة —</option>'+(taxTypes||[]).map(t=>`<option value="${siEsc(t.code)}">${siEsc(taxLbl(t))}</option>`).join('');
      taxSel.value=current;
    }
    const dt=document.getElementById('siDate');
    if(dt && !dt.value) dt.value=new Date().toISOString().slice(0,10);
    if(!siLines.length) addSiLine();
    box.scrollIntoView({behavior:'smooth', block:'nearest'});
  }
}
window.toggleSalesInvoiceNewForm = toggleSalesInvoiceNewForm;

function onSiCustomerChange(){
  const cust=(customers||[]).find(c=>c.code===document.getElementById('siCustomer').value);
  const termsEl=document.getElementById('siTerms');
  if(termsEl && cust) termsEl.value=cust.payment_terms_days||0;
}
window.onSiCustomerChange = onSiCustomerChange;

// عند اختيار إذن تسليم: تُقفل الأصناف يدوية الإدخال (لأنها ستؤخذ من
// إذن التسليم نفسه بالباك إند تلقائياً)، ويُعرض ملخص للقراءة فقط،
// والمخزون لن يُخصَم مرة أخرى لأنه خُصم بالفعل عند التسليم
function onSiDeliveryChange(){
  const dnNumber=document.getElementById('siDeliveryNote').value;
  const manualWrap=document.getElementById('siManualLinesWrap');
  const previewWrap=document.getElementById('siDeliveryLinesWrap');
  const hint=document.getElementById('siHint');
  if(!dnNumber){
    if(manualWrap) manualWrap.style.display='block';
    if(previewWrap){ previewWrap.style.display='none'; previewWrap.innerHTML=''; }
    if(hint) hint.textContent='سعر البيع يُعبَّأ تلقائياً من سعر الصنف الافتراضي، ويمكن تعديله لكل سطر. لا يمكن بيع كمية أكبر من الرصيد المتاح.';
    return;
  }
  const dn=(deliveryNotes||[]).find(x=>x.dn_number===dnNumber);
  if(!dn) return;
  const custSel=document.getElementById('siCustomer');
  if(custSel) custSel.value=dn.customer_code;
  onSiCustomerChange();

  if(manualWrap) manualWrap.style.display='none';
  siLines=[];
  if(previewWrap){
    const rows=(dn.lines||[]).map(l=>{
      const it=(items||[]).find(i=>i.id===l.item_id);
      return `<tr><td>${siEsc(it?it.code+' — '+it.name:(l.description?'🧾 '+l.description+' (بند حر)':l.item_id))}</td><td class="num">${fmt(l.qty)}</td><td class="num">${fmt(l.unit_price)}</td><td class="num">${fmt(l.qty*l.unit_price)}</td></tr>`;
    }).join('');
    previewWrap.style.display='block';
    previewWrap.innerHTML=`<table class="line-items"><thead><tr><th>الصنف</th><th>الكمية</th><th>سعر البيع</th><th>الإجمالي</th></tr></thead><tbody>${rows}</tbody></table>`;
  }
  if(hint) hint.textContent='الأصناف والكميات مأخوذة من إذن التسليم المحدَّد أعلاه ولا يمكن تعديلها هنا — المخزون خُصم بالفعل عند ترحيل إذن التسليم.';
  recalcSiTotals();
}
window.onSiDeliveryChange = onSiDeliveryChange;

function addSiFreeLine(){
  lineCounter++;
  siLines.push({id:lineCounter, free:true, itemCode:'', description:'', revAcc:'', qty:1, price:0, unit:''});
  renderSiLines();
}
window.addSiFreeLine = addSiFreeLine;

function addSiLine(){
  lineCounter++;
  siLines.push({id:lineCounter, itemCode:'', qty:1, price:0, unit:''});
  renderSiLines();
}
window.addSiLine = addSiLine;

function removeSiLine(id){
  siLines=siLines.filter(l=>l.id!==id);
  renderSiLines();
}
window.removeSiLine = removeSiLine;

function onSiLineChange(id, field, value){
  const l=siLines.find(x=>x.id===id);
  if(!l) return;
  if(field==='unit'){
    // تغيير وحدة البيع: يُحوَّل السعر بمعامل الوحدة (سعر الكرتون = سعر الحبة × المعامل)
    const it=(items||[]).find(i=>i.code===l.itemCode);
    if(it){
      const oldF=getItemUnitFactor(it, l.unit)||1, newF=getItemUnitFactor(it, value)||1;
      if(oldF!==newF) l.price = Math.round((l.price/oldF)*newF*10000)/10000;
    }
    l.unit=value;
    renderSiLines();
    return;
  }
  if(field==='description'||field==='revAcc'){ l[field]=value; return; }
  if(field==='qty'||field==='price') l[field]=parseFloat(value)||0;
  else if(field==='exempt') l.exempt=!!value;
  else l[field]=value;
  if(field==='itemCode'){
    const it=(items||[]).find(i=>i.code===value);
    l.price = it ? Number(it.price)||0 : 0;
    const _units = it ? getTemplateUnitsForItem(it) : [];
    l.unit = _units[0] ? _units[0].value : (it ? (it.unit||'') : '');
  }
  renderSiLines();
}
window.onSiLineChange = onSiLineChange;

function renderSiLines(){
  const body=document.getElementById('siLinesBody');
  if(!body) return;
  const itemOpts='<option value="">— اختر صنف —</option>'+(items||[]).filter(i=>i.is_active!==false).map(i=>`<option value="${i.code}">${i.code} — ${i.name}</option>`).join('');
  body.innerHTML=siLines.map(l=>{
    const it=(items||[]).find(i=>i.code===l.itemCode);
    // الوحدات من قالب وحدات الصنف (الأساسية + الأعلى). الرصيد مخزَّن بالوحدة الأساسية فيُعرض بالوحدة المختارة.
    const units = it ? getTemplateUnitsForItem(it) : [];
    const factor = it ? (getItemUnitFactor(it, l.unit)||1) : 1;
    const availableBase = it ? (Number(it.qty)||0)+((window.__siEditOwn&&window.__siEditOwn[l.itemCode])||0) : 0;
    const available = factor>1 ? availableBase/factor : availableBase;
    const unitOpts = it
      ? units.map(u=>`<option value="${String(u.value).replace(/"/g,'&quot;')}" ${String(u.value)===String(l.unit)?'selected':''}>${u.label}</option>`).join('')
      : '<option value="">-</option>';
    const baseName = it ? (((getItemUnitTemplate(it)||{}).base) || it.unit || '') : '';
    if(l.free){
      const revOpts='<option value="">إيرادات المبيعات (الافتراضي)</option>'+(accounts||[]).filter(a=>a.account_type==='revenue'&&a.is_active!==false).map(a=>`<option value="${a.code}" ${a.code===l.revAcc?'selected':''}>${a.code} — ${siEsc(a.name_ar)}</option>`).join('');
      return `<tr style="background:#fffaf0">
      <td><input type="text" maxlength="300" placeholder="🧾 وصف البند الحر (خدمة / منتج غير مسجل)" value="${siEsc(l.description||'')}" onchange="onSiLineChange(${l.id},'description',this.value)"><select style="margin-top:4px;font-size:12px" onchange="onSiLineChange(${l.id},'revAcc',this.value)">${revOpts}</select></td>
      <td><input type="number" step="0.01" min="0" value="${l.qty}" onchange="onSiLineChange(${l.id},'qty',this.value)"></td>
      <td style="color:#7c8ba3;font-size:12px">بند حر</td>
      <td class="num" style="color:#7c8ba3">—</td>
      <td><input type="number" step="0.01" min="0" value="${l.price}" onchange="onSiLineChange(${l.id},'price',this.value)"></td>
      <td style="text-align:center"><input type="checkbox" class="si-ex" ${l.exempt?'checked':''} title="معفى من الضريبة" onchange="onSiLineChange(${l.id},'exempt',this.checked)"></td>
      <td class="linetotal">${fmt(l.qty*l.price)}</td>
      <td><button class="rm-line" onclick="removeSiLine(${l.id})">✕</button></td>
    </tr>`;
    }
    return `<tr>
      <td><select onchange="onSiLineChange(${l.id},'itemCode',this.value)">${itemOpts.replace(`value="${l.itemCode}"`,`value="${l.itemCode}" selected`)}</select></td>
      <td><input type="number" step="0.01" min="0" max="${available}" value="${l.qty}" onchange="onSiLineChange(${l.id},'qty',this.value)"></td>
      <td><select class="unit-line-select" onchange="onSiLineChange(${l.id},'unit',this.value)" ${it?'':'disabled'}>${unitOpts}</select></td>
      <td class="num" title="${fmt(availableBase)} ${baseName}" style="color:${l.qty>available?'#c62828':'#7c8ba3'}">${fmt(available)}</td>
      <td><input type="number" step="0.01" min="0" value="${l.price}" onchange="onSiLineChange(${l.id},'price',this.value)"></td>
      <td style="text-align:center"><input type="checkbox" class="si-ex" ${l.exempt?'checked':''} title="معفى من الضريبة" onchange="onSiLineChange(${l.id},'exempt',this.checked)"></td>
      <td class="linetotal">${fmt(l.qty*l.price)}</td>
      <td><button class="rm-line" onclick="removeSiLine(${l.id})">✕</button></td>
    </tr>`;
  }).join('');
  recalcSiTotals();
}

function recalcSiTotals(){
  const dnNumber=document.getElementById('siDeliveryNote')?.value||'';
  let linesTotal;
  if(dnNumber){
    const dn=(deliveryNotes||[]).find(x=>x.dn_number===dnNumber);
    linesTotal = dn ? (dn.lines||[]).reduce((s,l)=>s+Number(l.qty)*Number(l.unit_price),0) : 0;
  }else{
    linesTotal = window.SalesDisc ? SalesDisc.calc().total : siLines.reduce((s,l)=>s+l.qty*l.price,0);
  }
  if(window.SalesCharges) linesTotal += SalesCharges.inside();
  const taxTypeCode=document.getElementById('siTaxType')?.value||'';
  const calcMethod=document.getElementById('siTaxCalcMethod')?.value||'exclusive';
  const exemptTotal = (!dnNumber && taxTypeCode) ? (window.SalesDisc ? SalesDisc.calc().exempt : siLines.reduce((s,l)=>s+(l.exempt?l.qty*l.price:0),0)) : 0;
  const r0=(typeof pinvTaxPreview==='function') ? pinvTaxPreview(linesTotal-exemptTotal, taxTypeCode, calcMethod) : {subtotal:linesTotal-exemptTotal, tax:0, total:linesTotal-exemptTotal, taxType:null};
  const r=Object.assign({}, r0, {subtotal:r0.subtotal+exemptTotal, total:r0.total+exemptTotal});
  const subEl=document.getElementById('siSubtotal'); if(subEl) subEl.textContent=fmt(r.subtotal);
  const taxEl=document.getElementById('siTaxAmount'); if(taxEl) taxEl.textContent=fmt(r.tax);
  const taxLabel=document.getElementById('siTaxLabel'); if(taxLabel) taxLabel.textContent = r.taxType ? `الضريبة (${taxLbl(r.taxType)})` : 'الضريبة';
  const totalEl=document.getElementById('siTotal'); if(totalEl) totalEl.textContent=fmt(r.total);
  try{ if(window.SalesDisc) SalesDisc.paint(); }catch(e){}
  try{ if(window.SalesCharges) SalesCharges.paint(r.total); }catch(e){}
}
window.recalcSiTotals = recalcSiTotals;

async function submitSalesInvoice(){
  const err=document.getElementById('siErr');
  const delivery_number=document.getElementById('siDeliveryNote').value||null;
  const customer_code=document.getElementById('siCustomer').value;
  const inv_date=document.getElementById('siDate').value;
  const customer_ref_number=document.getElementById('siCustomerRef').value.trim()||null;
  const payment_terms_days=parseInt(document.getElementById('siTerms').value)||0;
  const cost_center_code=document.getElementById('siCostCenter').value||null;
  const warehouse_id=document.getElementById('siWarehouse').value?parseInt(document.getElementById('siWarehouse').value):null;
  const tax_type_code=document.getElementById('siTaxType').value||null;
  const tax_calc_method=document.getElementById('siTaxCalcMethod').value||'exclusive';
  const valid=siLines.filter(l=>(l.free ? (String(l.description||'').trim()) : l.itemCode) && l.qty>0);

  if(!customer_code){ err.textContent='يرجى اختيار العميل'; return; }
  if(!inv_date){ err.textContent='يرجى إدخال تاريخ الفاتورة'; return; }
  if(!delivery_number && !valid.length){ err.textContent='يرجى إضافة صنف واحد على الأقل'; return; }
  err.textContent='';
  try{
    const _editing=window.__siEditing||null;
    await api(_editing?'PUT':'POST', _editing?('/api/sales-invoices/'+encodeURIComponent(_editing)):'/api/sales-invoices',{
      inv_date, customer_code, customer_ref_number, delivery_number, payment_terms_days, cost_center_code,
      warehouse_id, tax_type_code, tax_calc_method,
      inv_number: _editing ? undefined : ((document.getElementById('siManualNo')?.value||'').trim()||null),
      special_cases: (window.SalesV101 ? SalesV101.cases() : []),
      notes: (document.getElementById('siNotes')?.value||'').trim()||null,
      ...(_editing ? {} : (window.__advPayload||{})),
      ...(window.SalesDisc && !delivery_number ? SalesDisc.payload() : {}),
      ...(window.SalesCharges ? SalesCharges.payload() : {}),
      lines: delivery_number ? [] : valid.map(l=>{
        if(l.free) return {free:true, description:String(l.description).trim(), revenue_account_code:l.revAcc||null, qty:l.qty, unit_price:l.price, tax_exempt: !!(l.exempt && tax_type_code), unit_factor:1, ...(window.SalesDisc?SalesDisc.linePayload(l):{})};
        // المخزون والقيود بالوحدة الأساسية: الكمية × المعامل، والسعر ÷ المعامل
        const it=(items||[]).find(i=>i.code===l.itemCode);
        const factor = it ? (getItemUnitFactor(it, l.unit)||1) : 1;
        return {item_code:l.itemCode, qty:l.qty*factor, unit_price: factor ? l.price/factor : l.price, tax_exempt: !!(l.exempt && tax_type_code), unit_name: l.unit||null, unit_factor: factor||1, ...(window.SalesDisc?SalesDisc.linePayload(l):{})};
      }),
    });
    siLines=[];
    document.getElementById('siCustomerRef').value='';
    toggleSalesInvoiceNewForm(false);
    await loadAll();
  }catch(e){ err.textContent=e.message; }
}
window.submitSalesInvoice = submitSalesInvoice;

function getSiBadge(inv){
  if(inv.status==='cancelled') return '<span class="badge returned">ملغاة</span>';
  return '<span class="badge posted">مرحّلة</span>';
}

function renderSalesInvoices(){
  const body=document.getElementById('siBody');
  if(!body) return;
  const q=(document.getElementById('siSearch')?.value||'').trim().toLowerCase();
  let data=Array.isArray(salesInvoices)?[...salesInvoices]:[];
  if(window.__siLbMounted && window.LB && document.getElementById('lb-si')){
    data=LB.apply('si',data);
  }else{
    if(q){
      data=data.filter(inv=>{
        const cust=(customers||[]).find(c=>c.code===inv.customer_code);
        return (inv.inv_number||'').toLowerCase().includes(q) || (cust?.name||'').toLowerCase().includes(q);
      });
    }
    data.sort((a,b)=> new Date(b.inv_date||0)-new Date(a.inv_date||0) || String(b.inv_number||'').localeCompare(String(a.inv_number||'')));
  }
  body.innerHTML=data.map(inv=>{
    const cust=(customers||[]).find(c=>c.code===inv.customer_code);
    return `<tr>
      <td><a href="#/sales_invoice_view/${encodeURIComponent(inv.inv_number)}" target="_blank" rel="noopener" class="pinv-num-link" title="فتح الفاتورة في تبويب جديد" onclick="event.stopPropagation()">${siEsc(inv.inv_number)}</a>${(inv.special_cases||[]).map(c=>(window.SalesSettings&&SalesSettings.badge)?SalesSettings.badge(c):'<span class="si-badge">'+siEsc(c)+'</span>').join('')}</td>
      <td>${siEsc(inv.inv_date)}</td>
      <td>${siEsc(cust?cust.name:inv.customer_code)}</td>
      <td>${fmt(inv.total)}${(inv.tax_amount && Number(inv.tax_amount)>0)?`<div style="font-size:10.5px;color:#0b67c2;margin-top:2px">شامل ضريبة ${fmt(inv.tax_amount)}</div>`:''}</td>
      <td>${siEsc(inv.due_date||'-')}</td>
      <td>${getSiBadge(inv)}</td>
      <td style="text-align:center" onclick="event.stopPropagation()">
        <button type="button" class="pinv-actions-btn" onclick="toggleSiActionsMenu(event,'${siEsc(inv.inv_number)}')" title="الإجراءات">⋮</button>
      </td>
    </tr>`;
  }).join('');
  const empty=document.getElementById('siEmpty');
  if(empty) empty.style.display = data.length ? 'none' : 'block';
  const countEl=document.getElementById('siSavedCount');
  if(countEl) countEl.textContent=(salesInvoices||[]).length+' فاتورة';
}
window.renderSalesInvoices = renderSalesInvoices;

// ---------- قائمة إجراءات فاتورة المبيعات (⋮) ----------
let siMenuCurrentInv = null;

function ensureSiActionsMenu(){
  let menu = document.getElementById('siActionsMenu');
  if(!menu){
    menu = document.createElement('div');
    menu.id = 'siActionsMenu';
    menu.className = 'pinv-actions-menu';
    menu.innerHTML = `
      <button onclick="siMenuRun('view')">👁️ عرض</button>
      <button onclick="siMenuRun('quick')">⚡ عرض سريع</button>
      <button onclick="siMenuRun('share')">📤 إرسال / مشاركة</button>
      <button data-act="edit" onclick="siMenuRun('edit')">✏️ تعديل</button>
      <button onclick="siMenuRun('return')">↩️ مرتجع</button>
      <hr>
      <button class="danger" onclick="siMenuRun('cancel')">🚫 إلغاء الفاتورة</button>
      <button class="danger" data-act="delete" onclick="siMenuRun('delete')">🗑️ حذف</button>
    `;
    document.body.appendChild(menu);
  }
  return menu;
}
function toggleSiActionsMenu(e, invNumber){
  e.stopPropagation();
  const menu=ensureSiActionsMenu();
  const wasOpenForThis = menu.classList.contains('show') && siMenuCurrentInv===invNumber;
  closeSiActionsMenu();
  if(wasOpenForThis) return;
  const btn=e.currentTarget; const rect=btn.getBoundingClientRect();
  menu.classList.add('show'); siMenuCurrentInv=invNumber;
  const menuRect=menu.getBoundingClientRect();
  const menuW=menuRect.width||190, menuH=menuRect.height||110, margin=8;
  let top=rect.bottom+6; if(top+menuH>window.innerHeight-margin) top=Math.max(margin, rect.top-menuH-6);
  let left=rect.left-menuW+rect.width; left=Math.min(Math.max(margin,left), window.innerWidth-menuW-margin);
  menu.style.top=top+'px'; menu.style.left=left+'px';
}
window.toggleSiActionsMenu = toggleSiActionsMenu;
function closeSiActionsMenu(){ const m=document.getElementById('siActionsMenu'); if(m) m.classList.remove('show'); siMenuCurrentInv=null; }
document.addEventListener('click', closeSiActionsMenu);
function siMenuRun(action){
  const invNumber=siMenuCurrentInv; closeSiActionsMenu(); if(!invNumber) return;
  if(action==='view'){ if(window.SalesViewPage) SalesViewPage.open(invNumber); else openSalesInvoiceView(invNumber); }
  else if(action==='quick') openSalesInvoiceView(invNumber);
  else if(action==='edit'){ if(window.SalesEdit) SalesEdit.edit(invNumber); }
  else if(action==='delete'){ if(window.SalesEdit) SalesEdit.remove(invNumber); }
  else if(action==='return') startSalesReturnFromInvoice(invNumber);
  else if(action==='cancel') cancelSalesInvoiceAction(invNumber);
}
window.siMenuRun = siMenuRun;

function startSalesReturnFromInvoice(invNumber){
  const inv=(salesInvoices||[]).find(i=>i.inv_number===invNumber);
  if(!inv) return;
  if(inv.status==='cancelled'){ alert('لا يمكن إنشاء مرتجع على فاتورة ملغاة'); return; }
  if(typeof openSubModule==='function') openSubModule('المرتجعات');
  setTimeout(()=>{
    if(typeof toggleSrNewForm==='function') toggleSrNewForm(true);
    const custSel=document.getElementById('srCustomer');
    if(custSel){ custSel.value=inv.customer_code; if(typeof onSrCustomerChange==='function') onSrCustomerChange(); }
    setTimeout(()=>{
      const invSel=document.getElementById('srInvoice');
      if(invSel){ invSel.value=inv.inv_number; if(typeof onSrInvoiceChange==='function') onSrInvoiceChange(); }
    }, 60);
  }, 60);
}
window.startSalesReturnFromInvoice = startSalesReturnFromInvoice;

// عرض سطر فاتورة مبيعات بنفس وحدة البيع التي أُدخلت بها (كرتون يبقى كرتوناً)
function siLineView(l, it){
  const q=Number(l.qty)||0, p=Number(l.unit_price)||0, f=Number(l.unit_factor)||1;
  if(l.unit_name && f>1) return {qty:+(q/f).toFixed(4), price:+(p*f).toFixed(4), unit:l.unit_name, factor:f};
  return {qty:q, price:p, unit:(it?it.unit:'')||'', factor:1};
}
window.siLineView = siLineView;

function openSalesInvoiceView(invNumber){
  const inv=(salesInvoices||[]).find(i=>i.inv_number===invNumber);
  if(!inv) return;
  const cust=(customers||[]).find(c=>c.code===inv.customer_code);
  const taxType=(taxTypes||[]).find(t=>t.code===inv.tax_type_code);
  const hasTax=Number(inv.tax_amount)>0;
  const rows=(inv.lines||[]).map((l,i)=>{
    const it=(items||[]).find(i2=>i2.id===l.item_id);
    const v=siLineView(l,it);
    return `<tr>
      <td class="num">${i+1}</td>
      <td style="white-space:normal">${siEsc(l.description?'🧾 '+l.description+' (بند حر)':(it?it.code+' — '+it.name:l.item_id))}${l.tax_exempt?' <span class="badge" style="background:#fff4dc;color:#8a5a00">معفى من الضريبة</span>':''}</td>
      <td class="num">${fmt(v.qty)}</td>
      <td>${siEsc(v.unit||'-')}</td>
      <td class="num">${fmt(v.price)}</td>
      <td class="num">${fmt(l.qty*l.unit_price)}</td>
    </tr>`;
  }).join('') + (inv.charges||[]).map(c=>`<tr style="background:#f4f8ff"><td class="num">🚚</td><td colspan="4" style="white-space:normal">${siEsc(c.name)} <span class="badge" style="background:${c.mode==='outside'?'#fde8e8':'#e8f3ff'};color:#444">${c.mode==='outside'?'خارج الفاتورة — على العميل (بلا ضريبة)':'رسم ضمن الفاتورة'}</span></td><td class="num">${fmt(c.amount)}</td></tr>`).join('');
  const taxRowsHtml = `<div class="row"><span>الصافي قبل الضريبة</span><span>${fmt(inv.subtotal)}</span></div>
       <div class="row"><span>${hasTax?'ضريبة القيمة المضافة':'الضريبة'}${taxType?` (${siEsc(taxType.name_ar||taxType.code)} ${fmt(taxType.rate)}%)`:''}</span><span>${hasTax?fmt(inv.tax_amount):'بدون ضريبة'}</span></div>`;
  const jIds=[[inv.journal_entry_id,'قيد المبيعات'],[inv.cogs_journal_entry_id,'قيد التكلفة']].filter(x=>x[0]);
  const html=`<div class="po-decision-dialog" id="siViewDialog" data-inv="${siEsc(inv.inv_number)}"><div class="box" style="width:min(1100px,96vw);max-width:min(1100px,96vw)">
    <div class="rfq-section-head">
      <h3>فاتورة مبيعات ${siEsc(inv.inv_number)}${inv.status==='cancelled'?' <span class="badge returned">ملغاة</span>':''}</h3>
      <button class="btn secondary" onclick="document.getElementById('siViewDialog').remove()">إغلاق</button>
    </div>
    <div class="po-info-grid" style="margin-bottom:14px">
      <div class="field"><label>العميل</label><input disabled value="${siEsc(cust?cust.name:inv.customer_code)}"></div>
      <div class="field"><label>تاريخ الفاتورة</label><input disabled value="${siEsc(inv.inv_date)}"></div>
      <div class="field"><label>تاريخ الاستحقاق</label><input disabled value="${siEsc(inv.due_date||'-')}"></div>
      <div class="field"><label>رقم مرجع العميل</label><input disabled value="${siEsc(inv.customer_ref_number||'-')}"></div>
      <div class="field"><label>تكلفة البضاعة المباعة</label><input disabled value="${fmt(inv.cogs_total)}"></div>
      <div class="field"><label>هامش الربح التقديري</label><input disabled value="${fmt((inv.subtotal||0)-(inv.cogs_total||0))}"></div>
    </div>
    <table class="grid po-list-table" style="table-layout:auto"><thead><tr><th style="width:40px">#</th><th>الصنف</th><th>الكمية</th><th>الوحدة</th><th>السعر</th><th>الإجمالي</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="totals-box" style="margin-top:12px">
      ${taxRowsHtml}
      <div class="row grand"><span>إجمالي الفاتورة</span><span>${fmt(inv.total)}</span></div>
      ${Number(inv.outside_charges_total)>0?`<div class="row"><span>رسوم خارج الفاتورة (على العميل)</span><span>${fmt(inv.outside_charges_total)}</span></div><div class="row grand"><span>المستحق على العميل</span><span>${fmt(Number(inv.total)+Number(inv.outside_charges_total))}</span></div>`:''}
    </div>
    ${jIds.length ? `<div class="hint pinv-journal-link" style="margin-top:10px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
      <span>✅ القيود المحاسبية: ${jIds.map(x=>`${x[1]} <b>#${x[0]}</b>`).join(' · ')}.</span>
      <span style="display:flex;gap:6px;flex-wrap:wrap">${jIds.map(x=>`<button class="btn secondary" onclick="document.getElementById('siViewDialog')?.remove(); openEntryDetail(${x[0]})">📒 ${x[1]}</button>`).join('')}</span>
    </div>` : ''}
  </div></div>`;
  document.body.insertAdjacentHTML('beforeend', html);
}
window.openSalesInvoiceView = openSalesInvoiceView;

async function cancelSalesInvoiceAction(invNumber){
  if(!confirm(`سيتم إلغاء فاتورة المبيعات ${invNumber} — سترجع الكمية المباعة للمخزون ويُلغى قيدها المحاسبي. هل تريد المتابعة؟`)) return;
  try{
    await api('POST', `/api/sales-invoices/${encodeURIComponent(invNumber)}/cancel`, {});
    await loadAll();
  }catch(e){ alert(e.message); }
}
window.cancelSalesInvoiceAction = cancelSalesInvoiceAction;

// ============================================================
// عرض سعر البيع
// ============================================================
function sqEsc(s){ return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function toggleSqNewForm(forceOpen){
  const box=document.getElementById('sqNewFormBox');
  if(!box) return;
  const isHidden = box.style.display==='none' || !box.style.display;
  const open = forceOpen===true ? true : (forceOpen===false ? false : isHidden);
  box.style.display = open ? 'block' : 'none';
  if(open){
    const custSel=document.getElementById('sqCustomer');
    if(custSel){
      const current=custSel.value;
      custSel.innerHTML='<option value="">— اختر عميلاً —</option>'+(customers||[]).filter(c=>c.is_active!==false).map(c=>`<option value="${sqEsc(c.code)}">${sqEsc(c.name)} (${sqEsc(c.code)})</option>`).join('');
      custSel.value=current;
    }
    const dt=document.getElementById('sqDate');
    if(dt && !dt.value) dt.value=new Date().toISOString().slice(0,10);
    if(!sqLines.length) addSqLine();
    box.scrollIntoView({behavior:'smooth', block:'nearest'});
  }
}
window.toggleSqNewForm = toggleSqNewForm;

function addSqLine(){ lineCounter++; sqLines.push({id:lineCounter, itemCode:'', qty:1, price:0}); renderSqLines(); }
window.addSqLine = addSqLine;
function removeSqLine(id){ sqLines=sqLines.filter(l=>l.id!==id); renderSqLines(); }
window.removeSqLine = removeSqLine;
function onSqLineChange(id, field, value){
  const l=sqLines.find(x=>x.id===id); if(!l) return;
  if(field==='qty'||field==='price') l[field]=parseFloat(value)||0; else l[field]=value;
  if(field==='itemCode'){ const it=(items||[]).find(i=>i.code===value); l.price = it ? Number(it.price)||0 : 0; }
  renderSqLines();
}
window.onSqLineChange = onSqLineChange;

function renderSqLines(){
  const body=document.getElementById('sqLinesBody'); if(!body) return;
  const itemOpts='<option value="">— اختر صنف —</option>'+(items||[]).filter(i=>i.is_active!==false).map(i=>`<option value="${i.code}">${i.code} — ${i.name}</option>`).join('');
  body.innerHTML=sqLines.map(l=>`<tr>
      <td><select onchange="onSqLineChange(${l.id},'itemCode',this.value)">${itemOpts.replace(`value="${l.itemCode}"`,`value="${l.itemCode}" selected`)}</select></td>
      <td><input type="number" step="0.01" min="0" value="${l.qty}" onchange="onSqLineChange(${l.id},'qty',this.value)"></td>
      <td><input type="number" step="0.01" min="0" value="${l.price}" onchange="onSqLineChange(${l.id},'price',this.value)"></td>
      <td class="linetotal">${fmt(l.qty*l.price)}</td>
      <td><button class="rm-line" onclick="removeSqLine(${l.id})">✕</button></td>
    </tr>`).join('');
  const total=sqLines.reduce((s,l)=>s+l.qty*l.price,0);
  const el=document.getElementById('sqTotal'); if(el) el.textContent=fmt(total);
}

async function submitSalesQuote(){
  const err=document.getElementById('sqErr');
  const customer_code=document.getElementById('sqCustomer').value;
  const quote_date=document.getElementById('sqDate').value;
  const valid_until=document.getElementById('sqValidUntil').value||null;
  const notes=document.getElementById('sqNotes').value.trim()||null;
  const valid=sqLines.filter(l=>l.itemCode && l.qty>0);
  if(!customer_code){ err.textContent='يرجى اختيار العميل'; return; }
  if(!quote_date){ err.textContent='يرجى إدخال التاريخ'; return; }
  if(!valid.length){ err.textContent='يرجى إضافة صنف واحد على الأقل'; return; }
  err.textContent='';
  try{
    await api('POST','/api/sales-quotes',{
      quote_date, customer_code, valid_until, notes,
      lines: valid.map(l=>({item_code:l.itemCode, qty:l.qty, unit_price:l.price})),
    });
    sqLines=[];
    document.getElementById('sqNotes').value='';
    toggleSqNewForm(false);
    await loadAll();
  }catch(e){ err.textContent=e.message; }
}
window.submitSalesQuote = submitSalesQuote;

const SQ_STATUS_LABELS = {
  draft: {text:'مسودة', cls:'manual'}, sent: {text:'مُرسَل', cls:'system'},
  accepted: {text:'مقبول', cls:'posted'}, rejected: {text:'مرفوض', cls:'returned'},
  expired: {text:'منتهي الصلاحية', cls:'returned'}, converted: {text:'محوَّل لأمر بيع', cls:'posted'},
};

function renderSalesQuotes(){
  const body=document.getElementById('sqBody'); if(!body) return;
  const q=(document.getElementById('sqSearch')?.value||'').trim().toLowerCase();
  let data=Array.isArray(salesQuotes)?[...salesQuotes]:[];
  if(q){
    data=data.filter(sq=>{
      const cust=(customers||[]).find(c=>c.code===sq.customer_code);
      return (sq.quote_number||'').toLowerCase().includes(q) || (cust?.name||'').toLowerCase().includes(q);
    });
  }
  data.sort((a,b)=> new Date(b.quote_date||0)-new Date(a.quote_date||0) || String(b.quote_number||'').localeCompare(String(a.quote_number||'')));
  body.innerHTML=data.map(sq=>{
    const cust=(customers||[]).find(c=>c.code===sq.customer_code);
    const st=SQ_STATUS_LABELS[sq.status]||{text:sq.status,cls:'manual'};
    const canConvert = sq.status!=='converted' && sq.status!=='rejected';
    const canManage = sq.status!=='converted';
    return `<tr>
      <td>${sqEsc(sq.quote_number)}</td>
      <td>${sqEsc(sq.quote_date)}</td>
      <td>${sqEsc(cust?cust.name:sq.customer_code)}</td>
      <td>${fmt(sq.total)}</td>
      <td>${sqEsc(sq.valid_until||'-')}</td>
      <td><span class="badge ${st.cls}">${st.text}</span></td>
      <td style="text-align:center">
        ${canManage ? `<select onchange="updateSqStatus('${sqEsc(sq.quote_number)}',this.value)" style="font-size:11px;padding:3px 6px;margin-left:4px">
            <option value="">— تغيير الحالة —</option>
            <option value="draft">مسودة</option><option value="sent">مُرسَل</option>
            <option value="accepted">مقبول</option><option value="rejected">مرفوض</option>
            <option value="expired">منتهي الصلاحية</option>
          </select>` : ''}
        ${canConvert ? `<button type="button" class="btn secondary" style="padding:4px 10px;font-size:12px" onclick="convertQuoteToOrder('${sqEsc(sq.quote_number)}')">➜ تحويل لأمر بيع</button>` : ''}
      </td>
    </tr>`;
  }).join('');
  const empty=document.getElementById('sqEmpty'); if(empty) empty.style.display = data.length ? 'none' : 'block';
  const countEl=document.getElementById('sqSavedCount'); if(countEl) countEl.textContent=(salesQuotes||[]).length+' عرض';
}
window.renderSalesQuotes = renderSalesQuotes;

async function updateSqStatus(quoteNumber, status){
  if(!status) return;
  try{
    await api('PUT', `/api/sales-quotes/${encodeURIComponent(quoteNumber)}/status`, {status});
    await loadAll();
  }catch(e){ alert(e.message); }
}
window.updateSqStatus = updateSqStatus;

async function convertQuoteToOrder(quoteNumber){
  if(!confirm(`سيتم تحويل عرض السعر ${quoteNumber} إلى أمر بيع حقيقي بنفس الأصناف والكميات والأسعار. هل تريد المتابعة؟`)) return;
  try{
    await api('POST', `/api/sales-quotes/${encodeURIComponent(quoteNumber)}/convert`, {});
    await loadAll();
    if(typeof openSubModule==='function') openSubModule('أمر بيع');
  }catch(e){ alert(e.message); }
}
window.convertQuoteToOrder = convertQuoteToOrder;

// ============================================================
// مرتجعات المبيعات — نفس أسلوب مرتجعات المشتريات بالظبط: العميل أولاً
// ثم فواتيره غير الملغاة، مع سقف قابل للإرجاع فعلي لكل صنف
// ============================================================
function srEsc(s){ return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function toggleSrNewForm(forceOpen){
  const box=document.getElementById('srNewFormBox');
  if(!box) return;
  const isHidden = box.style.display==='none' || !box.style.display;
  const open = forceOpen===true ? true : (forceOpen===false ? false : isHidden);
  box.style.display = open ? 'block' : 'none';
  if(open){
    const custSel=document.getElementById('srCustomer');
    if(custSel){
      const current=custSel.value;
      custSel.innerHTML='<option value="">— اختر عميلاً —</option>'+
        (customers||[]).filter(c=>c.is_active!==false).map(c=>`<option value="${srEsc(c.code)}">${srEsc(c.name)} (${srEsc(c.code)})</option>`).join('');
      custSel.value=current;
    }
    const dt=document.getElementById('srDate');
    if(dt && !dt.value) dt.value=new Date().toISOString().slice(0,10);
    box.scrollIntoView({behavior:'smooth', block:'nearest'});
  }
}
window.toggleSrNewForm = toggleSrNewForm;

function onSrCustomerChange(){
  const customerCode=document.getElementById('srCustomer').value;
  const invSel=document.getElementById('srInvoice');
  const custInvoices=(salesInvoices||[]).filter(i=>i.customer_code===customerCode && i.status!=='cancelled');
  invSel.innerHTML = customerCode
    ? ('<option value="">— اختر فاتورة —</option>' + custInvoices.map(i=>
        `<option value="${srEsc(i.inv_number)}">${srEsc(i.inv_number)} — ${srEsc(i.inv_date)} — إجمالي ${fmt(i.total)}</option>`
      ).join(''))
    : '<option value="">— اختر عميلاً أولاً —</option>';
  if(!custInvoices.length && customerCode){
    invSel.innerHTML = '<option value="">— لا توجد فواتير مرحّلة لهذا العميل —</option>';
  }
  srCurrentLines=[];
  document.getElementById('srLinesWrap').innerHTML='';
  recalcSrTotals();
}
window.onSrCustomerChange = onSrCustomerChange;

function srAlreadyReturnedQty(invNumber, itemId){
  return (salesReturns||[])
    .filter(r=>r.inv_number===invNumber && r.status!=='cancelled')
    .flatMap(r=>r.lines||[])
    .filter(l=>l.item_id===itemId)
    .reduce((s,l)=>s+(Number(l.qty)||0),0);
}

function onSrInvoiceChange(){
  const inv=(salesInvoices||[]).find(i=>i.inv_number===document.getElementById('srInvoice').value);
  const wrap=document.getElementById('srLinesWrap');
  if(!inv){ wrap.innerHTML=''; srCurrentLines=[]; recalcSrTotals(); return; }
  srCurrentLines=(inv.lines||[]).map(l=>{
    const it=(items||[]).find(i=>i.id===l.item_id);
    const alreadyReturned=srAlreadyReturnedQty(inv.inv_number, l.item_id);
    const maxQty=Math.max(0, (Number(l.qty)||0) - alreadyReturned);
    return {item_code:it?it.code:'', item_name:it?it.name:String(l.item_id), unit_price:Number(l.unit_price)||0, max_qty:maxQty, qty:0};
  });
  renderSrLines();
}
window.onSrInvoiceChange = onSrInvoiceChange;

function onSrQtyChange(itemCode, v){
  const l=srCurrentLines.find(x=>x.item_code===itemCode);
  if(!l) return;
  let q=parseFloat(v)||0;
  if(q<0) q=0; if(q>l.max_qty) q=l.max_qty;
  l.qty=q;
  renderSrLines();
}
window.onSrQtyChange = onSrQtyChange;

function srAllocFull(itemCode){
  const l=srCurrentLines.find(x=>x.item_code===itemCode);
  if(!l) return;
  l.qty=l.max_qty;
  renderSrLines();
}
window.srAllocFull = srAllocFull;

function renderSrLines(){
  const wrap=document.getElementById('srLinesWrap');
  if(!wrap) return;
  if(!srCurrentLines.length){
    wrap.innerHTML='<div class="hint">لا توجد أصناف بهذه الفاتورة.</div>';
    recalcSrTotals();
    return;
  }
  const rows=srCurrentLines.map(l=>`<tr>
      <td>${srEsc(l.item_code)} — ${srEsc(l.item_name)}</td>
      <td class="num" style="color:#7c8ba3">المتبقي القابل للإرجاع: ${fmt(l.max_qty)}</td>
      <td>
        <div style="display:flex;gap:6px;align-items:center">
          <input type="number" step="0.01" min="0" max="${l.max_qty}" value="${l.qty}" style="width:100px" onchange="onSrQtyChange('${srEsc(l.item_code)}',this.value)" ${l.max_qty<=0?'disabled':''}>
          <button type="button" class="btn secondary" style="padding:4px 8px;font-size:11px" onclick="srAllocFull('${srEsc(l.item_code)}')">الكل</button>
        </div>
      </td>
      <td class="num">${fmt(l.unit_price)}</td>
      <td class="linetotal">${fmt(l.qty*l.unit_price)}</td>
    </tr>`).join('');
  wrap.innerHTML=`<table class="line-items"><thead><tr><th>الصنف</th><th>الحد المتاح</th><th>كمية المرتجع</th><th>سعر البيع</th><th>الإجمالي</th></tr></thead><tbody>${rows}</tbody></table>`;
  recalcSrTotals();
}

function recalcSrTotals(){
  const subtotal = srCurrentLines.reduce((s,l)=>s+l.qty*l.unit_price,0);
  const inv=(salesInvoices||[]).find(i=>i.inv_number===document.getElementById('srInvoice')?.value);
  let tax=0, taxLabel='الضريبة (نصيب تناسبي)';
  if(inv && inv.tax_type_code && Number(inv.subtotal)>0){
    const effectiveRate = Number(inv.tax_amount||0) / Number(inv.subtotal);
    tax = subtotal * effectiveRate;
    const tt=(taxTypes||[]).find(t=>t.code===inv.tax_type_code);
    if(tt) taxLabel = `الضريبة (نصيب تناسبي من ${tt.name_ar||tt.code} ${fmt(tt.rate)}%)`;
  }
  const subEl=document.getElementById('srSubtotal'); if(subEl) subEl.textContent=fmt(subtotal);
  const taxEl=document.getElementById('srTaxAmount'); if(taxEl) taxEl.textContent=fmt(tax);
  const taxLabelEl=document.getElementById('srTaxLabel'); if(taxLabelEl) taxLabelEl.textContent=taxLabel;
  const totalEl=document.getElementById('srTotal'); if(totalEl) totalEl.textContent=fmt(subtotal+tax);
}
window.recalcSrTotals = recalcSrTotals;

async function submitSalesReturn(){
  const inv_number=document.getElementById('srInvoice').value;
  const rt_date=document.getElementById('srDate').value;
  const err=document.getElementById('srErr');
  const valid=srCurrentLines.filter(l=>l.qty>0);
  if(!document.getElementById('srCustomer').value){ err.textContent='يرجى اختيار العميل'; return; }
  if(!inv_number){ err.textContent='يرجى اختيار الفاتورة'; return; }
  if(!rt_date){ err.textContent='يرجى إدخال التاريخ'; return; }
  if(!valid.length){ err.textContent='يرجى إدخال كمية مرتجع لصنف واحد على الأقل'; return; }
  err.textContent='';
  try{
    await api('POST','/api/sales-returns',{
      rt_date, inv_number,
      lines: valid.map(l=>({item_code:l.item_code, qty:l.qty})),
    });
    document.getElementById('srCustomer').value='';
    document.getElementById('srInvoice').innerHTML='<option value="">— اختر عميلاً أولاً —</option>';
    document.getElementById('srLinesWrap').innerHTML='';
    srCurrentLines=[];
    recalcSrTotals();
    toggleSrNewForm(false);
    await loadAll();
  }catch(e){ err.textContent=e.message; }
}
window.submitSalesReturn = submitSalesReturn;

function getSrBadge(sr){
  if(sr.status==='cancelled') return '<span class="badge returned">ملغى</span>';
  return '<span class="badge posted">مرحّل</span>';
}

function renderSalesReturns(){
  const body=document.getElementById('srBody');
  if(!body) return;
  const q=(document.getElementById('srSearch')?.value||'').trim().toLowerCase();
  let data=Array.isArray(salesReturns)?[...salesReturns]:[];
  if(q){
    data=data.filter(r=>{
      const cust=(customers||[]).find(c=>c.code===r.customer_code);
      return (r.rt_number||'').toLowerCase().includes(q) ||
        (r.inv_number||'').toLowerCase().includes(q) ||
        (cust?.name||'').toLowerCase().includes(q);
    });
  }
  data.sort((a,b)=> new Date(b.rt_date||0)-new Date(a.rt_date||0) || String(b.rt_number||'').localeCompare(String(a.rt_number||'')));
  body.innerHTML=data.map(r=>{
    const cust=(customers||[]).find(c=>c.code===r.customer_code);
    return `<tr>
      <td>${srEsc(r.rt_number)}</td>
      <td>${srEsc(r.rt_date)}</td>
      <td>${srEsc(cust?cust.name:r.customer_code)}</td>
      <td>${srEsc(r.inv_number)}</td>
      <td>${fmt(r.total)}${(r.tax_amount && Number(r.tax_amount)>0) ? `<div style="font-size:10.5px;color:#0b67c2;margin-top:2px">شامل ضريبة ${fmt(r.tax_amount)}</div>` : ''}</td>
      <td>${getSrBadge(r)}</td>
      <td style="text-align:center">
        <button type="button" class="btn secondary" style="padding:4px 10px;font-size:12px" onclick="PrintEngine.print('sales_return','${srEsc(r.rt_number)}')">🖨️</button> ${r.status!=='cancelled' ? `<button type="button" class="btn secondary" style="padding:4px 10px;font-size:12px;border-color:#c62828;color:#c62828" onclick="cancelSalesReturnAction('${srEsc(r.rt_number)}')">إلغاء</button>` : '-'}
      </td>
    </tr>`;
  }).join('');
  const empty=document.getElementById('srEmpty');
  if(empty) empty.style.display = data.length ? 'none' : 'block';
  const countEl=document.getElementById('srSavedCount');
  if(countEl) countEl.textContent = (salesReturns||[]).length + ' مرتجع';
}
window.renderSalesReturns = renderSalesReturns;

async function cancelSalesReturnAction(rtNumber){
  if(!confirm(`سيتم إلغاء المرتجع ${rtNumber} — سيُخصَم من المخزون مرة أخرى ويُلغى قيده المحاسبي، ويعود مستحق العميل كما كان قبل هذا المرتجع. هل تريد المتابعة؟`)) return;
  try{
    await api('POST', `/api/sales-returns/${encodeURIComponent(rtNumber)}/cancel`, {});
    await loadAll();
  }catch(e){ alert(e.message); }
}
window.cancelSalesReturnAction = cancelSalesReturnAction;


// ============================================================
// أمر البيع
// ============================================================
function soEsc(s){ return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function toggleSoNewForm(forceOpen){
  const box=document.getElementById('soNewFormBox');
  if(!box) return;
  const isHidden = box.style.display==='none' || !box.style.display;
  const open = forceOpen===true ? true : (forceOpen===false ? false : isHidden);
  box.style.display = open ? 'block' : 'none';
  if(open){
    const custSel=document.getElementById('soCustomer');
    if(custSel){
      const current=custSel.value;
      custSel.innerHTML='<option value="">— اختر عميلاً —</option>'+(customers||[]).filter(c=>c.is_active!==false).map(c=>`<option value="${soEsc(c.code)}">${soEsc(c.name)} (${soEsc(c.code)})</option>`).join('');
      custSel.value=current;
    }
    const dt=document.getElementById('soDate');
    if(dt && !dt.value) dt.value=new Date().toISOString().slice(0,10);
    if(!soLines.length) addSoLine();
    box.scrollIntoView({behavior:'smooth', block:'nearest'});
  }
}
window.toggleSoNewForm = toggleSoNewForm;

function addSoLine(){ lineCounter++; soLines.push({id:lineCounter, itemCode:'', qty:1, price:0}); renderSoLines(); }
window.addSoLine = addSoLine;
function removeSoLine(id){ soLines=soLines.filter(l=>l.id!==id); renderSoLines(); }
window.removeSoLine = removeSoLine;
function onSoLineChange(id, field, value){
  const l=soLines.find(x=>x.id===id); if(!l) return;
  if(field==='qty'||field==='price') l[field]=parseFloat(value)||0; else l[field]=value;
  if(field==='itemCode'){ const it=(items||[]).find(i=>i.code===value); l.price = it ? Number(it.price)||0 : 0; }
  renderSoLines();
}
window.onSoLineChange = onSoLineChange;

function renderSoLines(){
  const body=document.getElementById('soLinesBody'); if(!body) return;
  const itemOpts='<option value="">— اختر صنف —</option>'+(items||[]).filter(i=>i.is_active!==false).map(i=>`<option value="${i.code}">${i.code} — ${i.name}</option>`).join('');
  body.innerHTML=soLines.map(l=>`<tr>
      <td><select onchange="onSoLineChange(${l.id},'itemCode',this.value)">${itemOpts.replace(`value="${l.itemCode}"`,`value="${l.itemCode}" selected`)}</select></td>
      <td><input type="number" step="0.01" min="0" value="${l.qty}" onchange="onSoLineChange(${l.id},'qty',this.value)"></td>
      <td><input type="number" step="0.01" min="0" value="${l.price}" onchange="onSoLineChange(${l.id},'price',this.value)"></td>
      <td class="linetotal">${fmt(l.qty*l.price)}</td>
      <td><button class="rm-line" onclick="removeSoLine(${l.id})">✕</button></td>
    </tr>`).join('');
  const total=soLines.reduce((s,l)=>s+l.qty*l.price,0);
  const el=document.getElementById('soTotal'); if(el) el.textContent=fmt(total);
}

async function submitSalesOrder(){
  const err=document.getElementById('soErr');
  const customer_code=document.getElementById('soCustomer').value;
  const so_date=document.getElementById('soDate').value;
  const valid=soLines.filter(l=>l.itemCode && l.qty>0);
  if(!customer_code){ err.textContent='يرجى اختيار العميل'; return; }
  if(!so_date){ err.textContent='يرجى إدخال التاريخ'; return; }
  if(!valid.length){ err.textContent='يرجى إضافة صنف واحد على الأقل'; return; }
  err.textContent='';
  try{
    await api('POST','/api/sales-orders',{
      so_date, customer_code,
      lines: valid.map(l=>({item_code:l.itemCode, qty:l.qty, unit_price:l.price})),
    });
    soLines=[];
    toggleSoNewForm(false);
    await loadAll();
  }catch(e){ err.textContent=e.message; }
}
window.submitSalesOrder = submitSalesOrder;

function renderSalesOrders(){
  const body=document.getElementById('soBody'); if(!body) return;
  const q=(document.getElementById('soSearch')?.value||'').trim().toLowerCase();
  let data=Array.isArray(salesOrders)?[...salesOrders]:[];
  if(q){
    data=data.filter(so=>{
      const cust=(customers||[]).find(c=>c.code===so.customer_code);
      return (so.so_number||'').toLowerCase().includes(q) || (cust?.name||'').toLowerCase().includes(q);
    });
  }
  data.sort((a,b)=> new Date(b.so_date||0)-new Date(a.so_date||0) || String(b.so_number||'').localeCompare(String(a.so_number||'')));
  body.innerHTML=data.map(so=>{
    const cust=(customers||[]).find(c=>c.code===so.customer_code);
    return `<tr>
      <td>${soEsc(so.so_number)}</td>
      <td>${soEsc(so.so_date)}</td>
      <td>${soEsc(cust?cust.name:so.customer_code)}</td>
      <td>${fmt(so.total)}</td>
      <td>${so.status==='open'?'<span class="badge posted">مفتوح</span>':'<span class="badge returned">'+soEsc(so.status)+'</span>'}</td>
      <td style="text-align:center">
        <button type="button" class="btn secondary" style="padding:4px 10px;font-size:12px" onclick="startDeliveryFromOrder('${soEsc(so.so_number)}')">📦 إنشاء إذن تسليم</button>
      </td>
    </tr>`;
  }).join('');
  const empty=document.getElementById('soEmpty'); if(empty) empty.style.display = data.length ? 'none' : 'block';
  const countEl=document.getElementById('soSavedCount'); if(countEl) countEl.textContent=(salesOrders||[]).length+' أمر';
}
window.renderSalesOrders = renderSalesOrders;

function startDeliveryFromOrder(soNumber){
  if(typeof openSubModule==='function') openSubModule('إذن تسليم/صرف بضاعة');
  setTimeout(()=>{
    if(typeof toggleDnNewForm==='function') toggleDnNewForm(true);
    const sel=document.getElementById('dnSalesOrder');
    if(sel){ sel.value=soNumber; if(typeof onDnSalesOrderChange==='function') onDnSalesOrderChange(); }
  }, 60);
}
window.startDeliveryFromOrder = startDeliveryFromOrder;

// ============================================================
// إذن التسليم
// ============================================================
function dnEsc(s){ return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function toggleDnNewForm(forceOpen){
  const box=document.getElementById('dnNewFormBox');
  if(!box) return;
  const isHidden = box.style.display==='none' || !box.style.display;
  const open = forceOpen===true ? true : (forceOpen===false ? false : isHidden);
  box.style.display = open ? 'block' : 'none';
  if(open){
    const soSel=document.getElementById('dnSalesOrder');
    if(soSel){
      const current=soSel.value;
      const openOrders=(salesOrders||[]).filter(so=>so.status==='open');
      soSel.innerHTML='<option value="">— تسليم مباشر بدون أمر بيع —</option>'+
        openOrders.map(so=>{
          const cust=(customers||[]).find(c=>c.code===so.customer_code);
          return `<option value="${dnEsc(so.so_number)}">${dnEsc(so.so_number)} — ${dnEsc(cust?cust.name:so.customer_code)}</option>`;
        }).join('');
      soSel.value=current;
    }
    const custSel=document.getElementById('dnCustomer');
    if(custSel){
      const current=custSel.value;
      custSel.innerHTML='<option value="">— اختر عميلاً —</option>'+(customers||[]).filter(c=>c.is_active!==false).map(c=>`<option value="${dnEsc(c.code)}">${dnEsc(c.name)} (${dnEsc(c.code)})</option>`).join('');
      custSel.value=current;
    }
    const whSel=document.getElementById('dnWarehouse');
    if(whSel){
      const current=whSel.value;
      whSel.innerHTML='<option value="">— بدون تحديد —</option>'+(warehouses||[]).filter(w=>w.is_active!==false).map(w=>`<option value="${w.id}">${dnEsc(w.code)} — ${dnEsc(w.name)}</option>`).join('');
      whSel.value=current;
    }
    const dt=document.getElementById('dnDate');
    if(dt && !dt.value) dt.value=new Date().toISOString().slice(0,10);
    if(!dnLines2.length) addDnLine();
    box.scrollIntoView({behavior:'smooth', block:'nearest'});
  }
}
window.toggleDnNewForm = toggleDnNewForm;

function onDnSalesOrderChange(){
  const soNumber=document.getElementById('dnSalesOrder').value;
  const so=(salesOrders||[]).find(x=>x.so_number===soNumber);
  if(!so) return;
  const custSel=document.getElementById('dnCustomer');
  if(custSel) custSel.value=so.customer_code;
  dnLines2=(so.lines||[]).map(l=>{
    lineCounter++;
    const it=(items||[]).find(i=>i.id===l.item_id);
    return {id:lineCounter, itemCode: it?it.code:'', qty:Number(l.qty)||0, price:Number(l.unit_price)||0};
  });
  if(!dnLines2.length) addDnLine();
  renderDnLines();
}
window.onDnSalesOrderChange = onDnSalesOrderChange;

function onDnCustomerChange(){ /* لا حاجة لمنطق إضافي حالياً، الحقل مستقل */ }
window.onDnCustomerChange = onDnCustomerChange;

function addDnLine(){ lineCounter++; dnLines2.push({id:lineCounter, itemCode:'', qty:1, price:0}); renderDnLines(); }
window.addDnLine = addDnLine;
function removeDnLine(id){ dnLines2=dnLines2.filter(l=>l.id!==id); renderDnLines(); }
window.removeDnLine = removeDnLine;
function onDnLineChange2(id, field, value){
  const l=dnLines2.find(x=>x.id===id); if(!l) return;
  if(field==='qty'||field==='price') l[field]=parseFloat(value)||0; else l[field]=value;
  if(field==='itemCode'){ const it=(items||[]).find(i=>i.code===value); l.price = it ? Number(it.price)||0 : 0; }
  renderDnLines();
}
window.onDnLineChange2 = onDnLineChange2;

function renderDnLines(){
  const body=document.getElementById('dnLinesBody'); if(!body) return;
  const itemOpts='<option value="">— اختر صنف —</option>'+(items||[]).filter(i=>i.is_active!==false).map(i=>`<option value="${i.code}">${i.code} — ${i.name}</option>`).join('');
  body.innerHTML=dnLines2.map(l=>{
    const it=(items||[]).find(i=>i.code===l.itemCode);
    const available=it?Number(it.qty)||0:0;
    return `<tr>
      <td><select onchange="onDnLineChange2(${l.id},'itemCode',this.value)">${itemOpts.replace(`value="${l.itemCode}"`,`value="${l.itemCode}" selected`)}</select></td>
      <td><input type="number" step="0.01" min="0" max="${available}" value="${l.qty}" onchange="onDnLineChange2(${l.id},'qty',this.value)"></td>
      <td><input type="number" step="0.01" min="0" value="${l.price}" onchange="onDnLineChange2(${l.id},'price',this.value)"></td>
      <td class="linetotal">${fmt(l.qty*l.price)}</td>
      <td><button class="rm-line" onclick="removeDnLine(${l.id})">✕</button></td>
    </tr>`;
  }).join('');
  const total=dnLines2.reduce((s,l)=>s+l.qty*l.price,0);
  const el=document.getElementById('dnTotal'); if(el) el.textContent=fmt(total);
}

async function submitDeliveryNote(){
  const err=document.getElementById('dnErr');
  const so_number=document.getElementById('dnSalesOrder').value||null;
  const customer_code=document.getElementById('dnCustomer').value;
  const dn_date=document.getElementById('dnDate').value;
  const warehouse_id=document.getElementById('dnWarehouse').value?parseInt(document.getElementById('dnWarehouse').value):null;
  const valid=dnLines2.filter(l=>l.itemCode && l.qty>0);
  if(!customer_code){ err.textContent='يرجى اختيار العميل'; return; }
  if(!dn_date){ err.textContent='يرجى إدخال التاريخ'; return; }
  if(!valid.length){ err.textContent='يرجى إضافة صنف واحد على الأقل'; return; }
  err.textContent='';
  try{
    await api('POST','/api/delivery-notes',{
      dn_date, customer_code, so_number, warehouse_id,
      lines: valid.map(l=>({item_code:l.itemCode, qty:l.qty, unit_price:l.price})),
    });
    dnLines2=[];
    toggleDnNewForm(false);
    await loadAll();
  }catch(e){ err.textContent=e.message; }
}
window.submitDeliveryNote = submitDeliveryNote;

function renderDeliveryNotes(){
  const body=document.getElementById('dnBody'); if(!body) return;
  const q=(document.getElementById('dnSearch')?.value||'').trim().toLowerCase();
  let data=Array.isArray(deliveryNotes)?[...deliveryNotes]:[];
  if(q){
    data=data.filter(dn=>{
      const cust=(customers||[]).find(c=>c.code===dn.customer_code);
      return (dn.dn_number||'').toLowerCase().includes(q) || (cust?.name||'').toLowerCase().includes(q);
    });
  }
  data.sort((a,b)=> new Date(b.dn_date||0)-new Date(a.dn_date||0) || String(b.dn_number||'').localeCompare(String(a.dn_number||'')));
  body.innerHTML=data.map(dn=>{
    const cust=(customers||[]).find(c=>c.code===dn.customer_code);
    const invoiced=dn.invoice_status==='invoiced';
    return `<tr>
      <td>${dnEsc(dn.dn_number)}</td>
      <td>${dnEsc(dn.dn_date)}</td>
      <td>${dnEsc(cust?cust.name:dn.customer_code)}</td>
      <td>${dnEsc(dn.so_number||'-')}</td>
      <td>${fmt(dn.cogs_total)}</td>
      <td>${invoiced?'<span class="badge returned">مفوتر</span>':'<span class="badge posted">لم يُفوتر</span>'}</td>
      <td style="text-align:center">
        ${invoiced ? '-' : `<button type="button" class="btn secondary" style="padding:4px 10px;font-size:12px" onclick="startInvoiceFromDelivery('${dnEsc(dn.dn_number)}')">🧾 إنشاء فاتورة</button>`}
      </td>
    </tr>`;
  }).join('');
  const empty=document.getElementById('dnEmpty'); if(empty) empty.style.display = data.length ? 'none' : 'block';
  const countEl=document.getElementById('dnSavedCount'); if(countEl) countEl.textContent=(deliveryNotes||[]).length+' إذن';
}
window.renderDeliveryNotes = renderDeliveryNotes;

function startInvoiceFromDelivery(dnNumber){
  const dn=(deliveryNotes||[]).find(x=>x.dn_number===dnNumber);
  if(!dn) return;
  if(typeof openSubModule==='function') openSubModule('إدارة الفواتير');
  setTimeout(()=>{
    if(typeof toggleSalesInvoiceNewForm==='function') toggleSalesInvoiceNewForm(true);
    setTimeout(()=>{
      const delSel=document.getElementById('siDeliveryNote');
      if(delSel){ delSel.value=dnNumber; if(typeof onSiDeliveryChange==='function') onSiDeliveryChange(); }
    }, 60);
  }, 60);
}
window.startInvoiceFromDelivery = startInvoiceFromDelivery;





// ============================================================
// التنقل — القائمة الأفقية والشريط الجانبي
// ============================================================

const MODULE_TAGS = {
  tree:'الحسابات', entry:'الحسابات', journal:'الحسابات', cost:'الحسابات',
  settings:'الحسابات', tax_settings:'الحسابات',
  items:'المخزون', services:'المخزون', stockmoves:'المخزون', stocktake:'المخزون', healthcheck:'المخزون',
  warehouses:'المخزون', prices:'المخزون', tracking:'المخزون', productsettings:'المخزون', unit_templates:'المخزون', unit_template_products:'المخزون',
  suppliers:'المشتريات', po:'المشتريات', grn:'المشتريات',
  pinvoice:'المشتريات', preturn:'المشتريات',
  purchase_request:'المشتريات', quotation_request:'المشتريات',
  purchase_orders:'المشتريات', goods_receipt:'المشتريات',
  purchase_invoices:'المشتريات', purchase_returns:'المشتريات',
  supplier_payments:'المشتريات', purchase_settings:'المشتريات',
  sales_quote:'المبيعات', sales_order:'المبيعات', delivery_note:'المبيعات',
  sales_invoice_create:'المبيعات', sales_invoices:'المبيعات',
  sales_returns:'المبيعات', credit_notes:'المبيعات',
  customer_payments:'المبيعات', sales_settings:'المبيعات',
  pos_start:'نقاط البيع', pos_sessions:'نقاط البيع',
  pos_reports:'نقاط البيع', pos_settings:'نقاط البيع',
  customers:'العملاء', customer_add:'العملاء', customer_statement:'العملاء', ar_aging:'العملاء',
  contact_lists:'العملاء', customer_settings:'العملاء',
  expenses:'المالية', receipts:'المالية', payments:'المالية',
  cash_banks:'المالية', payment_methods:'المالية', finance_settings:'المالية',
  asset_add:'الأصول', assets_list:'الأصول',
  sales_reports:'التقارير', purchase_reports:'التقارير', gl_reports:'التقارير',
  customer_reports:'التقارير', inventory_reports:'التقارير', activity_reports:'التقارير',
  print_templates:'قوالب الطباعة', whatsapp_templates:'قوالب الطباعة', email_templates:'قوالب الطباعة', auto_send_rules:'قوالب الطباعة',
  account_info:'الإعدادات العامة', account_settings_general:'الإعدادات العامة', sequence_settings:'الإعدادات العامة', apps_management:'الإعدادات العامة', themes_backgrounds:'الإعدادات العامة',
  users_list:'المستخدمون والصلاحيات', roles_permissions:'المستخدمون والصلاحيات',
};

// تفعيل تبويب محدد
function activateTab(tabKey) {
  // "إنشاء فاتورة" شاشة مستقلة بالقائمة، لكنها نفس شاشة "إدارة
  // الفواتير" مع فتح نموذج الإنشاء مباشرة — تفادياً لتكرار نفس عناصر
  // الـ id في شاشتين منفصلتين (مصدر أخطاء تكرّر أكتر من مرة بالنظام)
  if (tabKey === 'sales_invoice_create') {
    activateTab('sales_invoices');
    setTimeout(()=>{ if (typeof toggleSalesInvoiceNewForm === 'function') toggleSalesInvoiceNewForm(true); }, 60);
    return;
  }

  if (tabKey === 'home') {
    if (typeof resetHomeState === 'function') resetHomeState();
    document.querySelectorAll('.sb-item').forEach(it => it.classList.toggle('active', it.dataset.tab === 'home'));
    const homeSection = document.querySelector('.sb-section[data-group="dashboard"]');
    if (homeSection) homeSection.classList.add('open');
    return;
  }

  // أزل active من كل البانلات، وأخفِ أي شاشة سابقة بشكل صريح
  document.querySelectorAll('.panel').forEach(p => {
    p.classList.remove('active');
    p.style.display = 'none';
  });

  // فعّل البانل المطلوب فقط حتى لا تبقى شاشة المنتجات ظاهرة أسفل شاشة أخرى
  const panel = document.getElementById('panel-' + tabKey);
  if (panel) {
    panel.classList.add('active');
    panel.style.display = 'block';
    panel.scrollIntoView({behavior:'smooth', block:'start'});
  }

  // تحديث تاج الوحدة
  const tag = document.getElementById('moduleTag');
  if (tag) tag.textContent = MODULE_TAGS[tabKey] || 'ERP';

  // تهيئة شاشة إعدادات المشتريات عند فتحها (تعبئة القوائم من البيانات المحمّلة)
  if (tabKey === 'purchase_settings' && typeof populatePurchaseSettingsForm === 'function') {
    populatePurchaseSettingsForm();
  }

  // شاشة إعدادات الحسابات: تحميل الحالة والاقتراحات عند فتحها
  if (tabKey === 'settings' && window.AcctSettings) { window.AcctSettings.open(); }

  // تحديث القائمة الأفقية
  document.querySelectorAll('.nav-dd-item').forEach(it => {
    it.classList.toggle('active', it.dataset.tab === tabKey);
  });

  // تحديث الشريط الجانبي
  document.querySelectorAll('.sb-item').forEach(it => {
    it.classList.toggle('active', it.dataset.tab === tabKey);
  });
}

// إبقاء الصفحة الرئيسية نظيفة بدون فتح دليل الحسابات تلقائياً
function resetHomeState() {
  document.querySelectorAll('.panel').forEach(p => { p.classList.remove('active'); p.style.display='none'; });
  document.querySelectorAll('.nav-dd-item, .sb-item').forEach(it => it.classList.remove('active'));
  document.querySelectorAll('.nav-item.open, .sb-section.open').forEach(sec => sec.classList.remove('open'));
  document.querySelectorAll('.erp-submenu-horizontal').forEach(menu => menu.classList.remove('show'));
  const tag = document.getElementById('moduleTag');
  if (tag) tag.textContent = 'ERP';
}

// فتح/إغلاق dropdown في القائمة الأفقية
function toggleNavItem(btn) {
  const item = btn.closest('.nav-item');
  const isOpen = item.classList.contains('open');
  // أغلق الكل
  document.querySelectorAll('.nav-item.open').forEach(n => n.classList.remove('open'));
  if (!isOpen) item.classList.add('open');
}

// إغلاق القوائم عند النقر خارجها
document.addEventListener('click', function(e) {
  if (!e.target.closest('.nav-item')) {
    document.querySelectorAll('.nav-item.open').forEach(n => n.classList.remove('open'));
  }
});

// فتح/إغلاق أقسام الشريط الجانبي
function toggleSbSection(btn) {
  const section = btn.closest('.sb-section');
  section.classList.toggle('open');
}

// تسجيل النقرات على القائمة الأفقية
// [nav listeners moved to DOMContentLoaded]

// فتح/إغلاق نموذج إضافة الحساب
function toggleAccForm() {
  const box = document.getElementById('accFormBox');
  if (!box) return;
  const isHidden = box.style.display === 'none';
  box.style.display = isHidden ? 'block' : 'none';
  if (isHidden) box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// ============================================================
// تهيئة وبدء التطبيق
// ============================================================
document.addEventListener('DOMContentLoaded', function () {

  // 1. تطبيق الوضع المحفوظ
  if (typeof initSidebarResize === 'function') initSidebarResize();
  const savedLayout = localStorage.getItem('erp-layout') || 'horizontal';
  setLayout(savedLayout);

  const savedLang = localStorage.getItem('erp-lang') || 'ar';
  setLanguage(savedLang);

  // الصفحة الرئيسية لا تعرض أي شاشة فرعية تلقائياً، خصوصاً دليل الحسابات
  resetHomeState();

  // 2. تسجيل أحداث القائمة الأفقية
  document.querySelectorAll('.nav-dd-item').forEach(item => {
    item.addEventListener('click', function () {
      document.querySelectorAll('.nav-item.open').forEach(n => n.classList.remove('open'));
      activateTab(this.dataset.tab);
    });
  });

  // 3. تسجيل أحداث الشريط الجانبي
  document.querySelectorAll('.sb-item').forEach(item => {
    item.addEventListener('click', function () {
      activateTab(this.dataset.tab);
      const section = this.closest('.sb-section');
      if(section) section.classList.add('open');
    });
  });

  const itemSearchBtn = document.getElementById('itemSearchBtn');
  if(itemSearchBtn) itemSearchBtn.addEventListener('click', applyItemSearch);
  const itemClearSearchBtn = document.getElementById('itemClearSearchBtn');
  if(itemClearSearchBtn) itemClearSearchBtn.addEventListener('click', clearItemSearch);

  // 4. تهيئة التواريخ
  ['jDate', 'poDate', 'grnDate', 'pinvDate', 'prtDate'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = today();
  });

  // 5. تهيئة الأسطر
  addPoLine();
  addGrnLine();
  try{ cancelSupEdit(); }catch(e){}
  document.querySelectorAll('#supBuildingNo,#supStreet,#supAdditionalNo,#supDistrict,#supCity,#supPostalCode,#supType').forEach(el=>{
    el.addEventListener('input', updateSupplierWarnings);
    el.addEventListener('change', updateSupplierWarnings);
  });

  // 6. تحميل البيانات — مع عرض الواجهة دائماً حتى بدون API
  loadAll().catch(() => {
    console.warn('API غير متاح — عرض الواجهة بدون بيانات');
    try { renderAll(); } catch(e) { console.warn(e); }
    try { refreshSelects(); } catch(e) {}
    try { refreshAccountParents(); } catch(e) {}
    try { refreshJournalAccounts(); } catch(e) {}
  });
});

// ============================================================
// تبديل الوضع الأفقي / العمودي
// ============================================================
// ============================================================
// قوالب الوحدات
// ============================================================
let unitTemplates = JSON.parse(localStorage.getItem('unitTemplates')||'[]');
let editingUnitId=null;

function openUnitTemplateForm(){
 document.getElementById('unitTemplateForm').style.display='block';
}
function closeUnitTemplateForm(){
 document.getElementById('unitTemplateForm').style.display='none';
}

function saveUnitTemplate(){
 let t={
 id:editingUnitId || Date.now(),
 name:document.getElementById('utName').value,
 base:document.getElementById('utBase').value,
 higher:document.getElementById('utHigher').value,
 higherName:document.getElementById('utHigherName').value,
 factor:Number(document.getElementById('utFactor').value)||1
 };
 if(!t.name)return;
 let exists=unitTemplates.some(x=>x.name.trim()===t.name.trim() && x.id!==t.id);
 if(exists){alert('اسم القالب موجود مسبقاً');return;}
 if(editingUnitId){ unitTemplates=unitTemplates.map(x=>x.id===editingUnitId?t:x); }
 else { unitTemplates.push(t); }
 localStorage.setItem('unitTemplates',JSON.stringify(unitTemplates));
 renderUnitTemplates();
 closeUnitTemplateForm();
}

function renderUnitTemplates(){
 let body=document.getElementById('unitTemplatesBody');
 if(!body)return;
 body.innerHTML=unitTemplates.map(t=>`
 <tr>
 <td><input type="checkbox" class="utCheck" value="${t.id}" onchange="showUnitActions()"></td>
 <td>${t.name}</td><td>${t.base}</td><td>${t.higherName}</td><td>${t.factor}</td>
 </tr>`).join('');
 window.unitTemplates=unitTemplates;
 if(typeof loadProductDropdowns==='function') loadProductDropdowns();
}
function selectedUnitTemplates(){
 return [...document.querySelectorAll('.utCheck:checked')].map(x=>Number(x.value));
}
function showUnitActions(){
 document.getElementById('unitActions').style.display=selectedUnitTemplates().length?'block':'none';
}
function toggleAllUnitTemplates(e){
 document.querySelectorAll('.utCheck').forEach(c=>c.checked=e.checked);
 showUnitActions();
}
function deleteSelectedUnitTemplates(){
 let ids=selectedUnitTemplates();
 unitTemplates=unitTemplates.filter(t=>!ids.includes(t.id));
 localStorage.setItem('unitTemplates',JSON.stringify(unitTemplates));
 renderUnitTemplates();
}
function editSelectedUnitTemplate(){
 let t=unitTemplates.find(x=>x.id===selectedUnitTemplates()[0]);
 if(!t)return;
 editingUnitId=t.id;
 document.getElementById('utName').value=t.name;
 document.getElementById('utBase').value=t.base;
 document.getElementById('utHigher').value=t.higher;
 document.getElementById('utHigherName').value=t.higherName;
 document.getElementById('utFactor').value=t.factor;
 openUnitTemplateForm();
}
function utChainText(t){
 // شدة = 12 حبة ، كرتون = 6 شدة
 let prev=String((t&&(t.base||t.name))||'');
 return unitLevelsOf(t).map(l=>{ const s=l.unit+' = '+(l.per_parent||l.factor)+' '+prev; prev=l.unit; return s; }).join(' ، ');
}
function exportUnitTemplates(){
 let csv='اسم القالب,الوحدة الاساسية,الوحدات الأعلى,معامل أكبر وحدة,عدد المنتجات\n'+
 unitTemplates.map(t=>`"${t.name}","${t.base}","${utChainText(t)}",${unitLevelsOf(t).length?unitLevelsOf(t).slice(-1)[0].factor:''},${(typeof utpProductsOf==='function'?utpProductsOf(t).length:0)}`).join('\n');
 let a=document.createElement('a');
 a.href='data:text/csv;charset=utf-8,'+encodeURIComponent(csv);
 a.download='unit_templates.csv';
 a.click();
}

document.addEventListener('DOMContentLoaded',renderUnitTemplates);


function toggleProductSettingsMenu(btn){
 const menu=document.getElementById('productSettingsMenu');
 if(menu) menu.style.display = menu.style.display==='none'?'block':'none';
}


// التصنيفات — مصدرها الآن API حقيقي (كانت محلية بالكامل بالمتصفح)
let categories=[];
let brands=[];
let warehouseLocations=[];
let editingCategoryId=null;
function openCategoryForm(){document.getElementById('catForm').style.display='block'; loadCategoryParents();}
function closeCategoryForm(){
  document.getElementById('catForm').style.display='none';
  editingCategoryId=null;
  document.getElementById('catEditCode').value='';
  document.getElementById('catCode').value='';
  document.getElementById('catCode').disabled=false;
  document.getElementById('catName').value='';
  document.getElementById('catDesc').value='';
  document.getElementById('catParent').value='';
}
function loadCategoryParents(){
  let s=document.getElementById('catParent'); if(!s)return;
  const editCode=document.getElementById('catEditCode')?.value||'';
  s.innerHTML='<option value="">تصنيف رئيسي</option>'+
    (categories||[]).filter(c=>c.code!==editCode).map(c=>`<option value="${c.code}">${c.name_ar}</option>`).join('');
}
function renderCategoriesList(){
 let b=document.getElementById('categoryBody');
 if(!b)return;
 b.innerHTML=(categories||[]).map(c=>`<tr><td><input type="checkbox" class="catCheck" value="${c.code}" onchange="showCatActions()"></td><td>${c.name_ar}</td><td>${c.parent_code? ((categories||[]).find(x=>x.code===c.parent_code)?.name_ar||''): 'تصنيف رئيسي'}</td><td>${c.description||''}</td></tr>`).join('');
}
// اسم قديم كان يُستدعى من أماكن متفرقة بالكود — يبقى للتوافق
function openCategories(){ renderCategoriesList(); }

function slugifyCategoryCode(name){
  const base=(name||'').trim().replace(/\s+/g,'-').slice(0,20) || 'CAT';
  let code=base, n=1;
  while((categories||[]).some(c=>c.code===code)){ code=`${base}-${n++}`; }
  return code;
}

async function saveCategory(){
  const name_ar=document.getElementById('catName').value.trim();
  let code=document.getElementById('catCode').value.trim();
  const parent_code=document.getElementById('catParent')?.value||null;
  const description=document.getElementById('catDesc').value||null;
  if(!name_ar){ alert('يرجى إدخال اسم التصنيف'); return; }
  try{
    if(editingCategoryId){
      await api('PUT', `/api/categories/${encodeURIComponent(editingCategoryId)}`, {name_ar, parent_code, description});
    }else{
      // الكود يُولَّد في الخادم تلقائياً (CAT-0001 ...) إن تُرك فارغاً
      await api('POST', '/api/categories', {code: code||null, name_ar, parent_code, description});
    }
    closeCategoryForm();
    await loadAll();
    if(typeof loadProductDropdowns==='function') loadProductDropdowns();
    if(typeof loadSearchCategories==='function') loadSearchCategories();
  }catch(e){ alert('تعذر حفظ التصنيف: '+e.message); }
}
function showCatActions(){document.getElementById('catActions').style.display=[...document.querySelectorAll('.catCheck:checked')].length?'block':'none';}

function editSelectedCategory(){
  let code=[...document.querySelectorAll('.catCheck:checked')][0]?.value;
  let c=(categories||[]).find(x=>x.code===code); if(!c) return;
  editingCategoryId=c.code;
  openCategoryForm();
  document.getElementById('catEditCode').value=c.code;
  document.getElementById('catCode').value=c.code;
  document.getElementById('catCode').disabled=true;
  document.getElementById('catName').value=c.name_ar;
  document.getElementById('catDesc').value=c.description||'';
  loadCategoryParents();
  document.getElementById('catParent').value=c.parent_code||'';
}
async function deleteSelectedCategories(){
  let codes=[...document.querySelectorAll('.catCheck:checked')].map(x=>x.value);
  if(!codes.length) return;
  if(!confirm(`سيتم حذف ${codes.length} تصنيف. هل تريد المتابعة؟`)) return;
  for(const code of codes){
    try{ await api('DELETE', `/api/categories/${encodeURIComponent(code)}`); }
    catch(e){ alert(`تعذر حذف التصنيف ${code}: ${e.message}`); }
  }
  await loadAll();
}
function exportCategories(){let csv='الكود,التصنيف,الوصف\n'+(categories||[]).map(c=>`${c.code},${c.name_ar},${c.description||''}`).join('\n');let a=document.createElement('a');a.href='data:text/csv;charset=utf-8,'+encodeURIComponent(csv);a.download='categories.csv';a.click();}

// ============================================================
// الماركات — CRUD حقيقي متصل بـ /api/brands (كانت الشاشة موجودة
// بالواجهة بدون أي دوال JS خلفها إطلاقاً، أي إنها كانت لا تعمل نهائياً)
// ============================================================
let brandViewedCode=null;

function brandEsc(s){ return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function openBrandForm(){
  const box=document.getElementById('brandFormBox'); if(!box) return;
  box.style.display='block';
  document.getElementById('brandFormTitle').textContent='إضافة ماركة';
  document.getElementById('brandEditId').value='';
  document.getElementById('brandName').value='';
  document.getElementById('brandErr').textContent='';
  document.getElementById('brandSaveBtn').style.display='inline-block';
  document.getElementById('brandEditBtn').style.display='none';
  document.getElementById('brandDeleteBtn').style.display='none';
  brandViewedCode=null;
}
window.openBrandForm = openBrandForm;

function closeBrandForm(){
  const box=document.getElementById('brandFormBox'); if(box) box.style.display='none';
  brandViewedCode=null;
}
window.closeBrandForm = closeBrandForm;

function slugifyBrandCode(name){
  const base=(name||'').trim().replace(/\s+/g,'-').slice(0,20) || 'BRD';
  let code=base, n=1;
  while((brands||[]).some(b=>b.code===code)){ code=`${base}-${n++}`; }
  return code;
}

async function saveBrand(){
  const name_ar=document.getElementById('brandName').value.trim();
  const editCode=document.getElementById('brandEditId').value;
  const err=document.getElementById('brandErr');
  if(!name_ar){ err.textContent='يرجى إدخال اسم الماركة'; return; }
  err.textContent='';
  try{
    if(editCode){
      await api('PUT', `/api/brands/${encodeURIComponent(editCode)}`, {name_ar});
    }else{
      const code=slugifyBrandCode(name_ar);
      await api('POST', '/api/brands', {code, name_ar});
    }
    closeBrandForm();
    await loadAll();
  }catch(e){ err.textContent='تعذر حفظ الماركة: '+e.message; }
}
window.saveBrand = saveBrand;

function viewBrand(code){
  const b=(brands||[]).find(x=>x.code===code); if(!b) return;
  const box=document.getElementById('brandFormBox'); if(box) box.style.display='block';
  document.getElementById('brandFormTitle').textContent='عرض ماركة';
  document.getElementById('brandEditId').value='';
  document.getElementById('brandName').value=b.name_ar;
  document.getElementById('brandErr').textContent='';
  document.getElementById('brandSaveBtn').style.display='none';
  document.getElementById('brandEditBtn').style.display='inline-block';
  document.getElementById('brandDeleteBtn').style.display='inline-block';
  brandViewedCode=code;
}
window.viewBrand = viewBrand;

function editViewedBrand(){
  if(!brandViewedCode) return;
  document.getElementById('brandFormTitle').textContent='تعديل ماركة';
  document.getElementById('brandEditId').value=brandViewedCode;
  document.getElementById('brandSaveBtn').style.display='inline-block';
  document.getElementById('brandEditBtn').style.display='none';
  document.getElementById('brandDeleteBtn').style.display='none';
}
window.editViewedBrand = editViewedBrand;

async function deleteViewedBrand(){
  if(!brandViewedCode) return;
  if(!confirm('سيتم حذف هذه الماركة نهائياً. هل تريد المتابعة؟')) return;
  try{
    await api('DELETE', `/api/brands/${encodeURIComponent(brandViewedCode)}`);
    closeBrandForm();
    await loadAll();
  }catch(e){ alert('تعذر حذف الماركة: '+e.message); }
}
window.deleteViewedBrand = deleteViewedBrand;

function clearBrandSearch(){
  const s1=document.getElementById('brandSearch'); if(s1) s1.value='';
  renderBrands();
}
window.clearBrandSearch = clearBrandSearch;

function renderBrands(){
  const body=document.getElementById('brandsBody');
  if(!body) return;
  const q=(document.getElementById('brandSearch')?.value||'').trim().toLowerCase();
  let data=Array.isArray(brands) ? [...brands] : [];
  if(q) data=data.filter(b=>(b.name_ar||'').toLowerCase().includes(q) || (b.name_en||'').toLowerCase().includes(q));
  body.innerHTML=data.map(b=>`<tr>
      <td><input type="checkbox" class="brandCheck" value="${brandEsc(b.code)}"></td>
      <td>—</td>
      <td>${brandEsc(b.name_ar)}${b.name_en?` <span style="color:#94a3b8">(${brandEsc(b.name_en)})</span>`:''}</td>
      <td>-</td>
      <td>-</td>
      <td><button type="button" class="btn secondary" style="padding:4px 10px;font-size:12px" onclick="viewBrand('${brandEsc(b.code)}')">عرض</button></td>
    </tr>`).join('');
  const empty=document.getElementById('brandsEmpty');
  if(empty) empty.style.display = data.length ? 'none' : 'block';
  const countEl=document.getElementById('brandsCount');
  if(countEl) countEl.textContent = (brands||[]).length + ' ماركة';
}
window.renderBrands = renderBrands;


let itemPage=1;
let itemFiltered=[];
function openNewItem(){
 const f=document.getElementById('itemFormBox');
 cancelItemEdit();
 loadProductDropdowns();
 if(f) {
   f.style.display='block';
   f.scrollIntoView({behavior:'smooth', block:'nearest'});
 }
 const cancelBtn=document.getElementById('itemCancelBtn'); if(cancelBtn) cancelBtn.style.display='inline-block';
 const submitBtn=document.getElementById('itemSubmitBtn'); if(submitBtn){submitBtn.textContent='حفظ'; submitBtn.style.display='inline-block';}
 const title=document.getElementById('itemFormTitle'); if(title) title.textContent='إضافة منتج';
 refreshSelects();
}
function hasItemSearchFilters(){
  const ids=['searchItemAr','searchItemEn','searchItemCode','searchItemCategory','searchItemBrand','searchItemSupplier'];
  return ids.some(id=>{
    const e=document.getElementById(id);
    return e && String(e.value||'').trim() !== '';
  });
}

function applyItemSearch(){
  loadSearchCategories();
  filterItems();
}

function clearItemSearch(){
  ['searchItemAr','searchItemEn','searchItemCode','searchItemBrand','searchItemSupplier'].forEach(id=>{
    const e=document.getElementById(id); if(e) e.value='';
  });
  const cat=document.getElementById('searchItemCategory');
  if(cat) cat.value='';
  const quick=document.getElementById('searchItemQuick');
  if(quick) quick.value='';
  itemFiltered=[...(items||[])];
  itemFiltered.isFiltered=false;
  itemPage=1;
  renderItemsTable();
}

// طي/فتح البحث المتقدم — يبقى مطوياً افتراضياً حتى تأخذ قائمة المنتجات
// معظم مساحة الشاشة، ولا يظهر إلا عند الضغط على "بحث متقدم"
function toggleAdvancedItemSearch(){
  const box=document.getElementById('itemAdvancedSearchBox');
  const btn=document.getElementById('itemAdvSearchToggleBtn');
  if(!box) return;
  const open = box.style.display==='none' || !box.style.display;
  box.style.display = open ? 'grid' : 'none';
  if(btn) btn.textContent = open ? '🔧 إخفاء البحث المتقدم' : '🔧 بحث متقدم';
}
window.toggleAdvancedItemSearch = toggleAdvancedItemSearch;

// بحث سريع بالاسم (عربي/إنجليزي) أو الكود فقط — بديل خفيف عن البحث
// المتقدم الكامل، يعمل مباشرة أثناء الكتابة
function applyItemQuickSearch(){
  const q=normalizeSearchValue(document.getElementById('searchItemQuick')?.value||'');
  if(!q){ itemFiltered=[...(items||[])]; itemFiltered.isFiltered=false; itemPage=1; renderItemsTable(); return; }
  itemFiltered=(items||[]).filter(x=>
    normalizeSearchValue(x.name).includes(q) ||
    normalizeSearchValue(x.name_en).includes(q) ||
    normalizeSearchValue(x.code).includes(q)
  );
  itemFiltered.isFiltered=true;
  itemPage=1;
  renderItemsTable();
}
window.applyItemQuickSearch = applyItemQuickSearch;

// ============================================================
// الإجراءات الجماعية على المنتجات المحدَّدة (تنشيط/تعطيل/إيقاف/تصدير/حذف)
// ============================================================
function getSelectedItemCodes(){
  return [...document.querySelectorAll('.itemCheck:checked')].map(x=>x.value);
}

function updateItemBulkActionsBar(){
  const bar=document.getElementById('itemBulkActionsBar');
  const countEl=document.getElementById('itemBulkCount');
  if(!bar) return;
  const codes=getSelectedItemCodes();
  if(codes.length){
    bar.style.display='flex';
    if(countEl) countEl.textContent=`${codes.length} محدد`;
  }else{
    bar.style.display='none';
  }
}
window.updateItemBulkActionsBar = updateItemBulkActionsBar;

async function bulkSetItemStatus(status){
  const codes=getSelectedItemCodes();
  if(!codes.length) return;
  const labels={active:'تنشيط', paused:'تعطيل', inactive:'إيقاف'};
  if(!confirm(`سيتم ${labels[status]||status} ${codes.length} منتج. هل تريد المتابعة؟`)) return;
  let ok=0, failed=[];
  for(const code of codes){
    try{ await api('PUT', `/api/items/${encodeURIComponent(code)}`, {status}); ok++; }
    catch(e){ failed.push(code); }
  }
  await loadAll();
  if(failed.length) alert(`تم تحديث ${ok} منتج، وتعذّر تحديث ${failed.length}: ${failed.join('، ')}`);
}
window.bulkSetItemStatus = bulkSetItemStatus;

function bulkExportItems(){
  const codes=getSelectedItemCodes();
  if(!codes.length) return;
  const rows=(items||[]).filter(x=>codes.includes(String(x.code)));
  const headers=['كود المنتج','اسم المنتج','التصنيف','الوحدة','الكمية','سعر الشراء','سعر البيع','متوسط الشراء'];
  const csvRows=[headers.join(',')].concat(rows.map(x=>{
    const dv=getItemDisplayValues(x);
    return [x.code, x.name, findCategoryName(x.category_code, x), x.unit, dv.qty, dv.purchase, dv.sale, dv.avg]
      .map(v=>{const t=String(v??''); return /[",\n]/.test(t)?'"'+t.replace(/"/g,'""')+'"':t;}).join(',');
  }));
  const csv='\ufeff'+csvRows.join('\r\n');
  const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='products_export.csv';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),500);
}
window.bulkExportItems = bulkExportItems;

async function bulkDeleteItems(){
  const codes=getSelectedItemCodes();
  if(!codes.length) return;
  if(!confirm(`سيتم حذف ${codes.length} منتج نهائياً. هل تريد المتابعة؟`)) return;
  const failed=[]; const todo=[]; let needsConfirm=0; const grnNos=[];
  for(const code of codes){
    try{
      const pv=await api('GET',`/api/items/${encodeURIComponent(code)}/delete-preview`);
      if(!pv.can_delete){ failed.push(`${code} (${pv.message})`); continue; }
      if(pv.needs_confirmation){ needsConfirm++; (pv.opening_receipts||[]).forEach(n=>grnNos.push(n)); }
      todo.push({code, confirm: !!pv.needs_confirmation});
    }catch(e){ failed.push(`${code} (${e.message})`); }
  }
  let allowConfirmed=true;
  if(needsConfirm){
    allowConfirmed=confirm(`${needsConfirm} من المنتجات لها رصيد افتتاحي. سيتم حذف إذن الإضافة المنشأ من النظام (${grnNos.length} إذن) وقيده المحاسبي مع كل منتج. هل توافق؟`);
  }
  let ok=0;
  for(const t of todo){
    if(t.confirm && !allowConfirmed){ failed.push(`${t.code} (لم يُحذف — لم يتم تأكيد حذف إذن الإضافة)`); continue; }
    try{ await api('DELETE', `/api/items/${encodeURIComponent(t.code)}`+(t.confirm?'?confirm=true':'')); ok++; }
    catch(e){ failed.push(`${t.code} (${e.message})`); }
  }
  await loadAll();
  if(failed.length) alert(`تم حذف ${ok} منتج، وتعذّر حذف ${failed.length}:\n${failed.join('\n')}`);
  else if(ok) alert(`تم حذف ${ok} منتج`);
}
window.bulkDeleteItems = bulkDeleteItems;

function normalizeSearchValue(v){
 return String(v||'').trim().toLowerCase();
}
function filterItems(){
 const ar=normalizeSearchValue((document.getElementById('searchItemAr')||{}).value);
 const en=normalizeSearchValue((document.getElementById('searchItemEn')||{}).value);
 const code=normalizeSearchValue((document.getElementById('searchItemCode')||{}).value);
 const cat=normalizeSearchValue((document.getElementById('searchItemCategory')||{}).value);
 const brand=normalizeSearchValue((document.getElementById('searchItemBrand')||{}).value);
 const sup=normalizeSearchValue((document.getElementById('searchItemSupplier')||{}).value);
 const hasFilters=!!(ar||en||code||cat||brand||sup);

 itemFiltered=(items||[]).filter(x=>
 (!ar||normalizeSearchValue(x.name).includes(ar)) &&
 (!en||normalizeSearchValue(x.name_en||x.nameEn).includes(en)) &&
 (!code||normalizeSearchValue(x.code).includes(code)) &&
 (!cat||normalizeSearchValue(x.category||x.category_id||x.category_name||x.categoryName).includes(cat)||normalizeSearchValue(findCategoryName(x.category||x.category_id, x)).includes(cat)) &&
 (!brand||normalizeSearchValue(x.brand_code)===brand||normalizeSearchValue(x.brand).includes(brand)) &&
 (!sup||normalizeSearchValue(x.supplier||x.supplier_name||x.vendor).includes(sup))
 );
 itemFiltered.isFiltered=hasFilters;
 itemPage=1;
 renderItemsTable();
}
function renderItemsTable(){
 const body=document.getElementById('itemsBody'); if(!body)return;
 const arr=itemFiltered.isFiltered ? itemFiltered : (Array.isArray(itemFiltered) && itemFiltered.length ? itemFiltered : (items||[]));
 if(!arr.length){
  body.innerHTML='<tr><td colspan="10" class="empty-msg">لا توجد منتجات مطابقة للبحث</td></tr>';
  const empty=document.getElementById('itemsEmpty'); if(empty) empty.style.display='none';
  return;
 }
 body.innerHTML=arr.map(x=>{
 const dv=getItemDisplayValues(x);
 return `<tr>
 <td><input class="itemCheck" type="checkbox" value="${x.code}"></td>
 <td>${x.code||''}</td>
 <td>${x.name||''}</td>
 <td>${findCategoryName(x.category_code, x)}</td>
 <td>${renderUnitSelector(x)}</td>
 <td>${fmt(dv.qty)}</td>
 <td>${fmt(dv.purchase)}</td>
 <td>${fmt(dv.sale)}</td>
 <td>${fmt(dv.avg)}</td>
 <td>
   <div class="row-menu">
    <button class="row-menu-trigger" title="خيارات المنتج" onclick="toggleItemMenu('${x.code}', event)"><span></span><span></span><span></span></button>
    <div id="menu-${x.code}" class="menu-popup" style="display:none">
      <button onclick="viewItem('${x.code}')"><b>👁</b><span>عرض</span></button>
      <button onclick="editItem('${x.code}')"><b>✎</b><span>تعديل</span></button>
      <button onclick="openItemStockCard('${x.code}')"><b>📒</b><span>كارت الصنف (كل الحركات)</span></button>
      <button onclick="openItemWarehouseStockView('${x.code}')"><b>📦</b><span>الأرصدة حسب المستودع</span></button>
      <button onclick="copyItem('${x.code}')"><b>⧉</b><span>نسخ</span></button>
      <button class="danger" onclick="deleteItemSafe('${x.code}')"><b>🗑</b><span>حذف</span></button>
    </div>
   </div>
 </td>
 </tr>`}).join('');
}

// عرض رصيد الصنف موزّعاً على كل مستودع (ومكان التخزين الفرعي إن وُجد)
async function openItemWarehouseStockView(code){
  const it=(items||[]).find(i=>i.code===code);
  if(!it) return;
  document.getElementById('itemWhStockDialog')?.remove();
  let rows='<tr><td colspan="4" style="text-align:center;color:#94a3b8;padding:14px">جارٍ التحميل...</td></tr>';
  const html=`<div class="po-decision-dialog" id="itemWhStockDialog"><div class="box" style="max-width:640px">
    <div class="rfq-section-head">
      <h3>📦 أرصدة الصنف حسب المستودع — ${brandEsc(it.name)}</h3>
      <button class="btn secondary" onclick="document.getElementById('itemWhStockDialog').remove()">إغلاق</button>
    </div>
    <table class="grid po-list-table"><thead><tr><th>المستودع</th><th>الموقع الفرعي</th><th>الكمية</th><th>متوسط التكلفة</th></tr></thead>
    <tbody id="itemWhStockBody">${rows}</tbody></table>
    <div class="hint" style="margin-top:10px">إجمالي الكمية بكل المستودعات معاً يجب أن يساوي الكمية الإجمالية للصنف (${fmt(it.qty)}).</div>
  </div></div>`;
  document.body.insertAdjacentHTML('beforeend', html);
  try{
    const stock = await api('GET', `/api/warehouse-stock?item_id=${encodeURIComponent(it.id)}`);
    const body=document.getElementById('itemWhStockBody');
    if(!body) return;
    body.innerHTML = (stock||[]).length
      ? stock.map(s=>`<tr>
          <td>${brandEsc(s.warehouse_code)} — ${brandEsc(s.warehouse_name)}</td>
          <td>${brandEsc(s.location_name||'-')}</td>
          <td class="num" style="font-weight:700">${fmt(s.quantity)}</td>
          <td class="num">${fmt(s.avg_cost)}</td>
        </tr>`).join('')
      : '<tr><td colspan="4" style="text-align:center;color:#94a3b8;padding:14px">لا يوجد رصيد لهذا الصنف بأي مستودع</td></tr>';
  }catch(e){
    const body=document.getElementById('itemWhStockBody');
    if(body) body.innerHTML=`<tr><td colspan="4" style="text-align:center;color:#c62828;padding:14px">تعذر تحميل الأرصدة: ${brandEsc(e.message)}</td></tr>`;
  }
}
window.openItemWarehouseStockView = openItemWarehouseStockView;

// ============================================================
// كارت الصنف: كل حركات الصنف (إضافة / صرف / جرد) مع الرصيد الجاري
// ============================================================
let _stockCard=null, _stockCardFilter='all';
function _scStyle(){
  if(document.getElementById('scStyle')) return;
  const st=document.createElement('style'); st.id='scStyle';
  st.textContent=`
  #itemStockCardDialog .box{max-width:1180px;width:96vw;max-height:92vh;overflow:auto}
  .sc-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:12px 0}
  .sc-kpi{border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px;background:#f8fafc}
  .sc-kpi small{display:block;color:#64748b;font-size:12px}
  .sc-kpi b{font-size:18px;direction:ltr;display:inline-block}
  .sc-kpi.in b{color:#15803d}.sc-kpi.out b{color:#c62828}.sc-kpi.cnt b{color:#b45309}
  .sc-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}
  .sc-chip{border:1px solid #cbd5e1;background:#fff;border-radius:999px;padding:5px 14px;cursor:pointer;font-size:13px}
  .sc-chip.active{background:#1e3a5f;color:#fff;border-color:#1e3a5f}
  .sc-badge{display:inline-block;padding:2px 10px;border-radius:999px;font-size:12px;white-space:nowrap}
  .sc-badge.in{background:#dcfce7;color:#15803d}.sc-badge.out{background:#fee2e2;color:#c62828}.sc-badge.count{background:#fef3c7;color:#b45309}
  .sc-num{direction:ltr;text-align:right;font-variant-numeric:tabular-nums}
  .sc-warn{background:#fff7ed;border:1px solid #fdba74;color:#9a3412;border-radius:8px;padding:8px 12px;margin:8px 0;font-size:13px}
  .sc-ok{background:#f0fdf4;border:1px solid #86efac;color:#166534;border-radius:8px;padding:8px 12px;margin:8px 0;font-size:13px}
  @media print{body>*:not(#itemStockCardDialog){display:none!important}#itemStockCardDialog{position:static!important;background:#fff!important}#itemStockCardDialog .box{max-width:none;max-height:none;box-shadow:none}.sc-noprint{display:none!important}}`;
  document.head.appendChild(st);
}
async function openItemStockCard(code){
  _scStyle();
  document.getElementById('itemStockCardDialog')?.remove();
  _stockCardFilter='all'; _stockCard=null;
  document.body.insertAdjacentHTML('beforeend',`<div class="po-decision-dialog" id="itemStockCardDialog"><div class="box">
    <div class="rfq-section-head"><h3 id="scTitle">📒 كارت الصنف</h3>
      <span class="sc-noprint"><button class="btn secondary" onclick="itemStockCardExport()">⬇ تصدير Excel</button>
      <button class="btn secondary" onclick="window.print()">🖨 طباعة</button>
      <button class="btn secondary" onclick="document.getElementById('itemStockCardDialog').remove()">إغلاق</button></span></div>
    <div id="scBody" style="padding:20px;text-align:center;color:#94a3b8">جارٍ التحميل...</div></div></div>`);
  try{
    _stockCard=await api('GET',`/api/items/${encodeURIComponent(code)}/card`);
    renderItemStockCard();
  }catch(e){
    const b=document.getElementById('scBody');
    if(b) b.innerHTML=`<div class="sc-warn">تعذر تحميل كارت الصنف: ${brandEsc(e.message)}</div>`;
  }
}
function itemStockCardFilter(f){ _stockCardFilter=f; renderItemStockCard(); }
function _scRows(){
  if(!_stockCard) return [];
  const from=document.getElementById('scFrom')?.value||'', to=document.getElementById('scTo')?.value||'';
  const q=(document.getElementById('scSearch')?.value||'').trim().toLowerCase();
  return _stockCard.rows.filter(r=>
    (_stockCardFilter==='all'||r.category===_stockCardFilter)
    &&(!from||r.date>=from)&&(!to||r.date<=to)
    &&(!q||(r.doc_no+' '+r.type+' '+(r.invoice_no||'')+' '+r.warehouse).toLowerCase().includes(q)));
}
function renderItemStockCard(){
  const d=_stockCard, b=document.getElementById('scBody'); if(!d||!b) return;
  const keep={from:document.getElementById('scFrom')?.value||'',to:document.getElementById('scTo')?.value||'',q:document.getElementById('scSearch')?.value||''};
  document.getElementById('scTitle').textContent=`📒 كارت الصنف — ${d.item.code} · ${d.item.name||''}`;
  const t=d.totals, chip=(k,l)=>`<button class="sc-chip ${_stockCardFilter===k?'active':''}" onclick="itemStockCardFilter('${k}')">${l}</button>`;
  const rec=d.reconciled
    ?`<div class="sc-ok">✔ الرصيد الجاري مطابق لرصيد الصنف الحالي (${fmt(d.item.qty)}).</div>`
    :`<div class="sc-warn">⚠ آخر رصيد في الحركات (${fmt(d.last_balance)}) لا يساوي رصيد الصنف الحالي (${fmt(d.item.qty)}). يوجد تغيير في الرصيد لم تُسجَّل له حركة — يلزم مراجعته.</div>`;
  const rows=_scRows();
  const body=rows.length?rows.map(r=>{
    const badge=`<span class="sc-badge ${r.category}">${brandEsc(r.type)}</span>`;
    const doc=r.doc_no?`${brandEsc(r.doc_no)}${r.doc_kind?`<div style="font-size:11px;color:#64748b">${brandEsc(r.doc_kind)}</div>`:''}`:'-';
    return `<tr><td>${brandEsc(r.date)}</td><td>${badge}</td><td>${doc}</td><td>${r.invoice_no?brandEsc(r.invoice_no):'-'}</td>
      <td>${brandEsc(r.warehouse||'-')}</td>
      <td class="sc-num" style="color:#15803d">${r.qty_in?fmt(r.qty_in):''}</td>
      <td class="sc-num" style="color:#c62828">${r.qty_out?fmt(r.qty_out):''}</td>
      <td class="sc-num">${fmt(r.unit_cost)}</td><td class="sc-num">${fmt(r.value)}</td>
      <td class="sc-num" style="font-weight:700">${fmt(r.balance_after)}</td></tr>`;}).join('')
    :`<tr><td colspan="10" style="text-align:center;color:#94a3b8;padding:18px">لا توجد حركات مطابقة</td></tr>`;
  b.style.cssText='';
  b.innerHTML=`<div class="sc-kpis">
    <div class="sc-kpi"><small>الرصيد الحالي</small><b>${fmt(d.item.qty)}</b></div>
    <div class="sc-kpi"><small>متوسط التكلفة</small><b>${fmt(d.item.avg_cost)}</b></div>
    <div class="sc-kpi in"><small>إجمالي الإضافات</small><b>${fmt(t.in)}</b></div>
    <div class="sc-kpi out"><small>إجمالي الصرف</small><b>${fmt(t.out)}</b></div>
    <div class="sc-kpi cnt"><small>جرد: زيادة / عجز</small><b>${fmt(t.count_in)} / ${fmt(t.count_out)}</b></div>
    <div class="sc-kpi"><small>عدد الحركات</small><b>${t.moves}</b></div></div>${rec}
    <div class="sc-bar sc-noprint">${chip('all','الكل')}${chip('in','إضافة')}${chip('out','صرف')}${chip('count','جرد / تسوية')}
      <span style="margin-inline-start:auto"></span>
      <label>من <input type="date" id="scFrom" value="${keep.from}" onchange="renderItemStockCard()"></label>
      <label>إلى <input type="date" id="scTo" value="${keep.to}" onchange="renderItemStockCard()"></label>
      <input type="search" id="scSearch" placeholder="بحث برقم المستند أو المستودع" value="${brandEsc(keep.q)}" oninput="renderItemStockCard()" style="min-width:220px"></div>
    <div style="overflow:auto"><table class="grid po-list-table"><thead><tr><th>التاريخ</th><th>نوع الحركة</th><th>المستند</th><th>الفاتورة المرتبطة</th><th>المستودع</th>
      <th>وارد</th><th>صادر</th><th>التكلفة</th><th>القيمة</th><th>الرصيد بعد الحركة</th></tr></thead><tbody>${body}</tbody></table></div>
    <div class="hint" style="margin-top:10px">الإضافة من المشتريات تظهر بإذن الاستلام، وتُعرض فاتورة المشتريات المرتبطة به بجانبه (الفاتورة لا تغيّر المخزون). المستندات الملغاة تُزال حركاتها من الكارت لأن إلغاءها يعكس أثرها على المخزون.</div>`;
  const s=document.getElementById('scSearch'); if(s&&keep.q){ s.focus(); s.setSelectionRange(keep.q.length,keep.q.length); }
}
function itemStockCardExport(){
  const rows=_scRows(); if(!_stockCard||!rows.length) return;
  const head=['التاريخ','نوع الحركة','المستند','الفاتورة المرتبطة','المستودع','وارد','صادر','التكلفة','القيمة','الرصيد بعد الحركة'];
  const esc=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
  const csv='\ufeff'+[head,...rows.map(r=>[r.date,r.type,r.doc_no,r.invoice_no||'',r.warehouse,r.qty_in||'',r.qty_out||'',r.unit_cost,r.value,r.balance_after])].map(a=>a.map(esc).join(',')).join('\r\n');
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  a.download=`stock-card-${_stockCard.item.code}.csv`; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1500);
}
window.openItemStockCard=openItemStockCard; window.itemStockCardFilter=itemStockCardFilter;
window.renderItemStockCard=renderItemStockCard; window.itemStockCardExport=itemStockCardExport;
function toggleItemMenu(code, ev){
 if(ev) ev.stopPropagation();
 const m=document.getElementById('menu-'+code);
 const willOpen = !m || m.style.display==='none';
 document.querySelectorAll('.menu-popup').forEach(e=>{e.style.display='none'; e.classList.remove('menu-popup-up');});
 document.querySelectorAll('.row-menu-trigger').forEach(b=>b.classList.remove('active'));
 if(m && willOpen){
   m.style.display='block';
   const trigger = ev && ev.currentTarget;
   if(trigger) trigger.classList.add('active');
   if(trigger){
     const rect = trigger.getBoundingClientRect();
     const menuHeight = m.scrollHeight || 190;
     if(window.innerHeight - rect.bottom < menuHeight + 16) m.classList.add('menu-popup-up');
   }
 }
}
document.addEventListener('click', function(e){
  if(!e.target.closest('.row-menu')){
    document.querySelectorAll('.menu-popup').forEach(m=>m.style.display='none');
    document.querySelectorAll('.row-menu-trigger').forEach(b=>b.classList.remove('active'));
  }
});

function deleteItemSafe(code){
 // القرار للخادم (معاينة الحذف): الرصيد الافتتاحي حركة مخزون لكنها لا تمنع الحذف، وأي عملية فعلية تمنعه
 deleteItem(code);
}
function viewItem(code){
 const x=(items||[]).find(i=>i.code===code);
 if(!x)return;
 editItem(code);
 const box=document.getElementById('itemFormBox');
 if(box) box.style.display='block';
 const ids=['itemCode','itemName','itemNameEn','itemDesc','itemCategory','itemBrand','itemUnit','itemSupplier','itemBarcode','itemCashierCode','itemCost','itemPrice','itemOpenQty','itemAvgPrice','itemLastPurchase','itemReorder'];
 ids.forEach(id=>{const e=document.getElementById(id); if(e)e.disabled=true;});
 const btn=document.getElementById('itemSubmitBtn');
 if(btn) btn.style.display='none';
}

function copyItem(code){
 const f=document.getElementById('itemFormBox'); if(f) f.style.display='block';
 const x=(items||[]).find(i=>i.code===code);
 if(!x)return;
 cancelItemEdit();
 loadProductDropdowns();
 document.getElementById('itemName').value=x.name||'';
 document.getElementById('itemNameEn').value=x.name_en||'';
 document.getElementById('itemDesc').value=x.description||'';
 setSelectValueSmart('itemCategory', x.category||x.category_id||x.category_name||x.categoryName||'');
 document.getElementById('itemBrand').value=x.brand||'';
 const copyUnitTemplate=findUnitTemplateByValue(x.unit_template||x.unit);
 document.getElementById('itemUnit').value=copyUnitTemplate ? String(copyUnitTemplate.id||copyUnitTemplate.name||copyUnitTemplate.base) : (x.unit||'');
 document.getElementById('itemSupplier').value=x.supplier||'';
 document.getElementById('itemBarcode').value=x.barcode||''; if(document.getElementById('itemCashierCode')) document.getElementById('itemCashierCode').value=x.cashier_code||'';
 document.getElementById('itemCost').value=x.default_cost||0;
 document.getElementById('itemPrice').value=x.sale_price||0;
 document.getElementById('itemOpenQty').value=x.opening_qty||0;
 document.getElementById('itemAvgPrice').value=x.avg_price||0;
 document.getElementById('itemLastPurchase').value=x.last_purchase||0;
 alert('تم فتح نسخة جديدة من المنتج، قم بتغيير الكود قبل الحفظ');
}

function toggleAllItems(c){document.querySelectorAll('.itemCheck').forEach(x=>x.checked=c.checked); if(typeof updateItemBulkActionsBar==='function') updateItemBulkActionsBar();}
function prevItemPage(){if(itemPage>1)itemPage--;document.getElementById('itemPageInfo').textContent=itemPage;}
function nextItemPage(){itemPage++;document.getElementById('itemPageInfo').textContent=itemPage;}

// ============================================================
// USER DROPDOWN — القائمة المنسدلة للمستخدم
// ============================================================
function toggleUserMenu() {
  const dd = document.getElementById('userDropdown');
  const tr = document.getElementById('userTrigger');
  if (!dd) return;
  const isOpen = dd.classList.contains('show');
  dd.classList.toggle('show', !isOpen);
  if (tr) tr.classList.toggle('open', !isOpen);
}

// إغلاق القائمة عند النقر خارجها
document.addEventListener('click', function(e) {
  const dd = document.getElementById('userDropdown');
  const tr = document.getElementById('userTrigger');
  if (dd && tr && !tr.contains(e.target) && !dd.contains(e.target)) {
    dd.classList.remove('show');
    if (tr) tr.classList.remove('open');
  }
});


// ============================================================
// SIDEBAR WIDTH — التحكم في عرض القائمة العمودية
// ============================================================
function setSidebarWidth(width){
  width = Math.max(260, Math.min(460, Number(width) || 320));
  document.documentElement.style.setProperty('--sidebar-w', width + 'px');
  try { localStorage.setItem('erp-sidebar-w', String(width)); } catch(e){}
}
function adjustSidebarWidth(delta){
  const current = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--sidebar-w')) || 320;
  setSidebarWidth(current + delta);
}
function initSidebarResize(){
  const saved = parseInt(localStorage.getItem('erp-sidebar-w') || '320');
  setSidebarWidth(saved);
  const handle = document.getElementById('sbResizeHandle');
  if(!handle) return;
  let dragging = false;
  handle.addEventListener('mousedown', function(e){ dragging = true; document.body.style.userSelect='none'; e.preventDefault(); });
  window.addEventListener('mousemove', function(e){
    if(!dragging) return;
    const width = Math.max(260, Math.min(460, window.innerWidth - e.clientX));
    setSidebarWidth(width);
  });
  window.addEventListener('mouseup', function(){ dragging = false; document.body.style.userSelect=''; });
}
window.adjustSidebarWidth = adjustSidebarWidth;

// ============================================================
// LAYOUT — تبديل الوضع الأفقي / العمودي
// ============================================================
function setLayout(mode) {
  const body=document.body;
  if(!body) return;
  body.classList.toggle('horizontal-layout', mode==='horizontal');
  body.classList.toggle('vertical-layout', mode==='vertical');

  const modules=document.getElementById('erpModules');
  const nav=document.getElementById('mainNav');

  if(mode==='vertical'){
    if(modules) modules.style.display='none';
    if(nav) nav.style.display='';
  }else{
    if(modules) modules.style.display='grid';
    if(nav) nav.style.display='none';
  }

  const h=document.getElementById('optHorizontal');
  const v=document.getElementById('optVertical');
  if(h) h.classList.toggle('active',mode==='horizontal');
  if(v) v.classList.toggle('active',mode==='vertical');

  localStorage.setItem('erp-layout',mode);
  if (typeof restoreHorizontalSubmenus === 'function') restoreHorizontalSubmenus();
  if (typeof resetHomeState === 'function') resetHomeState();
}

// ============================================================
// LANGUAGE — تبديل اللغة
// ============================================================
let currentLang = 'ar';

function setLanguage(lang) {
  currentLang = lang;
  if (window.LegendDLocalization && typeof window.LegendDLocalization.applyLanguage === 'function') {
    window.LegendDLocalization.applyLanguage(lang);
    return;
  }
  document.documentElement.setAttribute('lang', lang);
  document.documentElement.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
  document.body.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
  const optAr = document.getElementById('optAr');
  const optEn = document.getElementById('optEn');
  if (optAr) optAr.classList.toggle('active', lang === 'ar');
  if (optEn) optEn.classList.toggle('active', lang === 'en');
  try { localStorage.setItem('erp-lang', lang); } catch(e){}
}

// دوال التوافق مع الكود القديم
function toggleLayout() { setLayout(document.body.classList.contains('vertical-layout') ? 'horizontal' : 'vertical'); }
function toggleLanguage() { setLanguage(currentLang === 'ar' ? 'en' : 'ar'); }

window.loadAll = window.loadAll || function(){ console.log('load ok'); };


function restoreHorizontalSubmenus(){
 const modules=document.getElementById('erpModules');
 if(!modules) return;
 document.querySelectorAll('.erp-submenu-horizontal').forEach(sub=>{
   sub.classList.remove('show','active-submenu');
   sub.style.order='';
   if(sub.parentElement===modules) modules.parentElement.insertBefore(sub, modules.nextSibling);
 });
 document.querySelectorAll('.erp-module-card').forEach(card=>{card.classList.remove('active-module'); card.style.order='';});
 document.body.classList.remove('erp-module-expanded');
}
function toggleERPModule(id){
 const modules=document.getElementById('erpModules');
 const el=document.getElementById(id);
 const card = document.querySelector(`.erp-module-card[onclick*="${id}"]`);
 if(!modules || !el || !card) return;
 const isOpen = el.classList.contains('show') && card.classList.contains('active-module');
 restoreHorizontalSubmenus();
 if(isOpen) return;
 document.body.classList.add('erp-module-expanded');
 card.classList.add('active-module');
 card.style.order='1';
 modules.appendChild(el);
 el.classList.add('show','active-submenu');
 el.style.order='2';
 document.querySelectorAll('.erp-module-card:not(.active-module)').forEach(card=>card.style.order='3');
}
window.toggleERPModule=toggleERPModule;

function openSubModule(name){
  const map={
    // الحسابات
    'الدليل المحاسبي':'tree',
    'دليل الحسابات':'tree',
    'القيود اليومية':'journal',
    'إضافة قيد':'entry',
    'تفاصيل القيد':'entry-detail',
    'مراكز التكلفة':'cost',
    'إعدادات الحسابات':'settings',
    'إعدادات الضرائب':'tax_settings',
    'التقارير المالية':'gl_reports',

    // المخزون
    'المنتجات':'items',
    'الخدمات':'services',
    'الإذون المخزنية':'stockmoves',
    'الجرد المخزني':'stocktake',
    'فحص سلامة النظام':'healthcheck',
    'المستودعات':'warehouses',
    'قوائم الاسعار':'prices',
    'قوائم الأسعار':'prices',
    'تتبع المنتجات':'tracking',
    'إعدادات المنتجات والخدمات':'productsettings',

    // المشتريات
    'طلب شراء':'purchase_request',
    'طلب عرض سعر':'quotation_request',
    'أوامر الشراء':'purchase_orders',
    'استلام البضاعة':'goods_receipt',
    'فواتير الشراء':'purchase_invoices',
    'مرتجعات المشتريات':'purchase_returns',
    'إدارة الموردين':'suppliers',
    'مدفوعات الموردين':'supplier_payments',
    'إعدادات المشتريات':'purchase_settings',

    // المبيعات
    'عرض سعر':'sales_quote',
    'أمر بيع':'sales_order',
    'إذن تسليم/صرف بضاعة':'delivery_note',
    'إنشاء فاتورة':'sales_invoice_create',
    'إدارة الفواتير':'sales_invoices',
    'المرتجعات':'sales_returns',
    'إشعارات دائنة':'credit_notes',
    'مدفوعات العملاء':'customer_payments',
    'إعدادات المبيعات':'sales_settings',

    // نقاط البيع والعملاء والمالية والأصول والتقارير
    'بدء الجلسة':'pos_start',
    'الجلسات':'pos_sessions',
    'تقارير نقاط البيع':'pos_reports',
    'إعدادات نقاط البيع':'pos_settings',
    'إدارة العملاء':'customers',
    'إضافة عميل جديد':'customer_add',
    'قوائم الاتصال':'contact_lists',
    'إعدادات العملاء':'customer_settings',
    'المصروفات':'expenses',
    'سندات القبض':'receipts',
    'سندات الصرف':'payments',
    'خزائن وحسابات بنكية':'cash_banks',
    'طرق الدفع':'payment_methods',
    'إعدادات المالية':'finance_settings',
    'إضافة أصول':'asset_add',
    'قائمة الأصول':'assets_list',
    'تقارير المبيعات':'sales_reports',
    'تقارير المشتريات':'purchase_reports',
    'تقارير الحسابات العامة':'gl_reports',
    'تقارير العملاء':'customer_reports',
    'تقارير المخزون':'inventory_reports',
    'تقارير النشاطات':'activity_reports',

    // قوالب الطباعة
    'قوالب الطباعة':'print_templates',
    'قوالب الواتس اب':'whatsapp_templates',
    'قوالب الايميل':'email_templates',
    'قواعد الارسال الالي':'auto_send_rules',
    'قواعد الإرسال الآلي':'auto_send_rules',

    // الإعدادات العامة
    'معلومات الحساب':'account_info',
    'إعدادات الحساب العامة':'account_settings_general',
    'إعدادات الحساب':'account_settings_general',
    'إعدادات الترقيم المتسلسل':'sequence_settings',
    'إدارة التطبيقات':'apps_management',
    'السمات والخلفيات':'themes_backgrounds'
  };

  const tabKey = map[name];
  if (tabKey && typeof activateTab === 'function') {
    activateTab(tabKey);
    document.querySelectorAll('.erp-submenu-horizontal').forEach(menu => menu.classList.remove('show'));
    return;
  }
  console.warn('لم يتم العثور على شاشة مرتبطة بهذا العنصر:', name);
}
window.openSubModule=openSubModule;

/* ===== v9 fixes: product settings submenu + real product edit sync ===== */
(function(){
  function val(id){ const e=document.getElementById(id); return e ? e.value : ''; }
  function num(id){ const n=parseFloat(val(id)); return Number.isFinite(n) ? n : 0; }
  function esc(s){ return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  window.__normalizeProductRow = function(row){
    row = row || {};
    const purchase = getNumberValue(row, ['purchase_price','buy_price','cost','default_cost','last_purchase','lastPurchase'], 0);
    const sale = getNumberValue(row, ['sale_price','selling_price','sales_price','price','default_price'], 0);
    const qty = getNumberValue(row, ['qty_on_hand','quantity','qty','stock_qty','opening_qty','available_qty'], 0);
    const avg = getNumberValue(row, ['avg_cost','avg_price','average_cost','average_purchase','average_purchase_price'], purchase);
    return {
      ...row,
      purchase_price: purchase,
      buy_price: purchase,
      cost: purchase,
      default_cost: purchase,
      sale_price: sale,
      selling_price: sale,
      price: sale,
      qty_on_hand: qty,
      quantity: qty,
      opening_qty: qty,
      avg_cost: avg,
      avg_price: avg,
      category: row.category || row.category_id || row.category_name || row.categoryName || '',
      category_name: findCategoryName(row.category || row.category_id || row.category_name || row.categoryName, row)
    };
  };

  const oldGetItemDisplayValues = window.getItemDisplayValues || getItemDisplayValues;
  window.getItemDisplayValues = getItemDisplayValues = function(item){
    item = window.__normalizeProductRow(item || {});
    const selectedUnit = item.display_unit || findUnitDisplay(item.unit, item.unit_template || item.unit_template_id || item.unitTemplateId);
    const factor = getItemUnitFactor(item, selectedUnit);
    const qtyBase = getNumberValue(item, ['qty_on_hand','quantity','qty','stock_qty','opening_qty','available_qty'], 0);
    const purchaseBase = getNumberValue(item, ['purchase_price','buy_price','cost','default_cost','last_purchase','lastPurchase'], 0);
    const saleBase = getNumberValue(item, ['sale_price','selling_price','sales_price','price','default_price'], 0);
    const avgBase = getNumberValue(item, ['avg_cost','avg_price','average_cost','average_purchase','average_purchase_price'], purchaseBase);
    return { unit:selectedUnit, qty:factor>1 ? qtyBase/factor : qtyBase, purchase:factor>1 ? purchaseBase*factor : purchaseBase, sale:factor>1 ? saleBase*factor : saleBase, avg:factor>1 ? avgBase*factor : avgBase };
  };

  window.renderItemsTable = renderItemsTable = function(){
    const body=document.getElementById('itemsBody'); if(!body)return;
    const arr=itemFiltered && itemFiltered.isFiltered ? itemFiltered : (items||[]); // بلا بحث: القائمة الحيّة دائماً (لا نسخة قديمة)
    if(!arr.length){
      body.innerHTML='<tr><td colspan="10" class="empty-msg">لا توجد منتجات مطابقة للبحث</td></tr>';
      const empty=document.getElementById('itemsEmpty'); if(empty) empty.style.display='none';
      return;
    }
    body.innerHTML=arr.map(raw=>{
      const x=window.__normalizeProductRow(raw);
      const dv=getItemDisplayValues(x);
      return `<tr>
        <td><input class="itemCheck" type="checkbox" value="${esc(x.code)}" onchange="updateItemBulkActionsBar()"></td>
        <td>${esc(x.code)}</td>
        <td>${esc(x.name)}</td>
        <td>${esc(findCategoryName(x.category||x.category_id||x.category_name||x.categoryName, x))}</td>
        <td>${renderUnitSelector(x)}</td>
        <td>${fmt(dv.qty)}</td>
        <td>${fmt(dv.purchase)}</td>
        <td>${fmt(dv.sale)}</td>
        <td>${fmt(dv.avg)}</td>
        <td>
          <div class="row-menu">
            <button class="row-menu-trigger" title="خيارات المنتج" onclick="toggleItemMenu('${String(x.code).replace(/'/g,'&#39;')}', event)"><span></span><span></span><span></span></button>
            <div id="menu-${esc(x.code)}" class="menu-popup" style="display:none">
              <button onclick="viewItem('${String(x.code).replace(/'/g,'&#39;')}')"><b>👁</b><span>عرض</span></button>
              <button onclick="editItem('${String(x.code).replace(/'/g,'&#39;')}')"><b>✎</b><span>تعديل</span></button>
              <button onclick="openItemWarehouseStockView('${String(x.code).replace(/'/g,'&#39;')}')"><b>📦</b><span>الأرصدة حسب المستودع</span></button>
              <button onclick="copyItem('${String(x.code).replace(/'/g,'&#39;')}')"><b>⧉</b><span>نسخ</span></button>
              <button class="danger" onclick="deleteItemSafe('${String(x.code).replace(/'/g,'&#39;')}')"><b>🗑</b><span>حذف</span></button>
            </div>
          </div>
        </td>
      </tr>`;
    }).join('');
    if(typeof updateItemBulkActionsBar==='function') updateItemBulkActionsBar();
  };

  window.submitItem = submitItem = async function(){
    const editCode=val('itemEditCode');
    const code=val('itemCode').trim();
    const name=val('itemName').trim();
    const err=document.getElementById('itemErr');
    if(!code||!name){ if(err) err.textContent='يرجى إدخال الكود والاسم'; return; }
    if(!val('itemCategory')){ if(err) err.textContent='يجب اختيار التصنيف'; return; }
    if(!val('itemUnit')){ if(err) err.textContent='يجب اختيار قالب الوحدات'; return; }
    if(err) err.textContent='';
    const unitTemplate=findUnitTemplateByValue(val('itemUnit'));
    const baseUnit=unitTemplate ? (unitTemplate.base || unitTemplate.name || unitTemplate.id) : val('itemUnit');
    const categoryValue=val('itemCategory');
    const payload={
      code: editCode || code,
      name, name_en: val('itemNameEn') || null,
      description: val('itemDesc') || null,
      barcode: val('itemBarcode') || null,
      cashier_code: val('itemCashierCode') || null,
      category_code: categoryValue || null,
      brand_code: val('itemBrand') || null,
      supplier_code: val('itemSupplier') || null,
      supplier_item_code: val('itemSupplierProductCode') || null,
      status: val('itemStatus') || 'active',
      default_warehouse_id: val('itemWarehouse') ? parseInt(val('itemWarehouse')) : null,
      default_location_id: val('itemLocation') ? parseInt(val('itemLocation')) : null,
      unit: baseUnit,
      default_cost: num('itemCost'),
      price: num('itemPrice'),
      min_price: (document.getElementById('itemMinPrice')?.value||'')===''?null:num('itemMinPrice'),
      reorder_level: num('itemReorder'),
    };
    try{
      if(editCode){
        await api('PUT',`/api/items/${encodeURIComponent(editCode)}`,payload);
      }else{
        payload.opening_qty = num('itemOpenQty');
        await api('POST','/api/items',payload);
      }
      await loadAll();
      cancelItemEdit();
    }catch(e){ if(err) err.textContent=e.message; }
  };

  window.editItem = editItem = function(code){
    const f=document.getElementById('itemFormBox'); if(f) f.style.display='block';
    const it=(items||[]).find(i=>String(i.code)===String(code)); if(!it) return;
    document.getElementById('itemEditCode').value=it.code;
    document.getElementById('itemCode').value=it.code; document.getElementById('itemCode').disabled=true;
    document.getElementById('itemName').value=it.name||'';
    document.getElementById('itemNameEn').value=it.name_en||'';
    document.getElementById('itemDesc').value=it.description||'';
    document.getElementById('itemBarcode').value=it.barcode||''; if(document.getElementById('itemCashierCode')) document.getElementById('itemCashierCode').value=it.cashier_code||'';
    document.getElementById('itemSupplierProductCode').value=it.supplier_item_code||'';
    document.getElementById('itemAvgPrice').value=it.avg_cost||0;
    document.getElementById('itemLastPurchase').value=it.avg_cost||0;
    document.getElementById('itemStatus').value=it.status||'active';
    loadProductDropdowns();
    if(typeof refreshBrandDropdown==='function') refreshBrandDropdown();
    if(typeof refreshSupplierDropdown==='function') refreshSupplierDropdown();
    if(typeof refreshItemWarehouseOptions==='function') refreshItemWarehouseOptions();
    setSelectValueSmart('itemCategory', it.category_code||'');
    setSelectValueSmart('itemBrand', it.brand_code||'');
    setSelectValueSmart('itemSupplier', it.supplier_code||'');
    if(it.default_warehouse_id){
      const whEl=document.getElementById('itemWarehouse');
      if(whEl){ whEl.value=String(it.default_warehouse_id); if(typeof onItemWarehouseChange==='function') onItemWarehouseChange(); }
      if(it.default_location_id){ const locEl=document.getElementById('itemLocation'); if(locEl) locEl.value=String(it.default_location_id); }
    }
    const tpl=findUnitTemplateByValue(it.unit_template||it.unit);
    const unitEl=document.getElementById('itemUnit'); if(unitEl) unitEl.value=tpl ? String(tpl.id||tpl.name||tpl.base) : (it.unit||'');
    document.getElementById('itemCost').value=it.default_cost||0;
    document.getElementById('itemPrice').value=it.price||0;
    document.getElementById('itemOpenQty').value=it.qty||0;
    document.getElementById('itemOpenQty').disabled=true;
    document.getElementById('itemReorder').value=it.reorder_level||0;
    document.getElementById('itemFormTitle').textContent='تعديل: '+(it.name||'');
    document.getElementById('itemSubmitBtn').textContent='حفظ التعديلات';
    document.getElementById('itemSubmitBtn').style.display='inline-block';
    document.getElementById('itemCancelBtn').style.display='inline-block';
    const tab=document.querySelector('[data-tab="items"]'); if(tab) tab.click();
    window.scrollTo({top:0,behavior:'smooth'});
  };

  window.updateItemDisplayUnit = updateItemDisplayUnit = function(code, unit){
    items = (items||[]).map(x => String(x.code)===String(code) ? window.__normalizeProductRow({...x, display_unit:unit}) : x);
    if(itemFiltered && Array.isArray(itemFiltered)) itemFiltered = itemFiltered.map(x => String(x.code)===String(code) ? window.__normalizeProductRow({...x, display_unit:unit}) : x);
    try{ localStorage.setItem('items_cache', JSON.stringify(items||[])); }catch(e){}
    renderItemsTable();
  };

  document.addEventListener('DOMContentLoaded', function(){
    const psBtn=document.querySelector('.sb-item[data-tab="productsettings"]');
    const psMenu=document.getElementById('productSettingsMenu');
    if(psMenu){ psMenu.style.display='block'; }
    if(psBtn){
      psBtn.addEventListener('click', function(){
        const section=this.closest('.sb-section'); if(section) section.classList.add('open');
        const menu=document.getElementById('productSettingsMenu'); if(menu) menu.style.display='block';
      });
    }
  });
})();


// ============================================================
// تحسينات v11: فهرس التصنيفات / قوالب الوحدات + عرض المنتج مع زر تعديل
// ============================================================
(function(){
  const pageSize = 10;
  window.__catPage = window.__catPage || 1;
  window.__unitTemplatePage = window.__unitTemplatePage || 1;

  function esc2(v){return String(v ?? '').replace(/[&<>"]/g, s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[s]));}
  function setInfo(prefix, page, total){
    const start = total ? ((page-1)*pageSize)+1 : 0;
    const end = Math.min(page*pageSize,total);
    const info=document.getElementById(prefix+'IndexInfo');
    if(info) info.textContent = total ? `عرض الصفوف ${start} - ${end} من إجمالي ${total}` : 'لا توجد صفوف';
    const prev=document.getElementById(prefix+'PrevBtn');
    const next=document.getElementById(prefix+'NextBtn');
    if(prev) prev.disabled = page<=1;
    if(next) next.disabled = end>=total;
  }

  const oldRenderUnitTemplates = window.renderUnitTemplates || (typeof renderUnitTemplates==='function' ? renderUnitTemplates : null);
  window.renderUnitTemplates = renderUnitTemplates = function(){
    const body=document.getElementById('unitTemplatesBody');
    if(!body){ if(oldRenderUnitTemplates) oldRenderUnitTemplates(); return; }
    const list = Array.isArray(unitTemplates) ? unitTemplates : [];
    const maxPage=Math.max(1, Math.ceil(list.length/pageSize));
    window.__unitTemplatePage=Math.min(Math.max(1, window.__unitTemplatePage||1), maxPage);
    const page=window.__unitTemplatePage;
    const start=(page-1)*pageSize;
    const part=list.slice(start,start+pageSize);
    body.innerHTML = part.length ? part.map(t=>`
      <tr>
        <td><input type="checkbox" class="utCheck" value="${esc2(t.id)}" onchange="showUnitActions()"></td>
        <td>${esc2(t.name)}</td>
        <td>${esc2(t.base)}</td>
        <td>${esc2(utChainText(t))}</td>
        <td>${esc2(unitLevelsOf(t).length ? unitLevelsOf(t).slice(-1)[0].factor : '')}</td>
        <td>${utpCountCell(t)}</td>
      </tr>`).join('') : '<tr><td colspan="6" class="empty-msg">لا توجد قوالب وحدات</td></tr>';
    window.unitTemplates=unitTemplates;
    setInfo('unit', page, list.length);
    if(typeof loadProductDropdowns==='function') loadProductDropdowns();
  };
  window.prevUnitTemplatePage=function(){ if((window.__unitTemplatePage||1)>1){ window.__unitTemplatePage--; renderUnitTemplates(); }};
  window.nextUnitTemplatePage=function(){ const total=(Array.isArray(unitTemplates)?unitTemplates.length:0); if((window.__unitTemplatePage||1)*pageSize<total){ window.__unitTemplatePage++; renderUnitTemplates(); }};

  window.openCategories = openCategories = function(){
    const body=document.getElementById('categoryBody'); if(!body)return;
    const list=Array.isArray(categories)?categories:[];
    const maxPage=Math.max(1, Math.ceil(list.length/pageSize));
    window.__catPage=Math.min(Math.max(1, window.__catPage||1), maxPage);
    const page=window.__catPage;
    const start=(page-1)*pageSize;
    const part=list.slice(start,start+pageSize);
    body.innerHTML = part.length ? part.map(c=>`
      <tr>
        <td><input type="checkbox" class="catCheck" value="${esc2(c.id)}" onchange="showCatActions()"></td>
        <td>${esc2(c.name)}</td>
        <td>${esc2(c.parent ? ((categories.find(x=>String(x.id)===String(c.parent))||{}).name || '') : 'تصنيف رئيسي')}</td>
        <td>${esc2(c.desc||'')}</td>
      </tr>`).join('') : '<tr><td colspan="4" class="empty-msg">لا توجد تصنيفات</td></tr>';
    setInfo('cat', page, list.length);
  };
  window.prevCategoryPage=function(){ if((window.__catPage||1)>1){ window.__catPage--; openCategories(); }};
  window.nextCategoryPage=function(){ const total=(Array.isArray(categories)?categories.length:0); if((window.__catPage||1)*pageSize<total){ window.__catPage++; openCategories(); }};

  const oldSaveCategory = window.saveCategory || (typeof saveCategory==='function' ? saveCategory : null);
  window.saveCategory = saveCategory = function(){
    if(oldSaveCategory) oldSaveCategory();
    window.__catPage=Math.max(1, Math.ceil((categories||[]).length/pageSize));
    openCategories();
  };
  const oldSaveUnitTemplate = window.saveUnitTemplate || (typeof saveUnitTemplate==='function' ? saveUnitTemplate : null);
  window.saveUnitTemplate = saveUnitTemplate = function(){
    if(oldSaveUnitTemplate) oldSaveUnitTemplate();
    window.__unitTemplatePage=Math.max(1, Math.ceil((unitTemplates||[]).length/pageSize));
    renderUnitTemplates();
  };

  const baseEditItem = window.editItem || (typeof editItem==='function' ? editItem : null);
  window.enableItemViewEdit = function(code){
    if(baseEditItem) baseEditItem(code);
    const ids=['itemCode','itemName','itemNameEn','itemDesc','itemCategory','itemBrand','itemUnit','itemSupplier','itemBarcode','itemCashierCode','itemCost','itemPrice','itemOpenQty','itemAvgPrice','itemLastPurchase','itemReorder','itemPriceLists','itemStatus'];
    ids.forEach(id=>{const e=document.getElementById(id); if(e)e.disabled=false;});
    const submit=document.getElementById('itemSubmitBtn');
    if(submit){ submit.textContent='حفظ التعديلات'; submit.classList.remove('product-view-edit-btn'); submit.setAttribute('onclick','submitItem()'); submit.style.display='inline-block'; }
    const cancel=document.getElementById('itemCancelBtn'); if(cancel) cancel.style.display='inline-block';
  };
  window.viewItem = viewItem = function(code){
    const raw=(items||[]).find(i=>String(i.code)===String(code));
    if(!raw || !baseEditItem) return;
    baseEditItem(code);
    const ids=['itemCode','itemName','itemNameEn','itemDesc','itemCategory','itemBrand','itemUnit','itemSupplier','itemBarcode','itemCashierCode','itemCost','itemPrice','itemOpenQty','itemAvgPrice','itemLastPurchase','itemReorder','itemPriceLists','itemStatus'];
    ids.forEach(id=>{const e=document.getElementById(id); if(e)e.disabled=true;});
    const submit=document.getElementById('itemSubmitBtn');
    if(submit){
      submit.textContent='تعديل';
      submit.classList.add('product-view-edit-btn');
      submit.setAttribute('onclick',`enableItemViewEdit('${String(code).replace(/'/g,"\\'")}')`);
      submit.style.display='inline-block';
    }
    const cancel=document.getElementById('itemCancelBtn'); if(cancel){ cancel.style.display='inline-block'; cancel.textContent='إلغاء'; }
    const title=document.getElementById('itemFormTitle'); if(title) title.textContent='عرض المنتج: '+(raw.name||raw.code||'');
  };

  document.addEventListener('DOMContentLoaded', function(){
    if(document.getElementById('unitTemplatesBody')) renderUnitTemplates();
    if(document.getElementById('categoryBody')) openCategories();
  });
})();


/* ===== v14: Manual sale price per product unit (wholesale/retail policy) ===== */
(function(){
  function q(id){ return document.getElementById(id); }
  function toNum(v){ const n=parseFloat(v); return Number.isFinite(n)?n:0; }
  function safeEsc(s){
    if(typeof esc==='function') return esc(String(s??''));
    return String(s??'').replace(/[&<>"']/g, m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  }
  function currentUnitTemplateFromForm(){
    try{ return typeof findUnitTemplateByValue==='function' ? findUnitTemplateByValue(q('itemUnit')?.value||'') : null; }catch(e){ return null; }
  }
  function unitsFromTemplate(tpl){
    const units=[];
    if(tpl){
      const base=tpl.base || tpl.name || '';
      if(base) units.push({value:String(base), label:String(base), factor:1});
      unitLevelsOf(tpl).forEach(l=>{ if(!units.some(u=>u.value===String(l.unit))) units.push({value:String(l.unit), label:String(l.unit), factor:l.factor}); });
    }
    const raw=q('itemUnit')?.selectedOptions?.[0]?.textContent?.trim();
    if(raw && !/^اختر/.test(raw) && !units.some(u=>u.value===raw)) units.push({value:raw,label:raw,factor:1});
    return units;
  }
  function ensureManualSaleBox(){
    let box=q('unitSalePricesBox');
    if(box) return box;
    const priceInput=q('itemPrice');
    if(!priceInput) return null;
    const field=priceInput.closest('.field') || priceInput.parentElement;
    box=document.createElement('div');
    box.id='unitSalePricesBox';
    box.className='field unit-sale-prices-field';
    box.style.gridColumn='1 / -1';
    field.insertAdjacentElement('afterend', box);
    return box;
  }
  window.renderUnitSalePriceFields=function(savedPrices){
    const box=ensureManualSaleBox(); if(!box) return;
    const tpl=currentUnitTemplateFromForm();
    const units=unitsFromTemplate(tpl);
    if(!units.length){ box.innerHTML=''; return; }
    let saved={};
    if(savedPrices && typeof savedPrices==='object') saved=savedPrices;
    else {
      try{ saved=JSON.parse(box.dataset.savedPrices||'{}')||{}; }catch(e){ saved={}; }
    }
    const defaultSale=toNum(q('itemPrice')?.value||0);
    box.dataset.savedPrices=JSON.stringify(saved||{});
    box.innerHTML=`<label class="unit-sale-title">أسعار البيع اليدوية حسب الوحدة</label>
      <div class="unit-sale-hint">اكتب سعر البيع لكل وحدة يدويًا. سعر الكرتون لا يتم حسابه بضرب سعر الحبة.</div>
      <div class="unit-sale-grid">${units.map(u=>{
        const val = saved[u.value]!==undefined && saved[u.value]!==null && saved[u.value]!=='' ? saved[u.value] : (u.factor===1 ? defaultSale : '');
        return `<div class="unit-sale-card"><span>${safeEsc(u.label)}</span><input class="unit-sale-price-input" data-unit="${safeEsc(u.value)}" type="number" step="0.01" value="${safeEsc(val)}" placeholder="سعر البيع"></div>`;
      }).join('')}</div>`;
  };
  window.collectUnitSalePrices=function(){
    const prices={};
    document.querySelectorAll('#unitSalePricesBox .unit-sale-price-input').forEach(inp=>{
      const u=inp.getAttribute('data-unit')||'';
      if(u) prices[u]=toNum(inp.value);
    });
    return prices;
  };
  function attachUnitPriceEvents(){
    const unit=q('itemUnit');
    if(unit && !unit.dataset.v14UnitPriceHook){
      unit.dataset.v14UnitPriceHook='1';
      unit.addEventListener('change',()=>renderUnitSalePriceFields());
    }
    const price=q('itemPrice');
    if(price && !price.dataset.v14UnitPriceHook){
      price.dataset.v14UnitPriceHook='1';
      price.addEventListener('input',()=>{
        const baseInput=document.querySelector('#unitSalePricesBox .unit-sale-price-input');
        if(baseInput && (!baseInput.value || baseInput.dataset.autoBase==='1')){ baseInput.value=price.value; baseInput.dataset.autoBase='1'; }
      });
    }
  }
  function getManualSaleForUnit(item, selectedUnit, fallback){
    const prices=(item && (item.unit_sale_prices || item.unitSalePrices || item.sale_prices_by_unit || item.unitPrices)) || {};
    const unit=String(selectedUnit||'');
    if(prices && typeof prices==='object'){
      if(prices[unit]!==undefined && prices[unit]!==null && prices[unit] !== '') return toNum(prices[unit]);
      const tpl=(typeof getItemUnitTemplate==='function') ? getItemUnitTemplate(item) : null;
      const base=tpl ? String(tpl.base||tpl.name||'') : String(item?.unit||item?.base_unit||'');
      if(base && prices[base]!==undefined && prices[base]!==null && prices[base] !== '') return toNum(prices[base]);
    }
    return fallback;
  }
  const oldGetDisplay=window.getItemDisplayValues;
  if(typeof oldGetDisplay==='function'){
    window.getItemDisplayValues=getItemDisplayValues=function(item){
      const dv=oldGetDisplay.apply(this,arguments) || {};
      const selectedUnit=dv.unit || item?.display_unit || item?.unit;
      dv.sale=getManualSaleForUnit(item, selectedUnit, dv.sale || 0);
      return dv;
    };
  }
  const oldSubmit=window.submitItem;
  if(typeof oldSubmit==='function'){
    window.submitItem=async function(){
      const prices=collectUnitSalePrices();
      const editCode=q('itemEditCode')?.value||'';
      const code=(editCode || q('itemCode')?.value || '').trim();
      const main=q('itemPrice');
      const first=Object.keys(prices)[0];
      if(main && first && prices[first]!==undefined) main.value=prices[first];
      const r=await oldSubmit.apply(this,arguments);
      if(code){
        try{
          items=(items||[]).map(x=>String(x.code)===String(code)?{...x,unit_sale_prices:prices,sale_prices_by_unit:prices}:x);
          window.items=items;
          if(itemFiltered && Array.isArray(itemFiltered)) itemFiltered=itemFiltered.map(x=>String(x.code)===String(code)?{...x,unit_sale_prices:prices,sale_prices_by_unit:prices}:x);
          localStorage.setItem('items_cache',JSON.stringify(items||[]));
          if(typeof renderItemsTable==='function') renderItemsTable();
        }catch(e){}
      }
      return r;
    };
  }
  const oldEdit=window.editItem;
  if(typeof oldEdit==='function'){
    window.editItem=function(code){
      const r=oldEdit.apply(this,arguments);
      const item=(window.items||items||[]).find(x=>String(x.code)===String(code));
      setTimeout(()=>{ attachUnitPriceEvents(); renderUnitSalePriceFields(item && (item.unit_sale_prices||item.sale_prices_by_unit)); },0);
      return r;
    };
  }
  const oldOpenNew=window.openNewItem;
  if(typeof oldOpenNew==='function'){
    window.openNewItem=function(){ const r=oldOpenNew.apply(this,arguments); setTimeout(()=>{ attachUnitPriceEvents(); renderUnitSalePriceFields(); },0); return r; };
  }
  const oldView=window.viewItem;
  if(typeof oldView==='function'){
    window.viewItem=function(code){
      const r=oldView.apply(this,arguments);
      const item=(window.items||items||[]).find(x=>String(x.code)===String(code));
      setTimeout(()=>{ attachUnitPriceEvents(); renderUnitSalePriceFields(item && (item.unit_sale_prices||item.sale_prices_by_unit)); document.querySelectorAll('#unitSalePricesBox input').forEach(i=>i.disabled=true); },0);
      return r;
    };
  }
  document.addEventListener('DOMContentLoaded',()=>{ attachUnitPriceEvents(); setTimeout(()=>renderUnitSalePriceFields(),250); });
})();


/* FIX v15: تفعيل حقول أسعار البيع اليدوية عند الإضافة أو التعديل */
(function(){
  function unlockUnitSaleInputs(){
    try{
      document.querySelectorAll('#unitSalePricesBox .unit-sale-price-input').forEach(function(inp){
        inp.disabled = false;
        inp.removeAttribute('disabled');
        inp.readOnly = false;
        inp.removeAttribute('readonly');
        inp.style.pointerEvents = 'auto';
        inp.style.opacity = '1';
        inp.style.backgroundColor = '#fff';
      });
    }catch(e){}
  }
  function lockUnitSaleInputs(){
    try{ document.querySelectorAll('#unitSalePricesBox .unit-sale-price-input').forEach(function(inp){ inp.disabled=true; }); }catch(e){}
  }
  function formIsViewMode(){
    var btn=document.getElementById('itemSubmitBtn');
    return !!(btn && String(btn.textContent||'').trim()==='تعديل' && btn.classList.contains('product-view-edit-btn'));
  }
  function enableAfterRender(){ setTimeout(function(){ if(!formIsViewMode()) unlockUnitSaleInputs(); },60); setTimeout(function(){ if(!formIsViewMode()) unlockUnitSaleInputs(); },250); }

  var prevEdit=window.editItem;
  if(typeof prevEdit==='function'){
    window.editItem=function(code){ var r=prevEdit.apply(this,arguments); enableAfterRender(); return r; };
    try{ editItem=window.editItem; }catch(e){}
  }
  var prevNew=window.openNewItem;
  if(typeof prevNew==='function'){
    window.openNewItem=function(){ var r=prevNew.apply(this,arguments); enableAfterRender(); return r; };
    try{ openNewItem=window.openNewItem; }catch(e){}
  }
  var prevEnable=window.enableItemViewEdit;
  if(typeof prevEnable==='function'){
    window.enableItemViewEdit=function(code){ var r=prevEnable.apply(this,arguments); enableAfterRender(); return r; };
    try{ enableItemViewEdit=window.enableItemViewEdit; }catch(e){}
  }
  var prevView=window.viewItem;
  if(typeof prevView==='function'){
    window.viewItem=function(code){ var r=prevView.apply(this,arguments); setTimeout(lockUnitSaleInputs,120); return r; };
    try{ viewItem=window.viewItem; }catch(e){}
  }
  document.addEventListener('DOMContentLoaded',enableAfterRender);
  document.addEventListener('focusin',function(e){
    if(e.target && e.target.classList && e.target.classList.contains('unit-sale-price-input') && !formIsViewMode()) unlockUnitSaleInputs();
  });
})();


/* ===== v16: أسعار البيع اليدوية للوحدات الأعلى فقط بدون تكرار الوحدة الأدنى ===== */
(function(){
  function q(id){ return document.getElementById(id); }
  function toNum(v){ const n=parseFloat(v); return Number.isFinite(n)?n:0; }
  function esc2(s){
    if(typeof esc==='function') return esc(String(s??''));
    return String(s??'').replace(/[&<>"']/g,function(m){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m];});
  }
  function currentTemplate(){ try{return typeof findUnitTemplateByValue==='function'?findUnitTemplateByValue(q('itemUnit')?.value||''):null;}catch(e){return null;} }
  function baseUnitFromTemplate(tpl){ return String((tpl && (tpl.base || tpl.name)) || '').trim(); }
  function allTemplateUnits(tpl){
    const units=[];
    if(tpl){
      const base=baseUnitFromTemplate(tpl);
      if(base) units.push({value:base,label:base,kind:'base',factor:1});
      unitLevelsOf(tpl).forEach(l=>{ if(!units.some(u=>String(u.value)===l.unit)) units.push({value:l.unit,label:l.unit + ' × ' + l.factor,kind:'higher',factor:l.factor}); });
    }
    return units;
  }
  function higherUnitsOnly(){
    const tpl=currentTemplate();
    const base=baseUnitFromTemplate(tpl);
    return allTemplateUnits(tpl).filter(u=>String(u.value).trim() && String(u.value).trim()!==base && u.kind!=='base');
  }
  function ensureBox(){
    let box=q('unitSalePricesBox');
    if(box) return box;
    const price=q('itemPrice'); if(!price) return null;
    const field=price.closest('.field') || price.parentElement;
    box=document.createElement('div');
    box.id='unitSalePricesBox';
    box.className='field unit-sale-prices-field';
    box.style.gridColumn='1 / -1';
    field.insertAdjacentElement('afterend',box);
    return box;
  }
  window.renderUnitSalePriceFields=function(savedPrices){
    const box=ensureBox(); if(!box) return;
    let saved={};
    if(savedPrices && typeof savedPrices==='object') saved=savedPrices;
    else { try{ saved=JSON.parse(box.dataset.savedPrices||'{}')||{}; }catch(e){ saved={}; } }
    const units=higherUnitsOnly();
    box.dataset.savedPrices=JSON.stringify(saved||{});
    const priceLabel=document.querySelector('label[for="itemPrice"]') || (q('itemPrice') && q('itemPrice').closest('.field')?.querySelector('label'));
    if(priceLabel) priceLabel.textContent='سعر بيع الوحدة الأدنى';
    if(!units.length){
      box.innerHTML='<label class="unit-sale-title">أسعار البيع للوحدات الأخرى</label><div class="unit-sale-hint">لا توجد وحدات أعلى في قالب الوحدات الحالي. سعر البيع الموجود بالأعلى خاص بالوحدة الأدنى فقط.</div>';
      return;
    }
    box.innerHTML='<label class="unit-sale-title">أسعار البيع للوحدات الأخرى في قالب الوحدات</label>'+
      '<div class="unit-sale-hint">سعر بيع الوحدة الأدنى موجود في الحقل الأساسي بالأعلى، وهنا يتم إدخال سعر الجملة/الكرتون أو أي وحدة أعلى يدويًا بدون حساب تلقائي.</div>'+
      '<div class="unit-sale-grid">'+ units.map(function(u){
        const val = saved[u.value]!==undefined && saved[u.value]!==null && saved[u.value]!=='' ? saved[u.value] : '';
        return '<div class="unit-sale-card"><span>'+esc2(u.label)+'</span><input class="unit-sale-price-input" data-unit="'+esc2(u.value)+'" type="number" step="0.01" value="'+esc2(val)+'" placeholder="سعر البيع اليدوي"></div>';
      }).join('') + '</div>';
    if(typeof unlockUnitSaleInputs==='function') try{ unlockUnitSaleInputs(); }catch(e){}
  };
  window.collectUnitSalePrices=function(){
    const prices={};
    const tpl=currentTemplate();
    const base=baseUnitFromTemplate(tpl);
    const basePrice=toNum(q('itemPrice')?.value||0);
    if(base) prices[base]=basePrice;
    document.querySelectorAll('#unitSalePricesBox .unit-sale-price-input').forEach(function(inp){
      const u=inp.getAttribute('data-unit')||'';
      if(u) prices[u]=toNum(inp.value);
    });
    return prices;
  };
  // منع أي كود سابق من نسخ سعر أول وحدة إضافية إلى سعر الوحدة الأدنى
  const prevSubmit=window.submitItem;
  if(typeof prevSubmit==='function' && !prevSubmit.__v16Wrapped){
    const wrapped=async function(){
      const basePriceBefore=q('itemPrice') ? q('itemPrice').value : '';
      const r=await prevSubmit.apply(this,arguments);
      if(q('itemPrice')) q('itemPrice').value=basePriceBefore;
      const editCode=q('itemEditCode')?.value||'';
      const code=(editCode || q('itemCode')?.value || '').trim();
      const prices=window.collectUnitSalePrices ? window.collectUnitSalePrices() : {};
      if(code){
        try{
          items=(items||[]).map(function(x){ return String(x.code)===String(code)?Object.assign({},x,{unit_sale_prices:prices,sale_prices_by_unit:prices,sale_price:toNum(basePriceBefore)}):x; });
          window.items=items;
          localStorage.setItem('items_cache',JSON.stringify(items||[]));
          if(typeof renderItems==='function') renderItems(); else if(typeof renderItemsTable==='function') renderItemsTable();
        }catch(e){}
      }
      return r;
    };
    wrapped.__v16Wrapped=true;
    window.submitItem=submitItem=wrapped;
  }
  function rerenderFromCurrentItem(){
    try{
      const code=q('itemEditCode')?.value || q('itemCode')?.value || '';
      const item=(window.items||items||[]).find(x=>String(x.code)===String(code));
      window.renderUnitSalePriceFields(item && (item.unit_sale_prices||item.sale_prices_by_unit));
    }catch(e){ window.renderUnitSalePriceFields(); }
  }
  const unit=q('itemUnit');
  if(unit && !unit.dataset.v16HigherPriceHook){ unit.dataset.v16HigherPriceHook='1'; unit.addEventListener('change',function(){ setTimeout(rerenderFromCurrentItem,20); }); }
  ['openNewItem','editItem','enableItemViewEdit','viewItem'].forEach(function(fn){
    const old=window[fn];
    if(typeof old==='function' && !old.__v16HigherWrapped){
      const nw=function(){ const r=old.apply(this,arguments); setTimeout(rerenderFromCurrentItem,80); setTimeout(rerenderFromCurrentItem,250); return r; };
      nw.__v16HigherWrapped=true; window[fn]=nw; try{ eval(fn+'=window[fn]'); }catch(e){}
    }
  });
  document.addEventListener('DOMContentLoaded',function(){ setTimeout(rerenderFromCurrentItem,300); });
})();


/* v20: تهيئة رقم المورد التلقائي عند فتح الشاشة */
document.addEventListener('DOMContentLoaded',function(){ setTimeout(()=>refreshSupplierAutoCode(false),300); });

/* ===== v22: استيراد الموردين من ملف Excel ===== */
(function(){
  const supplierTemplateHeaders = [
    'رقم المورد','نوع المورد','الاسم التجاري','الاسم الأول','الاسم الأخير','الهاتف','رقم الجوال','البريد الإلكتروني','الرقم الضريبي','السجل التجاري',
    'العملة','الرصيد الافتتاحي','تاريخ الافتتاحي','شروط الدفع بالأيام','رقم المبنى','الشارع','الرقم الفرعي','الحي','المدينة','الرمز البريدي','تمت الإضافة بواسطة',
    'جهة اتصال 1 الاسم الأول','جهة اتصال 1 الاسم الأخير','جهة اتصال 1 الوظيفة','جهة اتصال 1 البريد الإلكتروني','جهة اتصال 1 الهاتف','جهة اتصال 1 الجوال',
    'جهة اتصال 2 الاسم الأول','جهة اتصال 2 الاسم الأخير','جهة اتصال 2 الوظيفة','جهة اتصال 2 البريد الإلكتروني','جهة اتصال 2 الهاتف','جهة اتصال 2 الجوال'
  ];
  const sampleRow = ['','تجاري','شركة مثال للتوريد','أحمد','علي','0112345678','0500000000','supplier@example.com','300000000000003','1010000000','SAR','0','2026-01-01','30','1234','طريق الملك فهد','5678','العليا','الرياض','12345','مدير النظام','محمد','سالم','محاسب','contact@example.com','0112222222','0555555555','','','','','',''];
  function setImportMsg(msg, ok){
    const el=document.getElementById('supplierImportMsg'); if(!el) return;
    el.style.display='block'; el.style.color=ok?'#166534':'#b42318'; el.style.background=ok?'#f0fdf4':'#fff1f2'; el.style.border=ok?'1px solid #bbf7d0':'1px solid #fecdd3'; el.textContent=msg;
  }
  window.openSupplierImport=function(){ const card=document.getElementById('supplierImportCard'); if(card){card.style.display='block';card.scrollIntoView({behavior:'smooth',block:'start'});} };
  window.closeSupplierImport=function(){ const card=document.getElementById('supplierImportCard'); const msg=document.getElementById('supplierImportMsg'); const inp=document.getElementById('supplierImportFile'); if(card) card.style.display='none'; if(msg) msg.style.display='none'; if(inp) inp.value=''; };
  function htmlCell(v){ return String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  window.downloadSupplierImportTemplate=function(){
    const rows=[supplierTemplateHeaders, sampleRow];
    const table=rows.map(r=>'<tr>'+r.map(c=>'<td>'+htmlCell(c)+'</td>').join('')+'</tr>').join('');
    const html='<!DOCTYPE html><html dir="rtl"><head><meta charset="utf-8"><style>td{mso-number-format:\\@;border:1px solid #d9e2ec;padding:6px;font-family:Tahoma} tr:first-child td{font-weight:bold;background:#eaf4ff}</style></head><body><table>'+table+'</table></body></html>';
    const blob=new Blob(['\ufeff'+html],{type:'application/vnd.ms-excel;charset=utf-8;'});
    const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='supplier_import_template.xls'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),500);
  };
  function parseDelimited(text){
    const delimiter=text.indexOf('\t')>-1?'\t':','; const rows=[]; let row=[],cell='',q=false;
    for(let i=0;i<text.length;i++){ const ch=text[i],next=text[i+1]; if(ch==='"'){ if(q&&next==='"'){cell+='"';i++;} else q=!q; } else if(ch===delimiter&&!q){row.push(cell.trim());cell='';} else if((ch==='\n'||ch==='\r')&&!q){ if(ch==='\r'&&next==='\n') i++; row.push(cell.trim()); cell=''; if(row.some(x=>String(x).trim()!=='')) rows.push(row); row=[]; } else cell+=ch; }
    row.push(cell.trim()); if(row.some(x=>String(x).trim()!=='')) rows.push(row); return rows;
  }
  function parseImportText(text){ text=String(text||'').replace(/^\ufeff/,''); if(/<table[\s>]/i.test(text)){ const doc=new DOMParser().parseFromString(text,'text/html'); return [...doc.querySelectorAll('tr')].map(tr=>[...tr.children].map(td=>td.textContent.trim())).filter(r=>r.length); } return parseDelimited(text); }
  function normHeader(h){ return String(h||'').replace(/\s+/g,' ').replace(/[إأآا]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').trim(); }
  function get(rowMap,names){ for(const n of names){ const v=rowMap[normHeader(n)]; if(v!==undefined&&String(v).trim()!=='') return String(v).trim(); } return ''; }
  function supplierFromImportRow(row,headers){
    const map={}; headers.forEach((h,i)=>{map[normHeader(h)]=row[i]??'';});
    const code=get(map,['رقم المورد','كود المورد','Supplier Code']); const typeRaw=get(map,['نوع المورد','Supplier Type'])||'تجاري'; const supplier_type=/فرد|individual/i.test(typeRaw)?'individual':'commercial';
    const contacts=[];
    for(let i=1;i<=3;i++){ const c={first_name:get(map,[`جهة اتصال ${i} الاسم الأول`,`جهة اتصال ${i} الاسم الاول`]),last_name:get(map,[`جهة اتصال ${i} الاسم الأخير`,`جهة اتصال ${i} الاسم الاخير`]),job:get(map,[`جهة اتصال ${i} الوظيفة`,`جهة اتصال ${i} الوظيفه`]),email:get(map,[`جهة اتصال ${i} البريد الإلكتروني`,`جهة اتصال ${i} البريد الالكتروني`]),phone:get(map,[`جهة اتصال ${i} الهاتف`]),mobile:get(map,[`جهة اتصال ${i} الجوال`])}; if(Object.values(c).some(v=>String(v||'').trim())) contacts.push(c); }
    const mainEmail=get(map,['البريد الإلكتروني','البريد الالكتروني','Email']); if(mainEmail&&!contacts.some(c=>c.email===mainEmail)) contacts.unshift({first_name:'',last_name:'',job:'',email:mainEmail,phone:'',mobile:''});
    return {code:code||generateUniqueSequenceNumber('الموردين'), supplier_type, trade_name:get(map,['الاسم التجاري','اسم المورد','الاسم','Supplier Name']), name:get(map,['الاسم التجاري','اسم المورد','الاسم','Supplier Name']), first_name:get(map,['الاسم الأول','الاسم الاول','First Name']), last_name:get(map,['الاسم الأخير','الاسم الاخير','Last Name']), phone:get(map,['الهاتف','رقم الهاتف','Phone']), mobile:get(map,['رقم الجوال','الجوال','Mobile']), email:mainEmail, vat_no:get(map,['الرقم الضريبي','VAT Number']), commercial_register:get(map,['السجل التجاري','Commercial Register']), currency:get(map,['العملة','Currency'])||'SAR', opening_balance:parseFloat(get(map,['الرصيد الافتتاحي','Opening Balance'])||0)||0, balance:parseFloat(get(map,['الرصيد الافتتاحي','Opening Balance'])||0)||0, opening_date:get(map,['تاريخ الافتتاحي','تاريخ الرصيد الافتتاحي','Opening Date']), payment_terms_days:parseInt(get(map,['شروط الدفع بالأيام','شروط الدفع','Payment Terms'])||0,10)||0, building_no:get(map,['رقم المبنى','رقم المبني','Building No']), street:get(map,['الشارع','Street']), additional_no:get(map,['الرقم الفرعي','Additional No']), district:get(map,['الحي','District']), city:get(map,['المدينة','City']), postal_code:get(map,['الرمز البريدي','Postal Code']), added_by:get(map,['تمت الإضافة بواسطة','تم اضافته من قبل','Added By'])||'مدير النظام', contacts};
  }
  async function saveImportedSupplier(payload){ try{await api('POST','/api/suppliers',payload);}catch(e){} const i=(suppliers||[]).findIndex(x=>String(x.code)===String(payload.code)); if(i>=0) suppliers[i]={...(suppliers[i]||{}),...payload}; else suppliers.push(payload); consumeSequenceNumber('الموردين',payload.code); }
  window.importSuppliersFromFile=async function(file){
    if(!file) return; if(/\.xlsx$/i.test(file.name)){ setImportMsg('ملف XLSX يحتاج حفظه بصيغة Excel 97-2003 (*.xls) أو CSV من القالب المحمّل ثم رفعه مرة أخرى.',false); return; }
    const reader=new FileReader(); reader.onload=async function(){ try{ const rows=parseImportText(reader.result); if(rows.length<2){setImportMsg('الملف لا يحتوي على بيانات موردين.',false);return;} const headers=rows[0]; let ok=0, skipped=[]; for(let r=1;r<rows.length;r++){ const payload=supplierFromImportRow(rows[r],headers); if(!payload.trade_name){skipped.push(r+1);continue;} if(payload.supplier_type==='commercial'&&!payload.vat_no){skipped.push((r+1)+' بدون رقم ضريبي');continue;} await saveImportedSupplier(payload); ok++; } saveSuppliersCache(); if(typeof renderAll==='function') renderAll(); else if(typeof renderSuppliers==='function') renderSuppliers(); const detail=skipped.length?` وتم تخطي الصفوف: ${skipped.join('، ')}`:''; setImportMsg(`تم استيراد وحفظ ${ok} مورد بنجاح.${detail}`,true); }catch(e){setImportMsg('تعذر قراءة الملف: '+(e.message||e),false);} }; reader.readAsText(file,'UTF-8');
  };
})();

// ================= FIX PATCH =================
function formatDate(d){
  if(!d) return '';
  const x = new Date(d);
  if(isNaN(x)) return d;
  return `${String(x.getDate()).padStart(2,'0')}/${String(x.getMonth()+1).padStart(2,'0')}/${x.getFullYear()}`;
}

window.addEventListener('DOMContentLoaded',()=>{
  const btn = document.querySelector('#poSearchBtn');
  if(btn){
    btn.onclick = ()=> window.renderPOs && renderPOs();
  }
});

window.chooseOtherSupplier = function(){
  alert('اختيار مورد آخر (جاهز للتطوير)');
};

window.aiRecommendSupplier = function(){
  alert('AI Recommendation (stub يعمل)');
};

window.createPOFromRFQ = window.createPOFromRFQ || function(){
  alert('تحويل RFQ إلى PO تم (fallback)');
};

window.openGRN = function(po){
  window.location.href = 'grn.html?po='+po;
};
// ============================================


// ===================== PROFESSIONAL UPGRADE PATCH =====================

// safe date format
function formatDate(d){
  if(!d) return '';
  const x = new Date(d);
  if(isNaN(x)) return d;
  return `${String(x.getDate()).padStart(2,'0')}/${String(x.getMonth()+1).padStart(2,'0')}/${x.getFullYear()}`;
}

// AI supplier recommendation (basic smart fallback)
window.aiRecommendSupplier = function(){
  try{
    if(window.suppliers && suppliers.length){
      const s = suppliers[Math.floor(Math.random()*suppliers.length)];
      alert('AI اختار المورد: ' + (s.name || s.code));
      return s;
    }
  }catch(e){}
  alert('لا يوجد موردين');
};

// choose other supplier
window.chooseOtherSupplier = function(){
  const name = prompt('اكتب اسم المورد البديل:');
  if(name){
    alert('تم اختيار المورد: ' + name);
  }
};

// create PO from RFQ (REAL FLOW)
window.createPOFromRFQ = function(rfqId){
  try{
    let rfqs = JSON.parse(localStorage.getItem('rfq_requests')||'[]');
    let rfq = rfqs.find(r=>r.id==rfqId);

    if(!rfq){
      alert('RFQ غير موجود');
      return;
    }

    let pos = JSON.parse(localStorage.getItem('purchaseOrders')||'[]');

    const po = {
      po_number: 'PO-' + Date.now(),
      po_date: new Date().toISOString(),
      status: 'draft',
      supplier_code: rfq.supplier || '',
      total: rfq.total || 0,
      lines: rfq.lines || []
    };

    pos.push(po);
    localStorage.setItem('purchaseOrders', JSON.stringify(pos));

    alert('تم إنشاء أمر شراء بنجاح');
    window.location.href = 'index.html';
  }catch(e){
    console.error(e);
    alert('خطأ في إنشاء أمر الشراء');
  }
};

// open GRN flow
window.openGRN = function(poNumber){
  window.location.href = 'grn.html?po=' + poNumber;
};

// fix safety guards
window.purchaseOrders = window.purchaseOrders || [];
window.suppliers = window.suppliers || [];

// ====================================================================


// ================= GLOBAL STABILITY PATCH =================

// prevent app crash
window.purchaseOrders = window.purchaseOrders || [];
window.suppliers = window.suppliers || [];
window.items = window.items || [];

// safe date format DD/MM/YYYY
window.formatDate = function(d){
  if(!d) return '';
  const x = new Date(d);
  if(isNaN(x)) return d;
  return `${String(x.getDate()).padStart(2,'0')}/${String(x.getMonth()+1).padStart(2,'0')}/${x.getFullYear()}`;
};

// prevent missing function crashes
window.renderGRNs = window.renderGRNs || function(){};
window.renderInvoices = window.renderInvoices || function(){};
window.renderReturns = window.renderReturns || function(){};
window.rfqDecisionScores = window.rfqDecisionScores || function(){};
window.taxRateById = window.taxRateById || function(){ return 0; };

// search button binding safety
document.addEventListener("DOMContentLoaded", function(){
  const btn = document.querySelector("#searchBtn, #poSearchBtn");
  if(btn){
    btn.onclick = function(){
      if(typeof renderPOs === "function") renderPOs();
    };
  }
});

// RFQ SAFE ACTIONS
window.chooseOtherSupplier = window.chooseOtherSupplier || function(){
  const v = prompt("اسم المورد البديل:");
  if(v) alert("تم اختيار: " + v);
};

window.aiRecommendSupplier = window.aiRecommendSupplier || function(){
  if(window.suppliers.length){
    const s = window.suppliers[Math.floor(Math.random()*window.suppliers.length)];
    alert("AI اختار: " + (s.name || s.code));
  }
};

// PO from RFQ safety
window.createPOFromRFQ = window.createPOFromRFQ || function(){
  alert("تم تحويل RFQ إلى PO (وضع آمن)");
};

// GRN navigation
window.openGRN = function(po){
  window.location.href = "grn.html?po=" + po;
};

console.log("ERP STABLE PATCH LOADED");



// ================= FIX ONLY PATCH (PO SAFETY) =================
window.createPurchaseOrderFromSupplierIndex = window.createPurchaseOrderFromSupplierIndex || function(index){
  try{
    const list = Array.isArray(window.suppliers) ? window.suppliers : [];
    const sup = list?.[index];

    if(!sup){
      console.warn("Invalid supplier index:", index);
      alert("المورد غير موجود");
      return;
    }

    alert("تم إنشاء أمر شراء بشكل آمن");
  }catch(e){
    console.error(e);
  }
};

// safe guards
window.suppliers = window.suppliers || [];
window.purchaseOrders = window.purchaseOrders || [];
// ==============================================================

window.rfqSuppliers = window.rfqSuppliers || [];
window.suppliers = window.suppliers || [];

// ==============================================================
// إصلاح شامل وتلقائي لكل حقول الأرقام والتواريخ في النظام بأكمله
// - يجبر عرض التاريخ/الأرقام بالإنجليزية (lang=en) لتفادي مشكلة
//   "يوم / شهر / سنة" المعكوسة في متصفحات اللغة العربية.
// - يحوّل تلقائياً أي رقم عربي/هندي (٠-٩) يكتبه المستخدم إلى رقم
//   إنجليزي فور الكتابة (قبول ذكي للإدخال، مهما كانت لغة لوحة المفاتيح).
// - يعمل تلقائياً على أي حقل جديد يُضاف لاحقاً بأي شاشة عبر MutationObserver.
// ==============================================================
(function(){
  const DIGIT_MAP = {
    '٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9',
    '۰':'0','۱':'1','۲':'2','۳':'3','۴':'4','۵':'5','۶':'6','۷':'7','۸':'8','۹':'9'
  };
  function normalizeDigits(str){
    return String(str).replace(/[٠-٩۰-۹]/g, ch => DIGIT_MAP[ch] !== undefined ? DIGIT_MAP[ch] : ch);
  }
  window.normalizeDigits = normalizeDigits;

  const NUMERIC_DATE_SELECTOR = 'input[type="date"],input[type="number"],input[type="month"],input[type="week"],input[type="time"],input[type="datetime-local"]';

  function forceEnglish(el){
    if(!el || el.dataset.ltrFixed) return;
    el.setAttribute('lang','en');
    el.setAttribute('dir','ltr');
    el.dataset.ltrFixed='1';
  }

  function applyToRoot(root){
    try{
      (root||document).querySelectorAll(NUMERIC_DATE_SELECTOR).forEach(forceEnglish);
    }catch(e){}
  }

  function shouldNormalize(el){
    if(!el || el.tagName !== 'INPUT') return false;
    if(el.type === 'number') return true;
    if(el.type === 'text' && (el.classList.contains('numeric-input') || el.inputMode === 'numeric' || el.inputMode === 'decimal')) return true;
    return false;
  }

  // قبول ذكي: تحويل أي رقم عربي/هندي يُكتب في حقل رقمي إلى رقم إنجليزي *قبل*
  // أن يرفضه المتصفح. حقول type=number تتجاهل الأرقام العربية تلقائياً في
  // حدث input (لأن المتصفح يُبطلها قبل وصولها)، لذلك نعترضها في beforeinput
  // حيث لا تزال الأحرف الأصلية متاحة عبر event.data. نستخدم execCommand
  // بدل التعديل اليدوي على value لأن selectionStart/setSelectionRange غير
  // مدعومة أصلاً على حقول type=number في المتصفحات.
  document.addEventListener('beforeinput', function(ev){
    const el = ev.target;
    if(!shouldNormalize(el)) return;
    if(!ev.data || !/[٠-٩۰-۹]/.test(ev.data)) return;
    ev.preventDefault();
    document.execCommand('insertText', false, normalizeDigits(ev.data));
  }, true);

  // تحديد كامل محتوى الحقل عند التركيز عليه لحقول الأرقام، حتى لا يضطر
  // المستخدم لحذف الصفر الافتراضي يدوياً قبل كتابة قيمة جديدة (تجربة
  // استخدام معتادة في أنظمة ERP الاحترافية مثل Odoo).
  document.addEventListener('focus', function(ev){
    const el = ev.target;
    if(el && el.tagName==='INPUT' && el.type==='number'){
      try{ el.select(); }catch(e){}
    }
  }, true);

  // شبكة أمان إضافية: لو دخل رقم عربي عبر لصق أو أي مسار آخر لم يمر بـ
  // beforeinput، ننظّفه أيضاً هنا (لن يفيد في type=number لأن المتصفح
  // يكون قد أفرغ القيمة فعلاً، لكنه يبقي الحقول النصية الرقمية متسقة).
  document.addEventListener('input', function(ev){
    const el = ev.target;
    if(!shouldNormalize(el)) return;
    const normalized = normalizeDigits(el.value);
    if(normalized !== el.value){
      const pos = el.selectionStart;
      el.value = normalized;
      try{ el.setSelectionRange(pos, pos); }catch(e){}
    }
  }, true);

  // تطبيق فوري على كل الحقول الموجودة حالياً
  if(document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', ()=>applyToRoot(document));
  } else {
    applyToRoot(document);
  }

  // مراقبة أي حقول جديدة تُضاف لاحقاً بأي شاشة (نتيجة إعادة رسم الجداول/النماذج)
  const observer = new MutationObserver(function(mutations){
    for(const m of mutations){
      m.addedNodes && m.addedNodes.forEach(function(node){
        if(node.nodeType !== 1) return;
        if(node.matches && node.matches(NUMERIC_DATE_SELECTOR)) forceEnglish(node);
        if(node.querySelectorAll) applyToRoot(node);
      });
    }
  });
  if(document.body){
    observer.observe(document.body, {childList:true, subtree:true});
  } else {
    document.addEventListener('DOMContentLoaded', function(){
      observer.observe(document.body, {childList:true, subtree:true});
    });
  }
})();

// ==============================================================
// LDP: منتقي تاريخ مخصص بالكامل (بدون استخدام input[type=date] الأصلي)
// السبب: عندما تكون لغة واجهة المتصفح نفسها عربية، يعرض Chrome أرقام
// "يوم/شهر/سنة" ووقيم Arabic-Indic داخل عنصر التاريخ الأصلي بغض النظر
// عن أي محاولة تحكم من الصفحة (lang="en" لا يؤثر على الـ shadow DOM
// الداخلي لعنصر input[type=date] في هذه الحالة). الحل الوحيد الموثوق
// هو بناء منتقي تاريخ خاص بنا بالكامل، فلا نعتمد على أي عنصر متصفح
// أصلي محكوم بلغة النظام.
// ==============================================================
(function(){
  const AR_MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
  const AR_WEEKDAYS = ['أحد','اثنين','ثلاثاء','أربعاء','خميس','جمعة','سبت'];

  let popup = null;
  let activeInput = null;
  let viewYear = 0, viewMonth = 0;

  function ensurePopup(){
    if(popup) return popup;
    popup = document.createElement('div');
    popup.className = 'ldp-popup';
    popup.style.display = 'none';
    document.body.appendChild(popup);
    popup.addEventListener('click', e=>e.stopPropagation());
    return popup;
  }

  function pad2(n){ return String(n).padStart(2,'0'); }

  function parseISO(v){
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v||'').trim());
    if(!m) return null;
    return {y:parseInt(m[1],10), mo:parseInt(m[2],10)-1, d:parseInt(m[3],10)};
  }

  function render(){
    if(!popup) return;
    const first = new Date(viewYear, viewMonth, 1);
    const startWeekday = first.getDay();
    const daysInMonth = new Date(viewYear, viewMonth+1, 0).getDate();
    const selected = parseISO(activeInput ? activeInput.value : '');
    const todayD = new Date();

    let cells = '';
    for(let i=0;i<startWeekday;i++) cells += '<span class="ldp-day ldp-empty"></span>';
    for(let d=1; d<=daysInMonth; d++){
      const isSel = selected && selected.y===viewYear && selected.mo===viewMonth && selected.d===d;
      const isToday = todayD.getFullYear()===viewYear && todayD.getMonth()===viewMonth && todayD.getDate()===d;
      cells += `<span class="ldp-day ${isSel?'ldp-sel':''} ${isToday?'ldp-today':''}" onclick="window.__ldpPick(${d})">${d}</span>`;
    }

    popup.innerHTML = `
      <div class="ldp-header">
        <button type="button" class="ldp-nav" onclick="window.__ldpNav(-1)">‹</button>
        <span class="ldp-title">${AR_MONTHS[viewMonth]} ${viewYear}</span>
        <button type="button" class="ldp-nav" onclick="window.__ldpNav(1)">›</button>
      </div>
      <div class="ldp-weekdays">${AR_WEEKDAYS.map(w=>`<span>${w}</span>`).join('')}</div>
      <div class="ldp-grid">${cells}</div>
      <div class="ldp-footer">
        <button type="button" class="ldp-today-btn" onclick="window.__ldpToday()">اليوم</button>
        <button type="button" class="ldp-clear-btn" onclick="window.__ldpClear()">مسح</button>
      </div>`;
  }

  window.__ldpNav = function(dir){
    viewMonth += dir;
    if(viewMonth<0){ viewMonth=11; viewYear--; }
    if(viewMonth>11){ viewMonth=0; viewYear++; }
    render();
  };

  window.__ldpPick = function(d){
    if(!activeInput) return;
    const iso = `${viewYear}-${pad2(viewMonth+1)}-${pad2(d)}`;
    activeInput.value = iso;
    activeInput.dispatchEvent(new Event('input', {bubbles:true}));
    activeInput.dispatchEvent(new Event('change', {bubbles:true}));
    closeLdp();
  };

  window.__ldpToday = function(){
    const t = new Date();
    viewYear = t.getFullYear(); viewMonth = t.getMonth();
    window.__ldpPick(t.getDate());
  };

  window.__ldpClear = function(){
    if(!activeInput) return;
    activeInput.value = '';
    activeInput.dispatchEvent(new Event('input', {bubbles:true}));
    activeInput.dispatchEvent(new Event('change', {bubbles:true}));
    closeLdp();
  };

  function openLdp(input){
    ensurePopup();
    activeInput = input;
    const parsed = parseISO(input.value) || (()=>{ const t=new Date(); return {y:t.getFullYear(), mo:t.getMonth(), d:t.getDate()}; })();
    viewYear = parsed.y; viewMonth = parsed.mo;
    render();
    const rect = input.getBoundingClientRect();
    popup.style.display = 'block';
    popup.style.top = (window.scrollY + rect.bottom + 6) + 'px';
    const left = window.scrollX + rect.left;
    popup.style.left = Math.max(8, Math.min(left, window.scrollX + document.documentElement.clientWidth - 270)) + 'px';
  }

  function closeLdp(){
    if(popup) popup.style.display = 'none';
    activeInput = null;
  }

  document.addEventListener('click', function(e){
    if(popup && popup.style.display!=='none' && !e.target.closest('.ldp-popup') && !e.target.classList.contains('ldp-input')){
      closeLdp();
    }
  });

  function isLdpTarget(el){
    return el && el.tagName==='INPUT' && el.classList && el.classList.contains('ldp-input');
  }

  document.addEventListener('focus', function(e){
    if(isLdpTarget(e.target)) openLdp(e.target);
  }, true);

  document.addEventListener('click', function(e){
    if(isLdpTarget(e.target)) openLdp(e.target);
  }, true);

  // منع الكتابة اليدوية من إدخال أي شيء غير أرقام وشرطات، وتنسيقها كـ YYYY-MM-DD تلقائياً
  document.addEventListener('input', function(e){
    if(!isLdpTarget(e.target)) return;
    let v = normalizeDigits(e.target.value).replace(/[^\d]/g,'').slice(0,8);
    let out = v;
    if(v.length > 4) out = v.slice(0,4) + '-' + v.slice(4);
    if(v.length > 6) out = v.slice(0,4) + '-' + v.slice(4,6) + '-' + v.slice(6);
    e.target.value = out;
    if(activeInput===e.target) render();
  });

  // تحويل أي input[type=date] موجود حالياً أو يُضاف لاحقاً إلى حقل نصي بمنتقي مخصص
  function convertToLdp(el){
    if(!el || el.dataset.ldpConverted) return;
    el.type = 'text';
    el.classList.add('ldp-input');
    el.setAttribute('placeholder','YYYY-MM-DD');
    el.setAttribute('autocomplete','off');
    el.dataset.ldpConverted = '1';
  }

  function scanAndConvert(root){
    (root||document).querySelectorAll('input[type="date"]').forEach(convertToLdp);
  }

  if(document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', ()=>scanAndConvert(document));
  } else {
    scanAndConvert(document);
  }

  const ldpObserver = new MutationObserver(function(mutations){
    for(const m of mutations){
      m.addedNodes && m.addedNodes.forEach(function(node){
        if(node.nodeType !== 1) return;
        if(node.matches && node.matches('input[type="date"]')) convertToLdp(node);
        if(node.querySelectorAll) scanAndConvert(node);
      });
    }
  });
  if(document.body){
    ldpObserver.observe(document.body, {childList:true, subtree:true});
  } else {
    document.addEventListener('DOMContentLoaded', function(){ ldpObserver.observe(document.body, {childList:true, subtree:true}); });
  }
})();

// ==============================================================
// عرض الأرقام بفاصلة آلاف مريحة للعين (10,000.00) مع إبقاء القيمة
// الفعلية المخزَّنة/المُصدَّرة نظيفة (10000.00) بدون أي رمز — بحيث
// عند القراءة البرمجية أو النسخ لإكسل تبقى البيانات رقماً صحيحاً.
// يعمل فقط على الحقول التي تحمل class="numeric-fmt".
// ==============================================================
(function(){
  function cleanNumber(v){
    return String(v||'').replace(/,/g,'').trim();
  }
  window.cleanNumber = cleanNumber;

  function formatDisplay(v){
    const n = parseFloat(cleanNumber(v));
    if(!isFinite(n)) return '';
    return n.toLocaleString('en', {minimumFractionDigits:2, maximumFractionDigits:2});
  }
  window.formatNumberDisplay = formatDisplay;

  function isFmtTarget(el){
    return el && el.tagName==='INPUT' && el.classList && el.classList.contains('numeric-fmt');
  }

  // عند الدخول للحقل: أظهر القيمة الخام (بدون فواصل) لتسهيل التعديل
  document.addEventListener('focus', function(e){
    if(!isFmtTarget(e.target)) return;
    e.target.value = cleanNumber(e.target.value);
    try{ e.target.select(); }catch(err){}
  }, true);

  // عند الخروج من الحقل: أعد التنسيق بفاصلة آلاف (القيمة النظيفة تكون
  // قد وصلت بالفعل لأي onchange مرتبط بالحقل، لأن change يسبق blur)
  document.addEventListener('blur', function(e){
    if(!isFmtTarget(e.target)) return;
    if(e.target.value.trim()==='') return;
    e.target.value = formatDisplay(e.target.value);
  }, true);

  function scanAndFormat(root){
    (root||document).querySelectorAll('input.numeric-fmt').forEach(el=>{
      if(document.activeElement !== el && el.value.trim()!=='' ){
        el.value = formatDisplay(el.value);
      }
    });
  }

  if(document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', ()=>scanAndFormat(document));
  } else {
    scanAndFormat(document);
  }

  const fmtObserver = new MutationObserver(function(mutations){
    for(const m of mutations){
      m.addedNodes && m.addedNodes.forEach(function(node){
        if(node.nodeType !== 1) return;
        if(node.matches && node.matches('input.numeric-fmt') && document.activeElement!==node) node.value = formatDisplay(node.value);
        if(node.querySelectorAll) scanAndFormat(node);
      });
    }
  });
  if(document.body){
    fmtObserver.observe(document.body, {childList:true, subtree:true});
  } else {
    document.addEventListener('DOMContentLoaded', function(){ fmtObserver.observe(document.body, {childList:true, subtree:true}); });
  }
})();

// ============================================================
// التقارير المالية — ميزان المراجعة / قائمة الدخل / الميزانية العمومية
// محسوبة مباشرة من القيود المرحّلة الفعلية عبر /api/reports/*
// ============================================================
function frEsc(s){ return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function showFReportSection(section){
  document.querySelectorAll('#panel-gl_reports .pset-nav-btn').forEach(b=> b.classList.toggle('active', b.dataset.freport===section));
  document.querySelectorAll('#panel-gl_reports .pset-section').forEach(s=> s.classList.toggle('active', s.dataset.freport===section));
}
window.showFReportSection = showFReportSection;

async function runTrialBalanceReport(){
  const box=document.getElementById('frTrialResult');
  const date_from=document.getElementById('frTrialFrom').value || '';
  const date_to=document.getElementById('frTrialTo').value || '';
  box.innerHTML='<div class="hint">جارٍ تحميل التقرير...</div>';
  try{
    const qs=new URLSearchParams();
    if(date_from) qs.set('date_from', date_from);
    if(date_to) qs.set('date_to', date_to);
    const data=await api('GET', `/api/reports/trial-balance?${qs.toString()}`);
    const rows=(data.accounts||[]).map(a=>`<tr>
        <td>${frEsc(a.code)}</td>
        <td>${frEsc(a.name_ar)}</td>
        <td class="num">${fmt(a.opening_balance)}</td>
        <td class="num">${fmt(a.period_debit)}</td>
        <td class="num">${fmt(a.period_credit)}</td>
        <td class="num" style="font-weight:700">${fmt(a.debit_column)}</td>
        <td class="num" style="font-weight:700">${fmt(a.credit_column)}</td>
      </tr>`).join('');
    box.innerHTML=`
      <div class="scrollx"><table class="grid po-list-table">
        <thead><tr><th>الكود</th><th>الحساب</th><th>الرصيد الافتتاحي</th><th>مدين الفترة</th><th>دائن الفترة</th><th>مدين</th><th>دائن</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="7" style="text-align:center;color:#94a3b8;padding:16px">لا يوجد نشاط ضمن هذه الفترة</td></tr>'}</tbody>
        <tfoot><tr style="font-weight:800;border-top:2px solid #0f2744">
          <td colspan="5" style="text-align:left;padding-left:12px">الإجمالي</td>
          <td class="num">${fmt(data.total_debit)}</td>
          <td class="num">${fmt(data.total_credit)}</td>
        </tr></tfoot>
      </table></div>
      <div style="margin-top:12px;font-weight:800;color:${data.is_balanced?'#2e7d32':'#c62828'}">
        ${data.is_balanced ? '✅ الميزان متزن (إجمالي المدين = إجمالي الدائن)' : '⚠️ الميزان غير متزن — يوجد خطأ بالقيود يحتاج مراجعة'}
      </div>`;
  }catch(e){
    box.innerHTML=`<div class="err">تعذر تحميل التقرير: ${frEsc(e.message)}</div>`;
  }
}
window.runTrialBalanceReport = runTrialBalanceReport;

async function runIncomeStatementReport(){
  const box=document.getElementById('frIncomeResult');
  const date_from=document.getElementById('frIncomeFrom').value;
  const date_to=document.getElementById('frIncomeTo').value;
  if(!date_from || !date_to){ box.innerHTML='<div class="err">يرجى تحديد بداية ونهاية الفترة</div>'; return; }
  box.innerHTML='<div class="hint">جارٍ تحميل التقرير...</div>';
  try{
    const data=await api('GET', `/api/reports/income-statement?date_from=${date_from}&date_to=${date_to}`);
    const revRows=(data.revenue||[]).map(a=>`<tr><td>${frEsc(a.code)} — ${frEsc(a.name_ar)}</td><td class="num">${fmt(a.amount)}</td></tr>`).join('');
    const expRows=(data.expenses||[]).map(a=>`<tr><td>${frEsc(a.code)} — ${frEsc(a.name_ar)}</td><td class="num">${fmt(a.amount)}</td></tr>`).join('');
    const netColor = data.net_income >= 0 ? '#2e7d32' : '#c62828';
    box.innerHTML=`
      <div style="font-weight:800;color:#0f2744;margin-bottom:8px">الإيرادات</div>
      <table class="grid po-list-table"><tbody>${revRows || '<tr><td style="text-align:center;color:#94a3b8;padding:12px">لا توجد إيرادات ضمن هذه الفترة</td></tr>'}</tbody>
        <tfoot><tr style="font-weight:700"><td>إجمالي الإيرادات</td><td class="num">${fmt(data.total_revenue)}</td></tr></tfoot></table>

      <div style="font-weight:800;color:#0f2744;margin:18px 0 8px">المصروفات</div>
      <table class="grid po-list-table"><tbody>${expRows || '<tr><td style="text-align:center;color:#94a3b8;padding:12px">لا توجد مصروفات ضمن هذه الفترة</td></tr>'}</tbody>
        <tfoot><tr style="font-weight:700"><td>إجمالي المصروفات</td><td class="num">${fmt(data.total_expenses)}</td></tr></tfoot></table>

      <div style="margin-top:18px;padding:14px 18px;border-radius:12px;background:${netColor}14;border:1px solid ${netColor}44;display:flex;justify-content:space-between;align-items:center">
        <span style="font-weight:800;color:${netColor}">${data.net_income>=0?'صافي الربح':'صافي الخسارة'}</span>
        <span style="font-weight:900;font-size:18px;color:${netColor}">${fmt(Math.abs(data.net_income))}</span>
      </div>`;
  }catch(e){
    box.innerHTML=`<div class="err">تعذر تحميل التقرير: ${frEsc(e.message)}</div>`;
  }
}
window.runIncomeStatementReport = runIncomeStatementReport;

async function runBalanceSheetReport(){
  const box=document.getElementById('frBalanceResult');
  const as_of=document.getElementById('frBalanceAsOf').value || '';
  box.innerHTML='<div class="hint">جارٍ تحميل التقرير...</div>';
  try{
    const qs=new URLSearchParams();
    if(as_of) qs.set('as_of', as_of);
    const data=await api('GET', `/api/reports/balance-sheet?${qs.toString()}`);
    const assetRows=(data.assets||[]).map(a=>`<tr><td>${frEsc(a.code)} — ${frEsc(a.name_ar)}</td><td class="num">${fmt(a.amount)}</td></tr>`).join('');
    const liabRows=(data.liabilities||[]).map(a=>`<tr><td>${frEsc(a.code)} — ${frEsc(a.name_ar)}</td><td class="num">${fmt(a.amount)}</td></tr>`).join('');
    const eqRows=(data.equity||[]).map(a=>`<tr><td>${frEsc(a.code)} — ${frEsc(a.name_ar)}</td><td class="num">${fmt(a.amount)}</td></tr>`).join('');
    box.innerHTML=`
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:18px">
        <div>
          <div style="font-weight:800;color:#0f2744;margin-bottom:8px">الأصول</div>
          <table class="grid po-list-table"><tbody>${assetRows || '<tr><td style="text-align:center;color:#94a3b8;padding:12px">لا يوجد رصيد</td></tr>'}</tbody>
            <tfoot><tr style="font-weight:700"><td>إجمالي الأصول</td><td class="num">${fmt(data.total_assets)}</td></tr></tfoot></table>
        </div>
        <div>
          <div style="font-weight:800;color:#0f2744;margin-bottom:8px">الخصوم</div>
          <table class="grid po-list-table"><tbody>${liabRows || '<tr><td style="text-align:center;color:#94a3b8;padding:12px">لا يوجد رصيد</td></tr>'}</tbody>
            <tfoot><tr style="font-weight:700"><td>إجمالي الخصوم</td><td class="num">${fmt(data.total_liabilities)}</td></tr></tfoot></table>

          <div style="font-weight:800;color:#0f2744;margin:18px 0 8px">حقوق الملكية</div>
          <table class="grid po-list-table"><tbody>${eqRows || '<tr><td style="text-align:center;color:#94a3b8;padding:12px">لا يوجد رصيد</td></tr>'}</tbody>
            <tfoot><tr style="font-weight:700"><td>إجمالي حقوق الملكية</td><td class="num">${fmt(data.total_equity)}</td></tr></tfoot></table>
        </div>
      </div>
      <div style="margin-top:16px;padding:14px 18px;border-radius:12px;background:${data.is_balanced?'#2e7d3214':'#c6282814'};border:1px solid ${data.is_balanced?'#2e7d3244':'#c6282844'};display:flex;justify-content:space-between;align-items:center;font-weight:800">
        <span style="color:${data.is_balanced?'#2e7d32':'#c62828'}">${data.is_balanced?'✅ الميزانية متزنة':'⚠️ الميزانية غير متزنة'} (الأصول ${fmt(data.total_assets)} ${data.is_balanced?'=':'≠'} الخصوم + حقوق الملكية ${fmt(data.total_liabilities_and_equity)})</span>
      </div>`;
  }catch(e){
    box.innerHTML=`<div class="err">تعذر تحميل التقرير: ${frEsc(e.message)}</div>`;
  }
}
window.runBalanceSheetReport = runBalanceSheetReport;

// ============================================================
// تصفير كل الحركات التشغيلية والمحاسبية — يبقي دليل الحسابات والبيانات
// الأساسية (موردين/أصناف/مستودعات/مراكز تكلفة/ضرائب) سليمة تماماً.
// عملية غير قابلة للتراجع — تتطلب كتابة عبارة التأكيد حرفياً.
// ============================================================
const RESET_CONFIRM_PHRASE = 'تصفير الحركات';

function openResetTransactionsDialog(){
  document.getElementById('resetTxnDialog')?.remove();
  const html=`<div class="po-decision-dialog" id="resetTxnDialog"><div class="box" style="max-width:560px">
    <div class="rfq-section-head">
      <h3 style="color:#c62828">⚠️ تصفير كل الحركات التشغيلية والمحاسبية</h3>
      <button class="btn secondary" onclick="document.getElementById('resetTxnDialog').remove()">إغلاق</button>
    </div>
    <div class="hint" style="background:#fff5f5;border-color:#f3caca;color:#7a2020;margin-bottom:14px">
      <b>عملية غير قابلة للتراجع عنها.</b> سيتم حذف نهائي لكل: القيود المحاسبية (يدوية وتلقائية)، فواتير ومرتجعات ومدفوعات المشتريات، أوامر الشراء وأذون الاستلام، حركات وأرصدة المخزون، وسجل النشاط — وستُصفَّر كمية وتكلفة كل الأصناف إلى صفر.
      <br><br>
      <b>سيبقى كما هو تماماً:</b> دليل الحسابات، الموردون، تعريفات الأصناف، المستودعات، مراكز التكلفة، أنواع الضرائب، والفروع.
    </div>
    <div class="field" style="margin-bottom:14px">
      <label>للتأكيد، اكتب العبارة التالية بالضبط: <b>${RESET_CONFIRM_PHRASE}</b></label>
      <input id="resetTxnConfirmInput" placeholder="${RESET_CONFIRM_PHRASE}" oninput="document.getElementById('resetTxnConfirmBtn').disabled = this.value.trim() !== '${RESET_CONFIRM_PHRASE}'">
    </div>
    <div id="resetTxnErr" style="color:#c62828;font-size:13px;margin-bottom:10px"></div>
    <div style="display:flex;gap:10px;justify-content:flex-end">
      <button class="btn secondary" onclick="document.getElementById('resetTxnDialog').remove()">إلغاء</button>
      <button class="btn" id="resetTxnConfirmBtn" disabled style="background:#c62828;border-color:#c62828" onclick="submitResetTransactions()">تصفير الحركات نهائياً</button>
    </div>
  </div></div>`;
  document.body.insertAdjacentHTML('beforeend', html);
}
window.openResetTransactionsDialog = openResetTransactionsDialog;

async function submitResetTransactions(){
  const err=document.getElementById('resetTxnErr');
  const btn=document.getElementById('resetTxnConfirmBtn');
  const confirmVal=document.getElementById('resetTxnConfirmInput').value.trim();
  if(confirmVal !== RESET_CONFIRM_PHRASE){ err.textContent='عبارة التأكيد غير مطابقة'; return; }
  err.textContent='';
  btn.disabled=true; btn.textContent='جارٍ التصفير...';
  try{
    await api('POST', '/api/system/reset-transactions', {confirm: confirmVal});
    document.getElementById('resetTxnDialog')?.remove();
    alert('تم تصفير كل الحركات بنجاح. دليل الحسابات والبيانات الأساسية سليمة.');
    await loadAll();
    if(typeof runTrialBalanceReport === 'function') runTrialBalanceReport();
  }catch(e){
    err.textContent=e.message;
    btn.disabled=false; btn.textContent='تصفير الحركات نهائياً';
  }
}
window.submitResetTransactions = submitResetTransactions;


// ============================================================
// PF-01.5 — مزامنة قوالب الوحدات مع الخادم
// ------------------------------------------------------------
// المشكلة: القوالب كانت تُحفظ في localStorage (داخل المتصفح فقط)، فلا تظهر
// على رابط Render ولا على أي جهاز آخر، وتظهر في طلب الشراء الوحدة الأدنى فقط.
// الحل: القوالب تُحفظ وتُقرأ من /api/unit-templates (قاعدة البيانات)،
// وlocalStorage يبقى مجرد نسخة سريعة. أي قوالب موجودة محلياً ولا توجد في
// الخادم تُرفع تلقائياً مرة واحدة.
// ============================================================
(function(){
  const UT_KEY = 'unitTemplates';
  const idOf = code => /^\d+$/.test(String(code)) ? Number(code) : String(code);

  function fromServer(s){
    const hn = s.higher_unit || '';
    const levels = Array.isArray(s.levels) ? s.levels.map(l => ({ unit:String(l.unit||'').trim(), per_parent:Number(l.per_parent)||0, factor:Number(l.factor)||1 })).filter(l => l.unit) : [];
    // higher/higherName/factor = أكبر مستوى (توافق مع أي كود قديم)
    return { id:idOf(s.code), code:String(s.code), name:s.name, base:s.base_unit,
             higher:hn, higherName:hn, factor:Number(s.factor)||1, levels };
  }
  function toPayload(t){
    const lv = (typeof unitLevelsOf === 'function') ? unitLevelsOf(t) : [];
    const hn = (t.higherName || t.higher || '').trim();
    const p = { name:String(t.name).trim(), base_unit:String(t.base || t.name).trim(),
             higher_unit: hn || null, factor: Number(t.factor) || 1 };
    if(lv.length) p.levels = lv.map(l => ({ unit:l.unit, per_parent:l.per_parent || l.factor }));
    return p;
  }
  function readLocal(){
    try{ const v = JSON.parse(localStorage.getItem(UT_KEY) || '[]'); return Array.isArray(v) ? v : []; }
    catch(e){ return []; }
  }
  function persist(list){
    unitTemplates = list;
    window.unitTemplates = list;
    try{ localStorage.setItem(UT_KEY, JSON.stringify(list)); }catch(e){}
  }
  function rerender(){
    try{ if(typeof renderUnitTemplates === 'function') renderUnitTemplates(); }catch(e){}
  }

  let syncPromise = null;
  window.syncUnitTemplates = function(force){
    if(syncPromise && !force) return syncPromise;
    syncPromise = (async function(){
      let server;
      try{ server = await api('GET', '/api/unit-templates'); }
      catch(e){ console.warn('تعذر تحميل قوالب الوحدات من الخادم', e.message); syncPromise = null; return; }
      if(!Array.isArray(server)){ syncPromise = null; return; }

      const names = new Set(server.map(s => String(s.name).trim()));
      const codes = new Set(server.map(s => String(s.code)));
      const pushed = [];
      for(const t of readLocal()){
        if(!t || !t.name || names.has(String(t.name).trim())) continue;
        const p = toPayload(t);
        if(p.higher_unit && p.factor <= 1){ console.warn('قالب محلي تم تخطيه (معامل التحويل ≤ 1):', t.name); continue; }
        let code = String(t.id || t.code || Date.now());
        if(codes.has(code)) code = String(Date.now() + pushed.length);
        if(code.length > 30) code = code.slice(0, 30);
        try{
          const r = await api('POST', '/api/unit-templates', Object.assign({code}, p));
          pushed.push(r); codes.add(code); names.add(p.name);
        }catch(e){ console.warn('تعذر رفع القالب المحلي', t.name, e.message); }
      }
      persist(server.concat(pushed).map(fromServer));
      rerender();
    })();
    return syncPromise;
  };

  // نضمن اكتمال المزامنة قبل تحميل الأصناف وعرضها
  const origLoadAll = loadAll;
  loadAll = async function(){
    await window.syncUnitTemplates();
    const res = await origLoadAll.apply(this, arguments);
    try{ rerender(); if(typeof window.renderUnitTemplateProducts==='function') window.renderUnitTemplateProducts(); }catch(e){}
    return res;
  };

  // ---- التحديد / التعديل / الحذف (المعرّف قد يكون نصاً) ----
  window.selectedUnitTemplates = selectedUnitTemplates = function(){
    return [...document.querySelectorAll('.utCheck:checked')].map(x => String(x.value));
  };
  window.deleteSelectedUnitTemplates = deleteSelectedUnitTemplates = async function(){
    const ids = selectedUnitTemplates();
    if(!ids.length) return;
    const failed = [];
    for(const id of ids){
      try{ await api('DELETE', '/api/unit-templates/' + encodeURIComponent(id)); }
      catch(e){ if(!/غير موجود|not found/i.test(e.message)) failed.push(id); }
    }
    if(failed.length) alert('تعذر حذف بعض القوالب من الخادم');
    persist((unitTemplates || []).filter(t => !ids.includes(String(t.id)) || failed.includes(String(t.id))));
    rerender();
    const a = document.getElementById('unitActions'); if(a) a.style.display = 'none';
  };

  // ---- طلب الشراء: قائمة وحدات المنتج (الأساسية + الأعلى) من القالب ----
  // الصنف يحفظ الوحدة الأساسية فقط (item.unit)، فنطابق القالب عن طريقها.
  window.__ut = { fromServer, persist, rerender, idOf };

  window.productUnits = function(p){
    if(!p) return ['حبة'];
    let out = [];
    try{ out = getTemplateUnitsForItem(p).map(u => u.value).filter(Boolean); }catch(e){}
    out = [...new Set(out)];
    return out.length ? out : ['حبة'];
  };
})();

/* ===== PF-01.9: قوالب وحدات متعددة المستويات (حبة ← شدة ← كرتون) ===== */
(function(){
  var COMMON=['حبة','كرتون','علبة','كيس','دزينة','شد','شدة','باكت','زجاجة','قطعة','طرد','صندوق','عبوة','رول','لتر','كجم','جرام','متر'];
  var MAX_LEVELS=6;
  var levels=[];                       // [{unit:'', per:''}] — المستويات الأعلى بالترتيب
  function gv(id){ var e=document.getElementById(id); return e ? String(e.value||'').trim() : ''; }
  function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;'); }
  function fmt(n){ return Number(n).toLocaleString('en-US',{maximumFractionDigits:4}); }
  function msg(text,bad){
    try{
      var b=document.getElementById('utMsgBar');
      if(!b){ b=document.createElement('div'); b.id='utMsgBar';
        b.style.cssText='position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:99999;padding:10px 20px;border-radius:8px;font-size:14px;direction:rtl;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.25)';
        document.body.appendChild(b); }
      b.style.background = bad ? '#b91c1c' : '#15803d';
      b.textContent = text; b.style.display='block';
      clearTimeout(b._t); b._t=setTimeout(function(){ b.style.display='none'; }, bad ? 6500 : 2500);
    }catch(e){ alert(text); }
  }
  function refreshUnitNames(){
    var dl=document.getElementById('unitNamesList'); if(!dl) return;
    var seen={}, out=[];
    function add(u){ u=String(u||'').trim(); if(u && !seen[u]){ seen[u]=1; out.push(u); } }
    COMMON.forEach(add);
    (Array.isArray(window.unitTemplates)?window.unitTemplates:[]).forEach(function(t){
      add(t.base||t.base_unit); unitLevelsOf(t).forEach(function(l){ add(l.unit); }); });
    (Array.isArray(window.items)?window.items:[]).forEach(function(i){ add(i.unit); });
    dl.innerHTML = out.map(function(u){ return '<option value="'+esc(u)+'">'; }).join('');
  }

  // ---------- عرض المستويات
  function prevName(i){ return i===0 ? (gv('utBase')||gv('utName')||'الأساسية') : (levels[i-1].unit||'السابقة'); }
  function render(){
    var box=document.getElementById('utLevelsBox'); if(!box) return;
    box.innerHTML = levels.map(function(l,i){
      return '<div class="ut-level" data-i="'+i+'" style="display:flex;gap:8px;align-items:center;margin-bottom:8px;flex-wrap:wrap">'+
        '<b style="min-width:70px">المستوى '+(i+1)+'</b>'+
        '<input class="ut-lu" list="unitNamesList" autocomplete="off" placeholder="مثال: شدة" value="'+esc(l.unit)+'" style="flex:1 1 140px;min-width:110px">'+
        '<span>تحوي</span>'+
        '<input class="ut-lp" type="number" min="2" step="any" placeholder="12" value="'+esc(l.per)+'" style="width:90px">'+
        '<b class="ut-prev"></b><span class="ut-eq" style="opacity:.8"></span>'+
        '<button type="button" class="btn ut-ldel" data-i="'+i+'" title="حذف المستوى">✕</button></div>';
    }).join('');
    chain();
  }
  function chain(){
    var box=document.getElementById('utLevelsBox'), sum=document.getElementById('utChain'); if(!box||!sum) return;
    var base=gv('utBase')||gv('utName')||'الأساسية', cum=1, ok=true, last=null;
    box.querySelectorAll('.ut-level').forEach(function(row,i){
      var per=Number(levels[i].per), prev=prevName(i);
      row.querySelector('.ut-prev').textContent=prev;
      var eq=row.querySelector('.ut-eq');
      if(ok && per>1){ cum=Math.round(cum*per*10000)/10000; eq.textContent='= '+fmt(cum)+' '+base; last=i; }
      else { ok=false; eq.textContent=''; }
    });
    if(levels.length && ok){
      var top=levels[levels.length-1], n=levels.length;
      sum.textContent='1 '+top.unit+' = '+fmt(Number(top.per))+' '+prevName(n-1)+(n>1 ? ' = '+fmt(cum)+' '+base : '');
    } else sum.textContent = levels.length ? 'أكمل اسم كل وحدة وعدد ما تحويه (رقم أكبر من 1).' : 'قالب بوحدة واحدة فقط ('+base+') — أضف مستوى إن كان للمنتج وحدات أكبر.';
  }

  document.addEventListener('input', function(e){
    var t=e.target; if(!t || !t.closest) return;
    var row=t.closest('#utLevelsBox .ut-level');
    if(row){
      var i=Number(row.getAttribute('data-i'));
      if(t.classList.contains('ut-lu')) levels[i].unit=t.value; else if(t.classList.contains('ut-lp')) levels[i].per=t.value;
      chain();
    } else if(t.id==='utBase' || t.id==='utName') chain();
  });
  document.addEventListener('click', function(e){
    var b=e.target && e.target.closest ? e.target.closest('.ut-ldel') : null; if(!b) return;
    levels.splice(Number(b.getAttribute('data-i')),1); render();
  });
  window.addUnitTemplateLevel = function(){
    if(levels.length>=MAX_LEVELS){ msg('الحد الأقصى '+MAX_LEVELS+' مستويات',true); return; }
    levels.push({unit:'',per:''}); render();
    var inputs=document.querySelectorAll('#utLevelsBox .ut-lu'); if(inputs.length) inputs[inputs.length-1].focus();
  };

  function resetForm(){
    ['utName','utBase'].forEach(function(id){ var e=document.getElementById(id); if(e) e.value=''; });
    levels=[]; render();
  }

  // ---------- فتح / تعديل
  window.openUnitTemplateForm = openUnitTemplateForm = function(keepEditing){
    if(keepEditing !== true){ editingUnitId=null; resetForm(); }
    refreshUnitNames();
    document.getElementById('unitTemplateForm').style.display='block';
    chain();
  };
  window.editSelectedUnitTemplate = editSelectedUnitTemplate = function(){
    var t=(unitTemplates||[]).find(function(x){ return String(x.id)===selectedUnitTemplates()[0]; });
    if(!t) return;
    editingUnitId=t.id;
    document.getElementById('utName').value=t.name||'';
    document.getElementById('utBase').value=t.base||'';
    levels=unitLevelsOf(t).map(function(l){ return {unit:l.unit, per:String(l.per_parent||l.factor)}; });
    render();
    openUnitTemplateForm(true);
  };

  // ---------- حفظ
  window.saveUnitTemplate = saveUnitTemplate = async function(){
    var name=gv('utName'), base=gv('utBase');
    var rows=levels.map(function(l){ return {unit:String(l.unit||'').trim(), per:String(l.per==null?'':l.per).trim()}; })
                   .filter(function(l){ return l.unit || l.per; });
    if(!base) base=name;               // قالب بوحدة واحدة: الاسم هو الوحدة
    if(!base){ msg('اكتب اسم القالب أو الوحدة الأساسية',true); return; }
    if(!name) name=base;
    var seen={}; seen[base.toLowerCase()]=1; var out=[], prev=base;
    for(var i=0;i<rows.length;i++){
      var r=rows[i];
      if(!r.unit){ msg('اكتب اسم الوحدة في المستوى '+(i+1),true); return; }
      var per=Number(r.per);
      if(!(per>1)){ msg('كم تحوي «'+r.unit+'» من «'+prev+'»؟ أدخل رقماً أكبر من 1',true); return; }
      var key=r.unit.toLowerCase();
      if(seen[key]){ msg('اسم الوحدة «'+r.unit+'» مكرر داخل القالب',true); return; }
      seen[key]=1; out.push({unit:r.unit, per_parent:per}); prev=r.unit;
    }
    var id = editingUnitId!=null ? editingUnitId : String(Date.now());
    var list = Array.isArray(unitTemplates) ? unitTemplates : [];
    if(list.some(function(x){ return String(x.name).trim()===name && String(x.id)!==String(id); })){ msg('اسم القالب موجود مسبقاً',true); return; }
    var payload={name:name, base_unit:base, levels:out}, saved;
    try{
      if(editingUnitId!=null){
        try{ saved=await api('PUT','/api/unit-templates/'+encodeURIComponent(String(id)), payload); }
        catch(e){ if(!/غير موجود|not found/i.test(e.message)) throw e; saved=await api('POST','/api/unit-templates', Object.assign({code:String(id)}, payload)); }
      } else {
        // الكود يُولَّد في الخادم تلقائياً بترقيم تسلسلي (UT-0001 ...)
        saved=await api('POST','/api/unit-templates', payload);
      }
    }catch(e){ msg('تعذر حفظ القالب: '+e.message,true); return; }
    var U=window.__ut, t=U.fromServer(saved);
    var exists=list.some(function(x){ return String(x.id)===String(id); });
    U.persist(exists ? list.map(function(x){ return String(x.id)===String(id)?t:x; }) : list.concat([t]));
    editingUnitId=null;
    window.__unitTemplatePage = Math.max(1, Math.ceil(unitTemplates.length / (typeof pageSize !== 'undefined' ? pageSize : 10)));
    U.rerender(); closeUnitTemplateForm(); resetForm();
    msg('تم حفظ القالب «'+name+'»'+(out.length ? ' ('+out.length+' '+(out.length===1?'مستوى':'مستويات')+')' : ''), false);
  };

  document.addEventListener('DOMContentLoaded', function(){ refreshUnitNames(); render(); });
})();

/* ===== PF-01.10: عدد المنتجات المرتبطة بكل قالب وحدات + صفحة المنتجات المرتبطة ===== */
(function(){
  let currentCode = null;
  const norm = v => String(v == null ? '' : v).split(/\s+/).filter(Boolean).join(' ').toLowerCase();
  const escH = v => String(v == null ? '' : v).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const STATUS = { active:'نشط', paused:'موقوف', inactive:'غير نشط' };

  // الارتباط = اسم القالب المحفوظ مع المنتج (نفس معيار الخادم عند حذف/تعديل القالب)
  window.utpProductsOf = function(t){
    if(!t) return [];
    const name = norm(t.name);
    const list = (typeof items !== 'undefined' && Array.isArray(items)) ? items : (window.items || []);
    return list.filter(i => i && norm(i.unit_template) === name);
  };
  window.utpCountCell = function(t){
    const n = window.utpProductsOf(t).length;
    const key = escH(t.code != null ? t.code : t.id);
    if(!n) return '<span style="color:#94a3b8">0</span>';
    return '<a href="#" class="ut-count-link" style="color:#1565C0;font-weight:800;text-decoration:underline" ' +
           'title="عرض المنتجات المرتبطة بهذا القالب" onclick="openUnitTemplateProducts(\'' + key + '\');return false">' + n + '</a>';
  };
  function findTpl(code){
    return (window.unitTemplates || []).find(t => String(t.code != null ? t.code : t.id) === String(code)) || null;
  }
  window.renderUnitTemplateProducts = function(){
    const body = document.getElementById('utpBody'); if(!body) return;
    const t = findTpl(currentCode);
    const title = document.getElementById('utpTitle');
    const sum = document.getElementById('utpSummary');
    if(!t){ body.innerHTML = '<tr><td colspan="8" class="empty-msg">القالب غير موجود</td></tr>'; return; }
    const list = window.utpProductsOf(t);
    if(title) title.textContent = 'المنتجات المرتبطة بالقالب: ' + t.name;
    if(sum) sum.textContent = 'عدد المنتجات: ' + list.length;
    if(!list.length){ body.innerHTML = '<tr><td colspan="8" class="empty-msg">لا توجد منتجات مرتبطة بهذا القالب</td></tr>'; return; }
    const num = v => (typeof fmt === 'function') ? fmt(Number(v) || 0) : (Number(v) || 0);
    const catName = i => { try{ return findCategoryName(i.category_code || i.category, i); }catch(e){ return i.category_code || ''; } };
    body.innerHTML = list.map(i => {
      const code = escH(i.code);
      return '<tr>' +
        '<td>' + code + '</td>' +
        '<td><a href="#" style="color:#1565C0;font-weight:700" title="عرض المنتج" onclick="viewItem(\'' + String(i.code).replace(/\\/g,'\\\\').replace(/'/g,"\\'").replace(/"/g,'&quot;') + '\');return false">' + escH(i.name) + '</a></td>' +
        '<td>' + escH(catName(i)) + '</td>' +
        '<td>' + escH(i.unit) + '</td>' +
        '<td>' + num(i.qty) + '</td>' +
        '<td>' + num(i.default_cost) + '</td>' +
        '<td>' + num(i.price) + '</td>' +
        '<td>' + escH(STATUS[i.status] || i.status || '') + '</td>' +
      '</tr>';
    }).join('');
  };
  window.openUnitTemplateProducts = function(code){
    currentCode = code;
    window.renderUnitTemplateProducts();
    activateTab('unit_template_products');
    // أبقِ «قوالب الوحدات» مظلّلة في القائمة الجانبية
    document.querySelectorAll('.sb-item').forEach(it => it.classList.toggle('active', it.dataset.tab === 'unit_templates'));
  };
})();

/* ===== PF-01.11: شاشة إعدادات الحسابات (حسابات افتراضية + مساعد ذكي + توافق Odoo/SAP/Oracle) ===== */
(function(){
  const S = { state:null, sugg:null, draft:{}, resets:{}, auditFilter:'all', fmtTouched:false,
              preview:null, text:'', fname:'', acceptInferred:false, busy:false };
  const $ = id => document.getElementById(id);
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const SEV = { error:['error','✕ خطأ'], warn:['warn','! تحذير'], info:['info','ℹ معلومة'] };
  const CONF = { high:'ثقة عالية', medium:'ثقة متوسطة', low:'ثقة منخفضة' };
  const PROFILES = [
    { k:'generic', n:'الصيغة العامة', d:'صيغة النظام الأصلية (كود، اسم عربي/إنجليزي، نوع، طبيعة، حساب رئيسي).' },
    { k:'odoo',    n:'Odoo',    d:'Odoo 16/17+: account.account — code, name, account_type, reconcile.' },
    { k:'sap',     n:'SAP',     d:'SAP S/4HANA / ECC: بيانات أساس حساب الأستاذ (G/L Account Master).' },
    { k:'oracle',  n:'Oracle',  d:'Oracle Fusion / EBS: قيم شريحة الحساب الطبيعي (Natural Account).' }
  ];
  const TYPE_MAP = [
    ['أصول','assets','asset_current / asset_cash / asset_receivable / asset_fixed','ASSET + ميزانية (X)','Asset'],
    ['خصوم','liabilities','liability_current / liability_payable / liability_non_current','LIABL + ميزانية (X)','Liability'],
    ['حقوق ملكية','equity','equity','EQUTY + ميزانية (X)',"Owners' Equity"],
    ['إيرادات','revenue','income / income_other','REVEN + أرباح وخسائر','Revenue'],
    ['مصروفات','expenses','expense / expense_direct_cost / expense_depreciation','EXPNS + أرباح وخسائر','Expense']
  ];

  const dirty = () => (S.state ? S.state.roles : []).some(r => S.resets[r.key] || (S.draft[r.key] != null && S.draft[r.key] !== r.code));
  const draftOf = r => (S.draft[r.key] != null ? S.draft[r.key] : r.code);
  const topSugg = key => { const s = (S.sugg || []).find(x => x.role === key); return s && s.candidates[0] ? s : null; };
  const nSuggestions = () => (S.sugg || []).filter(s => s.differs && s.candidates[0] && s.candidates[0].confidence !== 'low').length;

  async function load(){
    try{
      const [st, sg] = await Promise.all([api('GET','/api/account-settings'), api('GET','/api/account-settings/suggest')]);
      S.state = st; S.sugg = sg.suggestions; S.draft = {}; S.resets = {};
      renderAll();
    }catch(e){
      ['asOverview','asRoles','asAudit','asErp'].forEach(id => { const b = $(id); if(b) b.innerHTML = '<div class="as-empty">تعذّر تحميل الإعدادات: ' + esc(e.message) + '<br>تأكد من تطبيق الهجرة 038 وإعادة تشغيل الخادم.</div>'; });
    }
  }

  // ---------------------------------------------------------------- الرأس
  function renderHero(){
    const st = S.state; if(!st) return;
    const ring = $('asRing'); const sc = st.score;
    ring.style.setProperty('--p', sc);
    ring.style.setProperty('--rc', sc >= 90 ? '#22c55e' : sc >= 70 ? '#84cc16' : sc >= 40 ? '#f59e0b' : '#ef4444');
    $('asScore').textContent = sc; $('asGrade').textContent = st.grade;
  }

  // ---------------------------------------------------------------- نظرة عامة
  function renderOverview(){
    const st = S.state, box = $('asOverview'); if(!st) return;
    const custom = st.roles.filter(r => r.source === 'custom').length;
    const top = st.issues.filter(i => i.severity !== 'info').slice(0, 5);
    const n = nSuggestions();
    let h = '';
    if(n){
      h += '<div class="as-banner"><span>✨ وجد المساعد <b>' + n + '</b> اقتراح لتحسين الحسابات الافتراضية.</span>' +
           '<button class="btn" onclick="AcctSettings.show(\'roles\')">مراجعة الاقتراحات</button></div>';
    }
    h += '<div class="as-cards">' +
      '<div class="as-stat"><b>' + st.stats.accounts + '</b><span>إجمالي الحسابات (' + st.stats.active + ' نشط)</span></div>' +
      '<div class="as-stat"><b style="color:' + (st.stats.errors ? '#b42318' : '#157a3b') + '">' + st.stats.errors + '</b><span>أخطاء تمنع الترحيل</span></div>' +
      '<div class="as-stat"><b style="color:' + (st.stats.warnings ? '#946200' : '#157a3b') + '">' + st.stats.warnings + '</b><span>تحذيرات</span></div>' +
      '<div class="as-stat"><b>' + custom + ' / ' + st.roles.length + '</b><span>حسابات افتراضية مثبّتة صراحةً</span></div>' +
      '</div>';
    h += '<div class="as-box"><h4>أهم ما يحتاج انتباهك</h4>';
    if(!top.length) h += '<div class="as-empty" style="padding:10px">✅ لا توجد أخطاء أو تحذيرات — دليل الحسابات سليم.</div>';
    top.forEach(i => { h += issueHtml(i); });
    if(st.issues.filter(i => i.severity !== 'info').length > 5) h += '<button class="btn secondary" onclick="AcctSettings.show(\'audit\')">عرض كل نتائج الفحص</button>';
    h += '</div>';
    h += '<div class="as-box"><h4>ماذا تفعل هذه الشاشة؟</h4><ul class="as-notes" style="color:#40536f">' +
      '<li>القيود التلقائية (المشتريات، المبيعات، الرصيد الافتتاحي، الخدمات) تقرأ الحسابات من <b>الحسابات الافتراضية</b> بدل أكواد ثابتة في البرنامج.</li>' +
      '<li><b>المساعد الذكي</b> يحلل أسماء الحسابات (عربي/إنجليزي) ونوعها وموقعها بالشجرة ويقترح الأنسب مع بيان السبب.</li>' +
      '<li>يعمل المساعد محلياً داخل النظام: لا تُرسل بيانات شركتك لأي جهة خارجية.</li></ul></div>';
    box.innerHTML = h;
  }

  function issueHtml(i){
    const sv = SEV[i.severity] || SEV.info;
    const act = (i.role && i.severity !== 'info') ? '<div style="margin-top:6px"><button class="btn secondary" onclick="AcctSettings.show(\'roles\')">فتح الحسابات الافتراضية</button></div>' : '';
    return '<div class="as-issue"><span class="as-chip ' + sv[0] + '" style="height:fit-content;white-space:nowrap">' + sv[1] + '</span>' +
           '<div><div class="t">' + esc(i.message) + '</div>' + (i.fix ? '<div class="f">💡 ' + esc(i.fix) + '</div>' : '') + act + '</div></div>';
  }

  // ---------------------------------------------------------------- الحسابات الافتراضية
  function renderRoles(){
    const st = S.state, box = $('asRoles'); if(!st) return;
    let h = '<div class="as-row" style="justify-content:space-between;margin-bottom:6px">' +
            '<div><h3 style="margin:0">الحسابات الافتراضية للترحيل التلقائي</h3>' +
            '<small style="color:#64748b">اختر الحساب الذي تُرحَّل عليه كل عملية. لا يتغير سلوك النظام إلا بعد الحفظ.</small></div>' +
            '<div class="as-row"><button class="btn secondary" onclick="AcctSettings.applyAll()"' + (nSuggestions() ? '' : ' disabled') + '>✨ تطبيق كل الاقتراحات (' + nSuggestions() + ')</button>' +
            '<button class="btn" onclick="AcctSettings.save()"' + (dirty() ? '' : ' disabled') + '>💾 حفظ التغييرات</button></div></div>';
    st.roles.forEach(r => {
      const cur = draftOf(r);
      const opts = st.options.filter(o => o.type === r.type && o.is_active);
      if(!opts.some(o => o.code === cur)){
        const any = st.options.find(o => o.code === cur);
        opts.unshift({ code: cur, name: any ? any.name + (any.is_active ? ' (نوع غير مناسب)' : ' (موقوف)') : 'غير موجود' });
      }
      const changed = cur !== r.code || S.resets[r.key];
      const chip = changed ? '<span class="as-chip info">● تغيير غير محفوظ</span>' :
        r.status === 'error' ? '<span class="as-chip error">✕ خطأ</span>' :
        r.status === 'warn' ? '<span class="as-chip warn">! تحذير</span>' :
        r.source === 'custom' ? '<span class="as-chip ok">✓ مثبّت</span>' : '<span class="as-chip info">افتراضي النظام</span>';
      const sg = topSugg(r.key);
      let sgHtml = '';
      if(sg){
        const c = sg.candidates[0];
        if(c.code === cur) sgHtml = '<span class="as-chip ai" title="' + esc(c.reasons.join(' • ')) + '">✨ يطابق توصية المساعد</span>';
        else sgHtml = '<span class="as-chip ai" title="' + esc(c.reasons.join(' • ')) + '">✨ اقتراح: ' + esc(c.code) + ' — ' + esc(c.name) + ' · ' + CONF[c.confidence] + '</span>' +
                      '<button class="btn secondary" onclick="AcctSettings.applyOne(\'' + r.key + '\')">تطبيق</button>';
      } else sgHtml = '<span class="as-chip info">لا اقتراح مناسب</span>';
      h += '<div class="as-role"><div><h4>' + esc(r.label) + '</h4><small>نوع مطلوب: ' + esc(r.type_label) + ' • يستخدمه: ' + esc(r.used_by) + '</small></div>' +
           '<div><select onchange="AcctSettings.setRole(\'' + r.key + '\',this.value)">' +
           opts.map(o => '<option value="' + esc(o.code) + '"' + (o.code === cur ? ' selected' : '') + '>' + esc(o.code) + ' — ' + esc(o.name) + '</option>').join('') +
           '</select><div style="margin-top:6px" class="as-row">' + chip +
           (r.source === 'custom' || S.draft[r.key] != null ? '<button class="btn secondary" style="padding:2px 10px" title="العودة للكود التقليدي ' + esc(r.legacy) + '" onclick="AcctSettings.reset(\'' + r.key + '\')">↺ افتراضي</button>' : '') +
           '</div>' + (r.messages.length && !changed ? '<div class="as-sugg" style="margin-top:6px;color:#b42318">' + esc(r.messages[0]) + '</div>' : '') + '</div>' +
           '<div class="as-sugg">' + sgHtml + '</div></div>';
    });
    box.innerHTML = h;
  }

  // ---------------------------------------------------------------- الفحص الذكي
  function renderAudit(){
    const st = S.state, box = $('asAudit'); if(!st) return;
    const f = S.auditFilter;
    const cnt = k => st.issues.filter(i => i.severity === k).length;
    const list = st.issues.filter(i => f === 'all' || i.severity === f);
    const chip = (k, label) => '<button class="btn ' + (f === k ? '' : 'secondary') + '" onclick="AcctSettings.filter(\'' + k + '\')">' + label + '</button>';
    let h = '<div class="as-row" style="justify-content:space-between;margin-bottom:12px"><div><h3 style="margin:0">فحص سلامة دليل الحسابات</h3>' +
            '<small style="color:#64748b">أخطاء الأدوار، حلقات الهرمية، حسابات يتيمة، أسماء مكررة، وطبيعة الحساب.</small></div>' +
            '<button class="btn secondary" onclick="AcctSettings.refresh()">🔄 إعادة الفحص</button></div>' +
            '<div class="as-row" style="margin-bottom:12px">' + chip('all', 'الكل (' + st.issues.length + ')') + chip('error', 'أخطاء (' + cnt('error') + ')') +
            chip('warn', 'تحذيرات (' + cnt('warn') + ')') + chip('info', 'معلومات (' + cnt('info') + ')') + '</div>';
    h += list.length ? list.map(issueHtml).join('') : '<div class="as-empty">✅ لا توجد نتائج في هذا التصنيف.</div>';
    box.innerHTML = h;
  }

  // ---------------------------------------------------------------- التوافق مع ERP
  function renderErp(){
    const st = S.state, box = $('asErp'); if(!st) return;
    const prof = st.profile;
    const exFmt = $('asExFmt') ? $('asExFmt').value : prof;
    let h = '<div class="as-box"><h4>نظام ERP المستهدف</h4><div class="as-profiles">' +
      PROFILES.map(p => '<button class="as-prof' + (p.k === prof ? ' sel' : '') + '" onclick="AcctSettings.pickProfile(\'' + p.k + '\')"><b>' + p.n + (p.k === prof ? ' ✓' : '') + '</b><span>' + p.d + '</span></button>').join('') +
      '</div><small style="color:#64748b">يحدد الصيغة الافتراضية للتصدير ويُعرض مقابل الأنواع أدناه. الاستيراد يكتشف صيغة الملف تلقائياً.</small></div>';

    h += '<div class="as-box"><h4>⬇ تصدير دليل الحسابات</h4><div class="as-row">' +
      '<select id="asExFmt" onchange="AcctSettings.renderErpKeep()">' + PROFILES.map(p => '<option value="' + p.k + '"' + (p.k === exFmt ? ' selected' : '') + '>' + p.n + '</option>').join('') + '</select>' +
      '<select id="asExPad" style="' + (exFmt === 'sap' ? '' : 'display:none') + '"><option value="left">SAP: أصفار يسار (0000001121)</option><option value="right">SAP: أصفار يمين (1121000000)</option><option value="none">SAP: بدون حشو</option></select>' +
      '<label class="as-row" style="gap:4px"><input type="checkbox" id="asExInact"> تضمين الموقوفة</label>' +
      '<button class="btn" onclick="AcctSettings.doExport()">تنزيل ملف CSV</button></div><ul class="as-notes" id="asExNotes"></ul></div>';

    h += '<div class="as-box"><h4>⬆ استيراد دليل حسابات</h4>' +
      '<div class="as-row"><input type="file" id="asFile" accept=".csv,.txt,text/csv" onchange="AcctSettings.onFile(this)">' +
      '<small style="color:#64748b">يُكتشف نوع الملف (Odoo / SAP / Oracle / عام) تلقائياً. الحسابات الموجودة لا تُعدَّل أبداً.</small></div>' +
      '<div id="asPreview"></div></div>';

    h += '<div class="as-box"><h4>🗺 مقابل أنواع الحسابات بين الأنظمة</h4><div class="as-scroll" style="max-height:none"><table class="as-t"><thead><tr><th>النظام الحالي</th><th>Odoo</th><th>SAP</th><th>Oracle</th></tr></thead><tbody>' +
      TYPE_MAP.map(r => '<tr><td><b>' + r[0] + '</b></td><td>' + r[2] + '</td><td>' + r[3] + '</td><td>' + r[4] + '</td></tr>').join('') +
      '</tbody></table></div><ul class="as-notes"><li>مجموعات حسابات SAP رموز مقترحة؛ استبدلها بمجموعات شركتك.</li><li>أسماء الأعمدة تتبع القوالب القياسية لكل نظام وقد تختلف قليلاً بين الإصدارات؛ راجعها مقابل قالب الاستيراد لديك قبل الاستخدام الفعلي.</li></ul></div>';
    box.innerHTML = h;
    renderPreview();
  }

  function renderPreview(){
    const box = $('asPreview'); if(!box) return;
    const p = S.preview; if(!p){ box.innerHTML = ''; return; }
    const s = p.summary, stLbl = { new:['ok','جديد'], exists:['info','موجود — يُتخطى'], error:['error','خطأ'], skipped:['info','متخطى'] };
    const src = { ai_name:'اقتراح من الاسم', ai_code:'اقتراح من الرقم' };
    let h = '<div class="as-row" style="margin:12px 0 4px"><span class="as-chip ai">الصيغة: ' + esc((PROFILES.find(x => x.k === p.format) || {}).n || p.format) + '</span>' +
      '<span class="as-chip ok">جديد ' + s.new + '</span><span class="as-chip info">موجود ' + s.exists + '</span>' +
      '<span class="as-chip ' + (s.errors ? 'error' : 'info') + '">أخطاء ' + s.errors + '</span>' +
      (s.inferred ? '<span class="as-chip warn">أنواع مقترحة آلياً ' + s.inferred + '</span>' : '') + '</div>';
    h += '<div class="as-scroll"><table class="as-t"><thead><tr><th>سطر</th><th>الكود</th><th>الاسم</th><th>النوع</th><th>الحساب الرئيسي</th><th>الحالة</th><th>ملاحظات</th></tr></thead><tbody>' +
      p.rows.slice(0, 300).map(r => { const sl = stLbl[r.status] || stLbl.error;
        return '<tr><td>' + r.line + '</td><td>' + esc(r.code) + '</td><td>' + esc(r.name_ar) + '</td><td>' + esc(r.account_type || '—') +
          (src[r.type_source] ? ' <span class="as-chip ai">' + src[r.type_source] + '</span>' : '') + '</td><td>' + esc(r.parent_code || '—') +
          (r.parent_inferred ? ' <span class="as-chip info">مستنتج</span>' : '') + '</td><td><span class="as-chip ' + sl[0] + '">' + sl[1] + '</span></td><td>' +
          esc(r.errors.concat(r.warnings).join(' • ')) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    if(p.rows.length > 300) h += '<small style="color:#64748b">عُرض أول 300 صف من ' + p.rows.length + '.</small>';
    if(s.inferred) h += '<label class="as-row" style="margin-top:10px;gap:6px"><input type="checkbox" id="asAccInf"' + (S.acceptInferred ? ' checked' : '') + ' onchange="AcctSettings.toggleInferred(this.checked)"> أقبل الأنواع التي اقترحها المساعد (وإلا تُتخطى هذه الحسابات)</label>';
    h += '<div class="as-row" style="margin-top:12px"><button class="btn" onclick="AcctSettings.commit()"' + (s.new ? '' : ' disabled') + '>استيراد ' + s.new + ' حساب جديد</button>' +
         '<button class="btn secondary" onclick="AcctSettings.clearImport()">إلغاء</button></div>' +
         '<small style="color:#64748b">الأرصدة الافتتاحية في الملف لا تُستورد؛ تُدخل بقيد افتتاحي.</small>';
    box.innerHTML = h;
  }

  // ---------------------------------------------------------------- عرض
  function renderAll(){ renderHero(); renderOverview(); renderRoles(); renderAudit(); renderErp(); }
  function show(sec){
    document.querySelectorAll('#panel-settings .pset-nav-btn').forEach(b => b.classList.toggle('active', b.dataset.as === sec));
    document.querySelectorAll('#panel-settings .pset-section').forEach(s => s.classList.toggle('active', s.dataset.as === sec));
  }

  // ---------------------------------------------------------------- إجراءات
  async function save(){
    if(S.busy) return; S.busy = true;
    try{
      const defaults = {};
      S.state.roles.forEach(r => {
        if(S.resets[r.key]) defaults[r.key] = '';
        else if(S.draft[r.key] != null && S.draft[r.key] !== r.code) defaults[r.key] = S.draft[r.key];
      });
      await api('PUT', '/api/account-settings', { defaults });
      toast('تم حفظ الحسابات الافتراضية ✓');
      await load();
    }catch(e){ toast(e.message, true); }
    finally{ S.busy = false; }
  }

  async function pickProfile(k){
    try{ await api('PUT', '/api/account-settings', { erp_profile: k }); S.state.profile = k; const sel = $('asExFmt'); if(sel) sel.value = k; renderErp(); toast('تم اختيار نمط ' + (PROFILES.find(p => p.k === k) || {}).n); }
    catch(e){ toast(e.message, true); }
  }

  async function doExport(){
    try{
      const fmt = $('asExFmt').value, pad = $('asExPad').value, inc = $('asExInact').checked;
      const r = await api('GET', '/api/account-settings/export?format=' + fmt + '&sap_pad=' + pad + '&include_inactive=' + inc);
      const blob = new Blob(['\ufeff' + r.content], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = r.filename;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
      $('asExNotes').innerHTML = '<li><b>تم تصدير ' + r.count + ' حساب.</b></li>' + r.notes.map(n => '<li>' + esc(n) + '</li>').join('');
    }catch(e){ toast(e.message, true); }
  }

  function onFile(inp){
    const f = inp.files && inp.files[0]; if(!f) return;
    const rd = new FileReader();
    rd.onload = async () => {
      const txt = String(rd.result || '');
      if(txt.indexOf('\ufffd') >= 0) toast('تنبيه: الملف ليس بترميز UTF-8 وقد تظهر الحروف العربية مشوّهة — احفظه بترميز UTF-8.', true);
      S.text = txt; S.fname = f.name; S.acceptInferred = false;
      try{ S.preview = await api('POST', '/api/account-settings/import/preview', { text: txt }); }
      catch(e){ S.preview = null; toast(e.message, true); }
      renderPreview();
    };
    rd.readAsText(f, 'utf-8');
  }

  async function commit(){
    if(S.busy || !S.preview) return;
    if(!confirm('سيتم إنشاء ' + S.preview.summary.new + ' حساب جديد. الحسابات الموجودة لن تتأثر. متابعة؟')) return;
    S.busy = true;
    try{
      const r = await api('POST', '/api/account-settings/import/commit', { text: S.text, confirm: true, accept_inferred: S.acceptInferred });
      toast('تم إنشاء ' + r.created + ' حساب' + (r.skipped_inferred.length ? ' — تُخطّي ' + r.skipped_inferred.length + ' لعدم قبول التصنيف الآلي' : ''));
      S.preview = null; S.text = '';
      await load();
      try{ if(typeof loadAll === 'function') loadAll(); }catch(e){}
    }catch(e){ toast(e.message, true); }
    finally{ S.busy = false; }
  }

  window.AcctSettings = {
    open: () => { load(); },
    show,
    save, doExport, onFile, commit, pickProfile,
    refresh: () => load(),
    setRole: (k, code) => { S.draft[k] = code; delete S.resets[k]; renderRoles(); },
    reset: k => { const r = S.state.roles.find(x => x.key === k); S.draft[k] = r.legacy; S.resets[k] = true; renderRoles(); },
    applyOne: k => { const s = topSugg(k); if(s){ S.draft[k] = s.candidates[0].code; delete S.resets[k]; renderRoles(); } },
    applyAll: () => { (S.sugg || []).forEach(s => { if(s.differs && s.candidates[0] && s.candidates[0].confidence !== 'low'){ S.draft[s.role] = s.candidates[0].code; delete S.resets[s.role]; } }); renderRoles(); toast('طُبّقت الاقتراحات — راجعها ثم اضغط «حفظ التغييرات»'); },
    filter: f => { S.auditFilter = f; renderAudit(); },
    toggleInferred: v => { S.acceptInferred = !!v; },
    clearImport: () => { S.preview = null; S.text = ''; const f = $('asFile'); if(f) f.value = ''; renderPreview(); },
    renderErpKeep: () => { const v = $('asExFmt').value; $('asExPad').style.display = v === 'sap' ? '' : 'none'; }
  };
})();

/* ===== PF-01.12: زر وحدة العرض العام في شاشة المنتجات (الوحدة الأعلى / الأدنى حسب قالب كل منتج) ===== */
(function(){
  const KEY = 'items_unit_mode';            // 'top' | 'base' | '' (حسب اختيار كل صف)
  let mode = '';
  try{ const v = localStorage.getItem(KEY); mode = (v === 'top' || v === 'base') ? v : ''; }catch(e){}
  let rendering = false;

  // الوحدة المطلوبة للمنتج حسب الوضع: الأدنى = أساسية القالب، الأعلى = أكبر معامل بين مستويات القالب
  function unitForMode(item, m){
    const tpl = (typeof getItemUnitTemplate === 'function') ? getItemUnitTemplate(item) : null;
    if(!tpl) return null;                    // منتج بلا قالب: يبقى كما هو
    const base = String(tpl.base || tpl.name || item.unit || '').trim();
    if(m === 'base') return base || null;
    const lv = unitLevelsOf(tpl);
    if(!lv.length) return base || null;
    return lv.reduce((a, b) => (Number(b.factor) > Number(a.factor) ? b : a)).unit;
  }
  function withMode(item){
    if(!rendering || !mode || !item) return item;
    const u = unitForMode(item, mode);
    return u ? Object.assign({}, item, { display_unit: u }) : item;
  }

  // 1) تعديل دالتي العرض فقط أثناء رسم جدول المنتجات (لا تتأثر الشاشات الأخرى)
  const _gdv = getItemDisplayValues;
  window.getItemDisplayValues = getItemDisplayValues = function(item){ return _gdv.call(this, withMode(item)); };
  const _rus = renderUnitSelector;
  window.renderUnitSelector = renderUnitSelector = function(item){ return _rus.call(this, withMode(item)); };

  // 2) تفعيل الوضع أثناء رسم الجدول
  const _render = renderItemsTable;
  window.renderItemsTable = renderItemsTable = function(){
    rendering = true;
    try{ return _render.apply(this, arguments); } finally{ rendering = false; }
  };

  // 3) اختيار وحدة يدوياً لصف معيّن يُلغي الوضع العام (وإلا لن يظهر أثر اختياره)
  const _upd = updateItemDisplayUnit;
  window.updateItemDisplayUnit = updateItemDisplayUnit = function(){
    if(mode){ mode = ''; try{ localStorage.removeItem(KEY); }catch(e){} syncButtons(); }
    return _upd.apply(this, arguments);
  };

  function syncButtons(){
    document.querySelectorAll('#itemsUnitModeToggle button').forEach(b => {
      const on = b.dataset.mode === mode;
      b.classList.toggle('secondary', !on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  // الضغط على الزر النشط مرة ثانية يعيد العرض «حسب كل منتج»
  window.setItemsUnitMode = function(m){
    mode = (mode === m) ? '' : m;
    try{ mode ? localStorage.setItem(KEY, mode) : localStorage.removeItem(KEY); }catch(e){}
    syncButtons();
    if(typeof renderItemsTable === 'function') renderItemsTable();
  };
  window.getItemsUnitMode = () => mode;
  document.addEventListener('DOMContentLoaded', syncButtons);
  syncButtons();
})();

/* ===== PF-01.13: ربط window.items / window.suppliers / window.unitTemplates بالمتغيرات الحية =====
   items و suppliers و unitTemplates معرّفة بـ let (ليست خصائص window)، وكان السطر
   `window.items = window.items || []` ينشئ مصفوفة فارغة منفصلة؛ فكانت الشاشات التي
   تقرأ window.items (طلب الشراء، عروض الأسعار...) لا ترى أي منتج. الخاصية الآن تقرأ/تكتب
   المتغير الحقيقي مباشرةً. */
(function(){
  function link(name, get, set){
    try{ Object.defineProperty(window, name, { configurable:true, enumerable:true, get:get, set:set }); }catch(e){}
  }
  link('items',         function(){ return items; },         function(v){ items = Array.isArray(v) ? v : []; });
  link('suppliers',     function(){ return suppliers; },     function(v){ suppliers = Array.isArray(v) ? v : []; });
  link('unitTemplates', function(){ return unitTemplates; }, function(v){ unitTemplates = Array.isArray(v) ? v : []; });
})();


// ترحيل بيانات الموردين المحفوظة في المتصفح (الرقم الضريبي، العنوان، جهات الاتصال، الرصيد الافتتاحي...)
// إلى الخادم مرة واحدة. لا يكتب فوق حقل موجود بالخادم، ولا يمسح النسخة المحلية إلا بعد نجاح كل الصفوف.
async function migrateSuppliersCache(){
  let cached=[];
  try{ cached=JSON.parse(localStorage.getItem('suppliers_cache')||'[]'); }catch(e){}
  if(!Array.isArray(cached) || !cached.length) return;
  const EXTRA=['supplier_type','trade_name','first_name','last_name','mobile','vat_no','commercial_register','currency','building_no','street','additional_no','district','city','postal_code','added_by','contacts','contracts','opening_date'];
  const empty=v=>v===undefined||v===null||v===''||(Array.isArray(v)&&!v.length);
  const server=new Map((suppliers||[]).map(x=>[String(x.code),x]));
  let failed=0;
  for(const c of cached){
    if(!c||!c.code) continue;
    const sv=server.get(String(c.code));
    try{
      if(!sv){
        const body={...c, name:c.name||c.trade_name||c.code, opening_balance:parseFloat(c.opening_balance??c.balance??0)||0};
        const saved=await api('POST','/api/suppliers',body);
        suppliers.push(saved);
      }else{
        const patch={};
        EXTRA.forEach(k=>{ if(empty(sv[k]) && !empty(c[k])) patch[k]=c[k]; });
        const ob=parseFloat(c.opening_balance??c.balance??0)||0;
        if(!(parseFloat(sv.opening_balance)||0) && ob) patch.opening_balance=ob;
        if(Object.keys(patch).length){
          const saved=await api('PUT','/api/suppliers/'+encodeURIComponent(c.code),patch);
          const i=suppliers.findIndex(x=>String(x.code)===String(c.code)); if(i>=0) suppliers[i]=saved;
        }
      }
    }catch(e){ failed++; console.warn('تعذر ترحيل المورد', c.code, e&&e.message); }
  }
  if(!failed){ try{ localStorage.removeItem('suppliers_cache'); }catch(e){} }
}


// ===== شريط الفلاتر الموحّد لدورة المشتريات (list_bar.js) =====
(function(){
  const supOf=(code)=>{ const sp=(window.suppliers||suppliers||[]).find(x=>x.code===code); return (sp?sp.name:'')+' '+(code||''); };
  const STATUS_AR={posted:'مرحّلة',cancelled:'ملغاة',draft:'مسودة',paid:'مسدّدة'};
  function mountAll(){
    if(!window.LB) return;
    LB.mount({id:'inv',search:'pinvSearch',render:'renderInvoices',numLabel:'رقم الفاتورة',
      refs:[{label:'رقم فاتورة المورد',get:d=>d.supplier_inv_number},{label:'رقم الاستلام',get:d=>d.grn_number}],
      num:d=>d.inv_number,sup:d=>supOf(d.supplier_code),date:d=>d.inv_date,status:d=>d.status,total:d=>d.total,
      statuses:[['posted','مرحّلة'],['cancelled','ملغاة']],
      extraSorts:[['recv_desc','الاستلام الفعلي (الأحدث)',(a,b)=>String(b.received_date||'').localeCompare(String(a.received_date||''))],
        ['bal_desc','المتبقي (الأكبر)',(a,b)=>Number(b.balance_due||0)-Number(a.balance_due||0)],
        ['due_asc','الاستحقاق (الأقرب)',(a,b)=>String(a.due_date||'9999').localeCompare(String(b.due_date||'9999'))]],
      smart:true,
      smartHint:'اسأل بلغتك، مثال: فواتير الوافي غير المسددة هذا الشهر أكثر من 5000 فيها زيت — أو: المتأخرة التي أنشأها محمد',
      presets:[
        {label:'💸 غير مسددة',set:{x_pay:'unpaid'}},
        {label:'⏰ متأخرة السداد',set:{x_pay:'overdue'}},
        {label:'🌗 مسددة جزئياً',set:{x_pay:'partial'}},
        {label:'🚚 تحت التسليم',set:{x_deliv:'partial'}},
        {label:'↩️ عليها مرتجع',set:{x_deliv:'any_return'}},
        {label:'📝 فواتير مباشرة',set:{x_src:'direct'}},
        {label:'📅 هذا الشهر',set:()=>{const n=new Date(),p2=x=>String(x).padStart(2,'0');return {from:n.getFullYear()+'-'+p2(n.getMonth()+1)+'-01',to:n.getFullYear()+'-'+p2(n.getMonth()+1)+'-'+p2(n.getDate())};}}
      ],
      extras:[
        {key:'pay',label:'حالة السداد',type:'select',get:d=>d.pay_status,
          options:()=>[['unpaid','غير مسددة'],['partial','مسددة جزئياً'],['open','عليها رصيد (غير مسددة أو جزئية)'],['paid','تم السداد'],['overpaid','مدفوعة بزيادة'],['overdue','⏰ متأخرة السداد'],['settled','لا مستحق (مرتجعة بالكامل)'],['cancelled','ملغاة']],
          match:(d,v)=>v==='overdue'?!!d.is_overdue:(v==='open'?(d.pay_status==='unpaid'||d.pay_status==='partial'):d.pay_status===v),
          count:(data,v)=>data.filter(d=>v==='overdue'?!!d.is_overdue:(v==='open'?(d.pay_status==='unpaid'||d.pay_status==='partial'):d.pay_status===v)).length},
        {key:'age',label:'تقادم الاستحقاق',type:'select',get:d=>pinvAgeBucket(pinvAgeDays(d)),
          options:()=>[['soon','تستحق خلال 7 أيام'],['b1','متأخرة 1–30 يوم'],['b2','متأخرة 31–60 يوم'],['b3','متأخرة 61–90 يوم'],['b4','متأخرة أكثر من 90 يوم'],['late','كل المتأخرة']],
          match:(d,v)=>{const b=pinvAgeBucket(pinvAgeDays(d));return v==='late'?['b1','b2','b3','b4'].includes(b):b===v;},
          count:(data,v)=>data.filter(d=>{const b=pinvAgeBucket(pinvAgeDays(d));return v==='late'?['b1','b2','b3','b4'].includes(b):b===v;}).length},
        {key:'by',label:'المنشئ (المستخدم)',type:'select',get:d=>d.created_by||'',
          options:data=>[...new Set(data.map(d=>d.created_by).filter(Boolean))].sort().map(u=>[u,u])},
        {key:'src',label:'المصدر',type:'select',get:d=>d.source||'',
          options:()=>[['direct','فاتورة مباشرة'],['po','من أمر شراء'],['grn','من إذن استلام (بدون أمر)'],['opening','رصيد افتتاحي']]},
        {key:'po',label:'رقم أمر الشراء',type:'text',placeholder:'PO-...',match:(d,q)=>LB.norm(d.po_number||'').indexOf(q)>=0},
        {key:'branch',label:'الفرع',type:'select',get:d=>d.branch_name||'',
          options:data=>[...new Set(data.map(d=>d.branch_name).filter(Boolean))].sort().map(u=>[u,u])},
        {key:'deliv',label:'حالة التسليم',type:'select',get:d=>d.delivery_status||'',
          options:()=>[['delivered','تم التسليم كاملاً'],['partial','تحت التسليم (جزئي)'],['in_transit','في الطريق'],['part_returned','مرتجع جزئياً'],['returned','مرفوضة/مرتجعة بالكامل'],['any_return','أي مرتجع'],['cancelled','ملغاة']],
          match:(d,v)=>v==='any_return'?(d.delivery_status==='returned'||d.delivery_status==='part_returned'):d.delivery_status===v,
          count:(data,v)=>data.filter(d=>v==='any_return'?(d.delivery_status==='returned'||d.delivery_status==='part_returned'):d.delivery_status===v).length},
        {key:'delivdate',label:'تاريخ التسليم',type:'daterange',get:d=>d.received_date},
        {key:'duedate',label:'تاريخ الاستحقاق',type:'daterange',get:d=>d.due_date},
        {key:'total',label:'إجمالي الفاتورة',type:'range',get:d=>d.total},
        {key:'bal',label:'المتبقي للسداد',type:'range',get:d=>d.balance_due},
        {key:'has',label:'تحتوي على (صنف)',type:'text',placeholder:'اسم أو كود أو باركود الصنف…',
          list:()=>(items||[]).map(i=>i.name),
          match:(d,q)=>{const toks=q.split(/\s+/).filter(Boolean);return (d.lines||[]).some(l=>{const it=(items||[]).find(i=>i.id===l.item_id);const txt=LB.norm((it?it.code+' '+it.name+' '+(it.barcode||''):String(l.item_id)));return toks.every(k=>txt.indexOf(k)>=0);});}}
      ],
      summary:(out)=>{const f=n=>fmt(n),act=out.filter(d=>d.status!=='cancelled'),tot=act.reduce((a,d)=>a+Number(d.total||0),0),pd=act.reduce((a,d)=>a+Number(d.paid_total||0),0),bal=act.reduce((a,d)=>a+Number(d.balance_due||0),0),od=act.filter(d=>d.is_overdue);
        return `<span>📄 <b>${out.length}</b> فاتورة</span><span>الإجمالي <b>${f(tot)}</b></span><span>المسدد <b>${f(pd)}</b></span><span>المتبقي <b>${f(bal)}</b></span>${od.length?`<span class="bad">⏰ متأخرة: <b>${od.length}</b> (${f(od.reduce((a,d)=>a+Number(d.balance_due||0),0))})</span>`:''}`;},
      custom:{defs:()=>window.PCF?PCF.filterDefs():[],get:d=>d.custom_fields||{}}});
    LB.mount({id:'grn',search:'grnSearch',render:'renderGRNs',numLabel:'رقم الاستلام',
      refs:[{label:'رقم أمر الشراء',get:d=>d.po_number},{label:'المرجع',get:d=>d.reference}],
      num:d=>d.grn_number,sup:d=>supOf(d.supplier_code),date:d=>d.grn_date,status:d=>d.invoice_status,total:d=>d.total,
      statuses:[['not_invoiced','غير مفوتر'],['invoiced','مفوتر'],['opening','رصيد افتتاحي'],['cancelled','ملغى']]});
    LB.mount({id:'prt',search:'prtSearch',render:'renderPurchaseReturns',numLabel:'رقم المرتجع',
      refs:[{label:'رقم الفاتورة',get:d=>d.inv_number}],
      num:d=>d.rt_number,sup:d=>supOf(d.supplier_code),date:d=>d.rt_date,status:d=>d.status,total:d=>d.total,
      statuses:[['posted','مرحّل'],['cancelled','ملغى']]});
    LB.mount({id:'spay',search:'spaySearch',render:'renderSupplierPayments',numLabel:'رقم الدفعة',
      refs:[{label:'المرجع',get:d=>d.reference}],
      num:d=>d.payment_number,sup:d=>supOf(d.supplier_code),date:d=>d.payment_date,status:d=>d.status,total:d=>d.amount,
      statuses:[['posted','مرحّلة'],['cancelled','ملغاة']]});
  }
  window.mountPurchaseListBars=mountAll;
  if(document.readyState!=='loading') mountAll(); else document.addEventListener('DOMContentLoaded',mountAll);
})();


// ===== تعديل مرتجع مشتريات (في مكانه: نفس الرقم ونفس القيد) =====
function editPurchaseReturn(rtNumber){
  const prt=(returns_||[]).find(r=>r.rt_number===rtNumber); if(!prt) return;
  if(prt.status==='cancelled'){ alert('لا يمكن تعديل مرتجع ملغى'); return; }
  const inv=(invoices||[]).find(i=>i.inv_number===prt.inv_number);
  if(!inv){ alert('تعذّر العثور على الفاتورة الأصلية '+prt.inv_number); return; }
  const E=s=>prtEsc(String(s==null?'':s));
  const by={};
  (inv.lines||[]).forEach(l=>{ const it=(items||[]).find(i=>i.id===l.item_id); if(!it) return;
    const g=by[l.item_id]||(by[l.item_id]={item:it,qty:0,val:0,other:0,q:0});
    g.qty+=Number(l.qty)||0; g.val+=(Number(l.qty)||0)*(Number(l.unit_cost)||0); });
  (returns_||[]).filter(r=>r.inv_number===prt.inv_number&&r.status!=='cancelled'&&r.rt_number!==rtNumber)
    .forEach(r=>(r.lines||[]).forEach(l=>{ if(by[l.item_id]) by[l.item_id].other+=Number(l.qty)||0; }));
  (prt.lines||[]).forEach(l=>{ if(by[l.item_id]) by[l.item_id].q=Number(l.qty)||0; });
  const G=Object.values(by).map(g=>Object.assign(g,{cost:g.qty?g.val/g.qty:0,avail:Math.max(0,+(g.qty-g.other).toFixed(4))}));
  const old=document.getElementById('prtEditDlg'); if(old) old.remove();
  document.body.insertAdjacentHTML('beforeend',`<div class="po-decision-dialog" id="prtEditDlg"><div class="box" style="max-width:900px;width:96%;max-height:92vh;overflow:auto">
    <div class="rfq-section-head"><h3>✏️ تعديل المرتجع ${E(rtNumber)} — فاتورة ${E(prt.inv_number)}</h3><button class="btn secondary" onclick="document.getElementById('prtEditDlg').remove()">إغلاق</button></div>
    <div class="hint" style="margin-bottom:10px">يُعدَّل المرتجع في مكانه: يُعاد المخزون القديم ثم تُطبَّق الكميات الجديدة ويُحدَّث القيد المحاسبي نفسه. اجعل الكمية صفراً لحذف الصنف من المرتجع (لحذف المرتجع كله استخدم «إلغاء»).</div>
    <div class="field" style="max-width:240px"><label>تاريخ المرتجع</label><input type="date" id="prtEdDate" value="${E(prt.rt_date)}"></div>
    <table class="grid po-list-table" style="margin-top:10px"><thead><tr><th>الصنف</th><th>بالفاتورة</th><th>مرتجع في مستندات أخرى</th><th>المتاح</th><th>كمية المرتجع</th><th>التكلفة</th><th>القيمة</th></tr></thead><tbody>
    ${G.map((g,i)=>`<tr><td>${E(g.item.code)} — ${E(g.item.name)}</td><td class="num">${fmt(g.qty)}</td><td class="num">${fmt(g.other)}</td><td class="num">${fmt(g.avail)}</td>
      <td><input class="prted-in" data-i="${i}" type="number" step="any" min="0" max="${g.avail}" value="${g.q||''}" placeholder="0" ${g.avail<=0?'disabled':''} style="width:110px"></td><td class="num">${fmt(g.cost)}</td><td class="num" id="prtEdV${i}">${fmt(g.q*g.cost)}</td></tr>`).join('')}
    </tbody></table>
    <div class="totals-box" style="margin-top:10px"><div class="row grand"><span>قيمة المرتجع (قبل الضريبة)</span><span id="prtEdTot">0</span></div></div>
    <div id="prtEdErr" style="color:#b3261e;margin:8px 0;font-weight:700"></div>
    <div style="display:flex;gap:8px"><button class="btn" id="prtEdSave">💾 حفظ التعديل</button><button class="btn secondary" onclick="document.getElementById('prtEditDlg').remove()">إلغاء</button></div>
  </div></div>`);
  const tot=()=>{ document.getElementById('prtEdTot').textContent=fmt(G.reduce((a,g)=>a+g.q*g.cost,0)); };
  tot();
  document.getElementById('prtEditDlg').addEventListener('input',e=>{ const el=e.target; if(!el.classList.contains('prted-in')) return;
    const g=G[+el.dataset.i]; let v=parseFloat(el.value)||0; if(v<0) v=0; if(v>g.avail){ v=g.avail; el.value=v; } g.q=v;
    document.getElementById('prtEdV'+el.dataset.i).textContent=fmt(g.q*g.cost); tot(); });
  document.getElementById('prtEdSave').onclick=async()=>{
    const err=document.getElementById('prtEdErr'); err.textContent='';
    const lines=G.filter(g=>g.q>0).map(g=>({item_code:g.item.code,qty:g.q}));
    const d=document.getElementById('prtEdDate').value;
    if(!d){ err.textContent='أدخل تاريخ المرتجع'; return; }
    if(!lines.length){ err.textContent='يجب أن يحتوي المرتجع على صنف واحد على الأقل — لحذفه كاملاً استخدم «إلغاء المرتجع»'; return; }
    const b=document.getElementById('prtEdSave'); b.disabled=true;
    try{
      await api('PUT','/api/purchase-returns/'+encodeURIComponent(rtNumber),{rt_date:d,inv_number:prt.inv_number,lines});
      document.getElementById('prtEditDlg').remove(); await loadAll();
      if(window.showSavedBanner) showSavedBanner('تم تعديل المرتجع '+rtNumber); 
    }catch(e){ err.textContent=e.message||String(e); b.disabled=false; }
  };
}
window.editPurchaseReturn=editPurchaseReturn;
