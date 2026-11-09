-- Phase 24: Post-Dated Cheques (PDC) & Cheques-in-Hand Clearing Subledger

CREATE TABLE cheque_instruments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('INBOUND', 'OUTBOUND')),
  cheque_number text NOT NULL,
  cheque_date date NOT NULL,
  issue_or_receipt_date date NOT NULL,
  bank_account_id uuid NOT NULL,
  clearing_account_id uuid NOT NULL,
  party_id uuid NOT NULL,
  amount_poisha bigint NOT NULL CHECK (amount_poisha > 0),
  drawer_bank_name text NOT NULL,
  drawer_branch_name text NULL,
  routing_number text NULL,
  bacps_batch_no text NULL,
  status text NOT NULL DEFAULT 'IN_HAND' CHECK (status IN (
    'IN_HAND', 'ISSUED_PENDING', 'DEPOSITED_IN_CLEARING', 'CLEARED', 'BOUNCED', 'CANCELLED'
  )),
  initial_journal_id uuid NOT NULL,
  clearing_journal_id uuid NULL,
  bounce_reversal_journal_id uuid NULL,
  bounced_at date NULL,
  bounce_reason text NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, id),
  FOREIGN KEY (company_id, bank_account_id) REFERENCES bank_accounts(company_id, id),
  FOREIGN KEY (company_id, clearing_account_id) REFERENCES accounts(company_id, id),
  FOREIGN KEY (company_id, party_id) REFERENCES parties(company_id, id),
  FOREIGN KEY (company_id, initial_journal_id) REFERENCES journals(company_id, id),
  FOREIGN KEY (company_id, clearing_journal_id) REFERENCES journals(company_id, id),
  FOREIGN KEY (company_id, bounce_reversal_journal_id) REFERENCES journals(company_id, id)
);

CREATE INDEX idx_cheque_instruments_company_status ON cheque_instruments(company_id, status, cheque_date);
