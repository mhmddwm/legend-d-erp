# -*- coding: utf-8 -*-
"""سجل نشاط المستخدمين (v112): من فعل ماذا ومتى.
- middleware يسجّل تلقائياً كل عملية كتابة (POST/PUT/PATCH/DELETE) على /api ناجحة،
  وكذلك محاولات الرفض 403 (تجاوز الصلاحيات).
- أحداث الدخول وتغيير كلمة المرور تُسجَّل صراحةً من راوتر المصادقة.
- لا يُخزَّن محتوى الطلب إطلاقاً.
- تنظيف تلقائي: تُحذف السجلات الأقدم من 180 يوماً (حتى لا تكبر قاعدة Supabase المجانية)."""
import logging
import random
from datetime import datetime, timedelta, timezone

from starlette.concurrency import run_in_threadpool

from app.database import SessionLocal
from app.models.activity_log import ActivityLog

logger = logging.getLogger("uvicorn.error")

RETENTION_DAYS = 180
_MUTATING = {"POST", "PUT", "PATCH", "DELETE"}
_SKIP_PREFIXES = ("/api/auth/", "/api/ai", "/api/activity-log")
_SKIP_SUFFIXES = ("/preview", "/detect", "/validate", "/check", "/search", "/calc", "/calculate", "/estimate")

_VERBS = {
    "reset-password": ("security", "إعادة تعيين كلمة مرور"),
    "toggle-active": ("security", "تفعيل/إيقاف حساب"),
    "unlock": ("security", "فك قفل حساب"),
    "force-logout": ("security", "إنهاء جلسات مستخدم"),
    "post": ("post", "ترحيل"),
    "approve": ("approve", "اعتماد"),
    "cancel": ("cancel", "إلغاء"),
    "void": ("cancel", "إلغاء"),
    "commit": ("create", "استيراد/حفظ دفعة"),
    "import-batch": ("create", "استيراد دفعة"),
    "pay": ("create", "سداد"),
}
_BY_METHOD = {"POST": ("create", "إنشاء"), "PUT": ("edit", "تعديل"),
              "PATCH": ("edit", "تعديل"), "DELETE": ("delete", "حذف")}


def client_ip(request) -> str:
    xff = request.headers.get("x-forwarded-for")
    if xff:
        return xff.split(",")[0].strip()[:60]
    return (request.client.host if request.client else "")[:60]


def _module_label(key):
    try:
        from app.core.permissions import MODULES
        for m in MODULES:
            if m["key"] == key:
                return m["name_ar"]
    except Exception:
        pass
    return key or ""


def _utcnow():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def write_activity(*, action, user_id=None, user_name=None, ip=None, method=None, path=None,
                   module=None, status_code=None, summary=None, db=None):
    """يكتب سجلاً واحداً. لا يرفع أي استثناء أبداً (السجل لا يجب أن يكسر العملية)."""
    own = db is None
    s = db or SessionLocal()
    try:
        if user_id and not user_name:
            from app.models.user import User
            u = s.get(User, user_id)
            user_name = (u.full_name if u else None)
        s.add(ActivityLog(
            created_at=_utcnow(), user_id=user_id, user_name=(user_name or None) and user_name[:150],
            ip=ip, method=method, path=(path or "")[:300] or None, module=module, action=action,
            status_code=status_code, summary=(summary or "")[:300] or None))
        if random.randint(1, 100) == 1:
            s.query(ActivityLog).filter(
                ActivityLog.created_at < _utcnow() - timedelta(days=RETENTION_DAYS)
            ).delete(synchronize_session=False)
        s.commit()
    except Exception as e:  # noqa: BLE001
        logger.warning("activity log failed: %s", e)
        try:
            s.rollback()
        except Exception:
            pass
    finally:
        if own:
            s.close()


def _describe(method, path, status_code):
    from app.core.security import resolve_route_permission
    resolved = resolve_route_permission(method, path)
    module = resolved[0] if resolved else None
    segs = [x for x in path.split("/") if x][1:]  # بدون "api"
    last = segs[-1] if segs else ""
    action, verb = _BY_METHOD.get(method, ("edit", "عملية"))
    for key, (a, v) in _VERBS.items():
        if key in segs[-2:] and key == last:
            action, verb = a, v
            break
    if status_code == 403:
        action, verb = "denied", "محاولة مرفوضة (لا صلاحية): " + verb
    target = ""
    for x in reversed(segs):
        if x not in _VERBS and x != (segs[0] if segs else "") and not x.isalpha():
            target = x
            break
    summary = f"{verb} — {_module_label(module)}"
    if target:
        summary += f" — {target}"
    return module, action, summary


async def activity_middleware(request, call_next):
    response = await call_next(request)
    try:
        path = request.url.path
        method = request.method
        if method in _MUTATING and path.startswith("/api/") and not path.startswith(_SKIP_PREFIXES) \
                and not path.rstrip("/").endswith(_SKIP_SUFFIXES):
            sc = response.status_code
            if sc < 400 or sc == 403:
                from app.core.security import decode_token_payload
                uid = None
                h = request.headers.get("authorization", "")
                if h.lower().startswith("bearer "):
                    tp = decode_token_payload(h[7:].strip())
                    uid = tp["user_id"] if tp else None
                module, action, summary = _describe(method, path, sc)
                await run_in_threadpool(
                    lambda: write_activity(action=action, user_id=uid, ip=client_ip(request), method=method,
                                           path=path, module=module, status_code=sc, summary=summary))
    except Exception as e:  # noqa: BLE001
        logger.warning("activity middleware failed: %s", e)
    return response
