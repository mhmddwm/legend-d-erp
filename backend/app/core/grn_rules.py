# -*- coding: utf-8 -*-
"""قواعد الاستلام المرتبط بأمر شراء (دوال نقية قابلة للاختبار بلا قاعدة بيانات).

- استلام أكثر من المتبقي في الأمر: استثناء يتطلب صلاحية «اعتماد» على المشتريات،
  وبحد أقصى نسبة من كمية الأمر (GRN_OVER_RECEIPT_MAX_PCT، الافتراضي 10).
- استلام صنف غير موجود في الأمر: استثناء يتطلب نفس الصلاحية.
- أي استثناء يتطلب سبباً مكتوباً، ويُسجَّل في الاستلام مع اسم المعتمِد.
"""
import os
from typing import Dict, List, Optional

EPS = 1e-6


def over_receipt_cap_pct() -> Optional[float]:
    """النسبة القصوى للزيادة فوق كمية الأمر. None = بلا سقف."""
    raw = os.getenv("GRN_OVER_RECEIPT_MAX_PCT", "10").strip().lower()
    if raw in ("unlimited", "none", "-1", ""):
        return None if raw != "" else 10.0
    try:
        return max(0.0, float(raw))
    except ValueError:
        return 10.0


def _fmt(n: float) -> str:
    return f"{n:.4f}".rstrip("0").rstrip(".")


def evaluate_receipt(
    ordered: Dict[int, float],
    received_before: Dict[int, float],
    incoming: List[dict],
    cap_pct: Optional[float],
    can_approve: bool,
) -> dict:
    """incoming: [{item_id, code, qty}] بالوحدة الأساسية.

    يرجع: exceptions (قائمة وصفية)، permission_errors، cap_errors، per_item (تفاصيل لكل صنف).
    """
    agg: Dict[int, dict] = {}
    for row in incoming:
        a = agg.setdefault(row["item_id"], {"code": row.get("code") or str(row["item_id"]), "qty": 0.0})
        a["qty"] += float(row["qty"])

    exceptions, perm_errors, cap_errors, per_item = [], [], [], {}
    for item_id, a in agg.items():
        qty_in, code = a["qty"], a["code"]
        if item_id not in ordered:
            per_item[item_id] = {"is_extra": True, "ordered": None, "over": 0.0}
            exceptions.append({"type": "extra", "code": code,
                               "text": f"الصنف {code} غير موجود في أمر الشراء (استلام {_fmt(qty_in)})"})
            if not can_approve:
                perm_errors.append(f"الصنف {code} غير موجود في أمر الشراء، ويتطلب إضافته صلاحية اعتماد المشتريات")
            continue

        ord_qty = float(ordered[item_id])
        rec = float(received_before.get(item_id, 0.0))
        remaining = max(0.0, ord_qty - rec)
        over = qty_in - remaining
        per_item[item_id] = {"is_extra": False, "ordered": ord_qty, "over": max(0.0, over)}
        if over > EPS:
            exceptions.append({"type": "over", "code": code, "over": over,
                               "text": f"زيادة {_fmt(over)} على الصنف {code} (المطلوب {_fmt(ord_qty)}، المستلم سابقاً {_fmt(rec)}، المتبقي {_fmt(remaining)}، المستلم الآن {_fmt(qty_in)})"})
            if cap_pct is not None and rec + qty_in > ord_qty * (1 + cap_pct / 100.0) + EPS:
                cap_errors.append(
                    f"الصنف {code}: إجمالي المستلم {_fmt(rec + qty_in)} يتجاوز الحد المسموح "
                    f"({_fmt(ord_qty * (1 + cap_pct / 100.0))} = المطلوب + {_fmt(cap_pct)}%). عدّل أمر الشراء أولاً."
                )
            elif not can_approve:
                perm_errors.append(f"الصنف {code}: الكمية تزيد عن المتبقي في الأمر، وتتطلب الزيادة صلاحية اعتماد المشتريات")
    return {"exceptions": exceptions, "permission_errors": perm_errors, "cap_errors": cap_errors, "per_item": per_item}


def po_status(ordered: Dict[int, float], received: Dict[int, float], current: str) -> str:
    """received إذا استُلم كل الأصناف بالكامل، partial إذا استُلم جزء، وإلا تبقى الحالة الحالية."""
    if not ordered:
        return current
    if all(received.get(i, 0.0) + EPS >= q for i, q in ordered.items()):
        return "received"
    if any(v > EPS for v in received.values()):
        return "partial"
    # لا استلام فعلي (مثلاً بعد إلغاء الاستلام): يعود الأمر «معتمداً» بدل بقائه مستلماً
    return "approved" if current in ("partial", "received") else current


# ---------------- المطابقة الثلاثية لفاتورة المورد ----------------
def invoice_match_tolerance_pct() -> float:
    """نسبة التسامح بين إجمالي فاتورة المورد وإجمالي النظام (الافتراضي 0.5%)."""
    try:
        return max(0.0, float(os.getenv("INVOICE_MATCH_TOLERANCE_PCT", "0.5")))
    except ValueError:
        return 0.5


def evaluate_invoice_match(system_total: float, supplier_total: float, tol_pct: float) -> dict:
    """matched إن كان الفرق ضمن التسامح (أو هللة التقريب)، وإلا variance."""
    diff = round(float(supplier_total) - float(system_total), 2)
    allowed = max(0.05, abs(float(system_total)) * tol_pct / 100.0)
    return {"status": "matched" if abs(diff) <= allowed + EPS else "variance", "diff": diff, "allowed": round(allowed, 2)}
