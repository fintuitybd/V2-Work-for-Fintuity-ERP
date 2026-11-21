-- Phase 29: P0 Journal Hash Chain Ordering, Direct-POSTED Insert Guard, and Document Immutability
-- 1. Add sequence-backed hash_seq assigned ONLY when a journal transitions into POSTED/REVERSED
-- 2. Backfill existing POSTED/REVERSED rows in deterministic chain order
-- 3. Reject direct INSERT with status IN ('POSTED', 'REVERSED') so journals cannot hash before lines exist
-- 4. Freeze hash_seq on posted journals in protect_journal_rows()
-- 5. Close POSTED -> POSTED immutability holes in protect_sales_document_row() and protect_purchase_document_row()

CREATE SEQUENCE IF NOT EXISTS journals_hash_seq;

ALTER TABLE journals
  ADD COLUMN IF NOT EXISTS hash_seq bigint;

CREATE INDEX IF NOT EXISTS journals_company_hash_seq_idx
  ON journals (company_id, hash_seq)
  WHERE hash_seq IS NOT NULL;

-- Backfill existing POSTED/REVERSED rows in deterministic chain order without altering updated_at.
-- Switch the deferred constraint trigger to IMMEDIATE for this backfill so no pending trigger
-- events block subsequent ALTER TABLE statements on journals in the same migration transaction.
SET CONSTRAINTS journals_integrity_check IMMEDIATE;

ALTER TABLE journals DISABLE TRIGGER journals_protect_posted;
ALTER TABLE journals DISABLE TRIGGER journals_set_updated_at;
ALTER TABLE journals DISABLE TRIGGER trg_journals_compute_hash;

DO $$
DECLARE
  v_journal RECORD;
BEGIN
  FOR v_journal IN
    SELECT id
      FROM journals
     WHERE status IN ('POSTED', 'REVERSED')
       AND hash_seq IS NULL
     ORDER BY posted_at ASC NULLS LAST, journal_number ASC NULLS LAST, id ASC
  LOOP
    UPDATE journals
       SET hash_seq = nextval('journals_hash_seq')
     WHERE id = v_journal.id;
  END LOOP;
END $$;

ALTER TABLE journals ENABLE TRIGGER trg_journals_compute_hash;
ALTER TABLE journals ENABLE TRIGGER journals_set_updated_at;
ALTER TABLE journals ENABLE TRIGGER journals_protect_posted;

SET CONSTRAINTS journals_integrity_check DEFERRED;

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

DROP TRIGGER IF EXISTS trg_journals_compute_hash ON journals;
CREATE TRIGGER trg_journals_compute_hash
  BEFORE INSERT OR UPDATE ON journals
  FOR EACH ROW
  EXECUTE FUNCTION compute_journal_entry_hash();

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

CREATE OR REPLACE FUNCTION protect_sales_document_row()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'posted sales documents cannot be deleted'
        USING ERRCODE = '55000',
              HINT = 'Post a linked reversal instead of deleting financial history.';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status = 'REVERSED' THEN
    RAISE EXCEPTION 'a reversed sales document is immutable'
      USING ERRCODE = '55000',
            HINT = 'Post a new correcting document instead of changing a reversed one.';
  END IF;

  IF OLD.status = 'POSTED' THEN
    IF NEW.status NOT IN ('POSTED', 'REVERSED') THEN
      RAISE EXCEPTION 'a posted sales document may only transition to REVERSED'
        USING ERRCODE = '55000';
    END IF;
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
       OR NEW.doc_type IS DISTINCT FROM OLD.doc_type
       OR NEW.document_no IS DISTINCT FROM OLD.document_no
       OR NEW.statutory_serial IS DISTINCT FROM OLD.statutory_serial
       OR NEW.statutory_series IS DISTINCT FROM OLD.statutory_series
       OR NEW.party_id IS DISTINCT FROM OLD.party_id
       OR NEW.original_document_id IS DISTINCT FROM OLD.original_document_id
       OR NEW.original_document_no IS DISTINCT FROM OLD.original_document_no
       OR NEW.converted_to_invoice_id IS DISTINCT FROM OLD.converted_to_invoice_id
       OR NEW.credit_limit_override IS DISTINCT FROM OLD.credit_limit_override
       OR NEW.credit_limit_override_reason IS DISTINCT FROM OLD.credit_limit_override_reason
       OR NEW.doc_date IS DISTINCT FROM OLD.doc_date
       OR NEW.due_date IS DISTINCT FROM OLD.due_date
       OR NEW.payment_terms_days IS DISTINCT FROM OLD.payment_terms_days
       OR NEW.currency IS DISTINCT FROM OLD.currency
       OR NEW.narration_en IS DISTINCT FROM OLD.narration_en
       OR NEW.narration_bn IS DISTINCT FROM OLD.narration_bn
       OR NEW.credit_reason IS DISTINCT FROM OLD.credit_reason
       OR NEW.attachment_reference IS DISTINCT FROM OLD.attachment_reference
       OR NEW.subtotal_poisha IS DISTINCT FROM OLD.subtotal_poisha
       OR NEW.discount_poisha IS DISTINCT FROM OLD.discount_poisha
       OR NEW.vat_poisha IS DISTINCT FROM OLD.vat_poisha
       OR NEW.total_sd_poisha IS DISTINCT FROM OLD.total_sd_poisha
       OR NEW.gross_poisha IS DISTINCT FROM OLD.gross_poisha
       OR NEW.tax_pack_version IS DISTINCT FROM OLD.tax_pack_version
       OR NEW.tax_decision_state IS DISTINCT FROM OLD.tax_decision_state
       OR NEW.tax_snapshot_json IS DISTINCT FROM OLD.tax_snapshot_json
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
       OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
       OR NEW.posted_at IS DISTINCT FROM OLD.posted_at
       OR NEW.posted_by IS DISTINCT FROM OLD.posted_by
       OR NEW.posting_idempotency_key IS DISTINCT FROM OLD.posting_idempotency_key
       OR NEW.create_idempotency_key IS DISTINCT FROM OLD.create_idempotency_key
       OR (
         NEW.status = 'POSTED'
         AND (
           NEW.reversal_journal_id IS DISTINCT FROM OLD.reversal_journal_id
           OR NEW.reversed_at IS DISTINCT FROM OLD.reversed_at
           OR NEW.reversed_by IS DISTINCT FROM OLD.reversed_by
         )
       )
    THEN
      RAISE EXCEPTION 'posted sales document fields are immutable'
        USING ERRCODE = '55000';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION protect_purchase_document_row()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'posted purchase documents cannot be deleted'
        USING ERRCODE = '55000',
              HINT = 'Post a linked reversal instead of deleting financial history.';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status = 'REVERSED' THEN
    RAISE EXCEPTION 'a reversed purchase document is immutable'
      USING ERRCODE = '55000',
            HINT = 'Post a new correcting document instead of changing a reversed one.';
  END IF;

  IF OLD.status = 'DRAFT' AND NEW.status NOT IN ('DRAFT', 'POSTED') THEN
    RAISE EXCEPTION 'a draft purchase document may only be posted or remain a draft'
      USING ERRCODE = '55000';
  END IF;

  IF OLD.status = 'POSTED' THEN
    IF NEW.status NOT IN ('POSTED', 'REVERSED') THEN
      RAISE EXCEPTION 'a posted purchase document may only transition to REVERSED'
        USING ERRCODE = '55000';
    END IF;
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
       OR NEW.doc_type IS DISTINCT FROM OLD.doc_type
       OR NEW.document_no IS DISTINCT FROM OLD.document_no
       OR NEW.supplier_invoice_no IS DISTINCT FROM OLD.supplier_invoice_no
       OR NEW.supplier_invoice_date IS DISTINCT FROM OLD.supplier_invoice_date
       OR NEW.supplier_mushak63_serial IS DISTINCT FROM OLD.supplier_mushak63_serial
       OR NEW.supplier_mushak63_date IS DISTINCT FROM OLD.supplier_mushak63_date
       OR NEW.reverse_charge_challan_reference IS DISTINCT FROM OLD.reverse_charge_challan_reference
       OR NEW.attachment_reference IS DISTINCT FROM OLD.attachment_reference
       OR NEW.party_id IS DISTINCT FROM OLD.party_id
       OR NEW.doc_date IS DISTINCT FROM OLD.doc_date
       OR NEW.due_date IS DISTINCT FROM OLD.due_date
       OR NEW.payment_terms_days IS DISTINCT FROM OLD.payment_terms_days
       OR NEW.currency IS DISTINCT FROM OLD.currency
       OR NEW.narration_en IS DISTINCT FROM OLD.narration_en
       OR NEW.narration_bn IS DISTINCT FROM OLD.narration_bn
       OR NEW.payment_method IS DISTINCT FROM OLD.payment_method
       OR NEW.supplier_bin IS DISTINCT FROM OLD.supplier_bin
       OR NEW.supplier_tin IS DISTINCT FROM OLD.supplier_tin
       OR NEW.supplier_tin_missing IS DISTINCT FROM OLD.supplier_tin_missing
       OR NEW.vds_applicable IS DISTINCT FROM OLD.vds_applicable
       OR NEW.tds_nature IS DISTINCT FROM OLD.tds_nature
       OR NEW.withholding_entity IS DISTINCT FROM OLD.withholding_entity
       OR NEW.subtotal_poisha IS DISTINCT FROM OLD.subtotal_poisha
       OR NEW.discount_poisha IS DISTINCT FROM OLD.discount_poisha
       OR NEW.vat_poisha IS DISTINCT FROM OLD.vat_poisha
       OR NEW.supplier_vat_poisha IS DISTINCT FROM OLD.supplier_vat_poisha
       OR NEW.reverse_charge_vat_poisha IS DISTINCT FROM OLD.reverse_charge_vat_poisha
       OR NEW.vat_claimable_poisha IS DISTINCT FROM OLD.vat_claimable_poisha
       OR NEW.vat_disallowed_poisha IS DISTINCT FROM OLD.vat_disallowed_poisha
       OR NEW.cost_poisha IS DISTINCT FROM OLD.cost_poisha
       OR NEW.gross_poisha IS DISTINCT FROM OLD.gross_poisha
       OR NEW.vds_poisha IS DISTINCT FROM OLD.vds_poisha
       OR NEW.tds_poisha IS DISTINCT FROM OLD.tds_poisha
       OR NEW.net_payable_poisha IS DISTINCT FROM OLD.net_payable_poisha
       OR NEW.tax_pack_version IS DISTINCT FROM OLD.tax_pack_version
       OR NEW.tax_decision_state IS DISTINCT FROM OLD.tax_decision_state
       OR NEW.tax_snapshot_json IS DISTINCT FROM OLD.tax_snapshot_json
       OR NEW.original_document_id IS DISTINCT FROM OLD.original_document_id
       OR NEW.mushak_68_number IS DISTINCT FROM OLD.mushak_68_number
       OR NEW.debit_reason IS DISTINCT FROM OLD.debit_reason
       OR NEW.po_id IS DISTINCT FROM OLD.po_id
       OR NEW.grn_id IS DISTINCT FROM OLD.grn_id
       OR NEW.custom_house_code IS DISTINCT FROM OLD.custom_house_code
       OR NEW.boe_number IS DISTINCT FROM OLD.boe_number
       OR NEW.boe_date IS DISTINCT FROM OLD.boe_date
       OR NEW.assessable_value_poisha IS DISTINCT FROM OLD.assessable_value_poisha
       OR NEW.cd_poisha IS DISTINCT FROM OLD.cd_poisha
       OR NEW.rd_poisha IS DISTINCT FROM OLD.rd_poisha
       OR NEW.sd_poisha IS DISTINCT FROM OLD.sd_poisha
       OR NEW.import_vat_poisha IS DISTINCT FROM OLD.import_vat_poisha
       OR NEW.ait_import_poisha IS DISTINCT FROM OLD.ait_import_poisha
       OR NEW.at_import_poisha IS DISTINCT FROM OLD.at_import_poisha
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
       OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
       OR NEW.posted_at IS DISTINCT FROM OLD.posted_at
       OR NEW.posted_by IS DISTINCT FROM OLD.posted_by
       OR NEW.posting_idempotency_key IS DISTINCT FROM OLD.posting_idempotency_key
       OR NEW.create_idempotency_key IS DISTINCT FROM OLD.create_idempotency_key
       OR (
         NEW.status = 'POSTED'
         AND (
           NEW.reversal_journal_id IS DISTINCT FROM OLD.reversal_journal_id
           OR NEW.reversed_at IS DISTINCT FROM OLD.reversed_at
           OR NEW.reversed_by IS DISTINCT FROM OLD.reversed_by
         )
       )
    THEN
      RAISE EXCEPTION 'posted purchase document fields are immutable'
        USING ERRCODE = '55000';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
