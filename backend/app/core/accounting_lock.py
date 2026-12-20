# -*- coding: utf-8 -*-
"""تاريخ «مقفل حتى» للفترة المحاسبية: قيود تسوية تعديل المشتريات لا تُرحَّل بتاريخ داخل فترة مقفلة."""
import json
from datetime import date, timedelta

KEY = "accounting"


def get_lock(db):
    from app.models.models import AppSetting
    row = db.query(AppSetting).filter(AppSetting.key == KEY).first()
    if not row:
        return None
    try:
        v = (json.loads(row.value) or {}).get("lockedUntil")
        return date.fromisoformat(v[:10]) if v else None
    except (ValueError, TypeError):
        return None


def set_lock(db, d, who):
    from app.models.models import AppSetting
    val = json.dumps({"lockedUntil": d.isoformat() if d else None})
    row = db.query(AppSetting).filter(AppSetting.key == KEY).first()
    if row:
        row.value, row.updated_by = val, who
    else:
        db.add(AppSetting(key=KEY, value=val, updated_by=who))


def first_open_day(lock):
    return lock + timedelta(days=1)
