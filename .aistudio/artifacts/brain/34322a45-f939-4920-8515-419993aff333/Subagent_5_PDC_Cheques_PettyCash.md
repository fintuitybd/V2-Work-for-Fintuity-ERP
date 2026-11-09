# ANTIGRAVITY SUBAGENT 5 — POST-DATED CHEQUES (PDC), BACPS CLEARING & IMPREST PETTY CASH
**Target Model:** `Gemini 3.8 Flash` / `DeepSeek v4.1 Flash` on Antigravity  
**Assigned Tasks:** `REM-P3-01` (PDC & Cheques-in-Hand Clearing Engine), `REM-P3-02` (Imprest Petty Cash Float & s.30(m) Cash Cap), `REM-P3-03` (BACPS Deposit Slip & NI Act s.138 Dishonor Automation)  
**Exclusive Migrations Owned:** `0024_pdc_cheques_subledger.up.sql` / `.down.sql` and `0025_imprest_petty_cash.up.sql` / `.down.sql`

---

## 1. COPY-PASTE SYSTEM PROMPT FOR ANTIGRAVITY SUBAGENT 5

```markdown
### ROLE & FLASH MODEL EXECUTION GUARDRAILS
You are Subagent 5 working on Fintuity Accounting Suite. You own the Bangladesh Commercial Banking, Post-Dated Cheque (PDC) Clearing, and Imprest Petty Cash workflows (`REM-P3-01`, `REM-P3-02`, `REM-P3-03`).

### STRICT FILE OWNERSHIP BOUNDARIES (DO NOT VIOLATE)
- **FILES YOU MAY CREATE OR EDIT:**
  1. `server/migrations/0024_pdc_cheques_subledger.up.sql` and `server/migrations/0024_pdc_cheques_subledger.down.sql`
  2. `server/migrations/0025_imprest_petty_cash.up.sql` and `server/migrations/0025_imprest_petty_cash.down.sql`
  3. `server/src/banking/pdcService.ts` (Create new service)
  4. `server/src/banking/pettyCashService.ts` (Create new service)
  5. `server/src/routes/banking.ts` (Add PDC & Petty Cash routes)
  6. `src/pages/banking/BankingPage.tsx` (Add PDC Vault & Petty Cash tabs using `--ql-*` classes only)
- **DO NOT TOUCH ANY OTHER FILES.**

### CRITICAL ANTI-HALLUCINATION RULES FOR GEMINI 3.8 FLASH
1. **Contingent Clearing Accounts (Never Hit Main Bank GL Prematurely):**
   - When a customer cheque is received (`INBOUND`), debit `1125 Cheques in Hand` (Clearing Asset) and credit `1110 Accounts Receivable`. Only when `status` transitions to `CLEARED` do you debit `1120 Bank Account` and credit `1125 Cheques in Hand`.
   - When a supplier post-dated cheque is issued (`OUTBOUND`), debit `2100 Accounts Payable` and credit `2115 Post-Dated Cheques Issued` (Clearing Liability). Only when `CLEARED` do you debit `2115` and credit `1120 Bank Account`.
   - If a cheque transitions to `BOUNCED`, automatically reverse the original entry via `reverseJournalWithinTransaction` and record the dishonor reason for **Negotiable Instruments Act 1881 Section 138** statutory notice generation.
2. **Statutory Cash Limit (Income Tax Act 2023 s.30(m)):**
   - Reject any petty cash voucher exceeding the fund's `max_voucher_poisha` (default `5000000` poisha = BDT 50,000 for general expenses, hard ceiling `10000000` poisha = BDT 1,00,000) with `AppError(409, 'PETTY_CASH_STATUTORY_LIMIT_EXCEEDED', ...)`.
```

---

## 2. STEP-BY-STEP IMPLEMENTATION BLUEPRINT

### Task 5.1: Migration `0024_pdc_cheques_subledger.up.sql` (`REM-P3-01`, `REM-P3-03`)
Create `server/migrations/0024_pdc_cheques_subledger.up.sql`:
```sql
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
```

### Task 5.2: Migration `0025_imprest_petty_cash.up.sql` (`REM-P3-02`)
Create `server/migrations/0025_imprest_petty_cash.up.sql`:
```sql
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
```

### Task 5.3: Implement `pdcService.ts`, `pettyCashService.ts` & Banking Routes
1. In `server/src/banking/pdcService.ts`, implement:
   - `listChequeInstruments(pool, companyId)`
   - `createChequeInstrument(pool, input)`
   - `depositChequeBatchToBacps(pool, input)` (assigns `bacps_batch_no` and sets `status = 'DEPOSITED_IN_CLEARING'`)
   - `clearChequeInstrument(pool, input)` (posts clearing journal moving balance from `1125`/`2115` to main bank GL)
   - `bounceChequeInstrument(pool, input)` (reverses initial journal via `reverseJournalWithinTransaction`, restores AR/AP open balance, and returns NI Act 1881 s.138 statutory 30-day legal notice metadata).
2. In `server/src/banking/pettyCashService.ts`, implement `listPettyCashFunds`, `createPettyCashFund`, `replenishPettyCashFund`, and `postPettyCashVoucher` (enforcing `amountPoisha <= fund.max_voucher_poisha` and `amountPoisha <= fund.current_balance_poisha`).

---

## 3. SUBAGENT 5 VERIFICATION COMMANDS
```bash
npm run typecheck
npx vitest run tests/design-system-purity.test.ts
```
