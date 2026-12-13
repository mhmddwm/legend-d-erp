from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.health_check import run_all

router = APIRouter(prefix="/api/health-check", tags=["Health"])


@router.get("")
def health_check(db: Session = Depends(get_db)):
    """فحص سلامة النظام — قراءة فقط، لا يعدّل أي بيانات."""
    return run_all(db)
