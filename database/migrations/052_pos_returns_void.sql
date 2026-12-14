-- مرتجع وإلغاء بيع من نقاط البيع
ALTER TABLE pos_sales ADD COLUMN IF NOT EXISTS void_reason TEXT;
ALTER TABLE pos_sales ADD COLUMN IF NOT EXISTS voided_by VARCHAR(80);
ALTER TABLE pos_sales ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS pos_returns (
    id              SERIAL PRIMARY KEY,
    return_no       VARCHAR(30) NOT NULL UNIQUE,
    sale_id         INTEGER NOT NULL REFERENCES pos_sales(id),
    session_id      INTEGER NOT NULL REFERENCES pos_sessions(id),
    rt_number       VARCHAR(30),                       -- مرتجع المبيعات المحاسبي
    total           NUMERIC(18,2) NOT NULL DEFAULT 0,
    refund_amount   NUMERIC(18,2) NOT NULL DEFAULT 0,  -- ما صُرف فعلاً للعميل
    refund_method   VARCHAR(20),
    refund_receipt  VARCHAR(30),
    reason          TEXT,
    approved_by     VARCHAR(80),
    status          VARCHAR(20) NOT NULL DEFAULT 'completed',
    created_by      VARCHAR(80),
    created_at      TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_pos_returns_sale ON pos_returns(sale_id);
CREATE INDEX IF NOT EXISTS ix_pos_returns_session ON pos_returns(session_id);

CREATE TABLE IF NOT EXISTS pos_return_lines (
    id            SERIAL PRIMARY KEY,
    return_id     INTEGER NOT NULL REFERENCES pos_returns(id) ON DELETE CASCADE,
    sale_line_id  INTEGER NOT NULL REFERENCES pos_sale_lines(id),
    unit_qty      NUMERIC(18,4) NOT NULL,
    line_total    NUMERIC(18,2) NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_pos_return_lines_ret ON pos_return_lines(return_id);

INSERT INTO schema_migrations (version) VALUES ('052_pos_returns_void')
ON CONFLICT DO NOTHING;
