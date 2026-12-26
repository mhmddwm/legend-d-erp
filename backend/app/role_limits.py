# -*- coding: utf-8 -*-
"""حدود الدور (v113): سقوف تشغيلية لكل دور وظيفي، تتجاوز «يرى/لا يرى».
تُخزَّن في AppSetting بمفتاح role_limits = {"<role_id>": {حدّ: رقم}}؛ فارغ أو 0 = بلا حدّ.
مدير النظام (admin) معفى دائماً. التجاوز يُمنع برسالة عربية واضحة (403) ويُسجَّل بسجل النشاط."""
import json
from typing import Optional

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models.models import AppSetting

KEY = "role_limits"
FIELDS = {
    "max_discount_pct": "أقصى نسبة خصم %",
    "max_discount_amount": "أقصى مبلغ خصم",
    "max_sales_invoice": "أقصى مبلغ فاتورة مبيعات",
    "max_purchase_invoice": "أقصى مبلغ فاتورة مشتريات",
}
_EPS = 0.0001


def _num(v) -> Optional[float]:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if f > 0 else None


def sanitize(d: dict) -> dict:
    out = {}
    for k in FIELDS:
        n = _num((d or {}).get(k))
        if n is not None:
            out[k] = round(min(n, 100.0), 4) if k == "max_discount_pct" else round(n, 2)
    return out


def load_all(db: Session) -> dict:
    row = db.query(AppSetting).filter(AppSetting.key == KEY).first()
    if not row:
        return {}
    try:
        v = json.loads(row.value)
        return v if isinstance(v, dict) else {}
    except Exception:
        return {}


def save_role(db: Session, role_id: int, limits: dict, who: str = ""):
    allv = load_all(db)
    clean = sanitize(limits)
    if clean:
        allv[str(role_id)] = clean
    else:
        allv.pop(str(role_id), None)
    row = db.query(AppSetting).filter(AppSetting.key == KEY).first()
    txt = json.dumps(allv, ensure_ascii=False)
    if row:
        row.value, row.updated_by = txt, who
    else:
        db.add(AppSetting(key=KEY, value=txt, updated_by=who))
    db.commit()
    return clean


def limits_for_user(db: Session, user) -> dict:
    role = getattr(user, "role_rel", None)
    rid = getattr(role, "id", None)
    if role is None or rid is None or getattr(role, "code", None) == "admin":
        return {}
    return sanitize(load_all(db).get(str(rid)) or {})


def check_limits(db: Session, user, *, discount_pct: float = 0.0, discount_amount: float = 0.0,
                 sales_total: Optional[float] = None, purchase_total: Optional[float] = None):
    """ترفع HTTPException(403) إن تجاوز الإجراء حدّ دور المستخدم."""
    lim = limits_for_user(db, user)
    if not lim:
        return
    role_name = getattr(getattr(user, "role_rel", None), "name_ar", "") or "دورك"
    hint = " — اطلب من مسؤول بصلاحية أعلى تنفيذ العملية أو تعديل حدود الدور."

    def deny(msg):
        raise HTTPException(status_code=403, detail=f"{msg} (الحد المسموح لدور «{role_name}»){hint}")

    if "max_discount_pct" in lim and float(discount_pct or 0) > lim["max_discount_pct"] + _EPS:
        deny(f"نسبة الخصم {float(discount_pct):.2f}% تتجاوز {lim['max_discount_pct']:g}%")
    if "max_discount_amount" in lim and float(discount_amount or 0) > lim["max_discount_amount"] + 0.005:
        deny(f"مبلغ الخصم {float(discount_amount):,.2f} يتجاوز {lim['max_discount_amount']:,.2f}")
    if sales_total is not None and "max_sales_invoice" in lim and float(sales_total) > lim["max_sales_invoice"] + 0.005:
        deny(f"إجمالي الفاتورة {float(sales_total):,.2f} يتجاوز {lim['max_sales_invoice']:,.2f}")
    if purchase_total is not None and "max_purchase_invoice" in lim and float(purchase_total) > lim["max_purchase_invoice"] + 0.005:
        deny(f"إجمالي فاتورة الشراء {float(purchase_total):,.2f} يتجاوز {lim['max_purchase_invoice']:,.2f}")
