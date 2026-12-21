# -*- coding: utf-8 -*-
"""إعدادات عامة مشتركة. القراءة لكل مستخدم مسجّل (تحتاجها الشاشات)، والتعديل لمن يملك «اعتماد» المشتريات."""
import json
from typing import Any, Dict

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core import purchase_settings as pset
from app.core.security import require_permission
from app.database import get_db
from app.models.audit_log import AuditLog
from app.models.models import AppSetting

router = APIRouter(prefix="/api/app-settings", tags=["Settings"])


class SettingsIn(BaseModel):
    settings: Dict[str, Any]


def _meta(db: Session):
    row = db.query(AppSetting).filter(AppSetting.key == pset.KEY).first()
    return row


@router.get("/purchase")
def get_purchase_settings(db: Session = Depends(get_db)):
    row = _meta(db)
    return {
        "settings": pset.get_settings(db),
        "defaults": pset.DEFAULTS,
        "saved": bool(row),
        "updated_by": row.updated_by if row else None,
        "updated_at": row.updated_at.isoformat() if row and row.updated_at else None,
    }


@router.put("/purchase")
def put_purchase_settings(payload: SettingsIn, db: Session = Depends(get_db),
                          user=Depends(require_permission("purchasing", "approve"))):
    before = pset.get_settings(db)
    merged = {**before, **pset.sanitize(payload.settings)}
    who = getattr(user, "full_name", None) or getattr(user, "username", None) or "مستخدم النظام"
    row = _meta(db)
    if row:
        row.value = json.dumps(merged, ensure_ascii=False)
        row.updated_by = who
    else:
        db.add(AppSetting(key=pset.KEY, value=json.dumps(merged, ensure_ascii=False), updated_by=who))
    changed = {k: [before[k], merged[k]] for k in merged if before.get(k) != merged[k]}
    if changed:
        db.add(AuditLog(entity_type="purchase_settings", entity_id="purchase", action="update", actor=who,
                        details=json.dumps(changed, ensure_ascii=False)[:2000]))
    db.commit()
    return {"settings": merged, "changed": list(changed.keys())}


# ---------------- الحقول المخصصة لفاتورة المشتريات ----------------
from app.core import custom_fields as cfm  # noqa: E402


class FieldsIn(BaseModel):
    fields: list


@router.get("/purchase-fields")
def get_purchase_fields(db: Session = Depends(get_db)):
    return {"fields": cfm.get_defs(db), "types": cfm.TYPES, "positions": list(cfm.POSITIONS)}


@router.put("/purchase-fields")
def put_purchase_fields(payload: FieldsIn, db: Session = Depends(get_db),
                        user=Depends(require_permission("purchasing", "approve"))):
    fields = cfm.sanitize_defs(payload.fields)
    who = getattr(user, "full_name", None) or getattr(user, "username", None) or "مستخدم النظام"
    val = json.dumps({"fields": fields}, ensure_ascii=False)
    row = db.query(AppSetting).filter(AppSetting.key == cfm.KEY).first()
    if row:
        row.value, row.updated_by = val, who
    else:
        db.add(AppSetting(key=cfm.KEY, value=val, updated_by=who))
    db.add(AuditLog(entity_type="purchase_settings", entity_id="custom_fields", action="update", actor=who,
                    details=json.dumps([f["label"] for f in fields], ensure_ascii=False)[:2000]))
    db.commit()
    return {"fields": fields}
