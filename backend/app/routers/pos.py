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
from datetime import date as date_type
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
from app.models.pos import PosPayment, PosSale, PosSaleLine, PosSession
from app.models.warehouse import Warehouse

router = APIRouter(prefix="/api/pos", tags=["POS"])

SET_PREFIX = "pos_"
SETTING_KEYS = ["cash_account", "card_account", "transfer_account", "customer", "tax_type", "tax_method", "warehouse_id"]
METHODS = {"cash": "نقدي", "card": "شبكة / بطاقة", "transfer": "تحويل بنكي"}
CASH_CUSTOMER_CODE = "CASH"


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


def _problems(db, s) -> List[str]:
    out = []
    if not s["cash_account"]:
        out.append("حدّد حساب الصندوق (النقدي) من إعدادات نقاط البيع")
    for k in ("cash_account", "card_account", "transfer_account"):
        if s[k] and not db.query(Account).filter(Account.code == s[k]).first():
            out.append(f"الحساب {s[k]} غير موجود بدليل الحسابات")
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


@router.get("/settings")
def get_settings(db: Session = Depends(get_db)):
    s = _effective(db)
    s["tax_method"] = s["tax_method"] or "inclusive"
    return {
        "settings": s, "problems": _problems(db, s), "methods": METHODS,
        "accounts": [{"code": a.code, "name": a.name_ar, "type": a.account_type} for a in _leaf_accounts(db) if a.account_type == "assets"],
        "tax_types": [{"code": t.code, "name": t.name_ar, "rate": _f(t.rate)} for t in db.query(TaxType).filter(TaxType.is_active.is_(True)).all()],
        "warehouses": [{"id": w.id, "name": w.name} for w in db.query(Warehouse).order_by(Warehouse.id).all()],
    }


@router.put("/settings")
def put_settings(body: SettingsIn, db: Session = Depends(get_db)):
    data = body.model_dump(exclude_unset=True)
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


@router.get("/catalog")
def catalog(db: Session = Depends(get_db)):
    templates = _templates_by_name(db)
    up = {(r.item_id, r.unit_name): r.price for r in db.query(ItemUnitPrice).all()}
    items = db.query(Item).filter(Item.is_active.is_(True), Item.status == "active").order_by(Item.code).all()
    return [{
        "code": i.code, "name": i.name, "name_en": i.name_en, "barcode": i.barcode, "cashier_code": i.cashier_code,
        "category_code": i.category_code, "qty": _f(i.qty), "units": item_units(i, templates, up),
    } for i in items]


# ------------------------------------------------------------------ الجلسات
def _session_totals(db, sess) -> dict:
    sales = [s for s in sess.sales if s.status == "completed"]
    by = {m: 0.0 for m in METHODS}
    for s in sales:
        for p in s.payments:
            by[p.method] = by.get(p.method, 0.0) + _f(p.amount)
    total = round(sum(_f(s.total) for s in sales), 2)
    return {"sales_count": len(sales), "sales_total": total, "by_method": {k: round(v, 2) for k, v in by.items()},
            "expected_cash": round(_f(sess.opening_cash) + by["cash"], 2)}


def _session_out(db, s) -> dict:
    wh = db.query(Warehouse).filter(Warehouse.id == s.warehouse_id).first()
    d = {"id": s.id, "code": s.code, "status": s.status, "warehouse_id": s.warehouse_id, "warehouse_name": wh.name if wh else "",
         "opened_by": s.opened_by, "opened_at": s.opened_at.isoformat() if s.opened_at else None,
         "opening_cash": _f(s.opening_cash), "closed_by": s.closed_by,
         "closed_at": s.closed_at.isoformat() if s.closed_at else None,
         "counted_cash": None if s.counted_cash is None else _f(s.counted_cash),
         "difference": None if s.difference is None else _f(s.difference), "notes": s.notes}
    d.update(_session_totals(db, s))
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


class PaymentIn(BaseModel):
    method: str
    amount: float = Field(gt=0)        # المبلغ المستلم


class SaleIn(BaseModel):
    session_id: int
    lines: List[SaleLineIn]
    payments: List[PaymentIn]


def _sale_out(db, sale) -> dict:
    names = {i.id: i for i in db.query(Item).filter(Item.id.in_([l.item_id for l in sale.lines] or [0])).all()}
    return {
        "id": sale.id, "sale_no": sale.sale_no, "inv_number": sale.inv_number, "session_id": sale.session_id,
        "sale_date": sale.sale_date.isoformat(), "created_at": sale.created_at.isoformat() if sale.created_at else None,
        "subtotal": _f(sale.subtotal), "tax_amount": _f(sale.tax_amount), "total": _f(sale.total),
        "received": _f(sale.received), "change": _f(sale.change_amount), "status": sale.status, "created_by": sale.created_by,
        "lines": [{"item_code": names[l.item_id].code if l.item_id in names else "", "name": names[l.item_id].name if l.item_id in names else "",
                   "unit_name": l.unit_name, "qty": _f(l.unit_qty), "unit_price": _f(l.unit_price), "line_total": _f(l.line_total)} for l in sale.lines],
        "payments": [{"method": p.method, "label": METHODS.get(p.method, p.method), "amount": _f(p.amount), "received": _f(p.received)} for p in sale.payments],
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
    prepared, inv_lines, lines_total = [], [], 0.0
    for ln in body.lines:
        item = db.query(Item).filter(Item.code == ln.item_code, Item.is_active.is_(True)).first()
        if not item:
            raise HTTPException(404, f"الصنف {ln.item_code} غير موجود أو غير نشط")
        unit = next((u for u in item_units(item, templates, up) if u["name"] == ln.unit_name), None)
        if not unit:
            raise HTTPException(400, f"الوحدة «{ln.unit_name}» غير معرّفة للصنف {item.code}")
        if unit["price"] <= 0:
            raise HTTPException(400, f"لا يوجد سعر بيع للصنف {item.code} بوحدة «{unit['name']}»")
        base_qty = round(ln.qty * unit["factor"], 4)
        base_price = round(unit["price"] / unit["factor"], 4)
        lt = round(ln.qty * unit["price"], 2)
        lines_total += lt
        prepared.append((item, unit, ln.qty, lt))
        inv_lines.append(SalesInvoiceLineIn(item_code=item.code, qty=base_qty, unit_price=base_price))

    tax_code = s["tax_type"] or None
    method = s["tax_method"] or "inclusive"
    subtotal, tax_amount, total, _tt = _resolve_invoice_tax(db, round(lines_total, 2), tax_code, method)

    # ---- التحقق من المدفوعات قبل أي ترحيل ----
    got = {m: 0.0 for m in METHODS}
    for p in body.payments:
        if p.method not in METHODS:
            raise HTTPException(400, f"طريقة دفع غير معروفة: {p.method}")
        if p.method != "cash" and not s[f"{p.method}_account"]:
            raise HTTPException(400, f"حدّد حساب «{METHODS[p.method]}» في إعدادات نقاط البيع قبل استخدامه")
        got[p.method] += p.amount
    received = round(sum(got.values()), 2)
    non_cash = round(got["card"] + got["transfer"], 2)
    if received + 0.001 < total:
        raise HTTPException(400, f"المبلغ المستلم ({received:,.2f}) أقل من الإجمالي ({total:,.2f})")
    if non_cash > total + 0.001:
        raise HTTPException(400, "مبلغ الشبكة/التحويل يتجاوز إجمالي الفاتورة")
    change = round(received - total, 2)
    if change > got["cash"] + 0.001:
        raise HTTPException(400, "الباقي للعميل يتجاوز المبلغ النقدي المستلم")
    cash_applied = round(got["cash"] - change, 2)

    cust = _ensure_cash_customer(db)
    db.commit()  # يحفظ العميل النقدي إن أُنشئ الآن

    # ---- 1) فاتورة المبيعات (ذرّية داخلياً) ----
    today = date_type.today()
    inv = create_sales_invoice(SalesInvoiceIn(
        inv_date=today, customer_code=cust.code, warehouse_id=sess.warehouse_id, payment_terms_days=0,
        tax_type_code=tax_code, tax_calc_method=method, notes=f"نقاط البيع — جلسة {sess.code}", lines=inv_lines,
    ), db=db, actor=None)

    # ---- 2) قيد القبض + سجلات نقاط البيع؛ فشلها يُلغي الفاتورة (تعويض) ----
    try:
        if abs(_f(inv.total) - total) > 0.011:
            raise HTTPException(500, f"تعذّر مطابقة إجمالي الفاتورة ({_f(inv.total):,.2f}) مع المتوقع ({total:,.2f})")
        recv_code = cust.account_code or get_default_account(db, "receivable")
        sale_no = _next_sale_no(db)
        entry = JournalEntry(entry_date=today, description=f"قبض نقاط البيع {sale_no} — فاتورة {inv.inv_number}",
                             source_type="pos_receipt", source_ref=sale_no, status="posted", total_amount=_f(inv.total))
        db.add(entry)
        db.flush()
        ln_no = 1
        applied = {"cash": cash_applied, "card": round(got["card"], 2), "transfer": round(got["transfer"], 2)}
        for m, amt in applied.items():
            if amt > 0:
                db.add(JournalEntryLine(entry_id=entry.id, line_no=ln_no, account_code=s[f"{m}_account"], debit=amt, credit=0,
                                        line_description=f"{METHODS[m]} — {sale_no}"))
                ln_no += 1
        db.add(JournalEntryLine(entry_id=entry.id, line_no=ln_no, account_code=recv_code, debit=0, credit=_f(inv.total),
                                line_description=f"تسوية ذمة العميل النقدي — فاتورة {inv.inv_number}"))
        sale = PosSale(sale_no=sale_no, session_id=sess.id, inv_number=inv.inv_number, customer_code=cust.code, sale_date=today,
                       subtotal=subtotal, tax_amount=tax_amount, total=_f(inv.total), received=received, change_amount=change,
                       receipt_entry_id=entry.id, created_by=_who(user))
        for item, unit, qty, lt in prepared:
            sale.lines.append(PosSaleLine(item_id=item.id, unit_name=unit["name"], unit_factor=unit["factor"], unit_qty=qty,
                                          unit_price=unit["price"], line_total=lt))
        for m, amt in applied.items():
            if got[m] > 0:
                sale.payments.append(PosPayment(method=m, amount=amt, received=round(got[m], 2)))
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
