"""v110 — مركز الاستيراد العام: يستورد أي مستخدم بياناته بنفسه من أي نظام (Excel/CSV).

الفكرة: الملف يُقرأ في المتصفح ويُرسَل صفوفاً؛ الخادم يخمّن ربط الأعمدة (مرادفات عربية/إنجليزية + قوالب جاهزة
لأنظمة معروفة)، والمستخدم يصحّح الربط ويختار قاعدة منع التكرار، ثم معاينة، ثم حفظ. الربط الصحيح يُحفظ «قالباً»
باسم المستخدم ليُعاد استخدامه — بهذا يصير أي نظام جديد «معروفاً» بعد أول استيراد بلا تعديل في الكود.

الأنواع: customers / suppliers / items / customer_balances / supplier_balances."""
import json
import re as _re
from collections import Counter
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.account_defaults import get_default_account
from app.core.permissions import has_permission
from app.core.security import get_current_user, user_permissions
from app.database import get_db
from app.models.models import AppSetting, Brand, Category, Customer, Item, Supplier

router = APIRouter(prefix="/api/import-center", tags=["Import"])

MAX_ROWS = 5000
TPL_KEY = "import_templates"
_AR_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")
_ZW = _re.compile(r"[\u200b\u200c\u200d\u200e\u200f\ufeff\u00a0]")
_VAT_RE = _re.compile(r"3\d{13}3")
_MOBILE_RE = _re.compile(r"0?5\d{8}")


# ---------------------------------------------------------------------------------------------
# تعريف الأنواع والحقول (مفتاح، تسمية، إلزامي، مرادفات)
# ---------------------------------------------------------------------------------------------
def F(key, label, req=False, syn=()):
    return {"key": key, "label": label, "required": req, "syn": list(syn)}


_PARTY = [
    F("code", "الكود (في النظام القديم)", syn=["كود", "كود العميل", "رقم العميل", "رقم المورد", "كود المورد", "code", "clientnumber", "customernumber", "suppliernumber", "customercode", "suppliercode", "id", "ref", "reference"]),
    F("name", "الاسم", True, ["الاسم", "اسم", "اسم العميل", "اسم المورد", "اسم الشركه", "اسم المنشاه", "الاسم التجاري", "name", "fullname", "businessname", "customername", "suppliername", "clientname", "company", "companyname", "organization", "tradename", "العميل", "المورد"]),
    F("name_en", "الاسم بالإنجليزية", syn=["الاسم بالانجليزي", "الاسم الانجليزي", "englishname", "nameen", "name_en", "nameenglish"]),
    F("vat", "الرقم الضريبي", syn=["الرقم الضريبي", "رقم ضريبي", "ضريبي", "الرقم الضريبى", "رقم التسجيل الضريبي", "vat", "vatnumber", "vatno", "vatid", "taxnumber", "taxno", "taxid", "taxregistration", "trn", "tin", "businessnumber1", "vatregistration"]),
    F("vat_alt", "رقم ضريبي بديل (إن كان الأول فارغاً)", syn=["nationalid", "الهويه"]),
    F("cr", "السجل التجاري", syn=["السجل التجاري", "رقم السجل", "سجل تجاري", "commercialregister", "commercialregistration", "cr", "crnumber", "crno", "businessnumber2", "registrationnumber"]),
    F("mobile", "الجوال", syn=["جوال", "الجوال", "موبايل", "المحمول", "mobile", "mobilenumber", "cell", "cellphone", "whatsapp", "phone2"]),
    F("phone", "الهاتف", syn=["هاتف", "الهاتف", "تليفون", "رقم الهاتف", "phone", "phonenumber", "phone1", "tel", "telephone", "contactnumber"]),
    F("email", "البريد الإلكتروني", syn=["بريد", "البريد الالكتروني", "الايميل", "ايميل", "email", "emailaddress", "mail"]),
    F("building_no", "رقم المبنى", syn=["رقم المبني", "رقم المبنى", "buildingnumber", "buildingno", "building"]),
    F("street", "الشارع / العنوان", syn=["الشارع", "العنوان", "street", "address1", "address", "streetname", "addressline1"]),
    F("additional_no", "الرقم الفرعي", syn=["الرقم الفرعي", "additionalnumber", "additionalno"]),
    F("short_address", "العنوان المختصر", syn=["العنوان المختصر", "shortaddress", "nationaladdress", "address2"]),
    F("district", "الحي", syn=["الحي", "district", "neighborhood", "neighbourhood"]),
    F("city", "المدينة", syn=["المدينه", "city", "town", "state", "region"]),
    F("postal_code", "الرمز البريدي", syn=["الرمز البريدي", "رمز بريدي", "postalcode", "postcode", "zip", "zipcode"]),
    F("payment_terms_days", "مدة السداد (أيام)", syn=["مده السداد", "فتره السماح", "فتره الائتمان", "paymentterms", "paymentdays", "creditdays", "creditlimitperiod", "terms"]),
    F("opening_balance", "الرصيد الافتتاحي", syn=["الرصيد الافتتاحي", "رصيد افتتاحي", "الرصيد", "رصيد", "openingbalance", "balance", "currentbalance", "outstanding"]),
    F("notes", "ملاحظات", syn=["ملاحظات", "ملاحظه", "notes", "note", "comments", "remarks", "category", "التصنيف"]),
]
_CUST_ONLY = [F("credit_limit", "حد الائتمان", syn=["حد الائتمان", "الحد الائتماني", "creditlimit", "creditlimitamount", "creditlimitsar"])]
_BAL = [
    F("code", "الكود", syn=["كود", "كود العميل", "كود المورد", "رقم العميل", "رقم المورد", "code", "id", "clientnumber", "customernumber", "suppliernumber"]),
    F("name", "الاسم", syn=["الاسم", "اسم", "اسم العميل", "اسم المورد", "name", "customername", "suppliername", "businessname", "company"]),
    F("vat", "الرقم الضريبي", syn=_PARTY[3]["syn"]),
    F("mobile", "الجوال", syn=_PARTY[6]["syn"] + _PARTY[7]["syn"]),
    F("balance", "الرصيد", True, ["الرصيد", "رصيد", "المبلغ", "المستحق", "الرصيد المستحق", "balance", "amount", "outstanding", "due", "openingbalance", "currentbalance"]),
]

ENT = {
    "customers": {"label": "العملاء", "module": "customers", "fields": _PARTY[:3] + _PARTY[3:] + _CUST_ONLY,
                  "match": ["vat", "mobile", "name", "code"], "update": True},
    "suppliers": {"label": "الموردون", "module": "purchasing", "fields": _PARTY, "match": ["vat", "mobile", "name", "code"], "update": True},
    "items": {"label": "الأصناف والمنتجات", "module": "inventory", "match": ["code", "barcode", "name"], "update": True, "fields": [
        F("code", "كود الصنف", syn=["كود", "كود الصنف", "كود المنتج", "رقم الصنف", "sku", "code", "itemcode", "productcode", "item", "itemnumber"]),
        F("name", "اسم الصنف", True, ["الاسم", "اسم", "اسم الصنف", "اسم المنتج", "المنتج", "الصنف", "name", "itemname", "productname", "product", "title", "description"]),
        F("name_en", "الاسم بالإنجليزية", syn=["الاسم بالانجليزي", "الاسم الانجليزي", "nameen", "englishname", "name_en"]),
        F("barcode", "الباركود", syn=["الباركود", "باركود", "barcode", "ean", "upc", "gtin"]),
        F("price", "سعر البيع", syn=["سعر البيع", "السعر", "سعر", "price", "sellingprice", "saleprice", "unitprice", "retailprice"]),
        F("default_cost", "التكلفة / سعر الشراء", syn=["التكلفه", "سعر الشراء", "سعر التكلفه", "تكلفه", "cost", "purchaseprice", "buyprice", "costprice", "buyingprice"]),
        F("opening_qty", "الكمية الافتتاحية", syn=["الكميه", "كميه", "الرصيد", "المخزون", "الكميه الافتتاحيه", "qty", "quantity", "stock", "onhand", "openingqty", "stockqty"]),
        F("unit", "الوحدة", syn=["الوحده", "وحده", "unit", "uom", "unitname"]),
        F("category", "التصنيف", syn=["التصنيف", "الفئه", "القسم", "category", "categoryname", "group"]),
        F("brand", "الماركة (اختياري)", syn=["الماركه", "ماركه", "العلامه التجاريه", "brand", "brandname", "manufacturer"]),
        F("description", "الوصف", syn=["الوصف", "وصف", "ملاحظات", "details", "notes"]),
        F("min_price", "أقل سعر بيع", syn=["اقل سعر", "الحد الادنى للسعر", "minprice", "minimumprice"]),
        F("reorder_level", "حد إعادة الطلب", syn=["حد اعاده الطلب", "حد الطلب", "reorderlevel", "minstock", "reorderpoint"]),
    ]},
    "customer_balances": {"label": "أرصدة العملاء الافتتاحية", "module": "customers", "fields": _BAL, "match": ["code", "vat", "mobile", "name"], "update": False, "balance": True},
    "supplier_balances": {"label": "أرصدة الموردين الافتتاحية", "module": "purchasing", "fields": _BAL, "match": ["code", "vat", "mobile", "name"], "update": False, "balance": True},
}
MATCH_LABELS = {"vat": "الرقم الضريبي", "mobile": "الجوال/الهاتف", "name": "الاسم", "code": "الكود", "barcode": "الباركود"}

# قوالب جاهزة: توقيع الأعمدة (كلها لازمة) ← ربط ثابت. لا تُضاف هنا إلا أنظمة تأكدنا من أعمدة تصديرها.
PRESETS = [
    {"id": "daftra_clients", "label": "دفترة — العملاء", "entities": ["customers", "suppliers"],
     "signature": ["ClientNumber", "BusinessName", "BusinessNumber1"],
     "mapping": {"code": "ClientNumber", "name": "BusinessName", "vat": "BusinessNumber1", "vat_alt": "NationalID", "cr": "BusinessNumber2",
                 "phone": "Phone1", "mobile": "Phone2", "email": "Email", "street": "Address1", "short_address": "Address2",
                 "district": "City", "city": "State", "postal_code": "PostalCode", "credit_limit": "CreditLimitAmount",
                 "payment_terms_days": "CreditLimitPeriod", "notes": "Category"},
     "skip_names": ["pos client", "woocommerce client"]},
    {"id": "daftra_suppliers", "label": "دفترة — الموردون", "entities": ["suppliers"],
     "signature": ["SupplierNumber", "BusinessName", "BusinessNumber1"],
     "mapping": {"code": "SupplierNumber", "name": "BusinessName", "vat": "BusinessNumber1", "vat_alt": "NationalID", "cr": "BusinessNumber2",
                 "phone": "Phone1", "mobile": "Phone2", "email": "Email", "street": "Address1", "short_address": "Address2",
                 "district": "City", "city": "State", "postal_code": "PostalCode", "payment_terms_days": "CreditLimitPeriod", "notes": "Category"},
     "skip_names": []},
    {"id": "daftra_products", "label": "دفترة — المنتجات", "entities": ["items"],
     "signature": ["ProductCode", "Name", "UnitTemplate", "StockBalance"],
     "mapping": {"code": "ProductCode", "name": "Name", "barcode": "Barcode", "category": "Category", "brand": "Brand", "unit": "UnitTemplate",
                 "price": "UnitPrice", "default_cost": "BuyPrice", "opening_qty": "StockBalance", "min_price": "MinimumPrice",
                 "description": "Description", "name_en": None, "reorder_level": None},
     "skip_names": [],
     "defaults": {"detect_units": True, "create_categories": True, "create_brands": True, "include_inactive": False, "use_ai": True}},
]


class ImportIn(BaseModel):
    entity: str
    rows: list[dict]
    mapping: dict = {}
    options: dict = {}


class DetectIn(BaseModel):
    entity: str
    headers: list[str]


class TemplateIn(BaseModel):
    name: str
    entity: str
    mapping: dict
    options: dict = {}


# ---------------------------------------------------------------------------------------------
# أدوات التنظيف
# ---------------------------------------------------------------------------------------------
def _s(v) -> str:
    return _re.sub(r"\s+", " ", _ZW.sub(" ", str(v if v is not None else "")).translate(_AR_DIGITS)).strip()


def _digits(v) -> str:
    return _re.sub(r"\D", "", _s(v))


def _barcode(v) -> Optional[str]:
    """الباركود نص (قد يحوي حروفاً مثل WN1): نُزيل المسافات و«.0» التي يضيفها Excel للأرقام فقط."""
    t = _s(v).replace(" ", "")
    t = _re.sub(r"^(\d+)\.0+$", r"\1", t)
    return t[:60] or None


def _hn(h) -> str:
    t = _ZW.sub("", str(h or "")).lower()
    t = _re.sub(r"[\u064B-\u0652\u0640]", "", t)
    t = t.translate(str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ة": "ه", "ى": "ي", "ؤ": "و", "ئ": "ي"}))
    return _re.sub(r"[^0-9a-z\u0621-\u064a]", "", t)


def _norm_ar(v) -> str:
    t = _hn(v)
    return t


def _norm_phone(v) -> str:
    d = _digits(v)
    return d[-9:] if len(d) >= 9 else d


def _money(v) -> Optional[float]:
    t = _s(v)
    if not t:
        return None
    neg = t.startswith("(") and t.endswith(")") or t.startswith("-") or t.endswith("-")
    t = _re.sub(r"[^\d.,]", "", t)
    if t.count(",") and t.count("."):
        t = t.replace(",", "")
    elif t.count(",") == 1 and len(t.split(",")[1]) <= 2:
        t = t.replace(",", ".")
    else:
        t = t.replace(",", "")
    try:
        x = float(t)
    except ValueError:
        return None
    return -x if neg else x


def _nk(name) -> str:
    from app.routers.sales import _norm_name
    return _norm_name(name) or _s(name).lower()


# ---------------------------------------------------------------------------------------------
# كشف الربط التلقائي
# ---------------------------------------------------------------------------------------------
def _auto_map(entity: str, headers: list[str]):
    spec = ENT[entity]
    heads = [(h, _hn(h)) for h in headers if _hn(h)]
    best: dict[str, tuple] = {}
    for f in spec["fields"]:
        syns = [(_hn(x), x) for x in f["syn"] + [f["label"]]]
        for h, hn in heads:
            sc = 0
            for sn, _ in syns:
                if not sn:
                    continue
                if hn == sn:
                    sc = max(sc, 100 + len(sn))
                elif len(sn) >= 4 and (sn in hn or (len(hn) >= 4 and hn in sn)):
                    sc = max(sc, len(sn))
            if sc and (f["key"] not in best or sc > best[f["key"]][0]):
                best[f["key"]] = (sc, h)
    # عمود واحد لحقل واحد فقط: الأعلى درجة يفوز
    taken: dict[str, tuple] = {}
    for k, (sc, h) in sorted(best.items(), key=lambda kv: -kv[1][0]):
        if h in taken:
            continue
        taken[h] = (k, sc)
    return {k: h for h, (k, sc) in taken.items()}, {k: sc for h, (k, sc) in taken.items()}


@router.get("/meta")
def meta():
    return {
        "entities": {k: {"label": v["label"], "fields": [{"key": f["key"], "label": f["label"], "required": f["required"]} for f in v["fields"]],
                         "match": [{"key": m, "label": MATCH_LABELS[m]} for m in v["match"]], "update": v["update"],
                         "balance": bool(v.get("balance"))} for k, v in ENT.items()},
        "presets": [{"id": p["id"], "label": p["label"], "entities": p["entities"]} for p in PRESETS],
    }


@router.post("/detect")
def detect(payload: DetectIn, db: Session = Depends(get_db)):
    if payload.entity not in ENT:
        raise HTTPException(400, "نوع بيانات غير معروف")
    heads = [str(h).strip() for h in payload.headers if str(h).strip()]
    mapping, conf = _auto_map(payload.entity, heads)
    preset = None
    hs = set(heads)
    for p in PRESETS:
        if payload.entity in p["entities"] and all(x in hs for x in p["signature"]):
            preset = p
            mapping = {k: v for k, v in p["mapping"].items() if v in hs}
            break
    saved = None
    for t in _templates(db):
        if t.get("entity") == payload.entity and t.get("mapping") and set(v for v in t["mapping"].values() if v) <= hs and len(t["mapping"]) >= max(2, len(mapping) - 2):
            saved = t
            break
    out = {"mapping": mapping, "preset": {"id": preset["id"], "label": preset["label"]} if preset else None, "confidence": conf,
           "template": saved["name"] if saved else None}
    if preset and preset.get("defaults"):
        out["options"] = dict(preset["defaults"])
    if saved and not preset:
        out["mapping"] = saved["mapping"]
        out["options"] = saved.get("options") or {}
    return out


# ---------------------------------------------------------------------------------------------
# القوالب المحفوظة (مشتركة لكل مستخدمي الشركة)
# ---------------------------------------------------------------------------------------------
def _templates(db):
    row = db.query(AppSetting).filter(AppSetting.key == TPL_KEY).first()
    try:
        return json.loads(row.value) if row and row.value else []
    except Exception:
        return []


@router.get("/templates")
def list_templates(db: Session = Depends(get_db)):
    return _templates(db)


@router.put("/templates")
def save_template(payload: TemplateIn, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    name = _s(payload.name)[:60]
    if not name:
        raise HTTPException(400, "اسم القالب مطلوب")
    if payload.entity not in ENT:
        raise HTTPException(400, "نوع بيانات غير معروف")
    cur = [t for t in _templates(db) if not (t.get("name") == name and t.get("entity") == payload.entity)]
    cur.append({"name": name, "entity": payload.entity, "mapping": {k: v for k, v in payload.mapping.items() if v}, "options": payload.options or {}})
    cur = cur[-60:]
    row = db.query(AppSetting).filter(AppSetting.key == TPL_KEY).first()
    val = json.dumps(cur, ensure_ascii=False)
    who = getattr(current_user, "username", None) or getattr(current_user, "full_name", None)
    if row:
        row.value, row.updated_by = val, who
    else:
        db.add(AppSetting(key=TPL_KEY, value=val, updated_by=who))
    db.commit()
    return cur


@router.delete("/templates")
def delete_template(name: str, entity: str, db: Session = Depends(get_db)):
    cur = [t for t in _templates(db) if not (t.get("name") == name and t.get("entity") == entity)]
    row = db.query(AppSetting).filter(AppSetting.key == TPL_KEY).first()
    if row:
        row.value = json.dumps(cur, ensure_ascii=False)
        db.commit()
    return cur


# ---------------------------------------------------------------------------------------------
# تحويل الصفوف إلى سجلات منظّفة
# ---------------------------------------------------------------------------------------------
def _records(entity: str, rows: list[dict], mapping: dict, options: dict):
    spec = ENT[entity]
    fkeys = {f["key"] for f in spec["fields"]}
    mp = {k: v for k, v in (mapping or {}).items() if k in fkeys and v}
    preset = next((p for p in PRESETS if options.get("preset") == p["id"]), None)
    skip_names = set(preset["skip_names"]) if preset else set()
    for t in (options.get("skip_names") or []):
        skip_names.add(_s(t).lower())

    def val(row, k):
        c = mp.get(k)
        return _s(row.get(c)) if c else ""

    party = entity in ("customers", "suppliers")
    shared = set()
    if party and options.get("drop_shared_phones", True):
        freq: dict[str, int] = {}
        for r in rows:
            for k in ("phone", "mobile"):
                d = _digits(val(r, k))
                if d:
                    freq[d] = freq.get(d, 0) + 1
        shared = {d for d, n in freq.items() if n >= 4}

    recs, invalid = [], []
    for i, row in enumerate(rows):
        warns = []
        rid = str(i + 2)               # رقم الصف في الملف (الصف 1 = العناوين)
        name = val(row, "name")
        if entity.endswith("_balances"):
            rec = {"_row": rid, "code": val(row, "code"), "name": name, "vat": _digits(val(row, "vat")) or None,
                   "mobile": _norm_phone(val(row, "mobile")) or None, "balance": _money(val(row, "balance")), "warnings": warns}
            if rec["balance"] is None:
                invalid.append({"row": rid, "name": name or rec["code"], "reason": "الرصيد فارغ أو غير رقمي"}); continue
            if not (rec["code"] or name or rec["vat"] or rec["mobile"]):
                invalid.append({"row": rid, "name": "", "reason": "لا يوجد ما يحدد العميل/المورد"}); continue
            recs.append(rec); continue
        if not name:
            if any(_s(v) for v in row.values()):
                invalid.append({"row": rid, "name": "", "reason": "بلا اسم"})
            continue
        if name.lower() in skip_names:
            invalid.append({"row": rid, "name": name, "reason": "سجل نظام في المصدر (ليس بيانات حقيقية)"}); continue
        if entity == "items":
            rec = {"_row": rid, "name": name[:200], "code": val(row, "code")[:30] or None, "name_en": val(row, "name_en")[:200] or None,
                   "barcode": _barcode(val(row, "barcode")), "unit": val(row, "unit") or None,
                   "category": val(row, "category") or None, "brand": val(row, "brand")[:200] or None, "description": val(row, "description") or None, "warnings": warns}
            if preset and preset["id"] == "daftra_products":
                rec["_x"] = {"status": _s(row.get("Status")), "type": _s(row.get("Type"))}
                avg = _money(_s(row.get("AverageCost"))) if _s(row.get("AverageCost")) else None
                rec["_avg"] = avg
            for k in ("price", "default_cost", "opening_qty", "min_price", "reorder_level"):
                raw = val(row, k)
                x = _money(raw) if raw else None
                if raw and x is None:
                    warns.append(f"قيمة غير رقمية في «{k}» ({raw}) — تجاهلتها")
                if x is not None and x < 0:
                    warns.append(f"قيمة سالبة في «{k}» — صُفّرت"); x = 0
                rec[k] = x
            if rec.get("_avg") and (rec.get("opening_qty") or 0) > 0:
                rec["default_cost"] = max(rec["_avg"], 0)     # تكلفة الرصيد الافتتاحية = متوسط التكلفة إن وُجد
            recs.append(rec); continue
        # عميل / مورد
        vat_raw = _digits(val(row, "vat"))
        if not vat_raw:
            alt = _digits(val(row, "vat_alt"))
            if len(alt) == 15:
                vat_raw = alt
        vat = vat_raw if _VAT_RE.fullmatch(vat_raw or "") else None
        if vat_raw and not vat:
            warns.append(f"رقم ضريبي غير صالح ({vat_raw}) — لم يُستورد")
        cr = _digits(val(row, "cr"))
        if not cr or set(cr) == {"0"} or cr == vat_raw:
            cr = None
        pool = [d for d in (_digits(val(row, "mobile")), _digits(val(row, "phone"))) if d and d not in shared and set(d) != {"0"}]
        mobile = next((d for d in pool if _MOBILE_RE.fullmatch(d)), None)
        rest = [d for d in pool if d != mobile]
        phone = rest[0] if rest else None
        if not mobile and phone is None and pool:
            phone = pool[0]
        street = val(row, "street") or None
        bno = _digits(val(row, "building_no")) or None
        if street and not bno:
            m = _re.match(r"^(\d{4})\s+(.*)$", street)
            if m:
                bno, street = m.group(1), (m.group(2).strip(" -") or None)
        if street and _re.fullmatch(r"[-\s]*|المملكة العربية السعودية", street):
            street = None
        short, addno = None, _digits(val(row, "additional_no")) or None
        sa = val(row, "short_address")
        if sa:
            m = _re.match(r"^([A-Za-z]{4}\d{4})\s*(\d{4})?$", sa)
            if m:
                short = m.group(1).upper()
                addno = addno or m.group(2)
            elif not _re.fullmatch(r"[-\s]*", sa):
                warns.append(f"عنوان مختصر غير مفهوم ({sa}) — تجاهلته")
        postal = _digits(val(row, "postal_code")) or None
        if postal and not _re.fullmatch(r"\d{5}", postal):
            warns.append(f"رمز بريدي غير صالح ({postal}) — تجاهلته"); postal = None
        if bno and not _re.fullmatch(r"\d{4}", bno):
            bno = None
        if addno and not _re.fullmatch(r"\d{4}", addno):
            addno = None
        email = val(row, "email")
        if email and not _re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
            email = ""
        terms = _money(val(row, "payment_terms_days"))
        terms = int(terms) if terms is not None and 0 <= terms <= 365 else 0
        credit = _money(val(row, "credit_limit")) or 0.0
        ob = _money(val(row, "opening_balance"))
        if options.get("flip_sign") and ob is not None:
            ob = -ob
        recs.append({"_row": rid, "name": name[:200], "name_en": val(row, "name_en")[:200] or None, "code": val(row, "code")[:30] or None,
                     "vat": vat, "cr": cr, "mobile": mobile, "phone": phone, "email": email or None, "building_no": bno, "street": street,
                     "additional_no": addno, "short_address": short, "district": val(row, "district") or None, "city": val(row, "city") or None,
                     "postal_code": postal, "payment_terms_days": terms, "credit_limit": max(credit, 0.0), "opening_balance": ob,
                     "notes": val(row, "notes") or None, "warnings": warns})
    return recs, invalid


_SCORE_KEYS = {"customers": ("mobile", "phone", "email", "building_no", "street", "additional_no", "short_address", "district", "city", "postal_code", "cr", "credit_limit", "payment_terms_days", "opening_balance"),
               "items": ("code", "barcode", "price", "default_cost", "opening_qty", "unit", "category", "name_en", "description")}
_SCORE_KEYS["suppliers"] = _SCORE_KEYS["customers"]


def _score(entity, r) -> int:
    return sum(1 for k in _SCORE_KEYS.get(entity, ()) if r.get(k))


def _keys(entity, r, fields):
    out = []
    for f in fields:
        if f == "vat" and r.get("vat"):
            out.append(("vat", r["vat"]))
        elif f == "mobile":
            for x in (r.get("mobile"), r.get("phone")):
                n = _norm_phone(x)
                if len(n) >= 7:
                    out.append(("mobile", n))
        elif f == "name" and r.get("name"):
            out.append(("name", _nk(r["name"])))
        elif f == "code" and r.get("code"):
            out.append(("code", r["code"].lower()))
        elif f == "barcode" and r.get("barcode"):
            out.append(("barcode", str(r["barcode"]).lower()))
    return out


def _group(entity, recs, fields):
    """تجميع السجلات التي تشترك في أي مفتاح (Union-Find) → قائمة مجموعات (أكثر من سجل)."""
    parent = list(range(len(recs)))

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x
    seen: dict = {}
    for i, r in enumerate(recs):
        for k in _keys(entity, r, fields):
            if k in seen:
                parent[find(i)] = find(seen[k])
            else:
                seen[k] = i
    g: dict[int, list] = {}
    for i in range(len(recs)):
        g.setdefault(find(i), []).append(recs[i])
    return [v for v in g.values() if len(v) > 1]


def _num(rid) -> int:
    try:
        return int(rid)
    except Exception:
        return 0


def _winner(entity, g, mode):
    if mode == "first":
        return min(g, key=lambda r: _num(r["_row"]))
    if mode == "last":
        return max(g, key=lambda r: _num(r["_row"]))
    return sorted(g, key=lambda r: (_score(entity, r), _num(r["_row"])), reverse=True)[0]


def _brief(entity, r):
    return {"row": r["_row"], "name": r.get("name"), "vat": r.get("vat"), "mobile": r.get("mobile") or r.get("phone"),
            "code": r.get("code"), "barcode": r.get("barcode"), "score": _score(entity, r)}


# ---------------------------------------------------------------------------------------------
# التحليل (معاينة)
# ---------------------------------------------------------------------------------------------
def _model(entity):
    return {"customers": Customer, "suppliers": Supplier, "customer_balances": Customer, "supplier_balances": Supplier}.get(entity)


def _vat_attr(entity):
    return "vat_number" if entity.startswith("customer") else "vat_no"


def _existing_index(db, entity, fields):
    M = _model(entity)
    idx: dict = {}
    if entity == "items":
        for it in db.query(Item).all():
            if "code" in fields and it.code:
                idx.setdefault(("code", it.code.lower()), it)
            if "barcode" in fields and it.barcode:
                idx.setdefault(("barcode", str(it.barcode).lower()), it)
            if "name" in fields and it.name:
                idx.setdefault(("name", _nk(it.name)), it)
        return idx
    va = _vat_attr(entity)
    for c in db.query(M).all():
        if "vat" in fields and getattr(c, va, None):
            idx.setdefault(("vat", getattr(c, va)), c)
        if "mobile" in fields:
            for x in (c.mobile, c.phone):
                n = _norm_phone(x)
                if len(n) >= 7:
                    idx.setdefault(("mobile", n), c)
        if "name" in fields and c.name:
            idx.setdefault(("name", _nk(c.name)), c)
        if "code" in fields and c.code:
            idx.setdefault(("code", c.code.lower()), c)
    return idx


def _find_existing(idx, entity, r, fields):
    for k in _keys(entity, r, fields):
        if k in idx:
            return idx[k]
    return None


def _check_access(entity, user):
    mod = ENT[entity]["module"]
    perms = user_permissions(user)
    role = getattr(user, "role_rel", None)
    if getattr(role, "code", None) == "admin":
        return
    if not has_permission(perms, mod, "create"):
        raise HTTPException(403, "لا تملك صلاحية إضافة هذا النوع من البيانات")


ITEM_UPD = [("name", "الاسم", "name"), ("name_en", "الاسم الإنجليزي", "name_en"), ("category", "التصنيف", "category_code"),
            ("brand", "الماركة", "brand_code"), ("price", "سعر البيع", "price"), ("default_cost", "سعر الشراء", "default_cost"),
            ("min_price", "أقل سعر", "min_price"), ("reorder_level", "حد الطلب", "reorder_level"), ("barcode", "الباركود", "barcode"),
            ("description", "الوصف", "description")]
_NUMF = {"price", "default_cost", "min_price", "reorder_level"}


def _item_lookup(db):
    cats, brands = {}, {}
    for c in db.query(Category).all():
        cats[_nk(c.name_ar)] = (c.code, c.name_ar)
        cats[_nk(c.code)] = (c.code, c.name_ar)
    for b in db.query(Brand).all():
        for v in (b.name_ar, b.name_en, b.code):
            if v:
                brands[_nk(v)] = (b.code, b.name_ar)
    bcs = {str(b).lower(): c for b, c in db.query(Item.barcode, Item.code).all() if b}
    return {"cats": cats, "brands": brands, "barcodes": bcs}


def _item_changes(r, hit, mode, lk):
    """{الحقل: (القديم، الجديد)} — الفارغ في الملف لا يمحو شيئاً. الكمية والوحدة والقالب لا تُحدَّث أبداً."""
    ch = {}
    for key, label, attr in ITEM_UPD:
        v = r.get(key)
        if v in (None, ""):
            continue
        cur = getattr(hit, attr, None)
        if key == "category":
            f = lk["cats"].get(_nk(v)); new = f[0] if f else None
            if new is None:
                if mode == "fill_empty" and cur:
                    continue
                ch[key] = (cur, "جديد: " + v, None); continue
            v = new
        elif key == "brand":
            f = lk["brands"].get(_nk(v)); new = f[0] if f else None
            if new is None:
                if mode == "fill_empty" and cur:
                    continue
                ch[key] = (cur, "جديد: " + v, None); continue
            v = new
        elif key == "barcode":
            owner = lk["barcodes"].get(str(v).lower())
            if owner and owner != hit.code:
                r.setdefault("warnings", []).append(f"الباركود {v} مستخدم لصنف آخر ({owner}) — لم يُحدَّث")
                continue
        if key in _NUMF:
            same = abs(float(cur or 0) - float(v)) < 1e-9
            empty = not float(cur or 0)
        else:
            same = str(cur or "").strip() == str(v).strip()
            empty = not cur
        if same or (mode == "fill_empty" and not empty):
            continue
        ch[key] = (cur, v, v)
    return ch


def _item_opts(o):
    """خيارات الأصناف: الافتراضي يأتي من قالب النظام المصدر (دفترة) وإلا مُعطَّل."""
    preset = next((p for p in PRESETS if o.get("preset") == p["id"]), None)
    d = (preset or {}).get("defaults") or {}
    out = dict(o)
    for k in ("detect_units", "create_categories", "create_brands", "include_inactive", "use_ai"):
        if k not in out:
            out[k] = d.get(k, k == "use_ai")
    return out


def _items_report(db, todo, info, o):
    cats = {}
    for c in db.query(Category).all():
        cats[_nk(c.name_ar)] = c.name_ar
    new_cats = sorted({r["category"] for r in todo if r.get("category") and _nk(r["category"]) not in cats})
    packs = Counter(r["pack"] for r in todo if r.get("pack"))
    bs = {_nk(b.name_ar) for b in db.query(Brand).all()} | {_nk(b.name_en) for b in db.query(Brand).all() if b.name_en}
    new_brands = sorted({r["brand"] for r in todo if r.get("brand") and _nk(r["brand"]) not in bs})
    return dict(info, new_brands=new_brands if o.get("create_brands") else [], new_categories=new_cats if o.get("create_categories") else [], missing_categories=[] if o.get("create_categories") else new_cats,
                templates=[{"name": f"حبة / كرتون {n}", "count": c} for n, c in sorted(packs.items(), key=lambda z: -z[1])],
                with_pack=sum(packs.values()))


def _analyze(db: Session, p: ImportIn):
    if p.entity not in ENT:
        raise HTTPException(400, "نوع بيانات غير معروف")
    if not p.rows:
        raise HTTPException(400, "الملف فارغ")
    if len(p.rows) > MAX_ROWS:
        raise HTTPException(400, f"الملف كبير ({len(p.rows)} صف) — الحد {MAX_ROWS}. قسّمه على أكثر من ملف")
    spec = ENT[p.entity]
    heads = set(p.rows[0].keys())
    mp = {k: v for k, v in (p.mapping or {}).items() if v}
    bad = [v for v in mp.values() if v not in heads]
    if bad:
        raise HTTPException(400, "أعمدة الربط غير موجودة في الملف: " + "، ".join(bad))
    for f in spec["fields"]:
        if f["required"] and f["key"] not in mp:
            raise HTTPException(400, f"اربط حقل «{f['label']}» بأحد أعمدة الملف")
    if p.entity.endswith("_balances") and not any(k in mp for k in ("code", "name", "vat", "mobile")):
        raise HTTPException(400, "اربط عموداً واحداً على الأقل يحدد العميل/المورد (الكود أو الاسم أو الرقم الضريبي أو الجوال)")
    o = p.options or {}
    fields = [f for f in (o.get("match_fields") or []) if f in spec["match"]]
    recs, invalid = _records(p.entity, p.rows, mp, o)
    items_info = None
    if p.entity == "items":
        from app.import_items import prepare_items
        o = _item_opts(o)
        recs, items_info = prepare_items(recs, o)
    idx = _existing_index(db, p.entity, fields or spec["match"]) if (fields or p.entity.endswith("_balances")) else {}

    # ---- أرصدة افتتاحية: مطابقة مع الموجود فقط
    if p.entity.endswith("_balances"):
        mf = fields or [m for m in ("code", "vat", "mobile", "name") if m in mp or (m == "mobile" and "mobile" in mp)] or ["name"]
        idx = _existing_index(db, p.entity, mf)
        matched, unmatched, ambiguous = [], [], []
        seen = {}
        for r in recs:
            hit = _find_existing(idx, p.entity, r, mf)
            if not hit:
                unmatched.append(r); continue
            if hit.code in seen:
                r["warnings"].append(f"يكرر سطر {seen[hit.code]} لنفس الجهة — يؤخذ الأخير")
            seen[hit.code] = r["_row"]
            matched.append((r, hit))
        # آخر سطر لكل جهة
        last = {}
        for r, hit in matched:
            last[hit.code] = (r, hit)
        return {"kind": "balance", "recs": recs, "invalid": invalid, "matched": list(last.values()), "unmatched": unmatched,
                "dup_rows": len(matched) - len(last), "fields": mf}

    # ---- تكرار داخل الملف
    within = o.get("within_file", "most_data")
    dropped, groups = [], []
    if fields and within != "keep_all":
        for g in _group(p.entity, recs, fields):
            w = _winner(p.entity, g, within)
            losers = [x for x in g if x is not w]
            groups.append({"keep": _brief(p.entity, w), "dropped": [_brief(p.entity, x) for x in losers]})
            dropped += losers
    inc = set(map(str, o.get("include_dups") or []))
    exc = set(map(str, o.get("exclude") or []))
    drop_ids = {x["_row"] for x in dropped if x["_row"] not in inc}
    todo, exists, to_update, user_ex = [], [], [], []
    lk = _item_lookup(db) if p.entity == "items" else None
    action = o.get("existing", "skip") if spec["update"] else "skip"
    for r in recs:
        if r["_row"] in exc:
            user_ex.append(r); continue
        if r["_row"] in drop_ids:
            continue
        hit = _find_existing(idx, p.entity, r, fields) if fields else None
        if hit is not None:
            if p.entity == "items" and action != "skip":
                r["_ch"] = _item_changes(r, hit, action, lk)
                (to_update if r["_ch"] else exists).append((r, hit)); continue
            (exists if action == "skip" else to_update).append((r, hit)); continue
        todo.append(r)
    res = {"kind": "entity", "recs": recs, "invalid": invalid, "groups": groups, "todo": todo, "exists": exists, "update": to_update,
           "dropped": [x for x in dropped if x["_row"] in drop_ids], "user_ex": user_ex, "action": action, "opts": o}
    if items_info is not None:
        res["items_info"] = _items_report(db, todo + [r for r, _ in to_update], items_info, o)
    return res


@router.post("/preview")
def preview(payload: ImportIn, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    _check_access(payload.entity, current_user)
    a = _analyze(db, payload)
    inv = a["invalid"]
    if a["kind"] == "balance":
        sign = "جهة" if payload.entity.startswith("customer") else "جهة"
        tot = round(sum(r["balance"] for r, _ in a["matched"]), 2)
        return {"entity": payload.entity, "kind": "balance", "total_rows": len(payload.rows),
                "summary": {"matched": len(a["matched"]), "unmatched": len(a["unmatched"]), "invalid": len(inv), "dup_rows": a["dup_rows"], "total": tot},
                "unmatched": [{"row": r["_row"], "name": r["name"] or r["code"] or r["vat"] or r["mobile"], "balance": r["balance"]} for r in a["unmatched"]][:300],
                "invalid": inv[:300],
                "sample": [{"row": r["_row"], "name": h.name, "code": h.code, "balance": r["balance"], "current": float(h.opening_balance or 0)} for r, h in a["matched"][:20]]}
    warn_rows = [{"row": r["_row"], "name": r["name"], "warnings": r["warnings"]} for r in a["todo"] if r["warnings"]]
    return {
        "entity": payload.entity, "kind": "entity", "total_rows": len(payload.rows),
        "summary": {"to_import": len(a["todo"]), "to_update": len(a["update"]),
                    "commercial": sum(1 for r in a["todo"] if r.get("vat")) if payload.entity != "items" else None,
                    "dup_groups": len(a["groups"]), "dropped_dups": len(a["dropped"]), "already_exists": len(a["exists"]),
                    "invalid": len(inv), "with_warnings": len(warn_rows)},
        "items_info": a.get("items_info"),
        "changes": [{"row": r["_row"], "code": h.code, "name": h.name,
                     "ch": [{"f": next(x[1] for x in ITEM_UPD if x[0] == k), "old": v[0], "new": v[1]} for k, v in (r.get("_ch") or {}).items()]}
                    for r, h in a["update"][:60]] if payload.entity == "items" else None,
        "groups": a["groups"][:400], "invalid": inv[:300], "warnings": warn_rows[:300],
        "exists": [{"row": r["_row"], "name": r["name"], "match": getattr(h, "code", None)} for r, h in a["exists"]][:200],
        "sample": [{"row": r["_row"], "name": r["name"], "code": r.get("code"), "vat": r.get("vat"), "mobile": r.get("mobile") or r.get("phone"),
                    "city": r.get("city"), "price": r.get("price"), "qty": r.get("opening_qty"), "unit": r.get("unit"),
                    "pack": r.get("pack"), "pack_src": r.get("pack_src"), "carton_price": r.get("carton_price"), "category": r.get("category")} for r in a["todo"][:15]],
    }


# ---------------------------------------------------------------------------------------------
# الحفظ
# ---------------------------------------------------------------------------------------------
def _next_codes(db, M, prefix):
    mx = 0
    for (cd,) in db.query(M.code).filter(M.code.like(prefix + "-%")).all():
        m = _re.fullmatch(_re.escape(prefix) + r"-(\d+)", cd or "")
        if m:
            mx = max(mx, int(m.group(1)))
    return mx


def _commit_party(db, p: ImportIn, a, user):
    from app.routers.sales import _normalize_profile, _cust_audit, _sync_customer_opening
    from app.routers.inventory import _sync_supplier_opening
    is_c = p.entity == "customers"
    M = Customer if is_c else Supplier
    prefix = "CUS" if is_c else "SUP"
    mx = _next_codes(db, M, prefix)
    o = p.options or {}
    use_src = o.get("code_mode") == "source"
    taken = {c for (c,) in db.query(M.code).all()}
    od = o.get("opening_date")
    try:
        od = date.fromisoformat(str(od)[:10]) if od else date.today()
    except ValueError:
        od = date.today()
    acct = get_default_account(db, "receivable") if is_c else get_default_account(db, "payable")
    created, failed = [], []
    label = o.get("source_label") or "ملف مستورد"
    for r in a["todo"]:
        code = None
        if use_src and r.get("code"):
            cand = _re.sub(r"[^\w\-./]", "", r["code"])[:30]
            if cand and cand not in taken:
                code = cand
        if not code:
            mx += 1
            code = f"{prefix}-{mx:06d}"
        taken.add(code)
        note = (r.get("notes") or "")
        src = f"مستورد من {label}" + (f" — رقم المصدر: {r['code']}" if r.get("code") and code != r["code"] else "")
        note = (note + " — " if note else "") + src
        ob = r.get("opening_balance") or 0
        sp = db.begin_nested()
        try:
            if is_c:
                data = {"name": r["name"], "name_en": r.get("name_en"), "customer_type": "commercial" if r.get("vat") else "individual",
                        "mobile": r.get("mobile"), "phone": r.get("phone"), "email": r.get("email"), "vat_number": r.get("vat"), "cr_number": r.get("cr"),
                        "building_no": r.get("building_no"), "street": r.get("street"), "additional_no": r.get("additional_no"),
                        "short_address": r.get("short_address"), "district": r.get("district"), "city": r.get("city"), "postal_code": r.get("postal_code"),
                        "credit_limit": r.get("credit_limit") or 0, "payment_terms_days": r.get("payment_terms_days") or 0, "notes": note}
                _normalize_profile(db, data)
                obj = Customer(code=code, account_code=acct, opening_balance=round(ob, 2), opening_date=od if ob else None, **data)
            else:
                obj = Supplier(code=code, name=r["name"], phone=r.get("phone"), email=r.get("email"), notes=note, account_code=acct,
                               payment_terms_days=r.get("payment_terms_days") or 0, supplier_type="commercial" if r.get("vat") else "individual",
                               mobile=r.get("mobile"), vat_no=r.get("vat"), commercial_register=r.get("cr"), building_no=r.get("building_no"),
                               street=r.get("street"), additional_no=r.get("additional_no"), district=r.get("district"), city=r.get("city"),
                               postal_code=r.get("postal_code"), opening_balance=round(ob, 2), opening_date=od if ob else None)
            db.add(obj)
            db.flush()
            if ob:
                (_sync_customer_opening if is_c else _sync_supplier_opening)(db, obj)
            sp.commit()
            created.append(code)
        except HTTPException as e:
            sp.rollback()
            failed.append({"row": r["_row"], "name": r["name"], "reason": str(e.detail)})
    updated = 0
    for r, hit in a["update"]:
        mode = a["action"]
        fmap = ({"mobile": "mobile", "phone": "phone", "email": "email", "vat": "vat_number" if is_c else "vat_no", "cr": "cr_number" if is_c else "commercial_register",
                 "building_no": "building_no", "street": "street", "additional_no": "additional_no", "district": "district", "city": "city", "postal_code": "postal_code"}
                | ({"short_address": "short_address", "name_en": "name_en"} if is_c else {}))
        ch = 0
        for k, attr in fmap.items():
            v = r.get(k)
            if not v:
                continue
            cur = getattr(hit, attr, None)
            if (mode == "update" and cur != v) or (mode == "fill_empty" and not cur):
                setattr(hit, attr, v); ch += 1
        updated += 1 if ch else 0
    try:
        from app.routers.purchasing import _audit
        _audit(db, "customer" if is_c else "supplier", "IMPORT", "import", user, f"استيراد {len(created)} وتحديث {updated} من {label} (مكرر مُستبعد {len(a['dropped'])})")
    except Exception:
        pass
    db.commit()
    return {"created": len(created), "updated": updated, "failed": failed, "skipped_dups": len(a["dropped"]), "already_exists": len(a["exists"]),
            "first_code": created[0] if created else None, "last_code": created[-1] if created else None}


def _ensure_brands(db, names, create):
    have = {}
    for b in db.query(Brand).all():
        for v in (b.name_ar, b.name_en, b.code):
            if v:
                have[_nk(v)] = b.code
    made = []
    if create:
        mx = 0
        for (cd,) in db.query(Brand.code).all():
            m = _re.fullmatch(r"BR-(\d+)", cd or "")
            if m:
                mx = max(mx, int(m.group(1)))
        for name in names:
            k = _nk(name)
            if not k or k in have:
                continue
            mx += 1
            code = f"BR-{mx:04d}"
            db.add(Brand(code=code, name_ar=name[:200], is_active=True))
            have[k] = code
            made.append(name)
        if made:
            db.flush()
    return have, made


def _commit_items(db, p: ImportIn, a, user):
    from app.import_items import BASE_UNIT, PACK_UNIT, TemplateBook, ensure_categories
    from app.routers.inventory import import_items_batch, ItemImportBatch, _next_item_code
    from app.schemas.inventory import ItemIn
    from app.models.warehouse import Warehouse
    o = a.get("opts") or _item_opts(p.options or {})
    todo = a["todo"]
    cats = {c.code: c.code for c in db.query(Category).all()}
    for c in db.query(Category).all():
        cats[_nk(c.name_ar)] = c.code
    made_cats = []
    if o.get("create_categories"):
        have, made_cats = ensure_categories(db, sorted({r["category"] for r in todo + [x for x, _ in a["update"]] if r.get("category")}), _nk)
        cats.update(have)
    brands, made_brands = _ensure_brands(db, sorted({r["brand"] for r in todo + [x for x, _ in a["update"]] if r.get("brand")}), o.get("create_brands"))
    book = TemplateBook(db)
    for r in todo:                                  # قوالب الكرتون أولاً حتى تُكتشف القوالب المفردة بعدها بشكل صحيح
        if r.get("pack"):
            r["_tpl"] = book.pack(r.get("unit") or BASE_UNIT, r["pack"])
    for r in todo:
        if not r.get("pack") and r.get("unit") and o.get("detect_units"):
            r["_tpl"] = book.single(r["unit"])
    wh = db.query(Warehouse).order_by(Warehouse.id).first()
    m = _re.fullmatch(r"SKU-(\d+)", _next_item_code(db))
    nxt, width = int(m.group(1)), len(m.group(1))
    taken = {c for (c,) in db.query(Item.code).all()}
    items, meta, failed = [], [], []
    for r in todo:
        code = r.get("code")
        if not code or code in taken:
            code = None
            while not code or code in taken:
                code = f"SKU-{nxt:0{width}d}"; nxt += 1
        taken.add(code)
        cat = None
        if r.get("category"):
            cat = cats.get(r["category"]) or cats.get(_nk(r["category"]))
        brd = brands.get(_nk(r["brand"])) if r.get("brand") else None
        qty = r.get("opening_qty") or 0
        usp = {PACK_UNIT: r["carton_price"]} if r.get("pack") and r.get("carton_price") else None
        items.append(ItemIn(code=code, name=r["name"], name_en=r.get("name_en"), description=r.get("description"), barcode=r.get("barcode"),
                            category_code=cat, brand_code=brd, unit=r.get("unit") or "حبة", unit_template=r.get("_tpl"), unit_sale_prices=usp,
                            default_cost=r.get("default_cost") or 0, price=r.get("price") or 0,
                            min_price=r.get("min_price"), opening_qty=qty, reorder_level=r.get("reorder_level") or 0,
                            default_warehouse_id=(wh.id if (wh and qty > 0) else None)))
        meta.append(r)
    res = {"created": [], "failed": []}
    if items:
        res = import_items_batch(ItemImportBatch(source_name=(p.options or {}).get("source_label") or "مركز الاستيراد", items=items), db)
    for f in res["failed"]:
        r = meta[f["index"]]
        failed.append({"row": r["_row"], "name": r["name"], "reason": f["reason"]})
    updated = 0
    for r, hit in a["update"]:
        ch = r.get("_ch") or {}
        for key, (old, disp, new) in ch.items():
            attr = next(x[2] for x in ITEM_UPD if x[0] == key)
            if key == "category":
                new = new or cats.get(_nk(r["category"]))
            elif key == "brand":
                new = new or brands.get(_nk(r["brand"]))
            if new is None:
                continue
            setattr(hit, attr, new)
        updated += 1
    if updated:
        try:
            from app.routers.purchasing import _audit
            _audit(db, "item", "IMPORT", "import", user, f"تحديث {updated} صنفاً من ملف استيراد")
        except Exception:
            pass
        db.commit()
    return {"created": len(res["created"]), "updated": updated, "brands_created": len(made_brands), "failed": failed, "skipped_dups": len(a["dropped"]), "already_exists": len(a["exists"]),
            "categories_created": len(made_cats), "templates_created": len(book.created),
            "first_code": res["created"][0] if res["created"] else None, "last_code": res["created"][-1] if res["created"] else None}


def _commit_balances(db, p: ImportIn, a, user):
    from app.routers.sales import _sync_customer_opening
    from app.routers.inventory import _sync_supplier_opening
    from app.routers.receipts import opening_applied
    is_c = p.entity == "customer_balances"
    o = p.options or {}
    try:
        od = date.fromisoformat(str(o.get("opening_date"))[:10]) if o.get("opening_date") else date.today()
    except ValueError:
        od = date.today()
    flip = bool(o.get("flip_sign"))
    done, failed = 0, []
    for r, obj in a["matched"]:
        amt = round(-r["balance"] if flip else r["balance"], 2)
        try:
            if is_c:
                ap = opening_applied(db, obj.code)
                if ap > 0.004 and amt + 0.004 < ap:
                    raise HTTPException(400, f"لا يمكن تخفيض الرصيد إلى أقل مما قُبض منه ({ap:,.2f})")
            obj.opening_balance = amt
            obj.opening_date = od if amt else None
            (_sync_customer_opening if is_c else _sync_supplier_opening)(db, obj)
            done += 1
        except HTTPException as e:
            failed.append({"row": r["_row"], "name": obj.name, "reason": str(e.detail)})
    try:
        from app.routers.purchasing import _audit
        _audit(db, "customer" if is_c else "supplier", "IMPORT", "import", user, f"استيراد أرصدة افتتاحية لـ {done} {'عميل' if is_c else 'مورد'}")
    except Exception:
        pass
    db.commit()
    return {"created": 0, "updated": done, "failed": failed, "skipped_dups": 0, "already_exists": 0, "unmatched": len(a["unmatched"])}


@router.post("/commit")
def commit(payload: ImportIn, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    _check_access(payload.entity, current_user)
    a = _analyze(db, payload)
    if a["kind"] == "balance":
        if not a["matched"]:
            raise HTTPException(400, "لا يوجد سطر مطابق لجهة موجودة بالنظام")
        return _commit_balances(db, payload, a, current_user)
    if not a["todo"] and not a["update"]:
        raise HTTPException(400, "لا يوجد جديد لاستيراده أو تحديثه")
    if payload.entity == "items":
        return _commit_items(db, payload, a, current_user)
    return _commit_party(db, payload, a, current_user)
