-- =========================================================
-- LEGEND D ERP — Migration 043: المطابقة الثلاثية لفاتورة المشتريات
-- ---------------------------------------------------------
-- يُدخَل إجمالي فاتورة المورد الورقية عند الترحيل، فيقارنه النظام بإجمالي الفاتورة المحسوب
-- (أمر الشراء ← الاستلام ← الفاتورة). الفرق خارج التسامح يتطلب صلاحية «اعتماد» وسبباً مكتوباً.
-- Idempotent: safe to re-run.
-- =========================================================
ALTER TABLE purchase_invoices ADD COLUMN IF NOT EXISTS supplier_total      NUMERIC(18,2);
ALTER TABLE purchase_invoices ADD COLUMN IF NOT EXISTS match_status        VARCHAR(20) NOT NULL DEFAULT 'unchecked';
ALTER TABLE purchase_invoices ADD COLUMN IF NOT EXISTS match_diff          NUMERIC(18,2);
ALTER TABLE purchase_invoices ADD COLUMN IF NOT EXISTS match_notes         TEXT;
ALTER TABLE purchase_invoices ADD COLUMN IF NOT EXISTS match_approved_by   VARCHAR(80);
