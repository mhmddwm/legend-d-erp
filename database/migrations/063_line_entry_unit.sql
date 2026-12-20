-- v72: حفظ الوحدة التي أُدخل بها سطر الشراء (كرتون/حبة) لعرضها كما أُدخلت
ALTER TABLE goods_receipt_lines ADD COLUMN IF NOT EXISTS entry_unit VARCHAR(60);
ALTER TABLE goods_receipt_lines ADD COLUMN IF NOT EXISTS entry_factor NUMERIC(18,4);
ALTER TABLE purchase_invoice_lines ADD COLUMN IF NOT EXISTS entry_unit VARCHAR(60);
ALTER TABLE purchase_invoice_lines ADD COLUMN IF NOT EXISTS entry_factor NUMERIC(18,4);
INSERT INTO schema_migrations (version) VALUES ('063_line_entry_unit') ON CONFLICT DO NOTHING;
