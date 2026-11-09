DROP TABLE IF EXISTS inventory_branch_transfers;

ALTER TABLE sales_documents
  DROP COLUMN IF EXISTS total_sd_poisha;

ALTER TABLE sales_document_lines
  DROP COLUMN IF EXISTS sd_poisha,
  DROP COLUMN IF EXISTS sd_rate_bps;
