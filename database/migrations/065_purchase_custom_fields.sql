-- حقول مخصصة لفاتورة المشتريات (قيم كل فاتورة). التعريفات في app_settings (purchase_custom_fields).
ALTER TABLE purchase_invoices ADD COLUMN IF NOT EXISTS custom_fields JSONB;
INSERT INTO schema_migrations (version) VALUES ('065_purchase_custom_fields') ON CONFLICT DO NOTHING;
