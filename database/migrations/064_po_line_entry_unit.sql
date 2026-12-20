-- v73: وحدة الإدخال في سطور أوامر الشراء
ALTER TABLE purchase_order_lines ADD COLUMN IF NOT EXISTS entry_unit VARCHAR(60);
ALTER TABLE purchase_order_lines ADD COLUMN IF NOT EXISTS entry_factor NUMERIC(18,4);
INSERT INTO schema_migrations (version) VALUES ('064_po_line_entry_unit') ON CONFLICT DO NOTHING;
