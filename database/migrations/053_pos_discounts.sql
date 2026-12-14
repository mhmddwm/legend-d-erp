-- خصومات نقاط البيع (على السطر وعلى الفاتورة) — line_total يصبح الصافي بعد الخصم
ALTER TABLE pos_sale_lines ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(18,2) NOT NULL DEFAULT 0;
ALTER TABLE pos_sales ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(18,2) NOT NULL DEFAULT 0;

INSERT INTO schema_migrations (version) VALUES ('053_pos_discounts')
ON CONFLICT DO NOTHING;
