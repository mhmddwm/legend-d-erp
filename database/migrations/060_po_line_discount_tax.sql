-- v68: خصم وضريبة لكل سطر في أمر الشراء (unit_price = السعر قبل الخصم)
ALTER TABLE purchase_order_lines ADD COLUMN IF NOT EXISTS discount_pct NUMERIC(7,3) NOT NULL DEFAULT 0;
ALTER TABLE purchase_order_lines ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(18,2) NOT NULL DEFAULT 0;
ALTER TABLE purchase_order_lines ADD COLUMN IF NOT EXISTS tax_type_code VARCHAR(20);
ALTER TABLE purchase_order_lines ADD COLUMN IF NOT EXISTS tax_rate NUMERIC(7,3) NOT NULL DEFAULT 0;
ALTER TABLE purchase_order_lines ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(18,2) NOT NULL DEFAULT 0;
ALTER TABLE purchase_order_lines ADD COLUMN IF NOT EXISTS net_amount NUMERIC(18,2);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS discount_total NUMERIC(18,2) NOT NULL DEFAULT 0;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS tax_total NUMERIC(18,2) NOT NULL DEFAULT 0;
INSERT INTO schema_migrations (version) VALUES ('060_po_line_discount_tax') ON CONFLICT DO NOTHING;
