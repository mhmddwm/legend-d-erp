-- =========================================================
-- LEGEND D ERP — Migration 039: اعتماد أمر الشراء + استثناءات الاستلام
-- ---------------------------------------------------------
-- 1) أمر الشراء: من الذي اعتمده ومتى (الحالات: draft / approved / partial / received).
-- 2) إذن الاستلام: سبب وتفاصيل الاستثناءات (زيادة عن الأمر، أو صنف خارج الأمر)
--    ومن اعتمدها، لضمان أثر تدقيق واضح.
-- 3) سطر الاستلام: هل هو صنف خارج الأمر، وكمية الأمر وقت الاستلام، ومقدار الزيادة.
-- Idempotent: safe to re-run.
-- =========================================================

ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS approved_by VARCHAR(80);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

ALTER TABLE goods_receipts ADD COLUMN IF NOT EXISTS exception_notes TEXT;
ALTER TABLE goods_receipts ADD COLUMN IF NOT EXISTS exceptions_approved_by VARCHAR(80);

ALTER TABLE goods_receipt_lines ADD COLUMN IF NOT EXISTS is_extra BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE goods_receipt_lines ADD COLUMN IF NOT EXISTS ordered_qty NUMERIC(18,4);
ALTER TABLE goods_receipt_lines ADD COLUMN IF NOT EXISTS over_qty NUMERIC(18,4) NOT NULL DEFAULT 0;
