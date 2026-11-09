# FINTUITY ACCOUNTING SUITE — INDEPENDENT TECHNICAL, ARCHITECTURAL & SECURITY AUDIT
**Standard:** Enterprise ERP Accounting Standards (Oracle NetSuite / SAP S/4HANA / Xero)  
**Jurisdiction:** Bangladesh Statutory & Regulatory Framework (NBR, ITA 2023, VAT & SD Act 2012, Companies Act 1994, FRC / IFRS Adoptions)  
**Repository Working Directory:** `c:\Fintuity\Accounting Software Project - Copy`  
**Date of Audit:** November 7, 2026  
**Audit Status:** Complete & Evidence-Verified  

---

## 1. EXECUTIVE TECHNICAL AUDIT SUMMARY

An independent, uncompromising technical audit was conducted on the complete codebase of Fintuity Accounting Suite (formerly LedgerVault). Every finding in this document has been verified against the current repository state across the TypeScript frontend (`src/`), Node.js/Fastify backend (`server/src/`), database migrations (`server/migrations/` 0001 through 0017), test suites (`tests/`, `server/tests/`), and operational build scripts.

### 1.1 Technical Scorecard by Engineering Dimension

| Architectural & Technical Dimension | Score | Production Status | Enterprise Benchmark (NetSuite / SAP S/4HANA) |
| :--- | :---: | :--- | :--- |
| **Core Double-Entry & GL Posting Engine** | **9.0 / 10** | **Enterprise Grade** | Database deferred constraint triggers guarantee zero unbalanced entries; BigInt minor-unit precision throughout. |
| **Authentication & Tenant Isolation** | **9.2 / 10** | **Enterprise Grade** | Argon2id hashing, cryptographically random session tokens, strict composite tenant keys `(company_id, id)`. |
| **Inventory & Perpetual Valuation** | **8.8 / 10** | **Production-Ready** | Perpetual weighted-average cost engine; lexicographically sorted row locks prevent deadlocks during concurrent dispatches. |
| **Accounts Payable (AP) & Withholding** | **8.5 / 10** | **Production-Ready** | Vendor bill posting, 3-way variance checks, statutory TDS/VDS payment splits, and Mushak 6.6 generation are functional. |
| **Accounts Receivable (AR) & Receipts** | **3.5 / 10** | **Deficient (P1)** | Invoicing is solid, but customer receipts **cannot record customer-deducted TDS/VDS**, forcing false write-offs. |
| **Fixed Assets Subledger** | **0.0 / 10** | **Ghost Module (P0)** | 1,529 lines of client UI (`FixedAssetsPanel.tsx`) call an API endpoint that **does not exist on the server** (returns 404). |
| **Cryptographic Audit Chain** | **2.0 / 10** | **Deceptive (P0)** | SHA-256 chain exists only in client memory. The database has no hash columns; Excel export writes hardcoded fake hashes. |
| **Reporting Export Data Integrity** | **2.0 / 10** | **Deceptive (P0)** | Excel Audit Pack Tabs 4 (Cash Flows), 5 (Tax), 6 (VAT 9.1), 7 (WHT), and 9 (GL) export **hardcoded static mock data**. |
| **Subledger-GL Reversal Safeguards** | **4.0 / 10** | **Deficient (P1)** | Directly reversing a subledger journal reverses the GL but leaves invoices, bills, and stock movements as `POSTED`. |
| **Client Idempotency Recovery** | **5.0 / 10** | **Deficient (P2)** | Client generates a new idempotency key on every click; retrying after network timeout triggers `409` errors. |

---

## 2. ARCHITECTURAL TOPOLOGY & PERSISTENCE REALITY CHECK

### 2.1 Dual-Shell Architecture
The repository contains two divergent runtime architectures:

```
                                    +-----------------------+
                                    |       App.tsx         |
                                    +-----------+-----------+
                                                |
                                    +-----------v-----------+
                                    |      ErpShell.tsx     |
                                    +-----------+-----------+
                                                |
                       +------------------------+------------------------+
                       |                                                 |
         [VITE_DEMO_MODE === 'true']                       [VITE_DEMO_MODE === 'false']
                       |                                                 |
         +-------------v-------------+                     +-------------v-------------+
         |     src/demo/DemoShell    |                     |  src/shell/ProductionShell |
         +-------------+-------------+                     +-------------+-------------+
                       |                                                 |
         +-------------v-------------+                     +-------------v-------------+
         |  src/context/VaultContext |                     |     src/pages/* (Lazy)    |
         |  (In-Memory Mock State)   |                     |   (No VaultContext Import)|
         +-------------+-------------+                     +-------------+-------------+
                       |                                                 |
         +-------------v-------------+                     +-------------v-------------+
         | W01 - W12 Legacy Screens  |                     |  Typed API Clients (Fetch)|
         | (StatutoryPrintModal, etc)|                     |  (src/*/api.ts -> REST)   |
         +---------------------------+                     +-------------+-------------+
                                                                         |
                                                           +-------------v-------------+
                                                           |   Fastify REST API Server |
                                                           |     (server/src/routes/)  |
                                                           +-------------+-------------+
                                                                         |
                                                           +-------------v-------------+
                                                           |   PostgreSQL 16 Database  |
                                                           |   (Migrations 0001-0017)  |
                                                           +---------------------------+
```

1. **The Synthetic Demo Shell (`src/demo/DemoShell.tsx`):**
   - Enabled only when `VITE_DEMO_MODE === 'true'`.
   - Wraps legacy demo workspaces (`src/workspaces/W01` through `W12`) inside `VaultContext.tsx`.
   - Runs on an in-memory client-side ledger initialized with static seed data (`src/core/ledger/seedData.ts`).
   - Mutations in this mode update local React state and are lost on browser refresh.
2. **The Server-Backed Production Shell (`src/shell/ProductionShell.tsx`):**
   - Used when `VITE_DEMO_MODE === 'false'` (the default production mode).
   - Confirmed: `ProductionShell.tsx` does **NOT** import `VaultContext.tsx`.
   - All modules (`SalesPage.tsx`, `PurchasesPage.tsx`, `BankingPage.tsx`, `LedgerPage.tsx`, `InventoryPage.tsx`, `PayrollPage.tsx`, `ClosePage.tsx`, `ReportsPage.tsx`, etc.) communicate exclusively via typed HTTP REST clients (`src/auth/api.ts`, `src/sales/api.ts`, etc.) to the Fastify server at `/api/v1/*`.
   - Mutations are executed against real PostgreSQL transactions using `withTransaction(pool, ...)`.

### 2.2 Client-Side Disconnects & Deceptions
While the Production Shell connects to PostgreSQL, several key features showcased in marketing and demo documentation **were never ported from the demo shell to the production shell**:
- **StatutoryPrintModal.tsx (2,166 lines):** The high-fidelity Mushak print generator (Mushak 6.3, 6.6, 6.7, 4.3, 9.1) is imported only in `src/workspaces/W02` through `W08`. It is **completely unimported and inaccessible** in the production `src/pages/` screens!
- **LedgerLensModal.tsx:** The interactive 3D T-account drilldown modal is disconnected in production; `src/pages/ledger/LedgerPage.tsx` uses a basic table drawer instead.
- **TransactionComposer.tsx:** The guided multi-leg transaction composer is disconnected in production.

---

## 3. CORE ACCOUNTING ENGINE & DOUBLE-ENTRY INVARIANTS

### 3.1 Zero-Float Minor-Unit Precision
- **Implementation:** All monetary amounts are stored and calculated strictly as `bigint` minor units (Poisha: $1\text{ BDT} = 100\text{ poisha}$, represented as `100n`).
- **Storage:** PostgreSQL columns use `BIGINT` (`debit_poisha`, `credit_poisha`, `amount_poisha`, `line_base_poisha`, `vat_poisha`, `sd_poisha`).
- **Conversion Safety:** In `server/src/company/money.ts`, `parseBdtToPoisha` and `formatPoishaAsBdt` utilize pure integer arithmetic with string splitting:
  ```typescript
  // server/src/company/money.ts
  export function parseBdtToPoisha(bdt: string): bigint {
    ...
    const whole = BigInt(match[1]);
    const fraction = BigInt((match[2] ?? '').padEnd(2, '0').slice(0, 2));
    return whole * 100n + fraction;
  }
  ```
  No IEEE-754 floating-point operations occur anywhere in monetary calculations. Inventory quantities use 4-decimal integer scaling ($10,000 = 1.0000$) with half-up rounding (`server/src/inventory/quantity.ts`).

### 3.2 Double-Entry Enforcement: Deferred Constraint Trigger Backstop
The system enforces double-entry balance at two separate layers:
1. **Application Layer:** `server/src/ledger/ledgerService.ts` (`assertLinesPostable`) checks that `lines.length >= 2`, each line has exactly one positive side (debit or credit), and `sum(debit) === sum(credit)`.
2. **Database Engine Backstop:** In `server/migrations/0004_ledger.up.sql` (lines 316–372), a PostgreSQL deferred constraint trigger validates balance at transaction commit:
  ```sql
  CREATE FUNCTION validate_journal_integrity() RETURNS trigger ...
  BEGIN
    SELECT count(*), COALESCE(sum(debit_poisha), 0), COALESCE(sum(credit_poisha), 0)
      INTO line_count, debit_total, credit_total
      FROM journal_lines
     WHERE company_id = target_company AND journal_id = target_journal;

    IF line_count < 2 THEN 
      RAISE EXCEPTION 'journal % must have at least two lines', target_journal USING ERRCODE = '23514'; 
    END IF;
    IF debit_total <= 0 OR debit_total <> credit_total THEN
      RAISE EXCEPTION 'journal % is unbalanced: debit % vs credit % poisha', 
        target_journal, debit_total, credit_total USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
  END;

  CREATE CONSTRAINT TRIGGER journals_integrity_check AFTER INSERT OR UPDATE ON journals
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_journal_integrity();
  CREATE CONSTRAINT TRIGGER journal_lines_integrity_check AFTER INSERT OR UPDATE OR DELETE ON journal_lines
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_journal_integrity();
  ```
- **Audit Verdict:** **Unbalanced journal entries CANNOT be committed to PostgreSQL under any circumstances**, even via manual raw SQL scripts executed inside a transaction.

### 3.3 Gap-Free Sequential Journal Numbering
- **Implementation:** `server/src/ledger/ledgerService.ts` (`allocateJournalNumber`, lines 902–938) allocates journal numbers inside the posting transaction:
  ```typescript
  const result = await client.query(
    `SELECT id, prefix, pad, next_value::text AS next_value
       FROM number_sequences
      WHERE company_id = $1 AND fiscal_year_id = $2 AND doc_type = 'JOURNAL'
      FOR UPDATE`,
    [companyId, fiscalYearId],
  );
  ```
- **Invariants:**
  - The row lock (`FOR UPDATE`) on `number_sequences` serializes concurrent journal postings per company.
  - If the posting transaction fails, the sequence row rolls back to its pre-transaction state.
  - Generates format `JE-YYYY-MM-XXXXXX` (e.g., `JE-2026-11-000001`).
- **Audit Verdict:** Meets enterprise statutory and NBR audit requirements for gap-free sequence continuity.

### 3.4 Cryptographic SHA-256 Hash Chain: The Deception Finding
- **Documentation Claim:** Repository documentation and `SPEC.md` claim a tamper-evident SHA-256 blockchain-style cryptographic hash chain securing every general ledger entry.
- **Audit Reality:**
  1. The SHA-256 hash calculation exists **ONLY in the client in-memory demo engine** (`src/core/ledger/ledgerEngine.ts`).
  2. In the PostgreSQL database (`server/migrations/0004_ledger.up.sql`), the `journals` table **DOES NOT CONTAIN** `journal_hash`, `prev_hash`, or any cryptographic chaining columns.
  3. When an auditor downloads the 9-Tab Statutory Audit Pack (`server/src/reports/export.ts`, lines 1401–1427):
     ```typescript
     // TAB 9: General Ledger & Audit Trail
     const sampleGlEntries = [
       ['JRN-2026-0001', '2025-07-01', 'OPENING', 'OP-2025-07', '1110', 'City Bank Main Account', 'Opening balance import', 28500000, 0, 'a7f9c2d8b4e10356...', 'GENESIS_BLOCK', 'VERIFIED'],
       ['JRN-2026-0001', '2025-07-01', 'OPENING', 'OP-2025-07', '3999', 'Opening Balance Clearing', 'Opening balance import', 0, 28500000, 'b8e10356a7f9c2d8...', 'a7f9c2d8b4e10356...', 'VERIFIED'],
       ...
     ];
     for (const r of sampleGlEntries) { ws9.addRow([...]); }
     ```
     Tab 9 outputs **completely fabricated static mock data with fake SHA-256 hashes** instead of reading real database entries!
  4. Tab 1 ("Audit Summary", line 820) states:
     `['SHA-256 Ledger Audit Chain Proof', 'Security', 0, 0, 'VALID (0 Gaps, Unaltered)']` without executing any real database cryptographic verification.
  5. Direct updates in PostgreSQL: Because PostgreSQL does not store a hash chain, direct DB modifications leave no cryptographic evidence of tampering.

### 3.5 Period Closing & Posting Lockouts
- **Enforcement:** `lockPostingPeriod` acquires a `FOR SHARE` lock on `periods`, checks that `postingDate` falls between `start_date` and `end_date`, and verifies `period.status === 'OPEN'`. If the period is `CLOSED` or `LOCKED`, the server throws `409 PERIOD_NOT_OPEN`.
- **Close Workflow:** `server/src/routes/close.ts` enforces maker-checker controls. A period cannot be closed if there are unbalanced journals, unreconciled suspense accounts, or unreconciled control accounts.
- **Dead Route in Client API:** `src/ledger/api.ts` line 406 exposes `updatePeriod(companyId, periodId, input)` calling `PATCH /companies/:companyId/periods/:periodId`. This route does not exist on the server (returns 404).

### 3.6 Subledger Reversals & GL Desynchronization Flaw
- **Location:** `server/src/ledger/ledgerService.ts` (`reverseJournalWithinTransaction`, lines 1530–1668).
- **Vulnerability:**
  `reverseJournalWithinTransaction` allows reversing any posted journal. While it handles `OPENING_BALANCE` updates, it has **no guards** preventing manual reversal of journals with `source_module IN ('SALES', 'PURCHASES', 'INVENTORY', 'BANK_MFS')`.
- **Failure Mode:**
  If an accountant calls `POST /companies/:companyId/journals/:journalId/reverse` on a sales invoice journal:
  1. The GL journal is reversed (debits/credits swapped and marked `REVERSED`).
  2. The source document in `sales_documents` remains in `POSTED` status.
  3. Inventory stock movements remain un-reversed.
  4. Receivables open items and receipt allocations are unaffected.
  5. The subledger and General Ledger are permanently desynchronized.

---

## 4. SUBLEDGERS & GENERAL LEDGER INTEGRITY

### 4.1 Accounts Receivable (AR) & Receipts
- **Invoicing (`server/src/sales/salesService.ts`):**
  - Generates balanced GL journal atomically (`postSystemJournalWithinTransaction`).
  - Debits AR Control Account (`1210`), Credits Revenue (`4110`), Credits Output VAT (`2120`), Debits COGS (`5210`), Credits Inventory (`1310`).
  - Allocates gap-free Mushak 6.3 sequential number under row lock.
- **Customer Receipts (`server/src/sales/receivablesService.ts`):**
  - Posts Debit Bank (`1110`/`1120`), Debit Bad Debt Write-Off (`writeOffAccount`), Credit AR (`1210`).
  - **CRITICAL DEFECT:** In Bangladesh, commercial and government buyers are legally mandated to deduct TDS (3%–7% under ITA 2023 s.89/90) and VDS (5%–15% under VAT Act s.49) before paying. The `sales_receipts` table and service support **ONLY cash amount and write-off**. There are **no fields for customer-deducted TDS or customer-deducted VDS**. Accountants are forced to either leave receivables open indefinitely or record statutory tax deductions as unauthorized bad debt write-offs!

### 4.2 Accounts Payable (AP) & Payments
- **Vendor Bills (`server/src/purchases/purchaseService.ts`):**
  - Enforces Section 46 Input VAT rebate rules: checks 15% rate, 13-digit BIN, Mushak 6.3 date/serial, and banking settlement for bills $> \text{BDT } 100,000$. Rebatable VAT debits Input VAT (`1140`); non-rebatable VAT is capitalized into cost per IAS 2/16.
- **Vendor Payments (`server/src/purchases/payablesService.ts`):**
  - Correctly splits payment: Debits AP Control (`2110`), Credits Bank for net cash disbursed, Credits VDS Payable (`2130`), Credits TDS Payable (`2140`).
  - Creates pending liability records in `purchase_withholding_liabilities` for Treasury Challan deposit and Mushak 6.6 certificate issuance.

### 4.3 Inventory & Cost of Goods Sold (COGS)
- **Methodology:** Perpetual moving weighted-average valuation.
- **Concurrency & Deadlock Prevention:**
  In `server/src/inventory/inventoryService.ts` (`planSalesStockIssue`, lines 1516–1521):
  ```typescript
  const balanceKeys = [...new Set(lines.map((line) => `${line.itemId}|${line.warehouseId}`))].sort();
  for (const key of balanceKeys) {
    const [itemId, warehouseId] = key.split('|');
    balances.set(key, await lockBalance(client, companyId, itemId!, warehouseId!));
  }
  ```
  Keys are sorted lexicographically prior to acquiring `FOR UPDATE` locks on `stock_balances`. This guarantees deadlocks cannot occur during concurrent multi-line sales dispatches or inter-warehouse transfers.
- **Relational Integrity:** `stock_movements.journal_id` has a foreign key to `journals(company_id, id)` with `ON DELETE RESTRICT`.

### 4.4 Fixed Assets Subledger: The Ghost Module Finding
- **Frontend Presentation:** `src/pages/ledger/FixedAssetsPanel.tsx` contains 1,529 lines of code presenting a complete Property, Plant & Equipment register, IAS 16 straight-line and reducing-balance depreciation, ITA 2023 Third Schedule parallel tax depreciation, and asset disposal gain/loss calculators.
- **Frontend API:** `src/ledger/api.ts` (lines 410–428) declares:
  - `GET /companies/:companyId/fixed-assets`
  - `POST /companies/:companyId/fixed-assets`
  - `POST /companies/:companyId/fixed-assets/depreciation-run`
  - `POST /companies/:companyId/fixed-assets/:assetId/dispose`
- **Audit Reality:**
  1. Not a single route for `/fixed-assets` exists in `server/src/routes/`.
  2. No fixed asset tables exist in any database migration (`0001` through `0017`).
  3. No fixed asset service exists in `server/src/`.
  4. Clicking the Fixed Assets tab in the production UI immediately returns `HTTP 404 Route Not Found` from Fastify, leaving the screen permanently broken.

### 4.5 Treasury, Banking & Suspense
- **Bank Accounts:** Linked directly to GL asset accounts (`bank_accounts.gl_account_id`).
- **Bank Transfers:** Atomically posts Debit Destination GL, Credit Source GL using dedicated `number_sequences` sequence (`doc_type = 'BANK_TRANSFER'`).
- **Suspense Control:** Unidentified bank statement lines or unallocated funds post to Suspense (`control_subledger = 'SUSPENSE'`). Month-end closing blocks period closure if open suspense items exist.

---

## 5. APPLICATION SECURITY & MULTI-TENANCY AUDIT

### 5.1 Authentication & Session Management
- **Passwords:** Hashed with Argon2id via `@node-rs/argon2` ($m=19456\text{ KiB}, t=2, p=1$).
- **Anti-Enumeration:** Constant-time dummy verification (`DUMMY_PASSWORD_HASH`) on non-existent accounts prevents timing attacks.
- **Session Tokens:** 32-byte cryptographically secure random tokens (`generateToken(32)`). Stored in the database as SHA-256 hashes (`token_hash`). Plaintext tokens are never stored.
- **Cookies:**
  - `SESSION_COOKIE_NAME` (`lv_session`): `httpOnly: true`, `sameSite: Lax`, `secure: true` in production.
  - `CSRF_COOKIE_NAME` (`lv_csrf`): `httpOnly: false`, `sameSite: Lax`, `secure: true` in production.
- **CSRF Protection:** Double-submit pattern reinforced with server-side hash verification (`verifyCsrf`). Compares header `x-csrf-token` with cookie and verifies `sha256(header) === session.csrf_token_hash`.

### 5.2 Multi-Tenant / Multi-Company Isolation
- **Pattern:** Shared database, isolated by `company_id`.
- **Query Verification:** 100% of tenant queries enforce `company_id = $1` in `SELECT`, `INSERT`, `UPDATE`, and `DELETE`.
- **Database Schema Constraints:** Tables enforce composite unique constraints `UNIQUE (company_id, id)` and composite foreign keys:
  ```sql
  CONSTRAINT journal_lines_journal_fk FOREIGN KEY (company_id, journal_id)
    REFERENCES journals (company_id, id) ON DELETE CASCADE,
  CONSTRAINT journal_lines_account_fk FOREIGN KEY (company_id, account_id)
    REFERENCES accounts (company_id, id) ON DELETE RESTRICT
  ```
  This guarantees that record ID manipulation cannot access or link records across different companies.

### 5.3 Authorization & Role-Based Access Control (RBAC)
- **Engine:** Fastify preHandler hook `createAuthGuard` in `server/src/auth/context.ts`.
- **Coverage:** Startup validator `validateAuthRouteOptions` traverses all registered routes and throws an error if any route lacks an explicit `config.auth` declaration.
- **Segregation of Duties:**
  - High-value transactions: Journals/sales documents at or above `approval_thresholds` require submission by a maker and approval by a different user (`approved_by <> created_by`).
  - High-value reversals: Cannot be reversed by the user who created or posted the journal (`created_by <> actorUserId && posted_by <> actorUserId`).
  - Period Close: Maker-checker enforced via separate permissions `SUBMIT_CLOSE_MAKER` and `APPROVE_CLOSE_CHECKER`.

### 5.4 Injection & Data Sanitation
- **SQL Injection:** 100% of dynamic queries use parameterized `$1, $2, ...` placeholders via PostgreSQL `Pool`. No raw SQL string interpolation exists.
- **Formula Injection:** Export service (`server/src/reports/export.ts`, `sanitizeCellValue`) sanitizes Excel cells beginning with `=`, `+`, `-`, or `@` by prepending a single quote (`'`).
- **PII & Secret Redaction:** Logger (`server/src/logger.ts`) redacts 43 distinct credential/PII keys (tokens, password hashes, auth headers, cookies, IPs) using Pino native path redaction.

---

## 6. DATABASE SCHEMA & DATA INTEGRITY AUDIT

### 6.1 Migrations Hygiene (0001 through 0017)
- All 17 migrations have matching, symmetrical `.up.sql` and `.down.sql` scripts.
- Schema changes are tracked in `migration_records` with SHA-256 SQL checksums and transactional execution.
- Check constraints enforce enum validity on all status and type columns.
- `ON DELETE RESTRICT` is consistently applied to all financial transactions and master records, preventing accidental cascade deletions.

---

## 7. RELIABILITY, OPERATIONS & TESTING EVALUATION

### 7.1 Testing Suite Evaluation
- **Unit Suite:** 29 test files, 162 tests passing. Covers currency parsing, tax basis points, formula sanitization, configuration validation, and route parsing.
- **Integration Suite:** 19 integration test files test real PostgreSQL transactions, row locks, sequential numbering, and foreign key constraints against disposable test databases.
- **Test Integrity Risk:** `server/tests/unit/emailAndExport.test.ts` validates the 9-tab export by asserting that the generated file contains hardcoded strings. The test passes despite Tab 9 containing static fabricated sample entries.

### 7.2 The Report Fabrication Finding (`server/src/reports/export.ts`)
In addition to Tab 9 ("General Ledger & Audit Trail") exporting fake sample transactions:
- **Tab 4 (IAS 7 Cash Flows, lines 1050–1105):** Operating cash receipts (`154,200,000`), supplier payments (`-98,400,000`), employee wages (`-12,450,000`), bank charges (`-330,000`), fixed asset acquisitions (`-16,500,000`), and borrowing proceeds (`3,300,000`) are **hardcoded static constants**.
- **Tab 5 (IAS 12 Tax Schedule, lines 1132–1150):** Accounting depreciation (`9,850,000`), cash disallowances (`750,000`), unvouched expenses (`220,000`), tax depreciation (`-13,620,000`), accounting PPE (`98,400,000`), and tax WDV (`78,000,000`) are **hardcoded static constants**.
- **Tab 6 (VAT 9.1 Return):** Hardcoded static rows.
- **Tab 7 (Section 177 WHT Schedule):** Hardcoded static rows with fictional supplier names.
- **Audit Impact:** Any company presenting this export to statutory auditors or regulatory authorities faces severe statutory penalties for presenting fabricated records.

---

## 8. DETAILED TECHNICAL VULNERABILITY REGISTER

| Finding ID | Severity | Category | Title & Business Impact | File Reference & Code Snippet | Root Cause & Remediation |
| :--- | :---: | :--- | :--- | :--- | :--- |
| **FIN-01** | **P0** | Statutory Integrity | **Fabricated Hardcoded Mock Data in Excel Audit Pack Export.** Statutory export outputs fake cash flows, fake tax schedules, and fake GL entries. | `server/src/reports/export.ts` lines 1050–1160, 1401–1427. | Exporter uses static arrays (`sampleGlEntries`, `taxRows`). **Fix:** Query real database general ledger and subledger tables. |
| **FIN-02** | **P0** | System Architecture | **Fixed Assets & Depreciation Missing on Backend (HTTP 404).** Frontend UI exists, but backend has no routes, services, or tables. | `src/pages/ledger/FixedAssetsPanel.tsx`, `src/ledger/api.ts:410-428`. | Commits added client UI without backend. **Fix:** Create migration `0018_fixed_assets.up.sql` and backend service. |
| **FIN-03** | **P0** | Tamper Evidence | **Absence of Cryptographic SHA-256 Journal Hash Chain in Database.** Direct SQL edits in PostgreSQL leave no tamper evidence. | `server/migrations/0004_ledger.up.sql`, `server/src/ledger/`. | Hash chain existed only in client memory. **Fix:** Add `journal_hash` and `prev_hash` columns and compute hash on post. |
| **FIN-04** | **P1** | Accounting Integrity | **Subledger Desynchronization via Direct GL Reversal.** Reversing sales/purchase journals reverses GL while leaving invoices/bills `POSTED`. | `server/src/ledger/ledgerService.ts` lines 1530–1668. | `reverseJournalWithinTransaction` lacks source-module check. **Fix:** Block direct GL reversal of subledger journals. |
| **FIN-05** | **P1** | Compliance / AR | **Customer Receipts Lack Statutory TDS (s.89/90) & VDS (s.49) Withholding.** Inability to record customer withholding certificates against invoices. | `server/src/sales/receivablesService.ts:620-702`, `0006_sales_receivables.up.sql`. | `sales_receipts` supports only cash and write-off. **Fix:** Add TDS/VDS fields and post debits to Accounts 1150 and 1140. |
| **FIN-06** | **P2** | Network Reliability | **Fresh Idempotency Key Generated on Every Button Click.** Network retry causes `409 JOURNAL_ALREADY_POSTED` instead of replay. | `src/pages/ledger/JournalDetail.tsx:112`, `DocumentDetailPanel.tsx`. | `newIdempotencyKey()` called inline on every click. **Fix:** Persist idempotency key in component state across retries. |
| **FIN-07** | **P2** | API Hygiene | **Non-Existent `PATCH /periods/:id` Endpoint Declared in Client API.** Client method points to missing backend endpoint. | `src/ledger/api.ts` lines 405–409. | Dead API client method. **Fix:** Remove method and use dedicated `/periods/:id/reopen` endpoint. |
| **FIN-08** | **P3** | UX / Error Handling | **Public MFS Webhook Signature Error Details Not Returned in Envelope.** Webhook debugging is hindered during integration. | `server/src/routes/banking.ts`. | Fail-closed returns plain 401. **Fix:** Include structured error code in response envelope. |

---
*(End of Technical Audit)*
