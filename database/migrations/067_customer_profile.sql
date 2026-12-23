-- v93: ملف العميل الاحترافي (نوع العميل، بيانات ضريبية، العنوان الوطني، قائمة أسعار، جهات اتصال)
ALTER TABLE customers ADD COLUMN IF NOT EXISTS name_en VARCHAR(200);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS customer_type VARCHAR(12) NOT NULL DEFAULT 'individual';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS mobile VARCHAR(30);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS vat_number VARCHAR(15);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS cr_number VARCHAR(30);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS building_no VARCHAR(10);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS street VARCHAR(150);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS additional_no VARCHAR(10);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS district VARCHAR(100);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS city VARCHAR(100);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS postal_code VARCHAR(10);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS short_address VARCHAR(10);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS price_list_code VARCHAR(30);

CREATE TABLE IF NOT EXISTS customer_contacts (
    id SERIAL PRIMARY KEY,
    customer_code VARCHAR(30) NOT NULL REFERENCES customers(code) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    job_title VARCHAR(100),
    phone VARCHAR(30),
    mobile VARCHAR(30),
    email VARCHAR(120),
    is_primary BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS ix_customer_contacts_customer ON customer_contacts(customer_code);
INSERT INTO schema_migrations (version) VALUES ('067_customer_profile') ON CONFLICT DO NOTHING;
