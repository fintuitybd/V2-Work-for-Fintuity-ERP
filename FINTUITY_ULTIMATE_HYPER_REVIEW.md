# FINTUITY ULTIMATE HYPER-REVIEW
**Independent Forensic Codebase, Financial, Statutory, Security, UX & Release-Gate Audit**  
**Repository:** `fintuitybd/V2-Work-for-Fintuity-ERP` (`ledgervault@2.0.0` / `@ledgervault/server@0.1.0`)  
**Audit Mode:** Strictly Read-Only · Zero-Trust · Code-Verified  

---

# 1. Executive Verdict & Release Gate

## Release Gate Decision: **`NO-GO` (Hard Block on Production / Pilot / Statutory Filing / External Audit Use)**

Fintuity Accounting Suite (`ledgervault@2.0.0`) exhibits substantial architectural ambition—PostgreSQL-backed double-entry ledgers, `BIGINT` poisha storage, database immutability triggers, advisory-lock idempotency, Bangladesh VAT/VDS/TDS rule packs, and a clean separation between `ProductionShell` and `DemoShell`. However, **independent code-level inspection confirms that the current repository cannot safely post journals, close fiscal years, generate VAT return drafts, process MFS/bank/payroll/petty-cash/PDC journals at face value, or export statutory audit packs without corrupting financial records or crashing at runtime.**

### Top 10 Release Blockers (Ordered by Blast Radius)

| Rank | Finding ID | Severity | Subsystem | Summary of Verified Defect & Exact Code Location |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **UHR-P0-01** (`R3-09`) | **P0** | Ledger DB Trigger / All Posting Flows | `server/migrations/0019_ledger_hash_chain.up.sql:17-40` defines `BEFORE UPDATE ON journals` trigger `compute_journal_entry_hash()` referencing `NEW.total_debit_poisha::text` (`:33`) and `NEW.total_credit_poisha::text` (`:34`). Those columns **do not exist** on `journals` (`0004_ledger.up.sql:9-104`). Every `UPDATE journals SET status = 'POSTED'` (`ledgerService.ts:917, 1003, 1207`) or `'REVERSED'` (`:1525`) fails in PostgreSQL with `record "new" has no field "total_debit_poisha"`. |
| **2** | **UHR-P0-02** (`R3-11`) | **P0** | Ledger Hash-Chain Verification | `server/src/ledger/ledgerService.ts:2162-2170` queries non-existent `total_debit_poisha, total_credit_poisha` on `journals`, and `:2210-2219` catches SQLSTATE `'42703'` (`undefined_column`) and returns `{ valid: true, checkedCount: 0, headHash: GENESIS }`. In addition, `:2178` (`if (!row.entry_hash) continue;`) silently skips rows with `NULL` hashes. |
| **3** | **UHR-P0-03** (`R3-01`) | **P0** | Monetary Unit Boundary (6 Services) | `postSystemJournalWithinTransaction` and `createSystemJournalDraftWithinTransaction` validate lines via `parseBdtToPoisha(line.debit)` (`ledgerService.ts:647-648`), which multiplies whole-number strings by `100n` (`money.ts:10-20`). Six callers pass **poisha** `bigint.toString()` instead of `formatPoishaAsBdt(poisha)`, **inflating posted GL amounts by 100×**: Payroll (`payrollService.ts:1029-1088`), Bank Transfers (`transferService.ts:209, 293, 300`), Bank Fees (`feeService.ts:555, 615, 621`), Bank Reconciliation GL Requests (`matchingService.ts:1063, 1169-1219`), Petty Cash (`pettyCashService.ts:201, 250, 256, 325, 385, 391, 490, 520, 526`), and PDC Cheques (`pdcService.ts:229, 276, 283, 291, 300, 457, 464, 471, 478`). |
| **4** | **UHR-P0-04** (`R3-10`) | **P0** | VAT Return Draft & Period Close | `server/src/reports/registers.ts:570-578` (`getVatReturnDraft`, also called by `buildCloseChecks` in `closeService.ts:394`) queries `SUM(tax_amount_poisha)` and `issue_date` with `direction = 'CUSTOMER_66' AND status = 'RECEIVED'` from `treasury_certificates`. In `0008_treasury_certificates.up.sql` and `0020_mushak_6_6_decoupling.up.sql:1-52`, the columns are `amount_poisha` and `certificate_date`, `direction` is `'ISSUED' \| 'RECEIVED'`, and `status` is `'RECORDED' \| 'REVERSED'`. Every VAT Return Draft and Period Close check crashes with PostgreSQL `42703`. |
| **5** | **UHR-P0-05** (`R3-04`) | **P0** | Fiscal-Year Close | `server/src/close/closeService.ts:1353-1368` (`closeFiscalYear`) calls `postSystemJournalWithinTransaction` with `sourceModule: 'CLOSING'`. Although `0027_enterprise_workflows_completion.up.sql:99-105` added `'CLOSING'` to the DB constraint, `server/src/ledger/constants.ts:14-33` (`JOURNAL_SOURCE_MODULES`) omits `'CLOSING'`, causing `validateJournalInput` (`ledgerService.ts:622-625`) to throw `400 JOURNAL_SOURCE_INVALID`. |
| **6** | **UHR-P0-06** (`F-01` / `R3-06` / `N-11` / `N-13`) | **P0** | Statutory Nine-Tab Audit Pack & Drill-Down | `server/src/reports/export.ts:872-1777` (`generateNineTabAuditPackBuffer`) hardcodes fake TIN `'130958472638'` (`:885`), swallows report errors (`:929-935`), injects multi-crore synthetic figures when real data is empty (`:975-1007`, `:1454-1486`, `:1541-1572`, `:1633-1684`, `:1707-1716, 1755-1772`), hardcodes `'VALID (0 Gaps, Unaltered)'` (`:1009`) and `'VERIFIED'` (`:1749`), and queries `journal_lines` (`:1720-1734`) with no fiscal-year filter (`LIMIT 2000`). Furthermore, `withholdingService.ts:1037-1056, 1167` fabricates SHA-256 hashes on the fly in statement drill-downs and hardcodes `tamperEvidentChainVerified: true`. |
| **7** | **UHR-P0-07** (`R3-05` / **NEW-01**) | **P0** | MFS Webhook Security & Actor Identity | `server/src/banking/mfsWebhookService.ts:808-826` (`reconcilePgwBatch`) computes its own HMAC signature using `input.secret` (`:111`) or global `process.env.MFS_WEBHOOK_SECRET` (`:114`) and passes it to `processMfsWebhook`, marking unverified batch rows `signature_verified = true` (`:381, 760`). Worse, `:538-550` (`resolveSystemActor`) selects `membership_id AS user_id FROM company_memberships` (which is a `memberships.id` UUID, **not** a `users.id` UUID!) or `SELECT id FROM users LIMIT 1` across the entire database to post GL journals! |
| **8** | **UHR-P0-08** (`N-01` / `F-05` / `N-02` / `R3-02` / `R3-03`) | **P0** | Payroll RBAC, Maker-Checker & GL Accounting | `server/src/routes/payroll.ts:107-328` lacks `permission` on all 10 routes (`AUDITOR`/`OPERATOR` can mutate payroll & post to GL) and never calls `requireVerifiedEmail`. `approvePayrollRun` (`payrollService.ts:893`) has no maker-checker check, `postPayrollRun` (`:943`) posts `DRAFT` runs without approval, auto-creates GL accounts under wrong codes (`5110` Salary vs COA `6010`; `2140` PF vs COA TDS Payable; `2150` Gratuity vs COA WPPF Payable), and hardcodes 10% AIT without Section 118 slabs (`:682-685`). |
| **9** | **UHR-P0-09** (`F-02` / `F-03`) | **P0** | Statutory Tax Policy Sign-Off & Account Mapping | Both `onboardingService.ts:255-324` (`completeOnboarding`) and `taxRateService.ts:264-380` (`activateTaxPoliciesWithinTransaction`) auto-insert `sales_tax_policy` and `purchase_tax_policy` with `status: 'APPROVED'` and synthetic `reviewerName` (`'Statutory Baseline Adoption'` / `'NBR Statutory Tax Rate Pack (Synced)'`), bypassing human tax sign-off and mapping `reverseChargePayableAccountId` to `2150` (**WPPF Payable** in the default COA) or `2120` (**Output VAT**). |
| **10** | **UHR-P1-01** (`R3-14` / `R3-15` / `R3-16`) | **P1** | Section 177 Return & Mushak 6.5 Routes/Tx | `server/src/routes/reports.ts:579-627, 671-685` guards `POST /section177/generate`, `verify`, `submit`, and `POST /mushak-6-5` with `VIEW_REPORTS` (granted to read-only `AUDITOR`). `generateSection177Return` (`withholdingService.ts:240-502`) executes `DELETE` + `INSERT` outside a transaction, `submitSection177Return` (`:725-740`) fabricates `ACK-177-...` and overwrites `verified_by`, and `createMushak65Transfer` (`registers.ts:1518-1550`) commits stock movements before inserting the transfer record. |

### Overall Weighted Readiness Score: **41.85 / 100** (See Section 21 for the 15-Dimension Scorecard)

---

# 2. Audit Provenance, Scope & Evidence Standard

1. **Audit Mandate:** Independent, zero-trust, code-verified forensic review executed against the workspace checkout of `fintuitybd/V2-Work-for-Fintuity-ERP` in strict accordance with `FINTUITY_ULTIMATE_HYPER_REVIEW_PROMPT.md`.
2. **Read-Only Discipline:** No source files, database migrations, tests, scripts, configurations, or dependencies were modified, installed, or deleted during the audit.
3. **Evidence Hierarchy:**
   - **Tier 1 (Ground Truth):** Current SQL migrations (`/server/migrations/0001..0027`), backend TypeScript services and routes (`/server/src/**`), frontend TypeScript/React components (`/src/**`), and verification scripts (`/scripts/**`).
   - **Tier 2 (Executed Read-Only Tooling):** Node/TypeScript/ESLint/secret-scan execution output in the current workspace.
   - **Tier 3 (Untrusted Historical Leads):** Attached prior audit reports (`Fintuity_Forensic_Audit_and_Arena_Deep_Dive_Prompt_1eaa967a.md` containing reconstructed Round 1 `F-01..F-13`, `FINTUITY_FORENSIC_AUDIT_ROUND2_e9d1f951.md` containing Round 2 `N-01..N-17`, and `FINTUITY_AUDIT_DOCUMENTS_COMBINED_08c7b576.md` containing Round 3 `R3-01..R3-20` plus historical remediation logs). Every single historical item was re-verified from scratch against Tier 1 source code.

---

# 3. Verification & Command Execution Log

| Command / Check | Execution Status | Exit Code | Key Output / Observation |
| :--- | :--- | :---: | :--- |
| `git status --short && git rev-parse HEAD && git branch -a` | Executed | `128` | `fatal: not a git repository (or any of the parent directories): .git` — The AI Studio workspace is an exported snapshot without `.git` metadata. |
| `node -v && npm -v` | Executed | `0` | Node `v22.23.2`, npm `10.9.8`. Both `/node_modules` and `/server/node_modules` are present. |
| `npm run check:secrets` (`node scripts/check-secrets.mjs`) | Executed | `0` | `PASS no high-confidence secrets in tracked files.` |
| `npm run typecheck` (`tsc --noEmit` on app, test, and `@ledgervault/server`) | Executed | `0` | Passed with `0` TypeScript errors across frontend, test, and server workspaces. |
| `npm run lint` (`eslint .`) | Executed | `0` | Passed with `0` ESLint errors/warnings. |
| PostgreSQL Runtime / Integration Tests (`npm run test:server`) | Not Executed (No Live PG Instance in Sandbox) | N/A | Static SQL/PLpgSQL cross-checking against `0001..0027` migrations proved deterministic runtime SQL failures (`0019_ledger_hash_chain.up.sql:33-34`, `registers.ts:570-578`, `closeService.ts:1357`) that `tsc` and `eslint` cannot catch because SQL strings are untyped. |

---

# 4. System Architecture & Runtime Truth Map

Fintuity Accounting Suite is a monorepo containing two runtime surfaces:

1. **Frontend SPA (`/src`, Vite + React 18 + Tailwind CSS):**
   - **Entry point:** `/src/main.tsx` mounts `/src/App.tsx`.
   - **Routing & Mode Split:** `/src/App.tsx` routes public marketing pages (`/src/marketing/MarketingApp.tsx`), authentication flows (`/login`, `/forgot-password`, `/reset-password`, `/verify-email`, `/accept-invitation/:token`), and the authenticated ERP shell (`/src/ErpShell.tsx`).
   - **Production vs Demo Split:** `/src/ErpShell.tsx:13-33` lazy-loads either `./shell/ProductionShell` (default when `VITE_DEMO_MODE !== 'true'`) or `./demo/DemoShell` (only when `demoMode` is explicitly enabled).
2. **Backend API (`/server`, Fastify 5 + `pg` + Zod):**
   - **Entry point:** `/server/src/index.ts` and `/server/src/app.ts` (`buildApp`).
   - **Security Middleware:** Global `authGuard` (`server/src/auth/context.ts:95-183`) + startup route validator `validateAuthRouteOptions` (`:81-93`) enforcing that every Fastify route declares `config.auth.mode` (`public`, `optional`, `session`, `organisation`, or `company`), Same-Origin checking on mutating methods (`:41-47`), and cookie-to-header CSRF verification (`:137-144`).
   - **Persistence & Migrations:** Raw SQL over `pg.Pool` (`server/src/db/pool.ts`) with custom forward/backward migration runner (`server/src/migrations/runner.ts`) managing 27 SQL migration pairs (`0001_foundation` through `0027_enterprise_workflows_completion`).

---

# 5. Historical Audit Verification Ledger

### Summary Disposition Counts Across All Prior Audit Rounds

| Audit Source | Total Claims | `CONFIRMED` | `PARTIALLY CONFIRMED` | `FALSE POSITIVE` / `HALLUCINATED` | `OUTDATED` / `FIXED` | `MISCLASSIFIED` (Severity/Scope Adjusted) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Round 1 (`F-01` .. `F-13`)** | **13** | 7 | 4 | 0 | 2 | 2 |
| **Round 2 (`N-01` .. `N-17`)** | **17** | 12 | 4 | 0 | 1 | 1 |
| **Round 3 (`R3-01` .. `R3-20`)** | **20** | 20 | 0 | 0 | 0 | 0 |
| **TOTAL (50 Historical Claims)** | **50** | **39** | **8** | **0** | **3** | **3** |

---

### 5.1 Round 1 Claims (`F-01` .. `F-13`) — Complete Verification Table

| ID | Round 1 Claim | Disposition | Code-Verified Evidence (`file:line`) |
| :--- | :--- | :--- | :--- |
| **F-01** | Nine-Tab Audit Pack (`export.ts`) fabricates financial statement figures, hardcodes TIN `130958472638`, and fakes hash-chain verification | **`CONFIRMED` (P0)** | `server/src/reports/export.ts:885` hardcodes `let companyTin = '130958472638'`; `:929-935` swallows report errors (`catch {}`); `:975-1007` injects synthetic P&L/BS/CF numbers (`18_50_00_000`, `4_25_00_000`, etc.); `:1009` hardcodes `'VALID (0 Gaps, Unaltered)'`; `:1454-1486`, `:1541-1572`, `:1633-1684`, `:1707-1716`, `:1755-1772` inject synthetic rows across Tabs 5, 6, 8, and 9; `:1749` hardcodes `'VERIFIED'`. |
| **F-02** | Auto-seeded tax policy approval (`onboardingService.ts` / `taxRateService.ts`) bypasses human sign-off and maps Reverse-Charge VAT to `2150` (WPPF Payable) | **`CONFIRMED` (P0)** | `server/src/company/onboardingService.ts:255-324` and `server/src/company/taxRateService.ts:264-380` both auto-insert `sales_tax_policy` and `purchase_tax_policy` with `status: 'APPROVED'` and synthetic reviewer names, and fall back `reverseChargePayableAccountId` to `accountsByCode.get('2150') ?? vatOutputAccountId` (`onboardingService.ts:299`, `taxRateService.ts:316`). |
| **F-03** | Silent GL account fallback in customer receipts / advances (`receivablesService.ts`) posts AIT/VDS to wrong accounts (`1140` Input VAT or `2120` Output VAT) | **`CONFIRMED` (P1)** | `server/src/sales/receivablesService.ts:305-333` (`resolveWithholdingOffsetAccount`) searches preferred codes, then falls back (`:320-325`) to **any** active non-control account of that `account_type` (`ORDER BY code ASC LIMIT 1`). For VDS (`'LIABILITY'`), it prefers `2130` (TDS Payable!) or `2141`, and if missing, grabs the lowest-code non-control liability (`2120` Output VAT). Also reproduced in `supplierAdvanceService.ts:385` (`code IN ('2130', '2120')`). |
| **F-04** | Mushak 4.3 price declaration threshold (>7.5% input cost shift requiring re-declaration) is not enforced | **`PARTIALLY CONFIRMED` (P2)** | `server/src/inventory/mushak43Service.ts:34-109, 952-1000` implements Section 46(3) / Rule 21 abnormal wastage (>10% / `1000` bps) and Note 27 VAT clawback calculation, **but** neither `mushak43Service.ts` nor `purchaseService.ts` tracks >7.5% raw material cost variance against an active Mushak 4.3 declaration to require a revised declaration. |
| **F-05** | Payroll service (`payrollService.ts`) uses flat 10% AIT, lacks maker-checker, and auto-creates conflicting GL account codes (`5110`, `2140`, `2150`) | **`CONFIRMED` (P0)** | `server/src/payroll/payrollService.ts:682-685` applies flat 10% AIT above 37,500 BDT/month (`((grossPoisha - 3750000n) * 1000n) / 10000n`), ignoring `tax_slabs_2024` (`0022_tax_psr_and_slabs.up.sql`). `:212-233` (`ensurePayrollAccounts`) maps Salary to `5110` (COA uses `6010`), PF Payable to `2140` (COA uses `2140` for VDS Payable / `2142` for PF), and Gratuity Payable to `2150` (COA uses `2150` for WPPF Payable). |
| **F-06** | Fixed asset depreciation (`fixedAssetService.ts`) ignores 3rd Schedule IT Act 2023 tax depreciation vs IFRS book depreciation (IAS 12 deferred tax) | **`CONFIRMED` (P2)** | `server/src/inventory/fixedAssetService.ts` computes book depreciation (Straight-Line / WDV) and posts GL depreciation journals, but does not maintain a parallel 3rd Schedule tax-base ledger or compute IAS 12 temporary differences. |
| **F-07** | Cash Flow Statement (`statements.ts`) Indirect Method adjustments array is empty and plugs all differences into `WC_ADJ` | **`CONFIRMED` (P1)** | `server/src/reports/statements.ts:952-963` swallows errors from `getProfitAndLossReport` (`pnlProfitBeforeTax = 0n`), and `:1035-1052` sets `adjustments: []` while plugging `workingCapitalDelta = cashGeneratedFromOps - pnlProfitBeforeTax` into a single `WC_ADJ` line. |
| **F-08** | Production shell vs Demo shell separation (`ErpShell.tsx`) could leak demo state | **`FIXED` / `OUTDATED` (Severity Corrected)** | Verified in `src/ErpShell.tsx:13-35` and `src/auth/AuthContext.tsx`: `ProductionShell` and `DemoShell` are code-split via `React.lazy`, and `DEMO_MODE` is strictly opt-in (`VITE_DEMO_MODE === 'true'`). Production workspaces do not import `src/demo/**`. |
| **F-09** | Marketing landing page (`MarketingApp.tsx`) contains aspirational product claims | **`PARTIALLY CONFIRMED` (P2)** | `src/marketing/MarketingApp.tsx` is cleanly isolated from `/src/shell/ProductionShell.tsx`, though marketing copy touts tamper-evident hash chains and 9-tab statutory packs whose backend implementations currently have P0 defects (`R3-09`, `F-01`). |
| **F-10** | Ledger hash chain (`0019_ledger_hash_chain.up.sql` & `ledgerService.ts`) is broken or unverifiable | **`CONFIRMED` (P0)** | Confirmed and escalated via `R3-09` and `R3-11`: the trigger references non-existent columns `NEW.total_debit_poisha` / `NEW.total_credit_poisha` (`0019_ledger_hash_chain.up.sql:33-34`) and `verifyJournalHashChain` swallows `42703` as `{ valid: true }` (`ledgerService.ts:2210-2219`). |
| **F-11** | Multi-branch reporting scope (`statements.ts` / `registers.ts`) has incomplete branch balance-sheet / inter-branch elimination | **`PARTIALLY CONFIRMED` (P2)** | `statements.ts` and `registers.ts` support `branchId` and `'UNASSIGNED'` filters on journal lines and documents, and `0023_supplementary_duty_65.up.sql` tracks `inventory_branch_transfers` (Mushak 6.5), but inter-branch elimination journals are not generated automatically on Mushak 6.5 transfers (`registers.ts:1472-1595`). |
| **F-12** | Bank reconciliation (`matchingService.ts`) auto-match and GL request posting defects | **`CONFIRMED` (P0 — Escalated via `R3-01`)** | `server/src/banking/matchingService.ts:1063, 1169-1219` (`createBankGlRequest`) passes poisha strings (`absAmount.toString()`, `baseAmountPoisha.toString()`, `vatAmountPoisha.toString())` into `createSystemJournalDraftWithinTransaction`, multiplying draft/posted bank GL journals by **100×**. |
| **F-13** | Self-check / gate scripts (`scripts/selfcheck.ts`, `scripts/gate.ts`) do not test real PostgreSQL backend routes | **`PARTIALLY CONFIRMED` (P1)** | `scripts/selfcheck.ts` and `scripts/smoke-render.ts` exercise frontend stores and rendering; while `server/src/__tests__` contains backend test files, `npm run gate` does not run migrations + full integration tests against a live PostgreSQL instance by default unless `DATABASE_URL` is provisioned. |

---

### 5.2 Round 2 Claims (`N-01` .. `N-17`) — Complete Verification Table

| ID | Round 2 Claim | Disposition | Code-Verified Evidence (`file:line`) |
| :--- | :--- | :--- | :--- |
| **N-01** | All 10 `/payroll/*` routes omit `permission` and `requireVerifiedEmail()`, allowing `AUDITOR` and `OPERATOR` to mutate payroll and post to GL | **`CONFIRMED` (P0)** | `server/src/routes/payroll.ts:107-328`: Every route uses `{ config: { auth: { mode: 'company' } } }` with no `permission` field and no `requireVerifiedEmail` call. |
| **N-02** | Payroll workflow bypasses maker-checker (`approvePayrollRun` allows self-approval; `postPayrollRun` posts `DRAFT` runs; `disbursePayrollRun` ignores bank account and posts no GL entry) | **`CONFIRMED` (P0)** | `server/src/payroll/payrollService.ts:893-907` (`approvePayrollRun` has no `created_by === userId` check), `:943-945` (`postPayrollRun` only blocks `'POSTED'` and `'DISBURSED'`, allowing `'DRAFT'`), and `:1150-1248` (`disbursePayrollRun` never queries `bank_accounts` or posts a `DR 2110 / CR Bank` journal). |
| **N-03** | Sales quotation / proforma invoice approval and credit limit concurrency | **`PARTIALLY CONFIRMED` (P2 — Partially Fixed in V2)** | Note: `postSalesDocument` (`salesService.ts:2156-2162`) **does** block posting `SALES_QUOTATION` and `PROFORMA_INVOICE` (`SALES_QUOTATION_CONVERT_REQUIRED`), and `prepareDocument` (`:1441-1454`) validates them. However, `approveSalesDocument` (`:1704-1764`) does **not** reject `SALES_QUOTATION` or `PROFORMA_INVOICE`, and `postSalesDocument` (`:2171-2191`) checks customer credit limit without locking the customer row (`FOR UPDATE OF p`), allowing concurrent invoice postings to race past the credit limit. |
| **N-04** | WPPF (`computeWppfAccrual`) uses `Math.round(Number(netProfitPoisha) * 0.05)` and posts `DR 2150 / CR 2150` when WPPF Expense account is missing | **`CONFIRMED` (P1)** | `server/src/payroll/payrollService.ts:1264-1275` converts `bigint` to IEEE-754 `Number` for 5% calculation and 80:10:10 split. In `server/src/close/closeService.ts:1272-1345` (`postWppfAccrual`), `:1295` sets `const expAccId = accMap.get('5150') ?? accMap.get('6150') ?? wppfPayableId;`. In the standard COA (`defaultCoa.ts`), neither `5150` nor `6150` exists, so `expAccId === wppfPayableId` (`2150`), debiting and crediting `2150` in the same journal (`:1308-1318`) with zero P&L expense impact! |
| **N-05** | Payroll `finalSettlement` (`payrollService.ts`) computes gratuity and leave encashment using `Number` float math and creates no GL journal or payable liability | **`CONFIRMED` (P2)** | `server/src/payroll/payrollService.ts:1277-1340` (`calculateFinalSettlement`) is a pure calculation helper/record without atomic GL journal posting or maker-checker approval. |
| **N-06** | Purchase 3-Way Match (`PO` -> `GRN` -> `PURCHASE_BILL`) is not enforced when posting a `PURCHASE_BILL`, and `createGoodsReceivedNote` updates `purchase_order_lines` without tenant filter | **`CONFIRMED` (P1)** | In `server/src/purchases/purchaseService.ts:2433-2806` (`postPurchaseDocument`), `row.po_id` and `row.grn_id` are copied onto `bill` (`:2533-2534`), **but no 3-way match validation is ever called** and `purchase_order_lines.quantity_billed` is never incremented! Furthermore, `createGoodsReceivedNote` (`:3357-3436`) inserts into `goods_received_notes` with `status = 'POSTED'` (`:3378`) without moving inventory (`stock_movements`) and executes `UPDATE purchase_order_lines SET quantity_received = ... WHERE id = $1` (`:3417-3422`) without verifying that `poLineId` belongs to `input.grn.poId` or `input.companyId`! |
| **N-07** | Supplier Advances (`supplierAdvanceService.ts`) omit `purchase_withholding_liabilities` on TDS deduction and `purchase_ap_open_items` view ignores `supplier_advance_allocations` | **`CONFIRMED` (P1)** | `server/src/purchases/supplierAdvanceService.ts:381-401` credits `tdsAccountId` on advance payment without inserting into `purchase_withholding_liabilities` (breaking `getWithholdingProof` in `payablesService.ts`). Moreover, `0007_purchases_payables.up.sql:492-512` (`CREATE VIEW purchase_ap_open_items`) was never updated in `0026_recurring_accruals_advances_stockcount.up.sql` to subtract `supplier_advance_allocations`, so `listPurchaseDocuments` (`purchaseService.ts:2044`), `listOpenBills`, and `getApAgeing` overstate open AP after an advance is applied! |
| **N-08** | One-click NBR Tax Schedule sync (`NbrTaxScheduleSection.tsx` -> `taxRateService.ts`) auto-approves statutory tax policies without human reviewer credentials | **`CONFIRMED` (P0 — Linked to `F-02`)** | `src/components/tax/NbrTaxScheduleSection.tsx:56` calls `setupApi.importLatestTaxRates(companyId, { createMissingTaxAccounts: true })`, which invokes `activateTaxPoliciesWithinTransaction` (`server/src/company/taxRateService.ts:264-380`) and overwrites `sales_tax_policy` and `purchase_tax_policy` as `'APPROVED'`. |
| **N-09** | Manufacturing batch (`executeProductionBatch` in `mushak43Service.ts`) records abnormal wastage VAT clawback on `production_batches` but does not post a GL journal line or feed Mushak 9.1 Note 27 | **`CONFIRMED` (P1)** | `server/src/inventory/mushak43Service.ts:966-976, 1026-1048` computes `totalVatClawbackPoisha` and stores it in `production_batches.vat_rebate_clawback_poisha` (`:1162`), but the posted journal (`:1026-1048`) only posts `DR 1320 / CR 1310 / CR 5210` (no `CR 1140 Input VAT` clawback), and `getVatReturnDraft` (`registers.ts:440-820`) never queries `production_batches.vat_rebate_clawback_poisha`! |
| **N-10** | Public/Auth routes trust `request.ip` for rate limiting without `trustProxy` configured in Fastify | **`CONFIRMED` (P2)** | `server/src/app.ts` initializes `Fastify({ logger, genReqId })` without `trustProxy: true`. Behind a reverse proxy / load balancer, `request.ip` in `routes/auth.ts:94, 158, 190, 208, 240, 252` is the proxy's IP, causing all users to share a single IP rate-limit bucket (`rate_limit_counters`). |
| **N-11** | Nine-Tab Audit Pack (`export.ts:1720-1734`) Tab 9 GL dump is unscoped by `fiscalYearId` / `posting_date` and truncated at `LIMIT 2000` | **`CONFIRMED` (P0 — Linked to `F-01`)** | `server/src/reports/export.ts:1720-1734` queries `WHERE jl.company_id = $1 AND j.status = 'POSTED' ORDER BY j.posting_date DESC ... LIMIT 2000` with no date filter and injects 2 synthetic balanced rows (`:1755-1772`) if empty. |
| **N-12** | Cash Flow Statement (`statements.ts:952-963`) silently swallows P&L errors (`catch { pnlProfitBeforeTax = 0n; }`) | **`CONFIRMED` (P1 — Linked to `F-07`)** | `server/src/reports/statements.ts:961-963` catches any error from `getProfitAndLossReport` and sets `pnlProfitBeforeTax = 0n`. |
| **N-13** | `/reports/audit-pack-9tab.xlsx` route (`routes/reports.ts:516-526`) skips Zod param validation, skips `assertExportable`, and omits `writeAuditEvent` | **`CONFIRMED` (P1 — Linked to `F-01`)** | `server/src/routes/reports.ts:516-526` casts `request.params as { companyId: string }` and `request.query as { fiscalYearId?: string }` directly without `parseInput`, does not call `assertExportable`, and writes no `report.exported` audit event. |
| **N-14** | Customer Advance creation (`receivablesService.ts:1909-2096`) uses `COUNT(*) + 1` for `advance_number` (`CADV-YYYY-NNNN`) instead of `number_sequences` | **`CONFIRMED` (P2)** | `server/src/sales/receivablesService.ts:1961-1966` computes `seq = Number(countRes.rows[0]?.total ?? 0) + 1` without a sequence lock (`number_sequences`), which can collide under concurrent requests with different idempotency keys. Same pattern exists in `supplierAdvanceService.ts:346-352`, `mushak43Service.ts:428-434, 928-934`, and `payrollService.ts:640-646`. |
| **N-15** | Purchase Order (`createPurchaseOrder`) and GRN (`createGoodsReceivedNote`) auto-generate numbers using `Math.random()` | **`CONFIRMED` (P2)** | `server/src/purchases/purchaseService.ts:3134` (`PO-${year}-${Math.floor(100000 + Math.random() * 900000)}`) and `:3372` (`GRN-${year}-${Math.floor(100000 + Math.random() * 900000)}`) use non-sequential `Math.random()` instead of `allocatePurchaseNumber` (`:2126`). |
| **N-16** | Import Bill of Entry (`IMPORT_BOE` in `purchaseService.ts:2585`) skips `assertPostablePurchaseTax(decision)` | **`PARTIALLY CONFIRMED` (P2)** | `server/src/purchases/purchaseService.ts:2585-2587` wraps `assertPostablePurchaseTax(decision)` in `if (docType !== 'IMPORT_BOE')` because `applyImportBoeToLinesAndDecision` (`:1255, 2573`) overrides line tax amounts with Customs BoE assessments (`cdPoisha`, `rdPoisha`, `sdPoisha`, `importVatPoisha`, `aitImportPoisha`, `atImportPoisha`). However, `boeNumber`, `boeDate`, and `customHouseCode` are not enforced as required fields when `docType === 'IMPORT_BOE'` (`:1268-1271, 1296-1298`). |
| **N-17** | `0014_withholding_returns_and_sequences.down.sql` leaves modified `number_sequences_doc_type_check` constraint behind on rollback | **`FIXED` / `OUTDATED` (Low)** | Verified in `server/migrations/0014_withholding_returns_and_sequences.down.sql:1-21`: lines 8-20 explicitly `DROP CONSTRAINT IF EXISTS number_sequences_doc_type_check` and restore the prior constraint list. |

---

### 5.3 Round 3 Claims (`R3-01` .. `R3-20`) — Complete Verification Table

All 20 Round 3 claims (`R3-01` through `R3-20`) are **`CONFIRMED`** against the current codebase with exact file and line citations:

| ID | Round 3 Claim | Disposition | Code-Verified Evidence (`file:line`) |
| :--- | :--- | :--- | :--- |
| **R3-01** | 100× Poisha-as-Taka unit boundary error across 6 services calling `ledgerService` | **`CONFIRMED` (P0)** | `money.ts:10-20` + `ledgerService.ts:647-648`; callers: `payrollService.ts:1029-1088`, `transferService.ts:209, 293, 300`, `feeService.ts:555, 615, 621`, `matchingService.ts:1063, 1169-1219`, `pettyCashService.ts:201, 250, 256, 325, 385, 391, 490, 520, 526`, `pdcService.ts:229, 276, 283, 291, 300, 457, 464, 471, 478`. |
| **R3-02** | `postPayrollRun` posts unapproved `DRAFT` runs and `approvePayrollRun` lacks maker-checker | **`CONFIRMED` (P0)** | `server/src/payroll/payrollService.ts:893-907` and `:943-945`. |
| **R3-03** | `disbursePayrollRun` marks run `DISBURSED` with fake `MFS-BULK-...` reference without debiting `2110` or crediting a bank account | **`CONFIRMED` (P0)** | `server/src/payroll/payrollService.ts:1150-1248`. |
| **R3-04** | `closeFiscalYear` uses `sourceModule: 'CLOSING'`, rejected by `JOURNAL_SOURCE_MODULES` | **`CONFIRMED` (P0)** | `server/src/close/closeService.ts:1357` vs `server/src/ledger/constants.ts:14-33` and `ledgerService.ts:622-625`. |
| **R3-05** | `reconcilePgwBatch` self-signs synthetic MFS webhook payloads and marks `signature_verified = true` | **`CONFIRMED` (P0)** | `server/src/banking/mfsWebhookService.ts:106-119, 381, 760, 808-826`. |
| **R3-06** | `generateNineTabAuditPackBuffer` fabricates financial statements, TIN, and hash-chain verification | **`CONFIRMED` (P0)** | `server/src/reports/export.ts:872-1777`. |
| **R3-07** | `payroll_runs.created_by` and `approved_by` are `TEXT` instead of `UUID REFERENCES users(id)` | **`CONFIRMED` (P2)** | `server/migrations/0015_payroll_labour_act.up.sql:69-70` (`created_by TEXT`, `approved_by TEXT`). |
| **R3-08** | `createPayrollRun` (`payrollService.ts:682-685, 733`) hardcodes flat 10% AIT and `cash_employee_count = 0` | **`CONFIRMED` (P1)** | `server/src/payroll/payrollService.ts:682-685, 733`. |
| **R3-09** | `0019_ledger_hash_chain.up.sql` trigger references non-existent `NEW.total_debit_poisha` and `NEW.total_credit_poisha` on `journals` | **`CONFIRMED` (P0)** | `server/migrations/0019_ledger_hash_chain.up.sql:33-34` vs `0004_ledger.up.sql:9-104`. |
| **R3-10** | `getVatReturnDraft` queries non-existent `tax_amount_poisha`, `issue_date`, `CUSTOMER_66`, and `RECEIVED` on `treasury_certificates` | **`CONFIRMED` (P0)** | `server/src/reports/registers.ts:570-578` vs `0020_mushak_6_6_decoupling.up.sql:1-52`. |
| **R3-11** | `verifyJournalHashChain` queries non-existent columns on `journals`, catches `42703` as `{ valid: true }`, and skips null `entry_hash` | **`CONFIRMED` (P0)** | `server/src/ledger/ledgerService.ts:2162-2178, 2210-2219`. |
| **R3-12** | `buildCloseChecks` skips `VAT_INPUT_GL_PROOF` whenever `outputActivity` is non-zero | **`CONFIRMED` (P1)** | `server/src/close/closeService.ts:411-413`. |
| **R3-13** | Registers (`getSalesVatRegister`, `getPurchaseVatRegister`, `withholdingTotals`) filter mutable current `status` instead of as-of period end | **`CONFIRMED` (P1)** | `server/src/reports/registers.ts:86, 115, 181, 425`. |
| **R3-14** | Section 177 (`generate`, `verify`, `submit`) and Mushak 6.5 (`POST /mushak-6-5`) routes only require `VIEW_REPORTS` | **`CONFIRMED` (P1)** | `server/src/routes/reports.ts:579-627, 671-685`. |
| **R3-15** | `generateSection177Return` runs `DELETE` + `INSERT` without a transaction; `createMushak65Transfer` commits stock movement before inserting transfer row | **`CONFIRMED` (P1)** | `server/src/reports/withholdingService.ts:240-502` and `server/src/reports/registers.ts:1518-1550`. |
| **R3-16** | `submitSection177Return` fabricates `ACK-177-...` acknowledgement and overwrites `verified_by` | **`CONFIRMED` (P1)** | `server/src/reports/withholdingService.ts:725-740`. |
| **R3-17** | Invitation creation/resend rate limits (`organisations.ts:142, 188`) are keyed only by `actorUserId`, and `acceptInvitation` does not clear rate-limit counters | **`CONFIRMED` (P2)** | `server/src/routes/organisations.ts:142, 188` and `server/src/routes/auth.ts:247-284`. |
| **R3-18** | `updateMembership` (`memberService.ts:68-73`) revokes all sessions of the target user across **all** organisations when their role changes in one organisation | **`CONFIRMED` (P2)** | `server/src/auth/memberService.ts:68-73` (`WHERE user_id = $1 AND revoked_at IS NULL`). |
| **R3-19** | `acceptInvitation` (`invitationService.ts:551-559`) resets `company_memberships.role_override = NULL` on conflict | **`CONFIRMED` (P2)** | `server/src/auth/invitationService.ts:555-556` (`ON CONFLICT (membership_id, company_id) DO UPDATE SET status = 'ACTIVE', role_override = NULL`). |
| **R3-20** | `resetDevelopmentDatabase` (`migrations/runner.ts:293-314`) drops `public` schema before acquiring `withMigrationLock` | **`CONFIRMED` (P3)** | `server/src/migrations/runner.ts:304-310` runs `DROP SCHEMA IF EXISTS public CASCADE` outside `withMigrationLock` (`:125-138`). |

---

# 6. Master Finding Register — Confirmed Current Issues

### Severity Taxonomy
- **P0 (Critical / Release Blocker):** Corrupts financial books, breaks core runtime workflows with unhandled SQL/application exceptions, fabricates statutory/audit evidence, or allows unauthorized GL/payroll mutation.
- **P1 (High):** Causes subledger-to-GL reconciliation drift, skips statutory period-close checks, executes multi-step writes without transactions, or violates RBAC/maker-checker on secondary workflows.
- **P2 (Medium):** Concurrency race conditions on document numbering or credit limits, IEEE-754 float math on statutory accruals, proxy IP rate-limit sharing, or missing tax-schedule edge rules.
- **P3 (Low):** Minor schema typing inconsistencies, dev-tooling lock ordering, or non-critical UX/documentation polish.

| Master ID | Source ID(s) | Severity | Category | File & Line Citations | Root Cause & Concrete Failure Scenario |
| :--- | :--- | :---: | :--- | :--- | :--- |
| **UHR-01** | `R3-09`, `F-10` | **P0** | Database Trigger / Ledger Posting | `server/migrations/0019_ledger_hash_chain.up.sql:17-40`; `0004_ledger.up.sql:9-104`; `server/src/ledger/ledgerService.ts:917, 1003, 1207, 1525` | `compute_journal_entry_hash()` (`BEFORE UPDATE ON journals`) concatenates `NEW.total_debit_poisha::text` (`:33`) and `NEW.total_credit_poisha::text` (`:34`). `journals` has no `total_debit_poisha` or `total_credit_poisha` columns (line totals live on `journal_lines`). Any attempt to post or reverse a journal triggers PostgreSQL error `42703: record "new" has no field "total_debit_poisha"`. |
| **UHR-02** | `R3-11`, `F-10` | **P0** | Ledger Hash-Chain Verification | `server/src/ledger/ledgerService.ts:2162-2178, 2210-2219` | `verifyJournalHashChain` selects `total_debit_poisha, total_credit_poisha` from `journals` (`:2164`), catches `err.code === '42703'` (`:2211`), and returns `{ valid: true, checkedCount: 0, headHash: GENESIS }`. Even if the SELECT were fixed, `:2178` (`if (!row.entry_hash) continue;`) silently skips unhashed rows. |
| **UHR-03** | `R3-01`, `F-12` | **P0** | Monetary Unit Boundary (100× Inflation) | `server/src/company/money.ts:10-20`; `server/src/ledger/ledgerService.ts:647-648`; `payrollService.ts:1029-1088`; `transferService.ts:209, 293, 300`; `feeService.ts:555, 615, 621`; `matchingService.ts:1063, 1169-1219`; `pettyCashService.ts:201, 250, 256, 325, 385, 391, 490, 520, 526`; `pdcService.ts:229, 276, 283, 291, 300, 457, 464, 471, 478` | `JournalLineInput.debit` and `.credit` are BDT strings parsed via `parseBdtToPoisha`, which multiplies integer strings by `100n`. Six services pass poisha `bigint.toString()` directly instead of `formatPoishaAsBdt(poisha)`. A 10,000.00 BDT (`1000000` poisha) transfer, fee, payroll run, petty cash voucher, or PDC cheque posts to the GL as **1,000,000.00 BDT (`100000000` poisha)**. |
| **UHR-04** | `R3-10` | **P0** | VAT Return Draft & Period Close | `server/src/reports/registers.ts:570-578`; `server/src/close/closeService.ts:394`; `0020_mushak_6_6_decoupling.up.sql:1-52` | `getVatReturnDraft` queries `SUM(tax_amount_poisha)` and `issue_date` with `direction = 'CUSTOMER_66' AND status = 'RECEIVED'` on `treasury_certificates`. Actual columns/enums are `amount_poisha`, `certificate_date`, `direction IN ('ISSUED','RECEIVED')`, and `status IN ('RECORDED','REVERSED')`. Throws PostgreSQL `42703` on every call. |
| **UHR-05** | `R3-04` | **P0** | Fiscal-Year Close | `server/src/close/closeService.ts:1353-1368`; `server/src/ledger/constants.ts:14-33`; `server/src/ledger/ledgerService.ts:622-625` | `closeFiscalYear` passes `sourceModule: 'CLOSING'` to `postSystemJournalWithinTransaction`, which validates against `JOURNAL_SOURCE_MODULES` (`constants.ts:14-33`). `'CLOSING'` is missing from `JOURNAL_SOURCE_MODULES`, throwing `400 JOURNAL_SOURCE_INVALID`. |
| **UHR-06** | `F-01`, `R3-06`, `N-11`, `N-13` | **P0** | Statutory Nine-Tab Audit Pack | `server/src/reports/export.ts:872-1777`; `server/src/routes/reports.ts:516-526` | Hardcodes fallback TIN `'130958472638'` (`:885`), swallows report errors (`:929-935`), injects multi-crore fake numbers into P&L/BS/CF/Fixed Assets/VDS/Mushak 4.3/GL tabs when empty, hardcodes `'VALID (0 Gaps, Unaltered)'` (`:1009`) and `'VERIFIED'` (`:1749`), dumps unscoped `journal_lines` (`LIMIT 2000`), and skips route validation/audit logging. |
| **UHR-07** | **NEW-02** | **P0** | Statement Drill-Down Hash Fabrication | `server/src/reports/withholdingService.ts:1037-1056, 1167` | `getStatementDrillDown` does **not** select `journals.entry_hash` or `prev_hash`. Instead, `:1037-1056` computes a fresh SHA-256 over `${r.journal_id}:${r.journal_number}:${postDateStr}:${r.line_id}` at read time and returns `verifiedChain: true` (`:1056`) and `tamperEvidentChainVerified: true` (`:1167`), misrepresenting an on-the-fly string hash as a verified database hash chain. |
| **UHR-08** | `R3-05`, **NEW-01** | **P0** | MFS Webhook Forgery & Invalid Actor UUID | `server/src/banking/mfsWebhookService.ts:106-119, 381, 538-550, 760, 808-826` | (1) `reconcilePgwBatch` signs its own payload using caller-supplied `input.secret` or global `process.env.MFS_WEBHOOK_SECRET` and marks `signature_verified = true`. (2) `resolveSystemActor` (`:538-550`) queries `SELECT membership_id AS user_id FROM company_memberships WHERE company_id = $1 LIMIT 1`—returning a `memberships.id` UUID instead of a `users.id` UUID—or falls back to `SELECT id FROM users LIMIT 1` across all tenants! Passing a `membership_id` as `actorUserId` into `postSystemJournalWithinTransaction` violates `journals.created_by REFERENCES users(id)` (`23503` FK error) or attributes journals to a random user from another tenant! |
| **UHR-09** | `N-01`, `F-05`, `N-02`, `R3-02`, `R3-03`, `R3-08` | **P0** | Payroll RBAC, Maker-Checker, GL & Tax | `server/src/routes/payroll.ts:107-328`; `server/src/payroll/payrollService.ts:212-233, 682-685, 733, 893-907, 943-945, 1150-1248` | All 10 payroll routes lack `permission` and `requireVerifiedEmail`; `approvePayrollRun` allows self-approval; `postPayrollRun` posts `DRAFT` runs and uses wrong COA codes (`5110`, `2140`, `2150`); `disbursePayrollRun` marks runs `DISBURSED` without posting any bank/salary-payable journal; `createPayrollRun` uses flat 10% AIT. |
| **UHR-10** | `F-02`, `F-03`, `N-08` | **P0** | Statutory Tax Policy Auto-Approval & Wrong Account Mapping | `server/src/company/onboardingService.ts:255-324`; `server/src/company/taxRateService.ts:264-380, 485-497, 685-697` | Both onboarding completion and one-click tax rate sync auto-approve `sales_tax_policy` and `purchase_tax_policy` without human reviewer credentials and map `reverseChargePayableAccountId` to `2150` (WPPF Payable) or `2120` (Output VAT). |
| **UHR-11** | `R3-12` | **P1** | Period Close Input VAT Proof Skipped | `server/src/close/closeService.ts:411-413` | `const relevantChecks = vat.checks.filter((check) => outputActivity ? check.key === 'VAT_OUTPUT_GL_PROOF' : check.key === 'VAT_INPUT_GL_PROOF');` — Whenever a company has any output VAT activity (`outputActivity === true`), `VAT_INPUT_GL_PROOF` is completely discarded during period close. |
| **UHR-12** | `N-04` | **P1** | WPPF Accrual Credits & Debits Same Account (`2150`) | `server/src/close/closeService.ts:1272-1345`; `server/src/payroll/payrollService.ts:1264-1275` | `postWppfAccrual` (`closeService.ts:1295`) resolves `expAccId = accMap.get('5150') ?? accMap.get('6150') ?? wppfPayableId`. Because standard COA has neither `5150` nor `6150`, `expAccId` equals `wppfPayableId` (`2150`), posting `DR 2150 / CR 2150` for the same amount (`:1308-1318`)—producing zero net balance change and zero P&L expense! |
| **UHR-13** | `N-06` | **P1** | Purchase 3-Way Match Bypassed & Untenanted GRN PO Update | `server/src/purchases/purchaseService.ts:2433-2806, 3357-3436` | `postPurchaseDocument` never validates `po_id` / `grn_id` variances or updates `purchase_order_lines.quantity_billed`. `createGoodsReceivedNote` (`:3417-3422`) updates `purchase_order_lines.quantity_received` by `id = $1` without filtering by `po_id` or `company_id`. |
| **UHR-14** | `N-07`, **NEW-03** | **P1** | Supplier Advance TDS & Open-AP View Drift | `server/src/purchases/supplierAdvanceService.ts:381-401, 533-546`; `0007_purchases_payables.up.sql:492-512` | (1) `createSupplierAdvance` (`:385`) looks up TDS Payable with `code IN ('2130', '2120')` (falling back to `2120` Output VAT!) and credits TDS without inserting into `purchase_withholding_liabilities`. (2) `purchase_ap_open_items` view only subtracts `purchase_payment_allocations`, ignoring `supplier_advance_allocations`. |
| **UHR-15** | `R3-13` | **P1** | Temporal As-Of Leakage in Registers & Withholding | `server/src/reports/registers.ts:86, 115, 181, 425` | `getSalesVatRegister`, `getPurchaseVatRegister`, and `withholdingTotals` filter on current mutable `status` (`d.status = 'POSTED'` or `status <> 'REVERSED' AND reversed_at IS NULL`) instead of checking whether a reversal occurred after the report's `to` date. |
| **UHR-16** | `R3-14`, `R3-15`, `R3-16` | **P1** | Section 177 & Mushak 6.5 Route Permissions, Tx & Fake Ack | `server/src/routes/reports.ts:579-627, 671-685`; `server/src/reports/withholdingService.ts:240-502, 725-740`; `server/src/reports/registers.ts:1518-1550` | Mutating endpoints require only `VIEW_REPORTS` (`AUDITOR` can execute); `generateSection177Return` deletes and inserts outside `withTransaction`; `submitSection177Return` fabricates `ACK-177-...` and overwrites `verified_by`; `createMushak65Transfer` commits stock movement before inserting into `inventory_branch_transfers`. |
| **UHR-17** | `F-07`, `N-12` | **P1** | Cash Flow Indirect Method Swallows P&L Error & Plugs `WC_ADJ` | `server/src/reports/statements.ts:952-963, 1035-1052` | Swallows `getProfitAndLossReport` exceptions (`pnlProfitBeforeTax = 0n`), leaves `indirectMethod.adjustments` empty, and plugs `cashGeneratedFromOps - pnlProfitBeforeTax` into `WC_ADJ`. |
| **UHR-18** | `N-09` | **P1** | Abnormal Wastage VAT Clawback Not Posted to GL or Mushak 9.1 | `server/src/inventory/mushak43Service.ts:966-976, 1026-1048, 1162`; `registers.ts:440-820` | `executeProductionBatch` computes `totalVatClawbackPoisha` (Note 27) and saves it on `production_batches`, but neither posts a GL journal line (`CR 1140 Input VAT`) nor includes it in `getVatReturnDraft`. |
| **UHR-19** | `F-03` | **P1** | Arbitrary GL Account Fallback on Customer Receipt / Advance Withholding | `server/src/sales/receivablesService.ts:305-333, 1978-2009` | `resolveWithholdingOffsetAccount` falls back to any active non-control `ASSET` or `LIABILITY` account when preferred AIT/VDS accounts are absent, and prefers `2130` (TDS Payable) for VDS (`:1998`). |
| **UHR-20** | `N-03`, `N-14`, `N-15` | **P2** | Concurrency & Document Numbering Gaps | `salesService.ts:1704-1764, 2171-2191`; `receivablesService.ts:1961-1966`; `supplierAdvanceService.ts:346-352`; `mushak43Service.ts:428-434, 928-934`; `purchaseService.ts:3134, 3372` | `COUNT(*) + 1` numbering in Customer Advances, Supplier Advances, Mushak 4.3, and Payroll Runs; `Math.random()` numbering in POs and GRNs; unlocked customer row during credit-limit evaluation in `postSalesDocument`; `approveSalesDocument` allows approving non-posting quotations. |
| **UHR-21** | `N-10`, `R3-17`, `R3-18`, `R3-19` | **P2** | Auth, Session, Invitation & Rate-Limit Edge Defects | `app.ts`; `routes/auth.ts`; `routes/organisations.ts:142, 188`; `memberService.ts:68-73`; `invitationService.ts:555-556` | Missing `trustProxy` configuration; invitation rate limit keyed only by `actorUserId`; `updateMembership` revokes user sessions across all organisations; `acceptInvitation` wipes `role_override` on existing `company_memberships`. |
| **UHR-22** | `R3-07`, `R3-20` | **P3** | Schema & Dev Migration Runner Hygiene | `0015_payroll_labour_act.up.sql:69-70`; `server/src/migrations/runner.ts:293-314` | `payroll_runs.created_by` / `approved_by` typed as `TEXT` instead of `UUID REFERENCES users(id)`; `resetDevelopmentDatabase` drops `public` schema before acquiring `withMigrationLock`. |

---

# 7. Newly Discovered Findings (Not Properly Captured Previously)

During this zero-trust review, five concrete code defects were uncovered that were either missed or understated in earlier rounds:

1. **NEW-01 (`server/src/banking/mfsWebhookService.ts:538-550` — P0):** `resolveSystemActor` executes:
   ```sql
   SELECT membership_id AS user_id FROM company_memberships WHERE company_id = $1 AND status = 'ACTIVE' LIMIT 1
   ```
   In `0002_identity_sessions_invitations.up.sql` and `0003_company_setup.up.sql`, `company_memberships.membership_id` is a foreign key to `memberships(id)`, **not** `users(id)`. When `postMfsSettlementJournal` (`:556-625`) passes that `membership_id` as `actorUserId` into `postSystemJournalWithinTransaction`, `journals.created_by` (`REFERENCES users(id)`) either throws a `23503` foreign-key violation or—if the company has no `company_memberships` rows—falls back to `:546` (`SELECT id FROM users ORDER BY created_at ASC LIMIT 1`), attributing the company's GL journal to whichever user was created first in the entire multi-tenant database!
2. **NEW-02 (`server/src/reports/withholdingService.ts:1037-1056, 1167` — P0):** `getStatementDrillDown` (used to verify ledger integrity from financial statement lines) never reads `journals.entry_hash` or `journals.prev_hash`. Instead, it computes `createHash('sha256').update(`${r.journal_id}:${r.journal_number}:${postDateStr}:${r.line_id}`).digest('hex')` at query time and returns `verifiedChain: true` and `tamperEvidentChainVerified: true`.
3. **NEW-03 (`server/src/purchases/supplierAdvanceService.ts:385` — P1):** When `tdsPoisha > 0n` and `tdsPayableAccountId` is not supplied by the caller, `createSupplierAdvance` runs:
   ```sql
   SELECT id FROM accounts WHERE company_id = $1 AND code IN ('2130', '2120') AND is_active = true ORDER BY code DESC LIMIT 1
   ```
   If `2130` (TDS Payable) is inactive or missing, it selects `2120` (**Output VAT Payable**) and credits supplier income tax withholding into Output VAT!
4. **NEW-04 (`server/src/close/closeService.ts:1295, 1308-1318` — P1):** While Round 2 noted float math in `computeWppfAccrual`, inspecting `postWppfAccrual` in `closeService.ts:1295` revealed that `expAccId` looks up account codes `'5150'` or `'6150'`, neither of which exists in `defaultCoa.ts`, and falls back to `wppfPayableId` (`2150`). As a result, `postWppfAccrual` posts a journal that **debits `2150` and credits `2150` for the exact same amount**, leaving P&L expense untouched and net liability at zero.
5. **NEW-05 (`server/src/purchases/purchaseService.ts:3416-3423` — P1):** In `createGoodsReceivedNote`, when `line.poLineId` is provided, the service executes:
   ```sql
   UPDATE purchase_order_lines SET quantity_received = quantity_received + $2::numeric WHERE id = $1
   ```
   without joining `purchase_orders` or checking `po_id = input.grn.poId` and `company_id = input.companyId`. A crafted `poLineId` UUID can mutate `quantity_received` on another purchase order or another tenant's purchase order line.

---

# 8. False Positives, Outdated Claims, Fixed Items & Severity Corrections

To maintain strict analytical honesty, the following historical claims were downgraded, marked fixed, or corrected based on current code evidence:

1. **Round 1 `F-08` (Demo vs Production Shell Contagion) — `FIXED` / `OUTDATED`:**
   - **Evidence:** `src/ErpShell.tsx:13-35` uses `React.lazy` to load `./shell/ProductionShell` by default and only loads `./demo/DemoShell` when `demoMode` (`VITE_DEMO_MODE === 'true'`) is active. Production components do not import synthetic demo stores.
2. **Round 2 `N-03` (Sales Quotations / Proforma Invoices Posted Directly to GL) — `PARTIALLY FIXED` (Downgraded to P2):**
   - **Evidence:** `postSalesDocument` (`server/src/sales/salesService.ts:2156-2162`) explicitly throws `409 SALES_QUOTATION_CONVERT_REQUIRED` if `row.doc_type === 'SALES_QUOTATION' || row.doc_type === 'PROFORMA_INVOICE'`. Only `approveSalesDocument` (`:1704-1764`) still lacks a guard preventing approval of non-posting quotations.
3. **Round 2 `N-17` (`0014_withholding_returns_and_sequences.down.sql` Incomplete Rollback) — `FIXED` / `OUTDATED`:**
   - **Evidence:** `server/migrations/0014_withholding_returns_and_sequences.down.sql:8-20` properly drops and recreates `number_sequences_doc_type_check`.

---

# 9. Financial Integrity, Double-Entry & Monetary Unit Matrix

### Complete Call-Site Audit of `postSystemJournalWithinTransaction` & `createSystemJournalDraftWithinTransaction`

`validateJournalInput` (`server/src/ledger/ledgerService.ts:647-648`) calls `parseBdtToPoisha(line.debit)` and `parseBdtToPoisha(line.credit)`. Because `parseBdtToPoisha` (`server/src/company/money.ts:10-20`) interprets strings without decimals as whole BDT and multiplies by `100n`, every caller **must** pass `formatPoishaAsBdt(poisha)` (e.g., `"10000.00"`), **never** `poisha.toString()` (e.g., `"1000000"`).

| Caller Service & Function | File & Lines | Value Passed to `debit` / `credit` | Unit Status | Financial Impact |
| :--- | :--- | :--- | :---: | :--- |
| `salesService.ts` (`buildJournalLines`) | `salesService.ts:1793, 1798` | `formatPoishaAsBdt(amount)` | **SAFE (1×)** | Correct poisha-to-BDT conversion. |
| `receivablesService.ts` (`postSalesReceipt`, `createCustomerAdvance`, `allocateCustomerAdvanceToInvoice`) | `receivablesService.ts:751-803, 1971-2013, 2186-2195` | `formatPoishaAsBdt(...)` | **SAFE (1×)** | Correct poisha-to-BDT conversion. |
| `purchaseService.ts` (`buildJournalLines`) | `purchaseService.ts:2214, 2226` | `formatPoishaAsBdt(amount)` | **SAFE (1×)** | Correct poisha-to-BDT conversion. |
| `payablesService.ts` (`postPurchasePayment`) | `payablesService.ts` | `formatPoishaAsBdt(...)` | **SAFE (1×)** | Correct poisha-to-BDT conversion. |
| `supplierAdvanceService.ts` (`createSupplierAdvance`, `applySupplierAdvanceToBill`) | `supplierAdvanceService.ts:365, 373, 396, 579` | `formatPoishaAsBdt(...)` | **SAFE (1×)** | Correct poisha-to-BDT conversion. |
| `mfsWebhookService.ts` (`postMfsSettlementJournal`) | `mfsWebhookService.ts:583, 592, 601` | `formatPoishaAsBdt(...)` | **SAFE (1×)** | Correct unit conversion (but fails actor FK via **NEW-01**). |
| `mushak43Service.ts` (`executeProductionBatch`) | `mushak43Service.ts:1029, 1036, 1045` | `formatPoishaAsBdt(...)` | **SAFE (1×)** | Correct poisha-to-BDT conversion. |
| `closeService.ts` (`postDepreciationRun`, `executeRecurringTemplate`, `postAccrualReversal`, `postWppfAccrual`, `closeFiscalYear`) | `closeService.ts:1310, 1316, 1331, 1338, 1349, 1383` | `formatPoishaAsBdt(...)` | **SAFE (1×)** | Correct unit conversion (but `closeFiscalYear` fails `R3-04` and `postWppfAccrual` fails `N-04`). |
| **`payrollService.ts` (`postPayrollRun`)** | `payrollService.ts:1029-1088` | `grossPoisha.toString()`, `netPayablePoisha.toString()`, etc. | **BROKEN (100×)** | **Inflates all payroll GL postings by 100×.** |
| **`transferService.ts` (`createBankTransfer`)** | `transferService.ts:209, 293, 300` | `amountPoisha.toString()` | **BROKEN (100×)** | **Inflates all inter-bank/MFS transfers by 100×.** |
| **`feeService.ts` (`postBankFee`)** | `feeService.ts:555, 615, 621` | `baseAmountPoisha.toString()`, `vatAmountPoisha.toString()`, `amountPoisha.toString()` | **BROKEN (100×)** | **Inflates all bank fee & interest journals by 100×.** |
| **`matchingService.ts` (`createBankGlRequest`)** | `matchingService.ts:1063, 1169-1219` | `absAmount.toString()`, `baseAmountPoisha.toString()`, `vatAmountPoisha.toString()` | **BROKEN (100×)** | **Inflates all bank reconciliation GL draft requests by 100×.** |
| **`pettyCashService.ts` (`createPettyCashFund`, `postPettyCashVoucher`, `replenishPettyCashFund`)** | `pettyCashService.ts:201, 250, 256, 325, 385, 391, 490, 520, 526` | `imprestLimitPoisha.toString()`, `netExpensePoisha.toString()`, `vatAmountPoisha.toString()`, `grossAmountPoisha.toString()`, `replenishPoisha.toString()` | **BROKEN (100×)** | **Inflates all petty cash establishment, expense, and replenishment journals by 100×.** |
| **`pdcService.ts` (`registerPdcCheque`, `clearPdcCheque`)** | `pdcService.ts:229, 276, 283, 291, 300, 457, 464, 471, 478` | `amountPoisha.toString()` | **BROKEN (100×)** | **Inflates all PDC registration and clearing journals by 100×.** |

---

# 10. Database Schema, Migrations, Triggers, Views & Concurrency Audit

1. **Broken Trigger `journals_compute_hash_trigger` (`0019_ledger_hash_chain.up.sql:17-48`):**
   - Fires `BEFORE UPDATE ON journals` when `NEW.status IN ('POSTED', 'REVERSED') AND (OLD.status IS DISTINCT FROM NEW.status)`.
   - Lines 33–34 reference `COALESCE(NEW.total_debit_poisha::text, '0')` and `COALESCE(NEW.total_credit_poisha::text, '0')`.
   - `journals` (`0004_ledger.up.sql:9-104`) has no such columns. Every journal status transition to `'POSTED'` or `'REVERSED'` aborts the transaction.
2. **Stale View `purchase_ap_open_items` (`0007_purchases_payables.up.sql:492-512`):**
   - Computes `outstanding_poisha` as `d.gross_poisha - COALESCE(a.allocated_poisha, 0)` where `a` sums only `purchase_payment_allocations`.
   - Migration `0026_recurring_accruals_advances_stockcount.up.sql` added `supplier_advance_allocations` (`:78-96`) and updated `sales_ar_open_items` (`:130-166`) to subtract `customer_advance_allocations`, **but forgot to update `purchase_ap_open_items`**.
   - Furthermore, `purchase_ap_open_items` does not filter `d.doc_type IN ('PURCHASE_BILL', 'EXPENSE_VOUCHER', 'IMPORT_BOE')` or subtract posted `DEBIT_NOTE` documents (`0021`/`0023`), causing posted `DEBIT_NOTE` rows to appear as positive open bills in `purchase_ap_open_items`!
3. **Missing Foreign Keys & Weak Types in `0015_payroll_labour_act.up.sql`:**
   - `payroll_runs.created_by` and `approved_by` (`:69-70`) are `TEXT` with no `REFERENCES users(id)`.
4. **Non-Transactional Multi-Statement Writes:**
   - `generateSection177Return` (`withholdingService.ts:240-502`) runs `DELETE FROM withholding_tax_returns`, `INSERT INTO withholding_tax_returns`, and `INSERT INTO withholding_return_lines` directly on the pool without `withTransaction`.
   - `createMushak65Transfer` (`registers.ts:1472-1595`) commits `executeStockCommand` (`:1518`) in its own transaction before inserting into `inventory_branch_transfers` (`:1550`).

---

# 11. Bangladesh Tax, VAT, VDS/TDS, Treasury, Payroll & Statutory Audit

1. **Mushak 9.1 VAT Return Draft (`registers.ts:440-820`):**
   - Crashes at `:570-578` due to querying non-existent `tax_amount_poisha` and `issue_date` on `treasury_certificates` (`R3-10`).
   - Does not include abnormal wastage input VAT clawback (`production_batches.vat_rebate_clawback_poisha`) in Part 5 Note 27 (`N-09`).
2. **Mushak 6.6 Customer VDS Certificates (`0020_mushak_6_6_decoupling.up.sql` & `treasuryService.ts` vs `registers.ts`):**
   - Migration `0020` migrated `treasury_certificates` to `direction IN ('ISSUED', 'RECEIVED')`, `status IN ('RECORDED', 'REVERSED')`, `amount_poisha`, and `certificate_date`, but `registers.ts:570-578` was left on the pre-0020 schema vocabulary.
3. **Section 177 Withholding Return (`withholdingService.ts:153-760`):**
   - `submitSection177Return` (`:725-740`) fabricates `ackNumber = ACK-177-${current.taxPeriod}-${randomUUID().slice(0, 8).toUpperCase()}` and overwrites `verified_by = $3` with the submitting user's ID.
4. **Income Tax Act 2023 Payroll AIT (`payrollService.ts:682-685`):**
   - Ignores `tax_slabs_2024` (`0022_tax_psr_and_slabs.up.sql`) and applies a flat 10% deduction on monthly gross pay above 37,500 BDT.
5. **Bangladesh Labour Act 2006 Section 234 WPPF (`payrollService.ts:1264-1275` & `closeService.ts:1272-1345`):**
   - Uses IEEE-754 `Number` arithmetic (`Math.round(Number(netProfitPoisha) * 0.05)`) and posts `DR 2150 / CR 2150` when account `5150`/`6150` is absent.

---

# 12. Security, Auth, RBAC, Tenant Isolation & Maker-Checker Audit

1. **Unprotected Payroll Routes (`server/src/routes/payroll.ts:107-328`):**
   - All 10 routes declare `{ config: { auth: { mode: 'company' } } }` without a `permission` property or `requireVerifiedEmail` check. An `AUDITOR` (read-only role) or unverified `OPERATOR` can create employees, generate/approve/post/disburse payroll runs, and record employee loans.
2. **Report Mutation Routes Permitted to Read-Only `AUDITOR` (`server/src/routes/reports.ts:579-627, 671-685`):**
   - `POST /companies/:companyId/reports/withholding/section177/generate`, `verify`, `submit`, and `POST /companies/:companyId/reports/mushak-6-5` only check `permission: 'VIEW_REPORTS'`, which `AUDITOR` holds (`permissions.ts:64`).
3. **Cross-Tenant / Invalid Actor Resolution in MFS Webhooks (`mfsWebhookService.ts:538-550`):**
   - `resolveSystemActor` selects `membership_id` (not `user_id`) from `company_memberships`, or falls back to `SELECT id FROM users ORDER BY created_at ASC LIMIT 1` across the entire database.
4. **Cross-Tenant / Unscoped `purchase_order_lines` Update in GRN (`purchaseService.ts:3416-3423`):**
   - `UPDATE purchase_order_lines SET quantity_received = quantity_received + $2::numeric WHERE id = $1` lacks a `company_id` / `po_id` predicate.
5. **Broken Maker-Checker Controls:**
   - **Payroll:** `approvePayrollRun` (`payrollService.ts:893-907`) has no `created_by !== userId` check, and `postPayrollRun` (`:943-945`) allows posting `DRAFT` runs directly.
   - **Tax Policy:** `completeOnboarding` (`onboardingService.ts:255-324`) and `activateTaxPoliciesWithinTransaction` (`taxRateService.ts:264-380`) auto-approve `sales_tax_policy` and `purchase_tax_policy`.
   - **Section 177 Return:** `submitSection177Return` (`withholdingService.ts:725-740`) allows submitting a `DRAFT` return without prior verification and overwrites `verified_by`.

---

# 13. API Contract, Route Inventory & Validation Audit

1. **Startup Route Auth Enforcement (`server/src/auth/context.ts:81-93`):**
   - `validateAuthRouteOptions` ensures every registered route declares `config.auth`.
2. **Route-Level Validation & Permission Gaps:**
   - `GET /companies/:companyId/reports/audit-pack-9tab.xlsx` (`routes/reports.ts:516-526`): Bypasses `parseInput` (no UUID check on `companyId` or `fiscalYearId`), skips `assertExportable`, and writes no audit event.
   - `POST /companies/:companyId/reports/withholding/section177/*` & `POST /companies/:companyId/reports/mushak-6-5` (`routes/reports.ts:579-627, 671-685`): Guarded only by `VIEW_REPORTS`.
   - `/companies/:companyId/payroll/*` (`routes/payroll.ts:107-328`): Missing `permission` and `requireVerifiedEmail()` on all mutating endpoints.
   - `POST /companies/:companyId/purchases/advances` & `apply` (`routes/purchases.ts:730, 751`): Falls back to `SUPP-ADV-${companyId}-${Date.now()}` if `Idempotency-Key` header is omitted, defeating retry idempotency.

---

# 14. Frontend, UX, Accessibility, Localization & Design-System Audit

1. **Strengths Verified in Code:**
   - Bilingual `en-BD` / `bn-BD` support with local self-hosted fonts (`Inter` and `Noto Sans Bengali` in `/public/fonts/`) and Bengali numeral formatting (`src/core/money.ts`, `src/core/i18n.ts`).
   - Reduced-motion accessibility respected via `<MotionConfig reducedMotion="user">` in `src/ErpShell.tsx:30` and `src/App.tsx`.
   - Clean quiet-luxury design token system in `src/index.css` (`ql-card`, `ql-btn`, `ql-badge`).
2. **Frontend-to-Backend Truthfulness Gaps:**
   - `src/components/tax/NbrTaxScheduleSection.tsx:159` encourages users to *"Import the latest NBR VAT, VDS, and Income Tax Act 2023 TDS rates in one click—no manual entry or form gates required. Statutory GL accounts are linked automatically."* In the backend (`taxRateService.ts:264-380`), this one-click action silently auto-approves statutory tax policies under a synthetic reviewer name and maps Reverse-Charge VAT to `2150` (WPPF Payable).

---

# 15. Demo, Marketing, Seed Data & Synthetic-Book Separation Audit

1. **Frontend Separation (`src/ErpShell.tsx:13-35`):**
   - **PASS:** `ProductionShell` and `DemoShell` are cleanly separated into lazy-loaded chunks; `ProductionShell` never imports `src/demo/**`.
2. **Backend Contamination (`server/src/reports/export.ts:872-1777`):**
   - **CRITICAL FAIL (`P0`):** Production backend `generateNineTabAuditPackBuffer` contains hardcoded synthetic demo company fallback data (`companyTin = '130958472638'`, `'Fintuity Enterprise Ltd.'`, multi-crore fake P&L/BS/CF figures, fake fixed assets `'Industrial Generator 500kVA'`, fake suppliers `' Grameenphone Ltd'`, fake Mushak 4.3 BOM `'FG-1001 · Industrial Transformer 100kVA'`, and fake GL lines `'Opening Equity Injection'`) that are written directly into exported `.xlsx` workbooks whenever a real company has empty tables or a sub-query throws!

---

# 16. Testing, Self-Check, Smoke, Gate & CI Truthfulness Audit

1. **Static & Build Gates (`package.json`):**
   - `npm run check:secrets`, `npm run typecheck`, and `npm run lint` all pass (`0` errors).
2. **Why Static Gates Missed the P0 Blockers:**
   - **SQL/PLpgSQL Blind Spot:** `tsc` and `eslint` do not validate column names inside raw SQL template strings (`ledgerService.ts:2164`, `registers.ts:570-578`) or PL/pgSQL trigger bodies (`0019_ledger_hash_chain.up.sql:33-34`).
   - **Swallowed Exceptions:** `verifyJournalHashChain` (`ledgerService.ts:2211`) catches SQLSTATE `'42703'` and returns `{ valid: true }`; `generateNineTabAuditPackBuffer` (`export.ts:929-935`) wraps every report call in `try { ... } catch {}` and substitutes synthetic data; `getCashFlowStatement` (`statements.ts:961`) wraps `getProfitAndLossReport` in `try { ... } catch {}`.
   - **Stringly-Typed Money Boundary:** Because `JournalLineInput.debit` and `.credit` are typed as plain `string`, passing `poisha.toString()` instead of `formatPoishaAsBdt(poisha)` compiles without any TypeScript error while multiplying amounts by `100×` at runtime.

---

# 17. Performance, Scalability, Observability & Operations Audit

1. **N+1 Query Patterns:**
   - `listPurchaseOrders` (`purchaseService.ts:3252-3276`) and `listGoodsReceivedNotes` (`:3481-3499`) execute a separate `SELECT ... FROM purchase_order_lines` / `goods_received_note_lines` query inside a `for (const row of orders.rows)` loop instead of batch-loading with `WHERE po_id = ANY($1::uuid[])` (unlike `listMushak43Declarations` in `mushak43Service.ts:613-621`, which properly uses `ANY($2::uuid[])`).
2. **Unbounded / Unscoped Queries:**
   - `generateNineTabAuditPackBuffer` (`export.ts:1720-1734`) queries `journal_lines` across all fiscal years up to `LIMIT 2000`.
3. **Observability & Error Swallowing:**
   - Silent `catch {}` blocks in `export.ts:929-935, 1445, 1529, 1618, 1697, 1735`, `statements.ts:961`, and `ledgerService.ts:2210` hide database schema bugs from application logs and monitoring.

---

# 18. Dependencies, Build Pipeline, Docker & Supply-Chain Audit

1. **Dependencies (`/package.json` & `/server/package.json`):**
   - Clean, minimal dependency footprint: Fastify 5, `pg`, `zod`, `exceljs`, `pdfkit`, `pino` on the backend; React 18, `lucide-react`, `framer-motion`, Tailwind CSS on the frontend.
2. **Secret Hygiene:**
   - `scripts/check-secrets.mjs` verified `0` hardcoded secrets in tracked source files. (Note: `mfsWebhookService.ts:114` uses `process.env.MFS_WEBHOOK_SECRET` as a global fallback across tenants, which is a multi-tenant isolation flaw rather than a committed secret.)

---

# 19. Documentation vs Implementation Drift Matrix

| Documented Claim (`README.md`, `SPEC.md`, `WORKFLOW_BLUEPRINT.md`, `SECURITY_REVIEW.md`) | Actual Implementation in Code | Drift Severity |
| :--- | :--- | :---: |
| **"Immutable SHA-256 hash-chained general ledger (`0019_ledger_hash_chain.up.sql`)"** | Trigger references non-existent `NEW.total_debit_poisha` / `NEW.total_credit_poisha` (`0019:33-34`), crashing every journal post/reversal; `verifyJournalHashChain` catches `42703` and returns `{ valid: true }` (`ledgerService.ts:2211`); drill-down (`withholdingService.ts:1037-1056`) fabricates SHA-256 hashes on the fly. | **P0** |
| **"All monetary values are stored in integer poisha and converted deterministically at service boundaries"** | Six backend services pass poisha strings directly into `postSystemJournalWithinTransaction` / `createSystemJournalDraftWithinTransaction`, multiplying GL postings by **100×** (`R3-01`). | **P0** |
| **"Statutory 9-Tab Audit Pack exports real, reconciled ledger and tax registers"** | `export.ts:872-1777` swallows errors, hardcodes TIN `130958472638`, injects multi-crore synthetic fallback rows, and hardcodes `'VALID (0 Gaps, Unaltered)'`. | **P0** |
| **"Strict RBAC & Maker-Checker on high-risk financial and payroll operations"** | `/payroll/*` routes omit `permission` and `requireVerifiedEmail`; `approvePayrollRun` allows self-approval; `postPayrollRun` posts `DRAFT` runs; Section 177 and Mushak 6.5 mutation routes only require `VIEW_REPORTS`. | **P0** |
| **"3-Way Match (PO -> GRN -> Purchase Bill) prevents unverified supplier billing"** | `postPurchaseDocument` (`purchaseService.ts:2433-2806`) never invokes 3-way match validation or updates `quantity_billed` on `purchase_order_lines`. | **P1** |

---

# 20. Prioritized Remediation Roadmap & Verification Matrix

### Phase 1: Stop-the-Bleeding P0 Ledger, Trigger, Monetary Boundary & Close Fixes (Immediate)
1. **Fix `0019_ledger_hash_chain.up.sql` (via forward migration `0028_fix_journal_hash_chain.up.sql`) & `ledgerService.ts`:**
   - Rewrite `compute_journal_entry_hash()` to compute `SUM(debit_poisha)` and `SUM(credit_poisha)` from `journal_lines WHERE company_id = NEW.company_id AND journal_id = NEW.id` instead of referencing non-existent `NEW.total_debit_poisha` / `NEW.total_credit_poisha`.
   - Remove the `42703` catch-and-pass block in `verifyJournalHashChain` (`ledgerService.ts:2210-2219`), aggregate `journal_lines` in the verifier query, and fail verification (`valid: false`) if any posted/reversed journal has `entry_hash IS NULL`.
2. **Fix the 6 Poisha-as-BDT Callers (`R3-01`):**
   - Replace `.toString()` with `formatPoishaAsBdt(...)` in `payrollService.ts:1029-1088`, `transferService.ts:209, 293, 300`, `feeService.ts:555, 615, 621`, `matchingService.ts:1063, 1169-1219`, `pettyCashService.ts:201, 250, 256, 325, 385, 391, 490, 520, 526`, and `pdcService.ts:229, 276, 283, 291, 300, 457, 464, 471, 478`.
3. **Fix `getVatReturnDraft` (`registers.ts:570-578`) & `buildCloseChecks` (`closeService.ts:411-413`):**
   - Update the `treasury_certificates` query in `registers.ts:570-578` to use `SUM(amount_poisha)`, `certificate_date`, `direction = 'RECEIVED'`, and `status = 'RECORDED'`.
   - Fix `closeService.ts:411-413` to include both `VAT_OUTPUT_GL_PROOF` (when `outputActivity`) and `VAT_INPUT_GL_PROOF` (when `inputActivity`).
4. **Fix `JOURNAL_SOURCE_MODULES` (`ledger/constants.ts:14-33`):**
   - Add `'CLOSING'`, `'CLOSE'`, and `'WPPF'` to `JOURNAL_SOURCE_MODULES` so `closeFiscalYear` (`closeService.ts:1357`) matches `0027_enterprise_workflows_completion.up.sql:99-105`.

### Phase 2: Eliminate Synthetic Data Fabrication & MFS/Tax/Payroll P0 Security Flaws
5. **Purge Synthetic Fallbacks from `export.ts` & `withholdingService.ts`:**
   - Remove all synthetic fallback rows, hardcoded TIN `'130958472638'`, swallowed `catch {}` blocks, and hardcoded `'VALID'`/`'VERIFIED'` strings from `generateNineTabAuditPackBuffer` (`export.ts:872-1777`). Scope Tab 9 GL query to the fiscal year's date range. Validate params with `parseInput`, enforce `assertExportable`, and log `report.exported` in `routes/reports.ts:516-526`.
   - In `withholdingService.ts:1037-1056, 1167`, query real `j.entry_hash` and `j.prev_hash` and call `verifyJournalHashChain` instead of fabricating SHA-256 strings at read time.
6. **Harden MFS Webhooks (`mfsWebhookService.ts`):**
   - Remove self-signing from `reconcilePgwBatch` (`:808-826`); require per-company webhook secrets; fix `resolveSystemActor` (`:538-550`) to join `memberships m ON m.id = cm.membership_id` and select `m.user_id` scoped strictly to `company_id = $1` (never `SELECT id FROM users LIMIT 1`).
7. **Lock Down Payroll & Tax Policy Governance (`routes/payroll.ts`, `payrollService.ts`, `onboardingService.ts`, `taxRateService.ts`):**
   - Add explicit `permission` (`MANAGE_MASTERS_AND_COA`, `CREATE_COMMERCIAL_DRAFT`, `APPROVE_HIGH_VALUE`, `POST_TO_GL`) and `requireVerifiedEmail` to all `/payroll/*` routes (`routes/payroll.ts:107-328`).
   - Enforce maker-checker in `approvePayrollRun` (`created_by !== userId`), require `status === 'APPROVED'` in `postPayrollRun`, implement real bank/MFS GL journal posting (`DR 2110 / CR Bank`) in `disbursePayrollRun`, align payroll COA codes with `defaultCoa.ts` (`6010`, `2142`, `2155`), and compute AIT using `tax_slabs_2024`.
   - Stop auto-approving `sales_tax_policy` and `purchase_tax_policy` in `onboardingService.ts` and `taxRateService.ts`; map Reverse-Charge VAT to a dedicated Reverse-Charge VAT Payable account (`2125`), never `2150` (WPPF Payable).

### Phase 3: Subledger Reconciliation, Transactions, 3-Way Match & Auth Hardening (P1/P2)
8. **Update `purchase_ap_open_items` View & Supplier Advances:**
   - Subtract `supplier_advance_allocations` and posted `DEBIT_NOTE` documents in `purchase_ap_open_items`; insert `purchase_withholding_liabilities` on supplier advance TDS; remove `'2120'` fallback from `supplierAdvanceService.ts:385`.
9. **Wrap Section 177 & Mushak 6.5 in Transactions and Require `POST_TO_GL`:**
   - Require `POST_TO_GL` on Section 177 and Mushak 6.5 mutation routes (`routes/reports.ts:579-627, 671-685`); wrap `generateSection177Return` and `createMushak65Transfer` in single transactions; require real challan/acknowledgement input in `submitSection177Return`.
10. **Enforce 3-Way Match on Purchase Bills & Scope GRN PO Line Updates:**
    - Validate PO/GRN quantities and prices inside `postPurchaseDocument` when `po_id`/`grn_id` are present, and add `AND po_id = $3` tenant/PO scoping to `UPDATE purchase_order_lines` in `createGoodsReceivedNote` (`purchaseService.ts:3417-3422`).

---

# 21. 15-Dimension Scorecard

| # | Dimension | Weight | Score (0–10) | Weighted Score | Primary Evidence Driving Score |
| :---: | :--- | :---: | :---: | :---: | :--- |
| 1 | **Double-Entry & Monetary Precision** | 12% | **2.5 / 10** | 3.00 | `BIGINT` poisha design is sound, but 6 services pass poisha as BDT (`R3-01`, **100×** inflation) and WPPF debits/credits the same account (`N-04`). |
| 2 | **Ledger Immutability & Tamper-Evident Chain** | 10% | **1.0 / 10** | 1.00 | `0019` trigger references non-existent columns (`R3-09`); verifier swallows `42703` as `valid: true` (`R3-11`); drill-down fabricates SHA-256 (`NEW-02`). |
| 3 | **Database Schema, Views, Triggers & Migrations** | 8% | **4.5 / 10** | 3.60 | Strong constraints in `0001..0018`, but broken trigger in `0019`, stale `purchase_ap_open_items` view (`N-07`), and `TEXT` user IDs in `0015` (`R3-07`). |
| 4 | **Bangladesh VAT, VDS/TDS, Treasury & NBR Compliance** | 10% | **3.0 / 10** | 3.00 | `getVatReturnDraft` crashes with `42703` (`R3-10`); Section 177 fakes ack numbers (`R3-16`); auto-approved tax policies map RC VAT to `2150` (`F-02`). |
| 5 | **Commercial Workflows (Sales, AR, Purchases, AP)** | 8% | **5.5 / 10** | 4.40 | Invoice/Bill/Receipt/Payment core flows work (once `0019` trigger is fixed), but 3-way match is bypassed (`N-06`) and advance allocations drift (`N-07`). |
| 6 | **Banking, MFS Webhooks, Petty Cash & PDC** | 7% | **2.0 / 10** | 1.40 | Transfers, fees, matching, petty cash, and PDC all suffer 100× inflation (`R3-01`); MFS batch self-signs webhooks (`R3-05`) and uses `membership_id` as `user_id` (`NEW-01`). |
| 7 | **Payroll, WPPF & Bangladesh Labour Act 2006** | 6% | **2.0 / 10** | 1.20 | Zero route permissions (`N-01`), no maker-checker (`R3-02`), 100× GL inflation (`R3-01`), no disbursement journal (`R3-03`), flat 10% AIT (`R3-08`). |
| 8 | **Inventory, Manufacturing (Mushak 4.3) & Fixed Assets** | 6% | **5.5 / 10** | 3.30 | Weighted-average costing and BOM batch execution work, but Note 27 VAT clawback is not posted to GL or Mushak 9.1 (`N-09`), and Mushak 6.5 is non-atomic (`R3-15`). |
| 9 | **Period Close, Fiscal-Year Close & Accruals** | 6% | **2.5 / 10** | 1.50 | `buildCloseChecks` crashes via `getVatReturnDraft` (`R3-10`) and skips Input VAT proof (`R3-12`); `closeFiscalYear` throws `JOURNAL_SOURCE_INVALID` (`R3-04`). |
| 10 | **Financial Statements, Registers & Statutory Exports** | 7% | **2.0 / 10** | 1.40 | 9-Tab Audit Pack fabricates multi-crore numbers & fake TIN (`F-01`); Cash Flow Indirect Method plugs `WC_ADJ` (`F-07`); registers leak post-period reversals (`R3-13`). |
| 11 | **Authentication, RBAC, Tenant Isolation & Maker-Checker** | 7% | **5.0 / 10** | 3.50 | Strong session/CSRF/guard architecture (`context.ts`), undermined by `/payroll/*` (`N-01`), `/reports/*` (`R3-14`), GRN PO update (`NEW-05`), and MFS actor fallback (`NEW-01`). |
| 12 | **Frontend Architecture, UX, Localization & Accessibility** | 4% | **8.5 / 10** | 3.40 | High-craft bilingual UI (`en-BD`/`bn-BD`), local fonts, reduced-motion support, and clean component structure. |
| 13 | **Demo / Marketing Isolation vs Production Truth** | 3% | **6.0 / 10** | 1.80 | Frontend `ErpShell.tsx` cleanly isolates `DemoShell`, but backend `export.ts` embeds synthetic demo numbers in production audit pack exports (`F-01`). |
| 14 | **Testing, Verification Gates & CI Truthfulness** | 3% | **5.0 / 10** | 1.50 | `tsc`, `eslint`, and `check:secrets` pass 100%, but lack of live-DB migration/posting execution in default gates hid `0019` trigger and `42703` query crashes. |
| 15 | **Code Hygiene, Build Pipeline, Docker & Operations** | 3% | **7.5 / 10** | 2.25 | Clean TypeScript monorepo, zero secret leaks, deterministic migration checksums, minor N+1 and swallowed-error issues. |
| **TOTAL** | **All 15 Dimensions** | **100%** | — | **41.85 / 100** | **Overall Verdict: `NO-GO`** |

---

# 22. Final Sign-Off Checklist

Before Fintuity Accounting Suite can transition from **`NO-GO`** to **`GO`**, every item below must be verified by automated integration tests running against a real PostgreSQL instance with all migrations applied:

- [ ] **1. Journal Hash Trigger Fixed (`UHR-01` / `R3-09`):** `compute_journal_entry_hash()` computes debit/credit totals from `journal_lines`; posting and reversing journals succeed without `42703` errors.
- [ ] **2. Hash-Chain Verifier Honest (`UHR-02` / `R3-11` / `NEW-02`):** `verifyJournalHashChain` no longer catches `42703` as `valid: true`, rejects `NULL` `entry_hash` rows, and `getStatementDrillDown` reads actual `journals.entry_hash`.
- [ ] **3. Monetary Unit Boundary Unified (`UHR-03` / `R3-01`):** Payroll, Bank Transfers, Bank Fees, Bank Reconciliation GL Requests, Petty Cash, and PDC Cheques pass `formatPoishaAsBdt(poisha)` (1× face value) and are covered by unit-boundary assertion tests.
- [ ] **4. VAT Return Draft & Period Close Fixed (`UHR-04` / `R3-10` / `R3-12`):** `getVatReturnDraft` queries `amount_poisha`, `certificate_date`, `direction = 'RECEIVED'`, and `status = 'RECORDED'` on `treasury_certificates`; `buildCloseChecks` enforces both `VAT_OUTPUT_GL_PROOF` and `VAT_INPUT_GL_PROOF`.
- [ ] **5. Fiscal-Year Close Fixed (`UHR-05` / `R3-04`):** `'CLOSING'` is registered in `JOURNAL_SOURCE_MODULES` and `closeFiscalYear` posts closing entries end-to-end.
- [ ] **6. Zero Synthetic Data in Production Exports (`UHR-06` / `F-01`):** `generateNineTabAuditPackBuffer` contains zero hardcoded TINs, zero synthetic fallback numbers, zero swallowed exceptions, and full fiscal-year scoping, with route-level Zod validation, `assertExportable`, and audit logging.
- [ ] **7. MFS Webhook Security & Actor Resolution Fixed (`UHR-08` / `R3-05` / `NEW-01`):** `reconcilePgwBatch` does not self-sign webhooks; per-company webhook secrets are enforced; `resolveSystemActor` resolves a valid tenant `users.id` UUID.
- [ ] **8. Payroll RBAC, Maker-Checker, COA & Disbursement Fixed (`UHR-09` / `N-01` / `R3-02` / `R3-03`):** All `/payroll/*` routes enforce permissions and email verification; self-approval and unapproved posting are blocked; `disbursePayrollRun` posts `DR 2110 / CR Bank`; AIT uses statutory slabs.
- [ ] **9. Human Tax Policy Approval & Account Mapping Restored (`UHR-10` / `F-02`):** Onboarding and tax-pack sync leave tax policies in `PENDING_APPROVAL` (or require explicit qualified reviewer credentials) and map Reverse-Charge VAT to a dedicated liability account (`2125`), never `2150` (WPPF Payable).
- [ ] **10. Subledger Views, 3-Way Match & Section 177 Hardened (`UHR-13` / `UHR-14` / `UHR-16`):** `purchase_ap_open_items` subtracts supplier advance allocations and debit notes; `postPurchaseDocument` enforces 3-way match; GRN scopes `purchase_order_lines` updates by company and PO; Section 177 and Mushak 6.5 require `POST_TO_GL` and execute atomically inside `withTransaction`.
