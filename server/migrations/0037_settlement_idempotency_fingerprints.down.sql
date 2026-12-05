-- Development/test rollback for migration 0037. Production is forward-only.

DROP INDEX IF EXISTS sales_receipt_allocations_company_idempotency_doc_unique;

ALTER TABLE supplier_advances
  DROP COLUMN IF EXISTS idempotency_request_hash;

ALTER TABLE purchase_payment_approval_requests
  DROP COLUMN IF EXISTS idempotency_request_hash;

ALTER TABLE purchase_payments
  DROP COLUMN IF EXISTS idempotency_request_hash;

ALTER TABLE sales_receipt_allocations
  DROP COLUMN IF EXISTS idempotency_request_hash,
  DROP COLUMN IF EXISTS idempotency_key;

ALTER TABLE sales_receipts
  DROP CONSTRAINT IF EXISTS sales_receipts_write_off_account_fk,
  DROP COLUMN IF EXISTS idempotency_request_hash,
  DROP COLUMN IF EXISTS write_off_account_id;
