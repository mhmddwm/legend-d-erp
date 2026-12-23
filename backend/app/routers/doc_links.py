# -*- coding: utf-8 -*-
"""ربط المستندات ببعضها (هايبرلينك): فاتورة ↔ إذن استلام ↔ أمر شراء ↔ مرتجع ↔ سداد ↔ قيد ↔ مورد.
كل مستند يعيد بطاقة موحّدة {summary, links} تستعملها الواجهة لعرض الروابط والتنقل بينها.
ويوفّر أيضاً سجل النشاط العام لأي مستند: GET /api/audit/{entity_type}/{entity_id}."""
import json
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.audit_log import AuditLog
from app.models.models import (
    Account, GoodsReceipt, JournalEntry, JournalEntryLine, PurchaseInvoice, PurchaseOrder,
    PurchaseReturn, Supplier, SupplierPayment, SupplierPaymentAllocation,
)

router = APIRouter(prefix="/api", tags=["Document Links"])

TYPE_LABELS = {
    "purchase_invoice": "فاتورة مشتريات", "goods_receipt": "إذن استلام", "purchase_order": "أمر شراء",
    "purchase_return": "مرتجع مشتريات", "supplier_payment": "سداد مورد", "journal_entry": "قيد محاسبي",
    "supplier": "مورد", "sales_invoice": "فاتورة مبيعات", "sales_return": "مرتجع مبيعات", "customer_receipt": "سند قبض",
    "delivery_note": "إذن تسليم", "customer": "عميل",
}
STATUS_LABELS = {"posted": "مرحّل", "cancelled": "ملغى", "draft": "مسودة", "approved": "معتمد", "not_invoiced": "غير مفوتر",
                 "invoiced": "مفوتر", "opening": "رصيد افتتاحي", "partial": "مستلم جزئياً", "received": "مستلم بالكامل"}


def _f(v) -> float:
    return round(float(v or 0), 2)


def _lk(type_, ref, relation, date=None, status=None, amount=None, group=None, label=None):
    return {"type": type_, "ref": str(ref), "relation": relation, "label": label or f"{TYPE_LABELS.get(type_, type_)} {ref}",
            "date": str(date) if date else None, "status": STATUS_LABELS.get(status, status) if status else None,
            "status_raw": status, "amount": amount, "group": group or relation}


def _entry_link(db, entry_id, relation):
    if not entry_id:
        return None
    e = db.query(JournalEntry).filter(JournalEntry.id == entry_id).first()
    if not e:
        return None
    return _lk("journal_entry", e.id, relation, e.entry_date, e.status, _f(e.total_amount), group="القيود المحاسبية",
               label=f"قيد #{e.id} — {relation}")


def _supplier_link(db, code):
    s = db.query(Supplier).filter(Supplier.code == code).first()
    return _lk("supplier", code, "المورد", status=None, group="المورد", label=f"المورد {s.name if s else code}")


@router.get("/doc-links/{doc_type}/{ref}")
def doc_card(doc_type: str, ref: str, db: Session = Depends(get_db)):
    links, summary, lines, title, status = [], [], None, f"{TYPE_LABELS.get(doc_type, doc_type)} {ref}", None

    if doc_type == "purchase_invoice":
        inv = db.query(PurchaseInvoice).filter(PurchaseInvoice.inv_number == ref).first()
        if not inv:
            raise HTTPException(404, "الفاتورة غير موجودة")
        grn = db.query(GoodsReceipt).filter(GoodsReceipt.grn_number == inv.grn_number).first()
        status = inv.status
        summary = [("المورد", inv.supplier_code), ("التاريخ", str(inv.inv_date)), ("الإجمالي", _f(inv.total)),
                   ("أنشأها", inv.created_by or "—")]
        links.append(_supplier_link(db, inv.supplier_code))
        if grn:
            links.append(_lk("goods_receipt", grn.grn_number, "إذن الاستلام", grn.grn_date, grn.invoice_status, _f(grn.total), group="المستندات"))
            if grn.po_number:
                po = db.query(PurchaseOrder).filter(PurchaseOrder.po_number == grn.po_number).first()
                links.append(_lk("purchase_order", grn.po_number, "أمر الشراء", po.po_date if po else None, po.status if po else None,
                                 _f(po.total) if po else None, group="المستندات"))
            lk = _entry_link(db, grn.journal_entry_id, "قيد الاستلام (مخزون / بضاعة غير مفوترة)")
            if lk:
                links.append(lk)
        lk = _entry_link(db, inv.journal_entry_id, "قيد المشتريات")
        if lk:
            links.insert(0, lk)
        if getattr(inv, "settlement_entry_id", None):
            lk = _entry_link(db, inv.settlement_entry_id, "قيد تسوية تكلفة المبيعات (تعديل الفاتورة)")
            if lk:
                links.insert(1, lk)
        for r in db.query(PurchaseReturn).filter(PurchaseReturn.inv_number == ref).order_by(PurchaseReturn.rt_date).all():
            links.append(_lk("purchase_return", r.rt_number, "مرتجع", r.rt_date, r.status, _f(r.total), group="المرتجعات"))
            lk = _entry_link(db, r.journal_entry_id, f"قيد المرتجع {r.rt_number}")
            if lk:
                links.append(lk)
        for a in db.query(SupplierPaymentAllocation).filter(SupplierPaymentAllocation.inv_number == ref).all():
            p = db.query(SupplierPayment).filter(SupplierPayment.payment_number == a.payment_number).first()
            if p:
                links.append(_lk("supplier_payment", p.payment_number, "سداد", p.payment_date, p.status, _f(a.amount), group="السداد"))
                lk = _entry_link(db, p.journal_entry_id, f"قيد السداد {p.payment_number}")
                if lk:
                    links.append(lk)

    elif doc_type == "sales_invoice":
        from app.models.models import Customer, DeliveryNote, SalesInvoice, SalesReturn
        from app.models.receipts import CustomerReceipt, CustomerReceiptAllocation
        inv = db.query(SalesInvoice).filter(SalesInvoice.inv_number == ref).first()
        if not inv:
            raise HTTPException(404, "فاتورة المبيعات غير موجودة")
        status = inv.status
        cu = db.query(Customer).filter(Customer.code == inv.customer_code).first()
        summary = [("العميل", cu.name if cu else inv.customer_code), ("التاريخ", str(inv.inv_date)), ("الإجمالي", _f(inv.total)),
                   ("الضريبة", _f(inv.tax_amount))]
        links.append(_lk("customer", inv.customer_code, "العميل", group="العميل", label=f"العميل {cu.name if cu else inv.customer_code}"))
        lk = _entry_link(db, inv.journal_entry_id, "قيد المبيعات")
        if lk:
            links.insert(0, lk)
        lk2 = _entry_link(db, getattr(inv, "cogs_journal_entry_id", None), "قيد تكلفة المبيعات")
        if lk2:
            links.insert(1, lk2)
        if inv.delivery_number:
            dn = db.query(DeliveryNote).filter(DeliveryNote.dn_number == inv.delivery_number).first()
            links.append(_lk("delivery_note", inv.delivery_number, "إذن التسليم", dn.dn_date if dn else None, None, None, group="المستندات"))
        for r in db.query(SalesReturn).filter(SalesReturn.inv_number == ref).order_by(SalesReturn.rt_date).all():
            links.append(_lk("sales_return", r.rt_number, "مرتجع", r.rt_date, r.status, _f(r.total), group="المرتجعات"))
            lk = _entry_link(db, r.journal_entry_id, f"قيد المرتجع {r.rt_number}")
            if lk:
                links.append(lk)
        for a in db.query(CustomerReceiptAllocation).filter(CustomerReceiptAllocation.inv_number == ref).all():
            rc = db.query(CustomerReceipt).filter(CustomerReceipt.receipt_number == a.receipt_number).first()
            if rc:
                links.append(_lk("customer_receipt", rc.receipt_number, "سند قبض", rc.receipt_date, rc.status, _f(a.amount), group="التحصيل"))

    elif doc_type == "sales_return":
        from app.models.models import SalesReturn, SalesInvoice
        r = db.query(SalesReturn).filter(SalesReturn.rt_number == ref).first()
        if not r:
            raise HTTPException(404, "مرتجع المبيعات غير موجود")
        status = r.status
        summary = [("العميل", r.customer_code), ("التاريخ", str(r.rt_date)), ("الإجمالي", _f(r.total)), ("الفاتورة", r.inv_number)]
        si = db.query(SalesInvoice).filter(SalesInvoice.inv_number == r.inv_number).first()
        links.append(_lk("sales_invoice", r.inv_number, "الفاتورة الأصلية", si.inv_date if si else None, si.status if si else None,
                         _f(si.total) if si else None, group="المستندات"))
        lk = _entry_link(db, r.journal_entry_id, "قيد المرتجع")
        if lk:
            links.insert(0, lk)
        lk2 = _entry_link(db, getattr(r, "cogs_journal_entry_id", None), "قيد تكلفة المرتجع")
        if lk2:
            links.insert(1, lk2)

    elif doc_type == "goods_receipt":
        g = db.query(GoodsReceipt).filter(GoodsReceipt.grn_number == ref).first()
        if not g:
            raise HTTPException(404, "إذن الاستلام غير موجود")
        status = g.invoice_status
        summary = [("المورد", g.supplier_code), ("التاريخ", str(g.grn_date)), ("القيمة", _f(g.total)), ("حالة الفوترة", STATUS_LABELS.get(g.invoice_status, g.invoice_status))]
        links.append(_supplier_link(db, g.supplier_code))
        if g.po_number:
            po = db.query(PurchaseOrder).filter(PurchaseOrder.po_number == g.po_number).first()
            links.append(_lk("purchase_order", g.po_number, "أمر الشراء", po.po_date if po else None, po.status if po else None,
                             _f(po.total) if po else None, group="المستندات"))
        for i in db.query(PurchaseInvoice).filter(PurchaseInvoice.grn_number == ref).order_by(PurchaseInvoice.inv_date).all():
            links.append(_lk("purchase_invoice", i.inv_number, "الفاتورة", i.inv_date, i.status, _f(i.total), group="المستندات"))
            lk = _entry_link(db, i.journal_entry_id, f"قيد الفاتورة {i.inv_number}")
            if lk:
                links.append(lk)
        lk = _entry_link(db, g.journal_entry_id, "قيد الاستلام")
        if lk:
            links.insert(0, lk)

    elif doc_type == "purchase_order":
        po = db.query(PurchaseOrder).filter(PurchaseOrder.po_number == ref).first()
        if not po:
            raise HTTPException(404, "أمر الشراء غير موجود")
        status = po.status
        summary = [("المورد", po.supplier_code), ("التاريخ", str(po.po_date)), ("الإجمالي", _f(po.total)), ("اعتمده", po.approved_by or "—")]
        links.append(_supplier_link(db, po.supplier_code))
        for g in db.query(GoodsReceipt).filter(GoodsReceipt.po_number == ref).order_by(GoodsReceipt.grn_date).all():
            links.append(_lk("goods_receipt", g.grn_number, "إذن استلام", g.grn_date, g.invoice_status, _f(g.total), group="الاستلامات"))
            for i in db.query(PurchaseInvoice).filter(PurchaseInvoice.grn_number == g.grn_number).all():
                links.append(_lk("purchase_invoice", i.inv_number, "فاتورة", i.inv_date, i.status, _f(i.total), group="الفواتير"))

    elif doc_type == "purchase_return":
        r = db.query(PurchaseReturn).filter(PurchaseReturn.rt_number == ref).first()
        if not r:
            raise HTTPException(404, "المرتجع غير موجود")
        status = r.status
        summary = [("المورد", r.supplier_code), ("التاريخ", str(r.rt_date)), ("الإجمالي", _f(r.total))]
        links.append(_supplier_link(db, r.supplier_code))
        links.append(_lk("purchase_invoice", r.inv_number, "الفاتورة الأصلية", group="المستندات"))
        lk = _entry_link(db, r.journal_entry_id, "قيد المرتجع")
        if lk:
            links.insert(0, lk)

    elif doc_type == "supplier_payment":
        p = db.query(SupplierPayment).filter(SupplierPayment.payment_number == ref).first()
        if not p:
            raise HTTPException(404, "السداد غير موجود")
        status = p.status
        summary = [("المورد", p.supplier_code), ("التاريخ", str(p.payment_date)), ("المبلغ", _f(p.amount)), ("الطريقة", p.payment_method)]
        links.append(_supplier_link(db, p.supplier_code))
        lk = _entry_link(db, p.journal_entry_id, "قيد السداد")
        if lk:
            links.insert(0, lk)
        for a in db.query(SupplierPaymentAllocation).filter(SupplierPaymentAllocation.payment_number == ref).all():
            links.append(_lk("purchase_invoice", a.inv_number, "فاتورة مسدَّدة", amount=_f(a.amount), group="المستندات"))

    elif doc_type == "journal_entry":
        try:
            eid = int(ref)
        except ValueError:
            raise HTTPException(400, "رقم القيد غير صالح")
        e = db.query(JournalEntry).filter(JournalEntry.id == eid).first()
        if not e:
            raise HTTPException(404, "القيد غير موجود")
        status = e.status
        title = f"قيد #{e.id}"
        summary = [("التاريخ", str(e.entry_date)), ("البيان", e.description or "—"), ("الإجمالي", _f(e.total_amount)), ("المنشئ", e.created_by_name or "النظام (تلقائي)")]
        ls = db.query(JournalEntryLine).filter(JournalEntryLine.entry_id == eid).order_by(JournalEntryLine.line_no).all()
        names = {a.code: a.name_ar for a in db.query(Account).filter(Account.code.in_([l.account_code for l in ls])).all()}
        lines = [{"account": l.account_code, "account_name": names.get(l.account_code, ""), "description": l.line_description,
                  "debit": _f(l.debit), "credit": _f(l.credit)} for l in ls]
        src = {"purchase_invoice": "purchase_invoice", "goods_receipt": "goods_receipt", "purchase_return": "purchase_return",
               "supplier_payment": "supplier_payment", "sales_invoice": "sales_invoice", "sales_return": "sales_return", "sales_invoice_cogs": "sales_invoice", "sales_return_cogs": "sales_return"}.get(e.source_type or "")
        if src and e.source_ref:
            links.append(_lk(src, e.source_ref, "المستند المصدر", group="المستندات"))
        if e.supplier_code:
            links.append(_supplier_link(db, e.supplier_code))

    elif doc_type == "supplier":
        s = db.query(Supplier).filter(Supplier.code == ref).first()
        if not s:
            raise HTTPException(404, "المورد غير موجود")
        title = f"المورد {s.name}"
        summary = [("الكود", s.code), ("الاسم", s.name), ("حساب المورد", getattr(s, "account_code", None) or "—")]
        for po in db.query(PurchaseOrder).filter(PurchaseOrder.supplier_code == ref).order_by(PurchaseOrder.po_date.desc()).limit(40):
            links.append(_lk("purchase_order", po.po_number, "أمر شراء", po.po_date, po.status, _f(po.total), group="أوامر الشراء"))
        for g in db.query(GoodsReceipt).filter(GoodsReceipt.supplier_code == ref).order_by(GoodsReceipt.grn_date.desc()).limit(40):
            links.append(_lk("goods_receipt", g.grn_number, "إذن استلام", g.grn_date, g.invoice_status, _f(g.total), group="الاستلامات"))
        for i in db.query(PurchaseInvoice).filter(PurchaseInvoice.supplier_code == ref).order_by(PurchaseInvoice.inv_date.desc()).limit(40):
            links.append(_lk("purchase_invoice", i.inv_number, "فاتورة", i.inv_date, i.status, _f(i.total), group="الفواتير"))
        for r in db.query(PurchaseReturn).filter(PurchaseReturn.supplier_code == ref).order_by(PurchaseReturn.rt_date.desc()).limit(40):
            links.append(_lk("purchase_return", r.rt_number, "مرتجع", r.rt_date, r.status, _f(r.total), group="المرتجعات"))
        for p in db.query(SupplierPayment).filter(SupplierPayment.supplier_code == ref).order_by(SupplierPayment.payment_date.desc()).limit(40):
            links.append(_lk("supplier_payment", p.payment_number, "سداد", p.payment_date, p.status, _f(p.amount), group="السداد"))
    else:
        raise HTTPException(404, "نوع مستند غير معروف")

    return {"type": doc_type, "ref": ref, "title": title, "status": STATUS_LABELS.get(status, status), "status_raw": status,
            "summary": [{"label": a, "value": b} for a, b in summary], "links": [l for l in links if l], "lines": lines}


@router.get("/audit/{entity_type}/{entity_id}")
def entity_audit(entity_type: str, entity_id: str, db: Session = Depends(get_db)):
    """سجل النشاط لمستند: من، متى، ماذا (القيم قبل/بعد). الأحدث أولاً."""
    rows = (db.query(AuditLog).filter(AuditLog.entity_type == entity_type, AuditLog.entity_id == entity_id)
            .order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).all())
    out = []
    for r in rows:
        d = None
        if r.details and r.details.startswith("{"):
            try:
                d = json.loads(r.details)
            except ValueError:
                d = None
        out.append({"id": r.id, "action": r.action, "actor": r.actor, "created_at": r.created_at.isoformat() if r.created_at else None,
                    "summary": (d or {}).get("summary") if d else r.details, "before": (d or {}).get("before"),
                    "after": (d or {}).get("after"), "links": (d or {}).get("links")})
    if entity_type == "purchase_return":
        out = _return_legacy_audit(db, entity_id, out)
    if entity_type in ("sales_invoice", "sales_return") and not any(o["action"] == "created" for o in out):
        from app.models.models import SalesInvoice, SalesReturn
        M, col = (SalesInvoice, SalesInvoice.inv_number) if entity_type == "sales_invoice" else (SalesReturn, SalesReturn.rt_number)
        d = db.query(M).filter(col == entity_id).first()
        if d:
            out.append({"id": -1, "action": "created", "actor": None, "created_at": d.created_at.isoformat() if d.created_at else None,
                        "summary": f"إنشاء المستند — الإجمالي {float(d.total or 0):,.2f} (قبل تفعيل سجل النشاط)", "before": None, "after": None, "links": None})
            out.sort(key=lambda o: (o["created_at"] or "", o["id"]), reverse=True)
    return out


def _return_legacy_audit(db, rt_number, out):
    """مرتجعات قديمة (قبل تسجيل نشاطها المستقل): يُستخرج إنشاؤها/إلغاؤها من سجل الفاتورة ومن بيانات المرتجع نفسه."""
    rt = db.query(PurchaseReturn).filter(PurchaseReturn.rt_number == rt_number).first()
    if not rt:
        return out
    have = {o["action"] for o in out}
    legacy = (db.query(AuditLog).filter(AuditLog.entity_type == "purchase_invoice", AuditLog.entity_id == rt.inv_number,
                                        AuditLog.action.in_(["return_created", "return_cancelled"])).all())
    for r in legacy:
        if rt_number not in (r.details or ""):
            continue
        act = "created" if r.action == "return_created" else "cancelled"
        if act in have:
            continue
        have.add(act)
        out.append({"id": -r.id, "action": act, "actor": r.actor, "created_at": r.created_at.isoformat() if r.created_at else None,
                    "summary": r.details, "before": None, "after": None, "links": [{"type": "purchase_invoice", "ref": rt.inv_number}]})
    if "created" not in have:
        out.append({"id": -1, "action": "created", "actor": None, "created_at": rt.created_at.isoformat() if rt.created_at else None,
                    "summary": f"إنشاء المرتجع على الفاتورة {rt.inv_number} — الإجمالي {float(rt.total or 0):,.2f}", "before": None, "after": None,
                    "links": [{"type": "purchase_invoice", "ref": rt.inv_number}]})
    out.sort(key=lambda o: (o["created_at"] or "", o["id"]), reverse=True)
    return out


@router.get("/audit")
def recent_audit(entity_type: Optional[str] = None, actor: Optional[str] = None, limit: int = Query(100, le=500),
                 db: Session = Depends(get_db)):
    """آخر الحركات على مستوى النظام (للمراجعة)."""
    q = db.query(AuditLog)
    if entity_type:
        q = q.filter(AuditLog.entity_type == entity_type)
    if actor:
        q = q.filter(AuditLog.actor.ilike(f"%{actor}%"))
    return [{"id": r.id, "entity_type": r.entity_type, "entity_id": r.entity_id, "action": r.action, "actor": r.actor,
             "created_at": r.created_at.isoformat() if r.created_at else None, "details": r.details}
            for r in q.order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(limit).all()]
