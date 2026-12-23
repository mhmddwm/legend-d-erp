from pydantic import BaseModel, ConfigDict, Field
from typing import Dict, List, Optional
from datetime import date


class ItemIn(BaseModel):
    code: str = ""   # فارغ = يولّده النظام تلقائياً (SKU-NNNN)
    name: str
    name_en: Optional[str] = None
    description: Optional[str] = None
    barcode: Optional[str] = None
    cashier_code: Optional[str] = None
    category_code: Optional[str] = None
    brand_code: Optional[str] = None
    supplier_code: Optional[str] = None
    supplier_item_code: Optional[str] = None
    status: str = "active"
    default_warehouse_id: Optional[int] = None
    default_location_id: Optional[int] = None
    unit: str = "حبة"
    unit_template: Optional[str] = None
    default_cost: float = 0
    price: float = 0
    min_price: Optional[float] = None
    unit_sale_prices: Optional[Dict[str, float]] = None   # أسعار الوحدات الأعلى {اسم الوحدة: السعر}
    opening_qty: float = 0
    reorder_level: float = 0


class ItemUpdate(BaseModel):
    code: Optional[str] = None
    name: Optional[str] = None
    name_en: Optional[str] = None
    description: Optional[str] = None
    barcode: Optional[str] = None
    cashier_code: Optional[str] = None
    category_code: Optional[str] = None
    brand_code: Optional[str] = None
    supplier_code: Optional[str] = None
    supplier_item_code: Optional[str] = None
    status: Optional[str] = None
    default_warehouse_id: Optional[int] = None
    default_location_id: Optional[int] = None
    unit: Optional[str] = None
    unit_template: Optional[str] = None
    default_cost: Optional[float] = None
    price: Optional[float] = None
    min_price: Optional[float] = None
    unit_sale_prices: Optional[Dict[str, float]] = None
    reorder_level: Optional[float] = None


class ItemOut(BaseModel):
    id: int
    code: str
    name: str
    name_en: Optional[str] = None
    description: Optional[str] = None
    barcode: Optional[str] = None
    cashier_code: Optional[str] = None
    category_code: Optional[str] = None
    brand_code: Optional[str] = None
    supplier_code: Optional[str] = None
    supplier_item_code: Optional[str] = None
    status: str = "active"
    default_warehouse_id: Optional[int] = None
    default_location_id: Optional[int] = None
    unit: str
    unit_template: Optional[str] = None
    default_cost: float
    price: float
    min_price: Optional[float] = None
    unit_sale_prices: Dict[str, float] = Field(default_factory=dict)
    qty: float
    avg_cost: float
    reorder_level: float
    is_active: bool = True

    class Config:
        from_attributes = True


class CategoryIn(BaseModel):
    code: Optional[str] = None                     # يُولَّد تلقائياً (CAT-0001) إن تُرك فارغاً
    name_ar: str
    name_en: Optional[str] = None
    parent_code: Optional[str] = None
    description: Optional[str] = None
    image_url: Optional[str] = None


class CategoryImportRow(BaseModel):
    row: int = 0                                   # رقم الصف في ملف Excel (للتقرير فقط)
    code: Optional[str] = None
    name_ar: str = ""
    name_en: Optional[str] = None
    parent: Optional[str] = None                   # كود أو اسم التصنيف الرئيسي
    description: Optional[str] = None
    is_active: Optional[bool] = None


class CategoryImportIn(BaseModel):
    rows: List[CategoryImportRow]
    mode: str = Field("skip", pattern="^(skip|update)$")
    dry_run: bool = True


class CategoryUpdate(BaseModel):
    name_ar: Optional[str] = None
    name_en: Optional[str] = None
    parent_code: Optional[str] = None
    description: Optional[str] = None
    image_url: Optional[str] = None
    is_active: Optional[bool] = None


class CategoryOut(BaseModel):
    code: str
    name_ar: str
    name_en: Optional[str] = None
    parent_code: Optional[str] = None
    description: Optional[str] = None
    image_url: Optional[str] = None
    is_active: bool = True

    class Config:
        from_attributes = True


class BrandIn(BaseModel):
    code: str
    name_ar: str
    name_en: Optional[str] = None


class BrandUpdate(BaseModel):
    name_ar: Optional[str] = None
    name_en: Optional[str] = None
    is_active: Optional[bool] = None


class BrandOut(BaseModel):
    code: str
    name_ar: str
    name_en: Optional[str] = None
    is_active: bool = True

    class Config:
        from_attributes = True


class StockMoveOut(BaseModel):
    id: int
    move_date: date

    item_id: int

    move_type: str
    reference: Optional[str]

    qty: float
    unit_cost: float
    balance_after: float

    class Config:
        from_attributes = True


class SupplierIn(BaseModel):
    code: str
    name: str
    phone: Optional[str] = None
    email: Optional[str] = None
    notes: Optional[str] = None
    account_code: Optional[str] = None
    payment_terms_days: int = 0
    supplier_type: Optional[str] = None
    trade_name: Optional[str] = None
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    mobile: Optional[str] = None
    vat_no: Optional[str] = None
    commercial_register: Optional[str] = None
    currency: Optional[str] = None
    building_no: Optional[str] = None
    street: Optional[str] = None
    additional_no: Optional[str] = None
    district: Optional[str] = None
    city: Optional[str] = None
    postal_code: Optional[str] = None
    added_by: Optional[str] = None
    contacts: Optional[list] = None
    contracts: Optional[list] = None
    opening_balance: Optional[float] = None
    opening_date: Optional[str] = None


class SupplierUpdate(BaseModel):
    code: Optional[str] = None
    name: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    notes: Optional[str] = None
    account_code: Optional[str] = None
    payment_terms_days: Optional[int] = None
    supplier_type: Optional[str] = None
    trade_name: Optional[str] = None
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    mobile: Optional[str] = None
    vat_no: Optional[str] = None
    commercial_register: Optional[str] = None
    currency: Optional[str] = None
    building_no: Optional[str] = None
    street: Optional[str] = None
    additional_no: Optional[str] = None
    district: Optional[str] = None
    city: Optional[str] = None
    postal_code: Optional[str] = None
    added_by: Optional[str] = None
    contacts: Optional[list] = None
    contracts: Optional[list] = None
    opening_balance: Optional[float] = None
    opening_date: Optional[str] = None


class SupplierOut(BaseModel):
    code: str
    name: str
    phone: Optional[str]
    email: Optional[str]
    notes: Optional[str]
    account_code: Optional[str] = None
    payment_terms_days: int = 0
    payable_balance: float = 0
    supplier_type: Optional[str] = None
    trade_name: Optional[str] = None
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    mobile: Optional[str] = None
    vat_no: Optional[str] = None
    commercial_register: Optional[str] = None
    currency: Optional[str] = None
    building_no: Optional[str] = None
    street: Optional[str] = None
    additional_no: Optional[str] = None
    district: Optional[str] = None
    city: Optional[str] = None
    postal_code: Optional[str] = None
    added_by: Optional[str] = None
    contacts: Optional[list] = None
    contracts: Optional[list] = None
    opening_balance: float = 0
    opening_date: Optional[str] = None

    class Config:
        from_attributes = True

class UnitTemplateLevelIn(BaseModel):
    unit: str                 # اسم الوحدة (شدة / كرتون ...)
    per_parent: float         # كم تحوي من الوحدة السابقة (الأولى: من الوحدة الأساسية)


class UnitTemplateLevelOut(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)
    level_no: int = 1
    unit: str = Field(validation_alias="unit_name")
    per_parent: float
    factor: float             # المعامل التراكمي بالنسبة للوحدة الأساسية


class UnitTemplateIn(BaseModel):
    code: Optional[str] = None      # اتركه فارغاً ليُولَّد تسلسلياً (UT-0001)
    name: str
    base_unit: str
    # القالب متعدد المستويات: ترسل levels. الحقلان القديمان (higher_unit + factor) يعنيان مستوى واحداً
    higher_unit: Optional[str] = None
    factor: float = 1
    levels: Optional[List[UnitTemplateLevelIn]] = None
    min_price: Optional[float] = None
    max_price: Optional[float] = None


class UnitTemplateImportRow(BaseModel):
    row: int = 0                                  # رقم الصف في ملف Excel (للتقرير فقط)
    code: Optional[str] = None
    name: str = ""
    base_unit: str = ""
    levels: List[UnitTemplateLevelIn] = Field(default_factory=list)


class UnitTemplateImportIn(BaseModel):
    rows: List[UnitTemplateImportRow]
    mode: str = Field("skip", pattern="^(skip|update)$")   # skip: تخطي الموجود | update: تحديث الموجود
    dry_run: bool = True                                    # معاينة بلا حفظ


class UnitTemplateUpdate(BaseModel):
    name: Optional[str] = None
    base_unit: Optional[str] = None
    higher_unit: Optional[str] = None
    factor: Optional[float] = None
    levels: Optional[List[UnitTemplateLevelIn]] = None
    min_price: Optional[float] = None
    max_price: Optional[float] = None
    is_active: Optional[bool] = None


class UnitTemplateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)
    code: str
    name: str
    base_unit: str
    higher_unit: Optional[str] = None     # أكبر مستوى (للتوافق)
    factor: float = 1                     # معامل أكبر مستوى (للتوافق)
    levels: List[UnitTemplateLevelOut] = Field(default_factory=list, validation_alias="effective_levels")
    min_price: Optional[float] = None
    max_price: Optional[float] = None
    is_active: bool = True


class PriceListIn(BaseModel):
    code: str
    name: str


class PriceListUpdate(BaseModel):
    name: Optional[str] = None
    is_active: Optional[bool] = None


class PriceListOut(BaseModel):
    code: str
    name: str
    is_active: bool = True

    class Config:
        from_attributes = True


class PriceListItemIn(BaseModel):
    item_code: str
    price: float


class PriceListItemOut(BaseModel):
    item_id: int
    item_code: str
    item_name: str
    price: float
