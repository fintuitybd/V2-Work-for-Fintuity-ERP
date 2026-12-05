-- Development/test rollback for migration 0038. Production is forward-only.

ALTER TABLE accounts
  DROP CONSTRAINT IF EXISTS accounts_tax_classification_check,
  DROP COLUMN IF EXISTS tax_classification,
  DROP COLUMN IF EXISTS statement_note_ref;
