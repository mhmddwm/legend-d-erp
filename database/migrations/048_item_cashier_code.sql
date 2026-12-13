-- =========================================================
-- LEGEND D ERP — Migration 048: كود الكاشير للمنتج (PLU)
-- ---------------------------------------------------------
-- حقل اختياري (حروف وأرقام) يبيع به الكاشير أصنافاً بلا باركود.
-- فريد (غير حساس لحالة الأحرف) عند وجوده. Idempotent.
-- =========================================================
ALTER TABLE items ADD COLUMN IF NOT EXISTS cashier_code VARCHAR(30);
CREATE UNIQUE INDEX IF NOT EXISTS uq_items_cashier_code_lower
    ON items (LOWER(cashier_code)) WHERE cashier_code IS NOT NULL;

INSERT INTO schema_migrations (version) VALUES ('048_item_cashier_code')
ON CONFLICT DO NOTHING;
