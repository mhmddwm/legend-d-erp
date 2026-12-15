-- فهارس الأداء: أعمدة البحث والربط الأكثر استخداماً (آمنة ومتكررة التنفيذ)
CREATE INDEX IF NOT EXISTS ix_journal_entry_lines_entry   ON journal_entry_lines (entry_id);
CREATE INDEX IF NOT EXISTS ix_journal_entry_lines_account ON journal_entry_lines (account_code);
CREATE INDEX IF NOT EXISTS ix_journal_entries_source      ON journal_entries (source_type, source_ref);
CREATE INDEX IF NOT EXISTS ix_journal_entries_date        ON journal_entries (entry_date);
CREATE INDEX IF NOT EXISTS ix_stock_moves_item_date       ON stock_moves (item_id, move_date);
CREATE INDEX IF NOT EXISTS ix_stock_moves_date            ON stock_moves (move_date);
CREATE INDEX IF NOT EXISTS ix_warehouse_stock_item        ON warehouse_stock (item_id);
CREATE INDEX IF NOT EXISTS ix_sales_invoices_customer     ON sales_invoices (customer_code, status);
CREATE INDEX IF NOT EXISTS ix_sales_invoices_date         ON sales_invoices (inv_date);
CREATE INDEX IF NOT EXISTS ix_sales_invoice_lines_inv     ON sales_invoice_lines (inv_number);
CREATE INDEX IF NOT EXISTS ix_sales_invoice_lines_item    ON sales_invoice_lines (item_id);
CREATE INDEX IF NOT EXISTS ix_sales_returns_customer      ON sales_returns (customer_code, status);
CREATE INDEX IF NOT EXISTS ix_customer_receipts_customer  ON customer_receipts (customer_code, status);
CREATE INDEX IF NOT EXISTS ix_pos_sales_customer          ON pos_sales (customer_code, status);
CREATE INDEX IF NOT EXISTS ix_purchase_invoices_supplier  ON purchase_invoices (supplier_code, status);
CREATE INDEX IF NOT EXISTS ix_service_invoices_party      ON service_invoices (party_code, status);

INSERT INTO schema_migrations (version) VALUES ('056_performance_indexes')
ON CONFLICT DO NOTHING;
