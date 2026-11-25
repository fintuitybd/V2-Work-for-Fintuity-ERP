DROP FUNCTION fixed_asset_balance_at(uuid, date);
DROP TABLE fixed_asset_movements;
DROP FUNCTION guard_fixed_asset_movement();
DROP TABLE fixed_asset_run_journals;
DROP INDEX fixed_asset_run_request_key;
DROP INDEX fixed_asset_active_run_per_period;
ALTER TABLE fixed_asset_depreciation_runs
  DROP CONSTRAINT fixed_asset_run_amounts,
  DROP COLUMN request_key,
  DROP COLUMN preview_token,
  DROP COLUMN reversed_at,
  ALTER COLUMN journal_id SET NOT NULL,
  ADD CONSTRAINT fixed_asset_depreciation_runs_asset_count_check CHECK (asset_count > 0),
  ADD CONSTRAINT fixed_asset_depreciation_runs_total_ifrs_depr_poisha_check CHECK (total_ifrs_depr_poisha > 0),
  ADD CONSTRAINT fixed_asset_depreciation_runs_company_id_period_id_key UNIQUE (company_id, period_id);
