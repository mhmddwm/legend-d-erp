# -*- coding: utf-8 -*-
"""طلبات الشراء وطلبات عروض الأسعار (محفوظة كمستندات JSON في قاعدة البيانات).

القواعد التي يفرضها الخادم (وليس الواجهة فقط):
- طلب الشراء المرتبط بطلب عرض سعر أو بأمر شراء: لا يُحذف ولا يُعدَّل (تغيير الحالة فقط مسموح لأنها مشتقة).
- طلب عرض السعر المرتبط بأمر شراء: نفس القاعدة.
- تكرار الرقم بين مستخدمين مختلفين: يُمنح المستند الثاني الرقم التالي تلقائياً.
- تعديل المستند الموجود يتطلب صلاحية «تعديل»، والحذف يتطلب «حذف» على المشتريات.
"""
import re
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.permissions import has_permission
from app.core.security import get_current_user, require_permission, user_permissions
from app.database import get_db
from datetime import date as _date
from sqlalchemy import func

from app.models.models import (
    GoodsReceipt, PurchaseDocument, PurchaseInvoice, PurchaseOrder, PurchaseReturn, SupplierPayment, SupplierPaymentAllocation,
)

router = APIRouter(prefix="/api/purchase-docs", tags=["PurchaseDocuments"])

VALID_TYPES = {"pr": "طلب الشراء", "rfq": "طلب عرض السعر"}
# حقول مشتقة/تقنية يُسمح بتغييرها حتى على مستند مقفل (الحالة تُشتق من تقدّم الدورة)
SOFT_KEYS = {"status", "updatedAt"}


class DocIn(BaseModel):
    doc_number: str = Field(min_length=1, max_length=40)
    client_uid: Optional[str] = None
    expected_version: Optional[int] = None
    payload: Dict[str, Any]


class DocOut(BaseModel):
    doc_number: str
    client_uid: Optional[str] = None
    status: Optional[str] = None
    version: int
    payload: Dict[str, Any]
    renumbered_from: Optional[str] = None

    class Config:
        from_attributes = True


def _type(doc_type: str) -> str:
    if doc_type not in VALID_TYPES:
        raise HTTPException(status_code=404, detail="نوع المستند غير معروف")
    return doc_type


def _user_label(user) -> str:
    return (
        getattr(user, "full_name", None)
        or getattr(user, "username", None)
        or getattr(user, "email", None)
        or str(getattr(user, "id", ""))
    )


def downstream_links(db: Session, doc_type: str, number: str) -> List[str]:
    """المستندات اللاحقة المرتبطة مباشرة بهذا المستند."""
    number = str(number)
    links: List[str] = []
    if doc_type == "pr":
        for d in db.query(PurchaseDocument).filter(PurchaseDocument.doc_type == "rfq").all():
            if str((d.payload or {}).get("prRef") or "") == number:
                links.append(d.doc_number)
        links += [p[0] for p in db.query(PurchaseOrder.po_number).filter(PurchaseOrder.source_pr == number).all()]
    else:
        links += [p[0] for p in db.query(PurchaseOrder.po_number).filter(PurchaseOrder.source_rfq == number).all()]
    return links


def _locked_reason(doc_type: str, number: str, links: List[str]) -> str:
    return (
        f"{VALID_TYPES[doc_type]} {number} مرتبط بـ {'، '.join(links)} فلا يُحذف ولا يُعدَّل. "
        "احذف المستندات اللاحقة بالترتيب العكسي أولاً، أو انسخه."
    )


def _strip(payload: Dict[str, Any]) -> Dict[str, Any]:
    return {k: v for k, v in (payload or {}).items() if k not in SOFT_KEYS}


def _next_number(db: Session, doc_type: str, sample: str) -> str:
    m = re.match(r"^(.*?)(\d+)$", sample or "")
    prefix, digits = (m.group(1), m.group(2)) if m else (doc_type.upper() + "-", "0001")
    biggest = 0
    for (num,) in db.query(PurchaseDocument.doc_number).filter(PurchaseDocument.doc_type == doc_type).all():
        mm = re.search(r"(\d+)$", num or "")
        if mm:
            biggest = max(biggest, int(mm.group(1)))
    return prefix + str(biggest + 1).zfill(len(digits))


@router.get("/{doc_type}", response_model=List[DocOut])
def list_docs(doc_type: str, db: Session = Depends(get_db)):
    _type(doc_type)
    return (
        db.query(PurchaseDocument)
        .filter(PurchaseDocument.doc_type == doc_type)
        .order_by(PurchaseDocument.created_at.desc(), PurchaseDocument.id.desc())
        .all()
    )


@router.post("/{doc_type}", response_model=DocOut)
def save_doc(
    doc_type: str,
    body: DocIn,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    """إنشاء أو تحديث مستند (upsert بالرقم)."""
    _type(doc_type)
    number = body.doc_number.strip()
    existing = (
        db.query(PurchaseDocument)
        .filter(PurchaseDocument.doc_type == doc_type, PurchaseDocument.doc_number == number)
        .first()
    )
    renumbered_from = None
    # الرقم مأخوذ من مستند آخر (مستخدم مختلف أنشأه في الوقت نفسه): رقم جديد للمستند الوارد
    if existing and body.client_uid and existing.client_uid and existing.client_uid != body.client_uid:
        renumbered_from = number
        number = _next_number(db, doc_type, number)
        existing = None

    payload = dict(body.payload or {})
    payload["number"] = number
    if existing is None:
        doc = PurchaseDocument(
            doc_type=doc_type, doc_number=number, client_uid=body.client_uid,
            status=str(payload.get("status") or "")[:120], title=str(payload.get("title") or "")[:300],
            payload=payload, version=1, created_by=_user_label(current_user), updated_by=_user_label(current_user),
        )
        db.add(doc)
        db.commit()
        db.refresh(doc)
        doc.renumbered_from = renumbered_from
        return doc

    if not has_permission(user_permissions(current_user), "purchasing", "edit"):
        raise HTTPException(status_code=403, detail="تعديل المستندات المحفوظة يتطلب صلاحية «تعديل» على المشتريات")
    soft_only = _strip(payload) == _strip(existing.payload or {})   # تغيير الحالة المشتقة لا يتعارض مع تعديل مستخدم آخر
    if not soft_only and body.expected_version is not None and body.expected_version != existing.version:
        raise HTTPException(status_code=409, detail="تم تعديل هذا المستند من مستخدم آخر. أعد تحميل الصفحة ثم حاول مجدداً.")
    links = downstream_links(db, doc_type, number)
    if links and _strip(payload) != _strip(existing.payload or {}):
        raise HTTPException(status_code=409, detail=_locked_reason(doc_type, number, links))
    existing.payload = payload
    existing.status = str(payload.get("status") or "")[:120]
    existing.title = str(payload.get("title") or "")[:300]
    existing.version = int(existing.version or 1) + 1
    existing.updated_by = _user_label(current_user)
    db.commit()
    db.refresh(existing)
    existing.renumbered_from = None
    return existing


@router.delete("/{doc_type}/{number}")
def delete_doc(
    doc_type: str,
    number: str,
    db: Session = Depends(get_db),
    current_user=Depends(require_permission("purchasing", "delete")),
):
    _type(doc_type)
    doc = (
        db.query(PurchaseDocument)
        .filter(PurchaseDocument.doc_type == doc_type, PurchaseDocument.doc_number == number)
        .first()
    )
    if not doc:
        return {"deleted": number, "missing": True}
    links = downstream_links(db, doc_type, number)
    if links:
        raise HTTPException(status_code=409, detail=_locked_reason(doc_type, number, links))
    db.delete(doc)
    db.commit()
    return {"deleted": number}


# =========================================================
# مسار المستند: السلسلة الكاملة طلب شراء ← عرض سعر ← أمر شراء ← استلام ← فاتورة
# =========================================================
PO_AR = {"draft": "مسودة", "approved": "معتمد", "partial": "مستلم جزئيًا", "received": "مستلم بالكامل"}
TRACE_TYPES = {"pr", "rfq", "po", "grn", "inv", "pay"}


def _f(v) -> float:
    try:
        return float(v or 0)
    except (TypeError, ValueError):
        return 0.0


@router.get("/trace/{doc_type}/{number}")
def document_trace(doc_type: str, number: str, db: Session = Depends(get_db)):
    """يبني سلسلة المستند (صعودًا إلى الأصل ثم نزولًا إلى كل فروعه) من قاعدة البيانات."""
    if doc_type not in TRACE_TYPES:
        raise HTTPException(status_code=404, detail="نوع المستند غير معروف")
    pr_docs = {d.doc_number: d for d in db.query(PurchaseDocument).filter(PurchaseDocument.doc_type == "pr").all()}
    rfq_docs = {d.doc_number: d for d in db.query(PurchaseDocument).filter(PurchaseDocument.doc_type == "rfq").all()}
    pos = {p.po_number: p for p in db.query(PurchaseOrder).all()}
    grns = {g.grn_number: g for g in db.query(GoodsReceipt).all()}
    invs = {i.inv_number: i for i in db.query(PurchaseInvoice).all()}

    # ---- 1) تحديد نقطة البداية صعودًا ----
    pr_no = rfq_no = po_no = grn_no = inv_no = None
    if doc_type == "pr":
        if number not in pr_docs:
            raise HTTPException(status_code=404, detail="طلب الشراء غير موجود")
        pr_no = number
    elif doc_type == "rfq":
        if number not in rfq_docs:
            raise HTTPException(status_code=404, detail="طلب عرض السعر غير موجود")
        rfq_no = number
    elif doc_type == "po":
        if number not in pos:
            raise HTTPException(status_code=404, detail="أمر الشراء غير موجود")
        po_no = number
    elif doc_type == "grn":
        if number not in grns:
            raise HTTPException(status_code=404, detail="إذن الاستلام غير موجود")
        grn_no, po_no = number, grns[number].po_number
    elif doc_type == "pay":
        first = (
            db.query(SupplierPaymentAllocation.inv_number)
            .filter(SupplierPaymentAllocation.payment_number == number).first()
        )
        if not db.query(SupplierPayment.payment_number).filter(SupplierPayment.payment_number == number).first():
            raise HTTPException(status_code=404, detail="سند الصرف غير موجود")
        if not first:
            return {"focus": {"type": "pay", "number": number}, "nodes": {"pr": [], "rfq": [], "po": [], "grn": [], "inv": [], "pay": []}, "blocking_steps": [], "deletable": True}
        inv_no = first[0]
        grn_no = invs[inv_no].grn_number if inv_no in invs else None
        po_no = grns[grn_no].po_number if grn_no in grns else None
    else:
        if number not in invs:
            raise HTTPException(status_code=404, detail="الفاتورة غير موجودة")
        inv_no = number
        grn_no = invs[number].grn_number
        po_no = grns[grn_no].po_number if grn_no in grns else None
    if po_no and po_no in pos:
        rfq_no = rfq_no or pos[po_no].source_rfq
        pr_no = pr_no or pos[po_no].source_pr
    if rfq_no and rfq_no in rfq_docs and not pr_no:
        pr_no = str((rfq_docs[rfq_no].payload or {}).get("prRef") or "") or None

    # ---- 2) التوسع نزولًا ----
    pr_set = {pr_no} if pr_no else set()
    rfq_set = {n for n, d in rfq_docs.items() if str((d.payload or {}).get("prRef") or "") in pr_set} if pr_set else set()
    if rfq_no:
        rfq_set.add(rfq_no)
    po_set = {n for n, p in pos.items() if (p.source_pr in pr_set and p.source_pr) or (p.source_rfq in rfq_set and p.source_rfq)}
    if po_no:
        po_set.add(po_no)
    grn_set = {n for n, g in grns.items() if g.po_number in po_set}
    if grn_no:
        grn_set.add(grn_no)
    inv_set = {n for n, i in invs.items() if i.grn_number in grn_set}
    if inv_no:
        inv_set.add(inv_no)

    # ---- 3) العقد ----
    def doc_node(d, kind):
        p = d.payload or {}
        return {"number": d.doc_number, "status": d.status or p.get("status") or "مسودة", "title": p.get("title") or "",
                "date": p.get("date") or "", "ref": p.get("prRef") if kind == "rfq" else None, "cancelled": False}

    nodes = {
        "pr": [doc_node(pr_docs[n], "pr") for n in sorted(pr_set) if n in pr_docs],
        "rfq": [doc_node(rfq_docs[n], "rfq") for n in sorted(rfq_set) if n in rfq_docs],
        "po": [], "grn": [], "inv": [],
    }
    for n in sorted(po_set):
        p = pos.get(n)
        if not p:
            continue
        act_grns = [g for g in grns.values() if g.po_number == n and g.invoice_status != "cancelled"]
        act_invs = [i for i in invs.values() if i.grn_number in {g.grn_number for g in act_grns} and i.status != "cancelled"]
        nodes["po"].append({
            "number": n, "status": PO_AR.get(p.status, p.status), "raw_status": p.status, "date": str(p.po_date or ""),
            "supplier_code": p.supplier_code, "source_pr": p.source_pr, "source_rfq": p.source_rfq,
            "ordered_value": round(sum(_f(l.net_amount) if l.net_amount is not None else _f(l.qty) * _f(l.unit_price) for l in p.lines), 2),
            "received_value": round(sum(_f(g.total) for g in act_grns), 2),
            "invoiced_value": round(sum(_f(i.subtotal if i.subtotal is not None else i.total) for i in act_invs), 2),
            "cancelled": False,
        })
    for n in sorted(grn_set):
        g = grns.get(n)
        if not g:
            continue
        cancelled = g.invoice_status == "cancelled"
        nodes["grn"].append({
            "number": n, "date": str(g.grn_date or ""), "total": round(_f(g.total), 2), "po_number": g.po_number,
            "status": "ملغي" if cancelled else ("مفوتر" if g.invoice_status == "invoiced" else ("رصيد افتتاحي" if g.invoice_status == "opening" else "بانتظار الفوترة")),
            "cancelled": cancelled, "exception": bool(g.exception_notes),
        })
    for n in sorted(inv_set):
        i = invs.get(n)
        if not i:
            continue
        nodes["inv"].append({
            "number": n, "date": str(i.inv_date or ""), "total": round(_f(i.total), 2), "grn_number": i.grn_number,
            "supplier_inv_number": i.supplier_inv_number, "status": "ملغاة" if i.status == "cancelled" else "مرحّلة",
            "cancelled": i.status == "cancelled",
            "supplier_total": _f(i.supplier_total) if i.supplier_total is not None else None,
            "match_status": i.match_status or "unchecked", "match_diff": _f(i.match_diff) if i.match_diff is not None else None,
            "match_notes": i.match_notes, "due_date": str(i.due_date or ""),
        })
    # ---- الدفعات المخصّصة لفواتير السلسلة ----
    nodes["pay"] = []
    paid_by_inv = {}
    if inv_set:
        rows = (
            db.query(SupplierPayment, SupplierPaymentAllocation)
            .join(SupplierPaymentAllocation, SupplierPaymentAllocation.payment_number == SupplierPayment.payment_number)
            .filter(SupplierPaymentAllocation.inv_number.in_(inv_set))
            .order_by(SupplierPayment.payment_date, SupplierPayment.payment_number)
            .all()
        )
        for pay, al in rows:
            cancelled = pay.status == "cancelled"
            nodes["pay"].append({
                "number": pay.payment_number, "date": str(pay.payment_date or ""), "total": round(_f(al.amount), 2),
                "invoice": al.inv_number, "method": pay.payment_method, "status": "ملغاة" if cancelled else "مدفوعة", "cancelled": cancelled,
            })
            if not cancelled:
                paid_by_inv[al.inv_number] = paid_by_inv.get(al.inv_number, 0.0) + _f(al.amount)
    for n in nodes["inv"]:
        returned = _f(db.query(func.coalesce(func.sum(PurchaseReturn.total), 0)).filter(PurchaseReturn.inv_number == n["number"], PurchaseReturn.status != "cancelled").scalar())
        n["paid"] = round(paid_by_inv.get(n["number"], 0.0), 2)
        n["outstanding"] = 0.0 if n["cancelled"] else round(max(0.0, n["total"] - returned - n["paid"]), 2)
    inv_to_po = {i["number"]: next((g["po_number"] for g in nodes["grn"] if g["number"] == i["grn_number"]), None) for i in nodes["inv"]}
    for pnode in nodes["po"]:
        pnode["paid_value"] = round(sum(v for k, v in paid_by_inv.items() if inv_to_po.get(k) == pnode["number"]), 2)

    # ---- 4) ما الذي يمنع حذف المستند المحدد؟ (بالترتيب العكسي: الأحدث أولًا) ----
    active = {
        "pay": [x["number"] for x in nodes["pay"] if not x["cancelled"]],
        "inv": [x["number"] for x in nodes["inv"] if not x["cancelled"]],
        "grn": [x["number"] for x in nodes["grn"] if not x["cancelled"]],
        "po": [x["number"] for x in nodes["po"]],
        "rfq": [x["number"] for x in nodes["rfq"]],
    }
    order = ["pay", "inv", "grn", "po", "rfq"]
    names = {"pay": "دفعة", "inv": "فاتورة", "grn": "استلام", "po": "أمر الشراء", "rfq": "عرض السعر"}
    below = {"pr": ["pay", "inv", "grn", "po", "rfq"], "rfq": ["pay", "inv", "grn", "po"], "po": ["pay", "inv", "grn"], "grn": ["pay", "inv"], "inv": ["pay"], "pay": []}[doc_type]
    steps = [{"type": k, "label": names[k], "numbers": [n for n in active[k] if not (k == doc_type and n == number)]} for k in order if k in below]
    steps = [s for s in steps if s["numbers"]]
    return {
        "focus": {"type": doc_type, "number": number},
        "nodes": nodes,
        "blocking_steps": steps,
        "deletable": not steps,
    }


# =========================================================
# بانتظار إجرائك: ما يحتاج متابعة في دورة المشتريات
# =========================================================
@router.get("/pending/summary")
def pending_summary(late_days: int = 7, due_days: int = 7, db: Session = Depends(get_db)):
    today = _date.today()

    def age(d):
        try:
            return (today - (d if isinstance(d, _date) else _date.fromisoformat(str(d)[:10]))).days
        except Exception:
            return 0

    pos = db.query(PurchaseOrder).all()
    grns = db.query(GoodsReceipt).all()
    invs = db.query(PurchaseInvoice).all()
    docs = db.query(PurchaseDocument).all()
    active_grn_pos = {g.po_number for g in grns if g.po_number and g.invoice_status != "cancelled"}
    pr_linked = {p.source_pr for p in pos if p.source_pr}
    rfq_linked = {p.source_rfq for p in pos if p.source_rfq}
    rfq_pr_refs = {str((d.payload or {}).get("prRef") or "") for d in docs if d.doc_type == "rfq"}
    groups = []

    def group(key, title, hint, target, items, severity="action"):
        groups.append({"key": key, "title": title, "hint": hint, "target": target, "severity": severity, "count": len(items), "items": items[:50]})

    def po_item(p):
        return {"type": "po", "number": p.po_number, "label": p.supplier_code, "date": str(p.po_date or ""), "age_days": age(p.po_date),
                "amount": round(sum(_f(l.net_amount) if l.net_amount is not None else _f(l.qty) * _f(l.unit_price) for l in p.lines), 2)}

    group("po_draft", "أوامر شراء بانتظار الاعتماد", "تحتاج صلاحية «اعتماد» على المشتريات", "po",
          [po_item(p) for p in pos if p.status == "draft"])
    waiting = [dict(po_item(p), late=age(p.po_date) > late_days) for p in pos if p.status == "approved" and p.po_number not in active_grn_pos]
    group("po_awaiting_receipt", "أوامر معتمدة ولم يُستلم منها شيء", f"المتأخر: أقدم من {late_days} أيام", "po", sorted(waiting, key=lambda x: -x["age_days"]),
          "warn" if any(w["late"] for w in waiting) else "action")
    group("po_partial", "أوامر مستلمة جزئيًا", "بقي جزء منها لم يُستلم", "po", [po_item(p) for p in pos if p.status == "partial"])
    group("grn_to_invoice", "استلامات بانتظار الفوترة", "استلام فعلي لم تُنشأ له فاتورة بعد", "grn",
          [{"type": "grn", "number": g.grn_number, "label": g.po_number or "استلام مباشر", "date": str(g.grn_date or ""), "age_days": age(g.grn_date), "amount": round(_f(g.total), 2)}
           for g in grns if g.invoice_status == "not_invoiced"])
    overdue, soon, unmatched = [], [], []
    for i in invs:
        if i.status != "posted":
            continue
        returned = _f(db.query(func.coalesce(func.sum(PurchaseReturn.total), 0)).filter(PurchaseReturn.inv_number == i.inv_number, PurchaseReturn.status != "cancelled").scalar())
        paid = _f(db.query(func.coalesce(func.sum(SupplierPaymentAllocation.amount), 0)).join(SupplierPayment, SupplierPayment.payment_number == SupplierPaymentAllocation.payment_number)
                  .filter(SupplierPaymentAllocation.inv_number == i.inv_number, SupplierPayment.status != "cancelled").scalar())
        out = round(_f(i.total) - returned - paid, 2)
        if out <= 0.005:
            continue
        item = {"type": "inv", "number": i.inv_number, "label": i.supplier_code, "date": str(i.due_date or i.inv_date or ""), "age_days": age(i.inv_date), "amount": out}
        if i.due_date and i.due_date < today:
            overdue.append(dict(item, days_overdue=(today - i.due_date).days))
        elif i.due_date and (i.due_date - today).days <= due_days:
            soon.append(dict(item, days_left=(i.due_date - today).days))
        if (i.match_status or "unchecked") == "unchecked":
            unmatched.append(item)
    group("inv_overdue", "فواتير متأخرة السداد", "تجاوزت تاريخ الاستحقاق ولها رصيد مستحق", "inv", sorted(overdue, key=lambda x: -x["days_overdue"]), "alert")
    group("inv_due_soon", f"فواتير تستحق خلال {due_days} أيام", "جهّز سند الصرف", "inv", sorted(soon, key=lambda x: x["days_left"]))
    group("inv_unmatched", "فواتير لم تُطابَق بفاتورة المورد", "لم يُدخل إجمالي فاتورة المورد الورقية عند الترحيل", "inv", unmatched, "info")
    rfqs = [d for d in docs if d.doc_type == "rfq" and d.doc_number not in rfq_linked]
    group("rfq_no_po", "عروض أسعار بلا أمر شراء", "لم يُنشأ منها أمر بعد", "rfq",
          [{"type": "rfq", "number": d.doc_number, "label": (d.payload or {}).get("title") or "", "date": str((d.payload or {}).get("date") or ""), "age_days": age((d.payload or {}).get("date") or today),
            "replies": sum(1 for s in ((d.payload or {}).get("suppliers") or []) if (s.get("reply") == "تم الرد" or s.get("status") == "تم الرد"))} for d in rfqs])
    group("pr_no_rfq", "طلبات شراء لم تتحول لعرض سعر", "لا عرض سعر ولا أمر مرتبط بها", "pr",
          [{"type": "pr", "number": d.doc_number, "label": (d.payload or {}).get("title") or "", "date": str((d.payload or {}).get("date") or ""), "age_days": age((d.payload or {}).get("date") or today)}
           for d in docs if d.doc_type == "pr" and d.doc_number not in pr_linked and d.doc_number not in rfq_pr_refs])
    return {"generated": str(today), "late_days": late_days, "due_days": due_days, "total": sum(g["count"] for g in groups if g["severity"] != "info"), "groups": groups}
