ALTER TABLE sales_invoice_lines ADD COLUMN IF NOT EXISTS description VARCHAR(300);
ALTER TABLE sales_invoice_lines ADD COLUMN IF NOT EXISTS revenue_account_code VARCHAR(20);
ALTER TABLE customer_receipts ADD COLUMN IF NOT EXISTS kind VARCHAR(10) NOT NULL DEFAULT 'normal';
ALTER TABLE customer_receipt_allocations ADD COLUMN IF NOT EXISTS journal_entry_id INTEGER;
INSERT INTO schema_migrations (version) VALUES ('072_sales_v102') ON CONFLICT DO NOTHING;
