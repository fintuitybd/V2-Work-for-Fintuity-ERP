-- Reverse Phase 35 (Card 07): dated stock count cutoffs/reversal and production ingredient variance snapshots.

DROP TRIGGER IF EXISTS guard_production_batch_ingredients_immutability ON production_batch_ingredients;
DROP FUNCTION IF EXISTS reject_production_batch_ingredient_mutation();
DROP TABLE IF EXISTS production_batch_ingredients;

DROP INDEX IF EXISTS production_batches_company_idempotency_idx;
ALTER TABLE production_batches
  DROP CONSTRAINT IF EXISTS production_batches_variance_status_check,
  DROP CONSTRAINT IF EXISTS production_batches_drift_non_negative,
  DROP COLUMN IF EXISTS variance_snapshot_status,
  DROP COLUMN IF EXISTS price_drift_threshold_bps,
  DROP COLUMN IF EXISTS price_drift_exceeded,
  DROP COLUMN IF EXISTS overall_price_drift_bps,
  DROP COLUMN IF EXISTS max_price_drift_bps,
  DROP COLUMN IF EXISTS declared_rm_cost_poisha,
  DROP COLUMN IF EXISTS idempotency_key;

ALTER TABLE stock_count_lines
  DROP CONSTRAINT IF EXISTS stock_count_lines_reversal_journal_fk,
  DROP CONSTRAINT IF EXISTS stock_count_lines_reversal_movement_fk,
  DROP CONSTRAINT IF EXISTS stock_count_lines_journal_fk,
  DROP CONSTRAINT IF EXISTS stock_count_lines_movement_fk,
  DROP COLUMN IF EXISTS reversal_journal_id,
  DROP COLUMN IF EXISTS reversal_movement_id,
  DROP COLUMN IF EXISTS cutoff_value_poisha;

DROP INDEX IF EXISTS stock_count_sessions_reversal_idempotency_unique;
ALTER TABLE stock_count_sessions
  DROP CONSTRAINT IF EXISTS stock_count_sessions_reversal_consistency,
  DROP CONSTRAINT IF EXISTS stock_count_sessions_reversal_journal_fk,
  DROP CONSTRAINT IF EXISTS stock_count_sessions_journal_fk,
  DROP COLUMN IF EXISTS reversal_reason,
  DROP COLUMN IF EXISTS reversal_date,
  DROP COLUMN IF EXISTS reversed_at,
  DROP COLUMN IF EXISTS reversed_by,
  DROP COLUMN IF EXISTS reversal_idempotency_key,
  DROP COLUMN IF EXISTS reversal_journal_id,
  DROP COLUMN IF EXISTS reversal_command_id,
  DROP COLUMN IF EXISTS journal_id,
  DROP COLUMN IF EXISTS cutoff_at;

DROP INDEX IF EXISTS stock_movements_company_item_wh_date_idx;
