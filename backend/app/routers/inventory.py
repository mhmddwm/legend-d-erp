import re
from typing import List, Optional
from pydantic import BaseModel, Field
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from app.account_defaults import get_default_account
from app.opening_stock import (
    cleanup_opening_orphans, create_opening_batch, create_opening_receipt, delete_item_with_opening,
    delete_opening_receipt, delete_plan, find_opening_orphans, opening_receipt_plan,
)
from datetime import date as date_type
from decimal import Decimal
from app.database import get_db
from app.models.models import ItemUnitPrice, Item, StockMove, Supplier, PurchaseInvoice, PurchaseReturn, Account, SupplierPayment, SupplierPaymentAllocation, Category, Brand, UnitTemplate, PriceList, PriceListItem, UnitTemplateLevel
from app.models.warehouse_stock import WarehouseStock
from app.models.warehouse import Warehouse
from app.models.models import GoodsReceipt
from app.schemas.inventory import (
    UnitTemplateLevelIn,
    ItemIn, ItemUpdate, ItemOut, StockMoveOut, SupplierIn, SupplierUpdate, SupplierOut,
    CategoryIn, CategoryUpdate, CategoryOut, CategoryImportIn, BrandIn, BrandUpdate, BrandOut,
    UnitTemplateIn, UnitTemplateUpdate, UnitTemplateOut, UnitTemplateImportIn,
    PriceListIn, PriceListUpdate, PriceListOut, PriceListItemIn, PriceListItemOut,
)
from app.schemas.purchasing import SupplierOpenInvoiceOut

router = APIRouter(prefix="/api/items", tags=["Items"])
stock_router = APIRouter(prefix="/api/stock-moves", tags=["StockMoves"])
supplier_router = APIRouter(prefix="/api/suppliers", tags=["Suppliers"])
category_router = APIRouter(prefix="/api/categories", tags=["Categories"])
brand_router = APIRouter(prefix="/api/brands", tags=["Brands"])
unit_template_router = APIRouter(prefix="/api/unit-templates", tags=["UnitTemplates"])
price_list_router = APIRouter(prefix="/api/price-lists", tags=["PriceLists"])


# ============================================================
# PRICE LISTS (قوائم الأسعار)
# ============================================================

@price_list_router.get("", response_model=list[PriceListOut])
def list_price_lists(db: Session = Depends(get_db)):
    return db.query(PriceList).order_by(PriceList.code.asc()).all()


@price_list_router.post("", response_model=PriceListOut, status_code=201)
def create_price_list(payload: PriceListIn, db: Session = Depends(get_db)):
    if db.query(PriceList).filter(PriceList.code == payload.code).first():
        raise HTTPException(400, "كود قائمة الأسعار مستخدم من قبل")
    pl = PriceList(**payload.model_dump())
    db.add(pl)
    db.commit()
    db.refresh(pl)
    return pl


@price_list_router.put("/{code}", response_model=PriceListOut)
def update_price_list(code: str, payload: PriceListUpdate, db: Session = Depends(get_db)):
    pl = db.query(PriceList).filter(PriceList.code == code).first()
    if not pl:
        raise HTTPException(404, "قائمة الأسعار غير موجودة")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(pl, k, v)
    db.commit()
    db.refresh(pl)
    return pl


@price_list_router.delete("/{code}", status_code=204)
def delete_price_list(code: str, db: Session = Depends(get_db)):
    pl = db.query(PriceList).filter(PriceList.code == code).first()
    if not pl:
        raise HTTPException(404, "قائمة الأسعار غير موجودة")
    db.delete(pl)
    db.commit()
    return None


@price_list_router.get("/{code}/items", response_model=list[PriceListItemOut])
def list_price_list_items(code: str, db: Session = Depends(get_db)):
    pl = db.query(PriceList).filter(PriceList.code == code).first()
    if not pl:
        raise HTTPException(404, "قائمة الأسعار غير موجودة")
    rows = (
        db.query(PriceListItem, Item)
        .join(Item, Item.id == PriceListItem.item_id)
        .filter(PriceListItem.price_list_code == code)
        .order_by(Item.code.asc())
        .all()
    )
    return [
        PriceListItemOut(item_id=item.id, item_code=item.code, item_name=item.name, price=float(pli.price or 0))
        for pli, item in rows
    ]


@price_list_router.post("/{code}/items", response_model=PriceListItemOut, status_code=201)
def upsert_price_list_item(code: str, payload: PriceListItemIn, db: Session = Depends(get_db)):
    """إضافة سعر صنف لقائمة الأسعار، أو تحديثه إن كان موجوداً بالفعل
    (Upsert) — حتى لا يُضطر المستخدم لمعرفة هل الصنف مُدرَج مسبقاً."""
    pl = db.query(PriceList).filter(PriceList.code == code).first()
    if not pl:
        raise HTTPException(404, "قائمة الأسعار غير موجودة")
    item = db.query(Item).filter(Item.code == payload.item_code).first()
    if not item:
        raise HTTPException(404, "الصنف غير موجود")

    row = (
        db.query(PriceListItem)
        .filter(PriceListItem.price_list_code == code, PriceListItem.item_id == item.id)
        .first()
    )
    if row:
        row.price = payload.price
    else:
        row = PriceListItem(price_list_code=code, item_id=item.id, price=payload.price)
        db.add(row)
    db.commit()
    return PriceListItemOut(item_id=item.id, item_code=item.code, item_name=item.name, price=float(payload.price or 0))


@price_list_router.delete("/{code}/items/{item_id}", status_code=204)
def delete_price_list_item(code: str, item_id: int, db: Session = Depends(get_db)):
    row = (
        db.query(PriceListItem)
        .filter(PriceListItem.price_list_code == code, PriceListItem.item_id == item_id)
        .first()
    )
    if not row:
        raise HTTPException(404, "لا يوجد سعر مسجَّل لهذا الصنف بهذه القائمة")
    db.delete(row)
    db.commit()
    return None


# ============================================================
# UNIT TEMPLATES (قوالب الوحدات)
# ============================================================

def _norm_name(v):
    """توحيد الاسم للمقارنة: إزالة المسافات الزائدة وتجاهل حالة الأحرف."""
    return " ".join(str(v or "").split()).casefold()


def _resolve_item_template(db, unit, unit_template):
    """يتحقق من ارتباط الصنف بقالب وحداته ويعيد اسم القالب الذي يُحفظ مع الصنف.

    - قالب مُرسَل: يجب أن يكون موجوداً وأن تطابق وحدته الأساسية وحدة الصنف.
    - قالب غير مُرسَل: إن وُجد قالب واحد فقط بنفس الوحدة الأساسية رُبط تلقائياً،
      وإن وُجد أكثر من قالب رُفض الحفظ (وإلا عرضت طلبات الشراء الوحدة الأساسية وحدها)،
      وإن لم يوجد قالب أصلاً بقي الصنف بلا قالب.
    """
    unit_n = _norm_name(unit)
    tpls = db.query(UnitTemplate).all()
    wanted = unit_template.strip() if isinstance(unit_template, str) else unit_template
    if wanted:
        wn = _norm_name(wanted)
        tpl = next((t for t in tpls if t.code == wanted or _norm_name(t.name) == wn), None)
        if not tpl:
            raise HTTPException(400, f"قالب الوحدات «{wanted}» غير موجود")
        if unit_n and _norm_name(tpl.base_unit) != unit_n:
            raise HTTPException(
                400,
                f"وحدة الصنف «{unit}» لا تطابق الوحدة الأساسية للقالب «{tpl.name}» ({tpl.base_unit})",
            )
        return tpl.name
    same = [t for t in tpls if unit_n and _norm_name(t.base_unit) == unit_n]
    if len(same) == 1:
        return same[0].name
    if len(same) > 1:
        names = "، ".join(t.name for t in same[:8])
        raise HTTPException(
            400,
            f"اختر قالب وحدات للصنف: يوجد {len(same)} قوالب وحدتها الأساسية «{unit}» ({names})",
        )
    return None


_MAX_LEVELS = 6
_FACTOR_LIMIT = Decimal("1000000000")
_FOUR = Decimal("0.0001")
_ONE_UNIT_MSG = "القالب بوحدتين يحتاج معامل تحويل أكبر من 1 (عدد الوحدات الأساسية في الوحدة الأعلى). لقالب بوحدة واحدة اترك الوحدة الأعلى فارغة"


def _build_levels(base_unit, raw_levels):
    """يتحقق من مستويات القالب ويحسب المعامل التراكمي لكل مستوى.
    مثال: حبة ← شدة (12) ← كرتون (6) تعطي معاملات 12 و72 بالنسبة للحبة."""
    if len(raw_levels) > _MAX_LEVELS:
        raise HTTPException(400, f"الحد الأقصى {_MAX_LEVELS} مستويات أعلى في القالب الواحد")
    names = {_norm_name(base_unit)}
    prev = (base_unit or "").strip()
    cumulative = Decimal(1)
    out = []
    for i, lv in enumerate(raw_levels, start=1):
        unit = (lv.unit or "").strip()
        if not unit:
            raise HTTPException(400, f"اكتب اسم الوحدة في المستوى {i}")
        if len(unit) > 50:
            raise HTTPException(400, f"اسم الوحدة «{unit[:20]}…» أطول من 50 حرفاً")
        if _norm_name(unit) in names:
            raise HTTPException(400, f"اسم الوحدة «{unit}» مكرر داخل القالب (أو يطابق الوحدة الأساسية)")
        names.add(_norm_name(unit))
        per = Decimal(str(lv.per_parent or 0)).quantize(_FOUR)
        if per <= 1:
            raise HTTPException(400, f"«{unit}» يجب أن تحتوي أكثر من وحدة واحدة من «{prev}» (أدخل رقماً أكبر من 1)")
        cumulative = (cumulative * per).quantize(_FOUR)
        if cumulative > _FACTOR_LIMIT:
            raise HTTPException(400, f"معامل «{unit}» بالنسبة للأساسية كبير جداً — راجع الأرقام")
        out.append(dict(unit=unit, per_parent=per, factor=cumulative))
        prev = unit
    return out


def _legacy_levels(higher_unit, factor, base_unit):
    """الحقلان القديمان (وحدة أعلى + معامل) = مستوى واحد."""
    hu = (higher_unit or "").strip()
    if not hu or _norm_name(hu) == _norm_name(base_unit):
        return []
    if not factor or float(factor) <= 1:
        raise HTTPException(400, _ONE_UNIT_MSG)
    return [UnitTemplateLevelIn(unit=hu, per_parent=float(factor))]


def _apply_levels(tpl, built):
    """يكتب المستويات المحسوبة ويحدّث higher_unit/factor (= أكبر مستوى)."""
    tpl.higher_unit = built[-1]["unit"] if built else None
    tpl.factor = built[-1]["factor"] if built else 1
    tpl.levels.clear()
    return [UnitTemplateLevel(level_no=i, unit_name=b["unit"], per_parent=b["per_parent"], factor=b["factor"])
            for i, b in enumerate(built, start=1)]


@unit_template_router.get("", response_model=list[UnitTemplateOut])
def list_unit_templates(db: Session = Depends(get_db)):
    return db.query(UnitTemplate).order_by(UnitTemplate.code.asc()).all()


UT_PREFIX = "UT-"


def _last_ut_seq(db, extra=()):
    """أكبر رقم تسلسلي مستخدم في أكواد القوالب (UT-0007 ← 7)."""
    best = 0
    for (c,) in db.query(UnitTemplate.code).filter(UnitTemplate.code.like(UT_PREFIX + "%")).all():
        tail = (c or "")[len(UT_PREFIX):]
        if tail.isdigit():
            best = max(best, int(tail))
    for c in extra:
        tail = (c or "")[len(UT_PREFIX):] if (c or "").startswith(UT_PREFIX) else ""
        if tail.isdigit():
            best = max(best, int(tail))
    return best


def _fmt_ut_code(n):
    return f"{UT_PREFIX}{n:04d}"


@unit_template_router.post("/import")
def import_unit_templates(payload: UnitTemplateImportIn, db: Session = Depends(get_db)):
    """استيراد قوالب الوحدات من Excel (الصفوف تُحلَّل بالواجهة). dry_run=true يعيد المعاينة دون حفظ.
    المطابقة: بالكود أولاً ثم باسم القالب. الاستيراد لا يحذف شيئاً أبداً.
      - mode=skip   : الموجود يُتخطّى.
      - mode=update : الموجود يُحدَّث (الاسم/الوحدة الأساسية/المستويات) بنفس قواعد التعديل اليدوي.
    الصفوف الخاطئة تُتخطّى ويُذكر سببها، والصحيحة تُحفظ."""
    if len(payload.rows) > 2000:
        raise HTTPException(400, "الحد الأقصى 2000 صف في الاستيراد الواحد")
    existing = db.query(UnitTemplate).all()
    by_code = {t.code: t for t in existing}
    by_name = {_norm_name(t.name): t for t in existing}
    linked_cnt = {}
    for name, n in db.query(Item.unit_template, func.count(Item.code)).filter(Item.unit_template.isnot(None)).group_by(Item.unit_template).all():
        linked_cnt[_norm_name(name)] = n

    seen_names, seen_codes, plan, out = {}, {}, [], []
    taken_new_codes = [r.code.strip() for r in payload.rows if (r.code or "").strip()]
    seq = _last_ut_seq(db, taken_new_codes)

    def fail(r, msg, st="error"):
        out.append({"row": r.row, "status": st, "code": (r.code or "").strip() or None, "name": (r.name or "").strip(), "message": msg, "linked": 0})

    for r in payload.rows:
        name, base, code = " ".join((r.name or "").split()), " ".join((r.base_unit or "").split()), (r.code or "").strip()
        if not name and not base and not code and not r.levels:
            continue                                   # صف فارغ
        if not name:
            fail(r, "اسم القالب مطلوب"); continue
        if len(name) > 200:
            fail(r, "اسم القالب أطول من 200 حرف"); continue
        if not base:
            fail(r, "الوحدة الأساسية مطلوبة"); continue
        if len(base) > 50:
            fail(r, "الوحدة الأساسية أطول من 50 حرفاً"); continue
        if code and (len(code) > 30 or any(ch in code for ch in " /\\?#%")):
            fail(r, "الكود غير صالح (30 حرفاً كحد أقصى، دون مسافات أو رموز خاصة)"); continue
        nn = _norm_name(name)
        if nn in seen_names:
            fail(r, f"اسم القالب مكرر داخل الملف (الصف {seen_names[nn]})"); continue
        if code and code in seen_codes:
            fail(r, f"الكود مكرر داخل الملف (الصف {seen_codes[code]})"); continue
        try:
            built = _build_levels(base, r.levels)
        except HTTPException as e:
            fail(r, str(e.detail)); continue

        tpl = by_code.get(code) if code else None
        if tpl is None:
            tpl_by_name = by_name.get(nn)
            if tpl_by_name is not None:
                if code:
                    fail(r, f"الاسم «{name}» مستخدم بالكود {tpl_by_name.code} — صحّح الكود أو اتركه فارغاً"); continue
                tpl = tpl_by_name
        elif _norm_name(tpl.name) != nn and by_name.get(nn) is not None and by_name[nn].code != tpl.code:
            fail(r, f"الاسم الجديد «{name}» مستخدم في قالب آخر ({by_name[nn].code})"); continue

        seen_names[nn] = r.row
        if code:
            seen_codes[code] = r.row
        if tpl is None:
            if not code:
                seq += 1
                code = _fmt_ut_code(seq)
                while code in by_code or code in seen_codes:
                    seq += 1; code = _fmt_ut_code(seq)
            seen_codes[code] = r.row
            plan.append(("new", None, code, name, base, built))
            out.append({"row": r.row, "status": "new", "code": code, "name": name, "message": "قالب جديد", "linked": 0})
            continue

        n_linked = linked_cnt.get(_norm_name(tpl.name), 0)
        cur = [(_norm_name(l.unit_name), float(l.per_parent)) for l in tpl.effective_levels]
        new = [(_norm_name(b["unit"]), float(b["per_parent"])) for b in built]
        same = (_norm_name(tpl.name) == nn and _norm_name(tpl.base_unit) == _norm_name(base) and cur == new
                and " ".join(tpl.name.split()) == name and " ".join(tpl.base_unit.split()) == base)
        if payload.mode == "skip":
            out.append({"row": r.row, "status": "unchanged" if same else "skip", "code": tpl.code, "name": name,
                        "message": "مطابق للموجود" if same else "موجود مسبقاً — تُرك دون تغيير", "linked": n_linked}); continue
        if same:
            out.append({"row": r.row, "status": "unchanged", "code": tpl.code, "name": name, "message": "مطابق للموجود", "linked": n_linked}); continue
        if _norm_name(tpl.base_unit) != _norm_name(base) and n_linked:
            fail(r, f"لا يمكن تغيير الوحدة الأساسية: {n_linked} صنف مرتبط بالقالب. غيّر وحدة الأصناف أولاً"); continue
        notes = []
        if _norm_name(tpl.name) != nn:
            notes.append(f"إعادة تسمية من «{tpl.name}»")
        if cur != new and n_linked:
            notes.append(f"تغيير المستويات سيؤثر على {n_linked} صنف مرتبط")
        plan.append(("update", tpl.code, tpl.code, name, base, built))
        out.append({"row": r.row, "status": "update", "code": tpl.code, "name": name,
                    "message": "؛ ".join(notes) or "تحديث", "linked": n_linked})
        by_name[nn] = tpl

    if not payload.dry_run:
        try:
            for kind, old_code, code, name, base, built in plan:
                if kind == "new":
                    t = UnitTemplate(code=code, name=name, base_unit=base)
                    t.levels.extend(_apply_levels(t, built))
                    db.add(t)
                else:
                    t = db.query(UnitTemplate).filter(UnitTemplate.code == old_code).first()
                    old_name = t.name
                    if _norm_name(old_name) != _norm_name(name) or old_name != name:
                        db.query(Item).filter(Item.unit_template == old_name).update({Item.unit_template: name}, synchronize_session=False)
                    t.name, t.base_unit = name, base
                    new_levels = _apply_levels(t, built)
                    db.flush()
                    t.levels.extend(new_levels)
            db.commit()
        except IntegrityError:
            db.rollback()
            raise HTTPException(409, "تعذر الحفظ بسبب تعارض بيانات (كود أو اسم مستخدم). أعد المعاينة وحاول مجدداً")
    summary = {k: sum(1 for x in out if x["status"] == k) for k in ("new", "update", "unchanged", "skip", "error")}
    return {"dry_run": payload.dry_run, "mode": payload.mode, "summary": summary, "rows": out}


@unit_template_router.post("", response_model=UnitTemplateOut, status_code=201)
def create_unit_template(payload: UnitTemplateIn, db: Session = Depends(get_db)):
    code = (payload.code or "").strip()
    if not code:
        code = _fmt_ut_code(_last_ut_seq(db) + 1)
    payload.code = code
    if db.query(UnitTemplate).filter(UnitTemplate.code == payload.code).first():
        raise HTTPException(400, "كود قالب الوحدة مستخدم من قبل")
    if any(_norm_name(t.name) == _norm_name(payload.name) for t in db.query(UnitTemplate).all()):
        raise HTTPException(400, "اسم قالب الوحدات مستخدم من قبل")
    base = payload.base_unit.strip()
    raw_levels = payload.levels if payload.levels is not None else _legacy_levels(payload.higher_unit, payload.factor, base)
    built = _build_levels(base, raw_levels)
    tpl = UnitTemplate(code=payload.code, name=payload.name.strip(), base_unit=base,
                       min_price=payload.min_price, max_price=payload.max_price)
    new_levels = _apply_levels(tpl, built)
    tpl.levels.extend(new_levels)
    db.add(tpl)
    db.commit()
    db.refresh(tpl)
    return tpl


@unit_template_router.put("/{code}", response_model=UnitTemplateOut)
def update_unit_template(code: str, payload: UnitTemplateUpdate, db: Session = Depends(get_db)):
    tpl = db.query(UnitTemplate).filter(UnitTemplate.code == code).first()
    if not tpl:
        raise HTTPException(404, "قالب الوحدة غير موجود")
    data = payload.model_dump(exclude_unset=True)
    for k in ("levels", "higher_unit", "factor"):
        data.pop(k, None)
    old_name = tpl.name
    linked = db.query(Item).filter(Item.unit_template == old_name)
    new_name = data.get("name")
    if new_name:
        data["name"] = new_name = new_name.strip()
    if new_name and _norm_name(new_name) != _norm_name(old_name):
        if any(t.code != tpl.code and _norm_name(t.name) == _norm_name(new_name) for t in db.query(UnitTemplate).all()):
            raise HTTPException(400, "اسم قالب الوحدات مستخدم من قبل")
    base_after = (data.get("base_unit") or tpl.base_unit).strip()
    data.pop("base_unit", None)
    if _norm_name(base_after) != _norm_name(tpl.base_unit):
        n = linked.count()
        if n:
            raise HTTPException(409, f"لا يمكن تغيير الوحدة الأساسية: {n} صنف مرتبط بهذا القالب. غيّر وحدة الأصناف أولاً")

    fields = payload.model_fields_set
    replace = True
    if "levels" in fields:
        raw_levels = payload.levels or []
    elif "higher_unit" in fields or "factor" in fields:       # واجهة قديمة: مستوى واحد
        raw_levels = _legacy_levels(
            payload.higher_unit if "higher_unit" in fields else tpl.higher_unit,
            payload.factor if "factor" in fields else tpl.factor, base_after)
    else:                                                       # لا تغيير بالمستويات؛ نتحقق منها مع الأساسية الجديدة
        raw_levels = [UnitTemplateLevelIn(unit=l.unit_name, per_parent=float(l.per_parent)) for l in tpl.effective_levels]
        replace = False
    built = _build_levels(base_after, raw_levels)

    for k, v in data.items():
        setattr(tpl, k, v)
    tpl.base_unit = base_after
    if replace:
        new_levels = _apply_levels(tpl, built)
        db.flush()                    # يحذف القديمة قبل إدراج الجديدة (قيد التفرد على level_no)
        tpl.levels.extend(new_levels)
    if new_name and tpl.name != old_name:
        # الصنف يحفظ اسم القالب، فتغيير الاسم يجب أن ينعكس على الأصناف المرتبطة وإلا انقطع الارتباط
        linked.update({Item.unit_template: tpl.name}, synchronize_session=False)
    db.commit()
    db.refresh(tpl)
    return tpl


@unit_template_router.delete("/{code}", status_code=204)
def delete_unit_template(code: str, db: Session = Depends(get_db)):
    tpl = db.query(UnitTemplate).filter(UnitTemplate.code == code).first()
    if not tpl:
        raise HTTPException(404, "قالب الوحدة غير موجود")
    n = db.query(Item).filter(Item.unit_template == tpl.name).count()
    if n:
        raise HTTPException(409, f"لا يمكن حذف القالب: {n} صنف مرتبط به. غيّر قالب هذه الأصناف أولاً")
    db.delete(tpl)
    db.commit()
    return None


# ============================================================
# CATEGORIES
# ============================================================

@category_router.get("", response_model=list[CategoryOut])
def list_categories(db: Session = Depends(get_db)):
    return db.query(Category).order_by(Category.code.asc()).all()


CAT_PREFIX = "CAT-"
_CAT_CODE_RE = re.compile(r"^[A-Za-z0-9_\-.\u0600-\u06FF]+$")


def _last_cat_seq(db, extra=()):
    """أكبر رقم تسلسلي مستخدم في أكواد CAT-#### (من القاعدة + أكواد الملف)."""
    best = 0
    codes = [c for (c,) in db.query(Category.code).all()] + list(extra)
    for c in codes:
        m = re.match(r"^CAT-(\d+)$", str(c or ""))
        if m:
            best = max(best, int(m.group(1)))
    return best


def _fmt_cat_code(n):
    return f"{CAT_PREFIX}{n:04d}"


@category_router.post("", response_model=CategoryOut, status_code=201)
def create_category(payload: CategoryIn, db: Session = Depends(get_db)):
    data = payload.model_dump()
    code = (data.get("code") or "").strip()
    if not code:
        n = _last_cat_seq(db) + 1
        code = _fmt_cat_code(n)
        while db.query(Category).filter(Category.code == code).first():
            n += 1
            code = _fmt_cat_code(n)
    data["code"] = code
    if db.query(Category).filter(Category.code == code).first():
        raise HTTPException(400, "كود التصنيف موجود مسبقًا")
    if payload.parent_code and not db.query(Category).filter(Category.code == payload.parent_code).first():
        raise HTTPException(400, "التصنيف الرئيسي غير موجود")
    category = Category(**data)
    db.add(category)
    db.commit()
    db.refresh(category)
    return category


@category_router.post("/import")
def import_categories(payload: CategoryImportIn, db: Session = Depends(get_db)):
    """استيراد التصنيفات من Excel (الصفوف تُحلَّل بالواجهة). dry_run=true = معاينة بلا حفظ.
    المطابقة: بالكود ثم بالاسم. الرئيسي يُحدَّد بكوده أو اسمه (ويجوز أن يكون صفاً جديداً بالملف نفسه).
    لا يحذف شيئاً أبداً. mode=skip يتخطى الموجود، mode=update يحدّث الاسم/الإنجليزي/الرئيسي/الوصف/الحالة."""
    if len(payload.rows) > 2000:
        raise HTTPException(400, "الحد الأقصى 2000 صف في الاستيراد الواحد")
    existing = db.query(Category).all()
    by_code = {c.code: c for c in existing}
    by_name = {}
    for c in existing:
        by_name.setdefault(_norm_name(c.name_ar), c)
    items_cnt = dict(db.query(Item.category_code, func.count(Item.code)).filter(Item.category_code.isnot(None)).group_by(Item.category_code).all())

    taken = [r.code.strip() for r in payload.rows if (r.code or "").strip()]
    seq = _last_cat_seq(db, taken)
    seen_names, seen_codes, out, plan = {}, {}, {}, []

    def res(r, st, msg, code=None, name=None):
        out[r.row if r.row else id(r)] = {"row": r.row, "status": st, "code": code or ((r.code or "").strip() or None),
                                          "name": name if name is not None else " ".join((r.name_ar or "").split()),
                                          "message": msg, "linked": items_cnt.get(code or (r.code or "").strip(), 0)}

    for r in payload.rows:
        name = " ".join((r.name_ar or "").split())
        code = (r.code or "").strip()
        if not name and not code and not (r.parent or "").strip() and not (r.description or "").strip():
            continue
        if not name:
            res(r, "error", "اسم التصنيف مطلوب"); continue
        if len(name) > 200:
            res(r, "error", "اسم التصنيف أطول من 200 حرف"); continue
        if code and (len(code) > 30 or not _CAT_CODE_RE.match(code)):
            res(r, "error", "كود غير صالح (حتى 30 حرفاً، بلا مسافات أو رموز خاصة)"); continue
        if (r.name_en or "").strip() and len((r.name_en or "").strip()) > 200:
            res(r, "error", "الاسم الإنجليزي أطول من 200 حرف"); continue
        nk = _norm_name(name)
        if nk in seen_names:
            res(r, "error", f"الاسم مكرر في الملف (الصف {seen_names[nk]})"); continue
        if code and code in seen_codes:
            res(r, "error", f"الكود مكرر في الملف (الصف {seen_codes[code]})"); continue
        cur = by_code.get(code) if code else None
        if cur is None:
            by_n = by_name.get(nk)
            if by_n is not None and code and by_n.code != code:
                res(r, "error", f"الاسم مستخدم تحت الكود {by_n.code}"); continue
            cur = by_n
        seen_names[nk] = r.row
        if code:
            seen_codes[code] = r.row
        if cur is not None and cur.code in seen_codes and seen_codes[cur.code] != r.row and not code:
            res(r, "error", f"يطابق التصنيف {cur.code} المذكور في صف آخر"); continue
        if cur is not None:
            seen_codes.setdefault(cur.code, r.row)
        if cur is None:
            if not code:
                seq += 1
                code = _fmt_cat_code(seq)
                while code in by_code or code in seen_codes:
                    seq += 1
                    code = _fmt_cat_code(seq)
                seen_codes[code] = r.row
        else:
            code = cur.code
        plan.append({"r": r, "name": name, "code": code, "cur": cur, "skip": cur is not None and payload.mode == "skip"})

    # --- بناء خريطة الأسماء/الأكواد لتحليل «الرئيسي» (يشمل الصفوف الجديدة بالملف)
    file_by_code = {p["code"]: p for p in plan}
    file_by_name = {_norm_name(p["name"]): p for p in plan}

    def resolve_parent(ref):
        ref = (ref or "").strip()
        if not ref:
            return None, None
        if ref in file_by_code:
            return ref, None
        if ref in by_code:
            return ref, None
        k = _norm_name(ref)
        if k in file_by_name:
            return file_by_name[k]["code"], None
        if k in by_name:
            return by_name[k].code, None
        return None, f"التصنيف الرئيسي «{ref}» غير موجود (لا في النظام ولا في الملف)"

    for p in plan:
        p["parent"], p["perr"] = (None, None) if p["skip"] else resolve_parent(p["r"].parent)
        if p["parent"] == p["code"]:
            p["perr"] = "التصنيف لا يكون رئيسياً لنفسه"
        if p["perr"]:
            res(p["r"], "error", p["perr"], p["code"], p["name"]); p["bad"] = True

    # --- كشف الحلقات: الأب النهائي لكل تصنيف (الموجود يُستبدل بما بالملف إن كان سيُطبَّق)
    def final_parents():
        fp = {c.code: c.parent_code for c in existing}
        for p in plan:
            if not p.get("bad") and not p["skip"]:
                fp[p["code"]] = p["parent"]
        return fp
    changed = True
    while changed:
        changed = False
        fp = final_parents()
        for p in plan:
            if p.get("bad") or p["skip"]:
                continue
            seen, cur_code = {p["code"]}, fp.get(p["code"])
            while cur_code:
                if cur_code in seen:
                    res(p["r"], "error", "الرئيسي يسبب حلقة (التصنيف يصبح أصلاً لنفسه)", p["code"], p["name"])
                    p["bad"] = True; changed = True
                    break
                seen.add(cur_code)
                cur_code = fp.get(cur_code)
            if changed:
                break
    # صف رئيسيه بالملف خاطئ ← خطأ أيضاً (لا يُنشأ تحت أب لن يُنشأ)
    changed = True
    while changed:
        changed = False
        for p in plan:
            if p.get("bad") or p["skip"] or not p["parent"]:
                continue
            par = file_by_code.get(p["parent"])
            if par is not None and par.get("bad") and par["cur"] is None:
                res(p["r"], "error", f"التصنيف الرئيسي «{par['name']}» صفه به خطأ فلن يُنشأ", p["code"], p["name"])
                p["bad"] = True; changed = True

    for p in plan:
        if p.get("bad"):
            continue
        r, cur = p["r"], p["cur"]
        en = (r.name_en or "").strip() or None
        desc = (r.description or "").strip() or None
        if cur is None:
            pn = (file_by_code[p["parent"]]["name"] if p["parent"] in file_by_code else (by_code[p["parent"]].name_ar if p["parent"] in by_code else ""))
            res(r, "new", "تصنيف جديد" + (f" تحت «{pn}»" if p["parent"] else " (رئيسي)"), p["code"], p["name"])
            p["apply"] = "new"; continue
        if p["skip"]:
            res(r, "skip", "موجود مسبقاً — تُخطّي (اختر «تحديث الموجود» لتعديله)", p["code"], p["name"]); continue
        diffs = []
        if _norm_name(cur.name_ar) != _norm_name(p["name"]):
            diffs.append(f"الاسم: «{cur.name_ar}» ← «{p['name']}»")
        if (cur.name_en or None) != en and en is not None:
            diffs.append("الاسم الإنجليزي")
        if (cur.parent_code or None) != p["parent"]:
            diffs.append("التصنيف الرئيسي")
        if desc is not None and (cur.description or None) != desc:
            diffs.append("الوصف")
        if r.is_active is not None and bool(cur.is_active) != bool(r.is_active):
            diffs.append("الحالة")
        if diffs:
            res(r, "update", "تعديل: " + "، ".join(diffs), p["code"], p["name"]); p["apply"] = "update"
        else:
            res(r, "unchanged", "مطابق للموجود", p["code"], p["name"])

    rows_out = sorted(out.values(), key=lambda x: x["row"])
    summary = {k: sum(1 for x in rows_out if x["status"] == k) for k in ("new", "update", "unchanged", "skip", "error")}
    result = {"dry_run": payload.dry_run, "mode": payload.mode, "summary": summary, "rows": rows_out}
    if payload.dry_run:
        return result

    try:
        for p in plan:                                      # التحديثات أولاً
            if p.get("apply") == "update":
                cur, r = p["cur"], p["r"]
                cur.name_ar = p["name"]
                if (r.name_en or "").strip():
                    cur.name_en = r.name_en.strip()
                cur.parent_code = p["parent"]
                if (r.description or "").strip():
                    cur.description = r.description.strip()
                if r.is_active is not None:
                    cur.is_active = bool(r.is_active)
        pending = [p for p in plan if p.get("apply") == "new"]
        added = set(by_code)
        guard = 0
        while pending and guard < 20:
            guard += 1
            rest = []
            for p in pending:
                if p["parent"] and p["parent"] not in added:
                    rest.append(p); continue
                r = p["r"]
                db.add(Category(code=p["code"], name_ar=p["name"], name_en=(r.name_en or "").strip() or None,
                                parent_code=p["parent"], description=(r.description or "").strip() or None,
                                is_active=True if r.is_active is None else bool(r.is_active)))
                added.add(p["code"])
            db.flush()
            pending = rest
        db.commit()
    except Exception:
        db.rollback()
        raise
    return result


@category_router.put("/{code}", response_model=CategoryOut)
def update_category(code: str, payload: CategoryUpdate, db: Session = Depends(get_db)):
    category = db.query(Category).filter(Category.code == code).first()
    if not category:
        raise HTTPException(404, "التصنيف غير موجود")
    data = payload.model_dump(exclude_unset=True)
    if "name_ar" in data:
        data["name_ar"] = " ".join((data["name_ar"] or "").split())
        if not data["name_ar"]:
            raise HTTPException(400, "اسم التصنيف مطلوب")
    if "parent_code" in data:
        parent = (data["parent_code"] or "").strip() or None
        data["parent_code"] = parent
        if parent:
            if parent == code:
                raise HTTPException(400, "لا يمكن أن يكون التصنيف رئيسياً لنفسه")
            if not db.query(Category).filter(Category.code == parent).first():
                raise HTTPException(400, "التصنيف الرئيسي غير موجود")
            cur, hops = parent, 0                       # لا يُنقل تحت أحد فروعه (حلقة)
            while cur and hops < 100:
                row = db.query(Category.parent_code).filter(Category.code == cur).first()
                cur = row[0] if row else None
                hops += 1
                if cur == code:
                    raise HTTPException(400, "لا يمكن نقل التصنيف تحت أحد فروعه")
    for k, v in data.items():
        setattr(category, k, v)
    db.commit()
    db.refresh(category)
    return category


@category_router.delete("/{code}", status_code=204)
def delete_category(code: str, db: Session = Depends(get_db)):
    category = db.query(Category).filter(Category.code == code).first()
    if not category:
        raise HTTPException(404, "التصنيف غير موجود")
    if db.query(Item).filter(Item.category_code == code).first():
        raise HTTPException(400, "لا يمكن حذف تصنيف مرتبط بأصناف")
    if db.query(Category).filter(Category.parent_code == code).first():
        raise HTTPException(400, "لا يمكن حذف تصنيف له تصنيفات فرعية")
    db.delete(category)
    db.commit()
    return None


# ============================================================
# BRANDS
# ============================================================

@brand_router.get("", response_model=list[BrandOut])
def list_brands(db: Session = Depends(get_db)):
    return db.query(Brand).order_by(Brand.code.asc()).all()


@brand_router.post("", response_model=BrandOut, status_code=201)
def create_brand(payload: BrandIn, db: Session = Depends(get_db)):
    if db.query(Brand).filter(Brand.code == payload.code).first():
        raise HTTPException(400, "كود الماركة مستخدم من قبل")
    brand = Brand(**payload.model_dump())
    db.add(brand)
    db.commit()
    db.refresh(brand)
    return brand


@brand_router.put("/{code}", response_model=BrandOut)
def update_brand(code: str, payload: BrandUpdate, db: Session = Depends(get_db)):
    brand = db.query(Brand).filter(Brand.code == code).first()
    if not brand:
        raise HTTPException(404, "الماركة غير موجودة")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(brand, k, v)
    db.commit()
    db.refresh(brand)
    return brand


@brand_router.delete("/{code}", status_code=204)
def delete_brand(code: str, db: Session = Depends(get_db)):
    brand = db.query(Brand).filter(Brand.code == code).first()
    if not brand:
        raise HTTPException(404, "الماركة غير موجودة")
    if db.query(Item).filter(Item.brand_code == code).first():
        raise HTTPException(400, "لا يمكن حذف ماركة مرتبطة بأصناف")
    db.delete(brand)
    db.commit()
    return None


# ============================================================
# ITEMS
# ============================================================

def _set_unit_prices(db, item, prices):
    """يحفظ أسعار بيع الوحدات الأعلى للصنف (استبدال كامل). الوحدة الأدنى تبقى في item.price،
    والقيم الفارغة/الصفرية تُعتبر «غير محدد» فيُرجع النظام لسعر الوحدة الأدنى."""
    if prices is None:
        return
    clean = {}
    for k, v in prices.items():
        name = " ".join(str(k or "").split())
        try:
            val = float(v)
        except (TypeError, ValueError):
            continue
        if not name or len(name) > 60 or val <= 0 or name == (item.unit or ""):
            continue
        clean[name] = val
    cur = {u.unit_name: u for u in item.unit_prices}
    for n, u in list(cur.items()):
        if n not in clean:
            item.unit_prices.remove(u)             # delete-orphan
    for n, v in clean.items():
        if n in cur:
            cur[n].price = v
        else:
            item.unit_prices.append(ItemUnitPrice(unit_name=n, price=v))


def _require_sale_prices(db, tpl_name, price, unit_prices):
    """منتج جديد بقالب وحدات: سعر البيع إلزامي للوحدة الأساسية وللوحدة الأعلى في القالب."""
    if not tpl_name:
        return
    tpl = db.query(UnitTemplate).filter(UnitTemplate.name == tpl_name).first()
    if not tpl:
        return
    try:
        p = float(price or 0)
    except (TypeError, ValueError):
        p = 0
    if p <= 0:
        raise HTTPException(400, f"سعر البيع للوحدة الأساسية ({tpl.base_unit}) إلزامي — أدخل سعراً أكبر من صفر")
    levels = list(tpl.effective_levels or [])
    if levels:
        top = max(levels, key=lambda l: float(l.factor))
        want = " ".join(str(top.unit_name).split())
        got = 0.0
        for k, v in (unit_prices or {}).items():
            if " ".join(str(k or "").split()) == want:
                try:
                    got = float(v)
                except (TypeError, ValueError):
                    got = 0.0
        if got <= 0:
            raise HTTPException(400, f"سعر البيع للوحدة الأعلى ({top.unit_name}) إلزامي — أدخل سعراً أكبر من صفر")


@router.get("", response_model=list[ItemOut])
def list_items(db: Session = Depends(get_db)):
    return db.query(Item).filter(Item.is_active == True, Item.is_free_text == False).all()  # noqa: E712


def _next_item_code(db: Session) -> str:
    """التالي في تسلسل SKU-NNNN (أكبر رقم موجود + 1، بحد أدنى SKU-1001)."""
    import re as _re
    mx, width = 1000, 4
    for (c,) in db.query(Item.code).filter(Item.code.like("SKU-%")).all():
        m = _re.fullmatch(r"SKU-(\d+)", c or "")
        if m:
            mx = max(mx, int(m.group(1))); width = max(width, len(m.group(1)))
    return "SKU-" + str(mx + 1).zfill(width)


@router.get("/next-code")
def next_item_code(db: Session = Depends(get_db)):
    return {"code": _next_item_code(db)}


@router.post("", response_model=ItemOut, status_code=201)
def create_item(payload: ItemIn, db: Session = Depends(get_db)):
    if not (payload.code or "").strip():
        payload.code = _next_item_code(db)
    payload.code = payload.code.strip()
    if db.query(Item).filter(Item.code == payload.code).first():
        raise HTTPException(400, "كود الصنف مستخدم من قبل")

    if payload.category_code and not db.query(Category).filter(Category.code == payload.category_code).first():
        raise HTTPException(404, "التصنيف غير موجود")
    if payload.brand_code and not db.query(Brand).filter(Brand.code == payload.brand_code).first():
        raise HTTPException(404, "الماركة غير موجودة")
    if payload.supplier_code and not db.query(Supplier).filter(Supplier.code == payload.supplier_code).first():
        raise HTTPException(404, "المورد غير موجود")

    unit_template = _resolve_item_template(db, payload.unit, payload.unit_template)
    cashier_code = _norm_cashier(db, payload.cashier_code)
    opening_qty = float(payload.opening_qty or 0)
    default_cost = float(payload.default_cost or 0)
    _require_sale_prices(db, unit_template, payload.price, payload.unit_sale_prices)

    item = Item(
        code=payload.code,
        name=payload.name,
        name_en=payload.name_en,
        description=payload.description,
        barcode=payload.barcode,
        cashier_code=cashier_code,
        category_code=payload.category_code,
        brand_code=payload.brand_code,
        supplier_code=payload.supplier_code,
        supplier_item_code=payload.supplier_item_code,
        status=payload.status or "active",
        default_warehouse_id=payload.default_warehouse_id,
        default_location_id=payload.default_location_id,
        unit=payload.unit,
        unit_template=unit_template,
        default_cost=default_cost,
        price=float(payload.price or 0),
        qty=opening_qty,
        avg_cost=default_cost,
        reorder_level=float(payload.reorder_level or 0),
    )
    _set_unit_prices(db, item, payload.unit_sale_prices)
    db.add(item)
    db.flush()  # نحتاج item.id فوراً لإنشاء حركة المخزون الافتتاحية قبل الـ commit النهائي

    if opening_qty > 0:
        try:
            create_opening_receipt(db, item, opening_qty, default_cost,
                                   payload.default_warehouse_id, payload.default_location_id)
        except HTTPException:
            db.rollback()
            raise

        if payload.default_warehouse_id:
            db.add(WarehouseStock(
                item_id=item.id, warehouse_id=payload.default_warehouse_id,
                location_id=payload.default_location_id, quantity=opening_qty, avg_cost=default_cost,
            ))

    db.commit()
    db.refresh(item)
    return item



_CASHIER_RE = re.compile(r"^[0-9A-Za-z\u0621-\u064A_\-]{1,30}$")


def _norm_cashier(db, raw, exclude_item_id=None, batch_seen=None):
    """يطبّع كود الكاشير ويتحقق منه: اختياري، حروف وأرقام (و - _) حتى 30 خانة،
    غير حساس لحالة الأحرف، لا يتكرر في صنف آخر ولا يطابق باركود أي صنف آخر."""
    v = (raw or "").strip()
    if not v:
        return None
    if not _CASHIER_RE.match(v):
        raise HTTPException(400, "كود الكاشير: حروف وأرقام فقط (ويُسمح بـ - و _) وبحد أقصى 30 خانة بلا مسافات")
    low = v.lower()
    if batch_seen is not None and low in batch_seen:
        raise HTTPException(400, f"كود الكاشير «{v}» مكرر داخل الملف")
    q = db.query(Item.code).filter(func.lower(Item.cashier_code) == low)
    q2 = db.query(Item.code).filter(func.lower(Item.barcode) == low)
    if exclude_item_id is not None:
        q, q2 = q.filter(Item.id != exclude_item_id), q2.filter(Item.id != exclude_item_id)
    hit = q.first()
    if hit:
        raise HTTPException(400, f"كود الكاشير «{v}» مستخدم للصنف {hit[0]}")
    hit = q2.first()
    if hit:
        raise HTTPException(400, f"كود الكاشير «{v}» يطابق باركود الصنف {hit[0]}")
    if batch_seen is not None:
        batch_seen.add(low)
    return v


def _resolve_location(db, warehouse_id, location_id):
    """موقع التخزين الفعلي للصنف المستورد: المحدَّد، وإلا أول موقع للمستودع (الموقع إلزامي في أرصدة المستودع)."""
    if not warehouse_id or location_id:
        return location_id
    from app.models.location import WarehouseLocation
    loc = db.query(WarehouseLocation).filter(WarehouseLocation.warehouse_id == warehouse_id).order_by(WarehouseLocation.id).first()
    return loc.id if loc else None


class ItemImportBatch(BaseModel):
    source_name: Optional[str] = None
    items: List[ItemIn] = Field(default_factory=list, max_length=3000)


@router.post("/import-batch")
def import_items_batch(body: ItemImportBatch, db: Session = Depends(get_db)):
    """استيراد أصناف دفعة واحدة: الصنف غير الصحيح يُرفض وحده، والأرصدة الافتتاحية للباقي تُرحَّل
    في **قيد محاسبي واحد مجمّع** (مدين المخزون / دائن أرصدة افتتاحية) بدل قيد لكل صنف."""
    prepared, failed, seen = [], [], set()
    seen_cashier = set()
    # أداء: كل الفحوص المرجعية تُحمَّل مرة واحدة بدل استعلام لكل صنف (الاتصال بقاعدة بعيدة يجعل كل استعلام مكلفاً)
    codes_db = {c for (c,) in db.query(Item.code).all()}
    cats_db = {c for (c,) in db.query(Category.code).all()}
    brands_db = {c for (c,) in db.query(Brand.code).all()}
    sups_db = {c for (c,) in db.query(Supplier.code).all()} if any(x.supplier_code for x in body.items) else set()
    tpl_memo: dict = {}
    for idx, payload in enumerate(body.items):
        try:
            if payload.code in seen or payload.code in codes_db:
                raise HTTPException(400, "كود الصنف مستخدم من قبل")
            if payload.category_code and payload.category_code not in cats_db:
                raise HTTPException(404, "التصنيف غير موجود")
            if payload.brand_code and payload.brand_code not in brands_db:
                raise HTTPException(404, "الماركة غير موجودة")
            if payload.supplier_code and payload.supplier_code not in sups_db:
                raise HTTPException(404, "المورد غير موجود")
            tk = (payload.unit, payload.unit_template)
            if tk not in tpl_memo:
                try:
                    tpl_memo[tk] = _resolve_item_template(db, payload.unit, payload.unit_template)
                except HTTPException as e:
                    tpl_memo[tk] = e
            if isinstance(tpl_memo[tk], HTTPException):
                raise tpl_memo[tk]
            unit_template = tpl_memo[tk]
            cashier_code = _norm_cashier(db, payload.cashier_code, batch_seen=seen_cashier)
        except HTTPException as e:
            failed.append({"index": idx, "code": payload.code, "reason": str(e.detail)})
            continue
        opening_qty = float(payload.opening_qty or 0)
        default_cost = float(payload.default_cost or 0)
        item = Item(
            code=payload.code, name=payload.name, name_en=payload.name_en, description=payload.description,
            barcode=payload.barcode, cashier_code=cashier_code, category_code=payload.category_code, brand_code=payload.brand_code,
            supplier_code=payload.supplier_code, supplier_item_code=payload.supplier_item_code,
            status=payload.status or "active", default_warehouse_id=payload.default_warehouse_id,
            default_location_id=payload.default_location_id, unit=payload.unit, unit_template=unit_template,
            default_cost=default_cost, price=float(payload.price or 0), qty=opening_qty, avg_cost=default_cost,
            reorder_level=float(payload.reorder_level or 0),
        )
        _set_unit_prices(db, item, payload.unit_sale_prices)
        seen.add(payload.code)
        prepared.append((item, payload, opening_qty, default_cost))

    batch = None
    created_codes = [it.code for it, *_r in prepared]      # قبل commit: بعده تنتهي صلاحية الكائنات ويُعاد تحميل كل صنف
    if prepared:
        try:
            for item, *_rest in prepared:
                db.add(item)
            db.flush()
            loc_memo: dict = {}
            locs = {}
            for _it, pl, _q, _c in prepared:
                lk = (pl.default_warehouse_id, pl.default_location_id)
                if lk not in loc_memo:
                    loc_memo[lk] = _resolve_location(db, *lk)
                locs[id(pl)] = loc_memo[lk]
            rows = [(it, q, c, pl.default_warehouse_id, locs[id(pl)]) for it, pl, q, c in prepared if q > 0]
            if rows:
                batch = create_opening_batch(db, rows, (body.source_name or "ملف Excel")[:60])
                for it, pl, q, c in prepared:
                    if q > 0 and pl.default_warehouse_id and locs[id(pl)]:
                        db.add(WarehouseStock(item_id=it.id, warehouse_id=pl.default_warehouse_id,
                                              location_id=locs[id(pl)], quantity=q, avg_cost=c))
            db.commit()
        except HTTPException:
            db.rollback()
            raise
        except Exception:
            db.rollback()
            raise
    return {
        "created": created_codes,
        "failed": failed,
        "opening": batch,
    }


@router.put("/{code}", response_model=ItemOut)
def update_item(code: str, payload: ItemUpdate, db: Session = Depends(get_db)):
    item = db.query(Item).filter(Item.code == code).first()
    if not item:
        raise HTTPException(404, "الصنف غير موجود")

    data = payload.model_dump(exclude_unset=True)
    new_code = data.pop("code", None)
    unit_prices = data.pop("unit_sale_prices", None)

    if "category_code" in data and data["category_code"] and not db.query(Category).filter(Category.code == data["category_code"]).first():
        raise HTTPException(404, "التصنيف غير موجود")
    if "brand_code" in data and data["brand_code"] and not db.query(Brand).filter(Brand.code == data["brand_code"]).first():
        raise HTTPException(404, "الماركة غير موجودة")
    if "supplier_code" in data and data["supplier_code"] and not db.query(Supplier).filter(Supplier.code == data["supplier_code"]).first():
        raise HTTPException(404, "المورد غير موجود")

    if "cashier_code" in data:
        data["cashier_code"] = _norm_cashier(db, data["cashier_code"], exclude_item_id=item.id)

    if "unit" in data or "unit_template" in data:
        eff_unit = data["unit"] if "unit" in data else item.unit
        eff_tpl = data["unit_template"] if "unit_template" in data else item.unit_template
        data["unit_template"] = _resolve_item_template(db, eff_unit, eff_tpl)

    for k, v in data.items():
        setattr(item, k, v)
    if unit_prices is not None:
        _set_unit_prices(db, item, unit_prices)

    if new_code and new_code != code:
        if db.query(Item).filter(Item.code == new_code).first():
            raise HTTPException(400, "كود الصنف الجديد مستخدم من قبل")
        # حركات المخزون (StockMove) مرتبطة بالصنف عبر item_id الثابت وليس
        # بالكود، فتغيير الكود هنا يكفي ولا حاجة لتحديث أي حركات مخزون
        item.code = new_code

    db.commit()
    db.refresh(item)
    return item


@router.get("/{code}/delete-preview")
def delete_item_preview(code: str, db: Session = Depends(get_db)):
    """معاينة الحذف: هل يمكن حذف الصنف؟ وما الذي سيُحذف معه (إذن الإضافة وقيده...)؟"""
    item = db.query(Item).filter(Item.code == code).first()
    if not item:
        raise HTTPException(404, "الصنف غير موجود")
    return delete_plan(db, item)


@router.get("/opening-orphans")
def opening_orphans(db: Session = Depends(get_db)):
    """أذون رصيد افتتاحي بلا أصناف وقيود افتتاحية بلا إذن (بقايا حذف منتجات قديم)."""
    return find_opening_orphans(db)


@router.post("/opening-orphans/cleanup")
def opening_orphans_cleanup(db: Session = Depends(get_db)):
    return cleanup_opening_orphans(db)


@router.get("/opening-receipts/{grn_number}/delete-preview")
def opening_receipt_delete_preview(grn_number: str, db: Session = Depends(get_db)):
    return opening_receipt_plan(db, grn_number)


@router.delete("/opening-receipts/{grn_number}")
def delete_opening_receipt_endpoint(grn_number: str, confirm: bool = Query(False), db: Session = Depends(get_db)):
    """حذف إذن رصيد افتتاحي (مثلاً للتراجع عن استيراد) مع كل أصنافه وقيدها، كله أو لا شيء."""
    return delete_opening_receipt(db, grn_number, confirm=confirm)


@router.delete("/{code}", status_code=204)
def delete_item(code: str, confirm: bool = Query(False), db: Session = Depends(get_db)):
    """حذف صنف. الصنف الذي رصيده الافتتاحي وحده يُحذف بعد التأكيد (confirm=true) مع إذن
    الإضافة المنشأ من النظام وقيده. أي صنف عليه عمليات شراء/بيع لا يُحذف أبداً."""
    item = db.query(Item).filter(Item.code == code).first()
    if not item:
        raise HTTPException(404, "الصنف غير موجود")
    delete_item_with_opening(db, item, confirm=confirm)
    return None


# ============================================================
# كارت الصنف (Stock Card): كل حركات الصنف بترتيب زمني مع الرصيد الجاري
# ============================================================
_CARD_DOC_TYPES = {
    "GRN": "إذن استلام", "SINV": "فاتورة بيع", "DN": "إذن تسليم",
    "SRT": "مرتجع مبيعات", "PRT": "مرتجع مشتريات",
}


def _card_doc_no(reference: str) -> str:
    """يوحّد رقم المستند من المرجع (مثل GRN-GRN-000020 ← GRN-000020)."""
    ref = (reference or "").strip()
    for pfx in ("GRN-", "SINV-", "DN-", "SRT-", "PRT-"):
        while ref.startswith(pfx + pfx):
            ref = ref[len(pfx):]
    return ref.replace("-CANCEL", "")


def _card_category(move_type: str, qty: float) -> str:
    """in = إضافة، out = صرف، count = جرد/تسوية (إضافة أو خصم)."""
    t = move_type or ""
    if "جرد" in t or "تسوية" in t:
        return "count"
    return "in" if qty >= 0 else "out"


@router.get("/{code}/card")
def item_stock_card(code: str, db: Session = Depends(get_db)):
    """كارت الصنف: كل الحركات (استلام، رصيد افتتاحي، بيع، تسليم، مرتجعات، جرد/تسوية)
    من الأقدم للأحدث مع الرصيد بعد كل حركة، ومطابقة الرصيد الأخير برصيد الصنف الحالي."""
    item = db.query(Item).filter(Item.code == code).first()
    if not item:
        raise HTTPException(404, "الصنف غير موجود")
    moves = (db.query(StockMove).filter(StockMove.item_id == item.id)
             .order_by(StockMove.move_date.asc(), StockMove.id.asc()).all())
    wh = {w.id: f"{w.code} — {w.name}" for w in db.query(Warehouse).all()}
    grn_nums = {_card_doc_no(m.reference) for m in moves if (m.reference or "").startswith("GRN-")}
    inv_by_grn = {}
    if grn_nums:
        for inv in db.query(PurchaseInvoice).filter(PurchaseInvoice.grn_number.in_(grn_nums),
                                                    PurchaseInvoice.status != "cancelled").all():
            inv_by_grn[inv.grn_number] = inv.inv_number
    rows, t_in, t_out, t_cnt_in, t_cnt_out = [], 0.0, 0.0, 0.0, 0.0
    for m in moves:
        q = float(m.qty or 0)
        cat = _card_category(m.move_type, q)
        doc = _card_doc_no(m.reference)
        pfx = next((k for k in _CARD_DOC_TYPES if (m.reference or "").startswith(k + "-")), "")
        if cat == "count":
            t_cnt_in += max(q, 0); t_cnt_out += max(-q, 0)
        elif q >= 0:
            t_in += q
        else:
            t_out += -q
        rows.append({
            "id": m.id, "date": str(m.move_date), "type": m.move_type, "category": cat,
            "doc_no": doc, "doc_kind": _CARD_DOC_TYPES.get(pfx, ""),
            "invoice_no": inv_by_grn.get(doc) if pfx == "GRN" else None,
            "warehouse": wh.get(m.warehouse_id, ""),
            "qty_in": q if q > 0 else 0.0, "qty_out": -q if q < 0 else 0.0,
            "unit_cost": float(m.unit_cost or 0), "value": round(abs(q) * float(m.unit_cost or 0), 2),
            "balance_after": float(m.balance_after or 0),
        })
    last_balance = rows[-1]["balance_after"] if rows else 0.0
    current = float(item.qty or 0)
    return {
        "item": {"code": item.code, "name": item.name, "qty": current, "avg_cost": float(item.avg_cost or 0)},
        "totals": {"in": t_in, "out": t_out, "count_in": t_cnt_in, "count_out": t_cnt_out, "moves": len(rows)},
        "reconciled": abs(last_balance - current) <= 0.0001,
        "last_balance": last_balance,
        "rows": rows,
    }


_SALE_MOVES = ("بيع", "تسليم بضاعة")


class ItemImageIn(BaseModel):
    data_url: Optional[str] = None      # None/"" = حذف الصورة


@router.put("/{code}/image")
def set_item_image(code: str, payload: ItemImageIn, db: Session = Depends(get_db)):
    item = db.query(Item).filter(Item.code == code).first()
    if not item:
        raise HTTPException(404, "الصنف غير موجود")
    d = (payload.data_url or "").strip()
    if d:
        if not re.match(r"^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$", d):
            raise HTTPException(400, "صيغة الصورة غير مدعومة (JPG أو PNG أو WEBP فقط)")
        if len(d) > 700_000:
            raise HTTPException(400, "حجم الصورة كبير — صغّرها قبل الرفع")
    item.image_data = d or None
    db.commit()
    return {"ok": True, "has_image": bool(d)}


@router.get("/{code}/overview")
def item_overview(code: str, db: Session = Depends(get_db)):
    """لوحة معلومات المنتج: المتاح، المباع، مبيعات آخر 30 يوماً، أيام التغطية، الهامش، المستودعات،
    ومؤشرات جاهزة للقراءة السريعة. سجل الحركات الكامل برصيد جارٍ في /{code}/card."""
    from datetime import timedelta
    from app.models.models import SalesInvoice, SalesInvoiceLine
    item = db.query(Item).filter(Item.code == code).first()
    if not item:
        raise HTTPException(404, "الصنف غير موجود")
    today = date_type.today()
    since = today - timedelta(days=29)
    moves = db.query(StockMove).filter(StockMove.item_id == item.id).order_by(StockMove.move_date.asc(), StockMove.id.asc()).all()
    sold_total = sold30 = returns_total = 0.0
    daily = {(since + timedelta(days=i)).isoformat(): 0.0 for i in range(30)}
    last_sale = last_purchase = None
    last_purchase_cost = None
    received_total = 0.0
    for m in moves:
        q = float(m.qty or 0)
        t = m.move_type or ""
        if t in _SALE_MOVES and q < 0:
            sold_total += -q
            last_sale = m.move_date
            if m.move_date >= since:
                sold30 += -q
                daily[m.move_date.isoformat()] = daily.get(m.move_date.isoformat(), 0.0) + (-q)
        elif t == "مرتجع مبيعات" and q > 0:
            returns_total += q
            if m.move_date >= since:
                sold30 -= q
                daily[m.move_date.isoformat()] = daily.get(m.move_date.isoformat(), 0.0) - q
        elif t.startswith("استلام مشتريات") and q > 0:
            received_total += q
            last_purchase, last_purchase_cost = m.move_date, float(m.unit_cost or 0)
    sold_net = max(sold_total - returns_total, 0.0)
    sold30 = max(sold30, 0.0)
    rev30 = db.query(func.coalesce(func.sum(SalesInvoiceLine.qty * SalesInvoiceLine.unit_price), 0)).join(
        SalesInvoice, SalesInvoice.inv_number == SalesInvoiceLine.inv_number).filter(
        SalesInvoiceLine.item_id == item.id, SalesInvoice.status != "cancelled", SalesInvoice.inv_date >= since).scalar()
    rev30 = round(float(rev30 or 0), 2)
    qty = float(item.qty or 0)
    avg = float(item.avg_cost or 0)
    price = float(item.price or 0)
    reorder = float(item.reorder_level or 0)
    per_day = sold30 / 30.0
    cover = round(qty / per_day, 1) if per_day > 0 and qty > 0 else None
    margin = round((price - avg) / price * 100, 1) if price > 0 and avg > 0 else None
    # مؤشرات (kind: good|warn|bad|info)
    ind = []
    if qty < 0:
        ind.append({"kind": "bad", "label": "رصيد سالب", "hint": "راجع حركات الصنف — قد يكون بيعٌ تم قبل التوريد."})
    elif qty == 0:
        ind.append({"kind": "bad", "label": "نفد من المخزون", "hint": "الكمية المتاحة صفر."})
    elif reorder > 0 and qty <= reorder:
        ind.append({"kind": "warn", "label": "تحت حد إعادة الطلب", "hint": f"المتاح {qty:g} وحد الطلب {reorder:g}."})
    else:
        ind.append({"kind": "good", "label": "مخزون كافٍ", "hint": ""})
    if cover is not None:
        ind.append({"kind": "bad" if cover < 7 else "warn" if cover < 15 else "good", "label": f"يكفي {cover:g} يوماً",
                    "hint": "بمعدل بيع آخر 30 يوماً."})
    if sold30 == 0 and qty > 0:
        idle = (today - last_sale).days if last_sale else None
        ind.append({"kind": "warn", "label": "راكد — لا مبيعات 30 يوماً" if idle is None or idle > 30 else "بلا مبيعات 30 يوماً",
                    "hint": f"آخر بيع قبل {idle} يوماً." if idle is not None else "لم يُبَع من قبل."})
    if margin is not None:
        ind.append({"kind": "bad" if margin < 0 else "warn" if margin < 10 else "good", "label": f"هامش الربح {margin:g}%",
                    "hint": "من سعر البيع ومتوسط التكلفة."})
    elif price > 0 and avg == 0:
        ind.append({"kind": "warn", "label": "بلا تكلفة", "hint": "متوسط التكلفة صفر — لا يمكن حساب الهامش."})
    wh = {w.id: f"{w.code} — {w.name}" for w in db.query(Warehouse).all()}
    stocks = [{"warehouse": wh.get(ws.warehouse_id, str(ws.warehouse_id)), "qty": float(ws.quantity or 0)}
              for ws in db.query(WarehouseStock).filter(WarehouseStock.item_id == item.id).all() if float(ws.quantity or 0) != 0]
    wh_total = round(sum(s["qty"] for s in stocks), 4)
    cat = db.query(Category).filter(Category.code == item.category_code).first() if item.category_code else None
    brand = db.query(Brand).filter(Brand.code == item.brand_code).first() if item.brand_code else None
    sup = db.query(Supplier).filter(Supplier.code == item.supplier_code).first() if item.supplier_code else None
    return {
        "code": item.code, "name": item.name, "name_en": item.name_en, "unit": item.unit, "unit_template": item.unit_template,
        "status": item.status, "barcode": item.barcode, "cashier_code": item.cashier_code, "description": item.description,
        "category": cat.name_ar if cat else None, "brand": brand.name_ar if brand else None,
        "supplier": f"{sup.code} — {sup.name}" if sup else None, "supplier_item_code": item.supplier_item_code,
        "image": item.image_data,
        "qty": qty, "stock_value": round(qty * avg, 2), "avg_cost": avg, "price": price, "default_cost": float(item.default_cost or 0),
        "unit_sale_prices": item.unit_sale_prices, "reorder_level": reorder, "margin_pct": margin,
        "last_purchase_cost": last_purchase_cost, "last_purchase_date": str(last_purchase) if last_purchase else None,
        "last_sale_date": str(last_sale) if last_sale else None,
        "sold_total": round(sold_net, 4), "received_total": round(received_total, 4),
        "sold_30": round(sold30, 4), "revenue_30": rev30, "per_day_30": round(per_day, 3), "cover_days": cover,
        "daily_30": [{"date": d, "qty": round(v, 4)} for d, v in daily.items()],
        "warehouses": stocks, "warehouses_total": wh_total, "warehouses_match": abs(wh_total - qty) <= 0.0001,
        "indicators": ind,
    }


# ============================================================
# STOCK MOVES
# ============================================================

@stock_router.get("", response_model=list[StockMoveOut])
def list_stock_moves(item_code: str = None, db: Session = Depends(get_db)):
    q = db.query(StockMove).order_by(StockMove.move_date.desc(), StockMove.id.desc())
    if item_code:
        item = db.query(Item).filter(Item.code == item_code).first()
        if not item:
            return []
        q = q.filter(StockMove.item_id == item.id)
    return q.all()


# ============================================================
# SUPPLIERS
# ============================================================

DEFAULT_SUPPLIER_ACCOUNT = "2111"  # موردون - نشاط الشركة الأساسي


def _validate_supplier_account(db: Session, account_code: str) -> str:
    """يتأكد أن الحساب المحاسبي المختار للمورد فرع فعلي من حساب الموردين
    الرئيسي (211) — أسوة بمنطق Default Payable Account بأودو/ساب،
    ويمنع ربط المورد بأي حساب آخر بالخطأ (نقدية، مصروفات...)."""
    acc = db.query(Account).filter(Account.code == account_code).first()
    if not acc:
        raise HTTPException(400, "الحساب المحاسبي المحدد للمورد غير موجود")
    cursor, seen = acc, set()
    while cursor:
        if cursor.code == "211":
            return account_code
        if cursor.code in seen:
            break
        seen.add(cursor.code)
        cursor = db.query(Account).filter(Account.code == cursor.parent_code).first() if cursor.parent_code else None
    raise HTTPException(400, "يجب أن يكون حساب المورد فرعاً من حساب الموردين (211) بدليل الحسابات")


def calc_payable(db: Session, supplier_code: str) -> float:
    invoiced = db.query(func.coalesce(func.sum(PurchaseInvoice.total), 0)).filter(
        PurchaseInvoice.supplier_code == supplier_code,
        PurchaseInvoice.status != "cancelled",
    ).scalar()
    returned = db.query(func.coalesce(func.sum(PurchaseReturn.total), 0)).filter(
        PurchaseReturn.supplier_code == supplier_code,
        PurchaseReturn.status != "cancelled",
    ).scalar()
    paid = db.query(func.coalesce(func.sum(SupplierPayment.amount), 0)).filter(
        SupplierPayment.supplier_code == supplier_code,
        SupplierPayment.status != "cancelled",
    ).scalar()
    opening = db.query(Supplier.opening_balance).filter(Supplier.code == supplier_code).scalar()
    return float(opening or 0) + float(invoiced or 0) - float(returned or 0) - float(paid or 0)



_SUP_EXTRA = ["supplier_type", "trade_name", "first_name", "last_name", "mobile", "vat_no", "commercial_register",
              "currency", "building_no", "street", "additional_no", "district", "city", "postal_code", "added_by",
              "contacts", "contracts"]


def _supplier_out(db, s):
    d = dict(code=s.code, name=s.name, phone=s.phone, email=s.email, notes=s.notes,
             account_code=s.account_code, payment_terms_days=s.payment_terms_days or 0,
             payable_balance=calc_payable(db, s.code),
             opening_balance=float(s.opening_balance or 0),
             opening_date=s.opening_date.isoformat() if s.opening_date else None)
    for k in _SUP_EXTRA:
        d[k] = getattr(s, k, None)
    return SupplierOut(**d)


def _parse_date(v):
    if not v:
        return None
    try:
        return date_type.fromisoformat(str(v)[:10])
    except ValueError:
        raise HTTPException(400, "تاريخ الرصيد الافتتاحي غير صالح (الصيغة المطلوبة YYYY-MM-DD)")


def _sync_supplier_opening(db, s):
    """قيد الرصيد الافتتاحي للمورد: دائن حساب المورد / مدين «أرصدة افتتاحية».
    قيد واحد لكل مورد يُحدَّث عند تغيير الرصيد ويُلغى إذا صار الرصيد صفراً — فلا يتكرر عند إعادة الاستيراد."""
    from app.models.models import JournalEntry, JournalEntryLine
    amt = round(float(s.opening_balance or 0), 2)
    entry = db.query(JournalEntry).filter(JournalEntry.id == s.opening_entry_id).first() if s.opening_entry_id else None
    if amt == 0:
        if entry:
            db.query(JournalEntryLine).filter(JournalEntryLine.entry_id == entry.id).delete(synchronize_session=False)
            db.delete(entry)
            s.opening_entry_id = None
        return
    eq_code = get_default_account(db, "opening_equity")
    if not db.query(Account).filter(Account.code == eq_code).first():
        raise HTTPException(400, f"حساب «أرصدة افتتاحية» ({eq_code}) غير موجود بدليل الحسابات — لا يمكن ترحيل الرصيد الافتتاحي للمورد")
    a = abs(amt)
    credit_sup = amt > 0   # رصيد دائن = مستحق للمورد
    if not entry:
        entry = JournalEntry(entry_date=s.opening_date or date_type.today(), source_type="opening_supplier",
                             source_ref=s.code, status="posted", total_amount=a,
                             description=f"رصيد افتتاحي — مورد {s.code} {s.name}")
        db.add(entry)
        db.flush()
        s.opening_entry_id = entry.id
    else:
        entry.entry_date = s.opening_date or entry.entry_date
        entry.total_amount = a
        entry.description = f"رصيد افتتاحي — مورد {s.code} {s.name}"
        entry.source_ref = s.code
        db.query(JournalEntryLine).filter(JournalEntryLine.entry_id == entry.id).delete(synchronize_session=False)
    db.add(JournalEntryLine(entry_id=entry.id, line_no=1, account_code=s.account_code,
                            debit=0 if credit_sup else a, credit=a if credit_sup else 0,
                            line_description=f"رصيد افتتاحي — {s.name}"))
    db.add(JournalEntryLine(entry_id=entry.id, line_no=2, account_code=eq_code,
                            debit=a if credit_sup else 0, credit=0 if credit_sup else a,
                            line_description=f"أرصدة افتتاحية — مورد {s.code}"))


@supplier_router.get("", response_model=list[SupplierOut])
def list_suppliers(db: Session = Depends(get_db)):
    suppliers = db.query(Supplier).filter(Supplier.is_active == True).all()  # noqa: E712
    return [_supplier_out(db, s) for s in suppliers]


@supplier_router.post("", response_model=SupplierOut, status_code=201)
def create_supplier(payload: SupplierIn, db: Session = Depends(get_db)):
    if db.query(Supplier).filter(Supplier.code == payload.code).first():
        raise HTTPException(400, "كود المورد مستخدم من قبل")
    data = payload.model_dump()
    data["account_code"] = _validate_supplier_account(db, data.get("account_code") or get_default_account(db, "payable", DEFAULT_SUPPLIER_ACCOUNT))
    data["opening_date"] = _parse_date(data.get("opening_date"))
    data["opening_balance"] = round(float(data.get("opening_balance") or 0), 2)
    s = Supplier(**data)
    db.add(s)
    db.flush()
    _sync_supplier_opening(db, s)
    db.commit()
    db.refresh(s)
    return _supplier_out(db, s)


@supplier_router.put("/{code}", response_model=SupplierOut)
def update_supplier(code: str, payload: SupplierUpdate, db: Session = Depends(get_db)):
    s = db.query(Supplier).filter(Supplier.code == code).first()
    if not s:
        raise HTTPException(404, "المورد غير موجود")

    data = payload.model_dump(exclude_unset=True)
    new_code = data.pop("code", None)
    if "account_code" in data:
        data["account_code"] = _validate_supplier_account(db, data.get("account_code") or get_default_account(db, "payable", DEFAULT_SUPPLIER_ACCOUNT))

    if "opening_date" in data:
        data["opening_date"] = _parse_date(data["opening_date"])
    if "opening_balance" in data:
        data["opening_balance"] = round(float(data["opening_balance"] or 0), 2)
    acct_changed = "account_code" in data and data["account_code"] != s.account_code
    for k, v in data.items():
        setattr(s, k, v)

    if new_code and new_code != code:
        if db.query(Supplier).filter(Supplier.code == new_code).first():
            raise HTTPException(400, "الكود الجديد مستخدم من قبل")
        s.code = new_code

    if any(k in data for k in ("opening_balance", "opening_date", "name")) or acct_changed or (new_code and new_code != code):
        _sync_supplier_opening(db, s)

    db.commit()
    db.refresh(s)
    return _supplier_out(db, s)


@supplier_router.get("/{code}/statement")
def get_supplier_statement(code: str, db: Session = Depends(get_db)):
    """كشف حساب المورد — دفتر أستاذ مساعد (Subsidiary Ledger) مبني على
    فلترة المستندات المرتبطة بكود المورد (فواتير مشتريات مرحّلة +
    مرتجعات)، بدل إنشاء حساب مستقل بدليل الحسابات لكل مورد."""
    supplier = db.query(Supplier).filter(Supplier.code == code).first()
    if not supplier:
        raise HTTPException(status_code=404, detail="المورد غير موجود")

    movements = []

    invoices = (
        db.query(PurchaseInvoice)
        .filter(PurchaseInvoice.supplier_code == code, PurchaseInvoice.status == "posted")
        .all()
    )
    for inv in invoices:
        desc = f"فاتورة مشتريات {inv.inv_number}"
        if inv.supplier_inv_number:
            desc += f" (فاتورة المورد: {inv.supplier_inv_number})"
        movements.append({
            "date": inv.inv_date, "doc_type": "purchase_invoice", "doc_number": inv.inv_number,
            "description": desc, "debit": 0.0, "credit": float(inv.total or 0),
            "journal_entry_id": inv.journal_entry_id,
        })

    returns = db.query(PurchaseReturn).filter(
        PurchaseReturn.supplier_code == code, PurchaseReturn.status != "cancelled"
    ).all()
    for rt in returns:
        movements.append({
            "date": rt.rt_date, "doc_type": "purchase_return", "doc_number": rt.rt_number,
            "description": f"مرتجع مشتريات {rt.rt_number} (على فاتورة {rt.inv_number})",
            "debit": float(rt.total or 0), "credit": 0.0, "journal_entry_id": None,
        })

    payments = db.query(SupplierPayment).filter(
        SupplierPayment.supplier_code == code, SupplierPayment.status != "cancelled"
    ).all()
    for pay in payments:
        allocs_desc = "، ".join(f"{a.inv_number} ({float(a.amount or 0)})" for a in pay.allocations)
        desc = f"سداد {pay.payment_number}" + (f" — {allocs_desc}" if allocs_desc else "")
        movements.append({
            "date": pay.payment_date, "doc_type": "supplier_payment", "doc_number": pay.payment_number,
            "description": desc, "debit": float(pay.amount or 0), "credit": 0.0,
            "journal_entry_id": pay.journal_entry_id,
        })

    movements.sort(key=lambda m: (m["date"], m["doc_number"]))

    opening = round(float(supplier.opening_balance or 0), 2)
    running = opening
    entries = []
    for m in movements:
        running = round(running + m["credit"] - m["debit"], 2)
        entries.append({**m, "balance": running})

    return {
        "supplier_code": supplier.code, "supplier_name": supplier.name,
        "account_code": supplier.account_code, "opening_balance": opening,
        "closing_balance": running, "entries": entries,
    }


@supplier_router.get("/{code}/open-invoices", response_model=list[SupplierOpenInvoiceOut])
def get_supplier_open_invoices(code: str, db: Session = Depends(get_db)):
    """فواتير المورد المرحّلة التي لسه عليها رصيد متبقٍ فعلياً (بعد
    خصم المرتجعات والمدفوعات السابقة) — تُستخدم لتعبئة نموذج تسجيل
    سداد جديد بحيث لا يُسمح بتخصيص مبلغ أكبر من المتبقي الحقيقي."""
    supplier = db.query(Supplier).filter(Supplier.code == code).first()
    if not supplier:
        raise HTTPException(status_code=404, detail="المورد غير موجود")

    invoices = (
        db.query(PurchaseInvoice)
        .filter(PurchaseInvoice.supplier_code == code, PurchaseInvoice.status == "posted")
        .order_by(PurchaseInvoice.inv_date.asc())
        .all()
    )

    result = []
    for inv in invoices:
        returned = db.query(func.coalesce(func.sum(PurchaseReturn.total), 0)).filter(
            PurchaseReturn.inv_number == inv.inv_number, PurchaseReturn.status != "cancelled",
        ).scalar()
        paid = (
            db.query(func.coalesce(func.sum(SupplierPaymentAllocation.amount), 0))
            .join(SupplierPayment, SupplierPayment.payment_number == SupplierPaymentAllocation.payment_number)
            .filter(SupplierPaymentAllocation.inv_number == inv.inv_number, SupplierPayment.status != "cancelled")
            .scalar()
        )
        outstanding = round(float(inv.total or 0) - float(returned or 0) - float(paid or 0), 2)
        if outstanding <= 0.01:
            continue
        result.append(SupplierOpenInvoiceOut(
            inv_number=inv.inv_number, inv_date=inv.inv_date, due_date=inv.due_date,
            total=float(inv.total or 0), returned=float(returned or 0), paid=float(paid or 0),
            outstanding=outstanding,
        ))
    return result


@supplier_router.delete("/{code}", status_code=204)
def delete_supplier(code: str, db: Session = Depends(get_db)):
    from app.models.models import PurchaseOrder, GoodsReceipt
    s = db.query(Supplier).filter(Supplier.code == code).first()
    if not s:
        raise HTTPException(404, "المورد غير موجود")
    if db.query(PurchaseOrder).filter(PurchaseOrder.supplier_code == code).first():
        raise HTTPException(400, "لا يمكن حذف مورد له طلبات شراء")
    if db.query(GoodsReceipt).filter(GoodsReceipt.supplier_code == code).first():
        raise HTTPException(400, "لا يمكن حذف مورد له عمليات استلام")
    from app.models.service_catalog import ServiceInvoice
    if db.query(ServiceInvoice).filter(ServiceInvoice.direction == "purchase", ServiceInvoice.party_code == code).first():
        raise HTTPException(400, "لا يمكن حذف مورد له فواتير خدمات")
    if db.query(PurchaseInvoice).filter(PurchaseInvoice.supplier_code == code, PurchaseInvoice.status != "cancelled").first():
        raise HTTPException(400, "لا يمكن حذف مورد له فواتير مشتريات")
    if db.query(SupplierPayment).filter(SupplierPayment.supplier_code == code, SupplierPayment.status != "cancelled").first():
        raise HTTPException(400, "لا يمكن حذف مورد له مدفوعات")
    s.opening_balance = 0
    _sync_supplier_opening(db, s)
    db.delete(s)
    db.commit()
    return None


# ================= سياسة المخزون (الرصيد السالب) =================
from app.inventory_policy import allow_negative as _allow_neg, set_allow_negative as _set_allow_neg  # noqa: E402


@stock_router.get("/policy/negative")
def get_negative_policy(db: Session = Depends(get_db)):
    return {"allow_negative": _allow_neg(db)}


@stock_router.put("/policy/negative")
def set_negative_policy(payload: dict, db: Session = Depends(get_db)):
    _set_allow_neg(db, bool(payload.get("allow_negative")))
    db.commit()
    return {"allow_negative": _allow_neg(db)}
