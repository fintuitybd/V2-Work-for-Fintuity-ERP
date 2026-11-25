-- Development/test rollback for Phase 33 (Card 05). Production is forward-only.

DROP TRIGGER IF EXISTS goods_received_note_lines_po_identity_guard ON goods_received_note_lines;
DROP FUNCTION IF EXISTS validate_grn_line_po_identity();

DROP INDEX IF EXISTS sales_receipt_allocations_company_doc_date_idx;
ALTER TABLE sales_receipt_allocations DROP COLUMN IF EXISTS allocation_date;

DROP INDEX IF EXISTS mfs_webhook_events_sales_receipt_uniq;
DROP INDEX IF EXISTS mfs_webhook_events_clearing_journal_uniq;
DROP INDEX IF EXISTS mfs_webhook_events_suspense_resolution_uniq;
DROP INDEX IF EXISTS mfs_webhook_events_suspense_line_uniq;
DROP INDEX IF EXISTS mfs_webhook_events_company_status_idx;

ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_alloc_text_length_check;
ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_maker_checker_distinct_check;
ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_allocated_from_suspense_check;
ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_pending_review_check;
ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_suspense_fields_check;
ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_settlement_status_check;

ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_pending_invoice_fk;
ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_pending_party_fk;
ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_suspense_resolution_fk;
ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_clearing_journal_fk;
ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_sales_receipt_fk;
ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_bank_account_fk;
ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_suspense_line_fk;
ALTER TABLE mfs_webhook_events DROP CONSTRAINT IF EXISTS mfs_webhook_events_suspense_account_fk;

ALTER TABLE mfs_webhook_events
  DROP COLUMN IF EXISTS allocation_review_note,
  DROP COLUMN IF EXISTS allocation_reviewed_at,
  DROP COLUMN IF EXISTS allocation_reviewed_by,
  DROP COLUMN IF EXISTS allocation_evidence_reference,
  DROP COLUMN IF EXISTS allocation_reason,
  DROP COLUMN IF EXISTS allocation_requested_at,
  DROP COLUMN IF EXISTS allocation_requested_by,
  DROP COLUMN IF EXISTS pending_allocation_date,
  DROP COLUMN IF EXISTS pending_allocations_json,
  DROP COLUMN IF EXISTS pending_invoice_id,
  DROP COLUMN IF EXISTS pending_party_id,
  DROP COLUMN IF EXISTS suspense_resolution_id,
  DROP COLUMN IF EXISTS clearing_journal_id,
  DROP COLUMN IF EXISTS sales_receipt_id,
  DROP COLUMN IF EXISTS bank_account_id,
  DROP COLUMN IF EXISTS suspense_journal_line_id,
  DROP COLUMN IF EXISTS suspense_account_id,
  DROP COLUMN IF EXISTS settlement_status;
