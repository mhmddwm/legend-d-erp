# -*- coding: utf-8 -*-
"""
أدوات الأمان — LEGEND D ERP (PF-01.3)
======================================
1) تجزئة كلمات المرور (bcrypt عبر passlib).
2) مصادقة JWT حقيقية: تسجيل دخول ← رمز وصول (Bearer) ← التحقق في كل طلب.
3) فرض الصلاحيات مركزياً: `enforce_route_permission` يُربط عند تضمين كل راوتر
   في main.py، فيحوّل (مسار الطلب + نوع الطلب) إلى (وحدة + إجراء) ويتحقق من
   صلاحية دور المستخدم — دون الحاجة لتعديل مئات المسارات واحداً واحداً.
4) `require_permission(module, action)` و`require_admin` لحماية مسار بعينه.

متغيرات البيئة:
  JWT_SECRET                  سر توقيع الرموز (إلزامي بالإنتاج، 32 حرفاً فأكثر)
  ACCESS_TOKEN_EXPIRE_MINUTES مدة صلاحية الرمز بالدقائق (الافتراضي 480 = 8 ساعات)
"""

import logging
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

import jwt
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from passlib.context import CryptContext
from sqlalchemy.orm import Session, joinedload

from app.core.permissions import has_permission
from app.database import get_db

logger = logging.getLogger("uvicorn.error")

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "480"))

_secret = os.getenv("JWT_SECRET", "").strip()
if not _secret:
    # بدون سر ثابت تُفقد الجلسات عند كل إعادة تشغيل — مقبول للتجربة فقط.
    _secret = secrets.token_urlsafe(48)
    logger.warning(
        "JWT_SECRET غير مضبوط في .env — تم توليد سر مؤقت. "
        "ستنتهي كل الجلسات عند إعادة تشغيل الخادم. اضبطه قبل النشر."
    )
elif len(_secret) < 32:
    logger.warning("JWT_SECRET قصير (أقل من 32 حرفاً) — استخدم سراً أقوى.")
JWT_SECRET = _secret

_bearer = HTTPBearer(auto_error=False)


# ---------------------------------------------------------------- كلمات المرور
def hash_password(plain_password: str) -> str:
    return pwd_context.hash(plain_password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        return pwd_context.verify(plain_password, password_hash)
    except Exception:
        return False


# ---------------------------------------------------------------------- الرموز
def create_access_token(user_id: int, token_version: int = 0) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "tv": int(token_version or 0),
        "iat": now,
        "exp": now + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def decode_token_payload(token: str) -> Optional[dict]:
    """يرجع {"user_id", "tv"} أو None إن كان الرمز غير صالح."""
    try:
        data = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        return {"user_id": int(data["sub"]), "tv": int(data.get("tv", 0))}
    except Exception:
        return None


def decode_access_token(token: str) -> Optional[int]:
    d = decode_token_payload(token)
    return d["user_id"] if d else None


# ----------------------------------------------------------- سياسة كلمة المرور
_COMMON_PASSWORDS = {
    "12345678", "123456789", "1234567890", "password", "password1", "password123",
    "qwertyui", "qwerty123", "11111111", "00000000", "abc12345", "admin123", "admin1234",
    "iloveyou1", "letmein123", "welcome1", "welcome123",
}


def validate_password_strength(pw: str, email: str = "") -> None:
    """ترفع HTTPException(400) برسالة عربية واضحة إن كانت كلمة المرور ضعيفة."""
    pw = pw or ""
    if len(pw) < 8:
        raise HTTPException(status_code=400, detail="كلمة المرور يجب ألا تقل عن 8 أحرف")
    if not any(c.isalpha() for c in pw) or not any(c.isdigit() for c in pw):
        raise HTTPException(status_code=400, detail="كلمة المرور يجب أن تحتوي على حروف وأرقام معاً")
    if pw.lower() in _COMMON_PASSWORDS:
        raise HTTPException(status_code=400, detail="كلمة المرور شائعة وسهلة التخمين — اختر غيرها")
    local = (email or "").split("@")[0].strip().lower()
    if local and len(local) >= 4 and local in pw.lower():
        raise HTTPException(status_code=400, detail="كلمة المرور لا يجب أن تتضمن اسم البريد الإلكتروني")


# ------------------------------------------------------------ المستخدم الحالي
def get_current_user(
    creds: Optional[HTTPAuthorizationCredentials] = Depends(_bearer),
    db: Session = Depends(get_db),
):
    """يتطلب رمز Bearer صالحاً ومستخدماً فعّالاً، وإلا 401."""
    unauthorized = HTTPException(
        status_code=401,
        detail="الجلسة منتهية أو غير صالحة — سجّل الدخول من جديد",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if creds is None or creds.scheme.lower() != "bearer":
        raise unauthorized
    tp = decode_token_payload(creds.credentials)
    if tp is None:
        raise unauthorized
    user_id = tp["user_id"]

    from app.models.user import User  # تفادي الاستيراد الدائري

    user = (
        db.query(User)
        .options(joinedload(User.role_rel))
        .filter(User.id == user_id)
        .first()
    )
    if user is None:
        raise unauthorized
    # إنهاء الجلسات: رفع token_version يُبطل كل الرموز الأقدم
    if int(getattr(user, "token_version", 0) or 0) != tp["tv"]:
        raise unauthorized
    if not user.is_active:
        raise HTTPException(status_code=403, detail="الحساب موقوف")
    return user


def user_permissions(user) -> dict:
    role = user.role_rel
    if role is None or not role.is_active:
        return {}
    from app.core.permissions import migrate_legacy, derive_parents
    return derive_parents(migrate_legacy(role.permissions or {}))


def require_permission(module: str, action: str):
    """حماية مسار بعينه: `user=Depends(require_permission("purchasing","view"))`."""

    def _check(current_user=Depends(get_current_user)):
        if not has_permission(user_permissions(current_user), module, action):
            raise HTTPException(status_code=403, detail="لا تملك صلاحية كافية لهذا الإجراء")
        return current_user

    return _check


def require_admin(current_user=Depends(get_current_user)):
    role = current_user.role_rel
    if role is None or role.code != "admin" or not role.is_active:
        raise HTTPException(status_code=403, detail="هذا الإجراء لمدير النظام فقط")
    return current_user


# ------------------------------------------------- الفرض المركزي على كل الراوترات
# بادئة المسار ← مفتاح الوحدة في كتالوج الصلاحيات (app/core/permissions.py)
ROUTE_MODULES = [
    # ---- الإعدادات المشتركة (الأدق أولاً)
    ("/api/app-settings/purchase", "pur_settings"),
    ("/api/app-settings/sales", "sal_settings"),
    ("/api/app-settings/print-templates", "ptm_print"),
    ("/api/app-settings/company", "gen_account"),
    ("/api/app-settings", "general_settings"),
    # ---- الحسابات
    ("/api/accounts", "acc_tree"),
    ("/api/journal", "acc_journal"),
    ("/api/cost-centers", "acc_cost"),
    ("/api/tax-types", "acc_taxes"),
    ("/api/account-settings", "acc_settings"),
    # ---- المشتريات
    ("/api/purchase-docs/pr", "pur_request"),
    ("/api/purchase-docs/rfq", "pur_rfq"),
    ("/api/purchase-orders", "pur_orders"),
    ("/api/grn", "pur_grn"),
    ("/api/purchase-invoices", "pur_invoices"),
    ("/api/service-purchase-invoices", "pur_invoices"),
    ("/api/purchase-returns", "pur_returns"),
    ("/api/suppliers", "pur_suppliers"),
    ("/api/supplier-payments", "pur_payments"),
    ("/api/ai", "purchasing"),
    ("/api/purchase-edits", "purchasing"),
    ("/api/doc-links", "purchasing"),
    ("/api/audit", "purchasing"),
    ("/api/purchase-docs", "purchasing"),
    # ---- المبيعات
    ("/api/sales-quotes", "sal_quotes"),
    ("/api/sales-orders", "sal_orders"),
    ("/api/delivery-notes", "sal_delivery"),
    ("/api/sales-invoices", "sal_invoices"),
    ("/api/service-sales-invoices", "sal_invoices"),
    ("/api/sales-smart", "sal_invoices"),
    ("/api/sales-returns", "sal_returns"),
    ("/api/customer-receipts", "sal_payments"),
    ("/api/import-center", "data_import"),
    # ---- العملاء
    ("/api/pos/customers", "pos_cashier"),
    ("/api/customers", "cus_manage"),
    # ---- المخزون
    ("/api/stock-moves/policy", "sal_settings"),
    ("/api/stock-moves", "inv_moves"),
    ("/api/items", "inv_items"),
    ("/api/stocktakes", "inv_stocktake"),
    ("/api/categories", "inv_settings"),
    ("/api/brands", "inv_settings"),
    ("/api/unit-templates", "inv_settings"),
    ("/api/price-lists", "inv_prices"),
    ("/api/services", "inv_services"),
    ("/api/warehouses", "inv_warehouses"),
    ("/api/warehouse-stock", "inv_warehouses"),
    ("/api/warehouse-locations", "inv_warehouses"),
    ("/api/health-check", "inv_health"),
    # ---- المالية وطرق الدفع
    ("/api/payment-methods", "fin_methods"),
    # ---- نقاط البيع (تفصيل خاص في resolve_route_permission)
    ("/api/pos", "pos_cashier"),
    # ---- التقارير
    ("/api/reports", "rep_gl"),
    # ---- الإعدادات والمستخدمون
    ("/api/branches", "general_settings"),
    ("/api/system", "general_settings"),
    ("/api/users", "usr_users"),
    ("/api/activity-log", "usr_users"),
    ("/api/role-limits", "usr_roles"),
    ("/api/roles", "usr_roles"),
    ("/api/permissions", "usr_roles"),
]

# بيانات مرجعية (قراءة فقط): تكفي المصادقة لقراءتها، لأن شاشات كثيرة تحتاجها
# كقوائم اختيار (صنف، عميل، حساب...). الكتابة عليها تتطلب صلاحية الوحدة.
LOOKUP_READ_PREFIXES = (
    "/api/accounts", "/api/cost-centers", "/api/tax-types", "/api/branches",
    "/api/items", "/api/categories", "/api/brands", "/api/unit-templates",
    "/api/price-lists", "/api/services", "/api/suppliers", "/api/customers",
    "/api/warehouses", "/api/warehouse-locations", "/api/app-settings",
    "/api/payment-methods", "/api/permissions/catalog", "/api/pos/settings",
)

_METHOD_ACTIONS = {
    "GET": "view", "HEAD": "view", "OPTIONS": "view",
    "POST": "create", "PUT": "edit", "PATCH": "edit", "DELETE": "delete",
}


def _under(path: str, prefix: str) -> bool:
    return path == prefix or path.startswith(prefix + "/")


def resolve_route_permission(method: str, path: str):
    """يرجع (module, action) للطلب، أو None إن كان المسار غير مسجَّل."""
    module = next((m for p, m in ROUTE_MODULES if _under(path, p)), None)
    if module is None:
        return None
    method = method.upper()
    if module == "pos_cashier" and not _under(path, "/api/pos/customers"):
        if _under(path, "/api/pos/settings"):
            module = "pos_settings" if method not in ("GET", "HEAD", "OPTIONS") else "pos_cashier"
        elif _under(path, "/api/pos/reports"):
            module = "pos_reports"
        elif path in ("/api/pos/sessions", "/api/pos/sessions/search") or path.endswith("/details") or (path.startswith("/api/pos/sessions/") and path.endswith("/sales")) \
                or (method == "DELETE" and path.startswith("/api/pos/sessions/")):
            module = "pos_sessions"
    action = _METHOD_ACTIONS.get(method, "edit")
    if "approve" in path.lower():
        action = "approve"
    return module, action


def enforce_route_permission(
    request: Request,
    current_user=Depends(get_current_user),
):
    """Dependency عام تُربط به كل الراوترات المحمية في main.py."""
    if request.method == "OPTIONS":
        return current_user
    path = request.url.path.rstrip("/") or "/"
    if getattr(current_user, "must_change_password", False) is True:
        raise HTTPException(status_code=403, detail="يجب تغيير كلمة المرور أولاً قبل المتابعة",
                            headers={"X-Must-Change-Password": "1"})
    resolved = resolve_route_permission(request.method, path)
    if resolved is None:
        # مسار غير مصنَّف: نرفضه بدل أن نتركه مفتوحاً (إغلاق افتراضي آمن)
        if getattr(current_user.role_rel, "code", None) == "admin":
            return current_user
        raise HTTPException(status_code=403, detail="مسار غير مصنَّف أمنياً")
    module, action = resolved
    if (
        action == "view"
        and any(_under(path, p) for p in LOOKUP_READ_PREFIXES)
    ):
        return current_user
    if not has_permission(user_permissions(current_user), module, action):
        raise HTTPException(status_code=403, detail="لا تملك صلاحية كافية لهذا الإجراء")
    return current_user
