-- =========================================================
-- LEGEND D ERP — Migration 050: طرق الدفع + سندات قبض العملاء
-- ---------------------------------------------------------
-- • payment_methods: طرق الدفع (نقدي/مدى/تحويل/آجل...) بحساب ومزوّد خدمة اختياري.
-- • customer_receipts (+allocations): سندات القبض المخصَّصة على الفواتير.
-- Idempotent.
-- =========================================================
CREATE TABLE IF NOT EXISTS payment_methods (
    code               VARCHAR(20) PRIMARY KEY,
    name               VARCHAR(100) NOT NULL,
    kind               VARCHAR(20) NOT NULL DEFAULT 'other',
    account_code       VARCHAR(20) REFERENCES accounts(code),
    provider           VARCHAR(40),
    provider_config    JSONB,
    requires_reference BOOLEAN NOT NULL DEFAULT FALSE,
    fee_percent        NUMERIC(6,3) NOT NULL DEFAULT 0,
    is_active          BOOLEAN NOT NULL DEFAULT TRUE,
    is_system          BOOLEAN NOT NULL DEFAULT FALSE,
    sort_order         INTEGER NOT NULL DEFAULT 100,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO payment_methods (code, name, kind, provider, is_system, sort_order, requires_reference) VALUES
    ('CASH',     'نقدي',            'cash',     'manual', TRUE, 10, FALSE),
    ('MADA',     'شبكة (مدى)',      'card',     'manual', FALSE, 20, FALSE),
    ('TRANSFER', 'تحويل بنكي',      'transfer', 'manual', FALSE, 30, TRUE),
    ('CREDIT',   'آجل (على الحساب)', 'credit',   'manual', TRUE, 90, FALSE)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS customer_receipts (
    receipt_number  VARCHAR(30) PRIMARY KEY,
    receipt_date    DATE NOT NULL,
    customer_code   VARCHAR(30) NOT NULL REFERENCES customers(code),
    method_code     VARCHAR(20) NOT NULL REFERENCES payment_methods(code),
    account_code    VARCHAR(20) NOT NULL REFERENCES accounts(code),
    amount          NUMERIC(18,2) NOT NULL DEFAULT 0,
    reference       VARCHAR(120),
    notes           TEXT,
    source          VARCHAR(20) NOT NULL DEFAULT 'manual',
    pos_session_id  INTEGER,
    status          VARCHAR(20) NOT NULL DEFAULT 'posted',
    journal_entry_id INTEGER REFERENCES journal_entries(id),
    created_by      VARCHAR(80),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS customer_receipt_allocations (
    id             SERIAL PRIMARY KEY,
    receipt_number VARCHAR(30) NOT NULL REFERENCES customer_receipts(receipt_number),
    inv_number     VARCHAR(30) NOT NULL REFERENCES sales_invoices(inv_number),
    amount         NUMERIC(18,2) NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS ix_cust_receipts_customer ON customer_receipts(customer_code);
CREATE INDEX IF NOT EXISTS ix_cust_receipts_session ON customer_receipts(pos_session_id);
CREATE INDEX IF NOT EXISTS ix_cust_receipt_alloc_rcpt ON customer_receipt_allocations(receipt_number);
CREATE INDEX IF NOT EXISTS ix_cust_receipt_alloc_inv ON customer_receipt_allocations(inv_number);

INSERT INTO schema_migrations (version) VALUES ('050_payment_methods_customer_receipts')
ON CONFLICT DO NOTHING;
