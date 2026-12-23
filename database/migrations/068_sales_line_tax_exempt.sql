-- 068: إعفاء بند من الضريبة في فاتورة المبيعات
ALTER TABLE sales_invoice_lines ADD COLUMN IF NOT EXISTS tax_exempt BOOLEAN NOT NULL DEFAULT FALSE;
INSERT INTO schema_migrations (version) VALUES ('068_sales_line_tax_exempt') ON CONFLICT DO NOTHING;
