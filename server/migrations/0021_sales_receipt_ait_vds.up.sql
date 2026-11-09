-- Phase 21: Customer AIT (TDS) & VDS Withholding Deducted at Source on Sales Receipts

ALTER TABLE sales_receipts
  ADD COLUMN IF NOT EXISTS tds_deducted_poisha bigint NOT NULL DEFAULT 0 CHECK (tds_deducted_poisha >= 0),
  ADD COLUMN IF NOT EXISTS vds_deducted_poisha bigint NOT NULL DEFAULT 0 CHECK (vds_deducted_poisha >= 0),
  ADD COLUMN IF NOT EXISTS ait_certificate_no text NULL,
  ADD COLUMN IF NOT EXISTS ait_certificate_date date NULL;

ALTER TABLE sales_receipts
  DROP CONSTRAINT IF EXISTS sales_receipts_allocated_match;

ALTER TABLE sales_receipts
  DROP CONSTRAINT IF EXISTS sales_receipts_amount_positive;

ALTER TABLE sales_receipts
  ADD CONSTRAINT sales_receipts_amount_positive CHECK (
    amount_poisha >= 0 AND (amount_poisha + tds_deducted_poisha + vds_deducted_poisha > 0)
  );

