# -*- coding: utf-8 -*-
"""
إذن الإضافة التلقائي للرصيد الافتتاحي + حذف الصنف المرتبط به.

عند إضافة صنف برصيد افتتاحي يُنشأ إذن إضافة (GoodsReceipt بلا مورد، invoice_status='opening')
وحركة مخزون «افتتاحي» مرتبطة به، وقيد: مدين المخزون (123) / دائن أرصدة افتتاحية — مخزون (34).
لا يظهر هذا الإذن بين الأذون القابلة للفوترة، ولا يمكن تعديله ولا فوترته.

حذف صنف رصيده الافتتاحي وحده: يتطلب تأكيداً ثم يحذف الإذن وقيده والحركة والصنف معاً.
أي صنف عليه مستند (شراء/بيع/مرتجع/عرض سعر...) لا يُحذف أبداً.
"""
from datetime import date as date_type

from fastapi import HTTPException
from sqlalchemy import inspect
from sqlalchemy.exc import IntegrityError

from app.account_defaults import get_default_account
from app.models.audit_log import AuditLog
from app.models.models import (
    Account, DeliveryNoteLine, GoodsReceipt, GoodsReceiptLine, Item, JournalEntry, JournalEntryLine,
    PriceListItem, PurchaseInvoice, PurchaseInvoiceLine, PurchaseOrderLine, PurchaseReturn,
    PurchaseReturnLine, SalesInvoice, SalesInvoiceLine, SalesOrderLine, SalesQuoteLine, SalesReturn,
    SalesReturnLine, StockMove,
)
from app.models.warehouse_stock import WarehouseStock

OPENING_STATUS = "opening"
OPENING_MOVE_TYPE = "افتتاحي"
INVENTORY_ACCOUNT = "123"
OPENING_EQUITY_ACCOUNT = "34"

_schema_ok = False


def _ensure_schema(db):
    """الهجرة 035 يجب أن تكون مطبّقة (المورد اختياري في goods_receipts)."""
    global _schema_ok
    if _schema_ok:
        return
    try:
        cols = inspect(db.connection()).get_columns("goods_receipts")
        col = next((c for c in cols if c["name"] == "supplier_code"), None)
        if col is not None and col.get("nullable") is False:
            raise HTTPException(
                400,
                "لا يمكن إنشاء إذن الرصيد الافتتاحي: طبّق الهجرة 035 أولاً "
                "(python ../scripts/migrate.py apply)",
            )
    except HTTPException:
        raise
    except Exception:  # noqa: BLE001 — الفحص مساعد فقط
        return
    _schema_ok = True


def _next_grn_number(db):
    col = GoodsReceipt.grn_number
    last = db.query(col).filter(col.like("GRN-%")).order_by(col.desc()).first()
    seq = 1
    if last and last[0]:
        tail = last[0].split("-")[-1]
        if tail.isdigit():
            seq = int(tail) + 1
    return f"GRN-{str(seq).zfill(6)}"


def _log(db, entity_id, action, details):
    db.add(AuditLog(entity_type="goods_receipt", entity_id=entity_id, action=action,
                    actor="مستخدم النظام", details=details))


def create_opening_receipt(db, item, qty, unit_cost, warehouse_id=None, location_id=None):
    """ينشئ إذن الإضافة + حركة المخزون + القيد المحاسبي. لا يعمل commit."""
    _ensure_schema(db)
    qty = float(qty or 0)
    unit_cost = float(unit_cost or 0)
    total = round(qty * unit_cost, 2)

    inv = eq = None
    if total > 0:
        inv_code = get_default_account(db, "inventory")
        inv = db.query(Account).filter(Account.code == inv_code).first()
        if not inv:
            raise HTTPException(400, f"حساب المخزون ({inv_code}) غير موجود بدليل الحسابات — لا يمكن ترحيل قيد الرصيد الافتتاحي")
        eq_code = get_default_account(db, "opening_equity")
        eq = db.query(Account).filter(Account.code == eq_code).first()
        if not eq:
            raise HTTPException(
                400,
                f"حساب «أرصدة افتتاحية — مخزون» ({eq_code}) غير موجود — طبّق الهجرة 035 (python ../scripts/migrate.py apply)",
            )

    today = date_type.today()
    grn = GoodsReceipt(
        grn_number=_next_grn_number(db),
        grn_date=today,
        supplier_code=None,
        po_number=None,
        reference=f"رصيد افتتاحي — {item.code}",
        warehouse_id=warehouse_id,
        location_id=location_id,
        total=total,
        invoice_status=OPENING_STATUS,
    )
    db.add(grn)
    db.flush()
    db.add(GoodsReceiptLine(grn_number=grn.grn_number, item_id=item.id, qty=qty, unit_cost=unit_cost))
    db.add(StockMove(
        move_date=today, item_id=item.id, move_type=OPENING_MOVE_TYPE,
        reference=f"GRN-{grn.grn_number}", warehouse_id=warehouse_id,
        qty=qty, unit_cost=unit_cost, balance_after=qty,
    ))

    if total > 0:
        entry = JournalEntry(
            entry_date=today,
            description=f"رصيد افتتاحي — {item.code} {item.name} — إذن {grn.grn_number}",
            source_type="opening_stock", source_ref=grn.grn_number,
            status="posted", total_amount=total,
        )
        db.add(entry)
        db.flush()
        db.add(JournalEntryLine(entry_id=entry.id, line_no=1, account_code=inv.code, debit=total, credit=0,
                                line_description=f"مخزون — رصيد افتتاحي {item.code}"))
        db.add(JournalEntryLine(entry_id=entry.id, line_no=2, account_code=eq.code, debit=0, credit=total,
                                line_description=f"أرصدة افتتاحية — {item.code}"))
        grn.journal_entry_id = entry.id

    _log(db, grn.grn_number, "create_opening", f"إذن إضافة رصيد افتتاحي للصنف {item.code}: كمية {qty} × تكلفة {unit_cost}")
    return grn


def _reduce_entry(db, entry_id, amount):
    """يُنقص قيداً افتتاحياً (مجمّعاً أو فردياً) بمبلغ صنف محذوف؛ يُحذف القيد إن صار صفراً."""
    if not entry_id or not amount:
        return
    entry = db.query(JournalEntry).filter(JournalEntry.id == entry_id).first()
    if not entry:
        return
    left = round(float(entry.total_amount or 0) - float(amount), 2)
    if left <= 0.005:
        db.query(JournalEntryLine).filter(JournalEntryLine.entry_id == entry.id).delete(synchronize_session=False)
        db.delete(entry)
        return
    for ln in db.query(JournalEntryLine).filter(JournalEntryLine.entry_id == entry.id).all():
        if float(ln.debit or 0) > 0:
            ln.debit = round(float(ln.debit) - float(amount), 2)
        if float(ln.credit or 0) > 0:
            ln.credit = round(float(ln.credit) - float(amount), 2)
    entry.total_amount = left


def create_opening_batch(db, rows, label):
    """استيراد أصناف برصيد افتتاحي: قيد محاسبي **واحد** مجمّع للملف كله.

    rows: [(item, qty, unit_cost, warehouse_id, location_id)]
    - إذن إضافة واحد لكل (مستودع، موقع) لأن المستودع على رأس الإذن، وكل أسطره لأصنافه.
    - قيد واحد: مدين المخزون / دائن أرصدة افتتاحية بإجمالي الملف. لا يعمل commit.
    """
    _ensure_schema(db)
    rows = [r for r in rows if float(r[1] or 0) > 0]
    if not rows:
        return None
    amounts = [round(float(r[1]) * float(r[2] or 0), 2) for r in rows]
    grand = round(sum(amounts), 2)

    entry = None
    if grand > 0:
        inv_code = get_default_account(db, "inventory")
        inv = db.query(Account).filter(Account.code == inv_code).first()
        if not inv:
            raise HTTPException(400, f"حساب المخزون ({inv_code}) غير موجود بدليل الحسابات — لا يمكن ترحيل قيد الرصيد الافتتاحي")
        eq_code = get_default_account(db, "opening_equity")
        eq = db.query(Account).filter(Account.code == eq_code).first()
        if not eq:
            raise HTTPException(400, f"حساب «أرصدة افتتاحية — مخزون» ({eq_code}) غير موجود — طبّق الهجرة 035 (python ../scripts/migrate.py apply)")
        entry = JournalEntry(
            entry_date=date_type.today(),
            description=f"رصيد افتتاحي — استيراد {label} ({len(rows)} صنف)",
            source_type="opening_stock", source_ref="", status="posted", total_amount=grand,
        )
        db.add(entry)
        db.flush()
        db.add(JournalEntryLine(entry_id=entry.id, line_no=1, account_code=inv.code, debit=grand, credit=0,
                                line_description=f"مخزون — رصيد افتتاحي ({len(rows)} صنف)"))
        db.add(JournalEntryLine(entry_id=entry.id, line_no=2, account_code=eq.code, debit=0, credit=grand,
                                line_description=f"أرصدة افتتاحية — استيراد {label}"))

    groups = {}
    for (item, qty, cost, wh, loc), amt in zip(rows, amounts):
        groups.setdefault((wh, loc), []).append((item, float(qty), float(cost or 0), amt))
    today = date_type.today()
    grns = []
    for (wh, loc), lines in groups.items():
        grn = GoodsReceipt(
            grn_number=_next_grn_number(db), grn_date=today, supplier_code=None, po_number=None,
            reference=f"رصيد افتتاحي — استيراد {label} ({len(lines)} صنف)",
            warehouse_id=wh, location_id=loc, total=round(sum(a for *_x, a in lines), 2),
            invoice_status=OPENING_STATUS, journal_entry_id=entry.id if entry else None,
        )
        db.add(grn)
        db.flush()
        for item, qty, cost, _amt in lines:
            db.add(GoodsReceiptLine(grn_number=grn.grn_number, item_id=item.id, qty=qty, unit_cost=cost))
            db.add(StockMove(move_date=today, item_id=item.id, move_type=OPENING_MOVE_TYPE,
                             reference=f"GRN-{grn.grn_number}", warehouse_id=wh, qty=qty, unit_cost=cost, balance_after=qty))
        _log(db, grn.grn_number, "create_opening", f"إذن رصيد افتتاحي مجمّع من استيراد {label}: {len(lines)} صنف")
        grns.append(grn)
    if entry:
        entry.source_ref = grns[0].grn_number
        db.flush()
    return {"grns": [g.grn_number for g in grns], "entry_id": entry.id if entry else None, "total": grand, "items": len(rows)}


def find_opening_receipts(db, item_id):
    """أذون الرصيد الافتتاحي لهذا الصنف (إذن يخصه وحده)."""
    rows = (
        db.query(GoodsReceipt)
        .join(GoodsReceiptLine, GoodsReceiptLine.grn_number == GoodsReceipt.grn_number)
        .filter(GoodsReceiptLine.item_id == item_id, GoodsReceipt.invoice_status == OPENING_STATUS)
        .all()
    )
    return rows


CANCELLED = "cancelled"


def _doc_specs(db, iid):
    """المستندات التي قد تحتوي الصنف: (الاسم، الاستعلام الكامل، استعلام الملغى فقط، عمود الرقم).
    المستند الملغى لا يؤثر على المخزون ولا على القيود، فلا يمنع الحذف (يبقى للأثر)."""
    grn_q = db.query(GoodsReceiptLine).join(GoodsReceipt, GoodsReceipt.grn_number == GoodsReceiptLine.grn_number)
    pinv_q = db.query(PurchaseInvoiceLine).join(PurchaseInvoice, PurchaseInvoice.inv_number == PurchaseInvoiceLine.inv_number)
    prt_q = db.query(PurchaseReturnLine).join(PurchaseReturn, PurchaseReturn.rt_number == PurchaseReturnLine.rt_number)
    sinv_q = db.query(SalesInvoiceLine).join(SalesInvoice, SalesInvoice.inv_number == SalesInvoiceLine.inv_number)
    srt_q = db.query(SalesReturnLine).join(SalesReturn, SalesReturn.rt_number == SalesReturnLine.rt_number)
    return [
        # (الاسم, استعلام الصنف, شرط الملغى, شرط النشط, عمود الرقم)
        ("أذون استلام مشتريات", grn_q.filter(GoodsReceiptLine.item_id == iid, GoodsReceipt.invoice_status != OPENING_STATUS),
         GoodsReceipt.invoice_status == CANCELLED, GoodsReceipt.invoice_status != CANCELLED, GoodsReceiptLine.grn_number),
        ("فواتير مشتريات", pinv_q.filter(PurchaseInvoiceLine.item_id == iid),
         PurchaseInvoice.status == CANCELLED, PurchaseInvoice.status != CANCELLED, PurchaseInvoiceLine.inv_number),
        ("مرتجعات مشتريات", prt_q.filter(PurchaseReturnLine.item_id == iid),
         PurchaseReturn.status == CANCELLED, PurchaseReturn.status != CANCELLED, PurchaseReturnLine.rt_number),
        ("فواتير مبيعات", sinv_q.filter(SalesInvoiceLine.item_id == iid),
         SalesInvoice.status == CANCELLED, SalesInvoice.status != CANCELLED, SalesInvoiceLine.inv_number),
        ("مرتجعات مبيعات", srt_q.filter(SalesReturnLine.item_id == iid),
         SalesReturn.status == CANCELLED, SalesReturn.status != CANCELLED, SalesReturnLine.rt_number),
    ]


def _plain_checks(db, iid):
    return [
        ("أوامر شراء", db.query(PurchaseOrderLine).filter(PurchaseOrderLine.item_id == iid)),
        ("أوامر بيع", db.query(SalesOrderLine).filter(SalesOrderLine.item_id == iid)),
        ("أذون تسليم", db.query(DeliveryNoteLine).filter(DeliveryNoteLine.item_id == iid)),
        ("عروض أسعار", db.query(SalesQuoteLine).filter(SalesQuoteLine.item_id == iid)),
    ]


def item_blockers(db, item):
    """المستندات *الفعّالة* التي تمنع حذف الصنف: {الاسم: العدد}. الملغاة لا تُحسب."""
    iid = item.id
    out = {}
    for label, q in _plain_checks(db, iid):
        n = q.count()
        if n:
            out[label] = n
    for label, q, _cancelled, active, _num in _doc_specs(db, iid):
        n = q.filter(active).count()
        if n:
            out[label] = n
    return out


def item_blocker_refs(db, item):
    """أرقام المستندات الفعّالة المانعة {الاسم: [أرقام]} لتوضيح ما يجب إلغاؤه أولاً."""
    refs = {}
    for label, q, _cancelled, active, num in _doc_specs(db, item.id):
        nums = sorted({r[0] for r in q.filter(active).with_entities(num).all() if r[0]})
        if nums:
            refs[label] = nums
    return refs


def item_cancelled_refs(db, item):
    """أرقام المستندات *الملغاة* التي فيها الصنف {الاسم: [أرقام]} — تبقى للأثر ولا تمنع الحذف."""
    refs = {}
    for label, q, cancelled, _active, num in _doc_specs(db, item.id):
        nums = sorted({r[0] for r in q.filter(cancelled).with_entities(num).all() if r[0]})
        if nums:
            refs[label] = nums
    return refs


def _fmt_refs(refs, limit=3):
    parts = []
    for label, nums in refs.items():
        shown = "، ".join(nums[:limit]) + ("…" if len(nums) > limit else "")
        parts.append(f"{label} ({len(nums)}): {shown}")
    return "؛ ".join(parts)


def delete_plan(db, item):
    """يقرر هل يُحذف الصنف وما الذي سيُحذف معه. لا يغيّر شيئاً."""
    blockers = item_blockers(db, item)
    refs = item_blocker_refs(db, item) if blockers else {}
    cancelled_refs = item_cancelled_refs(db, item)
    moves = db.query(StockMove).filter(StockMove.item_id == item.id).all()
    receipts = find_opening_receipts(db, item.id)
    price_rows = db.query(PriceListItem).filter(PriceListItem.item_id == item.id).count()

    reason = None
    if blockers:
        detail = _fmt_refs(refs) if refs else "، ".join(f"{k} ({v})" for k, v in blockers.items())
        reason = ("لا يمكن حذف الصنف: عليه عمليات فعّالة — " + detail +
                  ". ألغِ هذه المستندات أولاً (بالترتيب العكسي: فاتورة ← استلام) ثم أعد المحاولة.")
    elif any((m.move_type or "") != OPENING_MOVE_TYPE for m in moves):
        reason = "لا يمكن حذف صنف له حركات مخزون غير الرصيد الافتتاحي"
    elif abs(float(item.qty or 0) - sum(float(m.qty or 0) for m in moves)) > 0.0001:
        reason = "لا يمكن حذف الصنف: رصيده الحالي تغيّر عن الرصيد الافتتاحي"

    numbers = [g.grn_number for g in receipts]
    parts = []
    if numbers:
        parts.append("سطر الصنف من إذن الرصيد الافتتاحي (" + "، ".join(numbers) + ") ومبلغه من القيد الافتتاحي (مدين المخزون / دائن أرصدة افتتاحية)")
    if price_rows:
        parts.append(f"إدراجه في قوائم الأسعار ({price_rows})")
    if cancelled_refs:
        parts.append("إزالته من أسطر مستندات ملغاة — " + _fmt_refs(cancelled_refs, 4) +
                     " (تبقى هذه المستندات بأرقامها وحالة «ملغاة» وإجمالياتها للأثر)")
    needs_confirmation = bool(parts)
    message = reason or (
        (f"سيتم حذف الصنف {item.code} مع " + " و".join(parts) + ". هل توافق؟") if parts
        else f"سيتم حذف الصنف {item.code} نهائياً."
    )
    return {
        "code": item.code,
        "can_delete": reason is None,
        "needs_confirmation": reason is None and needs_confirmation,
        "opening_receipts": numbers,
        "price_list_rows": price_rows,
        "blockers": blockers,
        "blocker_refs": refs,
        "cancelled_refs": cancelled_refs,
        "message": message,
    }


def _remove_item(db, item):
    """يحذف الصنف مع سطره من أذون الرصيد الافتتاحي ومبلغه من القيد (بلا commit)."""
    for g in find_opening_receipts(db, item.id):
        je_id = g.journal_entry_id
        num = g.grn_number
        mine = db.query(GoodsReceiptLine).filter(
            GoodsReceiptLine.grn_number == num, GoodsReceiptLine.item_id == item.id).all()
        amount = round(sum(float(l.qty or 0) * float(l.unit_cost or 0) for l in mine), 2)
        for l in mine:
            db.delete(l)
        db.flush()
        left = db.query(GoodsReceiptLine).filter(GoodsReceiptLine.grn_number == num).count()
        if left == 0:
            db.delete(g)            # كان إذن الصنف وحده (أو آخر أصنافه)
            db.flush()
            _log(db, num, "delete_opening", f"حُذف إذن الرصيد الافتتاحي بحذف الصنف {item.code}")
        else:                        # إذن مجمّع: يبقى بأصناف الاستيراد الأخرى
            g.total = round(float(g.total or 0) - amount, 2)
            _log(db, num, "edit_opening", f"أُزيل الصنف {item.code} (مبلغ {amount}) من إذن الرصيد الافتتاحي المجمّع")
        _reduce_entry(db, je_id, amount)
    # أسطر هذا الصنف في مستندات ملغاة: تُزال (المستند نفسه يبقى بسريال وحالة «ملغاة») وإلا منع المفتاح الأجنبي الحذف
    for label, q, cancelled, _active, num in _doc_specs(db, item.id):
        for line in q.filter(cancelled).all():
            doc_no = getattr(line, "grn_number", None) or getattr(line, "inv_number", None) or getattr(line, "rt_number", None)
            db.add(AuditLog(entity_type="goods_receipt" if label.startswith("أذون") else "purchase_invoice" if label == "فواتير مشتريات" else "document",
                            entity_id=doc_no, action="item_removed",
                            actor="مستخدم النظام", details=f"أُزيل الصنف {item.code} من سطور المستند الملغى عند حذف الصنف"))
            db.delete(line)
    db.flush()
    db.query(StockMove).filter(StockMove.item_id == item.id).delete(synchronize_session=False)
    db.query(WarehouseStock).filter(WarehouseStock.item_id == item.id).delete(synchronize_session=False)
    db.query(PriceListItem).filter(PriceListItem.item_id == item.id).delete(synchronize_session=False)
    db.delete(item)


def delete_item_with_opening(db, item, confirm=False):
    plan = delete_plan(db, item)
    if not plan["can_delete"]:
        raise HTTPException(400, plan["message"])
    if plan["needs_confirmation"] and not confirm:
        raise HTTPException(409, "يتطلب تأكيداً: " + plan["message"])
    try:
        _remove_item(db, item)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(400, "لا يمكن حذف الصنف: مستخدم في مستندات أخرى")


def _opening_receipt_items(db, grn_number):
    g = db.query(GoodsReceipt).filter(GoodsReceipt.grn_number == grn_number).first()
    if not g:
        raise HTTPException(404, "إذن الاستلام غير موجود")
    if g.invoice_status != OPENING_STATUS:
        raise HTTPException(400, "هذا ليس إذن رصيد افتتاحي")
    ids = [l.item_id for l in db.query(GoodsReceiptLine).filter(GoodsReceiptLine.grn_number == grn_number).all()]
    items = db.query(Item).filter(Item.id.in_(ids)).all() if ids else []
    return g, items


def opening_receipt_plan(db, grn_number):
    """معاينة حذف إذن رصيد افتتاحي بكل أصنافه: يُحذف كله أو لا يُحذف شيء."""
    g, items = _opening_receipt_items(db, grn_number)
    plans = [delete_plan(db, it) for it in items]
    blocked = [(it.code, p["message"]) for it, p in zip(items, plans) if not p["can_delete"]]
    total = float(g.total or 0)
    if not items:
        message = (f"إذن الرصيد الافتتاحي {grn_number} بلا أصناف (بقي بعد حذف منتجاته) بقيمة {total:.2f}. "
                   "سيُحذف ويُنقص مبلغه من القيد الافتتاحي. هل توافق؟")
    elif blocked:
        message = "لا يمكن حذف الإذن: " + "؛ ".join(f"{c}: {m.replace('لا يمكن حذف الصنف: ', '')}" for c, m in blocked[:5]) + ("…" if len(blocked) > 5 else "")
    else:
        message = (f"سيتم حذف إذن الرصيد الافتتاحي {grn_number} مع {len(items)} صنف (إجمالي {total:.2f}) "
                   "ومبلغها من القيد الافتتاحي ومن رصيد المخزون. هل توافق؟")
        archived = {}
        for p_ in plans:
            for label, nums in (p_.get("cancelled_refs") or {}).items():
                archived.setdefault(label, set()).update(nums)
        if archived:
            message = message.replace(" هل توافق؟", "") + (
                " كما ستُزال هذه الأصناف من أسطر مستندات ملغاة (" +
                _fmt_refs({k: sorted(v) for k, v in archived.items()}, 4) +
                ") وتبقى المستندات بأرقامها وحالة «ملغاة». هل توافق؟")
    return {"grn_number": grn_number, "items": [it.code for it in items], "total": total, "can_delete": not blocked,
            "blocked": [{"code": c, "reason": m} for c, m in blocked], "message": message}


def delete_opening_receipt(db, grn_number, confirm=False):
    plan = opening_receipt_plan(db, grn_number)
    if not plan["can_delete"]:
        raise HTTPException(400, plan["message"])
    if not confirm:
        raise HTTPException(409, "يتطلب تأكيداً: " + plan["message"])
    g, items = _opening_receipt_items(db, grn_number)
    try:
        for it in items:
            _remove_item(db, it)
        left = db.query(GoodsReceipt).filter(GoodsReceipt.grn_number == grn_number).first()
        if left is not None:                     # إذن يتيم (بلا أسطر): يُحذف هو وأثره على القيد
            amount, je_id = round(float(left.total or 0), 2), left.journal_entry_id
            db.delete(left)
            db.flush()
            _reduce_entry(db, je_id, amount)
            _log(db, grn_number, "delete_opening", "حُذف إذن رصيد افتتاحي بلا أصناف")
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(400, "لا يمكن حذف الإذن: بعض أصنافه مستخدم في مستندات أخرى")
    return {"deleted": grn_number, "items": plan["items"]}


def find_opening_orphans(db):
    """بقايا الأرصدة الافتتاحية: أذون بلا أسطر، وقيود افتتاحية لا يشير إليها أي إذن."""
    orphan_receipts = []
    for g in db.query(GoodsReceipt).filter(GoodsReceipt.invoice_status == OPENING_STATUS).all():
        if db.query(GoodsReceiptLine).filter(GoodsReceiptLine.grn_number == g.grn_number).count() == 0:
            orphan_receipts.append({"grn_number": g.grn_number, "total": float(g.total or 0), "date": str(g.grn_date or "")})
    referenced = {x[0] for x in db.query(GoodsReceipt.journal_entry_id).filter(GoodsReceipt.journal_entry_id.isnot(None)).all()}
    orphan_entries = [
        {"id": e.id, "total": float(e.total_amount or 0), "description": e.description, "date": str(e.entry_date or "")}
        for e in db.query(JournalEntry).filter(JournalEntry.source_type == "opening_stock", JournalEntry.status == "posted").all()
        if e.id not in referenced
    ]
    return {"receipts_without_items": orphan_receipts, "entries_without_receipt": orphan_entries}


def cleanup_opening_orphans(db):
    """يحذف أذون الرصيد الافتتاحي الفارغة بأثرها على القيد. القيود اليتيمة تُعرض فقط (تُراجَع يدوياً)."""
    found = find_opening_orphans(db)
    removed = []
    try:
        for r in found["receipts_without_items"]:
            g = db.query(GoodsReceipt).filter(GoodsReceipt.grn_number == r["grn_number"]).first()
            if not g:
                continue
            amount, je_id = round(float(g.total or 0), 2), g.journal_entry_id
            db.delete(g)
            db.flush()
            _reduce_entry(db, je_id, amount)
            _log(db, r["grn_number"], "delete_opening", "تنظيف: إذن رصيد افتتاحي بلا أصناف")
            removed.append(r["grn_number"])
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(400, "تعذّر التنظيف: إذن مرتبط بمستندات أخرى")
    return {"removed": removed, "entries_without_receipt": find_opening_orphans(db)["entries_without_receipt"]}
