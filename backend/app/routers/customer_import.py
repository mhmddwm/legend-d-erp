"""v109 — استيراد العملاء من أنظمة أخرى (دفترة أولاً).

الاستيراد بلا اتصال مباشر ولا مفاتيح API: يُرفع ملف التصدير (CSV/Excel) فيُقرأ في المتصفح ويُرسل صفوفاً،
والخادم يحوّلها لحقول ملف العميل ويدمج المكرر حسب الرقم الضريبي ثم يحفظ بعد معاينة المستخدم.
إضافة نظام جديد (قيود/فودكس) = دالة تحويل جديدة في MAPPERS فقط.

الدمج: عند تكرار الرقم الضريبي في أكثر من سجل يُنقل سجل واحد: «النشط» إن وُجد في الملف عمود يدل عليه،
وإلا السجل الأكثر بياناً، وعند التعادل الأحدث رقماً. تُعرض السجلات المستبعدة في المعاينة ويمكن إدراجها يدوياً."""
import re as _re
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.security import get_current_user
from app.database import get_db
from app.models.models import Customer
from app.routers.sales import (_cust_audit, _norm_name, _normalize_profile, _set_contacts)  # noqa: F401
from app.account_defaults import get_default_account

router = APIRouter(prefix="/api/customers/import", tags=["Customers"])

_AR_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")
_ZW = _re.compile(r"[\u200b\u200c\u200d\u200e\u200f\ufeff\u00a0]")
_VAT_RE = _re.compile(r"3\d{13}3")
MAX_ROWS = 5000


class ImportIn(BaseModel):
    source: str = "daftra"
    rows: list[dict]
    include_dups: list[str] = []      # src_id لسجلات مكرّرة يريد المستخدم إدراجها رغم الدمج
    exclude: list[str] = []           # src_id يريد المستخدم استبعادها


def _s(v) -> str:
    return _re.sub(r"\s+", " ", _ZW.sub(" ", str(v if v is not None else "")).translate(_AR_DIGITS)).strip()


def _digits(v) -> str:
    return _re.sub(r"\D", "", _s(v))


def _num_key(src_id: str) -> int:
    m = _re.findall(r"\d+", src_id or "")
    return int(m[-1]) if m else 0


# ---------------------------------------------------------------------------------------------
# دفترة
# ---------------------------------------------------------------------------------------------
_DAFTRA_SYSTEM = {"pos client", "woocommerce client"}


def map_daftra(rows: list[dict]):
    """يحوّل صفوف تصدير دفترة (Backup_Clients) إلى سجلات موحّدة. يرجع (records, skipped)."""
    # أرقام هاتف مكرّرة عبر عملاء كثيرين = رقم افتراضي/موظف وليس رقم العميل
    freq: dict[str, int] = {}
    for r in rows:
        for k in ("Phone1", "Phone2"):
            d = _digits(r.get(k))
            if d:
                freq[d] = freq.get(d, 0) + 1
    shared = {d for d, n in freq.items() if n >= 4}

    recs, skipped = [], []
    for r in rows:
        src = _s(r.get("ClientNumber"))
        name = _s(r.get("BusinessName")) or _s(f"{_s(r.get('FirstName'))} {_s(r.get('LastName'))}")
        if not name:
            skipped.append({"src_id": src, "name": "", "reason": "بلا اسم"})
            continue
        if name.lower() in _DAFTRA_SYSTEM:
            skipped.append({"src_id": src, "name": name, "reason": "سجل نظام في دفترة (ليس عميلاً حقيقياً)"})
            continue
        warns = []
        # الرقم الضريبي: BusinessNumber1، وأحياناً يُكتب خطأً في خانة الهوية
        vat_raw = _digits(r.get("BusinessNumber1"))
        if not vat_raw:
            alt = _digits(r.get("NationalID"))
            if len(alt) == 15:
                vat_raw = alt
        vat = vat_raw if _VAT_RE.fullmatch(vat_raw or "") else None
        if vat_raw and not vat:
            warns.append(f"رقم ضريبي غير صالح ({vat_raw}) — لم يُستورد")
        cr = _digits(r.get("BusinessNumber2"))
        if not cr or set(cr) == {"0"}:
            cr = None
        elif cr == vat_raw:
            cr = None
        # الهاتف/الجوال
        phones = [d for d in (_digits(r.get("Phone1")), _digits(r.get("Phone2"))) if d and d not in shared and set(d) != {"0"}]
        mobile = next((d for d in phones if _re.fullmatch(r"0?5\d{8}", d)), None)
        rest = [d for d in phones if d != mobile]
        phone = rest[0] if rest else None
        if not mobile and phone:      # لا جوال: ضع الرقم الوحيد في الهاتف فقط
            pass
        # العنوان (دفترة: Address1=رقم المبنى+الشارع، Address2=العنوان المختصر+الرقم الفرعي، City=الحي، State=المدينة)
        a1 = _s(r.get("Address1"))
        bno, street = None, None
        m = _re.match(r"^(\d{4})\s+(.*)$", a1)
        if m:
            bno, street = m.group(1), (m.group(2).strip(" -") or None)
        elif a1 and not _re.fullmatch(r"[-\s]*|المملكة العربية السعودية", a1):
            street = a1.strip(" -") or None
        a2 = _s(r.get("Address2"))
        short, addno = None, None
        m = _re.match(r"^([A-Za-z]{4}\d{4})\s*(\d{4})?$", a2)
        if m:
            short, addno = m.group(1).upper(), m.group(2)
        elif a2 and not _re.fullmatch(r"[-\s]*", a2):
            if bno or street:
                warns.append(f"عنوان مختصر غير مفهوم ({a2}) — تجاهلته")
        # بعض الصفوف تحمل الرقم الفرعي فقط ("​3949")
        if not short and _re.fullmatch(r"\d{4}", a2 or ""):
            addno = a2
        district = _s(r.get("City")) or None
        city = _s(r.get("State")) or None
        postal = _digits(r.get("PostalCode"))
        if postal and not _re.fullmatch(r"\d{5}", postal):
            warns.append(f"رمز بريدي غير صالح ({postal}) — تجاهلته")
            postal = None
        email = _s(r.get("Email"))
        if email and not _re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
            email = ""
        # الائتمان
        try:
            credit = float(_s(r.get("CreditLimitAmount")) or 0)
        except ValueError:
            credit = 0.0
        try:
            terms = int(float(_s(r.get("CreditLimitPeriod")) or 0))
        except ValueError:
            terms = 0
        if not (0 <= terms <= 365):
            terms = 0
        cat = _s(r.get("Category"))
        recs.append({
            "src_id": src, "name": name[:200], "vat": vat, "cr": cr, "mobile": mobile, "phone": phone, "email": email or None,
            "building_no": bno, "street": street, "additional_no": addno, "short_address": short,
            "district": district, "city": city, "postal_code": postal,
            "credit_limit": max(credit, 0.0), "terms": terms, "category": cat or None,
            "active": None,      # لا يوجد عمود حالة في تصدير دفترة
            "warnings": warns,
        })
    return recs, skipped


MAPPERS = {"daftra": map_daftra}
SOURCE_LABEL = {"daftra": "دفترة"}


def _score(r) -> int:
    keys = ("mobile", "phone", "email", "building_no", "street", "additional_no", "short_address", "district", "city",
            "postal_code", "cr")
    s = sum(1 for k in keys if r.get(k))
    s += 1 if r.get("credit_limit") else 0
    s += 1 if r.get("terms") else 0
    return s


def _pick_winner(group):
    """النشط أولاً (إن وُجد دليل)، ثم الأكثر بيانات، ثم الأحدث رقماً."""
    return sorted(group, key=lambda r: (r.get("active") is True, _score(r), _num_key(r["src_id"])), reverse=True)[0]


def _analyze(db: Session, payload: ImportIn):
    if payload.source not in MAPPERS:
        raise HTTPException(400, "مصدر الاستيراد غير مدعوم")
    if len(payload.rows) > MAX_ROWS:
        raise HTTPException(400, f"الملف كبير ({len(payload.rows)} صف) — الحد {MAX_ROWS}")
    if not payload.rows:
        raise HTTPException(400, "الملف فارغ")
    if payload.source == "daftra" and not any(k in payload.rows[0] for k in ("ClientNumber", "BusinessName")):
        raise HTTPException(400, "الأعمدة لا تشبه تصدير عملاء دفترة (ClientNumber / BusinessName)")
    recs, skipped = MAPPERS[payload.source](payload.rows)
    if not recs:
        raise HTTPException(400, "لم أجد بيانات عملاء في الملف")

    # دمج المكرر حسب الرقم الضريبي
    groups: dict[str, list] = {}
    for r in recs:
        if r["vat"]:
            groups.setdefault(r["vat"], []).append(r)
    status = {}
    dup_groups = []
    for vat, g in groups.items():
        if len(g) < 2:
            continue
        w = _pick_winner(g)
        losers = [x for x in g if x is not w]
        for x in losers:
            status[x["src_id"]] = ("dup", w["src_id"])
        dup_groups.append({"vat": vat, "keep": _brief(w), "dropped": [_brief(x) for x in sorted(losers, key=lambda x: -_num_key(x["src_id"]))]})

    ex_vat = {c for (c,) in db.query(Customer.vat_number).filter(Customer.vat_number.isnot(None)).all()}
    ex_names = {_nk(n) for (n,) in db.query(Customer.name).all()}
    inc, exc = set(payload.include_dups), set(payload.exclude)
    to_import, exists, dropped, user_ex = [], [], [], []
    for r in recs:
        st = status.get(r["src_id"])
        if r["src_id"] in exc:
            user_ex.append(r)
        elif st and r["src_id"] not in inc:
            dropped.append(r)
        elif (r["vat"] and r["vat"] in ex_vat) or (not r["vat"] and _nk(r["name"]) in ex_names):
            exists.append(r)
        else:
            to_import.append(r)
    return {"records": recs, "skipped": skipped, "dup_groups": dup_groups, "to_import": to_import, "exists": exists,
            "dropped": dropped, "user_excluded": user_ex}


def _nk(name) -> str:
    return _norm_name(name) or _s(name).lower()


def _brief(r):
    return {"src_id": r["src_id"], "name": r["name"], "mobile": r["mobile"] or r["phone"], "city": r["city"], "score": _score(r)}


@router.post("/preview")
def import_preview(payload: ImportIn, db: Session = Depends(get_db)):
    a = _analyze(db, payload)
    warn_rows = [{"src_id": r["src_id"], "name": r["name"], "warnings": r["warnings"]} for r in a["to_import"] if r["warnings"]]
    return {
        "source": payload.source, "label": SOURCE_LABEL.get(payload.source),
        "total_rows": len(payload.rows),
        "summary": {
            "to_import": len(a["to_import"]),
            "commercial": sum(1 for r in a["to_import"] if r["vat"]),
            "individual": sum(1 for r in a["to_import"] if not r["vat"]),
            "dup_groups": len(a["dup_groups"]),
            "dropped_dups": len(a["dropped"]),
            "already_exists": len(a["exists"]),
            "skipped": len(a["skipped"]),
            "with_warnings": len(warn_rows),
        },
        "dup_groups": a["dup_groups"],
        "skipped": a["skipped"],
        "exists": [{"src_id": r["src_id"], "name": r["name"], "vat": r["vat"]} for r in a["exists"]][:200],
        "warnings": warn_rows[:300],
        "sample": [{"src_id": r["src_id"], "name": r["name"], "vat": r["vat"], "mobile": r["mobile"] or r["phone"], "city": r["city"]}
                   for r in a["to_import"][:15]],
        "note_active": "ملف دفترة لا يحمل عمود حالة (نشط/موقوف)، لذلك اعتُمد السجل الأكثر بياناً ثم الأحدث رقماً.",
    }


@router.post("/commit")
def import_commit(payload: ImportIn, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    a = _analyze(db, payload)
    todo = a["to_import"]
    if not todo:
        raise HTTPException(400, "لا يوجد عملاء جدد لاستيرادهم")
    mx = 0
    for (cd,) in db.query(Customer.code).filter(Customer.code.like("CUS-%")).all():
        m = _re.fullmatch(r"CUS-(\d+)", cd or "")
        if m:
            mx = max(mx, int(m.group(1)))
    acct = get_default_account(db, "receivable")
    label = SOURCE_LABEL.get(payload.source, payload.source)
    created, failed = [], []
    for r in todo:
        data = {
            "name": r["name"], "customer_type": "commercial" if r["vat"] else "individual",
            "mobile": r["mobile"], "phone": r["phone"], "email": r["email"], "vat_number": r["vat"], "cr_number": r["cr"],
            "building_no": r["building_no"], "street": r["street"], "additional_no": r["additional_no"],
            "short_address": r["short_address"], "district": r["district"], "city": r["city"], "postal_code": r["postal_code"],
            "credit_limit": r["credit_limit"], "payment_terms_days": r["terms"],
        }
        note = f"مستورد من {label} — رقم العميل: {r['src_id']}"
        if r["category"]:
            note += f" — التصنيف: {r['category']}"
        merged = [x for x in (a["dup_groups"] or []) if x["keep"]["src_id"] == r["src_id"]]
        if merged:
            note += " — دُمج معه: " + "، ".join(d["src_id"] for d in merged[0]["dropped"] if d["src_id"] not in set(payload.include_dups))
        data["notes"] = note
        try:
            _normalize_profile(db, data)
        except HTTPException as e:
            failed.append({"src_id": r["src_id"], "name": r["name"], "error": e.detail})
            continue
        mx += 1
        c = Customer(code=f"CUS-{mx:06d}", account_code=acct, opening_balance=0, **data)
        db.add(c)
        created.append(c.code)
    _cust_audit(db, "IMPORT", "import", f"استيراد {len(created)} عميل من {label} (مدموج {len(a['dropped'])} مكرر)", current_user)
    db.commit()
    return {"created": len(created), "failed": failed, "skipped_dups": len(a["dropped"]), "already_exists": len(a["exists"]),
            "first_code": created[0] if created else None, "last_code": created[-1] if created else None}
