-- 069: قيد تكلفة المبيعات منفصل عن قيد المبيعات + حفظ وحدة البيع على سطر الفاتورة
ALTER TABLE sales_invoices ADD COLUMN IF NOT EXISTS cogs_journal_entry_id INTEGER REFERENCES journal_entries(id);
ALTER TABLE sales_returns ADD COLUMN IF NOT EXISTS cogs_journal_entry_id INTEGER REFERENCES journal_entries(id);
ALTER TABLE sales_invoice_lines ADD COLUMN IF NOT EXISTS unit_name VARCHAR(60);
ALTER TABLE sales_invoice_lines ADD COLUMN IF NOT EXISTS unit_factor NUMERIC(18,6) NOT NULL DEFAULT 1;
INSERT INTO schema_migrations (version) VALUES ('069_sales_split_cogs_journal_and_line_units') ON CONFLICT DO NOTHING;
