-- Phase 00 (Task 3): Payload-verified idempotency fingerprints across AR receipts,
-- AR receipt allocations, AP payments, AP payment approvals, and supplier advances.

ALTER TABLE sales_receipts
  ADD COLUMN IF NOT EXISTS write_off_account_id uuid,
  ADD COLUMN IF NOT EXISTS idempotency_request_hash text;

ALTER TABLE sales_receipts DROP CONSTRAINT IF EXISTS sales_receipts_write_off_account_fk;
ALTER TABLE sales_receipts
  ADD CONSTRAINT sales_receipts_write_off_account_fk
    FOREIGN KEY (company_id, write_off_account_id)
    REFERENCES accounts (company_id, id) ON DELETE RESTRICT;

ALTER TABLE sales_receipt_allocations
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS idempotency_request_hash text;

CREATE UNIQUE INDEX IF NOT EXISTS sales_receipt_allocations_company_idempotency_doc_unique
  ON sales_receipt_allocations (company_id, idempotency_key, document_id)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE purchase_payments
  ADD COLUMN IF NOT EXISTS idempotency_request_hash text;

ALTER TABLE purchase_payment_approval_requests
  ADD COLUMN IF NOT EXISTS idempotency_request_hash text;

ALTER TABLE supplier_advances
  ADD COLUMN IF NOT EXISTS idempotency_request_hash text;
