-- الرصيد الافتتاحي للعملاء (موجب = مستحق على العميل) + تطبيق سندات القبض عليه
ALTER TABLE customers ADD COLUMN IF NOT EXISTS opening_balance NUMERIC(18,2) NOT NULL DEFAULT 0;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS opening_date DATE;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS opening_entry_id INTEGER;   -- بلا FK لتفادي غموض العلاقات في ORM
ALTER TABLE customer_receipts ADD COLUMN IF NOT EXISTS opening_amount NUMERIC(18,2) NOT NULL DEFAULT 0;

INSERT INTO schema_migrations (version) VALUES ('054_customer_opening_balance')
ON CONFLICT DO NOTHING;
