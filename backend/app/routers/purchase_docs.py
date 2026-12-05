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
from app.models.models import GoodsReceipt, PurchaseDocument, PurchaseInvoice, PurchaseOrder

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
TRACE_TYPES = {"pr", "rfq", "po", "grn", "inv"}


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
            "ordered_value": round(sum(_f(l.qty) * _f(l.unit_price) for l in p.lines), 2),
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
        })

    # ---- 4) ما الذي يمنع حذف المستند المحدد؟ (بالترتيب العكسي: الأحدث أولًا) ----
    active = {
        "inv": [x["number"] for x in nodes["inv"] if not x["cancelled"]],
        "grn": [x["number"] for x in nodes["grn"] if not x["cancelled"]],
        "po": [x["number"] for x in nodes["po"]],
        "rfq": [x["number"] for x in nodes["rfq"]],
    }
    order = ["inv", "grn", "po", "rfq"]
    names = {"inv": "فاتورة", "grn": "استلام", "po": "أمر الشراء", "rfq": "عرض السعر"}
    below = {"pr": ["inv", "grn", "po", "rfq"], "rfq": ["inv", "grn", "po"], "po": ["inv", "grn"], "grn": ["inv"], "inv": []}[doc_type]
    steps = [{"type": k, "label": names[k], "numbers": [n for n in active[k] if not (k == doc_type and n == number)]} for k in order if k in below]
    steps = [s for s in steps if s["numbers"]]
    return {
        "focus": {"type": doc_type, "number": number},
        "nodes": nodes,
        "blocking_steps": steps,
        "deletable": not steps,
    }
