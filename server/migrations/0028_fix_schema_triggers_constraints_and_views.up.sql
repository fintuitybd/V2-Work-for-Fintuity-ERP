-- Phase 28: Fix Schema Triggers, Constraints, Views, and Missing Columns
-- Atomically repairs journal hash-chain trigger, journal/document/receipt/suspense immutability
-- triggers, company_settings check, sales SD & series checks, IMPORT_BOE line cost check,
-- AR/AP open-items views excluding REVERSED advances, and payroll_runs.created_by.

-- 1. Fix compute_journal_entry_hash() & trg_journals_compute_hash
CREATE OR REPLACE FUNCTION compute_journal_entry_hash()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_should_hash boolean := false;
  v_total_debit bigint;
  v_total_credit bigint;
  v_prev_hash text;
  v_payload text;
BEGIN
  IF NEW.status IN ('POSTED', 'REVERSED') AND NEW.entry_hash IS NULL THEN
    IF TG_OP = 'INSERT' THEN
      v_should_hash := true;
    ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
      v_should_hash := true;
    END IF;
  END IF;

  IF v_should_hash THEN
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
     ORDER BY j.posted_at DESC NULLS LAST, j.journal_number DESC NULLS LAST, j.id DESC
     LIMIT 1;

    v_prev_hash := COALESCE(v_prev_hash, repeat('0', 64));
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

-- 2. Harden protect_journal_rows() to also freeze prev_hash and entry_hash on POSTED -> REVERSED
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
       OR NEW.entry_hash IS DISTINCT FROM OLD.entry_hash THEN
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

-- 3. Expand company_settings_key_check to include company_tax_rate_schedule
ALTER TABLE company_settings DROP CONSTRAINT IF EXISTS company_settings_key_check;
ALTER TABLE company_settings
  ADD CONSTRAINT company_settings_key_check CHECK (
    key IN (
      'language',
      'approval_thresholds',
      'tax',
      'sales_tax_policy',
      'purchase_tax_policy',
      'company_tax_rate_schedule'
    )
  );

-- 4. Fix 0006 Sales CHECK constraints for Supplementary Duty (SD) and DEBIT_NOTE (M68)
ALTER TABLE sales_documents DROP CONSTRAINT IF EXISTS sales_documents_amounts_foot;
ALTER TABLE sales_documents
  ADD CONSTRAINT sales_documents_amounts_foot CHECK (
    gross_poisha = subtotal_poisha + vat_poisha + COALESCE(total_sd_poisha, 0)
  );

ALTER TABLE sales_document_lines DROP CONSTRAINT IF EXISTS sales_document_lines_amounts_foot;
ALTER TABLE sales_document_lines
  ADD CONSTRAINT sales_document_lines_amounts_foot CHECK (
    gross_poisha = line_base_poisha + vat_poisha + COALESCE(sd_poisha, 0)
  );

ALTER TABLE sales_documents DROP CONSTRAINT IF EXISTS sales_documents_series_check;
ALTER TABLE sales_documents
  ADD CONSTRAINT sales_documents_series_check CHECK (
    statutory_series IS NULL
    OR (doc_type = 'SALES_INVOICE' AND statutory_series = 'M63')
    OR (doc_type = 'CREDIT_NOTE' AND statutory_series = 'M67')
    OR (doc_type = 'DEBIT_NOTE' AND statutory_series = 'M68')
  );

-- 5. Relax purchase_document_lines_cost_foot for IMPORT_BOE via trigger enforcement
ALTER TABLE purchase_document_lines DROP CONSTRAINT IF EXISTS purchase_document_lines_cost_foot;

CREATE OR REPLACE FUNCTION protect_purchase_document_line_row()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  parent_status text;
  parent_doc_type text;
  target_company uuid;
  target_document uuid;
BEGIN
  target_company := CASE WHEN TG_OP = 'DELETE' THEN OLD.company_id ELSE NEW.company_id END;
  target_document := CASE WHEN TG_OP = 'DELETE' THEN OLD.document_id ELSE NEW.document_id END;
  SELECT status, doc_type INTO parent_status, parent_doc_type
    FROM purchase_documents
   WHERE company_id = target_company AND id = target_document;
  IF parent_status IS NULL THEN
    RAISE EXCEPTION 'purchase document line has no parent document' USING ERRCODE = '23503';
  END IF;
  IF parent_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'purchase document lines are immutable after posting'
      USING ERRCODE = '55000',
            HINT = 'Post a linked reversal instead.';
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    IF parent_doc_type <> 'IMPORT_BOE'
       AND NEW.cost_poisha <> NEW.line_base_poisha + NEW.vat_disallowed_poisha THEN
      RAISE EXCEPTION 'purchase document line cost must equal line_base_poisha + vat_disallowed_poisha'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

-- 6. Recreate sales_ar_open_items & purchase_ap_open_items excluding REVERSED advances
CREATE OR REPLACE VIEW sales_ar_open_items AS
SELECT d.company_id,
       d.id AS document_id,
       d.doc_type,
       d.document_no,
       d.statutory_serial,
       d.party_id,
       d.doc_date,
       d.due_date,
       d.gross_poisha,
       (COALESCE(a.allocated_poisha, 0) + COALESCE(caa.adv_allocated_poisha, 0))::bigint AS allocated_poisha,
       COALESCE(a.write_off_poisha, 0)::bigint AS write_off_poisha,
       COALESCE(c.credited_poisha, 0)::bigint AS credited_poisha,
       (d.gross_poisha - COALESCE(a.allocated_poisha, 0) - COALESCE(caa.adv_allocated_poisha, 0)
        - COALESCE(a.write_off_poisha, 0) - COALESCE(c.credited_poisha, 0))::bigint AS outstanding_poisha
  FROM sales_documents d
  LEFT JOIN (
    SELECT al.company_id, al.document_id,
           sum(al.amount_poisha) AS allocated_poisha,
           sum(al.write_off_poisha) AS write_off_poisha
      FROM sales_receipt_allocations al
      JOIN sales_receipts r ON r.company_id = al.company_id AND r.id = al.receipt_id
     WHERE r.status = 'POSTED'
     GROUP BY al.company_id, al.document_id
  ) a ON a.company_id = d.company_id AND a.document_id = d.id
  LEFT JOIN (
    SELECT caa_row.company_id, caa_row.document_id, sum(caa_row.amount_poisha) AS adv_allocated_poisha
      FROM customer_advance_allocations caa_row
      JOIN customer_advances ca ON ca.company_id = caa_row.company_id AND ca.id = caa_row.advance_id
     WHERE ca.status <> 'REVERSED'
     GROUP BY caa_row.company_id, caa_row.document_id
  ) caa ON caa.company_id = d.company_id AND caa.document_id = d.id
  LEFT JOIN (
    SELECT company_id, original_document_id, sum(gross_poisha) AS credited_poisha
      FROM sales_documents
     WHERE doc_type = 'CREDIT_NOTE' AND status = 'POSTED'
     GROUP BY company_id, original_document_id
  ) c ON c.company_id = d.company_id AND c.original_document_id = d.id
 WHERE d.doc_type = 'SALES_INVOICE' AND d.status = 'POSTED';

CREATE OR REPLACE VIEW purchase_ap_open_items AS
SELECT d.company_id,
       d.id AS document_id,
       d.doc_type,
       d.document_no,
       d.supplier_invoice_no,
       d.party_id,
       d.doc_date,
       d.due_date,
       d.gross_poisha,
       (COALESCE(a.allocated_poisha, 0) + COALESCE(saa.adv_allocated_poisha, 0) + COALESCE(dn.debited_poisha, 0))::bigint AS allocated_poisha,
       (d.gross_poisha - COALESCE(a.allocated_poisha, 0) - COALESCE(saa.adv_allocated_poisha, 0) - COALESCE(dn.debited_poisha, 0))::bigint AS outstanding_poisha
  FROM purchase_documents d
  LEFT JOIN (
    SELECT al.company_id, al.document_id, sum(al.amount_poisha) AS allocated_poisha
      FROM purchase_payment_allocations al
      JOIN purchase_payments p ON p.company_id = al.company_id AND p.id = al.payment_id
     WHERE p.status = 'POSTED'
     GROUP BY al.company_id, al.document_id
  ) a ON a.company_id = d.company_id AND a.document_id = d.id
  LEFT JOIN (
    SELECT saa_row.company_id, saa_row.document_id, sum(saa_row.amount_poisha) AS adv_allocated_poisha
      FROM supplier_advance_allocations saa_row
      JOIN supplier_advances sa ON sa.company_id = saa_row.company_id AND sa.id = saa_row.advance_id
     WHERE sa.status <> 'REVERSED'
     GROUP BY saa_row.company_id, saa_row.document_id
  ) saa ON saa.company_id = d.company_id AND saa.document_id = d.id
  LEFT JOIN (
    SELECT company_id, original_document_id, sum(gross_poisha) AS debited_poisha
      FROM purchase_documents
     WHERE doc_type = 'DEBIT_NOTE' AND status = 'POSTED'
     GROUP BY company_id, original_document_id
  ) dn ON dn.company_id = d.company_id AND dn.original_document_id = d.id
 WHERE d.status = 'POSTED' AND d.doc_type IN ('PURCHASE_BILL', 'EXPENSE_VOUCHER', 'IMPORT_BOE');

-- 7. Add missing created_by column on payroll_runs
ALTER TABLE payroll_runs
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES users (id) ON DELETE RESTRICT;

-- 8. Harden immutability triggers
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
    IF NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
       OR NEW.doc_type IS DISTINCT FROM OLD.doc_type
       OR NEW.document_no IS DISTINCT FROM OLD.document_no
       OR NEW.statutory_serial IS DISTINCT FROM OLD.statutory_serial
       OR NEW.statutory_series IS DISTINCT FROM OLD.statutory_series
       OR NEW.party_id IS DISTINCT FROM OLD.party_id
       OR NEW.original_document_id IS DISTINCT FROM OLD.original_document_id
       OR NEW.original_document_no IS DISTINCT FROM OLD.original_document_no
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
       OR NEW.posted_at IS DISTINCT FROM OLD.posted_at
       OR NEW.posted_by IS DISTINCT FROM OLD.posted_by
       OR NEW.posting_idempotency_key IS DISTINCT FROM OLD.posting_idempotency_key
       OR NEW.create_idempotency_key IS DISTINCT FROM OLD.create_idempotency_key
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
    IF NEW.company_id IS DISTINCT FROM OLD.company_id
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
       OR NEW.posted_at IS DISTINCT FROM OLD.posted_at
       OR NEW.posted_by IS DISTINCT FROM OLD.posted_by
       OR NEW.posting_idempotency_key IS DISTINCT FROM OLD.posting_idempotency_key
       OR NEW.create_idempotency_key IS DISTINCT FROM OLD.create_idempotency_key
    THEN
      RAISE EXCEPTION 'posted purchase document fields are immutable'
        USING ERRCODE = '55000';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION protect_sales_receipt_row()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'sales receipts cannot be deleted'
      USING ERRCODE = '55000';
  END IF;
  IF OLD.status = 'REVERSED' THEN
    RAISE EXCEPTION 'a reversed sales receipt is immutable' USING ERRCODE = '55000';
  END IF;
  IF OLD.status = 'POSTED' THEN
    IF NEW.status <> 'REVERSED' THEN
      RAISE EXCEPTION 'a posted sales receipt may only transition to REVERSED' USING ERRCODE = '55000';
    END IF;
    IF NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
       OR NEW.receipt_number IS DISTINCT FROM OLD.receipt_number
       OR NEW.receipt_date IS DISTINCT FROM OLD.receipt_date
       OR NEW.party_id IS DISTINCT FROM OLD.party_id
       OR NEW.bank_account_id IS DISTINCT FROM OLD.bank_account_id
       OR NEW.amount_poisha IS DISTINCT FROM OLD.amount_poisha
       OR NEW.write_off_poisha IS DISTINCT FROM OLD.write_off_poisha
       OR NEW.tds_deducted_poisha IS DISTINCT FROM OLD.tds_deducted_poisha
       OR NEW.vds_deducted_poisha IS DISTINCT FROM OLD.vds_deducted_poisha
       OR NEW.ait_certificate_no IS DISTINCT FROM OLD.ait_certificate_no
       OR NEW.ait_certificate_date IS DISTINCT FROM OLD.ait_certificate_date
       OR NEW.reference IS DISTINCT FROM OLD.reference
       OR NEW.attachment_reference IS DISTINCT FROM OLD.attachment_reference
       OR NEW.narration_en IS DISTINCT FROM OLD.narration_en
       OR NEW.narration_bn IS DISTINCT FROM OLD.narration_bn
       OR NEW.journal_id IS DISTINCT FROM OLD.journal_id
       OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
    THEN
      RAISE EXCEPTION 'posted sales receipt fields are immutable' USING ERRCODE = '55000';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION guard_suspense_resolution_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('POSTED', 'REJECTED') THEN
      RAISE EXCEPTION 'decided suspense resolutions are immutable'
        USING ERRCODE = '55000';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status IN ('POSTED', 'REJECTED') THEN
    RAISE EXCEPTION 'decided suspense resolutions are immutable'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS suspense_resolutions_guard ON suspense_resolutions;
CREATE TRIGGER suspense_resolutions_guard
  BEFORE UPDATE OR DELETE ON suspense_resolutions
  FOR EACH ROW EXECUTE FUNCTION guard_suspense_resolution_mutation();
