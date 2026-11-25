-- Phase 34 (Card 06): Payroll eligibility & calendar-day proration (FIN-02 / FLOW-006),
-- effective-dated payroll tax rule versions, immutable approval payout snapshots (FLOW-003),
-- and per-channel actual-date settlement tracking (FIN-03 / FLOW-007).

-- 1. Payroll employee separation date
ALTER TABLE payroll_employees
  ADD COLUMN IF NOT EXISTS separation_date date;

ALTER TABLE payroll_employees DROP CONSTRAINT IF EXISTS payroll_emp_separation_date_check;
ALTER TABLE payroll_employees
  ADD CONSTRAINT payroll_emp_separation_date_check CHECK (
    separation_date IS NULL OR separation_date >= joining_date
  );

CREATE INDEX IF NOT EXISTS payroll_emp_company_dates_idx
  ON payroll_employees (company_id, joining_date, separation_date);

-- 2. Effective-dated payroll tax rule versions
CREATE TABLE IF NOT EXISTS payroll_tax_rule_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid REFERENCES companies (id) ON DELETE RESTRICT,
  version_code text NOT NULL,
  effective_from date NOT NULL,
  effective_to date,
  exemption_cap_poisha bigint NOT NULL,
  category_thresholds_json jsonb NOT NULL,
  slabs_json jsonb NOT NULL,
  statutory_reference text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payroll_tax_rules_dates_check CHECK (
    effective_to IS NULL OR effective_to >= effective_from
  ),
  CONSTRAINT payroll_tax_rules_cap_check CHECK (exemption_cap_poisha >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS payroll_tax_rules_global_code_uniq
  ON payroll_tax_rule_versions (version_code, effective_from)
  WHERE company_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS payroll_tax_rules_company_code_uniq
  ON payroll_tax_rule_versions (company_id, version_code, effective_from)
  WHERE company_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS payroll_tax_rules_effective_idx
  ON payroll_tax_rule_versions (company_id, effective_from DESC, effective_to);

INSERT INTO payroll_tax_rule_versions (
  company_id,
  version_code,
  effective_from,
  effective_to,
  exemption_cap_poisha,
  category_thresholds_json,
  slabs_json,
  statutory_reference
)
VALUES (
  NULL,
  'bd-ita-2023-fa-2024',
  '2024-07-01',
  NULL,
  45000000,
  '{
    "GENERAL": "35000000",
    "FEMALE_OR_SENIOR": "40000000",
    "DISABLED": "47500000",
    "THIRD_GENDER": "47500000",
    "FREEDOM_FIGHTER": "50000000"
  }'::jsonb,
  '[
    {"slabOrder":1,"minAnnualPoisha":"0","maxAnnualPoisha":"35000000","rateBps":0},
    {"slabOrder":2,"minAnnualPoisha":"35000000","maxAnnualPoisha":"45000000","rateBps":500},
    {"slabOrder":3,"minAnnualPoisha":"45000000","maxAnnualPoisha":"85000000","rateBps":1000},
    {"slabOrder":4,"minAnnualPoisha":"85000000","maxAnnualPoisha":"135000000","rateBps":1500},
    {"slabOrder":5,"minAnnualPoisha":"135000000","maxAnnualPoisha":"185000000","rateBps":2000},
    {"slabOrder":6,"minAnnualPoisha":"185000000","maxAnnualPoisha":"385000000","rateBps":2500},
    {"slabOrder":7,"minAnnualPoisha":"385000000","maxAnnualPoisha":null,"rateBps":3000}
  ]'::jsonb,
  'Income Tax Act 2023 s.86 / Finance Act 2024 Sixth Schedule'
)
ON CONFLICT (version_code, effective_from) WHERE company_id IS NULL DO NOTHING;

-- 3. Extend payroll_runs with tax rule version, proration policy, approval payout snapshot, and disbursement metadata
ALTER TABLE payroll_runs
  ADD COLUMN IF NOT EXISTS tax_rule_version text NOT NULL DEFAULT 'bd-ita-2023-fa-2024',
  ADD COLUMN IF NOT EXISTS tax_rule_snapshot_json jsonb,
  ADD COLUMN IF NOT EXISTS proration_policy text NOT NULL DEFAULT 'CALENDAR_DAYS',
  ADD COLUMN IF NOT EXISTS payout_snapshot_status text NOT NULL DEFAULT 'UNFROZEN',
  ADD COLUMN IF NOT EXISTS payout_snapshot_frozen_at timestamptz,
  ADD COLUMN IF NOT EXISTS payout_snapshot_hash text,
  ADD COLUMN IF NOT EXISTS historic_export_acknowledged_by uuid REFERENCES users (id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS historic_export_acknowledged_at timestamptz,
  ADD COLUMN IF NOT EXISTS historic_export_acknowledged_note text,
  ADD COLUMN IF NOT EXISTS disbursement_journal_id uuid,
  ADD COLUMN IF NOT EXISTS disbursed_at timestamptz,
  ADD COLUMN IF NOT EXISTS disbursed_by uuid REFERENCES users (id) ON DELETE RESTRICT;

UPDATE payroll_runs
   SET payout_snapshot_status = 'HISTORIC_UNKNOWN'
 WHERE status IN ('APPROVED', 'POSTED', 'DISBURSED')
   AND payout_snapshot_status = 'UNFROZEN'
   AND payout_snapshot_frozen_at IS NULL;

ALTER TABLE payroll_runs DROP CONSTRAINT IF EXISTS payroll_runs_disb_journal_fk;
ALTER TABLE payroll_runs
  ADD CONSTRAINT payroll_runs_disb_journal_fk FOREIGN KEY (company_id, disbursement_journal_id)
  REFERENCES journals (company_id, id) ON DELETE RESTRICT;

ALTER TABLE payroll_runs DROP CONSTRAINT IF EXISTS payroll_runs_proration_policy_check;
ALTER TABLE payroll_runs
  ADD CONSTRAINT payroll_runs_proration_policy_check CHECK (
    proration_policy IN ('CALENDAR_DAYS')
  );

ALTER TABLE payroll_runs DROP CONSTRAINT IF EXISTS payroll_runs_payout_snapshot_status_check;
ALTER TABLE payroll_runs
  ADD CONSTRAINT payroll_runs_payout_snapshot_status_check CHECK (
    payout_snapshot_status IN ('UNFROZEN', 'FROZEN', 'HISTORIC_UNKNOWN', 'HISTORIC_ACKNOWLEDGED')
  );

ALTER TABLE payroll_runs DROP CONSTRAINT IF EXISTS payroll_runs_payout_frozen_check;
ALTER TABLE payroll_runs
  ADD CONSTRAINT payroll_runs_payout_frozen_check CHECK (
    payout_snapshot_status <> 'FROZEN'
    OR (payout_snapshot_frozen_at IS NOT NULL AND payout_snapshot_hash IS NOT NULL)
  );

ALTER TABLE payroll_runs DROP CONSTRAINT IF EXISTS payroll_runs_historic_ack_check;
ALTER TABLE payroll_runs
  ADD CONSTRAINT payroll_runs_historic_ack_check CHECK (
    payout_snapshot_status <> 'HISTORIC_ACKNOWLEDGED'
    OR (
      historic_export_acknowledged_by IS NOT NULL
      AND historic_export_acknowledged_at IS NOT NULL
      AND historic_export_acknowledged_note IS NOT NULL
      AND btrim(historic_export_acknowledged_note) <> ''
    )
  );

-- 4. Extend payroll_run_lines with proration breakdown & immutable beneficiary snapshots
ALTER TABLE payroll_run_lines
  ADD COLUMN IF NOT EXISTS period_days integer NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS eligible_days integer NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS proration_basis text NOT NULL DEFAULT 'CALENDAR_DAYS',
  ADD COLUMN IF NOT EXISTS effective_start_date date,
  ADD COLUMN IF NOT EXISTS effective_end_date date,
  ADD COLUMN IF NOT EXISTS snapshot_employee_code text,
  ADD COLUMN IF NOT EXISTS snapshot_name_en text,
  ADD COLUMN IF NOT EXISTS snapshot_name_bn text,
  ADD COLUMN IF NOT EXISTS snapshot_worker_classification text,
  ADD COLUMN IF NOT EXISTS snapshot_branch_name_en text,
  ADD COLUMN IF NOT EXISTS snapshot_etin text,
  ADD COLUMN IF NOT EXISTS snapshot_payment_channel text,
  ADD COLUMN IF NOT EXISTS snapshot_bank_name text,
  ADD COLUMN IF NOT EXISTS snapshot_bank_account_number text,
  ADD COLUMN IF NOT EXISTS snapshot_bank_routing_number text,
  ADD COLUMN IF NOT EXISTS snapshot_mfs_number text,
  ADD COLUMN IF NOT EXISTS snapshot_status text NOT NULL DEFAULT 'DRAFT_LIVE',
  ADD COLUMN IF NOT EXISTS snapshot_frozen_at timestamptz;

UPDATE payroll_run_lines l
   SET period_days = GREATEST(1, (p.end_date - p.start_date + 1)),
       eligible_days = GREATEST(1, (p.end_date - p.start_date + 1)),
       effective_start_date = COALESCE(l.effective_start_date, p.start_date),
       effective_end_date = COALESCE(l.effective_end_date, p.end_date),
       snapshot_status = CASE
         WHEN r.status IN ('APPROVED', 'POSTED', 'DISBURSED') AND l.snapshot_frozen_at IS NULL
           THEN 'HISTORIC_UNKNOWN'
         ELSE l.snapshot_status
       END
  FROM payroll_runs r
  JOIN periods p ON p.company_id = r.company_id AND p.id = r.period_id
 WHERE l.company_id = r.company_id
   AND l.run_id = r.id;

ALTER TABLE payroll_run_lines DROP CONSTRAINT IF EXISTS payroll_run_lines_proration_days_check;
ALTER TABLE payroll_run_lines
  ADD CONSTRAINT payroll_run_lines_proration_days_check CHECK (
    period_days >= 1 AND eligible_days >= 0 AND eligible_days <= period_days
  );

ALTER TABLE payroll_run_lines DROP CONSTRAINT IF EXISTS payroll_run_lines_proration_basis_check;
ALTER TABLE payroll_run_lines
  ADD CONSTRAINT payroll_run_lines_proration_basis_check CHECK (
    proration_basis IN ('CALENDAR_DAYS')
  );

ALTER TABLE payroll_run_lines DROP CONSTRAINT IF EXISTS payroll_run_lines_snapshot_status_check;
ALTER TABLE payroll_run_lines
  ADD CONSTRAINT payroll_run_lines_snapshot_status_check CHECK (
    snapshot_status IN ('DRAFT_LIVE', 'FROZEN_AT_APPROVAL', 'HISTORIC_UNKNOWN')
  );

ALTER TABLE payroll_run_lines DROP CONSTRAINT IF EXISTS payroll_run_lines_frozen_snapshot_check;
ALTER TABLE payroll_run_lines
  ADD CONSTRAINT payroll_run_lines_frozen_snapshot_check CHECK (
    snapshot_status <> 'FROZEN_AT_APPROVAL'
    OR (
      snapshot_employee_code IS NOT NULL
      AND snapshot_name_en IS NOT NULL
      AND snapshot_payment_channel IS NOT NULL
      AND snapshot_frozen_at IS NOT NULL
    )
  );

CREATE OR REPLACE FUNCTION guard_payroll_run_line_snapshot_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.snapshot_status = 'FROZEN_AT_APPROVAL' THEN
    IF NEW.snapshot_status IS DISTINCT FROM OLD.snapshot_status
       OR NEW.snapshot_frozen_at IS DISTINCT FROM OLD.snapshot_frozen_at
       OR NEW.employee_id IS DISTINCT FROM OLD.employee_id
       OR NEW.period_days IS DISTINCT FROM OLD.period_days
       OR NEW.eligible_days IS DISTINCT FROM OLD.eligible_days
       OR NEW.proration_basis IS DISTINCT FROM OLD.proration_basis
       OR NEW.effective_start_date IS DISTINCT FROM OLD.effective_start_date
       OR NEW.effective_end_date IS DISTINCT FROM OLD.effective_end_date
       OR NEW.basic_poisha IS DISTINCT FROM OLD.basic_poisha
       OR NEW.hra_poisha IS DISTINCT FROM OLD.hra_poisha
       OR NEW.medical_poisha IS DISTINCT FROM OLD.medical_poisha
       OR NEW.conveyance_poisha IS DISTINCT FROM OLD.conveyance_poisha
       OR NEW.ot_hours_scaled IS DISTINCT FROM OLD.ot_hours_scaled
       OR NEW.ot_amount_poisha IS DISTINCT FROM OLD.ot_amount_poisha
       OR NEW.festival_bonus_poisha IS DISTINCT FROM OLD.festival_bonus_poisha
       OR NEW.gross_pay_poisha IS DISTINCT FROM OLD.gross_pay_poisha
       OR NEW.pf_employee_poisha IS DISTINCT FROM OLD.pf_employee_poisha
       OR NEW.pf_employer_poisha IS DISTINCT FROM OLD.pf_employer_poisha
       OR NEW.gratuity_accrued_poisha IS DISTINCT FROM OLD.gratuity_accrued_poisha
       OR NEW.tds_poisha IS DISTINCT FROM OLD.tds_poisha
       OR NEW.net_pay_poisha IS DISTINCT FROM OLD.net_pay_poisha
       OR NEW.snapshot_employee_code IS DISTINCT FROM OLD.snapshot_employee_code
       OR NEW.snapshot_name_en IS DISTINCT FROM OLD.snapshot_name_en
       OR NEW.snapshot_name_bn IS DISTINCT FROM OLD.snapshot_name_bn
       OR NEW.snapshot_worker_classification IS DISTINCT FROM OLD.snapshot_worker_classification
       OR NEW.snapshot_branch_name_en IS DISTINCT FROM OLD.snapshot_branch_name_en
       OR NEW.snapshot_etin IS DISTINCT FROM OLD.snapshot_etin
       OR NEW.snapshot_payment_channel IS DISTINCT FROM OLD.snapshot_payment_channel
       OR NEW.snapshot_bank_name IS DISTINCT FROM OLD.snapshot_bank_name
       OR NEW.snapshot_bank_account_number IS DISTINCT FROM OLD.snapshot_bank_account_number
       OR NEW.snapshot_bank_routing_number IS DISTINCT FROM OLD.snapshot_bank_routing_number
       OR NEW.snapshot_mfs_number IS DISTINCT FROM OLD.snapshot_mfs_number THEN
      RAISE EXCEPTION 'Cannot modify frozen payroll run line payout snapshot or pay amounts (line %)', OLD.id
        USING ERRCODE = '55000';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS payroll_run_lines_snapshot_immutability ON payroll_run_lines;
CREATE TRIGGER payroll_run_lines_snapshot_immutability
  BEFORE UPDATE ON payroll_run_lines
  FOR EACH ROW EXECUTE FUNCTION guard_payroll_run_line_snapshot_immutability();

CREATE OR REPLACE FUNCTION guard_payroll_run_line_posted_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_run_status text;
BEGIN
  SELECT status
    INTO v_run_status
    FROM payroll_runs
   WHERE company_id = OLD.company_id
     AND id = OLD.run_id;

  IF v_run_status IN ('POSTED', 'DISBURSED') THEN
    RAISE EXCEPTION 'Cannot delete payroll run lines from a % payroll run (line %)', v_run_status, OLD.id
      USING ERRCODE = '55000';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS payroll_run_lines_posted_delete_guard ON payroll_run_lines;
CREATE TRIGGER payroll_run_lines_posted_delete_guard
  BEFORE DELETE ON payroll_run_lines
  FOR EACH ROW EXECUTE FUNCTION guard_payroll_run_line_posted_delete();

-- 5. Per-channel payroll settlement tracking
CREATE TABLE IF NOT EXISTS payroll_disbursements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  run_id uuid NOT NULL,
  payment_channel text NOT NULL,
  bank_account_id uuid NOT NULL,
  gl_account_id uuid NOT NULL,
  journal_id uuid NOT NULL,
  settlement_date date NOT NULL,
  amount_poisha bigint NOT NULL,
  line_count integer NOT NULL,
  evidence_reference text,
  idempotency_key text,
  request_fingerprint text,
  disbursed_by uuid REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payroll_disb_company_unique UNIQUE (company_id, id),
  CONSTRAINT payroll_disb_run_fk FOREIGN KEY (company_id, run_id)
    REFERENCES payroll_runs (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT payroll_disb_bank_fk FOREIGN KEY (company_id, bank_account_id)
    REFERENCES bank_accounts (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT payroll_disb_gl_fk FOREIGN KEY (company_id, gl_account_id)
    REFERENCES accounts (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT payroll_disb_journal_fk FOREIGN KEY (company_id, journal_id)
    REFERENCES journals (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT payroll_disb_channel_check CHECK (
    payment_channel IN ('BANK', 'BKASH', 'NAGAD', 'CASH')
  ),
  CONSTRAINT payroll_disb_positive_check CHECK (
    amount_poisha > 0 AND line_count > 0
  ),
  CONSTRAINT payroll_disb_run_channel_uniq UNIQUE (company_id, run_id, payment_channel)
);

CREATE INDEX IF NOT EXISTS payroll_disb_company_run_idx
  ON payroll_disbursements (company_id, run_id);

CREATE INDEX IF NOT EXISTS payroll_disb_company_date_idx
  ON payroll_disbursements (company_id, settlement_date);

CREATE UNIQUE INDEX IF NOT EXISTS payroll_disb_company_run_idem_uniq
  ON payroll_disbursements (company_id, run_id, idempotency_key, payment_channel)
  WHERE idempotency_key IS NOT NULL;
