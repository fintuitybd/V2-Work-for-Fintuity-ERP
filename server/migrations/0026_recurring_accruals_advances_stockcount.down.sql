DROP TABLE IF EXISTS stock_count_lines;
DROP TABLE IF EXISTS stock_count_sessions;
ALTER TABLE items DROP COLUMN IF EXISTS reorder_level_qty;
DROP TABLE IF EXISTS supplier_advance_allocations;
DROP TABLE IF EXISTS supplier_advances;
DROP TABLE IF EXISTS recurring_journal_templates;
