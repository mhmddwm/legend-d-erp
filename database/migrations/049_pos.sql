-- =========================================================
-- LEGEND D ERP — Migration 049: نقاط البيع (الكاشير)
-- ---------------------------------------------------------
-- جلسات الكاشير + عمليات البيع بوحدات متعددة + المدفوعات (نقد/شبكة/تحويل).
-- كل عملية بيع تُنشئ فاتورة مبيعات عادية (تظهر في كارت الصنف والتقارير).
-- Idempotent.
-- =========================================================
CREATE TABLE IF NOT EXISTS pos_sessions (
    id            SERIAL PRIMARY KEY,
    code          VARCHAR(30) NOT NULL UNIQUE,
    warehouse_id  INTEGER NOT NULL REFERENCES warehouses(id),
    opened_by     VARCHAR(80) NOT NULL,
    opened_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    opening_cash  NUMERIC(18,2) NOT NULL DEFAULT 0,
    status        VARCHAR(20) NOT NULL DEFAULT 'open',
    closed_by     VARCHAR(80),
    closed_at     TIMESTAMPTZ,
    expected_cash NUMERIC(18,2),
    counted_cash  NUMERIC(18,2),
    difference    NUMERIC(18,2),
    notes         TEXT
);

CREATE TABLE IF NOT EXISTS pos_sales (
    id               SERIAL PRIMARY KEY,
    sale_no          VARCHAR(30) NOT NULL UNIQUE,
    session_id       INTEGER NOT NULL REFERENCES pos_sessions(id),
    inv_number       VARCHAR(30) NOT NULL REFERENCES sales_invoices(inv_number),
    customer_code    VARCHAR(30) NOT NULL,
    sale_date        DATE NOT NULL,
    subtotal         NUMERIC(18,2) NOT NULL DEFAULT 0,
    tax_amount       NUMERIC(18,2) NOT NULL DEFAULT 0,
    total            NUMERIC(18,2) NOT NULL DEFAULT 0,
    received         NUMERIC(18,2) NOT NULL DEFAULT 0,
    change_amount    NUMERIC(18,2) NOT NULL DEFAULT 0,
    status           VARCHAR(20) NOT NULL DEFAULT 'completed',
    receipt_entry_id INTEGER,
    created_by       VARCHAR(80),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pos_sale_lines (
    id          SERIAL PRIMARY KEY,
    sale_id     INTEGER NOT NULL REFERENCES pos_sales(id) ON DELETE CASCADE,
    item_id     INTEGER NOT NULL REFERENCES items(id),
    unit_name   VARCHAR(60) NOT NULL,
    unit_factor NUMERIC(18,4) NOT NULL DEFAULT 1,
    unit_qty    NUMERIC(18,4) NOT NULL,
    unit_price  NUMERIC(18,4) NOT NULL,
    line_total  NUMERIC(18,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS pos_payments (
    id       SERIAL PRIMARY KEY,
    sale_id  INTEGER NOT NULL REFERENCES pos_sales(id) ON DELETE CASCADE,
    method   VARCHAR(20) NOT NULL,
    amount   NUMERIC(18,2) NOT NULL,
    received NUMERIC(18,2) NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_pos_sales_session ON pos_sales(session_id);
CREATE INDEX IF NOT EXISTS ix_pos_sale_lines_sale ON pos_sale_lines(sale_id);
CREATE INDEX IF NOT EXISTS ix_pos_payments_sale ON pos_payments(sale_id);
CREATE INDEX IF NOT EXISTS ix_items_barcode ON items(LOWER(barcode));

INSERT INTO schema_migrations (version) VALUES ('049_pos')
ON CONFLICT DO NOTHING;
