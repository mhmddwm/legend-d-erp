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


# ---------------- بيانات المنشأة (للفاتورة المطبوعة ورمز QR الزكاة والضريبة) ----------------
COMPANY_KEY = "company_profile"
COMPANY_FIELDS = ["name_ar", "name_en", "vat_number", "cr_number", "address", "city", "postal_code", "phone", "email"]


def _vat_ok(v: str) -> bool:
    """الرقم الضريبي السعودي: 15 رقماً يبدأ بـ 3 وينتهي بـ 3."""
    return len(v) == 15 and v.isdigit() and v[0] == "3" and v[-1] == "3"


@router.get("/company")
def get_company(db: Session = Depends(get_db)):
    row = db.query(AppSetting).filter(AppSetting.key == COMPANY_KEY).first()
    data = {}
    if row and row.value:
        try:
            data = json.loads(row.value)
        except ValueError:
            data = {}
    return {k: data.get(k, "") for k in COMPANY_FIELDS}


@router.put("/company")
def put_company(payload: SettingsIn, db: Session = Depends(get_db), user=Depends(require_permission("sales", "approve"))):
    from fastapi import HTTPException
    clean = {k: str(payload.settings.get(k) or "").strip()[:200] for k in COMPANY_FIELDS}
    if clean["vat_number"] and not _vat_ok(clean["vat_number"]):
        raise HTTPException(400, "الرقم الضريبي غير صحيح — يجب أن يكون 15 رقماً يبدأ بالرقم 3 وينتهي بالرقم 3")
    if not clean["name_ar"]:
        raise HTTPException(400, "اسم المنشأة إجباري")
    who = getattr(user, "full_name", None) or getattr(user, "username", None) or "مستخدم النظام"
    row = db.query(AppSetting).filter(AppSetting.key == COMPANY_KEY).first()
    before = {}
    if row:
        try:
            before = json.loads(row.value or "{}")
        except ValueError:
            before = {}
        row.value = json.dumps(clean, ensure_ascii=False)
        row.updated_by = who
    else:
        db.add(AppSetting(key=COMPANY_KEY, value=json.dumps(clean, ensure_ascii=False), updated_by=who))
    changed = {k: [before.get(k, ""), clean[k]] for k in clean if before.get(k, "") != clean[k]}
    if changed:
        db.add(AuditLog(entity_type="company_profile", entity_id="company", action="update", actor=who,
                        details=json.dumps(changed, ensure_ascii=False)[:2000]))
    db.commit()
    return clean
