import json
import os
from datetime import date, datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.account_defaults import get_default_account


def _tax_acct(db, t):
    """حساب ضريبة المشتريات (مدخلات): حساب نوع الضريبة نفسه، وإلا الحساب الافتراضي من إعدادات الحسابات (دور input_vat)، وإلا None (تُدمج في المخزون)."""
    code = (getattr(t, "account_code", None) or get_default_account(db, "input_vat", "") or "").strip()
    return db.query(Account).filter(Account.code == code).first() if code else None
from app.core.grn_rules import (
    evaluate_invoice_match, evaluate_receipt, invoice_match_tolerance_pct, over_receipt_cap_pct, po_status,
)
from app.core.permissions import has_permission
from app.core import purchase_settings as pset
from app.core import accounting_lock as acclock
from app.core import cost_replay as costreplay
from app.core.security import get_current_user, require_permission, user_permissions
from app.database import get_db
from app.models.models import (
    Account,
    Branch,
    CostCenter,
    GoodsReceipt,
    GoodsReceiptLine,
    Item,
    JournalEntry,
    JournalEntryLine,
    PurchaseEditLog,
    DeliveryNoteLine,
    SalesInvoiceLine,
    PurchaseInvoice,
    PurchaseInvoiceLine,
    PurchaseOrder,
    PurchaseOrderLine,
    PurchaseReturn,
    PurchaseReturnLine,
    StockMove,
    Supplier,
    SupplierPayment,
    SupplierPaymentAllocation,
    TaxType,
)
from app.models.warehouse import Warehouse
from app.models.location import WarehouseLocation
from app.models.warehouse_stock import WarehouseStock
from app.models.audit_log import AuditLog
from app.schemas.inventory import (
    ItemIn,
    ItemOut,
    ItemUpdate,
    StockMoveOut,
    SupplierIn,
    SupplierOut,
    SupplierUpdate,
)
from app.schemas.purchasing import (
    AuditLogOut,
    DirectPurchaseInvoiceIn,
    GRNLineIn,
    GoodsReceiptIn,
    GoodsReceiptOut,
    PurchaseInvoiceIn,
    PurchaseInvoiceOut,
    PurchaseInvoiceUpdate,
    PurchaseOrderIn,
    PurchaseOrderOut,
    PurchaseReturnIn,
    PurchaseReturnOut,
    SupplierPaymentIn,
    SupplierPaymentOut,
)


router = APIRouter(prefix="/api/items", tags=["Items"])
stock_router = APIRouter(prefix="/api/stock-moves", tags=["StockMoves"])
supplier_router = APIRouter(prefix="/api/suppliers", tags=["Suppliers"])
po_router = APIRouter(prefix="/api/purchase-orders", tags=["PurchaseOrders"])
grn_router = APIRouter(prefix="/api/grn", tags=["GoodsReceipts"])
pinv_router = APIRouter(
    prefix="/api/purchase-invoices",
    tags=["PurchaseInvoices"],
)
prt_router = APIRouter(
    prefix="/api/purchase-returns",
    tags=["PurchaseReturns"],
)
spay_router = APIRouter(
    prefix="/api/supplier-payments",
    tags=["SupplierPayments"],
)


# =========================================================
# HELPERS
# =========================================================
def _to_float(value) -> float:
    return float(value or 0)


FREE_CODE = "__FREE__"          # رمز سطر «بند حر» في الفاتورة المباشرة (منتج غير مسجل يُحمَّل على تكلفة المبيعات)


def _free_item(db: Session) -> Item:
    """الصنف الوهمي الوحيد الذي تُسجَّل عليه كل البنود الحرة (غير مخزني، مخفي من قوائم الأصناف)."""
    it = db.query(Item).filter(Item.is_free_text.is_(True)).first()
    if it:
        return it
    it = Item(code="FREE-TEXT", name="بند حر (غير مخزني)", unit="حبة", is_free_text=True, is_active=True,
              status="active", default_cost=0, price=0, qty=0, avg_cost=0)
    db.add(it)
    db.flush()
    return it


def _log_activity(db: Session, entity_type: str, entity_id: str, action: str, actor: str = None, details: str = None):
    """يسجّل حركة فعلية بجدول audit_log (بديل AuditService الهيكلي غير
    المتصل بتخزين). لا يستدعي commit بنفسه — يُضاف للجلسة الحالية
    فيُحفظ مع نفس معاملة العملية الأصلية."""
    db.add(AuditLog(
        entity_type=entity_type,
        entity_id=entity_id,
        action=action,
        actor=actor or "مستخدم النظام",
        details=details,
    ))


def _who(user, fallback=None) -> str:
    """هوية المنفِّذ: المستخدم المصادَق عليه أولاً (لا يُوثَق باسم قادم من المتصفح)، ثم البديل."""
    if user is not None and (getattr(user, "username", None) or getattr(user, "full_name", None)):
        n = getattr(user, "full_name", None) or getattr(user, "username", None)
        u = getattr(user, "username", None)
        return f"{n} ({u})" if u and u != n else n
    return fallback or "مستخدم النظام"


def _audit(db: Session, entity_type: str, entity_id: str, action: str, user, summary: str,
           before=None, after=None, links=None, fallback_actor=None):
    """سجل نشاط مفصّل: من (المستخدم المصادَق)، متى (توقيت الخادم)، ماذا (ملخص + القيم قبل/بعد + المستندات المرتبطة).
    يُخزَّن JSON في عمود details ويُعرض في الواجهة كجدول تغييرات."""
    body = {"summary": summary}
    if before is not None:
        body["before"] = before
    if after is not None:
        body["after"] = after
    if links:
        body["links"] = links
    _log_activity(db, entity_type, entity_id, action, _who(user, fallback_actor), json.dumps(body, ensure_ascii=False, default=str))


def _diff(before: dict, after: dict):
    b, a = {}, {}
    for k in after:
        if str(before.get(k)) != str(after.get(k)):
            b[k], a[k] = before.get(k), after.get(k)
    return b, a


def _check_supplier_invoice_policy(db: Session, ps: dict, supplier_code: str, supplier_inv_number, exclude_inv=None) -> None:
    """رقم فاتورة المورد: إلزامي؟ وهل يُمنع تكراره لنفس المورد؟ (حسب سياسة المشتريات)."""
    sinv = (supplier_inv_number or "").strip()
    if ps["requireSupplierInvoiceNo"] and not sinv:
        raise HTTPException(400, "رقم فاتورة المورد إلزامي حسب سياسة المشتريات")
    if ps["duplicateSupplierInvoice"] == "block" and sinv:
        dup = db.query(PurchaseInvoice).filter(
            PurchaseInvoice.supplier_code == supplier_code,
            PurchaseInvoice.supplier_inv_number == sinv,
            PurchaseInvoice.status != "cancelled",
            PurchaseInvoice.inv_number != (exclude_inv or ""),
        ).first()
        if dup:
            raise HTTPException(400, f"رقم فاتورة المورد {sinv} مسجّل سابقاً لنفس المورد (الفاتورة {dup.inv_number}) — سياسة المشتريات تمنع التكرار")


def _validate_non_negative(value, field_name: str) -> float:
    number = _to_float(value)
    if number < 0:
        raise HTTPException(
            status_code=400,
            detail=f"{field_name} لا يمكن أن تكون قيمة سالبة",
        )
    return number


def _validate_positive(value, field_name: str) -> float:
    number = _to_float(value)
    if number <= 0:
        raise HTTPException(
            status_code=400,
            detail=f"{field_name} يجب أن تكون أكبر من صفر",
        )
    return number


def _next_document_number(db: Session, model, column_name: str, prefix: str, pad: int = 6) -> str:
    """توليد رقم مستند تسلسلي بالصيغة PREFIX-000001.

    أعمدة أرقام المستندات (po_number / grn_number / inv_number) هي
    مفاتيح أساسية نصية بلا قيمة افتراضية أو Sequence على مستوى قاعدة
    البيانات، لذا يجب توليدها هنا صراحة قبل الإدراج بالاعتماد على أعلى
    رقم موجود حالياً بنفس البادئة.
    """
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


def _validate_lines(lines, document_name: str, allow_duplicates: bool = False) -> None:
    if not lines:
        raise HTTPException(
            status_code=400,
            detail=f"يجب إضافة بند واحد على الأقل إلى {document_name}",
        )

    item_codes = [line.item_code for line in lines]
    if not allow_duplicates and len(item_codes) != len(set(item_codes)):
        raise HTTPException(
            status_code=400,
            detail=f"لا يمكن تكرار الصنف داخل {document_name}",
        )


def _item_has_transactions(db: Session, item_code: str) -> bool:
    item = db.query(Item).filter(Item.code == item_code).first()
    if not item:
        return False
    checks = (
        db.query(StockMove.id).filter(StockMove.item_id == item.id).first(),
        db.query(PurchaseOrderLine)
        .filter(PurchaseOrderLine.item_id == item.id)
        .first(),
        db.query(GoodsReceiptLine)
        .filter(GoodsReceiptLine.item_id == item.id)
        .first(),
        db.query(PurchaseInvoiceLine)
        .filter(PurchaseInvoiceLine.item_id == item.id)
        .first(),
        db.query(PurchaseReturnLine)
        .filter(PurchaseReturnLine.item_id == item.id)
        .first(),
    )
    return any(checks)


def _service_invoice_for(db: Session, direction: str, party_code: str):
    from app.models.service_catalog import ServiceInvoice
    return db.query(ServiceInvoice).filter(
        ServiceInvoice.direction == direction, ServiceInvoice.party_code == party_code).first()


def _supplier_has_transactions(db: Session, supplier_code: str) -> bool:
    checks = (
        _service_invoice_for(db, "purchase", supplier_code),
        db.query(PurchaseOrder)
        .filter(PurchaseOrder.supplier_code == supplier_code)
        .first(),
        db.query(GoodsReceipt)
        .filter(GoodsReceipt.supplier_code == supplier_code)
        .first(),
        db.query(PurchaseInvoice)
        .filter(PurchaseInvoice.supplier_code == supplier_code)
        .first(),
        db.query(PurchaseReturn)
        .filter(PurchaseReturn.supplier_code == supplier_code)
        .first(),
    )
    return any(checks)


def calc_payable(db: Session, supplier_code: str) -> float:
    """
    الرصيد الحالي = فواتير الشراء المرحلة + فواتير الخدمات الآجلة - مرتجعات الشراء.
    لا يشمل سندات السداد لعدم وجود نموذج مدفوعات في الكود الحالي.
    """
    invoiced = (
        db.query(func.coalesce(func.sum(PurchaseInvoice.total), 0))
        .filter(
            PurchaseInvoice.supplier_code == supplier_code,
            PurchaseInvoice.status == "posted",
        )
        .scalar()
    )

    returned = (
        db.query(func.coalesce(func.sum(PurchaseReturn.total), 0))
        .filter(PurchaseReturn.supplier_code == supplier_code)
        .scalar()
    )

    from app.models.service_catalog import ServiceInvoice  # فواتير الخدمات الآجلة تدخل رصيد المورد
    services = (
        db.query(func.coalesce(func.sum(ServiceInvoice.total), 0))
        .filter(
            ServiceInvoice.direction == "purchase",
            ServiceInvoice.party_code == supplier_code,
            ServiceInvoice.status == "posted",
            ServiceInvoice.payment_method == "credit",
        )
        .scalar()
    )

    return _to_float(invoiced) + _to_float(services) - _to_float(returned)


# =========================================================
# ITEMS
# =========================================================
@router.get("", response_model=list[ItemOut])
def list_items(db: Session = Depends(get_db)):
    return (
        db.query(Item)
        .filter(Item.is_active.is_(True))
        .order_by(Item.code.asc())
        .all()
    )


@router.post("", response_model=ItemOut, status_code=201)
def create_item(payload: ItemIn, db: Session = Depends(get_db)):
    code = payload.code.strip()

    if not code:
        raise HTTPException(status_code=400, detail="كود الصنف مطلوب")

    if db.query(Item).filter(Item.code == code).first():
        raise HTTPException(status_code=400, detail="كود الصنف مستخدم من قبل")

    opening_qty = _validate_non_negative(payload.opening_qty, "الرصيد الافتتاحي")
    default_cost = _validate_non_negative(payload.default_cost, "التكلفة الافتراضية")
    price = _validate_non_negative(payload.price, "سعر البيع")
    reorder_level = _validate_non_negative(
        payload.reorder_level,
        "حد إعادة الطلب",
    )

    try:
        item = Item(
            code=code,
            name=payload.name,
            unit=payload.unit,
            default_cost=default_cost,
            price=price,
            min_price=getattr(payload, 'min_price', None),
            qty=opening_qty,
            avg_cost=default_cost if opening_qty > 0 else 0,
            reorder_level=reorder_level,
        )
        db.add(item)
        db.flush()  # نحتاج item.id فوراً لإنشاء حركة المخزون الافتتاحية

        if opening_qty > 0:
            db.add(
                StockMove(
                    move_date=date.today(),
                    item_id=item.id,
                    move_type="افتتاحي",
                    reference="رصيد افتتاحي",
                    qty=opening_qty,
                    unit_cost=default_cost,
                    balance_after=opening_qty,
                )
            )

        db.commit()
        db.refresh(item)
        return item

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


@router.put("/{code}", response_model=ItemOut)
def update_item(
    code: str,
    payload: ItemUpdate,
    db: Session = Depends(get_db),
):
    item = db.query(Item).filter(Item.code == code).first()
    if not item:
        raise HTTPException(status_code=404, detail="الصنف غير موجود")

    data = payload.model_dump(exclude_unset=True)
    new_code = data.pop("code", None)

    if new_code:
        new_code = new_code.strip()
        if not new_code:
            raise HTTPException(status_code=400, detail="كود الصنف مطلوب")

    if new_code and new_code != code:
        if db.query(Item).filter(Item.code == new_code).first():
            raise HTTPException(
                status_code=400,
                detail="كود الصنف الجديد مستخدم من قبل",
            )

        if _item_has_transactions(db, code):
            raise HTTPException(
                status_code=400,
                detail="لا يمكن تغيير كود صنف مرتبط بحركات أو مستندات",
            )

    numeric_fields = {
        "default_cost": "التكلفة الافتراضية",
        "price": "سعر البيع",
        "min_price": "أدنى سعر بيع",
        "qty": "الكمية",
        "avg_cost": "متوسط التكلفة",
        "reorder_level": "حد إعادة الطلب",
    }

    for field, label in numeric_fields.items():
        if field in data:
            data[field] = _validate_non_negative(data[field], label)

    try:
        for key, value in data.items():
            setattr(item, key, value)

        if new_code and new_code != code:
            item.code = new_code

        db.commit()
        db.refresh(item)
        return item

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


@router.delete("/{code}", status_code=204)
def delete_item(code: str, db: Session = Depends(get_db)):
    item = db.query(Item).filter(Item.code == code).first()
    if not item:
        raise HTTPException(status_code=404, detail="الصنف غير موجود")

    if _item_has_transactions(db, code):
        raise HTTPException(
            status_code=400,
            detail="لا يمكن حذف صنف مرتبط بحركات أو مستندات",
        )

    try:
        db.delete(item)
        db.commit()
        return None
    except Exception:
        db.rollback()
        raise


# =========================================================
# STOCK MOVES
# =========================================================
@stock_router.get("", response_model=list[StockMoveOut])
def list_stock_moves(
    item_code: str | None = None,
    db: Session = Depends(get_db),
):
    query = db.query(StockMove).order_by(
        StockMove.move_date.desc(),
        StockMove.id.desc(),
    )

    if item_code:
        item = db.query(Item).filter(Item.code == item_code).first()
        query = query.filter(StockMove.item_id == item.id) if item else query.filter(False)

    return query.all()


# =========================================================
# ملاحظة: نقاط API الخاصة بالموردين (قائمة/إنشاء/تعديل/حذف/كشف حساب)
# منقولة بالكامل إلى inventory.py — الراوتر supplier_router المُسجَّل
# فعلياً بالتطبيق (main.py) هو inventory.supplier_router، وليس النسخة
# المعرَّفة بهذا الملف (لم تكن مُسجَّلة إطلاقاً بالتطبيق). أُبقيت
# الدوال المساعدة أعلاه لعدم وجود اعتمادية خارجية عليها حالياً.
# =========================================================


# =========================================================
# PURCHASE ORDERS
# =========================================================
# =========================================================
# PO <-> GRN helpers (الاستلام المرتبط بأمر شراء)
# =========================================================
def _user_label(user) -> str:
    return (
        getattr(user, "full_name", None)
        or getattr(user, "username", None)
        or getattr(user, "email", None)
        or str(getattr(user, "id", ""))
    )


def _purge_enabled() -> bool:
    """الحذف النهائي للمستندات الملغاة (لبيئات التجربة فقط): يُفعَّل بالمتغير ALLOW_PURGE_CANCELLED=true."""
    return os.getenv("ALLOW_PURGE_CANCELLED", "").strip().lower() in ("1", "true", "yes")


def _adopt_entry(db: Session, entry, reuse_entry_id=None):
    """يُسجّل رأس القيد: إما قيد جديد، أو (عند التعديل) يعيد استخدام القيد القائم بنفس رقمه بعد مسح أسطره."""
    if reuse_entry_id:
        old = db.query(JournalEntry).filter(JournalEntry.id == reuse_entry_id).first()
        if old:
            for k in ("entry_date", "description", "source_type", "source_ref", "invoice_number", "supplier_code",
                      "status", "cost_center_code", "total_amount"):
                setattr(old, k, getattr(entry, k))
            db.query(JournalEntryLine).filter(JournalEntryLine.entry_id == old.id).delete()
            db.flush()
            return old
    db.add(entry)
    db.flush()
    return entry


def _drop_cancelled_entry(db: Session, entry_id) -> None:
    if not entry_id:
        return
    entry = db.query(JournalEntry).filter(JournalEntry.id == entry_id).first()
    if entry and entry.status == "cancelled":
        db.query(JournalEntryLine).filter(JournalEntryLine.entry_id == entry.id).delete()
        db.delete(entry)


def _clean_details(details):
    """تفاصيل الأمر الغنية (JSON). حد الحجم يمنع إساءة الاستخدام (المرفقات وصفية فقط)."""
    if not details:
        return None
    import json as _json
    if len(_json.dumps(details, ensure_ascii=False)) > 200_000:
        raise HTTPException(status_code=413, detail="تفاصيل أمر الشراء أكبر من الحد المسموح")
    return details


def _can_approve(user) -> bool:
    return bool(user) and has_permission(user_permissions(user), "purchasing", "approve")


def _po_receipt_state(db: Session, po_number: str, exclude_grn: Optional[str] = None):
    """يرجع (ordered, received): الكميات المطلوبة والمستلمة سابقاً لكل صنف (وحدة أساسية)."""
    ordered = {}
    for ln in db.query(PurchaseOrderLine).filter(PurchaseOrderLine.po_number == po_number).all():
        ordered[ln.item_id] = ordered.get(ln.item_id, 0.0) + float(ln.qty or 0)
    q = (
        db.query(GoodsReceiptLine.item_id, func.sum(GoodsReceiptLine.qty))
        .join(GoodsReceipt, GoodsReceipt.grn_number == GoodsReceiptLine.grn_number)
        .filter(GoodsReceipt.po_number == po_number, GoodsReceipt.invoice_status != "cancelled")
    )
    if exclude_grn:
        q = q.filter(GoodsReceipt.grn_number != exclude_grn)
    received = {item_id: float(total or 0) for item_id, total in q.group_by(GoodsReceiptLine.item_id).all()}
    return ordered, received


def _attach_received(db: Session, orders):
    for po in orders:
        _, received = _po_receipt_state(db, po.po_number)
        for ln in po.lines:
            ln.received_qty = received.get(ln.item_id, 0.0)
    return orders


def _refresh_po_status(db: Session, po: PurchaseOrder):
    ordered, received = _po_receipt_state(db, po.po_number)
    po.status = po_status(ordered, received, po.status)


def _enforce_po_receipt_rules(db, po_number, prepared_lines, current_user, reason, exclude_grn=None):
    ordered, received = _po_receipt_state(db, po_number, exclude_grn)
    incoming = [{"item_id": it.id, "code": it.code, "qty": q} for it, q, _c in prepared_lines]
    res = evaluate_receipt(ordered, received, incoming, pset.over_receipt_cap(pset.get_settings(db)), _can_approve(current_user))
    if res["cap_errors"]:
        raise HTTPException(status_code=400, detail="؛ ".join(res["cap_errors"]))
    if res["permission_errors"]:
        raise HTTPException(status_code=403, detail="؛ ".join(res["permission_errors"]))
    if res["exceptions"] and not (reason or "").strip():
        raise HTTPException(
            status_code=400,
            detail="يوجد استثناء في الاستلام (زيادة أو صنف خارج الأمر): اكتب سبب الاستثناء قبل الاعتماد",
        )
    return res


def _exception_notes(res, reason) -> Optional[str]:
    if not res or not res["exceptions"]:
        return None
    return "؛ ".join(e["text"] for e in res["exceptions"]) + " — السبب: " + (reason or "").strip()


@po_router.get("", response_model=list[PurchaseOrderOut])
def list_purchase_orders(db: Session = Depends(get_db)):
    orders = (
        db.query(PurchaseOrder)
        .order_by(
            PurchaseOrder.po_date.desc(),
            PurchaseOrder.po_number.desc(),
        )
        .all()
    )
    return _attach_received(db, orders)


@po_router.post("/{po_number}/approve", response_model=PurchaseOrderOut)
def approve_purchase_order(
    po_number: str,
    db: Session = Depends(get_db),
    current_user=Depends(require_permission("purchasing", "approve")),
):
    """اعتماد أمر شراء (مسودة ← معتمد). يتطلب صلاحية «اعتماد» على المشتريات."""
    po = db.query(PurchaseOrder).filter(PurchaseOrder.po_number == po_number).first()
    if not po:
        raise HTTPException(status_code=404, detail="أمر الشراء غير موجود")
    if po.status != "draft":
        raise HTTPException(status_code=400, detail=f"لا يمكن اعتماد أمر حالته الحالية: {po.status}")
    po.status = "approved"
    po.approved_by = _user_label(current_user)
    po.approved_at = datetime.utcnow()
    _audit(db, "purchase_order", po.po_number, "approved", current_user, "اعتماد أمر الشراء",
           before={"الحالة": "draft"}, after={"الحالة": "approved"})
    db.commit()
    db.refresh(po)
    _attach_received(db, [po])
    return po


@po_router.delete("/{po_number}")
def delete_purchase_order(
    po_number: str,
    db: Session = Depends(get_db),
):
    """حذف أمر شراء: مسموح فقط قبل أي استلام. بعد الاستلام يُنسخ الأمر ولا يُحذف."""
    po = db.query(PurchaseOrder).filter(PurchaseOrder.po_number == po_number).first()
    if not po:
        raise HTTPException(status_code=404, detail="أمر الشراء غير موجود")
    grns = [
        g[0]
        for g in db.query(GoodsReceipt.grn_number)
        .filter(GoodsReceipt.po_number == po_number, GoodsReceipt.invoice_status != "cancelled")
        .all()
    ]
    if grns or po.status in ("partial", "received"):
        raise HTTPException(
            status_code=409,
            detail="لا يمكن حذف أمر الشراء: تم الاستلام عليه"
            + (f" ({'، '.join(grns)})" if grns else "")
            + ". يمكنك نسخه لإنشاء أمر جديد.",
        )
    try:
        cancelled = db.query(GoodsReceipt).filter(
            GoodsReceipt.po_number == po_number, GoodsReceipt.invoice_status == "cancelled"
        ).all()
        for g in cancelled:      # استلامات ملغاة: تبقى للأثر ويُفك ارتباطها بالأمر المحذوف
            g.po_number = None
        _log_activity(db, "purchase_order", po_number, "deleted", None,
                      ("استلامات ملغاة سابقًا: " + "، ".join(g.grn_number for g in cancelled)) if cancelled else None)
        db.delete(po)
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=500, detail="تعذّر حذف أمر الشراء")
    return {"deleted": po_number}


@po_router.post("", response_model=PurchaseOrderOut, status_code=201)
def create_purchase_order(
    payload: PurchaseOrderIn,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    _validate_lines(payload.lines, "طلب الشراء")
    _ps = pset.get_settings(db)
    pset.check_doc_date(_ps, payload.po_date, "أمر الشراء")

    supplier = (
        db.query(Supplier)
        .filter(
            Supplier.code == payload.supplier_code,
            Supplier.is_active.is_(True),
        )
        .first()
    )
    if not supplier:
        raise HTTPException(
            status_code=404,
            detail="المورد غير موجود أو غير نشط",
        )

    prepared_lines = []
    for line in payload.lines:
        item = _free_item(db) if line.item_code == FREE_CODE else (
            db.query(Item)
            .filter(
                Item.code == line.item_code,
                Item.is_active.is_(True),
            )
            .first()
        )
        if not item:
            raise HTTPException(
                status_code=404,
                detail=f"الصنف {line.item_code} غير موجود أو غير نشط",
            )

        qty = _validate_positive(line.qty, "الكمية")
        unit_price = _validate_non_negative(line.unit_price, "سعر الوحدة")
        pct, amt = _to_float(line.discount_pct or 0), _to_float(line.discount_amount or 0)
        if pct and amt:
            raise HTTPException(400, f"الصنف {line.item_code}: اختر خصماً بنسبة أو بمبلغ وليس الاثنين معاً")
        gross = round(qty * unit_price, 2)
        disc = round(gross * pct / 100, 2) if pct else round(amt, 2)
        if disc > gross + 0.005:
            raise HTTPException(400, f"الصنف {line.item_code}: الخصم ({disc}) أكبر من قيمة السطر ({gross})")
        disc = min(disc, gross)
        tcode = payload.tax_type_code if line.tax_type_code is None else (line.tax_type_code or None)
        tt = None
        if tcode:
            tt = db.query(TaxType).filter(TaxType.code == tcode, TaxType.is_active.is_(True)).first()
            if not tt:
                raise HTTPException(404, f"نوع الضريبة {tcode} غير موجود أو غير مفعّل")
        rate = _to_float(tt.rate) if tt else 0.0
        net_after = round(gross - disc, 2)
        if tt and rate and (payload.tax_calc_method or "exclusive") == "inclusive":
            net_ex = round(net_after / (1 + rate / 100), 2); tax = round(net_after - net_ex, 2)
        else:
            net_ex = net_after; tax = round(net_after * rate / 100, 2) if tt else 0.0
        prepared_lines.append((item.id, qty, unit_price, pct, disc if not pct else round(gross * pct / 100, 2), tcode, rate, tax, net_ex,
                               round(gross - net_after, 2)))

    try:
        purchase_order = PurchaseOrder(
            po_number=_next_document_number(db, PurchaseOrder, "po_number", "PO"),
            po_date=payload.po_date,
            supplier_code=payload.supplier_code,
            status="draft",
            total=0,
            details=_clean_details(payload.details),
            source_pr=(payload.source_pr or None),
            source_rfq=(payload.source_rfq or None),
            tax_type_code=(payload.tax_type_code or None),
            tax_calc_method=(payload.tax_calc_method or "exclusive"),
        )
        db.add(purchase_order)
        db.flush()

        total = 0.0
        tax_total = 0.0
        disc_total = 0.0
        for _pi, (item_id, qty, unit_price, pct, disc, tcode, rate, tax, net_ex, _d) in enumerate(prepared_lines):
            _pl = payload.lines[_pi] if _pi < len(payload.lines) else None
            db.add(
                PurchaseOrderLine(
                    entry_unit=getattr(_pl, "entry_unit", None),
                    entry_factor=getattr(_pl, "entry_factor", None),
                    po_number=purchase_order.po_number,
                    item_id=item_id,
                    qty=qty,
                    unit_price=unit_price,
                    discount_pct=pct,
                    discount_amount=disc,
                    tax_type_code=tcode,
                    tax_rate=rate,
                    tax_amount=tax,
                    net_amount=net_ex,
                )
            )
            total += net_ex
            tax_total += tax
            disc_total += disc

        total = round(total, 2)
        purchase_order.total = total
        purchase_order.tax_total = round(tax_total, 2)
        purchase_order.discount_total = round(disc_total, 2)
        # سياسة الاعتماد: دائماً يدوي (الافتراضي)، أو تلقائي تحت مبلغ معيّن، أو تلقائي دائماً
        mode = _ps["poApprovalMode"]
        if mode == "never" or (mode == "threshold" and total <= float(_ps["poAutoApproveBelow"])):
            purchase_order.status = "approved"
            purchase_order.approved_by = "اعتماد تلقائي (سياسة المشتريات)"
            purchase_order.approved_at = datetime.utcnow()
        _audit(db, "purchase_order", purchase_order.po_number, "created", current_user,
               f"إنشاء أمر شراء — المورد {purchase_order.supplier_code} — الإجمالي {total:,.2f}"
               + (" — اعتُمد تلقائياً حسب السياسة" if purchase_order.status == "approved" else ""),
               after={"المورد": purchase_order.supplier_code, "الإجمالي": round(total, 2), "الحالة": purchase_order.status,
                      "عدد الأصناف": len(payload.lines)},
               links=[{"type": "supplier", "ref": purchase_order.supplier_code}])
        db.commit()
        db.refresh(purchase_order)
        _attach_received(db, [purchase_order])
        return purchase_order

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


# =========================================================
# GOODS RECEIPT (GRN)
# =========================================================
@grn_router.get("", response_model=list[GoodsReceiptOut])
def list_grn(db: Session = Depends(get_db)):
    return (
        db.query(GoodsReceipt)
        .order_by(
            GoodsReceipt.grn_date.desc(),
            GoodsReceipt.grn_number.desc(),
        )
        .all()
    )


@grn_router.get("/policy")
def grn_policy(current_user=Depends(get_current_user), db: Session = Depends(get_db)):
    """سياسة الاستلام للواجهة: الحد الأقصى للزيادة، وهل المستخدم يملك صلاحية اعتماد الاستثناءات."""
    return {
        "over_receipt_max_pct": pset.over_receipt_cap(pset.get_settings(db)),
        "can_approve_exceptions": _can_approve(current_user),
        "purge_enabled": _purge_enabled(),
        "invoice_match_tolerance_pct": pset.get_settings(db)["invoiceMatchTolerancePct"],
    }


@grn_router.post("", response_model=GoodsReceiptOut, status_code=201)
def create_grn(
    payload: GoodsReceiptIn,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return _create_grn_core(payload, db, post_journal=True, current_user=current_user)


def _post_grn_journal(db: Session, grn: GoodsReceipt, total: float):
    """يرحّل قيد الاستلام: مدين المخزون (123) / دائن بضاعة مستلمة غير
    مفوترة (217) — يعكس دخول البضاعة فعلياً للمخزون فور استلامها، قبل
    وصول فاتورة المورد بفترة قد تمتد لأيام أو أسابيع."""
    if not total:
        return None

    inventory_code = get_default_account(db, "inventory")

    inventory_account = db.query(Account).filter(Account.code == inventory_code).first()
    if not inventory_account:
        raise HTTPException(
            status_code=400,
            detail=f"حساب المخزون ({inventory_code}) غير موجود بدليل الحسابات — لا يمكن ترحيل قيد الاستلام.",
        )
    grni_code = get_default_account(db, "grni")
    grni_account = db.query(Account).filter(Account.code == grni_code).first()
    if not grni_account:
        raise HTTPException(
            status_code=400,
            detail=f"حساب (بضاعة مستلمة غير مفوترة - {grni_code}) غير موجود بدليل الحسابات — لا يمكن ترحيل قيد الاستلام. "
                   "يرجى تطبيق تحديث دليل الحسابات أولاً.",
        )

    entry = JournalEntry(
        entry_date=grn.grn_date,
        description=f"استلام بضاعة {grn.grn_number} — المورد {grn.supplier_code}",
        source_type="goods_receipt",
        source_ref=grn.grn_number,
        supplier_code=grn.supplier_code,
        status="posted",
        total_amount=total,
    )
    db.add(entry)
    db.flush()

    db.add(JournalEntryLine(
        entry_id=entry.id, line_no=1, account_code=inventory_account.code,
        debit=total, credit=0,
        line_description=f"مخزون — استلام {grn.grn_number}",
    ))
    db.add(JournalEntryLine(
        entry_id=entry.id, line_no=2, account_code=grni_account.code,
        debit=0, credit=total,
        line_description=f"بضاعة مستلمة غير مفوترة — استلام {grn.grn_number}",
    ))

    grn.journal_entry_id = entry.id
    return entry


def _resolve_warehouse_and_location(db: Session, warehouse_id, location_id):
    """يحدد المستودع والموقع الفعليين لعملية استلام: يتحقق من صحتهما
    إن أُرسلا، أو يستخدم المستودع الافتراضي (المُعلَّم is_default، أو
    كود MAIN كحل احتياطي) وأول موقع تابع له إن لم يُحدَّد شيء —
    للتوافق مع أي طلب لا يرسل مستودعاً صراحة."""
    warehouse = None
    if warehouse_id is not None:
        warehouse = db.query(Warehouse).filter(Warehouse.id == warehouse_id, Warehouse.is_active.is_(True)).first()
        if not warehouse:
            raise HTTPException(status_code=404, detail="المستودع غير موجود أو غير نشط")
    else:
        warehouse = db.query(Warehouse).filter(Warehouse.is_default.is_(True), Warehouse.is_active.is_(True)).first()
        if not warehouse:
            warehouse = db.query(Warehouse).filter(Warehouse.code == "MAIN").first()
        if not warehouse:
            raise HTTPException(
                status_code=400,
                detail="لا يوجد مستودع افتراضي بالنظام — يرجى إنشاء مستودع أولاً من شاشة المستودعات",
            )

    location = None
    if location_id is not None:
        location = (
            db.query(WarehouseLocation)
            .filter(WarehouseLocation.id == location_id, WarehouseLocation.warehouse_id == warehouse.id)
            .first()
        )
        if not location:
            raise HTTPException(status_code=404, detail="موقع التخزين غير موجود ضمن هذا المستودع")
    else:
        location = (
            db.query(WarehouseLocation)
            .filter(WarehouseLocation.warehouse_id == warehouse.id)
            .order_by(WarehouseLocation.id.asc())
            .first()
        )
        if not location:
            location = WarehouseLocation(warehouse_id=warehouse.id, code="GENERAL", name="موقع عام")
            db.add(location)
            db.flush()

    return warehouse, location


def _adjust_warehouse_stock(db: Session, item_id: int, warehouse_id: int, location_id, qty_delta: float, avg_cost: float, allow_negative: bool = False):
    """يحدّث رصيد الصنف بمستودع/موقع معيّن (warehouse_stock) بفارق الكمية
    المُمرَّر (موجب = إضافة، سالب = خصم)، ثم يزامن avg_cost على كل صفوف
    هذا الصنف بكل المستودعات دفعة واحدة لتبقى معكوسة لآخر تكلفة متوسطة
    عامة صحيحة (Item.avg_cost) — تفادياً لبقاء قيمة قديمة (Stale) بمستودع
    لم تحدث فيه الحركة الحالية، رغم أن التكلفة العامة للصنف تغيّرت."""
    row = (
        db.query(WarehouseStock)
        .filter(
            WarehouseStock.item_id == item_id,
            WarehouseStock.warehouse_id == warehouse_id,
            WarehouseStock.location_id == location_id,
        )
        .first()
    )
    if not row:
        row = WarehouseStock(item_id=item_id, warehouse_id=warehouse_id, location_id=location_id, quantity=0, avg_cost=0)
        db.add(row)
        db.flush()

    new_qty = _to_float(row.quantity) + qty_delta
    row.quantity = new_qty if allow_negative else max(new_qty, 0)
    row.avg_cost = avg_cost

    db.query(WarehouseStock).filter(WarehouseStock.item_id == item_id).update(
        {WarehouseStock.avg_cost: avg_cost}, synchronize_session=False
    )
    return row


def _create_grn_core(
    payload: GoodsReceiptIn,
    db: Session,
    post_journal: bool = True,
    current_user=None,
    commit: bool = True,
    existing=None,
):
    """المنطق الفعلي لإنشاء إذن استلام. post_journal=True يرحّل قيد
    الاستلام التلقائي (مدين المخزون / دائن بضاعة مستلمة غير مفوترة).
    يُمرَّر post_journal=False فقط عند الإنشاء التلقائي خلف فاتورة
    مشتريات مباشرة، حيث لا توجد فجوة زمنية حقيقية بين الاستلام والفوترة
    (يحدثان بنفس اللحظة)، فيُكتفى بقيد الفاتورة المباشر بخطوة واحدة."""
    # تكرار الصنف في أكثر من سطر مسموح (مثلاً كمية مجانية بتكلفة صفر) إلا إذا كان الإذن مرتبطاً بأمر شراء
    _ps = pset.get_settings(db)
    if existing is None or existing.grn_date != payload.grn_date:
        pset.check_doc_date(_ps, payload.grn_date, "إذن الاستلام")
    _validate_lines(payload.lines, "إذن الاستلام", allow_duplicates=(not payload.po_number) and _ps["allowDuplicateLines"])

    supplier = (
        db.query(Supplier)
        .filter(
            Supplier.code == payload.supplier_code,
            Supplier.is_active.is_(True),
        )
        .first()
    )
    if not supplier:
        raise HTTPException(
            status_code=404,
            detail="المورد غير موجود أو غير نشط",
        )

    purchase_order = None
    if payload.po_number:
        purchase_order = (
            db.query(PurchaseOrder)
            .filter(PurchaseOrder.po_number == payload.po_number)
            .first()
        )
        if not purchase_order:
            raise HTTPException(
                status_code=404,
                detail=f"طلب الشراء {payload.po_number} غير موجود",
            )

        if purchase_order.supplier_code != payload.supplier_code:
            raise HTTPException(
                status_code=400,
                detail="المورد في إذن الاستلام لا يطابق مورد طلب الشراء",
            )
        if purchase_order.status == "draft":
            raise HTTPException(
                status_code=400,
                detail="أمر الشراء لم يُعتمد بعد — اعتمده أولاً ثم سجّل الاستلام",
            )

    prepared_lines = []
    for line in payload.lines:
        item = _free_item(db) if line.item_code == FREE_CODE else (
            db.query(Item)
            .filter(
                Item.code == line.item_code,
                Item.is_active.is_(True),
            )
            .first()
        )
        if not item:
            raise HTTPException(
                status_code=404,
                detail=f"الصنف {line.item_code} غير موجود أو غير نشط",
            )

        qty = _validate_positive(line.qty, "الكمية المستلمة")
        unit_cost = _validate_non_negative(line.unit_cost, "تكلفة الوحدة")

        prepared_lines.append((item, qty, unit_cost))

    # قواعد الأمر: زيادة عن المتبقي أو صنف خارج الأمر = استثناء يتطلب صلاحية اعتماد وسبباً مكتوباً
    rules = None
    if purchase_order:
        rules = _enforce_po_receipt_rules(
            db, purchase_order.po_number, prepared_lines, current_user, payload.exception_reason
        )
    per_item = (rules or {}).get("per_item", {})

    warehouse, location = _resolve_warehouse_and_location(db, payload.warehouse_id, payload.location_id)

    try:
        _grn_kw = dict(
            grn_date=payload.grn_date,
            supplier_code=payload.supplier_code,
            po_number=payload.po_number,
            reference=payload.reference,
            warehouse_id=warehouse.id,
            location_id=location.id,
            total=0,
            invoice_status="not_invoiced",
        )
        if existing is not None:          # تعديل في المكان: نفس رقم الإذن
            grn = existing
            for _k, _v in _grn_kw.items():
                setattr(grn, _k, _v)
        else:
            grn = GoodsReceipt(grn_number=_next_document_number(db, GoodsReceipt, "grn_number", "GRN"), **_grn_kw)
        if rules and rules["exceptions"]:
            grn.exception_notes = _exception_notes(rules, payload.exception_reason)
            grn.exceptions_approved_by = _user_label(current_user)
        db.add(grn)
        db.flush()

        total = 0.0
        over_given = set()
        for _pi, (item, qty, unit_cost) in enumerate(prepared_lines):
            _pl = payload.lines[_pi] if _pi < len(payload.lines) else None
            old_qty = _to_float(item.qty)
            old_avg_cost = _to_float(item.avg_cost)
            new_qty = old_qty + qty

            if new_qty > 0 and old_qty > 0:
                new_avg_cost = ((old_avg_cost * old_qty) + (unit_cost * qty)) / new_qty
            elif new_qty > 0:
                new_avg_cost = unit_cost          # الرصيد السابق صفر/سالب: التكلفة = تكلفة هذا الاستلام
            else:
                new_avg_cost = old_avg_cost       # لا يُصفَّر المتوسط

            db.add(
                GoodsReceiptLine(
                    grn_number=grn.grn_number,
                    item_id=item.id,
                    qty=qty,
                    unit_cost=unit_cost,
                    is_extra=bool(per_item.get(item.id, {}).get("is_extra")),
                    ordered_qty=per_item.get(item.id, {}).get("ordered"),
                    over_qty=(per_item.get(item.id, {}).get("over") or 0) if item.id not in over_given else 0,
                    entry_unit=getattr(_pl, "entry_unit", None),
                    entry_factor=getattr(_pl, "entry_factor", None),
                )
            )
            over_given.add(item.id)

            if not item.is_free_text:          # البند الحر لا يدخل المخزون إطلاقاً
                item.qty = new_qty
                item.avg_cost = new_avg_cost

                db.add(
                    StockMove(
                        move_date=payload.grn_date,
                        item_id=item.id,
                        move_type="استلام مشتريات",
                        reference=f"GRN-{grn.grn_number}",
                        warehouse_id=warehouse.id,
                        qty=qty,
                        unit_cost=unit_cost,
                        balance_after=new_qty,
                    )
                )

                _adjust_warehouse_stock(db, item.id, warehouse.id, location.id, qty, new_avg_cost)

            total += qty * unit_cost

        grn.total = total

        if purchase_order:
            db.flush()
            _refresh_po_status(db, purchase_order)

        if post_journal:
            _post_grn_journal(db, grn, total)

        _audit(db, "goods_receipt", grn.grn_number, "created", current_user,
               f"إنشاء إذن استلام — المورد {grn.supplier_code} — القيمة {total:,.2f}"
               + (f" — على أمر الشراء {grn.po_number}" if grn.po_number else "")
               + ("" if post_journal else " — تلقائي خلف فاتورة مشتريات مباشرة"),
               after={"المورد": grn.supplier_code, "القيمة": round(total, 2), "أمر الشراء": grn.po_number or "—",
                      "عدد الأصناف": len(payload.lines)},
               links=[{"type": "supplier", "ref": grn.supplier_code}] + ([{"type": "purchase_order", "ref": grn.po_number}] if grn.po_number else []))
        if commit:
            db.commit()
            db.refresh(grn)
        else:
            db.flush()          # الاستلام التلقائي خلف فاتورة مباشرة: يُحفظ مع الفاتورة في معاملة واحدة (كله أو لا شيء)
        return grn

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


def _is_grn_edit_safe(db: Session, grn: GoodsReceipt):
    """يتحقق أن أصناف إذن الاستلام لم تتأثر بأي حركة مخزون لاحقة (بيع،
    مرتجع، استلام آخر...) قبل السماح بتعديل كامل يعكس أثر الكمية
    والتكلفة المتوسطة. إن وُجدت حركة لاحقة، فالتعديل الكامل غير آمن
    رياضياً (لا يمكن عكس متوسط مرجّح بدقة بعد أن تغيّر لاحقاً بحركات
    أخرى) — يُرجع سبب الرفض عوضاً عن ذلك لتوجيه المستخدم لاستخدام
    مرتجع مشتريات بدلاً من التعديل الكامل."""
    lines = (
        db.query(GoodsReceiptLine)
        .filter(GoodsReceiptLine.grn_number == grn.grn_number)
        .all()
    )
    for line in lines:
        move = (
            db.query(StockMove)
            .filter(
                StockMove.item_id == line.item_id,
                StockMove.reference == f"GRN-{grn.grn_number}",
            )
            .order_by(StockMove.id.desc())
            .first()
        )
        if not move:
            continue
        later_move = (
            db.query(StockMove)
            .filter(StockMove.item_id == line.item_id, StockMove.id > move.id)
            .first()
        )
        if later_move:
            item = db.query(Item).filter(Item.id == line.item_id).first()
            item_label = item.code if item else str(line.item_id)
            return False, (
                f"لا يمكن التعديل الكامل: حدثت حركة مخزون لاحقة على الصنف {item_label} "
                "(بيع أو مرتجع أو استلام آخر)، ما يجعل عكس التكلفة المتوسطة المرجّحة "
                "غير دقيق رياضياً. استخدم مرتجع مشتريات لتصحيح الكمية أو الأصناف بدلاً من ذلك."
            )
    return True, ""


@grn_router.put("/{grn_number}", response_model=GoodsReceiptOut)
def update_grn(
    grn_number: str,
    payload: GoodsReceiptIn,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    """تعديل كامل لإذن استلام غير مفوتر: يعكس أثر الأصناف القديمة على
    الكمية والتكلفة المتوسطة للأصناف (بأمان فقط، عبر _is_grn_edit_safe)،
    ثم يطبّق الأصناف والمورد والتاريخ الجديد تماماً كإنشاء جديد. يُستخدم
    هذا المسار من مسار "تعديل الفاتورة كاملة" بالفرونت إند: إلغاء
    الفاتورة ← تعديل الاستلام ← إعادة ترحيل فاتورة جديدة على نفس الاستلام."""
    grn = db.query(GoodsReceipt).filter(GoodsReceipt.grn_number == grn_number).first()
    if not grn:
        raise HTTPException(status_code=404, detail="إذن الاستلام غير موجود")
    _old_total_for_audit, _old_supplier_for_audit = round(_to_float(grn.total), 2), grn.supplier_code
    if grn.invoice_status == "cancelled":
        raise HTTPException(status_code=400, detail="إذن الاستلام ملغى ولا يمكن تعديله")
    if grn.invoice_status == "opening":
        raise HTTPException(status_code=400, detail="إذن رصيد افتتاحي منشأ من النظام — لا يُعدَّل (عدّل الصنف أو احذفه)")
    if grn.invoice_status == "invoiced":
        raise HTTPException(
            status_code=400,
            detail="لا يمكن تعديل إذن استلام مرتبط بفاتورة مرحّلة — يجب إلغاء الفاتورة أولاً",
        )
    if grn.po_number and payload.supplier_code != grn.supplier_code:
        raise HTTPException(
            status_code=400,
            detail="لا يمكن تغيير المورد لإذن استلام مرتبط بأمر شراء",
        )

    safe, reason = _is_grn_edit_safe(db, grn)
    if not safe:
        raise HTTPException(status_code=400, detail=reason)

    _validate_lines(payload.lines, "إذن الاستلام", allow_duplicates=(not grn.po_number) and pset.get_settings(db)["allowDuplicateLines"])

    supplier = (
        db.query(Supplier)
        .filter(Supplier.code == payload.supplier_code, Supplier.is_active.is_(True))
        .first()
    )
    if not supplier:
        raise HTTPException(status_code=404, detail="المورد غير موجود أو غير نشط")

    prepared_lines = []
    for line in payload.lines:
        item = (
            db.query(Item)
            .filter(Item.code == line.item_code, Item.is_active.is_(True))
            .first()
        )
        if not item:
            raise HTTPException(status_code=404, detail=f"الصنف {line.item_code} غير موجود أو غير نشط")
        qty = _validate_positive(line.qty, "الكمية المستلمة")
        unit_cost = _validate_non_negative(line.unit_cost, "تكلفة الوحدة")
        prepared_lines.append((item, qty, unit_cost))

    rules = None
    if grn.po_number:
        rules = _enforce_po_receipt_rules(
            db, grn.po_number, prepared_lines, current_user, payload.exception_reason, exclude_grn=grn.grn_number
        )
    per_item = (rules or {}).get("per_item", {})

    try:
        old_warehouse_id = grn.warehouse_id
        old_location_id = grn.location_id

        # 1) عكس أثر الأصناف القديمة على الكمية/التكلفة المتوسطة، وحذف حركاتها وسطورها القديمة
        old_lines = (
            db.query(GoodsReceiptLine)
            .filter(GoodsReceiptLine.grn_number == grn.grn_number)
            .all()
        )
        for old_line in old_lines:
            item = db.query(Item).filter(Item.id == old_line.item_id).first()
            new_avg_after_reversal = 0.0
            if item and item.is_free_text:
                db.delete(old_line)
                continue
            if item:
                old_qty = _to_float(item.qty)
                old_avg = _to_float(item.avg_cost)
                line_qty = _to_float(old_line.qty)
                line_cost = _to_float(old_line.unit_cost)
                new_qty = old_qty - line_qty
                if new_qty < -0.0001:
                    raise HTTPException(
                        status_code=400,
                        detail=f"لا يمكن عكس الكمية القديمة للصنف {item.code} — الرصيد الحالي أقل من الكمية المطلوب عكسها",
                    )
                new_qty = max(new_qty, 0)
                remaining_value = (old_qty * old_avg) - (line_qty * line_cost)
                new_avg_after_reversal = (remaining_value / new_qty) if new_qty > 0 else 0
                item.qty = new_qty
                item.avg_cost = new_avg_after_reversal
            db.query(StockMove).filter(
                StockMove.item_id == old_line.item_id,
                StockMove.reference == f"GRN-{grn.grn_number}",
            ).delete()
            if old_warehouse_id:
                _adjust_warehouse_stock(
                    db, old_line.item_id, old_warehouse_id, old_location_id,
                    -_to_float(old_line.qty), new_avg_after_reversal,
                )
            db.delete(old_line)

        # 2) إلغاء قيد الاستلام القديم (إن وُجد) قبل ترحيل قيد جديد
        had_journal = bool(grn.journal_entry_id)
        if grn.journal_entry_id:
            old_entry = db.query(JournalEntry).filter(JournalEntry.id == grn.journal_entry_id).first()
            if old_entry:
                old_entry.status = "cancelled"
            grn.journal_entry_id = None

        # 3) تطبيق بيانات ثم أصناف الاستلام الجديدة (نفس منطق الإنشاء)
        warehouse, location = _resolve_warehouse_and_location(db, payload.warehouse_id, payload.location_id)
        grn.supplier_code = payload.supplier_code
        grn.grn_date = payload.grn_date
        grn.reference = payload.reference
        grn.warehouse_id = warehouse.id
        grn.location_id = location.id

        total = 0.0
        for _pi, (item, qty, unit_cost) in enumerate(prepared_lines):
            _pl = payload.lines[_pi] if _pi < len(payload.lines) else None
            old_qty = _to_float(item.qty)
            old_avg_cost = _to_float(item.avg_cost)
            new_qty = old_qty + qty
            new_avg_cost = (
                ((old_avg_cost * old_qty) + (unit_cost * qty)) / new_qty
                if new_qty > 0 else 0
            )

            db.add(GoodsReceiptLine(
                grn_number=grn.grn_number, item_id=item.id, qty=qty, unit_cost=unit_cost,
                is_extra=bool(per_item.get(item.id, {}).get("is_extra")),
                ordered_qty=per_item.get(item.id, {}).get("ordered"),
                over_qty=per_item.get(item.id, {}).get("over") or 0,
                entry_unit=getattr(_pl, "entry_unit", None), entry_factor=getattr(_pl, "entry_factor", None),
            ))
            item.qty = new_qty
            item.avg_cost = new_avg_cost
            db.add(StockMove(
                move_date=payload.grn_date, item_id=item.id, move_type="استلام مشتريات (معدّل)",
                reference=f"GRN-{grn.grn_number}", warehouse_id=warehouse.id,
                qty=qty, unit_cost=unit_cost, balance_after=new_qty,
            ))
            _adjust_warehouse_stock(db, item.id, warehouse.id, location.id, qty, new_avg_cost)
            total += qty * unit_cost

        grn.total = total
        grn.invoice_status = "not_invoiced"
        if grn.po_number:
            grn.exception_notes = _exception_notes(rules, payload.exception_reason)
            grn.exceptions_approved_by = _user_label(current_user) if grn.exception_notes else None
            db.flush()
            _refresh_po_status(db, db.query(PurchaseOrder).filter(PurchaseOrder.po_number == grn.po_number).first())

        if had_journal:
            _post_grn_journal(db, grn, total)

        _audit(db, "goods_receipt", grn.grn_number, "edited", current_user,
               f"تعديل إذن الاستلام — القيمة الجديدة {total:,.2f}",
               before={"القيمة": _old_total_for_audit, "المورد": _old_supplier_for_audit},
               after={"القيمة": round(total, 2), "المورد": grn.supplier_code, "عدد الأصناف": len(payload.lines)})
        db.commit()
        db.refresh(grn)
        return grn

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


@grn_router.post("/{grn_number}/cancel", response_model=GoodsReceiptOut)
def cancel_grn(
    grn_number: str,
    db: Session = Depends(get_db),
    current_user=Depends(require_permission("purchasing", "delete")),
):
    """إلغاء إذن استلام (بديل الحذف حفاظاً على الأثر والترقيم).

    الترتيب العكسي للدورة: فاتورة ← استلام ← أمر شراء ← عرض سعر ← طلب شراء.
    - مرفوض إن كان مفوتراً (ألغِ الفاتورة أولاً) أو رصيداً افتتاحياً.
    - مسموح حتى بعد حركات لاحقة (بيع...): تُحذف حركة الاستلام دون أثر في الكارت،
      وقد يصبح الرصيد سالباً، ويبقى المتوسط القائم إن تعذّر عكسه.
    - يعكس الكمية والتكلفة المتوسطة والمخزون بالمستودع، ويُلغي قيد الاستلام،
      ويُرجع حالة أمر الشراء (لا يبقى «مستلماً»).
    """
    grn = db.query(GoodsReceipt).filter(GoodsReceipt.grn_number == grn_number).first()
    if not grn:
        raise HTTPException(status_code=404, detail="إذن الاستلام غير موجود")
    if grn.invoice_status == "cancelled":
        raise HTTPException(status_code=400, detail="إذن الاستلام ملغى بالفعل")
    if grn.invoice_status == "opening":
        raise HTTPException(status_code=400, detail="إذن رصيد افتتاحي منشأ من النظام — لا يُلغى من هنا")
    if grn.invoice_status == "invoiced":
        inv = (
            db.query(PurchaseInvoice.inv_number)
            .filter(PurchaseInvoice.grn_number == grn.grn_number, PurchaseInvoice.status != "cancelled")
            .first()
        )
        raise HTTPException(
            status_code=400,
            detail="لا يمكن إلغاء الاستلام: مرتبط بفاتورة" + (f" {inv[0]}" if inv else "") + ". ألغِ الفاتورة أولاً.",
        )
    try:
        _cancel_grn_effects(db, grn, current_user)
        db.commit()
        db.refresh(grn)
        return grn
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


def _cancel_grn_effects(db: Session, grn, current_user):
    """عكس أثر إذن الاستلام (مخزون/متوسط/قيد/أمر شراء) دون commit — يُستخدم من الإلغاء ومن التعديل الكامل الذرّي."""
    if True:
        for old_line in db.query(GoodsReceiptLine).filter(GoodsReceiptLine.grn_number == grn.grn_number).all():
            item = db.query(Item).filter(Item.id == old_line.item_id).first()
            new_avg = None
            if item and item.is_free_text:
                continue                         # بند حر: لا أثر مخزني يُعكس
            if item:
                old_qty, old_avg = _to_float(item.qty), _to_float(item.avg_cost)
                line_qty, line_cost = _to_float(old_line.qty), _to_float(old_line.unit_cost)
                new_qty = old_qty - line_qty          # قد يصبح سالباً إن بيعت الكمية لاحقاً
                remaining_value = (old_qty * old_avg) - (line_qty * line_cost)
                # المتوسط: يُعكس أثر هذا الاستلام إن كان الناتج منطقياً، وإلا يبقى المتوسط القائم
                new_avg = (remaining_value / new_qty) if (new_qty > 0 and remaining_value > 0) else old_avg
                item.qty = new_qty
                item.avg_cost = new_avg
            own = (
                db.query(StockMove)
                .filter(StockMove.item_id == old_line.item_id, StockMove.reference == f"GRN-{grn.grn_number}")
                .all()
            )
            for mv in own:
                # الحركات اللاحقة يُعدَّل رصيدها التراكمي بعد حذف حركة الاستلام
                db.query(StockMove).filter(StockMove.item_id == old_line.item_id, StockMove.id > mv.id).update(
                    {StockMove.balance_after: StockMove.balance_after - mv.qty}, synchronize_session=False)
                db.delete(mv)
            if grn.warehouse_id:
                _adjust_warehouse_stock(
                    db, old_line.item_id, grn.warehouse_id, grn.location_id,
                    -_to_float(old_line.qty), new_avg if new_avg is not None else 0, allow_negative=True,
                )
        if grn.journal_entry_id:
            entry = db.query(JournalEntry).filter(JournalEntry.id == grn.journal_entry_id).first()
            if entry and entry.status == "posted":
                entry.status = "cancelled"
        grn.invoice_status = "cancelled"
        _log_activity(db, "goods_receipt", grn.grn_number, "cancelled", _user_label(current_user),
                      f"أمر الشراء: {grn.po_number}" if grn.po_number else None)
        db.flush()
        if grn.po_number:
            po = db.query(PurchaseOrder).filter(PurchaseOrder.po_number == grn.po_number).first()
            if po:
                _refresh_po_status(db, po)


@grn_router.delete("/{grn_number}/purge")
def purge_cancelled_grn(
    grn_number: str,
    db: Session = Depends(get_db),
    current_user=Depends(require_permission("purchasing", "delete")),
):
    """حذف نهائي لإذن استلام **ملغى** (لبيئات التجربة). معطّل افتراضياً ويُفعَّل بـ ALLOW_PURGE_CANCELLED."""
    if not _purge_enabled():
        raise HTTPException(status_code=403, detail="الحذف النهائي غير مفعّل على هذا النظام")
    grn = db.query(GoodsReceipt).filter(GoodsReceipt.grn_number == grn_number).first()
    if not grn:
        raise HTTPException(status_code=404, detail="إذن الاستلام غير موجود")
    if grn.invoice_status != "cancelled":
        raise HTTPException(status_code=400, detail="لا يُحذف نهائياً إلا إذن الاستلام الملغى")
    if db.query(PurchaseInvoice.inv_number).filter(PurchaseInvoice.grn_number == grn_number).first():
        raise HTTPException(status_code=409, detail="توجد فاتورة (ملغاة) مرتبطة به: احذفها نهائياً أولاً")
    try:
        entry_id = grn.journal_entry_id
        db.query(GoodsReceiptLine).filter(GoodsReceiptLine.grn_number == grn_number).delete()
        db.delete(grn)
        db.flush()
        _drop_cancelled_entry(db, entry_id)
        _log_activity(db, "goods_receipt", grn_number, "purged", _user_label(current_user), None)
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=500, detail="تعذّر الحذف النهائي لإذن الاستلام")
    return {"purged": grn_number}


# =========================================================
# ضريبة فاتورة المشتريات + الترحيل المحاسبي التلقائي
# =========================================================

def _resolve_invoice_tax(db: Session, lines_total: float, tax_type_code, tax_calc_method):
    """يحدد صافي قيمة الأصناف ومبلغ الضريبة وإجمالي الفاتورة بناءً على
    نوع الضريبة المختار وطريقة الاحتساب (متضمنة/غير متضمنة). عند عدم
    اختيار ضريبة، الصافي = الإجمالي = مجموع الأصناف كما كان سابقاً."""
    if not tax_type_code:
        total = round(lines_total, 2)
        return total, 0.0, total, None

    tax_type = (
        db.query(TaxType)
        .filter(TaxType.code == tax_type_code, TaxType.is_active.is_(True))
        .first()
    )
    if not tax_type:
        raise HTTPException(
            status_code=404,
            detail=f"نوع الضريبة {tax_type_code} غير موجود أو غير مفعّل",
        )

    rate = _to_float(tax_type.rate)
    if tax_calc_method == "inclusive":
        subtotal = (lines_total / (1 + rate / 100)) if rate else lines_total
        tax_amount = lines_total - subtotal
    else:
        subtotal = lines_total
        tax_amount = lines_total * rate / 100

    subtotal = round(subtotal, 2)
    tax_amount = round(tax_amount, 2)
    total = round(subtotal + tax_amount, 2)
    return subtotal, tax_amount, total, tax_type


def _post_purchase_invoice_journal(
    db: Session,
    invoice: PurchaseInvoice,
    grn,
    subtotal: float,
    tax_amount: float,
    total: float,
    tax_type,
    tax_parts=None,
    discount_parts=None,
    adjustment: float = 0.0,
    reuse_entry_id=None,
    po_discount_ex: float = 0.0,
    free_cost: float = 0.0,
):
    """يرحّل القيد المحاسبي التلقائي لفاتورة المشتريات.

    البنية (القيد دائماً متوازن: مجموع المدين = مجموع الدائن):
      مدين  المخزون (أو «بضاعة مستلمة غير مفوترة» إن وُجد قيد استلام سابق) = الصافي + الخصم  [أي الإجمالي قبل الخصم]
      مدين  حساب ضريبة المدخلات (سطر لكل نوع ضريبة) على الصافي بعد الخصم
      دائن  «خصم مكتسب على المشتريات» (حساب مقابل للمخزون) = الخصم قبل الضريبة (سطر لخصم الأصناف وسطر لخصم الفاتورة)
      مدين/دائن «فروقات وتسويات المشتريات» = التسوية بعد الضريبة (موجبة = مدين، سالبة = دائن)
      دائن  حساب المورد = إجمالي الفاتورة (بعد الخصم والضريبة والتسوية)
    فيبقى صافي المخزون (المخزون − الخصم المكتسب) = تكلفة الأصناف بعد الخصم."""
    inventory_code = get_default_account(db, "inventory")
    inventory_account = db.query(Account).filter(Account.code == inventory_code).first()
    if not inventory_account:
        raise HTTPException(
            status_code=400,
            detail=f"حساب المخزون ({inventory_code}) غير موجود بدليل الحسابات — لا يمكن ترحيل القيد المحاسبي للفاتورة. "
                   "يرجى إنشاء الحساب أولاً من شاشة دليل الحسابات.",
        )

    use_grni = bool(grn and grn.journal_entry_id)
    grni_account = None
    if use_grni:
        grni_code = get_default_account(db, "grni")
        grni_account = db.query(Account).filter(Account.code == grni_code).first()
        if not grni_account:
            raise HTTPException(
                status_code=400,
                detail=f"حساب (بضاعة مستلمة غير مفوترة - {grni_code}) غير موجود بدليل الحسابات — "
                       "لا يمكن ترحيل القيد المحاسبي للفاتورة. يرجى تطبيق تحديث دليل الحسابات أولاً.",
            )

    supplier = db.query(Supplier).filter(Supplier.code == invoice.supplier_code).first()
    payable_account_code = (supplier.account_code if supplier and supplier.account_code else None) or get_default_account(db, "payable", "211")
    payable_account = db.query(Account).filter(Account.code == payable_account_code).first()
    if not payable_account:
        raise HTTPException(
            status_code=400,
            detail=f"الحساب المحاسبي المرتبط بالمورد ({payable_account_code}) غير موجود بدليل الحسابات.",
        )

    discount_parts = [(lbl, round(a, 2)) for lbl, a in (discount_parts or []) if a and round(a, 2)]
    discount_ex = round(sum(a for _, a in discount_parts), 2)
    adjustment = round(adjustment or 0, 2)

    discount_account = adjustment_account = None
    if discount_ex:
        dcode = get_default_account(db, "purchase_discount")
        discount_account = db.query(Account).filter(Account.code == dcode).first()
        if not discount_account:
            raise HTTPException(400, f"حساب «خصم مكتسب على المشتريات» ({dcode}) غير موجود بدليل الحسابات — طبّق الترحيل 059 أو اضبطه من إعدادات الحسابات.")
    if adjustment:
        acode = get_default_account(db, "purchase_adjustment")
        adjustment_account = db.query(Account).filter(Account.code == acode).first()
        if not adjustment_account:
            raise HTTPException(400, f"حساب «فروقات وتسويات المشتريات» ({acode}) غير موجود بدليل الحسابات — طبّق الترحيل 059 أو اضبطه من إعدادات الحسابات.")

    # ضريبة: قائمة (نوع، مبلغ) — سطر لكل نوع (على مستوى السطر) أو نوع واحد على مستوى الفاتورة
    if tax_parts is None:
        tax_parts = [(tax_type, tax_amount)] if (tax_type is not None and tax_amount) else []
    tax_parts = [(t, round(a, 2)) for t, a in tax_parts if a]
    tax_rows, folded, folded_type = [], 0.0, None
    for t, a in tax_parts:
        acc = _tax_acct(db, t)
        if acc:
            tax_rows.append((t, a, acc))
        else:
            folded += a
            folded_type = t if folded_type is None else folded_type
    folded = round(folded, 2)

    entry = JournalEntry(
        entry_date=invoice.inv_date,
        description=f"فاتورة مشتريات {invoice.inv_number} — المورد {invoice.supplier_code}",
        source_type="purchase_invoice",
        source_ref=invoice.inv_number,
        invoice_number=invoice.inv_number,
        supplier_code=invoice.supplier_code,
        status="posted",
        cost_center_code=invoice.cost_center_code,
        total_amount=total,
    )
    entry = _adopt_entry(db, entry, reuse_entry_id)

    main_account_code = grni_account.code if use_grni else inventory_account.code
    main_desc = (
        f"تسوية بضاعة مستلمة غير مفوترة — فاتورة {invoice.inv_number} ({grn.grn_number})"
        if use_grni else
        f"مخزون — فاتورة مشتريات {invoice.inv_number}"
    )

    line_no = 1

    def add(account_code, debit, credit, desc, **kw):
        nonlocal line_no
        db.add(JournalEntryLine(entry_id=entry.id, line_no=line_no, account_code=account_code,
                                debit=debit, credit=credit, line_description=desc, **kw))
        line_no += 1

    # ضريبة بلا حساب مرتبط: تُطوى في تكلفة المخزون (سطر مستقل عند وجود GRNI حتى لا تختلط بمبلغ الإقفال)
    # خصم أمر الشراء: استلام GRN سُجّل بالصافي، فيُقفل GRNI بالصافي ويُضاف الفرق إلى المخزون مقابل «خصم مكتسب» (نفس منطق الإجمالي قبل الخصم)
    po_discount_ex = round(po_discount_ex or 0, 2) if use_grni else 0.0
    free_cost = round(free_cost or 0, 2)
    cogs_account = None
    if free_cost:
        ccode = get_default_account(db, "cogs")
        cogs_account = db.query(Account).filter(Account.code == ccode).first()
        if not cogs_account:
            raise HTTPException(400, f"حساب «تكلفة المبيعات» ({ccode}) غير موجود بدليل الحسابات — لا يمكن ترحيل البنود الحرة. أنشئه أو اضبطه من إعدادات الحسابات.")
    main_debit = round(subtotal + discount_ex - po_discount_ex + (0 if use_grni else folded) - free_cost, 2)
    main_kw = {}
    if not use_grni and folded and folded_type is not None and len(tax_parts) == 1:
        main_kw = dict(tax_type_code=folded_type.code, tax_rate=folded_type.rate, tax_amount=folded)
    if main_debit:
        add(main_account_code, main_debit, 0, main_desc, **main_kw)
    if free_cost:
        add(cogs_account.code, free_cost, 0, f"تكلفة مبيعات — بنود حرة غير مخزنية — فاتورة {invoice.inv_number}")
    if use_grni and folded:
        kw = {}
        if len(tax_parts) == 1 and folded_type is not None:
            kw = dict(tax_type_code=folded_type.code, tax_rate=folded_type.rate, tax_amount=folded)
        add(inventory_account.code, folded, 0,
            f"تسوية تكلفة (ضريبة غير مربوطة بحساب) — فاتورة {invoice.inv_number}", **kw)
    if po_discount_ex:
        add(inventory_account.code, po_discount_ex, 0, f"المخزون بالإجمالي قبل خصم أمر الشراء — فاتورة {invoice.inv_number}")
    for t, a, acc in tax_rows:
        add(acc.code, a, 0, f"ضريبة مشتريات (مدخلات) {t.code} — فاتورة {invoice.inv_number}",
            tax_type_code=t.code, tax_rate=t.rate, tax_amount=a)
    for lbl, a in discount_parts:
        add(discount_account.code, 0, a, f"{lbl} — فاتورة {invoice.inv_number}")
    if adjustment:
        if adjustment > 0:
            add(adjustment_account.code, adjustment, 0, f"تسوية بعد الضريبة (زيادة) — فاتورة {invoice.inv_number}" + (f": {invoice.adjustment_note}" if invoice.adjustment_note else ""))
        else:
            add(adjustment_account.code, 0, -adjustment, f"تسوية بعد الضريبة (نقص) — فاتورة {invoice.inv_number}" + (f": {invoice.adjustment_note}" if invoice.adjustment_note else ""))
    add(payable_account.code, 0, total, f"مستحق للمورد {invoice.supplier_code} — فاتورة {invoice.inv_number}")

    # حماية: القيد يجب أن يتوازن، وإلا لا يُحفظ
    db.flush()
    _l = db.query(JournalEntryLine).filter(JournalEntryLine.entry_id == entry.id).all()
    _d, _c = round(sum(float(x.debit or 0) for x in _l), 2), round(sum(float(x.credit or 0) for x in _l), 2)
    if abs(_d - _c) > 0.01:
        raise HTTPException(500, f"القيد غير متوازن (مدين {_d} / دائن {_c}) — لم تُحفظ الفاتورة")

    invoice.journal_entry_id = entry.id
    return entry


# =========================================================
# PURCHASE INVOICE
# =========================================================
@pinv_router.get("", response_model=list[PurchaseInvoiceOut])
def list_purchase_invoices(db: Session = Depends(get_db)):
    rows = (
        db.query(PurchaseInvoice)
        .order_by(
            PurchaseInvoice.inv_date.desc(),
            PurchaseInvoice.inv_number.desc(),
        )
        .all()
    )
    rets = dict(
        db.query(PurchaseReturn.inv_number, func.coalesce(func.sum(PurchaseReturn.total), 0))
        .filter(PurchaseReturn.status != "cancelled")
        .group_by(PurchaseReturn.inv_number).all()
    )
    for r in rows:   # إجمالي المرتجعات الفعّالة والصافي بعدها (للعرض في قائمة الفواتير)
        rt = round(_to_float(rets.get(r.inv_number, 0)), 2)
        r.returned_total = rt
        r.net_total = round(_to_float(r.total) - rt, 2)
    _enrich_invoice_list(db, rows)
    return rows


def _enrich_invoice_list(db: Session, rows):
    """حقول مشتقة لقائمة الفواتير (للبحث والفلترة): حالة السداد، المصدر، حالة التسليم، الفرع.
    كلها تُحسب بالدفعة (استعلامات مجمّعة) دون استعلام لكل فاتورة."""
    if not rows:
        return
    today = date.today()
    paid = dict(
        db.query(SupplierPaymentAllocation.inv_number, func.coalesce(func.sum(SupplierPaymentAllocation.amount), 0))
        .join(SupplierPayment, SupplierPayment.payment_number == SupplierPaymentAllocation.payment_number)
        .filter(SupplierPayment.status != "cancelled")
        .group_by(SupplierPaymentAllocation.inv_number).all()
    )
    grns = {g.grn_number: g for g in db.query(GoodsReceipt).filter(GoodsReceipt.grn_number.in_({r.grn_number for r in rows})).all()}
    po_nums = {g.po_number for g in grns.values() if g.po_number}
    ordered, received = {}, {}
    if po_nums:
        ordered = dict(db.query(PurchaseOrderLine.po_number, func.coalesce(func.sum(PurchaseOrderLine.qty), 0))
                       .filter(PurchaseOrderLine.po_number.in_(po_nums)).group_by(PurchaseOrderLine.po_number).all())
        received = dict(db.query(GoodsReceipt.po_number, func.coalesce(func.sum(GoodsReceiptLine.qty), 0))
                        .join(GoodsReceiptLine, GoodsReceiptLine.grn_number == GoodsReceipt.grn_number)
                        .filter(GoodsReceipt.po_number.in_(po_nums), GoodsReceipt.invoice_status != "cancelled")
                        .group_by(GoodsReceipt.po_number).all())
    je_ids = {r.journal_entry_id for r in rows if r.journal_entry_id}
    branch_of = {}
    if je_ids:
        for jid, bname in (db.query(JournalEntry.id, Branch.name_ar).join(Branch, Branch.id == JournalEntry.branch_id)
                           .filter(JournalEntry.id.in_(je_ids)).all()):
            branch_of[jid] = bname
    for r in rows:
        g = grns.get(r.grn_number)
        total = _to_float(r.total)
        net = round(total - _to_float(getattr(r, "returned_total", 0)), 2)
        pd = round(_to_float(paid.get(r.inv_number, 0)), 2)
        r.paid_total = pd
        r.balance_due = round(max(net - pd, 0), 2) if r.status != "cancelled" else 0
        if r.status == "cancelled":
            ps = "cancelled"
        elif net <= 0.005:
            ps = "settled"            # مرتجعة بالكامل: لا مستحق
        elif pd <= 0.005:
            ps = "unpaid"
        elif pd > net + 0.005:
            ps = "overpaid"
        elif pd >= net - 0.005:
            ps = "paid"
        else:
            ps = "partial"
        r.pay_status = ps
        r.is_overdue = bool(ps in ("unpaid", "partial") and r.due_date and r.due_date < today)
        # المصدر
        r.po_number = g.po_number if g else None
        if g and g.po_number:
            r.source = "po"
        elif g and g.journal_entry_id is None and g.invoice_status != "opening":
            r.source = "direct"
        elif g and g.invoice_status == "opening":
            r.source = "opening"
        else:
            r.source = "grn"
        # التسليم
        ds = "delivered"
        if r.status == "cancelled":
            ds = "cancelled"
        elif total > 0 and _to_float(getattr(r, "returned_total", 0)) >= total - 0.005:
            ds = "returned"
        elif r.received_date and r.received_date > today:
            ds = "in_transit"
        elif g and g.po_number and _to_float(ordered.get(g.po_number, 0)) > _to_float(received.get(g.po_number, 0)) + 0.0001:
            ds = "partial"
        elif _to_float(getattr(r, "returned_total", 0)) > 0:
            ds = "part_returned"
        r.delivery_status = ds
        r.branch_name = branch_of.get(r.journal_entry_id)


@pinv_router.delete("/{inv_number}/purge")
def purge_cancelled_invoice(
    inv_number: str,
    db: Session = Depends(get_db),
    current_user=Depends(require_permission("purchasing", "delete")),
):
    """حذف نهائي لفاتورة مشتريات **ملغاة** (لبيئات التجربة). معطّل افتراضياً ويُفعَّل بـ ALLOW_PURGE_CANCELLED."""
    if not _purge_enabled():
        raise HTTPException(status_code=403, detail="الحذف النهائي غير مفعّل على هذا النظام")
    inv = db.query(PurchaseInvoice).filter(PurchaseInvoice.inv_number == inv_number).first()
    if not inv:
        raise HTTPException(status_code=404, detail="الفاتورة غير موجودة")
    if inv.status != "cancelled":
        raise HTTPException(status_code=400, detail="لا تُحذف نهائياً إلا الفاتورة الملغاة")
    if db.query(SupplierPaymentAllocation).filter(SupplierPaymentAllocation.inv_number == inv_number).first():
        raise HTTPException(status_code=409, detail="عليها مدفوعات مخصصة: لا تُحذف نهائياً")
    if db.query(PurchaseReturn).filter(PurchaseReturn.inv_number == inv_number).first():
        raise HTTPException(status_code=409, detail="عليها مرتجعات مشتريات: لا تُحذف نهائياً")
    try:
        entry_id = inv.journal_entry_id
        db.query(PurchaseInvoiceLine).filter(PurchaseInvoiceLine.inv_number == inv_number).delete()
        db.delete(inv)
        db.flush()
        _drop_cancelled_entry(db, entry_id)
        _log_activity(db, "purchase_invoice", inv_number, "purged", _user_label(current_user), None)
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=500, detail="تعذّر الحذف النهائي للفاتورة")
    return {"purged": inv_number}


@pinv_router.get("/aging-report")
def get_purchase_invoices_aging_report(db: Session = Depends(get_db)):
    """تقرير أعمار الديون: كل فاتورة مشتريات مرحّلة لسه عليها رصيد قائم
    (الإجمالي - المرتجعات - المدفوعات المرتبطة بها)، مصنَّفة حسب عدد
    أيام تجاوز تاريخ الاستحقاق."""
    today = date.today()
    buckets_order = ["current", "1-30", "31-60", "61-90", "90+"]
    totals_by_bucket = {b: 0.0 for b in buckets_order}
    by_supplier = {}
    rows = []

    invoices = (
        db.query(PurchaseInvoice)
        .filter(PurchaseInvoice.status == "posted")
        .order_by(PurchaseInvoice.inv_date.asc())
        .all()
    )

    for inv in invoices:
        returned = (
            db.query(func.coalesce(func.sum(PurchaseReturn.total), 0))
            .filter(
                PurchaseReturn.inv_number == inv.inv_number,
                PurchaseReturn.status != "cancelled",
            )
            .scalar()
        )
        paid = _invoice_paid_amount(db, inv.inv_number)
        outstanding = round(_to_float(inv.total) - _to_float(returned) - paid, 2)
        if outstanding <= 0.005:
            continue

        due = inv.due_date
        days_overdue = (today - due).days if due else 0

        if days_overdue <= 0:
            bucket = "current"
        elif days_overdue <= 30:
            bucket = "1-30"
        elif days_overdue <= 60:
            bucket = "31-60"
        elif days_overdue <= 90:
            bucket = "61-90"
        else:
            bucket = "90+"

        supplier = db.query(Supplier).filter(Supplier.code == inv.supplier_code).first()
        supplier_name = supplier.name if supplier else inv.supplier_code

        rows.append({
            "supplier_code": inv.supplier_code,
            "supplier_name": supplier_name,
            "inv_number": inv.inv_number,
            "inv_date": inv.inv_date,
            "due_date": due,
            "total": _to_float(inv.total),
            "returned": _to_float(returned),
            "outstanding": outstanding,
            "days_overdue": max(days_overdue, 0),
            "bucket": bucket,
        })

        totals_by_bucket[bucket] = round(totals_by_bucket[bucket] + outstanding, 2)

        sup_agg = by_supplier.setdefault(inv.supplier_code, {
            "supplier_code": inv.supplier_code,
            "supplier_name": supplier_name,
            "total_outstanding": 0.0,
            "invoice_count": 0,
            **{b: 0.0 for b in buckets_order},
        })
        sup_agg["total_outstanding"] = round(sup_agg["total_outstanding"] + outstanding, 2)
        sup_agg["invoice_count"] += 1
        sup_agg[bucket] = round(sup_agg[bucket] + outstanding, 2)

    supplier_summary = sorted(by_supplier.values(), key=lambda s: -s["total_outstanding"])
    rows.sort(key=lambda r: (-r["days_overdue"], r["supplier_name"]))

    return {
        "as_of": today,
        "invoices": rows,
        "totals_by_bucket": totals_by_bucket,
        "grand_total_outstanding": round(sum(totals_by_bucket.values()), 2),
        "supplier_summary": supplier_summary,
    }


@pinv_router.post("", response_model=PurchaseInvoiceOut, status_code=201)
def create_purchase_invoice(
    payload: PurchaseInvoiceIn,
    db: Session = Depends(get_db),
    actor: Optional[str] = Query(None, description="اسم مستخدم النظام الذي نفّذ العملية (لسجل النشاط)"),
    current_user=Depends(get_current_user),
):
    return _create_purchase_invoice_core(payload, db, actor, current_user)


def _create_purchase_invoice_core(payload, db, actor, current_user, line_meta=None, direct=False, existing=None, commit=True):
    """line_meta (اختياري، للفاتورة المباشرة): قائمة بنفس ترتيب أسطر الاستلام، لكل سطر:
    gross_unit_cost, discount_pct, discount_amount, tax_type, tax_rate, tax_amount, subtotal
    — فتُحسب الفاتورة من الأسطر (خصم وضريبة لكل سطر) بدل ضريبة واحدة على الفاتورة."""
    grn = (
        db.query(GoodsReceipt)
        .filter(GoodsReceipt.grn_number == payload.grn_number)
        .first()
    )
    if not grn:
        raise HTTPException(
            status_code=404,
            detail=f"إذن الاستلام {payload.grn_number} غير موجود",
        )

    if grn.invoice_status == "cancelled":
        raise HTTPException(status_code=400, detail="إذن الاستلام ملغى ولا يمكن فوترته")

    if grn.invoice_status == "opening":
        raise HTTPException(status_code=400, detail="إذن رصيد افتتاحي لا يُفوتر")

    _ps = pset.get_settings(db)
    if existing is None or existing.inv_date != payload.inv_date:
        pset.check_doc_date(_ps, payload.inv_date, "الفاتورة")
    _check_supplier_invoice_policy(db, _ps, grn.supplier_code, payload.supplier_inv_number,
                                   exclude_inv=(existing.inv_number if existing is not None else None))

    if grn.invoice_status == "invoiced":
        raise HTTPException(
            status_code=400,
            detail="تم إنشاء فاتورة لهذا إذن الاستلام من قبل",
        )

    grn_lines = (
        db.query(GoodsReceiptLine)
        .filter(GoodsReceiptLine.grn_number == grn.grn_number)
        .order_by(GoodsReceiptLine.id)
        .all()
    )
    if not grn_lines:
        raise HTTPException(
            status_code=400,
            detail="إذن الاستلام لا يحتوي على أصناف",
        )
    if line_meta is not None and len(line_meta) != len(grn_lines):
        raise HTTPException(status_code=500, detail="عدم تطابق أسطر الفاتورة مع أسطر الاستلام")

    if payload.cost_center_code:
        cost_center = (
            db.query(CostCenter)
            .filter(CostCenter.code == payload.cost_center_code)
            .first()
        )
        if not cost_center:
            raise HTTPException(
                status_code=404,
                detail=f"مركز التكلفة {payload.cost_center_code} غير موجود",
            )

    payment_terms_days = payload.payment_terms_days
    if payment_terms_days is None:
        supplier = (
            db.query(Supplier)
            .filter(Supplier.code == grn.supplier_code)
            .first()
        )
        payment_terms_days = (supplier.payment_terms_days or 0) if supplier else 0

    try:
        _inv_kw = dict(
            inv_date=payload.inv_date,
            received_date=payload.received_date or (payload.inv_date if direct else grn.grn_date),
            grn_number=grn.grn_number,
            supplier_code=grn.supplier_code,
            supplier_inv_number=payload.supplier_inv_number,
            payment_terms_days=payment_terms_days,
            cost_center_code=payload.cost_center_code,
            total=0,
            status="posted",
        )
        _who_now = _user_label(current_user) if current_user is not None and hasattr(current_user, "username") else actor
        if existing is not None:          # تعديل في المكان: نفس رقم الفاتورة (يبقى منشئها الأصلي)
            invoice = existing
            for _k, _v in _inv_kw.items():
                setattr(invoice, _k, _v)
            for _k in ("match_diff", "match_notes", "match_approved_by", "supplier_total"):
                setattr(invoice, _k, None)
            invoice.updated_by = _who_now
        else:
            invoice = PurchaseInvoice(
                inv_number=_next_document_number(db, PurchaseInvoice, "inv_number", "INV"),
                created_by=_who_now, **_inv_kw,
            )
            db.add(invoice)
        db.flush()

        total = 0.0
        tax_parts = None
        adjustment = round(_to_float(getattr(payload, "adjustment_amount", 0)), 2)
        invoice.adjustment_amount = adjustment
        invoice.adjustment_note = (getattr(payload, "adjustment_note", None) or None)
        if existing is None or getattr(payload, "custom_fields", None) is not None:
            from app.core import custom_fields as _cfm
            invoice.custom_fields = _cfm.validate_values(db, getattr(payload, "custom_fields", None) or {}, exclude_inv=invoice.inv_number)
        grn_value = round(sum(_to_float(l.qty) * _to_float(l.unit_cost) for l in grn_lines), 2)
        grn_inv_disc, grn_allocs = 0.0, {}
        if line_meta is None:
            grn_inv_disc = _calc_invoice_discount(grn_value, getattr(payload, "invoice_discount_pct", 0), getattr(payload, "invoice_discount_amount", 0))
            if grn_inv_disc and grn_value > 0:
                _left = grn_inv_disc
                _vals = [(idx, _to_float(l.qty) * _to_float(l.unit_cost)) for idx, l in enumerate(grn_lines)]
                _last = max(i_ for i_, v_ in _vals if v_ > 0)
                for idx, v_ in _vals:
                    a_ = 0.0
                    if v_ > 0:
                        a_ = _left if idx == _last else round(grn_inv_disc * v_ / grn_value, 2)
                        a_ = min(a_, round(v_, 2), _left)
                    grn_allocs[idx] = a_
                    _left = round(_left - a_, 2)
        # خصم أمر الشراء لكل صنف (للوحدة الأساسية وقبل الضريبة): يُظهَر في الفاتورة ويُرحَّل إلى «خصم مكتسب»
        po_unit_disc, po_total_disc, free_cost = {}, 0.0, 0.0
        if line_meta is None and grn.po_number:
            _po = db.query(PurchaseOrder).filter(PurchaseOrder.po_number == grn.po_number).first()
            _incl_po = _po is not None and (_po.tax_calc_method or "exclusive") == "inclusive"
            _acc = {}
            for _pl in db.query(PurchaseOrderLine).filter(PurchaseOrderLine.po_number == grn.po_number).all():
                _q = _to_float(_pl.qty)
                if _q <= 0 or _to_float(_pl.discount_amount) <= 0:
                    continue
                _d = _to_float(_pl.discount_amount)
                if _incl_po and _to_float(_pl.tax_rate):
                    _d = _d / (1 + _to_float(_pl.tax_rate) / 100)
                _a = _acc.setdefault(_pl.item_id, [0.0, 0.0])
                _a[0] += _d
                _a[1] += _q
            po_unit_disc = {k: v[0] / v[1] for k, v in _acc.items() if v[1] > 0}
        for idx, line in enumerate(grn_lines):
            qty = _to_float(line.qty)
            unit_cost = _to_float(line.unit_cost)
            extra = {}
            if line_meta is not None:
                lm = line_meta[idx]
                if lm.get("free"):
                    free_cost += lm["gross_ex"] + (lm["tax_amount"] if (lm["tax_type"] is not None and not _tax_acct(db, lm["tax_type"])) else 0.0)
                    extra["description"] = lm.get("description")
                extra.update(
                    gross_unit_cost=lm["gross_unit_cost"], discount_pct=lm["discount_pct"],
                    discount_amount=lm["discount_amount"],
                    tax_type_code=(lm["tax_type"].code if lm["tax_type"] else None),
                    tax_rate=lm["tax_rate"], tax_amount=lm["tax_amount"], alloc_discount=lm["alloc"],
                )
            elif grn_allocs.get(idx) or po_unit_disc.get(line.item_id):
                # فاتورة على إذن استلام: خصم أمر الشراء (على السطر) + نصيب السطر من خصم الفاتورة — يُسجَّلان وتُحسب التكلفة الصافية (يستخدمها المرتجع)
                _ud = po_unit_disc.get(line.item_id, 0.0)
                _gross = unit_cost + _ud
                extra = dict(gross_unit_cost=_gross)
                if _ud:
                    extra.update(discount_amount=round(_ud * qty, 2), discount_pct=round(_ud / _gross * 100, 4) if _gross else 0)
                    po_total_disc += round(_ud * qty, 2)
                al = grn_allocs.get(idx, 0)
                if al:
                    extra["alloc_discount"] = al
                    unit_cost = round((qty * unit_cost - al) / qty, 4) if qty else unit_cost
            db.add(
                PurchaseInvoiceLine(
                    inv_number=invoice.inv_number,
                    item_id=line.item_id,
                    qty=qty,
                    unit_cost=unit_cost,
                    entry_unit=getattr(line, "entry_unit", None),
                    entry_factor=getattr(line, "entry_factor", None),
                    **extra,
                )
            )
            total += qty * unit_cost

        disc_parts = []
        if line_meta is not None:
            subtotal = round(sum(m["subtotal"] for m in line_meta), 2)
            tax_amount = round(sum(m["tax_amount"] for m in line_meta), 2)
            total = round(subtotal + tax_amount + adjustment, 2)
            if total < 0:
                raise HTTPException(400, "التسوية تجعل إجمالي الفاتورة سالباً")
            disc_parts = [("خصم على الأصناف", sum(m["line_disc_ex"] for m in line_meta)),
                          ("خصم على الفاتورة", sum(m["inv_disc_ex"] for m in line_meta))]
            invoice.gross_total = round(sum(m["gross_ex"] for m in line_meta), 2)
            invoice.invoice_discount_pct = _to_float(getattr(payload, "invoice_discount_pct", 0))
            invoice.invoice_discount_amount = round(sum(m["alloc"] for m in line_meta), 2)
            by_type = {}
            for m in line_meta:
                if m["tax_type"] is not None and m["tax_amount"]:
                    t = by_type.setdefault(m["tax_type"].code, [m["tax_type"], 0.0])
                    t[1] += m["tax_amount"]
            tax_parts = [(t, round(a, 2)) for t, a in by_type.values()]
            tax_type = max(tax_parts, key=lambda x: x[1])[0] if tax_parts else None
            invoice.discount_total = round(sum(d for _, d in disc_parts), 2)
        else:
            subtotal, tax_amount, total, tax_type = _resolve_invoice_tax(
                db, round(grn_value - grn_inv_disc, 2), payload.tax_type_code, payload.tax_calc_method
            )
            _incl = (payload.tax_calc_method or "exclusive") == "inclusive" and tax_type is not None and _to_float(tax_type.rate)
            _d_ex = round(grn_inv_disc / (1 + _to_float(tax_type.rate) / 100), 2) if _incl else grn_inv_disc
            po_total_disc = round(po_total_disc, 2)
            disc_parts = ([("خصم أمر الشراء (على الأصناف)", po_total_disc)] if po_total_disc else []) + ([("خصم على الفاتورة", _d_ex)] if _d_ex else [])
            total = round(total + adjustment, 2)
            if total < 0:
                raise HTTPException(400, "التسوية تجعل إجمالي الفاتورة سالباً")
            invoice.gross_total = round(subtotal + _d_ex + po_total_disc, 2)
            invoice.invoice_discount_pct = _to_float(getattr(payload, "invoice_discount_pct", 0))
            invoice.invoice_discount_amount = grn_inv_disc
            invoice.discount_total = round(_d_ex + po_total_disc, 2)
        invoice.subtotal = subtotal
        invoice.tax_amount = tax_amount
        invoice.tax_type_code = tax_type.code if tax_type else None
        invoice.total = total
        if hasattr(current_user, "role_rel"):
            from app.role_limits import check_limits
            check_limits(db, current_user, purchase_total=float(total or 0))

        # المطابقة الثلاثية: إجمالي فاتورة المورد الورقية مقابل إجمالي النظام
        match_note = ""
        if payload.supplier_total is not None:
            m = evaluate_invoice_match(total, payload.supplier_total, pset.get_settings(db)["invoiceMatchTolerancePct"])
            invoice.supplier_total = round(float(payload.supplier_total), 2)
            invoice.match_diff = m["diff"]
            invoice.match_status = m["status"]
            if m["status"] == "variance":
                msg = (f"إجمالي فاتورة المورد {invoice.supplier_total:.2f} يختلف عن إجمالي النظام "
                       f"{float(total):.2f} بفارق {m['diff']:+.2f} (المسموح ±{m['allowed']:.2f})")
                if not _can_approve(current_user):
                    raise HTTPException(status_code=403, detail=msg + ". اعتماد الفرق يتطلب صلاحية «اعتماد» على المشتريات")
                if not (payload.match_reason or "").strip():
                    raise HTTPException(status_code=400, detail=msg + ". اكتب سبب الفرق قبل الترحيل")
                invoice.match_notes = payload.match_reason.strip()
                invoice.match_approved_by = _user_label(current_user)
                match_note = f" — فرق مطابقة {m['diff']:+.2f} ({invoice.match_notes})"
        else:
            invoice.match_status = "unchecked"
        grn.invoice_status = "invoiced"

        _post_purchase_invoice_journal(db, invoice, grn, subtotal, tax_amount, total, tax_type, tax_parts, disc_parts, adjustment,
                                       reuse_entry_id=(invoice.journal_entry_id if existing is not None else None),
                                       po_discount_ex=(po_total_disc if line_meta is None else 0.0),
                                       free_cost=round(free_cost, 2))

        if existing is None:
          _audit(
            db, "purchase_invoice", invoice.inv_number, "created", current_user,
            f"إنشاء الفاتورة {'المباشرة ' if direct else ''}على الاستلام {grn.grn_number} — الإجمالي {total:,.2f}{match_note}",
            after={"المورد": invoice.supplier_code, "الإجمالي قبل الخصم": float(invoice.gross_total or 0),
                   "الخصم": float(invoice.discount_total or 0), "الصافي قبل الضريبة": round(float(subtotal), 2),
                   "الضريبة": round(float(tax_amount), 2), "التسوية بعد الضريبة": adjustment,
                   "الإجمالي": round(float(total), 2), "رقم فاتورة المورد": invoice.supplier_inv_number or "—"},
            links=[{"type": "goods_receipt", "ref": grn.grn_number},
                   {"type": "journal_entry", "ref": str(invoice.journal_entry_id)},
                   {"type": "supplier", "ref": invoice.supplier_code}]
                  + ([{"type": "purchase_order", "ref": grn.po_number}] if grn.po_number else []),
            fallback_actor=actor,
        )

        if commit:
            db.commit()
            db.refresh(invoice)
        else:
            db.flush()
        return invoice

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


def _calc_invoice_discount(base: float, pct, amt, label="الفاتورة") -> float:
    pct, amt = _to_float(pct), _to_float(amt)
    if pct < 0 or amt < 0:
        raise HTTPException(400, "الخصم لا يمكن أن يكون سالباً")
    if pct and amt:
        raise HTTPException(400, f"خصم {label}: اختر نسبة أو مبلغاً وليس الاثنين معاً")
    if pct > 100:
        raise HTTPException(400, f"خصم {label}: النسبة أكبر من 100%")
    d = round(base * pct / 100, 2) if pct else round(amt, 2)
    if d > base + 0.005:
        raise HTTPException(400, f"خصم {label} ({d:,.2f}) أكبر من قيمة الأصناف ({base:,.2f})")
    return min(d, round(base, 2))


def _price_direct_lines(db: Session, payload):
    """يحسب لكل سطر: الإجمالي، خصم السطر، نصيبه من خصم الفاتورة (قبل الضريبة)، الضريبة (نوع السطر أو الافتراضي أو معفى).
    تكلفة المخزون = الصافي بعد كل الخصومات وقبل الضريبة (÷ الكمية).
    يعيد (line_meta, أسطر الاستلام بتكلفة صافية)."""
    taxes = {}

    def tax_of(code):
        if not code:
            return None
        if code not in taxes:
            t = db.query(TaxType).filter(TaxType.code == code, TaxType.is_active.is_(True)).first()
            if not t:
                raise HTTPException(404, f"نوع الضريبة {code} غير موجود أو غير مفعّل")
            taxes[code] = t
        return taxes[code]

    inclusive = (payload.tax_calc_method or "exclusive") == "inclusive"
    rows = []
    for l in payload.lines:
        qty, cost = _to_float(l.qty), _to_float(l.unit_cost)
        pct, amt = _to_float(getattr(l, "discount_pct", 0) or 0), _to_float(getattr(l, "discount_amount", 0) or 0)
        if pct < 0 or amt < 0:
            raise HTTPException(400, f"الخصم لا يمكن أن يكون سالباً (الصنف {l.item_code})")
        if pct and amt:
            raise HTTPException(400, f"الصنف {l.item_code}: اختر خصماً بنسبة أو بمبلغ وليس الاثنين معاً")
        if pct > 100:
            raise HTTPException(400, f"الصنف {l.item_code}: نسبة الخصم أكبر من 100%")
        gross = round(qty * cost, 2)
        disc = round(gross * pct / 100, 2) if pct else round(amt, 2)
        if disc > gross + 0.005:
            raise HTTPException(400, f"الصنف {l.item_code}: الخصم ({disc}) أكبر من قيمة السطر ({gross})")
        disc = min(disc, gross)
        lt = getattr(l, "tax_type_code", None)
        t = tax_of(payload.tax_type_code if lt is None else (lt or None))
        rows.append(dict(l=l, qty=qty, cost=cost, pct=pct, gross=gross, disc=disc, net=round(gross - disc, 2), t=t,
                         rate=_to_float(t.rate) if t else 0.0))

    # خصم الفاتورة (قبل الضريبة): يُوزَّع على الأسطر بنسبة صافي كل سطر، والباقي على آخر سطر
    base = round(sum(r["net"] for r in rows), 2)
    inv_disc = _calc_invoice_discount(base, getattr(payload, "invoice_discount_pct", 0), getattr(payload, "invoice_discount_amount", 0))
    left = inv_disc
    live = [r for r in rows if r["net"] > 0]
    for k, r in enumerate(rows):
        if inv_disc and base > 0 and r["net"] > 0:
            a = left if r is live[-1] else round(inv_disc * r["net"] / base, 2)
            a = min(a, r["net"], left)
        else:
            a = 0.0
        r["alloc"] = a
        left = round(left - a, 2)

    # ضريبة كل نوع تُحسب على إجمالي أصنافه، ويُحمَّل فرق التقريب على آخر سطر من نفس النوع
    for r in rows:
        net2 = round(r["net"] - r["alloc"], 2)
        r["net2"] = net2
        if r["t"] and inclusive and r["rate"]:
            r["sub"] = round(net2 / (1 + r["rate"] / 100), 2)
            r["tax"] = round(net2 - r["sub"], 2)
        else:
            r["sub"] = net2
            r["tax"] = round(net2 * r["rate"] / 100, 2) if r["t"] else 0.0
    groups = {}
    for r in rows:
        if r["t"] and r["rate"]:
            g = groups.setdefault(r["t"].code, dict(n=0.0, tax=0.0, rate=r["rate"], last=None))
            g["n"] += r["net2"]; g["tax"] += r["tax"]; g["last"] = r
    for g in groups.values():
        n = round(g["n"], 2)
        target = round(n - round(n / (1 + g["rate"] / 100), 2), 2) if inclusive else round(n * g["rate"] / 100, 2)
        diff = round(target - g["tax"], 2)
        if diff:
            g["last"]["tax"] = round(g["last"]["tax"] + diff, 2)
            if inclusive:
                g["last"]["sub"] = round(g["last"]["sub"] - diff, 2)

    meta, grn_lines = [], []
    for r in rows:
        net2, sub, tax = r["net2"], r["sub"], r["tax"]
        t, rate = r["t"], r["rate"]
        if t and inclusive and rate:
            gross_ex = round(r["gross"] / (1 + rate / 100), 2)
            net_ex = round(r["net"] / (1 + rate / 100), 2)
        else:
            gross_ex, net_ex = r["gross"], r["net"]
        meta.append(dict(gross_unit_cost=r["cost"], discount_pct=r["pct"], discount_amount=r["disc"], tax_type=t,
                         tax_rate=rate, tax_amount=tax, subtotal=sub, alloc=r["alloc"], gross_ex=gross_ex,
                         line_disc_ex=round(gross_ex - net_ex, 2), inv_disc_ex=round(net_ex - sub, 2)))
        _isfree = r["l"].item_code == FREE_CODE
        meta[-1]["free"] = _isfree
        meta[-1]["description"] = ((getattr(r["l"], "description", None) or "").strip() or None) if _isfree else None
        grn_lines.append(GRNLineIn(item_code=r["l"].item_code, qty=r["qty"], unit_cost=round(sub / r["qty"], 4) if r["qty"] else 0,
                                   entry_unit=getattr(r["l"], "entry_unit", None), entry_factor=getattr(r["l"], "entry_factor", None),
                                   description=getattr(r["l"], "description", None)))
    return meta, grn_lines



def _direct_invoice_core(payload, db, actor, current_user, commit=True, existing_inv=None, existing_grn=None, skip_policy=False):
    """منطق الفاتورة المباشرة: إذن استلام تلقائي + فاتورة + قيد. مع existing_* يُعدَّل نفس الإذن/الفاتورة (تعديل في المكان)."""
    _ps = pset.get_settings(db)
    if not _ps["directInvoiceEnabled"]:
        raise HTTPException(400, "الفاتورة المباشرة معطّلة في سياسة المشتريات")
    if not skip_policy:
        pset.check_doc_date(_ps, payload.inv_date, "الفاتورة")
    _check_supplier_invoice_policy(db, _ps, payload.supplier_code, payload.supplier_inv_number,
                                   exclude_inv=(existing_inv.inv_number if existing_inv is not None else None))
    if not _ps["allowZeroCostLines"]:
        _z = [l.item_code for l in payload.lines if _to_float(getattr(l, "unit_cost", 0)) <= 0]
        if _z:
            raise HTTPException(400, f"تكلفة الوحدة صفر في الأصناف ({'، '.join(_z[:5])}) — سياسة المشتريات لا تسمح بتكلفة صفرية")
    _fl = [l for l in payload.lines if l.item_code == FREE_CODE]
    if _fl:
        if not _ps.get("allowFreeTextItems"):
            raise HTTPException(400, "الإدخال الحر لمنتج غير مسجل غير مسموح — فعّله من إعدادات المشتريات (إدخال الفواتير)")
        if any(not (getattr(l, "description", None) or "").strip() for l in _fl):
            raise HTTPException(400, "اكتب اسم/وصف البند الحر")
    # خصم وضريبة لكل سطر: تكلفة المخزون = الصافي بعد الخصم وقبل الضريبة (÷ الكمية)
    line_meta, grn_lines_in = _price_direct_lines(db, payload)
    grn_payload = GoodsReceiptIn(
        grn_date=payload.inv_date,
        supplier_code=payload.supplier_code,
        po_number=None,
        reference=payload.reference or "فاتورة مباشرة (بدون دورة شراء)",
        warehouse_id=payload.warehouse_id,
        location_id=payload.location_id,
        lines=grn_lines_in,
    )
    # لا يُرحَّل قيد استلام مستقل هنا: الاستلام والفاتورة يحدثان بنفس
    # اللحظة (بدون فجوة زمنية حقيقية)، فيُكتفى بقيد الفاتورة المباشر
    # بخطوة واحدة (مدين المخزون مباشرة / دائن المورد) بدل المرور بحساب
    # "بضاعة مستلمة غير مفوترة" الذي يُفتح ويُقفل بلا فائدة في نفس اللحظة.
    grn = _create_grn_core(grn_payload, db, post_journal=False, commit=False, existing=existing_grn)

    inv_payload = PurchaseInvoiceIn(
        inv_date=payload.inv_date,
        received_date=payload.received_date or payload.inv_date,
        grn_number=grn.grn_number,
        supplier_inv_number=payload.supplier_inv_number,
        payment_terms_days=payload.payment_terms_days,
        cost_center_code=payload.cost_center_code,
        tax_type_code=payload.tax_type_code,
        tax_calc_method=payload.tax_calc_method,
        adjustment_amount=payload.adjustment_amount,
        adjustment_note=payload.adjustment_note,
        custom_fields=payload.custom_fields,
        invoice_discount_pct=payload.invoice_discount_pct,
        invoice_discount_amount=payload.invoice_discount_amount,
    )
    return _create_purchase_invoice_core(inv_payload, db, actor, current_user, line_meta, direct=True, existing=existing_inv, commit=commit)


@pinv_router.post(
    "/direct",
    response_model=PurchaseInvoiceOut,
    status_code=201,
)
def create_direct_purchase_invoice(
    payload: DirectPurchaseInvoiceIn,
    db: Session = Depends(get_db),
    actor: Optional[str] = Query(None, description="اسم مستخدم النظام الذي نفّذ العملية (لسجل النشاط)"),
    current_user=Depends(get_current_user),
):
    """
    إنشاء فاتورة مشتريات مباشرة دون المرور يدوياً بدورة الشراء الكاملة
    (طلب شراء ← عرض سعر ← أمر شراء ← استلام). يُنشئ الخادم إذن استلام
    مرتبط تلقائياً في الخلفية بنفس بيانات الفاتورة، حتى يبقى المخزون
    والتكلفة المتوسطة للأصناف والقيود المحاسبية اللاحقة صحيحة ومتتبَّعة
    تماماً كما لو تم إدخالها يدوياً، ثم يُرحّل الفاتورة على هذا الإذن
    فوراً في نفس العملية.
    """
    return _direct_invoice_core(payload, db, actor, current_user)


def _inv_item_agg(db: Session, inv_number: str, item_id: int):
    """تجميع أسطر الفاتورة لصنف واحد (قد يتكرر): (الكمية, متوسط التكلفة الصافية, نسبة الضريبة, كود الضريبة)."""
    rows = db.query(PurchaseInvoiceLine).filter(
        PurchaseInvoiceLine.inv_number == inv_number, PurchaseInvoiceLine.item_id == item_id).all()
    if not rows:
        return None
    tq = sum(_to_float(r.qty) for r in rows)
    tv = sum(_to_float(r.qty) * _to_float(r.unit_cost) for r in rows)
    tt = sum(_to_float(getattr(r, "tax_amount", 0) or 0) for r in rows)
    types = {r.tax_type_code for r in rows if getattr(r, "tax_type_code", None)}
    return (tq, (tv / tq) if tq else 0.0, (tt / tv) if tv else 0.0, (next(iter(types)) if len(types) == 1 else None))


def _recompute_return(db: Session, rt: PurchaseReturn, invoice: PurchaseInvoice):
    """يعيد تسعير مرتجع قائم على سعر الفاتورة الجديد (الكميات كما هي): أسطر + حركة المخزون + الإجماليات + القيد (في مكانه)."""
    rlines = db.query(PurchaseReturnLine).filter(PurchaseReturnLine.rt_number == rt.rt_number).all()
    prepared = []
    subtotal = 0.0
    for rl in rlines:
        agg = _inv_item_agg(db, invoice.inv_number, rl.item_id)
        if not agg:
            raise HTTPException(400, "صنف مرتجع غير موجود في الفاتورة المعدّلة")
        _tq, cost, rate, tcode = agg
        rl.unit_cost = cost
        for mv in db.query(StockMove).filter(StockMove.item_id == rl.item_id,
                                             StockMove.reference == f"PRT-{rt.rt_number}").all():
            mv.unit_cost = cost
        q = _to_float(rl.qty)
        subtotal += q * cost
        prepared.append((q, cost, rate, tcode))
    tax_type, tax_amount, tax_parts = None, 0.0, None
    if any(p[2] for p in prepared):
        by = {}
        for q, c, r, tc in prepared:
            if r and tc:
                by[tc] = by.get(tc, 0.0) + q * c * r
        tmap = {t.code: t for t in db.query(TaxType).filter(TaxType.code.in_(list(by))).all()} if by else {}
        tax_parts = [(tmap[c], round(a, 2)) for c, a in by.items() if c in tmap]
        tax_amount = round(sum(a for _, a in tax_parts), 2)
        tax_type = max(tax_parts, key=lambda x: x[1])[0] if tax_parts else None
    elif invoice.tax_type_code and _to_float(invoice.subtotal) > 0:
        tax_type = db.query(TaxType).filter(TaxType.code == invoice.tax_type_code).first()
        tax_amount = round(subtotal * (_to_float(invoice.tax_amount) / _to_float(invoice.subtotal)), 2)
    old_total = _to_float(rt.total)
    rt.subtotal = round(subtotal, 2)
    rt.tax_type_code = tax_type.code if tax_type else None
    rt.tax_amount = tax_amount
    rt.total = round(subtotal + tax_amount, 2)
    _post_purchase_return_journal(db, rt, rt.subtotal, tax_amount, rt.total, tax_type, tax_parts,
                                  reuse_entry_id=rt.journal_entry_id)
    return old_total, _to_float(rt.total)


def _upsert_settlement_entry(db: Session, inv: PurchaseInvoice, net: float, wanted_date, who: str):
    """قيد تسوية تكلفة المبيعات الناتج عن تعديل الفاتورة: مدين تكلفة المبيعات / دائن المخزون (يُعكس إن كان الصافي سالباً).
    قيد واحد لكل فاتورة يُحدَّث ولا يتراكم. تاريخه تاريخ الفاتورة، أو أول يوم مفتوح إن كانت الفترة مقفلة.
    يعيد (entry, date, moved_by_lock)."""
    entry = db.query(JournalEntry).filter(JournalEntry.id == inv.settlement_entry_id).first() if inv.settlement_entry_id else None
    if abs(net) < 0.005:
        if entry:
            db.query(JournalEntryLine).filter(JournalEntryLine.entry_id == entry.id).delete()
            db.delete(entry)
            inv.settlement_entry_id = None
        return None, None, False
    lock = acclock.get_lock(db)
    moved = False
    if entry:
        d = entry.entry_date            # التاريخ القائم يبقى (قد عدّله المستخدم يدوياً)
    else:
        d = wanted_date
        if lock and d <= lock:
            d, moved = acclock.first_open_day(lock), True
    cogs_code = get_default_account(db, "cogs")
    inv_code = get_default_account(db, "inventory", "123")
    amt = round(abs(net), 2)
    desc = f"تسوية تكلفة مبيعات — تعديل فاتورة المشتريات {inv.inv_number}"
    if not entry:
        entry = JournalEntry(entry_date=d, description=desc, source_type="purchase_edit", source_ref=inv.inv_number,
                             invoice_number=inv.inv_number, supplier_code=inv.supplier_code, status="posted",
                             total_amount=amt)
        db.add(entry)
        db.flush()
        inv.settlement_entry_id = entry.id
    else:
        entry.total_amount = amt
        entry.status = "posted"
        db.query(JournalEntryLine).filter(JournalEntryLine.entry_id == entry.id).delete()
    dr, cr = (cogs_code, inv_code) if net > 0 else (inv_code, cogs_code)
    db.add(JournalEntryLine(entry_id=entry.id, line_no=1, account_code=dr, debit=amt, credit=0, line_description=desc))
    db.add(JournalEntryLine(entry_id=entry.id, line_no=2, account_code=cr, debit=0, credit=amt, line_description=desc))
    db.flush()
    return entry, d, moved


@pinv_router.post("/{inv_number}/direct-edit", response_model=PurchaseInvoiceOut, status_code=200)
def edit_direct_purchase_invoice(
    inv_number: str,
    payload: DirectPurchaseInvoiceIn,
    db: Session = Depends(get_db),
    actor: Optional[str] = Query(None),
    current_user=Depends(require_permission("purchasing", "delete")),
):
    """تعديل كامل لفاتورة مباشرة (بدون أمر شراء) **في مكانها**: نفس رقم الفاتورة والإذن والقيد، بلا فواتير ملغاة.
    المخزون يُعاد حسابه بالتاريخ: يُعاد تشغيل حركات كل صنف بترتيبها فيتغير المتوسط والأرصدة من تاريخ الفاتورة،
    وتُسوّى تكلفة المبيعات اللاحقة بقيد تسوية واحد، والمرتجعات تُعاد على سعر الفاتورة الجديد.
    السداد لا يمنع التعديل (الزيادة تبقى رصيداً للمورد). عند أي خطأ لا يتغير شيء."""
    old = db.query(PurchaseInvoice).filter(PurchaseInvoice.inv_number == inv_number).first()
    if not old:
        raise HTTPException(404, f"فاتورة المشتريات {inv_number} غير موجودة")
    if old.status == "cancelled":
        raise HTTPException(400, "لا يمكن تعديل فاتورة ملغاة")
    grn = db.query(GoodsReceipt).filter(GoodsReceipt.grn_number == old.grn_number).first()
    if not grn:
        raise HTTPException(400, "تعذّر العثور على إذن الاستلام المرتبط")
    if grn.po_number:
        raise HTTPException(400, f"الفاتورة مبنية على أمر الشراء {grn.po_number}: ألغِ الفاتورة ثم أعد الفوترة")
    others = db.query(PurchaseInvoice.inv_number).filter(
        PurchaseInvoice.grn_number == grn.grn_number, PurchaseInvoice.status != "cancelled",
        PurchaseInvoice.inv_number != old.inv_number).first()
    if others:
        raise HTTPException(400, f"إذن الاستلام مرتبط بفاتورة أخرى ({others[0]})")

    who = _who(current_user, actor)
    old_lines = db.query(GoodsReceiptLine).filter(GoodsReceiptLine.grn_number == grn.grn_number).all()
    old_by_item = {}
    _free_ids = {i.id for i in db.query(Item).filter(Item.is_free_text.is_(True)).all()}
    for gl in old_lines:
        if gl.item_id in _free_ids:
            continue            # بند حر: لا أثر مخزني
        old_by_item[gl.item_id] = old_by_item.get(gl.item_id, 0.0) + _to_float(gl.qty)
    codes = [l.item_code for l in payload.lines if l.item_code != FREE_CODE]
    new_items = {i.code: i for i in db.query(Item).filter(Item.code.in_(codes)).all()}
    for c in codes:
        if c not in new_items:
            raise HTTPException(404, f"الصنف {c} غير موجود")
    new_by_item = {}
    for l in payload.lines:
        if l.item_code == FREE_CODE:
            continue
        iid = new_items[l.item_code].id
        new_by_item[iid] = new_by_item.get(iid, 0.0) + _to_float(l.qty)
    # المرتجعات الفعّالة: لا يجوز أن تقل كمية الفاتورة الجديدة عمّا رُجِّع فعلاً
    active_returns = db.query(PurchaseReturn).filter(
        PurchaseReturn.inv_number == old.inv_number, PurchaseReturn.status != "cancelled").all()
    returned = {}
    for rt in active_returns:
        for rl in db.query(PurchaseReturnLine).filter(PurchaseReturnLine.rt_number == rt.rt_number).all():
            returned[rl.item_id] = returned.get(rl.item_id, 0.0) + _to_float(rl.qty)
    for iid, rq in returned.items():
        if new_by_item.get(iid, 0.0) + 1e-6 < rq:
            nm = db.query(Item.code).filter(Item.id == iid).scalar()
            raise HTTPException(400, f"كمية الصنف {nm} في التعديل أقل من المرتجع فعلياً ({rq:g}). ألغِ المرتجع أولاً أو أبقِ الكمية ≥ {rq:g}")

    affected_ids = set(old_by_item) | set(new_by_item)
    old_sim = costreplay.simulate(db, affected_ids)
    for iid in affected_ids:
        it = db.query(Item).filter(Item.id == iid).first()
        if abs(old_sim[iid]["final_qty"] - _to_float(it.qty)) > 0.0005:
            raise HTTPException(400, (
                f"تعذّر التعديل الآمن: حركات الصنف {it.code} لا تطابق رصيده الحالي "
                f"(الحركات {old_sim[iid]['final_qty']:g} ≠ الرصيد {_to_float(it.qty):g}). "
                "شغّل «فحص السلامة» وسوِّ الفرق أولاً."))

    before = {
        "تاريخ الفاتورة": str(old.inv_date), "الاستلام الفعلي": str(old.received_date),
        "رقم فاتورة المورد": old.supplier_inv_number or "", "المورد": old.supplier_code,
        "الإجمالي": _to_float(old.total),
        "الأصناف": {db.query(Item.code).filter(Item.id == i).scalar(): q for i, q in old_by_item.items()},
    }
    old_total = _to_float(old.total)
    old_subtotal = _to_float(old.subtotal)
    stored_avg = {iid: _to_float(db.query(Item.avg_cost).filter(Item.id == iid).scalar()) for iid in affected_ids}
    try:
        # 1) إزالة أثر الاستلام القديم (كمية المخزن + حركاته + الأسطر) دون المساس بالمتوسط — يُعاد حسابه بالإعادة
        for iid, q in old_by_item.items():
            it = db.query(Item).filter(Item.id == iid).first()
            it.qty = _to_float(it.qty) - q
            if grn.warehouse_id:
                _adjust_warehouse_stock(db, iid, grn.warehouse_id, grn.location_id, -q, _to_float(it.avg_cost), allow_negative=True)
        db.query(StockMove).filter(StockMove.reference == f"GRN-{grn.grn_number}").delete(synchronize_session=False)
        db.query(GoodsReceiptLine).filter(GoodsReceiptLine.grn_number == grn.grn_number).delete(synchronize_session=False)
        db.query(PurchaseInvoiceLine).filter(PurchaseInvoiceLine.inv_number == old.inv_number).delete(synchronize_session=False)
        grn.invoice_status = "not_invoiced"
        db.flush()

        # 2) إعادة الإنشاء بنفس الأرقام والقيد
        same_date = (old.inv_date == payload.inv_date)
        inv = _direct_invoice_core(payload, db, actor, current_user, commit=False, existing_inv=old,
                                   existing_grn=grn, skip_policy=same_date)
        db.flush()

        # 3) إعادة تشغيل الحركات بالتاريخ
        new_sim = costreplay.simulate(db, affected_ids)
        cogs_delta = 0.0
        affected = []
        sales_hits = []
        for iid in affected_ids:
            it = db.query(Item).filter(Item.id == iid).first()
            ns, os_ = new_sim[iid], old_sim[iid]
            if abs(ns["final_qty"] - _to_float(it.qty)) > 0.0005:
                raise HTTPException(400, f"تعذّرت إعادة حساب الصنف {it.code}: اختلاف في الكمية بعد التعديل — لم يُحفظ شيء")
            old_avg = stored_avg[iid]
            item_cogs = 0.0
            for mv in db.query(StockMove).filter(StockMove.item_id == iid).all():
                n = ns["moves"].get(mv.id)
                if not n:
                    continue
                if n["type"] in costreplay.AT_AVG_OUT and mv.id in os_["moves"]:
                    d = n["cost"] - os_["moves"][mv.id]["cost"]
                    if abs(d) > 1e-9:
                        mv.unit_cost = _to_float(mv.unit_cost) + d
                        amt = abs(_to_float(mv.qty)) * d
                        item_cogs += amt
                        ref = mv.reference or ""
                        if ref.startswith("SINV-"):
                            for sl in db.query(SalesInvoiceLine).filter(SalesInvoiceLine.inv_number == ref[5:], SalesInvoiceLine.item_id == iid).all():
                                sl.unit_cost = _to_float(sl.unit_cost) + d
                        elif ref.startswith("DN-"):
                            for dl in db.query(DeliveryNoteLine).filter(DeliveryNoteLine.dn_number == ref[3:], DeliveryNoteLine.item_id == iid).all():
                                dl.unit_cost = _to_float(dl.unit_cost) + d
                        sales_hits.append({"ref": ref, "item": it.code, "qty": abs(_to_float(mv.qty)),
                                           "old_cost": round(_to_float(mv.unit_cost) - d, 4),
                                           "new_cost": round(_to_float(mv.unit_cost), 4), "delta": round(amt, 2)})
                mv.balance_after = n["balance"]
            new_avg = max(0.0, old_avg + (ns["final_avg"] - os_["final_avg"]))
            it.avg_cost = new_avg
            db.query(WarehouseStock).filter(WarehouseStock.item_id == iid).update({WarehouseStock.avg_cost: new_avg}, synchronize_session=False)
            cogs_delta += item_cogs
            affected.append({"item": it.code, "qty": _to_float(it.qty), "old_avg": round(old_avg, 4),
                             "new_avg": round(new_avg, 4), "cogs_delta": round(item_cogs, 2)})
        cogs_delta = round(cogs_delta, 2)

        # 4) المرتجعات الفعّالة على سعر الفاتورة الجديد
        rt_changes = []
        for rt in active_returns:
            o, n = _recompute_return(db, rt, inv)
            rt_changes.append({"rt": rt.rt_number, "old_total": round(o, 2), "new_total": round(n, 2)})
            _audit(db, "purchase_return", rt.rt_number, "repriced", current_user,
                   f"إعادة تسعير المرتجع بعد تعديل الفاتورة {inv.inv_number}",
                   before={"الإجمالي": round(o, 2)}, after={"الإجمالي": round(n, 2)},
                   links=[{"type": "purchase_invoice", "ref": inv.inv_number}])

        # 5) قيد التسوية (قيد واحد لكل فاتورة يُحدَّث)
        prior = db.query(func.coalesce(func.sum(PurchaseEditLog.cogs_delta), 0)).filter(PurchaseEditLog.inv_number == inv.inv_number).scalar()
        net = round(_to_float(prior) + cogs_delta, 2)
        entry, sdate, moved = _upsert_settlement_entry(db, inv, net, inv.inv_date, who)

        after = {
            "تاريخ الفاتورة": str(inv.inv_date), "الاستلام الفعلي": str(inv.received_date),
            "رقم فاتورة المورد": inv.supplier_inv_number or "", "المورد": inv.supplier_code,
            "الإجمالي": _to_float(inv.total),
            "الأصناف": {db.query(Item.code).filter(Item.id == i).scalar(): q for i, q in new_by_item.items()},
        }
        changes = {k: [before[k], after[k]] for k in after if str(before[k]) != str(after[k])}
        log = PurchaseEditLog(
            edited_by=who, inv_number=inv.inv_number, supplier_code=inv.supplier_code, inv_date=inv.inv_date,
            changes=changes, old_total=old_total, new_total=_to_float(inv.total),
            inventory_delta=round(_to_float(inv.subtotal) - old_subtotal, 2), cogs_delta=cogs_delta,
            settlement_entry_id=(entry.id if entry else None), settlement_date=sdate,
            requested_date=inv.inv_date, moved_by_lock=moved,
            affected={"items": affected, "sales": sales_hits, "returns": rt_changes},
        )
        db.add(log)
        links = [{"type": "journal_entry", "ref": str(inv.journal_entry_id)}]
        if entry:
            links.append({"type": "journal_entry", "ref": str(entry.id)})
        _audit(db, "purchase_invoice", inv.inv_number, "edited", current_user,
               "تعديل الفاتورة في مكانها" + (f" — أثر على تكلفة المبيعات {cogs_delta:+,.2f}" if abs(cogs_delta) >= 0.005 else ""),
               before=before, after=after, links=links, fallback_actor=actor)
        db.commit()
        db.refresh(inv)
        return inv
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


@pinv_router.patch("/{inv_number}", response_model=PurchaseInvoiceOut)
def update_purchase_invoice(
    inv_number: str,
    payload: PurchaseInvoiceUpdate,
    db: Session = Depends(get_db),
    actor: Optional[str] = Query(None, description="اسم مستخدم النظام الذي نفّذ العملية (لسجل النشاط)"),
    current_user=Depends(get_current_user),
):
    """تعديل الحقول غير المالية لفاتورة مشتريات موجودة (تاريخ الفاتورة،
    رقم فاتورة المورد، فترة السماح، مركز التكلفة، ملاحظات). لا يسمح
    هذا المسار بتعديل الأصناف أو الكميات أو التكلفة حفاظاً على سلامة
    القيود المحاسبية والتكلفة المتوسطة المرحّلة أصلاً على إذن الاستلام."""
    invoice = (
        db.query(PurchaseInvoice)
        .filter(PurchaseInvoice.inv_number == inv_number)
        .first()
    )
    if not invoice:
        raise HTTPException(
            status_code=404,
            detail=f"فاتورة المشتريات {inv_number} غير موجودة",
        )
    if invoice.status == "cancelled":
        raise HTTPException(status_code=400, detail="لا يمكن تعديل فاتورة ملغاة")

    changed_fields = []
    _before = {"received_date": invoice.received_date, "cost_center_code": invoice.cost_center_code, "inv_date": invoice.inv_date,
               "supplier_inv_number": invoice.supplier_inv_number, "payment_terms_days": invoice.payment_terms_days,
               "notes": invoice.notes}

    if payload.cost_center_code is not None:
        if payload.cost_center_code:
            cost_center = (
                db.query(CostCenter)
                .filter(CostCenter.code == payload.cost_center_code)
                .first()
            )
            if not cost_center:
                raise HTTPException(
                    status_code=404,
                    detail=f"مركز التكلفة {payload.cost_center_code} غير موجود",
                )
        if invoice.cost_center_code != (payload.cost_center_code or None):
            changed_fields.append(f"مركز التكلفة → {payload.cost_center_code or 'بدون'}")
        invoice.cost_center_code = payload.cost_center_code or None

    if payload.inv_date is not None:
        if invoice.inv_date != payload.inv_date:
            changed_fields.append(f"تاريخ الفاتورة → {payload.inv_date}")
        invoice.inv_date = payload.inv_date
        # مزامنة تاريخ القيد المحاسبي المرتبط حتى يبقى متسقاً مع تاريخ الفاتورة
        if invoice.journal_entry_id:
            entry = db.query(JournalEntry).filter(JournalEntry.id == invoice.journal_entry_id).first()
            if entry:
                entry.entry_date = payload.inv_date
    if payload.received_date is not None:
        if invoice.received_date != payload.received_date:
            changed_fields.append(f"تاريخ الاستلام الفعلي → {payload.received_date}")
        invoice.received_date = payload.received_date
    if payload.supplier_inv_number is not None:
        if invoice.supplier_inv_number != (payload.supplier_inv_number or None):
            changed_fields.append("رقم فاتورة المورد")
        invoice.supplier_inv_number = payload.supplier_inv_number or None
    if payload.payment_terms_days is not None:
        if invoice.payment_terms_days != payload.payment_terms_days:
            changed_fields.append(f"فترة السماح → {payload.payment_terms_days} يوم")
        invoice.payment_terms_days = payload.payment_terms_days
    if payload.notes is not None:
        if (invoice.notes or None) != (payload.notes or None):
            changed_fields.append("الملاحظات")
        invoice.notes = payload.notes or None

    if changed_fields:
        _after = {"received_date": invoice.received_date, "cost_center_code": invoice.cost_center_code, "inv_date": invoice.inv_date,
                  "supplier_inv_number": invoice.supplier_inv_number, "payment_terms_days": invoice.payment_terms_days,
                  "notes": invoice.notes}
        _b, _a = _diff(_before, _after)
        invoice.updated_by = _who(current_user, actor)
        _audit(db, "purchase_invoice", invoice.inv_number, "edited", current_user,
               "تعديل: " + "، ".join(changed_fields), before=_b, after=_a, fallback_actor=actor)

    db.commit()
    db.refresh(invoice)
    return invoice


@pinv_router.post("/{inv_number}/cancel", response_model=PurchaseInvoiceOut)
def cancel_purchase_invoice(
    inv_number: str,
    db: Session = Depends(get_db),
    actor: Optional[str] = Query(None, description="اسم مستخدم النظام الذي نفّذ العملية (لسجل النشاط)"),
    current_user=Depends(require_permission("purchasing", "delete")),
):
    """إلغاء فاتورة مشتريات (وليس حذفها نهائياً) حفاظاً على سلامة السجل
    المحاسبي والترقيم المتسلسل.

    - تبقى الفاتورة محفوظة بسريالها وبحالة «ملغاة».
    - **لا تتأثر حركات المخزون ولا الكميات ولا متوسط التكلفة**: المخزون دخل بإذن
      الاستلام وليس بالفاتورة، ويعود الإذن «غير مفوتر» وقابلاً للفوترة من جديد.
    - يُلغى قيد الفاتورة المحاسبي فلا يبقى مؤثراً على رصيد المورد أو الضريبة.
    - مرفوض إن وُجدت مدفوعات غير ملغاة عليها، أو مرتجع مشتريات فعّال (ألغِها أولاً).
    """
    invoice = (
        db.query(PurchaseInvoice)
        .filter(PurchaseInvoice.inv_number == inv_number)
        .first()
    )
    if not invoice:
        raise HTTPException(
            status_code=404,
            detail=f"فاتورة المشتريات {inv_number} غير موجودة",
        )
    if invoice.status == "cancelled":
        raise HTTPException(status_code=400, detail="الفاتورة ملغاة بالفعل")

    paid = _invoice_paid_amount(db, invoice.inv_number)
    if paid > 0.005:
        raise HTTPException(
            status_code=400,
            detail=f"لا يمكن إلغاء الفاتورة: عليها مدفوعات بقيمة {paid:,.2f}. ألغِ الدفعات المرتبطة بها أولاً.",
        )
    active_return = (
        db.query(PurchaseReturn.rt_number)
        .filter(PurchaseReturn.inv_number == invoice.inv_number, PurchaseReturn.status != "cancelled")
        .first()
    )
    if active_return:
        raise HTTPException(
            status_code=400,
            detail=f"لا يمكن إلغاء الفاتورة: عليها مرتجع مشتريات فعّال ({active_return[0]}). ألغِ المرتجع أولاً.",
        )

    who = _who(current_user, actor)
    invoice.status = "cancelled"
    invoice.updated_by = who

    grn = (
        db.query(GoodsReceipt)
        .filter(GoodsReceipt.grn_number == invoice.grn_number)
        .first()
    )
    # يعود الإذن «غير مفوتر» فقط إن كان مفوتراً بهذه الفاتورة (لا نُحيي إذناً ملغى)
    if grn and grn.invoice_status == "invoiced":
        grn.invoice_status = "not_invoiced"

    if invoice.journal_entry_id:
        entry = db.query(JournalEntry).filter(JournalEntry.id == invoice.journal_entry_id).first()
        if entry and entry.status == "posted":
            entry.status = "cancelled"

    _audit(
        db, "purchase_invoice", invoice.inv_number, "cancelled", current_user,
        f"أُلغي القيد المحاسبي؛ إذن الاستلام {invoice.grn_number} عاد غير مفوتر؛ حركات المخزون لم تتأثر",
        before={"الحالة": "posted", "الإجمالي": float(invoice.total or 0)}, after={"الحالة": "cancelled"},
        links=[{"type": "goods_receipt", "ref": invoice.grn_number}, {"type": "journal_entry", "ref": str(invoice.journal_entry_id)}],
        fallback_actor=actor,
    )

    db.commit()
    db.refresh(invoice)
    return invoice


@pinv_router.get("/{inv_number}/activity", response_model=list[AuditLogOut])
def get_purchase_invoice_activity(inv_number: str, db: Session = Depends(get_db)):
    """سجل النشاط الكامل لفاتورة مشتريات: كل حركة (إنشاء/تعديل/إلغاء/
    ملاحظة...) بترتيب زمني، مع اسم من نفّذها وتوقيتها بالدقيقة."""
    invoice = db.query(PurchaseInvoice).filter(PurchaseInvoice.inv_number == inv_number).first()
    if not invoice:
        raise HTTPException(status_code=404, detail=f"فاتورة المشتريات {inv_number} غير موجودة")
    return (
        db.query(AuditLog)
        .filter(AuditLog.entity_type == "purchase_invoice", AuditLog.entity_id == inv_number)
        .order_by(AuditLog.created_at.asc(), AuditLog.id.asc())
        .all()
    )


# =========================================================
# PURCHASE RETURN
# =========================================================
def _post_purchase_return_journal(
    db: Session,
    purchase_return: PurchaseReturn,
    subtotal: float,
    tax_amount: float,
    total: float,
    tax_type,
    tax_parts=None,
    reuse_entry_id=None,
):
    """يرحّل القيد المحاسبي التلقائي لمرتجع المشتريات — عكس تناسبي لقيد
    الفاتورة الأصلية: مدين حساب المورد (تخفيض ما هو مستحق له) / دائن
    المخزون (123) [+ دائن حساب ضريبة المشتريات بنصيب المرتجع التناسبي
    إن كان نوع الضريبة مرتبطاً بحساب]."""
    inventory_code = get_default_account(db, "inventory")
    inventory_account = db.query(Account).filter(Account.code == inventory_code).first()
    if not inventory_account:
        raise HTTPException(
            status_code=400,
            detail=f"حساب المخزون ({inventory_code}) غير موجود بدليل الحسابات — لا يمكن ترحيل القيد المحاسبي للمرتجع.",
        )

    supplier = db.query(Supplier).filter(Supplier.code == purchase_return.supplier_code).first()
    payable_account_code = (supplier.account_code if supplier and supplier.account_code else None) or get_default_account(db, "payable", "211")
    payable_account = db.query(Account).filter(Account.code == payable_account_code).first()
    if not payable_account:
        raise HTTPException(
            status_code=400,
            detail=f"الحساب المحاسبي المرتبط بالمورد ({payable_account_code}) غير موجود بدليل الحسابات.",
        )

    tax_account = None
    if tax_type:
        tax_account = _tax_acct(db, tax_type)

    _multi = None
    if tax_parts:
        _parts = [(t, a) for t, a in tax_parts if a]
        if len(_parts) > 1:
            _multi = _parts
        elif _parts:
            tax_type, tax_amount = _parts[0]
            tax_account = _tax_acct(db, tax_type)
        else:
            tax_amount = 0

    entry = JournalEntry(
        entry_date=purchase_return.rt_date,
        description=f"مرتجع مشتريات {purchase_return.rt_number} — المورد {purchase_return.supplier_code}",
        source_type="purchase_return",
        source_ref=purchase_return.rt_number,
        supplier_code=purchase_return.supplier_code,
        status="posted",
        total_amount=total,
    )
    entry = _adopt_entry(db, entry, reuse_entry_id)

    line_no = 1
    db.add(JournalEntryLine(
        entry_id=entry.id, line_no=line_no, account_code=payable_account.code,
        debit=total, credit=0,
        line_description=f"تخفيض مستحق للمورد {purchase_return.supplier_code} — مرتجع {purchase_return.rt_number}",
    ))
    line_no += 1

    if _multi:
        _folded = 0.0
        _rows = []
        for _t, _a in _multi:
            _acc = _tax_acct(db, _t)
            if _acc:
                _rows.append((_t, _a, _acc))
            else:
                _folded += _a
        db.add(JournalEntryLine(
            entry_id=entry.id, line_no=line_no, account_code=inventory_account.code,
            debit=0, credit=round(subtotal + _folded, 2),
            line_description=f"مخزون — مرتجع {purchase_return.rt_number}",
        ))
        line_no += 1
        for _t, _a, _acc in _rows:
            db.add(JournalEntryLine(
                entry_id=entry.id, line_no=line_no, account_code=_acc.code, debit=0, credit=_a,
                line_description=f"ضريبة مشتريات {_t.code} (عكس نصيب المرتجع) — {purchase_return.rt_number}",
                tax_type_code=_t.code, tax_rate=_t.rate, tax_amount=_a,
            ))
            line_no += 1
    elif tax_amount and tax_account:
        db.add(JournalEntryLine(
            entry_id=entry.id, line_no=line_no, account_code=inventory_account.code,
            debit=0, credit=subtotal,
            line_description=f"مخزون — مرتجع {purchase_return.rt_number}",
        ))
        line_no += 1
        db.add(JournalEntryLine(
            entry_id=entry.id, line_no=line_no, account_code=tax_account.code,
            debit=0, credit=tax_amount,
            line_description=f"ضريبة مشتريات (عكس نصيب المرتجع) — {purchase_return.rt_number}",
            tax_type_code=tax_type.code, tax_rate=tax_type.rate, tax_amount=tax_amount,
        ))
        line_no += 1
    else:
        line_kwargs = dict(
            entry_id=entry.id, line_no=line_no, account_code=inventory_account.code,
            debit=0, credit=round(subtotal + (tax_amount or 0), 2),
            line_description=f"مخزون — مرتجع {purchase_return.rt_number}",
        )
        if tax_type and tax_amount:
            line_kwargs.update(
                tax_type_code=tax_type.code, tax_rate=tax_type.rate, tax_amount=tax_amount,
            )
        db.add(JournalEntryLine(**line_kwargs))
        line_no += 1

    purchase_return.journal_entry_id = entry.id
    return entry


@prt_router.get("", response_model=list[PurchaseReturnOut])
def list_purchase_returns(db: Session = Depends(get_db)):
    return (
        db.query(PurchaseReturn)
        .order_by(
            PurchaseReturn.rt_date.desc(),
            PurchaseReturn.rt_number.desc(),
        )
        .all()
    )


@prt_router.post("", response_model=PurchaseReturnOut, status_code=201)
def create_purchase_return(
    payload: PurchaseReturnIn,
    db: Session = Depends(get_db),
    actor: Optional[str] = Query(None, description="اسم مستخدم النظام الذي نفّذ العملية (لسجل النشاط)"),
    current_user=Depends(get_current_user),
):
    return _create_purchase_return_core(payload, db, actor, current_user)


@prt_router.put("/{rt_number}", response_model=PurchaseReturnOut)
def edit_purchase_return(
    rt_number: str,
    payload: PurchaseReturnIn,
    db: Session = Depends(get_db),
    actor: Optional[str] = Query(None, description="اسم مستخدم النظام الذي نفّذ العملية (لسجل النشاط)"),
    current_user=Depends(get_current_user),
):
    """تعديل مرتجع مشتريات في مكانه (نفس الرقم ونفس القيد): يُعاد المخزون القديم ثم تُطبَّق الكميات الجديدة وتُعاد حسابات الضريبة والقيد."""
    rt = db.query(PurchaseReturn).filter(PurchaseReturn.rt_number == rt_number).first()
    if not rt:
        raise HTTPException(status_code=404, detail="مرتجع المشتريات غير موجود")
    if rt.status == "cancelled":
        raise HTTPException(status_code=400, detail="لا يمكن تعديل مرتجع ملغى")
    if payload.inv_number != rt.inv_number:
        raise HTTPException(status_code=400, detail="لا يمكن تغيير فاتورة المرتجع — ألغِه وأنشئ مرتجعاً جديداً على الفاتورة الأخرى")
    try:
        return _create_purchase_return_core(payload, db, actor, current_user, existing=rt)
    except Exception:
        db.rollback()
        raise


def _create_purchase_return_core(payload, db, actor, current_user, existing=None):
    _validate_lines(payload.lines, "مرتجع الشراء")
    before_snap = None
    if existing is not None:
        # عكس أثر المرتجع القديم على المخزون ليُحتسب التعديل على الرصيد الأصلي
        before_snap = {"الإجمالي": _to_float(existing.total), "تاريخ المرتجع": str(existing.rt_date),
                       "عدد الأصناف": len(existing.lines or [])}
        _src = (db.query(GoodsReceipt).join(PurchaseInvoice, PurchaseInvoice.grn_number == GoodsReceipt.grn_number)
                .filter(PurchaseInvoice.inv_number == existing.inv_number).first())
        for ol in db.query(PurchaseReturnLine).filter(PurchaseReturnLine.rt_number == existing.rt_number).all():
            it = db.query(Item).filter(Item.id == ol.item_id).first()
            if it:
                oq, oa, lq, lc = _to_float(it.qty), _to_float(it.avg_cost), _to_float(ol.qty), _to_float(ol.unit_cost)
                nq = oq + lq
                na = ((oa * oq) + (lc * lq)) / nq if nq > 0 else 0
                it.qty = nq; it.avg_cost = na
                db.add(StockMove(move_date=date.today(), item_id=it.id, move_type="تعديل مرتجع مشتريات",
                                 reference=f"PRT-{existing.rt_number}-EDIT", warehouse_id=_src.warehouse_id if _src else None,
                                 qty=lq, unit_cost=lc, balance_after=nq))
                if _src and _src.warehouse_id:
                    _adjust_warehouse_stock(db, it.id, _src.warehouse_id, _src.location_id, lq, na)
            db.delete(ol)
        db.flush()

    invoice = (
        db.query(PurchaseInvoice)
        .filter(PurchaseInvoice.inv_number == payload.inv_number)
        .first()
    )
    if not invoice:
        raise HTTPException(
            status_code=404,
            detail=f"فاتورة الشراء {payload.inv_number} غير موجودة",
        )
    if invoice.status == "cancelled":
        raise HTTPException(
            status_code=400,
            detail="لا يمكن إنشاء مرتجع على فاتورة ملغاة",
        )

    prepared_lines = []

    for line in payload.lines:
        qty = _validate_positive(line.qty, "كمية المرتجع")

        item = (
            db.query(Item)
            .filter(
                Item.code == line.item_code,
                Item.is_active.is_(True),
            )
            .first()
        )
        if not item:
            raise HTTPException(
                status_code=404,
                detail=f"الصنف {line.item_code} غير موجود أو غير نشط",
            )
        if item.is_free_text:
            raise HTTPException(400, "لا يمكن إرجاع بند حر (غير مخزني) — عدّل الفاتورة بدلاً من ذلك")

        # قد يتكرر الصنف في أكثر من سطر بالفاتورة (مثلاً كمية مجانية): نجمع الكميات ونأخذ متوسط التكلفة المرجّح
        inv_rows = (
            db.query(PurchaseInvoiceLine)
            .filter(
                PurchaseInvoiceLine.inv_number == invoice.inv_number,
                PurchaseInvoiceLine.item_id == item.id,
            )
            .all()
        )
        invoice_line = None
        if inv_rows:
            _tq = sum(_to_float(r.qty) for r in inv_rows)
            _tv = sum(_to_float(r.qty) * _to_float(r.unit_cost) for r in inv_rows)
            _tt = sum(_to_float(getattr(r, "tax_amount", 0) or 0) for r in inv_rows)
            _types = {r.tax_type_code for r in inv_rows if getattr(r, "tax_type_code", None)}
            invoice_line = type("InvAgg", (), {"qty": _tq, "unit_cost": (_tv / _tq) if _tq else 0.0,
                                               "rate": (_tt / _tv) if _tv else 0.0,
                                               "tax_code": (next(iter(_types)) if len(_types) == 1 else None)})()
        if not invoice_line:
            raise HTTPException(
                status_code=400,
                detail=f"الصنف {line.item_code} غير موجود في فاتورة الشراء",
            )

        previously_returned = (
            db.query(func.coalesce(func.sum(PurchaseReturnLine.qty), 0))
            .join(
                PurchaseReturn,
                PurchaseReturn.rt_number == PurchaseReturnLine.rt_number,
            )
            .filter(
                PurchaseReturn.inv_number == invoice.inv_number,
                PurchaseReturnLine.item_id == item.id,
                PurchaseReturn.status != "cancelled",
            )
            .scalar()
        )

        invoice_qty = _to_float(invoice_line.qty)
        remaining_returnable = invoice_qty - _to_float(previously_returned)

        if qty > remaining_returnable:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"كمية مرتجع الصنف {line.item_code} أكبر من الكمية "
                    f"المتبقية القابلة للإرجاع ({remaining_returnable})"
                ),
            )

        current_qty = _to_float(item.qty)
        if qty > current_qty:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"الرصيد المتاح للصنف {line.item_code} هو "
                    f"{current_qty} فقط"
                ),
            )

        unit_cost = _to_float(invoice_line.unit_cost)
        prepared_lines.append((item, qty, unit_cost, _to_float(getattr(invoice_line, "rate", 0)), getattr(invoice_line, "tax_code", None)))

    try:
        if existing is not None:
            purchase_return = existing
            purchase_return.rt_date = payload.rt_date
        else:
            purchase_return = PurchaseReturn(
                rt_number=_next_document_number(db, PurchaseReturn, "rt_number", "PRT"),
                rt_date=payload.rt_date,
                inv_number=invoice.inv_number,
                supplier_code=invoice.supplier_code,
                total=0,
            )
            db.add(purchase_return)
        db.flush()

        source_grn = db.query(GoodsReceipt).filter(GoodsReceipt.grn_number == invoice.grn_number).first()

        subtotal = 0.0
        for item, qty, unit_cost, _r, _tc in prepared_lines:
            new_qty = _to_float(item.qty) - qty

            db.add(
                PurchaseReturnLine(
                    rt_number=purchase_return.rt_number,
                    item_id=item.id,
                    qty=qty,
                    unit_cost=unit_cost,
                )
            )

            item.qty = new_qty
            if new_qty == 0:
                item.avg_cost = 0

            db.add(
                StockMove(
                    move_date=payload.rt_date,
                    item_id=item.id,
                    move_type="مرتجع مشتريات",
                    reference=f"PRT-{purchase_return.rt_number}",
                    warehouse_id=source_grn.warehouse_id if source_grn else None,
                    qty=-qty,
                    unit_cost=unit_cost,
                    balance_after=new_qty,
                )
            )

            if source_grn and source_grn.warehouse_id:
                _adjust_warehouse_stock(
                    db, item.id, source_grn.warehouse_id, source_grn.location_id,
                    -qty, _to_float(item.avg_cost),
                )

            subtotal += qty * unit_cost

        # نصيب المرتجع التناسبي من ضريبة الفاتورة الأصلية (إن وُجدت)،
        # حتى يبقى رصيد المورد صحيحاً تماماً بعد المرتجع (كان يُخصَم
        # الصافي فقط سابقاً رغم أن الفاتورة حُسبت شاملة الضريبة)
        tax_type = None
        tax_amount = 0.0
        tax_parts = None
        if any(x[3] for x in prepared_lines):
            # ضريبة على مستوى السطر: نصيب كل صنف مرتجع حسب نسبته الفعلية (والمعفى بلا ضريبة)
            _by = {}
            for _i, _q, _c, _r, _tc in prepared_lines:
                if _r and _tc:
                    _by[_tc] = _by.get(_tc, 0.0) + _q * _c * _r
            _tmap = {t.code: t for t in db.query(TaxType).filter(TaxType.code.in_(list(_by))).all()} if _by else {}
            tax_parts = [(_tmap[c], round(a, 2)) for c, a in _by.items() if c in _tmap]
            tax_amount = round(sum(a for _, a in tax_parts), 2)
            tax_type = max(tax_parts, key=lambda x: x[1])[0] if tax_parts else None
        elif invoice.tax_type_code and _to_float(invoice.subtotal) > 0:
            tax_type = db.query(TaxType).filter(TaxType.code == invoice.tax_type_code).first()
            effective_rate = _to_float(invoice.tax_amount) / _to_float(invoice.subtotal)
            tax_amount = round(subtotal * effective_rate, 2)

        total = round(subtotal + tax_amount, 2)
        purchase_return.subtotal = round(subtotal, 2)
        purchase_return.tax_type_code = tax_type.code if tax_type else None
        purchase_return.tax_amount = tax_amount
        purchase_return.total = total

        _post_purchase_return_journal(db, purchase_return, purchase_return.subtotal, tax_amount, total, tax_type, tax_parts,
                                      reuse_entry_id=(purchase_return.journal_entry_id if existing is not None else None))

        _log_activity(
            db, "purchase_invoice", invoice.inv_number, "return_edited" if existing is not None else "return_created", actor,
            f"{'تعديل' if existing is not None else 'مرتجع'} {purchase_return.rt_number} بإجمالي {total} (خُصم من رصيد المورد)",
        )
        _audit(
            db, "purchase_return", purchase_return.rt_number, "edited" if existing is not None else "created", current_user,
            f"{'تعديل المرتجع' if existing is not None else 'إنشاء مرتجع'} على الفاتورة {invoice.inv_number} — الإجمالي {total:,.2f}",
            before=before_snap,
            after={"المورد": invoice.supplier_code, "تاريخ المرتجع": str(payload.rt_date), "عدد الأصناف": len(prepared_lines),
                   "الصافي": round(subtotal, 2), "الضريبة": tax_amount, "الإجمالي": total},
            links=[{"type": "purchase_invoice", "ref": invoice.inv_number}] +
                  ([{"type": "journal_entry", "ref": str(purchase_return.journal_entry_id)}] if purchase_return.journal_entry_id else []),
            fallback_actor=actor,
        )

        db.commit()
        db.refresh(purchase_return)
        return purchase_return

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


@prt_router.post("/{rt_number}/cancel", response_model=PurchaseReturnOut)
def cancel_purchase_return(
    rt_number: str,
    db: Session = Depends(get_db),
    actor: Optional[str] = Query(None, description="اسم مستخدم النظام الذي نفّذ العملية (لسجل النشاط)"),
    current_user=Depends(get_current_user),
):
    """إلغاء مرتجع مشتريات: يعيد الكمية المرتجعة إلى المخزون (بمزج
    آمن ضمن التكلفة المتوسطة الحالية، تماماً كاستلام جديد — لا يتطلب
    نفس ضمانات عكس WAC التي يتطلبها تعديل إذن الاستلام، لأن الإضافة
    للمخزون لا تُخاطر أبداً برصيد سالب)، ويُلغي قيده المحاسبي."""
    purchase_return = db.query(PurchaseReturn).filter(PurchaseReturn.rt_number == rt_number).first()
    if not purchase_return:
        raise HTTPException(status_code=404, detail="مرتجع المشتريات غير موجود")
    if purchase_return.status == "cancelled":
        raise HTTPException(status_code=400, detail="المرتجع ملغى بالفعل")

    try:
        source_grn = (
            db.query(GoodsReceipt)
            .join(PurchaseInvoice, PurchaseInvoice.grn_number == GoodsReceipt.grn_number)
            .filter(PurchaseInvoice.inv_number == purchase_return.inv_number)
            .first()
        )
        return_lines = (
            db.query(PurchaseReturnLine)
            .filter(PurchaseReturnLine.rt_number == purchase_return.rt_number)
            .all()
        )
        for line in return_lines:
            item = db.query(Item).filter(Item.id == line.item_id).first()
            if not item:
                continue
            old_qty = _to_float(item.qty)
            old_avg = _to_float(item.avg_cost)
            line_qty = _to_float(line.qty)
            line_cost = _to_float(line.unit_cost)
            new_qty = old_qty + line_qty
            new_avg = ((old_avg * old_qty) + (line_cost * line_qty)) / new_qty if new_qty > 0 else 0
            item.qty = new_qty
            item.avg_cost = new_avg

            db.add(StockMove(
                move_date=date.today(), item_id=item.id, move_type="إلغاء مرتجع مشتريات",
                reference=f"PRT-{purchase_return.rt_number}-CANCEL",
                warehouse_id=source_grn.warehouse_id if source_grn else None,
                qty=line_qty, unit_cost=line_cost, balance_after=new_qty,
            ))
            if source_grn and source_grn.warehouse_id:
                _adjust_warehouse_stock(
                    db, item.id, source_grn.warehouse_id, source_grn.location_id,
                    line_qty, new_avg,
                )

        if purchase_return.journal_entry_id:
            entry = db.query(JournalEntry).filter(JournalEntry.id == purchase_return.journal_entry_id).first()
            if entry and entry.status == "posted":
                entry.status = "cancelled"

        purchase_return.status = "cancelled"

        _log_activity(
            db, "purchase_invoice", purchase_return.inv_number, "return_cancelled", actor,
            f"إلغاء مرتجع {purchase_return.rt_number} — أُعيدت الكمية للمخزون",
        )
        _audit(
            db, "purchase_return", purchase_return.rt_number, "cancelled", current_user,
            f"إلغاء المرتجع — أُعيدت الكميات للمخزون وأُلغي القيد #{purchase_return.journal_entry_id or '—'}",
            before={"الحالة": "مرحّل", "الإجمالي": _to_float(purchase_return.total)}, after={"الحالة": "ملغى"},
            links=[{"type": "purchase_invoice", "ref": purchase_return.inv_number}] +
                  ([{"type": "journal_entry", "ref": str(purchase_return.journal_entry_id)}] if purchase_return.journal_entry_id else []),
            fallback_actor=actor,
        )

        db.commit()
        db.refresh(purchase_return)
        return purchase_return

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


# =========================================================
# SUPPLIER PAYMENTS
# =========================================================
def _invoice_paid_amount(db: Session, inv_number: str) -> float:
    """إجمالي ما سُدِّد فعلياً على فاتورة معيّنة (مجموع تخصيصات
    المدفوعات غير الملغاة المرتبطة بها)."""
    paid = (
        db.query(func.coalesce(func.sum(SupplierPaymentAllocation.amount), 0))
        .join(SupplierPayment, SupplierPayment.payment_number == SupplierPaymentAllocation.payment_number)
        .filter(
            SupplierPaymentAllocation.inv_number == inv_number,
            SupplierPayment.status != "cancelled",
        )
        .scalar()
    )
    return _to_float(paid)


def _post_supplier_payment_journal(db: Session, payment: SupplierPayment):
    """يرحّل قيد السداد: مدين حساب المورد (يُخفِّض المستحق) / دائن
    حساب النقدية أو البنك المُحدَّد للدفعة."""
    supplier = db.query(Supplier).filter(Supplier.code == payment.supplier_code).first()
    payable_account_code = (supplier.account_code if supplier and supplier.account_code else None) or get_default_account(db, "payable", "211")
    payable_account = db.query(Account).filter(Account.code == payable_account_code).first()
    if not payable_account:
        raise HTTPException(
            status_code=400,
            detail=f"الحساب المحاسبي المرتبط بالمورد ({payable_account_code}) غير موجود بدليل الحسابات.",
        )

    cash_account = db.query(Account).filter(Account.code == payment.account_code).first()
    if not cash_account:
        raise HTTPException(
            status_code=404,
            detail=f"حساب السداد ({payment.account_code}) غير موجود بدليل الحسابات.",
        )

    entry = JournalEntry(
        entry_date=payment.payment_date,
        description=f"سداد للمورد {payment.supplier_code} — {payment.payment_number}",
        source_type="supplier_payment",
        source_ref=payment.payment_number,
        supplier_code=payment.supplier_code,
        status="posted",
        total_amount=payment.amount,
    )
    db.add(entry)
    db.flush()

    db.add(JournalEntryLine(
        entry_id=entry.id, line_no=1, account_code=payable_account.code,
        debit=payment.amount, credit=0,
        line_description=f"سداد مستحق للمورد {payment.supplier_code} — {payment.payment_number}",
    ))
    db.add(JournalEntryLine(
        entry_id=entry.id, line_no=2, account_code=cash_account.code,
        debit=0, credit=payment.amount,
        line_description=f"سداد للمورد {payment.supplier_code} — {payment.payment_number}",
    ))

    payment.journal_entry_id = entry.id
    return entry


@spay_router.get("", response_model=list[SupplierPaymentOut])
def list_supplier_payments(db: Session = Depends(get_db)):
    return (
        db.query(SupplierPayment)
        .order_by(
            SupplierPayment.payment_date.desc(),
            SupplierPayment.payment_number.desc(),
        )
        .all()
    )


@spay_router.post("", response_model=SupplierPaymentOut, status_code=201)
def create_supplier_payment(
    payload: SupplierPaymentIn,
    db: Session = Depends(get_db),
    actor: Optional[str] = Query(None, description="اسم مستخدم النظام الذي نفّذ العملية (لسجل النشاط)"),
):
    """تسجيل سداد لمورد، مع تخصيص صريح إلزامي على فاتورة أو أكثر
    (مجموع التخصيصات يجب أن يساوي مبلغ الدفعة بالضبط — لا يوجد "سداد
    عام" غير مرتبط بفاتورة محدَّدة). يرفض السداد لو المبلغ المخصَّص
    لأي فاتورة يتجاوز رصيدها المتبقي فعلياً (بعد المرتجعات والمدفوعات
    السابقة)."""
    if not payload.allocations:
        raise HTTPException(status_code=400, detail="يجب تخصيص الدفعة على فاتورة واحدة على الأقل")

    supplier = db.query(Supplier).filter(Supplier.code == payload.supplier_code, Supplier.is_active.is_(True)).first()
    if not supplier:
        raise HTTPException(status_code=404, detail="المورد غير موجود أو غير نشط")

    total_amount = round(sum(_to_float(a.amount) for a in payload.allocations), 2)
    if total_amount <= 0:
        raise HTTPException(status_code=400, detail="مبلغ الدفعة يجب أن يكون أكبر من صفر")

    validated_allocations = []
    for alloc in payload.allocations:
        invoice = db.query(PurchaseInvoice).filter(PurchaseInvoice.inv_number == alloc.inv_number).first()
        if not invoice:
            raise HTTPException(status_code=404, detail=f"الفاتورة {alloc.inv_number} غير موجودة")
        if invoice.supplier_code != payload.supplier_code:
            raise HTTPException(status_code=400, detail=f"الفاتورة {alloc.inv_number} لا تخص المورد المحدَّد")
        if invoice.status == "cancelled":
            raise HTTPException(status_code=400, detail=f"لا يمكن السداد على فاتورة ملغاة ({alloc.inv_number})")

        returned = db.query(func.coalesce(func.sum(PurchaseReturn.total), 0)).filter(
            PurchaseReturn.inv_number == invoice.inv_number, PurchaseReturn.status != "cancelled",
        ).scalar()
        already_paid = _invoice_paid_amount(db, invoice.inv_number)
        outstanding = round(_to_float(invoice.total) - _to_float(returned) - already_paid, 2)

        if alloc.amount > outstanding + 0.01:
            raise HTTPException(
                status_code=400,
                detail=f"مبلغ التخصيص للفاتورة {alloc.inv_number} ({alloc.amount}) أكبر من رصيدها المتبقي ({outstanding})",
            )
        validated_allocations.append((invoice, round(_to_float(alloc.amount), 2)))

    try:
        payment = SupplierPayment(
            payment_number=_next_document_number(db, SupplierPayment, "payment_number", "SPAY"),
            payment_date=payload.payment_date,
            supplier_code=payload.supplier_code,
            payment_method=payload.payment_method,
            account_code=payload.account_code,
            reference=payload.reference,
            notes=payload.notes,
            amount=total_amount,
            status="posted",
        )
        db.add(payment)
        db.flush()

        for invoice, amount in validated_allocations:
            db.add(SupplierPaymentAllocation(
                payment_number=payment.payment_number, inv_number=invoice.inv_number, amount=amount,
            ))
            _log_activity(
                db, "purchase_invoice", invoice.inv_number, "payment_received", actor,
                f"سداد {amount} ضمن الدفعة {payment.payment_number}",
            )

        _post_supplier_payment_journal(db, payment)

        db.commit()
        db.refresh(payment)
        return payment

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


@spay_router.post("/{payment_number}/cancel", response_model=SupplierPaymentOut)
def cancel_supplier_payment(
    payment_number: str,
    db: Session = Depends(get_db),
    actor: Optional[str] = Query(None, description="اسم مستخدم النظام الذي نفّذ العملية (لسجل النشاط)"),
):
    """إلغاء دفعة سداد: يُلغي قيدها المحاسبي فقط (التخصيصات تبقى
    كسجل تاريخي، لكنها تُستبعَد تلقائياً من حساب الرصيد المتبقي لأي
    فاتورة بمجرد أن status الدفعة يصبح cancelled)."""
    payment = db.query(SupplierPayment).filter(SupplierPayment.payment_number == payment_number).first()
    if not payment:
        raise HTTPException(status_code=404, detail="دفعة السداد غير موجودة")
    if payment.status == "cancelled":
        raise HTTPException(status_code=400, detail="الدفعة ملغاة بالفعل")

    if payment.journal_entry_id:
        entry = db.query(JournalEntry).filter(JournalEntry.id == payment.journal_entry_id).first()
        if entry and entry.status == "posted":
            entry.status = "cancelled"

    payment.status = "cancelled"

    for alloc in payment.allocations:
        _log_activity(
            db, "purchase_invoice", alloc.inv_number, "payment_cancelled", actor,
            f"إلغاء سداد {alloc.amount} من الدفعة {payment.payment_number}",
        )

    db.commit()
    db.refresh(payment)
    return payment
