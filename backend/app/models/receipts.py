# -*- coding: utf-8 -*-
"""طرق الدفع وسندات قبض العملاء (الهجرة 050)."""
from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Integer, JSON, Numeric, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.database import Base

PM_KINDS = {"cash": "نقدي", "card": "شبكة / بطاقة", "transfer": "تحويل بنكي", "wallet": "محفظة إلكترونية",
            "credit": "آجل (على الحساب)", "other": "أخرى"}


class PaymentMethod(Base):
    """طريقة دفع معرّفة بالنظام (نقدي، مدى، تحويل، آجل...). مرتبطة بحساب محاسبي،
    وبمزوّد خدمة اختياري (provider + provider_config) للربط لاحقاً بأجهزة/بوابات الدفع."""
    __tablename__ = "payment_methods"

    code = Column(String(20), primary_key=True)
    name = Column(String(100), nullable=False)
    kind = Column(String(20), nullable=False, default="other")       # cash|card|transfer|wallet|credit|other
    account_code = Column(String(20), ForeignKey("accounts.code"), nullable=True)
    provider = Column(String(40))                                      # manual | mada | stcpay | applepay | tap | ...
    provider_config = Column(JSON)
    requires_reference = Column(Boolean, nullable=False, default=False)  # رقم عملية/مرجع إلزامي
    fee_percent = Column(Numeric(6, 3), nullable=False, default=0)     # عمولة الجهة (للتقارير لاحقاً)
    is_active = Column(Boolean, nullable=False, default=True)
    is_system = Column(Boolean, nullable=False, default=False)
    sort_order = Column(Integer, nullable=False, default=100)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class CustomerReceipt(Base):
    """سند قبض من عميل — يُخصَّص على فاتورة أو أكثر، ويُرحَّل قيده:
    مدين حساب طريقة الدفع (صندوق/بنك) / دائن حساب العميل."""
    __tablename__ = "customer_receipts"

    receipt_number = Column(String(30), primary_key=True)
    receipt_date = Column(Date, nullable=False)
    customer_code = Column(String(30), ForeignKey("customers.code"), nullable=False)
    method_code = Column(String(20), ForeignKey("payment_methods.code"), nullable=False)
    account_code = Column(String(20), ForeignKey("accounts.code"), nullable=False)
    amount = Column(Numeric(18, 2), nullable=False, default=0)
    opening_amount = Column(Numeric(18, 2), nullable=False, default=0)   # الجزء المطبَّق على الرصيد الافتتاحي
    reference = Column(String(120))
    notes = Column(Text)
    source = Column(String(20), nullable=False, default="manual")       # manual | pos
    pos_session_id = Column(Integer)
    status = Column(String(20), nullable=False, default="posted")
    kind = Column(String(10), nullable=False, default="normal", server_default="normal")   # normal | advance (دفعة مقدمة)
    journal_entry_id = Column(Integer, ForeignKey("journal_entries.id"), nullable=True)
    created_by = Column(String(80))
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    allocations = relationship("CustomerReceiptAllocation", backref="receipt", cascade="all, delete-orphan")


class CustomerReceiptAllocation(Base):
    __tablename__ = "customer_receipt_allocations"

    id = Column(Integer, primary_key=True)
    receipt_number = Column(String(30), ForeignKey("customer_receipts.receipt_number"), nullable=False, index=True)
    inv_number = Column(String(30), ForeignKey("sales_invoices.inv_number"), nullable=False, index=True)
    amount = Column(Numeric(18, 2), nullable=False, default=0)
    journal_entry_id = Column(Integer, nullable=True)   # قيد تسوية الدفعة المقدمة (إن وُجد)
