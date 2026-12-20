# -*- coding: utf-8 -*-
"""إعادة حساب رصيد ومتوسط تكلفة صنف من حركاته مرتبة بالتاريخ — تُستخدم عند تعديل فاتورة مشتريات قديمة.

قواعد الحركات (مطابقة لما تفعله شاشات النظام عند إنشاء كل نوع):
- استلام/افتتاحي/إلغاء مرتجع مشتريات: داخل بتكلفته ويدخل في المتوسط المرجّح.
- بيع/تسليم بضاعة: خارج بتكلفة المتوسط وقت الحركة (يُعاد حسابها = «تكلفة المبيعات»).
- باقي الحركات (مرتجع مشتريات، مرتجع مبيعات، جرد...): تغيّر الكمية فقط بتكلفتها المسجّلة، ولا تغيّر المتوسط
  (عدا أن الرصيد إذا صار صفراً بعد مرتجع مشتريات يُصفَّر المتوسط كما يفعل النظام).
"""
from typing import Dict, Iterable

from app.models.models import StockMove

AVG_IN = {"استلام مشتريات", "استلام مشتريات (معدّل)", "افتتاحي", "إلغاء مرتجع مشتريات"}
AT_AVG_OUT = {"بيع", "تسليم بضاعة"}
PURCHASE_RETURN = "مرتجع مشتريات"


def _f(v) -> float:
    try:
        return float(v or 0)
    except (TypeError, ValueError):
        return 0.0


def simulate(db, item_ids: Iterable[int]) -> Dict[int, dict]:
    """يرجع لكل صنف: final_qty, final_avg, moves = {move_id: {cost, balance, qty, type, ref, date}}."""
    out = {}
    for iid in set(item_ids):
        moves = sorted(db.query(StockMove).filter(StockMove.item_id == iid).all(),
                       key=lambda m: (m.move_date, 0 if m.move_type in AVG_IN else 1, m.id))
        qty = avg = 0.0
        rows = {}
        for m in moves:
            q = _f(m.qty)
            cost = _f(m.unit_cost)
            if m.move_type in AVG_IN:
                new_qty = qty + q
                if new_qty > 0 and qty > 0:
                    avg = (avg * qty + cost * q) / new_qty
                elif new_qty > 0:
                    avg = cost
                qty = new_qty
            elif m.move_type in AT_AVG_OUT:
                cost = avg
                qty += q
            else:
                qty += q
                if m.move_type == PURCHASE_RETURN and abs(qty) < 1e-9:
                    avg = 0.0
            rows[m.id] = {"cost": cost, "balance": qty, "qty": q, "type": m.move_type,
                          "ref": m.reference, "date": m.move_date, "stored_cost": _f(m.unit_cost)}
        out[iid] = {"final_qty": qty, "final_avg": avg, "moves": rows}
    return out
