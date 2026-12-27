# -*- coding: utf-8 -*-
"""راوتر صغير يرجع كتالوج الوحدات/الإجراءات لبناء مصفوفة الصلاحيات بالواجهة."""
from fastapi import APIRouter

from app.core.permissions import MODULES, ACTIONS, FINE, CHILDREN
from app.schemas.users import PermissionsCatalogOut

router = APIRouter(prefix="/api/permissions", tags=["Roles & Permissions"])


@router.get("/catalog", response_model=PermissionsCatalogOut)
def get_permissions_catalog():
    # groups: الوحدات الأم بشاشاتها؛ modules: كل الوحدات المخزَّنة فعلياً (شاشات + وحدات مستقلة)
    groups = [dict(m, children=[f for f in FINE if f["parent"] == m["key"]]) for m in MODULES if m["key"] in CHILDREN]
    leaves = [m for m in MODULES if m["key"] not in CHILDREN]
    return {"modules": leaves + FINE, "actions": ACTIONS, "groups": groups, "leaves": leaves}
