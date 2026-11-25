ALTER TABLE fixed_asset_depreciation_runs
  DROP CONSTRAINT fixed_asset_depreciation_runs_asset_count_check,
  DROP CONSTRAINT fixed_asset_depreciation_runs_total_ifrs_depr_poisha_check,
  DROP CONSTRAINT fixed_asset_depreciation_runs_company_id_period_id_key,
  ALTER COLUMN journal_id DROP NOT NULL,
  ADD COLUMN request_key text,
  ADD COLUMN preview_token text,
  ADD COLUMN reversed_at timestamptz,
  ADD CONSTRAINT fixed_asset_run_amounts CHECK (
    asset_count >= 0 AND total_ifrs_depr_poisha >= 0
    AND (journal_id IS NOT NULL) = (total_ifrs_depr_poisha > 0)
    AND (asset_count > 0) = (total_ifrs_depr_poisha > 0 OR total_tax_depr_poisha > 0)
  );

CREATE UNIQUE INDEX fixed_asset_run_request_key
  ON fixed_asset_depreciation_runs (company_id, request_key) WHERE request_key IS NOT NULL;
CREATE UNIQUE INDEX fixed_asset_active_run_per_period
  ON fixed_asset_depreciation_runs (company_id, period_id) WHERE reversed_at IS NULL;

CREATE TABLE fixed_asset_run_journals (
  company_id uuid NOT NULL,
  run_id uuid NOT NULL,
  journal_id uuid NOT NULL,
  batch_number integer NOT NULL CHECK (batch_number > 0),
  PRIMARY KEY (company_id, run_id, batch_number),
  UNIQUE (company_id, journal_id),
  FOREIGN KEY (company_id, run_id) REFERENCES fixed_asset_depreciation_runs(company_id, id),
  FOREIGN KEY (company_id, journal_id) REFERENCES journals(company_id, id)
);

CREATE TABLE fixed_asset_movements (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id uuid NOT NULL,
  asset_id uuid NOT NULL,
  effective_date date NOT NULL,
  movement_type text NOT NULL CHECK (movement_type IN ('LEGACY_BASELINE', 'REGISTRATION', 'OPENING', 'ACQUISITION', 'DEPRECIATION', 'DISPOSAL', 'DEPRECIATION_REVERSAL', 'DISPOSAL_REVERSAL')),
  gross_poisha bigint NOT NULL CHECK (gross_poisha >= 0),
  accumulated_poisha bigint NOT NULL CHECK (accumulated_poisha BETWEEN 0 AND gross_poisha),
  tax_wdv_poisha bigint NOT NULL CHECK (tax_wdv_poisha BETWEEN 0 AND gross_poisha),
  months_depreciated integer NOT NULL,
  book_depreciation_poisha bigint NOT NULL DEFAULT 0,
  tax_depreciation_poisha bigint NOT NULL DEFAULT 0,
  journal_id uuid,
  run_id uuid,
  actor_user_id uuid NOT NULL REFERENCES users(id),
  policy jsonb NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id, asset_id) REFERENCES fixed_assets(company_id, id) ON DELETE CASCADE,
  FOREIGN KEY (company_id, journal_id) REFERENCES journals(company_id, id),
  FOREIGN KEY (company_id, run_id) REFERENCES fixed_asset_depreciation_runs(company_id, id),
  UNIQUE (company_id, run_id, asset_id, movement_type)
);

CREATE INDEX fixed_asset_movement_cutoff
  ON fixed_asset_movements (company_id, asset_id, effective_date DESC, id DESC);
CREATE INDEX fixed_asset_movement_voucher
  ON fixed_asset_movements (company_id, journal_id) WHERE journal_id IS NOT NULL;

WITH last_run AS (
  SELECT company_id, max(posting_date) AS posting_date
    FROM fixed_asset_depreciation_runs GROUP BY company_id
)
INSERT INTO fixed_asset_movements
  (company_id, asset_id, effective_date, movement_type, gross_poisha, accumulated_poisha,
   tax_wdv_poisha, months_depreciated, actor_user_id, policy)
SELECT a.company_id, a.id,
       greatest(a.acquisition_date, a.disposed_at,
                CASE WHEN a.months_depreciated > 0 THEN last_run.posting_date END),
       'LEGACY_BASELINE',
       CASE WHEN a.status IN ('DISPOSED','WRITTEN_OFF') THEN 0 ELSE a.cost_poisha END,
       CASE WHEN a.status IN ('DISPOSED','WRITTEN_OFF') THEN 0 ELSE a.accumulated_depreciation_poisha END,
       CASE WHEN a.status IN ('DISPOSED','WRITTEN_OFF') THEN 0 ELSE a.tax_wdv_poisha END,
       a.months_depreciated, a.created_by,
       jsonb_build_object('method', a.depreciation_method, 'bookRateBps', a.depreciation_rate_bps,
                          'taxRateBps', a.tax_third_schedule_rate_bps, 'lifeMonths', a.useful_life_months)
  FROM fixed_assets a LEFT JOIN last_run USING (company_id);

CREATE FUNCTION fixed_asset_balance_at(p_company uuid, p_cutoff date)
RETURNS SETOF fixed_asset_movements
LANGUAGE sql STABLE AS $$
  SELECT DISTINCT ON (asset_id) m.*
    FROM fixed_asset_movements m
   WHERE company_id = p_company AND effective_date <= p_cutoff
   ORDER BY asset_id, effective_date DESC, id DESC
$$;

CREATE FUNCTION guard_fixed_asset_movement()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Fixed asset movement evidence is append-only' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER fixed_asset_movement_immutable
  BEFORE UPDATE OR DELETE ON fixed_asset_movements
  FOR EACH ROW EXECUTE FUNCTION guard_fixed_asset_movement();
