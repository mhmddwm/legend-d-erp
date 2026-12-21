# -*- coding: utf-8 -*-
"""حقول مخصصة لفاتورة المشتريات: التعريفات تُحفظ في app_settings (مفتاح purchase_custom_fields)،
وقيم كل فاتورة في العمود purchase_invoices.custom_fields (JSON: {key: value})."""
import json
import re
from datetime import date

from fastapi import HTTPException

KEY = "purchase_custom_fields"
TYPES = {
    "text": "نص قصير", "textarea": "نص طويل", "number": "رقم", "amount": "مبلغ", "date": "تاريخ",
    "select": "قائمة اختيار", "boolean": "نعم / لا", "email": "بريد إلكتروني", "phone": "هاتف", "url": "رابط",
}
POSITIONS = ("top", "bottom", "right", "left")
MAX_FIELDS = 40


def get_defs(db):
    from app.models.models import AppSetting
    row = db.query(AppSetting).filter(AppSetting.key == KEY).first()
    try:
        data = json.loads(row.value) if row else {}
    except Exception:
        data = {}
    return data.get("fields", []) if isinstance(data, dict) else []


def sanitize_defs(fields):
    if not isinstance(fields, list):
        raise HTTPException(400, "صيغة الحقول غير صحيحة")
    if len(fields) > MAX_FIELDS:
        raise HTTPException(400, f"الحد الأقصى {MAX_FIELDS} حقلاً مخصصاً")
    out, keys = [], set()
    for i, f in enumerate(fields):
        if not isinstance(f, dict):
            continue
        label = str(f.get("label") or "").strip()[:60]
        if not label:
            raise HTTPException(400, f"الحقل رقم {i + 1}: اسم الحقل مطلوب")
        key = re.sub(r"[^A-Za-z0-9_]", "", str(f.get("key") or ""))[:30]
        if not key or key in keys:
            raise HTTPException(400, f"الحقل «{label}»: المعرّف مفقود أو مكرر")
        keys.add(key)
        typ = f.get("type") if f.get("type") in TYPES else "text"
        opts = []
        if typ == "select":
            opts = [str(o).strip()[:60] for o in (f.get("options") or []) if str(o).strip()]
            opts = list(dict.fromkeys(opts))
            if not opts:
                raise HTTPException(400, f"الحقل «{label}»: أضف خيارات للقائمة")
        d = {
            "key": key, "label": label, "type": typ, "options": opts,
            "required": bool(f.get("required")), "active": f.get("active") is not False,
            "unique": bool(f.get("unique")) and typ in ("text", "number", "amount", "email", "phone", "url"),
            "default": str(f.get("default") or "")[:200], "placeholder": str(f.get("placeholder") or "")[:100],
            "help": str(f.get("help") or "")[:200],
            "position": f.get("position") if f.get("position") in POSITIONS else "bottom",
            "width": f.get("width") if f.get("width") in ("sm", "md", "lg") else "md",
            "show_in_list": bool(f.get("show_in_list")), "filterable": bool(f.get("filterable")),
            "show_in_print": f.get("show_in_print") is not False,
            "min": f.get("min") if isinstance(f.get("min"), (int, float)) else None,
            "max": f.get("max") if isinstance(f.get("max"), (int, float)) else None,
            "maxlength": int(f["maxlength"]) if str(f.get("maxlength") or "").isdigit() else None,
        }
        out.append(d)
    return out


def validate_values(db, values, exclude_inv=None):
    """يتحقق من قيم الفاتورة مقابل التعريفات النشطة ويعيد dict نظيفاً."""
    from app.models.models import PurchaseInvoice
    defs = [d for d in get_defs(db) if d.get("active", True)]
    values = values if isinstance(values, dict) else {}
    out = {}
    for d in defs:
        k, label, t = d["key"], d["label"], d["type"]
        v = values.get(k)
        if isinstance(v, str):
            v = v.strip()
        empty = v is None or v == "" or (t == "boolean" and v is None)
        if empty:
            if d.get("required"):
                raise HTTPException(400, f"الحقل «{label}» مطلوب")
            continue
        if t in ("text", "textarea", "phone"):
            v = str(v)
            lim = d.get("maxlength") or (2000 if t == "textarea" else 200)
            if len(v) > lim:
                raise HTTPException(400, f"الحقل «{label}» أطول من {lim} حرفاً")
        elif t == "email":
            v = str(v)
            if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", v):
                raise HTTPException(400, f"الحقل «{label}»: بريد إلكتروني غير صحيح")
        elif t == "url":
            v = str(v)
            if not re.match(r"^https?://", v):
                raise HTTPException(400, f"الحقل «{label}»: الرابط يجب أن يبدأ بـ http:// أو https://")
        elif t in ("number", "amount"):
            try:
                v = float(str(v).replace(",", ""))
            except ValueError:
                raise HTTPException(400, f"الحقل «{label}»: أدخل رقماً صحيحاً")
            if d.get("min") is not None and v < d["min"]:
                raise HTTPException(400, f"الحقل «{label}»: أقل من الحد الأدنى {d['min']}")
            if d.get("max") is not None and v > d["max"]:
                raise HTTPException(400, f"الحقل «{label}»: أكبر من الحد الأعلى {d['max']}")
            v = round(v, 2) if t == "amount" else v
        elif t == "date":
            try:
                v = date.fromisoformat(str(v)[:10]).isoformat()
            except ValueError:
                raise HTTPException(400, f"الحقل «{label}»: تاريخ غير صحيح")
        elif t == "select":
            if str(v) not in d.get("options", []):
                raise HTTPException(400, f"الحقل «{label}»: القيمة «{v}» ليست من الخيارات")
            v = str(v)
        elif t == "boolean":
            v = v is True or str(v).lower() in ("1", "true", "yes", "نعم")
        out[k] = v
        if d.get("unique"):
            for inv in db.query(PurchaseInvoice).filter(PurchaseInvoice.status != "cancelled").all():
                if inv.inv_number != exclude_inv and isinstance(inv.custom_fields, dict) and \
                        str(inv.custom_fields.get(k, "")).strip().lower() == str(v).strip().lower():
                    raise HTTPException(400, f"الحقل «{label}»: القيمة «{v}» مستخدمة في الفاتورة {inv.inv_number}")
    return out
