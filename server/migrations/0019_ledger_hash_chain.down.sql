DROP TRIGGER IF EXISTS trg_journals_compute_hash ON journals;
DROP FUNCTION IF EXISTS compute_journal_entry_hash();

ALTER TABLE journals
  DROP COLUMN IF EXISTS entry_hash,
  DROP COLUMN IF EXISTS prev_hash;
