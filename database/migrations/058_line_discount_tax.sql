-- v65: خصم وضريبة على مستوى سطر فاتورة المشتريات
ALTER TABLE purchase_invoice_lines ADD COLUMN IF NOT EXISTS gross_unit_cost NUMERIC(18,4);
ALTER TABLE purchase_invoice_lines ADD COLUMN IF NOT EXISTS discount_pct NUMERIC(9,4) DEFAULT 0;
ALTER TABLE purchase_invoice_lines ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(18,2) DEFAULT 0;
ALTER TABLE purchase_invoice_lines ADD COLUMN IF NOT EXISTS tax_type_code VARCHAR(20);
ALTER TABLE purchase_invoice_lines ADD COLUMN IF NOT EXISTS tax_rate NUMERIC(9,4) DEFAULT 0;
ALTER TABLE purchase_invoice_lines ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(18,2) DEFAULT 0;
ALTER TABLE purchase_invoices ADD COLUMN IF NOT EXISTS discount_total NUMERIC(18,2) DEFAULT 0;
INSERT INTO schema_migrations (version) VALUES ('058_line_discount_tax') ON CONFLICT DO NOTHING;
