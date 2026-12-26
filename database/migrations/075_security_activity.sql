-- v112: أمان الحسابات + سجل النشاط
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_logins INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMP NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMP NULL;

CREATE TABLE IF NOT EXISTS activity_log (
    id SERIAL PRIMARY KEY,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    user_id INTEGER NULL,
    user_name VARCHAR(150) NULL,
    ip VARCHAR(60) NULL,
    method VARCHAR(10) NULL,
    path VARCHAR(300) NULL,
    module VARCHAR(40) NULL,
    action VARCHAR(30) NOT NULL,
    status_code INTEGER NULL,
    summary VARCHAR(300) NULL
);
CREATE INDEX IF NOT EXISTS ix_activity_created ON activity_log(created_at DESC);
CREATE INDEX IF NOT EXISTS ix_activity_user ON activity_log(user_id);
CREATE INDEX IF NOT EXISTS ix_activity_module ON activity_log(module);
INSERT INTO schema_migrations (version) VALUES ('075_security_activity') ON CONFLICT DO NOTHING;
