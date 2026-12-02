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
from app.models.models import PurchaseDocument, PurchaseOrder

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
