-- v71: تعديل الفاتورة في مكانها + قيد تسوية تكلفة المبيعات + سجل التعديلات
ALTER TABLE purchase_invoices ADD COLUMN IF NOT EXISTS settlement_entry_id INTEGER;
CREATE TABLE IF NOT EXISTS purchase_edit_log (
  id SERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT now(),
  edited_by VARCHAR(120),
  inv_number VARCHAR(30) NOT NULL,
  supplier_code VARCHAR(30),
  inv_date DATE,
  changes JSON,
  old_total NUMERIC(18,2) DEFAULT 0,
  new_total NUMERIC(18,2) DEFAULT 0,
  inventory_delta NUMERIC(18,2) DEFAULT 0,
  cogs_delta NUMERIC(18,2) DEFAULT 0,
  settlement_entry_id INTEGER,
  settlement_date DATE,
  requested_date DATE,
  moved_by_lock BOOLEAN DEFAULT FALSE,
  affected JSON,
  reason VARCHAR(300)
);
CREATE INDEX IF NOT EXISTS idx_purchase_edit_log_inv ON purchase_edit_log(inv_number);
CREATE INDEX IF NOT EXISTS idx_purchase_edit_log_created ON purchase_edit_log(created_at);
INSERT INTO schema_migrations (version) VALUES ('062_purchase_edit_log') ON CONFLICT DO NOTHING;
