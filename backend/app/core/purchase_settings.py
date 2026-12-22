# -*- coding: utf-8 -*-
"""سياسات المشتريات: تُحفظ على الخادم (جدول app_settings) وتُطبَّق على الخادم نفسه، فلا يمكن تجاوزها من المتصفح."""
import json
from datetime import date, timedelta
from typing import Any, Dict

from fastapi import HTTPException

KEY = "purchase"

# (القيمة الافتراضية، النوع، قيود)
SCHEMA: Dict[str, tuple] = {
    # قيم افتراضية تُعبَّأ في المستندات الجديدة
    "defaultBranch": ("", "str", None),
    "defaultWarehouseId": ("", "str", None),
    "defaultCostCenter": ("", "str", None),
    "defaultPaymentTerms": (30, "int", (0, 365)),
    "defaultTaxType": ("", "str", None),
    "taxCalcMethod": ("exclusive", "str", None),
    # ضوابط الإدخال
    "directInvoiceEnabled": (True, "bool", None),
    "allowDuplicateLines": (True, "bool", None),
    "allowZeroCostLines": (True, "bool", None),
    "allowFreeTextItems": (False, "bool", None),
    "requireSupplierInvoiceNo": (False, "bool", None),
    "duplicateSupplierInvoice": ("warn", "enum", ("warn", "block")),
    "maxBackdateDays": (0, "int", (0, 3650)),
    "allowFutureDates": (True, "bool", None),
    # اعتماد أوامر الشراء
    "poApprovalMode": ("always", "enum", ("always", "threshold", "never")),
    "poAutoApproveBelow": (0.0, "float", (0, 1e12)),
    # الاستلام والمطابقة
    "overReceiptMaxPct": (10.0, "float", (0, 1000)),
    "overReceiptUnlimited": (False, "bool", None),
    "invoiceMatchTolerancePct": (0.5, "float", (0, 100)),
    # رقابة الأسعار
    "priceVarianceWarnPct": (10.0, "float", (0, 1000)),
    "priceVarianceConfirm": (False, "bool", None),
}
DEFAULTS: Dict[str, Any] = {k: v[0] for k, v in SCHEMA.items()}


def sanitize(patch: dict) -> dict:
    """يقبل المفاتيح المعروفة فقط ويحوّل الأنواع ويقيّد المدى."""
    out = {}
    for k, (default, kind, rng) in SCHEMA.items():
        if k not in (patch or {}):
            continue
        v = patch[k]
        try:
            if kind == "bool":
                v = v if isinstance(v, bool) else str(v).strip().lower() in ("1", "true", "yes", "on")
            elif kind == "int":
                v = int(float(v))
            elif kind == "float":
                v = float(v)
            elif kind == "enum":
                v = str(v)
                if v not in rng:
                    continue
            else:
                v = str(v or "").strip()[:100]
            if kind in ("int", "float") and rng:
                v = max(rng[0], min(rng[1], v))
        except (TypeError, ValueError):
            continue
        out[k] = v
    return out


def get_settings(db) -> dict:
    from app.models.models import AppSetting
    row = db.query(AppSetting).filter(AppSetting.key == KEY).first()
    saved = {}
    if row:
        try:
            saved = json.loads(row.value) or {}
        except ValueError:
            saved = {}
    return {**DEFAULTS, **sanitize(saved)}


# ---------- قواعد تُطبَّق في مسارات المشتريات ----------
def check_doc_date(ps: dict, d, label: str) -> None:
    """منع التواريخ المستقبلية، وتجاوز الحد الأقصى للرجوع بالتاريخ."""
    if not d:
        return
    if isinstance(d, str):
        try:
            d = date.fromisoformat(d[:10])
        except ValueError:
            return
    today = date.today()
    if not ps["allowFutureDates"] and d > today:
        raise HTTPException(400, f"تاريخ {label} في المستقبل — سياسة المشتريات لا تسمح بالتواريخ المستقبلية")
    n = int(ps["maxBackdateDays"] or 0)
    if n > 0 and d < today - timedelta(days=n):
        raise HTTPException(400, f"تاريخ {label} أقدم من الحد المسموح ({n} يوماً) — سياسة المشتريات")


def over_receipt_cap(ps: dict):
    """النسبة القصوى للزيادة عند الاستلام المرتبط بأمر شراء؛ None = بلا سقف."""
    return None if ps["overReceiptUnlimited"] else float(ps["overReceiptMaxPct"])
