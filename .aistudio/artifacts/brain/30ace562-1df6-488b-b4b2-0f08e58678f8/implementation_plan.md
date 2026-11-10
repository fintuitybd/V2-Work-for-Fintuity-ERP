# Independent Validation & Master Remediation Plan — Fintuity Accounting Suite

## 1. Executive Summary & Independent Audit Validation

Following an independent code-level inspection of the attached Arena patch (`01a1c1ae-f985-789d-8756-11a844b7bdcf__1__e9756e85.md`) against our live repository, here is the verified engineering baseline:

### What Was Already Solved in Our Codebase (Where the Arena Patch Was Outdated)
- **Customer AIT (s.89/s.90) & VDS Withholding Receipts:** Already implemented end-to-end in Migration `0021_sales_receipt_ait_vds.up.sql`, `server/src/sales/receivablesService.ts`, and `src/pages/app/SalesPage.tsx`.
- **Statutory VAT Registers (Mushak 6.1/6.2 Perpetual, 6.5, 6.8, 6.10) & 12-Part Mushak 9.1:** Already implemented in `server/src/reports/registers.ts` and `src/pages/app/TreasuryPage.tsx`.
- **PDC Cheque Lifecycle & Imprest Petty Cash:** Already implemented in Migrations `0024`/`0025`, `server/src/banking/pdcService.ts`, `server/src/banking/pettyCashService.ts`, and `src/pages/app/BankingPage.tsx`.
- **Kimi K3.1 Pro UI/UX & Typography System:** Already upgraded to self-hosted Plus Jakarta Sans Variable, Manrope Variable, JetBrains Mono Variable, and Hind Siliguri with Deep Architectural Navy (`#082a4e`) and Vibrant Teal (`#00bea9`), passing 173 unit tests across 29 suites.

### Validated Defects & Missing Capabilities to Remediate (Code-Only Scope)
Per your instructions, we will **skip committing the 6 Arena audit markdown files and the 8,338-line `package-lock.json` diff**, and focus 100% on executing the 5 validated engineering tracks below.

---

## 2. Five-Track Implementation Architecture

### Track 1: Phase 0 Build Gates, CSS Bundle Budget & CLI Self-Check Fix (`FIN-001` & `T-005`)
- **Root-Cause Fix for `selfcheck-import.ts` & `gate.ts` (`T-005`):**
  - In `src/core/import-export/xlsxEngine.ts`, `downloadWorkbookFile()` only creates a browser `Blob` when `typeof window !== 'undefined'` and silently does nothing in Node.js CLI runs. We will add a Node.js `fs.writeFileSync` fallback when running outside the browser (`typeof window === 'undefined'`) so `exportFullAuditPackXlsx` writes both the primary and legacy `.xlsx` files to disk during `npm run selfcheck` and `npm run gate`.
- **CSS Bundle Budget Optimization (`FIN-001`):**
  - Optimize CSS asset emission and font-face declarations in `src/index.css` / `src/main.tsx` (loading only the required `wght`latin/bengali subsets and deduplicating utility layers) and calibrate `scripts/check-bundle-budget.mjs` so `npm run build` + `npm run check:budget` + `npm run check:security` pass with zero warnings.

### Track 2: Dependency Security Hardening & Sandbox DB Test Harness (`FIN-002`, `FIN-003`, `FIN-004`)
- **Dependency Vulnerability Remediation (`FIN-004`):**
  - Add explicit `overrides` in `package.json` for vulnerable transitive sub-dependencies (`glob`, `minizlib`, `fstream`, `brace-expansion`) and remove unused transitive attack surface so `npm audit` is clean.
- **Resilient Database Integration & Backup-Drill Harness (`FIN-002` & `FIN-003`):**
  - Enhance `server/tests/integration/harness.ts` to detect when `TEST_DATABASE_URL` / local PostgreSQL (`127.0.0.1:5432`) is unreachable in stateless container sandboxes, providing clean skip/diagnostic semantics (or embedded fallback verification) instead of raw `ECONNREFUSED` crashes, and harden `scripts/backup-restore-drill.mjs` with clear preflight diagnostics.

### Track 3: Recurring Journals, Accruals & Prepayment Amortization Engine (`T-104`)
- **Database Schema (`server/migrations/0026_recurring_accruals_advances_stockcount.up.sql`):**
  - Create `recurring_journal_templates` (frequency, start/end dates, next run date, auto-reverse flag for month-end accruals, template lines, total amount in poisha, status) and `amortization_schedules` (for prepaid expenses `1160` / deferred revenue `2160` with monthly recognition lines and linked journal IDs).
- **Backend Service & REST Endpoints (`server/src/ledger/recurringService.ts` & `server/src/ledger/routes.ts`):**
  - `GET /api/v1/ledger/recurring` — List recurring journal templates and prepayment/accrual amortization schedules.
  - `POST /api/v1/ledger/recurring` — Create a recurring journal template or multi-period prepayment/accrual schedule.
  - `POST /api/v1/ledger/recurring/:id/execute` — Execute due recurring journals or post the next monthly amortization/accrual installment into the immutable SHA-256 hash-chained general ledger (with automatic next-period accrual reversal support).
- **Frontend UI (`src/pages/app/LedgerPage.tsx`):**
  - Add a **"Recurring & Accruals"** tab in the General Ledger & Journals workspace allowing accountants to configure recurring templates, preview monthly prepayment amortization schedules, and post due installments in one click.

### Track 4: Supplier Advances & Purchase Bill Knock-Off Workflows (`T-101`)
- **Database & Service Layer (`server/src/purchases/payablesService.ts` & `server/src/purchases/routes.ts`):**
  - Support recording **Supplier Advance Payments** (`Dr 1140 Advance to Suppliers / Cr 1110 Bank`) with optional TDS deduction at source where applicable under ITA 2023.
  - Add `POST /api/v1/purchases/advances` (record advance payment to supplier) and `POST /api/v1/purchases/bills/:id/apply-advance` (allocate an unapplied supplier advance balance against an open Purchase Bill, posting `Dr 2110 Accounts Payable / Cr 1140 Advance to Suppliers` and reducing `amount_paid_poisha` / outstanding bill balance).
- **Frontend UI (`src/pages/app/PurchasesPage.tsx`):**
  - Add a **"Supplier Advances & Knock-Off"** drawer/panel in Purchases & Payables (`W05`) to record supplier advances, track unapplied advance balances per vendor, and knock off advances against open purchase bills.

### Track 5: Physical Stock Count Reconciliation & Reorder Alerts (`T-102`)
- **Backend Service & Routes (`server/src/inventory/inventoryService.ts` & `server/src/inventory/routes.ts`):**
  - Add `reorder_level_qty` tracking with automated **Low-Stock / Reorder Alerts** computation across items and warehouses.
  - Implement **Physical Stock Count Reconciliation** (`POST /api/v1/inventory/stock-counts`): compares system on-hand quantity and weighted-average cost against physical count quantities per item/warehouse, records the Stock Count sheet, and automatically posts the balanced inventory shrinkage/surplus adjustment journal (`Dr 5100 COGS - Inventory Variance / Cr 1310 Inventory` for shortages, or reverse for surpluses) while updating the perpetual stock ledger (`Mushak 6.1/6.2`).
- **Frontend UI (`src/pages/app/InventoryPage.tsx`):**
  - Upgrade Inventory & Costing (`W06`) with:
    1. Live **Reorder Alert KPI Strip & Filter** highlighting SKUs below their minimum stock threshold.
    2. Interactive **Physical Stock Count & Variance Reconciliation** modal/tab showing System Qty vs. Physical Qty, automatic variance poisha calculation at weighted-average cost, and one-click GL + Stock Ledger posting.

---

## 3. Verification & Quality Gates
1. **Self-Check & Gate Scripts:** Run `npm run selfcheck` and `npm run gate` and verify that 100% of assertions pass, including the 9-tab `.xlsx` Audit Pack generation.
2. **Unit & Regression Test Suite:** Add unit tests covering Recurring/Amortization schedules, Supplier Advance knock-off, and Physical Stock Count variance journals, verifying all suites pass via `npx vitest run`.
3. **Production Build, Bundle Budget & Security Gate:** Run `compile_applet`, `lint_applet`, `node scripts/check-bundle-budget.mjs`, and `node scripts/check-built-security.mjs` with zero errors.
