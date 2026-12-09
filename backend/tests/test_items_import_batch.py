# -*- coding: utf-8 -*-
"""استيراد الأصناف من Excel: قيد افتتاحي واحد مجمّع للملف كله (وليس قيداً لكل صنف)."""
import os, sys, datetime
os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
os.environ.setdefault("JWT_SECRET_KEY", "x" * 48)
os.environ.setdefault("JWT_SECRET", "x" * 48)
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker, configure_mappers

from app.database import Base, engine, get_db
import app.models.models as M
import app.models.user, app.models.warehouse, app.models.location, app.models.warehouse_stock, app.models.audit_log  # noqa
from app.models.warehouse import Warehouse
from app.models.location import WarehouseLocation
from app.models.warehouse_stock import WarehouseStock
from app.routers import inventory

configure_mappers()
Session = sessionmaker(bind=engine, autoflush=False)


@pytest.fixture()
def client():
    Base.metadata.drop_all(engine); Base.metadata.create_all(engine)
    d = Session()
    d.add(M.Account(code="123", name_ar="المخزون", account_type="أصول")); d.add(M.Account(code="34", name_ar="أرصدة افتتاحية — مخزون", account_type="حقوق ملكية"))
    d.add(Warehouse(code="W1", name="رئيسي", is_default=True, is_active=True)); d.add(Warehouse(code="W2", name="فرع", is_active=True))
    d.commit(); ids = [w.id for w in d.query(Warehouse).order_by(Warehouse.id).all()]
    for n, wid in enumerate(ids): d.add(WarehouseLocation(warehouse_id=wid, code=f'L{n}', name='موقع'))
    d.commit(); d.close()
    app = FastAPI(); app.include_router(inventory.router)
    def _db():
        x = Session()
        try: yield x
        finally: x.close()
    app.dependency_overrides[get_db] = _db
    c = TestClient(app); c.wh = ids
    return c


def row(code, qty=0, cost=0, wh=None, **kw):
    return {"code": code, "name": "صنف " + code, "unit": "حبة", "opening_qty": qty, "default_cost": cost, "default_warehouse_id": wh, **kw}


def entries():
    d = Session(); e = d.query(M.JournalEntry).filter(M.JournalEntry.source_type == "opening_stock").all()
    out = [(x.id, float(x.total_amount), x.description, [(l.account_code, float(l.debit), float(l.credit)) for l in d.query(M.JournalEntryLine).filter(M.JournalEntryLine.entry_id == x.id).order_by(M.JournalEntryLine.line_no)]) for x in e]
    d.close(); return out


def test_one_consolidated_entry_for_the_whole_sheet(client):
    w1, w2 = client.wh
    r = client.post("/api/items/import-batch", json={"source_name": "items.xlsx", "items": [
        row("A", 10, 5, w1), row("B", 4, 2.5, w1), row("C", 20, 1.25, w2), row("D", 0, 9)]})            # D بلا رصيد
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["created"] == ["A", "B", "C", "D"] and j["failed"] == []
    es = entries()
    assert len(es) == 1                                                       # قيد واحد وليس قيداً لكل صنف
    _id, total, desc, lines = es[0]
    assert total == 50 + 10 + 25 == 85 and lines == [("123", 85.0, 0.0), ("34", 0.0, 85.0)]
    assert "items.xlsx" in desc and "3 صنف" in desc
    assert j["opening"]["total"] == 85 and len(j["opening"]["grns"]) == 2     # إذن لكل مستودع، والقيد واحد
    d = Session()
    grns = d.query(M.GoodsReceipt).filter(M.GoodsReceipt.invoice_status == "opening").all()
    assert {g.journal_entry_id for g in grns} == {_id} and sorted(float(g.total) for g in grns) == [25.0, 60.0]
    a = d.query(M.Item).filter(M.Item.code == "A").first(); assert float(a.qty) == 10 and float(a.avg_cost) == 5
    assert d.query(M.StockMove).filter(M.StockMove.move_type == "افتتاحي").count() == 3
    assert d.query(WarehouseStock).count() == 3
    d.close()


def test_bad_rows_fail_alone_and_good_rows_still_post(client):
    w1, _ = client.wh
    client.post("/api/items", json=row("DUP"))                                  # موجود مسبقاً
    r = client.post("/api/items/import-batch", json={"items": [
        row("OK1", 2, 10, w1), row("DUP", 5, 5, w1), row("OK2", 1, 3, w1, category_code="NOPE"), row("OK1", 9, 9, w1), row("OK3", 3, 1, w1)]})
    j = r.json(); assert r.status_code == 200
    assert j["created"] == ["OK1", "OK3"] and [f["code"] for f in j["failed"]] == ["DUP", "OK2", "OK1"]
    assert entries()[0][1] == 2 * 10 + 3 * 1                                    # القيد يضم الصحيح فقط
    assert len(entries()) == 1


def test_missing_accounts_roll_back_everything(client):
    d = Session(); d.query(M.Account).filter(M.Account.code == "34").delete(); d.commit(); d.close()
    r = client.post("/api/items/import-batch", json={"items": [row("A", 1, 1, client.wh[0]), row("B", 2, 2, client.wh[0])]})
    assert r.status_code == 400 and "أرصدة افتتاحية" in r.json()["detail"]
    d = Session(); assert d.query(M.Item).count() == 0 and d.query(M.JournalEntry).count() == 0; d.close()   # لا شيء بقي


def test_no_opening_values_creates_no_entry(client):
    r = client.post("/api/items/import-batch", json={"items": [row("A"), row("B", 0, 0)]})
    assert r.status_code == 200 and r.json()["opening"] is None and entries() == []


def test_deleting_items_shrinks_then_removes_the_shared_entry(client):
    w1, _ = client.wh
    client.post("/api/items/import-batch", json={"items": [row("A", 10, 5, w1), row("B", 4, 2.5, w1)]})
    r = client.delete("/api/items/A?confirm=true"); assert r.status_code == 204, r.text
    es = entries(); assert len(es) == 1 and es[0][1] == 10 and es[0][3] == [("123", 10.0, 0.0), ("34", 0.0, 10.0)]
    d = Session(); g = d.query(M.GoodsReceipt).filter(M.GoodsReceipt.invoice_status == "opening").first(); assert float(g.total) == 10; d.close()
    assert client.delete("/api/items/B?confirm=true").status_code == 204
    assert entries() == []                                                       # آخر صنف: القيد والإذن يُحذفان
    d = Session(); assert d.query(M.GoodsReceipt).count() == 0; d.close()


# ---------- حذف إذن رصيد افتتاحي كاملًا (التراجع عن استيراد) ----------
def _import_two_warehouses(client):
    w1, w2 = client.wh
    j = client.post("/api/items/import-batch", json={"source_name": "t.xlsx", "items": [
        row("A", 10, 5, w1), row("B", 4, 2.5, w1), row("C", 20, 1.25, w2)]}).json()
    return j["opening"]["grns"]


def test_delete_whole_opening_receipt_keeps_the_other_warehouse(client):
    g1, g2 = _import_two_warehouses(client)                       # g1: A+B (60)، g2: C (25)، قيد واحد 85
    pv = client.get(f"/api/items/opening-receipts/{g1}/delete-preview").json()
    assert pv["can_delete"] and sorted(pv["items"]) == ["A", "B"] and pv["total"] == 60
    assert client.delete(f"/api/items/opening-receipts/{g1}").status_code == 409              # يتطلب تأكيداً
    r = client.delete(f"/api/items/opening-receipts/{g1}?confirm=true")
    assert r.status_code == 200 and sorted(r.json()["items"]) == ["A", "B"]
    d = Session()
    assert [i.code for i in d.query(M.Item).all()] == ["C"]
    assert [g.grn_number for g in d.query(M.GoodsReceipt).all()] == [g2]
    d.close()
    es = entries(); assert len(es) == 1 and es[0][1] == 25 and es[0][3] == [("123", 25.0, 0.0), ("34", 0.0, 25.0)]
    assert client.delete(f"/api/items/opening-receipts/{g2}?confirm=true").status_code == 200
    assert entries() == []                                                                    # آخر إذن: القيد يُحذف
    d = Session(); assert d.query(M.Item).count() == 0 and d.query(M.StockMove).count() == 0 and d.query(WarehouseStock).count() == 0; d.close()


def test_delete_opening_receipt_is_all_or_nothing(client):
    g1, g2 = _import_two_warehouses(client)
    d = Session(); b = d.query(M.Item).filter(M.Item.code == "B").first()
    d.add(M.StockMove(move_date=datetime.date.today(), item_id=b.id, move_type="استلام مشتريات", reference="X", qty=1, unit_cost=1, balance_after=5)); d.commit(); d.close()
    pv = client.get(f"/api/items/opening-receipts/{g1}/delete-preview").json()
    assert pv["can_delete"] is False and pv["blocked"][0]["code"] == "B"
    r = client.delete(f"/api/items/opening-receipts/{g1}?confirm=true")
    assert r.status_code == 400 and "B" in r.json()["detail"]
    d = Session(); assert d.query(M.Item).count() == 3 and d.query(M.GoodsReceipt).count() == 2; d.close()   # لم يُحذف شيء
    assert entries()[0][1] == 85
    assert client.get("/api/items/opening-receipts/NOPE/delete-preview").status_code == 404


# ---------- أذون يتيمة بقيت بعد حذف المنتجات (من إصدارات قديمة) ----------
def _make_orphan(total=30.0):
    d = Session()
    e = M.JournalEntry(entry_date=datetime.date.today(), description="رصيد افتتاحي", status="posted", source_type="opening_stock", source_ref="", total_amount=total)
    d.add(e); d.flush()
    d.add(M.JournalEntryLine(entry_id=e.id, line_no=1, account_code="123", debit=total, credit=0, line_description="م"))
    d.add(M.JournalEntryLine(entry_id=e.id, line_no=2, account_code="34", debit=0, credit=total, line_description="د"))
    g = M.GoodsReceipt(grn_number="GRN-OLD1", grn_date=datetime.date.today(), invoice_status="opening", total=total, journal_entry_id=e.id)
    d.add(g); d.commit(); eid = e.id; d.close(); return "GRN-OLD1", eid


def test_orphan_opening_receipt_can_be_deleted_with_its_entry(client):
    grn, eid = _make_orphan(30)
    pv = client.get(f"/api/items/opening-receipts/{grn}/delete-preview").json()
    assert pv["can_delete"] and pv["items"] == [] and "بلا أصناف" in pv["message"]
    assert client.delete(f"/api/items/opening-receipts/{grn}").status_code == 409
    assert client.delete(f"/api/items/opening-receipts/{grn}?confirm=true").status_code == 200
    d = Session(); assert d.query(M.GoodsReceipt).count() == 0 and d.query(M.JournalEntry).count() == 0; d.close()


def test_orphan_report_and_cleanup(client):
    _make_orphan(30)
    w1, _ = client.wh
    client.post("/api/items/import-batch", json={"items": [row("A", 10, 5, w1)]})         # إذن سليم لا يُمسّ
    d = Session()
    d.add(M.JournalEntry(entry_date=datetime.date.today(), description="قيد بلا إذن", status="posted", source_type="opening_stock", source_ref="", total_amount=7)); d.commit(); d.close()
    rep = client.get("/api/items/opening-orphans").json()
    assert [r["grn_number"] for r in rep["receipts_without_items"]] == ["GRN-OLD1"] and len(rep["entries_without_receipt"]) == 1
    res = client.post("/api/items/opening-orphans/cleanup").json()
    assert res["removed"] == ["GRN-OLD1"] and len(res["entries_without_receipt"]) == 1    # القيد اليتيم يُعرض فقط
    d = Session(); assert d.query(M.GoodsReceipt).count() == 1 and d.query(M.Item).count() == 1; d.close()
    assert any(e[1] == 50 for e in entries())                                             # قيد الصنف السليم كما هو
