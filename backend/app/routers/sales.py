import re as _re
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.account_defaults import get_default_account
from app.inventory_policy import allow_negative
from app.core.security import get_current_user
from app.routers.purchasing import _free_item
from app.database import get_db
from app.models.models import (
    Account,
    Customer,
    CustomerContact,
    DeliveryNote,
    DeliveryNoteLine,
    Item,
    JournalEntry,
    JournalEntryLine,
    SalesInvoice,
    SalesInvoiceLine,
    SalesOrder,
    SalesOrderLine,
    SalesQuote,
    SalesQuoteLine,
    SalesReturn,
    SalesReturnLine,
    StockMove,
    TaxType,
)
from app.models.warehouse_stock import WarehouseStock
from app.schemas.sales import (
    SalesInvoiceEditIn,
    ContactOut,
    CustomerIn,
    CustomerUpdate,
    CustomerOut,
    SalesInvoiceIn,
    SalesInvoiceOut,
    SalesInvoiceUpdate,
    SalesOrderIn,
    SalesOrderOut,
    DeliveryNoteIn,
    DeliveryNoteOut,
    SalesQuoteIn,
    SalesQuoteOut,
    SalesQuoteStatusUpdate,
    SalesReturnIn,
    SalesReturnOut,
)

customer_router = APIRouter(prefix="/api/customers", tags=["Customers"])
si_router = APIRouter(prefix="/api/sales-invoices", tags=["SalesInvoices"])
so_router = APIRouter(prefix="/api/sales-orders", tags=["SalesOrders"])
dn_router = APIRouter(prefix="/api/delivery-notes", tags=["DeliveryNotes"])
sq_router = APIRouter(prefix="/api/sales-quotes", tags=["SalesQuotes"])
sr_router = APIRouter(prefix="/api/sales-returns", tags=["SalesReturns"])


# =========================================================
# HELPERS
# =========================================================
def _to_float(value) -> float:
    return float(value or 0)


def _next_document_number(db: Session, model, column_name: str, prefix: str, pad: int = 6) -> str:
    column = getattr(model, column_name)
    last_row = (
        db.query(column)
        .filter(column.like(f"{prefix}-%"))
        .order_by(column.desc())
        .first()
    )
    next_seq = 1
    if last_row and last_row[0]:
        tail = last_row[0].split("-")[-1]
        if tail.isdigit():
            next_seq = int(tail) + 1
    return f"{prefix}-{str(next_seq).zfill(pad)}"


def calc_receivable(db: Session, customer_code: str) -> float:
    """الرصيد المستحق على العميل = فواتير مبيعات مرحّلة ناقص مرتجعات
    (لاحقاً: ناقص مدفوعات عملاء عند بنائها في مرحلة تالية)."""
    invoiced = (
        db.query(func.coalesce(func.sum(SalesInvoice.total + SalesInvoice.outside_charges_total), 0))
        .filter(SalesInvoice.customer_code == customer_code, SalesInvoice.status != "cancelled")
        .scalar()
    )
    returned = (
        db.query(func.coalesce(func.sum(SalesReturn.total), 0))
        .filter(SalesReturn.customer_code == customer_code, SalesReturn.status != "cancelled")
        .scalar()
    )
    from app.models.service_catalog import ServiceInvoice  # فواتير الخدمات الآجلة تدخل رصيد العميل
    services = (
        db.query(func.coalesce(func.sum(ServiceInvoice.total), 0))
        .filter(
            ServiceInvoice.direction == "sales",
            ServiceInvoice.party_code == customer_code,
            ServiceInvoice.status == "posted",
            ServiceInvoice.payment_method == "credit",
        )
        .scalar()
    )
    from app.routers.receipts import customer_receipts_total
    opening = db.query(Customer.opening_balance).filter(Customer.code == customer_code).scalar()
    return float(opening or 0) + float(invoiced or 0) + float(services or 0) - float(returned or 0) - customer_receipts_total(db, customer_code)


def bulk_receivables(db: Session):
    """أرصدة كل العملاء + المقبوض من رصيدهم الافتتاحي في عدد ثابت من الاستعلامات
    (بدل 6+ استعلامات لكل عميل). المنطق مطابق تماماً لـ calc_receivable."""
    from collections import defaultdict
    from app.models.service_catalog import ServiceInvoice
    from app.models.receipts import CustomerReceipt, CustomerReceiptAllocation
    from app.models.pos import PosSale
    inv = dict(db.query(SalesInvoice.customer_code, func.coalesce(func.sum(SalesInvoice.total + SalesInvoice.outside_charges_total), 0))
               .filter(SalesInvoice.status != "cancelled").group_by(SalesInvoice.customer_code).all())
    ret = dict(db.query(SalesReturn.customer_code, func.coalesce(func.sum(SalesReturn.total), 0))
               .filter(SalesReturn.status != "cancelled").group_by(SalesReturn.customer_code).all())
    srv = dict(db.query(ServiceInvoice.party_code, func.coalesce(func.sum(ServiceInvoice.total), 0))
               .filter(ServiceInvoice.direction == "sales", ServiceInvoice.status == "posted", ServiceInvoice.payment_method == "credit")
               .group_by(ServiceInvoice.party_code).all())
    rec = dict(db.query(CustomerReceipt.customer_code, func.coalesce(func.sum(CustomerReceipt.amount), 0))
               .filter(CustomerReceipt.status != "cancelled").group_by(CustomerReceipt.customer_code).all())
    opn = dict(db.query(CustomerReceipt.customer_code, func.coalesce(func.sum(CustomerReceipt.opening_amount), 0))
               .filter(CustomerReceipt.status != "cancelled").group_by(CustomerReceipt.customer_code).all())
    alloc_inv = {r[0] for r in db.query(CustomerReceiptAllocation.inv_number).distinct().all()}
    legacy = defaultdict(float)
    for code, inv_no, total in db.query(PosSale.customer_code, PosSale.inv_number, PosSale.total).filter(
            PosSale.status == "completed", PosSale.receipt_entry_id.isnot(None), PosSale.customer_code.isnot(None)).all():
        if inv_no not in alloc_inv:
            legacy[code] += float(total or 0)
    bal = {}
    for c in db.query(Customer.code, Customer.opening_balance).all():
        k = c[0]
        paid = round(float(rec.get(k) or 0) + legacy.get(k, 0.0), 2)
        bal[k] = float(c[1] or 0) + float(inv.get(k) or 0) + float(srv.get(k) or 0) - float(ret.get(k) or 0) - paid
    return bal, {k: round(float(v or 0), 2) for k, v in opn.items()}


# =========================================================
# CUSTOMERS
# =========================================================
def _ar_clean(v):
    if v is None:
        return None
    v = str(v).strip()
    return v or None


def _parse_opening_date(v):
    if v in (None, ""):
        return None
    try:
        return date.fromisoformat(str(v)[:10])
    except ValueError:
        raise HTTPException(400, "تاريخ الرصيد الافتتاحي غير صالح (YYYY-MM-DD)")


def _customer_out(db, c, balance=None, applied=None) -> "CustomerOut":
    from app.routers.receipts import opening_outstanding
    return CustomerOut(
        code=c.code, name=c.name, name_en=c.name_en, customer_type=c.customer_type or "individual",
        phone=c.phone, mobile=c.mobile, email=c.email, notes=c.notes,
        vat_number=c.vat_number, cr_number=c.cr_number, building_no=c.building_no, street=c.street,
        additional_no=c.additional_no, district=c.district, city=c.city, postal_code=c.postal_code,
        short_address=c.short_address, price_list_code=c.price_list_code,
        contacts=[ContactOut(id=k.id, name=k.name, job_title=k.job_title, phone=k.phone, mobile=k.mobile, email=k.email, is_primary=bool(k.is_primary)) for k in (c.contacts or [])],
        account_code=c.account_code, payment_terms_days=c.payment_terms_days, credit_limit=float(c.credit_limit or 0),
        opening_balance=float(c.opening_balance or 0), opening_date=c.opening_date.isoformat() if c.opening_date else None,
        opening_outstanding=opening_outstanding(db, c, applied),
        is_active=c.is_active, receivable_balance=calc_receivable(db, c.code) if balance is None else balance,
    )


_DIGIT_FIELDS = ("mobile", "vat_number", "cr_number", "building_no", "additional_no", "postal_code", "phone")
_PROFILE_TEXT = ("name_en", "mobile", "vat_number", "cr_number", "building_no", "street", "additional_no",
                 "district", "city", "postal_code", "short_address", "price_list_code", "phone", "email", "notes")


def _normalize_profile(db, data: dict, existing=None):
    """تنظيف وتحقق حقول ملف العميل (يعدّل data في مكانها)."""
    for k in _PROFILE_TEXT:
        if k in data:
            v = _ar_clean(data[k])
            if v and k in _DIGIT_FIELDS:
                v = v.translate(str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789"))
            data[k] = v
    if "short_address" in data and data["short_address"]:
        data["short_address"] = data["short_address"].upper().replace(" ", "")
    ctype = data.get("customer_type") if "customer_type" in data else (existing.customer_type if existing else None)
    ctype = (ctype or "individual").strip().lower()
    if ctype not in ("individual", "commercial"):
        raise HTTPException(400, "نوع العميل يجب أن يكون فردي أو تجاري")
    if "customer_type" in data or existing is None:
        data["customer_type"] = ctype
    vat = data["vat_number"] if "vat_number" in data else (existing.vat_number if existing else None)
    if ctype == "commercial" and not vat:
        raise HTTPException(400, "الرقم الضريبي إلزامي للعميل التجاري")
    if vat and not _re.fullmatch(r"3\d{13}3", vat):
        raise HTTPException(400, "الرقم الضريبي يجب أن يكون 15 رقماً يبدأ بالرقم 3 وينتهي بالرقم 3")
    pc = data.get("postal_code")
    if pc and not _re.fullmatch(r"\d{5}", pc):
        raise HTTPException(400, "الرمز البريدي يجب أن يكون 5 أرقام")
    for k, label in (("building_no", "رقم المبنى"), ("additional_no", "الرقم الفرعي")):
        if data.get(k) and not _re.fullmatch(r"\d{4}", data[k]):
            raise HTTPException(400, f"{label} يجب أن يكون 4 أرقام")
    sa = data.get("short_address")
    if sa and not _re.fullmatch(r"[A-Z]{4}\d{4}", sa):
        raise HTTPException(400, "العنوان المختصر يتكوّن من 4 أحرف إنجليزية ثم 4 أرقام (مثال: RRRD2929)")
    pl = data.get("price_list_code")
    if pl:
        from app.models.models import PriceList
        if not db.query(PriceList).filter(PriceList.code == pl).first():
            raise HTTPException(400, "قائمة الأسعار المختارة غير موجودة")
    contacts = data.pop("contacts", None)
    if contacts is not None:
        clean = []
        for k in contacts:
            k = dict(k)
            nm = _ar_clean(k.get("name"))
            if not nm:
                raise HTTPException(400, "اسم جهة الاتصال إلزامي")
            clean.append({"name": nm, "job_title": _ar_clean(k.get("job_title")), "phone": _ar_clean(k.get("phone")),
                          "mobile": _ar_clean(k.get("mobile")), "email": _ar_clean(k.get("email")), "is_primary": bool(k.get("is_primary"))})
        if clean and not any(k["is_primary"] for k in clean):
            clean[0]["is_primary"] = True
        elif sum(1 for k in clean if k["is_primary"]) > 1:
            seen = False
            for k in clean:
                if k["is_primary"] and seen:
                    k["is_primary"] = False
                seen = seen or k["is_primary"]
        contacts = clean
    return contacts


def _set_contacts(customer, contacts):
    customer.contacts.clear()
    for k in contacts:
        customer.contacts.append(CustomerContact(**k))


def _next_customer_code(db) -> str:
    mx = 0
    for (cd,) in db.query(Customer.code).filter(Customer.code.like("CUS-%")).all():
        m = _re.fullmatch(r"CUS-(\d+)", cd or "")
        if m:
            mx = max(mx, int(m.group(1)))
    return f"CUS-{mx + 1:06d}"


def _cust_audit(db, code, action, summary, current_user, before=None, after=None):
    try:
        from app.routers.purchasing import _audit
        _audit(db, "customer", code, action, current_user, summary, before=before, after=after)
    except Exception:
        pass


_AUDIT_FIELDS = ("name", "name_en", "customer_type", "phone", "mobile", "email", "vat_number", "cr_number", "city", "street",
                 "district", "building_no", "additional_no", "postal_code", "short_address", "credit_limit", "payment_terms_days",
                 "price_list_code", "is_active")


def _cust_snap(c):
    return {k: (float(getattr(c, k)) if k == "credit_limit" else getattr(c, k)) for k in _AUDIT_FIELDS}


def _sync_customer_opening(db, c):
    """قيد الرصيد الافتتاحي للعميل: مدين حساب العميل / دائن «أرصدة افتتاحية» (والعكس لرصيد دائن).
    قيد واحد لكل عميل يُحدَّث عند التعديل ويُحذف إذا صار الرصيد صفراً."""
    amt = round(float(c.opening_balance or 0), 2)
    entry = db.query(JournalEntry).filter(JournalEntry.id == c.opening_entry_id).first() if c.opening_entry_id else None
    if amt == 0:
        if entry:
            db.query(JournalEntryLine).filter(JournalEntryLine.entry_id == entry.id).delete(synchronize_session=False)
            db.delete(entry)
            c.opening_entry_id = None
        return
    eq_code = get_default_account(db, "opening_equity")
    if not db.query(Account).filter(Account.code == eq_code).first():
        raise HTTPException(400, f"حساب «أرصدة افتتاحية» ({eq_code}) غير موجود بدليل الحسابات — لا يمكن ترحيل الرصيد الافتتاحي")
    acc = c.account_code or get_default_account(db, "receivable")
    if not db.query(Account).filter(Account.code == acc).first():
        raise HTTPException(400, f"حساب العميل ({acc}) غير موجود بدليل الحسابات")
    a = abs(amt)
    debit_cust = amt > 0
    if not entry:
        entry = JournalEntry(entry_date=c.opening_date or date.today(), source_type="opening_customer", source_ref=c.code,
                             status="posted", total_amount=a, description=f"رصيد افتتاحي — عميل {c.code} {c.name}")
        db.add(entry)
        db.flush()
        c.opening_entry_id = entry.id
    else:
        entry.entry_date = c.opening_date or entry.entry_date
        entry.total_amount = a
        entry.description = f"رصيد افتتاحي — عميل {c.code} {c.name}"
        entry.source_ref = c.code
        db.query(JournalEntryLine).filter(JournalEntryLine.entry_id == entry.id).delete(synchronize_session=False)
    db.add(JournalEntryLine(entry_id=entry.id, line_no=1, account_code=acc, debit=a if debit_cust else 0, credit=0 if debit_cust else a,
                            line_description=f"رصيد افتتاحي — {c.name}"))
    db.add(JournalEntryLine(entry_id=entry.id, line_no=2, account_code=eq_code, debit=0 if debit_cust else a, credit=a if debit_cust else 0,
                            line_description=f"أرصدة افتتاحية — عميل {c.code}"))


@customer_router.get("", response_model=list[CustomerOut])
def list_customers(db: Session = Depends(get_db)):
    bal, applied = bulk_receivables(db)
    return [_customer_out(db, c, bal.get(c.code, 0.0), applied.get(c.code, 0.0)) for c in db.query(Customer).order_by(Customer.code.asc()).all()]


@customer_router.get("/next-code")
def next_customer_code(db: Session = Depends(get_db)):
    return {"code": _next_customer_code(db)}


class DupCheckIn(BaseModel):
    name: Optional[str] = None
    vat_number: Optional[str] = None
    mobile: Optional[str] = None
    phone: Optional[str] = None
    exclude_code: Optional[str] = None


_NAME_NOISE = {"شركة", "شركه", "مؤسسة", "مؤسسه", "مصنع", "مجموعة", "مجموعه", "للتجارة", "للتجاره", "التجارية", "التجاريه",
               "المحدودة", "المحدوده", "ذم", "م", "و", "ال", "co", "company", "est", "establishment", "ltd", "llc", "trading"}


def _norm_name(v) -> str:
    t = str(v or "").lower()
    t = _re.sub(r"[\u064B-\u0652\u0640]", "", t)
    t = t.translate(str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ة": "ه", "ى": "ي", "ؤ": "و", "ئ": "ي"}))
    toks = [w for w in _re.split(r"[^\w]+", t) if w and w not in _NAME_NOISE]
    return " ".join(toks)


def _norm_phone(v) -> str:
    d = _re.sub(r"\D", "", str(v or "").translate(str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")))
    return d[-9:] if len(d) >= 9 else d


@customer_router.post("/check-duplicates")
def check_duplicates(payload: DupCheckIn, db: Session = Depends(get_db)):
    """كشف عملاء مكرَّرين محتملين: نفس الرقم الضريبي / نفس الجوال أو الهاتف / اسم متقارب."""
    import difflib
    vat = _re.sub(r"\D", "", str(payload.vat_number or "").translate(str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")))
    ph = {x for x in (_norm_phone(payload.mobile), _norm_phone(payload.phone)) if len(x) >= 7}
    nm = _norm_name(payload.name)
    out = []
    for c in db.query(Customer).all():
        if payload.exclude_code and c.code == payload.exclude_code:
            continue
        reasons, strong = [], False
        if vat and c.vat_number and vat == c.vat_number:
            reasons.append("نفس الرقم الضريبي"); strong = True
        cph = {x for x in (_norm_phone(c.mobile), _norm_phone(c.phone)) if len(x) >= 7}
        for k in c.contacts or []:
            cph |= {x for x in (_norm_phone(k.mobile), _norm_phone(k.phone)) if len(x) >= 7}
        if ph & cph:
            reasons.append("نفس رقم الجوال/الهاتف"); strong = True
        if len(nm) >= 3:
            for other in (_norm_name(c.name), _norm_name(c.name_en)):
                if not other:
                    continue
                r = difflib.SequenceMatcher(None, nm, other).ratio()
                if nm == other:
                    reasons.append("نفس الاسم"); strong = True; break
                if r >= 0.82 or (min(len(nm), len(other)) >= 5 and (nm in other or other in nm)):
                    reasons.append(f"اسم مشابه ({int(r * 100)}%)"); break
        if reasons:
            out.append({"code": c.code, "name": c.name, "customer_type": c.customer_type, "vat_number": c.vat_number,
                        "mobile": c.mobile or c.phone, "city": c.city, "reasons": reasons, "strong": strong})
    out.sort(key=lambda x: (not x["strong"], x["code"]))
    return out[:8]


@customer_router.post("", response_model=CustomerOut, status_code=201)
def create_customer(payload: CustomerIn, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    data = payload.model_dump()
    data["code"] = (data.get("code") or "").strip() or _next_customer_code(db)
    if db.query(Customer).filter(Customer.code == data["code"]).first():
        raise HTTPException(400, "كود العميل مستخدم من قبل")
    data["name"] = (data.get("name") or "").strip()
    if not data["name"]:
        raise HTTPException(400, "اسم العميل إلزامي")
    contacts = _normalize_profile(db, data)
    data["opening_date"] = _parse_opening_date(data.get("opening_date"))
    data["opening_balance"] = round(float(data.get("opening_balance") or 0), 2)
    customer = Customer(**data)
    if not customer.account_code:
        customer.account_code = get_default_account(db, "receivable")
    db.add(customer)
    db.flush()
    if contacts:
        _set_contacts(customer, contacts)
    _sync_customer_opening(db, customer)
    _cust_audit(db, customer.code, "created", f"إنشاء العميل {customer.name}", current_user)
    db.commit()
    db.refresh(customer)
    return _customer_out(db, customer)


@customer_router.put("/{code}", response_model=CustomerOut)
def update_customer(code: str, payload: CustomerUpdate, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    customer = db.query(Customer).filter(Customer.code == code).first()
    if not customer:
        raise HTTPException(404, "العميل غير موجود")
    data = payload.model_dump(exclude_unset=True)
    before = _cust_snap(customer)
    contacts = _normalize_profile(db, data, existing=customer)
    if "name" in data:
        data["name"] = (data["name"] or "").strip()
        if not data["name"]:
            raise HTTPException(400, "اسم العميل إلزامي")
    if "opening_date" in data:
        data["opening_date"] = _parse_opening_date(data["opening_date"])
    if "opening_balance" in data:
        data["opening_balance"] = round(float(data["opening_balance"] or 0), 2)
        from app.routers.receipts import opening_applied
        applied = opening_applied(db, customer.code)
        if applied > 0.004 and data["opening_balance"] + 0.004 < applied:
            raise HTTPException(400, f"لا يمكن تخفيض الرصيد الافتتاحي إلى أقل مما قُبض منه ({applied:,.2f}) — ألغِ السندات أولاً")
    acct = "account_code" in data and data["account_code"] != customer.account_code
    for k, v in data.items():
        setattr(customer, k, v)
    if contacts is not None:
        _set_contacts(customer, contacts)
    if any(k in data for k in ("opening_balance", "opening_date", "name")) or acct:
        _sync_customer_opening(db, customer)
    after = _cust_snap(customer)
    ch = {k: (before[k], after[k]) for k in before if before[k] != after[k]}
    _cust_audit(db, customer.code, "edited", "تعديل بيانات العميل" + (f" ({len(ch)} حقل)" if ch else ""), current_user,
                before={k: v[0] for k, v in ch.items()} or None, after={k: v[1] for k, v in ch.items()} or None)
    db.commit()
    db.refresh(customer)
    return _customer_out(db, customer)


@customer_router.delete("/{code}", status_code=204)
def delete_customer(code: str, db: Session = Depends(get_db)):
    customer = db.query(Customer).filter(Customer.code == code).first()
    if not customer:
        raise HTTPException(404, "العميل غير موجود")
    if db.query(SalesInvoice).filter(SalesInvoice.customer_code == code).first():
        raise HTTPException(400, "لا يمكن حذف عميل عليه فواتير — يمكن إلغاء تنشيطه بدلاً من ذلك")
    from app.models.service_catalog import ServiceInvoice
    if db.query(ServiceInvoice).filter(ServiceInvoice.direction == "sales", ServiceInvoice.party_code == code).first():
        raise HTTPException(400, "لا يمكن حذف عميل عليه فواتير خدمات — يمكن إلغاء تنشيطه بدلاً من ذلك")
    from app.models.receipts import CustomerReceipt
    if db.query(CustomerReceipt).filter(CustomerReceipt.customer_code == code).first():
        raise HTTPException(400, "لا يمكن حذف عميل له سندات قبض — يمكن إلغاء تنشيطه بدلاً من ذلك")
    customer.opening_balance = 0
    _sync_customer_opening(db, customer)          # يحذف قيد الرصيد الافتتاحي إن وُجد
    db.delete(customer)
    db.commit()
    return None


# =========================================================
# ضريبة فاتورة المبيعات + الترحيل المحاسبي المزدوج (إيراد + تكلفة بضاعة مباعة)
# =========================================================
def _resolve_invoice_tax(db: Session, lines_total: float, tax_type_code, tax_calc_method, exempt_total: float = 0.0):
    """exempt_total: مجموع البنود المعفاة من الضريبة (ضمن lines_total) — لا تُحتسب عليها ضريبة."""
    if not tax_type_code:
        total = round(lines_total, 2)
        return total, 0.0, total, None

    tax_type = (
        db.query(TaxType)
        .filter(TaxType.code == tax_type_code, TaxType.is_active.is_(True))
        .first()
    )
    if not tax_type:
        raise HTTPException(404, f"نوع الضريبة {tax_type_code} غير موجود أو غير مفعّل")

    rate = _to_float(tax_type.rate)
    exempt_total = min(max(exempt_total, 0.0), lines_total)
    taxable = lines_total - exempt_total
    if tax_calc_method == "inclusive":
        net = (taxable / (1 + rate / 100)) if rate else taxable
        tax_amount = taxable - net
        subtotal = net + exempt_total
    else:
        subtotal = lines_total
        tax_amount = taxable * rate / 100

    subtotal = round(subtotal, 2)
    tax_amount = round(tax_amount, 2)
    total = round(subtotal + tax_amount, 2)
    return subtotal, tax_amount, total, tax_type


def _out_tax_acct(db: Session, tax_type):
    """حساب ضريبة المبيعات المستحقة (مخرجات): حساب نوع الضريبة، وإلا الافتراضي من إعدادات الحسابات (output_vat)،
    وإلا اكتشافه بالاسم من الخصوم. إن لم يوجد تُرفض الفاتورة بدل دمج الضريبة بالإيراد خطأً."""
    from app.account_settings_engine import norm
    code = (getattr(tax_type, "account_code", None) or get_default_account(db, "output_vat") or "").strip()
    acc = db.query(Account).filter(Account.code == code).first() if code else None
    if acc:
        return acc
    for a in db.query(Account).filter(Account.account_type == "liabilities").all():
        n = norm(a.name_ar or "")
        if "ضريبه" in n and any(k in n for k in ("مستحقه", "مخرجات", "مبيعات", "قيمه مضافه")) and not any(k in n for k in ("مدخلات", "مشتريات", "قابله للخصم")):
            return a
    raise HTTPException(400, "لم يُحدَّد حساب ضريبة المبيعات المستحقة (مخرجات). اربطه بنوع الضريبة أو حدّده من «إعدادات الحسابات ← ضريبة المبيعات (مخرجات)» ثم أعد المحاولة.")


def _drop_entry(db: Session, entry_id):
    if not entry_id:
        return
    db.query(JournalEntryLine).filter(JournalEntryLine.entry_id == entry_id).delete()
    db.query(JournalEntry).filter(JournalEntry.id == entry_id).delete()


def _ensure_entry(db: Session, entry_id, **fields):
    """يعيد القيد القائم مفرَّغ السطور (تعديل في مكانه) أو ينشئ قيداً جديداً."""
    e = db.query(JournalEntry).filter(JournalEntry.id == entry_id).first() if entry_id else None
    if e:
        db.query(JournalEntryLine).filter(JournalEntryLine.entry_id == e.id).delete()
        for k, v in fields.items():
            setattr(e, k, v)
        e.status = "posted"
    else:
        e = JournalEntry(status="posted", **fields)
        db.add(e)
    db.flush()
    return e


def _post_sales_invoice_journal(db: Session, invoice: SalesInvoice, subtotal, tax_amount, total, tax_type, cogs_total, include_cogs_journal: bool = True):
    """يرحّل قيدين منفصلين لفاتورة المبيعات:
    1) قيد المبيعات: مدين حساب العميل (الإجمالي شامل الضريبة) / دائن إيرادات المبيعات (الصافي)
       / دائن ضريبة القيمة المضافة المستحقة (مخرجات) — يُرحَّل دائماً.
    2) قيد التكلفة: مدين تكلفة البضاعة المباعة / دائن المخزون — فقط عند include_cogs_journal=True
       (الفاتورة المباشرة بلا إذن تسليم). عند وجود إذن تسليم يكون قيد التكلفة قد رُحِّل وقت التسليم."""
    revenue_code = get_default_account(db, "sales_revenue")
    revenue_account = db.query(Account).filter(Account.code == revenue_code).first()
    if not revenue_account:
        raise HTTPException(400, f"حساب إيرادات المبيعات ({revenue_code}) غير موجود بدليل الحسابات.")
    inventory_account = cogs_account = None
    do_cogs = bool(include_cogs_journal and cogs_total)
    if do_cogs:
        cogs_code = get_default_account(db, "cogs")
        cogs_account = db.query(Account).filter(Account.code == cogs_code).first()
        if not cogs_account:
            raise HTTPException(400, f"حساب تكلفة البضاعة المباعة ({cogs_code}) غير موجود بدليل الحسابات.")
        inventory_code = get_default_account(db, "inventory")
        inventory_account = db.query(Account).filter(Account.code == inventory_code).first()
        if not inventory_account:
            raise HTTPException(400, f"حساب المخزون ({inventory_code}) غير موجود بدليل الحسابات.")

    customer = db.query(Customer).filter(Customer.code == invoice.customer_code).first()
    receivable_account_code = (customer.account_code if customer and customer.account_code else None) or get_default_account(db, "receivable")
    receivable_account = db.query(Account).filter(Account.code == receivable_account_code).first()
    if not receivable_account:
        raise HTTPException(400, f"الحساب المحاسبي المرتبط بالعميل ({receivable_account_code}) غير موجود بدليل الحسابات.")

    tax_account = _out_tax_acct(db, tax_type) if (tax_type and tax_amount) else None

    entry = _ensure_entry(
        db, invoice.journal_entry_id,
        entry_date=invoice.inv_date,
        description=f"قيد مبيعات — فاتورة {invoice.inv_number} — العميل {invoice.customer_code}",
        source_type="sales_invoice",
        source_ref=invoice.inv_number,
        cost_center_code=invoice.cost_center_code,
        total_amount=_to_float(total) + _to_float(invoice.outside_charges_total),
    )

    db.add(JournalEntryLine(
        entry_id=entry.id, line_no=1, account_code=receivable_account.code,
        debit=total, credit=0,
        line_description=f"مستحق على العميل {invoice.customer_code} — فاتورة {invoice.inv_number}",
    ))
    # بنود حرة بحساب إيراد مخصص: تُفصل في سطور مستقلة (الصافي بعد الضريبة الشاملة إن وُجدت)
    custom = {}
    from app.models.models import SalesInvoiceCharge
    _chg = db.query(SalesInvoiceCharge).filter(SalesInvoiceCharge.inv_number == invoice.inv_number).all()
    _chg_in = [c for c in _chg if c.mode != "outside"]
    _chg_out = [c for c in _chg if c.mode == "outside"]
    _lines = db.query(SalesInvoiceLine).filter(SalesInvoiceLine.inv_number == invoice.inv_number).all()
    if any((x.revenue_account_code or "") not in ("", revenue_account.code) for x in _lines) or any((c.account_code or "") not in ("", revenue_account.code) for c in _chg_in):
        g_all = sum(_to_float(x.qty) * _to_float(x.unit_price) for x in _lines) + sum(_to_float(c.amount) for c in _chg_in)
        g_ex = sum(_to_float(x.qty) * _to_float(x.unit_price) for x in _lines if x.tax_exempt)
        t_amt = _to_float(tax_amount)
        base = _to_float(subtotal) - g_ex
        rate = (t_amt / base) if (t_amt > 0 and base > 0) else 0.0
        net_total = _to_float(total) - _to_float(invoice.round_adj)
        incl = t_amt > 0 and abs(g_all - net_total) < abs(g_all - _to_float(subtotal))
        for x in _lines:
            if (x.revenue_account_code or "") in ("", revenue_account.code):
                continue
            g = _to_float(x.qty) * _to_float(x.unit_price)
            n = round(g / (1 + rate) if (incl and not x.tax_exempt) else g, 2)
            custom[x.revenue_account_code] = round(custom.get(x.revenue_account_code, 0) + n, 2)
        for c in _chg_in:
            if (c.account_code or "") in ("", revenue_account.code):
                continue
            n = round(_to_float(c.amount) / (1 + rate) if incl else _to_float(c.amount), 2)
            custom[c.account_code] = round(custom.get(c.account_code, 0) + n, 2)
    main_credit = round(_to_float(subtotal) - sum(custom.values()), 2)
    db.add(JournalEntryLine(
        entry_id=entry.id, line_no=2, account_code=revenue_account.code,
        debit=0, credit=main_credit,
        line_description=f"إيرادات مبيعات — فاتورة {invoice.inv_number}",
    ))
    for _n, (_acc, _amt) in enumerate(custom.items()):
        db.add(JournalEntryLine(
            entry_id=entry.id, line_no=10 + _n, account_code=_acc, debit=0, credit=_amt,
            line_description=f"إيراد بند حر — فاتورة {invoice.inv_number}",
        ))
    if tax_account:
        db.add(JournalEntryLine(
            entry_id=entry.id, line_no=3, account_code=tax_account.code,
            debit=0, credit=tax_amount,
            line_description=f"ضريبة القيمة المضافة المستحقة — فاتورة {invoice.inv_number}",
            tax_type_code=tax_type.code, tax_rate=tax_type.rate, tax_amount=tax_amount,
        ))
    for _k, c in enumerate(_chg_out):      # رسوم خارج الفاتورة: مدين العميل / دائن حساب الإيراد المحدد (بلا ضريبة)
        db.add(JournalEntryLine(entry_id=entry.id, line_no=40 + 2 * _k, account_code=receivable_account.code, debit=_to_float(c.amount), credit=0,
                                line_description=f"{c.name} (خارج الفاتورة) على العميل {invoice.customer_code} — فاتورة {invoice.inv_number}"))
        db.add(JournalEntryLine(entry_id=entry.id, line_no=41 + 2 * _k, account_code=c.account_code, debit=0, credit=_to_float(c.amount),
                                line_description=f"{c.name} — فاتورة {invoice.inv_number}"))
    adj = _to_float(invoice.round_adj)
    if abs(adj) >= 0.005:
        db.add(JournalEntryLine(
            entry_id=entry.id, line_no=4, account_code=revenue_account.code,
            debit=(-adj if adj < 0 else 0), credit=(adj if adj > 0 else 0),
            line_description=f"فرق تقريب — فاتورة {invoice.inv_number}",
        ))
    invoice.journal_entry_id = entry.id

    if do_cogs:
        centry = _ensure_entry(
            db, invoice.cogs_journal_entry_id,
            entry_date=invoice.inv_date,
            description=f"قيد تكلفة المبيعات — فاتورة {invoice.inv_number}",
            source_type="sales_invoice_cogs",
            source_ref=invoice.inv_number,
            cost_center_code=invoice.cost_center_code,
            total_amount=cogs_total,
        )
        db.add(JournalEntryLine(
            entry_id=centry.id, line_no=1, account_code=cogs_account.code,
            debit=cogs_total, credit=0,
            line_description=f"تكلفة بضاعة مباعة — فاتورة {invoice.inv_number}",
        ))
        db.add(JournalEntryLine(
            entry_id=centry.id, line_no=2, account_code=inventory_account.code,
            debit=0, credit=cogs_total,
            line_description=f"مخزون (خروج بضاعة مباعة) — فاتورة {invoice.inv_number}",
        ))
        invoice.cogs_journal_entry_id = centry.id
    elif invoice.cogs_journal_entry_id:
        _drop_entry(db, invoice.cogs_journal_entry_id)
        invoice.cogs_journal_entry_id = None
    return entry


# =========================================================
# SALES QUOTE (عرض سعر بيع) — بلا أثر محاسبي أو مخزني، قابل للتحويل لأمر بيع
# =========================================================
_SQ_VALID_STATUSES = {"draft", "sent", "accepted", "rejected", "expired"}


@sq_router.get("", response_model=list[SalesQuoteOut])
def list_sales_quotes(db: Session = Depends(get_db)):
    return db.query(SalesQuote).order_by(SalesQuote.quote_date.desc(), SalesQuote.quote_number.desc()).all()


@sq_router.post("", response_model=SalesQuoteOut, status_code=201)
def create_sales_quote(payload: SalesQuoteIn, db: Session = Depends(get_db)):
    if not payload.lines:
        raise HTTPException(400, "يجب إضافة صنف واحد على الأقل لعرض السعر")
    customer = db.query(Customer).filter(Customer.code == payload.customer_code, Customer.is_active.is_(True)).first()
    if not customer:
        raise HTTPException(404, "العميل غير موجود أو غير نشط")

    prepared = []
    for line in payload.lines:
        item = db.query(Item).filter(Item.code == line.item_code, Item.is_active.is_(True)).first()
        if not item:
            raise HTTPException(404, f"الصنف {line.item_code} غير موجود أو غير نشط")
        prepared.append((item, line.qty, line.unit_price))

    quote = SalesQuote(
        quote_number=_next_document_number(db, SalesQuote, "quote_number", "SQ"),
        quote_date=payload.quote_date, customer_code=customer.code,
        valid_until=payload.valid_until, notes=payload.notes, status="draft", total=0,
    )
    db.add(quote)
    db.flush()

    total = 0.0
    for item, qty, unit_price in prepared:
        db.add(SalesQuoteLine(quote_number=quote.quote_number, item_id=item.id, qty=qty, unit_price=unit_price))
        total += qty * unit_price
    quote.total = round(total, 2)

    db.commit()
    db.refresh(quote)
    return quote


@sq_router.put("/{quote_number}/status", response_model=SalesQuoteOut)
def update_sales_quote_status(quote_number: str, payload: SalesQuoteStatusUpdate, db: Session = Depends(get_db)):
    quote = db.query(SalesQuote).filter(SalesQuote.quote_number == quote_number).first()
    if not quote:
        raise HTTPException(404, "عرض السعر غير موجود")
    if quote.status == "converted":
        raise HTTPException(400, "لا يمكن تعديل حالة عرض سعر تم تحويله بالفعل لأمر بيع")
    if payload.status not in _SQ_VALID_STATUSES:
        raise HTTPException(400, f"حالة غير صحيحة — القيم المسموحة: {', '.join(sorted(_SQ_VALID_STATUSES))}")
    quote.status = payload.status
    db.commit()
    db.refresh(quote)
    return quote


@sq_router.post("/{quote_number}/convert", response_model=SalesOrderOut)
def convert_sales_quote_to_order(quote_number: str, db: Session = Depends(get_db)):
    """يحوّل عرض سعر مقبول إلى أمر بيع حقيقي بضغطة واحدة، بنفس العميل
    والأصناف والكميات والأسعار — دون إعادة إدخالها يدوياً."""
    quote = db.query(SalesQuote).filter(SalesQuote.quote_number == quote_number).first()
    if not quote:
        raise HTTPException(404, "عرض السعر غير موجود")
    if quote.status == "converted":
        raise HTTPException(400, "تم تحويل عرض السعر هذا لأمر بيع بالفعل")
    if quote.status == "rejected":
        raise HTTPException(400, "لا يمكن تحويل عرض سعر مرفوض — يجب تحديث حالته أولاً إن كان القرار قد تغيّر")
    if not quote.lines:
        raise HTTPException(400, "عرض السعر لا يحتوي على أصناف")

    order = SalesOrder(
        so_number=_next_document_number(db, SalesOrder, "so_number", "SO"),
        so_date=date.today(), customer_code=quote.customer_code, status="open", total=quote.total, notes=quote.notes,
    )
    db.add(order)
    db.flush()

    for line in quote.lines:
        db.add(SalesOrderLine(so_number=order.so_number, item_id=line.item_id, qty=line.qty, unit_price=line.unit_price))

    quote.status = "converted"
    quote.so_number = order.so_number

    db.commit()
    db.refresh(order)
    return order


# =========================================================
# SALES ORDER (أمر بيع — بلا أثر محاسبي أو مخزني، مجرد التزام)
# =========================================================
@so_router.get("", response_model=list[SalesOrderOut])
def list_sales_orders(db: Session = Depends(get_db)):
    return db.query(SalesOrder).order_by(SalesOrder.so_date.desc(), SalesOrder.so_number.desc()).all()


@so_router.post("", response_model=SalesOrderOut, status_code=201)
def create_sales_order(payload: SalesOrderIn, db: Session = Depends(get_db)):
    if not payload.lines:
        raise HTTPException(400, "يجب إضافة صنف واحد على الأقل لأمر البيع")
    customer = db.query(Customer).filter(Customer.code == payload.customer_code, Customer.is_active.is_(True)).first()
    if not customer:
        raise HTTPException(404, "العميل غير موجود أو غير نشط")

    prepared = []
    for line in payload.lines:
        item = db.query(Item).filter(Item.code == line.item_code, Item.is_active.is_(True)).first()
        if not item:
            raise HTTPException(404, f"الصنف {line.item_code} غير موجود أو غير نشط")
        prepared.append((item, line.qty, line.unit_price))

    order = SalesOrder(
        so_number=_next_document_number(db, SalesOrder, "so_number", "SO"),
        so_date=payload.so_date, customer_code=customer.code, status="open", total=0, notes=payload.notes,
    )
    db.add(order)
    db.flush()

    total = 0.0
    for item, qty, unit_price in prepared:
        db.add(SalesOrderLine(so_number=order.so_number, item_id=item.id, qty=qty, unit_price=unit_price))
        total += qty * unit_price
    order.total = round(total, 2)

    db.commit()
    db.refresh(order)
    return order


# =========================================================
# DELIVERY NOTE (إذن تسليم/صرف بضاعة) — يُخفِّض المخزون ويُرحِّل قيد
# تكلفة البضاعة المباعة فوراً وقت خروج البضاعة الفعلي
# =========================================================
def _post_delivery_note_journal(db: Session, delivery: DeliveryNote, cogs_total: float):
    cogs_code = get_default_account(db, "cogs")
    cogs_account = db.query(Account).filter(Account.code == cogs_code).first()
    if not cogs_account:
        raise HTTPException(400, f"حساب تكلفة البضاعة المباعة ({cogs_code}) غير موجود بدليل الحسابات.")
    inventory_code = get_default_account(db, "inventory")
    inventory_account = db.query(Account).filter(Account.code == inventory_code).first()
    if not inventory_account:
        raise HTTPException(400, f"حساب المخزون ({inventory_code}) غير موجود بدليل الحسابات.")
    if not cogs_total:
        return None

    entry = JournalEntry(
        entry_date=delivery.dn_date,
        description=f"تسليم بضاعة {delivery.dn_number} — العميل {delivery.customer_code}",
        source_type="delivery_note",
        source_ref=delivery.dn_number,
        status="posted",
        total_amount=cogs_total,
    )
    db.add(entry)
    db.flush()

    db.add(JournalEntryLine(
        entry_id=entry.id, line_no=1, account_code=cogs_account.code,
        debit=cogs_total, credit=0,
        line_description=f"تكلفة بضاعة مباعة — تسليم {delivery.dn_number}",
    ))
    db.add(JournalEntryLine(
        entry_id=entry.id, line_no=2, account_code=inventory_account.code,
        debit=0, credit=cogs_total,
        line_description=f"مخزون (خروج بضاعة) — تسليم {delivery.dn_number}",
    ))
    delivery.journal_entry_id = entry.id
    return entry


@dn_router.get("", response_model=list[DeliveryNoteOut])
def list_delivery_notes(db: Session = Depends(get_db)):
    return db.query(DeliveryNote).order_by(DeliveryNote.dn_date.desc(), DeliveryNote.dn_number.desc()).all()


@dn_router.post("", response_model=DeliveryNoteOut, status_code=201)
def create_delivery_note(payload: DeliveryNoteIn, db: Session = Depends(get_db)):
    if not payload.lines:
        raise HTTPException(400, "يجب إضافة صنف واحد على الأقل لإذن التسليم")
    customer = db.query(Customer).filter(Customer.code == payload.customer_code, Customer.is_active.is_(True)).first()
    if not customer:
        raise HTTPException(404, "العميل غير موجود أو غير نشط")
    if payload.so_number and not db.query(SalesOrder).filter(SalesOrder.so_number == payload.so_number).first():
        raise HTTPException(404, "أمر البيع غير موجود")

    prepared = []
    for line in payload.lines:
        item = db.query(Item).filter(Item.code == line.item_code, Item.is_active.is_(True)).first()
        if not item:
            raise HTTPException(404, f"الصنف {line.item_code} غير موجود أو غير نشط")
        if _to_float(item.qty) < line.qty and not allow_negative(db):
            raise HTTPException(400, f"الكمية المتاحة من الصنف {item.code} ({item.qty}) أقل من الكمية المطلوبة ({line.qty})")
        prepared.append((item, line.qty, line.unit_price))

    try:
        delivery = DeliveryNote(
            dn_number=_next_document_number(db, DeliveryNote, "dn_number", "DN"),
            dn_date=payload.dn_date, customer_code=customer.code, so_number=payload.so_number,
            warehouse_id=payload.warehouse_id, location_id=payload.location_id,
            invoice_status="not_invoiced", cogs_total=0,
            notes=(payload.notes or (db.query(SalesOrder.notes).filter(SalesOrder.so_number == payload.so_number).scalar() if payload.so_number else None)),
        )
        db.add(delivery)
        db.flush()

        cogs_total = 0.0
        for item, qty, unit_price in prepared:
            unit_cost = _to_float(item.avg_cost)
            db.add(DeliveryNoteLine(
                dn_number=delivery.dn_number, item_id=item.id, qty=qty,
                unit_cost=unit_cost, unit_price=unit_price,
            ))
            cogs_total += qty * unit_cost

            new_qty = _to_float(item.qty) - qty
            item.qty = new_qty
            db.add(StockMove(
                move_date=payload.dn_date, item_id=item.id, move_type="تسليم بضاعة",
                reference=f"DN-{delivery.dn_number}", warehouse_id=payload.warehouse_id,
                qty=-qty, unit_cost=unit_cost, balance_after=new_qty,
            ))

            wh_id = payload.warehouse_id or item.default_warehouse_id
            if wh_id:
                row = (
                    db.query(WarehouseStock)
                    .filter(
                        WarehouseStock.item_id == item.id, WarehouseStock.warehouse_id == wh_id,
                        WarehouseStock.location_id == (payload.location_id or item.default_location_id),
                    )
                    .first()
                )
                if row:
                    row.quantity = (_to_float(row.quantity) - qty) if allow_negative(db) else max(_to_float(row.quantity) - qty, 0)

        delivery.cogs_total = round(cogs_total, 2)
        _post_delivery_note_journal(db, delivery, delivery.cogs_total)

        db.commit()
        db.refresh(delivery)
        return delivery

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


# =========================================================
# SALES INVOICE
# =========================================================

import json as _json


def _sc_json(lst):
    if not lst:
        return None
    out = []
    for x in lst:
        x = str(x).strip()[:30]
        if x and x not in out:
            out.append(x)
    return _json.dumps(out[:10], ensure_ascii=False) if out else None


def _new_inv_number(db: Session, payload) -> str:
    """رقم الفاتورة: يدوي إن أُدخل (فريد وبصيغة آمنة) وإلا تلقائي."""
    m = (getattr(payload, "inv_number", None) or "").strip()
    if not m:
        return _next_document_number(db, SalesInvoice, "inv_number", "SINV")
    if len(m) > 30 or not _re.fullmatch(r"[A-Za-z0-9\u0600-\u06FF][A-Za-z0-9\u0600-\u06FF_./-]*", m):
        raise HTTPException(400, "رقم الفاتورة غير صالح: حروف وأرقام و - _ . / فقط (حتى 30 خانة)")
    if db.query(SalesInvoice.inv_number).filter(func.lower(SalesInvoice.inv_number) == m.lower()).first():
        raise HTTPException(400, f"رقم الفاتورة {m} مستخدم من قبل")
    return m


def _round_cfg(db: Session):
    from app.routers.app_settings import _ss_get
    _, cur = _ss_get(db)
    mode = cur.get("roundMode") or "none"
    try:
        step = float(cur.get("roundStep") or 0.05)
    except Exception:
        step = 0.05
    return mode, (step if step > 0 else 0.05)


def _finalize_round(db: Session, invoice, total):
    """تقريب إجمالي الفاتورة حسب إعدادات المبيعات؛ الفرق يُخزَّن في round_adj ويُرحَّل بسطر مستقل."""
    import math
    mode, step = _round_cfg(db)
    total = round(_to_float(total), 2)
    if mode == "none":
        invoice.round_adj = 0
        return total
    q = total / step
    r = {"nearest": math.floor(q + 0.5), "up": math.ceil(round(q, 9)), "down": math.floor(round(q, 9))}.get(mode, q) * step
    r = round(r, 2)
    invoice.round_adj = round(r - total, 2)
    return r


def _can_profit(user) -> bool:
    from app.core.permissions import has_permission
    from app.core.security import user_permissions
    try:
        role = getattr(user, "role_rel", None)
        if role is not None and getattr(role, "code", None) == "admin" and getattr(role, "is_active", True):
            return True
        return has_permission(user_permissions(user), "sales_profit", "view")
    except Exception:
        return False


def _out(inv, user):
    """مخرجات الفاتورة مع إخفاء التكلفة والربح عمّن لا يملك صلاحية «الأرباح»."""
    from app.core.permissions import has_permission
    from app.core.security import user_permissions
    o = SalesInvoiceOut.model_validate(inv)
    ok = _can_profit(user)
    if ok:
        o.profit_visible = True
        o.profit = round(float(o.subtotal or 0) - float(o.cogs_total or 0), 2) if not o.delivery_number else round(float(o.subtotal or 0) - sum(float(l.unit_cost or 0) * float(l.qty or 0) for l in o.lines), 2)
    else:
        o.cogs_total = 0
        for l in o.lines:
            l.unit_cost = 0
    return o



def _apply_advance_on_create(db: Session, invoice, payload):
    rc = (getattr(payload, "advance_receipt", None) or "").strip()
    if not rc:
        return
    from app.routers.receipts import apply_advance
    amt = float(payload.advance_amount or 0)
    if amt <= 0:
        amt = float(invoice.total or 0)
    db.flush()
    apply_advance(db, receipt_number=rc, inv_number=invoice.inv_number, amount=min(amt, float(invoice.total or 0)), commit=False)


def _prep_direct_lines(db: Session, lines):
    """يجهّز سطور الفاتورة المباشرة: أصناف مخزنية أو بنود حرة (إيراد فقط بلا مخزون/تكلفة)."""
    out = []
    for line in lines:
        if getattr(line, "free", False):
            desc = (line.description or "").strip()
            if not desc:
                raise HTTPException(400, "البند الحر يحتاج وصفاً")
            rev = (line.revenue_account_code or "").strip() or None
            if rev:
                acc = db.query(Account).filter(Account.code == rev, Account.is_active.is_(True)).first()
                if not acc or acc.account_type != "revenue":
                    raise HTTPException(400, f"حساب الإيراد {rev} غير موجود أو ليس حساب إيرادات")
            out.append((_free_item(db), line))
            continue
        if not line.item_code:
            raise HTTPException(400, "اختر الصنف أو استخدم «بند حر»")
        item = db.query(Item).filter(Item.code == line.item_code, Item.is_active.is_(True)).first()
        if not item:
            raise HTTPException(404, f"الصنف {line.item_code} غير موجود أو غير نشط")
        if _to_float(item.qty) < line.qty and not allow_negative(db):
            raise HTTPException(400, f"الكمية المتاحة من الصنف {item.code} ({item.qty}) أقل من الكمية المطلوبة ({line.qty})")
        out.append((item, line))
    return out


def _apply_charges(db: Session, inv, charges) -> float:
    """يستبدل رسوم الفاتورة الإضافية. يعيد مجموع الرسوم «داخل الفاتورة» (تُضاف لوعاء الضريبة)،
    ويخزّن مجموع «خارج الفاتورة» في inv.outside_charges_total (على ذمة العميل بلا ضريبة)."""
    from app.routers.app_settings import _ss_get
    from app.models.models import SalesInvoiceCharge, Account
    db.query(SalesInvoiceCharge).filter(SalesInvoiceCharge.inv_number == inv.inv_number).delete()
    db.expire(inv, ["charges"])
    inv.outside_charges_total = 0
    if not charges:
        return 0.0
    _, cur = _ss_get(db)
    if not cur.get("chargesEnabled"):
        raise HTTPException(400, "الرسوم الإضافية غير مفعّلة في إعدادات المبيعات")
    types = {t["code"]: t for t in (cur.get("chargeTypes") or [])}
    inside = outside = 0.0
    for c in charges:
        t = types.get(c.type_code)
        if not t:
            raise HTTPException(400, f"نوع الرسم غير موجود: {c.type_code}")
        if t.get("account") and not db.query(Account).filter(Account.code == t["account"]).first():
            raise HTTPException(400, f"حساب الرسم «{t['name']}» غير موجود بدليل الحسابات")
        amt = round(float(c.amount), 2)
        db.add(SalesInvoiceCharge(inv_number=inv.inv_number, type_code=t["code"], name=t["name"], mode=t["mode"],
                                  account_code=t.get("account") or None, amount=amt))
        if t["mode"] == "outside":
            outside += amt
        else:
            inside += amt
    inv.outside_charges_total = round(outside, 2)
    db.flush()
    return round(inside, 2)


def _check_below_cost(db: Session, prepared, calc):
    """يمنع البيع بأقل من التكلفة إن كان غير مسموح في الإعدادات، إلا للأصناف المستثناة في القائمة."""
    from app.routers.app_settings import _ss_get
    _, cur = _ss_get(db)
    if cur.get("allowBelowCost", True) or not calc:
        return
    allowed = set(cur.get("belowCostItems") or [])
    bad = []
    for (item, ln), c in zip(prepared, calc):
        if getattr(ln, "free", False) or item.code in allowed or _to_float(item.avg_cost) <= 0:
            continue
        q = ln.qty or 0
        if q > 0 and c["final"] / q < _to_float(item.avg_cost) - 0.0001:
            bad.append(f"{item.code} — {item.name}")
    if bad:
        raise HTTPException(400, "البيع بأقل من التكلفة غير مسموح لهذه الأصناف: " + "، ".join(dict.fromkeys(bad)))


def _enforce_role_limits(db, user, payload, disc_total, gross_est, total):
    """حدود الدور: أقصى خصم (% بند/فاتورة/فعلي، ومبلغ) وأقصى إجمالي فاتورة."""
    if user is None or not hasattr(user, "role_rel"):
        return
    from app.role_limits import check_limits
    line_pcts = [float(getattr(l, "discount_pct", 0) or 0) for l in (getattr(payload, "lines", None) or [])]
    eff = (float(disc_total or 0) / gross_est * 100.0) if gross_est and gross_est > 0 else 0.0
    pct = max([eff, float(getattr(payload, "invoice_discount_pct", 0) or 0)] + line_pcts)
    check_limits(db, user, discount_pct=pct, discount_amount=float(disc_total or 0), sales_total=float(total or 0))


def _discount_cfg(db: Session):
    from app.routers.app_settings import _ss_get
    _, cur = _ss_get(db)
    return bool(cur.get("discountsEnabled")), (cur.get("discountScope") or "both")


def _calc_discounts(db: Session, prepared, inv_pct: float = 0, inv_amt: float = 0):
    """يحسب خصم البند وخصم الفاتورة (يُوزَّع على البنود بنسبة صافيها).
    يعيد (قائمة لكل سطر: السعر الأصلي/النسبة/المبلغ/الصافي النهائي، خصم الفاتورة، إجمالي الخصومات)."""
    enabled, scope = _discount_cfg(db)
    inv_pct, inv_amt = float(inv_pct or 0), float(inv_amt or 0)
    rows, any_line = [], False
    for item, ln in prepared:
        gross = ln.qty * ln.unit_price
        pct, amt = float(getattr(ln, "discount_pct", 0) or 0), float(getattr(ln, "discount_amount", 0) or 0)
        if pct > 100:
            raise HTTPException(400, "نسبة الخصم لا تتجاوز 100%")
        d = gross * pct / 100 if pct > 0 else amt
        if d > gross + 0.005:
            raise HTTPException(400, "خصم البند أكبر من قيمته")
        d = min(d, gross)
        if d > 0:
            any_line = True
        rows.append({"gross": gross, "pct": pct, "amt": round(d, 2) if pct <= 0 else round(d, 2), "net": gross - d})
    any_inv = inv_pct > 0 or inv_amt > 0
    if (any_line or any_inv) and not enabled:
        raise HTTPException(400, "الخصومات غير مفعّلة في إعدادات المبيعات")
    if any_line and scope == "invoice":
        raise HTTPException(400, "الخصم مسموح على كامل الفاتورة فقط (إعدادات المبيعات)")
    if any_inv and scope == "line":
        raise HTTPException(400, "الخصم مسموح على البنود فقط (إعدادات المبيعات)")
    if inv_pct > 100:
        raise HTTPException(400, "نسبة الخصم لا تتجاوز 100%")
    sum_net = sum(r["net"] for r in rows)
    inv_d = sum_net * inv_pct / 100 if inv_pct > 0 else inv_amt
    if inv_d > sum_net + 0.005:
        raise HTTPException(400, "خصم الفاتورة أكبر من إجماليها")
    inv_d = min(inv_d, sum_net)
    for r in rows:
        r["alloc"] = (inv_d * r["net"] / sum_net) if sum_net > 0 else 0.0
        r["final"] = r["net"] - r["alloc"]
    return rows, round(inv_d, 2), round(sum(r["gross"] for r in rows) - sum(r["final"] for r in rows), 2)


def _add_direct_lines(db: Session, inv, prepared, inv_date, warehouse_id, location_id, calc=None):
    """يضيف السطور ويخصم المخزون للأصناف المخزنية. يعيد (إجمالي السطور، إجمالي المعفى، إجمالي التكلفة)."""
    lines_total = cogs_total = exempt_total = 0.0
    for i, (item, line) in enumerate(prepared):
        free = bool(getattr(line, "free", False))
        unit_cost = 0.0 if free else _to_float(item.avg_cost)
        c = calc[i] if calc else None
        eff_net = c["final"] if c else line.qty * line.unit_price
        eff_price = round(eff_net / line.qty, 4) if c else line.unit_price
        db.add(SalesInvoiceLine(
            inv_number=inv.inv_number, item_id=item.id, qty=line.qty, unit_price=eff_price, unit_cost=unit_cost,
            tax_exempt=bool(line.tax_exempt), unit_name=line.unit_name or None, unit_factor=line.unit_factor or 1,
            description=((line.description or "").strip()[:300] if free else None),
            revenue_account_code=(((line.revenue_account_code or "").strip() or None) if free else None),
            list_price=(line.unit_price if c else None), discount_pct=(c["pct"] if c else 0), discount_amount=(c["amt"] if c else 0)))
        lines_total += eff_net
        if line.tax_exempt:
            exempt_total += eff_net
        if free:
            continue
        cogs_total += line.qty * unit_cost
        new_qty = _to_float(item.qty) - line.qty
        item.qty = new_qty
        db.add(StockMove(move_date=inv_date, item_id=item.id, move_type="بيع", reference=f"SINV-{inv.inv_number}",
                         warehouse_id=warehouse_id, qty=-line.qty, unit_cost=unit_cost, balance_after=new_qty))
        wh_id = warehouse_id or item.default_warehouse_id
        if wh_id:
            row = db.query(WarehouseStock).filter(
                WarehouseStock.item_id == item.id, WarehouseStock.warehouse_id == wh_id,
                WarehouseStock.location_id == (location_id or item.default_location_id)).first()
            if row:
                row.quantity = (_to_float(row.quantity) - line.qty) if allow_negative(db) else max(_to_float(row.quantity) - line.qty, 0)
    return lines_total, exempt_total, cogs_total


@si_router.get("", response_model=list[SalesInvoiceOut])
def list_sales_invoices(db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    rows = (
        db.query(SalesInvoice)
        .order_by(SalesInvoice.inv_date.desc(), SalesInvoice.inv_number.desc())
        .all()
    )
    return [_out(r, current_user) for r in rows]


@si_router.get("/price-hints")
def price_hints(item_code: str, customer_code: Optional[str] = None, db: Session = Depends(get_db),
                current_user=Depends(get_current_user)):
    """أدنى سعر بيع + آخر سعر بيع (للعميل وعموماً) للصنف — الأسعار بالوحدة الأساسية."""
    from app.core.permissions import has_permission
    from app.core.security import user_permissions
    item = db.query(Item).filter(Item.code == item_code).first()
    if not item:
        raise HTTPException(404, "الصنف غير موجود")

    def last(cust):
        q = (db.query(SalesInvoiceLine, SalesInvoice)
             .join(SalesInvoice, SalesInvoice.inv_number == SalesInvoiceLine.inv_number)
             .filter(SalesInvoiceLine.item_id == item.id, SalesInvoice.status != "cancelled"))
        if cust:
            q = q.filter(SalesInvoice.customer_code == cust)
        r = q.order_by(SalesInvoice.inv_date.desc(), SalesInvoice.inv_number.desc()).first()
        if not r:
            return None
        l, i = r
        return {"price": float(l.unit_price or 0), "date": str(i.inv_date), "inv_number": i.inv_number, "customer_code": i.customer_code}

    res = {
        "item_code": item.code, "list_price": float(item.price or 0),
        "min_price": float(item.min_price) if item.min_price is not None else None,
        "last_customer": last(customer_code) if customer_code else None,
        "last_any": last(None),
        "profit_visible": False,
    }
    try:
        if _can_profit(current_user):
            res["profit_visible"] = True
            res["avg_cost"] = float(item.avg_cost or 0)
    except Exception:
        pass
    return res


@si_router.post("", response_model=SalesInvoiceOut, status_code=201)
def create_sales_invoice(
    payload: SalesInvoiceIn,
    db: Session = Depends(get_db),
    actor: Optional[str] = Query(None),
    current_user=Depends(get_current_user),
):
    inv = _create_sales_invoice_core(payload, db, actor, current_user)
    from app.routers.purchasing import _audit
    _audit(db, "sales_invoice", inv.inv_number, "created", current_user,
           f"إنشاء فاتورة مبيعات — الإجمالي {float(inv.total or 0):,.2f}" + (f" (من إذن التسليم {inv.delivery_number})" if inv.delivery_number else ""),
           after={"العميل": inv.customer_code, "التاريخ": str(inv.inv_date), "الصافي": float(inv.subtotal or 0),
                  "الضريبة": float(inv.tax_amount or 0), "الإجمالي": float(inv.total or 0), "عدد الأصناف": len(inv.lines or [])},
           links=([{"type": "journal_entry", "ref": str(x)} for x in (inv.journal_entry_id, inv.cogs_journal_entry_id) if x]), fallback_actor=actor)
    db.commit()
    return _out(inv, current_user)


def _create_sales_invoice_core(payload, db, actor=None, user=None):
    customer = db.query(Customer).filter(Customer.code == payload.customer_code, Customer.is_active.is_(True)).first()
    if not customer:
        raise HTTPException(404, "العميل غير موجود أو غير نشط")

    payment_terms_days = payload.payment_terms_days if payload.payment_terms_days is not None else (customer.payment_terms_days or 0)

    # ===== الحالة 1: فاتورة مرتبطة بإذن تسليم سابق (الدورة الكاملة) =====
    if payload.delivery_number:
        delivery = db.query(DeliveryNote).filter(DeliveryNote.dn_number == payload.delivery_number).first()
        if not delivery:
            raise HTTPException(404, "إذن التسليم غير موجود")
        if delivery.customer_code != customer.code:
            raise HTTPException(400, "إذن التسليم لا يخص هذا العميل")
        if delivery.invoice_status == "invoiced":
            raise HTTPException(400, "تم ترحيل فاتورة على إذن التسليم هذا بالفعل")
        if not delivery.lines:
            raise HTTPException(400, "إذن التسليم لا يحتوي على أصناف")

        try:
            invoice = SalesInvoice(
                inv_number=_new_inv_number(db, payload),
                inv_date=payload.inv_date, customer_code=customer.code,
                customer_ref_number=payload.customer_ref_number,
                delivery_number=delivery.dn_number, so_number=delivery.so_number,
                warehouse_id=delivery.warehouse_id, location_id=delivery.location_id,
                payment_terms_days=payment_terms_days, cost_center_code=payload.cost_center_code,
                notes=(payload.notes or delivery.notes or (db.query(SalesOrder.notes).filter(SalesOrder.so_number == delivery.so_number).scalar() if delivery.so_number else None)),
                status="posted", special_cases=_sc_json(payload.special_cases),
                subtotal=0, tax_amount=0, total=0, cogs_total=delivery.cogs_total,
            )
            db.add(invoice)
            db.flush()

            lines_total = 0.0
            for dline in delivery.lines:
                db.add(SalesInvoiceLine(
                    inv_number=invoice.inv_number, item_id=dline.item_id,
                    qty=dline.qty, unit_price=dline.unit_price, unit_cost=dline.unit_cost,
                ))
                lines_total += _to_float(dline.qty) * _to_float(dline.unit_price)
            lines_total += _apply_charges(db, invoice, payload.charges)

            subtotal, tax_amount, total, tax_type = _resolve_invoice_tax(
                db, lines_total, payload.tax_type_code, payload.tax_calc_method
            )
            invoice.subtotal = subtotal
            invoice.tax_amount = tax_amount
            invoice.tax_type_code = tax_type.code if tax_type else None
            total = _finalize_round(db, invoice, total)
            invoice.total = total
            if user is not None and hasattr(user, "role_rel"):
                from app.role_limits import check_limits
                check_limits(db, user, sales_total=float(total or 0))

            _post_sales_invoice_journal(db, invoice, subtotal, tax_amount, total, tax_type, 0, include_cogs_journal=False)
            delivery.invoice_status = "invoiced"
            _apply_advance_on_create(db, invoice, payload)

            db.commit()
            db.refresh(invoice)
            return invoice

        except HTTPException:
            db.rollback()
            raise
        except Exception:
            db.rollback()
            raise

    # ===== الحالة 2: فاتورة مباشرة بلا إذن تسليم (تخصم المخزون فوراً) =====
    if not payload.lines:
        raise HTTPException(400, "يجب إضافة صنف واحد على الأقل للفاتورة")

    prepared_lines = _prep_direct_lines(db, payload.lines)

    try:
        invoice = SalesInvoice(
            inv_number=_new_inv_number(db, payload),
            inv_date=payload.inv_date,
            customer_code=customer.code,
            customer_ref_number=payload.customer_ref_number,
            warehouse_id=payload.warehouse_id,
            location_id=payload.location_id,
            payment_terms_days=payment_terms_days,
            cost_center_code=payload.cost_center_code,
            notes=payload.notes,
            status="posted", special_cases=_sc_json(payload.special_cases),
            subtotal=0, tax_amount=0, total=0, cogs_total=0,
        )
        db.add(invoice)
        db.flush()

        calc, inv_d, disc_total = _calc_discounts(db, prepared_lines, payload.invoice_discount_pct, payload.invoice_discount_amount)
        _check_below_cost(db, prepared_lines, calc)
        invoice.discount_total, invoice.invoice_discount_amount = disc_total, inv_d
        invoice.invoice_discount_pct = payload.invoice_discount_pct or 0
        lines_total, exempt_total, cogs_total = _add_direct_lines(db, invoice, prepared_lines, payload.inv_date, payload.warehouse_id, payload.location_id, calc)
        _gross_est = float(lines_total) + float(disc_total or 0)
        lines_total += _apply_charges(db, invoice, payload.charges)

        subtotal, tax_amount, total, tax_type = _resolve_invoice_tax(
            db, lines_total, payload.tax_type_code, payload.tax_calc_method, exempt_total
        )
        invoice.subtotal = subtotal
        invoice.tax_amount = tax_amount
        invoice.tax_type_code = tax_type.code if tax_type else None
        total = _finalize_round(db, invoice, total)
        invoice.total = total
        _enforce_role_limits(db, user, payload, disc_total, _gross_est, total)
        invoice.cogs_total = round(cogs_total, 2)

        _post_sales_invoice_journal(db, invoice, subtotal, tax_amount, total, tax_type, invoice.cogs_total, include_cogs_journal=True)
        _apply_advance_on_create(db, invoice, payload)

        db.commit()
        db.refresh(invoice)
        return invoice

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


# =========================================================
# تعديل / حذف فاتورة مبيعات (مسموح ما دامت غير مرتبطة بهيئة الزكاة والضريبة)
# =========================================================
_ZATCA_LINKED = {"reported", "cleared", "accepted", "submitted"}


def _guard_invoice_editable(db: Session, inv: SalesInvoice, new_date=None, verb="تعديل"):
    from app.core import accounting_lock as acclock
    from app.models.pos import PosSale
    from app.models.receipts import CustomerReceipt, CustomerReceiptAllocation
    if (inv.zatca_status or "").lower() in _ZATCA_LINKED:
        raise HTTPException(400, f"لا يمكن {verb} الفاتورة لأنها مرتبطة بهيئة الزكاة والضريبة والجمارك")
    if db.query(PosSale.id).filter(PosSale.inv_number == inv.inv_number).first():
        raise HTTPException(400, f"هذه فاتورة نقطة بيع — لا تُعدَّل/تُحذف من هنا")
    if db.query(CustomerReceiptAllocation.id).join(CustomerReceipt, CustomerReceipt.receipt_number == CustomerReceiptAllocation.receipt_number) \
            .filter(CustomerReceiptAllocation.inv_number == inv.inv_number, CustomerReceipt.status != "cancelled").first():
        raise HTTPException(400, f"على هذه الفاتورة سندات قبض — ألغِ السندات أولاً ثم {verb} الفاتورة")
    if db.query(SalesReturn.rt_number).filter(SalesReturn.inv_number == inv.inv_number).first():
        raise HTTPException(400, f"على هذه الفاتورة مرتجعات — لا يمكن {verb}ها")
    lock = acclock.get_lock(db)
    for d in (inv.inv_date, new_date):
        if lock and d and d <= lock:
            raise HTTPException(400, f"الفترة المحاسبية مقفلة حتى {lock} — لا يمكن {verb} فاتورة بتاريخ داخل الفترة المقفلة")


def _restore_invoice_stock(db: Session, inv: SalesInvoice, why: str):
    """يعيد كميات فاتورة مباشرة للمخزون (مع حركة عكسية موثّقة)."""
    for line in inv.lines:
        item = db.query(Item).filter(Item.id == line.item_id).first()
        if not item or item.is_free_text:
            continue
        q = _to_float(line.qty)
        item.qty = _to_float(item.qty) + q
        db.add(StockMove(
            move_date=inv.inv_date, item_id=item.id, move_type=why, reference=f"SINV-{inv.inv_number}",
            warehouse_id=inv.warehouse_id, qty=q, unit_cost=_to_float(line.unit_cost), balance_after=item.qty,
        ))
        wh_id = inv.warehouse_id or item.default_warehouse_id
        if wh_id:
            row = db.query(WarehouseStock).filter(
                WarehouseStock.item_id == item.id, WarehouseStock.warehouse_id == wh_id,
                WarehouseStock.location_id == (inv.location_id or item.default_location_id)).first()
            if row:
                row.quantity = _to_float(row.quantity) + q


def _inv_snapshot(inv: SalesInvoice):
    return {"العميل": inv.customer_code, "التاريخ": str(inv.inv_date), "الصافي": float(inv.subtotal or 0),
            "الضريبة": float(inv.tax_amount or 0), "الإجمالي": float(inv.total or 0), "الخصم": float(inv.discount_total or 0), "عدد الأصناف": len(inv.lines or [])}


@si_router.put("/{inv_number}", response_model=SalesInvoiceOut)
def update_sales_invoice(inv_number: str, payload: SalesInvoiceEditIn, db: Session = Depends(get_db),
                         current_user=Depends(get_current_user)):
    inv = db.query(SalesInvoice).filter(SalesInvoice.inv_number == inv_number).first()
    if not inv:
        raise HTTPException(404, "فاتورة المبيعات غير موجودة")
    if inv.status == "cancelled":
        raise HTTPException(400, "لا يمكن تعديل فاتورة ملغاة")
    _guard_invoice_editable(db, inv, new_date=payload.inv_date, verb="تعديل")
    customer = db.query(Customer).filter(Customer.code == payload.customer_code, Customer.is_active.is_(True)).first()
    if not customer:
        raise HTTPException(404, "العميل غير موجود أو غير نشط")
    before = _inv_snapshot(inv)
    try:
        inv.inv_date = payload.inv_date
        inv.customer_code = customer.code
        inv.customer_ref_number = payload.customer_ref_number
        inv.payment_terms_days = payload.payment_terms_days if payload.payment_terms_days is not None else (customer.payment_terms_days or 0)
        inv.cost_center_code = payload.cost_center_code
        inv.notes = payload.notes
        exempt_total = 0.0
        if inv.delivery_number:
            lines_total = sum(_to_float(x.qty) * _to_float(x.unit_price) for x in inv.lines)
            cogs_total = _to_float(inv.cogs_total)
        else:
            if not payload.lines:
                raise HTTPException(400, "يجب إضافة صنف واحد على الأقل للفاتورة")
            _restore_invoice_stock(db, inv, "عكس تعديل فاتورة مبيعات")
            db.query(SalesInvoiceLine).filter(SalesInvoiceLine.inv_number == inv.inv_number).delete()
            db.flush()
            db.expire(inv, ["lines"])
            inv.warehouse_id = payload.warehouse_id
            inv.location_id = payload.location_id
            prepared = _prep_direct_lines(db, payload.lines)
            calc, inv_d, disc_total = _calc_discounts(db, prepared, payload.invoice_discount_pct, payload.invoice_discount_amount)
            _check_below_cost(db, prepared, calc)
            inv.discount_total, inv.invoice_discount_amount = disc_total, inv_d
            inv.invoice_discount_pct = payload.invoice_discount_pct or 0
            lines_total, exempt_total, cogs_total = _add_direct_lines(db, inv, prepared, payload.inv_date, payload.warehouse_id, payload.location_id, calc)
            _gross_est_u = float(lines_total) + float(disc_total or 0)
            _disc_u = disc_total
            inv.cogs_total = round(cogs_total, 2)
        lines_total += _apply_charges(db, inv, payload.charges)
        subtotal, tax_amount, total, tax_type = _resolve_invoice_tax(db, lines_total, payload.tax_type_code, payload.tax_calc_method, exempt_total)
        total = _finalize_round(db, inv, total)
        inv.subtotal, inv.tax_amount, inv.total = subtotal, tax_amount, total
        if not inv.delivery_number:
            _enforce_role_limits(db, current_user, payload, _disc_u, _gross_est_u, total)
        else:
            from app.role_limits import check_limits
            check_limits(db, current_user, sales_total=float(total or 0))
        if payload.special_cases is not None:
            inv.special_cases = _sc_json(payload.special_cases)
        inv.tax_type_code = tax_type.code if tax_type else None
        _post_sales_invoice_journal(db, inv, subtotal, tax_amount, total, tax_type, inv.cogs_total, include_cogs_journal=not inv.delivery_number)
        db.flush()
        db.expire(inv, ["lines"])
        from app.routers.purchasing import _audit
        after = _inv_snapshot(inv)
        b, a = {k: v for k, v in before.items() if str(v) != str(after.get(k))}, {k: after[k] for k in after if str(before.get(k)) != str(after[k])}
        _audit(db, "sales_invoice", inv.inv_number, "updated", current_user,
               "تعديل فاتورة المبيعات" + (f" — الإجمالي {before['الإجمالي']:,.2f} ← {after['الإجمالي']:,.2f}" if before["الإجمالي"] != after["الإجمالي"] else ""),
               before=b or None, after=a or None,
               links=[{"type": "journal_entry", "ref": str(x)} for x in (inv.journal_entry_id, inv.cogs_journal_entry_id) if x])
        db.commit()
        db.refresh(inv)
        return _out(inv, current_user)
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


@si_router.delete("/{inv_number}")
def delete_sales_invoice(inv_number: str, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    inv = db.query(SalesInvoice).filter(SalesInvoice.inv_number == inv_number).first()
    if not inv:
        raise HTTPException(404, "فاتورة المبيعات غير موجودة")
    _guard_invoice_editable(db, inv, verb="حذف")
    snap = _inv_snapshot(inv)
    snap["الحالة"] = inv.status
    try:
        if inv.delivery_number:
            dn = db.query(DeliveryNote).filter(DeliveryNote.dn_number == inv.delivery_number).first()
            if dn:
                dn.invoice_status = "not_invoiced"
        elif inv.status != "cancelled":
            _restore_invoice_stock(db, inv, "عكس حذف فاتورة مبيعات")
        e1, e2 = inv.journal_entry_id, inv.cogs_journal_entry_id
        inv.journal_entry_id = inv.cogs_journal_entry_id = None
        db.flush()
        _drop_entry(db, e1)
        _drop_entry(db, e2)
        from app.models.models import SalesInvoiceCharge
        db.query(SalesInvoiceCharge).filter(SalesInvoiceCharge.inv_number == inv.inv_number).delete()
        db.query(SalesInvoiceLine).filter(SalesInvoiceLine.inv_number == inv.inv_number).delete()
        db.query(SalesInvoice).filter(SalesInvoice.inv_number == inv.inv_number).delete()
        from app.routers.purchasing import _audit
        _audit(db, "sales_invoice", inv_number, "deleted", current_user, f"حذف فاتورة المبيعات — الإجمالي {snap['الإجمالي']:,.2f}", before=snap)
        db.commit()
        return {"deleted": inv_number}
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


@si_router.post("/split-legacy-journals")
def split_legacy_journals(dry_run: bool = Query(True), db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    """يفصل قيود الفواتير/المرتجعات القديمة (قيد واحد يضم المبيعات والتكلفة) إلى قيدين، ويُظهر الضريبة كسطر مستقل إن كانت مدمجة بالإيراد.
    dry_run=true للمعاينة فقط. القيود تبقى متزنة، والفترات المقفلة تُتخطّى."""
    from app.core import accounting_lock as acclock
    from app.core.permissions import has_permission
    from app.core.security import user_permissions
    if not dry_run and not has_permission(user_permissions(current_user), "sal_invoices", "approve"):
        raise HTTPException(403, "تحتاج صلاحية «اعتماد» في المبيعات لتنفيذ فصل القيود")
    lock = acclock.get_lock(db)
    cogs_code = get_default_account(db, "cogs"); inv_code = get_default_account(db, "inventory")
    res = {"invoices": 0, "returns": 0, "vat_fixed": 0, "skipped_locked": 0, "skipped_no_vat_account": 0, "dry_run": dry_run}

    def cogs_lines(entry_id, kinds):
        ls = db.query(JournalEntryLine).filter(JournalEntryLine.entry_id == entry_id).order_by(JournalEntryLine.line_no).all()
        c = [l for l in ls if l.account_code in (cogs_code, inv_code) and any((l.line_description or "").startswith(k) for k in kinds)]
        return ls, c

    for inv in db.query(SalesInvoice).filter(SalesInvoice.journal_entry_id.isnot(None), SalesInvoice.cogs_journal_entry_id.is_(None)).all():
        e = db.query(JournalEntry).filter(JournalEntry.id == inv.journal_entry_id).first()
        if not e:
            continue
        ls, cl = cogs_lines(e.id, ("تكلفة بضاعة مباعة", "مخزون (خروج"))
        need_vat = _to_float(inv.tax_amount) > 0 and not any(l.tax_type_code and l.account_code not in (get_default_account(db, "sales_revenue"),) for l in ls)
        if not cl and not need_vat:
            continue
        if lock and e.entry_date <= lock:
            res["skipped_locked"] += 1
            continue
        if not dry_run:
            if cl:
                ce = JournalEntry(entry_date=e.entry_date, description=f"قيد تكلفة المبيعات — فاتورة {inv.inv_number}", source_type="sales_invoice_cogs",
                                  source_ref=inv.inv_number, status=e.status, cost_center_code=e.cost_center_code,
                                  total_amount=sum(_to_float(l.debit) for l in cl))
                db.add(ce); db.flush()
                for n, l in enumerate(sorted(cl, key=lambda x: x.line_no), 1):
                    l.entry_id = ce.id; l.line_no = n
                inv.cogs_journal_entry_id = ce.id
                rest = [l for l in ls if l not in cl]
                for n, l in enumerate(rest, 1):
                    l.line_no = n
                e.total_amount = sum(_to_float(l.debit) for l in rest)
        if cl:
            res["invoices"] += 1
        if need_vat:
            tt = db.query(TaxType).filter(TaxType.code == inv.tax_type_code).first()
            rev = [l for l in ls if l.account_code == get_default_account(db, "sales_revenue") and l not in cl]
            try:
                tacc = _out_tax_acct(db, tt) if tt else None
            except HTTPException:
                tacc = None
            if not (tacc and rev):
                res["skipped_no_vat_account"] += 1
            else:
                res["vat_fixed"] += 1
                if not dry_run:
                    r0 = rev[0]
                    r0.credit = round(_to_float(r0.credit) - _to_float(inv.tax_amount), 2)
                    r0.tax_type_code = r0.tax_rate = r0.tax_amount = None
                    mx = max(l.line_no for l in ls if l.entry_id == e.id)
                    db.add(JournalEntryLine(entry_id=e.id, line_no=mx + 1, account_code=tacc.code, debit=0, credit=inv.tax_amount,
                                            line_description=f"ضريبة القيمة المضافة المستحقة — فاتورة {inv.inv_number}",
                                            tax_type_code=tt.code, tax_rate=tt.rate, tax_amount=inv.tax_amount))
    for rt in db.query(SalesReturn).filter(SalesReturn.journal_entry_id.isnot(None), SalesReturn.cogs_journal_entry_id.is_(None)).all():
        e = db.query(JournalEntry).filter(JournalEntry.id == rt.journal_entry_id).first()
        if not e:
            continue
        ls, cl = cogs_lines(e.id, ("إرجاع بضاعة للمخزون", "عكس تكلفة بضاعة مباعة"))
        if not cl:
            continue
        if lock and e.entry_date <= lock:
            res["skipped_locked"] += 1
            continue
        res["returns"] += 1
        if not dry_run:
            ce = JournalEntry(entry_date=e.entry_date, description=f"قيد تكلفة مرتجع مبيعات {rt.rt_number}", source_type="sales_return_cogs",
                              source_ref=rt.rt_number, status=e.status, total_amount=sum(_to_float(l.debit) for l in cl))
            db.add(ce); db.flush()
            for n, l in enumerate(sorted(cl, key=lambda x: x.line_no), 1):
                l.entry_id = ce.id; l.line_no = n
            rt.cogs_journal_entry_id = ce.id
            rest = [l for l in ls if l not in cl]
            for n, l in enumerate(rest, 1):
                l.line_no = n
            e.total_amount = sum(_to_float(l.debit) for l in rest)
    if not dry_run and (res["invoices"] or res["returns"] or res["vat_fixed"]):
        from app.routers.purchasing import _audit
        _audit(db, "sales_settings", "all", "journals_split", current_user,
               f"فصل القيود القديمة: {res['invoices']} فاتورة، {res['returns']} مرتجع، ضريبة مفصولة في {res['vat_fixed']}")
    if not dry_run:
        db.commit()
    return res


@si_router.post("/{inv_number}/cancel", response_model=SalesInvoiceOut)
def cancel_sales_invoice(inv_number: str, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    inv = _cancel_sales_invoice_core(inv_number, db)
    from app.routers.purchasing import _audit
    _audit(db, "sales_invoice", inv.inv_number, "cancelled", current_user,
           f"إلغاء فاتورة المبيعات — أُلغي القيد #{inv.journal_entry_id or '—'}" + ("" if inv.delivery_number else " وأُعيدت الكميات للمخزون"),
           before={"الحالة": "مرحّلة", "الإجمالي": float(inv.total or 0)}, after={"الحالة": "ملغاة"},
           links=([{"type": "journal_entry", "ref": str(x)} for x in (inv.journal_entry_id, inv.cogs_journal_entry_id) if x]))
    db.commit()
    return _out(inv, current_user)


def _cancel_sales_invoice_core(inv_number: str, db: Session):
    """إلغاء فاتورة مبيعات:
    - فاتورة مباشرة (بلا إذن تسليم): تعيد الكمية المباعة للمخزون
      وتُلغي قيدها المزدوج (إيراد + تكلفة بضاعة معاً).
    - فاتورة مرتبطة بإذن تسليم: لا تُعيد أي كمية للمخزون (لم تخصمه
      أصلاً — إذن التسليم هو من فعل ذلك)، فقط تُلغي قيد الإيراد
      الخاص بها وتعيد فتح إذن التسليم ليصبح قابلاً للفوترة من جديد."""
    invoice = db.query(SalesInvoice).filter(SalesInvoice.inv_number == inv_number).first()
    if not invoice:
        raise HTTPException(404, "فاتورة المبيعات غير موجودة")
    if invoice.status == "cancelled":
        raise HTTPException(400, "الفاتورة ملغاة بالفعل")
    from app.models.receipts import CustomerReceipt, CustomerReceiptAllocation
    if db.query(CustomerReceiptAllocation.id).join(CustomerReceipt, CustomerReceipt.receipt_number == CustomerReceiptAllocation.receipt_number) \
            .filter(CustomerReceiptAllocation.inv_number == inv_number, CustomerReceipt.status != "cancelled").first():
        raise HTTPException(400, "على هذه الفاتورة سندات قبض — ألغِ السندات أولاً ثم الفاتورة")

    if invoice.delivery_number:
        delivery = db.query(DeliveryNote).filter(DeliveryNote.dn_number == invoice.delivery_number).first()
        if delivery:
            delivery.invoice_status = "not_invoiced"
    else:
        for line in invoice.lines:
            item = db.query(Item).filter(Item.id == line.item_id).first()
            if item and not item.is_free_text:
                item.qty = _to_float(item.qty) + _to_float(line.qty)
                wh_id = invoice.warehouse_id or item.default_warehouse_id
                if wh_id:
                    row = (
                        db.query(WarehouseStock)
                        .filter(
                            WarehouseStock.item_id == item.id, WarehouseStock.warehouse_id == wh_id,
                            WarehouseStock.location_id == (invoice.location_id or item.default_location_id),
                        )
                        .first()
                    )
                    if row:
                        row.quantity = _to_float(row.quantity) + _to_float(line.qty)

    for _eid in (invoice.journal_entry_id, invoice.cogs_journal_entry_id):
        if _eid:
            entry = db.query(JournalEntry).filter(JournalEntry.id == _eid).first()
            if entry and entry.status == "posted":
                entry.status = "cancelled"

    invoice.status = "cancelled"
    db.commit()
    db.refresh(invoice)
    return invoice


# =========================================================
# SALES RETURN (مرتجع مبيعات) — عكس تناسبي مزدوج (إيراد+ضريبة، وتكلفة بضاعة+مخزون)
# =========================================================
def _post_sales_return_journal(db: Session, sales_return: SalesReturn, subtotal, tax_amount, total, tax_type, cogs_total):
    """يرحّل قيدين منفصلين لمرتجع المبيعات:
    1) قيد المرتجع: مدين إيرادات المبيعات (الصافي) + مدين ضريبة القيمة المضافة المستحقة / دائن حساب العميل.
    2) قيد التكلفة: مدين المخزون / دائن تكلفة البضاعة المباعة — إرجاع البضاعة بتكلفتها الأصلية."""
    revenue_code = get_default_account(db, "sales_revenue")
    revenue_account = db.query(Account).filter(Account.code == revenue_code).first()
    if not revenue_account:
        raise HTTPException(400, f"حساب إيرادات المبيعات ({revenue_code}) غير موجود بدليل الحسابات.")
    cogs_account = inventory_account = None
    if cogs_total:
        cogs_code = get_default_account(db, "cogs")
        cogs_account = db.query(Account).filter(Account.code == cogs_code).first()
        if not cogs_account:
            raise HTTPException(400, f"حساب تكلفة البضاعة المباعة ({cogs_code}) غير موجود بدليل الحسابات.")
        inventory_code = get_default_account(db, "inventory")
        inventory_account = db.query(Account).filter(Account.code == inventory_code).first()
        if not inventory_account:
            raise HTTPException(400, f"حساب المخزون ({inventory_code}) غير موجود بدليل الحسابات.")

    customer = db.query(Customer).filter(Customer.code == sales_return.customer_code).first()
    receivable_account_code = (customer.account_code if customer and customer.account_code else None) or get_default_account(db, "receivable")
    receivable_account = db.query(Account).filter(Account.code == receivable_account_code).first()
    if not receivable_account:
        raise HTTPException(400, f"الحساب المحاسبي المرتبط بالعميل ({receivable_account_code}) غير موجود بدليل الحسابات.")

    tax_account = _out_tax_acct(db, tax_type) if (tax_type and tax_amount) else None

    entry = JournalEntry(
        entry_date=sales_return.rt_date,
        description=f"قيد مرتجع مبيعات {sales_return.rt_number} — العميل {sales_return.customer_code}",
        source_type="sales_return",
        source_ref=sales_return.rt_number,
        status="posted",
        total_amount=total,
    )
    db.add(entry)
    db.flush()

    db.add(JournalEntryLine(
        entry_id=entry.id, line_no=1, account_code=revenue_account.code,
        debit=subtotal, credit=0,
        line_description=f"تخفيض إيرادات — مرتجع {sales_return.rt_number}",
    ))
    line_no = 2
    if tax_account:
        db.add(JournalEntryLine(
            entry_id=entry.id, line_no=line_no, account_code=tax_account.code,
            debit=tax_amount, credit=0,
            line_description=f"عكس ضريبة القيمة المضافة — مرتجع {sales_return.rt_number}",
            tax_type_code=tax_type.code, tax_rate=tax_type.rate, tax_amount=tax_amount,
        ))
        line_no += 1
    db.add(JournalEntryLine(
        entry_id=entry.id, line_no=line_no, account_code=receivable_account.code,
        debit=0, credit=total,
        line_description=f"تخفيض مستحق على العميل {sales_return.customer_code} — مرتجع {sales_return.rt_number}",
    ))
    sales_return.journal_entry_id = entry.id

    if cogs_total:
        centry = JournalEntry(
            entry_date=sales_return.rt_date,
            description=f"قيد تكلفة مرتجع مبيعات {sales_return.rt_number}",
            source_type="sales_return_cogs",
            source_ref=sales_return.rt_number,
            status="posted",
            total_amount=cogs_total,
        )
        db.add(centry)
        db.flush()
        db.add(JournalEntryLine(
            entry_id=centry.id, line_no=1, account_code=inventory_account.code,
            debit=cogs_total, credit=0,
            line_description=f"إرجاع بضاعة للمخزون — مرتجع {sales_return.rt_number}",
        ))
        db.add(JournalEntryLine(
            entry_id=centry.id, line_no=2, account_code=cogs_account.code,
            debit=0, credit=cogs_total,
            line_description=f"عكس تكلفة بضاعة مباعة — مرتجع {sales_return.rt_number}",
        ))
        sales_return.cogs_journal_entry_id = centry.id
    return entry


@sr_router.get("", response_model=list[SalesReturnOut])
def list_sales_returns(db: Session = Depends(get_db)):
    return db.query(SalesReturn).order_by(SalesReturn.rt_date.desc(), SalesReturn.rt_number.desc()).all()


@sr_router.post("", response_model=SalesReturnOut, status_code=201)
def create_sales_return(
    payload: SalesReturnIn,
    db: Session = Depends(get_db),
    actor: Optional[str] = Query(None),
    current_user=Depends(get_current_user),
):
    rt = _create_sales_return_core(payload, db, actor)
    from app.routers.purchasing import _audit
    links = [{"type": "sales_invoice", "ref": rt.inv_number}] + [{"type": "journal_entry", "ref": str(x)} for x in (rt.journal_entry_id, rt.cogs_journal_entry_id) if x]
    _audit(db, "sales_return", rt.rt_number, "created", current_user,
           f"إنشاء مرتجع على الفاتورة {rt.inv_number} — الإجمالي {float(rt.total or 0):,.2f}",
           after={"العميل": rt.customer_code, "التاريخ": str(rt.rt_date), "الصافي": float(rt.subtotal or 0),
                  "الضريبة": float(rt.tax_amount or 0), "الإجمالي": float(rt.total or 0)}, links=links, fallback_actor=actor)
    _audit(db, "sales_invoice", rt.inv_number, "return_created", current_user,
           f"مرتجع {rt.rt_number} بإجمالي {float(rt.total or 0):,.2f}", links=[{"type": "sales_return", "ref": rt.rt_number}], fallback_actor=actor)
    db.commit()
    return rt


def _create_sales_return_core(payload, db, actor=None):
    if not payload.lines:
        raise HTTPException(400, "يجب إضافة صنف واحد على الأقل للمرتجع")

    invoice = db.query(SalesInvoice).filter(SalesInvoice.inv_number == payload.inv_number).first()
    if not invoice:
        raise HTTPException(404, f"فاتورة المبيعات {payload.inv_number} غير موجودة")
    if invoice.status == "cancelled":
        raise HTTPException(400, "لا يمكن إنشاء مرتجع على فاتورة ملغاة")

    prepared_lines = []
    for line in payload.lines:
        if line.qty <= 0:
            raise HTTPException(400, "كمية المرتجع يجب أن تكون أكبر من صفر")
        item = db.query(Item).filter(Item.code == line.item_code, Item.is_active.is_(True)).first()
        if not item:
            raise HTTPException(404, f"الصنف {line.item_code} غير موجود أو غير نشط")
        if item.is_free_text:
            raise HTTPException(400, "البنود الحرة لا تُرجَع بسطر مرتجع — عدّل الفاتورة أو ألغها")

        inv_lines_all = (
            db.query(SalesInvoiceLine)
            .filter(SalesInvoiceLine.inv_number == invoice.inv_number, SalesInvoiceLine.item_id == item.id)
            .all()
        )
        if not inv_lines_all:
            raise HTTPException(400, f"الصنف {line.item_code} غير موجود في فاتورة المبيعات")
        # سطر واحد عادةً؛ وإن تكرر الصنف (وحدات مختلفة) تُجمع الكميات وتُوزَّن الأسعار والتكلفة
        _q = sum(_to_float(x.qty) for x in inv_lines_all) or 1.0
        invoice_line = type("L", (), {
            "qty": sum(_to_float(x.qty) for x in inv_lines_all),
            "unit_price": sum(_to_float(x.qty) * _to_float(x.unit_price) for x in inv_lines_all) / _q,
            "unit_cost": sum(_to_float(x.qty) * _to_float(x.unit_cost) for x in inv_lines_all) / _q,
        })()

        previously_returned = (
            db.query(func.coalesce(func.sum(SalesReturnLine.qty), 0))
            .join(SalesReturn, SalesReturn.rt_number == SalesReturnLine.rt_number)
            .filter(
                SalesReturn.inv_number == invoice.inv_number,
                SalesReturnLine.item_id == item.id,
                SalesReturn.status != "cancelled",
            )
            .scalar()
        )
        invoiced_qty = _to_float(invoice_line.qty)
        in_payload = sum(q for (it_, q, _p, _c) in prepared_lines if it_.id == item.id)
        remaining_returnable = invoiced_qty - _to_float(previously_returned) - in_payload
        if line.qty > remaining_returnable + 1e-9:
            raise HTTPException(
                400,
                f"كمية مرتجع الصنف {line.item_code} أكبر من الكمية المتبقية القابلة للإرجاع ({remaining_returnable})",
            )

        prepared_lines.append((item, line.qty, _to_float(line.unit_price) if getattr(line, 'unit_price', None) else _to_float(invoice_line.unit_price), _to_float(invoice_line.unit_cost)))

    try:
        sales_return = SalesReturn(
            rt_number=_next_document_number(db, SalesReturn, "rt_number", "SRT"),
            rt_date=payload.rt_date, customer_code=invoice.customer_code, inv_number=invoice.inv_number,
            status="posted", subtotal=0, tax_amount=0, total=0, cogs_total=0,
        )
        db.add(sales_return)
        db.flush()

        subtotal = 0.0
        cogs_total = 0.0
        wh_id = invoice.warehouse_id
        for item, qty, unit_price, unit_cost in prepared_lines:
            db.add(SalesReturnLine(
                rt_number=sales_return.rt_number, item_id=item.id,
                qty=qty, unit_price=unit_price, unit_cost=unit_cost,
            ))
            subtotal += qty * unit_price
            cogs_total += qty * unit_cost

            new_qty = _to_float(item.qty) + qty
            item.qty = new_qty
            db.add(StockMove(
                move_date=payload.rt_date, item_id=item.id, move_type="مرتجع مبيعات",
                reference=f"SRT-{sales_return.rt_number}", warehouse_id=wh_id,
                qty=qty, unit_cost=unit_cost, balance_after=new_qty,
            ))
            if wh_id:
                row = (
                    db.query(WarehouseStock)
                    .filter(
                        WarehouseStock.item_id == item.id, WarehouseStock.warehouse_id == wh_id,
                        WarehouseStock.location_id == (invoice.location_id or item.default_location_id),
                    )
                    .first()
                )
                if row:
                    row.quantity = _to_float(row.quantity) + qty

        # نصيب المرتجع التناسبي من ضريبة الفاتورة الأصلية (إن وُجدت)
        tax_type = None
        tax_amount = 0.0
        if invoice.tax_type_code and _to_float(invoice.subtotal) > 0:
            tax_type = db.query(TaxType).filter(TaxType.code == invoice.tax_type_code).first()
            exempt_ids = {x.item_id for x in invoice.lines if getattr(x, "tax_exempt", False)}
            inv_exempt = sum(_to_float(x.qty) * _to_float(x.unit_price) for x in invoice.lines if x.item_id in exempt_ids)
            ret_exempt = sum(q * p for (it_, q, p, _c) in prepared_lines if it_.id in exempt_ids)
            ret_taxable = subtotal - ret_exempt
            inv_taxable_net = _to_float(invoice.subtotal) - inv_exempt
            effective_rate = (_to_float(invoice.tax_amount) / inv_taxable_net) if inv_taxable_net > 0 else 0.0
            inv_gross = sum(_to_float(x.qty) * _to_float(x.unit_price) for x in invoice.lines)
            if abs(inv_gross - _to_float(invoice.total)) < abs(inv_gross - _to_float(invoice.subtotal)):
                # فاتورة بأسعار شاملة الضريبة: أسعار السطور إجمالية، فيُستخرج الصافي والضريبة منها (للبنود الخاضعة فقط)
                net = round(ret_taxable / (1 + effective_rate), 2)
                tax_amount = round(ret_taxable - net, 2)
                subtotal = round(net + ret_exempt, 2)
            else:
                tax_amount = round(ret_taxable * effective_rate, 2)

        total = round(subtotal + tax_amount, 2)
        sales_return.subtotal = round(subtotal, 2)
        sales_return.tax_type_code = tax_type.code if tax_type else None
        sales_return.tax_amount = tax_amount
        sales_return.total = total
        sales_return.cogs_total = round(cogs_total, 2)

        _post_sales_return_journal(db, sales_return, sales_return.subtotal, tax_amount, total, tax_type, sales_return.cogs_total)

        db.commit()
        db.refresh(sales_return)
        return sales_return

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


@sr_router.post("/{rt_number}/cancel", response_model=SalesReturnOut)
def cancel_sales_return(rt_number: str, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    rt = _cancel_sales_return_core(rt_number, db)
    from app.routers.purchasing import _audit
    links = [{"type": "sales_invoice", "ref": rt.inv_number}] + [{"type": "journal_entry", "ref": str(x)} for x in (rt.journal_entry_id, rt.cogs_journal_entry_id) if x]
    _audit(db, "sales_return", rt.rt_number, "cancelled", current_user, "إلغاء المرتجع — خُصمت الكميات من المخزون وأُلغي قيده",
           before={"الحالة": "مرحّل", "الإجمالي": float(rt.total or 0)}, after={"الحالة": "ملغى"}, links=links)
    _audit(db, "sales_invoice", rt.inv_number, "return_cancelled", current_user, f"إلغاء مرتجع {rt.rt_number}",
           links=[{"type": "sales_return", "ref": rt.rt_number}])
    db.commit()
    return rt


def _cancel_sales_return_core(rt_number: str, db: Session):
    """إلغاء مرتجع مبيعات: يخصم الكمية المرتجعة من المخزون مرة أخرى
    (بأمان — تماماً كبيع جديد، لا يخاطر برصيد سالب طالما البضاعة لم
    تُستهلك أو تُبَع بعد)، ويُلغي قيده المزدوج."""
    sales_return = db.query(SalesReturn).filter(SalesReturn.rt_number == rt_number).first()
    if not sales_return:
        raise HTTPException(404, "مرتجع المبيعات غير موجود")
    if sales_return.status == "cancelled":
        raise HTTPException(400, "المرتجع ملغى بالفعل")

    invoice = db.query(SalesInvoice).filter(SalesInvoice.inv_number == sales_return.inv_number).first()
    wh_id = invoice.warehouse_id if invoice else None

    for line in sales_return.lines:
        item = db.query(Item).filter(Item.id == line.item_id).first()
        if item:
            if _to_float(item.qty) < _to_float(line.qty):
                raise HTTPException(
                    400,
                    f"لا يمكن إلغاء المرتجع — الرصيد الحالي للصنف {item.code} أقل من الكمية المطلوب سحبها",
                )
            item.qty = _to_float(item.qty) - _to_float(line.qty)
            if wh_id:
                row = (
                    db.query(WarehouseStock)
                    .filter(
                        WarehouseStock.item_id == item.id, WarehouseStock.warehouse_id == wh_id,
                        WarehouseStock.location_id == (invoice.location_id if invoice else None) or item.default_location_id,
                    )
                    .first()
                )
                if row:
                    row.quantity = max(_to_float(row.quantity) - _to_float(line.qty), 0)

    for _eid in (sales_return.journal_entry_id, sales_return.cogs_journal_entry_id):
        if _eid:
            entry = db.query(JournalEntry).filter(JournalEntry.id == _eid).first()
            if entry and entry.status == "posted":
                entry.status = "cancelled"

    sales_return.status = "cancelled"
    db.commit()
    db.refresh(sales_return)
    return sales_return
