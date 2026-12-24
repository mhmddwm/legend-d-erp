# -*- coding: utf-8 -*-
"""
طرق الدفع + سندات قبض العملاء + كشف حساب العميل + أعمار الديون — الهجرة 050
===========================================================================
• طرق الدفع: جدول قابل للإدارة (نقدي/مدى/تحويل/آجل/محفظة…) كل منها بحساب محاسبي ومزوّد خدمة اختياري.
• سند القبض: يُخصَّص صراحةً على فاتورة أو أكثر (مثل سداد الموردين)، ولا يتجاوز رصيد الفاتورة المتبقي.
  القيد: مدين حساب طريقة الدفع / دائن حساب العميل.
• مبيعات نقاط البيع تُنشئ سندات قبض بنفس الآلية (source = pos) فيتّسق رصيد العميل في كل مكان.
"""
from datetime import date as date_type, timedelta
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.account_defaults import get_default_account
from app.core.security import get_current_user
from app.database import get_db
from app.models.models import (
    Account, AccountSetting, Customer, JournalEntry, JournalEntryLine, SalesInvoice, SalesReturn,
)
from app.models.pos import PosSale
from app.models.receipts import PM_KINDS, CustomerReceipt, CustomerReceiptAllocation, PaymentMethod

pm_router = APIRouter(prefix="/api/payment-methods", tags=["PaymentMethods"])
router = APIRouter(prefix="/api/customer-receipts", tags=["CustomerReceipts"])


def _f(v) -> float:
    return float(v or 0)


def _who(user) -> str:
    return (getattr(user, "full_name", None) or getattr(user, "username", None)
            or getattr(user, "email", None) or str(getattr(user, "id", "")) or "مستخدم النظام")


# ------------------------------------------------------------------ طرق الدفع
def _leaf_asset_accounts(db):
    parents = {p for (p,) in db.query(Account.parent_code).filter(Account.parent_code.isnot(None)).distinct().all()}
    return [a for a in db.query(Account).filter(Account.is_active.is_(True), Account.account_type == "assets").order_by(Account.code).all()
            if a.code not in parents]


def _auto_cash_account(db) -> str:
    for a in _leaf_asset_accounts(db):
        if str(a.code).startswith("111") and any(w in (a.name_ar or "").lower() for w in ("صندوق", "نقد", "خزينة", "cash")):
            return a.code
    return ""


def account_for_method(db, pm: PaymentMethod) -> str:
    """حساب طريقة الدفع: المحدد عليها، وإلا الإعداد القديم لنقاط البيع (توافق)، وإلا تخمين الصندوق للنقدي."""
    if pm.kind == "credit":
        return ""
    if pm.account_code:
        return pm.account_code
    legacy = {"cash": "pos_cash_account", "card": "pos_card_account", "transfer": "pos_transfer_account"}.get(pm.kind)
    if legacy:
        row = db.query(AccountSetting).filter(AccountSetting.key == legacy).first()
        if row and (row.value or "").strip():
            return row.value.strip()
    return _auto_cash_account(db) if pm.kind == "cash" else ""


def method_out(db, pm: PaymentMethod) -> dict:
    acc = account_for_method(db, pm)
    a = db.query(Account).filter(Account.code == acc).first() if acc else None
    return {"code": pm.code, "name": pm.name, "kind": pm.kind, "kind_label": PM_KINDS.get(pm.kind, pm.kind),
            "account_code": pm.account_code, "effective_account": acc, "account_name": a.name_ar if a else None,
            "provider": pm.provider, "provider_config": pm.provider_config, "requires_reference": bool(pm.requires_reference),
            "fee_percent": _f(pm.fee_percent), "is_active": bool(pm.is_active), "is_system": bool(pm.is_system),
            "sort_order": pm.sort_order, "ready": pm.kind == "credit" or bool(acc)}


class PaymentMethodIn(BaseModel):
    code: Optional[str] = None
    name: str
    kind: str = "other"
    account_code: Optional[str] = None
    provider: Optional[str] = "manual"
    provider_config: Optional[Dict] = None
    requires_reference: bool = False
    fee_percent: float = Field(0, ge=0, le=100)
    is_active: bool = True
    sort_order: int = 100


def _validate_pm(db, body: PaymentMethodIn):
    if not (body.name or "").strip():
        raise HTTPException(400, "اسم طريقة الدفع مطلوب")
    if body.kind not in PM_KINDS:
        raise HTTPException(400, "نوع طريقة الدفع غير صحيح")
    if body.kind == "credit" and body.account_code:
        raise HTTPException(400, "الدفع الآجل لا يرتبط بحساب (يُسجَّل على حساب العميل)")
    if body.account_code and not db.query(Account).filter(Account.code == body.account_code).first():
        raise HTTPException(400, f"الحساب {body.account_code} غير موجود")


@pm_router.get("")
def list_methods(db: Session = Depends(get_db)):
    return {"kinds": PM_KINDS, "accounts": [{"code": a.code, "name": a.name_ar} for a in _leaf_asset_accounts(db)],
            "methods": [method_out(db, p) for p in db.query(PaymentMethod).order_by(PaymentMethod.sort_order, PaymentMethod.code).all()]}


@pm_router.post("", status_code=201)
def create_method(body: PaymentMethodIn, db: Session = Depends(get_db)):
    _validate_pm(db, body)
    code = (body.code or "").strip().upper()
    if not code:
        n = db.query(func.count(PaymentMethod.code)).scalar() or 0
        code = f"PM{n + 1:03d}"
        while db.query(PaymentMethod).filter(PaymentMethod.code == code).first():
            n += 1
            code = f"PM{n + 1:03d}"
    if len(code) > 20 or not code.replace("_", "").replace("-", "").isalnum():
        raise HTTPException(400, "كود طريقة الدفع: حروف إنجليزية وأرقام (حتى 20 خانة)")
    if db.query(PaymentMethod).filter(PaymentMethod.code == code).first():
        raise HTTPException(400, "كود طريقة الدفع مستخدم من قبل")
    pm = PaymentMethod(code=code, name=body.name.strip(), kind=body.kind, account_code=body.account_code or None,
                       provider=body.provider, provider_config=body.provider_config, requires_reference=body.requires_reference,
                       fee_percent=body.fee_percent, is_active=body.is_active, sort_order=body.sort_order)
    db.add(pm)
    db.commit()
    return method_out(db, pm)


@pm_router.put("/{code}")
def update_method(code: str, body: PaymentMethodIn, db: Session = Depends(get_db)):
    pm = db.query(PaymentMethod).filter(PaymentMethod.code == code).first()
    if not pm:
        raise HTTPException(404, "طريقة الدفع غير موجودة")
    _validate_pm(db, body)
    if pm.is_system and (body.kind != pm.kind or not body.is_active):
        raise HTTPException(400, "طريقة دفع أساسية: لا يمكن تغيير نوعها أو تعطيلها")
    pm.name, pm.kind, pm.account_code = body.name.strip(), body.kind, body.account_code or None
    pm.provider, pm.provider_config, pm.requires_reference = body.provider, body.provider_config, body.requires_reference
    pm.fee_percent, pm.is_active, pm.sort_order = body.fee_percent, body.is_active, body.sort_order
    db.commit()
    return method_out(db, pm)


@pm_router.delete("/{code}", status_code=204)
def delete_method(code: str, db: Session = Depends(get_db)):
    pm = db.query(PaymentMethod).filter(PaymentMethod.code == code).first()
    if not pm:
        raise HTTPException(404, "طريقة الدفع غير موجودة")
    if pm.is_system:
        raise HTTPException(400, "طريقة دفع أساسية: لا يمكن حذفها")
    if db.query(CustomerReceipt).filter(CustomerReceipt.method_code == code).first():
        raise HTTPException(400, "لا يمكن حذف طريقة دفع استُخدمت في سندات — عطّلها بدلاً من ذلك")
    db.delete(pm)
    db.commit()


# ------------------------------------------------------------------ أرصدة الفواتير
def invoice_paid(db, inv_number: str) -> float:
    """ما قُبض فعلاً على الفاتورة: تخصيصات السندات غير الملغاة، أو (توافق v47) إجمالي فاتورة نقاط بيع قديمة بلا سندات."""
    paid = _f(db.query(func.coalesce(func.sum(CustomerReceiptAllocation.amount), 0))
              .join(CustomerReceipt, CustomerReceipt.receipt_number == CustomerReceiptAllocation.receipt_number)
              .filter(CustomerReceiptAllocation.inv_number == inv_number, CustomerReceipt.status != "cancelled").scalar())
    if paid == 0:
        has_alloc = db.query(CustomerReceiptAllocation.id).filter(CustomerReceiptAllocation.inv_number == inv_number).first()
        if not has_alloc:
            legacy = db.query(PosSale).filter(PosSale.inv_number == inv_number, PosSale.status == "completed",
                                              PosSale.receipt_entry_id.isnot(None)).first()
            if legacy:
                return _f(legacy.total)
    return paid


def invoice_returned(db, inv_number: str) -> float:
    return _f(db.query(func.coalesce(func.sum(SalesReturn.total), 0))
              .filter(SalesReturn.inv_number == inv_number, SalesReturn.status != "cancelled").scalar())


def inv_due(inv) -> float:
    """المستحق على العميل = إجمالي الفاتورة + الرسوم خارج الفاتورة (v108)."""
    return _f(inv.total) + _f(getattr(inv, "outside_charges_total", 0))


def invoice_outstanding(db, inv: SalesInvoice) -> float:
    return round(inv_due(inv) - invoice_returned(db, inv.inv_number) - invoice_paid(db, inv.inv_number), 2)


OPENING = "OPENING"      # تخصيص «الرصيد الافتتاحي» في سندات القبض


def opening_applied(db, customer_code: str) -> float:
    return round(_f(db.query(func.coalesce(func.sum(CustomerReceipt.opening_amount), 0))
                    .filter(CustomerReceipt.customer_code == customer_code, CustomerReceipt.status != "cancelled").scalar()), 2)


def opening_outstanding(db, c, applied=None) -> float:
    """المتبقي من الرصيد الافتتاحي المستحق على العميل (الرصيد الدائن لا يُسدَّد بسند قبض)."""
    ob = round(_f(c.opening_balance), 2)
    if ob <= 0:
        return 0.0
    return max(round(ob - (opening_applied(db, c.code) if applied is None else applied), 2), 0.0)


def _opening_due(c):
    return (c.opening_date or date_type.today()) + timedelta(days=c.payment_terms_days or 0)


def opening_row(db, c) -> Optional[dict]:
    out = opening_outstanding(db, c)
    if out <= 0.01:
        return None
    due = _opening_due(c)
    return {"inv_number": OPENING, "is_opening": True, "inv_date": (c.opening_date or date_type.today()).isoformat(), "due_date": due.isoformat(),
            "customer_code": c.code, "customer_name": c.name, "total": _f(c.opening_balance), "returned": 0.0,
            "paid": round(_f(c.opening_balance) - out, 2), "outstanding": out, "days_overdue": max((date_type.today() - due).days, 0)}


def customer_receipts_total(db, customer_code: str) -> float:
    """مجموع ما قُبض من العميل (سندات غير ملغاة + فواتير نقاط بيع قديمة) — يُطرح من رصيده."""
    rec = _f(db.query(func.coalesce(func.sum(CustomerReceipt.amount), 0))
             .filter(CustomerReceipt.customer_code == customer_code, CustomerReceipt.status != "cancelled").scalar())
    legacy = 0.0
    for s in db.query(PosSale).filter(PosSale.customer_code == customer_code, PosSale.status == "completed",
                                      PosSale.receipt_entry_id.isnot(None)).all():
        if not db.query(CustomerReceiptAllocation.id).filter(CustomerReceiptAllocation.inv_number == s.inv_number).first():
            legacy += _f(s.total)
    return round(rec + legacy, 2)


# ------------------------------------------------------------------ إنشاء السندات
def _next_receipt_no(db) -> str:
    last = db.query(CustomerReceipt.receipt_number).filter(CustomerReceipt.receipt_number.like("RCPT-%")) \
        .order_by(CustomerReceipt.receipt_number.desc()).first()
    seq = int(last[0].split("-")[-1]) + 1 if last and last[0].split("-")[-1].isdigit() else 1
    return f"RCPT-{seq:06d}"


def create_receipt(db, *, customer_code, method_code, allocations, receipt_date=None, reference=None, notes=None,
                   source="manual", pos_session_id=None, created_by=None, commit=True) -> CustomerReceipt:
    """ينشئ سند قبض ويرحّل قيده. allocations = [(inv_number, amount)]. يرفع HTTPException عند أي مخالفة."""
    customer = db.query(Customer).filter(Customer.code == customer_code, Customer.is_active.is_(True)).first()
    if not customer:
        raise HTTPException(404, "العميل غير موجود أو غير نشط")
    pm = db.query(PaymentMethod).filter(PaymentMethod.code == method_code, PaymentMethod.is_active.is_(True)).first()
    if not pm:
        raise HTTPException(404, f"طريقة الدفع {method_code} غير موجودة أو غير مفعّلة")
    if pm.kind == "credit":
        raise HTTPException(400, "الدفع الآجل لا يُسجَّل بسند قبض")
    acc_code = account_for_method(db, pm)
    if not acc_code or not db.query(Account).filter(Account.code == acc_code).first():
        raise HTTPException(400, f"حدّد حساب طريقة الدفع «{pm.name}» من شاشة طرق الدفع")
    if pm.requires_reference and not (reference or "").strip():
        raise HTTPException(400, f"طريقة الدفع «{pm.name}» تتطلب رقم مرجع/عملية")
    if not allocations:
        raise HTTPException(400, "يجب تخصيص السند على فاتورة واحدة على الأقل")

    total, checked, opening_amt = 0.0, [], 0.0
    for inv_no, amt in allocations:
        amt = round(float(amt), 2)
        if amt <= 0:
            raise HTTPException(400, "مبلغ التخصيص يجب أن يكون أكبر من صفر")
        if inv_no == OPENING:
            out = opening_outstanding(db, customer)
            if amt > out + 0.01:
                raise HTTPException(400, f"مبلغ التخصيص للرصيد الافتتاحي ({amt:,.2f}) أكبر من المتبقي منه ({out:,.2f})")
            opening_amt += amt
            total += amt
            continue
        inv = db.query(SalesInvoice).filter(SalesInvoice.inv_number == inv_no).first()
        if not inv:
            raise HTTPException(404, f"الفاتورة {inv_no} غير موجودة")
        if inv.customer_code != customer.code:
            raise HTTPException(400, f"الفاتورة {inv_no} لا تخص العميل المحدد")
        if inv.status == "cancelled":
            raise HTTPException(400, f"لا يمكن القبض على فاتورة ملغاة ({inv_no})")
        out = invoice_outstanding(db, inv)
        if amt > out + 0.01:
            raise HTTPException(400, f"مبلغ التخصيص للفاتورة {inv_no} ({amt:,.2f}) أكبر من رصيدها المتبقي ({out:,.2f})")
        checked.append((inv_no, amt))
        total += amt
    total = round(total, 2)

    recv_code = customer.account_code or get_default_account(db, "receivable")
    if not db.query(Account).filter(Account.code == recv_code).first():
        raise HTTPException(400, f"حساب العميل ({recv_code}) غير موجود بدليل الحسابات")

    rdate = receipt_date or date_type.today()
    r = CustomerReceipt(receipt_number=_next_receipt_no(db), receipt_date=rdate, customer_code=customer.code, method_code=pm.code,
                        account_code=acc_code, amount=total, opening_amount=round(opening_amt, 2), reference=reference, notes=notes,
                        source=source, pos_session_id=pos_session_id, created_by=created_by, status="posted")
    db.add(r)
    db.flush()
    for inv_no, amt in checked:
        db.add(CustomerReceiptAllocation(receipt_number=r.receipt_number, inv_number=inv_no, amount=amt))
    e = JournalEntry(entry_date=rdate, description=f"قبض من العميل {customer.code} — {r.receipt_number} ({pm.name})",
                     source_type="customer_receipt", source_ref=r.receipt_number, status="posted", total_amount=total)
    db.add(e)
    db.flush()
    db.add(JournalEntryLine(entry_id=e.id, line_no=1, account_code=acc_code, debit=total, credit=0,
                            line_description=f"{pm.name} — {r.receipt_number}"))
    db.add(JournalEntryLine(entry_id=e.id, line_no=2, account_code=recv_code, debit=0, credit=total,
                            line_description=f"تسوية ذمة العميل {customer.code} — {r.receipt_number}"))
    r.journal_entry_id = e.id
    if commit:
        db.commit()
        db.refresh(r)
    return r


def create_refund(db, *, customer_code, method_code, inv_number, amount, reference=None, notes=None,
                  pos_session_id=None, created_by=None, commit=True) -> CustomerReceipt:
    """صرف مبلغ للعميل (استرداد مرتجع): سند بمبلغ سالب يعكس القبض — مدين حساب العملاء / دائن حساب الطريقة."""
    customer = db.query(Customer).filter(Customer.code == customer_code).first()
    if not customer:
        raise HTTPException(404, "العميل غير موجود")
    pm = db.query(PaymentMethod).filter(PaymentMethod.code == method_code, PaymentMethod.is_active.is_(True)).first()
    if not pm or pm.kind == "credit":
        raise HTTPException(400, "طريقة استرداد غير صالحة")
    acc_code = account_for_method(db, pm)
    if not acc_code or not db.query(Account).filter(Account.code == acc_code).first():
        raise HTTPException(400, f"حدّد حساب طريقة الدفع «{pm.name}» من شاشة طرق الدفع")
    if pm.requires_reference and not (reference or "").strip():
        raise HTTPException(400, f"طريقة الدفع «{pm.name}» تتطلب رقم مرجع/عملية")
    amount = round(float(amount), 2)
    if amount <= 0:
        raise HTTPException(400, "مبلغ الاسترداد يجب أن يكون أكبر من صفر")
    recv_code = customer.account_code or get_default_account(db, "receivable")
    rdate = date_type.today()
    r = CustomerReceipt(receipt_number=_next_receipt_no(db), receipt_date=rdate, customer_code=customer.code, method_code=pm.code,
                        account_code=acc_code, amount=-amount, reference=reference, notes=notes, source="pos_refund",
                        pos_session_id=pos_session_id, created_by=created_by, status="posted")
    db.add(r)
    db.flush()
    db.add(CustomerReceiptAllocation(receipt_number=r.receipt_number, inv_number=inv_number, amount=-amount))
    e = JournalEntry(entry_date=rdate, description=f"استرداد للعميل {customer.code} — {r.receipt_number} ({pm.name})",
                     source_type="customer_receipt", source_ref=r.receipt_number, status="posted", total_amount=amount)
    db.add(e)
    db.flush()
    db.add(JournalEntryLine(entry_id=e.id, line_no=1, account_code=recv_code, debit=amount, credit=0,
                            line_description=f"استرداد للعميل {customer.code} — {r.receipt_number}"))
    db.add(JournalEntryLine(entry_id=e.id, line_no=2, account_code=acc_code, debit=0, credit=amount,
                            line_description=f"{pm.name} — {r.receipt_number}"))
    r.journal_entry_id = e.id
    if commit:
        db.commit()
        db.refresh(r)
    return r


def receipt_out(db, r: CustomerReceipt) -> dict:
    c = db.query(Customer).filter(Customer.code == r.customer_code).first()
    pm = db.query(PaymentMethod).filter(PaymentMethod.code == r.method_code).first()
    return {"receipt_number": r.receipt_number, "receipt_date": r.receipt_date.isoformat(), "customer_code": r.customer_code,
            "customer_name": c.name if c else "", "method_code": r.method_code, "method_name": pm.name if pm else r.method_code,
            "amount": _f(r.amount), "reference": r.reference, "notes": r.notes, "source": r.source, "status": r.status,
            "created_by": r.created_by, "allocations": ([{"inv_number": OPENING, "amount": _f(r.opening_amount)}] if _f(r.opening_amount) else []) +
            [{"inv_number": a.inv_number, "amount": _f(a.amount)} for a in r.allocations]}


class AllocIn(BaseModel):
    inv_number: str
    amount: float = Field(gt=0)


class ReceiptIn(BaseModel):
    receipt_date: Optional[date_type] = None
    customer_code: str
    method_code: str
    reference: Optional[str] = None
    notes: Optional[str] = None
    allocations: List[AllocIn]


@router.get("")
def list_receipts(customer_code: Optional[str] = None, source: Optional[str] = None, limit: int = Query(200, le=1000),
                  db: Session = Depends(get_db)):
    q = db.query(CustomerReceipt)
    if customer_code:
        q = q.filter(CustomerReceipt.customer_code == customer_code)
    if source:
        q = q.filter(CustomerReceipt.source == source)
    return [receipt_out(db, r) for r in q.order_by(CustomerReceipt.receipt_date.desc(), CustomerReceipt.receipt_number.desc()).limit(limit).all()]


@router.post("", status_code=201)
def post_receipt(body: ReceiptIn, db: Session = Depends(get_db), user=Depends(get_current_user)):
    try:
        r = create_receipt(db, customer_code=body.customer_code, method_code=body.method_code,
                           allocations=[(a.inv_number, a.amount) for a in body.allocations], receipt_date=body.receipt_date,
                           reference=body.reference, notes=body.notes, created_by=_who(user))
        return receipt_out(db, r)
    except HTTPException:
        db.rollback()
        raise


@router.post("/{number}/cancel")
def cancel_receipt(number: str, db: Session = Depends(get_db)):
    r = db.query(CustomerReceipt).filter(CustomerReceipt.receipt_number == number).first()
    if not r:
        raise HTTPException(404, "السند غير موجود")
    if r.status == "cancelled":
        raise HTTPException(400, "السند ملغى بالفعل")
    if r.source in ("pos", "pos_settle", "pos_refund"):
        raise HTTPException(400, "سند ناتج عن بيع من نقاط البيع — يُعكس بإرجاع/إلغاء البيع وليس بإلغاء السند")
    if r.kind == "advance" and r.allocations:
        raise HTTPException(400, "على هذه الدفعة المقدمة تسويات — ألغِ التسويات أولاً")
    if r.journal_entry_id:
        e = db.query(JournalEntry).filter(JournalEntry.id == r.journal_entry_id).first()
        if e and e.status == "posted":
            e.status = "cancelled"
    r.status = "cancelled"
    db.commit()
    return receipt_out(db, r)


# ------------------------------------------------------------------ كشف الحساب والفواتير المفتوحة والأعمار
def open_invoices(db, customer_code: str) -> list:
    out = []
    cust = db.query(Customer).filter(Customer.code == customer_code).first()
    orow = opening_row(db, cust) if cust else None
    if orow:
        out.append(orow)
    for inv in db.query(SalesInvoice).filter(SalesInvoice.customer_code == customer_code, SalesInvoice.status == "posted") \
            .order_by(SalesInvoice.inv_date, SalesInvoice.inv_number).all():
        ret, paid = invoice_returned(db, inv.inv_number), invoice_paid(db, inv.inv_number)
        outstanding = round(inv_due(inv) - ret - paid, 2)
        if outstanding > 0.01:
            out.append({"inv_number": inv.inv_number, "inv_date": inv.inv_date.isoformat(), "due_date": inv.due_date.isoformat(),
                        "total": inv_due(inv), "returned": ret, "paid": paid, "outstanding": outstanding,
                        "days_overdue": max((date_type.today() - inv.due_date).days, 0)})
    return out


@router.get("/open-invoices/{customer_code}")
def customer_open_invoices(customer_code: str, db: Session = Depends(get_db)):
    if not db.query(Customer).filter(Customer.code == customer_code).first():
        raise HTTPException(404, "العميل غير موجود")
    return open_invoices(db, customer_code)


@router.get("/open-invoices")
def search_open_invoices(q: str = "", limit: int = Query(50, le=200), db: Session = Depends(get_db)):
    """بحث عن فواتير مفتوحة (آجلة) بالرقم أو اسم/كود العميل — لسداد الفواتير الآجلة من نقاط البيع."""
    q = (q or "").strip().lower()
    out = []
    for c in db.query(Customer).filter(Customer.is_active.is_(True), Customer.opening_balance > 0).all():
        hay = f"opening افتتاحي {c.code} {c.name} {c.phone or ''}".lower()
        row = opening_row(db, c)
        if row and (not q or q in hay):
            out.append(row)
    for inv in db.query(SalesInvoice).filter(SalesInvoice.status == "posted").order_by(SalesInvoice.inv_date.desc(), SalesInvoice.inv_number.desc()).all():
        c = db.query(Customer).filter(Customer.code == inv.customer_code).first()
        hay = f"{inv.inv_number} {inv.customer_code} {c.name if c else ''} {c.phone if c and c.phone else ''}".lower()
        if q and q not in hay:
            continue
        outstanding = invoice_outstanding(db, inv)
        if outstanding <= 0.01:
            continue
        out.append({"inv_number": inv.inv_number, "inv_date": inv.inv_date.isoformat(), "due_date": inv.due_date.isoformat(),
                    "customer_code": inv.customer_code, "customer_name": c.name if c else "", "total": inv_due(inv),
                    "outstanding": outstanding, "days_overdue": max((date_type.today() - inv.due_date).days, 0)})
        if len(out) >= limit:
            break
    return out


@router.get("/statement/{customer_code}")
def customer_statement(customer_code: str, db: Session = Depends(get_db)):
    """كشف حساب العميل: فواتير (مدين) ← مرتجعات وسندات قبض (دائن) برصيد جارٍ."""
    c = db.query(Customer).filter(Customer.code == customer_code).first()
    if not c:
        raise HTTPException(404, "العميل غير موجود")
    mv = []
    ob = round(_f(c.opening_balance), 2)
    if ob:
        mv.append({"date": c.opening_date or date_type(2000, 1, 1), "doc_type": "opening", "doc_number": OPENING,
                   "description": "رصيد افتتاحي", "debit": ob if ob > 0 else 0.0, "credit": -ob if ob < 0 else 0.0})
    for inv in db.query(SalesInvoice).filter(SalesInvoice.customer_code == customer_code, SalesInvoice.status == "posted").all():
        mv.append({"date": inv.inv_date, "doc_type": "sales_invoice", "doc_number": inv.inv_number,
                   "description": f"فاتورة مبيعات {inv.inv_number}" + (f" (تشمل رسوماً خارج الفاتورة {_f(inv.outside_charges_total):,.2f})" if _f(inv.outside_charges_total) else ""), "debit": inv_due(inv), "credit": 0.0})
    for rt in db.query(SalesReturn).filter(SalesReturn.customer_code == customer_code, SalesReturn.status != "cancelled").all():
        mv.append({"date": rt.rt_date, "doc_type": "sales_return", "doc_number": rt.rt_number,
                   "description": f"مرتجع مبيعات {rt.rt_number} (على فاتورة {rt.inv_number})", "debit": 0.0, "credit": _f(rt.total)})
    for r in db.query(CustomerReceipt).filter(CustomerReceipt.customer_code == customer_code, CustomerReceipt.status != "cancelled").all():
        pm = db.query(PaymentMethod).filter(PaymentMethod.code == r.method_code).first()
        al = "، ".join(([f"رصيد افتتاحي ({_f(r.opening_amount):,.2f})"] if _f(r.opening_amount) else []) +
                       [f"{a.inv_number} ({_f(a.amount):,.2f})" for a in r.allocations])
        mv.append({"date": r.receipt_date, "doc_type": "customer_receipt", "doc_number": r.receipt_number,
                   "description": f"قبض {r.receipt_number} — {pm.name if pm else r.method_code}" + (f" — {al}" if al else ""),
                   "debit": 0.0, "credit": _f(r.amount)})
    for s in db.query(PosSale).filter(PosSale.customer_code == customer_code, PosSale.status == "completed",
                                      PosSale.receipt_entry_id.isnot(None)).all():       # توافق v47
        if not db.query(CustomerReceiptAllocation.id).filter(CustomerReceiptAllocation.inv_number == s.inv_number).first():
            mv.append({"date": s.sale_date, "doc_type": "customer_receipt", "doc_number": s.sale_no,
                       "description": f"قبض نقاط البيع {s.sale_no}", "debit": 0.0, "credit": _f(s.total)})
    mv.sort(key=lambda m: (m["date"], 0 if m["debit"] else 1, m["doc_number"]))
    run, entries = 0.0, []
    for m in mv:
        run = round(run + m["debit"] - m["credit"], 2)
        entries.append({**m, "date": m["date"].isoformat(), "balance": run})
    return {"customer_code": c.code, "customer_name": c.name, "phone": c.phone, "payment_terms_days": c.payment_terms_days or 0,
            "closing_balance": run, "total_debit": round(sum(m["debit"] for m in mv), 2), "total_credit": round(sum(m["credit"] for m in mv), 2),
            "entries": entries, "open_invoices": open_invoices(db, customer_code)}


@router.get("/aging")
def aging_report(db: Session = Depends(get_db)):
    """أعمار الديون: متبقي كل فاتورة مفتوحة موزعاً حسب تأخرها عن تاريخ الاستحقاق."""
    buckets = [("current", "غير مستحق"), ("d30", "1–30 يوماً"), ("d60", "31–60"), ("d90", "61–90"), ("d90p", "أكثر من 90")]
    rows = {}
    for c in db.query(Customer).filter(Customer.opening_balance > 0).all():
        row = opening_row(db, c)
        if row:
            late = row["days_overdue"]
            b = "current" if late <= 0 else "d30" if late <= 30 else "d60" if late <= 60 else "d90" if late <= 90 else "d90p"
            r = rows.setdefault(c.code, {k: 0.0 for k, _ in buckets} | {"total": 0.0, "invoices": 0})
            r[b] += row["outstanding"]
            r["total"] += row["outstanding"]
            r["invoices"] += 1
    for inv in db.query(SalesInvoice).filter(SalesInvoice.status == "posted").all():
        out = invoice_outstanding(db, inv)
        if out <= 0.01:
            continue
        late = (date_type.today() - inv.due_date).days
        b = "current" if late <= 0 else "d30" if late <= 30 else "d60" if late <= 60 else "d90" if late <= 90 else "d90p"
        r = rows.setdefault(inv.customer_code, {k: 0.0 for k, _ in buckets} | {"total": 0.0, "invoices": 0})
        r[b] += out
        r["total"] += out
        r["invoices"] += 1
    names = {c.code: c.name for c in db.query(Customer).filter(Customer.code.in_(list(rows) or [""])).all()}
    data = [{"customer_code": k, "customer_name": names.get(k, ""), **{kk: round(vv, 2) if isinstance(vv, float) else vv for kk, vv in v.items()}}
            for k, v in rows.items()]
    data.sort(key=lambda r: -r["total"])
    totals = {k: round(sum(r[k] for r in data), 2) for k, _ in buckets} | {"total": round(sum(r["total"] for r in data), 2)}
    return {"buckets": [{"key": k, "label": l} for k, l in buckets], "rows": data, "totals": totals}


# ------------------------------------------------------------------ الدفعات المقدمة (العربون)
def advances_account(db) -> str:
    """حساب «دفعات مقدمة من العملاء»: المضبوط في إعدادات الحسابات، وإلا حساب موجود بالاسم، وإلا يُنشأ حساب التزام جديد."""
    code = get_default_account(db, "customer_advances")
    if code and db.query(Account).filter(Account.code == code, Account.is_active.is_(True)).first():
        return code
    acc = db.query(Account).filter(Account.account_type == "liabilities", Account.is_active.is_(True),
                                   Account.name_ar.like("%دفعات مقدمة من العملاء%")).first() \
        or db.query(Account).filter(Account.account_type == "liabilities", Account.is_active.is_(True), Account.name_ar.like("%عربون%")).first()
    if acc:
        return acc.code
    for n in range(2150, 2200):
        if not db.query(Account).filter(Account.code == str(n)).first():
            db.add(Account(code=str(n), name_ar="دفعات مقدمة من العملاء", name_en="Customer Advances", account_type="liabilities",
                           nature="دائن", opening_balance=0, is_active=True, is_system=False))
            db.flush()
            return str(n)
    raise HTTPException(400, "تعذّر إنشاء حساب الدفعات المقدمة — عرّفه من إعدادات الحسابات")


def advance_applied(db, receipt_number: str) -> float:
    return round(_f(db.query(func.coalesce(func.sum(CustomerReceiptAllocation.amount), 0))
                    .filter(CustomerReceiptAllocation.receipt_number == receipt_number).scalar()), 2)


def advance_out(db, r: CustomerReceipt) -> dict:
    d = receipt_out(db, r)
    ap = advance_applied(db, r.receipt_number)
    d.update({"kind": r.kind, "applied": ap, "remaining": round(_f(r.amount) - ap, 2) if r.status != "cancelled" else 0.0,
              "applications": [{"id": a.id, "inv_number": a.inv_number, "amount": _f(a.amount)} for a in r.allocations]})
    return d


class AdvanceIn(BaseModel):
    receipt_date: Optional[date_type] = None
    customer_code: str
    method_code: str
    amount: float = Field(gt=0)
    reference: Optional[str] = None
    notes: Optional[str] = None


class ApplyIn(BaseModel):
    receipt_number: str
    inv_number: str
    amount: float = Field(gt=0)


def create_advance(db, *, customer_code, method_code, amount, receipt_date=None, reference=None, notes=None, created_by=None, commit=True):
    customer = db.query(Customer).filter(Customer.code == customer_code, Customer.is_active.is_(True)).first()
    if not customer:
        raise HTTPException(404, "العميل غير موجود أو غير نشط")
    pm = db.query(PaymentMethod).filter(PaymentMethod.code == method_code, PaymentMethod.is_active.is_(True)).first()
    if not pm:
        raise HTTPException(404, f"طريقة الدفع {method_code} غير موجودة أو غير مفعّلة")
    if pm.kind == "credit":
        raise HTTPException(400, "الدفع الآجل لا يُسجَّل كدفعة مقدمة")
    acc_code = account_for_method(db, pm)
    if not acc_code or not db.query(Account).filter(Account.code == acc_code).first():
        raise HTTPException(400, f"حدّد حساب طريقة الدفع «{pm.name}» من شاشة طرق الدفع")
    if pm.requires_reference and not (reference or "").strip():
        raise HTTPException(400, f"طريقة الدفع «{pm.name}» تتطلب رقم مرجع/عملية")
    amount = round(float(amount), 2)
    adv = advances_account(db)
    rdate = receipt_date or date_type.today()
    r = CustomerReceipt(receipt_number=_next_receipt_no(db), receipt_date=rdate, customer_code=customer.code, method_code=pm.code,
                        account_code=acc_code, amount=amount, opening_amount=0, reference=reference, notes=notes,
                        source="manual", created_by=created_by, status="posted", kind="advance")
    db.add(r)
    db.flush()
    e = JournalEntry(entry_date=rdate, description=f"دفعة مقدمة من العميل {customer.code} — {r.receipt_number} ({pm.name})",
                     source_type="customer_advance", source_ref=r.receipt_number, status="posted", total_amount=amount)
    db.add(e)
    db.flush()
    db.add(JournalEntryLine(entry_id=e.id, line_no=1, account_code=acc_code, debit=amount, credit=0, line_description=f"{pm.name} — {r.receipt_number}"))
    db.add(JournalEntryLine(entry_id=e.id, line_no=2, account_code=adv, debit=0, credit=amount,
                            line_description=f"دفعة مقدمة من العميل {customer.code} — {r.receipt_number}"))
    r.journal_entry_id = e.id
    if commit:
        db.commit()
        db.refresh(r)
    return r


def apply_advance(db, *, receipt_number, inv_number, amount, commit=True):
    """تسوية (كلها أو جزء من) دفعة مقدمة على فاتورة: مدين الدفعات المقدمة / دائن حساب العميل، وتُسجَّل كتخصيص فتظهر كمدفوع."""
    r = db.query(CustomerReceipt).filter(CustomerReceipt.receipt_number == receipt_number).first()
    if not r or r.kind != "advance":
        raise HTTPException(404, "الدفعة المقدمة غير موجودة")
    if r.status == "cancelled":
        raise HTTPException(400, "الدفعة المقدمة ملغاة")
    inv = db.query(SalesInvoice).filter(SalesInvoice.inv_number == inv_number).first()
    if not inv:
        raise HTTPException(404, f"الفاتورة {inv_number} غير موجودة")
    if inv.status == "cancelled":
        raise HTTPException(400, "لا يمكن التسوية على فاتورة ملغاة")
    if inv.customer_code != r.customer_code:
        raise HTTPException(400, "الدفعة المقدمة لا تخص عميل هذه الفاتورة")
    amount = round(float(amount), 2)
    rem = round(_f(r.amount) - advance_applied(db, r.receipt_number), 2)
    if amount > rem + 0.01:
        raise HTTPException(400, f"المبلغ ({amount:,.2f}) أكبر من المتبقي من الدفعة المقدمة ({rem:,.2f})")
    out = invoice_outstanding(db, inv)
    if amount > out + 0.01:
        raise HTTPException(400, f"المبلغ ({amount:,.2f}) أكبر من رصيد الفاتورة المتبقي ({out:,.2f})")
    customer = db.query(Customer).filter(Customer.code == r.customer_code).first()
    recv = (customer.account_code if customer else None) or get_default_account(db, "receivable")
    if not db.query(Account).filter(Account.code == recv).first():
        raise HTTPException(400, f"حساب العميل ({recv}) غير موجود بدليل الحسابات")
    adv = advances_account(db)
    e = JournalEntry(entry_date=date_type.today(), description=f"تسوية دفعة مقدمة {r.receipt_number} على الفاتورة {inv_number}",
                     source_type="customer_advance_apply", source_ref=r.receipt_number, status="posted", total_amount=amount)
    db.add(e)
    db.flush()
    db.add(JournalEntryLine(entry_id=e.id, line_no=1, account_code=adv, debit=amount, credit=0, line_description=f"تسوية دفعة مقدمة {r.receipt_number}"))
    db.add(JournalEntryLine(entry_id=e.id, line_no=2, account_code=recv, debit=0, credit=amount, line_description=f"سداد الفاتورة {inv_number} من الدفعة المقدمة"))
    a = CustomerReceiptAllocation(receipt_number=r.receipt_number, inv_number=inv_number, amount=amount, journal_entry_id=e.id)
    db.add(a)
    db.flush()
    if commit:
        db.commit()
    return a


@router.get("/advances")
def list_advances(customer_code: Optional[str] = None, only_open: bool = False, db: Session = Depends(get_db)):
    q = db.query(CustomerReceipt).filter(CustomerReceipt.kind == "advance")
    if customer_code:
        q = q.filter(CustomerReceipt.customer_code == customer_code)
    out = [advance_out(db, r) for r in q.order_by(CustomerReceipt.receipt_date.desc(), CustomerReceipt.receipt_number.desc()).limit(500).all()]
    return [x for x in out if x["remaining"] > 0.005] if only_open else out


@router.post("/advance", status_code=201)
def post_advance(body: AdvanceIn, db: Session = Depends(get_db), user=Depends(get_current_user)):
    try:
        r = create_advance(db, customer_code=body.customer_code, method_code=body.method_code, amount=body.amount,
                           receipt_date=body.receipt_date, reference=body.reference, notes=body.notes, created_by=_who(user))
        return advance_out(db, r)
    except HTTPException:
        db.rollback()
        raise


@router.post("/advance/apply")
def post_apply_advance(body: ApplyIn, db: Session = Depends(get_db), user=Depends(get_current_user)):
    try:
        apply_advance(db, receipt_number=body.receipt_number, inv_number=body.inv_number, amount=body.amount)
        r = db.query(CustomerReceipt).filter(CustomerReceipt.receipt_number == body.receipt_number).first()
        return advance_out(db, r)
    except HTTPException:
        db.rollback()
        raise


@router.delete("/advance/applications/{alloc_id}")
def delete_advance_application(alloc_id: int, db: Session = Depends(get_db), user=Depends(get_current_user)):
    a = db.query(CustomerReceiptAllocation).filter(CustomerReceiptAllocation.id == alloc_id).first()
    if not a:
        raise HTTPException(404, "التسوية غير موجودة")
    r = db.query(CustomerReceipt).filter(CustomerReceipt.receipt_number == a.receipt_number).first()
    if not r or r.kind != "advance":
        raise HTTPException(400, "هذه ليست تسوية دفعة مقدمة")
    if a.journal_entry_id:
        e = db.query(JournalEntry).filter(JournalEntry.id == a.journal_entry_id).first()
        if e and e.status == "posted":
            e.status = "cancelled"
    db.delete(a)
    db.commit()
    return advance_out(db, r)
