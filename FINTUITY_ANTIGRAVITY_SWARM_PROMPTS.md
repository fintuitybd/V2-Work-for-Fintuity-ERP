# FINTUITY ERP — MULTI-ACCOUNT `Orchestrator (Neon)` `/swarm` PROMPT PACK (V4 — CODE-VERIFIED)

**Document ID:** `FINTUITY-SWARM-PROMPT-PACK-2026-V4`  
**Target Model:** **Orchestrator (Neon)** (on all accounts — Coordinator + Workers inherit `Orchestrator (Neon)`)  
**Design System:** **Quiet Ledger — 6.1 Terra Edition** (`DESIGN.md`, `src/index.css`, `tests/design-system-purity.test.ts`)  
**Database Engine:** Canonical PostgreSQL (`pg.Pool`; local PG 17 on `127.0.0.1:5433` or Docker `postgres:16.15-alpine`) + Forward Migration `0028`  

---

## 0. Multi-Account Quota, Context & Token Operating Protocol

1. **Why 9 Checkpointed Micro-Waves (`Wave 1A` .. `Wave 6`)?**  
   Gemini Pro accounts hit 5-hour quota ceilings quickly when launching 4+ workers + monitor in one turn or reading 3,000-line monoliths whole. Each micro-wave below uses **2–3 focused workers** (`no monitor worker`), **strict non-overlapping file ownership**, and **windowed `read_file` ranges (`<= 160` lines)**, fitting safely inside ~25–35% of one Gemini Pro account's quota.
2. **Two Ways to Rotate Gemini Pro Accounts Seamlessly:**
   - **Mode A — Mid-Wave Quota Exhaustion (`429 RESOURCE_EXHAUSTED`):** Do **NOT** kill workers or restart the chat. Switch to your backup Gemini account in Antigravity, confirm `Orchestrator (Neon)` is selected, and paste the **Universal Mid-Wave Account-Switch Recovery Prompt** (Section 1) naming the stalled workers. Each worker preserves its conversation memory and resumes from its exact stopping point.
   - **Mode B — Clean Account Rotation Between Micro-Waves (Recommended):** After a micro-wave passes its gate, open a **fresh chat** on your next Gemini account (selecting `Orchestrator (Neon)`) and paste the next Micro-Wave prompt (`Wave 1B`, `Wave 1C`, etc.). Every Micro-Wave prompt begins with a 10-second verification of workspace state so it needs zero prior chat history.
3. **Immutable Guardrails Across Every Micro-Wave:**
   - **FORBIDDEN FILES (unless explicitly assigned in Wave 6):** `index.html`, `src/security/csp.ts`, `server/migrations/0001..0027` (NEVER edit existing migrations—checksums are enforced by `verifyAppliedSet`!).
   - **NEVER** change `VITE_DEMO_MODE`, inject fake data into production routes/reports, or use `lv-*` / `LedgerVault` / `JetBrains Mono` / `Inter` / hardcoded slate hexes in `src/`.
   - **Keep `swarm` workers on default model (`model` omitted)** so all workers run on `Orchestrator (Neon)`.

---

## 1. Universal Mid-Wave Account-Switch Recovery Prompt (Use Only on `429` Quota Hit)

```markdown
Check `swarm{action:"status"}` and `read_board` from the last sequence we saw.
Any worker that stopped on `429 RESOURCE_EXHAUSTED` keeps its conversation context after our account switch — post a single board message naming those exact `@worker` handles instructing them:
"Quota is restored on the new account. Continue immediately from your current context without re-reading files you already read. Complete your remaining assigned edits, run your scoped verification, and post `@coordinator [done]` with exact file:line citations and command results."
Then call `swarm_wait` until all workers post `[done]`, run this micro-wave's verification gate, and report back.
```

---

## 2. Checkpointed Micro-Wave Prompts (`Wave 1A` .. `Wave 6`)

---

### MICRO-WAVE 1A: Forward Migration `0028`, Canonical `defaultCoa.ts` & Ledger/Close Core Rescue (3 Workers)

```markdown
You are the Coordinator running on Orchestrator (Neon). Use `/swarm` to execute **Micro-Wave 1A** of Fintuity ERP rescue.
Read `FINTUITY_ULTIMATE_HYPER_REVIEW.md` Sections 1, 3, and 4 ONLY if needed; all exact specifications are below. Leave `model` omitted in `swarm{action:"add"}` so workers inherit Orchestrator (Neon), and add NO monitor worker.

### PRE-FLIGHT CHECK (Coordinator)
Run `git status --short && npm run typecheck` once to confirm clean baseline, then spawn 3 parallel workers with strict non-overlapping file ownership:

### SWARM WORKERS (`3` Parallel Workers)

1. **`db-migration-0028`**
   - **OWNED FILES (ONLY):**
     - CREATE `server/migrations/0028_fix_schema_triggers_constraints_and_views.up.sql`
     - CREATE `server/migrations/0028_fix_schema_triggers_constraints_and_views.down.sql`
     - UPDATE `server/src/db/schema.ts`
     - UPDATE `server/tests/integration/migrations.test.ts`
   - **FORBIDDEN:** `server/migrations/0001..0027`, `server/src/migrations/runner.ts`, all service/UI files.
   - **INSTRUCTIONS (read files in `<=160`-line windows):**
     1. Read `server/migrations/0019_ledger_hash_chain.up.sql:1-49`, `0004_ledger.up.sql:205-245`, `0007_purchases_payables.up.sql:10-25,220-235`, `0006_sales_receivables.up.sql:100-135,215-235,510-525`, `0011_close_approvals_audit.up.sql:235-250`, and `0027_enterprise_workflows_completion.up.sql:165-210,285-330,450-585`.
     2. Create `0028_fix_schema_triggers_constraints_and_views.up.sql` doing ALL of the following atomically:
        - Replace `compute_journal_entry_hash()`: acquire `PERFORM pg_advisory_xact_lock(hashtextextended('journal_hash:' || NEW.company_id::text, 0));`, query `SELECT COALESCE(SUM(debit_poisha), 0), COALESCE(SUM(credit_poisha), 0) INTO v_total_debit, v_total_credit FROM journal_lines WHERE company_id = NEW.company_id AND journal_id = NEW.id;`, serialize the hash payload using `encode(sha256(convert_to(v_payload, 'UTF8')), 'hex')` (zero `pgcrypto` `digest()` runtime dependency), and fire `BEFORE INSERT OR UPDATE ON journals` when status enters `'POSTED'`/`'REVERSED'` (keep `BEFORE UPDATE` or safe `INSERT`/`UPDATE` handling).
        - Update `protect_journal_rows()` (`0004:210-238`) so `prev_hash` and `entry_hash` cannot be altered on `POSTED -> REVERSED` transitions.
        - Expand `company_settings_key_check` (`0007:13-17`) to allow `'company_tax_rate_schedule'`.
        - Fix `0006` CHECK constraints: `sales_documents_amounts_foot` (`gross_poisha = subtotal_poisha + vat_poisha + COALESCE(total_sd_poisha, 0)`), `sales_document_lines_amounts_foot` (`gross_poisha = line_base_poisha + vat_poisha + COALESCE(sd_poisha, 0)`), and `sales_documents_series_check` (allow `(doc_type = 'DEBIT_NOTE' AND statutory_series = 'M68')`).
        - Relax `purchase_document_lines_cost_foot` (`0007:228`) for `IMPORT_BOE` lines (matching how `0027:450-464` relaxed `purchase_documents` header constraints for `IMPORT_BOE`).
        - Recreate views `sales_ar_open_items` and `purchase_ap_open_items` (`0027:289-325, 551-582`) joining `customer_advances` / `supplier_advances` to exclude `status = 'REVERSED'` from `customer_advance_allocations` / `supplier_advance_allocations`.
        - Add `ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES users(id) ON DELETE RESTRICT;` (`0015`).
        - Update `protect_sales_document_row`, `protect_purchase_document_row`, and `protect_sales_receipt_row` to freeze `POSTED` `total_sd_poisha`, `po_id`, `grn_id`, Import BoE fields, and `sales_receipts.{tds_deducted_poisha,vds_deducted_poisha,ait_certificate_no,ait_certificate_date}`; update `suspense_resolutions_guard` (`0011:240-242`) to `BEFORE UPDATE OR DELETE`.
     3. Create a matching, non-empty `0028_fix_schema_triggers_constraints_and_views.down.sql` (`server/tests/unit/migrations.test.ts` enforces non-empty `.down.sql` for every `.up.sql`).
     4. Sync missing tables/columns/constraints in `server/src/db/schema.ts` (9 missing tables from `0018/0025/0026`, 15 missing columns across 8 tables, `liabilityId` nullable `0014:115`, partial `bankFeePostings` index `0009:679`).
     5. Update `server/tests/integration/migrations.test.ts` (`:20-38,131,188,216-234`) from 17 migrations to cover all 28 migrations (`0001..0028`).
     6. Post `@coordinator [done]` with summary and diff check.

2. **`coa-tax-onboarding`**
   - **OWNED FILES (ONLY):** `server/src/company/defaultCoa.ts`, `server/src/company/taxRateService.ts`, `server/src/company/onboardingService.ts`, `server/src/company/coaImportService.ts`, `server/src/company/bankAccountService.ts`, `server/src/routes/coaAndTaxAutomation.ts`
   - **FORBIDDEN:** All other files.
   - **INSTRUCTIONS (windowed reads):**
     1. Read `server/src/company/defaultCoa.ts:220-340,400-575`: Add collision-free statutory accounts: `2141` (*Salary TDS Withheld Payable*), `2142` (*Employee & Employer Provident Fund Payable*), `2152` (*Customer Advances & Unearned Deposits*, keeping `2150` purely *Reverse-Charge VAT Payable*), `2175` (*WPPF & Gratuity Provision Payable*), `5135` (*Manufacturing Labor & Overhead Absorbed*, `MANUFACTURING_RMG`), and `5215` (*Abnormal Wastage & Inventory Variance Expense*).
     2. Read `server/src/company/taxRateService.ts:1-40,260-425,470-730`: Fix `UHR-10` & `B-17` — map `reverseChargePayableAccountId` strictly to `2150` / `2120` (never `2175` or header `2000`), remove unsafe `ORDER BY code ASC LIMIT 1` header fallback (`:309-321`), require `assertNoActiveTaxPolicyAutoApproval` or record explicit authenticated actor/leave `'PENDING_APPROVAL'` unless explicitly approved by an authenticated `MANAGE_COMPANY_SETTINGS` actor (`B-12`: restrict `autoActivateTaxPolicy` in `routes/coaAndTaxAutomation.ts:145-169` & `coaImportService.ts:250-262` to callers with `MANAGE_COMPANY_SETTINGS`), validate remote JSON feeds before persisting, and fix `parseTaxRatesCsv` (`:544`) to parse RFC-4180 quoted commas properly (`B-17`).
     3. Read `server/src/company/onboardingService.ts:40-125,200-328`: Fix `B-09` so `loadCounts` counts `opening_balance_batches WHERE status IN ('SUBMITTED', 'APPROVED', 'POSTED')` (never locking out onboarding once opening balances advance past `'SUBMITTED'`), fix null/empty account ID silent inserts on policy creation, and do not fabricate fake reviewer credentials.
     4. Read `server/src/company/coaImportService.ts:365-390,470-560,625-726`: Fix `B-13` by normalizing account codes `.trim().toUpperCase()` before validation, running `assertParent`, `assertNoCycle`, `SUB_CATEGORIES_BY_TYPE`, and `validateControlForType` inside `batchUpsertAccounts`, and rejecting unresolved parent codes instead of silently setting `parent_id = NULL`.
     5. Read `server/src/company/bankAccountService.ts:385-420`: Fix `B-15` by checking `status IN ('SUBMITTED', 'APPROVED', 'POSTED')` before allowing `opening_poisha` edits.
     6. Post `@coordinator [done]`.

3. **`ledger-close-core`**
   - **OWNED FILES (ONLY):** `server/src/ledger/constants.ts`, `server/src/ledger/ledgerService.ts`, `server/src/close/closeService.ts`, `server/src/routes/journals.ts`
   - **FORBIDDEN:** All other files.
   - **INSTRUCTIONS (windowed reads):**
     1. Read `server/src/ledger/constants.ts:1-35`: Add `'CLOSING'`, `'CLOSE'`, `'WPPF'` to `JOURNAL_SOURCE_MODULES` (`UHR-05`), and keep `routes/journals.ts:61` aligned.
     2. Read `server/src/ledger/ledgerService.ts:950-1035,1470-1580,2140-2225`:
        - Fix `UHR-02` in `verifyCompanyJournalHashChain` (`:2141-2222`): join/aggregate `COALESCE(SUM(jl.debit_poisha), 0)` & `credit_poisha` from `journal_lines`, remove the `if (err.code === '42703') return { valid: true ... }` block, and return `valid: false` if any `POSTED`/`REVERSED` journal has `!row.entry_hash`.
        - Fix `P0-1` (`:1555-1563`): move the `MANUAL_JOURNAL` / `OPENING_BALANCE` / `IFRS_ADJUSTMENT` guard out of `reverseJournalWithinTransaction` into public `reverseJournal()` (`:1706`) so internal subledger reversals (`SALES`, `PURCHASES`, `TREASURY`, `BANK_MFS`, `PDC`, `INVENTORY`) work while external manual `/journals/:id/reverse` remains restricted!
        - Fix `P1-1` (`:1395,1480-1489`): guard `postJournal()` to `source_module === 'MANUAL_JOURNAL'` so users cannot manually post `DRAFT` `BANK_RECONCILIATION` journals bypassing `bank_gl_requests` maker-checker; check `idempotencyKey` before inserting `DRAFT` in `postSystemJournalWithinTransaction` (`:1001`).
        - Fix `server/src/ledger/ledgerService.ts:855-891` to persist & return `cost_center_id` on `journal_lines`.
     3. Read `server/src/close/closeService.ts:340-495,640-670,1060-1130,1210-1410`:
        - Fix `UHR-11` (`:411-413`): include both `VAT_OUTPUT_GL_PROOF` (when `outputActivity || creditNoteVatPoisha !== 0n`) and `VAT_INPUT_GL_PROOF` (when `inputActivity`).
        - Fix `P1-5` (`:1238,1277-1285,1344-1381`): block re-closing when `fy.status !== 'OPEN'`, filter inactive accounts or skip zero-balance inactive accounts (`ABS(netPoisha) > 0n` check before posting; auto-check zero activity cleanly), handle `'LOCKED'` Month 12 cleanly during FY closing entry (then re-lock), and verify periods have passed close checks instead of silently force-closing unchecked `OPEN` periods.
        - Fix `P2-3`: batch close-run checks in `listCloseRuns`, compare per-item absolute differences instead of netting signed sums (`:385,417`), and flag bank accounts with GL activity even if 0 statement lines were imported (`:344`).
     4. Post `@coordinator [done]`.

### COORDINATOR VERIFICATION GATE
When all 3 workers post `[done]`, run:
`npm run typecheck && npm run lint && npm run test:unit`
(If local PostgreSQL 17 is accessible on `127.0.0.1:5433`, also run `npm run migrate:status` / `npm run migrate` and verify `0028` applies cleanly.) Report exact results to the user.
```

---

### MICRO-WAVE 1B: Banking 100× Poisha Fix, `is_postable` Crash, MFS Security & Fixed Assets/Recurring/Suspense/Compliance (3 Workers)

```markdown
You are the Coordinator running on Orchestrator (Neon). Use `/swarm` to execute **Micro-Wave 1B** of Fintuity ERP rescue.
Leave `model` omitted in `swarm{action:"add"}` so workers inherit Orchestrator (Neon); add NO monitor worker.

### PRE-FLIGHT CHECK (Coordinator)
Run `git status --short && npm run typecheck` to confirm Wave 1A baseline, then launch 3 parallel workers:

### SWARM WORKERS (`3` Parallel Workers)

1. **`banking-poisha-pdc-petty`**
   - **OWNED FILES (ONLY):** `server/src/banking/transferService.ts`, `server/src/banking/feeService.ts`, `server/src/banking/matchingService.ts`, `server/src/banking/pettyCashService.ts`, `server/src/banking/pdcService.ts`
   - **FORBIDDEN:** All other files.
   - **INSTRUCTIONS (windowed reads <=160 lines):**
     1. Import `formatPoishaAsBdt` from `../company/money.ts` across all 5 files and fix **every 100× poisha-as-BDT bug (`UHR-03`)**:
        - `transferService.ts:200-310` (`:209,293,300`)
        - `feeService.ts:545-630` (`:555,615,622`) + fix `fixedPoisha` unit consistency (`NEW-BR-19`) and overlap lock (`NEW-BR-29`).
        - `matchingService.ts:1055-1080,1160-1235` (`:1063,1067,1169-1219`): use `formatPoishaAsBdt`, guard `tax >= amount` (`NEW-BR-20`), and fix `rejectBankGlRequest` (`:1596-1612`, `NEW-BR-17`) so rejecting a request marks/cancels its orphaned `'SUBMITTED'` journal cleanly (`REJECTED` or deleted draft before submission).
        - `pettyCashService.ts:195-265,320-405,485-535` (`:201,250,257,325,385,392,490,520,527`): fix 100× unit bug, **DELETE non-existent `accounts.is_postable` filter at `:219` (`NEW-BR-04`)**, verify `account_type = 'ASSET'` / `'EXPENSE'` and `branch_id` ownership, and serialize voucher numbering (`NEW-BR-21`).
        - `pdcService.ts:145-175,220-320,445-510`: fix 100× unit bug (`:229,276,283,292,301,457,464,471,478`), **DELETE non-existent `accounts.is_postable` filter at `:260` (`NEW-BR-04`)**, remove `1140 Input VAT` fallback (`:155`, `NEW-BR-12`), verify `party.status = 'ACTIVE'` & direction, and enforce period-open check even when clearing matches bank GL (`NEW-BR-23`).
     2. Post `@coordinator [done]`.

2. **`banking-recon-mfs`**
   - **OWNED FILES (ONLY):** `server/src/banking/reconciliationService.ts`, `server/src/banking/statementService.ts`, `server/src/banking/mfsWebhookService.ts`, `server/src/banking/common.ts`, `server/src/routes/banking.ts`
   - **FORBIDDEN:** All other files.
   - **INSTRUCTIONS (windowed reads <=160 lines):**
     1. `reconciliationService.ts:145-235,345-580`:
        - Fix `NEW-BR-05` (`:190`): include `j.status IN ('POSTED', 'REVERSED')` so reversed bank entries net to `0` instead of `-X`.
        - Fix `NEW-BR-11` (`:153-227`): exclude `EXCLUDED` lines (`FILTER (WHERE status <> 'EXCLUDED')`), determine closing balance deterministically by chronological order / explicit statement balance instead of fragile `DESC` on CSV line order, support documented timing differences cleanly, unify `LOCKED` checks (`NEW-BR-24`), and fix `listReconciliations` N+1 queries.
     2. `statementService.ts:105-125,220-240,575-600,770-825`: Fix `NEW-BR-14` & `NEW-BR-25` — fix inverted `debit`/`credit` aliases vs `debitamount`/`creditamount`, reject binary `.xlsx` content unless actually parsed or restrict MIME strictly to CSV, scope idempotency check by `bank_account_id`, avoid parsing 5MB CSV twice, and fix `statementFingerprint` collisions (`common.ts:309-325`).
     3. `mfsWebhookService.ts:100-130,160-440,480-635,750-840`:
        - Fix `UHR-08`: remove self-signing HMAC generation in `reconcilePgwBatch` (`:808-826`) and remove cross-tenant global `process.env.MFS_WEBHOOK_SECRET` fallback (`:114`) so each company verifies with its own stored secret (unverified PGW batches record `PENDING_VERIFICATION` / require verified signature); fix `resolveSystemActor` (`:538-552`) to join `memberships m ON m.id = cm.membership_id` and select `m.user_id` strictly for `cm.company_id = $1` (never `SELECT id FROM users LIMIT 1`).
        - Fix `NEW-BR-09` (`:482-535,599`): restrict settlement allocation to `sd.doc_type = 'SALES_INVOICE'` and require valid party linkage; fix `NEW-BR-22` (`BigInt` parse guard, `mdrFeeBps` validation, `1120`/`5510` COA usage instead of `5190`, `assertStatementImportAllowed`, `MAX(line_no)+1` lock).
     4. `routes/banking.ts:130-220,650-665,745-760,855-955,965-1165`: Fix `NEW-BR-07` (`audit: ctx.audit`, not `...ctx.audit` at `:925-932`), `NEW-BR-08` (preserve raw webhook body via `addContentTypeParser` for accurate HMAC verification), `NEW-BR-13` (require `REVERSE_POSTED_JOURNAL` on `/pdc-cheques/:chequeId/bounce` and require/support `Idempotency-Key` on PDC/Petty Cash/PGW batch), and replace raw Zod `.parse()` at `:655` with `parseInput`.
     5. Post `@coordinator [done]`.

3. **`assets-recurring-suspense-compliance`**
   - **OWNED FILES (ONLY):** `server/src/ledger/fixedAssetService.ts`, `server/src/routes/fixedAssets.ts`, `server/src/ledger/recurringService.ts`, `server/src/suspense/suspenseService.ts`, `server/src/compliance/calendarService.ts`, `server/src/routes/compliance.ts`, `server/src/audit/auditQueryService.ts`, `server/src/routes/audit.ts`, `server/src/routes/openingBalances.ts`
   - **FORBIDDEN:** All other files.
   - **INSTRUCTIONS (windowed reads <=160 lines):**
     1. `fixedAssetService.ts` + `routes/fixedAssets.ts`: Fix `P1-8` — add `requireVerifiedEmail` to all 3 mutating routes; in `disposeFixedAsset` resolve `bank_accounts.gl_account_id` (not passing `bankAccountId` directly as `account_id`), credit/debit dedicated gain/loss on disposal account (IAS 16.68, never `depr_expense_account_id`), zero `tax_wdv_poisha` on disposal, and write `audit_events` + `idempotencyKey`; in `runFixedAssetDepreciation` enforce `acquisition_date <= postingDate`, verify `postingDate` inside period dates, implement `'WRITTEN_DOWN_VALUE'` depreciation, transition fully depreciated assets to `'FULLY_DEPRECIATED'`, and fix `listFixedAssets` status count.
     2. `recurringService.ts:120-145,260-345,400-495`: Fix `P1-7` & `P3-1` — generate idempotency keys deterministically from `(templateId, occurrenceNo)` or store `occurrence_no` with unique constraint rather than mixing mutable `nextOccurrence` with caller `Idempotency-Key`; validate `branchId` belongs to `companyId`; queue/error cleanly when `auto_reverse_next_period` target period is missing/closed; fix month-end day-of-month drift (`target_day`).
     3. `suspenseService.ts:130-150,300-350,480-530`: Fix `P1-2` & `P1-9` — keep suspense items open in `listOpenSuspenseItems` until `status = 'POSTED'` (`PENDING`/`APPROVED` must NOT bypass period close!), reject transferring `SUSPENSE -> SUSPENSE` (`target.control_subledger !== 'SUSPENSE'`), catch `23505` as `409`, and post resolution journal in an open target date rather than backdating into a closed `line.posting_date`.
     4. `calendarService.ts:160-265,268-470,550-605,690-775` + `routes/compliance.ts:100-140`: Fix `P1-3` & `P1-4` — require `APPROVE_CLOSE_CHECKER` + `requireVerifiedEmail` when `lockPeriod: true` (or remove period-locking shortcut from filing route), wrap `recordFilingAndAck` and `generateComplianceEventsForFiscalYear` in `withTransaction`, block overwriting `FILED` rows, move `WHERE j.status IN ('POSTED','REVERSED')` into the `WHERE` clause (not `LEFT JOIN` `ON`), use Tax Provision account rather than `2170` Payroll Payable, and avoid overwriting historical `FILED` events with current cumulative balances.
     5. `routes/audit.ts:10-20`, `auditQueryService.ts:65-110`, `routes/openingBalances.ts:80-92`: Fix `P1-10` (strict `isValidIsoDate` validation), `P2-3` (`auditQueryService` org-event tenant scope + `Asia/Dhaka` dates + `ILIKE` wildcard escaping), and require `permission: 'VIEW_REPORTS'` on `GET /opening-balances*`.
     6. Post `@coordinator [done]`.

### COORDINATOR VERIFICATION GATE
Run `npm run typecheck && npm run lint && npm run test:unit`. Report results to user.
```

---

### MICRO-WAVE 1C: Commercial P0s (Sales, Purchases/PO/GRN/BoE/PSR, Treasury, Inventory/Mushak 4.3, Payroll & Auth) (3 Workers)

```markdown
You are the Coordinator running on Orchestrator (Neon). Use `/swarm` to execute **Micro-Wave 1C** of Fintuity ERP rescue.
Leave `model` omitted in `swarm{action:"add"}` so workers inherit Orchestrator (Neon); add NO monitor worker.

### PRE-FLIGHT CHECK (Coordinator)
Run `git status --short && npm run typecheck` to confirm Wave 1B baseline, then launch 3 parallel workers:

### SWARM WORKERS (`3` Parallel Workers)

1. **`sales-purchases-treasury`**
   - **OWNED FILES (ONLY):** `server/src/sales/salesService.ts`, `server/src/sales/receivablesService.ts`, `server/src/routes/sales.ts`, `server/src/purchases/purchaseService.ts`, `server/src/purchases/payablesService.ts`, `server/src/purchases/supplierAdvanceService.ts`, `server/src/routes/purchases.ts`, `server/src/treasury/treasuryService.ts`, `server/src/routes/treasury.ts`
   - **FORBIDDEN:** All other files.
   - **INSTRUCTIONS (windowed reads <=160 lines):**
     1. **Sales & AR**:
        - `salesService.ts:1440-1490,1620-1635,1700-1765,1800-1820,2155-2270,2385-2525` + `routes/sales.ts:55-120,390-415`: Fix `NEW-CP-07` (`DEBIT_NOTE` posts `DR AR / CR Revenue + CR Output VAT` and assigns `statutory_series = 'M68'`, aligning `superRefine` in `routes/sales.ts`), `NEW-CP-16` (block editing `'CONVERTED'` quotes/proformas), `UHR-20` (block `approveSalesDocument` on `SALES_QUOTATION`/`PROFORMA_INVOICE`; lock customer `FOR UPDATE` on credit-limit check; require `APPROVE_HIGH_VALUE` for `creditLimitOverride` per `NEW-CP-15`), `NEW-CP-12` (block `reverseSalesDocument` if `customer_advance_allocations` exist).
        - `receivablesService.ts:475-505,690-740,770-790,945-990,1300-1320,1465-1520,1850-2025,2120-2140`: Fix `UHR-19` (remove `ORDER BY code ASC LIMIT 1` header fallback; map Customer VDS strictly to `1125`/`1145`/`1140`, NEVER `2130`/`2120`), `NEW-CP-09` (map Customer Advance Liability to `2152`/`2150`, never `2000`/`2120`), `NEW-CP-06` (include `tds_deducted_poisha + vds_deducted_poisha` in `getArAgeing` receipt unapplied credit & `getCustomerStatement` credits + include `customer_advance_allocations` in `getCustomerStatement`), `NEW-CP-11` (reject duplicate `documentId` in `postSalesReceipt`/`allocateSalesReceipt`), `NEW-CP-20` (verify `advance_id` on replay), `UHR-20` (allocate `CADV` via `number_sequences`).
     2. **Purchases, PO/GRN, Import BoE, PSR & AP**:
        - `purchaseService.ts:109-160,770-790,1080-1150,1250-1360,2390-2415,2555-2600,2715-2735,2850-2950,3125-3526` + `routes/purchases.ts:70-110,725-760`:
          - Fix `NEW-CP-01`: Align ALL PO/GRN SQL queries (`:3158-3526`) with `0027:328-424` (`po_date`, `gross_poisha`, `quantity`, `received_quantity`, `billed_quantity`, `tax_rate_bps`, `grn_date`, `challan_no`, `company_id`, `line_no`, `description_en`, valid statuses `'OPEN'`/`'RECEIVED'`).
          - Fix `UHR-13` + `NEW-05`: Call `validateThreeWayMatch` inside `postPurchaseDocument`, increment `purchase_order_lines.billed_quantity`, scope `UPDATE purchase_order_lines` by `AND po_id = $3 AND company_id = $4`, and replace `Math.random()` (`:3134,3372`) with `allocatePurchaseNumber`.
          - Fix `NEW-CP-05`: Add `supplierPsrMissing` to `routes/purchases.ts` Zod schema, query `parties.psr_verified` in `loadParty`, pass it in `postPurchaseDocument`, and persist `psr_penalty_applied`/`base_rate_bps` in `insertTaxEvidence`.
          - Fix `NEW-CP-04` & `UHR-20`: Require `boeNumber`, `boeDate`, `customHouseCode` for `IMPORT_BOE`; fix `NEW-CP-13` (require `originalDocumentId`/`debitReason` on `DEBIT_NOTE`, verify original bill & remaining balance, prevent positive `REVERSE_CHARGE` liability creation); fix `NEW-CP-12` (block `reversePurchaseDocument` if `supplier_advance_allocations` or posted `DEBIT_NOTE`s exist); fix `routes/purchases.ts:729-752` (`Date.now()` idempotency fallback).
        - `payablesService.ts:500-615,740-755,1050-1070,1860-1900,2020-2055,2245-2295,2425-2470`: Fix `NEW-CP-03` (subtract `supplier_advance_allocations` and posted `DEBIT_NOTE`s and exclude `DEBIT_NOTE` rows in `lockBills`, `loadBillsForPreview`, `listOpenBills`), `NEW-CP-15` (enforce BDT 50k/100k cash limit when `bank.kind === 'CASH'`), `NEW-CP-12` (cancel pre-issued `DRAFT` `treasury_certificates` on `reversePurchasePayment` + `FOR UPDATE`), `NEW-CP-13` (`getSupplierStatement` negative credit for `DEBIT_NOTE` + include `supplier_advance_allocations`), `NEW-CP-10` (as-of withholding proof), `NEW-CP-20` (bill-level VDS fallback row).
        - `supplierAdvanceService.ts:295-455,480-620`: Fix `NEW-CP-08` (use `1160`, NEVER `1140 Input VAT`!), `UHR-14` (use `2140` TDS Payable—NEVER `2130`/`2120`—and insert `purchase_withholding_liabilities` on TDS), `NEW-CP-15` (enforce `approval_thresholds` / maker-checker), `NEW-CP-13` (exclude `DEBIT_NOTE`s in `applySupplierAdvanceToBill`), check `idempotency_key` before posting, and use `number_sequences` `SUPPLIER_ADVANCE`.
     3. **Treasury (`treasuryService.ts` + `routes/treasury.ts`)**:
        - Fix `NEW-CP-02` (`:714-759`): When `postTreasuryChallan` processes a liability that already has an active pre-issued `DRAFT` `treasury_certificates` row (`challan_id IS NULL`), `UPDATE` that existing row with `challan_id` and `certificate_date` instead of crashing on `23505` duplicate `INSERT`!
        - Fix `NEW-CP-14` (`:1752`): Reject `REVERSE_CHARGE` in `issueSupplierMushak66Certificate`.
        - Fix `NEW-CP-10` (`:1525-1560`), `NEW-CP-18` (truncate/validate `cancellation_reason` <= 500 chars; enforce 64-char `certificateNumber`, `Idempotency-Key`, audit log, and party/doc validation on `recordCustomerMushak66`; match VDS economic code `'1133'` / `'1141'` accurately).
     4. Post `@coordinator [done]`.

2. **`inventory-mushak43`**
   - **OWNED FILES (ONLY):** `server/src/inventory/stockCountService.ts`, `server/src/inventory/inventoryService.ts`, `server/src/inventory/mushak43Service.ts`, `server/src/routes/inventory.ts`
   - **FORBIDDEN:** All other files.
   - **INSTRUCTIONS (windowed reads <=160 lines):**
     1. `stockCountService.ts:155-185,385-455,480-705`: Fix `B-02` (remove non-existent `items.purchase_price_poisha` query), `B-03` (remove non-existent `accounts.is_group` query, use `5215`/`5100`), `B-19` (use `number_sequences` instead of `COUNT(*)+1`, remove `LIMIT 100` truncation, sort `stock_balances` lock IDs, fix item status check, fix negative `systemValue` sign inversion, truncate `idempotency_key` under 200 chars), and `B-20` (reject malformed `unitCostBdt`).
     2. `inventoryService.ts:930-1050,1115,1310-1455,1975-1985` + `routes/inventory.ts:305-330,425-460`:
        - Fix `B-06`: Fix `reverseStockCommand` so each movement reverses against its own `movement.item_id` (not `rows[0].item_id`), block reversing commercial-document movements (`SALES`, `GRN`, `MANUFACTURING`), and require `REVERSE_POSTED_JOURNAL` on `POST /inventory/commands/:commandId/reverse`!
        - Fix `B-16`: Enforce open-period validation on `TRANSFER` and zero-value movements.
        - Fix `B-19` (`:1977-1981`): Clear stranded `value_poisha` when returning full quantity on purchase debit note.
     3. `mushak43Service.ts:325-495,510-530,810-820,890-1190`:
        - Fix `B-04`: Align COA codes to `defaultCoa.ts` (`1132` Raw Materials, `1134` WIP, `1130`/item's `inventory_account_id` Finished Goods, `5135` Manufacturing Labor & Overhead Absorbed, `5215` Abnormal Wastage Expense — NEVER `1310`, `1320`, or `5210` Office Supplies!).
        - Fix `B-05`: Cost raw-material consumption at actual weighted-average `stock_balances` unit cost (preventing balance clamping divergence).
        - Fix `UHR-18` & `F-04`: When `totalVatClawbackPoisha > 0n` (wastage > 10%), post `DR 5215 / CR 1140 Input VAT` and expense abnormal wastage cost rather than capitalizing it into Finished Goods (IAS 2.16(a)); compute input cost drift against declared Mushak 4.3 `rate_per_unit_poisha` and return `priceDriftExceeded: true` when `> 750` bps (`7.5%`).
        - Fix `B-10` & `B-11`: Enforce `OVERRIDE_NEGATIVE_STOCK` permission (`routes/inventory.ts:427-456`) and require `overrideReason` when `allowNegativeStock = true`; aggregate duplicate `rawItemId` ingredients in deterministic sorted lock order; block `DRAFT` or expired declarations; guard zero-cost lines and ISO dates.
     4. Post `@coordinator [done]`.

3. **`payroll-auth-hardening`**
   - **OWNED FILES (ONLY):** `server/src/routes/payroll.ts`, `server/src/payroll/payrollService.ts`, `server/src/auth/memberService.ts`, `server/src/auth/invitationService.ts`, `server/src/auth/rateLimit.ts`, `server/src/auth/loginService.ts`, `server/src/auth/accountService.ts`, `server/src/routes/auth.ts`, `server/src/routes/organisations.ts`, `server/src/app.ts`
   - **FORBIDDEN:** All other files.
   - **INSTRUCTIONS (windowed reads <=160 lines):**
     1. **Payroll (`routes/payroll.ts` + `payrollService.ts`)**:
        - `routes/payroll.ts:105-329`: Fix `UHR-09` — add `requireVerifiedEmail(request)` on all mutating routes and explicit `permission` on ALL 13 endpoints / 14 registrations (`VIEW_REPORTS` or `VIEW_LIMITED_REPORTS`? Check `permissions.ts:13-30`: `VIEW_REPORTS` for GETs, `MANAGE_MASTERS_AND_COA` for employees, `CREATE_COMMERCIAL_DRAFT` for draft/loans, `APPROVE_HIGH_VALUE` for `approve`, `POST_TO_GL` for `post`/`disburse`, `EXPORT_DATA` for BEFTN/MFS exports) + support `Idempotency-Key` on `POST` mutations.
        - `payrollService.ts:25-35,220-230,365-485,635-795,865-1248`:
          - Fix `UHR-03` (`:1006-1055`): pass `formatPoishaAsBdt(...)` into `postSystemJournalWithinTransaction`.
          - Fix `UHR-09` COA 6-way collision (`:367-404`): map to `defaultCoa.ts` (`5205` Salaries/Staff Benefits, `2141` Salary TDS Payable, `2142` PF Payable, `2170` Net Salaries Payable — NEVER `5310..5340`, `2150`, `2160`).
          - Implement ITA 2023 s.86 progressive monthly AIT calculation from `tax_slabs_2024` (when `adj?.tdsPoisha` isn't manually overridden) and correct festival bonus default (`10000` bps = 100% basic per Labour Rules 2015 Rule 111(5) or explicit input rate).
          - Persist `created_by` on `payroll_runs`, enforce maker-checker `created_by !== actorUserId` in `approvePayrollRun`, clear `approved_by`/`approved_at` if re-drafted, require `status === 'APPROVED'` in `postPayrollRun`, require a valid `bankAccountId` in `disbursePayrollRun` and post `DR 2170 / CR Bank GL` inside `withTransaction`!
          - Fix `NEW-CP-17` (`:224,1162-1248`): block BEFTN/MFS export of `DRAFT` runs, reject/avoid truncating amounts `>= 100M BDT`, require actual bank/branch fields instead of hardcoded `'BRAC Bank Ltd.'`, use `formatPoishaAsBdt` + `escapeCsvCell` formula sanitization.
     2. **Auth Hardening (`app.ts`, `auth/*`, `routes/auth.ts`, `routes/organisations.ts`)**:
        - Fix `UHR-21` & `B-07`, `B-08`, `B-18`: configure `trustProxy` safely in `app.ts` / `config.ts`; scope `memberService.ts:68-73` session revocation to `AND current_organisation_id = $2`; block `ADMIN` from modifying/removing `OWNER` (`B-07`: `memberService.ts:47-56`) and revoke `company_memberships` on member removal (`B-08`); preserve `role_override` on conflict in `invitationService.ts:555-556` and check `canAssignRole(actor.role, row.role)` on resend/revoke; make `rateLimit.ts:22-43` atomic (`INSERT ... ON CONFLICT DO UPDATE` preventing `23505` TOCTOU race); add rate limit + session rotation to `POST /auth/change-password` (`routes/auth.ts:286-306`), add `clearRateLimit` to `reset-password` & `invitations/accept`, add `Retry-After` + target email/org bucketing to `routes/organisations.ts:142,188`.
     3. Post `@coordinator [done]`.

### COORDINATOR VERIFICATION GATE
Run `npm run typecheck && npm run lint && npm run test:unit`.
If PostgreSQL is running locally (`127.0.0.1:5433`), run `npm run migrate && npm run test:server` and verify sales, purchases, treasury, payroll, inventory, and banking integration suites pass!
```

---

### MICRO-WAVE 1D: Reports, Registers, Statements, Income Tax, Section 177 & Truthful 9-Tab Audit Pack (2 Workers)

```markdown
You are the Coordinator running on Orchestrator (Neon). Use `/swarm` to execute **Micro-Wave 1D** of Fintuity ERP rescue.
Leave `model` omitted in `swarm{action:"add"}` so workers inherit Orchestrator (Neon); add NO monitor worker.

### PRE-FLIGHT CHECK (Coordinator)
Run `git status --short && npm run typecheck` to confirm Wave 1C baseline, then launch 2 parallel workers:

### SWARM WORKERS (`2` Parallel Workers)

1. **`registers-statements-incometax`**
   - **OWNED FILES (ONLY):** `server/src/reports/registers.ts`, `server/src/reports/statements.ts`, `server/src/reports/incomeTaxService.ts`
   - **FORBIDDEN:** All other files.
   - **INSTRUCTIONS (windowed reads <=160 lines):**
     1. Read `server/src/reports/registers.ts:75-190,415-610,1070-1120,1410-1595,1620-1925`:
        - Fix **`UHR-04` (`getVatReturnDraft`, `:570-578`)** using ACTUAL schema from `0008:264-321` & `0020:1-51`: query `SUM(tax_poisha)` and `certificate_date` with `direction = 'RECEIVED' AND certificate_type = 'VDS' AND status <> 'CANCELLED'` (NEVER non-existent `amount_poisha` or `'RECORDED'`). Also include Note 27 abnormal wastage VAT clawback from `production_batches.vat_rebate_clawback_poisha` (`UHR-18`).
        - Fix **`NEW-BR-02` & `NEW-BR-03` (`getMushak610Report`, `getMushak621Report`, `:1710-1910`)**: replace `p.address` with `COALESCE(NULLIF(p.address_en, ''), p.address_bn)` and replace `l.line_subtotal_poisha` with `l.line_base_poisha`.
        - Fix **`UHR-15` (`:86,115,181,425,1078,1107,1717,1741,1886,1909`)**: use temporal as-of reversal cutoff (`(status <> 'REVERSED' OR reversed_at::date > $asOf)`) instead of current mutable status.
        - Fix **`UHR-16` (`createMushak65Transfer`, `:1489-1570`)**: wrap stock transfer and `inventory_branch_transfers` insert in a single `withTransaction` and validate `isValidIsoDate(transferDate)`; respect `branchId` scope across `getMushak65Report`, `getMushak68Report`, `getMushak610Report`, `getMushak621Report`, `getWithholdingRegisterReport`, and `withholdingTotals` (`NEW-BR-29`).
     2. Read `server/src/reports/statements.ts:65-95,945-1185`:
        - Fix **`UHR-17` (`:952-963`)**: propagate P&L errors (never swallow into `0n`), populate real `indirectMethod.adjustments` (e.g., depreciation, non-cash movements) and explicit working-capital changes instead of blind `WC_ADJ` plug.
        - Fix **`NEW-BR-18` (`equitySlice`, `:1103-1178`)**: exclude `source_module = 'CLOSING'` journals from `Owner transactions` / period movement separation so profit for the period does not vanish to `0` after fiscal-year close; align Customer VDS account lookup to check `1125` alongside `1145`.
     3. Read `server/src/reports/incomeTaxService.ts:130-385`:
        - Fix **`NEW-BR-01` (`:277-302`)**: query real table `fixed_asset_depreciation_runs` (`posting_date`, `total_ifrs_depr_poisha`, `total_tax_depr_poisha`) and `fixed_assets.cost_poisha` (NEVER `asset_depreciation_lines`, `asset_depreciation_runs`, or `acquisition_cost_poisha`).
        - Fix **`NEW-BR-05` (`:349`)**: query `j.status IN ('POSTED', 'REVERSED')`.
        - Fix **`NEW-BR-15`**: apply statutory BDT 3 Crore gross-receipts threshold before enforcing s.163 minimum turnover tax, compute 3rd Schedule tax depreciation & DTL/DTA honestly from `fixed_assets.tax_third_schedule_rate_bps` / `tax_wdv_poisha`, and query `petty_cash_vouchers` + cash `purchase_payments` > BDT 50,000 for live s.30/s.55 disallowances!
     4. Post `@coordinator [done]`.

2. **`withholding-export-routes`**
   - **OWNED FILES (ONLY):** `server/src/reports/withholdingService.ts`, `server/src/reports/export.ts`, `server/src/company/csv.ts`, `server/src/routes/reports.ts`, `server/src/routes/companySetup.ts`
   - **FORBIDDEN:** All other files (do NOT modify `server/tests/unit/emailAndExport.test.ts`; preserve its exact worksheet/header/structural assertions!).
   - **INSTRUCTIONS (windowed reads <=160 lines):**
     1. Read `server/src/reports/withholdingService.ts:240-505,710-880,900-1175`:
        - Fix **`UHR-07` (`NEW-02`, `:1035-1057,1167`)**: query real `j.entry_hash, j.prev_hash` in `getStatementDrillDown` and invoke `verifyCompanyJournalHashChain` instead of hashing strings on the fly!
        - Fix **`NEW-BR-05` (`:938,960,1029`)**: use `j.status IN ('POSTED', 'REVERSED')`.
        - Fix **`UHR-16` & `NEW-BR-16` (`:240-502,712-740`)**: wrap `generateSection177Return` in `withTransaction`, exclude `l.status = 'REVERSED'` liabilities (`:281`), compute real payroll TDS compliance status instead of hardcoding `'UNDEPOSITED_TDS'`, enforce `DRAFT -> VERIFIED` + maker-checker (`prepared_by !== actorUserId`) in `verifySection177Return`, require `current.status === 'VERIFIED'` + explicit challan/acknowledgement reference in `submitSection177Return` (never overwriting `verified_by` or fabricating `ACK-177-...`), fix Level 3 Cartesian product (`NEW-BR-27`), and sanitize CSV/XLSX cells (`NEW-BR-10`).
     2. Read `server/src/reports/export.ts:50-75,380-405,870-1777` & `server/src/company/csv.ts:70-85`:
        - Fix **`NEW-BR-10`**: ensure `cell()` (`export.ts:66-69`) and `escapeCsvCell` (`csv.ts:78-80`) neutralize spreadsheet formula prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`). Fix AR/AP Ageing CSV `TOTAL` column alignment (`export.ts:391`).
        - Fix **`UHR-06` & `NEW-BR-06` (`export.ts:872-1777`)**: remove hardcoded `'130958472638'` (`:885`), remove swallowed `catch {}` errors when `db` is passed, delete **all** multi-crore synthetic numbers across Tabs 1–9 (including hardcoded lines inside Tabs 1, 2, 3, 4 when `pnl`/`bs`/`cf` succeed!), call real `verifyCompanyJournalHashChain`, scope Tab 9 `journal_lines` to the fiscal year's date range (`fromDate..toDate`), fix Tab 6 Base Value vs VAT columns and Tab 7 TIN/BIN/payroll Sec 86 (`NEW-BR-28`). **CRITICAL TEST INVARIANT**: When `db` is omitted (`server/tests/unit/emailAndExport.test.ts:189` calls `generateNineTabAuditPackBuffer(companyId, fiscalYearId)` without `db`), emit clean `'0.00'` structural skeleton rows containing the exact section labels expected by `emailAndExport.test.ts:210-282` (`'BALANCED'`, `'Operating Profit or Loss (EBIT)'`, `'TOTAL ASSETS'`, etc.) with **zero invented currency figures**.
     3. Read `server/src/routes/reports.ts:105-120,515-710` & `server/src/routes/companySetup.ts:195-210`:
        - Fix `UHR-06` / `NEW-BR-26` on `/companies/:companyId/reports/audit-pack/:fiscalYearId` (`:516-526`): validate params with `parseInput`, enforce `assertExportable`, sanitize `fiscalYearId` filename, and log `writeAuditEvent`.
        - Fix `UHR-16` (`:579-627,671-685`): require `POST_TO_GL` + `requireVerifiedEmail` + `actorUserId` on `verifySection177Return` and `Mushak 6.5` creation, and log audit events.
        - Fix `FE-03` (`:697-705`): parse corporate tax query parameters (`entityProfile`, overrides) cleanly in `GET /reports/corporate-tax` AND add `GET /companies/:companyId/reports/ita-section30-audit` returning live ledger violations (`cashOver50kPoisha`, `unverifiedPsrExpensePoisha`, `unverifiedVdsExpensePoisha`, `bookDepreciationPoisha`, `taxDepreciation3rdSchedulePoisha`, `aitSettledPoisha`).
        - Fix `B-18` (`routes/companySetup.ts:196-208`): add `requireVerifiedEmail` on `PATCH /onboarding`.
     4. Post `@coordinator [done]`.

### COORDINATOR VERIFICATION GATE
Run `npm run typecheck && npm run lint && npm run test:unit` (ensuring `emailAndExport.test.ts` passes!). If PostgreSQL is running locally, run `npm run test:server` across all integration tests.
```

---

### MICRO-WAVE 2: Frontend P0 API Contracts, `6.1 Terra` Design Fix, Connected Primitives & Sandbox Login (3 Workers)

```markdown
You are the Coordinator running on Orchestrator (Neon). Use `/swarm` to execute **Micro-Wave 2** of Fintuity ERP rescue.
Leave `model` omitted in `swarm{action:"add"}` so workers inherit Orchestrator (Neon); add NO monitor worker.

### PRE-FLIGHT CHECK (Coordinator)
Run `git status --short && npm run typecheck` to confirm clean Wave 1D backend baseline, then launch 3 parallel workers:

### SWARM WORKERS (`3` Parallel Workers)

1. **`fe-api-contracts`**
   - **OWNED FILES (ONLY):** `src/payroll/api.ts`, `src/setup/api.ts`, `src/reports/api.ts`, `src/purchases/api.ts`, `src/auth/api.ts`
   - **FORBIDDEN:** All other files.
   - **INSTRUCTIONS:**
     1. `src/payroll/api.ts:205-275`: Fix `FE-01` by removing double `JSON.stringify(payload)` at `:210,218,231,267` (pass plain objects to `apiRequest`, which already stringifies at `src/auth/api.ts:101`). Fix `:252-259` to use `${API_BASE}/...` instead of hardcoded `/api/v1/...`. Add safe handling for WPPF/tax-slab methods.
     2. `src/setup/api.ts:484-565`: Fix `FE-04` (`approveTaxPolicy`) — **DELETE `'2110'` from Output VAT lookup at `:501`** (`2110` is Trade Accounts Payable; Output VAT is `2120`!), require `2150` / `2152`-excluded `NONE` liability (`2150` Reverse-Charge VAT, never header `2000`), and accept explicit authenticated reviewer parameters instead of hardcoding `'Statutory Tax Counsel'`.
     3. `src/reports/api.ts:640-706`: Align `getCorporateTaxSchedule` with `GET /companies/:companyId/reports/corporate-tax` (`{ schedule }` response shape + query params) and add `getItaSection30Audit(companyId, query)` calling `GET /companies/:companyId/reports/ita-section30-audit` plus `auditPackUrl`.
     4. `src/purchases/api.ts`: Add typed PO & GRN API methods (`listPurchaseOrders`, `createPurchaseOrder`, `listGoodsReceivedNotes`, `createGoodsReceivedNote`) matching `/companies/:companyId/purchases/orders` and `/grns`.
     5. `src/auth/api.ts:240-260`: Add `'REOPEN_PERIOD'` to `ALL_SERVER_PERMISSIONS`, and add `sandboxLogin()` calling `POST /api/v1/auth/sandbox-login`.
     6. Post `@coordinator [done]`.

2. **`fe-terra-primitives`**
   - **OWNED FILES (ONLY):** `tailwind.config.js`, `src/components/ui/ConnectedDocumentHeader.tsx` (CREATE), `src/components/ui/GuidedBannerCard.tsx`, `src/components/ui/WorkstationVisuals.tsx`, `src/shell/PageHeader.tsx`
   - **FORBIDDEN:** `index.html`, `src/security/csp.ts`, all `src/pages/**`. Never use `lv-*`, `LedgerVault`, `JetBrains Mono`, `Inter`, or raw slate/blue hex (`#F8FAFC`, `#1D4ED8`). Strictly follow `DESIGN.md` **Quiet Ledger — 6.1 Terra Edition** (`ql-*`, `.ql-num`, `.ql-money`, `>= 12px`, Bangla safety).
   - **INSTRUCTIONS:**
     1. `tailwind.config.js:207-214`: Fix `DESIGN-01` by adding `'ql-card': 'var(--ql-radius-card)'` under `borderRadius` so all 26 `rounded-ql-card` elements render crisp `14px` radii instead of `0px`.
     2. Create `src/components/ui/ConnectedDocumentHeader.tsx` (<300 lines) styled 100% with `ql-*` Terra tokens exporting:
        - `ConnectedDocumentHeader` (breadcrumb, document number in `.ql-num`, status badge, **1 primary action CTA**, secondary actions, `StatusStepperRibbon`, and Odoo-style `SmartButtonBar`)
        - `CollapsibleStatutoryGlDrawer` (1-line summary bar expanding to show GL & statutory breakdown)
        - `InlineSlideOverDrawer` (accessible `ql-card` / `rounded-ql-modal` slide-over drawer)
        - `MasterDetailSplitLayout` (`320px` master list rail + flexible connected detail pane)
     3. `src/components/ui/GuidedBannerCard.tsx`: Replace body with `export function GuidedBannerCard() { return null; }`.
     4. `src/components/ui/WorkstationVisuals.tsx:333-506`: Replace `BalanceBeamSvg`'s large scale illustration with a clean 1-line balanced status badge (`ql-badge-success` / `ql-badge-danger`) preserving `BalanceBeamSvg` & `BalanceBeamSvgProps` signatures so callers remain 100% compatible.
     5. `src/shell/PageHeader.tsx:1-95`: Keep `description` to 1 concise line and cap non-status badges cleanly while preserving `title` and status badges (required by `tests/reports-render-smoke.test.ts`).
     6. Post `@coordinator [done]`.

3. **`fe-topbar-sandbox-dashboard`**
   - **OWNED FILES (ONLY):** `src/shell/AppTopBar.tsx`, `src/preferences/AppPreferences.tsx`, `src/core/storage/preferences.ts`, `src/auth/AuthContext.tsx`, `src/pages/auth/LoginPage.tsx`, `src/pages/dashboard/DashboardPage.tsx`, `src/pages/dashboard/DashboardChartsAndRadar.tsx`, `server/src/routes/auth.ts` (ADD ONLY `POST /auth/sandbox-login`, gated strictly to `!isProduction && config.allowSandboxLogin`)
   - **FORBIDDEN:** `index.html`, `src/security/csp.ts`, `src/ErpShell.tsx`.
   - **INSTRUCTIONS (windowed reads <=160 lines):**
     1. `src/shell/AppTopBar.tsx:28-55,240-275,395-435,525-545`: Remove `EXPERIENCE_LENSES` switcher in BOTH top bar (`:244-268`), user dropdown (`:401-426`), and help modal (`:531`). Replace top bar slot with a compact **Quick-Create Strip** (`+ Invoice`, `+ Bill`, `Reconcile`, `Cmd+K`) using `ql-*` Terra classes.
     2. `src/preferences/AppPreferences.tsx` & `src/core/storage/preferences.ts`: Keep `ExperienceMode` type export for compatibility while ensuring `'accountant'` default and clean behavior.
     3. `server/src/routes/auth.ts` + `src/auth/AuthContext.tsx` + `src/pages/auth/LoginPage.tsx`: Add `POST /api/v1/auth/sandbox-login` strictly gated behind `NODE_ENV !== 'production' && process.env.ALLOW_SANDBOX_LOGIN === 'true'` signing into bootstrapped `admin@fintuity.local`, and wire an optional **"Enter Live Sandbox Workspace"** button in `LoginPage.tsx` (without touching `src/ErpShell.tsx`).
     4. `src/pages/dashboard/DashboardPage.tsx` & `DashboardChartsAndRadar.tsx`: Remove `experienceMode` conditional prose/toggles (`:547-562,620,838,1156`; `:240,941`) while keeping 100% live API metrics and `ql-terra-cash-panel` / `ql-card` layout.
     5. Post `@coordinator [done]`.

### COORDINATOR VERIFICATION GATE
Run `npm run typecheck && npm run lint && npm test` (verifies `design-system-purity.test.ts` and all SSR smoke tests pass!).
```

---

### MICRO-WAVE 3: Connected Sales (O2C) & Purchases (P2P + PO/GRN + 3-Way Match) UI (2 Workers)

```markdown
You are the Coordinator running on Orchestrator (Neon). Use `/swarm` to execute **Micro-Wave 3** of Fintuity ERP rescue.
Leave `model` omitted in `swarm{action:"add"}` so workers inherit Orchestrator (Neon); add NO monitor worker.

### PRE-FLIGHT CHECK (Coordinator)
Run `git status --short && npm run typecheck` to confirm Wave 2 baseline, then launch 2 parallel workers:

### SWARM WORKERS (`2` Parallel Workers)

1. **`fe-sales-o2c`**
   - **OWNED FILES (ONLY):** `src/pages/sales/InlineReceiptDrawer.tsx` (CREATE), `src/pages/sales/InvoiceFormPanel.tsx`, `src/pages/sales/DocumentDetailPanel.tsx`, `src/pages/sales/SalesPage.tsx`
   - **FORBIDDEN:** `src/pages/shared/bdTaxScenarios.ts` (keep intact for `ageingBucketLabel`!).
   - **INSTRUCTIONS (Extract-Then-Wire, windowed reads <=160 lines, `6.1 Terra` `ql-*` tokens):**
     1. Create `src/pages/sales/InlineReceiptDrawer.tsx` (<280 lines) using `InlineSlideOverDrawer` to record a customer collection + optional s.89 AIT / Mushak 6.6 VDS directly from an open invoice (`salesApi.createReceipt` + `salesApi.postReceipt`) without leaving the detail pane.
     2. `src/pages/sales/InvoiceFormPanel.tsx:830-910,1560-1580`: Remove the 5-button `SALES_TAX_SCENARIOS` picker card (`:833-903`) and `noviceTip`/`accountantNote`/`cfoInsight` prose, wrap tax/GL preview cleanly inside `CollapsibleStatutoryGlDrawer` below the existing `SpreadsheetGrid` + `entryAutomation` table, and fix float math (`:423`) with integer poisha helpers (`src/core/money.ts`).
     3. `src/pages/sales/DocumentDetailPanel.tsx:1-250`: Integrate `ConnectedDocumentHeader` (Status Stepper + `SmartButtonBar` + `[ Record Receipt ]` CTA opening `InlineReceiptDrawer`).
     4. `src/pages/sales/SalesPage.tsx:30-65,300-630`: Remove `experienceMode` lecture notices and footer lecture card (`:607-625`), consolidate the 8 tabs (`:38-49`) cleanly, and wrap the list + `DocumentDetailPanel` in `MasterDetailSplitLayout`.
     5. Post `@coordinator [done]`.

2. **`fe-purchases-p2p`**
   - **OWNED FILES (ONLY):** `src/pages/purchases/InlineSupplierPaymentDrawer.tsx` (CREATE), `src/pages/purchases/PurchaseFormPanel.tsx`, `src/pages/purchases/PurchaseDetailPanel.tsx`, `src/pages/purchases/PurchasesPage.tsx`
   - **FORBIDDEN:** `src/pages/shared/bdTaxScenarios.ts`.
   - **INSTRUCTIONS (Extract-Then-Wire, windowed reads <=160 lines, `6.1 Terra` `ql-*` tokens):**
     1. Create `src/pages/purchases/InlineSupplierPaymentDrawer.tsx` (<280 lines) using `InlineSlideOverDrawer` to record vendor payment inline with pre-filled balance, VDS/TDS withholding preview, and BDT 50k/100k cash channel validation.
     2. `src/pages/purchases/PurchaseFormPanel.tsx:895-960,1745-1770`: Remove the 9-button `PURCHASE_TAX_SCENARIOS` picker card (`:910-945`), move GL/statutory breakdown into `CollapsibleStatutoryGlDrawer` below `SpreadsheetGrid`, wire `supplierPsrMissing` flag clearly, and replace float math (`:510-599`) with integer poisha helpers.
     3. `src/pages/purchases/PurchaseDetailPanel.tsx:1-260`: Integrate `ConnectedDocumentHeader`, 1-line **3-Way Match Verification Strip**, and `[ Pay Bill ]` opening `InlineSupplierPaymentDrawer`.
     4. `src/pages/purchases/PurchasesPage.tsx:35-65,220-527`: Remove `<Notice>` `experienceMode` lecture (`:389-400`), add PO & GRN creation/listing workspace wired to `purchasesApi.listPurchaseOrders`/`createPurchaseOrder`/`listGoodsReceivedNotes`/`createGoodsReceivedNote`, consolidate tabs, and apply `MasterDetailSplitLayout`.
     5. Post `@coordinator [done]`.

### COORDINATOR VERIFICATION GATE
Run `npm run typecheck && npm run lint && npm test`.
```

---

### MICRO-WAVE 4: Xero Split-Screen Banking, Treasury 3-Step Pipeline, Inventory/Mushak 4.3 & Payroll/Ledger Polish (2 Workers)

```markdown
You are the Coordinator running on Orchestrator (Neon). Use `/swarm` to execute **Micro-Wave 4** of Fintuity ERP rescue.
Leave `model` omitted in `swarm{action:"add"}` so workers inherit Orchestrator (Neon); add NO monitor worker.

### PRE-FLIGHT CHECK (Coordinator)
Run `git status --short && npm run typecheck` to confirm Wave 3 baseline, then launch 2 parallel workers:

### SWARM WORKERS (`2` Parallel Workers)

1. **`fe-banking-treasury`**
   - **OWNED FILES (ONLY):** `src/pages/banking/XeroReconcileFeedPanel.tsx` (CREATE), `src/pages/banking/BankingPage.tsx`, `src/pages/banking/MfsSettlementStudioPanel.tsx`, `src/pages/treasury/TreasuryPage.tsx`, `src/pages/compliance/ComplianceCalendarPage.tsx`
   - **FORBIDDEN:** All other files. MUST preserve exports (`ImportPanel`, `LineWorkbenchPanel`, `ReconciliationPanel`, `FeeRulesPanel`, `TransfersPanel`) and synchronous SSR rendering in `BankingPage.tsx` for `tests/banking-render-smoke.test.ts`!
   - **INSTRUCTIONS (windowed reads <=160 lines, `6.1 Terra` `ql-*` tokens):**
     1. Create `src/pages/banking/XeroReconcileFeedPanel.tsx` (<330 lines): 2-column split reconciliation rows (Left = Bank/MFS statement line, Center = 1-click `[ OK ]`, Right = `Match | Create | Transfer | Workbench`).
     2. `src/pages/banking/BankingPage.tsx:130-503`: Consolidate 9 tabs (`:139-149`) cleanly into 4 primary workspaces (`Reconcile Feed`, `Accounts & Transfers`, `MFS Studio`, `PDC & Petty Cash`) while keeping `ImportPanel`/`LineWorkbenchPanel`/`ReconciliationPanel`/`FeeRulesPanel`/`TransfersPanel` accessible and preserving synchronous SSR safety for `tests/banking-render-smoke.test.ts`; fix float math in `MfsSettlementStudioPanel.tsx:110-118`.
     3. `src/pages/treasury/TreasuryPage.tsx:35-60,245-265,1055-1075,1605-1625,1970-2208`: Remove `experienceMode` lecture prose (`:252-254,1065`), fix float math (`:1612-1613`), and streamline the 5 tabs into a clear `Pending VDS/TDS -> A-Challan -> Mushak 6.6` workflow.
     4. `src/pages/compliance/ComplianceCalendarPage.tsx:1-180,950-1125`: Remove verbose prose blocks and link deadline rows cleanly to target actions.
     5. Post `@coordinator [done]`.

2. **`fe-inventory-payroll-ledger`**
   - **OWNED FILES (ONLY):** `src/pages/inventory/InventoryPage.tsx`, `src/pages/inventory/Mushak43Page.tsx`, `src/pages/payroll/PayrollPage.tsx`, `src/pages/ledger/LedgerPage.tsx`, `src/pages/close/ClosePage.tsx`, `src/pages/setup/CompanySetupPage.tsx`, `src/pages/masters/MasterDataPage.tsx`, `src/pages/audit/AuditLogPage.tsx`
   - **FORBIDDEN:** All other files.
   - **INSTRUCTIONS (windowed reads <=160 lines, `6.1 Terra` `ql-*` tokens):**
     1. `src/pages/inventory/Mushak43Page.tsx:110-130,200-245,550-775,920-1005` & `InventoryPage.tsx`: Delete the synthetic `'Sample Manufactured SKU'` (`:206,610`) and guide simulator (`:116-118,596-770`), remove `experienceMode` conditionals, and replace float math (`BigInt(Math.round(Number(...)*100))`) with `src/core/money.ts` BigInt parsing.
     2. `src/pages/payroll/PayrollPage.tsx:80-150,400-440,740-775,1215-1230,1970-1985`: Replace hardcoded `wppfNetProfitBdt = '12000000'` & `gratuityProvisionBdt = '850000'` (`:103-105`) with live P&L / honest `'0'` initial state, remove nonexistent `/payroll/wppf` silent `.catch`, add `bankAccountId` selector on Disbursement modal, add `StatusStepperRibbon` on runs, add `'noopener,noreferrer'` on `window.open` (`:406,412,418`), and replace float math with BigInt parsing.
     3. `src/pages/ledger/LedgerPage.tsx:30-45,750-765` (+ `ClosePage.tsx`, `CompanySetupPage.tsx`, `MasterDataPage.tsx`, `AuditLogPage.tsx`): Remove `GuidedBannerCard` import/render (`LedgerPage.tsx:35,755`) and any `experienceMode` lecture clutter.
     4. Post `@coordinator [done]`.

### COORDINATOR VERIFICATION GATE
Run `npm run typecheck && npm run lint && npm test` (confirming `banking-render-smoke.test.ts` and `design-system-purity.test.ts` pass!).
```

---

### MICRO-WAVE 5: Decomposing `ReportsPage.tsx` (< 40 KB Gzip) & Purging Hardcoded Tax/Register Fallbacks (2 Workers)

```markdown
You are the Coordinator running on Orchestrator (Neon). Use `/swarm` to execute **Micro-Wave 5** of Fintuity ERP rescue.
Leave `model` omitted in `swarm{action:"add"}` so workers inherit Orchestrator (Neon); add NO monitor worker.

### PRE-FLIGHT CHECK (Coordinator)
Run `git status --short && npm run typecheck` to confirm Wave 4 baseline, then launch 2 parallel workers:

### SWARM WORKERS (`2` Parallel Workers)

1. **`fe-reports-extract`**
   - **OWNED FILES (ONLY):** `src/pages/reports/CorporateTaxItaPanel.tsx` (CREATE), `src/pages/reports/VatMushakRegistersPanel.tsx` (CREATE)
   - **FORBIDDEN:** Do NOT edit `ReportsPage.tsx` here (Worker 2 owns `ReportsPage.tsx`!).
   - **INSTRUCTIONS:**
     1. Read `src/pages/reports/ReportsPage.tsx` in targeted windows (`1180..1500` and `1501..2200` — read-only!) to inspect exact JSX props/callbacks for the Corporate Tax (`ITA 2023 s.30 / s.163`) and NBR VAT / Mushak Register views (`MUSHAK_91`, `MUSHAK_61..610`).
     2. Create focused, `6.1 Terra`-compliant lazy-loadable components:
        - `src/pages/reports/CorporateTaxItaPanel.tsx` (<320 lines): Displays live `getItaSection30Audit` violations (cash > 50k, unverified PSR, book vs 3rd-Schedule tax depreciation, AIT settled) + live `getCorporateTaxSchedule` breakdown (`section55AddBacks`, `section163MinimumTax` with BDT 3Cr threshold note) with zero hardcoded `125000`/`450000` values and zero float math.
        - `src/pages/reports/VatMushakRegistersPanel.tsx` (<340 lines): Renders Mushak 9.1 & Mushak 6.1–6.10 views + 9-Tab Audit Pack export button (`reportsApi.auditPackUrl`) cleanly without synthetic client fallbacks.
     3. Post `@coordinator [done]` with exact exported props signatures (`#seq`).

2. **`fe-reports-truthful`**
   - **OWNED FILES (ONLY):** `src/pages/reports/ReportsPage.tsx`, `src/pages/reports/WithholdingReturnPage.tsx`
   - **FORBIDDEN:** All other files. MUST preserve `'Reports, VAT registers and financial statements'` and `'Management accounts — unaudited'` in synchronous SSR render for `tests/reports-render-smoke.test.ts`!
   - **INSTRUCTIONS:**
     1. Wait for `fe-reports-extract`'s board `#seq` or coordinate props cleanly, then wire `React.lazy(() => import('./CorporateTaxItaPanel'))` and `React.lazy(() => import('./VatMushakRegistersPanel'))` inside `<Suspense>` in `src/pages/reports/ReportsPage.tsx` so `ReportsPage-*.js` drops well below the **60 KB gzip** budget (currently `59.22 KB`!).
     2. Delete hardcoded defaults at `ReportsPage.tsx:226-230` (`cashOver50kBdt='125000'`, `excessPerquisitesBdt='80000'`, `ias16BookDepBdt='450000'`, `thirdSchedTaxDepBdt='620000'`, `aitSettledFloorBdt='95000'` -> `'0'`) and **DELETE** the synthetic client-side fallback blocks at `:365-421` (fake Mushak 6.2.1 with `0` opening/closing) and `:431-482` (fake Corporate Tax computation) — render explicit honest API error alerts instead!
     3. Remove `experienceMode` lecture clutter, clean the 22-tab UI under the 4 Report Suite tabs (`Financial Statements`, `NBR VAT & Mushak Registers`, `Corporate Tax & ITA 2023`, `Sub-Ledgers & Aging`), and add `'noopener,noreferrer'` on `window.open` in `WithholdingReturnPage.tsx:112`.
     4. Post `@coordinator [done]`.

### COORDINATOR VERIFICATION GATE
Run `npm run typecheck && npm run lint && npm test && npm run build && npm run check:bundle`.
Verify `ReportsPage-*.js` is now safely under `45 KB` gzip (`<= 60 KB` limit)!
```

---

### MICRO-WAVE 6: CI Prettier/Docker Fixes, `smoke-render` Fix, Regression Tests & 10-Gate Release Certification (2 Workers)

```markdown
You are the Coordinator running on Orchestrator (Neon). Use `/swarm` to execute **Micro-Wave 6 (Final Certification)** of Fintuity ERP rescue.
Leave `model` omitted in `swarm{action:"add"}` so workers inherit Orchestrator (Neon); add NO monitor worker.

### PRE-FLIGHT CHECK (Coordinator)
Run `git status --short && npm run typecheck` to confirm Wave 5 baseline, then launch 2 parallel workers:

### SWARM WORKERS (`2` Parallel Workers)

1. **`infra-ci-docker-launcher`**
   - **OWNED FILES (ONLY):** `.prettierignore`, `.dockerignore`, `docker-compose.yml`, `server/src/config.ts`, `scripts/check-bundle-budget.mjs`, `scripts/smoke-render.ts`, `package.json`, `scripts/launcher.mjs`
   - **FORBIDDEN:** `index.html`, `src/security/csp.ts`, `src/**`.
   - **INSTRUCTIONS:**
     1. `.prettierignore` & `.dockerignore`: Add `.agent`, `.agents`, `FINTUITY_ANTIGRAVITY_SWARM_PROMPTS.md` (and `bun.lock`, `LOGIN_CREDENTIALS.txt`, `*.bat` to `.dockerignore`) so `npm run format:check` doesn't choke on AI skill markdown or inflate Docker context.
     2. `docker-compose.yml:36,52` & `server/src/config.ts:64`: Change host API port mapping from `127.0.0.1:3000:3000` -> `127.0.0.1:3001:3000` (eliminating collision with Vite on `3000` and matching `vite.config.ts:58` proxy), and update default `APP_ORIGIN` from `http://localhost:5173` -> `http://localhost:3000`.
     3. `scripts/check-bundle-budget.mjs:21`: Update `^xlsx-.*\\.js$` -> `^xlsx(?:Engine)?-.*\\.js$` to match the actual `xlsxEngine-*.js` chunk.
     4. `scripts/smoke-render.ts` & `package.json:41`: Fix `selfcheck:render` so it bundles `--format=esm --outfile=.tmp/smoke-render.mjs` (avoiding `import.meta.env` CJS crash in `src/auth/api.ts:11`), renders valid SSR entry/marketing/shell views cleanly, and asserts real Quiet Ledger / Fintuity copy instead of forbidden `'LedgerVault Core Lab'`.
     5. `scripts/launcher.mjs`: Fix `process.on('exit', () => cleanup)` (`:635`) so cleanup actually invokes, avoid overwriting custom `.env` keys (`POSTGRES_PASSWORD`) when `writeEnvFile` runs, avoid passing password via CLI argv / plaintext file where possible or gate strictly, and avoid blind `taskkill` of unrelated processes.
     6. Post `@coordinator [done]`.

2. **`tests-certification`**
   - **OWNED FILES (ONLY):** `server/tests/unit/money.test.ts` (CREATE), `server/tests/integration/payroll.test.ts`, `server/tests/integration/banking.test.ts`, `server/tests/integration/ledger.test.ts`, `server/tests/integration/close.test.ts`, `server/tests/integration/reports.test.ts`
   - **FORBIDDEN:** `src/**`, `server/src/**`, `server/migrations/**`.
   - **INSTRUCTIONS:**
     1. Create `server/tests/unit/money.test.ts` asserting `formatPoishaAsBdt(1000000n) === '10000.00'` and `parseBdtToPoisha(formatPoishaAsBdt(1000000n)) === 1000000n`.
     2. Strengthen integration test assertions:
        - `payroll.test.ts`: Assert exact `journal_lines.debit_poisha`/`credit_poisha` (catching any 100× inflation!), maker-checker (`creator !== approver`), `AUDITOR` 403 RBAC check, `DRAFT` post rejection, and `disbursePayrollRun` GL bank credit!
        - `banking.test.ts`: Assert exact `journal_lines` poisha values (`1×`) for transfers, fees, GL requests, petty cash, and PDC cheques!
        - `ledger.test.ts`: Assert `verifyCompanyJournalHashChain` returns `valid: true` with non-empty SHA-256 `entry_hash` and detects tampered/null hashes (`valid: false`) + subledger reversals work cleanly!
        - `close.test.ts` & `reports.test.ts`: Assert `getVatReturnDraft` (`tax_poisha`), `getMushak610Report`, `getMushak621Report`, `getCorporateTaxSchedule`, and `closeFiscalYear` (`sourceModule: 'CLOSING'`) pass end-to-end!
     3. Post `@coordinator [done]`.

### STEP 2: COORDINATOR FORMATTING & 10-GATE RELEASE CERTIFICATION
After both workers finish:
1. Run `npm run format` (so `.prettierignore` + all remaining 43 tracked source/doc files become Prettier-clean — check `git diff --stat` to confirm only formatting changed!).
2. Run ALL **10 Release Certification Gates** sequentially and require **EXIT 0 on EVERY SINGLE GATE**:
   1. `npm run check:secrets`
   2. `npm run typecheck`
   3. `npm run lint`
   4. `npm run format:check`
   5. `npm test` (unit + frontend smoke tests)
   6. `npm run migrate` (against local PostgreSQL `127.0.0.1:5433` or Docker PG 16)
   7. `npm run test:server` (ALL 28-migration integration tests — verify ZERO skipped integration files!)
   8. `npm run build && npm run build:server`
   9. `npm run check:bundle`
   10. `npm run check:built-security`
   11. `npm run selfcheck && npm run selfcheck:render`
Report exact exit code, test counts, and chunk sizes back to the user.
```
