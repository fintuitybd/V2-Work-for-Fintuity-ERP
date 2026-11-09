-- Phase 23: Supplementary Duty (SD) on Sales & Mushak 6.5 Central-to-Branch Transfers

ALTER TABLE sales_document_lines
  ADD COLUMN IF NOT EXISTS sd_rate_bps integer NOT NULL DEFAULT 0 CHECK (sd_rate_bps >= 0 AND sd_rate_bps <= 50000),
  ADD COLUMN IF NOT EXISTS sd_poisha bigint NOT NULL DEFAULT 0 CHECK (sd_poisha >= 0);

ALTER TABLE sales_documents
  ADD COLUMN IF NOT EXISTS total_sd_poisha bigint NOT NULL DEFAULT 0 CHECK (total_sd_poisha >= 0);

CREATE TABLE IF NOT EXISTS inventory_branch_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  mushak65_serial text NOT NULL,
  transfer_date date NOT NULL,
  source_warehouse_id uuid NOT NULL,
  destination_warehouse_id uuid NOT NULL,
  vehicle_no text NULL,
  notes text NULL,
  total_value_poisha bigint NOT NULL CHECK (total_value_poisha >= 0),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, id),
  UNIQUE (company_id, mushak65_serial),
  CHECK (source_warehouse_id <> destination_warehouse_id),
  FOREIGN KEY (company_id, source_warehouse_id) REFERENCES warehouses(company_id, id),
  FOREIGN KEY (company_id, destination_warehouse_id) REFERENCES warehouses(company_id, id)
);
