-- Development/test rollback for Phase 31 (Card 03). Production is forward-only.

CREATE OR REPLACE FUNCTION compute_journal_entry_hash()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_total_debit bigint;
  v_total_credit bigint;
  v_prev_hash text;
  v_payload text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status IN ('POSTED', 'REVERSED') THEN
      RAISE EXCEPTION 'journals cannot be inserted directly with status %; insert as DRAFT, add journal_lines, then update to POSTED', NEW.status
        USING ERRCODE = '55000',
              HINT = 'Insert the journal as DRAFT, insert journal_lines, then UPDATE status to POSTED.';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status IN ('POSTED', 'REVERSED')
     AND (OLD.status IS DISTINCT FROM NEW.status)
     AND NEW.entry_hash IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('journal_hash:' || NEW.company_id::text, 0));

    SELECT COALESCE(SUM(jl.debit_poisha), 0), COALESCE(SUM(jl.credit_poisha), 0)
      INTO v_total_debit, v_total_credit
      FROM journal_lines jl
     WHERE jl.company_id = NEW.company_id
       AND jl.journal_id = NEW.id;

    SELECT j.entry_hash INTO v_prev_hash
      FROM journals j
     WHERE j.company_id = NEW.company_id
       AND j.id <> NEW.id
       AND j.entry_hash IS NOT NULL
     ORDER BY j.hash_seq DESC NULLS LAST, j.posted_at DESC NULLS LAST, j.journal_number DESC NULLS LAST, j.id DESC
     LIMIT 1;

    v_prev_hash := COALESCE(v_prev_hash, repeat('0', 64));
    NEW.hash_seq := nextval('journals_hash_seq');
    v_payload := concat_ws(
      '|',
      NEW.company_id::text,
      NEW.id::text,
      COALESCE(NEW.journal_number, ''),
      NEW.posting_date::text,
      v_total_debit::text,
      v_total_credit::text,
      v_prev_hash
    );

    NEW.prev_hash := v_prev_hash;
    NEW.entry_hash := encode(sha256(convert_to(v_payload, 'UTF8')), 'hex');
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION protect_journal_rows()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'only draft journals can be deleted'
        USING ERRCODE = '55000',
              HINT = 'Post a linked reversal instead of deleting posted history.';
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.id <> OLD.id OR NEW.company_id <> OLD.company_id OR NEW.created_by <> OLD.created_by THEN
    RAISE EXCEPTION 'journal identity and creator cannot be changed'
      USING ERRCODE = '55000';
  END IF;

  IF OLD.status IN ('POSTED', 'REVERSED') THEN
    IF OLD.status = 'REVERSED' THEN
      RAISE EXCEPTION 'a reversed journal is immutable'
        USING ERRCODE = '55000';
    END IF;
    IF OLD.reversal_of_journal_id IS NOT NULL THEN
      RAISE EXCEPTION 'a reversal journal cannot be reversed; post a new correcting journal'
        USING ERRCODE = '55000';
    END IF;
    IF NEW.status <> 'REVERSED'
       OR NEW.reversed_by_journal_id IS NULL
       OR NEW.reversed_at IS NULL
       OR NEW.reversed_by IS NULL
       OR NEW.reversal_reason IS NULL
       OR NEW.journal_number IS DISTINCT FROM OLD.journal_number
       OR NEW.book_type IS DISTINCT FROM OLD.book_type
       OR NEW.period_id IS DISTINCT FROM OLD.period_id
       OR NEW.document_date IS DISTINCT FROM OLD.document_date
       OR NEW.posting_date IS DISTINCT FROM OLD.posting_date
       OR NEW.source_module IS DISTINCT FROM OLD.source_module
       OR NEW.source_doc_id IS DISTINCT FROM OLD.source_doc_id
       OR NEW.source_doc_ref IS DISTINCT FROM OLD.source_doc_ref
       OR NEW.narration_en IS DISTINCT FROM OLD.narration_en
       OR NEW.narration_bn IS DISTINCT FROM OLD.narration_bn
       OR NEW.currency IS DISTINCT FROM OLD.currency
       OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
       OR NEW.attachment_reference IS DISTINCT FROM OLD.attachment_reference
       OR NEW.reversal_of_journal_id IS DISTINCT FROM OLD.reversal_of_journal_id
       OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
       OR NEW.submitted_by IS DISTINCT FROM OLD.submitted_by
       OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
       OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
       OR NEW.posted_at IS DISTINCT FROM OLD.posted_at
       OR NEW.posted_by IS DISTINCT FROM OLD.posted_by
       OR NEW.prev_hash IS DISTINCT FROM OLD.prev_hash
       OR NEW.entry_hash IS DISTINCT FROM OLD.entry_hash
       OR NEW.hash_seq IS DISTINCT FROM OLD.hash_seq THEN
      RAISE EXCEPTION 'posted journals are immutable; use a linked reversal'
        USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status <> 'DRAFT' THEN
    IF NEW.status NOT IN ('SUBMITTED', 'APPROVED', 'POSTED') THEN
      RAISE EXCEPTION 'invalid journal status transition'
        USING ERRCODE = '55000';
    END IF;
    IF NEW.book_type IS DISTINCT FROM OLD.book_type
       OR NEW.period_id IS DISTINCT FROM OLD.period_id
       OR NEW.document_date IS DISTINCT FROM OLD.document_date
       OR NEW.posting_date IS DISTINCT FROM OLD.posting_date
       OR NEW.source_module IS DISTINCT FROM OLD.source_module
       OR NEW.source_doc_id IS DISTINCT FROM OLD.source_doc_id
       OR NEW.source_doc_ref IS DISTINCT FROM OLD.source_doc_ref
       OR NEW.narration_en IS DISTINCT FROM OLD.narration_en
       OR NEW.narration_bn IS DISTINCT FROM OLD.narration_bn
       OR NEW.currency IS DISTINCT FROM OLD.currency
       OR NEW.attachment_reference IS DISTINCT FROM OLD.attachment_reference
       OR NEW.reversal_of_journal_id IS DISTINCT FROM OLD.reversal_of_journal_id
       OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
       OR NEW.submitted_by IS DISTINCT FROM OLD.submitted_by THEN
      RAISE EXCEPTION 'submitted journal content is immutable'
        USING ERRCODE = '55000';
    END IF;
  END IF;

  IF OLD.status = 'DRAFT' AND NEW.status = 'REVERSED' THEN
    RAISE EXCEPTION 'only a posted journal can be reversed'
      USING ERRCODE = '55000';
  END IF;
  IF NEW.status = 'SUBMITTED' AND (NEW.submitted_at IS NULL OR NEW.submitted_by IS NULL) THEN
    RAISE EXCEPTION 'a submitted journal requires submitted_at and submitted_by'
      USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'APPROVED' AND (NEW.approved_at IS NULL OR NEW.approved_by IS NULL) THEN
    RAISE EXCEPTION 'an approved journal requires approved_at and approved_by'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

ALTER TABLE journals DROP CONSTRAINT IF EXISTS journals_hash_version_check;
ALTER TABLE journals
  DROP COLUMN IF EXISTS hash_version,
  DROP COLUMN IF EXISTS idempotency_request_hash,
  DROP COLUMN IF EXISTS idempotency_operation;
