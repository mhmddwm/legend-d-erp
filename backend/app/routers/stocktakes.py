# -*- coding: utf-8 -*-
"""
وحدة الجرد المخزني (Stocktake) — الهجرة 044
============================================
الدورة:  إنشاء جلسة (لقطة كميات النظام) ← إدخال الكميات الفعلية ← مراجعة الفروقات ← اعتماد.

مبادئ التصميم
  • الجلسة مسودة (draft) حتى الاعتماد؛ لا يتأثر المخزون ولا القيود قبله.
  • الاعتماد (approve) يتطلب صلاحية «اعتماد» ويطبّق «الكمية الفعلية» كهدف: الفرق = الفعلي − رصيد النظام
    وقت الاعتماد. إن تغيّر رصيد النظام عن اللقطة (حركة بيع/استلام أثناء العدّ) يُنبَّه المعتمِد ويشترط
    تأكيداً صريحاً (confirm_stale).
  • الزيادة والعجز تُقيَّم بمتوسط التكلفة الحالي (WAC) فلا يتغير المتوسط بسبب الجرد.
  • كل فرق يُنشئ حركة مخزون (جرد - زيادة / جرد - عجز) فتظهر في كارت الصنف، وقيداً واحداً:
        زيادة:  مدين المخزون / دائن فروقات الجرد (52)
        عجز  :  مدين فروقات الجرد (52) / دائن المخزون
  • الإلغاء يعكس الحركات بحركات «إلغاء جرد» ويُلغي القيد، ويبقى المستند بسريال وحالة «ملغاة».
  • الأصناف التي لم تُعدّ (counted_qty فارغ) تُتجاهل ولا تُصفَّر أبداً.
"""
from datetime import date as date_type, datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.account_defaults import get_default_account
from app.core.permissions import has_permission
from app.core.security import get_current_user, require_permission, user_permissions
from app.database import get_db
from app.models.audit_log import AuditLog
from app.models.location import WarehouseLocation
from app.models.models import (
    Account, Category, Item, JournalEntry, JournalEntryLine, StockMove, Stocktake, StocktakeLine,
)
from app.models.warehouse import Warehouse
from app.models.warehouse_stock import WarehouseStock

router = APIRouter(prefix="/api/stocktakes", tags=["Stocktake"])

ADJUST_ACCOUNT_LEGACY = "52"
MOVE_SURPLUS = "جرد - زيادة"
MOVE_SHORTAGE = "جرد - عجز"
MOVE_CANCEL = "إلغاء جرد"
EPS = 0.0001

REASONS = ["تالف", "منتهي الصلاحية", "سرقة / فقد", "خطأ تسجيل سابق", "خطأ في العدّ", "بضاعة غير مسجلة", "أخرى"]


# ------------------------------------------------------------------ مساعدات
def _f(v) -> float:
    return float(v or 0)


def _who(user) -> str:
    return (getattr(user, "full_name", None) or getattr(user, "username", None)
            or getattr(user, "email", None) or str(getattr(user, "id", "")) or "مستخدم النظام")


def _log(db, st, action, user, details=None):
    db.add(AuditLog(entity_type="stocktake", entity_id=st.number, action=action,
                    actor=_who(user), details=details))


def _next_number(db) -> str:
    last = db.query(Stocktake.number).filter(Stocktake.number.like("CNT-%")).order_by(Stocktake.number.desc()).first()
    seq = 1
    if last and last[0]:
        tail = last[0].split("-")[-1]
        if tail.isdigit():
            seq = int(tail) + 1
    return f"CNT-{str(seq).zfill(6)}"


def _warehouse(db, warehouse_id) -> Warehouse:
    q = db.query(Warehouse).filter(Warehouse.is_active.is_(True))
    wh = q.filter(Warehouse.id == warehouse_id).first() if warehouse_id else (
        q.filter(Warehouse.is_default.is_(True)).first() or q.filter(Warehouse.code == "MAIN").first())
    if not wh:
        raise HTTPException(400, "المستودع غير موجود أو غير نشط — اختر مستودعاً صالحاً للجرد")
    return wh


def _is_default_wh(db, wh) -> bool:
    d = db.query(Warehouse).filter(Warehouse.is_default.is_(True)).first() or db.query(Warehouse).filter(Warehouse.code == "MAIN").first()
    return bool(d and d.id == wh.id)


def _system_qty(db, item, wh) -> float:
    """رصيد الصنف بالمستودع من warehouse_stock. إن لم تُسجَّل للصنف أي أرصدة مستودعية إطلاقاً
    (بيانات قديمة) يُؤخذ رصيده العام للمستودع الافتراضي فقط."""
    rows = db.query(func.coalesce(func.sum(WarehouseStock.quantity), 0)).filter(
        WarehouseStock.item_id == item.id, WarehouseStock.warehouse_id == wh.id).scalar()
    if _f(rows) > 0:
        return _f(rows)
    has_any = db.query(WarehouseStock.id).filter(WarehouseStock.item_id == item.id).first()
    if not has_any and _is_default_wh(db, wh):
        return _f(item.qty)
    return _f(rows)


def _apply_to_warehouse(db, item, wh, diff: float, base: float = 0.0):
    """يطبّق الفرق على أرصدة المستودع (زيادة: أول موقع؛ عجز: من المواقع الأكبر رصيداً). المتوسط لا يتغير.
    base = رصيد النظام قبل الفرق؛ إن لم توجد أرصدة مستودعية للصنف (بيانات قديمة) يُنشأ سطر برصيد base أولاً
    حتى يبقى مجموع المستودعات مطابقاً لرصيد الصنف."""
    if abs(diff) < EPS:
        return
    rows = (db.query(WarehouseStock)
            .filter(WarehouseStock.item_id == item.id, WarehouseStock.warehouse_id == wh.id)
            .order_by(WarehouseStock.id.asc()).all())
    if not rows and base > EPS and not db.query(WarehouseStock.id).filter(WarehouseStock.item_id == item.id).first():
        loc = (db.query(WarehouseLocation).filter(WarehouseLocation.warehouse_id == wh.id)
               .order_by(WarehouseLocation.id.asc()).first())
        if loc is None:
            loc = WarehouseLocation(warehouse_id=wh.id, code="GENERAL", name="موقع عام")
            db.add(loc)
            db.flush()
        seed = WarehouseStock(item_id=item.id, warehouse_id=wh.id, location_id=loc.id,
                              quantity=base, avg_cost=_f(item.avg_cost))
        db.add(seed)
        db.flush()
        rows = [seed]
    if diff > 0:
        row = rows[0] if rows else None
        if row is None:
            loc = (db.query(WarehouseLocation).filter(WarehouseLocation.warehouse_id == wh.id)
                   .order_by(WarehouseLocation.id.asc()).first())
            if loc is None:
                loc = WarehouseLocation(warehouse_id=wh.id, code="GENERAL", name="موقع عام")
                db.add(loc)
                db.flush()
            row = WarehouseStock(item_id=item.id, warehouse_id=wh.id, location_id=loc.id,
                                 quantity=0, avg_cost=_f(item.avg_cost))
            db.add(row)
            db.flush()
        row.quantity = _f(row.quantity) + diff
        return
    need = -diff
    for row in sorted(rows, key=lambda r: -_f(r.quantity)):
        take = min(need, _f(row.quantity))
        row.quantity = _f(row.quantity) - take
        need -= take
        if need < EPS:
            break


def _inventory_accounts(db):
    inv_code = get_default_account(db, "inventory")
    adj_code = get_default_account(db, "inventory_adjust", ADJUST_ACCOUNT_LEGACY)
    inv = db.query(Account).filter(Account.code == inv_code).first()
    if not inv:
        raise HTTPException(400, f"حساب المخزون ({inv_code}) غير موجود بدليل الحسابات")
    adj = db.query(Account).filter(Account.code == adj_code).first()
    if not adj:
        parent = db.query(Account).filter(Account.code == "5").first()
        adj = Account(code=adj_code, name_ar="فروقات جرد ومخزون تالف/متقادم",
                      name_en="Inventory Adjustments & Obsolescence", account_type="expenses",
                      nature="مدين", parent_code=parent.code if parent else None, opening_balance=0)
        db.add(adj)
        db.flush()
    return inv, adj


def _post_journal(db, st, surplus: float, shortage: float, user):
    surplus, shortage = round(surplus, 2), round(shortage, 2)
    if surplus <= 0 and shortage <= 0:
        return None
    inv, adj = _inventory_accounts(db)
    entry = JournalEntry(
        entry_date=st.count_date, description=f"جرد مخزني {st.number}",
        source_type="stocktake", source_ref=st.number, status="posted",
        total_amount=round(surplus + shortage, 2), created_by_name=_who(user),
    )
    db.add(entry)
    db.flush()
    n = 0

    def line(code, debit, credit, text):
        nonlocal n
        n += 1
        db.add(JournalEntryLine(entry_id=entry.id, line_no=n, account_code=code,
                                debit=debit, credit=credit, line_description=text))

    if surplus > 0:
        line(inv.code, surplus, 0, f"زيادة جرد {st.number}")
        line(adj.code, 0, surplus, f"فروقات جرد (زيادة) {st.number}")
    if shortage > 0:
        line(adj.code, shortage, 0, f"فروقات جرد (عجز) {st.number}")
        line(inv.code, 0, shortage, f"عجز جرد {st.number}")
    return entry


# ------------------------------------------------------------------ المخططات
class StocktakeCreate(BaseModel):
    count_date: Optional[date_type] = None
    warehouse_id: Optional[int] = None
    scope: str = Field("all", pattern="^(all|category|selected)$")
    category_code: Optional[str] = None
    item_codes: List[str] = []
    include_zero: bool = False
    blind: bool = False
    notes: Optional[str] = None


class LineIn(BaseModel):
    item_id: int
    counted_qty: Optional[float] = None
    reason: Optional[str] = None
    notes: Optional[str] = None


class LinesIn(BaseModel):
    lines: List[LineIn]
    notes: Optional[str] = None


class AddItemIn(BaseModel):
    code: str


class ApproveIn(BaseModel):
    confirm_stale: bool = False


# ------------------------------------------------------------------ التمثيل
def _line_out(db, st, ln, item, wh, hide_system: bool, live: bool):
    system = _f(ln.system_qty)
    counted = None if ln.counted_qty is None else _f(ln.counted_qty)
    cost = _f(ln.unit_cost)
    out = {
        "item_id": ln.item_id, "code": item.code, "name": item.name, "unit": item.unit,
        "category_code": item.category_code, "counted_qty": counted, "unit_cost": cost,
        "reason": ln.reason, "notes": ln.notes,
    }
    if st.status == "posted":
        out["applied_diff"] = None if ln.applied_diff is None else _f(ln.applied_diff)
    if hide_system:
        out.update(system_qty=None, diff=None, diff_value=None, stale=False)
        return out
    diff = None if counted is None else round(counted - system, 4)
    if st.status in ("posted", "cancelled") and ln.applied_diff is not None and counted is not None:
        # المعتمد: يُعرض ما رُحِّل فعلاً (رصيد النظام وقت الاعتماد وتكلفته) لا لقطة بداية الجلسة
        diff = round(_f(ln.applied_diff), 4)
        system = round(counted - diff, 4)
        cost = _f(ln.applied_cost) if ln.applied_cost is not None else cost
        out["unit_cost"] = cost
    out.update(system_qty=system, diff=diff,
               diff_value=None if diff is None else round(diff * cost, 2))
    if live:
        current = _system_qty(db, item, wh)
        out["current_qty"] = current
        out["stale"] = abs(current - system) > EPS
    else:
        out["stale"] = False
    return out


def _detail(db, st, user, reveal=False, with_lines=True):
    wh = db.query(Warehouse).filter(Warehouse.id == st.warehouse_id).first()
    can_reveal = has_permission(user_permissions(user), "inv_stocktake", "approve")
    hide = bool(st.blind and st.status == "draft" and not (reveal and can_reveal))
    live = st.status == "draft" and not hide
    items = {i.id: i for i in db.query(Item).filter(Item.id.in_([l.item_id for l in st.lines] or [0])).all()}
    lines = [_line_out(db, st, l, items[l.item_id], wh, hide, live) for l in st.lines if l.item_id in items]
    counted = [l for l in lines if l["counted_qty"] is not None]
    withdiff = [l for l in counted if not hide and l["diff"] is not None and abs(l["diff"]) > EPS]
    if st.status == "posted":
        surplus, shortage = _f(st.surplus_value), _f(st.shortage_value)
    else:
        surplus = round(sum(l["diff_value"] for l in withdiff if l["diff"] > 0), 2)
        shortage = round(-sum(l["diff_value"] for l in withdiff if l["diff"] < 0), 2)
    head = {
        "id": st.id, "number": st.number, "count_date": str(st.count_date), "status": st.status,
        "warehouse_id": st.warehouse_id, "warehouse": f"{wh.code} — {wh.name}" if wh else "",
        "scope": st.scope, "category_code": st.category_code, "blind": bool(st.blind),
        "hidden": hide, "notes": st.notes, "journal_entry_id": st.journal_entry_id,
        "created_by": st.created_by, "posted_by": st.posted_by,
        "posted_at": st.posted_at.isoformat() if st.posted_at else None,
        "items_total": len(lines), "items_counted": len(counted),
        "items_with_diff": len(withdiff), "stale_count": sum(1 for l in lines if l.get("stale")),
        "surplus_value": surplus, "shortage_value": shortage, "net_value": round(surplus - shortage, 2),
    }
    if with_lines:
        head["lines"] = lines
    return head


def _get(db, st_id) -> Stocktake:
    st = db.query(Stocktake).filter(Stocktake.id == st_id).first()
    if not st:
        raise HTTPException(404, "جلسة الجرد غير موجودة")
    return st


def _draft(st):
    if st.status != "draft":
        raise HTTPException(400, "الجرد " + ("معتمد" if st.status == "posted" else "ملغى") + " ولا يمكن تعديله")


# ------------------------------------------------------------------ المسارات
@router.get("/meta")
def stocktake_meta():
    return {"reasons": REASONS}


@router.get("")
def list_stocktakes(status: Optional[str] = None, warehouse_id: Optional[int] = None,
                    db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    q = db.query(Stocktake).order_by(Stocktake.id.desc())
    if status:
        q = q.filter(Stocktake.status == status)
    if warehouse_id:
        q = q.filter(Stocktake.warehouse_id == warehouse_id)
    out = []
    for st in q.limit(500).all():
        total = len(st.lines)
        counted = sum(1 for l in st.lines if l.counted_qty is not None)
        wh = db.query(Warehouse).filter(Warehouse.id == st.warehouse_id).first()
        out.append({
            "id": st.id, "number": st.number, "count_date": str(st.count_date), "status": st.status,
            "warehouse": f"{wh.code} — {wh.name}" if wh else "", "blind": bool(st.blind),
            "items_total": total, "items_counted": counted,
            "surplus_value": _f(st.surplus_value), "shortage_value": _f(st.shortage_value),
            "created_by": st.created_by, "posted_by": st.posted_by, "notes": st.notes,
        })
    return out


@router.post("", status_code=201)
def create_stocktake(payload: StocktakeCreate, db: Session = Depends(get_db),
                     current_user=Depends(get_current_user)):
    wh = _warehouse(db, payload.warehouse_id)
    # جلسة مسودة واحدة لكل مستودع+نطاق تكفي لتفادي ازدواج العدّ على نفس الأصناف
    open_same = db.query(Stocktake).filter(Stocktake.warehouse_id == wh.id, Stocktake.status == "draft",
                                           Stocktake.scope == payload.scope,
                                           Stocktake.category_code == (payload.category_code if payload.scope == "category" else None)).first()
    if open_same and payload.scope == "all":
        raise HTTPException(409, f"توجد جلسة جرد مفتوحة لهذا المستودع ({open_same.number}). أكملها أو ألغها أولاً.")

    q = db.query(Item).filter(Item.is_active.is_(True))
    if payload.scope == "category":
        if not payload.category_code or not db.query(Category).filter(Category.code == payload.category_code).first():
            raise HTTPException(400, "اختر تصنيفاً صالحاً للجرد")
        q = q.filter(Item.category_code == payload.category_code)
    elif payload.scope == "selected":
        if not payload.item_codes:
            raise HTTPException(400, "اختر صنفاً واحداً على الأقل")
        q = q.filter(Item.code.in_(payload.item_codes))
    items = q.order_by(Item.code.asc()).all()

    st = Stocktake(number=_next_number(db), count_date=payload.count_date or date_type.today(),
                   warehouse_id=wh.id, status="draft", scope=payload.scope,
                   category_code=payload.category_code if payload.scope == "category" else None,
                   blind=payload.blind, notes=payload.notes, created_by=_who(current_user))
    db.add(st)
    db.flush()
    added = 0
    for it in items:
        sysq = _system_qty(db, it, wh)
        if payload.scope == "all" and not payload.include_zero and abs(sysq) < EPS:
            continue
        db.add(StocktakeLine(stocktake_id=st.id, item_id=it.id, system_qty=sysq, unit_cost=_f(it.avg_cost)))
        added += 1
    if added == 0:
        db.rollback()
        raise HTTPException(400, "لا توجد أصناف مطابقة للنطاق المختار (جرّب «تضمين الأصناف ذات الرصيد صفر»)")
    _log(db, st, "create", current_user, f"مستودع {wh.code} — {added} صنف — نطاق {payload.scope}" + (" — جرد أعمى" if payload.blind else ""))
    db.commit()
    db.refresh(st)
    return _detail(db, st, current_user, with_lines=False)


@router.get("/{st_id}")
def get_stocktake(st_id: int, reveal: bool = Query(False), db: Session = Depends(get_db),
                  current_user=Depends(get_current_user)):
    return _detail(db, _get(db, st_id), current_user, reveal=reveal)


@router.put("/{st_id}/lines")
def save_lines(st_id: int, payload: LinesIn, db: Session = Depends(get_db),
               current_user=Depends(get_current_user)):
    st = _get(db, st_id)
    _draft(st)
    by_item = {l.item_id: l for l in st.lines}
    for li in payload.lines:
        ln = by_item.get(li.item_id)
        if ln is None:
            raise HTTPException(400, f"الصنف {li.item_id} ليس ضمن هذه الجلسة")
        if li.counted_qty is not None and li.counted_qty < 0:
            raise HTTPException(400, "الكمية الفعلية لا يمكن أن تكون سالبة")
        ln.counted_qty = li.counted_qty
        ln.reason = (li.reason or None)
        ln.notes = (li.notes or None)
    if payload.notes is not None:
        st.notes = payload.notes
    db.commit()
    db.refresh(st)
    return _detail(db, st, current_user, with_lines=False)


@router.post("/{st_id}/add-item")
def add_item(st_id: int, payload: AddItemIn, db: Session = Depends(get_db),
             current_user=Depends(get_current_user)):
    st = _get(db, st_id)
    _draft(st)
    item = db.query(Item).filter(Item.code == payload.code.strip()).first()
    if not item:
        raise HTTPException(404, "الصنف غير موجود")
    if any(l.item_id == item.id for l in st.lines):
        raise HTTPException(409, "الصنف مضاف بالفعل إلى هذه الجلسة")
    wh = db.query(Warehouse).filter(Warehouse.id == st.warehouse_id).first()
    db.add(StocktakeLine(stocktake_id=st.id, item_id=item.id, system_qty=_system_qty(db, item, wh),
                         unit_cost=_f(item.avg_cost)))
    _log(db, st, "add_item", current_user, item.code)
    db.commit()
    return {"ok": True}


@router.post("/{st_id}/refresh")
def refresh_system(st_id: int, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    """يعيد التقاط كميات النظام والتكلفة (بعد حركات حدثت أثناء العدّ). الكميات المعدودة تبقى كما هي."""
    st = _get(db, st_id)
    _draft(st)
    wh = db.query(Warehouse).filter(Warehouse.id == st.warehouse_id).first()
    items = {i.id: i for i in db.query(Item).filter(Item.id.in_([l.item_id for l in st.lines] or [0])).all()}
    n = 0
    for ln in st.lines:
        it = items.get(ln.item_id)
        if not it:
            continue
        sysq = _system_qty(db, it, wh)
        if abs(sysq - _f(ln.system_qty)) > EPS or abs(_f(it.avg_cost) - _f(ln.unit_cost)) > EPS:
            ln.system_qty, ln.unit_cost = sysq, _f(it.avg_cost)
            n += 1
    _log(db, st, "refresh", current_user, f"حُدّثت {n} سطراً")
    db.commit()
    return {"updated": n}


@router.post("/{st_id}/approve")
def approve_stocktake(st_id: int, payload: ApproveIn = ApproveIn(), db: Session = Depends(get_db),
                      current_user=Depends(require_permission("inv_stocktake", "approve"))):
    """اعتماد الجرد وترحيله: حركات مخزون + أرصدة المستودع + قيد (مسار يحتوي approve ⇒ صلاحية «اعتماد»)."""
    st = _get(db, st_id)
    _draft(st)
    wh = db.query(Warehouse).filter(Warehouse.id == st.warehouse_id).first()
    items = {i.id: i for i in db.query(Item).filter(Item.id.in_([l.item_id for l in st.lines] or [0])).with_for_update().all()}
    counted = [l for l in st.lines if l.counted_qty is not None]
    if not counted:
        raise HTTPException(400, "لم تُدخَل أي كمية فعلية بعد — لا يوجد ما يُعتمد")

    plan, stale = [], []
    for ln in counted:
        it = items[ln.item_id]
        current = _system_qty(db, it, wh)
        if abs(current - _f(ln.system_qty)) > EPS:
            stale.append(it.code)
        diff = round(_f(ln.counted_qty) - current, 4)
        plan.append((ln, it, diff, _f(it.avg_cost), current))
    if stale and not payload.confirm_stale:
        raise HTTPException(409, "تغيّر رصيد النظام منذ لقطة الجرد لهذه الأصناف: " + "، ".join(stale[:8]) +
                            ("…" if len(stale) > 8 else "") +
                            ". حدّث اللقطة وراجع الفروقات، أو أكّد الاعتماد (سيُطبَّق الفرق على الرصيد الحالي).")

    surplus = shortage = 0.0
    n_moves = 0
    for ln, it, diff, cost, current in plan:
        ln.applied_diff, ln.applied_cost = diff, cost
        if abs(diff) < EPS:
            continue
        new_qty = _f(it.qty) + diff
        if new_qty < -EPS:
            raise HTTPException(400, f"لا يمكن اعتماد الجرد: رصيد الصنف {it.code} العام سيصبح سالباً")
        it.qty = max(new_qty, 0)
        _apply_to_warehouse(db, it, wh, diff, base=current)
        db.add(StockMove(move_date=st.count_date, item_id=it.id,
                         move_type=MOVE_SURPLUS if diff > 0 else MOVE_SHORTAGE,
                         reference=f"CNT-{st.number}", warehouse_id=wh.id,
                         qty=diff, unit_cost=cost, balance_after=_f(it.qty)))
        n_moves += 1
        if diff > 0:
            surplus += diff * cost
        else:
            shortage += -diff * cost

    entry = _post_journal(db, st, surplus, shortage, current_user)
    st.journal_entry_id = entry.id if entry else None
    st.surplus_value, st.shortage_value = round(surplus, 2), round(shortage, 2)
    st.status = "posted"
    st.posted_by = _who(current_user)
    st.posted_at = datetime.now(timezone.utc)
    _log(db, st, "approve", current_user,
         f"{n_moves} حركة — زيادة {st.surplus_value:.2f} — عجز {st.shortage_value:.2f}" +
         (f" — تأكيد رغم تغيّر الرصيد: {len(stale)} صنف" if stale else ""))
    db.commit()
    db.refresh(st)
    return _detail(db, st, current_user, with_lines=False)


@router.post("/{st_id}/cancel")
def cancel_stocktake(st_id: int, db: Session = Depends(get_db),
                     current_user=Depends(require_permission("inv_stocktake", "delete"))):
    """إلغاء جرد معتمد: يعكس الحركات بحركات «إلغاء جرد» ويُلغي القيد. المسودة تُحذف بـ DELETE."""
    st = _get(db, st_id)
    if st.status == "cancelled":
        raise HTTPException(400, "الجرد ملغى بالفعل")
    if st.status != "posted":
        raise HTTPException(400, "المسودة تُحذف ولا تُلغى")
    wh = db.query(Warehouse).filter(Warehouse.id == st.warehouse_id).first()
    items = {i.id: i for i in db.query(Item).filter(Item.id.in_([l.item_id for l in st.lines] or [0])).with_for_update().all()}
    todo = [(l, items[l.item_id]) for l in st.lines if l.applied_diff is not None and abs(_f(l.applied_diff)) > EPS]
    for ln, it in todo:                      # تحقق مسبق قبل أي تعديل
        if _f(it.qty) - _f(ln.applied_diff) < -EPS:
            raise HTTPException(400, f"لا يمكن إلغاء الجرد: رصيد الصنف {it.code} الحالي أقل من الزيادة المعتمدة (تمت حركات لاحقة). "
                                     "استخدم جرداً جديداً للتصحيح.")
    for ln, it in todo:
        back = -_f(ln.applied_diff)
        it.qty = max(_f(it.qty) + back, 0)
        _apply_to_warehouse(db, it, wh, back)
        db.add(StockMove(move_date=date_type.today(), item_id=it.id, move_type=MOVE_CANCEL,
                         reference=f"CNT-{st.number}-CANCEL", warehouse_id=wh.id,
                         qty=back, unit_cost=_f(ln.applied_cost), balance_after=_f(it.qty)))
    if st.journal_entry_id:
        je = db.query(JournalEntry).filter(JournalEntry.id == st.journal_entry_id).first()
        if je and je.status == "posted":
            je.status = "cancelled"
    st.status = "cancelled"
    st.cancelled_by = _who(current_user)
    st.cancelled_at = datetime.now(timezone.utc)
    _log(db, st, "cancel", current_user, f"عُكست {len(todo)} حركة وأُلغي القيد")
    db.commit()
    db.refresh(st)
    return _detail(db, st, current_user, with_lines=False)


@router.delete("/{st_id}", status_code=204)
def delete_draft(st_id: int, db: Session = Depends(get_db),
                 current_user=Depends(require_permission("inv_stocktake", "delete"))):
    st = _get(db, st_id)
    if st.status != "draft":
        raise HTTPException(400, "لا يُحذف إلا الجرد غير المعتمد (المعتمد يُلغى)")
    _log(db, st, "delete_draft", current_user, "حذف مسودة جرد")
    db.delete(st)
    db.commit()
    return None
