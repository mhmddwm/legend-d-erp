-- بند حر (إدخال يدوي لمنتج غير مسجل في فاتورة مشتريات مباشرة): يُحمَّل على تكلفة المبيعات ولا يدخل المخزون.
ALTER TABLE items ADD COLUMN IF NOT EXISTS is_free_text BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE purchase_invoice_lines ADD COLUMN IF NOT EXISTS description VARCHAR(300);
INSERT INTO schema_migrations (version) VALUES ('066_free_text_items') ON CONFLICT DO NOTHING;
