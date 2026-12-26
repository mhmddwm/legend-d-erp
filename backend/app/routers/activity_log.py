# -*- coding: utf-8 -*-
"""شاشة سجل النشاط — للقراءة فقط. الصلاحية: users_permissions (view)."""
from datetime import datetime, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.activity_log import ActivityLog

router = APIRouter(prefix="/api/activity-log", tags=["ActivityLog"])


def _parse_day(s: Optional[str], end=False):
    if not s:
        return None
    try:
        d = datetime.strptime(s[:10], "%Y-%m-%d")
    except ValueError:
        return None
    return d + timedelta(days=1) if end else d


@router.get("")
def list_activity(
    q: Optional[str] = None,
    user_id: Optional[int] = None,
    module: Optional[str] = None,
    action: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    qs = db.query(ActivityLog)
    if user_id is not None:
        qs = qs.filter(ActivityLog.user_id == user_id)
    if module:
        qs = qs.filter(ActivityLog.module == module)
    if action:
        qs = qs.filter(ActivityLog.action == action)
    d1, d2 = _parse_day(date_from), _parse_day(date_to, end=True)
    if d1:
        qs = qs.filter(ActivityLog.created_at >= d1)
    if d2:
        qs = qs.filter(ActivityLog.created_at < d2)
    if q:
        like = f"%{q.strip()}%"
        qs = qs.filter(or_(ActivityLog.user_name.ilike(like), ActivityLog.summary.ilike(like),
                           ActivityLog.path.ilike(like), ActivityLog.ip.ilike(like)))
    total = qs.count()
    rows = qs.order_by(ActivityLog.id.desc()).offset(offset).limit(limit).all()
    return {
        "total": total,
        "items": [{
            "id": r.id, "created_at": r.created_at.isoformat() if r.created_at else None,
            "user_id": r.user_id, "user_name": r.user_name, "ip": r.ip, "method": r.method,
            "path": r.path, "module": r.module, "action": r.action,
            "status_code": r.status_code, "summary": r.summary,
        } for r in rows],
    }
