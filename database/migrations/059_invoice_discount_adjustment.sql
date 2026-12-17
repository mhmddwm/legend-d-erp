-- v66: خصم على الفاتورة (قبل الضريبة) + تسوية (بعد الضريبة) + حسابات الخصم والتسوية + بيانات المنشئ
ALTER TABLE purchase_invoices ADD COLUMN IF NOT EXISTS gross_total NUMERIC(18,2) DEFAULT 0;
ALTER TABLE purchase_invoices ADD COLUMN IF NOT EXISTS invoice_discount_pct NUMERIC(9,4) DEFAULT 0;
ALTER TABLE purchase_invoices ADD COLUMN IF NOT EXISTS invoice_discount_amount NUMERIC(18,2) DEFAULT 0;
ALTER TABLE purchase_invoices ADD COLUMN IF NOT EXISTS adjustment_amount NUMERIC(18,2) DEFAULT 0;
ALTER TABLE purchase_invoices ADD COLUMN IF NOT EXISTS adjustment_note VARCHAR(200);
ALTER TABLE purchase_invoices ADD COLUMN IF NOT EXISTS created_by VARCHAR(120);
ALTER TABLE purchase_invoices ADD COLUMN IF NOT EXISTS updated_by VARCHAR(120);
ALTER TABLE purchase_invoices ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
ALTER TABLE purchase_invoice_lines ADD COLUMN IF NOT EXISTS alloc_discount NUMERIC(18,2) DEFAULT 0;

-- حساب خصم المشتريات: حساب أصول دائن الطبيعة تحت المخزون (123) — فيبقى صافي المخزون = تكلفة الأصناف بعد الخصم
INSERT INTO accounts (code, name_ar, name_en, account_type, nature, parent_code, opening_balance, is_system)
SELECT '1231', 'خصم مكتسب على المشتريات (مقابل المخزون)', 'Purchase Discounts Received (contra inventory)', 'assets', 'دائن',
       CASE WHEN EXISTS (SELECT 1 FROM accounts WHERE code = '123') THEN '123' ELSE NULL END, 0, TRUE
WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE code = '1231');

-- حساب التسويات (تقريب/فروقات) بعد الضريبة: مصروف
INSERT INTO accounts (code, name_ar, name_en, account_type, nature, parent_code, opening_balance, is_system)
SELECT '57', 'فروقات وتسويات المشتريات', 'Purchase Adjustments & Rounding', 'expenses', 'مدين',
       CASE WHEN EXISTS (SELECT 1 FROM accounts WHERE code = '5') THEN '5' ELSE NULL END, 0, TRUE
WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE code = '57');

-- سجل النشاط: فهرس للاستعلام السريع عن مستند
CREATE INDEX IF NOT EXISTS idx_audit_log_entity ON audit_log(entity_type, entity_id, created_at);
INSERT INTO schema_migrations (version) VALUES ('059_invoice_discount_adjustment') ON CONFLICT DO NOTHING;
