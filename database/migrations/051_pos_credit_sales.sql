-- المرحلة 2 من نقاط البيع: البيع الآجل/الجزئي وحد الائتمان
ALTER TABLE customers ADD COLUMN IF NOT EXISTS credit_limit NUMERIC(18,2) NOT NULL DEFAULT 0;  -- 0 = بلا حد
ALTER TABLE pos_sales ADD COLUMN IF NOT EXISTS credit_amount NUMERIC(18,2) NOT NULL DEFAULT 0;
ALTER TABLE pos_sales ADD COLUMN IF NOT EXISTS due_date DATE;
ALTER TABLE pos_sales ADD COLUMN IF NOT EXISTS approved_by VARCHAR(80);
CREATE INDEX IF NOT EXISTS ix_pos_sales_customer ON pos_sales(customer_code);

INSERT INTO schema_migrations (version) VALUES ('051_pos_credit_sales')
ON CONFLICT DO NOTHING;
