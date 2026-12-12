"""سياسة المخزون: السماح بالرصيد السالب (بيع بلا رصيد كافٍ).
تُخزَّن في جدول account_settings الموجود (مفتاح/قيمة) فلا تلزم هجرة جديدة."""
KEY = "inventory_allow_negative"


def allow_negative(db) -> bool:
    try:
        from app.models.models import AccountSetting
        with db.begin_nested():
            row = db.query(AccountSetting).filter(AccountSetting.key == KEY).first()
        return bool(row is not None and (row.value or "").strip() == "1")
    except Exception:
        return False


def set_allow_negative(db, on: bool) -> None:
    from app.models.models import AccountSetting
    row = db.query(AccountSetting).filter(AccountSetting.key == KEY).first()
    if row is None:
        db.add(AccountSetting(key=KEY, value="1" if on else "0"))
    else:
        row.value = "1" if on else "0"
