# -*- coding: utf-8 -*-
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from app.core.grn_rules import evaluate_receipt, po_status, over_receipt_cap_pct

ORD = {1: 100.0, 2: 50.0}


def run(incoming, received=None, cap=10.0, can=False):
    return evaluate_receipt(ORD, received or {}, incoming, cap, can)


def test_exact_receipt_has_no_exceptions():
    r = run([{"item_id": 1, "code": "A", "qty": 100}])
    assert not r["exceptions"] and not r["permission_errors"] and not r["cap_errors"]


def test_partial_receipt_is_fine():
    r = run([{"item_id": 1, "code": "A", "qty": 80}])
    assert not r["exceptions"]


def test_over_needs_permission():
    r = run([{"item_id": 1, "code": "A", "qty": 105}])
    assert r["exceptions"][0]["type"] == "over" and r["permission_errors"]
    r = run([{"item_id": 1, "code": "A", "qty": 105}], can=True)
    assert r["exceptions"] and not r["permission_errors"] and not r["cap_errors"]
    assert abs(r["per_item"][1]["over"] - 5) < 1e-9


def test_over_cap_blocks_even_with_permission():
    r = run([{"item_id": 1, "code": "A", "qty": 115}], can=True)
    assert r["cap_errors"]


def test_cap_counts_previous_receipts():
    r = run([{"item_id": 1, "code": "A", "qty": 40}], received={1: 70.0}, can=True)  # 110 total = exactly +10%
    assert not r["cap_errors"] and r["exceptions"]
    r = run([{"item_id": 1, "code": "A", "qty": 41}], received={1: 70.0}, can=True)
    assert r["cap_errors"]


def test_unlimited_cap():
    r = run([{"item_id": 1, "code": "A", "qty": 500}], cap=None, can=True)
    assert not r["cap_errors"] and r["exceptions"]


def test_extra_item_needs_permission():
    r = run([{"item_id": 9, "code": "Z", "qty": 3}])
    assert r["exceptions"][0]["type"] == "extra" and r["permission_errors"]
    assert r["per_item"][9]["is_extra"] is True
    r = run([{"item_id": 9, "code": "Z", "qty": 3}], can=True)
    assert not r["permission_errors"]


def test_same_item_on_two_lines_is_aggregated():
    r = run([{"item_id": 1, "code": "A", "qty": 60}, {"item_id": 1, "code": "A", "qty": 60}], can=True)
    assert abs(r["per_item"][1]["over"] - 20) < 1e-9 and r["cap_errors"]


def test_po_status_transitions():
    assert po_status(ORD, {}, "approved") == "approved"
    assert po_status(ORD, {1: 10}, "approved") == "partial"
    assert po_status(ORD, {1: 100, 2: 50}, "approved") == "received"
    assert po_status(ORD, {1: 120, 2: 50}, "approved") == "received"
    assert po_status(ORD, {1: 100}, "approved") == "partial"
    assert po_status(ORD, {}, "received") == "approved" and po_status(ORD, {}, "partial") == "approved" and po_status(ORD, {}, "draft") == "draft"


def test_cap_env(monkeypatch=None):
    os.environ["GRN_OVER_RECEIPT_MAX_PCT"] = "unlimited"
    assert over_receipt_cap_pct() is None
    os.environ["GRN_OVER_RECEIPT_MAX_PCT"] = "5"
    assert over_receipt_cap_pct() == 5.0
    os.environ["GRN_OVER_RECEIPT_MAX_PCT"] = "abc"
    assert over_receipt_cap_pct() == 10.0
    del os.environ["GRN_OVER_RECEIPT_MAX_PCT"]
    assert over_receipt_cap_pct() == 10.0
