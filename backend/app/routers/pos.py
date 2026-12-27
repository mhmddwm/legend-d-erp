# -*- coding: utf-8 -*-
"""
نقاط البيع (الكاشير) — الهجرة 049
=================================
• كتالوج سريع للكاشير: كل صنف بوحداته (من قالب الوحدات) وسعر كل وحدة + الباركود وكود الكاشير.
• جلسة كاشير (فتح بعهدة افتتاحية ← بيع ← إغلاق بجرد نقدية وفرق).
• كل عملية بيع تُنشئ **فاتورة مبيعات عادية** (تخصم المخزون وتظهر في كارت الصنف وقيد الإيراد/التكلفة)
  ثم **قيد قبض** يسوّي ذمة «العميل النقدي»: مدين صندوق/شبكة/تحويل ← دائن حساب العملاء.
• البيع بأي وحدة: الكمية تُحوَّل للوحدة الأساسية (× المعامل) وسعر الوحدة الأساسية = سعر الوحدة ÷ المعامل.
• السعر يأتي من الخادم دائماً (لا يقبل سعراً من الواجهة) — الخصومات مرحلة لاحقة بصلاحية.
"""
import hashlib
from datetime import date as date_type, timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.account_defaults import get_default_account
from app.core.security import get_current_user
from app.database import get_db
from app.models.models import (
    Account, AccountSetting, Customer, Item, ItemUnitPrice, JournalEntry, JournalEntryLine, SalesInvoice,
    TaxType, UnitTemplate,
)
from app.models.pos import PosPayment, PosReturn, PosReturnLine, PosSale, PosSaleLine, PosSession
from app.models.receipts import PaymentMethod
from app.models.warehouse import Warehouse

router = APIRouter(prefix="/api/pos", tags=["POS"])

SET_PREFIX = "pos_"
SETTING_KEYS = ["discount_policy", "discount_free_pct", "void_policy", "return_policy", "below_cost_policy", "below_last_policy", "price_edit_policy", "override_pin_hash", "cash_account", "card_account", "transfer_account", "customer", "tax_type", "tax_method", "warehouse_id"]
METHODS = {"cash": "نقدي", "card": "شبكة / بطاقة", "transfer": "تحويل بنكي"}
CASH_CUSTOMER_CODE = "CASH"
POLICIES = ("block", "pin", "allow")


def _f(v) -> float:
    return float(v or 0)


def _who(user) -> str:
    return (getattr(user, "full_name", None) or getattr(user, "username", None)
            or getattr(user, "email", None) or str(getattr(user, "id", "")) or "مستخدم النظام")


# ------------------------------------------------------------------ الإعدادات
def _get_settings(db) -> dict:
    rows = db.query(AccountSetting).filter(AccountSetting.key.like(SET_PREFIX + "%")).all()
    s = {r.key[len(SET_PREFIX):]: (r.value or "").strip() for r in rows}
    return {k: s.get(k, "") for k in SETTING_KEYS}


def _leaf_accounts(db):
    parents = {p for (p,) in db.query(Account.parent_code).filter(Account.parent_code.isnot(None)).distinct().all()}
    return [a for a in db.query(Account).filter(Account.is_active.is_(True)).order_by(Account.code).all() if a.code not in parents]


def _auto_account(db, kind):
    """تخمين حساب الصندوق/الشبكة تحت 111 (النقدية والبنوك) إن لم يُضبط صراحةً."""
    words = {"cash": ("صندوق", "نقد", "خزينة", "cash"), "card": ("شبك", "بطاق", "مدى", "فيزا", "pos", "بنك"),
             "transfer": ("بنك", "تحويل", "bank")}[kind]
    for a in _leaf_accounts(db):
        if a.account_type == "assets" and str(a.code).startswith("111") and any(w in (a.name_ar or "").lower() for w in words):
            return a.code
    return ""


def _effective(db) -> dict:
    s = _get_settings(db)
    for k, kind in (("cash_account", "cash"), ("card_account", "card"), ("transfer_account", "transfer")):
        if not s[k]:
            s[k] = _auto_account(db, kind)
    # الشبكة/التحويل يرجعان للصندوق… لا: نتركهما فارغين فيُمنع الدفع بهما حتى يُضبط حسابهما
    return s


def _methods(db):
    """طرق الدفع الفعّالة غير الآجلة (التي يستلم بها الكاشير مالاً الآن)."""
    return db.query(PaymentMethod).filter(PaymentMethod.is_active.is_(True), PaymentMethod.kind != "credit") \
        .order_by(PaymentMethod.sort_order, PaymentMethod.code).all()


def _problems(db, s) -> List[str]:
    from app.routers.receipts import account_for_method
    out = []
    cash = [m for m in _methods(db) if m.kind == "cash"]
    if not cash:
        out.append("لا توجد طريقة دفع نقدية مفعّلة — أضفها من «طرق الدفع»")
    for m in cash:
        if not account_for_method(db, m):
            out.append(f"حدّد حساب طريقة الدفع «{m.name}» من شاشة «طرق الدفع»")
    if s["tax_type"] and not db.query(TaxType).filter(TaxType.code == s["tax_type"], TaxType.is_active.is_(True)).first():
        out.append("نوع الضريبة المختار غير موجود أو غير مفعّل")
    return out


def _ensure_cash_customer(db) -> Customer:
    c = db.query(Customer).filter(Customer.code == CASH_CUSTOMER_CODE).first()
    if c:
        return c
    c = Customer(code=CASH_CUSTOMER_CODE, name="عميل نقدي (نقاط البيع)", payment_terms_days=0,
                 account_code=get_default_account(db, "receivable"), is_active=True)
    db.add(c)
    db.flush()
    return c


class SettingsIn(BaseModel):
    cash_account: Optional[str] = None
    card_account: Optional[str] = None
    transfer_account: Optional[str] = None
    tax_type: Optional[str] = None
    tax_method: Optional[str] = None       # inclusive | exclusive
    warehouse_id: Optional[str] = None
    discount_policy: Optional[str] = None     # خصم يتجاوز الحد الحر: block | pin | allow
    discount_free_pct: Optional[str] = None   # أعلى خصم % بلا اعتماد
    void_policy: Optional[str] = None         # إلغاء البيع: block | pin | allow
    return_policy: Optional[str] = None       # المرتجع
    below_cost_policy: Optional[str] = None   # block | pin | allow
    below_last_policy: Optional[str] = None
    price_edit_policy: Optional[str] = None   # تعديل سعر البيع يدوياً: block | pin | allow
    override_pin: Optional[str] = None     # رمز اعتماد المدير (يُخزَّن مجزَّأً)؛ سلسلة فارغة = حذفه


def _hash_pin(pin: str) -> str:
    return hashlib.sha256(("legend-pos:" + pin).encode("utf-8")).hexdigest()


@router.get("/settings")
def get_settings(db: Session = Depends(get_db)):
    from app.routers.receipts import method_out
    s = _effective(db)
    s["tax_method"] = s["tax_method"] or "inclusive"
    for k in ("below_cost_policy", "below_last_policy"):
        s[k] = s[k] if s[k] in POLICIES else "block"
    s["price_edit_policy"] = s["price_edit_policy"] if s["price_edit_policy"] in POLICIES else "allow"
    for k in ("void_policy", "return_policy", "discount_policy"):
        s[k] = s[k] if s[k] in POLICIES else "pin"
    s["discount_free_pct"] = s["discount_free_pct"] or "0"
    from app.inventory_policy import allow_negative
    has_pin = bool(s.pop("override_pin_hash", ""))
    return {"has_override_pin": has_pin, "allow_negative": bool(allow_negative(db)),
        "settings": s, "problems": _problems(db, s),
        "methods": [method_out(db, m) for m in _methods(db)],
        "tax_types": [{"code": t.code, "name": t.name_ar, "rate": _f(t.rate)} for t in db.query(TaxType).filter(TaxType.is_active.is_(True)).all()],
        "warehouses": [{"id": w.id, "name": w.name} for w in db.query(Warehouse).order_by(Warehouse.id).all()],
    }


@router.put("/settings")
def put_settings(body: SettingsIn, db: Session = Depends(get_db)):
    data = body.model_dump(exclude_unset=True)
    if "override_pin" in data:
        pin = (data.pop("override_pin") or "").strip()
        if pin and (len(pin) < 4 or len(pin) > 30):
            raise HTTPException(400, "رمز الاعتماد من 4 إلى 30 خانة")
        data["override_pin_hash"] = _hash_pin(pin) if pin else ""
    if data.get("discount_free_pct") not in (None, ""):
        try:
            if not 0 <= float(data["discount_free_pct"]) <= 100:
                raise ValueError
        except ValueError:
            raise HTTPException(400, "الحد الحر للخصم نسبة بين 0 و100")
    for k in ("below_cost_policy", "below_last_policy", "price_edit_policy", "void_policy", "return_policy", "discount_policy"):
        if data.get(k) not in (None, "") + POLICIES:
            raise HTTPException(400, "السياسة: block أو pin أو allow")
    if data.get("tax_method") not in (None, "", "inclusive", "exclusive"):
        raise HTTPException(400, "طريقة الضريبة: inclusive أو exclusive")
    for k, v in data.items():
        if k not in SETTING_KEYS:
            continue
        v = (v or "").strip()
        if k.endswith("_account") and v and not db.query(Account).filter(Account.code == v).first():
            raise HTTPException(400, f"الحساب {v} غير موجود")
        row = db.query(AccountSetting).filter(AccountSetting.key == SET_PREFIX + k).first()
        if row:
            row.value = v
        else:
            db.add(AccountSetting(key=SET_PREFIX + k, value=v))
    db.commit()
    return get_settings(db)


# ------------------------------------------------------------------ الكتالوج
def item_units(item, templates, unit_prices) -> list:
    """وحدات الصنف: الأساسية ثم مستويات قالبه، لكل وحدة المعامل والسعر.
    سعر الوحدة الأعلى = سعرها المحدد للصنف، وإلا سعر الأساسية × المعامل."""
    base = item.unit or "حبة"
    base_price = _f(item.price)
    units = [{"name": base, "factor": 1.0, "price": base_price, "is_base": True}]
    tpl = templates.get((item.unit_template or "").strip())
    if tpl:
        for lv in tpl.effective_levels:
            f = _f(lv.factor)
            p = unit_prices.get((item.id, lv.unit_name))
            units.append({"name": lv.unit_name, "factor": f, "price": round(_f(p) if p else base_price * f, 4), "is_base": False})
    return units


def _templates_by_name(db):
    out = {}
    for t in db.query(UnitTemplate).filter(UnitTemplate.is_active.is_(True)).all():
        out[(t.name or "").strip()] = t
        out.setdefault((t.code or "").strip(), t)
    return out


def _last_purchase_map(db) -> dict:
    """آخر سعر شراء للوحدة الأساسية لكل صنف: أحدث فاتورة مشتريات غير ملغاة، وإلا أحدث إذن استلام."""
    from app.models.models import GoodsReceipt, GoodsReceiptLine, PurchaseInvoice, PurchaseInvoiceLine
    out = {}
    q = (db.query(PurchaseInvoiceLine.item_id, PurchaseInvoiceLine.unit_cost)
         .join(PurchaseInvoice, PurchaseInvoice.inv_number == PurchaseInvoiceLine.inv_number)
         .filter(PurchaseInvoice.status != "cancelled")
         .order_by(PurchaseInvoice.inv_date.asc(), PurchaseInvoiceLine.id.asc()))
    for iid, cost in q.all():
        if _f(cost) > 0:
            out[iid] = _f(cost)                     # الأحدث يكتب فوق الأقدم
    q = (db.query(GoodsReceiptLine.item_id, GoodsReceiptLine.unit_cost)
         .join(GoodsReceipt, GoodsReceipt.grn_number == GoodsReceiptLine.grn_number)
         .order_by(GoodsReceipt.grn_date.asc(), GoodsReceiptLine.id.asc()))
    grn = {}
    for iid, cost in q.all():
        if _f(cost) > 0:
            grn[iid] = _f(cost)
    for iid, c in grn.items():
        out.setdefault(iid, c)
    return out


def _net_ratio(db, s) -> float:
    """نسبة السعر قبل الضريبة إلى سعر الرف (للأسعار الشاملة)؛ المقارنة بالتكلفة تتم قبل الضريبة."""
    from app.routers.sales import _resolve_invoice_tax
    if (s.get("tax_method") or "inclusive") != "inclusive" or not s.get("tax_type"):
        return 1.0
    sub, _tax, tot, _t = _resolve_invoice_tax(db, 100.0, s["tax_type"], "inclusive")
    return (_f(sub) / _f(tot)) if _f(tot) > 0 else 1.0


def _price_flags(unit, cost, last, ratio) -> dict:
    net_base = unit["price"] / unit["factor"] * ratio if unit["factor"] else 0
    return {"below_cost": bool(cost > 0 and net_base + 1e-9 < cost), "below_last": bool(last and net_base + 1e-9 < last)}


@router.get("/catalog")
def catalog(db: Session = Depends(get_db)):
    templates = _templates_by_name(db)
    up = {(r.item_id, r.unit_name): r.price for r in db.query(ItemUnitPrice).all()}
    items = db.query(Item).filter(Item.is_active.is_(True), Item.status == "active").order_by(Item.code).all()
    last, ratio = _last_purchase_map(db), _net_ratio(db, _effective(db))
    from app.models.models import Category
    cats = {c.code: c.name_ar for c in db.query(Category).all()}
    out = []
    for i in items:
        units = item_units(i, templates, up)
        for u in units:      # أعلام فقط — لا تُكشف التكلفة للكاشير
            u.update(_price_flags(u, _f(i.avg_cost), last.get(i.id), ratio))
        out.append({"code": i.code, "name": i.name, "name_en": i.name_en, "barcode": i.barcode, "cashier_code": i.cashier_code,
                    "category_code": i.category_code, "category_name": cats.get(i.category_code, ""), "qty": _f(i.qty), "units": units})
    return out


# ------------------------------------------------------------------ الجلسات
def _session_totals(db, sess) -> dict:
    kinds = {m.code: m.kind for m in db.query(PaymentMethod).all()}
    sales = [x for x in sess.sales if x.status == "completed"]
    by, cash = {}, 0.0
    for x in sales:
        for p in x.payments:
            by[p.method] = round(by.get(p.method, 0.0) + _f(p.amount), 2)
            if kinds.get(p.method, "cash" if p.method == "cash" else "") == "cash":
                cash += _f(p.amount)
    total = round(sum(_f(x.total) for x in sales), 2)
    credit = round(sum(_f(x.credit_amount) for x in sales), 2)
    from app.models.receipts import CustomerReceipt
    st, st_cash, st_total = {}, 0.0, 0.0
    for r in db.query(CustomerReceipt).filter(CustomerReceipt.pos_session_id == sess.id, CustomerReceipt.source == "pos_settle",
                                              CustomerReceipt.status == "posted").all():
        st[r.method_code] = round(st.get(r.method_code, 0.0) + _f(r.amount), 2)
        st_total += _f(r.amount)
        if kinds.get(r.method_code) == "cash":
            st_cash += _f(r.amount)
    rf, rf_cash, rf_total = {}, 0.0, 0.0
    for r in db.query(CustomerReceipt).filter(CustomerReceipt.pos_session_id == sess.id, CustomerReceipt.source == "pos_refund",
                                              CustomerReceipt.status == "posted").all():
        rf[r.method_code] = round(rf.get(r.method_code, 0.0) + abs(_f(r.amount)), 2)
        rf_total += abs(_f(r.amount))
        if kinds.get(r.method_code) == "cash":
            rf_cash += abs(_f(r.amount))
    rets = db.query(PosReturn).filter(PosReturn.session_id == sess.id, PosReturn.status == "completed").all()
    return {"sales_count": len(sales), "sales_total": total, "credit_total": credit, "discount_total": round(sum(_f(x.discount_amount) for x in sales), 2), "by_method": by,
            "settle_by_method": st, "settle_total": round(st_total, 2),
            "refund_by_method": rf, "refund_total": round(rf_total, 2),
            "returns_count": len(rets), "returns_total": round(sum(_f(x.total) for x in rets), 2),
            "expected_cash": round(_f(sess.opening_cash) + cash + st_cash - rf_cash, 2)}


def _session_out(db, s) -> dict:
    wh = db.query(Warehouse).filter(Warehouse.id == s.warehouse_id).first()
    names = {m.code: m.name for m in db.query(PaymentMethod).all()}
    d = {"id": s.id, "code": s.code, "status": s.status, "warehouse_id": s.warehouse_id, "warehouse_name": wh.name if wh else "",
         "opened_by": s.opened_by, "opened_at": s.opened_at.isoformat() if s.opened_at else None,
         "opening_cash": _f(s.opening_cash), "closed_by": s.closed_by,
         "closed_at": s.closed_at.isoformat() if s.closed_at else None,
         "counted_cash": None if s.counted_cash is None else _f(s.counted_cash),
         "difference": None if s.difference is None else _f(s.difference), "notes": s.notes}
    d.update(_session_totals(db, s))
    d["method_names"] = {k: names.get(k, {'cash': 'نقدي', 'card': 'شبكة', 'transfer': 'تحويل'}.get(k, k)) for k in list(d["by_method"]) + list(d["settle_by_method"]) + list(d["refund_by_method"])}
    if s.status == "closed" and s.expected_cash is not None:
        d["expected_cash"] = _f(s.expected_cash)
    return d


class OpenIn(BaseModel):
    warehouse_id: int
    opening_cash: float = Field(0, ge=0)


class CloseIn(BaseModel):
    counted_cash: float = Field(ge=0)
    notes: Optional[str] = None


@router.get("/sessions/current")
def current_session(db: Session = Depends(get_db), user=Depends(get_current_user)):
    s = db.query(PosSession).filter(PosSession.status == "open", PosSession.opened_by == _who(user)).order_by(PosSession.id.desc()).first()
    return _session_out(db, s) if s else None


@router.get("/sessions")
def list_sessions(limit: int = Query(100, le=500), db: Session = Depends(get_db)):
    return [_session_out(db, s) for s in db.query(PosSession).order_by(PosSession.id.desc()).limit(limit).all()]


@router.get("/sessions/search")
def search_sessions(q: Optional[str] = None, status: Optional[str] = None, cashier: Optional[str] = None,
                    diff: Optional[str] = Query(None, description="short | over | any | ok"),
                    opened_from: Optional[date_type] = None, opened_to: Optional[date_type] = None,
                    closed_from: Optional[date_type] = None, closed_to: Optional[date_type] = None,
                    sort: Optional[str] = Query(None, description="newest | oldest | sales | diff"),
                    limit: int = Query(20, ge=1, le=100), offset: int = Query(0, ge=0), db: Session = Depends(get_db)):
    """بحث وترقيم الجلسات: الصفحة فقط تُحسب تفاصيلها، أما الملخص فبتجميع SQL على كل نتائج الفلتر."""
    f = []
    if q and q.strip():
        f.append(PosSession.code.ilike(f"%{q.strip()}%"))
    if status in ("open", "closed"):
        f.append(PosSession.status == status)
    if cashier and cashier.strip():
        f.append(PosSession.opened_by == cashier.strip())
    if opened_from:
        f.append(func.date(PosSession.opened_at) >= opened_from)
    if opened_to:
        f.append(func.date(PosSession.opened_at) <= opened_to)
    if closed_from:
        f.append(func.date(PosSession.closed_at) >= closed_from)
    if closed_to:
        f.append(func.date(PosSession.closed_at) <= closed_to)
    if diff == "short":
        f.append(PosSession.difference < 0)
    elif diff == "over":
        f.append(PosSession.difference > 0)
    elif diff == "any":
        f.append(PosSession.difference != 0)
    elif diff == "ok":
        f.append(PosSession.difference == 0)
    base = db.query(PosSession).filter(*f)
    total = base.count()
    order = {"oldest": PosSession.id.asc(), "diff": func.abs(func.coalesce(PosSession.difference, 0)).desc()}.get(sort)
    if sort == "sales":
        tot = db.query(func.coalesce(func.sum(PosSale.total), 0)).filter(PosSale.session_id == PosSession.id, PosSale.status == "completed").correlate(PosSession).scalar_subquery()
        order = tot.desc()
    rows = base.order_by(order if order is not None else PosSession.id.desc(), PosSession.id.desc()).offset(offset).limit(limit).all()
    ids = db.query(PosSession.id).filter(*f).subquery()
    sales_sum, sales_cnt = db.query(func.coalesce(func.sum(PosSale.total), 0), func.count(PosSale.id)).filter(
        PosSale.session_id.in_(db.query(ids.c.id)), PosSale.status == "completed").one()
    short = db.query(func.coalesce(func.sum(PosSession.difference), 0)).filter(*f, PosSession.difference < 0).scalar()
    over = db.query(func.coalesce(func.sum(PosSession.difference), 0)).filter(*f, PosSession.difference > 0).scalar()
    n_open = db.query(func.count(PosSession.id)).filter(*f, PosSession.status == "open").scalar()
    n_diff = db.query(func.count(PosSession.id)).filter(*f, PosSession.difference != 0).scalar()
    cashiers = [c for (c,) in db.query(PosSession.opened_by).distinct().order_by(PosSession.opened_by).all()]
    sid_sub = db.query(ids.c.id)
    daily = [{"date": str(d), "sales": round(_f(t), 2), "invoices": int(n)} for d, t, n in
             db.query(func.date(PosSale.created_at), func.sum(PosSale.total), func.count(PosSale.id))
             .filter(PosSale.session_id.in_(sid_sub), PosSale.status == "completed")
             .group_by(func.date(PosSale.created_at)).order_by(func.date(PosSale.created_at).desc()).limit(31).all()][::-1]
    names = {m.code: m.name for m in db.query(PaymentMethod).all()}
    methods = [{"code": k, "name": names.get(k, k), "total": round(_f(t), 2)} for k, t in
               db.query(PosPayment.method, func.sum(PosPayment.amount)).join(PosSale, PosSale.id == PosPayment.sale_id)
               .filter(PosSale.session_id.in_(sid_sub), PosSale.status == "completed").group_by(PosPayment.method).all()]
    methods.sort(key=lambda x: -x["total"])
    return {"total": total, "daily": daily, "methods": methods, "items": [_session_out(db, x) for x in rows], "cashiers": cashiers,
            "summary": {"sessions": total, "open": n_open, "sales_total": round(_f(sales_sum), 2), "invoices": int(sales_cnt or 0),
                        "short_total": round(_f(short), 2), "over_total": round(_f(over), 2), "with_difference": n_diff}}


def _session_receipts(db, sid, source):
    from app.models.receipts import CustomerReceipt
    return db.query(CustomerReceipt).filter(CustomerReceipt.pos_session_id == sid, CustomerReceipt.source == source,
                                            CustomerReceipt.status == "posted").order_by(CustomerReceipt.created_at).all()


@router.get("/sessions/{sid}/details")
def session_details(sid: int, db: Session = Depends(get_db)):
    """كل تفاصيل الجلسة: الفواتير والمرتجعات والتسديدات + حركة المال حسب طريقة الدفع."""
    sess = db.query(PosSession).filter(PosSession.id == sid).first()
    if not sess:
        raise HTTPException(404, "الجلسة غير موجودة")
    out = _session_out(db, sess)
    kinds = {m.code: m.kind for m in db.query(PaymentMethod).all()}
    names = out["method_names"]
    sales = [_sale_out(db, x) for x in db.query(PosSale).filter(PosSale.session_id == sid).order_by(PosSale.id).all()]
    rets = db.query(PosReturn).filter(PosReturn.session_id == sid).order_by(PosReturn.id).all()
    settle, refunds = _session_receipts(db, sid, "pos_settle"), _session_receipts(db, sid, "pos_refund")
    cust = {r.customer_code: _cust_name(db, r.customer_code) for r in settle + refunds}
    rows = {}
    def row(k):
        return rows.setdefault(k, {"method": k, "name": names.get(k) or _method_name(db, k), "kind": kinds.get(k, ""), "sales": 0.0, "collections": 0.0, "refunds": 0.0})
    for k, v in out["by_method"].items():
        row(k)["sales"] = v
    for k, v in out["settle_by_method"].items():
        row(k)["collections"] = v
    for k, v in out["refund_by_method"].items():
        row(k)["refunds"] = v
    money = sorted(rows.values(), key=lambda r: r["method"])
    for r in money:
        r["net"] = round(r["sales"] + r["collections"] - r["refunds"], 2)
    tot = lambda k: round(sum(r[k] for r in money), 2)
    out.update({
        "sales": sales,
        "returns": [{"return_no": x.return_no, "sale_no": x.sale.sale_no if x.sale else None, "total": _f(x.total), "refund_amount": _f(x.refund_amount),
                     "refund_method": x.refund_method, "reason": x.reason, "status": x.status, "created_by": x.created_by,
                     "created_at": x.created_at.isoformat() if x.created_at else None} for x in rets],
        "settlements": [{"receipt_number": r.receipt_number, "customer": cust.get(r.customer_code), "method": names.get(r.method_code) or r.method_code,
                         "amount": _f(r.amount), "created_at": r.created_at.isoformat() if r.created_at else None} for r in settle],
        "refund_receipts": [{"receipt_number": r.receipt_number, "customer": cust.get(r.customer_code), "method": names.get(r.method_code) or r.method_code,
                             "amount": abs(_f(r.amount))} for r in refunds],
        "money": {"rows": money, "sales": tot("sales"), "collections": tot("collections"), "refunds": tot("refunds"), "net": tot("net"),
                  "opening_cash": out["opening_cash"], "expected_cash": out["expected_cash"]},
        "can_delete": not sales and not rets and not settle and not refunds,
    })
    return out


@router.get("/sessions/{sid}")
def get_session(sid: int, db: Session = Depends(get_db)):
    s = db.get(PosSession, sid)
    if not s:
        raise HTTPException(404, "الجلسة غير موجودة")
    return _session_out(db, s)


@router.delete("/sessions/{sid}")
def delete_session(sid: int, db: Session = Depends(get_db)):
    sess = db.query(PosSession).filter(PosSession.id == sid).first()
    if not sess:
        raise HTTPException(404, "الجلسة غير موجودة")
    from app.models.receipts import CustomerReceipt
    if db.query(PosSale.id).filter(PosSale.session_id == sid).first() or db.query(PosReturn.id).filter(PosReturn.session_id == sid).first() \
            or db.query(CustomerReceipt.receipt_number).filter(CustomerReceipt.pos_session_id == sid).first():
        raise HTTPException(400, "لا يمكن حذف جلسة عليها فواتير أو مرتجعات أو تسديدات")
    code = sess.code
    db.delete(sess)
    db.commit()
    return {"deleted": code}


@router.post("/sessions/open", status_code=201)
def open_session(body: OpenIn, db: Session = Depends(get_db), user=Depends(get_current_user)):
    me = _who(user)
    if db.query(PosSession).filter(PosSession.status == "open", PosSession.opened_by == me).first():
        raise HTTPException(400, "لديك جلسة مفتوحة بالفعل — أغلقها قبل فتح جلسة جديدة")
    if not db.query(Warehouse).filter(Warehouse.id == body.warehouse_id).first():
        raise HTTPException(404, "المستودع غير موجود")
    s = _effective(db)
    probs = _problems(db, s)
    if probs:
        raise HTTPException(400, "إعدادات نقاط البيع غير مكتملة: " + "؛ ".join(probs))
    last = db.query(PosSession.code).filter(PosSession.code.like("POS-%")).order_by(PosSession.id.desc()).first()
    seq = int(last[0].split("-")[-1]) + 1 if last and last[0].split("-")[-1].isdigit() else 1
    sess = PosSession(code=f"POS-{seq:06d}", warehouse_id=body.warehouse_id, opened_by=me, opening_cash=round(body.opening_cash, 2))
    db.add(sess)
    db.commit()
    db.refresh(sess)
    return _session_out(db, sess)


@router.post("/sessions/{sid}/close")
def close_session(sid: int, body: CloseIn, db: Session = Depends(get_db), user=Depends(get_current_user)):
    sess = db.query(PosSession).filter(PosSession.id == sid).first()
    if not sess:
        raise HTTPException(404, "الجلسة غير موجودة")
    if sess.status != "open":
        raise HTTPException(400, "الجلسة مغلقة بالفعل")
    exp = _session_totals(db, sess)["expected_cash"]
    sess.expected_cash = exp
    sess.counted_cash = round(body.counted_cash, 2)
    sess.difference = round(body.counted_cash - exp, 2)
    sess.notes = body.notes
    sess.status = "closed"
    sess.closed_by = _who(user)
    sess.closed_at = func.now()
    db.commit()
    db.refresh(sess)
    return _session_out(db, sess)


# ------------------------------------------------------------------ البيع
class SaleLineIn(BaseModel):
    item_code: str
    unit_name: str
    qty: float = Field(gt=0)
    discount_pct: float = Field(0, ge=0, le=100)     # خصم السطر % (الأولوية على المبلغ)
    discount_amount: float = Field(0, ge=0)          # أو مبلغ خصم على السطر
    unit_price: Optional[float] = Field(None, ge=0)  # سعر وحدة يدوي (يخضع لسياسة تعديل السعر)


class PaymentIn(BaseModel):
    method: str                        # كود طريقة الدفع (CASH / MADA / ...)
    amount: float = Field(gt=0)        # المبلغ المستلم
    reference: Optional[str] = None    # رقم العملية/المرجع (للشبكة والتحويل)


class SaleIn(BaseModel):
    session_id: int
    lines: List[SaleLineIn]
    payments: List[PaymentIn] = []
    customer_code: Optional[str] = None     # فارغ أو CASH = عميل نقدي (دفع كامل)
    discount_pct: float = Field(0, ge=0, le=100)     # خصم على الفاتورة %
    discount_amount: float = Field(0, ge=0)          # أو مبلغ خصم على الفاتورة
    override_pin: Optional[str] = None      # اعتماد المدير لتجاوز حد الائتمان


class CustomerQuickIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    phone: Optional[str] = None
    payment_terms_days: int = Field(0, ge=0, le=365)
    credit_limit: float = Field(0, ge=0)


def _cust_row(db, c) -> dict:
    return {"code": c.code, "name": c.name, "phone": c.phone, "payment_terms_days": c.payment_terms_days or 0,
            "credit_limit": _f(c.credit_limit), "balance": _balance(db, c.code)}


@router.get("/customer-search")
def customer_search(q: str = "", limit: int = Query(30, le=100), db: Session = Depends(get_db)):
    """بحث العملاء التجاريين للكاشير (بالاسم/الكود/الجوال) مع الرصيد والحد."""
    qq = db.query(Customer).filter(Customer.is_active.is_(True), Customer.code != CASH_CUSTOMER_CODE)
    q = (q or "").strip()
    if q:
        like = f"%{q}%"
        qq = qq.filter((Customer.name.ilike(like)) | (Customer.code.ilike(like)) | (Customer.phone.ilike(like)))
    return [_cust_row(db, c) for c in qq.order_by(Customer.name).limit(limit).all()]


@router.post("/customers", status_code=201)
def quick_add_customer(body: CustomerQuickIn, db: Session = Depends(get_db)):
    """إضافة عميل سريعة من الكاشير — تتطلب صلاحية «العملاء» (مسار مستقل في security)."""
    last = [c for (c,) in db.query(Customer.code).filter(Customer.code.like("CUS-%")).all() if c[4:].isdigit()]
    seq = max([int(c[4:]) for c in last] or [0]) + 1
    c = Customer(code=f"CUS-{seq:06d}", name=body.name.strip(), phone=(body.phone or "").strip() or None,
                 payment_terms_days=body.payment_terms_days, credit_limit=body.credit_limit,
                 account_code=get_default_account(db, "receivable"), is_active=True)
    db.add(c)
    db.commit()
    return _cust_row(db, c)


def _method_name(db, code) -> str:
    m = db.query(PaymentMethod).filter(PaymentMethod.code == code).first()
    return m.name if m else {'cash': 'نقدي', 'card': 'شبكة', 'transfer': 'تحويل'}.get(code, code)


def _cust_name(db, code) -> str:
    c = db.query(Customer).filter(Customer.code == code).first()
    return c.name if c else code


def _balance(db, code) -> float:
    from app.routers.sales import calc_receivable
    return round(calc_receivable(db, code), 2)


def _sale_out(db, sale) -> dict:
    names = {i.id: i for i in db.query(Item).filter(Item.id.in_([l.item_id for l in sale.lines] or [0])).all()}
    return {
        "id": sale.id, "sale_no": sale.sale_no, "inv_number": sale.inv_number, "session_id": sale.session_id,
        "sale_date": sale.sale_date.isoformat(), "created_at": sale.created_at.isoformat() if sale.created_at else None,
        "subtotal": _f(sale.subtotal), "tax_amount": _f(sale.tax_amount), "total": _f(sale.total),
        "received": _f(sale.received), "change": _f(sale.change_amount), "status": sale.status, "created_by": sale.created_by,
        "customer_code": sale.customer_code, "customer_name": _cust_name(db, sale.customer_code),
        "credit_amount": _f(sale.credit_amount), "discount_amount": _f(sale.discount_amount), "due_date": sale.due_date.isoformat() if sale.due_date else None,
        "customer_balance": _balance(db, sale.customer_code) if _f(sale.credit_amount) > 0 else None,
        "lines": [{"item_code": names[l.item_id].code if l.item_id in names else "", "name": names[l.item_id].name if l.item_id in names else "",
                   "unit_name": l.unit_name, "qty": _f(l.unit_qty), "unit_price": _f(l.unit_price), "discount": _f(l.discount_amount), "line_total": _f(l.line_total)} for l in sale.lines],
        "payments": [{"method": p.method, "label": _method_name(db, p.method), "amount": _f(p.amount), "received": _f(p.received)} for p in sale.payments],
    }


@router.get("/sales")
def list_sales(session_id: Optional[int] = None, limit: int = Query(100, le=500), db: Session = Depends(get_db)):
    q = db.query(PosSale)
    if session_id:
        q = q.filter(PosSale.session_id == session_id)
    return [_sale_out(db, s) for s in q.order_by(PosSale.id.desc()).limit(limit).all()]


@router.post("/sales", status_code=201)
def create_sale(body: SaleIn, db: Session = Depends(get_db), user=Depends(get_current_user)):
    # الاستيراد المتأخر لتفادي الدوران بين الراوترات
    from app.routers.sales import (
        _resolve_invoice_tax, cancel_sales_invoice, create_sales_invoice,
    )
    from app.schemas.sales import SalesInvoiceIn, SalesInvoiceLineIn

    sess = db.query(PosSession).filter(PosSession.id == body.session_id).first()
    if not sess or sess.status != "open":
        raise HTTPException(400, "لا توجد جلسة كاشير مفتوحة — افتح جلسة أولاً")
    if not body.lines:
        raise HTTPException(400, "السلة فارغة")
    s = _effective(db)
    probs = _problems(db, s)
    if probs:
        raise HTTPException(400, "إعدادات نقاط البيع غير مكتملة: " + "؛ ".join(probs))

    # ---- تجهيز السطور بالوحدات والأسعار (من الخادم فقط) ----
    templates = _templates_by_name(db)
    up = {(r.item_id, r.unit_name): r.price for r in db.query(ItemUnitPrice).all()}
    rows = []
    manual_prices = []
    for ln in body.lines:
        item = db.query(Item).filter(Item.code == ln.item_code, Item.is_active.is_(True)).first()
        if not item:
            raise HTTPException(404, f"الصنف {ln.item_code} غير موجود أو غير نشط")
        unit = next((u for u in item_units(item, templates, up) if u["name"] == ln.unit_name), None)
        if not unit:
            raise HTTPException(400, f"الوحدة «{ln.unit_name}» غير معرّفة للصنف {item.code}")
        if ln.unit_price is not None and abs(ln.unit_price - unit["price"]) > 1e-9:
            manual_prices.append(item.name)
            unit = dict(unit, price=round(ln.unit_price, 4))
        if unit["price"] <= 0:
            raise HTTPException(400, f"لا يوجد سعر بيع للصنف {item.code} بوحدة «{unit['name']}»")
        gross = round(ln.qty * unit["price"], 2)
        d = round(gross * ln.discount_pct / 100, 2) if ln.discount_pct > 0 else min(round(ln.discount_amount, 2), gross)
        rows.append({"item": item, "unit": unit, "qty": ln.qty, "gross": gross, "net": round(gross - d, 2)})
    sum_net = round(sum(r["net"] for r in rows), 2)
    inv_d = round(sum_net * body.discount_pct / 100, 2) if body.discount_pct > 0 else min(round(body.discount_amount, 2), sum_net)
    used = 0.0
    for i, r in enumerate(rows):          # يُوزَّع خصم الفاتورة تناسبياً، والأخير يستوعب فرق التقريب
        share = round(inv_d - used, 2) if i == len(rows) - 1 else (round(inv_d * r["net"] / sum_net, 2) if sum_net > 0 else 0.0)
        used = round(used + share, 2)
        r["final"] = round(r["net"] - share, 2)
        r["disc"] = round(r["gross"] - r["final"], 2)
        if r["final"] <= 0:
            raise HTTPException(400, f"الخصم على «{r['item'].name}» يساوي كامل قيمته — غير مسموح (استخدم سعراً أو تسوية أخرى)")
    prepared, inv_lines, lines_total = [], [], 0.0
    for r in rows:
        item, unit = r["item"], r["unit"]
        base_qty = round(r["qty"] * unit["factor"], 4)
        base_price = round(r["final"] / base_qty, 4)
        lines_total += r["final"]
        prepared.append((item, unit, r["qty"], r["final"], r["disc"], r["gross"]))
        inv_lines.append(SalesInvoiceLineIn(item_code=item.code, qty=base_qty, unit_price=base_price))
    total_disc = round(sum(r["disc"] for r in rows), 2)

    tax_code = s["tax_type"] or None
    method = s["tax_method"] or "inclusive"
    subtotal, tax_amount, total, _tt = _resolve_invoice_tax(db, round(lines_total, 2), tax_code, method)
    if hasattr(user, "role_rel"):   # حدود الدور: خصم الكاشير وإجمالي البيع
        from app.role_limits import check_limits
        _gross = sum(r["gross"] for r in rows)
        _eff = (total_disc / _gross * 100.0) if _gross > 0 else 0.0
        _pct = max([_eff, float(body.discount_pct or 0)] + [float(l.discount_pct or 0) for l in body.lines])
        check_limits(db, user, discount_pct=_pct, discount_amount=total_disc, sales_total=float(total or 0))

    # ---- سياسات السعر: أقل من التكلفة / أقل من آخر سعر شراء (قبل الضريبة) ----
    pin_reasons = []
    ratio, last_map = _net_ratio(db, s), _last_purchase_map(db)
    pol = lambda k: (s.get(k) if s.get(k) in POLICIES else "block")
    low_cost, low_last = [], []
    for item, unit, qty, lt, _d, _g in prepared:
        fl = _price_flags({"price": lt / qty, "factor": unit["factor"]}, _f(item.avg_cost), last_map.get(item.id), ratio)
        if fl["below_cost"]:
            low_cost.append(item.name)
        if fl["below_last"]:
            low_last.append(item.name)
    for names, key, tag, label in ((low_cost, "below_cost_policy", "BELOW_COST", "أقل من التكلفة"),
                                   (low_last, "below_last_policy", "BELOW_LAST", "أقل من آخر سعر شراء")):
        if not names:
            continue
        msg = f"بيع {label}: " + "، ".join(names[:5]) + ("…" if len(names) > 5 else "")
        if pol(key) == "block":
            raise HTTPException(400, msg + " — غير مسموح في إعدادات نقاط البيع")
        if pol(key) == "pin":
            pin_reasons.append((tag, msg))

    if manual_prices:
        ppol = _policy_of_s(s, "price_edit_policy", "allow")
        msg = "تعديل السعر يدوياً: " + "، ".join(manual_prices[:5]) + ("…" if len(manual_prices) > 5 else "")
        if ppol == "block":
            raise HTTPException(400, msg + " — غير مسموح في إعدادات نقاط البيع")
        if ppol == "pin":
            pin_reasons.append(("PRICE", msg))

    # ---- الخصم: حدّ حرّ ثم سياسة (ممنوع / برمز المدير / مسموح) ----
    if total_disc > 0:
        gross_all = sum(r["gross"] for r in rows)
        eff = max([total_disc / gross_all * 100 if gross_all else 0] + [r["disc"] / r["gross"] * 100 for r in rows if r["gross"]])
        free = float(s.get("discount_free_pct") or 0)
        dpol = s.get("discount_policy") if s.get("discount_policy") in POLICIES else "pin"
        if eff > free + 1e-9 and dpol != "allow":
            msg = f"خصم {eff:.2f}% يتجاوز الحد المسموح بلا اعتماد ({free:g}%)"
            if dpol == "block":
                raise HTTPException(400, msg + " — الخصم غير مسموح في إعدادات نقاط البيع")
            pin_reasons.append(("DISCOUNT", msg))

    # ---- التحقق من المدفوعات قبل أي ترحيل ----
    from app.routers.receipts import account_for_method, create_receipt
    pms = {m.code: m for m in _methods(db)}
    got, refs = {}, {}
    for p in body.payments:
        pm = pms.get(p.method)
        if not pm:
            raise HTTPException(400, f"طريقة دفع غير معروفة أو غير مفعّلة: {p.method}")
        if not account_for_method(db, pm):
            raise HTTPException(400, f"حدّد حساب طريقة الدفع «{pm.name}» من شاشة «طرق الدفع»")
        if pm.requires_reference and not (p.reference or "").strip():
            raise HTTPException(400, f"طريقة الدفع «{pm.name}» تتطلب رقم مرجع/عملية")
        got[p.method] = round(got.get(p.method, 0.0) + p.amount, 2)
        if p.reference:
            refs[p.method] = p.reference
    received = round(sum(got.values()), 2)
    cash_recv = round(sum(v for k, v in got.items() if pms[k].kind == "cash"), 2)
    non_cash = round(received - cash_recv, 2)
    code_in = (body.customer_code or "").strip()
    is_cash_cust = not code_in or code_in == CASH_CUSTOMER_CODE
    if non_cash > total + 0.001:
        raise HTTPException(400, "المبالغ غير النقدية تتجاوز إجمالي الفاتورة")
    credit = round(max(total - received, 0.0), 2)
    if credit > 0 and is_cash_cust:
        raise HTTPException(400, f"المبلغ المستلم ({received:,.2f}) أقل من الإجمالي ({total:,.2f}) — اختر عميلاً تجارياً للبيع الآجل")
    change = round(max(received - total, 0.0), 2)
    if change > cash_recv + 0.001:
        raise HTTPException(400, "الباقي للعميل يتجاوز المبلغ النقدي المستلم")

    if is_cash_cust:
        cust = _ensure_cash_customer(db)
        db.commit()  # يحفظ العميل النقدي إن أُنشئ الآن
        terms = 0
    else:
        cust = db.query(Customer).filter(Customer.code == code_in, Customer.is_active.is_(True)).first()
        if not cust:
            raise HTTPException(404, "العميل غير موجود أو غير نشط")
        terms = cust.payment_terms_days or 0
    approved_by = None
    if credit > 0:
        limit = _f(cust.credit_limit)
        before = _balance(db, cust.code)
        if limit > 0 and before + credit > limit + 0.001:
            msg = (f"تجاوز حد الائتمان للعميل «{cust.name}»: الحد {limit:,.2f} والرصيد الحالي {before:,.2f} "
                   f"والآجل الجديد {credit:,.2f}")
            pin_reasons.append(("CREDIT_LIMIT", msg))
    if pin_reasons:
        stored = _get_settings(db).get("override_pin_hash", "")
        if not body.override_pin:
            raise HTTPException(409, "".join(f"[{t}]" for t, _m in pin_reasons) + " " + " | ".join(m for _t, m in pin_reasons) +
                                ("" if stored else " — لا يوجد رمز اعتماد مضبوط في إعدادات نقاط البيع"))
        if not stored or _hash_pin(body.override_pin.strip()) != stored:
            raise HTTPException(403, "رمز اعتماد المدير غير صحيح")
        approved_by = _who(user)

    # ---- 1) فاتورة المبيعات (ذرّية داخلياً) ----
    today = date_type.today()
    inv = create_sales_invoice(SalesInvoiceIn(
        inv_date=today, customer_code=cust.code, warehouse_id=sess.warehouse_id, payment_terms_days=terms,
        tax_type_code=tax_code, tax_calc_method=method, notes=f"نقاط البيع — جلسة {sess.code}", lines=inv_lines,
    ), db=db, actor=None)

    # ---- 2) سندات القبض (سند لكل طريقة دفع) + سجلات نقاط البيع؛ فشلها يُلغي الفاتورة (تعويض) ----
    try:
        if abs(_f(inv.total) - total) > 0.011:
            raise HTTPException(500, f"تعذّر مطابقة إجمالي الفاتورة ({_f(inv.total):,.2f}) مع المتوقع ({total:,.2f})")
        sale_no = _next_sale_no(db)
        # المبلغ المحسوب لكل طريقة: النقدي بعد خصم الباقي، وغير النقدي كما استُلم
        applied, cash_left = {}, change
        for code, amt in got.items():
            if pms[code].kind == "cash":
                take = min(cash_left, amt)
                cash_left = round(cash_left - take, 2)
                applied[code] = round(amt - take, 2)
            else:
                applied[code] = amt
        sale = PosSale(sale_no=sale_no, session_id=sess.id, inv_number=inv.inv_number, customer_code=cust.code, sale_date=today,
                       subtotal=subtotal, tax_amount=tax_amount, total=_f(inv.total), received=received, change_amount=change,
                       discount_amount=total_disc, credit_amount=credit, due_date=(today + timedelta(days=terms)) if credit > 0 else None,
                       approved_by=approved_by, created_by=_who(user))
        for item, unit, qty, lt, disc, _g in prepared:
            sale.lines.append(PosSaleLine(item_id=item.id, unit_name=unit["name"], unit_factor=unit["factor"], unit_qty=qty,
                                          unit_price=unit["price"], discount_amount=disc, line_total=lt))
        first_entry = None
        for code, amt in applied.items():
            if amt <= 0:
                continue
            rc = create_receipt(db, customer_code=cust.code, method_code=code, allocations=[(inv.inv_number, amt)], receipt_date=today,
                                reference=refs.get(code) or sale_no, notes=f"نقاط البيع — {sale_no}", source="pos",
                                pos_session_id=sess.id, created_by=_who(user), commit=False)
            first_entry = first_entry or rc.journal_entry_id
            sale.payments.append(PosPayment(method=code, amount=amt, received=got[code]))
        sale.receipt_entry_id = first_entry
        db.add(sale)
        db.commit()
        db.refresh(sale)
        return _sale_out(db, sale)
    except Exception as e:
        db.rollback()
        try:
            cancel_sales_invoice(inv.inv_number, db)
        except Exception:
            pass
        if isinstance(e, HTTPException):
            raise
        raise HTTPException(500, f"تعذّر إتمام البيع وأُلغيت الفاتورة {inv.inv_number}: {type(e).__name__}")


def _next_sale_no(db) -> str:
    last = db.query(PosSale.sale_no).filter(PosSale.sale_no.like("PS-%")).order_by(PosSale.id.desc()).first()
    seq = int(last[0].split("-")[-1]) + 1 if last and last[0].split("-")[-1].isdigit() else 1
    return f"PS-{seq:06d}"


# ------------------------------------------------------------------ تسديد فواتير آجلة من الجلسة
class SettleAlloc(BaseModel):
    inv_number: str
    amount: float = Field(gt=0)


class SettleIn(BaseModel):
    session_id: int
    customer_code: str
    method: str
    reference: Optional[str] = None
    allocations: List[SettleAlloc]


@router.post("/settlements", status_code=201)
def settle_credit(body: SettleIn, db: Session = Depends(get_db), user=Depends(get_current_user)):
    """قبض سداد فواتير آجلة أثناء الجلسة — يُسجَّل سند قبض مرتبط بالجلسة، والنقدي منه يدخل جرد الدرج."""
    from app.routers.receipts import account_for_method, create_receipt
    sess = db.query(PosSession).filter(PosSession.id == body.session_id).first()
    if not sess or sess.status != "open":
        raise HTTPException(400, "لا توجد جلسة كاشير مفتوحة")
    if not body.allocations:
        raise HTTPException(400, "حدّد فاتورة واحدة على الأقل")
    pm = next((m for m in _methods(db) if m.code == body.method), None)
    if not pm:
        raise HTTPException(400, "طريقة دفع غير معروفة أو غير مفعّلة")
    if not account_for_method(db, pm):
        raise HTTPException(400, f"حدّد حساب طريقة الدفع «{pm.name}» من شاشة «طرق الدفع»")
    if pm.requires_reference and not (body.reference or "").strip():
        raise HTTPException(400, f"طريقة الدفع «{pm.name}» تتطلب رقم مرجع/عملية")
    rc = create_receipt(db, customer_code=body.customer_code, method_code=body.method,
                        allocations=[(a.inv_number, a.amount) for a in body.allocations], receipt_date=date_type.today(),
                        reference=body.reference, notes=f"سداد آجل من نقاط البيع — جلسة {sess.code}", source="pos_settle",
                        pos_session_id=sess.id, created_by=_who(user), commit=True)
    return {"receipt_number": rc.receipt_number, "amount": _f(rc.amount), "customer_code": rc.customer_code,
            "customer_name": _cust_name(db, rc.customer_code), "method": pm.name,
            "balance": _balance(db, rc.customer_code), "invoices": [a.inv_number for a in body.allocations],
            "session": _session_out(db, sess)}


# ------------------------------------------------------------------ تقارير
@router.get("/reports")
def reports(date_from: Optional[str] = None, date_to: Optional[str] = None, db: Session = Depends(get_db)):
    from app.models.receipts import CustomerReceipt
    to = date_type.fromisoformat(date_to) if date_to else date_type.today()
    frm = date_type.fromisoformat(date_from) if date_from else to - timedelta(days=29)
    sales = db.query(PosSale).filter(PosSale.status == "completed", PosSale.sale_date >= frm, PosSale.sale_date <= to).all()
    names = {m.code: m.name for m in db.query(PaymentMethod).all()}
    day, cashier, meth = {}, {}, {}
    for x in sales:
        d = day.setdefault(x.sale_date.isoformat(), {"date": x.sale_date.isoformat(), "count": 0, "total": 0.0, "credit": 0.0})
        d["count"] += 1; d["total"] += _f(x.total); d["credit"] += _f(x.credit_amount)
        c = cashier.setdefault(x.created_by or "—", {"cashier": x.created_by or "—", "count": 0, "total": 0.0})
        c["count"] += 1; c["total"] += _f(x.total)
        for p in x.payments:
            m = meth.setdefault(p.method, {"method": p.method, "name": names.get(p.method, p.method), "sales": 0.0, "settlements": 0.0})
            m["sales"] += _f(p.amount)
    rets = [x for x in db.query(PosReturn).filter(PosReturn.status == "completed").all()
            if x.created_at and frm <= x.created_at.date() <= to]
    settle = db.query(CustomerReceipt).filter(CustomerReceipt.source == "pos_settle", CustomerReceipt.status == "posted",
                                              CustomerReceipt.receipt_date >= frm, CustomerReceipt.receipt_date <= to).all()
    for r in settle:
        m = meth.setdefault(r.method_code, {"method": r.method_code, "name": names.get(r.method_code, r.method_code), "sales": 0.0, "settlements": 0.0})
        m["settlements"] += _f(r.amount)
    ids = [x.id for x in sales]
    top = []
    if ids:
        rows = (db.query(Item.code, Item.name, func.sum(PosSaleLine.unit_qty * PosSaleLine.unit_factor), func.sum(PosSaleLine.line_total))
                .join(PosSaleLine, PosSaleLine.item_id == Item.id).filter(PosSaleLine.sale_id.in_(ids))
                .group_by(Item.code, Item.name).order_by(func.sum(PosSaleLine.line_total).desc()).limit(10).all())
        top = [{"code": c, "name": n, "qty": round(_f(q), 3), "total": round(_f(t), 2)} for c, n, q, t in rows]
    r2 = lambda v: round(v, 2)
    return {"from": frm.isoformat(), "to": to.isoformat(),
            "totals": {"count": len(sales), "total": r2(sum(_f(x.total) for x in sales)), "tax": r2(sum(_f(x.tax_amount) for x in sales)),
                       "credit": r2(sum(_f(x.credit_amount) for x in sales)), "settlements": r2(sum(_f(r.amount) for r in settle)),
                       "discounts": r2(sum(_f(x.discount_amount) for x in sales)),
                       "returns_count": len(rets), "returns_total": r2(sum(_f(x.total) for x in rets))},
            "by_day": sorted([{**v, "total": r2(v["total"]), "credit": r2(v["credit"])} for v in day.values()], key=lambda z: z["date"]),
            "by_cashier": sorted([{**v, "total": r2(v["total"])} for v in cashier.values()], key=lambda z: -z["total"]),
            "by_method": [{**v, "sales": r2(v["sales"]), "settlements": r2(v["settlements"])} for v in meth.values()],
            "top_items": top}


# ------------------------------------------------------------------ مرتجع وإلغاء بيع
def _policy_of_s(s, key, default):
    v = s.get(key, "")
    return v if v in POLICIES else default


def _policy_of(db, key: str) -> str:
    v = _get_settings(db).get(key, "")
    return v if v in POLICIES else "pin"


def _require_approval(db, key: str, tag: str, label: str, pin, user):
    """يطبّق سياسة (ممنوع / برمز المدير / مسموح). يعيد اسم المعتمِد أو None."""
    pol = _policy_of(db, key)
    if pol == "block":
        raise HTTPException(400, f"{label} غير مسموح في إعدادات نقاط البيع")
    if pol == "allow":
        return None
    stored = _get_settings(db).get("override_pin_hash", "")
    if not pin:
        raise HTTPException(409, f"[{tag}] {label} يتطلب اعتماد المدير" + ("" if stored else " — لا يوجد رمز اعتماد مضبوط في إعدادات نقاط البيع"))
    if not stored or _hash_pin(pin.strip()) != stored:
        raise HTTPException(403, "رمز اعتماد المدير غير صحيح")
    return _who(user)


def _sale_lookup_out(db, x: PosSale) -> dict:
    returned = {}
    for r in x.returns:
        if r.status != "completed":
            continue
        for l in r.lines:
            returned[l.sale_line_id] = returned.get(l.sale_line_id, 0.0) + _f(l.unit_qty)
    names = {i.id: i.name for i in db.query(Item).filter(Item.id.in_([l.item_id for l in x.lines])).all()} if x.lines else {}
    pm = {m.code: m.name for m in db.query(PaymentMethod).all()}
    return {"id": x.id, "sale_no": x.sale_no, "inv_number": x.inv_number, "customer_code": x.customer_code,
            "customer_name": _cust_name(db, x.customer_code), "created_at": x.created_at.isoformat() if x.created_at else None,
            "total": _f(x.total), "credit_amount": _f(x.credit_amount), "status": x.status, "session_id": x.session_id,
            "created_by": x.created_by, "has_returns": bool(returned),
            "payments": [{"method": p.method, "label": pm.get(p.method, p.method), "amount": _f(p.amount)} for p in x.payments],
            "lines": [{"id": l.id, "name": names.get(l.item_id, ""), "unit_name": l.unit_name, "unit_qty": _f(l.unit_qty),
                       "unit_price": _f(l.unit_price), "discount": _f(l.discount_amount), "line_total": _f(l.line_total),
                       "returned_qty": round(returned.get(l.id, 0.0), 4),
                       "returnable_qty": round(_f(l.unit_qty) - returned.get(l.id, 0.0), 4)} for l in x.lines]}


@router.get("/sales/lookup")
def sales_lookup(q: str = "", limit: int = Query(20, le=100), db: Session = Depends(get_db)):
    """بحث عن عمليات بيع (برقم العملية/الفاتورة/اسم العميل) لإرجاعها أو إلغائها."""
    qq = db.query(PosSale).filter(PosSale.status == "completed")
    q = (q or "").strip()
    if q:
        like = f"%{q}%"
        codes = [c for (c,) in db.query(Customer.code).filter((Customer.name.ilike(like)) | (Customer.phone.ilike(like))).limit(200).all()]
        cond = (PosSale.sale_no.ilike(like)) | (PosSale.inv_number.ilike(like)) | (PosSale.customer_code.ilike(like))
        if codes:
            cond = cond | PosSale.customer_code.in_(codes)
        qq = qq.filter(cond)
    return [_sale_lookup_out(db, x) for x in qq.order_by(PosSale.id.desc()).limit(limit).all()]


class VoidIn(BaseModel):
    session_id: int
    reason: Optional[str] = None
    override_pin: Optional[str] = None


@router.post("/sales/{sale_no}/void")
def void_sale(sale_no: str, body: VoidIn, db: Session = Depends(get_db), user=Depends(get_current_user)):
    """إلغاء بيع من الجلسة الحالية: تُلغى سندات قبضه وفاتورته ويعود المخزون."""
    from app.models.receipts import CustomerReceipt, CustomerReceiptAllocation
    from app.routers.sales import cancel_sales_invoice
    sess = db.query(PosSession).filter(PosSession.id == body.session_id).first()
    if not sess or sess.status != "open":
        raise HTTPException(400, "لا توجد جلسة كاشير مفتوحة")
    sale = db.query(PosSale).filter(PosSale.sale_no == sale_no).first()
    if not sale:
        raise HTTPException(404, "عملية البيع غير موجودة")
    if sale.status != "completed":
        raise HTTPException(400, "عملية البيع ملغاة بالفعل")
    if sale.session_id != sess.id:
        raise HTTPException(400, "الإلغاء متاح لمبيعات الجلسة الحالية فقط — لبيع جلسة سابقة استخدم «مرتجع»")
    if any(r.status == "completed" for r in sale.returns):
        raise HTTPException(400, "عليها مرتجع — لا يمكن إلغاؤها")
    recs = (db.query(CustomerReceipt).join(CustomerReceiptAllocation, CustomerReceiptAllocation.receipt_number == CustomerReceipt.receipt_number)
            .filter(CustomerReceiptAllocation.inv_number == sale.inv_number, CustomerReceipt.status != "cancelled").all())
    if any(r.source != "pos" for r in recs):
        raise HTTPException(400, "على فاتورة هذا البيع سندات تسديد/استرداد — استخدم «مرتجع»")
    approved = _require_approval(db, "void_policy", "VOID", "إلغاء البيع", body.override_pin, user)
    try:
        for r in recs:
            r.status = "cancelled"
            if r.journal_entry_id:
                e = db.query(JournalEntry).filter(JournalEntry.id == r.journal_entry_id).first()
                if e and e.status == "posted":
                    e.status = "cancelled"
        sale.status = "voided"
        sale.void_reason = (body.reason or "").strip() or None
        sale.voided_by = approved or _who(user)
        from sqlalchemy.sql import func as _fn
        sale.voided_at = _fn.now()
        db.flush()
        cancel_sales_invoice(sale.inv_number, db)      # يعيد المخزون ويلغي القيد ويحفظ كل شيء دفعة واحدة
    except Exception:
        db.rollback()
        raise
    db.refresh(sess)
    return {"sale_no": sale.sale_no, "inv_number": sale.inv_number, "total": _f(sale.total), "session": _session_out(db, sess)}


class ReturnLineIn(BaseModel):
    sale_line_id: int
    qty: float = Field(gt=0)


class ReturnIn(BaseModel):
    session_id: int
    sale_no: str
    lines: List[ReturnLineIn]
    refund_method: Optional[str] = None      # كود طريقة الصرف؛ فارغ = يبقى رصيداً للعميل (تجاري فقط)
    reference: Optional[str] = None
    reason: Optional[str] = None
    override_pin: Optional[str] = None


def _next_return_no(db) -> str:
    last = db.query(PosReturn.return_no).filter(PosReturn.return_no.like("PR-%")).order_by(PosReturn.id.desc()).first()
    seq = int(last[0].split("-")[-1]) + 1 if last and last[0].split("-")[-1].isdigit() else 1
    return f"PR-{seq:06d}"


@router.post("/returns", status_code=201)
def create_return(body: ReturnIn, db: Session = Depends(get_db), user=Depends(get_current_user)):
    from app.routers.receipts import account_for_method, create_refund, invoice_outstanding
    from app.routers.sales import cancel_sales_return, create_sales_return
    from app.schemas.sales import SalesReturnIn, SRLineIn
    sess = db.query(PosSession).filter(PosSession.id == body.session_id).first()
    if not sess or sess.status != "open":
        raise HTTPException(400, "لا توجد جلسة كاشير مفتوحة")
    sale = db.query(PosSale).filter(PosSale.sale_no == body.sale_no).first()
    if not sale or sale.status != "completed":
        raise HTTPException(404, "عملية البيع غير موجودة أو ملغاة")
    if not body.lines:
        raise HTTPException(400, "اختر بنداً واحداً على الأقل للإرجاع")
    info = {l["id"]: l for l in _sale_lookup_out(db, sale)["lines"]}
    sl_by_id = {l.id: l for l in sale.lines}
    chosen, seen = [], set()
    for ln in body.lines:
        if ln.sale_line_id in seen or ln.sale_line_id not in info:
            raise HTTPException(400, "بند غير صالح في المرتجع")
        seen.add(ln.sale_line_id)
        if ln.qty > info[ln.sale_line_id]["returnable_qty"] + 1e-9:
            raise HTTPException(400, f"كمية المرتجع للبند «{info[ln.sale_line_id]['name']}» أكبر من القابل للإرجاع ({info[ln.sale_line_id]['returnable_qty']})")
        chosen.append((sl_by_id[ln.sale_line_id], ln.qty))
    is_cash_cust = sale.customer_code == CASH_CUSTOMER_CODE
    pm = None
    if body.refund_method:
        pm = next((m for m in _methods(db) if m.code == body.refund_method), None)
        if not pm:
            raise HTTPException(400, "طريقة الصرف غير معروفة أو غير مفعّلة")
        if not account_for_method(db, pm):
            raise HTTPException(400, f"حدّد حساب طريقة الدفع «{pm.name}» من شاشة «طرق الدفع»")
        if pm.requires_reference and not (body.reference or "").strip():
            raise HTTPException(400, f"طريقة الدفع «{pm.name}» تتطلب رقم مرجع/عملية")
    elif is_cash_cust:
        raise HTTPException(400, "اختر طريقة صرف المبلغ للعميل النقدي")
    approved = _require_approval(db, "return_policy", "RETURN", "المرتجع", body.override_pin, user)

    sr_lines = []
    for sl, q in chosen:
        f = _f(sl.unit_factor) or 1.0
        item = db.query(Item).filter(Item.id == sl.item_id).first()
        net_unit = _f(sl.line_total) / _f(sl.unit_qty)      # بعد الخصم (يساوي السعر لمبيعات بلا خصم)
        sr_lines.append(SRLineIn(item_code=item.code, qty=round(q * f, 4), unit_price=round(net_unit / f, 4)))
    today = date_type.today()
    rt = create_sales_return(SalesReturnIn(rt_date=today, inv_number=sale.inv_number, lines=sr_lines), db=db, actor=None)   # يحفظ
    try:
        inv = db.query(SalesInvoice).filter(SalesInvoice.inv_number == sale.inv_number).first()
        refundable = max(-invoice_outstanding(db, inv), 0.0)
        refund_amt, rec_no = 0.0, None
        ret = PosReturn(return_no=_next_return_no(db), sale_id=sale.id, session_id=sess.id, rt_number=rt.rt_number, total=_f(rt.total),
                        reason=(body.reason or "").strip() or None, approved_by=approved, created_by=_who(user))
        if refundable > 0.004 and pm:
            rc = create_refund(db, customer_code=sale.customer_code, method_code=pm.code, inv_number=sale.inv_number, amount=refundable,
                               reference=body.reference or ret.return_no, notes=f"مرتجع نقاط البيع — {ret.return_no}",
                               pos_session_id=sess.id, created_by=_who(user), commit=False)
            refund_amt, rec_no = round(refundable, 2), rc.receipt_number
            ret.refund_method, ret.refund_receipt, ret.refund_amount = pm.code, rec_no, refund_amt
        for sl, q in chosen:
            ret.lines.append(PosReturnLine(sale_line_id=sl.id, unit_qty=q, line_total=round(q * _f(sl.line_total) / _f(sl.unit_qty), 2)))
        db.add(ret)
        db.commit()
        db.refresh(ret)
    except Exception as e:
        db.rollback()
        try:
            cancel_sales_return(rt.rt_number, db)
        except Exception:
            pass
        if isinstance(e, HTTPException):
            raise
        raise HTTPException(500, f"تعذّر إتمام المرتجع وأُلغي مستند المرتجع {rt.rt_number}: {type(e).__name__}")
    db.refresh(sess)
    names = {l["id"]: l for l in info.values()}
    return {"return_no": ret.return_no, "sale_no": sale.sale_no, "inv_number": sale.inv_number, "customer_code": sale.customer_code,
            "customer_name": _cust_name(db, sale.customer_code), "total": _f(ret.total), "refund_amount": _f(ret.refund_amount),
            "refund_method": _method_name(db, ret.refund_method) if ret.refund_method else None,
            "customer_balance": _balance(db, sale.customer_code), "created_at": ret.created_at.isoformat() if ret.created_at else None,
            "created_by": ret.created_by,
            "lines": [{"name": names[l.sale_line_id]["name"], "unit_name": names[l.sale_line_id]["unit_name"], "qty": _f(l.unit_qty),
                       "line_total": _f(l.line_total)} for l in ret.lines],
            "session": _session_out(db, sess)}
