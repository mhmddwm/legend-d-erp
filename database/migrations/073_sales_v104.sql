-- v104: خصومات المبيعات (على البند / على الفاتورة)
ALTER TABLE sales_invoice_lines ADD COLUMN IF NOT EXISTS list_price NUMERIC(18,4);
ALTER TABLE sales_invoice_lines ADD COLUMN IF NOT EXISTS discount_pct NUMERIC(9,4) NOT NULL DEFAULT 0;
ALTER TABLE sales_invoice_lines ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(18,2) NOT NULL DEFAULT 0;
ALTER TABLE sales_invoices ADD COLUMN IF NOT EXISTS discount_total NUMERIC(18,2) NOT NULL DEFAULT 0;
ALTER TABLE sales_invoices ADD COLUMN IF NOT EXISTS invoice_discount_pct NUMERIC(9,4) NOT NULL DEFAULT 0;
ALTER TABLE sales_invoices ADD COLUMN IF NOT EXISTS invoice_discount_amount NUMERIC(18,2) NOT NULL DEFAULT 0;
INSERT INTO schema_migrations (version) VALUES ('073_sales_v104') ON CONFLICT DO NOTHING;
