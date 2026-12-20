# -*- coding: utf-8 -*-
"""تقرير «تعديلات المشتريات وأثرها» + تاريخ قفل الفترة + تعديل تاريخ قيد التسوية."""
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core import accounting_lock as acclock
from app.core.security import require_permission
from app.database import get_db
from app.models.audit_log import AuditLog
from app.models.models import JournalEntry, PurchaseEditLog, PurchaseInvoice

router = APIRouter(prefix="/api/purchase-edits", tags=["Purchasing"])


def _row(r: PurchaseEditLog, full=False):
    d = {
        "id": r.id, "created_at": r.created_at.isoformat() if r.created_at else None, "edited_by": r.edited_by,
        "inv_number": r.inv_number, "supplier_code": r.supplier_code,
        "inv_date": str(r.inv_date) if r.inv_date else None,
        "old_total": float(r.old_total or 0), "new_total": float(r.new_total or 0),
        "inventory_delta": float(r.inventory_delta or 0), "cogs_delta": float(r.cogs_delta or 0),
        "settlement_entry_id": r.settlement_entry_id,
        "settlement_date": str(r.settlement_date) if r.settlement_date else None,
        "moved_by_lock": bool(r.moved_by_lock),
    }
    if full:
        d.update(changes=r.changes or {}, affected=r.affected or {}, reason=r.reason,
                 requested_date=str(r.requested_date) if r.requested_date else None)
    return d


@router.get("")
def list_edits(
    date_from: Optional[date] = None, date_to: Optional[date] = None,
    supplier: Optional[str] = None, user: Optional[str] = None, inv: Optional[str] = None,
    db: Session = Depends(get_db),
):
    q = db.query(PurchaseEditLog)
    if date_from:
        q = q.filter(PurchaseEditLog.created_at >= date_from)
    if date_to:
        from datetime import datetime, timedelta
        q = q.filter(PurchaseEditLog.created_at < datetime.combine(date_to + timedelta(days=1), datetime.min.time()))
    if supplier:
        q = q.filter(PurchaseEditLog.supplier_code == supplier)
    if user:
        q = q.filter(PurchaseEditLog.edited_by.ilike(f"%{user}%"))
    if inv:
        q = q.filter(PurchaseEditLog.inv_number.ilike(f"%{inv}%"))
    rows = q.order_by(PurchaseEditLog.id.desc()).limit(1000).all()
    out = [_row(r) for r in rows]
    return {
        "rows": out,
        "totals": {"count": len(out),
                   "inventory_delta": round(sum(r["inventory_delta"] for r in out), 2),
                   "cogs_delta": round(sum(r["cogs_delta"] for r in out), 2)},
        "locked_until": (acclock.get_lock(db).isoformat() if acclock.get_lock(db) else None),
    }


@router.get("/lock")
def get_lock(db: Session = Depends(get_db)):
    d = acclock.get_lock(db)
    return {"locked_until": d.isoformat() if d else None}


class LockIn(BaseModel):
    locked_until: Optional[date] = None


@router.put("/lock")
def put_lock(body: LockIn, db: Session = Depends(get_db), user=Depends(require_permission("purchasing", "approve"))):
    who = getattr(user, "username", None) or "مستخدم النظام"
    old = acclock.get_lock(db)
    acclock.set_lock(db, body.locked_until, who)
    db.add(AuditLog(entity_type="accounting_settings", entity_id="lockedUntil", action="updated", actor=who,
                    details=f"تاريخ قفل الفترة: {old} ← {body.locked_until}"))
    db.commit()
    return {"locked_until": body.locked_until.isoformat() if body.locked_until else None}


@router.get("/{edit_id}")
def get_edit(edit_id: int, db: Session = Depends(get_db)):
    r = db.query(PurchaseEditLog).filter(PurchaseEditLog.id == edit_id).first()
    if not r:
        raise HTTPException(404, "سجل التعديل غير موجود")
    return _row(r, full=True)


class SettleDateIn(BaseModel):
    new_date: date
    reason: Optional[str] = None


@router.put("/settlement/{inv_number}/date")
def change_settlement_date(inv_number: str, body: SettleDateIn, db: Session = Depends(get_db),
                           user=Depends(require_permission("purchasing", "approve"))):
    """تغيير تاريخ قيد تسوية الفاتورة يدوياً (مثلاً لإزاحته إلى فترة مفتوحة). لا يجوز أن يقع في فترة مقفلة."""
    inv = db.query(PurchaseInvoice).filter(PurchaseInvoice.inv_number == inv_number).first()
    if not inv or not inv.settlement_entry_id:
        raise HTTPException(404, "لا يوجد قيد تسوية لهذه الفاتورة")
    lock = acclock.get_lock(db)
    if lock and body.new_date <= lock:
        raise HTTPException(400, f"التاريخ داخل فترة مقفلة (حتى {lock}). اختر تاريخاً بعده")
    e = db.query(JournalEntry).filter(JournalEntry.id == inv.settlement_entry_id).first()
    if not e:
        raise HTTPException(404, "قيد التسوية غير موجود")
    who = getattr(user, "username", None) or "مستخدم النظام"
    old = e.entry_date
    e.entry_date = body.new_date
    for r in db.query(PurchaseEditLog).filter(PurchaseEditLog.settlement_entry_id == e.id).all():
        r.settlement_date = body.new_date
        r.moved_by_lock = False
    import json
    db.add(AuditLog(entity_type="purchase_invoice", entity_id=inv_number, action="settlement_date_changed", actor=who,
                    details=json.dumps({"summary": f"تغيير تاريخ قيد التسوية من {old} إلى {body.new_date}"
                                        + (f" — السبب: {body.reason}" if body.reason else ""),
                                        "before": {"تاريخ التسوية": str(old)}, "after": {"تاريخ التسوية": str(body.new_date)}},
                                       ensure_ascii=False)))
    db.commit()
    return {"inv_number": inv_number, "settlement_entry_id": e.id, "settlement_date": str(body.new_date)}
