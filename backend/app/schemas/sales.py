from pydantic import BaseModel, field_validator, Field
from typing import Optional, List
from datetime import date, datetime


import re as _re


def _clean(v):
    if v is None:
        return None
    v = str(v).strip()
    return v or None


def _ar_digits(v):
    if v is None:
        return v
    return str(v).translate(str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")).strip()


class ContactIn(BaseModel):
    name: str
    job_title: Optional[str] = None
    phone: Optional[str] = None
    mobile: Optional[str] = None
    email: Optional[str] = None
    is_primary: bool = False


class ContactOut(ContactIn):
    id: Optional[int] = None

    class Config:
        from_attributes = True


class CustomerProfileMixin(BaseModel):
    """حقول ملف العميل المشتركة بين الإنشاء والتعديل."""
    name_en: Optional[str] = None
    customer_type: Optional[str] = None            # individual | commercial
    mobile: Optional[str] = None
    vat_number: Optional[str] = None
    cr_number: Optional[str] = None
    building_no: Optional[str] = None
    street: Optional[str] = None
    additional_no: Optional[str] = None
    district: Optional[str] = None
    city: Optional[str] = None
    postal_code: Optional[str] = None
    short_address: Optional[str] = None
    price_list_code: Optional[str] = None
    contacts: Optional[list[ContactIn]] = None


class CustomerIn(CustomerProfileMixin):
    code: Optional[str] = None                     # فارغ = يُولَّد تلقائياً CUS-000001
    name: str
    phone: Optional[str] = None
    email: Optional[str] = None
    notes: Optional[str] = None
    account_code: Optional[str] = None
    payment_terms_days: int = 0
    credit_limit: float = 0
    opening_balance: float = 0
    opening_date: Optional[str] = None


class CustomerUpdate(CustomerProfileMixin):
    name: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    notes: Optional[str] = None
    account_code: Optional[str] = None
    payment_terms_days: Optional[int] = None
    credit_limit: Optional[float] = None
    opening_balance: Optional[float] = None
    opening_date: Optional[str] = None
    is_active: Optional[bool] = None


class CustomerOut(BaseModel):
    code: str
    name: str
    name_en: Optional[str] = None
    customer_type: str = "individual"
    phone: Optional[str] = None
    mobile: Optional[str] = None
    email: Optional[str] = None
    vat_number: Optional[str] = None
    cr_number: Optional[str] = None
    building_no: Optional[str] = None
    street: Optional[str] = None
    additional_no: Optional[str] = None
    district: Optional[str] = None
    city: Optional[str] = None
    postal_code: Optional[str] = None
    short_address: Optional[str] = None
    price_list_code: Optional[str] = None
    contacts: list[ContactOut] = []
    notes: Optional[str] = None
    account_code: Optional[str] = None
    payment_terms_days: int = 0
    credit_limit: float = 0
    opening_balance: float = 0
    opening_date: Optional[str] = None
    opening_outstanding: float = 0
    is_active: bool = True
    receivable_balance: float = 0

    class Config:
        from_attributes = True


class SalesInvoiceLineIn(BaseModel):
    item_code: Optional[str] = None
    free: bool = False                       # بند حر (إيراد فقط بلا مخزون/تكلفة)
    description: Optional[str] = None
    revenue_account_code: Optional[str] = None
    qty: float = Field(gt=0)
    unit_price: float = Field(ge=0)
    tax_exempt: bool = False
    unit_name: Optional[str] = None
    unit_factor: float = Field(default=1, gt=0)
    discount_pct: float = Field(default=0, ge=0)       # خصم البند (نسبة) — يُفضَّل على المبلغ إن وُجد
    discount_amount: float = Field(default=0, ge=0)    # أو مبلغ إجمالي للبند


class ChargeIn(BaseModel):
    type_code: str
    amount: float = Field(gt=0)


class ChargeOut(BaseModel):
    id: int
    type_code: Optional[str] = None
    name: str
    mode: str
    account_code: Optional[str] = None
    amount: float

    class Config:
        from_attributes = True


class SalesInvoiceIn(BaseModel):
    charges: List[ChargeIn] = []
    invoice_discount_pct: float = Field(default=0, ge=0)
    invoice_discount_amount: float = Field(default=0, ge=0)
    inv_number: Optional[str] = None   # رقم يدوي (اختياري؛ فارغ = تلقائي)
    advance_receipt: Optional[str] = None   # دفعة مقدمة تُسوّى على هذه الفاتورة
    advance_amount: Optional[float] = None
    special_cases: Optional[List[str]] = None
    inv_date: date
    customer_code: str
    customer_ref_number: Optional[str] = None
    delivery_number: Optional[str] = None
    warehouse_id: Optional[int] = None
    location_id: Optional[int] = None
    payment_terms_days: Optional[int] = None
    cost_center_code: Optional[str] = None
    tax_type_code: Optional[str] = None
    tax_calc_method: Optional[str] = "exclusive"
    notes: Optional[str] = None
    lines: List[SalesInvoiceLineIn] = []


class SalesInvoiceUpdate(BaseModel):
    inv_date: Optional[date] = None
    customer_ref_number: Optional[str] = None
    payment_terms_days: Optional[int] = None
    cost_center_code: Optional[str] = None
    notes: Optional[str] = None


class SalesInvoiceEditIn(BaseModel):
    charges: List[ChargeIn] = []
    invoice_discount_pct: float = Field(default=0, ge=0)
    invoice_discount_amount: float = Field(default=0, ge=0)
    special_cases: Optional[List[str]] = None
    inv_date: date
    customer_code: str
    customer_ref_number: Optional[str] = None
    warehouse_id: Optional[int] = None
    location_id: Optional[int] = None
    payment_terms_days: Optional[int] = None
    cost_center_code: Optional[str] = None
    tax_type_code: Optional[str] = None
    tax_calc_method: str = "exclusive"
    notes: Optional[str] = None
    lines: List[SalesInvoiceLineIn] = []


class SILineOut(BaseModel):
    item_id: int
    qty: float
    unit_price: float
    unit_cost: float
    tax_exempt: bool = False
    unit_name: Optional[str] = None
    unit_factor: float = 1
    description: Optional[str] = None
    revenue_account_code: Optional[str] = None
    list_price: Optional[float] = None
    discount_pct: float = 0
    discount_amount: float = 0

    class Config:
        from_attributes = True


class SalesInvoiceOut(BaseModel):
    inv_number: str
    inv_date: date
    customer_code: str
    customer_ref_number: Optional[str] = None
    delivery_number: Optional[str] = None
    so_number: Optional[str] = None
    warehouse_id: Optional[int] = None
    location_id: Optional[int] = None
    subtotal: float = 0
    tax_type_code: Optional[str] = None
    tax_amount: float = 0
    total: float
    cogs_total: float = 0
    status: str
    payment_terms_days: int = 0
    cost_center_code: Optional[str] = None
    due_date: Optional[date] = None
    journal_entry_id: Optional[int] = None
    cogs_journal_entry_id: Optional[int] = None
    zatca_status: Optional[str] = None
    special_cases: List[str] = []
    round_adj: float = 0
    discount_total: float = 0
    outside_charges_total: float = 0
    charges: List[ChargeOut] = []
    invoice_discount_pct: float = 0
    invoice_discount_amount: float = 0
    profit: Optional[float] = None   # يظهر فقط لمن يملك صلاحية «الأرباح»
    profit_visible: bool = False

    @field_validator('special_cases', mode='before')
    @classmethod
    def _sc(cls, v):
        import json
        if v is None or v == '':
            return []
        if isinstance(v, str):
            try:
                v = json.loads(v)
            except Exception:
                return [x.strip() for x in v.split(',') if x.strip()]
        return list(v)
    notes: Optional[str] = None
    created_at: Optional[datetime] = None
    lines: List[SILineOut] = []

    class Config:
        from_attributes = True


class SOLineIn(BaseModel):
    item_code: str
    qty: float = Field(gt=0)
    unit_price: float = Field(ge=0)


class SalesOrderIn(BaseModel):
    notes: Optional[str] = None
    so_date: date
    customer_code: str
    lines: List[SOLineIn]


class SOLineOut(BaseModel):
    item_id: int
    qty: float
    unit_price: float

    class Config:
        from_attributes = True


class SalesOrderOut(BaseModel):
    notes: Optional[str] = None
    so_number: str
    so_date: date
    customer_code: str
    status: str
    total: float
    lines: List[SOLineOut] = []

    class Config:
        from_attributes = True


class DNLineIn(BaseModel):
    item_code: str
    qty: float = Field(gt=0)
    unit_price: float = Field(ge=0)


class DeliveryNoteIn(BaseModel):
    notes: Optional[str] = None
    dn_date: date
    customer_code: str
    so_number: Optional[str] = None
    warehouse_id: Optional[int] = None
    location_id: Optional[int] = None
    lines: List[DNLineIn]


class DNLineOut(BaseModel):
    item_id: int
    qty: float
    unit_cost: float
    unit_price: float

    class Config:
        from_attributes = True


class DeliveryNoteOut(BaseModel):
    notes: Optional[str] = None
    dn_number: str
    dn_date: date
    customer_code: str
    so_number: Optional[str] = None
    warehouse_id: Optional[int] = None
    location_id: Optional[int] = None
    cogs_total: float = 0
    invoice_status: str
    journal_entry_id: Optional[int] = None
    lines: List[DNLineOut] = []

    class Config:
        from_attributes = True


class SQLineIn(BaseModel):
    item_code: str
    qty: float = Field(gt=0)
    unit_price: float = Field(ge=0)


class SalesQuoteIn(BaseModel):
    quote_date: date
    customer_code: str
    valid_until: Optional[date] = None
    notes: Optional[str] = None
    lines: List[SQLineIn]


class SalesQuoteStatusUpdate(BaseModel):
    status: str  # draft / sent / accepted / rejected / expired


class SQLineOut(BaseModel):
    item_id: int
    qty: float
    unit_price: float

    class Config:
        from_attributes = True


class SalesQuoteOut(BaseModel):
    quote_number: str
    quote_date: date
    customer_code: str
    valid_until: Optional[date] = None
    status: str
    total: float
    so_number: Optional[str] = None
    notes: Optional[str] = None
    lines: List[SQLineOut] = []

    class Config:
        from_attributes = True


class SRLineIn(BaseModel):
    item_code: str
    qty: float = Field(gt=0)
    unit_price: Optional[float] = None   # سعر وحدة أساسية مخصص (نقاط البيع: البيع بأكثر من وحدة لنفس الصنف)


class SalesReturnIn(BaseModel):
    rt_date: date
    inv_number: str
    lines: List[SRLineIn]


class SRLineOut(BaseModel):
    item_id: int
    qty: float
    unit_price: float
    unit_cost: float

    class Config:
        from_attributes = True


class SalesReturnOut(BaseModel):
    rt_number: str
    rt_date: date
    customer_code: str
    inv_number: str
    subtotal: float = 0
    tax_type_code: Optional[str] = None
    tax_amount: float = 0
    total: float
    cogs_total: float = 0
    status: str = "posted"
    journal_entry_id: Optional[int] = None
    cogs_journal_entry_id: Optional[int] = None
    lines: List[SRLineOut] = []

    class Config:
        from_attributes = True
