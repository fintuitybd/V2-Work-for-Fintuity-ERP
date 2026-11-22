-- Development/test rollback for Phase 34 (Card 06). Production is forward-only.

DROP TABLE IF EXISTS payroll_disbursements;

DROP TRIGGER IF EXISTS payroll_run_lines_posted_delete_guard ON payroll_run_lines;
DROP FUNCTION IF EXISTS guard_payroll_run_line_posted_delete();
DROP TRIGGER IF EXISTS payroll_run_lines_snapshot_immutability ON payroll_run_lines;
DROP FUNCTION IF EXISTS guard_payroll_run_line_snapshot_immutability();

ALTER TABLE payroll_run_lines DROP CONSTRAINT IF EXISTS payroll_run_lines_frozen_snapshot_check;
ALTER TABLE payroll_run_lines DROP CONSTRAINT IF EXISTS payroll_run_lines_snapshot_status_check;
ALTER TABLE payroll_run_lines DROP CONSTRAINT IF EXISTS payroll_run_lines_proration_basis_check;
ALTER TABLE payroll_run_lines DROP CONSTRAINT IF EXISTS payroll_run_lines_proration_days_check;

ALTER TABLE payroll_run_lines
  DROP COLUMN IF EXISTS snapshot_frozen_at,
  DROP COLUMN IF EXISTS snapshot_status,
  DROP COLUMN IF EXISTS snapshot_mfs_number,
  DROP COLUMN IF EXISTS snapshot_bank_routing_number,
  DROP COLUMN IF EXISTS snapshot_bank_account_number,
  DROP COLUMN IF EXISTS snapshot_bank_name,
  DROP COLUMN IF EXISTS snapshot_payment_channel,
  DROP COLUMN IF EXISTS snapshot_etin,
  DROP COLUMN IF EXISTS snapshot_branch_name_en,
  DROP COLUMN IF EXISTS snapshot_worker_classification,
  DROP COLUMN IF EXISTS snapshot_name_bn,
  DROP COLUMN IF EXISTS snapshot_name_en,
  DROP COLUMN IF EXISTS snapshot_employee_code,
  DROP COLUMN IF EXISTS effective_end_date,
  DROP COLUMN IF EXISTS effective_start_date,
  DROP COLUMN IF EXISTS proration_basis,
  DROP COLUMN IF EXISTS eligible_days,
  DROP COLUMN IF EXISTS period_days;

ALTER TABLE payroll_runs DROP CONSTRAINT IF EXISTS payroll_runs_historic_ack_check;
ALTER TABLE payroll_runs DROP CONSTRAINT IF EXISTS payroll_runs_payout_frozen_check;
ALTER TABLE payroll_runs DROP CONSTRAINT IF EXISTS payroll_runs_payout_snapshot_status_check;
ALTER TABLE payroll_runs DROP CONSTRAINT IF EXISTS payroll_runs_proration_policy_check;
ALTER TABLE payroll_runs DROP CONSTRAINT IF EXISTS payroll_runs_disb_journal_fk;

ALTER TABLE payroll_runs
  DROP COLUMN IF EXISTS disbursed_by,
  DROP COLUMN IF EXISTS disbursed_at,
  DROP COLUMN IF EXISTS disbursement_journal_id,
  DROP COLUMN IF EXISTS historic_export_acknowledged_note,
  DROP COLUMN IF EXISTS historic_export_acknowledged_at,
  DROP COLUMN IF EXISTS historic_export_acknowledged_by,
  DROP COLUMN IF EXISTS payout_snapshot_hash,
  DROP COLUMN IF EXISTS payout_snapshot_frozen_at,
  DROP COLUMN IF EXISTS payout_snapshot_status,
  DROP COLUMN IF EXISTS proration_policy,
  DROP COLUMN IF EXISTS tax_rule_snapshot_json,
  DROP COLUMN IF EXISTS tax_rule_version;

DROP TABLE IF EXISTS payroll_tax_rule_versions;

DROP INDEX IF EXISTS payroll_emp_company_dates_idx;
ALTER TABLE payroll_employees DROP CONSTRAINT IF EXISTS payroll_emp_separation_date_check;
ALTER TABLE payroll_employees DROP COLUMN IF EXISTS separation_date;
