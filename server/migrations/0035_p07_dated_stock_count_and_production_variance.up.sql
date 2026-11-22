-- Phase 35 (Card 07): Dated stock count cutoffs & reversal (FLOW-001) and persisted
-- ingredient-level Mushak 4.3 production price-drift variance snapshots (FLOW-008).

-- 1. Stock movement composite cutoff index for fast as-of / timestamp queries
CREATE INDEX IF NOT EXISTS stock_movements_company_item_wh_date_idx
  ON stock_movements (company_id, item_id, warehouse_id, movement_date, created_at);

-- 2. Extend stock_count_sessions with cutoff timestamp and reversal provenance
ALTER TABLE stock_count_sessions
  ADD COLUMN IF NOT EXISTS cutoff_at timestamptz,
  ADD COLUMN IF NOT EXISTS journal_id uuid,
  ADD COLUMN IF NOT EXISTS reversal_command_id uuid,
  ADD COLUMN IF NOT EXISTS reversal_journal_id uuid,
  ADD COLUMN IF NOT EXISTS reversal_idempotency_key text,
  ADD COLUMN IF NOT EXISTS reversed_by uuid REFERENCES users (id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS reversed_at timestamptz,
  ADD COLUMN IF NOT EXISTS reversal_date date,
  ADD COLUMN IF NOT EXISTS reversal_reason text;

ALTER TABLE stock_count_sessions DROP CONSTRAINT IF EXISTS stock_count_sessions_journal_fk;
ALTER TABLE stock_count_sessions
  ADD CONSTRAINT stock_count_sessions_journal_fk FOREIGN KEY (company_id, journal_id)
    REFERENCES journals (company_id, id) ON DELETE RESTRICT;

ALTER TABLE stock_count_sessions DROP CONSTRAINT IF EXISTS stock_count_sessions_reversal_journal_fk;
ALTER TABLE stock_count_sessions
  ADD CONSTRAINT stock_count_sessions_reversal_journal_fk FOREIGN KEY (company_id, reversal_journal_id)
    REFERENCES journals (company_id, id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX IF NOT EXISTS stock_count_sessions_reversal_idempotency_unique
  ON stock_count_sessions (company_id, reversal_idempotency_key)
  WHERE reversal_idempotency_key IS NOT NULL;

ALTER TABLE stock_count_sessions DROP CONSTRAINT IF EXISTS stock_count_sessions_reversal_consistency;
ALTER TABLE stock_count_sessions
  ADD CONSTRAINT stock_count_sessions_reversal_consistency CHECK (
    (
      status <> 'REVERSED'
      AND reversed_at IS NULL
      AND reversed_by IS NULL
      AND reversal_date IS NULL
    )
    OR (
      status = 'REVERSED'
      AND reversed_at IS NOT NULL
      AND reversed_by IS NOT NULL
      AND reversal_date IS NOT NULL
      AND reversal_reason IS NOT NULL
      AND char_length(btrim(reversal_reason)) >= 3
    )
  );

-- Backfill session.journal_id when pre-0035 lines share one journal
WITH single_session_journals AS (
  SELECT
    company_id,
    session_id,
    MIN(journal_id::text)::uuid AS only_journal_id
  FROM stock_count_lines
  WHERE journal_id IS NOT NULL
  GROUP BY company_id, session_id
  HAVING COUNT(DISTINCT journal_id) = 1
)
UPDATE stock_count_sessions scs
   SET journal_id = ssj.only_journal_id
  FROM single_session_journals ssj
 WHERE scs.company_id = ssj.company_id
   AND scs.id = ssj.session_id
   AND scs.journal_id IS NULL;

-- 3. Extend stock_count_lines with cutoff value & reversal provenance
ALTER TABLE stock_count_lines
  ADD COLUMN IF NOT EXISTS cutoff_value_poisha bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reversal_movement_id uuid,
  ADD COLUMN IF NOT EXISTS reversal_journal_id uuid;

ALTER TABLE stock_count_lines DROP CONSTRAINT IF EXISTS stock_count_lines_movement_fk;
ALTER TABLE stock_count_lines
  ADD CONSTRAINT stock_count_lines_movement_fk FOREIGN KEY (company_id, movement_id)
    REFERENCES stock_movements (company_id, id) ON DELETE RESTRICT;

ALTER TABLE stock_count_lines DROP CONSTRAINT IF EXISTS stock_count_lines_journal_fk;
ALTER TABLE stock_count_lines
  ADD CONSTRAINT stock_count_lines_journal_fk FOREIGN KEY (company_id, journal_id)
    REFERENCES journals (company_id, id) ON DELETE RESTRICT;

ALTER TABLE stock_count_lines DROP CONSTRAINT IF EXISTS stock_count_lines_reversal_movement_fk;
ALTER TABLE stock_count_lines
  ADD CONSTRAINT stock_count_lines_reversal_movement_fk FOREIGN KEY (company_id, reversal_movement_id)
    REFERENCES stock_movements (company_id, id) ON DELETE RESTRICT;

ALTER TABLE stock_count_lines DROP CONSTRAINT IF EXISTS stock_count_lines_reversal_journal_fk;
ALTER TABLE stock_count_lines
  ADD CONSTRAINT stock_count_lines_reversal_journal_fk FOREIGN KEY (company_id, reversal_journal_id)
    REFERENCES journals (company_id, id) ON DELETE RESTRICT;

-- 4. Extend production_batches with idempotency key & persisted Rule 21 variance snapshots
ALTER TABLE production_batches
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS declared_rm_cost_poisha bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS max_price_drift_bps integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS overall_price_drift_bps integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS price_drift_exceeded boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS price_drift_threshold_bps integer NOT NULL DEFAULT 750,
  ADD COLUMN IF NOT EXISTS variance_snapshot_status text NOT NULL DEFAULT 'PERSISTED';

ALTER TABLE production_batches DROP CONSTRAINT IF EXISTS production_batches_drift_non_negative;
ALTER TABLE production_batches
  ADD CONSTRAINT production_batches_drift_non_negative CHECK (
    declared_rm_cost_poisha >= 0
    AND max_price_drift_bps >= 0
    AND overall_price_drift_bps >= 0
    AND price_drift_threshold_bps >= 0
  );

ALTER TABLE production_batches DROP CONSTRAINT IF EXISTS production_batches_variance_status_check;
ALTER TABLE production_batches
  ADD CONSTRAINT production_batches_variance_status_check CHECK (
    variance_snapshot_status IN ('PERSISTED', 'LEGACY_ESTIMATED')
  );

-- Mark and backfill pre-0035 production batches before creating unique idempotency index
UPDATE production_batches
   SET variance_snapshot_status = 'LEGACY_ESTIMATED';

WITH batch_keys AS (
  SELECT DISTINCT ON (sm.company_id, sm.source_doc_id)
    sm.company_id,
    sm.source_doc_id AS batch_id,
    sm.idempotency_key
  FROM stock_movements sm
  WHERE sm.source_type = 'MANUFACTURING'
    AND sm.source_doc_id IS NOT NULL
  ORDER BY sm.company_id, sm.source_doc_id, sm.movement_no ASC
),
decl_item_rates AS (
  SELECT
    ing.company_id,
    ing.declaration_id,
    ing.raw_item_id,
    CASE
      WHEN SUM(ing.gross_quantity) > 0
        THEN ROUND(SUM(ing.gross_quantity * ing.rate_per_unit_poisha::numeric) / SUM(ing.gross_quantity))::bigint
      ELSE 0::bigint
    END AS declared_rate_poisha
  FROM mushak_43_ingredients ing
  GROUP BY ing.company_id, ing.declaration_id, ing.raw_item_id
),
batch_ing_drifts AS (
  SELECT
    pb.company_id,
    pb.id AS batch_id,
    COALESCE(
      MAX(
        CASE
          WHEN dir.declared_rate_poisha > 0
            THEN ROUND(
              (ABS(sm.unit_cost_poisha - dir.declared_rate_poisha)::numeric * 10000)
              / dir.declared_rate_poisha
            )::integer
          ELSE 0
        END
      ),
      0
    ) AS max_ing_drift_bps
  FROM production_batches pb
  LEFT JOIN stock_movements sm
    ON sm.company_id = pb.company_id
   AND sm.source_type = 'MANUFACTURING'
   AND sm.movement_type = 'ISSUE'
   AND sm.source_doc_id = pb.id
  LEFT JOIN decl_item_rates dir
    ON dir.company_id = pb.company_id
   AND dir.declaration_id = pb.declaration_id
   AND dir.raw_item_id = sm.item_id
  GROUP BY pb.company_id, pb.id
),
batch_calc AS (
  SELECT
    pb.company_id,
    pb.id AS batch_id,
    bk.idempotency_key,
    GREATEST(
      0::bigint,
      COALESCE(
        ROUND((d.total_rm_cost_poisha::numeric * pb.batch_quantity) / NULLIF(d.output_quantity, 0))::bigint,
        0::bigint
      )
    ) AS declared_rm_cost_poisha,
    COALESCE(bid.max_ing_drift_bps, 0) AS max_ing_drift_bps
  FROM production_batches pb
  JOIN mushak_43_declarations d
    ON d.company_id = pb.company_id
   AND d.id = pb.declaration_id
  LEFT JOIN batch_keys bk
    ON bk.company_id = pb.company_id
   AND bk.batch_id = pb.id
  LEFT JOIN batch_ing_drifts bid
    ON bid.company_id = pb.company_id
   AND bid.batch_id = pb.id
)
UPDATE production_batches pb
   SET idempotency_key = COALESCE(pb.idempotency_key, bc.idempotency_key),
       declared_rm_cost_poisha = bc.declared_rm_cost_poisha,
       overall_price_drift_bps = CASE
         WHEN bc.declared_rm_cost_poisha > 0
           THEN ROUND(
             (ABS(pb.total_rm_cost_poisha - bc.declared_rm_cost_poisha)::numeric * 10000)
             / bc.declared_rm_cost_poisha
           )::integer
         ELSE 0
       END,
       max_price_drift_bps = GREATEST(
         CASE
           WHEN bc.declared_rm_cost_poisha > 0
             THEN ROUND(
               (ABS(pb.total_rm_cost_poisha - bc.declared_rm_cost_poisha)::numeric * 10000)
               / bc.declared_rm_cost_poisha
             )::integer
           ELSE 0
         END,
         bc.max_ing_drift_bps
       ),
       price_drift_exceeded = GREATEST(
         CASE
           WHEN bc.declared_rm_cost_poisha > 0
             THEN ROUND(
               (ABS(pb.total_rm_cost_poisha - bc.declared_rm_cost_poisha)::numeric * 10000)
               / bc.declared_rm_cost_poisha
             )::integer
           ELSE 0
         END,
         bc.max_ing_drift_bps
       ) > pb.price_drift_threshold_bps
  FROM batch_calc bc
 WHERE pb.company_id = bc.company_id
   AND pb.id = bc.batch_id;

CREATE UNIQUE INDEX IF NOT EXISTS production_batches_company_idempotency_idx
  ON production_batches (company_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 5. Persist original per-ingredient variance rows for deterministic replay (FLOW-008)
CREATE TABLE IF NOT EXISTS production_batch_ingredients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  batch_id uuid NOT NULL,
  line_no integer NOT NULL,
  raw_item_id uuid NOT NULL,
  required_net_quantity numeric(16, 4) NOT NULL,
  required_gross_quantity numeric(16, 4) NOT NULL,
  declared_unit_rate_poisha bigint NOT NULL,
  declared_cost_poisha bigint NOT NULL,
  actual_unit_cost_poisha bigint NOT NULL,
  actual_cost_poisha bigint NOT NULL,
  cost_variance_poisha bigint NOT NULL,
  price_drift_bps integer NOT NULL DEFAULT 0,
  price_drift_exceeded boolean NOT NULL DEFAULT false,
  has_abnormal_wastage boolean NOT NULL DEFAULT false,
  abnormal_cost_poisha bigint NOT NULL DEFAULT 0,
  vat_clawback_poisha bigint NOT NULL DEFAULT 0,
  stock_movement_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT production_batch_ing_company_id_unique UNIQUE (company_id, id),
  CONSTRAINT production_batch_ing_line_unique UNIQUE (company_id, batch_id, line_no),
  CONSTRAINT production_batch_ing_item_unique UNIQUE (company_id, batch_id, raw_item_id),
  CONSTRAINT production_batch_ing_batch_fk FOREIGN KEY (company_id, batch_id)
    REFERENCES production_batches (company_id, id) ON DELETE CASCADE,
  CONSTRAINT production_batch_ing_item_fk FOREIGN KEY (company_id, raw_item_id)
    REFERENCES items (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT production_batch_ing_movement_fk FOREIGN KEY (company_id, stock_movement_id)
    REFERENCES stock_movements (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT production_batch_ing_values_check CHECK (
    line_no > 0
    AND required_net_quantity >= 0
    AND required_gross_quantity >= 0
    AND declared_unit_rate_poisha >= 0
    AND declared_cost_poisha >= 0
    AND actual_unit_cost_poisha >= 0
    AND actual_cost_poisha >= 0
    AND price_drift_bps >= 0
    AND abnormal_cost_poisha >= 0
    AND vat_clawback_poisha >= 0
  )
);

CREATE INDEX IF NOT EXISTS production_batch_ing_batch_idx
  ON production_batch_ingredients (company_id, batch_id, line_no);

CREATE FUNCTION reject_production_batch_ingredient_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'production_batch_ingredients is append-only'
    USING ERRCODE = '55000',
          HINT = 'Production batch ingredient variance snapshots cannot be modified or deleted once persisted.';
END;
$$;

CREATE TRIGGER guard_production_batch_ingredients_immutability
  BEFORE UPDATE OR DELETE ON production_batch_ingredients
  FOR EACH ROW EXECUTE FUNCTION reject_production_batch_ingredient_mutation();
