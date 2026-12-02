# -*- coding: utf-8 -*-
"""اختبار تكاملي (SQLite) لطلبات الشراء وعروض الأسعار المحفوظة في قاعدة البيانات."""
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
from app.core.security import get_current_user
from app.routers import purchase_docs, purchasing

configure_mappers()
Session = sessionmaker(bind=engine, autoflush=False)


class FakeRole:
    is_active = True
    def __init__(self, perms): self.permissions = perms


class FakeUser:
    is_active = True
    def __init__(self, uid, name, perms): self.id, self.full_name, self.role_rel = uid, name, FakeRole(perms)


FULL = FakeUser(1, "مدير", {"purchasing": ["view", "create", "edit", "delete", "approve"]})
CLERK = FakeUser(2, "موظف", {"purchasing": ["view", "create"]})
current = {"user": FULL}


@pytest.fixture()
def client():
    Base.metadata.drop_all(engine); Base.metadata.create_all(engine)
    db = Session()
    db.add(M.Supplier(code="S1", name="مورد", is_active=True)); db.commit(); db.close()
    app = FastAPI()
    app.include_router(purchase_docs.router); app.include_router(purchasing.po_router)
    def _db():
        d = Session()
        try: yield d
        finally: d.close()
    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[get_current_user] = lambda: current["user"]
    current["user"] = FULL
    return TestClient(app)


def save(c, t, number, uid="u1", **payload):
    body = {"doc_number": number, "client_uid": uid, "payload": {"number": number, "title": "t", "status": "مسودة", **payload}}
    return c.post(f"/api/purchase-docs/{t}", json=body)


def make_po(c, **src):
    db = Session()
    db.add(M.Item(code="A", name="A", unit="حبة", qty=0, avg_cost=0, is_active=True)); db.commit(); db.close()
    r = c.post("/api/purchase-orders", json={"po_date": "2026-12-01", "supplier_code": "S1", "lines": [{"item_code": "A", "qty": 1, "unit_price": 1}], **src})
    assert r.status_code == 201, r.text
    return r.json()


def test_create_list_update_version(client):
    r = save(client, "pr", "PR-0001"); assert r.status_code == 200 and r.json()["version"] == 1
    r = save(client, "pr", "PR-0001", title="معدّل"); assert r.status_code == 200 and r.json()["version"] == 2
    lst = client.get("/api/purchase-docs/pr").json(); assert len(lst) == 1 and lst[0]["payload"]["title"] == "معدّل"
    r = client.post("/api/purchase-docs/pr", json={"doc_number": "PR-0001", "client_uid": "u1", "expected_version": 1, "payload": {"title": "x"}})
    assert r.status_code == 409 and "مستخدم آخر" in r.json()["detail"]


def test_number_collision_between_users_renumbers(client):
    save(client, "pr", "PR-0001", uid="userA"); save(client, "pr", "PR-0002", uid="userA")
    r = save(client, "pr", "PR-0001", uid="userB")                      # مستخدم آخر أخذ الرقم نفسه
    j = r.json(); assert r.status_code == 200 and j["doc_number"] == "PR-0003" and j["renumbered_from"] == "PR-0001"
    assert j["payload"]["number"] == "PR-0003"
    assert len(client.get("/api/purchase-docs/pr").json()) == 3


def test_pr_locked_by_rfq_then_unlocked_in_reverse_order(client):
    save(client, "pr", "PR-0001"); save(client, "rfq", "RFQ-0001", prRef="PR-0001")
    r = client.delete("/api/purchase-docs/pr/PR-0001")
    assert r.status_code == 409 and "RFQ-0001" in r.json()["detail"]
    assert save(client, "pr", "PR-0001", title="غيّر").status_code == 409          # لا تعديل
    assert save(client, "pr", "PR-0001", status="أمر شراء معتمد").status_code == 200  # الحالة فقط مسموحة
    assert client.delete("/api/purchase-docs/rfq/RFQ-0001").status_code == 200
    assert client.delete("/api/purchase-docs/pr/PR-0001").status_code == 200


def test_rfq_locked_by_po_and_po_source_links(client):
    save(client, "pr", "PR-0001"); save(client, "rfq", "RFQ-0001", prRef="PR-0001")
    po = make_po(client, source_pr="PR-0001", source_rfq="RFQ-0001")
    assert po["source_rfq"] == "RFQ-0001"
    assert client.delete("/api/purchase-docs/rfq/RFQ-0001").status_code == 409
    assert client.delete("/api/purchase-docs/pr/PR-0001").status_code == 409
    assert client.delete(f"/api/purchase-orders/{po['po_number']}").status_code == 200   # عكسيّاً: الأمر أولاً
    assert client.delete("/api/purchase-docs/rfq/RFQ-0001").status_code == 200
    assert client.delete("/api/purchase-docs/pr/PR-0001").status_code == 200
    assert client.get("/api/purchase-docs/rfq").json() == []


def test_permissions_edit_and_delete(client):
    current["user"] = CLERK
    assert save(client, "pr", "PR-0009", uid="c").status_code == 200                # الإنشاء بصلاحية «إضافة»
    assert save(client, "pr", "PR-0009", uid="c", title="x").status_code == 403     # التعديل يتطلب «تعديل»
    assert client.delete("/api/purchase-docs/pr/PR-0009").status_code == 403        # الحذف يتطلب «حذف»
    current["user"] = FULL
    assert client.delete("/api/purchase-docs/pr/PR-0009").status_code == 200
    assert client.delete("/api/purchase-docs/pr/PR-0009").json().get("missing") is True
    assert client.get("/api/purchase-docs/xx").status_code == 404


def test_status_only_update_ignores_stale_version(client):
    save(client, "pr", "PR-0001")
    r = client.post("/api/purchase-docs/pr", json={"doc_number": "PR-0001", "client_uid": "u1", "expected_version": 99,
                    "payload": {"number": "PR-0001", "title": "t", "status": "تم إنشاء أمر شراء"}})
    assert r.status_code == 200 and r.json()["status"] == "تم إنشاء أمر شراء"
