-- 057: إعدادات عامة مشتركة (سياسات المشتريات تُحفظ على الخادم بدل متصفح كل مستخدم)
CREATE TABLE IF NOT EXISTS app_settings (
    key         VARCHAR(60) PRIMARY KEY,
    value       TEXT NOT NULL,
    updated_by  VARCHAR(120),
    updated_at  TIMESTAMPTZ DEFAULT now()
);

INSERT INTO schema_migrations (version) VALUES ('057_app_settings') ON CONFLICT DO NOTHING;
