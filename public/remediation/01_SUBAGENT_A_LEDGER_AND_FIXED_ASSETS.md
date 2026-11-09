# SUBAGENT A EXECUTION PROMPT — FIXED ASSETS BACKEND, DB SHA-256 HASH CHAIN & GL REVERSAL GUARD
**Assigned Remediation Items:** `REM-P0-02`, `REM-P0-03`, `REM-P1-01`, `REM-P4-07`  
**Target Models:** Gemini 3.8 Flash / DeepSeek v4.1 Flash  
**Exclusive Migration Numbers:** `0018_fixed_assets`, `0019_journal_hash_chain`  

---

## COPY-PASTE PROMPT FOR SUBAGENT A

```markdown
You are Subagent A working on the Fintuity Accounting Suite (`ledgervault`) repository.
Follow every instruction in this prompt literally. Do NOT improvise table names, column names, or file paths.

### CRITICAL GUARDRAILS (READ FIRST — DO NOT VIOLATE)
1. **Monetary Values:** ALWAYS use `bigint` poisha (`100n = 1.00 BDT`). NEVER use `number` or `parseFloat` for money calculations.
2. **PostgreSQL Period Table Name:** The accounting periods table in PostgreSQL is named `periods` (defined in `server/migrations/0003_company_setup.up.sql:77`), **NOT** `accounting_periods`. Always use composite foreign keys:
   `FOREIGN KEY (company_id, period_id) REFERENCES periods (company_id, id) ON DELETE RESTRICT`
3. **Composite Tenant Foreign Keys:** Every foreign key referencing `accounts`, `branches`, `periods`, or `journals` MUST include `company_id`:
   `FOREIGN KEY (company_id, account_id) REFERENCES accounts (company_id, id) ON DELETE RESTRICT`
4. **File Boundary:** Only create/edit the files listed in this prompt. Do NOT edit `server/src/reports/export.ts`, `server/src/purchases/*`, or `server/src/sales/*`.

---

### TASK 1 (REM-P0-02): CREATE MIGRATION `0018_fixed_assets.up.sql` & `.down.sql`

#### 1.1 Create `server/migrations/0018_fixed_assets.up.sql`
Write the exact SQL below:
```sql
-- Phase 18: Fixed Assets Subledger (IAS 16 Book Depreciation & ITA 2023 Third Schedule Tax WDV)

ALTER TABLE journals DROP CONSTRAINT IF EXISTS journals_source_module_check;
ALTER TABLE journals ADD CONSTRAINT journals_source_module_check CHECK (
  source_module IN (
    'SALES', 'PURCHASES', 'BANK_MFS', 'PAYROLL_LITE', 'PAYROLL', 'MANUAL_JOURNAL',
    'IFRS_ADJUSTMENT', 'MASS_IMPORT', 'REVERSAL', 'OPENING_BALANCE', 'INVENTORY',
    'MANUFACTURING', 'TREASURY', 'BANK_RECONCILIATION', 'SUSPENSE', 'FIXED_ASSETS'
  )
);

CREATE TABLE fixed_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  branch_id uuid,
  asset_code text NOT NULL,
  name_en text NOT NULL,
  name_bn text,
  asset_category text NOT NULL,
  acquisition_date date NOT NULL,
  original_cost_poisha bigint NOT NULL,
  salvage_value_poisha bigint NOT NULL DEFAULT 0,
  useful_life_months integer NOT NULL,
  months_depreciated integer NOT NULL DEFAULT 0,
  depreciation_method text NOT NULL,
  depreciation_rate_bps integer NOT NULL DEFAULT 0,
  tax_wdv_rate_bps integer NOT NULL DEFAULT 2000,
  tax_wdv_poisha bigint NOT NULL DEFAULT 0,
  asset_account_id uuid NOT NULL,
  accumulated_depreciation_account_id uuid NOT NULL,
  depreciation_expense_account_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'ACTIVE',
  accumulated_depreciation_poisha bigint NOT NULL DEFAULT 0,
  carrying_amount_poisha bigint NOT NULL,
  disposed_at date,
  disposal_proceeds_poisha bigint,
  disposal_journal_id uuid,
  created_by uuid REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fixed_assets_company_id_unique UNIQUE (company_id, id),
  CONSTRAINT fixed_assets_code_unique UNIQUE (company_id, asset_code),
  CONSTRAINT fixed_assets_branch_fk FOREIGN KEY (company_id, branch_id)
    REFERENCES branches (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT fixed_assets_asset_account_fk FOREIGN KEY (company_id, asset_account_id)
    REFERENCES accounts (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT fixed_assets_accum_account_fk FOREIGN KEY (company_id, accumulated_depreciation_account_id)
    REFERENCES accounts (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT fixed_assets_expense_account_fk FOREIGN KEY (company_id, depreciation_expense_account_id)
    REFERENCES accounts (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT fixed_assets_disposal_journal_fk FOREIGN KEY (company_id, disposal_journal_id)
    REFERENCES journals (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT fixed_assets_category_check CHECK (
    asset_category IN ('BUILDING', 'PLANT_MACHINERY', 'OFFICE_EQUIPMENT', 'FURNITURE', 'VEHICLES', 'COMPUTERS')
  ),
  CONSTRAINT fixed_assets_method_check CHECK (
    depreciation_method IN ('STRAIGHT_LINE', 'REDUCING_BALANCE')
  ),
  CONSTRAINT fixed_assets_status_check CHECK (
    status IN ('ACTIVE', 'DISPOSED', 'WRITTEN_OFF')
  ),
  CONSTRAINT fixed_assets_amounts_check CHECK (
    original_cost_poisha > 0
    AND salvage_value_poisha >= 0
    AND salvage_value_poisha <= original_cost_poisha
    AND useful_life_months > 0
    AND months_depreciated >= 0
    AND depreciation_rate_bps >= 0
    AND tax_wdv_rate_bps >= 0
    AND tax_wdv_poisha >= 0
    AND accumulated_depreciation_poisha >= 0
    AND carrying_amount_poisha >= 0
  )
);

CREATE INDEX fixed_assets_company_status_idx ON fixed_assets (company_id, status, acquisition_date DESC);

CREATE TRIGGER fixed_assets_set_updated_at
  BEFORE UPDATE ON fixed_assets
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE fixed_asset_depreciation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id) ON DELETE RESTRICT,
  period_id uuid NOT NULL,
  run_date date NOT NULL,
  total_depreciation_poisha bigint NOT NULL,
  total_tax_depreciation_poisha bigint NOT NULL DEFAULT 0,
  assets_processed integer NOT NULL DEFAULT 0,
  journal_id uuid,
  status text NOT NULL DEFAULT 'POSTED',
  created_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT depr_runs_company_id_unique UNIQUE (company_id, id),
  CONSTRAINT depr_runs_period_unique UNIQUE (company_id, period_id),
  CONSTRAINT depr_runs_period_fk FOREIGN KEY (company_id, period_id)
    REFERENCES periods (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT depr_runs_journal_fk FOREIGN KEY (company_id, journal_id)
    REFERENCES journals (company_id, id) ON DELETE RESTRICT,
  CONSTRAINT depr_runs_status_check CHECK (status IN ('POSTED', 'REVERSED')),
  CONSTRAINT depr_runs_amounts_check CHECK (
    total_depreciation_poisha >= 0 AND total_tax_depreciation_poisha >= 0 AND assets_processed >= 0
  )
);

CREATE INDEX depr_runs_company_period_idx ON fixed_asset_depreciation_runs (company_id, period_id);
```

#### 1.2 Create `server/migrations/0018_fixed_assets.down.sql`
```sql
DROP TABLE IF EXISTS fixed_asset_depreciation_runs;
DROP TABLE IF EXISTS fixed_assets;

ALTER TABLE journals DROP CONSTRAINT IF EXISTS journals_source_module_check;
ALTER TABLE journals ADD CONSTRAINT journals_source_module_check CHECK (
  source_module IN (
    'SALES', 'PURCHASES', 'BANK_MFS', 'PAYROLL_LITE', 'PAYROLL', 'MANUAL_JOURNAL',
    'IFRS_ADJUSTMENT', 'MASS_IMPORT', 'REVERSAL', 'OPENING_BALANCE', 'INVENTORY',
    'MANUFACTURING', 'TREASURY', 'BANK_RECONCILIATION', 'SUSPENSE'
  )
);
```

#### 1.3 Update `server/src/ledger/constants.ts`
Add `'FIXED_ASSETS'` to `JOURNAL_SOURCE_MODULES`:
```typescript
export const JOURNAL_SOURCE_MODULES = [
  'SALES',
  'PURCHASES',
  'BANK_MFS',
  'PAYROLL_LITE',
  'PAYROLL',
  'MANUAL_JOURNAL',
  'IFRS_ADJUSTMENT',
  'MASS_IMPORT',
  'REVERSAL',
  'OPENING_BALANCE',
  'INVENTORY',
  'MANUFACTURING',
  'TREASURY',
  'BANK_RECONCILIATION',
  'SUSPENSE',
  'FIXED_ASSETS',
] as const;
```

---

### TASK 2 (REM-P0-02): CREATE `server/src/ledger/fixedAssetService.ts` & `server/src/routes/fixedAssets.ts`

#### 2.1 Create `server/src/ledger/fixedAssetService.ts`
Implement the service matching the exact DTO contract expected by `src/ledger/api.ts`:
- `listFixedAssets(db, companyId)` -> returns `{ assets: FixedAssetDto[], summary: FixedAssetSummaryDto }`
- `createFixedAsset(pool, { companyId, actorUserId, organisationId, requestId, ip, userAgent, input })` -> validates positive `originalCostBdt`, validates `salvageValuePoisha <= originalCostPoisha`, sets initial `carrying_amount_poisha = originalCostPoisha` and `tax_wdv_poisha = originalCostPoisha`, inserts into `fixed_assets`, and writes an audit event.
- `runDepreciation(pool, { companyId, actorUserId, organisationId, requestId, ip, userAgent, input })`:
  - Locks the target period in `periods` (`SELECT id, code, status, end_date FROM periods WHERE company_id = $1 AND id = $2 FOR UPDATE`). If `status !== 'OPEN'`, throw `new AppError(409, 'PERIOD_NOT_OPEN', 'The selected fiscal period is not open for posting.')`.
  - Checks if a run already exists for `(company_id, period_id)` in `fixed_asset_depreciation_runs`; if so, throws `new AppError(409, 'DEPRECIATION_ALREADY_RUN', 'Depreciation has already been posted for this period.')`.
  - Locks all active assets (`SELECT * FROM fixed_assets WHERE company_id = $1 AND status = 'ACTIVE' ORDER BY id ASC FOR UPDATE`).
  - For each active asset, computes deterministic monthly book depreciation (`STRAIGHT_LINE` or `REDUCING_BALANCE`, absorbing final-month integer division remainder when `useful_life_months - months_depreciated <= 1`, never depreciating below `salvage_value_poisha`) and parallel ITA 2023 Third Schedule monthly tax depreciation (`(tax_wdv_poisha * BigInt(tax_wdv_rate_bps)) / 120000n`).
  - Posts a single balanced journal via `postSystemJournalWithinTransaction` (`sourceModule: 'FIXED_ASSETS'`, debiting each asset's `depreciation_expense_account_id` and crediting `accumulated_depreciation_account_id`).
- `disposeFixedAsset(pool, { companyId, assetId, actorUserId, organisationId, requestId, ip, userAgent, input })`:
  - Locks the asset (`FOR UPDATE`), verifies `status === 'ACTIVE'`.
  - Looks up the settlement `bank_accounts` row (`gl_account_id`) for `input.bankAccountId`.
  - Posts the balanced disposal journal (`sourceModule: 'FIXED_ASSETS'`), marks the asset `DISPOSED`, and computes both IAS 16 gain/loss and ITA 2023 Section 57 balancing charge / capital gain.

#### 2.2 Create `server/src/routes/fixedAssets.ts` and register in `server/src/app.ts`
Register the 4 endpoints under `/api/v1`:
- `GET /companies/:companyId/fixed-assets` (`permission: 'VIEW_REPORTS'`)
- `POST /companies/:companyId/fixed-assets` (`permission: 'POST_VOUCHER'`)
- `POST /companies/:companyId/fixed-assets/depreciation-run` (`permission: 'POST_VOUCHER'`)
- `POST /companies/:companyId/fixed-assets/:assetId/dispose` (`permission: 'POST_VOUCHER'`)

---

### TASK 3 (REM-P0-03): DATABASE SHA-256 CRYPTOGRAPHIC JOURNAL HASH CHAIN

#### 3.1 Create `server/migrations/0019_journal_hash_chain.up.sql` & `.down.sql`
In `0019_journal_hash_chain.up.sql`:
```sql
ALTER TABLE journals ADD COLUMN IF NOT EXISTS prev_hash text;
ALTER TABLE journals ADD COLUMN IF NOT EXISTS journal_hash text;

CREATE INDEX IF NOT EXISTS journals_company_hash_chain_idx
  ON journals (company_id, posted_at ASC, journal_number ASC)
  WHERE status IN ('POSTED', 'REVERSED');
```
In `0019_journal_hash_chain.down.sql`:
```sql
DROP INDEX IF EXISTS journals_company_hash_chain_idx;
ALTER TABLE journals DROP COLUMN IF EXISTS journal_hash;
ALTER TABLE journals DROP COLUMN IF EXISTS prev_hash;
```

#### 3.2 Update `server/src/ledger/ledgerService.ts`
1. Inside `postJournalWithinTransaction` (and `postSystemJournalWithinTransaction`), right before updating/inserting the `POSTED` journal:
   - Query the latest posted journal for the company:
     ```typescript
     const prevRes = await client.query<{ journal_hash: string | null }>(
       `SELECT journal_hash
          FROM journals
         WHERE company_id = $1
           AND id <> $2
           AND status IN ('POSTED', 'REVERSED')
           AND journal_hash IS NOT NULL
         ORDER BY posted_at DESC, journal_number DESC
         LIMIT 1
         FOR UPDATE`,
       [companyId, journalId],
     );
     const prevHash = prevRes.rows[0]?.journal_hash ?? 'GENESIS_BLOCK';
     ```
   - Compute deterministic SHA-256 `journalHash`:
     ```typescript
     const canonicalLines = lines
       .map((l, idx) => `${idx + 1}:${l.accountId}:${l.debit.toString()}:${l.credit.toString()}`)
       .join(';');
     const canonicalPayload = `${prevHash}|${companyId}|${journalNumber}|${postingDate}|${canonicalLines}`;
     const journalHash = createHash('sha256').update(canonicalPayload).digest('hex');
     ```
   - Persist `prev_hash = prevHash` and `journal_hash = journalHash` on the `journals` row.
   - IMPORTANT: Look at trigger `protect_posted_journal()` in `server/migrations/0004_ledger.up.sql`. Because `prev_hash` and `journal_hash` are set **at the moment status transitions to `POSTED`** (or on `INSERT` for system journals) and remain unchanged when transitioning from `POSTED` to `REVERSED`, `protect_posted_journal()` will allow it cleanly.

2. Export `verifyCompanyJournalHashChain(db, companyId)` from `server/src/ledger/ledgerService.ts` and expose `GET /companies/:companyId/audit/verify-chain` in `server/src/routes/audit.ts` (`permission: 'VIEW_AUDIT_LOG'`).

---

### TASK 4 (REM-P1-01 & REM-P4-07): SUBLEDGER REVERSAL GUARD & DEAD PERIOD API CLEANUP

#### 4.1 Guard `reverseJournalWithinTransaction` in `server/src/ledger/ledgerService.ts`
In `server/src/ledger/ledgerService.ts` around line 1554 (immediately after `if (original.status !== 'POSTED')`), add:
```typescript
const DIRECT_REVERSIBLE_MODULES = new Set(['MANUAL_JOURNAL', 'OPENING_BALANCE', 'IFRS_ADJUSTMENT']);
if (!DIRECT_REVERSIBLE_MODULES.has(original.source_module)) {
  throw new AppError(
    409,
    'SUBLEDGER_REVERSAL_RESTRICTED',
    `Cannot reverse a ${original.source_module} journal directly from the General Ledger. Reverse or cancel the source document inside the ${original.source_module} module so subledger balances remain synchronized.`,
    { sourceModule: original.source_module, sourceDocId: original.source_doc_id },
  );
}
```

#### 4.2 Remove dead `updatePeriod` from `src/ledger/api.ts`
In `src/ledger/api.ts` lines 405–409, remove the unused `updatePeriod` method (which pointed to a non-existent `PATCH /companies/:companyId/periods/:periodId` endpoint; period reopening is handled by `closeApi.reopenPeriod`).

---

### VERIFICATION COMMANDS FOR SUBAGENT A
Run:
1. `npm run typecheck`
2. `npm run lint`
3. `npx vitest run server/tests/unit/migrations.test.ts server/tests/unit/journalNumber.test.ts`
```
