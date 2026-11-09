# SUBAGENT E EXECUTION PROMPT — PDC & CHEQUES-IN-HAND SUBLEDGER, BACPS CLEARING & IMPREST PETTY CASH
**Assigned Remediation Items:** `REM-P3-01`, `REM-P3-02`, `REM-P3-03`  
**Target Models:** Gemini 3.8 Flash / DeepSeek v4.1 Flash  
**Exclusive Migration Numbers:** `0024_pdc_cheques_subledger`, `0025_imprest_petty_cash`  

---

## COPY-PASTE PROMPT FOR SUBAGENT E

```markdown
You are Subagent E working on the Fintuity Accounting Suite (`ledgervault`) repository.
Follow every instruction in this prompt literally.

### CRITICAL GUARDRAILS (READ FIRST — DO NOT VIOLATE)
1. **Why Bangladeshi B2B Commerce Needs Contingent PDC Accounting:**
   - When a customer hands over a 60-day Post-Dated Cheque (PDC) drawn on BRAC Bank or Islami Bank, cash has **NOT** entered the company's bank account (`1110`) yet!
   - Recording a PDC as an immediate debit to Bank (`1110`) overstates liquid cash and corrupts Bank Reconciliation (BRS).
   - Instead, receiving a PDC (`RECEIVED`) records the instrument in `pdc_instruments` and optionally posts to a Clearing / Cheques-in-Hand account (`1115`). When deposited via a BACPS batch slip (`DEPOSITED`) and cleared by Bangladesh Bank BACPS (`CLEARED`), it posts `DR Bank (1110) / CR Cheques-in-Hand (1115)` (or `CR AR (1210)`).
   - If the cheque bounces (`DISHONORED`), it automatically reverses the settlement, reinstates the customer's receivable balance (`DR AR 1210`), and logs the statutory **Negotiable Instruments Act 1881 Section 138** 30-day legal notice deadline!
2. **File Boundary:** Only create/edit `server/migrations/0024_*`, `server/migrations/0025_*`, `server/src/banking/pdcService.ts`, `server/src/banking/pettyCashService.ts`, `server/src/routes/banking.ts`, `src/banking/api.ts`, and `src/pages/banking/*`.

---

### TASK 1 (REM-P3-01 & REM-P3-03): CREATE MIGRATION `0024_pdc_cheques_subledger.up.sql` & `.down.sql`

#### 1.1 Create `server/migrations/0024_pdc_cheques_subledger.up.sql`
```sql
CREATE TABLE pdc_instruments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  branch_id uuid,
  direction text NOT NULL,
  cheque_number text NOT NULL,
  cheque_date date NOT NULL,
  received_or_issued_date date NOT NULL,
  drawer_bank_name text NOT NULL,
  drawer_branch_name text,
  routing_number text,
  party_id uuid NOT NULL,
  target_bank_account_id uuid NOT NULL,
  amount_poisha bigint NOT NULL,
  status text NOT NULL DEFAULT 'RECEIVED',
  bacps_batch_no text,
  deposited_date date,
  cleared_date date,
  dishonored_date date,
  dishonor_reason text,
  sec138_notice_deadline date,
  clearing_journal_id uuid,
  reversal_journal_id uuid,
  notes text,
  created_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pdc_instruments_company_unique UNIQUE (company_id, id),
  CONSTRAINT pdc_instruments_party_fk FOREIGN KEY (company_id, party_id)
    REFERENCES parties (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT pdc_instruments_bank_fk FOREIGN KEY (company_id, target_bank_account_id)
    REFERENCES bank_accounts (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT pdc_instruments_clearing_jrn_fk FOREIGN KEY (company_id, clearing_journal_id)
    REFERENCES journals (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT pdc_instruments_reversal_jrn_fk FOREIGN KEY (company_id, reversal_journal_id)
    REFERENCES journals (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT pdc_instruments_direction_check CHECK (direction IN ('INBOUND_AR', 'OUTBOUND_AP')),
  CONSTRAINT pdc_instruments_status_check CHECK (
    status IN ('RECEIVED', 'ISSUED', 'DEPOSITED', 'CLEARED', 'DISHONORED', 'CANCELLED')
  ),
  CONSTRAINT pdc_instruments_amount_positive CHECK (amount_poisha > 0)
);

CREATE INDEX pdc_instruments_company_maturity_idx
  ON pdc_instruments (company_id, status, cheque_date ASC);
```

#### 1.2 Create `server/migrations/0024_pdc_cheques_subledger.down.sql`
```sql
DROP TABLE IF EXISTS pdc_instruments;
```

---

### TASK 2 (REM-P3-01 & REM-P3-03): CREATE `server/src/banking/pdcService.ts`

Implement:
1. `listPdcInstruments(db, companyId, filters)`: Returns all cheques with maturity alerts (`DUE_TODAY`, `MATURING_7_DAYS`, `OVERDUE_DEPOSIT`, `SEC138_NOTICE_ACTIVE`).
2. `registerPdcInstrument(pool, input)`: Registers an inbound customer PDC (`INBOUND_AR`) or outbound supplier PDC (`OUTBOUND_AP`).
3. `generateBacpsDepositBatch(pool, { companyId, instrumentIds, depositDate, actorUserId })`: Transitions selected mature `RECEIVED` cheques to `DEPOSITED` and assigns a deterministic BACPS deposit slip reference (`BACPS-YYYYMMDD-XXXX`).
4. `clearPdcInstrument(pool, { companyId, instrumentId, clearedDate, actorUserId })`: Posts the atomic clearing journal (`DR Bank GL / CR AR 1210` for `INBOUND_AR`, or `DR AP 2110 / CR Bank GL` for `OUTBOUND_AP`) and sets `status = 'CLEARED'`.
5. `dishonorPdcInstrument(pool, { companyId, instrumentId, dishonoredDate, dishonorReason, actorUserId })`:
   - Marks `status = 'DISHONORED'`.
   - Computes statutory Section 138 notice deadline (`dishonoredDate + 30 calendar days` per Negotiable Instruments Act 1881 Section 138(b)).
   - If a clearing journal was previously posted, reverses it automatically so the customer receivable is reinstated.

---

### TASK 3 (REM-P3-02): IMPREST PETTY CASH WORKFLOW (`0025_imprest_petty_cash` & `pettyCashService.ts`)

#### 3.1 Create `server/migrations/0025_imprest_petty_cash.up.sql` & `.down.sql`
```sql
CREATE TABLE petty_cash_vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  branch_id uuid,
  petty_cash_bank_id uuid NOT NULL,
  voucher_number text NOT NULL,
  voucher_date date NOT NULL,
  payee_name text NOT NULL,
  expense_account_id uuid NOT NULL,
  amount_poisha bigint NOT NULL,
  narration_en text NOT NULL,
  status text NOT NULL DEFAULT 'POSTED',
  journal_id uuid NOT NULL,
  created_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT petty_cash_vouchers_company_unique UNIQUE (company_id, id),
  CONSTRAINT petty_cash_vouchers_number_unique UNIQUE (company_id, voucher_number),
  CONSTRAINT petty_cash_vouchers_bank_fk FOREIGN KEY (company_id, petty_cash_bank_id)
    REFERENCES bank_accounts (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT petty_cash_vouchers_expense_fk FOREIGN KEY (company_id, expense_account_id)
    REFERENCES accounts (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT petty_cash_vouchers_journal_fk FOREIGN KEY (company_id, journal_id)
    REFERENCES journals (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT petty_cash_vouchers_amount_check CHECK (
    amount_poisha > 0 AND amount_poisha <= 10000000
  )
);
```
*(Note: `amount_poisha <= 10000000` enforces the Bangladesh VAT Act Section 46(1)(cha) & ITA 2023 Section 55 statutory BDT 1,00,000 cash payment ceiling at the database level!)*

#### 3.2 Create `server/src/banking/pettyCashService.ts`
- Implement fast single-click petty cash disbursement (`DR Expense Account / CR 1130 Petty Cash Imprest`), physical denomination count reconciliation (`1000, 500, 200, 100, 50, 20, 10, 5, 2, 1` Taka notes/coins), and one-click Imprest Float Replenishment (`DR 1130 Petty Cash / CR 1110 Main Bank`).

---

### VERIFICATION COMMANDS FOR SUBAGENT E
Run:
1. `npm run typecheck`
2. `npm run lint`
3. `npx vitest run server/tests/unit/migrations.test.ts tests/banking-render-smoke.test.ts`
```
