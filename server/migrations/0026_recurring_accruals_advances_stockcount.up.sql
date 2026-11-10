-- Phase 16: Recurring Journals & Prepayment/Accrual Amortization, Supplier Advances & Bill Knock-Off,
-- and Physical Stock Count Reconciliation & Reorder Alerts.

-- 1. Recurring Journal Templates & Amortization Schedules
CREATE TABLE recurring_journal_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  branch_id uuid,
  template_code text NOT NULL,
  name_en text NOT NULL,
  name_bn text,
  schedule_kind text NOT NULL DEFAULT 'RECURRING_JOURNAL',
  frequency text NOT NULL DEFAULT 'MONTHLY',
  start_date date NOT NULL,
  end_date date,
  next_run_date date NOT NULL,
  total_occurrences integer NOT NULL DEFAULT 12,
  completed_occurrences integer NOT NULL DEFAULT 0,
  auto_reverse_next_period boolean NOT NULL DEFAULT false,
  total_amount_poisha bigint NOT NULL,
  installment_amount_poisha bigint NOT NULL,
  lines_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'ACTIVE',
  last_journal_id uuid,
  last_reversal_journal_id uuid,
  created_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT recurring_journal_templates_company_id_unique UNIQUE (company_id, id),
  CONSTRAINT recurring_journal_templates_code_unique UNIQUE (company_id, template_code),
  CONSTRAINT recurring_journal_templates_kind_check CHECK (
    schedule_kind IN ('RECURRING_JOURNAL', 'PREPAYMENT_AMORTIZATION', 'ACCRUAL_PROVISION', 'DEFERRED_REVENUE')
  ),
  CONSTRAINT recurring_journal_templates_frequency_check CHECK (
    frequency IN ('MONTHLY', 'QUARTERLY', 'ANNUAL')
  ),
  CONSTRAINT recurring_journal_templates_status_check CHECK (
    status IN ('ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED')
  ),
  CONSTRAINT recurring_journal_templates_total_positive CHECK (total_amount_poisha > 0),
  CONSTRAINT recurring_journal_templates_installment_positive CHECK (installment_amount_poisha > 0),
  CONSTRAINT recurring_journal_templates_occurrences_check CHECK (
    total_occurrences >= 1 AND completed_occurrences >= 0 AND completed_occurrences <= total_occurrences
  )
);

CREATE INDEX recurring_journal_templates_company_status_idx
  ON recurring_journal_templates (company_id, status, next_run_date);

CREATE TRIGGER recurring_journal_templates_set_updated_at
  BEFORE UPDATE ON recurring_journal_templates
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 2. Supplier Advances & Bill Knock-Off Allocations
CREATE TABLE supplier_advances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  branch_id uuid,
  advance_number text NOT NULL,
  advance_date date NOT NULL,
  party_id uuid NOT NULL,
  bank_account_id uuid NOT NULL,
  advance_account_id uuid NOT NULL,
  gross_amount_poisha bigint NOT NULL,
  tds_poisha bigint NOT NULL DEFAULT 0,
  cash_paid_poisha bigint NOT NULL,
  allocated_poisha bigint NOT NULL DEFAULT 0,
  tds_nature text NOT NULL DEFAULT 'NONE',
  reference text,
  narration_en text NOT NULL,
  narration_bn text,
  status text NOT NULL DEFAULT 'OPEN',
  journal_id uuid,
  idempotency_key text NOT NULL,
  created_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT supplier_advances_company_id_unique UNIQUE (company_id, id),
  CONSTRAINT supplier_advances_number_unique UNIQUE (company_id, advance_number),
  CONSTRAINT supplier_advances_idempotency_unique UNIQUE (company_id, idempotency_key),
  CONSTRAINT supplier_advances_party_fk FOREIGN KEY (company_id, party_id)
    REFERENCES parties (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT supplier_advances_bank_fk FOREIGN KEY (company_id, bank_account_id)
    REFERENCES bank_accounts (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT supplier_advances_account_fk FOREIGN KEY (company_id, advance_account_id)
    REFERENCES accounts (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT supplier_advances_status_check CHECK (status IN ('OPEN', 'FULLY_APPLIED', 'REVERSED')),
  CONSTRAINT supplier_advances_amounts_check CHECK (
    gross_amount_poisha > 0
    AND tds_poisha >= 0
    AND cash_paid_poisha > 0
    AND gross_amount_poisha = cash_paid_poisha + tds_poisha
    AND allocated_poisha >= 0
    AND allocated_poisha <= gross_amount_poisha
  )
);

CREATE INDEX supplier_advances_company_party_idx
  ON supplier_advances (company_id, party_id, status, advance_date DESC);

CREATE TRIGGER supplier_advances_set_updated_at
  BEFORE UPDATE ON supplier_advances
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE supplier_advance_allocations (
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
  CONSTRAINT supplier_advance_allocations_company_id_unique UNIQUE (company_id, id),
  CONSTRAINT supplier_advance_allocations_idempotency_unique UNIQUE (company_id, idempotency_key),
  CONSTRAINT supplier_advance_allocations_advance_fk FOREIGN KEY (company_id, advance_id)
    REFERENCES supplier_advances (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT supplier_advance_allocations_doc_fk FOREIGN KEY (company_id, document_id)
    REFERENCES purchase_documents (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT supplier_advance_allocations_amount_positive CHECK (amount_poisha > 0)
);

CREATE INDEX supplier_advance_allocations_doc_idx
  ON supplier_advance_allocations (company_id, document_id);
CREATE INDEX supplier_advance_allocations_advance_idx
  ON supplier_advance_allocations (company_id, advance_id);

-- 3. Inventory Reorder Threshold & Physical Stock Count Reconciliation
ALTER TABLE items
  ADD COLUMN IF NOT EXISTS reorder_level_qty numeric(18,4) NOT NULL DEFAULT 0;

CREATE TABLE stock_count_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  count_number text NOT NULL,
  count_date date NOT NULL,
  warehouse_id uuid NOT NULL,
  variance_account_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'POSTED',
  notes text,
  total_surplus_poisha bigint NOT NULL DEFAULT 0,
  total_shortage_poisha bigint NOT NULL DEFAULT 0,
  net_variance_poisha bigint NOT NULL DEFAULT 0,
  command_id uuid,
  idempotency_key text NOT NULL,
  created_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_count_sessions_company_id_unique UNIQUE (company_id, id),
  CONSTRAINT stock_count_sessions_number_unique UNIQUE (company_id, count_number),
  CONSTRAINT stock_count_sessions_idempotency_unique UNIQUE (company_id, idempotency_key),
  CONSTRAINT stock_count_sessions_warehouse_fk FOREIGN KEY (company_id, warehouse_id)
    REFERENCES warehouses (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT stock_count_sessions_variance_account_fk FOREIGN KEY (company_id, variance_account_id)
    REFERENCES accounts (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT stock_count_sessions_status_check CHECK (status IN ('DRAFT', 'POSTED', 'REVERSED'))
);

CREATE INDEX stock_count_sessions_company_date_idx
  ON stock_count_sessions (company_id, count_date DESC, created_at DESC);

CREATE TABLE stock_count_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  session_id uuid NOT NULL,
  line_no integer NOT NULL,
  item_id uuid NOT NULL,
  system_qty numeric(18,4) NOT NULL,
  counted_qty numeric(18,4) NOT NULL,
  variance_qty numeric(18,4) NOT NULL,
  unit_cost_poisha bigint NOT NULL,
  variance_value_poisha bigint NOT NULL,
  movement_id uuid,
  journal_id uuid,
  CONSTRAINT stock_count_lines_company_id_unique UNIQUE (company_id, id),
  CONSTRAINT stock_count_lines_session_fk FOREIGN KEY (company_id, session_id)
    REFERENCES stock_count_sessions (company_id, id) ON DELETE CASCADE,
  CONSTRAINT stock_count_lines_item_fk FOREIGN KEY (company_id, item_id)
    REFERENCES items (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT stock_count_lines_counted_non_negative CHECK (counted_qty >= 0)
);

CREATE INDEX stock_count_lines_session_idx
  ON stock_count_lines (company_id, session_id, line_no);
