-- Phase 19: Cryptographic SHA-256 Hash Chain on Posted & Reversed Journals

CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER TABLE journals
  ADD COLUMN IF NOT EXISTS prev_hash text NULL,
  ADD COLUMN IF NOT EXISTS entry_hash text NULL;

CREATE OR REPLACE FUNCTION compute_journal_entry_hash()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_prev_hash text;
  v_payload text;
BEGIN
  IF NEW.status IN ('POSTED', 'REVERSED') AND (OLD.status IS DISTINCT FROM NEW.status) AND NEW.entry_hash IS NULL THEN
    SELECT j.entry_hash INTO v_prev_hash
      FROM journals j
     WHERE j.company_id = NEW.company_id
       AND j.id <> NEW.id
       AND j.entry_hash IS NOT NULL
     ORDER BY j.posted_at DESC NULLS LAST, j.journal_number DESC NULLS LAST, j.id DESC
     LIMIT 1;

    v_prev_hash := COALESCE(v_prev_hash, repeat('0', 64));
    v_payload := concat_ws(
      '|',
      NEW.company_id::text,
      NEW.id::text,
      COALESCE(NEW.journal_number, ''),
      NEW.posting_date::text,
      NEW.total_debit_poisha::text,
      NEW.total_credit_poisha::text,
      v_prev_hash
    );

    NEW.prev_hash := v_prev_hash;
    NEW.entry_hash := encode(digest(v_payload, 'sha256'), 'hex');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_journals_compute_hash ON journals;
CREATE TRIGGER trg_journals_compute_hash
  BEFORE UPDATE ON journals
  FOR EACH ROW
  EXECUTE FUNCTION compute_journal_entry_hash();
