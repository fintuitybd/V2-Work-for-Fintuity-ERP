-- Phase 33 (Card 05): MFS suspense workflow (FLOW-002), GRN/PO item+unit identity (FLOW-004),
-- and dated AR receipt allocations (FLOW-005).

-- 1. Extend mfs_webhook_events for controlled suspense clearance & maker-checker allocation
ALTER TABLE mfs_webhook_events
  ADD COLUMN IF NOT EXISTS settlement_status text NOT NULL DEFAULT 'SUSPENSE_OPEN',
  ADD COLUMN IF NOT EXISTS suspense_account_id uuid,
  ADD COLUMN IF NOT EXISTS suspense_journal_line_id uuid,
  ADD COLUMN IF NOT EXISTS bank_account_id uuid,
  ADD COLUMN IF NOT EXISTS sales_receipt_id uuid,
  ADD COLUMN IF NOT EXISTS clearing_journal_id uuid,
  ADD COLUMN IF NOT EXISTS suspense_resolution_id uuid,
  ADD COLUMN IF NOT EXISTS pending_party_id uuid,
  ADD COLUMN IF NOT EXISTS pending_invoice_id uuid,
  ADD COLUMN IF NOT EXISTS pending_allocations_json jsonb,
  ADD COLUMN IF NOT EXISTS pending_allocation_date date,
  ADD COLUMN IF NOT EXISTS allocation_requested_by uuid REFERENCES users (id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS allocation_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS allocation_reason text,
  ADD COLUMN IF NOT EXISTS allocation_evidence_reference text,
  ADD COLUMN IF NOT EXISTS allocation_reviewed_by uuid REFERENCES users (id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS allocation_reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS allocation_review_note text;

UPDATE mfs_webhook_events
   SET settlement_status = CASE
         WHEN invoice_id IS NOT NULL THEN 'ALLOCATED'
         ELSE 'LEGACY_UNLINKED'
       END;

ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_suspense_account_fk;
ALTER TABLE mfs_webhook_events
  ADD CONSTRAINT mfs_webhook_events_suspense_account_fk FOREIGN KEY (company_id, suspense_account_id)
  REFERENCES accounts (company_id, id) ON DELETE RESTRICT;

ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_suspense_line_fk;
ALTER TABLE mfs_webhook_events
  ADD CONSTRAINT mfs_webhook_events_suspense_line_fk FOREIGN KEY (company_id, suspense_journal_line_id)
  REFERENCES journal_lines (company_id, id) ON DELETE RESTRICT;

ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_bank_account_fk;
ALTER TABLE mfs_webhook_events
  ADD CONSTRAINT mfs_webhook_events_bank_account_fk FOREIGN KEY (company_id, bank_account_id)
  REFERENCES bank_accounts (company_id, id) ON DELETE RESTRICT;

ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_sales_receipt_fk;
ALTER TABLE mfs_webhook_events
  ADD CONSTRAINT mfs_webhook_events_sales_receipt_fk FOREIGN KEY (company_id, sales_receipt_id)
  REFERENCES sales_receipts (company_id, id) ON DELETE RESTRICT;

ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_clearing_journal_fk;
ALTER TABLE mfs_webhook_events
  ADD CONSTRAINT mfs_webhook_events_clearing_journal_fk FOREIGN KEY (company_id, clearing_journal_id)
  REFERENCES journals (company_id, id) ON DELETE RESTRICT;

ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_suspense_resolution_fk;
ALTER TABLE mfs_webhook_events
  ADD CONSTRAINT mfs_webhook_events_suspense_resolution_fk FOREIGN KEY (company_id, suspense_resolution_id)
  REFERENCES suspense_resolutions (company_id, id) ON DELETE RESTRICT;

ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_pending_party_fk;
ALTER TABLE mfs_webhook_events
  ADD CONSTRAINT mfs_webhook_events_pending_party_fk FOREIGN KEY (company_id, pending_party_id)
  REFERENCES parties (company_id, id) ON DELETE RESTRICT;

ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_pending_invoice_fk;
ALTER TABLE mfs_webhook_events
  ADD CONSTRAINT mfs_webhook_events_pending_invoice_fk FOREIGN KEY (company_id, pending_invoice_id)
  REFERENCES sales_documents (company_id, id) ON DELETE RESTRICT;

ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_settlement_status_check;
ALTER TABLE mfs_webhook_events
  ADD CONSTRAINT mfs_webhook_events_settlement_status_check CHECK (
    settlement_status IN (
      'ALLOCATED',
      'SUSPENSE_OPEN',
      'ALLOCATION_PENDING_REVIEW',
      'ALLOCATED_FROM_SUSPENSE',
      'LEGACY_UNLINKED'
    )
  );

ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_suspense_fields_check;
ALTER TABLE mfs_webhook_events
  ADD CONSTRAINT mfs_webhook_events_suspense_fields_check CHECK (
    settlement_status NOT IN ('SUSPENSE_OPEN', 'ALLOCATION_PENDING_REVIEW', 'ALLOCATED_FROM_SUSPENSE')
    OR (
      suspense_account_id IS NOT NULL
      AND suspense_journal_line_id IS NOT NULL
      AND bank_account_id IS NOT NULL
    )
  );

ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_pending_review_check;
ALTER TABLE mfs_webhook_events
  ADD CONSTRAINT mfs_webhook_events_pending_review_check CHECK (
    settlement_status <> 'ALLOCATION_PENDING_REVIEW'
    OR (
      suspense_resolution_id IS NOT NULL
      AND pending_party_id IS NOT NULL
      AND pending_allocation_date IS NOT NULL
      AND allocation_requested_by IS NOT NULL
      AND allocation_requested_at IS NOT NULL
      AND allocation_reason IS NOT NULL
      AND char_length(btrim(allocation_reason)) BETWEEN 3 AND 500
      AND allocation_evidence_reference IS NOT NULL
      AND char_length(btrim(allocation_evidence_reference)) BETWEEN 3 AND 500
      AND clearing_journal_id IS NULL
      AND sales_receipt_id IS NULL
    )
  );

ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_allocated_from_suspense_check;
ALTER TABLE mfs_webhook_events
  ADD CONSTRAINT mfs_webhook_events_allocated_from_suspense_check CHECK (
    settlement_status <> 'ALLOCATED_FROM_SUSPENSE'
    OR (
      suspense_resolution_id IS NOT NULL
      AND clearing_journal_id IS NOT NULL
      AND sales_receipt_id IS NOT NULL
      AND allocation_requested_by IS NOT NULL
      AND allocation_requested_at IS NOT NULL
      AND allocation_reviewed_by IS NOT NULL
      AND allocation_reviewed_at IS NOT NULL
      AND allocation_review_note IS NOT NULL
      AND char_length(btrim(allocation_review_note)) BETWEEN 3 AND 500
      AND allocation_reviewed_by <> allocation_requested_by
    )
  );

ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_maker_checker_distinct_check;
ALTER TABLE mfs_webhook_events
  ADD CONSTRAINT mfs_webhook_events_maker_checker_distinct_check CHECK (
    allocation_reviewed_by IS NULL
    OR allocation_requested_by IS NULL
    OR allocation_reviewed_by <> allocation_requested_by
  );

ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_alloc_text_length_check;
ALTER TABLE mfs_webhook_events
  ADD CONSTRAINT mfs_webhook_events_alloc_text_length_check CHECK (
    (allocation_reason IS NULL OR char_length(btrim(allocation_reason)) BETWEEN 3 AND 500)
    AND (allocation_evidence_reference IS NULL OR char_length(btrim(allocation_evidence_reference)) BETWEEN 3 AND 500)
    AND (allocation_review_note IS NULL OR char_length(btrim(allocation_review_note)) BETWEEN 3 AND 500)
  );

CREATE INDEX IF NOT EXISTS mfs_webhook_events_company_status_idx
  ON mfs_webhook_events (company_id, settlement_status, processed_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS mfs_webhook_events_suspense_line_uniq
  ON mfs_webhook_events (company_id, suspense_journal_line_id)
  WHERE suspense_journal_line_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS mfs_webhook_events_suspense_resolution_uniq
  ON mfs_webhook_events (company_id, suspense_resolution_id)
  WHERE suspense_resolution_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS mfs_webhook_events_clearing_journal_uniq
  ON mfs_webhook_events (company_id, clearing_journal_id)
  WHERE clearing_journal_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS mfs_webhook_events_sales_receipt_uniq
  ON mfs_webhook_events (company_id, sales_receipt_id)
  WHERE sales_receipt_id IS NOT NULL;

-- 2. Add explicit allocation_date to sales_receipt_allocations (backfilled from receipt_date)
ALTER TABLE sales_receipt_allocations ADD COLUMN IF NOT EXISTS allocation_date date;

ALTER TABLE sales_receipt_allocations DISABLE TRIGGER sales_receipt_allocations_append_only;

UPDATE sales_receipt_allocations al
   SET allocation_date = r.receipt_date
  FROM sales_receipts r
 WHERE r.company_id = al.company_id
   AND r.id = al.receipt_id
   AND al.allocation_date IS NULL;

ALTER TABLE sales_receipt_allocations ENABLE TRIGGER sales_receipt_allocations_append_only;

ALTER TABLE sales_receipt_allocations ALTER COLUMN allocation_date SET NOT NULL;

CREATE INDEX IF NOT EXISTS sales_receipt_allocations_company_doc_date_idx
  ON sales_receipt_allocations (company_id, document_id, allocation_date);

-- 3. Enforce GRN line <-> PO line item and unit identity at the database boundary
CREATE OR REPLACE FUNCTION validate_grn_line_po_identity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_grn_po_id uuid;
  v_po_line record;
BEGIN
  SELECT g.po_id
    INTO v_grn_po_id
    FROM goods_received_notes g
   WHERE g.company_id = NEW.company_id
     AND g.id = NEW.grn_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'goods received note % not found for company %', NEW.grn_id, NEW.company_id
      USING ERRCODE = '23503';
  END IF;

  IF NEW.po_line_id IS NULL THEN
    IF v_grn_po_id IS NOT NULL THEN
      RAISE EXCEPTION 'GRN line must reference a matching PO line when parent GRN is linked to a purchase order'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF v_grn_po_id IS NULL THEN
    RAISE EXCEPTION 'GRN line cannot reference po_line_id when parent GRN has no purchase order'
      USING ERRCODE = '23514';
  END IF;

  SELECT pol.po_id, pol.item_id, pol.description_en, pol.unit
    INTO v_po_line
    FROM purchase_order_lines pol
   WHERE pol.company_id = NEW.company_id
     AND pol.id = NEW.po_line_id;

  IF NOT FOUND OR v_po_line.po_id <> v_grn_po_id THEN
    RAISE EXCEPTION 'GRN line po_line_id % does not belong to purchase order %', NEW.po_line_id, v_grn_po_id
      USING ERRCODE = '23514';
  END IF;

  IF v_po_line.item_id IS NOT NULL THEN
    IF NEW.item_id IS DISTINCT FROM v_po_line.item_id THEN
      RAISE EXCEPTION 'GRN line item_id (%) does not match PO line item_id (%)', NEW.item_id, v_po_line.item_id
        USING ERRCODE = '23514';
    END IF;
  ELSE
    IF lower(btrim(COALESCE(NEW.description_en, ''))) <> lower(btrim(COALESCE(v_po_line.description_en, ''))) THEN
      RAISE EXCEPTION 'GRN line description (%) does not match PO line description (%)', NEW.description_en, v_po_line.description_en
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF lower(btrim(COALESCE(NEW.unit, ''))) <> lower(btrim(COALESCE(v_po_line.unit, ''))) THEN
    RAISE EXCEPTION 'GRN line unit (%) does not match PO line unit (%)', NEW.unit, v_po_line.unit
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS goods_received_note_lines_po_identity_guard ON goods_received_note_lines;
CREATE TRIGGER goods_received_note_lines_po_identity_guard
  BEFORE INSERT OR UPDATE ON goods_received_note_lines
  FOR EACH ROW EXECUTE FUNCTION validate_grn_line_po_identity();
