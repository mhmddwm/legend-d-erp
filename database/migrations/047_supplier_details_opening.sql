-- =========================================================
-- LEGEND D ERP — Migration 047: تفاصيل المورد + الرصيد الافتتاحي
-- ---------------------------------------------------------
-- كانت هذه البيانات تُحفظ في المتصفح فقط. Idempotent.
-- =========================================================
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS supplier_type        VARCHAR(20);
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS trade_name           VARCHAR(200);
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS first_name           VARCHAR(100);
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS last_name            VARCHAR(100);
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS mobile               VARCHAR(30);
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS vat_no               VARCHAR(30);
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS commercial_register  VARCHAR(50);
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS currency             VARCHAR(10);
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS building_no          VARCHAR(20);
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS street               VARCHAR(150);
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS additional_no        VARCHAR(20);
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS district             VARCHAR(100);
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS city                 VARCHAR(100);
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS postal_code          VARCHAR(20);
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS added_by             VARCHAR(100);
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS contacts             JSONB;
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS contracts            JSONB;
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS opening_balance      NUMERIC(18,2) NOT NULL DEFAULT 0;
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS opening_date         DATE;
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS opening_entry_id     INTEGER;

INSERT INTO schema_migrations (version) VALUES ('047_supplier_details_opening')
ON CONFLICT DO NOTHING;
