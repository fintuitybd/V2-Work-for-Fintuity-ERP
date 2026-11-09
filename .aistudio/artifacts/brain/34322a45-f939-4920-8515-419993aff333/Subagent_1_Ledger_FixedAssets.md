# ANTIGRAVITY SUBAGENT 1 — GENERAL LEDGER CRYPTOGRAPHIC SEAL & FIXED ASSETS SUBLEDGER
**Target Model:** `Gemini 3.8 Flash` / `DeepSeek v4.1 Flash` on Antigravity  
**Assigned Tasks:** `REM-P0-02` (Fixed Assets IAS 16 & 3rd Schedule Subledger), `REM-P0-03` (DB-Enforced SHA-256 Ledger Hash Chain), `REM-P1-01` (Subledger Reversal Guard Test)  
**Exclusive Migrations Owned:** `0018_fixed_assets.up.sql` / `.down.sql` and `0019_ledger_hash_chain.up.sql` / `.down.sql`

---

## 1. COPY-PASTE SYSTEM PROMPT FOR ANTIGRAVITY SUBAGENT 1

```markdown
### ROLE & FLASH MODEL EXECUTION GUARDRAILS
You are Subagent 1 working on Fintuity Accounting Suite. You must implement `REM-P0-02` (Fixed Assets Subledger) and `REM-P0-03` (PostgreSQL SHA-256 Ledger Hash Chain) with zero regressions.

### STRICT FILE OWNERSHIP BOUNDARIES (DO NOT VIOLATE)
- **FILES YOU MAY CREATE OR EDIT:**
  1. `server/migrations/0018_fixed_assets.up.sql` and `server/migrations/0018_fixed_assets.down.sql`
  2. `server/migrations/0019_ledger_hash_chain.up.sql` and `server/migrations/0019_ledger_hash_chain.down.sql`
  3. `server/src/ledger/constants.ts` (Add `'FIXED_ASSETS'` to `JOURNAL_SOURCE_MODULES`)
  4. `server/src/ledger/fixedAssetService.ts` (Create complete service)
  5. `server/src/routes/fixedAssets.ts` (Create Fastify routes)
  6. `server/src/ledger/ledgerService.ts` (Add `verifyCompanyJournalHashChain` helper)
  7. `server/src/routes/journals.ts` (Add `GET /companies/:companyId/journals/verify-chain`)
  8. `server/src/app.ts` (Register `fixedAssetRoutes`)
- **DO NOT TOUCH ANY OTHER FILES** (Do not edit `export.ts`, `treasuryService.ts`, `receivablesService.ts`, `registers.ts`, or `src/pages/`).

### CRITICAL ANTI-HALLUCINATION RULES FOR GEMINI 3.8 FLASH
1. **Periods Table Name:** The accounting periods table in `server/migrations/0003_company_setup.up.sql:77` is named `periods` (NOT `accounting_periods`). Every foreign key to `periods`, `accounts`, or `journals` MUST use a composite tenant foreign key:
   `FOREIGN KEY (company_id, period_id) REFERENCES periods(company_id, id)`.
2. **Constants File Location:** `JOURNAL_SOURCE_MODULES` is located in `server/src/ledger/constants.ts:4` (NOT `server/src/company/constants.ts`).
3. **Integer Poisha Only:** Store and compute all monetary values as `BIGINT` poisha (`1 BDT = 100 poisha`). Never use `FLOAT` or `Number` division without `BigInt` rounding.
4. **Preserve Subledger Reversal Guard:** Keep lines `1555-1563` of `server/src/ledger/ledgerService.ts` (`SUBLEDGER_REVERSAL_RESTRICTED`) intact.
```

---

## 2. STEP-BY-STEP IMPLEMENTATION BLUEPRINT

### Task 1.1: Add `'FIXED_ASSETS'` to `server/src/ledger/constants.ts`
In `server/src/ledger/constants.ts`, update `JOURNAL_SOURCE_MODULES`:
```typescript
export const JOURNAL_SOURCE_MODULES = [
  'MANUAL_JOURNAL',
  'OPENING_BALANCE',
  'IFRS_ADJUSTMENT',
  'REVERSAL',
  'SALES',
  'PURCHASES',
  'INVENTORY',
  'MANUFACTURING',
  'TREASURY',
  'BANK_RECONCILIATION',
  'SUSPENSE',
  'PAYROLL',
  'FIXED_ASSETS',
] as const;
```

### Task 1.2: Create Migration `0018_fixed_assets.up.sql` & `.down.sql`
Create `server/migrations/0018_fixed_assets.up.sql` with exact composite tenant keys matching `src/ledger/api.ts:272-358`:
```sql
CREATE TABLE fixed_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  branch_id uuid NULL,
  asset_code text NOT NULL,
  name_en text NOT NULL,
  name_bn text NULL,
  category text NOT NULL CHECK (category IN (
    'BUILDING', 'PLANT_MACHINERY', 'IT_EQUIPMENT', 'FURNITURE', 'VEHICLES', 'INTANGIBLE'
  )),
  acquisition_date date NOT NULL,
  cost_poisha bigint NOT NULL CHECK (cost_poisha > 0),
  salvage_value_poisha bigint NOT NULL DEFAULT 0 CHECK (salvage_value_poisha >= 0),
  useful_life_months integer NOT NULL CHECK (useful_life_months > 0 AND useful_life_months <= 1200),
  depreciation_method text NOT NULL DEFAULT 'STRAIGHT_LINE' CHECK (depreciation_method IN ('STRAIGHT_LINE', 'WRITTEN_DOWN_VALUE')),
  tax_third_schedule_rate_bps integer NOT NULL CHECK (tax_third_schedule_rate_bps >= 0 AND tax_third_schedule_rate_bps <= 10000),
  accumulated_depreciation_poisha bigint NOT NULL DEFAULT 0 CHECK (accumulated_depreciation_poisha >= 0),
  tax_wdv_poisha bigint NOT NULL CHECK (tax_wdv_poisha >= 0),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'DISPOSED', 'FULLY_DEPRECIATED')),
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
```
Create `server/migrations/0018_fixed_assets.down.sql`:
```sql
DROP TABLE IF EXISTS fixed_asset_depreciation_runs;
DROP TABLE IF EXISTS fixed_assets;
```

### Task 1.3: Implement `server/src/ledger/fixedAssetService.ts` & `server/src/routes/fixedAssets.ts`
Implement the 4 operations expected by `src/ledger/api.ts:405-424`:
1. `listFixedAssets(pool, companyId)` $\rightarrow$ returns `{ assets: FixedAsset[], summary: FixedAssetSummary }` where `deferredTaxLiabilityPoisha = max(0n, ((totalNetBookValuePoisha - totalTaxWdvPoisha) * 2750n) / 10000n)` (IAS 12 @ 27.5% corporate tax rate).
2. `createFixedAsset(pool, input)` $\rightarrow$ validates `costPoisha > salvageValuePoisha`, auto-resolves default GL accounts (`1200` Asset, `1210` Accum Depr, `5200` Depr Expense) if not supplied, and inserts into `fixed_assets` with `tax_wdv_poisha = cost_poisha`.
3. `runDepreciation(pool, input)` $\rightarrow$ inside `withTransaction(pool, ...)`, locks active assets with `FOR UPDATE`, calculates monthly IFRS depreciation `(cost - salvage) / usefulLifeMonths` capped at remaining depreciable amount, computes Third Schedule tax depreciation `(tax_wdv_poisha * tax_third_schedule_rate_bps) / 120000n`, posts a system journal via `postSystemJournalWithinTransaction` (`sourceModule: 'FIXED_ASSETS'`, Dr `5200` / Cr `1210`), and records the run in `fixed_asset_depreciation_runs`.
4. `disposeFixedAsset(pool, input)` $\rightarrow$ inside `withTransaction`, computes `netBookValue = cost - accumulatedDepreciation`, `gainOrLossPoisha = proceedsPoisha - netBookValue`, posts a balanced disposal journal removing cost and accumulated depreciation and recognizing gain/loss, and marks `status = 'DISPOSED'`.
5. Register `fixedAssetRoutes` in `server/src/app.ts` under `/api/v1`.

### Task 1.4: Create Migration `0019_ledger_hash_chain.up.sql` & Verification Endpoint (`REM-P0-03`)
Create `server/migrations/0019_ledger_hash_chain.up.sql`:
```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER TABLE journals
  ADD COLUMN IF NOT EXISTS prev_hash text NULL,
  ADD COLUMN IF NOT EXISTS entry_hash text NULL;

CREATE OR REPLACE FUNCTION compute_journal_entry_hash()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_prev_hash text;
  v_payload text;
BEGIN
  IF NEW.status IN ('POSTED', 'REVERSED') AND (OLD.status IS DISTINCT FROM NEW.status) AND NEW.entry_hash IS NULL THEN
    SELECT j.entry_hash INTO v_prev_hash
      FROM journals j
     WHERE j.company_id = NEW.company_id
       AND j.id <> NEW.id
       AND j.entry_hash IS NOT NULL
     ORDER BY j.posted_at DESC NULLS LAST, j.journal_number DESC NULLS LAST, j.id DESC
     LIMIT 1;

    v_prev_hash := COALESCE(v_prev_hash, repeat('0', 64));
    v_payload := concat_ws(
      '|',
      NEW.company_id::text,
      NEW.id::text,
      COALESCE(NEW.journal_number, ''),
      NEW.posting_date::text,
      NEW.total_debit_poisha::text,
      NEW.total_credit_poisha::text,
      v_prev_hash
    );

    NEW.prev_hash := v_prev_hash;
    NEW.entry_hash := encode(digest(v_payload, 'sha256'), 'hex');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_journals_compute_hash ON journals;
CREATE TRIGGER trg_journals_compute_hash
  BEFORE UPDATE ON journals
  FOR EACH ROW
  EXECUTE FUNCTION compute_journal_entry_hash();
```
Add `GET /companies/:companyId/journals/verify-chain` in `server/src/routes/journals.ts` to recompute and verify the chain across all posted journals for a company.

---

## 3. SUBAGENT 1 VERIFICATION COMMANDS
```bash
npm run typecheck
npm --prefix server test -- tests/unit/
```
