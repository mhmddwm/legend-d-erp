-- =========================================================
-- LEGEND D ERP — Migration 046: أسعار بيع الوحدات الأعلى للصنف
-- ---------------------------------------------------------
-- كانت أسعار بيع (شدة/كرتون...) تُحفظ في المتصفح فقط. الآن تُحفظ في القاعدة.
-- سعر الوحدة الأدنى يبقى في items.price. Idempotent.
-- =========================================================
CREATE TABLE IF NOT EXISTS item_unit_prices (
    id         SERIAL PRIMARY KEY,
    item_id    INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    unit_name  VARCHAR(60) NOT NULL,
    price      NUMERIC(18,4) NOT NULL DEFAULT 0,
    CONSTRAINT uq_item_unit_price UNIQUE (item_id, unit_name)
);
CREATE INDEX IF NOT EXISTS ix_item_unit_prices_item ON item_unit_prices(item_id);

INSERT INTO schema_migrations (version) VALUES ('046_item_unit_prices')
ON CONFLICT DO NOTHING;
