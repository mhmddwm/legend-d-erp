-- v70: تاريخ الاستلام الفعلي في فاتورة المشتريات
ALTER TABLE purchase_invoices ADD COLUMN IF NOT EXISTS received_date DATE;
UPDATE purchase_invoices pi SET received_date = COALESCE(
  (SELECT g.grn_date FROM goods_receipts g WHERE g.grn_number = pi.grn_number), pi.inv_date)
WHERE received_date IS NULL;
INSERT INTO schema_migrations (version) VALUES ('061_invoice_received_date') ON CONFLICT DO NOTHING;
