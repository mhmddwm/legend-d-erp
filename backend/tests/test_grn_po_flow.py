# -*- coding: utf-8 -*-
"""اختبار تكاملي حقيقي (SQLite في الذاكرة) لمسار: أمر شراء ← اعتماد ← استلام جزئي/زائد/صنف خارج الأمر."""
import os, sys, datetime
os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
os.environ.setdefault("JWT_SECRET_KEY", "x" * 48)
os.environ.setdefault("JWT_SECRET", "x" * 48)
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.pop("GRN_OVER_RECEIPT_MAX_PCT", None)

import pytest
from sqlalchemy import Boolean, Date, DateTime, Integer, Numeric, String, Text
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.database import Base, engine, get_db
import app.models.models as M
import app.models.user, app.models.warehouse, app.models.location, app.models.warehouse_stock, app.models.audit_log  # noqa
from app.core.security import get_current_user
from app.routers import purchasing, purchase_docs

# تهيئة المابرات مبكراً: ملفات اختبار أخرى تستبدل sqlalchemy ببدائل وهمية أثناء الجمع
from sqlalchemy.orm import configure_mappers
configure_mappers()

Session = sessionmaker(bind=engine, autoflush=False)


def mk(model, **kw):
    for col in model.__table__.columns:
        if col.name in kw or col.nullable or col.default is not None or col.server_default is not None or col.primary_key and isinstance(col.type, Integer):
            continue
        if col.foreign_keys:
            continue
        t = col.type
        kw[col.name] = (0 if isinstance(t, (Integer, Numeric)) else True if isinstance(t, Boolean)
                        else datetime.date.today() if isinstance(t, Date) else "x")
    return model(**kw)


class FakeRole:
    is_active = True
    def __init__(self, perms): self.permissions = perms


class FakeUser:
    is_active = True
    def __init__(self, uid, name, perms): self.id, self.full_name, self.role_rel = uid, name, FakeRole(perms)


APPROVER = FakeUser(1, "المعتمِد", {"purchasing": ["view", "create", "edit", "delete", "approve"]})
CLERK = FakeUser(2, "أمين المخزن", {"purchasing": ["view", "create"]})
FULL = FakeUser(3, "مدير", {"purchasing": ["view", "create", "edit", "delete", "approve"]})
current = {"user": APPROVER}


@pytest.fixture()
def client():
    Base.metadata.drop_all(engine); Base.metadata.create_all(engine)
    db = Session()
    for code, name in (("123", "مخزون"), ("217", "GRNI")):
        db.add(mk(M.Account, code=code, name_ar=name))
    db.add(mk(M.Supplier, code="S1", name="مورد", is_active=True))
    for code in ("A", "B", "Z"):
        db.add(mk(M.Item, code=code, name=code, is_active=True, qty=0, avg_cost=0))
    from app.models.warehouse import Warehouse
    db.add(mk(Warehouse, code="MAIN", name="رئيسي", is_default=True, is_active=True))
    db.commit(); db.close()

    app = FastAPI()
    app.include_router(purchasing.po_router); app.include_router(purchasing.grn_router); app.include_router(purchasing.pinv_router); app.include_router(purchase_docs.router)
    def _db():
        d = Session()
        try: yield d
        finally: d.close()
    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[get_current_user] = lambda: current["user"]
    current["user"] = APPROVER
    return TestClient(app)


def make_po(c, qty_a=100, qty_b=50, approve=True):
    r = c.post("/api/purchase-orders", json={"po_date": "2026-11-29", "supplier_code": "S1", "lines": [
        {"item_code": "A", "qty": qty_a, "unit_price": 10}, {"item_code": "B", "qty": qty_b, "unit_price": 4}]})
    assert r.status_code == 201, r.text
    po = r.json()["po_number"]
    if approve:
        prev = current["user"]; current["user"] = APPROVER
        assert c.post(f"/api/purchase-orders/{po}/approve").status_code == 200
        current["user"] = prev
    return po


def grn(c, po, lines, reason=None):
    return c.post("/api/grn", json={"grn_date": "2026-11-29", "supplier_code": "S1", "po_number": po,
                                    "exception_reason": reason, "lines": lines})


def L(code, qty, cost=10): return {"item_code": code, "qty": qty, "unit_cost": cost}


def test_approve_requires_permission_and_draft(client):
    po = make_po(client, approve=False)
    current["user"] = CLERK
    assert client.post(f"/api/purchase-orders/{po}/approve").status_code == 403
    current["user"] = APPROVER
    r = client.post(f"/api/purchase-orders/{po}/approve")
    assert r.status_code == 200 and r.json()["status"] == "approved" and r.json()["approved_by"] == "المعتمِد"
    assert client.post(f"/api/purchase-orders/{po}/approve").status_code == 400


def test_partial_then_full_receipt_updates_status_and_received(client):
    po = make_po(client)
    assert grn(client, po, [L("A", 60)]).status_code == 201
    o = [p for p in client.get("/api/purchase-orders").json() if p["po_number"] == po][0]
    assert o["status"] == "partial" and [l["received_qty"] for l in o["lines"]] == [60, 0]
    assert grn(client, po, [L("A", 40), L("B", 50)]).status_code == 201
    o = [p for p in client.get("/api/purchase-orders").json() if p["po_number"] == po][0]
    assert o["status"] == "received"


def test_over_receipt_without_permission_is_403(client):
    po = make_po(client); current["user"] = CLERK
    r = grn(client, po, [L("A", 105)], reason="سبب")
    assert r.status_code == 403 and "صلاحية" in r.json()["detail"]


def test_over_receipt_with_permission_needs_reason_then_succeeds_and_is_logged(client):
    po = make_po(client)
    r = grn(client, po, [L("A", 105)])
    assert r.status_code == 400 and "سبب الاستثناء" in r.json()["detail"]
    r = grn(client, po, [L("A", 105)], reason="الشاحنة وصلت بزيادة")
    assert r.status_code == 201, r.text
    j = r.json()
    assert j["exceptions_approved_by"] == "المعتمِد" and "زيادة" in j["exception_notes"] and "الشاحنة" in j["exception_notes"]
    assert j["lines"][0]["over_qty"] == 5 and j["lines"][0]["ordered_qty"] == 100


def test_over_cap_blocked_even_for_approver(client):
    po = make_po(client)
    r = grn(client, po, [L("A", 115)], reason="x")
    assert r.status_code == 400 and "الحد المسموح" in r.json()["detail"]


def test_extra_item_permission_and_flag(client):
    po = make_po(client)
    current["user"] = CLERK
    assert grn(client, po, [L("Z", 3)], reason="x").status_code == 403
    current["user"] = APPROVER
    assert grn(client, po, [L("Z", 3)]).status_code == 400
    r = grn(client, po, [L("A", 10), L("Z", 3)], reason="طلب عاجل من الفرع")
    assert r.status_code == 201, r.text
    lines = {l["item_id"]: l for l in r.json()["lines"]}
    assert sorted(l["is_extra"] for l in lines.values()) == [False, True]


def test_policy_endpoint(client):
    r = client.get("/api/grn/policy").json()
    assert r["over_receipt_max_pct"] == 10.0 and r["can_approve_exceptions"] is True
    current["user"] = CLERK
    assert client.get("/api/grn/policy").json()["can_approve_exceptions"] is False


def test_edit_grn_cannot_bypass_rules(client):
    po = make_po(client)
    g = grn(client, po, [L("A", 50)]).json()["grn_number"]
    current["user"] = CLERK
    r = client.put(f"/api/grn/{g}", json={"grn_date": "2026-11-29", "supplier_code": "S1", "lines": [L("A", 90), L("Z", 1)]})
    assert r.status_code == 403
    current["user"] = APPROVER
    r = client.put(f"/api/grn/{g}", json={"grn_date": "2026-11-29", "supplier_code": "S1", "lines": [L("A", 90)]})
    assert r.status_code == 200, r.text


def test_cannot_receive_against_unapproved_po(client):
    po = make_po(client, approve=False)
    r = grn(client, po, [L("A", 10)])
    assert r.status_code == 400 and "لم يُعتمد" in r.json()["detail"]


def test_po_keeps_tax_type_for_invoice(client):
    r = client.post("/api/purchase-orders", json={"po_date": "2026-11-29", "supplier_code": "S1", "tax_type_code": "VAT15",
                    "lines": [{"item_code": "A", "qty": 10, "unit_price": 5}]})
    assert r.status_code == 201, r.text
    po = r.json()
    assert po["tax_type_code"] == "VAT15" and po["tax_calc_method"] == "exclusive"
    listed = [p for p in client.get("/api/purchase-orders").json() if p["po_number"] == po["po_number"]][0]
    assert listed["tax_type_code"] == "VAT15"


def test_delete_po_only_before_receipt(client):
    po = make_po(client, approve=False)
    assert client.delete(f"/api/purchase-orders/{po}").status_code == 200          # مسودة: يُحذف
    assert client.delete(f"/api/purchase-orders/{po}").status_code == 404
    po2 = make_po(client)                                                          # معتمد بلا استلام: يُحذف
    assert client.delete(f"/api/purchase-orders/{po2}").status_code == 200
    po3 = make_po(client)
    assert grn(client, po3, [L("A", 10)]).status_code == 201                       # بعد أي استلام: ممنوع
    r = client.delete(f"/api/purchase-orders/{po3}")
    assert r.status_code == 409 and "تم الاستلام" in r.json()["detail"]
    assert any(p["po_number"] == po3 for p in client.get("/api/purchase-orders").json())


# ---------- الحذف بالترتيب العكسي: استلام ← أمر شراء ----------
def _item_qty(code):
    d = Session(); q = float(d.query(M.Item).filter(M.Item.code == code).first().qty); d.close(); return q


def test_cancel_grn_reverses_stock_and_reopens_po_then_po_deletable(client):
    po = make_po(client)
    g = grn(client, po, [L("A", 100), L("B", 50)]).json()["grn_number"]
    assert _item_qty("A") == 100
    r = client.post(f"/api/grn/{g}/cancel")
    assert r.status_code == 200 and r.json()["invoice_status"] == "cancelled"
    assert _item_qty("A") == 0 and _item_qty("B") == 0
    o = [p for p in client.get("/api/purchase-orders").json() if p["po_number"] == po][0]
    assert o["status"] == "approved" and [l["received_qty"] for l in o["lines"]] == [0, 0]
    assert client.post(f"/api/grn/{g}/cancel").status_code == 400                    # لا يُلغى مرتين
    assert client.delete(f"/api/purchase-orders/{po}").status_code == 200             # الآن يُحذف الأمر
    listed = [x for x in client.get("/api/grn").json() if x["grn_number"] == g][0]
    assert listed["invoice_status"] == "cancelled" and listed["po_number"] is None


def test_cancel_partial_grn_goes_back_to_approved(client):
    po = make_po(client)
    g1 = grn(client, po, [L("A", 60)]).json()["grn_number"]
    o = [p for p in client.get("/api/purchase-orders").json() if p["po_number"] == po][0]
    assert o["status"] == "partial"
    assert client.post(f"/api/grn/{g1}/cancel").status_code == 200
    o = [p for p in client.get("/api/purchase-orders").json() if p["po_number"] == po][0]
    assert o["status"] == "approved"
    # بعد الإلغاء يمكن الاستلام الكامل من جديد (الإلغاء لا يُحتسب مستلماً)
    assert grn(client, po, [L("A", 100), L("B", 50)]).status_code == 201


def test_cancel_grn_blocked_when_invoiced_or_later_movement(client):
    po = make_po(client)
    g1 = grn(client, po, [L("A", 40)]).json()["grn_number"]
    g2 = grn(client, po, [L("A", 30)]).json()["grn_number"]
    r = client.post(f"/api/grn/{g1}/cancel")                                          # حركة لاحقة على نفس الصنف
    assert r.status_code == 400 and "لاحقة" in r.json()["detail"]
    assert client.post(f"/api/grn/{g2}/cancel").status_code == 200                    # الأحدث أولاً (ترتيب عكسي)
    assert client.post(f"/api/grn/{g1}/cancel").status_code == 200
    d = Session(); gg = d.query(M.GoodsReceipt).filter(M.GoodsReceipt.grn_number == g1).first(); gg.invoice_status = "invoiced"; d.commit(); d.close()
    # (مفوتر بعد الإلغاء ليس واقعاً؛ نختبر الرفض على استلام جديد)
    po2 = make_po(client)
    g3 = grn(client, po2, [L("B", 10)]).json()["grn_number"]
    d = Session(); gg = d.query(M.GoodsReceipt).filter(M.GoodsReceipt.grn_number == g3).first(); gg.invoice_status = "invoiced"; d.commit(); d.close()
    r = client.post(f"/api/grn/{g3}/cancel")
    assert r.status_code == 400 and "ألغِ الفاتورة" in r.json()["detail"]


def test_cancelled_grn_cannot_be_edited_and_needs_permission(client):
    po = make_po(client)
    g = grn(client, po, [L("A", 10)]).json()["grn_number"]
    current["user"] = CLERK
    assert client.post(f"/api/grn/{g}/cancel").status_code == 403                    # بلا صلاحية «حذف»
    current["user"] = FULL
    assert client.post(f"/api/grn/{g}/cancel").status_code == 200
    r = client.put(f"/api/grn/{g}", json={"grn_date": "2026-11-29", "supplier_code": "S1", "lines": [L("A", 5)]})
    assert r.status_code == 400 and "ملغى" in r.json()["detail"]


# ---------- الحذف النهائي للملغى (بيئات التجربة فقط) ----------
def _seed_invoice(grn_number, status="cancelled", number="INV-T1"):
    d = Session()
    entry = M.JournalEntry(entry_date=datetime.date.today(), description="t", status="cancelled", source_type="purchase_invoice")
    d.add(entry); d.flush()
    d.add(mk(M.PurchaseInvoice, inv_number=number, supplier_code="S1", grn_number=grn_number, status=status, total=10, journal_entry_id=entry.id))
    d.commit(); eid = entry.id; d.close(); return eid


def test_purge_disabled_by_default_and_only_for_cancelled(client, monkeypatch):
    monkeypatch.delenv("ALLOW_PURGE_CANCELLED", raising=False)
    po = make_po(client)
    g = grn(client, po, [L("A", 10)]).json()["grn_number"]
    assert client.get("/api/grn/policy").json()["purge_enabled"] is False
    assert client.delete(f"/api/grn/{g}/purge").status_code == 403                    # غير مفعّل
    monkeypatch.setenv("ALLOW_PURGE_CANCELLED", "true")
    assert client.get("/api/grn/policy").json()["purge_enabled"] is True
    r = client.delete(f"/api/grn/{g}/purge")
    assert r.status_code == 400 and "الملغى" in r.json()["detail"]                    # نشط: لا يُحذف نهائياً
    assert client.post(f"/api/grn/{g}/cancel").status_code == 200
    assert client.delete(f"/api/grn/{g}/purge").status_code == 200
    assert [x for x in client.get("/api/grn").json() if x["grn_number"] == g] == []
    assert client.delete(f"/api/purchase-orders/{po}").status_code == 200


def test_purge_invoice_and_grn_in_reverse_order(client, monkeypatch):
    monkeypatch.setenv("ALLOW_PURGE_CANCELLED", "1")
    po = make_po(client)
    g = grn(client, po, [L("A", 10)]).json()["grn_number"]
    assert client.post(f"/api/grn/{g}/cancel").status_code == 200
    eid = _seed_invoice(g)                                   # فاتورة ملغاة مرتبطة بالاستلام الملغى
    assert client.delete(f"/api/grn/{g}/purge").status_code == 409                    # الفاتورة أولاً
    assert client.delete("/api/purchase-invoices/INV-T1/purge").status_code == 200
    d = Session(); assert d.query(M.JournalEntry).filter(M.JournalEntry.id == eid).first() is None; d.close()
    assert client.delete(f"/api/grn/{g}/purge").status_code == 200


def test_purge_invoice_rules(client, monkeypatch):
    monkeypatch.setenv("ALLOW_PURGE_CANCELLED", "true")
    po = make_po(client)
    g = grn(client, po, [L("A", 10)]).json()["grn_number"]
    _seed_invoice(g, status="posted", number="INV-T2")
    r = client.delete("/api/purchase-invoices/INV-T2/purge")
    assert r.status_code == 400 and "الملغاة" in r.json()["detail"]
    assert client.delete("/api/purchase-invoices/NOPE/purge").status_code == 404
    current["user"] = CLERK
    assert client.delete("/api/purchase-invoices/INV-T2/purge").status_code == 403    # بلا صلاحية «حذف»


# ---------- تفاصيل الأمر + مسار المستند ----------
def _save_doc(c, t, number, **payload):
    r = c.post(f"/api/purchase-docs/{t}", json={"doc_number": number, "client_uid": "u", "payload": {"number": number, "title": number, "status": "مسودة", **payload}})
    assert r.status_code == 200, r.text


def _chain(c):
    _save_doc(c, "pr", "PR-0001"); _save_doc(c, "rfq", "RFQ-0001", prRef="PR-0001")
    r = c.post("/api/purchase-orders", json={"po_date": "2026-12-01", "supplier_code": "S1", "source_pr": "PR-0001", "source_rfq": "RFQ-0001",
               "lines": [{"item_code": "A", "qty": 100, "unit_price": 10}]})
    po = r.json()["po_number"]; assert c.post(f"/api/purchase-orders/{po}/approve").status_code == 200
    g = grn(c, po, [L("A", 100)]).json()["grn_number"]
    _seed_invoice(g, status="posted", number="INV-T9")
    return po, g


def _nums(t, kind): return [x["number"] for x in t["nodes"][kind]]


def test_trace_same_chain_from_every_entry_point(client):
    po, g = _chain(client)
    for typ, num in (("pr", "PR-0001"), ("rfq", "RFQ-0001"), ("po", po), ("grn", g), ("inv", "INV-T9")):
        t = client.get(f"/api/purchase-docs/trace/{typ}/{num}").json()
        assert (_nums(t, "pr"), _nums(t, "rfq"), _nums(t, "po"), _nums(t, "grn"), _nums(t, "inv")) == (["PR-0001"], ["RFQ-0001"], [po], [g], ["INV-T9"]), typ
    t = client.get("/api/purchase-docs/trace/pr/PR-0001").json()
    assert [s["type"] for s in t["blocking_steps"]] == ["inv", "grn", "po", "rfq"] and t["deletable"] is False   # ترتيب عكسي
    assert client.get("/api/purchase-docs/trace/inv/INV-T9").json()["deletable"] is True
    po_node = t["nodes"]["po"][0]
    assert po_node["status"] == "مستلم بالكامل" and po_node["ordered_value"] == 1000 and po_node["received_value"] == 1000


def test_trace_marks_cancelled_and_unblocks(client):
    po, g = _chain(client)
    d = Session(); d.query(M.PurchaseInvoice).filter(M.PurchaseInvoice.inv_number == "INV-T9").first().status = "cancelled"
    gg = d.query(M.GoodsReceipt).filter(M.GoodsReceipt.grn_number == g).first(); gg.invoice_status = "not_invoiced"; d.commit(); d.close()
    assert client.post(f"/api/grn/{g}/cancel").status_code == 200
    t = client.get("/api/purchase-docs/trace/po/" + po).json()
    assert t["nodes"]["inv"][0]["cancelled"] is True and t["nodes"]["grn"][0]["cancelled"] is True
    assert t["deletable"] is True                                                    # لا استلام/فاتورة نشطة
    assert [s["type"] for s in client.get("/api/purchase-docs/trace/pr/PR-0001").json()["blocking_steps"]] == ["po", "rfq"]


def test_trace_legacy_po_and_unknown(client):
    po = make_po(client)
    t = client.get("/api/purchase-docs/trace/po/" + po).json()
    assert _nums(t, "po") == [po] and t["nodes"]["pr"] == [] and t["nodes"]["rfq"] == []
    assert client.get("/api/purchase-docs/trace/po/NOPE").status_code == 404
    assert client.get("/api/purchase-docs/trace/xx/1").status_code == 404


def test_po_details_round_trip_and_size_guard(client):
    det = {"supplierName": "مورد", "lines": [{"productName": "A", "taxRate": 15}], "decision": {"selectedBy": "AI"}, "attachments": [{"name": "a.pdf", "size": 10}]}
    r = client.post("/api/purchase-orders", json={"po_date": "2026-12-01", "supplier_code": "S1", "details": det, "lines": [{"item_code": "A", "qty": 1, "unit_price": 1}]})
    assert r.status_code == 201 and r.json()["details"]["decision"]["selectedBy"] == "AI"
    got = [p for p in client.get("/api/purchase-orders").json() if p["po_number"] == r.json()["po_number"]][0]
    assert got["details"]["lines"][0]["taxRate"] == 15
    big = {"blob": "x" * 250_000}
    r = client.post("/api/purchase-orders", json={"po_date": "2026-12-01", "supplier_code": "S1", "details": big, "lines": [{"item_code": "A", "qty": 1, "unit_price": 1}]})
    assert r.status_code == 413


# ---------- المطابقة الثلاثية + الدفعات + «بانتظار إجرائك» ----------
def _accounts():
    d = Session()
    for code in ("211", "2111", "2112", "1211", "2121", "117", "213"):
        if not d.query(M.Account).filter(M.Account.code == code).first():
            d.add(mk(M.Account, code=code, name_ar="حساب " + code))
    d.commit(); d.close()


def _invoice(c, grn_number, **extra):
    return c.post("/api/purchase-invoices", json={"grn_number": grn_number, "inv_date": "2026-12-01", "supplier_inv_number": "S-77", **extra})


def _grn_100(c):
    po = make_po(c)
    g = grn(c, po, [L("A", 10)]).json()["grn_number"]      # 10 × 10 = 100
    return po, g


def test_invoice_three_way_match(client):
    _accounts()
    po, g = _grn_100(client)
    r = _invoice(client, g, supplier_total=120)             # فرق 20: بلا سبب
    assert r.status_code == 400 and "سبب الفرق" in r.json()["detail"], r.text
    current["user"] = CLERK
    assert _invoice(client, g, supplier_total=120, match_reason="x").status_code == 403    # بلا صلاحية اعتماد
    current["user"] = FULL
    r = _invoice(client, g, supplier_total=120, match_reason="المورد أضاف رسوم نقل")
    assert r.status_code == 201, r.text
    j = r.json(); assert j["match_status"] == "variance" and j["match_diff"] == 20 and j["match_approved_by"] == "مدير" and "نقل" in j["match_notes"]


def test_invoice_match_within_tolerance_and_unchecked(client):
    _accounts()
    po, g = _grn_100(client)
    r = _invoice(client, g, supplier_total=100.04)           # ضمن تسامح التقريب
    assert r.status_code == 201 and r.json()["match_status"] == "matched" and r.json()["supplier_total"] == 100.04
    po2, g2 = _grn_100(client)
    r = _invoice(client, g2)                                  # بلا إدخال: «لم تُطابق»
    assert r.status_code == 201 and r.json()["match_status"] == "unchecked"
    assert client.get("/api/grn/policy").json()["invoice_match_tolerance_pct"] == 0.5


def _seed_payment(inv_number, amount, status="posted", number="PAY-T1"):
    d = Session()
    d.add(mk(M.SupplierPayment, payment_number=number, supplier_code="S1", amount=amount, status=status, payment_method="cash", account_code="123", payment_date=datetime.date.today()))
    d.flush(); d.add(M.SupplierPaymentAllocation(payment_number=number, inv_number=inv_number, amount=amount)); d.commit(); d.close()


def test_trace_includes_payment_and_blocks_invoice(client):
    _accounts()
    po, g = _grn_100(client)
    inv = _invoice(client, g, supplier_total=100).json()["inv_number"]
    _seed_payment(inv, 40)
    t = client.get(f"/api/purchase-docs/trace/inv/{inv}").json()
    assert [p["number"] for p in t["nodes"]["pay"]] == ["PAY-T1"] and t["nodes"]["inv"][0]["paid"] == 40 and t["nodes"]["inv"][0]["outstanding"] == 60
    assert t["nodes"]["po"][0]["paid_value"] == 40 and t["deletable"] is False and t["blocking_steps"][0]["type"] == "pay"
    t2 = client.get("/api/purchase-docs/trace/pay/PAY-T1").json()
    assert _nums(t2, "inv") == [inv] and _nums(t2, "po") == [po]
    assert client.get("/api/purchase-docs/trace/pay/NOPE").status_code == 404


def test_pending_summary_groups(client):
    _accounts()
    _save_doc(client, "pr", "PR-0001")                                        # بلا عرض سعر
    _save_doc(client, "pr", "PR-0002"); _save_doc(client, "rfq", "RFQ-0001", prRef="PR-0002")   # عرض بلا أمر
    p_draft = make_po(client, approve=False)
    p_wait = make_po(client)                                                   # معتمد بلا استلام
    p_part = make_po(client); grn(client, p_part, [L("A", 30)])                # استلام جزئي (بانتظار الفوترة)
    po, g = _grn_100(client); inv = _invoice(client, g).json()["inv_number"]    # فاتورة بلا مطابقة
    d = Session(); d.query(M.PurchaseInvoice).filter(M.PurchaseInvoice.inv_number == inv).first().inv_date = datetime.date(2026, 1, 1); d.commit(); d.close()
    r = client.get("/api/purchase-docs/pending/summary?late_days=0").json()
    by = {x["key"]: x for x in r["groups"]}
    assert [i["number"] for i in by["po_draft"]["items"]] == [p_draft]
    assert p_wait in [i["number"] for i in by["po_awaiting_receipt"]["items"]] and by["po_awaiting_receipt"]["severity"] == "warn"
    assert p_part in [i["number"] for i in by["po_partial"]["items"]]
    assert by["grn_to_invoice"]["count"] >= 1
    assert [i["number"] for i in by["rfq_no_po"]["items"]] == ["RFQ-0001"] and [i["number"] for i in by["pr_no_rfq"]["items"]] == ["PR-0001"]
    assert [i["number"] for i in by["inv_overdue"]["items"]] == [inv] and by["inv_overdue"]["severity"] == "alert"
    assert inv in [i["number"] for i in by["inv_unmatched"]["items"]]
    assert r["total"] > 0
