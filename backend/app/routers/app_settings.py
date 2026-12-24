# -*- coding: utf-8 -*-
"""إعدادات عامة مشتركة. القراءة لكل مستخدم مسجّل (تحتاجها الشاشات)، والتعديل لمن يملك «اعتماد» المشتريات."""
import json
from typing import Any, Dict

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core import purchase_settings as pset
from app.core.security import require_permission
from app.database import get_db
from app.models.audit_log import AuditLog
from app.models.models import AppSetting

router = APIRouter(prefix="/api/app-settings", tags=["Settings"])


class SettingsIn(BaseModel):
    settings: Dict[str, Any]


def _meta(db: Session):
    row = db.query(AppSetting).filter(AppSetting.key == pset.KEY).first()
    return row


@router.get("/purchase")
def get_purchase_settings(db: Session = Depends(get_db)):
    row = _meta(db)
    return {
        "settings": pset.get_settings(db),
        "defaults": pset.DEFAULTS,
        "saved": bool(row),
        "updated_by": row.updated_by if row else None,
        "updated_at": row.updated_at.isoformat() if row and row.updated_at else None,
    }


@router.put("/purchase")
def put_purchase_settings(payload: SettingsIn, db: Session = Depends(get_db),
                          user=Depends(require_permission("purchasing", "approve"))):
    before = pset.get_settings(db)
    merged = {**before, **pset.sanitize(payload.settings)}
    who = getattr(user, "full_name", None) or getattr(user, "username", None) or "مستخدم النظام"
    row = _meta(db)
    if row:
        row.value = json.dumps(merged, ensure_ascii=False)
        row.updated_by = who
    else:
        db.add(AppSetting(key=pset.KEY, value=json.dumps(merged, ensure_ascii=False), updated_by=who))
    changed = {k: [before[k], merged[k]] for k in merged if before.get(k) != merged[k]}
    if changed:
        db.add(AuditLog(entity_type="purchase_settings", entity_id="purchase", action="update", actor=who,
                        details=json.dumps({"summary": "تعديل بيانات المنشأة: " + "، ".join(_CO_LABELS.get(k, k) for k in changed),
                                            "before": {k: v[0] for k, v in changed.items()}, "after": {k: v[1] for k, v in changed.items()}},
                                           ensure_ascii=False)[:3500]))
    db.commit()
    return {"settings": merged, "changed": list(changed.keys())}


# ---------------- الحقول المخصصة لفاتورة المشتريات ----------------
from app.core import custom_fields as cfm  # noqa: E402


class FieldsIn(BaseModel):
    fields: list


@router.get("/purchase-fields")
def get_purchase_fields(db: Session = Depends(get_db)):
    return {"fields": cfm.get_defs(db), "types": cfm.TYPES, "positions": list(cfm.POSITIONS)}


@router.put("/purchase-fields")
def put_purchase_fields(payload: FieldsIn, db: Session = Depends(get_db),
                        user=Depends(require_permission("purchasing", "approve"))):
    fields = cfm.sanitize_defs(payload.fields)
    who = getattr(user, "full_name", None) or getattr(user, "username", None) or "مستخدم النظام"
    val = json.dumps({"fields": fields}, ensure_ascii=False)
    row = db.query(AppSetting).filter(AppSetting.key == cfm.KEY).first()
    if row:
        row.value, row.updated_by = val, who
    else:
        db.add(AppSetting(key=cfm.KEY, value=val, updated_by=who))
    db.add(AuditLog(entity_type="purchase_settings", entity_id="custom_fields", action="update", actor=who,
                    details=json.dumps([f["label"] for f in fields], ensure_ascii=False)[:2000]))
    db.commit()
    return {"fields": fields}


# ---------------- بيانات المنشأة (للفاتورة المطبوعة ورمز QR الزكاة والضريبة) ----------------
COMPANY_KEY = "company_profile"
COMPANY_FIELDS = ["name_ar", "name_en", "activity", "vat_number", "cr_number", "address", "building_no", "street", "additional_no",
                  "district", "city", "postal_code", "short_address", "phone", "mobile", "email", "website",
                  "bank_name", "bank_account_name", "iban", "invoice_footer", "invoice_terms"]
_CO_LABELS = {"name_ar": "الاسم", "name_en": "الاسم الإنجليزي", "activity": "النشاط", "vat_number": "الرقم الضريبي", "cr_number": "السجل التجاري",
              "building_no": "رقم المبنى", "street": "الشارع", "additional_no": "الرقم الفرعي", "district": "الحي", "city": "المدينة",
              "postal_code": "الرمز البريدي", "short_address": "العنوان المختصر", "phone": "الهاتف", "mobile": "الجوال", "email": "البريد",
              "website": "الموقع", "bank_name": "البنك", "bank_account_name": "اسم الحساب", "iban": "الآيبان", "invoice_footer": "تذييل الفاتورة",
              "invoice_terms": "الشروط والأحكام", "logo": "الشعار", "address": "العنوان"}
COMPANY_LONG = {"invoice_footer": 300, "invoice_terms": 1500}
COMPANY_LOGO_MAX = 450_000   # حرف base64 (~330KB صورة)


def _vat_ok(v: str) -> bool:
    """الرقم الضريبي السعودي: 15 رقماً يبدأ بـ 3 وينتهي بـ 3."""
    return len(v) == 15 and v.isdigit() and v[0] == "3" and v[-1] == "3"


def _company_load(db) -> dict:
    row = db.query(AppSetting).filter(AppSetting.key == COMPANY_KEY).first()
    data = {}
    if row and row.value:
        try:
            data = json.loads(row.value)
        except ValueError:
            data = {}
    return data


@router.get("/company")
def get_company(db: Session = Depends(get_db)):
    data = _company_load(db)
    out = {k: data.get(k, "") for k in COMPANY_FIELDS}
    out["logo"] = data.get("logo", "")
    return out


@router.put("/company")
def put_company(payload: SettingsIn, db: Session = Depends(get_db), user=Depends(require_permission("sales", "approve"))):
    """يدمج الحقول المرسلة فقط مع المحفوظ (فالإرسال الجزئي لا يمسح بقية البيانات)."""
    import re
    from fastapi import HTTPException
    before = _company_load(db)
    clean = {k: before.get(k, "") for k in COMPANY_FIELDS}
    tr = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")
    for k in COMPANY_FIELDS:
        if k in payload.settings:
            v = str(payload.settings.get(k) or "").strip()[:COMPANY_LONG.get(k, 200)]
            if k in ("vat_number", "cr_number", "building_no", "additional_no", "postal_code", "phone", "mobile", "iban"):
                v = v.translate(tr).replace(" ", "")
            if k in ("short_address", "iban"):
                v = v.upper()
            clean[k] = v
    if clean["vat_number"] and not _vat_ok(clean["vat_number"]):
        raise HTTPException(400, "الرقم الضريبي غير صحيح — يجب أن يكون 15 رقماً يبدأ بالرقم 3 وينتهي بالرقم 3")
    if not clean["name_ar"]:
        raise HTTPException(400, "اسم المنشأة إجباري")
    if clean["postal_code"] and not re.fullmatch(r"\d{5}", clean["postal_code"]):
        raise HTTPException(400, "الرمز البريدي يجب أن يكون 5 أرقام")
    for k, lbl in (("building_no", "رقم المبنى"), ("additional_no", "الرقم الفرعي")):
        if clean[k] and not re.fullmatch(r"\d{4}", clean[k]):
            raise HTTPException(400, f"{lbl} يجب أن يكون 4 أرقام")
    if clean["short_address"] and not re.fullmatch(r"[A-Z]{4}\d{4}", clean["short_address"]):
        raise HTTPException(400, "العنوان المختصر: 4 أحرف إنجليزية ثم 4 أرقام (مثال RRRD2929)")
    if clean["iban"] and not re.fullmatch(r"SA\d{22}", clean["iban"]):
        raise HTTPException(400, "رقم الآيبان السعودي: SA يتبعها 22 رقماً")
    if clean["email"] and "@" not in clean["email"]:
        raise HTTPException(400, "البريد الإلكتروني غير صحيح")
    logo = before.get("logo", "")
    if "logo" in payload.settings:
        lg = str(payload.settings.get("logo") or "")
        if lg and not re.match(r"^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$", lg):
            raise HTTPException(400, "الشعار يجب أن يكون صورة PNG أو JPG أو WEBP")
        if len(lg) > COMPANY_LOGO_MAX:
            raise HTTPException(400, "حجم الشعار كبير — الحد الأقصى حوالي 300 كيلوبايت")
        logo = lg
    clean["logo"] = logo
    who = getattr(user, "full_name", None) or getattr(user, "username", None) or "مستخدم النظام"
    row = db.query(AppSetting).filter(AppSetting.key == COMPANY_KEY).first()
    if row:
        row.value = json.dumps(clean, ensure_ascii=False)
        row.updated_by = who
    else:
        db.add(AppSetting(key=COMPANY_KEY, value=json.dumps(clean, ensure_ascii=False), updated_by=who))
    changed = {k: [before.get(k, ""), clean[k]] for k in clean if k != "logo" and before.get(k, "") != clean[k]}
    if before.get("logo", "") != logo:
        changed["logo"] = ["[شعار]" if before.get("logo") else "", "[شعار جديد]" if logo else "[محذوف]"]
    if changed:
        db.add(AuditLog(entity_type="company_profile", entity_id="company", action="update", actor=who,
                        details=json.dumps({"summary": "تعديل بيانات المنشأة: " + "، ".join(_CO_LABELS.get(k, k) for k in changed),
                                            "before": {k: v[0] for k, v in changed.items()}, "after": {k: v[1] for k, v in changed.items()}},
                                           ensure_ascii=False)[:3500]))
    db.commit()
    return clean


# ---------------------------------------------------------------------------
# قوالب الطباعة (v96): تُخزَّن كوثيقة JSON واحدة {"templates":[...]}
# ---------------------------------------------------------------------------
PT_KEY = "print_templates"
PT_MAX = 400_000
PT_SIZES = {"a4", "a5", "t80", "t58"}


@router.get("/print-templates")
def get_print_templates(db: Session = Depends(get_db)):
    row = db.query(AppSetting).filter(AppSetting.key == PT_KEY).first()
    try:
        data = json.loads(row.value) if row and row.value else {}
    except ValueError:
        data = {}
    return {"templates": data.get("templates", []), "updated_by": getattr(row, "updated_by", None) if row else None}


@router.put("/print-templates")
def put_print_templates(payload: dict, db: Session = Depends(get_db), user=Depends(require_permission("sales", "approve"))):
    from fastapi import HTTPException
    tpls = payload.get("templates")
    if not isinstance(tpls, list):
        raise HTTPException(400, "صيغة القوالب غير صحيحة")
    clean, seen = [], set()
    defaults = {}
    for t in tpls:
        if not isinstance(t, dict):
            continue
        tid = str(t.get("id") or "").strip()[:40]
        typ = str(t.get("type") or "").strip()[:40]
        name = str(t.get("name") or "").strip()[:80]
        cfg = t.get("cfg")
        if not tid or not typ or not name or not isinstance(cfg, dict) or tid in seen:
            raise HTTPException(400, "قالب غير صالح (معرّف/نوع/اسم/إعدادات)")
        size = ((cfg.get("paper") or {}).get("size")) or "a4"
        if size not in PT_SIZES:
            raise HTTPException(400, "مقاس الورق غير مدعوم")
        seen.add(tid)
        is_def = bool(t.get("is_default"))
        if is_def:
            if defaults.get(typ):           # افتراضي واحد فقط لكل نوع ومقاس
                is_def = False
            defaults[typ] = True
        clean.append({"id": tid, "type": typ, "name": name, "is_default": is_def, "cfg": cfg, "updated": str(t.get("updated") or "")[:30]})
    blob = json.dumps({"templates": clean}, ensure_ascii=False)
    if len(blob) > PT_MAX:
        raise HTTPException(400, "حجم القوالب كبير جداً — احذف قوالب غير مستخدمة")
    who = getattr(user, "full_name", None) or getattr(user, "username", None) or "مستخدم النظام"
    row = db.query(AppSetting).filter(AppSetting.key == PT_KEY).first()
    old_ids = set()
    if row:
        try:
            old_ids = {t.get("id") for t in json.loads(row.value or "{}").get("templates", [])}
        except ValueError:
            pass
        row.value = blob
        row.updated_by = who
    else:
        db.add(AppSetting(key=PT_KEY, value=blob, updated_by=who))
    new_ids = {t["id"] for t in clean}
    added, removed = len(new_ids - old_ids), len(old_ids - new_ids)
    db.add(AuditLog(entity_type="print_templates", entity_id="all", action="update", actor=who,
                    details=json.dumps({"summary": f"حفظ قوالب الطباعة ({len(clean)} قالب" + (f"، +{added}" if added else "") + (f"، -{removed}" if removed else "") + ")"}, ensure_ascii=False)))
    db.commit()
    return {"templates": clean}


# ================= إعدادات المبيعات =================
SS_KEY = "sales_settings"
SS_DEFAULTS = {"defaultTaxType": "", "taxCalcMethod": "exclusive", "confirmExempt": True,
               "roundMode": "none", "roundStep": 0.05,
               "discountsEnabled": False, "discountScope": "both", "allowBelowCost": True, "belowCostItems": [], "chargesEnabled": False, "chargeTypes": [],
               "specialCasesEnabled": True, "specialCaseStyles": {},
               "specialCases": ["عميل مميز", "بيع بخسارة", "عينة / هدية", "تحت المراجعة", "طلب خاص"]}


def _ss_get(db: Session):
    row = db.query(AppSetting).filter(AppSetting.key == SS_KEY).first()
    cur = dict(SS_DEFAULTS)
    if row and row.value:
        try:
            cur.update({k: v for k, v in json.loads(row.value).items() if k in SS_DEFAULTS})
        except Exception:
            pass
    return row, cur


def can_below_cost(user) -> bool:
    """مدير النظام أو من يملك صلاحية «إدارة الأصناف المسموح بيعها بأقل من التكلفة»."""
    from app.core.permissions import has_permission
    from app.core.security import user_permissions
    try:
        role = getattr(user, "role_rel", None)
        if role is not None and getattr(role, "code", None) == "admin" and getattr(role, "is_active", True):
            return True
        return has_permission(user_permissions(user), "sales_below_cost", "view")
    except Exception:
        return False


@router.get("/sales")
def get_sales_settings(db: Session = Depends(get_db)):
    row, cur = _ss_get(db)
    return {"settings": cur, "defaults": SS_DEFAULTS, "saved": bool(row),
            "updated_by": row.updated_by if row else None}


@router.put("/sales")
def put_sales_settings(payload: SettingsIn, db: Session = Depends(get_db),
                       user=Depends(require_permission("sales", "approve"))):
    from fastapi import HTTPException
    from app.models.models import TaxType
    row, before = _ss_get(db)
    inc = payload.settings or {}
    new = dict(before)
    if "defaultTaxType" in inc:
        code = str(inc["defaultTaxType"] or "").strip()
        if code and not db.query(TaxType).filter(TaxType.code == code, TaxType.is_active.is_(True)).first():
            raise HTTPException(400, "نوع الضريبة غير موجود أو غير مفعّل")
        new["defaultTaxType"] = code
    if "taxCalcMethod" in inc:
        if inc["taxCalcMethod"] not in ("exclusive", "inclusive"):
            raise HTTPException(400, "طريقة الاحتساب غير صحيحة")
        new["taxCalcMethod"] = inc["taxCalcMethod"]
    if "confirmExempt" in inc:
        new["confirmExempt"] = bool(inc["confirmExempt"])
    if "roundMode" in inc:
        if inc["roundMode"] not in ("none", "nearest", "up", "down"):
            raise HTTPException(400, "نمط التقريب غير صحيح")
        new["roundMode"] = inc["roundMode"]
    if "roundStep" in inc:
        try:
            st = float(inc["roundStep"])
        except Exception:
            st = 0
        if st not in (0.01, 0.05, 0.1, 0.25, 0.5, 1.0):
            raise HTTPException(400, "خطوة التقريب غير مدعومة")
        new["roundStep"] = st
    if "specialCases" in inc:
        lst = []
        for x in (inc["specialCases"] or []):
            x = str(x).strip()[:30]
            if x and x not in lst:
                lst.append(x)
        new["specialCases"] = lst[:30]
    if "specialCasesEnabled" in inc:
        new["specialCasesEnabled"] = bool(inc["specialCasesEnabled"])
    if "specialCaseStyles" in inc:
        import re as _re
        st = {}
        for k, v in (inc["specialCaseStyles"] or {}).items():
            k = str(k).strip()[:30]
            if not k or not isinstance(v, dict):
                continue
            col = str(v.get("color") or "")
            if not _re.fullmatch(r"#[0-9a-fA-F]{6}", col):
                col = "#64748b"
            shape = v.get("shape") if v.get("shape") in ("pill", "square", "outline", "tag") else "pill"
            st[k] = {"color": col, "icon": str(v.get("icon") or "")[:4], "shape": shape}
        new["specialCaseStyles"] = st
    if "chargesEnabled" in inc:
        new["chargesEnabled"] = bool(inc["chargesEnabled"])
    if "chargeTypes" in inc:
        from app.models.models import Account
        out, used = [], set()
        for i, t in enumerate((inc["chargeTypes"] or [])[:30]):
            if not isinstance(t, dict):
                continue
            name = str(t.get("name") or "").strip()[:60]
            if not name:
                raise HTTPException(400, "اسم الرسم مطلوب")
            mode = t.get("mode")
            if mode not in ("inside", "outside"):
                raise HTTPException(400, f"نوع المعالجة غير صحيح للرسم «{name}»")
            acc = str(t.get("account") or "").strip()
            if mode == "outside" and not acc:
                raise HTTPException(400, f"الرسم «{name}» خارج الفاتورة: اختر حساب الإيراد (مثل إيرادات أخرى)")
            if acc and not db.query(Account).filter(Account.code == acc).first():
                raise HTTPException(400, f"حساب الرسم «{name}» غير موجود بدليل الحسابات")
            code = str(t.get("code") or "").strip()[:30] or f"CH{i + 1}"
            while code in used:
                code += "x"
            used.add(code)
            try:
                da = max(float(t.get("default_amount") or 0), 0)
            except (TypeError, ValueError):
                da = 0
            out.append({"code": code, "name": name, "mode": mode, "account": acc, "default_amount": da})
        new["chargeTypes"] = out
    if "allowBelowCost" in inc:
        new["allowBelowCost"] = bool(inc["allowBelowCost"])
    if "belowCostItems" in inc:
        seen = []
        for c in (inc["belowCostItems"] or [])[:500]:
            c = str(c).strip()[:50]
            if c and c not in seen:
                seen.append(c)
        new["belowCostItems"] = seen
    if "discountsEnabled" in inc:
        new["discountsEnabled"] = bool(inc["discountsEnabled"])
    if "discountScope" in inc:
        if inc["discountScope"] not in ("line", "invoice", "both"):
            raise HTTPException(400, "نطاق الخصم غير صحيح")
        new["discountScope"] = inc["discountScope"]
    if (new.get("allowBelowCost") != before.get("allowBelowCost") or new.get("belowCostItems") != before.get("belowCostItems")) and not can_below_cost(user):
        raise HTTPException(403, "ليس لديك صلاحية تعديل إعدادات البيع بأقل من التكلفة")
    who = getattr(user, "full_name", None) or getattr(user, "username", None) or "مستخدم النظام"
    if row:
        row.value = json.dumps(new, ensure_ascii=False); row.updated_by = who
    else:
        db.add(AppSetting(key=SS_KEY, value=json.dumps(new, ensure_ascii=False), updated_by=who))
    labels = {"defaultTaxType": "نوع الضريبة الافتراضي", "taxCalcMethod": "طريقة الاحتساب", "confirmExempt": "تأكيد البنود المعفاة", "roundMode": "نمط التقريب", "roundStep": "خطوة التقريب", "specialCases": "الحالات الخاصة", "specialCasesEnabled": "تفعيل الحالات الخاصة", "specialCaseStyles": "ألوان/أشكال الحالات", "discountsEnabled": "تفعيل الخصومات", "allowBelowCost": "السماح بالبيع بأقل من التكلفة", "belowCostItems": "أصناف مسموح بيعها بأقل من التكلفة", "discountScope": "نطاق الخصم", "chargesEnabled": "تفعيل الرسوم الإضافية", "chargeTypes": "أنواع الرسوم الإضافية"}
    ch = [k for k in new if new[k] != before.get(k)]
    if ch:
        db.add(AuditLog(entity_type="sales_settings", entity_id="all", action="update", actor=who,
                        details=json.dumps({"summary": "تعديل إعدادات المبيعات: " + "، ".join(labels[k] for k in ch), "before": {labels[k]: before.get(k) for k in ch}, "after": {labels[k]: new[k] for k in ch}}, ensure_ascii=False)))
    db.commit()
    return {"settings": new, "changed": ch}
