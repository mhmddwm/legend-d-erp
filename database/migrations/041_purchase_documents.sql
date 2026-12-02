-- =========================================================
-- LEGEND D ERP — Migration 041: طلبات الشراء وعروض الأسعار في قاعدة البيانات
-- ---------------------------------------------------------
-- كانت محفوظة في متصفح كل مستخدم فقط. تُنقل الآن إلى جدول واحد (JSON لكل مستند)
-- ليراها كل المستخدمين، وليفرض الخادم قواعد القفل (لا حذف/تعديل بعد الارتباط بخطوة لاحقة).
-- وتُضاف إلى أمر الشراء مراجع المصدر (طلب الشراء / عرض السعر) لتتبّع السلسلة.
-- Idempotent: safe to re-run.
-- =========================================================
CREATE TABLE IF NOT EXISTS purchase_documents (
    id           SERIAL PRIMARY KEY,
    doc_type     VARCHAR(10)  NOT NULL,      -- 'pr' | 'rfq'
    doc_number   VARCHAR(40)  NOT NULL,
    client_uid   VARCHAR(60),                -- معرّف المنشئ لاكتشاف تكرار الرقم بين مستخدمين
    status       VARCHAR(120),
    title        VARCHAR(300),
    payload      JSONB        NOT NULL DEFAULT '{}'::jsonb,
    version      INTEGER      NOT NULL DEFAULT 1,
    created_by   VARCHAR(80),
    updated_by   VARCHAR(80),
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT uq_purchase_documents_type_number UNIQUE (doc_type, doc_number)
);
CREATE INDEX IF NOT EXISTS ix_purchase_documents_type ON purchase_documents (doc_type);

ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS source_pr  VARCHAR(40);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS source_rfq VARCHAR(40);
