from pydantic import BaseModel, Field
from typing import Optional, List, Dict, Any
from datetime import date, datetime


class POLineIn(BaseModel):
    item_code: str
    qty: float = Field(gt=0)
    unit_price: float = Field(ge=0)
    discount_pct: float = Field(default=0, ge=0, le=100)
    discount_amount: float = Field(default=0, ge=0)
    tax_type_code: Optional[str] = None      # None = الافتراضي للأمر، "" = معفى
    entry_unit: Optional[str] = None         # وحدة الإدخال (كرتون…) للعرض فقط؛ الكمية والسعر بالأساسية
    entry_factor: Optional[float] = None


class PurchaseOrderIn(BaseModel):
    po_date: date
    supplier_code: str
    details: Optional[Dict[str, Any]] = None
    source_pr: Optional[str] = None
    source_rfq: Optional[str] = None
    tax_type_code: Optional[str] = None
    tax_calc_method: Optional[str] = "exclusive"
    lines: List[POLineIn]


class POLineOut(BaseModel):
    item_id: int
    qty: float
    unit_price: float
    received_qty: float = 0
    discount_pct: float = 0
    discount_amount: float = 0
    tax_type_code: Optional[str] = None
    tax_rate: float = 0
    tax_amount: float = 0
    net_amount: Optional[float] = None
    net_unit_price: Optional[float] = None
    entry_unit: Optional[str] = None
    entry_factor: Optional[float] = None

    class Config:
        from_attributes = True


class PurchaseOrderOut(BaseModel):
    po_number: str
    po_date: date
    supplier_code: str
    status: str
    total: float
    approved_by: Optional[str] = None
    details: Optional[Dict[str, Any]] = None
    source_pr: Optional[str] = None
    source_rfq: Optional[str] = None
    tax_type_code: Optional[str] = None
    tax_calc_method: Optional[str] = "exclusive"
    discount_total: float = 0
    tax_total: float = 0
    lines: List[POLineOut] = []

    class Config:
        from_attributes = True



class GRNLineIn(BaseModel):
    item_code: str
    qty: float = Field(gt=0)
    unit_cost: float = Field(ge=0)
    # الوحدة التي أُدخل بها السطر (كرتون مثلاً) ومعاملها للأساسية — للعرض فقط؛ الكمية والتكلفة دائماً بالأساسية
    entry_unit: Optional[str] = None
    entry_factor: Optional[float] = None
    description: Optional[str] = None      # نص البند الحر (item_code = __FREE__)


class DirectLineIn(GRNLineIn):
    """سطر فاتورة مباشرة: خصم (نسبة أو مبلغ للسطر كاملاً) ونوع ضريبة خاص بالسطر.
    tax_type_code: غير مُرسَل = الافتراضي للفاتورة، نص فارغ = معفى."""
    discount_pct: float = Field(default=0, ge=0, le=100)
    discount_amount: float = Field(default=0, ge=0)
    tax_type_code: Optional[str] = None


class GoodsReceiptIn(BaseModel):
    grn_date: date
    supplier_code: str
    po_number: Optional[str] = None
    reference: Optional[str] = None
    warehouse_id: Optional[int] = None
    location_id: Optional[int] = None
    exception_reason: Optional[str] = None
    lines: List[GRNLineIn]



class GRNLineOut(BaseModel):
    item_id: int
    qty: float
    unit_cost: float
    is_extra: bool = False
    ordered_qty: Optional[float] = None
    over_qty: float = 0
    entry_unit: Optional[str] = None
    entry_factor: Optional[float] = None

    class Config:
        from_attributes = True


class GoodsReceiptOut(BaseModel):
    grn_number: str
    grn_date: date
    supplier_code: Optional[str] = None
    po_number: Optional[str]
    reference: Optional[str]
    warehouse_id: Optional[int] = None
    location_id: Optional[int] = None
    total: float
    invoice_status: str
    journal_entry_id: Optional[int] = None
    exception_notes: Optional[str] = None
    exceptions_approved_by: Optional[str] = None
    lines: List[GRNLineOut] = []

    class Config:
        from_attributes = True



class PurchaseInvoiceIn(BaseModel):
    inv_date: date
    received_date: Optional[date] = None      # تاريخ الاستلام الفعلي (الواجهة تُلزمه؛ يُعبَّأ من إذن الاستلام إن غاب)
    grn_number: str
    supplier_inv_number: Optional[str] = None
    payment_terms_days: Optional[int] = None
    cost_center_code: Optional[str] = None
    tax_type_code: Optional[str] = None
    # طريقة احتساب الضريبة: "exclusive" (تُضاف على القيمة) أو
    # "inclusive" (القيمة المُدخلة شاملة الضريبة أصلاً)
    tax_calc_method: Optional[str] = "exclusive"
    supplier_total: Optional[float] = None
    match_reason: Optional[str] = None
    # خصم على الفاتورة كلها (قبل الضريبة): نسبة أو مبلغ — وتسوية بعد الضريبة (+/−)
    invoice_discount_pct: float = Field(default=0, ge=0, le=100)
    invoice_discount_amount: float = Field(default=0, ge=0)
    adjustment_amount: float = 0
    adjustment_note: Optional[str] = Field(default=None, max_length=200)
    custom_fields: Optional[Dict[str, Any]] = None


class DirectPurchaseInvoiceIn(BaseModel):
    """فاتورة مشتريات مباشرة تُنشأ دون المرور يدوياً بدورة الشراء الكاملة
    (طلب شراء ← عرض سعر ← أمر شراء ← استلام). يقوم الخادم بإنشاء إذن
    استلام مرتبط تلقائياً في الخلفية للحفاظ على تتبع المستندات وتحديث
    المخزون والتكلفة المتوسطة بشكل صحيح، ثم يرحّل الفاتورة عليه مباشرة."""
    inv_date: date
    received_date: Optional[date] = None      # تاريخ الاستلام الفعلي (يُعبَّأ بتاريخ الفاتورة إن غاب)
    supplier_code: str
    supplier_inv_number: Optional[str] = None
    reference: Optional[str] = None
    payment_terms_days: Optional[int] = None
    cost_center_code: Optional[str] = None
    tax_type_code: Optional[str] = None
    tax_calc_method: Optional[str] = "exclusive"
    warehouse_id: Optional[int] = None
    location_id: Optional[int] = None
    invoice_discount_pct: float = Field(default=0, ge=0, le=100)
    invoice_discount_amount: float = Field(default=0, ge=0)
    adjustment_amount: float = 0
    adjustment_note: Optional[str] = Field(default=None, max_length=200)
    custom_fields: Optional[Dict[str, Any]] = None
    lines: List[DirectLineIn]



class PurchaseInvoiceUpdate(BaseModel):
    """تعديل فاتورة مشتريات مرحّلة — يقتصر على الحقول غير المالية حفاظاً
    على سلامة القيود المحاسبية والتكلفة المتوسطة المرتبطة بالفاتورة."""
    inv_date: Optional[date] = None
    received_date: Optional[date] = None
    supplier_inv_number: Optional[str] = None
    payment_terms_days: Optional[int] = None
    cost_center_code: Optional[str] = None
    notes: Optional[str] = None


class PInvLineOut(BaseModel):
    item_id: int
    qty: float
    unit_cost: float
    gross_unit_cost: Optional[float] = None
    discount_pct: Optional[float] = 0
    discount_amount: Optional[float] = 0
    tax_type_code: Optional[str] = None
    tax_rate: Optional[float] = 0
    tax_amount: Optional[float] = 0
    alloc_discount: Optional[float] = 0
    entry_unit: Optional[str] = None
    entry_factor: Optional[float] = None
    description: Optional[str] = None

    class Config:
        from_attributes = True


class PurchaseInvoiceOut(BaseModel):
    inv_number: str
    inv_date: date
    received_date: Optional[date] = None
    supplier_code: str
    grn_number: str
    supplier_inv_number: Optional[str]
    subtotal: float = 0
    tax_type_code: Optional[str] = None
    tax_amount: float = 0
    discount_total: Optional[float] = 0
    gross_total: Optional[float] = 0
    invoice_discount_pct: Optional[float] = 0
    invoice_discount_amount: Optional[float] = 0
    adjustment_amount: Optional[float] = 0
    adjustment_note: Optional[str] = None
    custom_fields: Optional[Dict[str, Any]] = None
    created_by: Optional[str] = None
    updated_by: Optional[str] = None
    total: float
    status: str
    payment_terms_days: int = 0
    cost_center_code: Optional[str] = None
    due_date: Optional[date] = None
    supplier_total: Optional[float] = None
    match_status: Optional[str] = "unchecked"
    match_diff: Optional[float] = None
    match_notes: Optional[str] = None
    match_approved_by: Optional[str] = None
    journal_entry_id: Optional[int] = None
    notes: Optional[str] = None
    returned_total: float = 0
    net_total: Optional[float] = None
    # حقول مشتقة للبحث والفلترة (تُحسب في القائمة فقط)
    paid_total: Optional[float] = None
    balance_due: Optional[float] = None
    pay_status: Optional[str] = None
    is_overdue: Optional[bool] = None
    po_number: Optional[str] = None
    source: Optional[str] = None
    delivery_status: Optional[str] = None
    branch_name: Optional[str] = None
    lines: List[PInvLineOut] = []

    class Config:
        from_attributes = True


class AuditLogOut(BaseModel):
    id: int
    entity_type: str
    entity_id: str
    action: str
    actor: Optional[str] = None
    details: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True



class ReturnLineIn(BaseModel):
    item_code: str
    qty: float = Field(gt=0)



class PurchaseReturnIn(BaseModel):
    rt_date: date
    inv_number: str
    lines: List[ReturnLineIn]



class PRTLineOut(BaseModel):
    item_id: int
    qty: float
    unit_cost: float

    class Config:
        from_attributes = True



class PurchaseReturnOut(BaseModel):
    rt_number: str
    rt_date: date
    supplier_code: str
    inv_number: str
    subtotal: float = 0
    tax_type_code: Optional[str] = None
    tax_amount: float = 0
    total: float
    status: str = "posted"
    journal_entry_id: Optional[int] = None
    lines: List[PRTLineOut] = []

    class Config:
        from_attributes = True


class SupplierPaymentAllocationIn(BaseModel):
    inv_number: str
    amount: float = Field(gt=0)


class SupplierPaymentIn(BaseModel):
    payment_date: date
    supplier_code: str
    payment_method: str = "bank_transfer"  # cash / bank_transfer / check
    account_code: str
    reference: Optional[str] = None
    notes: Optional[str] = None
    allocations: List[SupplierPaymentAllocationIn]


class SupplierPaymentAllocationOut(BaseModel):
    inv_number: str
    amount: float

    class Config:
        from_attributes = True


class SupplierPaymentOut(BaseModel):
    payment_number: str
    payment_date: date
    supplier_code: str
    payment_method: str
    account_code: str
    reference: Optional[str] = None
    notes: Optional[str] = None
    amount: float
    status: str = "posted"
    journal_entry_id: Optional[int] = None
    allocations: List[SupplierPaymentAllocationOut] = []

    class Config:
        from_attributes = True


class SupplierOpenInvoiceOut(BaseModel):
    inv_number: str
    inv_date: date
    due_date: Optional[date] = None
    total: float
    returned: float
    paid: float
    outstanding: float
