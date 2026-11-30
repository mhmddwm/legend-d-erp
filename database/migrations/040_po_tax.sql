-- =========================================================
-- LEGEND D ERP — Migration 040: ضريبة أمر الشراء
-- ---------------------------------------------------------
-- تُحفظ ضريبة العرض المعتمد مع أمر الشراء (نوع الضريبة من إعدادات الضرائب)،
-- لتُعبَّأ تلقائياً في فاتورة المشتريات المبنية على الاستلام.
-- أسعار الأمر والتكلفة قبل الضريبة دائماً، لذا الطريقة الافتراضية exclusive.
-- Idempotent: safe to re-run.
-- =========================================================
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS tax_type_code VARCHAR(30);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS tax_calc_method VARCHAR(12) NOT NULL DEFAULT 'exclusive';
