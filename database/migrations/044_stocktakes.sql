-- =========================================================
-- LEGEND D ERP — Migration 044: وحدة الجرد (Stocktake)
-- ---------------------------------------------------------
-- جلسة جرد لمستودع: تُلتقط كميات النظام، تُدخَل الكميات الفعلية، تُراجَع الفروقات،
-- ثم يُعتمد الجرد فيُنشئ حركات مخزون «جرد» وقيداً (مخزون ↔ فروقات جرد 52).
-- Idempotent: safe to re-run.
-- =========================================================
CREATE TABLE IF NOT EXISTS stocktakes (
    id                  SERIAL PRIMARY KEY,
    number              VARCHAR(30)  NOT NULL UNIQUE,
    count_date          DATE         NOT NULL,
    warehouse_id        INTEGER      NOT NULL REFERENCES warehouses(id),
    status              VARCHAR(20)  NOT NULL DEFAULT 'draft',   -- draft | posted | cancelled
    scope               VARCHAR(20)  NOT NULL DEFAULT 'all',     -- all | category | selected
    category_code       VARCHAR(30),
    blind               BOOLEAN      NOT NULL DEFAULT FALSE,     -- جرد أعمى: إخفاء كمية النظام عن العادّ
    notes               TEXT,
    journal_entry_id    INTEGER REFERENCES journal_entries(id),
    surplus_value       NUMERIC(18,2) NOT NULL DEFAULT 0,
    shortage_value      NUMERIC(18,2) NOT NULL DEFAULT 0,
    created_by          VARCHAR(80),
    posted_by           VARCHAR(80),
    posted_at           TIMESTAMPTZ,
    cancelled_by        VARCHAR(80),
    cancelled_at        TIMESTAMPTZ,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stocktake_lines (
    id              SERIAL PRIMARY KEY,
    stocktake_id    INTEGER NOT NULL REFERENCES stocktakes(id) ON DELETE CASCADE,
    item_id         INTEGER NOT NULL REFERENCES items(id),
    system_qty      NUMERIC(18,4) NOT NULL DEFAULT 0,   -- لقطة كمية النظام وقت الإنشاء/التحديث
    counted_qty     NUMERIC(18,4),                      -- NULL = لم يُعدّ بعد
    unit_cost       NUMERIC(18,4) NOT NULL DEFAULT 0,   -- متوسط التكلفة وقت اللقطة
    applied_diff    NUMERIC(18,4),                      -- الفرق الفعلي المرحَّل عند الاعتماد
    applied_cost    NUMERIC(18,4),
    reason          VARCHAR(40),                        -- تالف / سرقة / خطأ تسجيل / ...
    notes           VARCHAR(200),
    CONSTRAINT uq_stocktake_item UNIQUE (stocktake_id, item_id)
);

CREATE INDEX IF NOT EXISTS ix_stocktakes_status ON stocktakes(status);
CREATE INDEX IF NOT EXISTS ix_stocktakes_wh     ON stocktakes(warehouse_id);
CREATE INDEX IF NOT EXISTS ix_stocktake_lines_st ON stocktake_lines(stocktake_id);
