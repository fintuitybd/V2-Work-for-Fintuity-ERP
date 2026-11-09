ALTER TABLE sales_receipts
  DROP CONSTRAINT IF EXISTS sales_receipts_allocated_match;

ALTER TABLE sales_receipts
  DROP CONSTRAINT IF EXISTS sales_receipts_amount_positive;

ALTER TABLE sales_receipts
  DROP COLUMN IF EXISTS ait_certificate_date,
  DROP COLUMN IF EXISTS ait_certificate_no,
  DROP COLUMN IF EXISTS vds_deducted_poisha,
  DROP COLUMN IF EXISTS tds_deducted_poisha;

ALTER TABLE sales_receipts
  ADD CONSTRAINT sales_receipts_amount_positive CHECK (amount_poisha > 0);

