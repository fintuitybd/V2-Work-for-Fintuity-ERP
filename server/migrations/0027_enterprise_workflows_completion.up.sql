-- Phase 27: Enterprise Workflows Completion
-- Cost Centers & Budgets, Quote-to-Cash (Quotations, Proforma, Credit Limit Override, Customer Advances),
-- Procure-to-Pay (PO, GRN, 3-Way Match, Debit Note Mushak 6.8, Import BoE Landed Cost),
-- Mushak 6.5 Stock Movement Link, PDC Target Document Settlement, Fiscal Year Retained Earnings Close,
-- and Labour Act 2006 s.234 WPPF (80:10:10) & Gratuity Provisioning.

-- 1. Cost Centers & Account Budgets
CREATE TABLE IF NOT EXISTS cost_centers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  code text NOT NULL,
  name_en text NOT NULL,
  name_bn text,
  kind text NOT NULL DEFAULT 'COST_CENTER' CHECK (
    kind IN ('COST_CENTER', 'PROFIT_CENTER', 'PROJECT', 'DEPARTMENT')
  ),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cost_centers_company_id_unique UNIQUE (company_id, id),
  CONSTRAINT cost_centers_company_code_unique UNIQUE (company_id, code)
);

CREATE INDEX IF NOT EXISTS cost_centers_company_active_idx
  ON cost_centers (company_id, is_active, code);

ALTER TABLE journal_lines
  ADD COLUMN IF NOT EXISTS cost_center_id uuid REFERENCES cost_centers (id) ON DELETE RESTRICT;

CREATE TABLE IF NOT EXISTS account_budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  fiscal_year_id uuid NOT NULL REFERENCES fiscal_years (id) ON DELETE RESTRICT,
  period_id uuid REFERENCES periods (id) ON DELETE RESTRICT,
  account_id uuid NOT NULL REFERENCES accounts (id) ON DELETE RESTRICT,
  cost_center_id uuid REFERENCES cost_centers (id) ON DELETE RESTRICT,
  budget_poisha bigint NOT NULL DEFAULT 0,
  notes text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT account_budgets_company_id_unique UNIQUE (company_id, id)
);

CREATE INDEX IF NOT EXISTS account_budgets_lookup_idx
  ON account_budgets (company_id, fiscal_year_id, account_id);

-- 2. Expand Number Sequences, Document Sequences, and Journal Source Modules
ALTER TABLE number_sequences DROP CONSTRAINT IF EXISTS number_sequences_doc_type_check;
ALTER TABLE number_sequences
  ADD CONSTRAINT number_sequences_doc_type_check CHECK (
    doc_type IN (
      'SALES_INVOICE', 'CREDIT_NOTE', 'SALES_QUOTATION', 'PROFORMA_INVOICE', 'DEBIT_NOTE',
      'PURCHASE_BILL', 'EXPENSE_VOUCHER', 'IMPORT_BOE', 'PURCHASE_ORDER',
      'RECEIPT', 'PAYMENT', 'JOURNAL', 'DELIVERY_CHALLAN', 'GRN', 'TREASURY_CHALLAN',
      'TREASURY_CERTIFICATE', 'BANK_TRANSFER',
      'MUSHAK_63', 'MUSHAK_67', 'MUSHAK_68', 'CUSTOMER_ADVANCE', 'SUPPLIER_ADVANCE'
    )
  );

INSERT INTO number_sequences (company_id, fiscal_year_id, doc_type, prefix, next_value, pad)
SELECT fy.company_id, fy.id, 'MUSHAK_68', 'M68-', 1, 4
  FROM fiscal_years fy
ON CONFLICT (company_id, fiscal_year_id, doc_type) DO NOTHING;

INSERT INTO number_sequences (company_id, fiscal_year_id, doc_type, prefix, next_value, pad)
SELECT fy.company_id, fy.id, 'DEBIT_NOTE', 'DN-', 1, 4
  FROM fiscal_years fy
ON CONFLICT (company_id, fiscal_year_id, doc_type) DO NOTHING;

INSERT INTO number_sequences (company_id, fiscal_year_id, doc_type, prefix, next_value, pad)
SELECT fy.company_id, fy.id, 'IMPORT_BOE', 'BOE-', 1, 4
  FROM fiscal_years fy
ON CONFLICT (company_id, fiscal_year_id, doc_type) DO NOTHING;

INSERT INTO number_sequences (company_id, fiscal_year_id, doc_type, prefix, next_value, pad)
SELECT fy.company_id, fy.id, 'SALES_QUOTATION', 'QTN-', 1, 4
  FROM fiscal_years fy
ON CONFLICT (company_id, fiscal_year_id, doc_type) DO NOTHING;

INSERT INTO number_sequences (company_id, fiscal_year_id, doc_type, prefix, next_value, pad)
SELECT fy.company_id, fy.id, 'PROFORMA_INVOICE', 'PI-', 1, 4
  FROM fiscal_years fy
ON CONFLICT (company_id, fiscal_year_id, doc_type) DO NOTHING;

INSERT INTO number_sequences (company_id, fiscal_year_id, doc_type, prefix, next_value, pad)
SELECT fy.company_id, fy.id, 'PURCHASE_ORDER', 'PO-', 1, 4
  FROM fiscal_years fy
ON CONFLICT (company_id, fiscal_year_id, doc_type) DO NOTHING;

ALTER TABLE document_sequences DROP CONSTRAINT IF EXISTS doc_seq_type_check;
ALTER TABLE document_sequences
  ADD CONSTRAINT doc_seq_type_check CHECK (
    doc_type IN (
      'MUSHAK_6_3', 'MUSHAK_6_5', 'MUSHAK_6_6', 'MUSHAK_6_7', 'MUSHAK_6_8', 'MUSHAK_68',
      'MUSHAK_4_3', 'CHALLAN', 'TDS_CERTIFICATE'
    )
  );

ALTER TABLE journals DROP CONSTRAINT IF EXISTS journals_source_module_check;
ALTER TABLE journals
  ADD CONSTRAINT journals_source_module_check CHECK (
    source_module IN (
      'SALES', 'PURCHASES', 'BANK_MFS', 'PAYROLL_LITE', 'PAYROLL', 'MANUAL_JOURNAL', 'IFRS_ADJUSTMENT',
      'MASS_IMPORT', 'REVERSAL', 'OPENING_BALANCE', 'INVENTORY', 'MANUFACTURING', 'TREASURY',
      'BANK_RECONCILIATION', 'SUSPENSE', 'FIXED_ASSETS', 'PDC', 'PETTY_CASH', 'CLOSING', 'CLOSE', 'WPPF'
    )
  );

-- 3. Expand Sales Documents for Quotations, Proforma Invoices, Credit Limit Override, and Paid Amount
ALTER TABLE sales_documents
  ADD COLUMN IF NOT EXISTS converted_to_invoice_id uuid REFERENCES sales_documents (id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS credit_limit_override boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS credit_limit_override_reason text,
  ADD COLUMN IF NOT EXISTS paid_amount_poisha bigint NOT NULL DEFAULT 0;

ALTER TABLE sales_documents DROP CONSTRAINT IF EXISTS sales_documents_type_check;
ALTER TABLE sales_documents
  ADD CONSTRAINT sales_documents_type_check CHECK (
    doc_type IN ('SALES_QUOTATION', 'PROFORMA_INVOICE', 'SALES_INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE')
  );

ALTER TABLE sales_documents DROP CONSTRAINT IF EXISTS sales_documents_status_check;
ALTER TABLE sales_documents
  ADD CONSTRAINT sales_documents_status_check CHECK (
    status IN ('DRAFT', 'APPROVED', 'POSTED', 'REVERSED', 'CONVERTED')
  );

ALTER TABLE sales_documents DROP CONSTRAINT IF EXISTS sales_documents_type_links;
ALTER TABLE sales_documents
  ADD CONSTRAINT sales_documents_type_links CHECK (
    (doc_type IN ('SALES_INVOICE', 'SALES_QUOTATION', 'PROFORMA_INVOICE') AND original_document_id IS NULL AND credit_reason IS NULL)
    OR (
      doc_type IN ('CREDIT_NOTE', 'DEBIT_NOTE')
      AND original_document_id IS NOT NULL
      AND original_document_no IS NOT NULL
      AND credit_reason IS NOT NULL
      AND char_length(btrim(credit_reason)) BETWEEN 3 AND 500
    )
  );

ALTER TABLE sales_documents DROP CONSTRAINT IF EXISTS sales_documents_draft_fields;
ALTER TABLE sales_documents
  ADD CONSTRAINT sales_documents_draft_fields CHECK (
    status IN ('POSTED', 'REVERSED', 'CONVERTED')
    OR doc_type IN ('SALES_QUOTATION', 'PROFORMA_INVOICE')
    OR (document_no IS NULL AND statutory_serial IS NULL AND statutory_series IS NULL)
  );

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

-- 4. Customer Advances & Invoice Knock-Off Allocations
CREATE TABLE IF NOT EXISTS customer_advances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  branch_id uuid,
  advance_number text NOT NULL,
  advance_date date NOT NULL,
  party_id uuid NOT NULL,
  bank_account_id uuid NOT NULL,
  advance_account_id uuid NOT NULL,
  gross_amount_poisha bigint NOT NULL,
  ait_deducted_poisha bigint NOT NULL DEFAULT 0,
  vds_withheld_poisha bigint NOT NULL DEFAULT 0,
  cash_received_poisha bigint NOT NULL,
  allocated_poisha bigint NOT NULL DEFAULT 0,
  reference text,
  narration_en text NOT NULL,
  narration_bn text,
  status text NOT NULL DEFAULT 'OPEN',
  journal_id uuid,
  idempotency_key text NOT NULL,
  created_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_advances_company_id_unique UNIQUE (company_id, id),
  CONSTRAINT customer_advances_number_unique UNIQUE (company_id, advance_number),
  CONSTRAINT customer_advances_idempotency_unique UNIQUE (company_id, idempotency_key),
  CONSTRAINT customer_advances_party_fk FOREIGN KEY (company_id, party_id)
    REFERENCES parties (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT customer_advances_bank_fk FOREIGN KEY (company_id, bank_account_id)
    REFERENCES bank_accounts (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT customer_advances_account_fk FOREIGN KEY (company_id, advance_account_id)
    REFERENCES accounts (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT customer_advances_status_check CHECK (status IN ('OPEN', 'FULLY_APPLIED', 'REVERSED')),
  CONSTRAINT customer_advances_amounts_check CHECK (
    gross_amount_poisha > 0
    AND ait_deducted_poisha >= 0
    AND vds_withheld_poisha >= 0
    AND cash_received_poisha > 0
    AND gross_amount_poisha = cash_received_poisha + ait_deducted_poisha + vds_withheld_poisha
    AND allocated_poisha >= 0
    AND allocated_poisha <= gross_amount_poisha
  )
);

CREATE INDEX IF NOT EXISTS customer_advances_company_party_idx
  ON customer_advances (company_id, party_id, status, advance_date DESC);

CREATE TRIGGER customer_advances_set_updated_at
  BEFORE UPDATE ON customer_advances
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS customer_advance_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  advance_id uuid NOT NULL,
  document_id uuid NOT NULL,
  allocation_date date NOT NULL,
  amount_poisha bigint NOT NULL,
  journal_id uuid,
  idempotency_key text NOT NULL,
  created_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_advance_allocations_company_id_unique UNIQUE (company_id, id),
  CONSTRAINT customer_advance_allocations_idempotency_unique UNIQUE (company_id, idempotency_key),
  CONSTRAINT customer_advance_allocations_advance_fk FOREIGN KEY (company_id, advance_id)
    REFERENCES customer_advances (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT customer_advance_allocations_doc_fk FOREIGN KEY (company_id, document_id)
    REFERENCES sales_documents (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT customer_advance_allocations_amount_positive CHECK (amount_poisha > 0)
);

CREATE INDEX IF NOT EXISTS customer_advance_allocations_doc_idx
  ON customer_advance_allocations (company_id, document_id);
CREATE INDEX IF NOT EXISTS customer_advance_allocations_advance_idx
  ON customer_advance_allocations (company_id, advance_id);

-- Update sales_ar_open_items view to include customer_advance_allocations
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
    SELECT company_id, document_id, sum(amount_poisha) AS adv_allocated_poisha
      FROM customer_advance_allocations
     GROUP BY company_id, document_id
  ) caa ON caa.company_id = d.company_id AND caa.document_id = d.id
  LEFT JOIN (
    SELECT company_id, original_document_id, sum(gross_poisha) AS credited_poisha
      FROM sales_documents
     WHERE doc_type = 'CREDIT_NOTE' AND status = 'POSTED'
     GROUP BY company_id, original_document_id
  ) c ON c.company_id = d.company_id AND c.original_document_id = d.id
 WHERE d.doc_type = 'SALES_INVOICE' AND d.status = 'POSTED';

-- 5. Purchase Orders (PO) & Goods Received Notes (GRN)
CREATE TABLE IF NOT EXISTS purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  branch_id uuid,
  po_number text NOT NULL,
  po_date date NOT NULL,
  expected_delivery_date date,
  party_id uuid NOT NULL,
  currency text NOT NULL DEFAULT 'BDT',
  subtotal_poisha bigint NOT NULL DEFAULT 0,
  vat_poisha bigint NOT NULL DEFAULT 0,
  gross_poisha bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'OPEN' CHECK (
    status IN ('DRAFT', 'OPEN', 'PARTIALLY_RECEIVED', 'RECEIVED', 'BILLED', 'CLOSED', 'CANCELLED')
  ),
  notes text,
  created_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT purchase_orders_company_id_unique UNIQUE (company_id, id),
  CONSTRAINT purchase_orders_number_unique UNIQUE (company_id, po_number),
  CONSTRAINT purchase_orders_party_fk FOREIGN KEY (company_id, party_id)
    REFERENCES parties (company_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS purchase_orders_company_date_idx
  ON purchase_orders (company_id, po_date DESC);

CREATE TABLE IF NOT EXISTS purchase_order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  po_id uuid NOT NULL REFERENCES purchase_orders (id) ON DELETE CASCADE,
  line_no integer NOT NULL,
  item_id uuid,
  description_en text NOT NULL,
  quantity numeric(18,4) NOT NULL CHECK (quantity > 0),
  received_quantity numeric(18,4) NOT NULL DEFAULT 0 CHECK (received_quantity >= 0),
  billed_quantity numeric(18,4) NOT NULL DEFAULT 0 CHECK (billed_quantity >= 0),
  unit text NOT NULL DEFAULT 'PCS',
  unit_price_poisha bigint NOT NULL CHECK (unit_price_poisha >= 0),
  tax_rate_bps integer NOT NULL DEFAULT 1500,
  line_total_poisha bigint NOT NULL DEFAULT 0,
  warehouse_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT purchase_order_lines_company_id_unique UNIQUE (company_id, id)
);

CREATE INDEX IF NOT EXISTS purchase_order_lines_po_idx
  ON purchase_order_lines (company_id, po_id, line_no);

CREATE TABLE IF NOT EXISTS goods_received_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  branch_id uuid,
  grn_number text NOT NULL,
  grn_date date NOT NULL,
  po_id uuid REFERENCES purchase_orders (id) ON DELETE RESTRICT,
  party_id uuid NOT NULL,
  warehouse_id uuid NOT NULL,
  challan_no text,
  status text NOT NULL DEFAULT 'RECEIVED' CHECK (
    status IN ('DRAFT', 'RECEIVED', 'BILLED', 'CANCELLED')
  ),
  notes text,
  created_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT goods_received_notes_company_id_unique UNIQUE (company_id, id),
  CONSTRAINT goods_received_notes_number_unique UNIQUE (company_id, grn_number),
  CONSTRAINT goods_received_notes_party_fk FOREIGN KEY (company_id, party_id)
    REFERENCES parties (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT goods_received_notes_warehouse_fk FOREIGN KEY (company_id, warehouse_id)
    REFERENCES warehouses (company_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS goods_received_notes_company_date_idx
  ON goods_received_notes (company_id, grn_date DESC);

CREATE TABLE IF NOT EXISTS goods_received_note_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  grn_id uuid NOT NULL REFERENCES goods_received_notes (id) ON DELETE CASCADE,
  po_line_id uuid REFERENCES purchase_order_lines (id) ON DELETE RESTRICT,
  line_no integer NOT NULL,
  item_id uuid,
  description_en text NOT NULL,
  quantity_received numeric(18,4) NOT NULL CHECK (quantity_received > 0),
  quantity_accepted numeric(18,4) NOT NULL CHECK (quantity_accepted >= 0),
  unit text NOT NULL DEFAULT 'PCS',
  unit_cost_poisha bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT goods_received_note_lines_company_id_unique UNIQUE (company_id, id)
);

CREATE INDEX IF NOT EXISTS goods_received_note_lines_grn_idx
  ON goods_received_note_lines (company_id, grn_id, line_no);

-- 6. Expand Purchase Documents for DEBIT_NOTE (Mushak 6.8), IMPORT_BOE, and PO/GRN 3-Way Match
ALTER TABLE purchase_documents
  ADD COLUMN IF NOT EXISTS original_document_id uuid REFERENCES purchase_documents (id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS mushak_68_number text,
  ADD COLUMN IF NOT EXISTS debit_reason text,
  ADD COLUMN IF NOT EXISTS po_id uuid REFERENCES purchase_orders (id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS grn_id uuid REFERENCES goods_received_notes (id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS custom_house_code text,
  ADD COLUMN IF NOT EXISTS boe_number text,
  ADD COLUMN IF NOT EXISTS boe_date date,
  ADD COLUMN IF NOT EXISTS assessable_value_poisha bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cd_poisha bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rd_poisha bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sd_poisha bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS import_vat_poisha bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ait_import_poisha bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS at_import_poisha bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS paid_amount_poisha bigint NOT NULL DEFAULT 0;

ALTER TABLE purchase_documents DROP CONSTRAINT IF EXISTS purchase_documents_type_check;
ALTER TABLE purchase_documents
  ADD CONSTRAINT purchase_documents_type_check CHECK (
    doc_type IN ('PURCHASE_BILL', 'EXPENSE_VOUCHER', 'DEBIT_NOTE', 'IMPORT_BOE')
  );

ALTER TABLE purchase_documents DROP CONSTRAINT IF EXISTS purchase_documents_gross_foot;
ALTER TABLE purchase_documents
  ADD CONSTRAINT purchase_documents_gross_foot CHECK (
    doc_type = 'IMPORT_BOE' OR gross_poisha = subtotal_poisha + supplier_vat_poisha
  );

ALTER TABLE purchase_documents DROP CONSTRAINT IF EXISTS purchase_documents_vat_split;
ALTER TABLE purchase_documents
  ADD CONSTRAINT purchase_documents_vat_split CHECK (
    doc_type = 'IMPORT_BOE'
    OR (
      vat_poisha = supplier_vat_poisha + reverse_charge_vat_poisha
      AND vat_poisha = vat_claimable_poisha + vat_disallowed_poisha
    )
  );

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

-- Update purchase_ap_open_items view to account for supplier_advance_allocations and DEBIT_NOTE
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
    SELECT company_id, document_id, sum(amount_poisha) AS adv_allocated_poisha
      FROM supplier_advance_allocations
     GROUP BY company_id, document_id
  ) saa ON saa.company_id = d.company_id AND saa.document_id = d.id
  LEFT JOIN (
    SELECT company_id, original_document_id, sum(gross_poisha) AS debited_poisha
      FROM purchase_documents
     WHERE doc_type = 'DEBIT_NOTE' AND status = 'POSTED'
     GROUP BY company_id, original_document_id
  ) dn ON dn.company_id = d.company_id AND dn.original_document_id = d.id
 WHERE d.status = 'POSTED' AND d.doc_type IN ('PURCHASE_BILL', 'EXPENSE_VOUCHER', 'IMPORT_BOE');

-- 7. Stock Movements Batch/Expiry & Mushak 6.5 Branch Transfer Stock Link
ALTER TABLE stock_movements
  ADD COLUMN IF NOT EXISTS batch_no text,
  ADD COLUMN IF NOT EXISTS expiry_date date;

ALTER TABLE inventory_branch_transfers
  ADD COLUMN IF NOT EXISTS command_id uuid,
  ADD COLUMN IF NOT EXISTS journal_id uuid REFERENCES journals (id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS lines_json jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 8. PDC Cheque Instruments Target Document Settlement Links
ALTER TABLE cheque_instruments
  ADD COLUMN IF NOT EXISTS target_document_id uuid,
  ADD COLUMN IF NOT EXISTS settlement_receipt_id uuid REFERENCES sales_receipts (id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS settlement_payment_id uuid REFERENCES purchase_payments (id) ON DELETE RESTRICT;

-- 9. Fiscal Years Retained Earnings Closing Metadata
ALTER TABLE fiscal_years
  ADD COLUMN IF NOT EXISTS closing_journal_id uuid REFERENCES journals (id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS closed_at timestamptz,
  ADD COLUMN IF NOT EXISTS closed_by uuid REFERENCES users (id) ON DELETE RESTRICT;

-- 10. Payroll WPPF (Labour Act 2006 s.234 80:10:10) & Gratuity Provision
ALTER TABLE payroll_run_lines
  ADD COLUMN IF NOT EXISTS gratuity_accrued_poisha bigint NOT NULL DEFAULT 0;

ALTER TABLE payroll_runs
  ADD COLUMN IF NOT EXISTS total_gratuity_poisha bigint NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS wppf_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  fiscal_year_id uuid NOT NULL REFERENCES fiscal_years (id) ON DELETE RESTRICT,
  net_profit_before_tax_poisha bigint NOT NULL CHECK (net_profit_before_tax_poisha >= 0),
  total_wppf_5pct_poisha bigint NOT NULL CHECK (total_wppf_5pct_poisha >= 0),
  participatory_fund_80pct_poisha bigint NOT NULL CHECK (participatory_fund_80pct_poisha >= 0),
  welfare_fund_10pct_poisha bigint NOT NULL CHECK (welfare_fund_10pct_poisha >= 0),
  govt_wwf_10pct_poisha bigint NOT NULL CHECK (govt_wwf_10pct_poisha >= 0),
  journal_id uuid REFERENCES journals (id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'POSTED' CHECK (status IN ('DRAFT', 'POSTED', 'REVERSED')),
  created_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT wppf_allocations_company_id_unique UNIQUE (company_id, id),
  CONSTRAINT wppf_allocations_company_fy_unique UNIQUE (company_id, fiscal_year_id),
  CONSTRAINT wppf_allocations_split_foot CHECK (
    total_wppf_5pct_poisha = participatory_fund_80pct_poisha + welfare_fund_10pct_poisha + govt_wwf_10pct_poisha
  )
);

CREATE INDEX IF NOT EXISTS wppf_allocations_company_fy_idx
  ON wppf_allocations (company_id, fiscal_year_id);
