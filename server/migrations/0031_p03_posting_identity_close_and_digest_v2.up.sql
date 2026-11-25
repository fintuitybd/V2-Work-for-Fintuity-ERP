-- Phase 31 (Card 03): Canonical posting identity columns, versioned v2 line-identity journal digest,
-- and legacy v1 preservation.

ALTER TABLE journals
  ADD COLUMN IF NOT EXISTS idempotency_operation text,
  ADD COLUMN IF NOT EXISTS idempotency_request_hash text,
  ADD COLUMN IF NOT EXISTS hash_version smallint NOT NULL DEFAULT 1;

ALTER TABLE journals DROP CONSTRAINT IF EXISTS journals_hash_version_check;
ALTER TABLE journals
  ADD CONSTRAINT journals_hash_version_check CHECK (hash_version IN (1, 2));

CREATE OR REPLACE FUNCTION compute_journal_entry_hash()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_total_debit bigint;
  v_total_credit bigint;
  v_lines_digest text;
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

    SELECT COALESCE(SUM(jl.debit_poisha), 0)::bigint,
           COALESCE(SUM(jl.credit_poisha), 0)::bigint,
           encode(
             sha256(
               convert_to(
                 COALESCE(
                   string_agg(
                     concat_ws(
                       ':',
                       jl.line_no::text,
                       jl.account_id::text,
                       jl.debit_poisha::text,
                       jl.credit_poisha::text,
                       COALESCE(jl.party_reference, ''),
                       COALESCE(jl.cost_center, ''),
                       COALESCE(jl.cost_center_id::text, ''),
                       COALESCE(jl.project_code, '')
                     ),
                     ';' ORDER BY jl.line_no ASC, jl.id ASC
                   ),
                   ''
                 ),
                 'UTF8'
               )
             ),
             'hex'
           )
      INTO v_total_debit, v_total_credit, v_lines_digest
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
    NEW.hash_version := 2;
    v_payload := concat_ws(
      '|',
      'v2',
      NEW.company_id::text,
      NEW.id::text,
      COALESCE(NEW.journal_number, ''),
      NEW.posting_date::text,
      NEW.source_module,
      COALESCE(NEW.source_doc_id::text, ''),
      COALESCE(NEW.branch_id::text, ''),
      v_total_debit::text,
      v_total_credit::text,
      v_lines_digest,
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
       OR NEW.idempotency_operation IS DISTINCT FROM OLD.idempotency_operation
       OR NEW.idempotency_request_hash IS DISTINCT FROM OLD.idempotency_request_hash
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
       OR NEW.hash_seq IS DISTINCT FROM OLD.hash_seq
       OR NEW.hash_version IS DISTINCT FROM OLD.hash_version THEN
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

COMMENT ON COLUMN journals.hash_version IS
  '1 = legacy header+totals digest (0029); 2 = header+source+branch+ordered line-identity digest (0031).';
