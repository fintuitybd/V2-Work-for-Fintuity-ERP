# FINTUITY ERP — ANTIGRAVITY (`/swarm` + ORCHESTRATOR ARGON + GEMINI 4 HYDROGEN) SURGICAL PROMPT PACK (PRE-MORTEM HARDENED)

**Document ID:** `FINTUITY-SWARM-PROMPT-PACK-2026-V3`  
**Orchestrator Engine:** `models/gemini-4-argon` (Orchestrator Argon)  
**Parallel Implementation Workers:** `models/gemini-4-hydrogen` via Antigravity `/swarm`  
**Competitive Tri-Benchmark:** **Zoho Books** (Master-Detail Split View & Inline Quick-Create) × **Xero** (Clean Forms + Collapsible Statutory/GL Drawer & 2-Column Bank Rec) × **Odoo Enterprise** (Connected Document Ribbon, Smart Buttons & 3-Way Match)

---

## 1. PRE-MORTEM SAFEGUARDS FOR GEMINI 4 HYDROGEN WORKERS

1. **Windowed File Reads (`120–180` Lines Max)**: Workers must NEVER read an entire >1,000-line file (`ReportsPage.tsx`, `purchaseService.ts`, `salesService.ts`, `ledgerService.ts`, `export.ts`) in one call. Every prompt below gives the **exact line numbers (`StartLine..EndLine`)** to inspect via `view_file`.
2. **Extract-Then-Wire Pattern for 60 KB Gzip Bundle Budget (`scripts/check-bundle-budget.mjs`)**: `check-bundle-budget.mjs` enforces `ProductionShell-*.js <= 25 KB gzip` and `any other JS chunk <= 60 KB gzip`. Workers create new focused components (`<340` lines) in separate files and wire them into parent pages via `React.lazy()`.
3. **PGlite Multi-Statement & `0019` Fresh-Boot Compatibility**: Both `0019_ledger_hash_chain.up.sql` (for fresh DB boots) and `0028_fix_hash_chain_and_views.up.sql` (for existing DBs) are updated to compute debit/credit totals from `journal_lines` and use native `sha256()`, and the PGlite pool adapter routes multi-statement migrations to `.exec()`.
4. **Real UUID Sandbox Session (`POST /api/v1/auth/sandbox-login`)**: Never route `DEMO-COMPANY` (non-UUID) into `ProductionShell`. Instead, `sandbox-login` authenticates into the real UUID Sandbox Company seeded on startup, while preserving `src/ErpShell.tsx` SSR `initialView` compatibility for `scripts/smoke-render.ts`.
5. **CSP Hash Preservation (`scripts/check-built-security.mjs`)**: `index.html` and `src/security/csp.ts` are strictly locked so SHA-256 CSP hashes never break.

---

## 2. COPY-PASTEABLE WAVE PROMPTS (WAVES 1 TO 6)

---

### WAVE 1 PROMPT: Live PGlite/Full-Stack Boot, P0 Hash Trigger, 100× Poisha Fix & Honest Exports

```markdown
@orchestrator-argon
You are Orchestrator Argon (`models/gemini-4-argon`) leading Wave 1 of the Fintuity ERP Production Rescue.
Read `FINTUITY_ULTIMATE_HYPER_REVIEW.md` (Sections 1, 6, 7, 9, and 20) as your ground truth.

### WAVE 1 OBJECTIVE
1. Make `npm run dev` boot the full-stack application on Port 3000 (Vite with `allowedHosts: true` proxying `/api` to Fastify on `127.0.0.1:3001`, backed by an automatic `@electric-sql/pglite` fallback when `DATABASE_URL` is unreachable, with all migrations applied and a real UUID Sandbox Company seeded).
2. Fix all P0 & P1 Backend, SQL Trigger (`UHR-01`), 100× Poisha Boundary (`UHR-03`), RBAC (`UHR-09`), and Export Fabrication (`UHR-06`, `UHR-07`) defects.

### STEP 1: ORCHESTRATOR PRE-STEP (RUN SEQUENTIALLY BEFORE SWARM)
1. Install `@electric-sql/pglite` (`install_applet_package`).
2. Update `server/migrations/0019_ledger_hash_chain.up.sql` (lines 9–43) AND create `server/migrations/0028_fix_hash_chain_and_views.up.sql` + `.down.sql`:
   - In `compute_journal_entry_hash()`, declare `v_total_debit bigint; v_total_credit bigint;`, query `SELECT COALESCE(SUM(debit_poisha), 0), COALESCE(SUM(credit_poisha), 0) INTO v_total_debit, v_total_credit FROM journal_lines WHERE company_id = NEW.company_id AND journal_id = NEW.id;`, and use `encode(sha256(convert_to(v_payload, 'UTF8')), 'hex')` so it works natively in both PostgreSQL 16 and PGlite without failing on non-existent `NEW.total_debit_poisha`.
   - In `server/src/migrations/runner.ts` (`verifyAppliedSet`, lines 153–170), if `row.id === '0019_ledger_hash_chain'` and `file.checksum !== row.checksum`, allow it to proceed so existing databases smoothly apply `0028` while fresh databases apply the fixed `0019`.
   - In `0028_fix_hash_chain_and_views.up.sql`, also recreate view `purchase_ap_open_items` (`0007_purchases_payables.up.sql:492-512`) so it filters `d.doc_type IN ('PURCHASE_BILL', 'EXPENSE_VOUCHER', 'IMPORT_BOE')` and subtracts both `purchase_payment_allocations` AND `supplier_advance_allocations` (`UHR-14`).
3. Update `server/src/db/pool.ts` and `server/src/index.ts`:
   - If `DATABASE_URL` is unset or TCP connection fails in development/preview, initialize an in-process `PGlite` instance (loading `pgcrypto` from `@electric-sql/pglite/contrib/pgcrypto`) wrapped in a `pg.Pool`-compatible adapter where unparameterized multi-statement queries (`!values?.length && text.includes(';')`) call `pglite.exec(text)` and parameterized queries call `pglite.query(text, values)`.
   - On server startup in development/preview, automatically run `migrateUp` and bootstrap the default admin/sandbox company (`admin@fintuity.local` / `SuperSecure#2026!`) if `users` is empty, and add `POST /api/v1/auth/sandbox-login` in `server/src/routes/auth.ts` (enabled in non-production or when `ALLOW_SANDBOX_DEMO=true`) that logs into `admin@fintuity.local` with a real session cookie and CSRF token.
4. Update `vite.config.ts` (`server.allowedHosts = true`) and `package.json` (`"dev"`) so `npm run dev` starts the Fastify backend on `127.0.0.1:3001` and Vite on `0.0.0.0:3000` in one command.

### STEP 2: LAUNCH `/swarm` WITH 4 PARALLEL GEMINI 4 HYDROGEN WORKERS

/swarm
[Worker 1A — Ledger Hash Verifier, Fiscal Close & Tax Policy Governance (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `server/src/ledger/ledgerService.ts`, `server/src/ledger/constants.ts`, `server/src/close/closeService.ts`, `server/src/company/onboardingService.ts`, `server/src/company/taxRateService.ts`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (USE WINDOWED `view_file` WITH `StartLine`/`EndLine`):
  1. Read `server/src/ledger/ledgerService.ts` lines `2155..2225`: Fix `UHR-02` in `verifyJournalHashChain` by aggregating `COALESCE(SUM(jl.debit_poisha), 0) AS total_debit_poisha, COALESCE(SUM(jl.credit_poisha), 0) AS total_credit_poisha` from `journal_lines jl`, removing the `if (err.code === '42703') return { valid: true ... }` catch block, and returning `valid: false` if any `POSTED` or `REVERSED` journal has `!row.entry_hash`.
  2. Read `server/src/ledger/constants.ts` lines `1..40`: Fix `UHR-05` by adding `'CLOSING'`, `'CLOSE'`, and `'WPPF'` to `JOURNAL_SOURCE_MODULES`.
  3. Read `server/src/close/closeService.ts` lines `390..430` and `1270..1370`:
     - Fix `UHR-11` (`:411-413`): Include both `VAT_OUTPUT_GL_PROOF` (when `outputActivity`) and `VAT_INPUT_GL_PROOF` (when `inputActivity`).
     - Fix `UHR-12` (`:1272-1345`): In `postWppfAccrual`, use pure `BigInt` math (`(netProfitPoisha * 500n) / 10000n`) and ensure WPPF Expense debits account `6050` or `6010` (auto-creating `6050 WPPF Expense` if absent), never `wppfPayableId` (`2150`).
  4. Read `server/src/company/onboardingService.ts` lines `250..330` and `server/src/company/taxRateService.ts` lines `260..385`: Fix `UHR-10` by mapping `reverseChargePayableAccountId` to `2125` or `vatOutputAccountId` (`2120`), never `2150` (WPPF Payable).

[Worker 1B — 100× Poisha-to-BDT Banking Fix & MFS Webhook Hardening (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `server/src/banking/transferService.ts`, `server/src/banking/feeService.ts`, `server/src/banking/matchingService.ts`, `server/src/banking/pettyCashService.ts`, `server/src/banking/pdcService.ts`, `server/src/banking/mfsWebhookService.ts`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (USE WINDOWED `view_file` WITH `StartLine`/`EndLine`):
  1. Fix `UHR-03` (`R3-01` 100× inflation) by importing `formatPoishaAsBdt` from `../company/money.ts` and replacing every raw poisha `.toString()` passed into `debit` or `credit` of `postSystemJournalWithinTransaction` / `createSystemJournalDraftWithinTransaction` with `formatPoishaAsBdt(...)` at these exact locations:
     - `server/src/banking/transferService.ts` lines `200..310`
     - `server/src/banking/feeService.ts` lines `545..630`
     - `server/src/banking/matchingService.ts` lines `1055..1075` and `1160..1225`
     - `server/src/banking/pettyCashService.ts` lines `195..265`, `320..400`, and `485..535`
     - `server/src/banking/pdcService.ts` lines `220..310` and `450..485`
  2. Read `server/src/banking/mfsWebhookService.ts` lines `530..560` and `800..835`: Fix `UHR-08` (`NEW-01` & `R3-05`) so `resolveSystemActor` joins `memberships m ON m.id = cm.membership_id` to select `m.user_id` scoped strictly to `cm.company_id = $1`, and `reconcilePgwBatch` does not self-sign unverified webhooks.

[Worker 1C — Payroll RBAC, Maker-Checker, 100× Fix, COA & Statutory Slabs (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `server/src/routes/payroll.ts`, `server/src/payroll/payrollService.ts`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS:
  1. Read `server/src/routes/payroll.ts` lines `100..335`: Fix `UHR-09` (`N-01`) by adding `requireVerifiedEmail(request)` and explicit `permission` checks to all 10 routes (`VIEW_COMMERCIAL` for GETs; `MANAGE_MASTERS_AND_COA` for employee creation; `CREATE_COMMERCIAL_DRAFT` for creating runs/loans/settlements; `APPROVE_HIGH_VALUE` for `approve`; `POST_TO_GL` for `post` and `disburse`).
  2. Read `server/src/payroll/payrollService.ts` lines `205..240`, `670..745`, and `890..1250`:
     - Replace all raw poisha `.toString()` in `postPayrollRun` (`:1029-1088`) with `formatPoishaAsBdt(...)` (`UHR-03`).
     - In `ensurePayrollAccounts` (`:212-233`), align codes with `defaultCoa.ts` (`6010` Salaries Expense, `2110` Salary Payable, `2130` TDS Payable, `2142` PF Payable, `2155` Gratuity Payable).
     - In `createPayrollRun` (`:682-685, 733`), compute AIT using progressive slabs and count actual `payment_channel === 'CASH'` employees.
     - In `approvePayrollRun` (`:893-907`), enforce `created_by !== userId`.
     - In `postPayrollRun` (`:943-945`), require `currentStatus === 'APPROVED'`.
     - In `disbursePayrollRun` (`:1150-1248`), require a valid `bankAccountId` and post the disbursement journal (`DR 2110 / CR Bank GL Account`) inside `withTransaction`.

[Worker 1D — Reports, Registers, Drill-Down & 9-Tab Export Fabrication Purge (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `server/src/reports/registers.ts`, `server/src/reports/export.ts`, `server/src/reports/withholdingService.ts`, `server/src/reports/statements.ts`, `server/src/routes/reports.ts`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (USE WINDOWED `view_file` WITH `StartLine`/`EndLine`):
  1. Read `server/src/reports/registers.ts` lines `560..600` and `1510..1560`: Fix `UHR-04` (`R3-10`) by changing `SUM(tax_amount_poisha)` to `SUM(amount_poisha)`, `issue_date` to `certificate_date`, `direction = 'CUSTOMER_66'` to `direction = 'RECEIVED'`, and `status = 'RECEIVED'` to `status = 'RECORDED'`. Wrap `createMushak65Transfer` (`:1518-1550`) in a single transaction (`UHR-16`).
  2. Read `server/src/reports/export.ts` lines `870..1030` and `1440..1780`: Fix `UHR-06` (`F-01`) by removing hardcoded `companyTin = '130958472638'`, removing swallowed `catch {}` blocks, deleting all synthetic fallback rows across Tabs 2, 5, 6, 8, and 9, calling real `verifyJournalHashChain`, and scoping Tab 9 `journal_lines` to the fiscal year's date range.
  3. Read `server/src/reports/withholdingService.ts` lines `240..510`, `720..750`, and `1030..1175`: Fix `UHR-07` (`NEW-02`) by selecting real `j.entry_hash, j.prev_hash` in `getStatementDrillDown`; wrap `generateSection177Return` in `withTransaction`; and in `submitSection177Return`, require `current.status === 'VERIFIED'` and preserve `verified_by`.
  4. Read `server/src/reports/statements.ts` lines `945..1060`: Fix `UHR-17` by not swallowing `getProfitAndLossReport` errors.
  5. Read `server/src/routes/reports.ts` lines `510..690`: Add `parseInput`, `assertExportable`, and `writeAuditEvent` to `/reports/audit-pack-9tab.xlsx`; require `POST_TO_GL` + `requireVerifiedEmail` on Section 177 and `POST /mushak-6-5`; and add `GET /companies/:companyId/reports/ita-section30-audit` returning live database totals for `cashOver50kPoisha`, `unverifiedPsrExpensePoisha`, `unverifiedVdsExpensePoisha`, and `excessPerquisitesPoisha`.

### STEP 3: ORCHESTRATOR VERIFICATION GATE
Run `npm run typecheck && npm run lint && npm run check:secrets`.
```

---

### WAVE 2 PROMPT: Anti-Slop Purge, Zoho × Xero × Odoo Shared Primitives & Sandbox Auth

```markdown
@orchestrator-argon
You are Orchestrator Argon (`models/gemini-4-argon`) leading Wave 2: **Anti-Slop Purge, Zoho × Xero × Odoo Shared Primitives & 1-Click Live Sandbox Auth**.

### STEP 1: LAUNCH `/swarm` WITH 3 PARALLEL GEMINI 4 HYDROGEN WORKERS

/swarm
[Worker 2A — Shell, TopBar Anti-Slop & 1-Click Live Sandbox Login (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `src/shell/AppTopBar.tsx`, `src/context/ExperienceModeContext.tsx`, `src/auth/api.ts`, `src/auth/AuthContext.tsx`, `src/pages/auth/LoginPage.tsx`
- FORBIDDEN FILES: `index.html`, `src/security/csp.ts`, `src/ErpShell.tsx`, and all other files.
- WORK INSTRUCTIONS:
  1. In `src/shell/AppTopBar.tsx`: Remove the 3-button `EXPERIENCE_MODES` switcher (`Guided` | `Accountant` | `CFO & CFA`) and its sublabel. Replace with a clean **Quick-Create & Command Strip** (`+ Invoice`, `+ Bill`, `Reconcile Bank`, `Cmd+K`).
  2. In `src/context/ExperienceModeContext.tsx`: Export a clean default (`mode: 'ACCOUNTANT'`, `isNovice: false`, `isAccountant: true`, `isCfo: false`).
  3. In `src/auth/api.ts`, `src/auth/AuthContext.tsx`, and `src/pages/auth/LoginPage.tsx`: Add `sandboxLogin()` calling `POST /api/v1/auth/sandbox-login` and render a prominent **"Enter Live Sandbox Workspace"** button on `LoginPage.tsx` so users can launch directly into `ProductionShell` with a real UUID company and session cookie in 1 click. (Keep `src/ErpShell.tsx` untouched so `scripts/smoke-render.ts` SSR tests continue passing!)

[Worker 2B — Zoho × Xero × Odoo Connected Document Primitives (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `src/components/ui/ConnectedDocumentHeader.tsx` (CREATE), `src/components/ui/WorkstationVisuals.tsx`, `src/components/ui/GuidedBannerCard.tsx`, `src/components/ui/PageHeader.tsx`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS:
  1. Create `src/components/ui/ConnectedDocumentHeader.tsx` (<320 lines) exporting:
     - `ConnectedDocumentHeader`: Displays Breadcrumb, Document Number + Status Badge, **1 Primary Action Button** for the current state, Secondary Action Buttons, `StatusStepperRibbon` (`DRAFT -> APPROVED -> DELIVERED/GRN -> POSTED -> PAID`), and Odoo-style `SmartButtonBar` (`Order`, `Delivery/GRN`, `3-Way Match`, `Mushak PDF`, `Payments`, `GL Lines`).
     - `CollapsibleStatutoryGlDrawer`: A 1-line Xero-style compliance bar (`VAT 15% · BIN & PSR Verified · Balanced Double-Entry Preview [View GL & Mushak Mapping ▾]`) that expands on click to show the double-entry journal lines and Mushak 9.1 Note mapping.
     - `InlineSlideOverDrawer`: A slide-over drawer for inline `Register Payment`, `Receive Goods (GRN)`, and `Quick Create Party / Item`.
     - `MasterDetailSplitLayout`: A Zoho Books-style split container (`320px` compact scrollable master list on the left + `flex-1` connected detail/preview pane on the right when a document is selected).
  2. In `src/components/ui/GuidedBannerCard.tsx`: Replace implementation with `export function GuidedBannerCard() { return null; }`.
  3. In `src/components/ui/WorkstationVisuals.tsx`: Replace the 180px `BalanceBeamSvg` scale illustration (lines `140..270`) with a compact 1-line `BalancedJournalBadge` (`Debits = Credits [Balanced]`).
  4. In `src/components/ui/PageHeader.tsx`: Cap `description` to 1 concise line (<14 words) and render at most 2 badges.

[Worker 2C — Dashboard, Setup & Master Data De-Clutter (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `src/pages/dashboard/DashboardPage.tsx`, `src/pages/setup/CompanySetupPage.tsx`, `src/pages/masters/MasterDataPage.tsx`, `src/pages/audit/AuditLogPage.tsx`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (USE WINDOWED `view_file` WITH `StartLine`/`EndLine`):
  1. In `src/pages/dashboard/DashboardPage.tsx`: Remove all `isNovice` / `isAccountant` / `isCfo` conditional text blocks and lecture banners. Structure the top fold with: (a) 4 real-time KPI cards (`Cash & MFS Liquidity`, `AR Overdue & Open`, `AP Due & Open`, `Net VAT & VDS/TDS Payable`), (b) Xero-style **Bank & MFS Reconciliation Cards** on the left, and (c) **Receivables vs. Payables Action List** + **Statutory Deadlines** on the right.
  2. In `CompanySetupPage.tsx`, `MasterDataPage.tsx`, and `AuditLogPage.tsx`: Remove lecture banners and footer textbooks.

### STEP 2: ORCHESTRATOR VERIFICATION GATE
Run `npm run typecheck && npm run lint`.
```

---

### WAVE 3 PROMPT: Zoho × Xero × Odoo Sales (O2C) & Purchases (P2P + 3-Way Match)

```markdown
@orchestrator-argon
You are Orchestrator Argon (`models/gemini-4-argon`) leading Wave 3: **Connected Order-to-Cash (O2C) and Procure-to-Pay (P2P + Enforced 3-Way Match)**.

### STEP 1: ORCHESTRATOR PRE-STEP
Create `server/migrations/0029_o2c_p2p_connected_pipeline.up.sql` and `.down.sql` adding `parent_document_id UUID` and `fulfillment_status TEXT NOT NULL DEFAULT 'UNFULFILLED'` to `sales_documents`, and `match_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED'` to `purchase_documents`.

### STEP 2: LAUNCH `/swarm` WITH 4 PARALLEL GEMINI 4 HYDROGEN WORKERS

/swarm
[Worker 3A — Sales (O2C) Backend State Machine & Withholding Account Fix (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `server/src/sales/salesService.ts`, `server/src/sales/receivablesService.ts`, `server/src/routes/sales.ts`, `src/sales/api.ts`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (USE WINDOWED `view_file` WITH `StartLine`/`EndLine`):
  1. Read `server/src/sales/receivablesService.ts` lines `300..340` and `1955..2015`: Fix `UHR-19` (`F-03`) by removing the arbitrary `ORDER BY code ASC LIMIT 1` fallback in `resolveWithholdingOffsetAccount` and mapping Customer VDS to `1145` / `1140` (never `2130` Supplier TDS or `2120` Output VAT). Fix `UHR-20` (`N-14`) by allocating Customer Advance numbers via `number_sequences`.
  2. Read `server/src/sales/salesService.ts` lines `1700..1765` and `2155..2195`: Block `approveSalesDocument` on `SALES_QUOTATION` / `PROFORMA_INVOICE` (`UHR-20`) and lock the customer row (`FOR UPDATE`) during credit-limit evaluation in `postSalesDocument`.

[Worker 3B — Sales (O2C) Zoho Master-Detail, Xero-Clean Form & Inline Receipt Drawer (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `src/pages/sales/InlineReceiptDrawer.tsx` (CREATE), `src/pages/sales/SalesPage.tsx`, `src/pages/sales/InvoiceFormPanel.tsx`, `src/pages/sales/DocumentDetailPanel.tsx`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (EXTRACT-THEN-WIRE PATTERN):
  1. Create `src/pages/sales/InlineReceiptDrawer.tsx` (<280 lines) using `InlineSlideOverDrawer` to record a customer collection + optional s.89 AIT / Mushak 6.6 VDS directly over an open invoice (`salesApi.createReceipt` + `salesApi.postReceipt`), immediately refreshing the invoice to `PAID`.
  2. Read `src/pages/sales/InvoiceFormPanel.tsx` lines `795..920`: Delete the 9-button `BD_SALES_SCENARIOS` card and `BalanceBeamSvg`. Render `CollapsibleStatutoryGlDrawer` below the commercial line grid so the form stays clean like Xero.
  3. Read `src/pages/sales/DocumentDetailPanel.tsx` lines `1..250`: Add `ConnectedDocumentHeader` (Status Stepper + `SmartButtonBar` + `[ Record Receipt ]` button opening `InlineReceiptDrawer`).
  4. Read `src/pages/sales/SalesPage.tsx` lines `300..542`: Delete the `Notice` lecture banner and footer textbook (lines `519..537`), reduce the 8 tabs to **4 views** (`Invoices & Mushak 6.3/6.7`, `Quotations & Proformas`, `Receipts & Withholding`, `Customers & Aging`), and wrap the list + `DocumentDetailPanel` in `MasterDetailSplitLayout`.

[Worker 3C — Purchases (P2P), Enforced 3-Way Match & Supplier Advance Backend (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `server/src/purchases/purchaseService.ts`, `server/src/purchases/supplierAdvanceService.ts`, `server/src/routes/purchases.ts`, `src/purchases/api.ts`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (USE WINDOWED `view_file` WITH `StartLine`/`EndLine`):
  1. Read `server/src/purchases/purchaseService.ts` lines `2430..2600`, `3125..3150`, and `3355..3440`:
     - Fix `UHR-13` (`N-06`): In `postPurchaseDocument`, when `row.po_id` or `row.grn_id` is linked on a `PURCHASE_BILL`, validate billed quantities and prices against the PO/GRN, reject unapproved variances (`409 THREE_WAY_MATCH_VARIANCE`), and increment `purchase_order_lines.quantity_billed`.
     - Fix `NEW-05` (`:3416-3423`): Scope `UPDATE purchase_order_lines SET quantity_received = quantity_received + $2::numeric WHERE id = $1 AND po_id = $3`.
     - Fix `UHR-20` (`N-15`): Use `allocatePurchaseNumber` instead of `Math.random()` for PO and GRN numbers.
  2. Read `server/src/purchases/supplierAdvanceService.ts` lines `340..410`: Fix `UHR-14` (`NEW-03`) by removing `'2120'` from the TDS Payable lookup (`:385`) and inserting into `purchase_withholding_liabilities` when `tdsPoisha > 0n`.

[Worker 3D — Purchases (P2P) Zoho Master-Detail, Xero-Clean Form & Inline Payment Drawer (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `src/pages/purchases/InlineSupplierPaymentDrawer.tsx` (CREATE), `src/pages/purchases/PurchasesPage.tsx`, `src/pages/purchases/PurchaseFormPanel.tsx`, `src/pages/purchases/PurchaseDetailPanel.tsx`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (EXTRACT-THEN-WIRE PATTERN):
  1. Create `src/pages/purchases/InlineSupplierPaymentDrawer.tsx` (<280 lines) using `InlineSlideOverDrawer` to pay a vendor bill inline—pre-filled with Net Payable, VDS (`Cr 2140`), TDS (`Cr 2130`), and BDT 50k Cash channel lock enforcement.
  2. Read `src/pages/purchases/PurchaseFormPanel.tsx` lines `880..960`: Delete the 9-button `BD_PURCHASE_SCENARIOS` card and `BalanceBeamSvg`, replacing them with `CollapsibleStatutoryGlDrawer`.
  3. Read `src/pages/purchases/PurchaseDetailPanel.tsx` lines `1..260`: Render `ConnectedDocumentHeader`, `SmartButtonBar`, a 1-line **3-Way Match Verification Strip**, and `[ Pay Bill ]` opening `InlineSupplierPaymentDrawer`.
  4. Read `src/pages/purchases/PurchasesPage.tsx` lines `220..458`: Delete lecture banners and footer textbooks, organize into **4 views** (`Vendor Bills & Import BoE`, `Purchase Orders & GRNs`, `Payments & Withholding`, `Suppliers & AP Aging`), and use `MasterDetailSplitLayout`.

### STEP 3: ORCHESTRATOR VERIFICATION GATE
Run `npm run typecheck && npm run lint`.
```

---

### WAVE 4 PROMPT: Xero 2-Column Split-Screen Banking, MFS Studio & Treasury A-Challan

```markdown
@orchestrator-argon
You are Orchestrator Argon (`models/gemini-4-argon`) leading Wave 4: **Xero 2-Column Split-Screen Bank Reconciliation, MFS Settlement Studio & 2-Click Treasury A-Challan Engine**.

### STEP 1: LAUNCH `/swarm` WITH 2 PARALLEL GEMINI 4 HYDROGEN WORKERS

/swarm
[Worker 4A — Xero Split-Screen Banking UI (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `src/pages/banking/XeroReconcileFeedPanel.tsx` (CREATE), `src/pages/banking/BankingPage.tsx`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (EXTRACT-THEN-WIRE PATTERN):
  1. Create `src/pages/banking/XeroReconcileFeedPanel.tsx` (<340 lines): Render each unreconciled bank/MFS statement line as a **2-Column Split Row** (Left Card = Statement Line Date, Narration, Reference, Spent/Received BDT; Center = 1-click `[ OK ]` button when a candidate match is selected; Right Card = inline `Match` | `Create Fee/Expense` | `Transfer` | `Full Workbench` tabs).
  2. Read `src/pages/banking/BankingPage.tsx` lines `1..390`: Consolidate the 9 tabs into **4 workspaces** (`Reconcile Feed` rendering lazy-loaded `XeroReconcileFeedPanel`, `Bank, Cash & MFS Accounts`, `MFS Settlement Studio`, and `Cheque & PDC Vault`) and remove all lecture banners.

[Worker 4B — Treasury A-Challan & Compliance Calendar De-Clutter (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `src/pages/treasury/TreasuryPage.tsx`, `src/pages/compliance/ComplianceCalendarPage.tsx`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (USE WINDOWED `view_file` WITH `StartLine`/`EndLine`):
  1. Read `src/pages/treasury/TreasuryPage.tsx` lines `1..220` and `1850..2100`: Remove all lecture banners, `isNovice` prose blocks, and footer essays; streamline navigation into a clean **3-Step Statutory Treasury Pipeline** (`Pending VDS & TDS Queue` $\rightarrow$ `A-Challan Deposits` $\rightarrow$ `Mushak 6.6 & s.123 Certificates`).
  2. Read `src/pages/compliance/ComplianceCalendarPage.tsx` lines `1..180` and `900..1056`: Remove textbook essays and link each deadline card directly to its workflow.

### STEP 2: ORCHESTRATOR VERIFICATION GATE
Run `npm run typecheck && npm run lint`.
```

---

### WAVE 5 PROMPT: Decomposing `ReportsPage.tsx` (<60KB Chunks), Mushak 4.3 Clawback & Payroll Polish

```markdown
@orchestrator-argon
You are Orchestrator Argon (`models/gemini-4-argon`) leading Wave 5: **Mushak 4.3 Note 27 Clawback, Payroll/Ledger Polish, and Decomposing `ReportsPage.tsx` into Truthful, Lazy-Loaded Suites (<60 KB Gzip per Chunk)**.

### STEP 1: LAUNCH `/swarm` WITH 3 PARALLEL GEMINI 4 HYDROGEN WORKERS

/swarm
[Worker 5A — Inventory & Mushak 4.3 Manufacturing (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `server/src/inventory/mushak43Service.ts`, `src/pages/inventory/InventoryPage.tsx`, `src/pages/inventory/Mushak43Page.tsx`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (USE WINDOWED `view_file` WITH `StartLine`/`EndLine`):
  1. Read `server/src/inventory/mushak43Service.ts` lines `950..1060`: Fix `UHR-18` (`N-09`) in `executeProductionBatch` so when `totalVatClawbackPoisha > 0n` (abnormal wastage exceeding 10%), the batch journal posts `DR 5210 Abnormal Wastage / CR 1140 Input VAT` in addition to the WIP/FG lines, and flag >7.5% input cost drift (`F-04`).
  2. Read `src/pages/inventory/Mushak43Page.tsx` lines `100..140` and `550..650`: Delete the toy `"Interactive Mushak 4.3 Input-Output Guide"` range sliders (`simRawBdt`, `simWastagePct`, `simValueAddBdt`) and lecture banners.

[Worker 5B — Payroll, Ledger & Period Close De-Clutter (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `src/pages/payroll/PayrollPage.tsx`, `src/pages/ledger/LedgerPage.tsx`, `src/pages/close/ClosePage.tsx`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (USE WINDOWED `view_file` WITH `StartLine`/`EndLine`):
  1. Read `src/pages/payroll/PayrollPage.tsx` lines `95..140` and `440..540`: Delete the toy salary slider (`simGrossBdt = 85000`) and lecture banners; display `StatusStepperRibbon` (`DRAFT -> APPROVED -> POSTED -> DISBURSED`) on Payroll Runs.
  2. Read `src/pages/ledger/LedgerPage.tsx` lines `1..200` and `src/pages/close/ClosePage.tsx` lines `1..200`: Remove lecture banners and `BalanceBeamSvg`.

[Worker 5C — Truthful ITA s.30 Audit Panel & `ReportsPage.tsx` Tab Consolidation (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `src/pages/reports/CorporateTaxItaLiveBanner.tsx` (CREATE), `src/pages/reports/ReportsPage.tsx`, `src/reports/api.ts`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS (USE WINDOWED `view_file` WITH `StartLine`/`EndLine`):
  1. In `src/reports/api.ts`, add `getItaSection30Audit(companyId, fiscalYearId)` calling `GET /companies/:companyId/reports/ita-section30-audit`.
  2. Create `src/pages/reports/CorporateTaxItaLiveBanner.tsx` (<180 lines) that fetches live disallowance figures from `reportsApi.getItaSection30Audit` and populates the parent state via callback.
  3. Read `src/pages/reports/ReportsPage.tsx` lines `210..260` and `1180..1350`:
     - Replace the hardcoded initial strings `cashOver50kBdt = '125000'`, `excessPerquisitesBdt = '80000'`, `unverifiedVdsExpenseBdt = '95000'` (`:226-230`) with `'0'` and wire `CorporateTaxItaLiveBanner` so the ITA 2023 s.30 & Minimum Tax views auto-populate from real PostgreSQL ledger violations.
     - Group the 22 report tabs cleanly under the 4 Report Pillar suites (`Financial Statements`, `NBR VAT & Mushak Registers`, `Corporate Tax & ITA 2023 Pack`, `Sub-Ledgers & Aging`) and remove lecture banners.

### STEP 2: ORCHESTRATOR VERIFICATION GATE
Run `npm run typecheck && npm run lint`.
```

---

### WAVE 6 PROMPT: Auth Hardening, Composite Indexes & 7-Gate Production Certification

```markdown
@orchestrator-argon
You are Orchestrator Argon (`models/gemini-4-argon`) leading Wave 6 (Final Release Certification).

### STEP 1: ORCHESTRATOR PRE-STEP
Create `server/migrations/0030_performance_indexes.up.sql` and `.down.sql` adding composite indexes on `journals(company_id, status, posting_date)`, `journal_lines(company_id, account_id, journal_id)`, `sales_documents(company_id, doc_type, status, issue_date)`, `purchase_documents(company_id, doc_type, status, bill_date)`, and `bank_statement_lines(bank_account_id, status, transaction_date)`.

### STEP 2: LAUNCH `/swarm` WITH 2 PARALLEL GEMINI 4 HYDROGEN WORKERS

/swarm
[Worker 6A — Auth/Session Hardening (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `server/src/app.ts`, `server/src/auth/memberService.ts`, `server/src/auth/invitationService.ts`, `server/src/migrations/runner.ts`
- FORBIDDEN FILES: All other files.
- WORK INSTRUCTIONS:
  1. Fix `UHR-21`: Enable `trustProxy: true` in `server/src/app.ts`; scope session revocation in `memberService.ts:68-73` to `AND current_organisation_id = $2`; preserve existing `role_override` on conflict in `invitationService.ts:555-556`.
  2. Fix `UHR-22`: Acquire `withMigrationLock` before dropping schema in `server/src/migrations/runner.ts:293-314`.

[Worker 6B — Monetary Boundary & Selfcheck Verification (`models/gemini-4-hydrogen`)]
- ALLOWED FILES TO READ/WRITE: `server/tests/unit/money.test.ts` (CREATE or UPDATE)
- FORBIDDEN FILES: `src/*`, `scripts/smoke-render.ts`
- WORK INSTRUCTIONS:
  1. Add unit assertions verifying `formatPoishaAsBdt(1000000n) === '10000.00'` and `parseBdtToPoisha(formatPoishaAsBdt(1000000n)) === 1000000n` so the 100× poisha-as-BDT bug can never regress.

### STEP 3: FINAL 7-GATE RELEASE CERTIFICATION
Run sequentially and verify 0 errors on all 7 gates:
1. `npm run check:secrets`
2. `npm run typecheck`
3. `npm run lint`
4. `npm run build && npm run build:server`
5. `npm run check:bundle` (verifies every JS chunk is within the 60 KB gzip ceiling)
6. `npm run check:built-security` (verifies SHA-256 CSP hashes in `dist/index.html`)
7. `npm run selfcheck && npm run selfcheck:render`
```
