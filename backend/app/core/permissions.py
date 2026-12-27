# -*- coding: utf-8 -*-
"""
كتالوج الصلاحيات المركزي — LEGEND D ERP
=========================================
هذا الملف هو "المصدر الوحيد للحقيقة" لقائمة الوحدات (Modules) والإجراءات
(Actions) المستخدمة في نظام الأدوار والصلاحيات. أي راوتر جديد يريد حماية
مساراته يستورد `require_permission(module, action)` من app.core.security،
وأي وحدة جديدة تُضاف للنظام تُضاف هنا فقط فتظهر تلقائياً في مصفوفة
الصلاحيات بشاشة "الأدوار والصلاحيات" بالواجهة (عبر GET /api/permissions/catalog).

هذا يطابق أسماء المجموعات (data-group) المستخدمة فعلياً بالقائمة الجانبية
والقائمة الأفقية بالواجهة الأمامية (index.html) حتى تبقى الصلاحيات متوافقة
تماماً مع شاشات النظام الحالية.
"""

from typing import Dict, List

# (key, name_ar, name_en) — key يطابق data-group بالواجهة قدر الإمكان
MODULES: List[Dict[str, str]] = [
    {"key": "dashboard", "name_ar": "لوحة التحكم", "name_en": "Dashboard"},
    {"key": "accounts", "name_ar": "الحسابات والقيود", "name_en": "Accounting"},
    {"key": "purchasing", "name_ar": "المشتريات", "name_en": "Purchasing"},
    {"key": "sales", "name_ar": "المبيعات", "name_en": "Sales"},
    {"key": "pos", "name_ar": "نقاط البيع", "name_en": "Point of Sale"},
    {"key": "sales_profit", "name_ar": "أرباح المبيعات (التكلفة والربح)", "name_en": "Sales Profit"},
    {"key": "sales_below_cost", "name_ar": "إدارة الأصناف المسموح بيعها بأقل من التكلفة", "name_en": "Sales Below Cost"},
    {"key": "data_import", "name_ar": "استيراد البيانات من أنظمة أخرى", "name_en": "Data Import"},
    {"key": "customers", "name_ar": "العملاء", "name_en": "Customers"},
    {"key": "finance", "name_ar": "المالية والخزينة", "name_en": "Finance"},
    {"key": "assets", "name_ar": "الأصول الثابتة", "name_en": "Assets"},
    {"key": "inventory", "name_ar": "المخزون والمستودعات", "name_en": "Inventory"},
    {"key": "reports", "name_ar": "التقارير", "name_en": "Reports"},
    {"key": "print_templates", "name_ar": "قوالب الطباعة", "name_en": "Print Templates"},
    {"key": "general_settings", "name_ar": "الإعدادات العامة", "name_en": "General Settings"},
    {"key": "users_permissions", "name_ar": "المستخدمون والصلاحيات", "name_en": "Users & Permissions"},
]

# (key, name_ar, name_en)
ACTIONS: List[Dict[str, str]] = [
    {"key": "view", "name_ar": "عرض", "name_en": "View"},
    {"key": "create", "name_ar": "إضافة", "name_en": "Create"},
    {"key": "edit", "name_ar": "تعديل", "name_en": "Edit"},
    {"key": "delete", "name_ar": "حذف", "name_en": "Delete"},
    {"key": "export", "name_ar": "تصدير", "name_en": "Export"},
    {"key": "approve", "name_ar": "اعتماد", "name_en": "Approve"},
]

# ------------------------------------------------------------------ الصلاحيات التفصيلية
# كل شاشة وحدة مستقلة بنفس الإجراءات الست. الوحدات الأم (MODULES أعلاه) تبقى كمجموعات،
# وتُشتق صلاحيتها تلقائياً = اتحاد صلاحيات شاشاتها (للتوافق مع الكود القديم وبطاقات الصفحة الرئيسية).
# (key, name_ar, parent, [tabs]) — المسارات تُربط في core/security.py
_F = [
    ("acc_tree", "الدليل المحاسبي", "accounts", ["tree"]),
    ("acc_journal", "القيود اليومية وإضافة قيد", "accounts", ["journal", "entry"]),
    ("acc_cost", "مراكز التكلفة", "accounts", ["cost"]),
    ("acc_settings", "إعدادات الحسابات", "accounts", ["settings"]),
    ("acc_taxes", "إعدادات الضرائب", "accounts", ["tax_settings"]),
    ("pur_request", "طلب شراء", "purchasing", ["purchase_request"]),
    ("pur_rfq", "طلب عرض سعر", "purchasing", ["quotation_request"]),
    ("pur_orders", "أوامر الشراء", "purchasing", ["purchase_orders"]),
    ("pur_grn", "استلام البضاعة", "purchasing", ["goods_receipt"]),
    ("pur_invoices", "فواتير الشراء", "purchasing", ["purchase_invoices"]),
    ("pur_returns", "مرتجعات المشتريات", "purchasing", ["purchase_returns"]),
    ("pur_suppliers", "إدارة الموردين", "purchasing", ["suppliers"]),
    ("pur_payments", "مدفوعات الموردين", "purchasing", ["supplier_payments"]),
    ("pur_settings", "إعدادات المشتريات", "purchasing", ["purchase_settings"]),
    ("sal_quotes", "عروض الأسعار", "sales", ["sales_quote"]),
    ("sal_orders", "أوامر البيع", "sales", ["sales_order"]),
    ("sal_delivery", "إذن تسليم / صرف بضاعة", "sales", ["delivery_note"]),
    ("sal_invoices", "فواتير المبيعات (إنشاء وإدارة وإشعارات دائنة)", "sales", ["sales_invoice_create", "sales_invoices", "credit_notes"]),
    ("sal_returns", "مرتجعات المبيعات", "sales", ["sales_returns"]),
    ("sal_payments", "مدفوعات العملاء", "sales", ["customer_payments"]),
    ("sal_settings", "إعدادات المبيعات", "sales", ["sales_settings"]),
    ("pos_cashier", "الكاشير: بدء الجلسة والبيع والمرتجع والتسديد", "pos", ["pos_start"]),
    ("pos_sessions", "شاشة الجلسات", "pos", ["pos_sessions"]),
    ("pos_reports", "تقارير نقاط البيع", "pos", ["pos_reports"]),
    ("pos_settings", "إعدادات نقاط البيع", "pos", ["pos_settings"]),
    ("cus_manage", "إدارة العملاء وإضافة عميل", "customers", ["customers", "customer_add"]),
    ("cus_statement", "كشف حساب عميل", "customers", ["customer_statement"]),
    ("cus_aging", "أعمار الديون", "customers", ["ar_aging"]),
    ("cus_contacts", "قوائم الاتصال", "customers", ["contact_lists"]),
    ("cus_settings", "إعدادات العملاء", "customers", ["customer_settings"]),
    ("fin_expenses", "المصروفات", "finance", ["expenses"]),
    ("fin_receipts", "سندات القبض", "finance", ["receipts"]),
    ("fin_payments", "سندات الصرف", "finance", ["payments"]),
    ("fin_banks", "خزائن وحسابات بنكية", "finance", ["cash_banks"]),
    ("fin_methods", "طرق الدفع", "finance", ["payment_methods"]),
    ("fin_settings", "إعدادات المالية", "finance", ["finance_settings"]),
    ("ast_add", "إضافة أصول", "assets", ["asset_add"]),
    ("ast_list", "قائمة الأصول", "assets", ["assets_list"]),
    ("inv_items", "المنتجات", "inventory", ["items"]),
    ("inv_services", "الخدمات", "inventory", ["services"]),
    ("inv_moves", "الإذون المخزنية", "inventory", ["stockmoves"]),
    ("inv_stocktake", "الجرد المخزني", "inventory", ["stocktake"]),
    ("inv_health", "فحص سلامة النظام", "inventory", ["healthcheck"]),
    ("inv_warehouses", "المستودعات", "inventory", ["warehouses"]),
    ("inv_prices", "قوائم الأسعار", "inventory", ["prices"]),
    ("inv_tracking", "تتبع المنتجات", "inventory", ["tracking"]),
    ("inv_settings", "إعدادات المنتجات (تصنيفات، ماركات، قوالب وحدات، باركود)", "inventory", ["productsettings"]),
    ("rep_sales", "تقارير المبيعات", "reports", ["sales_reports"]),
    ("rep_purchase", "تقارير المشتريات", "reports", ["purchase_reports"]),
    ("rep_gl", "تقارير الحسابات العامة", "reports", ["gl_reports"]),
    ("rep_customers", "تقارير العملاء", "reports", ["customer_reports"]),
    ("rep_inventory", "تقارير المخزون", "reports", ["inventory_reports"]),
    ("rep_activity", "تقارير النشاطات", "reports", ["activity_reports"]),
    ("ptm_print", "قوالب الطباعة", "print_templates", ["print_templates"]),
    ("ptm_whatsapp", "قوالب الواتس اب", "print_templates", ["whatsapp_templates"]),
    ("ptm_email", "قوالب الايميل", "print_templates", ["email_templates"]),
    ("ptm_rules", "قواعد الإرسال الآلي", "print_templates", ["auto_send_rules"]),
    ("gen_account", "معلومات الحساب وإعداداته", "general_settings", ["account_info", "account_settings_general"]),
    ("gen_sequence", "الترقيم المتسلسل", "general_settings", ["sequence_settings"]),
    ("gen_apps", "إدارة التطبيقات", "general_settings", ["apps_management"]),
    ("gen_themes", "السمات والخلفيات", "general_settings", ["themes_backgrounds"]),
    ("gen_core", "نواة النظام والذكاء", "general_settings", ["core_architecture"]),
    ("usr_users", "المستخدمون وسجل النشاط", "users_permissions", ["users_list"]),
    ("usr_roles", "الأدوار والصلاحيات", "users_permissions", ["roles_permissions"]),
]
FINE: List[Dict] = [{"key": k, "name_ar": n, "name_en": k, "parent": p, "tabs": t} for k, n, p, t in _F]
FINE_KEYS = [f["key"] for f in FINE]
PARENTS = sorted({f["parent"] for f in FINE})
CHILDREN: Dict[str, List[str]] = {p: [f["key"] for f in FINE if f["parent"] == p] for p in PARENTS}
TAB_MODULES: Dict[str, str] = {t: f["key"] for f in FINE for t in f["tabs"]}
# وحدات مستقلة بلا شاشات فرعية
LEAF_KEYS = [m["key"] for m in MODULES if m["key"] not in PARENTS]
# مفاتيح الصلاحيات المخزَّنة فعلياً في الدور
STORED_KEYS = LEAF_KEYS + FINE_KEYS
MODULE_KEYS = [m["key"] for m in MODULES]          # للتوافق
ACTION_KEYS = [a["key"] for a in ACTIONS]


def derive_parents(perms: Dict) -> Dict[str, List[str]]:
    """يضيف صلاحيات الوحدات الأم = اتحاد صلاحيات شاشاتها (يُستخدم عند القراءة فقط)."""
    out = {k: list(v) for k, v in (perms or {}).items()}
    for p, kids in CHILDREN.items():
        u = set(out.get(p, []))
        for k in kids:
            u |= set(out.get(k, []))
        out[p] = [a for a in ACTION_KEYS if a in u]
    return out


def migrate_legacy(perms: Dict) -> Dict[str, List[str]]:
    """دور قديم (بوحدات أم فقط) ← تفصيلي بنفس الأثر: كل شاشة ترث صلاحيات أمّها.
    نقاط البيع كانت تُفرض عبر وحدة المبيعات، فشاشاتها ترث اتحاد (نقاط البيع + المبيعات)."""
    perms = dict(perms or {})
    if any(k in perms for k in FINE_KEYS):
        return perms
    for p, kids in CHILDREN.items():
        base = set(perms.get(p) or [])
        if p == "pos":
            base |= set(perms.get("sales") or [])
        for k in kids:
            perms[k] = [a for a in ACTION_KEYS if a in base]
    return perms


def full_access() -> Dict[str, List[str]]:
    """صلاحيات كاملة على كل الوحدات — تُستخدم لدور (مدير النظام)."""
    return {m: list(ACTION_KEYS) for m in STORED_KEYS}


def view_only() -> Dict[str, List[str]]:
    """عرض فقط على كل الوحدات — تُستخدم لدور (مطّلع)."""
    return {m: ["view"] for m in STORED_KEYS if m not in ("sales_profit", "sales_below_cost", "data_import")}


def normalize_permissions(raw: Dict) -> Dict[str, List[str]]:
    """ينظّف الصلاحيات القادمة من الواجهة/القاعدة: يحتفظ بمفاتيح الشاشات والوحدات المستقلة فقط
    (الأم تُشتق)، ويحوّل الأدوار القديمة تلقائياً."""
    raw = migrate_legacy(raw or {})
    return {k: [a for a in ACTION_KEYS if a in (raw.get(k) or [])] for k in STORED_KEYS}


def has_permission(permissions: Dict, module: str, action: str) -> bool:
    if not permissions:
        return False
    if module in CHILDREN and module not in permissions:
        permissions = derive_parents(permissions)
    return action in (permissions.get(module) or [])
