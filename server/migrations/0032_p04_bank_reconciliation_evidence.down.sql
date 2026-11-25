-- Development/test rollback for Phase 32 (Card 04). Production is forward-only.

ALTER TABLE bank_reconciliations DROP CONSTRAINT IF EXISTS bank_reconciliations_explicit_confirmation_check;
ALTER TABLE bank_reconciliations DROP CONSTRAINT IF EXISTS bank_reconciliations_stmt_evidence_length;
ALTER TABLE bank_reconciliations DROP CONSTRAINT IF EXISTS bank_reconciliations_closing_source_check;
ALTER TABLE bank_reconciliations DROP CONSTRAINT IF EXISTS bank_reconciliations_assurance_level_check;

ALTER TABLE bank_reconciliations
  DROP COLUMN IF EXISTS statement_evidence_reference,
  DROP COLUMN IF EXISTS confirmed_closing_balance_poisha,
  DROP COLUMN IF EXISTS closing_balance_source,
  DROP COLUMN IF EXISTS assurance_level;
