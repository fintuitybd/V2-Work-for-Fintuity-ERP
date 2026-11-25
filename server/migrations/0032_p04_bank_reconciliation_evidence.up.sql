-- Phase 32 (Card 04): Bank reconciliation assurance level, closing-balance source & independent evidence.

ALTER TABLE bank_reconciliations
  ADD COLUMN IF NOT EXISTS assurance_level text NOT NULL DEFAULT 'UNPROVED',
  ADD COLUMN IF NOT EXISTS closing_balance_source text NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS confirmed_closing_balance_poisha bigint,
  ADD COLUMN IF NOT EXISTS statement_evidence_reference text;

UPDATE bank_reconciliations
   SET closing_balance_source = CASE
         WHEN COALESCE((snapshot_json -> 'statement' ->> 'lineCount')::int, 0)
                > COALESCE((snapshot_json -> 'statement' ->> 'excludedCount')::int, 0)
          AND snapshot_json ->> 'differenceBasis' = 'STATEMENT_CLOSING_BALANCE'
          AND (snapshot_json -> 'statement' ->> 'closingBalancePoisha') IS NOT NULL
         THEN 'STATEMENT_LINES'
         ELSE 'NONE'
       END,
       assurance_level = CASE
         WHEN status IN ('PREPARED', 'REVIEWED', 'LOCKED')
          AND CASE
                WHEN jsonb_typeof(snapshot_json -> 'blockers') = 'array'
                THEN jsonb_array_length(snapshot_json -> 'blockers')
                ELSE 0
              END = 0
          AND difference_poisha = 0
          AND COALESCE((snapshot_json -> 'statement' ->> 'lineCount')::int, 0)
                > COALESCE((snapshot_json -> 'statement' ->> 'excludedCount')::int, 0)
          AND snapshot_json ->> 'differenceBasis' = 'STATEMENT_CLOSING_BALANCE'
          AND (snapshot_json -> 'statement' ->> 'closingBalancePoisha') IS NOT NULL
         THEN 'CLOSING_BALANCE_PROVED'
         WHEN status IN ('PREPARED', 'REVIEWED', 'LOCKED')
          AND CASE
                WHEN jsonb_typeof(snapshot_json -> 'blockers') = 'array'
                THEN jsonb_array_length(snapshot_json -> 'blockers')
                ELSE 0
              END = 0
          AND difference_poisha = 0
          AND COALESCE((snapshot_json -> 'statement' ->> 'lineCount')::int, 0)
                > COALESCE((snapshot_json -> 'statement' ->> 'excludedCount')::int, 0)
          AND snapshot_json ->> 'differenceBasis' = 'PERIOD_MOVEMENT'
         THEN 'MOVEMENT_ONLY_QUALIFIED'
         ELSE 'UNPROVED'
       END;

ALTER TABLE bank_reconciliations DROP CONSTRAINT IF EXISTS bank_reconciliations_assurance_level_check;
ALTER TABLE bank_reconciliations
  ADD CONSTRAINT bank_reconciliations_assurance_level_check CHECK (
    assurance_level IN ('CLOSING_BALANCE_PROVED', 'MOVEMENT_ONLY_QUALIFIED', 'UNPROVED')
  );

ALTER TABLE bank_reconciliations DROP CONSTRAINT IF EXISTS bank_reconciliations_closing_source_check;
ALTER TABLE bank_reconciliations
  ADD CONSTRAINT bank_reconciliations_closing_source_check CHECK (
    closing_balance_source IN ('STATEMENT_LINES', 'EXPLICIT_CONFIRMATION', 'NONE')
  );

ALTER TABLE bank_reconciliations DROP CONSTRAINT IF EXISTS bank_reconciliations_stmt_evidence_length;
ALTER TABLE bank_reconciliations
  ADD CONSTRAINT bank_reconciliations_stmt_evidence_length CHECK (
    statement_evidence_reference IS NULL OR char_length(btrim(statement_evidence_reference)) <= 500
  );

ALTER TABLE bank_reconciliations DROP CONSTRAINT IF EXISTS bank_reconciliations_explicit_confirmation_check;
ALTER TABLE bank_reconciliations
  ADD CONSTRAINT bank_reconciliations_explicit_confirmation_check CHECK (
    closing_balance_source <> 'EXPLICIT_CONFIRMATION'
    OR (
      confirmed_closing_balance_poisha IS NOT NULL
      AND statement_evidence_reference IS NOT NULL
      AND char_length(btrim(statement_evidence_reference)) >= 3
    )
  );
