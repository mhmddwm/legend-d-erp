// ============================================================
// المستخدمون والأدوار والصلاحيات — LEGEND D ERP
// يعتمد على api()/API المعرّفين بـ script.js (يُحمَّل هذا الملف بعده).
// ============================================================

let uzUsers = [];
let uzRoles = [];
let uzCatalog = { modules: [], actions: [] };
let uzLoaded = false;
let uzLimits = {};
let uzLimitsRoleId = null;
let uzEditUserId = null;
let uzEditRoleId = null;
let uzMatrixRoleId = null;
let uzMatrixDraft = null; // { moduleKey: Set(actionKeys) }

function uzEsc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function uzToast(msg, ok) {
  if (typeof toast === 'function') { toast(msg); return; }
  if (ok === false) alert(msg); else alert(msg);
}

function uzInitials(name) {
  name = (name || '').trim();
  if (!name) return '؟';
  const parts = name.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

function uzFmtDateTime(iso) {
  if (!iso) return 'لم يسجّل الدخول بعد';
  if (typeof iso === 'string' && !/(Z|[+-]\d\d:?\d\d)$/i.test(iso)) iso += 'Z';   // الخادم يرسل UTC بدون لاحقة
  const d = new Date(iso);
  if (isNaN(d)) return '-';
  const date = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  const time = d.toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' });
  return `${date} — ${time}`;
}

const UZ_ROLE_COLORS = {
  admin: 'uz-role-c0',
  accountant: 'uz-role-c2',
  purchasing_officer: 'uz-role-c3',
  warehouse_manager: 'uz-role-c1',
  warehouse_keeper: 'uz-role-c1',
  cashier: 'uz-role-c4',
  viewer: 'uz-role-c5',
};
function uzRoleColorClass(code) {
  if (UZ_ROLE_COLORS[code]) return UZ_ROLE_COLORS[code];
  let h = 0;
  for (const ch of String(code || '')) h = (h * 31 + ch.charCodeAt(0)) % 6;
  return 'uz-role-c' + h;
}

// ============================================================
// تحميل البيانات
// ============================================================
async function uzEnsureLoaded() {
  if (uzLoaded) return;
  await uzLoadAll();
}

async function uzLoadAll() {
  try {
    const [catalog, roles, users] = await Promise.all([
      api('GET', '/api/permissions/catalog'),
      api('GET', '/api/roles'),
      api('GET', '/api/users'),
    ]);
    uzCatalog = catalog || { modules: [], actions: [] };
    uzRoles = roles || [];
    uzUsers = users || [];
    try { uzLimits = ((await api('GET', '/api/role-limits')) || {}).limits || {}; } catch (e) { uzLimits = {}; }
    uzLoaded = true;
    uzRenderAll();
  } catch (e) {
    uzToast('تعذر تحميل بيانات المستخدمين والصلاحيات: ' + (e.message || e), false);
  }
}

function uzRenderAll() {
  uzRenderKpis();
  uzPopulateRoleSelectors();
  uzRenderUsers();
  uzRenderRoles();
}

// ============================================================
// شاشة المستخدمين
// ============================================================
function uzRenderKpis() {
  const box = document.getElementById('uzKpiRow');
  if (!box) return;
  const total = uzUsers.length;
  const active = uzUsers.filter(u => u.is_active).length;
  const suspended = total - active;
  const rolesUsed = new Set(uzUsers.filter(u => u.role).map(u => u.role.id)).size;
  box.innerHTML = `
    <div class="uz-kpi uz-kpi-accent"><small>إجمالي المستخدمين</small><b>${total}</b></div>
    <div class="uz-kpi uz-kpi-success"><small>حسابات نشطة</small><b>${active}</b></div>
    <div class="uz-kpi uz-kpi-coral"><small>حسابات موقوفة</small><b>${suspended}</b></div>
    <div class="uz-kpi"><small>أدوار مُستخدَمة</small><b>${rolesUsed}</b></div>
    ${uzUsers.some(u => u.is_locked) ? `<div class="uz-kpi uz-kpi-coral"><small>حسابات مقفلة</small><b>${uzUsers.filter(u => u.is_locked).length}</b></div>` : ''}
  `;
}

function uzPopulateRoleSelectors() {
  const filter = document.getElementById('uzRoleFilter');
  const select = document.getElementById('uzRoleSelect');
  if (filter) {
    const current = filter.value;
    filter.innerHTML = '<option value="">كل الأدوار</option>' +
      uzRoles.map(r => `<option value="${r.id}">${uzEsc(r.name_ar)}</option>`).join('');
    filter.value = current;
  }
  if (select) {
    const current = select.value;
    select.innerHTML = uzRoles.filter(r => r.is_active).map(r =>
      `<option value="${r.id}">${uzEsc(r.name_ar)}</option>`
    ).join('');
    if (current) select.value = current;
  }
}

function uzRenderUsers() {
  const body = document.getElementById('uzUsersBody');
  const empty = document.getElementById('uzUsersEmpty');
  if (!body) return;

  const search = (document.getElementById('uzSearchInput')?.value || '').trim().toLowerCase();
  const roleId = document.getElementById('uzRoleFilter')?.value || '';
  const status = document.getElementById('uzStatusFilter')?.value || '';

  let list = [...uzUsers];
  if (search) {
    list = list.filter(u =>
      (u.full_name || '').toLowerCase().includes(search) ||
      (u.email || '').toLowerCase().includes(search)
    );
  }
  if (roleId) list = list.filter(u => u.role && String(u.role.id) === String(roleId));
  if (status === 'active') list = list.filter(u => u.is_active);
  if (status === 'suspended') list = list.filter(u => !u.is_active);

  if (!list.length) {
    body.innerHTML = '';
    if (empty) empty.style.display = 'block';
    return;
  }
  if (empty) empty.style.display = 'none';

  body.innerHTML = list.map(u => {
    const roleBadge = u.role
      ? `<span class="uz-role-badge ${uzRoleColorClass(u.role.code)}">${uzEsc(u.role.name_ar)}</span>`
      : `<span class="uz-role-badge uz-role-c5">بدون دور</span>`;
    const statusBadge = (u.is_active
      ? `<span class="badge received">نشط</span>`
      : `<span class="badge returned">موقوف</span>`)
      + (u.is_locked ? `<span class="uz-flag red" title="مقفل حتى ${uzEsc(uzFmtDateTime(u.locked_until))}">🔒 مقفل</span>` : '')
      + (u.must_change_password ? `<span class="uz-flag" title="سيُطلب منه تغيير كلمة المرور عند الدخول">تغيير كلمة المرور مطلوب</span>` : '');
    return `
      <tr>
        <td>
          <div class="uz-user-cell">
            <div class="uz-avatar">${uzEsc(uzInitials(u.full_name))}</div>
            <div class="uz-user-meta"><b>${uzEsc(u.full_name)}</b><span>${uzEsc(u.email)}</span></div>
          </div>
        </td>
        <td>${uzEsc(u.phone || '—')}</td>
        <td>${roleBadge}</td>
        <td>${statusBadge}</td>
        <td class="muted">${uzFmtDateTime(u.last_login_at)}</td>
        <td>
          <div class="uz-row-actions">
            <button class="uz-icon-btn" title="تعديل" onclick="uzOpenUserForm(${u.id})">✏️</button>
            <button class="uz-icon-btn" title="إعادة تعيين كلمة المرور" onclick="uzResetPassword(${u.id})">🔑</button>
            ${u.is_locked ? `<button class="uz-icon-btn" title="فك القفل" onclick="uzUnlock(${u.id})">🔓</button>` : ''}
            <button class="uz-icon-btn" title="إنهاء جلساته (تسجيل خروج من كل الأجهزة)" onclick="uzForceLogout(${u.id})">⏏️</button>
            <button class="uz-icon-btn" title="${u.is_active ? 'إيقاف' : 'تفعيل'}" onclick="uzToggleActive(${u.id})">${u.is_active ? '⏸' : '▶️'}</button>
            <button class="uz-icon-btn uz-danger" title="حذف" onclick="uzDeleteUser(${u.id})">🗑️</button>
          </div>
        </td>
      </tr>`;
  }).join('');
}

function uzOpenUserForm(userId) {
  uzEditUserId = userId || null;
  const box = document.getElementById('uzUserFormBox');
  const title = document.getElementById('uzUserFormTitle');
  const pwField = document.getElementById('uzPasswordField');
  if (!box) return;

  if (uzEditUserId) {
    const u = uzUsers.find(x => x.id === uzEditUserId);
    if (!u) return;
    title.textContent = 'تعديل بيانات المستخدم';
    document.getElementById('uzFullName').value = u.full_name || '';
    document.getElementById('uzEmail').value = u.email || '';
    document.getElementById('uzPhone').value = u.phone || '';
    document.getElementById('uzRoleSelect').value = u.role ? u.role.id : '';
    document.getElementById('uzActiveToggle').checked = !!u.is_active;
    if (pwField) pwField.style.display = 'none';
    const mc0 = document.getElementById('uzMustChangeRow'); if (mc0) mc0.style.display = 'none';
  } else {
    title.textContent = 'إضافة مستخدم جديد';
    document.getElementById('uzFullName').value = '';
    document.getElementById('uzEmail').value = '';
    document.getElementById('uzPhone').value = '';
    document.getElementById('uzPassword').value = '';
    document.getElementById('uzActiveToggle').checked = true;
    const mc1 = document.getElementById('uzMustChangeRow'); if (mc1) { mc1.style.display = ''; document.getElementById('uzMustChange').checked = true; }
    if (pwField) pwField.style.display = '';
  }

  box.style.display = 'block';
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function uzCloseUserForm() {
  uzEditUserId = null;
  const box = document.getElementById('uzUserFormBox');
  if (box) box.style.display = 'none';
}

async function uzSaveUser() {
  const full_name = document.getElementById('uzFullName').value.trim();
  const email = document.getElementById('uzEmail').value.trim();
  const phone = document.getElementById('uzPhone').value.trim();
  const role_id = parseInt(document.getElementById('uzRoleSelect').value || '0', 10);
  const is_active = !!document.getElementById('uzActiveToggle').checked;

  if (!full_name || !email || !role_id) {
    uzToast('الرجاء تعبئة الاسم والبريد الإلكتروني واختيار الدور', false);
    return;
  }

  try {
    if (uzEditUserId) {
      await api('PUT', `/api/users/${uzEditUserId}`, { full_name, email, phone, role_id, is_active });
      uzToast('تم حفظ تعديلات المستخدم');
    } else {
      const password = document.getElementById('uzPassword').value;
      const pwErr = uzPasswordError(password);
      if (pwErr) { uzToast(pwErr, false); return; }
      const must_change_password = !!document.getElementById('uzMustChange').checked;
      await api('POST', '/api/users', { full_name, email, phone, password, role_id, is_active, must_change_password });
      uzToast('تم إضافة المستخدم بنجاح');
    }
    uzCloseUserForm();
    await uzLoadAll();
  } catch (e) {
    uzToast('تعذر حفظ المستخدم: ' + (e.message || e), false);
  }
}

async function uzToggleActive(id) {
  try {
    await api('POST', `/api/users/${id}/toggle-active`);
    await uzLoadAll();
  } catch (e) {
    uzToast('تعذر تنفيذ الإجراء: ' + (e.message || e), false);
  }
}

function uzPasswordError(pw) {
  if (!pw || pw.length < 8) return 'كلمة المرور يجب ألا تقل عن 8 أحرف';
  if (!/[A-Za-z\u0600-\u06FF]/.test(pw) || !/[0-9\u0660-\u0669]/.test(pw)) return 'كلمة المرور يجب أن تحتوي على حروف وأرقام معاً';
  return '';
}

async function uzResetPassword(id) {
  const pw = prompt('أدخل كلمة المرور الجديدة (8 أحرف على الأقل، حروف وأرقام):');
  if (!pw) return;
  const err = uzPasswordError(pw);
  if (err) { uzToast(err, false); return; }
  const must_change_password = confirm('هل تُلزم المستخدم بتغيير هذه كلمة المرور عند أول دخول؟\n(موصى به — اضغط "موافق")');
  try {
    await api('POST', `/api/users/${id}/reset-password`, { new_password: pw, must_change_password });
    uzToast('تم تحديث كلمة المرور وإنهاء جلسات المستخدم الحالية');
    await uzLoadAll();
  } catch (e) {
    uzToast('تعذر تحديث كلمة المرور: ' + (e.message || e), false);
  }
}

async function uzUnlock(id) {
  try {
    await api('POST', `/api/users/${id}/unlock`);
    uzToast('تم فك قفل الحساب');
    await uzLoadAll();
  } catch (e) { uzToast('تعذر فك القفل: ' + (e.message || e), false); }
}

async function uzForceLogout(id) {
  const u = uzUsers.find(x => x.id === id);
  if (!confirm(`إنهاء كل جلسات "${u ? u.full_name : ''}"؟ سيُطلب منه تسجيل الدخول من جديد.`)) return;
  try {
    await api('POST', `/api/users/${id}/force-logout`);
    uzToast('تم إنهاء جلسات المستخدم');
  } catch (e) { uzToast('تعذر إنهاء الجلسات: ' + (e.message || e), false); }
}

// ============================================================
// سجل النشاط
// ============================================================
let uzActOffset = 0, uzActTotal = 0, uzActLimit = 50, uzActLastItems = [];
const UZ_ACT_LABELS = {
  login: 'تسجيل دخول', login_failed: 'دخول فاشل', locked: 'قفل حساب', security: 'أمان الحسابات',
  create: 'إنشاء', edit: 'تعديل', delete: 'حذف', post: 'ترحيل', approve: 'اعتماد', cancel: 'إلغاء', denied: 'محاولة مرفوضة',
};

function uzShowView(v) {
  const act = v === 'activity';
  document.getElementById('uzViewUsers').style.display = act ? 'none' : '';
  document.getElementById('uzViewActivity').style.display = act ? '' : 'none';
  document.getElementById('uzTabUsers').classList.toggle('on', !act);
  document.getElementById('uzTabActivity').classList.toggle('on', act);
  if (act) {
    const sel = document.getElementById('uzActUser');
    if (sel && sel.options.length <= 1) {
      uzUsers.forEach(u => { const o = document.createElement('option'); o.value = u.id; o.textContent = u.full_name; sel.appendChild(o); });
    }
    uzActLoad(true);
  }
}

function uzActQuery() {
  const p = new URLSearchParams();
  const q = document.getElementById('uzActQ').value.trim(); if (q) p.set('q', q);
  const u = document.getElementById('uzActUser').value; if (u) p.set('user_id', u);
  const a = document.getElementById('uzActAction').value; if (a) p.set('action', a);
  const f = document.getElementById('uzActFrom').value; if (f) p.set('date_from', f);
  const t = document.getElementById('uzActTo').value; if (t) p.set('date_to', t);
  return p;
}

async function uzActLoad(reset) {
  if (reset) uzActOffset = 0;
  const p = uzActQuery(); p.set('limit', uzActLimit); p.set('offset', uzActOffset);
  try {
    const r = await api('GET', '/api/activity-log?' + p.toString());
    uzActTotal = r.total || 0; uzActLastItems = r.items || [];
    uzActRender();
  } catch (e) { uzToast('تعذر تحميل سجل النشاط: ' + (e.message || e), false); }
}

function uzActPage(d) {
  const n = uzActOffset + d * uzActLimit;
  if (n < 0 || n >= uzActTotal) return;
  uzActOffset = n; uzActLoad(false);
}

function uzActRender() {
  const body = document.getElementById('uzActBody');
  const empty = document.getElementById('uzActEmpty');
  const items = uzActLastItems;
  empty.style.display = items.length ? 'none' : 'block';
  body.innerHTML = items.map(x => {
    const bad = x.action === 'denied' || x.action === 'login_failed' || x.action === 'locked';
    const lab = UZ_ACT_LABELS[x.action] || x.action;
    return `<tr>
      <td class="muted" style="white-space:nowrap">${uzEsc(uzFmtDateTime(x.created_at))}</td>
      <td>${uzEsc(x.user_name || '—')}</td>
      <td><span class="${bad ? 'uz-act-bad' : ''}">${uzEsc(lab)}</span></td>
      <td>${uzEsc(x.summary || '')}<div class="muted" style="font-size:11px;direction:ltr;text-align:right">${uzEsc((x.method || '') + ' ' + (x.path || ''))}</div></td>
      <td class="muted" style="direction:ltr">${uzEsc(x.ip || '')}</td>
      <td>${bad ? '<span class="uz-act-bad">مرفوض</span>' : '<span class="uz-act-ok">نجح</span>'}</td>
    </tr>`;
  }).join('');
  const from = uzActTotal ? uzActOffset + 1 : 0, to = Math.min(uzActOffset + uzActLimit, uzActTotal);
  document.getElementById('uzActInfo').textContent = `${from}–${to} من ${uzActTotal}`;
  document.getElementById('uzActPrev').disabled = uzActOffset <= 0;
  document.getElementById('uzActNext').disabled = uzActOffset + uzActLimit >= uzActTotal;
}

async function uzActExport() {
  const p = uzActQuery(); p.set('limit', 500); p.set('offset', 0);
  try {
    const r = await api('GET', '/api/activity-log?' + p.toString());
    const esc = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const rows = [['الوقت (UTC)', 'المستخدم', 'العملية', 'التفاصيل', 'الطريقة', 'المسار', 'IP', 'الرمز']]
      .concat((r.items || []).map(x => [x.created_at, x.user_name, UZ_ACT_LABELS[x.action] || x.action, x.summary, x.method, x.path, x.ip, x.status_code]));
    const csv = '\ufeff' + rows.map(r2 => r2.map(esc).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'activity_log.csv'; a.click();
    if ((r.total || 0) > 500) uzToast('تم تصدير أحدث 500 سجل من ' + r.total + ' — ضيّق الفلترة للمزيد');
  } catch (e) { uzToast('تعذر التصدير: ' + (e.message || e), false); }
}

async function uzDeleteUser(id) {
  const u = uzUsers.find(x => x.id === id);
  if (!confirm(`هل أنت متأكد من حذف المستخدم "${u ? u.full_name : ''}"؟ لا يمكن التراجع عن هذا الإجراء.`)) return;
  try {
    await api('DELETE', `/api/users/${id}`);
    uzToast('تم حذف المستخدم');
    await uzLoadAll();
  } catch (e) {
    uzToast('تعذر حذف المستخدم: ' + (e.message || e), false);
  }
}

// ============================================================
// شاشة الأدوار والصلاحيات
// ============================================================
function uzRenderRoles() {
  const grid = document.getElementById('uzRolesGrid');
  if (!grid) return;

  const cards = uzRoles.map(r => `
    <div class="uz-role-card ${uzMatrixRoleId === r.id ? 'uz-role-selected' : ''}">
      <div class="uz-role-card-head">
        <div>
          <h4>${uzEsc(r.name_ar)}</h4>
          <small>${uzEsc(r.code)}</small>
        </div>
        ${r.is_system ? '<span class="uz-badge-system">دور أساسي</span>' : ''}
      </div>
      <div class="uz-role-desc">${uzEsc(r.description || 'لا يوجد وصف')}</div>
      ${uzLimitsSummary(r.id)}
      <div class="uz-role-card-foot">
        <span class="uz-role-users-count">👤 ${r.users_count} مستخدم</span>
        <div class="uz-row-actions">
          <button class="uz-icon-btn" title="الصلاحيات" onclick="uzOpenMatrix(${r.id})">🛡️</button>
          ${r.code === 'admin' ? '' : `<button class="uz-icon-btn" title="حدود الدور (خصم / مبالغ)" onclick="uzOpenLimits(${r.id})">⚖️</button>`}
          <button class="uz-icon-btn" title="تعديل بيانات الدور" onclick="uzOpenRoleForm(${r.id})">✏️</button>
          ${r.is_system ? '' : `<button class="uz-icon-btn uz-danger" title="حذف" onclick="uzDeleteRole(${r.id})">🗑️</button>`}
        </div>
      </div>
    </div>
  `).join('');

  grid.innerHTML = cards + `
    <div class="uz-role-card uz-new-role-card" onclick="uzOpenRoleForm()">
      <span>+</span>
      <span>إضافة دور جديد</span>
    </div>`;
}

function uzLimitsSummary(roleId) {
  const l = uzLimits[String(roleId)];
  if (!l) return '';
  const parts = [];
  if (l.max_discount_pct) parts.push(`خصم ≤ ${l.max_discount_pct}%`);
  if (l.max_discount_amount) parts.push(`خصم ≤ ${l.max_discount_amount}`);
  if (l.max_sales_invoice) parts.push(`مبيعات ≤ ${l.max_sales_invoice}`);
  if (l.max_purchase_invoice) parts.push(`مشتريات ≤ ${l.max_purchase_invoice}`);
  return parts.length ? `<div style="margin:6px 0"><span class="uz-flag">⚖️ ${parts.join(' · ')}</span></div>` : '';
}

function uzOpenLimits(roleId) {
  const r = uzRoles.find(x => x.id === roleId);
  if (!r) return;
  uzLimitsRoleId = roleId;
  const l = uzLimits[String(roleId)] || {};
  document.getElementById('uzLimitsRoleName').textContent = r.name_ar;
  document.getElementById('uzLimPct').value = l.max_discount_pct || '';
  document.getElementById('uzLimAmt').value = l.max_discount_amount || '';
  document.getElementById('uzLimSales').value = l.max_sales_invoice || '';
  document.getElementById('uzLimPurch').value = l.max_purchase_invoice || '';
  const box = document.getElementById('uzLimitsBox');
  box.style.display = 'block';
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function uzCloseLimits() {
  uzLimitsRoleId = null;
  const box = document.getElementById('uzLimitsBox');
  if (box) box.style.display = 'none';
}

async function uzSaveLimits() {
  if (!uzLimitsRoleId) return;
  const n = id => { const v = parseFloat(document.getElementById(id).value); return v > 0 ? v : null; };
  const body = {
    max_discount_pct: n('uzLimPct'), max_discount_amount: n('uzLimAmt'),
    max_sales_invoice: n('uzLimSales'), max_purchase_invoice: n('uzLimPurch'),
  };
  if (body.max_discount_pct && body.max_discount_pct > 100) { uzToast('نسبة الخصم لا تتجاوز 100%', false); return; }
  try {
    await api('PUT', `/api/role-limits/${uzLimitsRoleId}`, body);
    uzToast('تم حفظ حدود الدور');
    uzCloseLimits();
    await uzLoadAll();
  } catch (e) { uzToast('تعذر حفظ الحدود: ' + (e.message || e), false); }
}

function uzOpenRoleForm(roleId) {
  uzEditRoleId = roleId || null;
  const box = document.getElementById('uzRoleFormBox');
  const title = document.getElementById('uzRoleFormTitle');
  const codeField = document.getElementById('uzRoleCode');
  if (!box) return;

  if (uzEditRoleId) {
    const r = uzRoles.find(x => x.id === uzEditRoleId);
    if (!r) return;
    title.textContent = 'تعديل بيانات الدور';
    codeField.value = r.code;
    codeField.disabled = true;
    document.getElementById('uzRoleNameAr').value = r.name_ar || '';
    document.getElementById('uzRoleNameEn').value = r.name_en || '';
    document.getElementById('uzRoleDesc').value = r.description || '';
  } else {
    title.textContent = 'دور جديد';
    codeField.value = '';
    codeField.disabled = false;
    document.getElementById('uzRoleNameAr').value = '';
    document.getElementById('uzRoleNameEn').value = '';
    document.getElementById('uzRoleDesc').value = '';
  }

  box.style.display = 'block';
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function uzCloseRoleForm() {
  uzEditRoleId = null;
  const box = document.getElementById('uzRoleFormBox');
  if (box) box.style.display = 'none';
}

async function uzSaveRole() {
  const name_ar = document.getElementById('uzRoleNameAr').value.trim();
  const name_en = document.getElementById('uzRoleNameEn').value.trim();
  const description = document.getElementById('uzRoleDesc').value.trim();

  if (!name_ar) { uzToast('الرجاء إدخال اسم الدور بالعربية', false); return; }

  try {
    if (uzEditRoleId) {
      await api('PUT', `/api/roles/${uzEditRoleId}`, { name_ar, name_en, description });
      uzToast('تم حفظ تعديلات الدور');
    } else {
      const code = document.getElementById('uzRoleCode').value.trim();
      if (!code) { uzToast('الرجاء إدخال رمز الدور', false); return; }
      const created = await api('POST', '/api/roles', { code, name_ar, name_en, description, permissions: {} });
      uzToast('تم إنشاء الدور — يمكنك الآن ضبط صلاحياته');
      uzCloseRoleForm();
      await uzLoadAll();
      uzOpenMatrix(created.id);
      return;
    }
    uzCloseRoleForm();
    await uzLoadAll();
  } catch (e) {
    uzToast('تعذر حفظ الدور: ' + (e.message || e), false);
  }
}

async function uzDeleteRole(id) {
  const r = uzRoles.find(x => x.id === id);
  if (!confirm(`هل تريد حذف الدور "${r ? r.name_ar : ''}"؟`)) return;
  try {
    await api('DELETE', `/api/roles/${id}`);
    uzToast('تم حذف الدور');
    await uzLoadAll();
  } catch (e) {
    uzToast('تعذر حذف الدور: ' + (e.message || e), false);
  }
}

// ---------------- مصفوفة الصلاحيات ----------------
function uzOpenMatrix(roleId) {
  const role = uzRoles.find(r => r.id === roleId);
  if (!role) return;
  uzMatrixRoleId = roleId;

  uzMatrixDraft = {};
  (uzCatalog.modules || []).forEach(m => {
    uzMatrixDraft[m.key] = new Set((role.permissions || {})[m.key] || []);
  });

  const nameEl = document.getElementById('uzMatrixRoleName');
  if (nameEl) nameEl.textContent = role.name_ar;

  uzRenderMatrixTable();
  uzRenderRoles();

  const box = document.getElementById('uzMatrixBox');
  if (box) { box.style.display = 'block'; box.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
}

function uzCloseMatrix() {
  uzMatrixRoleId = null;
  uzMatrixDraft = null;
  const box = document.getElementById('uzMatrixBox');
  if (box) box.style.display = 'none';
  uzRenderRoles();
}

function uzRenderMatrixTable() {
  const table = document.getElementById('uzMatrixTable');
  if (!table || !uzMatrixDraft) return;

  const actions = uzCatalog.actions || [];
  const modules = uzCatalog.modules || [];

  const headCells = actions.map(a => `
    <th>
      ${uzEsc(a.name_ar)}
      <div class="uz-matrix-row-all" onclick="uzToggleMatrixCol('${a.key}')">الكل</div>
    </th>
  `).join('');

  const groups = uzCatalog.groups || [], leaves = uzCatalog.leaves || [];
  const cell = (key, a) => {
    const checked = uzMatrixDraft[key] && uzMatrixDraft[key].has(a.key) ? 'checked' : '';
    return `<td><input type="checkbox" ${checked} onchange="uzToggleMatrixCell('${key}','${a.key}',this.checked)"></td>`;
  };
  const rowOf = (m, indent, gk) => `
      <tr data-g="${gk || ''}" style="${gk && !uzOpenGroups.has(gk) ? 'display:none' : ''}">
        <td style="padding-right:${indent ? 28 : 8}px">${indent ? '↳ ' : ''}${uzEsc(m.name_ar)} <span class="uz-matrix-row-all" onclick="uzToggleMatrixRow('${m.key}')">الكل</span></td>
        ${actions.map(a => cell(m.key, a)).join('')}
      </tr>`;
  const gcell = (g, a) => {
    const n = g.children.filter(c => uzMatrixDraft[c.key] && uzMatrixDraft[c.key].has(a.key)).length;
    return `<td onclick="event.stopPropagation()"><input type="checkbox" ${n === g.children.length ? 'checked' : ''} ${n > 0 && n < g.children.length ? 'data-part="1"' : ''} title="${n} من ${g.children.length}" onchange="uzToggleGroupCell('${g.key}','${a.key}',this.checked)"></td>`;
  };
  const rows = (leaves.length ? `<tr class="uz-grp"><td colspan="${actions.length + 1}">وحدات مستقلة</td></tr>` + leaves.map(m => rowOf(m, false)).join('') : '') +
    groups.map(g => `
      <tr class="uz-grp" style="cursor:pointer" onclick="uzToggleGroupOpen('${g.key}')"><td><span class="uz-arrow">${uzOpenGroups.has(g.key) ? '▾' : '◂'}</span> 📁 ${uzEsc(g.name_ar)} <small style="font-weight:400;color:#64748b">(${g.children.length} شاشة)</small> <span class="uz-matrix-row-all" onclick="event.stopPropagation();uzToggleGroupRow('${g.key}')">كل الشاشات</span></td>${actions.map(a => gcell(g, a)).join('')}</tr>` +
      g.children.map(c => rowOf(c, true, g.key)).join('')).join('');

  table.innerHTML = `
    <thead><tr><th>الوحدة</th>${headCells}</tr></thead>
    <tbody>${rows}</tbody>
  `;
  table.querySelectorAll('input[data-part]').forEach(i => { i.indeterminate = true; });
}

function uzToggleMatrixCell(moduleKey, actionKey, checked) {
  if (!uzMatrixDraft[moduleKey]) uzMatrixDraft[moduleKey] = new Set();
  if (checked) uzMatrixDraft[moduleKey].add(actionKey);
  else uzMatrixDraft[moduleKey].delete(actionKey);
}

const uzOpenGroups = new Set();
function uzToggleGroupOpen(gk) {
  if (uzOpenGroups.has(gk)) uzOpenGroups.delete(gk); else uzOpenGroups.add(gk);
  uzRenderMatrixTable();
}

function uzToggleGroupCell(gk, actionKey, checked) {
  const g = (uzCatalog.groups || []).find(x => x.key === gk); if (!g) return;
  g.children.forEach(c => { if (!uzMatrixDraft[c.key]) uzMatrixDraft[c.key] = new Set(); checked ? uzMatrixDraft[c.key].add(actionKey) : uzMatrixDraft[c.key].delete(actionKey); });
  uzRenderMatrixTable();
}

function uzToggleGroupRow(gk) {
  const g = (uzCatalog.groups || []).find(x => x.key === gk); if (!g) return;
  const actions = uzCatalog.actions || [];
  const all = g.children.every(c => actions.every(a => uzMatrixDraft[c.key] && uzMatrixDraft[c.key].has(a.key)));
  g.children.forEach(c => { uzMatrixDraft[c.key] = all ? new Set() : new Set(actions.map(a => a.key)); });
  uzRenderMatrixTable();
}

function uzToggleMatrixRow(moduleKey) {
  const actions = uzCatalog.actions || [];
  const set = uzMatrixDraft[moduleKey] || new Set();
  const allChecked = actions.every(a => set.has(a.key));
  uzMatrixDraft[moduleKey] = allChecked ? new Set() : new Set(actions.map(a => a.key));
  uzRenderMatrixTable();
}

function uzToggleMatrixCol(actionKey) {
  const modules = uzCatalog.modules || [];
  const allChecked = modules.every(m => uzMatrixDraft[m.key] && uzMatrixDraft[m.key].has(actionKey));
  modules.forEach(m => {
    if (!uzMatrixDraft[m.key]) uzMatrixDraft[m.key] = new Set();
    if (allChecked) uzMatrixDraft[m.key].delete(actionKey);
    else uzMatrixDraft[m.key].add(actionKey);
  });
  uzRenderMatrixTable();
}

async function uzSaveMatrix() {
  if (!uzMatrixRoleId || !uzMatrixDraft) return;
  const permissions = {};
  Object.keys(uzMatrixDraft).forEach(k => { permissions[k] = Array.from(uzMatrixDraft[k]); });

  try {
    await api('PUT', `/api/roles/${uzMatrixRoleId}`, { permissions });
    uzToast('تم حفظ صلاحيات الدور بنجاح');
    await uzLoadAll();
    uzCloseMatrix();
  } catch (e) {
    uzToast('تعذر حفظ الصلاحيات: ' + (e.message || e), false);
  }
}

// ============================================================
// تفعيل التحميل عند فتح أي من التبويبين لأول مرة
// ============================================================
// تحميل مضمون: (1) نقرة مفوَّضة على أي زر للتبويبين، (2) التفاف حول activateTab
// حتى يعمل التحميل مهما كان مسار فتح الشاشة (قائمة أفقية/جانبية/استدعاء برمجي)
const UZ_TABS = ['users_list', 'roles_permissions'];
document.addEventListener('click', function (e) {
  const b = e.target.closest && e.target.closest('[data-tab]');
  if (b && UZ_TABS.includes(b.dataset.tab)) uzEnsureLoaded();
}, true);
(function hookActivateTab() {
  if (typeof window.activateTab !== 'function' || window.activateTab.__uzHooked) return;
  const orig = window.activateTab;
  const wrapped = function (tabKey) {
    const r = orig.apply(this, arguments);
    if (UZ_TABS.includes(tabKey)) uzEnsureLoaded();
    return r;
  };
  wrapped.__uzHooked = true;
  window.activateTab = wrapped;
})();
