-- 070: حالة ربط الفاتورة بهيئة الزكاة والضريبة والجمارك (الفوترة الإلكترونية) — تمنع التعديل/الحذف بعد الربط
ALTER TABLE sales_invoices ADD COLUMN IF NOT EXISTS zatca_status VARCHAR(20);
INSERT INTO schema_migrations (version) VALUES ('070_sales_invoice_zatca_status') ON CONFLICT DO NOTHING;
