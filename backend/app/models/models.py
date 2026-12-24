from datetime import timedelta
from types import SimpleNamespace

from sqlalchemy import (
    Column, String, Numeric, Boolean, Date, DateTime, Integer,
    ForeignKey, CheckConstraint, UniqueConstraint, Text, JSON, func
)
from sqlalchemy.orm import relationship
from app.database import Base
# ================= BRANCHES =================
class Branch(Base):
    __tablename__ = "branches"
    
    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(20), unique=True, nullable=False)
    name_ar = Column(String(200), nullable=False)
    name_en = Column(String(200))
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

class Account(Base):
    __tablename__ = "accounts"

    code = Column(String(20), primary_key=True)
    name_ar = Column(String(200), nullable=False)
    name_en = Column(String(200))
    account_type = Column(String(20), nullable=False)
    nature = Column(String(10), nullable=False, default="مدين")

    parent_code = Column(
        String(20),
        ForeignKey("accounts.code"),
        nullable=True
    )

    opening_balance = Column(Numeric(18, 2), nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True)
    # حساب نظامي أساسي (مثل حساب الموردين وفروعه) لا يمكن حذفه من الشاشة
    # لأن مديولات أخرى بالنظام (المشتريات/الموردون) تعتمد عليه.
    is_system = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    sub_accounts = relationship(
        "Account",
        backref="parent",
        remote_side=[code]
    )


class CostCenter(Base):
    """مركز التكلفة — يدعم التسلسل الهرمي (مركز رئيسي/فرعي) حتى يناسب
    الشركات الصغيرة (تسطيح بدون تفريع) والكبيرة (فروع/إدارات/أقسام
    متداخلة) على حد سواء، بنفس الطريقة المتبعة في أوراكل وساب وأودو."""
    __tablename__ = "cost_centers"

    code = Column(String(20), primary_key=True)
    name_ar = Column(String(200), nullable=False)
    name_en = Column(String(200))

    parent_code = Column(String(20), ForeignKey("cost_centers.code"), nullable=True)
    parent = relationship("CostCenter", remote_side=[code], backref="children")

    # نوع المركز: تكلفة (cost) أو ربحية (profit) — يفيد الشركات الكبيرة
    # التي تتابع مراكز ربحية مستقلة، بينما تتجاهله الشركات الصغيرة.
    cc_type = Column(String(20), nullable=False, default="cost")
    manager_name = Column(String(150), nullable=True)
    budget_amount = Column(Numeric(18, 2), nullable=False, default=0)
    notes = Column(Text, nullable=True)

    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    __table_args__ = (
        CheckConstraint("cc_type IN ('cost','profit')", name="ck_cost_center_type"),
    )


class JournalEntry(Base):
    """رأس القيد المحاسبي — قيد مركب: يحتوي على سطرين أو أكثر عبر JournalEntryLine.
    كل سطر إما مدين أو دائن (وليس كلاهما)، ويجب أن يتوازن إجمالي المدين مع
    إجمالي الدائن عبر كل الأسطر."""
    __tablename__ = "journal_entries"

    id = Column(Integer, primary_key=True)
    entry_date = Column(Date, nullable=False)

    branch_id = Column(Integer, ForeignKey("branches.id"), nullable=True)
    branch = relationship("Branch")

    description = Column(String)
    source_type = Column(String(30), default="manual")
    created_by_name = Column(String(100))
    source_ref = Column(String(30))

    status = Column(String(20), nullable=False, default="posted")
    cost_center_code = Column(String(20), ForeignKey("cost_centers.code"), nullable=True)

    # حقول اختيارية لقيود ذات طبيعة خاصة (مثل مصروف عليه ضريبة) — تربط
    # القيد برقم فاتورة ومورد لإظهار العملية كاملة بتقارير الضرائب
    invoice_number = Column(String(50), nullable=True)
    supplier_code = Column(String(30), ForeignKey("suppliers.code"), nullable=True)
    supplier = relationship("Supplier")

    # إجمالي القيد = مجموع مدين الأسطر = مجموع دائن الأسطر (محسوب عند الترحيل)
    total_amount = Column(Numeric(18, 2), nullable=False, default=0)

    # حقول تراثية (قبل دعم الأسطر المتعددة) — تبقى NULL للقيود الجديدة، ولا تُستخدم بعد الآن
    debit_account = Column(String(20), ForeignKey("accounts.code"), nullable=True)
    credit_account = Column(String(20), ForeignKey("accounts.code"), nullable=True)
    amount = Column(Numeric(18, 2), nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )

    lines = relationship(
        "JournalEntryLine",
        backref="entry",
        cascade="all, delete-orphan",
        order_by="JournalEntryLine.line_no"
    )

    attachments = relationship(
        "JournalEntryAttachment",
        backref="entry",
        cascade="all, delete-orphan",
        order_by="JournalEntryAttachment.uploaded_at"
    )

    __table_args__ = (
        CheckConstraint(
            "total_amount >= 0",
            name="ck_total_amount_nonneg"
        ),
        CheckConstraint(
            "status IN ('posted','cancelled')",
            name="ck_journal_status_model"
        ),
    )


class TaxType(Base):
    """نوع ضريبة مسجّل بالنظام (مثل: ضريبة قيمة مضافة 15%، معفى، صفري)
    يُختار من قائمة عند إضافة ضريبة على سطر قيد، بدل إدخال نسبة يدوياً."""
    __tablename__ = "tax_types"

    code = Column(String(20), primary_key=True)
    name_ar = Column(String(100), nullable=False)
    name_en = Column(String(100))
    rate = Column(Numeric(5, 2), nullable=False)
    is_active = Column(Boolean, nullable=False, default=True)
    # حساب الضريبة بدليل الحسابات — بدون هذا الربط لن تُرحّل الضريبة
    # كسطر قيد مستقل، وتبقى مجرد قيمة معلوماتية على سطر المصروف فقط
    account_code = Column(String(20), ForeignKey("accounts.code"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class JournalEntryLine(Base):
    """سطر واحد بقيد مركب: حساب واحد + مبلغ مدين أو دائن (وليس كلاهما).
    يمكن توزيع السطر على أكثر من مركز تكلفة بنسب مئوية عبر cost_allocations."""
    __tablename__ = "journal_entry_lines"

    id = Column(Integer, primary_key=True)
    entry_id = Column(Integer, ForeignKey("journal_entries.id", ondelete="CASCADE"), nullable=False)
    line_no = Column(Integer, nullable=False, default=1)
    account_code = Column(String(20), ForeignKey("accounts.code"), nullable=False)
    debit = Column(Numeric(18, 2), nullable=False, default=0)
    credit = Column(Numeric(18, 2), nullable=False, default=0)
    line_description = Column(String)

    # ضريبة اختيارية على مستوى السطر (مثلاً سطر مصروف عليه ضريبة قيمة مضافة)
    tax_type_code = Column(String(20), ForeignKey("tax_types.code"), nullable=True)
    tax_rate = Column(Numeric(5, 2), nullable=True)
    tax_amount = Column(Numeric(18, 2), nullable=True)

    cost_allocations = relationship(
        "LineCostAllocation",
        backref="line",
        cascade="all, delete-orphan"
    )

    __table_args__ = (
        CheckConstraint("debit >= 0 AND credit >= 0", name="ck_line_amounts_nonneg"),
        CheckConstraint("debit = 0 OR credit = 0", name="ck_line_single_side"),
    )


class JournalEntryAttachment(Base):
    """مستند مرفق بقيد محاسبي (فاتورة، صورة، PDF...). الملف نفسه يُرفع
    مباشرة من الفرونت إند إلى Supabase Storage، وهنا فقط يُخزَّن رابط
    الملف الناتج وبياناته الوصفية."""
    __tablename__ = "journal_entry_attachments"

    id = Column(Integer, primary_key=True)
    entry_id = Column(Integer, ForeignKey("journal_entries.id", ondelete="CASCADE"), nullable=False)
    file_name = Column(String(255), nullable=False)
    file_url = Column(String, nullable=False)
    file_type = Column(String(100))
    file_size = Column(Integer)
    uploaded_by = Column(String(100))
    uploaded_at = Column(DateTime(timezone=True), server_default=func.now())


class LineCostAllocation(Base):
    """توزيع نسبة مئوية من سطر قيد معيّن على مركز تكلفة واحد. مجموع
    النسب لكل أسطر السطر الواحد يجب أن يساوي 100% إذا وُجد أي توزيع."""
    __tablename__ = "line_cost_allocations"

    id = Column(Integer, primary_key=True)
    line_id = Column(Integer, ForeignKey("journal_entry_lines.id", ondelete="CASCADE"), nullable=False)
    cost_center_code = Column(String(20), ForeignKey("cost_centers.code"), nullable=False)
    percentage = Column(Numeric(5, 2), nullable=False)

    __table_args__ = (
        CheckConstraint("percentage > 0 AND percentage <= 100", name="ck_lca_percentage"),
    )


class Category(Base):
    __tablename__ = "categories"

    code = Column(String(30), primary_key=True)
    name_ar = Column(String(200), nullable=False)
    name_en = Column(String(200))
    parent_code = Column(String(30), ForeignKey("categories.code"), nullable=True)
    description = Column(Text, nullable=True)
    image_url = Column(String(300), nullable=True)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class Brand(Base):
    __tablename__ = "brands"

    code = Column(String(30), primary_key=True)
    name_ar = Column(String(200), nullable=False)
    name_en = Column(String(200))
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class Item(Base):
    __tablename__ = "items"

    id = Column(Integer, primary_key=True)

    code = Column(
        String(30),
        unique=True,
        nullable=False
    )

    name = Column(String(200), nullable=False)
    name_en = Column(String(200), nullable=True)
    description = Column(Text, nullable=True)
    barcode = Column(String(80), nullable=True)
    # كود الكاشير (PLU): اختياري، حروف وأرقام، فريد — لبيع أصناف بلا باركود من نقاط البيع
    cashier_code = Column(String(30), nullable=True)

    category_code = Column(String(30), ForeignKey("categories.code"), nullable=True)
    brand_code = Column(String(30), ForeignKey("brands.code"), nullable=True)

    # المورد الافتراضي للصنف وكوده لدى ذلك المورد (لتسهيل إنشاء أوامر
    # الشراء دون البحث عن المورد المناسب لكل صنف يدوياً كل مرة)
    supplier_code = Column(String(30), ForeignKey("suppliers.code"), nullable=True)
    supplier_item_code = Column(String(80), nullable=True)

    # حالة نصية وصفية إضافية (تنشيط/إيقاف/غير نشط) — is_active أدناه
    # يبقى الحقل الفعلي الذي تعتمد عليه شاشات المشتريات لتصفية الأصناف
    # القابلة للاستخدام في مستندات جديدة.
    status = Column(String(20), nullable=False, default="active")

    # أين يُخزَّن الصنف افتراضياً: مستودع + موقع فرعي (رف/منطقة) داخله
    default_warehouse_id = Column(Integer, ForeignKey("warehouses.id"), nullable=True)
    default_location_id = Column(Integer, ForeignKey("warehouse_locations.id"), nullable=True)

    unit = Column(
        String(20),
        nullable=False,
        default="حبة"
    )

    # اسم قالب الوحدات المرتبط بالمنتج (PF-01.6)؛ القالب نفسه يُحفظ حالياً في المتصفح
    unit_template = Column(String(120), nullable=True)

    image_data = Column(Text, nullable=True)   # data URL مصغَّر لصورة المنتج
    # بند حر غير مخزني (يُنشأ تلقائياً مرة واحدة): يُحمَّل على تكلفة المبيعات ولا يدخل المخزون ولا يظهر في قوائم الأصناف
    is_free_text = Column(Boolean, nullable=False, default=False, server_default="false")

    default_cost = Column(Numeric(18,4), nullable=False, default=0)
    price = Column(Numeric(18,4), nullable=False, default=0)
    min_price = Column(Numeric(18,4), nullable=True)   # أدنى سعر بيع مسموح (تنبيه فقط)
    qty = Column(Numeric(18,4), nullable=False, default=0)
    avg_cost = Column(Numeric(18,4), nullable=False, default=0)
    reorder_level = Column(Numeric(18,4), nullable=False, default=0)

    is_active = Column(
        Boolean,
        nullable=False,
        default=True
    )

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )

    # أسعار البيع اليدوية للوحدات الأعلى في قالب الوحدات (الوحدة الأدنى تبقى في price)
    unit_prices = relationship("ItemUnitPrice", cascade="all, delete-orphan", lazy="selectin")

    @property
    def unit_sale_prices(self):
        return {u.unit_name: float(u.price or 0) for u in (self.unit_prices or [])}


class ItemUnitPrice(Base):
    __tablename__ = "item_unit_prices"

    id = Column(Integer, primary_key=True)
    item_id = Column(Integer, ForeignKey("items.id", ondelete="CASCADE"), nullable=False, index=True)
    unit_name = Column(String(60), nullable=False)
    price = Column(Numeric(18, 4), nullable=False, default=0)

    __table_args__ = (UniqueConstraint("item_id", "unit_name", name="uq_item_unit_price"),)


class StockMove(Base):
    __tablename__ = "stock_moves"

    id = Column(Integer, primary_key=True)

    move_date = Column(Date, nullable=False)

    item_id = Column(
        Integer,
        ForeignKey("items.id"),
        nullable=False
    )

    move_type = Column(String(30), nullable=False)
    reference = Column(String(200))

    # المستودع الذي حدثت فيه الحركة (اختياري للتوافق مع الحركات
    # القديمة قبل تفعيل تتبع المستودعات؛ يُملأ تلقائياً في الحركات الجديدة)
    warehouse_id = Column(Integer, ForeignKey("warehouses.id"), nullable=True)

    qty = Column(Numeric(18,4), nullable=False)
    unit_cost = Column(Numeric(18,4), nullable=False, default=0)
    balance_after = Column(Numeric(18,4), nullable=False)

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )


class Supplier(Base):
    __tablename__ = "suppliers"

    code = Column(String(30), primary_key=True)
    name = Column(String(200), nullable=False)

    phone = Column(String(30))
    email = Column(String(150))
    notes = Column(String)

    # الحساب المحاسبي بدليل الحسابات (فرع من حساب الموردين 211) — يحدد
    # هل المورد ضمن "موردين النشاط الأساسي" أو "موردين آخرين"، أسوة
    # بأنظمة أودو/ساب حيث لكل مورد حساب دفع افتراضي بدليل الحسابات.
    account_code = Column(String(20), ForeignKey("accounts.code"), nullable=True)

    # فترة السماح الافتراضية بالأيام لهذا المورد — تُستخدم لتعبئة فترة
    # سماح فاتورة الشراء تلقائياً عند اختيار المورد (قابلة للتعديل يدوياً
    # على مستوى كل فاتورة على حدة).
    payment_terms_days = Column(Integer, nullable=False, default=0)

    # ---- بيانات تفصيلية (كانت تُحفظ في المتصفح فقط) ----
    supplier_type = Column(String(20), nullable=True)          # commercial | individual
    trade_name = Column(String(200), nullable=True)
    first_name = Column(String(100), nullable=True)
    last_name = Column(String(100), nullable=True)
    mobile = Column(String(30), nullable=True)
    vat_no = Column(String(30), nullable=True)
    commercial_register = Column(String(50), nullable=True)
    currency = Column(String(10), nullable=True)
    building_no = Column(String(20), nullable=True)
    street = Column(String(150), nullable=True)
    additional_no = Column(String(20), nullable=True)
    district = Column(String(100), nullable=True)
    city = Column(String(100), nullable=True)
    postal_code = Column(String(20), nullable=True)
    added_by = Column(String(100), nullable=True)
    contacts = Column(JSON, nullable=True)
    contracts = Column(JSON, nullable=True)
    # رصيد افتتاحي دائن (للمورد) + قيده المحاسبي
    opening_balance = Column(Numeric(18, 2), nullable=False, default=0)
    opening_date = Column(Date, nullable=True)
    opening_entry_id = Column(Integer, nullable=True)  # بدون FK لتفادي غموض العلاقات مع JournalEntry.supplier

    is_active = Column(Boolean, nullable=False, default=True)

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )


class PurchaseOrder(Base):
    __tablename__ = "purchase_orders"

    po_number = Column(String(30), primary_key=True)

    po_date = Column(Date, nullable=False)

    supplier_code = Column(
        String(30),
        ForeignKey("suppliers.code"),
        nullable=False
    )

    status = Column(String(20), nullable=False, default="draft")

    total = Column(
        Numeric(18,2),
        nullable=False,
        default=0
    )

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )

    approved_by = Column(String(80))
    approved_at = Column(DateTime(timezone=True))
    discount_total = Column(Numeric(18,2), nullable=False, default=0, server_default="0")
    tax_total = Column(Numeric(18,2), nullable=False, default=0, server_default="0")
    details = Column(JSON)
    source_pr = Column(String(40))
    source_rfq = Column(String(40))
    tax_type_code = Column(String(30))
    tax_calc_method = Column(String(12), nullable=False, default="exclusive")

    lines = relationship(
        "PurchaseOrderLine",
        backref="po",
        cascade="all, delete-orphan"
    )


class PurchaseOrderLine(Base):
    __tablename__ = "purchase_order_lines"

    id = Column(Integer, primary_key=True)

    po_number = Column(
        String(30),
        ForeignKey("purchase_orders.po_number"),
        nullable=False
    )

    item_id = Column(
        Integer,
        ForeignKey("items.id"),
        nullable=False
    )

    entry_unit = Column(String(60), nullable=True)
    entry_factor = Column(Numeric(18, 4), nullable=True)
    qty = Column(Numeric(18,4), nullable=False)

    unit_price = Column(
        Numeric(18,4),
        nullable=False
    )

    # v68: خصم وضريبة لكل سطر (unit_price = السعر قبل الخصم)
    discount_pct = Column(Numeric(7,3), nullable=False, default=0, server_default="0")
    discount_amount = Column(Numeric(18,2), nullable=False, default=0, server_default="0")
    tax_type_code = Column(String(20), nullable=True)
    tax_rate = Column(Numeric(7,3), nullable=False, default=0, server_default="0")
    tax_amount = Column(Numeric(18,2), nullable=False, default=0, server_default="0")
    net_amount = Column(Numeric(18,2), nullable=True)      # الصافي بعد الخصم وقبل الضريبة

    @property
    def net_unit_price(self):
        q = float(self.qty or 0)
        if self.net_amount is not None and q:
            return round(float(self.net_amount) / q, 4)
        return float(self.unit_price or 0)


class GoodsReceipt(Base):
    __tablename__ = "goods_receipts"

    grn_number = Column(String(30), primary_key=True)

    grn_date = Column(Date, nullable=False)

    supplier_code = Column(
        String(30),
        ForeignKey("suppliers.code"),
        nullable=True
    )

    po_number = Column(
        String(30),
        ForeignKey("purchase_orders.po_number")
    )

    reference = Column(String(200))

    # المستودع الذي استُلمت إليه البضاعة (اختياري للتوافق مع أذون
    # الاستلام القديمة قبل تفعيل تتبع المستودعات)
    warehouse_id = Column(Integer, ForeignKey("warehouses.id"), nullable=True)
    location_id = Column(Integer, ForeignKey("warehouse_locations.id"), nullable=True)

    total = Column(
        Numeric(18,2),
        nullable=False,
        default=0
    )

    exception_notes = Column(Text)
    exceptions_approved_by = Column(String(80))

    invoice_status = Column(
        String(20),
        nullable=False,
        default="not_invoiced"
    )

    # القيد المحاسبي المُرحَّل تلقائياً عند الاستلام (مدين المخزون / دائن
    # بضاعة مستلمة غير مفوترة). يبقى NULL لإذون الاستلام المُنشأة تلقائياً
    # خلف فاتورة مشتريات مباشرة (لا فجوة زمنية تستدعي حساباً وسيطاً هناك).
    journal_entry_id = Column(Integer, ForeignKey("journal_entries.id"), nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )

    lines = relationship(
        "GoodsReceiptLine",
        backref="grn",
        cascade="all, delete-orphan"
    )


class GoodsReceiptLine(Base):
    __tablename__ = "goods_receipt_lines"

    id = Column(Integer, primary_key=True)

    grn_number = Column(
        String(30),
        ForeignKey("goods_receipts.grn_number"),
        nullable=False
    )

    item_id = Column(
        Integer,
        ForeignKey("items.id"),
        nullable=False
    )

    qty = Column(
        Numeric(18,4),
        nullable=False
    )

    unit_cost = Column(
        Numeric(18,4),
        nullable=False
    )

    is_extra = Column(Boolean, nullable=False, default=False)
    entry_unit = Column(String(60), nullable=True)
    entry_factor = Column(Numeric(18, 4), nullable=True)
    ordered_qty = Column(Numeric(18,4))
    over_qty = Column(Numeric(18,4), nullable=False, default=0)


class PurchaseInvoice(Base):
    __tablename__ = "purchase_invoices"

    inv_number = Column(String(30), primary_key=True)

    inv_date = Column(Date, nullable=False)

    # تاريخ الاستلام الفعلي للبضاعة (قد يتأخر عن تاريخ الفاتورة بسبب الشحن)
    received_date = Column(Date, nullable=True)
    # قيد تسوية تكلفة المبيعات الناتج عن تعديل هذه الفاتورة (قيد واحد مُحدَّث)
    settlement_entry_id = Column(Integer, nullable=True)

    supplier_code = Column(
        String(30),
        ForeignKey("suppliers.code"),
        nullable=False
    )

    grn_number = Column(
        String(30),
        ForeignKey("goods_receipts.grn_number"),
        nullable=False
    )

    supplier_inv_number = Column(String(60))

    total = Column(
        Numeric(18,2),
        nullable=False,
        default=0
    )

    status = Column(
        String(20),
        nullable=False,
        default="posted"
    )

    # فترة السماح بالأيام لهذه الفاتورة تحديداً — تُعبَّأ تلقائياً من
    # فترة السماح الافتراضية لدى المورد عند إنشاء الفاتورة، وتبقى قابلة
    # للتعديل اليدوي دون التأثير على إعداد المورد نفسه.
    payment_terms_days = Column(Integer, nullable=False, default=0)

    # مركز التكلفة المرتبط بالفاتورة (اختياري) — لتحليل تكاليف المشتريات
    # حسب الإدارة/الفرع بالتقارير.
    cost_center_code = Column(
        String(20),
        ForeignKey("cost_centers.code"),
        nullable=True,
    )

    # الضريبة على مستوى الفاتورة (اختيارية) — subtotal = صافي قيمة
    # الأصناف قبل الضريبة، tax_amount = مبلغ الضريبة المحتسب، بينما
    # total تبقى الإجمالي الكلي المستحق للمورد (صافي + ضريبة).
    discount_total = Column(Numeric(18, 2), nullable=True, default=0)          # إجمالي الخصم (أصناف + فاتورة) قبل الضريبة
    gross_total = Column(Numeric(18, 2), nullable=True, default=0)             # إجمالي الأصناف قبل أي خصم وقبل الضريبة
    invoice_discount_pct = Column(Numeric(9, 4), nullable=True, default=0)     # خصم على الفاتورة كلها (قبل الضريبة) — نسبة
    invoice_discount_amount = Column(Numeric(18, 2), nullable=True, default=0) # أو مبلغ (المحتسَب فعلياً)
    adjustment_amount = Column(Numeric(18, 2), nullable=True, default=0)       # تسوية بعد الضريبة (+ زيادة / − نقص)
    adjustment_note = Column(String(200), nullable=True)
    custom_fields = Column(JSON, nullable=True)       # قيم الحقول المخصصة {key: value}
    created_by = Column(String(120), nullable=True)
    updated_by = Column(String(120), nullable=True)
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())
    subtotal = Column(Numeric(18, 2), nullable=False, default=0)
    tax_type_code = Column(String(20), ForeignKey("tax_types.code"), nullable=True)
    tax_amount = Column(Numeric(18, 2), nullable=False, default=0)

    # القيد المحاسبي المُرحَّل تلقائياً عند إنشاء الفاتورة (مدين المخزون
    # [+ مدين ضريبة المشتريات القابلة للخصم] / دائن حساب المورد)
    supplier_total = Column(Numeric(18,2))
    match_status = Column(String(20), nullable=False, default="unchecked")
    match_diff = Column(Numeric(18,2))
    match_notes = Column(Text)
    match_approved_by = Column(String(80))
    journal_entry_id = Column(Integer, ForeignKey("journal_entries.id"), nullable=True)

    notes = Column(Text, nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )

    @property
    def due_date(self):
        """تاريخ الاستحقاق المحسوب = تاريخ الفاتورة + فترة السماح بالأيام."""
        if self.inv_date is None:
            return None
        return self.inv_date + timedelta(days=self.payment_terms_days or 0)

    lines = relationship(
        "PurchaseInvoiceLine",
        backref="invoice",
        cascade="all, delete-orphan"
    )


class PurchaseInvoiceLine(Base):
    __tablename__ = "purchase_invoice_lines"

    id = Column(Integer, primary_key=True)

    inv_number = Column(
        String(30),
        ForeignKey("purchase_invoices.inv_number"),
        nullable=False
    )

    item_id = Column(
        Integer,
        ForeignKey("items.id"),
        nullable=False
    )

    qty = Column(Numeric(18,4), nullable=False)

    # unit_cost = التكلفة الصافية بعد الخصم وقبل الضريبة (هي التي تدخل المخزون والمرتجع)
    unit_cost = Column(
        Numeric(18,4),
        nullable=False
    )
    # v65: خصم وضريبة على مستوى السطر
    gross_unit_cost = Column(Numeric(18, 4), nullable=True)
    entry_unit = Column(String(60), nullable=True)
    entry_factor = Column(Numeric(18, 4), nullable=True)
    discount_pct = Column(Numeric(9, 4), nullable=True, default=0)
    discount_amount = Column(Numeric(18, 2), nullable=True, default=0)
    tax_type_code = Column(String(20), nullable=True)
    tax_rate = Column(Numeric(9, 4), nullable=True, default=0)
    tax_amount = Column(Numeric(18, 2), nullable=True, default=0)
    alloc_discount = Column(Numeric(18, 2), nullable=True, default=0)   # نصيب السطر من خصم الفاتورة
    description = Column(String(300), nullable=True)   # نص البند الحر (لسطر بند غير مخزني)


class PurchaseReturn(Base):
    __tablename__ = "purchase_returns"

    rt_number = Column(String(30), primary_key=True)

    rt_date = Column(Date, nullable=False)

    supplier_code = Column(
        String(30),
        ForeignKey("suppliers.code"),
        nullable=False
    )

    inv_number = Column(
        String(30),
        ForeignKey("purchase_invoices.inv_number"),
        nullable=False
    )

    total = Column(
        Numeric(18,2),
        nullable=False,
        default=0
    )

    # الضريبة على مستوى المرتجع (نصيب تناسبي من ضريبة الفاتورة
    # الأصلية) — subtotal = صافي قيمة الأصناف المرتجعة، tax_amount =
    # نصيبها من الضريبة، total = الإجمالي (صافي + ضريبة) وهو المبلغ
    # الذي يُخصَم فعلياً من رصيد المورد.
    subtotal = Column(Numeric(18, 2), nullable=False, default=0)
    tax_type_code = Column(String(20), ForeignKey("tax_types.code"), nullable=True)
    tax_amount = Column(Numeric(18, 2), nullable=False, default=0)

    status = Column(String(20), nullable=False, default="posted")

    # القيد المحاسبي المُرحَّل تلقائياً عند إنشاء المرتجع (مدين حساب
    # المورد / دائن المخزون [+ دائن حساب الضريبة])
    journal_entry_id = Column(Integer, ForeignKey("journal_entries.id"), nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )

    lines = relationship(
        "PurchaseReturnLine",
        backref="return_doc",
        cascade="all, delete-orphan"
    )


class PurchaseReturnLine(Base):
    __tablename__ = "purchase_return_lines"

    id = Column(Integer, primary_key=True)

    rt_number = Column(
        String(30),
        ForeignKey("purchase_returns.rt_number"),
        nullable=False
    )

    item_id = Column(
        Integer,
        ForeignKey("items.id"),
        nullable=False
    )

    qty = Column(
        Numeric(18,4),
        nullable=False
    )

    unit_cost = Column(
        Numeric(18,4),
        nullable=False
    )

class SupplierPayment(Base):
    """سداد لمورد — يُخصَّص صراحةً على فاتورة أو أكثر (لا خصم عام من
    الرصيد بدون تحديد الفاتورة المسدَّدة)، ويُرحَّل قيده تلقائياً
    (مدين حساب المورد / دائن حساب النقدية أو البنك)."""
    __tablename__ = "supplier_payments"

    payment_number = Column(String(30), primary_key=True)
    payment_date = Column(Date, nullable=False)
    supplier_code = Column(String(30), ForeignKey("suppliers.code"), nullable=False)
    payment_method = Column(String(20), nullable=False, default="bank_transfer")
    account_code = Column(String(20), ForeignKey("accounts.code"), nullable=False)
    reference = Column(String(120), nullable=True)
    notes = Column(Text, nullable=True)
    amount = Column(Numeric(18, 2), nullable=False, default=0)
    status = Column(String(20), nullable=False, default="posted")
    journal_entry_id = Column(Integer, ForeignKey("journal_entries.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    allocations = relationship(
        "SupplierPaymentAllocation",
        backref="payment",
        cascade="all, delete-orphan",
    )


class SupplierPaymentAllocation(Base):
    """تخصيص جزء (أو كل) دفعة على فاتورة مشتريات محدَّدة."""
    __tablename__ = "supplier_payment_allocations"

    id = Column(Integer, primary_key=True)
    payment_number = Column(String(30), ForeignKey("supplier_payments.payment_number"), nullable=False)
    inv_number = Column(String(30), ForeignKey("purchase_invoices.inv_number"), nullable=False)
    amount = Column(Numeric(18, 2), nullable=False, default=0)


class UnitTemplate(Base):
    """قالب وحدة: وحدة أساسية + وحدة أعلى اختيارية بمعامل تحويل واحد
    (مثال: قطعة ← كرتون ×12)، مع سعر أدنى/أعلى اختياري لكل مستوى."""
    __tablename__ = "unit_templates"

    code = Column(String(30), primary_key=True)
    name = Column(String(200), nullable=False)
    base_unit = Column(String(50), nullable=False)
    higher_unit = Column(String(50), nullable=True)
    factor = Column(Numeric(18, 4), nullable=False, default=1)
    min_price = Column(Numeric(18, 4), nullable=True)
    max_price = Column(Numeric(18, 4), nullable=True)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    # مستويات الوحدات الأعلى بالترتيب (حبة ← شدة ← كرتون). higher_unit/factor أعلاه = أكبر مستوى (توافق)
    levels = relationship(
        "UnitTemplateLevel", cascade="all, delete-orphan", lazy="selectin",
        order_by="UnitTemplateLevel.level_no",
    )

    @property
    def effective_levels(self):
        """المستويات المخزنة، أو مستوى واحد مستنتج من الحقلين القديمين لقالب قديم بلا صفوف مستويات."""
        if self.levels:
            return list(self.levels)
        if self.higher_unit and self.factor is not None and float(self.factor) > 1:
            return [SimpleNamespace(level_no=1, unit_name=self.higher_unit,
                                    per_parent=self.factor, factor=self.factor)]
        return []


class UnitTemplateLevel(Base):
    """مستوى وحدة أعلى داخل قالب: يحوي per_parent من الوحدة السابقة، ومعامله التراكمي factor بالأساسية."""
    __tablename__ = "unit_template_levels"

    id = Column(Integer, primary_key=True)
    template_code = Column(String(30), ForeignKey("unit_templates.code", ondelete="CASCADE"), nullable=False)
    level_no = Column(Integer, nullable=False)
    unit_name = Column(String(50), nullable=False)
    per_parent = Column(Numeric(18, 4), nullable=False)
    factor = Column(Numeric(18, 4), nullable=False)

    __table_args__ = (
        UniqueConstraint("template_code", "level_no", name="uq_utl_code_level"),
        CheckConstraint("per_parent > 1 AND factor > 1", name="ck_utl_factors"),
    )


class PriceList(Base):
    """قائمة أسعار مسمّاة (مثال: أسعار الجملة/التجزئة) تحمل سعراً
    مخصَّصاً لكل صنف يتجاوز السعر الافتراضي بجدول الأصناف."""
    __tablename__ = "price_lists"

    code = Column(String(30), primary_key=True)
    name = Column(String(200), nullable=False)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    items = relationship("PriceListItem", backref="price_list", cascade="all, delete-orphan")


class PriceListItem(Base):
    __tablename__ = "price_list_items"

    id = Column(Integer, primary_key=True)
    price_list_code = Column(String(30), ForeignKey("price_lists.code"), nullable=False)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    price = Column(Numeric(18, 4), nullable=False, default=0)

    __table_args__ = (
        UniqueConstraint("price_list_code", "item_id", name="uq_price_list_item"),
    )


class Customer(Base):
    """عميل — نظير المورد بالكامل. account_code يشير افتراضياً لحساب
    "عملاء" (1121) الفرعي تحت الذمم المدينة (112)."""
    __tablename__ = "customers"

    code = Column(String(30), primary_key=True)
    name = Column(String(200), nullable=False)
    phone = Column(String(30), nullable=True)
    email = Column(String(120), nullable=True)
    notes = Column(Text, nullable=True)
    account_code = Column(String(20), ForeignKey("accounts.code"), nullable=True)
    payment_terms_days = Column(Integer, nullable=False, default=0)
    credit_limit = Column(Numeric(18, 2), nullable=False, default=0)   # 0 = بلا حد
    opening_balance = Column(Numeric(18, 2), nullable=False, default=0)   # موجب = مستحق على العميل
    opening_date = Column(Date, nullable=True)
    opening_entry_id = Column(Integer, nullable=True)   # بلا FK لتفادي غموض العلاقات
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    # ملف العميل (v93)
    name_en = Column(String(200), nullable=True)
    customer_type = Column(String(12), nullable=False, default="individual")   # individual | commercial
    mobile = Column(String(30), nullable=True)
    vat_number = Column(String(15), nullable=True)
    cr_number = Column(String(30), nullable=True)
    building_no = Column(String(10), nullable=True)
    street = Column(String(150), nullable=True)
    additional_no = Column(String(10), nullable=True)
    district = Column(String(100), nullable=True)
    city = Column(String(100), nullable=True)
    postal_code = Column(String(10), nullable=True)
    short_address = Column(String(10), nullable=True)
    price_list_code = Column(String(30), nullable=True)

    contacts = relationship("CustomerContact", cascade="all, delete-orphan", order_by="CustomerContact.id")


class CustomerContact(Base):
    """جهة اتصال لدى العميل (أكثر من شخص)."""
    __tablename__ = "customer_contacts"

    id = Column(Integer, primary_key=True)
    customer_code = Column(String(30), ForeignKey("customers.code", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(150), nullable=False)
    job_title = Column(String(100), nullable=True)
    phone = Column(String(30), nullable=True)
    mobile = Column(String(30), nullable=True)
    email = Column(String(120), nullable=True)
    is_primary = Column(Boolean, nullable=False, default=False)


class SalesInvoice(Base):
    """فاتورة مبيعات مباشرة — نظير فاتورة المشتريات المباشرة، لكنها
    تُنقص المخزون فوراً (بدل زيادته) وتُنشئ قيداً محاسبياً مزدوجاً:
    الإيراد والذمة من جهة، وتكلفة البضاعة المباعة من جهة أخرى."""
    __tablename__ = "sales_invoices"

    inv_number = Column(String(30), primary_key=True)
    inv_date = Column(Date, nullable=False)
    customer_code = Column(String(30), ForeignKey("customers.code"), nullable=False)
    customer_ref_number = Column(String(60), nullable=True)
    delivery_number = Column(String(30), ForeignKey("delivery_notes.dn_number"), nullable=True)
    so_number = Column(String(30), ForeignKey("sales_orders.so_number"), nullable=True)
    warehouse_id = Column(Integer, ForeignKey("warehouses.id"), nullable=True)
    location_id = Column(Integer, ForeignKey("warehouse_locations.id"), nullable=True)

    subtotal = Column(Numeric(18, 2), nullable=False, default=0)
    tax_type_code = Column(String(20), ForeignKey("tax_types.code"), nullable=True)
    tax_amount = Column(Numeric(18, 2), nullable=False, default=0)
    total = Column(Numeric(18, 2), nullable=False, default=0)
    cogs_total = Column(Numeric(18, 2), nullable=False, default=0)

    payment_terms_days = Column(Integer, nullable=False, default=0)
    cost_center_code = Column(String(20), ForeignKey("cost_centers.code"), nullable=True)
    status = Column(String(20), nullable=False, default="posted")
    journal_entry_id = Column(Integer, ForeignKey("journal_entries.id"), nullable=True)
    cogs_journal_entry_id = Column(Integer, ForeignKey("journal_entries.id"), nullable=True)
    zatca_status = Column(String(20), nullable=True)   # NULL/none = غير مرتبطة؛ reported/cleared = مرتبطة (تمنع التعديل والحذف)
    notes = Column(Text, nullable=True)
    special_cases = Column(Text, nullable=True)   # JSON: قائمة وسوم الحالات الخاصة
    round_adj = Column(Numeric(18, 2), nullable=False, default=0, server_default='0')   # فرق التقريب (مضاف للإجمالي)
    discount_total = Column(Numeric(18, 2), nullable=False, default=0, server_default='0')            # v104: إجمالي الخصومات
    invoice_discount_pct = Column(Numeric(9, 4), nullable=False, default=0, server_default='0')
    outside_charges_total = Column(Numeric(18, 2), nullable=False, default=0, server_default='0')   # v108: رسوم خارج الفاتورة (على ذمة العميل)
    invoice_discount_amount = Column(Numeric(18, 2), nullable=False, default=0, server_default='0')
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    @property
    def due_date(self):
        if self.inv_date is None:
            return None
        return self.inv_date + timedelta(days=self.payment_terms_days or 0)

    lines = relationship("SalesInvoiceLine", backref="invoice", cascade="all, delete-orphan")
    charges = relationship("SalesInvoiceCharge", backref="invoice", cascade="all, delete-orphan", order_by="SalesInvoiceCharge.id")


class SalesInvoiceCharge(Base):
    """رسوم إضافية على الفاتورة: inside = ضمن الفاتورة وخاضعة للضريبة، outside = على ذمة العميل خارج إجمالي الفاتورة وضريبتها."""
    __tablename__ = "sales_invoice_charges"
    id = Column(Integer, primary_key=True, autoincrement=True)
    inv_number = Column(String(30), ForeignKey("sales_invoices.inv_number", ondelete="CASCADE"), nullable=False, index=True)
    type_code = Column(String(30), nullable=True)
    name = Column(String(100), nullable=False)
    mode = Column(String(10), nullable=False, default="inside")
    account_code = Column(String(20), nullable=True)
    amount = Column(Numeric(18, 2), nullable=False, default=0)


class SalesInvoiceLine(Base):
    __tablename__ = "sales_invoice_lines"

    id = Column(Integer, primary_key=True)
    inv_number = Column(String(30), ForeignKey("sales_invoices.inv_number"), nullable=False)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    qty = Column(Numeric(18, 4), nullable=False)
    unit_price = Column(Numeric(18, 4), nullable=False)
    unit_cost = Column(Numeric(18, 4), nullable=False, default=0)
    tax_exempt = Column(Boolean, nullable=False, default=False, server_default='false')
    unit_name = Column(String(60), nullable=True)
    unit_factor = Column(Numeric(18, 6), nullable=False, default=1, server_default='1')
    description = Column(String(300), nullable=True)            # وصف البند الحر
    revenue_account_code = Column(String(20), nullable=True)    # حساب إيراد مخصص للبند الحر
    list_price = Column(Numeric(18, 4), nullable=True)          # v104: السعر قبل الخصم (unit_price = الفعلي بعد الخصمين)
    discount_pct = Column(Numeric(9, 4), nullable=False, default=0, server_default="0")
    discount_amount = Column(Numeric(18, 2), nullable=False, default=0, server_default="0")


class SalesOrder(Base):
    """أمر بيع — نظير أمر الشراء بالكامل: التزام بلا أثر محاسبي أو
    مخزني مباشر، يُستخدم لاحقاً كمرجع عند إنشاء إذن التسليم."""
    __tablename__ = "sales_orders"

    so_number = Column(String(30), primary_key=True)
    so_date = Column(Date, nullable=False)
    customer_code = Column(String(30), ForeignKey("customers.code"), nullable=False)
    status = Column(String(20), nullable=False, default="open")
    total = Column(Numeric(18, 2), nullable=False, default=0)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    lines = relationship("SalesOrderLine", backref="order", cascade="all, delete-orphan")


class SalesOrderLine(Base):
    __tablename__ = "sales_order_lines"

    id = Column(Integer, primary_key=True)
    so_number = Column(String(30), ForeignKey("sales_orders.so_number"), nullable=False)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    qty = Column(Numeric(18, 4), nullable=False)
    unit_price = Column(Numeric(18, 4), nullable=False)


class DeliveryNote(Base):
    """إذن تسليم/صرف بضاعة — نظير إذن الاستلام (GRN) لكن معكوس: يُخفِّض
    المخزون فوراً ويُرحِّل قيد تكلفة البضاعة المباعة وقت خروج البضاعة
    الفعلي (بدل تأجيله للفاتورة)، تماماً كما يُرحِّل GRN قيد المخزون
    وقت الاستلام الفعلي بدل تأجيله."""
    __tablename__ = "delivery_notes"

    dn_number = Column(String(30), primary_key=True)
    dn_date = Column(Date, nullable=False)
    customer_code = Column(String(30), ForeignKey("customers.code"), nullable=False)
    so_number = Column(String(30), ForeignKey("sales_orders.so_number"), nullable=True)
    warehouse_id = Column(Integer, ForeignKey("warehouses.id"), nullable=True)
    location_id = Column(Integer, ForeignKey("warehouse_locations.id"), nullable=True)
    cogs_total = Column(Numeric(18, 2), nullable=False, default=0)
    invoice_status = Column(String(20), nullable=False, default="not_invoiced")
    journal_entry_id = Column(Integer, ForeignKey("journal_entries.id"), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    lines = relationship("DeliveryNoteLine", backref="delivery", cascade="all, delete-orphan")


class DeliveryNoteLine(Base):
    __tablename__ = "delivery_note_lines"

    id = Column(Integer, primary_key=True)
    dn_number = Column(String(30), ForeignKey("delivery_notes.dn_number"), nullable=False)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    qty = Column(Numeric(18, 4), nullable=False)
    unit_cost = Column(Numeric(18, 4), nullable=False, default=0)
    unit_price = Column(Numeric(18, 4), nullable=False, default=0)


class SalesQuote(Base):
    """عرض سعر بيع — أول حلقة بدورة المبيعات، بلا أي أثر محاسبي أو
    مخزني. يمكن تحويله إلى أمر بيع حقيقي عند قبول العميل."""
    __tablename__ = "sales_quotes"

    quote_number = Column(String(30), primary_key=True)
    quote_date = Column(Date, nullable=False)
    customer_code = Column(String(30), ForeignKey("customers.code"), nullable=False)
    valid_until = Column(Date, nullable=True)
    status = Column(String(20), nullable=False, default="draft")
    total = Column(Numeric(18, 2), nullable=False, default=0)
    so_number = Column(String(30), ForeignKey("sales_orders.so_number"), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    lines = relationship("SalesQuoteLine", backref="quote", cascade="all, delete-orphan")


class SalesQuoteLine(Base):
    __tablename__ = "sales_quote_lines"

    id = Column(Integer, primary_key=True)
    quote_number = Column(String(30), ForeignKey("sales_quotes.quote_number"), nullable=False)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    qty = Column(Numeric(18, 4), nullable=False)
    unit_price = Column(Numeric(18, 4), nullable=False)


class SalesReturn(Base):
    """مرتجع مبيعات — عكس تناسبي مزدوج لقيد فاتورة المبيعات: تخفيض
    الإيراد والذمة من جهة (تناسبياً مع الضريبة)، وإرجاع البضاعة
    للمخزون مقابل عكس تكلفة البضاعة المباعة من جهة أخرى، بنفس التكلفة
    المسجَّلة على سطر الفاتورة الأصلية وقت البيع."""
    __tablename__ = "sales_returns"

    rt_number = Column(String(30), primary_key=True)
    rt_date = Column(Date, nullable=False)
    customer_code = Column(String(30), ForeignKey("customers.code"), nullable=False)
    inv_number = Column(String(30), ForeignKey("sales_invoices.inv_number"), nullable=False)

    subtotal = Column(Numeric(18, 2), nullable=False, default=0)
    tax_type_code = Column(String(20), ForeignKey("tax_types.code"), nullable=True)
    tax_amount = Column(Numeric(18, 2), nullable=False, default=0)
    total = Column(Numeric(18, 2), nullable=False, default=0)
    cogs_total = Column(Numeric(18, 2), nullable=False, default=0)

    status = Column(String(20), nullable=False, default="posted")
    journal_entry_id = Column(Integer, ForeignKey("journal_entries.id"), nullable=True)
    cogs_journal_entry_id = Column(Integer, ForeignKey("journal_entries.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    lines = relationship("SalesReturnLine", backref="return_doc", cascade="all, delete-orphan")


class SalesReturnLine(Base):
    __tablename__ = "sales_return_lines"

    id = Column(Integer, primary_key=True)
    rt_number = Column(String(30), ForeignKey("sales_returns.rt_number"), nullable=False)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    qty = Column(Numeric(18, 4), nullable=False)
    unit_price = Column(Numeric(18, 4), nullable=False)
    unit_cost = Column(Numeric(18, 4), nullable=False, default=0)


class AccountSetting(Base):
    """إعدادات الحسابات: مفتاح/قيمة (الحسابات الافتراضية للترحيل التلقائي + نمط التوافق مع ERP)."""
    __tablename__ = "account_settings"

    key = Column(String(60), primary_key=True)
    value = Column(String(100), nullable=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class AppSetting(Base):
    """إعدادات عامة بصيغة JSON (مثلاً سياسات المشتريات): مشتركة بين كل المستخدمين والأجهزة."""
    __tablename__ = "app_settings"

    key = Column(String(60), primary_key=True)
    value = Column(Text, nullable=False)
    updated_by = Column(String(120), nullable=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


# ================= PURCHASE DOCUMENTS (PR / RFQ) =================
class PurchaseDocument(Base):
    __tablename__ = "purchase_documents"
    __table_args__ = (
        UniqueConstraint("doc_type", "doc_number", name="uq_purchase_documents_type_number"),
    )

    id = Column(Integer, primary_key=True, index=True)
    doc_type = Column(String(10), nullable=False, index=True)
    doc_number = Column(String(40), nullable=False)
    client_uid = Column(String(60))
    status = Column(String(120))
    title = Column(String(300))
    payload = Column(JSON, nullable=False, default=dict)
    version = Column(Integer, nullable=False, default=1)
    created_by = Column(String(80))
    updated_by = Column(String(80))
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now())

from app.models.stocktake import Stocktake, StocktakeLine  # noqa: E402,F401  (الهجرة 044)
from app.models.pos import PosSession, PosSale, PosSaleLine, PosPayment  # noqa: E402,F401  (الهجرة 049)
from app.models.receipts import PaymentMethod, CustomerReceipt, CustomerReceiptAllocation  # noqa: E402,F401  (الهجرة 050)


class PurchaseEditLog(Base):
    """سجل تعديلات فواتير المشتريات وأثرها على المخزون وتكلفة المبيعات (يغذّي تقرير «تعديلات المشتريات»)."""
    __tablename__ = "purchase_edit_log"

    id = Column(Integer, primary_key=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    edited_by = Column(String(120))
    inv_number = Column(String(30), nullable=False, index=True)
    supplier_code = Column(String(30))
    inv_date = Column(Date)
    changes = Column(JSON)                       # {الحقل: [قبل, بعد]}
    old_total = Column(Numeric(18, 2), default=0)
    new_total = Column(Numeric(18, 2), default=0)
    inventory_delta = Column(Numeric(18, 2), default=0)    # فرق قيمة المشتريات المرحّلة للمخزون (قبل الضريبة)
    cogs_delta = Column(Numeric(18, 2), default=0)         # فرق تكلفة المبيعات اللاحقة
    settlement_entry_id = Column(Integer)
    settlement_date = Column(Date)
    requested_date = Column(Date)
    moved_by_lock = Column(Boolean, default=False)
    affected = Column(JSON)                      # تفاصيل الأصناف والمبيعات المتأثرة
    reason = Column(String(300))
