from sqlalchemy import Column, Integer, String, DateTime
from sqlalchemy.sql import func

from app.database import Base


class ActivityLog(Base):
    """سجل نشاط المستخدمين: من فعل ماذا ومتى (الدخول + كل عملية كتابة على النظام).
    لا يُخزَّن محتوى الطلبات إطلاقاً (كلمات المرور وغيرها)."""
    __tablename__ = "activity_log"

    id = Column(Integer, primary_key=True)
    created_at = Column(DateTime, nullable=False, server_default=func.now(), index=True)
    user_id = Column(Integer, nullable=True, index=True)
    user_name = Column(String(150), nullable=True)
    ip = Column(String(60), nullable=True)
    method = Column(String(10), nullable=True)
    path = Column(String(300), nullable=True)
    module = Column(String(40), nullable=True, index=True)
    action = Column(String(30), nullable=False)
    status_code = Column(Integer, nullable=True)
    summary = Column(String(300), nullable=True)
