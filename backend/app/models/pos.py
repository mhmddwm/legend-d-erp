# -*- coding: utf-8 -*-
"""نقاط البيع: جلسات الكاشير والبيع والمدفوعات (الهجرة 049)."""
from sqlalchemy import Column, Date, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.database import Base


class PosSession(Base):
    __tablename__ = "pos_sessions"

    id = Column(Integer, primary_key=True)
    code = Column(String(30), nullable=False, unique=True)
    warehouse_id = Column(Integer, ForeignKey("warehouses.id"), nullable=False)
    opened_by = Column(String(80), nullable=False)
    opened_at = Column(DateTime(timezone=True), server_default=func.now())
    opening_cash = Column(Numeric(18, 2), nullable=False, default=0)
    status = Column(String(20), nullable=False, default="open")      # open | closed
    closed_by = Column(String(80))
    closed_at = Column(DateTime(timezone=True))
    expected_cash = Column(Numeric(18, 2))
    counted_cash = Column(Numeric(18, 2))
    difference = Column(Numeric(18, 2))
    notes = Column(Text)

    sales = relationship("PosSale", backref="session", order_by="PosSale.id")


class PosSale(Base):
    __tablename__ = "pos_sales"

    id = Column(Integer, primary_key=True)
    sale_no = Column(String(30), nullable=False, unique=True)
    session_id = Column(Integer, ForeignKey("pos_sessions.id"), nullable=False, index=True)
    inv_number = Column(String(30), ForeignKey("sales_invoices.inv_number"), nullable=False)
    customer_code = Column(String(30), nullable=False)
    sale_date = Column(Date, nullable=False)
    subtotal = Column(Numeric(18, 2), nullable=False, default=0)
    tax_amount = Column(Numeric(18, 2), nullable=False, default=0)
    total = Column(Numeric(18, 2), nullable=False, default=0)
    received = Column(Numeric(18, 2), nullable=False, default=0)      # ما استلمه الكاشير فعلياً
    change_amount = Column(Numeric(18, 2), nullable=False, default=0)
    discount_amount = Column(Numeric(18, 2), nullable=False, default=0)   # إجمالي الخصم (سطور + فاتورة)
    credit_amount = Column(Numeric(18, 2), nullable=False, default=0)   # الجزء الآجل على العميل
    due_date = Column(Date)
    approved_by = Column(String(80))
    status = Column(String(20), nullable=False, default="completed")      # completed | voided
    void_reason = Column(Text)
    voided_by = Column(String(80))
    voided_at = Column(DateTime(timezone=True))
    receipt_entry_id = Column(Integer)
    created_by = Column(String(80))
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    lines = relationship("PosSaleLine", backref="sale", cascade="all, delete-orphan", order_by="PosSaleLine.id")
    payments = relationship("PosPayment", backref="sale", cascade="all, delete-orphan", order_by="PosPayment.id")


class PosSaleLine(Base):
    __tablename__ = "pos_sale_lines"

    id = Column(Integer, primary_key=True)
    sale_id = Column(Integer, ForeignKey("pos_sales.id", ondelete="CASCADE"), nullable=False, index=True)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    unit_name = Column(String(60), nullable=False)
    unit_factor = Column(Numeric(18, 4), nullable=False, default=1)   # كم وحدة أساسية في هذه الوحدة
    unit_qty = Column(Numeric(18, 4), nullable=False)
    unit_price = Column(Numeric(18, 4), nullable=False)
    discount_amount = Column(Numeric(18, 2), nullable=False, default=0)   # خصم السطر + نصيبه من خصم الفاتورة
    line_total = Column(Numeric(18, 2), nullable=False)                   # الصافي بعد الخصم


class PosPayment(Base):
    __tablename__ = "pos_payments"

    id = Column(Integer, primary_key=True)
    sale_id = Column(Integer, ForeignKey("pos_sales.id", ondelete="CASCADE"), nullable=False, index=True)
    method = Column(String(20), nullable=False)                       # cash | card | transfer
    amount = Column(Numeric(18, 2), nullable=False)                  # المبلغ المحسوب للبيع (بعد خصم الباقي)
    received = Column(Numeric(18, 2), nullable=False)                 # المبلغ المستلم


class PosReturn(Base):
    __tablename__ = "pos_returns"

    id = Column(Integer, primary_key=True)
    return_no = Column(String(30), nullable=False, unique=True)
    sale_id = Column(Integer, ForeignKey("pos_sales.id"), nullable=False, index=True)
    session_id = Column(Integer, ForeignKey("pos_sessions.id"), nullable=False, index=True)
    rt_number = Column(String(30))
    total = Column(Numeric(18, 2), nullable=False, default=0)
    refund_amount = Column(Numeric(18, 2), nullable=False, default=0)
    refund_method = Column(String(20))
    refund_receipt = Column(String(30))
    reason = Column(Text)
    approved_by = Column(String(80))
    status = Column(String(20), nullable=False, default="completed")
    created_by = Column(String(80))
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    sale = relationship("PosSale", backref="returns")
    lines = relationship("PosReturnLine", backref="ret", cascade="all, delete-orphan", order_by="PosReturnLine.id")


class PosReturnLine(Base):
    __tablename__ = "pos_return_lines"

    id = Column(Integer, primary_key=True)
    return_id = Column(Integer, ForeignKey("pos_returns.id", ondelete="CASCADE"), nullable=False, index=True)
    sale_line_id = Column(Integer, ForeignKey("pos_sale_lines.id"), nullable=False)
    unit_qty = Column(Numeric(18, 4), nullable=False)
    line_total = Column(Numeric(18, 2), nullable=False)
