# FINTUITY ACCOUNTING SUITE — INDEPENDENT TECHNICAL, ACCOUNTING & SECURITY AUDIT
**Document ID:** `Argon_INDEPENDENT_TECHNICAL_AUDIT.md`  
**Audit Standard:** Enterprise ERP Architecture, Double-Entry Accounting Invariants, NBR Statutory Compliance & Application Security (NetSuite / SAP / Xero Benchmark)  
**Audit Scope:** Full-stack inspection of 441 repository files (`src/`, `server/src/`, `server/migrations/0001..0017`, `tests/`, `scripts/`)

---

## 1. EXECUTIVE TECHNICAL SUMMARY & CURRENT-STATE REALITY

Fintuity Accounting Suite is **not** a toy prototype, nor is it a finished enterprise ERP. It is a **dual-mode TypeScript/Fastify/PostgreSQL accounting platform** with an unusually strong transactional core (integer `BIGINT` poisha precision, database-level immutability triggers, advisory transaction locks, maker-checker opening balances, and route-level CSRF/RBAC enforcement) paired with **seven release-blocking functional and statutory disconnects** that currently prevent safe production sign-off for real Bangladeshi companies.

### 1.1 Dual-Runtime Architecture (What Exists vs. What Is Simulated)
1. **Synthetic Demo Runtime (`src/demo/DemoShell.tsx`, `src/context/VaultContext.tsx`, `src/workspaces/W01..W12`):**
   - Runs entirely in browser memory using deterministic synthetic personas (`APEX`, `CLOUDNINE`, `RAFIQ`).
   - Intended for product walkthroughs and sandbox exploration without touching PostgreSQL.
2. **Production Server-Backed Runtime (`server/src/app.ts`, `src/pages/*`):**
   - Backed by Fastify 5 (`server/src/app.ts:53-161`) and PostgreSQL migrations `0001_foundation.up.sql` through `0017_mfs_webhooks_settlements.up.sql`.
   - Implements real HTTP-only cookie sessions, CSRF validation, company/branch scoping, and ACID transactions (`withTransaction` in `server/src/db/transaction.ts`).

### 1.2 Correction of Previous AI (Gemini 3.8 Flash) Audit Hallucinations
Before trusting any prior audit report in this repository, engineering teams and subagents must note **seven factual mistakes** made by earlier Flash audits that would break the build or test suite if followed blindly:

| ID | Prior Flash Claim | Actual Codebase Reality (Verified by Inspection) |
| :--- | :--- | :--- |
| **ERR-01** | "Delete the synthetic fallback in `server/src/reports/export.ts:249-307` and throw an error if `db` is omitted." | `server/tests/unit/emailAndExport.test.ts:189` calls `generateNineTabAuditPackBuffer(companyId, fiscalYearId)` **without passing `db`** (`db === undefined`) and asserts on `'Apex Textiles & Apparel Ltd.'`, `'Mushak 6.1'`, `'Mushak 9.1'`. Deleting the `db === undefined` fallback breaks unit tests. The live SQL query path must run when `db` is provided (`Boolean(db)`), while keeping the deterministic fixture strictly when `db === undefined`. |
| **ERR-02** | "Reference `accounting_periods(id)` in Fixed Assets migration `0018` and add `'FIXED_ASSETS'` to `server/src/company/constants.ts`." | The table in `server/migrations/0003_company_setup.up.sql:77` is **`periods`** (not `accounting_periods`) and uses composite tenant keys `(company_id, id)`. Furthermore, `JOURNAL_SOURCE_MODULES` is defined in **`server/src/ledger/constants.ts:4`**, not `company/constants.ts`. |
| **ERR-03** | "Edit `server/src/treasury/certificateService.ts` and drop `NOT NULL` on `challan_id` for Mushak 6.6." | `certificateService.ts` does not exist; the actual file is **`server/src/treasury/treasuryService.ts`**. More critically, trigger `protect_treasury_certificate()` (`0008_treasury_certificates.up.sql:367`) raises an exception on any `UPDATE` to an issued certificate—blocking the linking of `challan_id` when the treasury challan is deposited on the 15th of the next month unless the trigger function itself is updated. |
| **ERR-04** | "Edit `server/src/compliance/rulePack.ts` and `server/src/compliance/withholdingService.ts`." | Neither file exists. The single source of truth is **`src/core/tax-engine/rulePack.ts`** (which compiles `server/src/purchases/taxPack.generated.ts` and `server/src/sales/taxPack.generated.ts` via `scripts/generate-server-tax-pack.ts`), alongside `server/src/purchases/tax.ts` and `server/src/reports/withholdingService.ts`. |
| **ERR-05** | "Add `tds_deducted_poisha` and `vds_deducted_poisha` to `sales_receipts`." | `server/migrations/0006_sales_receivables.up.sql:351` enforces `CONSTRAINT sales_receipts_allocated_match CHECK (allocated_poisha = amount_poisha + write_off_poisha)` and trigger `protect_sales_receipt_row()`. Adding columns without updating both the `CHECK` constraint and the trigger causes a PostgreSQL crash whenever a customer deducts TDS/VDS at source. |
| **ERR-06** | "Insert fake `sales_documents` with `is_opening_balance = true` when posting opening balances." | `sales_documents` has no `is_opening_balance` column. `server/migrations/0005_master_data_inventory.up.sql:98` already defines **`party_opening_items`**, which `receivablesService.ts` and `payablesService.ts` already query and allocate against via `target_kind = 'OPENING_ITEM'`. |
| **ERR-07** | "Subledger journals can be reversed directly in GL." | **Already Remediated in Baseline:** `server/src/ledger/ledgerService.ts:1555-1563` now enforces `SUBLEDGER_REVERSAL_RESTRICTED`, permitting direct GL reversal only for `'MANUAL_JOURNAL'`, `'OPENING_BALANCE'`, and `'IFRS_ADJUSTMENT'`. |

---

## 2. DEEP TECHNICAL AUDIT BY DOMAIN

### 2.1 Architecture & Domain Boundaries
- **Strengths:**
  - Clean separation between HTTP route schemas (`server/src/routes/*.ts`) and transactional domain services (`server/src/ledger/`, `sales/`, `purchases/`, `inventory/`, `treasury/`, `banking/`, `close/`, `payroll/`).
  - Centralized monetary parsing (`parseBdtToPoisha`, `formatPoishaAsBdt` in `server/src/company/money.ts`) ensures zero IEEE-754 floating-point arithmetic in server-side ledger, sales, purchase, or treasury posting.
  - Explicit route authentication metadata (`validateAuthRouteOptions` in `server/src/app.ts:118`) fails closed at server startup if any route omits its auth declaration.
- **Architectural Gaps:**
  - **Fixed Assets Disconnect (`REM-P0-02`):** `src/pages/ledger/FixedAssetsPanel.tsx` calls four client API methods (`ledgerApi.fixedAssets`, `createFixedAsset`, `runDepreciation`, `disposeFixedAsset` in `src/ledger/api.ts:405-424`), but no `/companies/:companyId/fixed-assets` routes or tables exist on the backend (`server/src/app.ts:121-153`). Every request returns `404 NOT_FOUND`.
  - **Audit Pack Export Stub (`REM-P0-01`):** `server/src/routes/reports.ts:469-473` calls `generateNineTabAuditPackBuffer(companyId, fiscalYear, request.server.db)` in `server/src/reports/export.ts:249-307`, which currently ignores `db` and emits hardcoded strings (`'Apex Textiles & Apparel Ltd.'`, `'5,42,10,000'`).

### 2.2 Accounting Engine & General Ledger (`server/src/ledger/ledgerService.ts`)
- **Double-Entry & Precision:**
  - `journals` and `journal_lines` (`0004_ledger.up.sql`) store `debit_poisha` and `credit_poisha` as `BIGINT` with `CHECK ((debit_poisha > 0 AND credit_poisha = 0) OR (credit_poisha > 0 AND debit_poisha = 0))`.
  - Database constraint trigger `enforce_posted_journal_balance()` (`0004_ledger.up.sql:232-279`) verifies at `DEFERRABLE INITIALLY DEFERRED` commit time that every `POSTED` or `REVERSED` journal has $\ge 2$ lines and $\sum \text{debit\_poisha} = \sum \text{credit\_poisha} > 0$.
- **Concurrency & Numbering:**
  - `nextJournalNumber` (`server/src/ledger/journalNumber.ts`) and `postJournalWithinTransaction` acquire transaction-scoped advisory locks (`pg_advisory_xact_lock`), preventing gap/duplicate voucher sequences under concurrent requests.
- **Period Locking:**
  - `lockPostingPeriod` checks `periods.status = 'OPEN'` with `FOR UPDATE` row locking before posting or reversing any journal.
- **Critical Gap — Missing Cryptographic Hash Chain on Server (`REM-P0-03`):**
  - While the browser demo (`src/core/auditChain.ts`) computes a SHA-256 chain (`prev_hash` $\rightarrow$ `entry_hash`), the PostgreSQL `journals` table (`0004_ledger.up.sql`) has no `prev_hash` or `entry_hash` columns. A database administrator with raw SQL credentials could alter historical unsealed rows or bypass application-layer checks without breaking a cryptographic seal.

### 2.3 Subledgers & Cross-Module Consistency

| Subledger | Current Implementation | Verified Integrity | Critical Gaps Identified |
| :--- | :--- | :--- | :--- |
| **Accounts Receivable (`server/src/sales/`)** | `sales_documents`, `sales_receipts`, `sales_receipt_allocations` (`0006_sales_receivables.up.sql`) | Atomic invoice posting creates AR open item, stock issue, COGS journal, and revenue/VAT journal in one transaction. | **1.** `sales_receipts` lacks customer TDS/VDS withholding fields (`REM-P1-02`). In Bangladesh B2B trade, corporate customers deduct 2%–7% TDS and VDS before paying.<br>**2.** Posting a `PARTY` line in `openingBalanceService.ts:984-1037` posts to GL control accounts (`1110`/`2100`) without inserting a row into `party_opening_items` (`REM-P1-03`), causing AR/AP vs. GL reconciliation checks to fail. |
| **Accounts Payable (`server/src/purchases/`)** | `purchase_documents`, `purchase_payments`, `purchase_payment_allocations`, `purchase_withholding_liabilities` (`0007_purchases_payables.up.sql`) | Supports supplier bills, debit notes, VDS/TDS withholding at bill or payment time, and AP ageing reconciliation. | **1.** Commercial rent (`PU_COMMERCIAL_RENT` in `src/core/tax-engine/rulePack.ts:288`) only configures 15% VDS and omits the mandatory **5% TDS under Section 102 of Income Tax Act 2023** (`REM-P0-05`).<br>**2.** Missing +50% non-filer penalty rate upscale under **Section 136 (Proof of Submission of Return / PSR)** (`REM-P1-04`). |
| **Inventory & Manufacturing (`server/src/inventory/`)** | `inventory_movements`, `inventory_cost_state`, `mushak43_declarations` (`0005`, `0016`) | Moving-average cost valuation (`inventoryService.ts`) and Mushak 4.3 Input-Output Coefficient (`mushak43Service.ts`) with >7.5% wastage alerts work and persist. | Mushak 6.1 and 6.2 reports (`server/src/reports/registers.ts:54-100`) query `sales_documents` and `purchase_documents` headers/taxes instead of perpetual `inventory_movements` opening/received/issued/closing quantities (`REM-P2-02`). Missing Mushak 6.5 branch transfer challan (`REM-P2-03`). |
| **Treasury & Statutory Certificates (`server/src/treasury/`)** | `treasury_challans`, `treasury_challan_items`, `treasury_certificates` (`0008_treasury_certificates.up.sql`) | Links `purchase_withholding_liabilities` to T.R. Form-6 / A-Challan deposits and reconciles GL vs. pending/deposited liabilities. | **Statutory Timing Deadlock (`REM-P0-04`):** `0008_treasury_certificates.up.sql:295` (`challan_id uuid NOT NULL`) and constraint `treasury_certificates_issued_source` forbid issuing a Mushak 6.6 VDS certificate until a treasury challan exists. Under Bangladesh VDS Rules 2021, Mushak 6.6 must be issued within **3 working days of supplier payment**, whereas the treasury challan can be deposited up to the **15th of the following month**. |
| **Banking, Cheques & Petty Cash (`server/src/banking/`)** | `bank_accounts`, `bank_statements`, `bank_reconciliations`, `mfs_settlements` (`0009`, `0017`) | Statement CSV import, deterministic matching, bank reconciliation locking, and bKash/Nagad MFS settlement parsing work. | **1.** No Post-Dated Cheque (PDC) or Cheques-in-Hand clearing subledger (`REM-P3-01`); cheque receipts/payments immediately hit the main bank GL on issue date instead of clearing date.<br>**2.** No Imprest Petty Cash float or **Income Tax Act 2023 s.30(m) BDT 50,000 / 1,00,000 cash disallowance guard** (`REM-P3-02`). |
| **Fixed Assets (`src/pages/ledger/FixedAssetsPanel.tsx`)** | Frontend UI + client SDK (`src/ledger/api.ts:405-424`) only. | None on server. | Missing database tables (`fixed_assets`, `fixed_asset_depreciation_runs`, `fixed_asset_disposals`), service (`fixedAssetService.ts`), and routes (`REM-P0-02`). |

### 2.4 Security, Authentication & Tenant Isolation Audit
- **Authentication & Sessions (`server/src/auth/`):**
  - Uses Argon2id password hashing (`server/src/auth/password.ts`), HTTP-only session cookies with idle (30 min) and absolute (12 hr) expiration (`0002_identity_sessions_invitations.up.sql`), and constant-time CSRF token comparison (`server/src/auth/context.ts`).
- **Tenant & Branch Isolation:**
  - Every business table in migrations `0003`–`0017` includes `company_id uuid NOT NULL` and composite foreign keys `FOREIGN KEY (company_id, ...) REFERENCES ...(company_id, id)`.
  - `requireCompanyPermission` (`server/src/auth/access.ts`) verifies active company membership and role/permission grants on every `/companies/:companyId/*` endpoint.
- **Client Idempotency Vulnerability (`REM-P4-06`):**
  - While the server enforces `Idempotency-Key` headers via `idempotency_records` (`server/src/idempotency.ts`), the frontend API helper (`src/auth/api.ts`) does not automatically attach and persist an `Idempotency-Key` across network retries for `POST` mutations. On unstable Bangladeshi mobile/broadband connections, clicking "Post" twice after a dropped packet can trigger duplicate creation if the endpoint does not generate a deterministic client key.

---

## 3. SUMMARY OF VERIFIED TECHNICAL FINDINGS

| Finding ID | Severity | Module | Summary | Release Blocker? |
| :--- | :--- | :--- | :--- | :--- |
| **`REM-P0-01`** | **P0 — Critical** | `server/src/reports/export.ts` | 9-Tab Excel Audit Pack returns hardcoded synthetic strings (`Apex Textiles`) instead of querying live PostgreSQL company data when `db` is provided. | **YES** |
| **`REM-P0-02`** | **P0 — Critical** | `server/src/ledger/` & `0018` | Fixed Assets IAS 16 / Third Schedule UI calls 4 backend endpoints that do not exist (`404 NOT_FOUND`). | **YES** |
| **`REM-P0-03`** | **P0 — Critical** | `server/src/ledger/` & `0019` | PostgreSQL `journals` table lacks cryptographic `prev_hash` / `entry_hash` SHA-256 sealing triggers and chain verification endpoint. | **YES** |
| **`REM-P0-04`** | **P0 — Critical** | `server/src/treasury/` & `0020` | `treasury_certificates.challan_id` is `NOT NULL` and locked by `protect_treasury_certificate()`, blocking statutory 3-day Mushak 6.6 issuance before monthly challan deposit. | **YES** |
| **`REM-P0-05`** | **P0 — Critical** | `src/core/tax-engine/rulePack.ts` | Commercial Rent (`PU_COMMERCIAL_RENT`) applies 15% VDS only and omits mandatory 5% TDS under Section 102 of Income Tax Act 2023. | **YES** |
| **`REM-P1-01`** | **P1 — High** | `server/src/ledger/ledgerService.ts` | Direct GL reversal of subledger journals desynchronizes AR/AP/Inventory. *(Guard `SUBLEDGER_REVERSAL_RESTRICTED` now applied in `ledgerService.ts:1555-1563`; needs UI error banner polish).* | **Resolved in Code** |
| **`REM-P1-02`** | **P1 — High** | `server/src/sales/receivablesService.ts` | Customer receipts (`sales_receipts`) cannot record TDS/VDS deducted at source by B2B customers (`1145 Advance Income Tax`). | **YES** |
| **`REM-P1-03`** | **P1 — High** | `server/src/company/openingBalanceService.ts` | Posting `PARTY` or `ITEM` lines in Opening Balances posts only to GL and fails to seed `party_opening_items` / `inventory_movements`. | **YES** |
| **`REM-P1-04`** | **P1 — High** | `server/src/purchases/tax.ts` & `0022` | Missing Income Tax Act 2023 Section 136 PSR (Proof of Submission of Return) verification and +50% non-filer TDS penalty upscale. | **YES** |
| **`REM-P1-05`** | **P1 — High** | `server/src/purchases/tax.ts` | Missing progressive contractor TDS slab calculation under Section 89 and cumulative supplier ledger threshold tracking. | **YES** |
