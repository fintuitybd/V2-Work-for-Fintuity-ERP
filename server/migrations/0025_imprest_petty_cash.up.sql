-- Phase 25: Imprest Petty Cash Float & Income Tax Act 2023 s.30(m) Cash Cap Guard

CREATE TABLE petty_cash_funds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  branch_id uuid NULL,
  name_en text NOT NULL,
  custodian_user_id uuid NOT NULL REFERENCES users(id),
  gl_account_id uuid NOT NULL,
  imprest_limit_poisha bigint NOT NULL CHECK (imprest_limit_poisha > 0),
  max_voucher_poisha bigint NOT NULL DEFAULT 5000000 CHECK (max_voucher_poisha > 0 AND max_voucher_poisha <= 10000000),
  current_balance_poisha bigint NOT NULL DEFAULT 0 CHECK (current_balance_poisha >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, id),
  FOREIGN KEY (company_id, branch_id) REFERENCES branches(company_id, id),
  FOREIGN KEY (company_id, gl_account_id) REFERENCES accounts(company_id, id)
);

CREATE TABLE petty_cash_vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  fund_id uuid NOT NULL,
  voucher_no text NOT NULL,
  voucher_date date NOT NULL,
  expense_account_id uuid NOT NULL,
  payee_name text NOT NULL,
  description_en text NOT NULL,
  amount_poisha bigint NOT NULL CHECK (amount_poisha > 0 AND amount_poisha <= 10000000),
  journal_id uuid NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, id),
  UNIQUE (company_id, voucher_no),
  FOREIGN KEY (company_id, fund_id) REFERENCES petty_cash_funds(company_id, id),
  FOREIGN KEY (company_id, expense_account_id) REFERENCES accounts(company_id, id),
  FOREIGN KEY (company_id, journal_id) REFERENCES journals(company_id, id)
);
