-- v108: رسوم إضافية على فاتورة المبيعات (شحن / توصيل ...)
CREATE TABLE IF NOT EXISTS sales_invoice_charges (
    id SERIAL PRIMARY KEY,
    inv_number VARCHAR(30) NOT NULL REFERENCES sales_invoices(inv_number) ON DELETE CASCADE,
    type_code VARCHAR(30),
    name VARCHAR(100) NOT NULL,
    mode VARCHAR(10) NOT NULL DEFAULT 'inside',
    account_code VARCHAR(20),
    amount NUMERIC(18,2) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_sic_inv ON sales_invoice_charges(inv_number);
ALTER TABLE sales_invoices ADD COLUMN IF NOT EXISTS outside_charges_total NUMERIC(18,2) NOT NULL DEFAULT 0;
INSERT INTO schema_migrations (version) VALUES ('074_sales_charges') ON CONFLICT DO NOTHING;
