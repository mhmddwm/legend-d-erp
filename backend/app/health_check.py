# -*- coding: utf-8 -*-
"""
فحص سلامة النظام (System Health Check)
======================================
قراءة فقط — لا يغيّر أي بيانات. يقارن الأرقام من أكثر من طريق ويُظهر أي فروق:
المخزون (أصناف ↔ مستودعات ↔ حركات ↔ أستاذ)، الموردون (أرصدة ↔ أستاذ)،
القيود (توازن/ارتباط بالمستندات)، والأرصدة الافتتاحية.

كل فحص دالة مستقلة تعيد dict: {key, title, severity: ok|warn|error|info, count, summary, hint, rows}.
فشل فحص بعينه (مثلاً جدول غير موجود) لا يُسقط التقرير — يظهر كفحص «تعذّر».
"""
from sqlalchemy import func

from app.account_defaults import get_default_account
from app.models.models import (
    Account, GoodsReceipt, Item, JournalEntry, JournalEntryLine, PurchaseInvoice, PurchaseReturn,
    SalesInvoice, StockMove, Supplier, SupplierPayment,
)
from app.models.warehouse_stock import WarehouseStock

TOL_QTY = 0.001
TOL_MONEY = 1.0       # هامش تقريب مقبول بين المخزون والأستاذ (ريال)
MAX_ROWS = 25


def _f(v):
    return float(v or 0)


def _res(key, title, rows, ok_msg, bad_msg, severity="warn", hint="", total=None):
    n = len(rows) if total is None else total
    return {
        "key": key, "title": title, "count": n,
        "severity": "ok" if n == 0 else severity,
        "summary": ok_msg if n == 0 else bad_msg.format(n=n),
        "hint": "" if n == 0 else hint,
        "rows": rows[:MAX_ROWS],
        "truncated": n > MAX_ROWS,
    }


def _subtree_codes(db, root):
    accs = db.query(Account.code, Account.parent_code).all()
    kids = {}
    for c, p in accs:
        kids.setdefault(p, []).append(c)
    out, stack = set(), [root]
    while stack:
        c = stack.pop()
        if c in out:
            continue
        out.add(c)
        stack.extend(kids.get(c, []))
    return out


def _gl_balance(db, root):
    """رصيد الأستاذ (مدين − دائن) لحساب وفروعه، من القيود المرحّلة فقط."""
    codes = _subtree_codes(db, root)
    if not codes:
        return 0.0
    d, c = db.query(func.coalesce(func.sum(JournalEntryLine.debit), 0), func.coalesce(func.sum(JournalEntryLine.credit), 0)) \
        .join(JournalEntry, JournalEntry.id == JournalEntryLine.entry_id) \
        .filter(JournalEntry.status == "posted", JournalEntryLine.account_code.in_(codes)).one()
    return _f(d) - _f(c)


# ---------------------------------------------------------------- القيود
def chk_unbalanced(db):
    rows = []
    q = db.query(JournalEntry.id, JournalEntry.entry_date, JournalEntry.description,
                 func.coalesce(func.sum(JournalEntryLine.debit), 0), func.coalesce(func.sum(JournalEntryLine.credit), 0)) \
        .outerjoin(JournalEntryLine, JournalEntryLine.entry_id == JournalEntry.id) \
        .filter(JournalEntry.status == "posted").group_by(JournalEntry.id)
    for i, dt, desc, d, c in q.all():
        if abs(_f(d) - _f(c)) > 0.005:
            rows.append({"القيد": i, "التاريخ": str(dt or ""), "البيان": desc or "", "مدين": round(_f(d), 2), "دائن": round(_f(c), 2), "الفرق": round(_f(d) - _f(c), 2)})
    return _res("unbalanced", "قيود غير متوازنة", rows, "كل القيود المرحّلة متوازنة (مدين = دائن).",
                "{n} قيد غير متوازن.", "error", "قيد غير متوازن يُفسد ميزان المراجعة. راجع القيد وعدّله أو ألغه.")


def chk_empty_entries(db):
    ids = {r[0] for r in db.query(JournalEntryLine.entry_id).distinct().all()}
    rows = [{"القيد": e.id, "التاريخ": str(e.entry_date or ""), "البيان": e.description or "", "النوع": e.source_type or ""}
            for e in db.query(JournalEntry).filter(JournalEntry.status == "posted").all() if e.id not in ids]
    return _res("empty_entries", "قيود بلا أسطر", rows, "لا توجد قيود فارغة.", "{n} قيد مرحّل بلا أسطر.", "warn",
                "قيد بلا أسطر لا أثر له محاسبياً لكنه يأخذ رقماً — يمكن حذفه.")


def chk_docs_journal(db):
    """مستند مرحّل بلا قيد، أو مستند ملغى وقيده ما زال مرحّلاً."""
    rows = []
    posted_ids = {r[0] for r in db.query(JournalEntry.id).filter(JournalEntry.status == "posted").all()}
    specs = [("فاتورة مشتريات", PurchaseInvoice, "inv_number"), ("فاتورة مبيعات", SalesInvoice, "inv_number"),
             ("سداد مورد", SupplierPayment, "payment_number"), ("مرتجع مشتريات", PurchaseReturn, "rt_number")]
    for label, M, key in specs:
        if not hasattr(M, "journal_entry_id") or not hasattr(M, "status"):
            continue
        for d in db.query(M).all():
            je = d.journal_entry_id
            if d.status == "cancelled" and je and je in posted_ids:
                rows.append({"المستند": f"{label} {getattr(d, key)}", "المشكلة": "ملغى لكن قيده ما زال مرحّلاً", "القيد": je})
            elif d.status == "posted" and je and je not in posted_ids:
                rows.append({"المستند": f"{label} {getattr(d, key)}", "المشكلة": "مرحّل وقيده غير موجود", "القيد": je})
            elif d.status == "posted" and not je and label in ("فاتورة مشتريات", "فاتورة مبيعات", "سداد مورد"):
                rows.append({"المستند": f"{label} {getattr(d, key)}", "المشكلة": "مرحّل بلا قيد محاسبي", "القيد": ""})
    return _res("docs_journal", "ارتباط المستندات بالقيود", rows, "كل المستندات المرحّلة لها قيود، والملغاة بلا قيود قائمة.",
                "{n} مستند فيه عدم اتساق مع القيود.", "error", "هذه الحالات تعني أن رقماً في المستند لا يطابق الأستاذ.")


# ---------------------------------------------------------------- المخزون
def chk_item_vs_warehouse(db):
    sums = dict(db.query(WarehouseStock.item_id, func.coalesce(func.sum(WarehouseStock.quantity), 0)).group_by(WarehouseStock.item_id).all())
    rows = []
    for it in db.query(Item).all():
        q, w = _f(it.qty), _f(sums.get(it.id))
        if abs(q - w) > TOL_QTY:
            rows.append({"الصنف": it.code, "الاسم": it.name, "كمية الصنف": q, "مجموع المستودعات": w, "الفرق": round(q - w, 4)})
    return _res("item_vs_wh", "كمية الصنف ↔ مجموع المستودعات", rows, "كمية كل صنف تساوي مجموعها في المستودعات.",
                "{n} صنف كميته لا تساوي مجموع المستودعات.", "warn",
                "قد تكون أصناف قديمة قبل تفعيل المستودعات. إن كانت حديثة فالفرق يستدعي مراجعة الحركات.")


def chk_item_vs_moves(db):
    last = {}
    for iid, bal in db.query(StockMove.item_id, StockMove.balance_after).order_by(StockMove.item_id, StockMove.move_date, StockMove.id).all():
        last[iid] = _f(bal)
    rows = []
    for it in db.query(Item).all():
        if it.id in last and abs(_f(it.qty) - last[it.id]) > TOL_QTY:
            rows.append({"الصنف": it.code, "الاسم": it.name, "كمية الصنف": _f(it.qty), "آخر رصيد بالحركات": last[it.id], "الفرق": round(_f(it.qty) - last[it.id], 4)})
    return _res("item_vs_moves", "كمية الصنف ↔ آخر رصيد في كارت الصنف", rows, "كمية كل صنف تطابق آخر رصيد في كارت الصنف.",
                "{n} صنف لا يطابق رصيده كارت الصنف.", "warn", "افتح كارت الصنف وراجع آخر الحركات.")


def chk_negative(db):
    rows = [{"الصنف": i.code, "الاسم": i.name, "الكمية": _f(i.qty)} for i in db.query(Item).filter(Item.qty < 0).order_by(Item.qty).all()]
    return _res("negative", "أصناف برصيد سالب", rows, "لا توجد أصناف برصيد سالب.", "{n} صنف برصيد سالب.", "info",
                "مسموح فقط إذا فعّلت سياسة البيع بالسالب. سجّل استلام الكمية الناقصة لتصحيحها.")


def chk_zero_cost(db):
    rows = [{"الصنف": i.code, "الاسم": i.name, "الكمية": _f(i.qty), "متوسط التكلفة": _f(i.avg_cost)}
            for i in db.query(Item).filter(Item.qty > 0, func.coalesce(Item.avg_cost, 0) <= 0).all()]
    return _res("zero_cost", "أصناف لها رصيد بلا تكلفة", rows, "كل صنف له رصيد له متوسط تكلفة.",
                "{n} صنف له رصيد وتكلفته صفر.", "warn", "تكلفة صفر تجعل ربحية المبيعات وقيمة المخزون خاطئة.")


def chk_inventory_gl(db):
    code = get_default_account(db, "inventory")
    items_val = round(sum(max(_f(i.qty), 0) * _f(i.avg_cost) for i in db.query(Item).all()), 2)
    neg_val = round(sum(min(_f(i.qty), 0) * _f(i.avg_cost) for i in db.query(Item).all()), 2)
    gl = round(_gl_balance(db, code), 2)
    book = round(items_val + neg_val, 2)
    diff = round(book - gl, 2)
    rows = [] if abs(diff) <= TOL_MONEY else [{"قيمة المخزون (كمية × متوسط)": book, f"رصيد حساب المخزون {code}": gl, "الفرق": diff}]
    r = _res("inventory_gl", "قيمة المخزون ↔ الأستاذ", rows, f"قيمة المخزون ({book:,.2f}) تطابق رصيد حساب المخزون {code}.",
             "قيمة المخزون لا تطابق الأستاذ: الفرق {n} فرق واحد — انظر التفاصيل.", "error",
             "الفرق قد يأتي من أصناف دخلت بلا قيد (استيراد قديم/تعديل يدوي) أو قيود يدوية على حساب المخزون.")
    if rows:
        r["summary"] = f"قيمة المخزون {book:,.2f} مقابل الأستاذ {gl:,.2f} — الفرق {diff:,.2f}."
    return r


def chk_opening_orphans(db):
    from app.opening_stock import find_opening_orphans
    f = find_opening_orphans(db)
    rows = [{"النوع": "إذن افتتاحي بلا أصناف", "المرجع": r["grn_number"], "القيمة": r["total"]} for r in f["receipts_without_items"]] + \
           [{"النوع": "قيد افتتاحي بلا إذن", "المرجع": e["id"], "القيمة": e["total"]} for e in f["entries_without_receipt"]]
    return _res("opening_orphans", "بقايا أرصدة افتتاحية", rows, "لا توجد بقايا أرصدة افتتاحية.", "{n} بقية رصيد افتتاحي.", "warn",
                "يمكن تنظيف الأذون الفارغة من شاشة الأصناف، وتُراجع القيود اليتيمة يدوياً.")


# ---------------------------------------------------------------- الموردون
def chk_suppliers_gl(db):
    from app.routers.inventory import calc_payable
    book = round(sum(calc_payable(db, s.code) for s in db.query(Supplier).all()), 2)
    gl = round(-_gl_balance(db, "211"), 2)
    diff = round(book - gl, 2)
    rows = [] if abs(diff) <= TOL_MONEY else [{"مجموع أرصدة الموردين": book, "رصيد حساب الموردين 211": gl, "الفرق": diff}]
    r = _res("suppliers_gl", "أرصدة الموردين ↔ الأستاذ", rows, f"مجموع أرصدة الموردين ({book:,.2f}) يطابق حساب الموردين 211.",
             "أرصدة الموردين لا تطابق الأستاذ.", "warn",
             "الفرق الشائع: قيود يدوية على حساب 211، أو ضريبة/تسويات في فواتير لا تدخل رصيد المورد، أو موردون بلا حساب فرعي.")
    if rows:
        r["summary"] = f"مجموع أرصدة الموردين {book:,.2f} مقابل الأستاذ {gl:,.2f} — الفرق {diff:,.2f}."
    return r


def chk_supplier_opening(db):
    ids = {r[0] for r in db.query(JournalEntry.id).filter(JournalEntry.status == "posted").all()}
    rows = []
    for s in db.query(Supplier).all():
        ob = round(_f(s.opening_balance), 2)
        if ob and (not s.opening_entry_id or s.opening_entry_id not in ids):
            rows.append({"المورد": s.code, "الاسم": s.name, "الرصيد الافتتاحي": ob, "المشكلة": "بلا قيد افتتاحي"})
        elif not ob and s.opening_entry_id and s.opening_entry_id in ids:
            rows.append({"المورد": s.code, "الاسم": s.name, "الرصيد الافتتاحي": ob, "المشكلة": "قيد افتتاحي لرصيد صفري"})
    return _res("supplier_opening", "الأرصدة الافتتاحية للموردين", rows, "كل رصيد افتتاحي لمورد له قيده.",
                "{n} مورد رصيده الافتتاحي لا يطابق قيده.", "error", "أعد حفظ المورد (تعديل ثم حفظ) لإعادة بناء قيده.")


def chk_customer_opening(db):
    from app.models.models import Customer
    ids = {r[0] for r in db.query(JournalEntry.id).filter(JournalEntry.status == "posted").all()}
    rows = []
    for c in db.query(Customer).all():
        ob = round(_f(c.opening_balance), 2)
        if ob and (not c.opening_entry_id or c.opening_entry_id not in ids):
            rows.append({"العميل": c.code, "الاسم": c.name, "الرصيد الافتتاحي": ob, "المشكلة": "بلا قيد افتتاحي"})
        elif not ob and c.opening_entry_id and c.opening_entry_id in ids:
            rows.append({"العميل": c.code, "الاسم": c.name, "الرصيد الافتتاحي": ob, "المشكلة": "قيد افتتاحي لرصيد صفري"})
    return _res("customer_opening", "الأرصدة الافتتاحية للعملاء", rows, "كل رصيد افتتاحي لعميل له قيده.",
                "{n} عميل رصيده الافتتاحي لا يطابق قيده.", "error", "أعد حفظ العميل (تعديل ثم حفظ) لإعادة بناء قيده.")


CHECKS = [chk_unbalanced, chk_docs_journal, chk_empty_entries, chk_inventory_gl, chk_item_vs_warehouse,
          chk_item_vs_moves, chk_zero_cost, chk_negative, chk_opening_orphans, chk_suppliers_gl, chk_supplier_opening, chk_customer_opening]


def run_all(db):
    results = []
    for fn in CHECKS:
        try:
            results.append(fn(db))
        except Exception as e:  # فحص واحد لا يُسقط التقرير
            db.rollback()
            results.append({"key": fn.__name__, "title": fn.__name__.replace("chk_", ""), "count": 0, "severity": "skipped",
                            "summary": f"تعذّر تنفيذ الفحص: {type(e).__name__}", "hint": str(e)[:200], "rows": [], "truncated": False})
    sev = [r["severity"] for r in results]
    overall = "error" if "error" in sev else "warn" if "warn" in sev else "ok"
    return {
        "overall": overall,
        "counts": {k: sev.count(k) for k in ("ok", "warn", "error", "info", "skipped")},
        "results": results,
    }
