# -*- coding: utf-8 -*-
"""إدارة حدود الأدوار. الصلاحية: users_permissions (GET=view, PUT=edit)."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app import role_limits as RL
from app.database import get_db
from app.models.user import Role
from app.core.security import get_current_user

router = APIRouter(prefix="/api/role-limits", tags=["RoleLimits"])


class LimitsIn(BaseModel):
    max_discount_pct: float | None = None
    max_discount_amount: float | None = None
    max_sales_invoice: float | None = None
    max_purchase_invoice: float | None = None


@router.get("")
def list_limits(db: Session = Depends(get_db)):
    return {"fields": RL.FIELDS, "limits": RL.load_all(db)}


@router.put("/{role_id}")
def put_limits(role_id: int, payload: LimitsIn, db: Session = Depends(get_db), user=Depends(get_current_user)):
    role = db.query(Role).filter(Role.id == role_id).first()
    if not role:
        raise HTTPException(404, "الدور غير موجود")
    if role.code == "admin":
        raise HTTPException(400, "مدير النظام معفى من الحدود دائماً")
    who = getattr(user, "full_name", "") or ""
    return {"role_id": role_id, "limits": RL.save_role(db, role_id, payload.model_dump(), who)}
