-- Phase 18: IAS 16 & Income Tax Act 2023 Third Schedule Fixed Assets Subledger

ALTER TABLE journals
  DROP CONSTRAINT IF EXISTS journals_source_module_check;

ALTER TABLE journals
  ADD CONSTRAINT journals_source_module_check CHECK (
    source_module IN (
      'SALES', 'PURCHASES', 'BANK_MFS', 'PAYROLL_LITE', 'PAYROLL', 'MANUAL_JOURNAL', 'IFRS_ADJUSTMENT',
      'MASS_IMPORT', 'REVERSAL', 'OPENING_BALANCE', 'INVENTORY', 'MANUFACTURING', 'TREASURY',
      'BANK_RECONCILIATION', 'SUSPENSE', 'FIXED_ASSETS', 'PDC', 'PETTY_CASH'
    )
  );

CREATE TABLE fixed_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  branch_id uuid NULL,
  asset_code text NOT NULL,
  name_en text NOT NULL,
  name_bn text NULL,
  category text NOT NULL CHECK (category IN (
    'BUILDING',
    'PLANT_MACHINERY',
    'OFFICE_EQUIPMENT',
    'IT_EQUIPMENT',
    'FURNITURE',
    'VEHICLES',
    'COMPUTERS',
    'INTANGIBLE'
  )),
  acquisition_date date NOT NULL,
  cost_poisha bigint NOT NULL CHECK (cost_poisha > 0),
  salvage_value_poisha bigint NOT NULL DEFAULT 0 CHECK (salvage_value_poisha >= 0),
  useful_life_months integer NOT NULL CHECK (useful_life_months > 0 AND useful_life_months <= 1200),
  months_depreciated integer NOT NULL DEFAULT 0 CHECK (months_depreciated >= 0),
  depreciation_method text NOT NULL DEFAULT 'STRAIGHT_LINE' CHECK (depreciation_method IN (
    'STRAIGHT_LINE',
    'REDUCING_BALANCE',
    'WRITTEN_DOWN_VALUE'
  )),
  depreciation_rate_bps integer NOT NULL DEFAULT 1000 CHECK (depreciation_rate_bps >= 0 AND depreciation_rate_bps <= 10000),
  tax_third_schedule_rate_bps integer NOT NULL DEFAULT 1000 CHECK (tax_third_schedule_rate_bps >= 0 AND tax_third_schedule_rate_bps <= 10000),
  accumulated_depreciation_poisha bigint NOT NULL DEFAULT 0 CHECK (accumulated_depreciation_poisha >= 0),
  tax_wdv_poisha bigint NOT NULL CHECK (tax_wdv_poisha >= 0),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN (
    'ACTIVE',
    'DISPOSED',
    'WRITTEN_OFF',
    'FULLY_DEPRECIATED'
  )),
  asset_account_id uuid NOT NULL,
  accumulated_depr_account_id uuid NOT NULL,
  depr_expense_account_id uuid NOT NULL,
  disposed_at date NULL,
  disposal_proceeds_poisha bigint NULL,
  disposal_gain_loss_poisha bigint NULL,
  disposal_journal_id uuid NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, id),
  UNIQUE (company_id, asset_code),
  CHECK (salvage_value_poisha < cost_poisha),
  CHECK (accumulated_depreciation_poisha <= cost_poisha - salvage_value_poisha),
  FOREIGN KEY (company_id, branch_id) REFERENCES branches(company_id, id),
  FOREIGN KEY (company_id, asset_account_id) REFERENCES accounts(company_id, id),
  FOREIGN KEY (company_id, accumulated_depr_account_id) REFERENCES accounts(company_id, id),
  FOREIGN KEY (company_id, depr_expense_account_id) REFERENCES accounts(company_id, id),
  FOREIGN KEY (company_id, disposal_journal_id) REFERENCES journals(company_id, id)
);

CREATE TABLE fixed_asset_depreciation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  period_id uuid NOT NULL,
  posting_date date NOT NULL,
  asset_count integer NOT NULL CHECK (asset_count > 0),
  total_ifrs_depr_poisha bigint NOT NULL CHECK (total_ifrs_depr_poisha > 0),
  total_tax_depr_poisha bigint NOT NULL CHECK (total_tax_depr_poisha >= 0),
  temporary_difference_poisha bigint NOT NULL,
  journal_id uuid NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, id),
  UNIQUE (company_id, period_id),
  FOREIGN KEY (company_id, period_id) REFERENCES periods(company_id, id),
  FOREIGN KEY (company_id, journal_id) REFERENCES journals(company_id, id)
);

CREATE INDEX idx_fixed_assets_company_status ON fixed_assets(company_id, status);
