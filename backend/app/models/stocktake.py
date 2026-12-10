# -*- coding: utf-8 -*-
"""جلسات الجرد المخزني (الهجرة 044)."""
from sqlalchemy import (
    Boolean, Column, Date, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint,
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.database import Base


class Stocktake(Base):
    __tablename__ = "stocktakes"

    id = Column(Integer, primary_key=True)
    number = Column(String(30), nullable=False, unique=True)
    count_date = Column(Date, nullable=False)
    warehouse_id = Column(Integer, ForeignKey("warehouses.id"), nullable=False)
    status = Column(String(20), nullable=False, default="draft")
    scope = Column(String(20), nullable=False, default="all")
    category_code = Column(String(30))
    blind = Column(Boolean, nullable=False, default=False)
    notes = Column(Text)
    journal_entry_id = Column(Integer, ForeignKey("journal_entries.id"), nullable=True)
    surplus_value = Column(Numeric(18, 2), nullable=False, default=0)
    shortage_value = Column(Numeric(18, 2), nullable=False, default=0)
    created_by = Column(String(80))
    posted_by = Column(String(80))
    posted_at = Column(DateTime(timezone=True))
    cancelled_by = Column(String(80))
    cancelled_at = Column(DateTime(timezone=True))
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    lines = relationship("StocktakeLine", backref="stocktake", cascade="all, delete-orphan",
                         order_by="StocktakeLine.id")


class StocktakeLine(Base):
    __tablename__ = "stocktake_lines"
    __table_args__ = (UniqueConstraint("stocktake_id", "item_id", name="uq_stocktake_item"),)

    id = Column(Integer, primary_key=True)
    stocktake_id = Column(Integer, ForeignKey("stocktakes.id", ondelete="CASCADE"), nullable=False)
    item_id = Column(Integer, ForeignKey("items.id"), nullable=False)
    system_qty = Column(Numeric(18, 4), nullable=False, default=0)
    counted_qty = Column(Numeric(18, 4), nullable=True)
    unit_cost = Column(Numeric(18, 4), nullable=False, default=0)
    applied_diff = Column(Numeric(18, 4), nullable=True)
    applied_cost = Column(Numeric(18, 4), nullable=True)
    reason = Column(String(40))
    notes = Column(String(200))
