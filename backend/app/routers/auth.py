# -*- coding: utf-8 -*-
"""
راوتر المصادقة — LEGEND D ERP (PF-01.3)
  POST /api/auth/login            تسجيل الدخول ← رمز JWT
  GET  /api/auth/me               بيانات المستخدم الحالي وصلاحياته
  POST /api/auth/change-password  تغيير كلمة مرور المستخدم الحالي
"""
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.core.security import (
    ACCESS_TOKEN_EXPIRE_MINUTES,
    create_access_token,
    get_current_user,
    hash_password,
    user_permissions,
    validate_password_strength,
    verify_password,
)
from app.activity import client_ip, write_activity
from app.database import get_db
from app.models.user import User

router = APIRouter(prefix="/api/auth", tags=["Auth"])

# ---- حد محاولات الدخول الفاشلة (في الذاكرة — يكفي لخادم واحد) ----
MAX_FAILED_ATTEMPTS = 5
LOCK_SECONDS = 300
# قفل الحساب نفسه (محفوظ بقاعدة البيانات، يصمد أمام إعادة تشغيل الخادم)
ACCOUNT_MAX_FAILS = 5
ACCOUNT_LOCK_MINUTES = 15


def _now():
    return datetime.now(timezone.utc).replace(tzinfo=None)
_failed: dict = defaultdict(list)  # key -> [timestamps]

# تجزئة وهمية لتساوي زمن الرد سواء وُجد البريد أم لا
_DUMMY_HASH = hash_password("not-a-real-password")


def _key(email: str, request: Request) -> str:
    ip = request.client.host if request.client else "?"
    return f"{email}|{ip}"


def _recent_failures(key: str) -> list:
    now = time.time()
    _failed[key] = [t for t in _failed[key] if now - t < LOCK_SECONDS]
    return _failed[key]


class LoginIn(BaseModel):
    email: str = Field(min_length=3, max_length=200)
    password: str = Field(min_length=1, max_length=200)


class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: str = Field(min_length=1, max_length=200)


def _user_payload(user: User) -> dict:
    role = user.role_rel
    return {
        "id": user.id,
        "full_name": user.full_name,
        "email": user.email,
        "role": {"id": role.id, "code": role.code, "name_ar": role.name_ar} if role else None,
        "permissions": user_permissions(user),
        "must_change_password": bool(getattr(user, "must_change_password", False)),
    }


@router.post("/login")
def login(payload: LoginIn, request: Request, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    key = _key(email, request)
    if len(_recent_failures(key)) >= MAX_FAILED_ATTEMPTS:
        raise HTTPException(
            status_code=429,
            detail="محاولات دخول فاشلة كثيرة — انتظر بضع دقائق ثم أعد المحاولة",
        )

    user = (
        db.query(User)
        .options(joinedload(User.role_rel))
        .filter(func.lower(User.email) == email)
        .first()
    )
    ok = verify_password(payload.password, user.password_hash if user else _DUMMY_HASH)
    ip = client_ip(request)
    if not user or not ok:
        _failed[key].append(time.time())
        if user:
            # حساب مقفل: لا نكشف صحة كلمة المرور
            if user.locked_until and user.locked_until > _now():
                mins = max(1, int((user.locked_until - _now()).total_seconds() // 60) + 1)
                raise HTTPException(status_code=423, detail=f"الحساب مقفل مؤقتاً بسبب محاولات فاشلة — حاول بعد {mins} دقيقة أو اطلب من المدير فك القفل")
            user.failed_logins = int(user.failed_logins or 0) + 1
            locked = user.failed_logins >= ACCOUNT_MAX_FAILS
            if locked:
                user.locked_until = _now() + timedelta(minutes=ACCOUNT_LOCK_MINUTES)
                user.failed_logins = 0
            db.commit()
            write_activity(action="locked" if locked else "login_failed", user_id=user.id, user_name=user.full_name,
                           ip=ip, method="POST", path="/api/auth/login", module="auth", status_code=401,
                           summary=("قفل الحساب بعد محاولات دخول فاشلة" if locked else "محاولة دخول فاشلة"), db=db)
            if locked:
                raise HTTPException(status_code=423, detail=f"تم قفل الحساب {ACCOUNT_LOCK_MINUTES} دقيقة بسبب محاولات فاشلة متكررة")
        else:
            write_activity(action="login_failed", user_name=email[:150], ip=ip, method="POST",
                           path="/api/auth/login", module="auth", status_code=401,
                           summary="محاولة دخول ببريد غير موجود", db=db)
        raise HTTPException(status_code=401, detail="البريد الإلكتروني أو كلمة المرور غير صحيحة")
    if user.locked_until and user.locked_until > _now():
        mins = max(1, int((user.locked_until - _now()).total_seconds() // 60) + 1)
        raise HTTPException(status_code=423, detail=f"الحساب مقفل مؤقتاً — حاول بعد {mins} دقيقة أو اطلب من المدير فك القفل")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="الحساب موقوف — تواصل مع مدير النظام")

    _failed.pop(key, None)
    user.failed_logins = 0
    user.locked_until = None
    user.last_login_at = datetime.now(timezone.utc)
    db.commit()
    write_activity(action="login", user_id=user.id, user_name=user.full_name, ip=ip, method="POST",
                   path="/api/auth/login", module="auth", status_code=200, summary="تسجيل دخول", db=db)

    return {
        "access_token": create_access_token(user.id, user.token_version or 0),
        "token_type": "bearer",
        "expires_in": ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        "user": _user_payload(user),
    }


@router.get("/me")
def me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    from app.role_limits import limits_for_user
    return {**_user_payload(current_user), "limits": limits_for_user(db, current_user)}


@router.post("/change-password")
def change_password(
    payload: ChangePasswordIn,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="كلمة المرور الحالية غير صحيحة")
    if payload.new_password == payload.current_password:
        raise HTTPException(status_code=400, detail="كلمة المرور الجديدة يجب أن تختلف عن الحالية")
    validate_password_strength(payload.new_password, current_user.email)
    current_user.password_hash = hash_password(payload.new_password)
    current_user.must_change_password = False
    current_user.password_changed_at = _now()
    # إنهاء بقية الجلسات القديمة، ونُعيد رمزاً جديداً لهذه الجلسة
    current_user.token_version = int(current_user.token_version or 0) + 1
    db.commit()
    write_activity(action="security", user_id=current_user.id, user_name=current_user.full_name,
                   ip=client_ip(request), method="POST", path="/api/auth/change-password",
                   module="auth", status_code=200, summary="تغيير كلمة المرور", db=db)
    return {"status": "ok", "message": "تم تغيير كلمة المرور",
            "access_token": create_access_token(current_user.id, current_user.token_version),
            "user": _user_payload(current_user)}
