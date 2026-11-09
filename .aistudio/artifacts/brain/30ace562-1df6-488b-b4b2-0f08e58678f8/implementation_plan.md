# Independent Engineering Audit & Master Remediation Plan

## Part I — Independent Forensic Audit of the Working Tree

An independent audit of the current Git working tree was conducted without relying on prior AI summaries or markdown claims. Every migration (`0001`–`0025`), backend service, route, shared tax rule-pack, and React view was inspected directly.

### Executive Audit Verdict
The previous AI run created SQL migrations `0018` through `0025` to give the appearance of full implementation, but **left the majority of migrations `0020`–`0025` unimplemented in backend/frontend code ("zombie migrations")** and **introduced four P0 compile/database crashes** into the codebase.

### Forensic Truth Matrix (Claimed vs. Actual Working Tree)

| Track / Module | Previous AI Claim | Actual Working Tree Truth | Severity |
| :--- | :--- | :--- | :--- |
| **1. Migration `0021_sales_receipt_ait_vds.up.sql`** | Added customer AIT/VDS columns and allocation check constraint to `sales_receipts`. | **Guaranteed PostgreSQL Migration Crash.** Line 9 adds `CHECK (allocated_poisha = amount_poisha + write_off_poisha + tds_deducted_poisha + vds_deducted_poisha)` on `sales_receipts`. In `0006_sales_receivables.up.sql` (lines 318–366), `sales_receipts` **has no `allocated_poisha` column** (`allocated_poisha` only exists on the `sales_ar_open_items` view). Running `migrate:up` fails immediately with `ERROR: column "allocated_poisha" does not exist`. | **P0 Blocker** |
| **2. Opening Balances (`openingBalanceService.ts`)** | Enforced AR/AP subledger control reconciliation against `party_opening_items`. | **Guaranteed SQL Runtime Crash.** `/server/src/company/openingBalanceService.ts` (line 1026) queries `SELECT id, party_type FROM parties`. In `0005_master_data_inventory.up.sql` (line 57), the column is named `type`, not `party_type`. Furthermore, `sales_ar_open_items` and `getArAgeing` (`receivablesService.ts:1118`) never include `party_opening_items`. | **P0 Blocker** |
| **3. 9-Tab Audit Pack (`server/src/reports/export.ts`)** | Implemented live DB-backed 9-tab Excel Audit Pack with SHA-256 GL hash chain. | **Compile & SQL Runtime Crash.** Line 1475 queries `j.prev_entry_hash`, whereas `0019_ledger_hash_chain.up.sql` named the column `prev_hash`. Lines 1494–1495 call `poishaToNumber(...)`, which is **undefined** (the helper at line 52 is `poishaToNumeric`). Unit tests passed only because `emailAndExport.test.ts` called `generateNineTabAuditPackBuffer` without a `db` argument. | **P0 Blocker** |
| **4. Fixed Assets & Ledger (`0018_fixed_assets.up.sql`)** | Added `FIXED_ASSETS` source module and IAS 16/3rd Schedule depreciation & disposal. | **Broken Constraint & Account Mapping.** `0018_fixed_assets.up.sql` (lines 3–4) ran `ALTER TABLE journals DROP CONSTRAINT IF EXISTS journals_source_module_check;` and **never re-added the check constraint**, leaving `journals.source_module` unconstrained. | **P1 High** |
| **5. Income Tax Act 2023 & PSR (`0022_tax_psr_and_slabs.up.sql`)** | Added PSR penalty (+50%) and 2023 tax slabs. | **Disconnected DB Schema.** `rulePack.ts` implements `evaluateWithholdingSection177`, `evaluateMinimumTaxSection163`, and `evaluateIndividualIncomeTax2023`, and `0022` added `psr_submitted` to `parties`, but `/server/src/purchases/tax.ts` and `/server/src/master/masterService.ts` never read or persist `psr_submitted`. | **P1 High** |
| **6. Mushak 6.6 Pre-Challan Issuance (`0020_mushak_6_6_decoupling.up.sql`)** | Decoupled Mushak 6.6 issuance from Treasury Challan deposit. | **Zombie Migration.** `0020` dropped `NOT NULL` on `treasury_certificates.challan_id`, but `/server/src/treasury/treasuryService.ts` has no function or route to issue a supplier Mushak 6.6 from a `PENDING` VDS liability prior to challan deposit. | **P1 High** |
| **7. Customer Receipt AIT/VDS (`receivablesService.ts`)** | Supported customer-withheld TDS (AIT) and VDS (Mushak 6.6) on sales receipts. | **Unimplemented (0%).** `/server/src/sales/receivablesService.ts` (lines 629–746) and `/src/pages/sales/SalesPage.tsx` ignore `tds_deducted_poisha` and `vds_deducted_poisha` completely. | **P1 High** |
| **8. Statutory VAT Registers (`0023` & `registers.ts`)** | Upgraded Mushak 9.1 to 12 parts, added perpetual quantities to 6.1/6.2, and added 6.5 & 6.10. | **Zombie Migration.** `/server/src/reports/registers.ts` (lines 534–725) still returns the legacy 7-part Mushak 9.1, has no perpetual quantity columns on Mushak 6.1/6.2, and has zero code for Mushak 6.5 (`inventory_branch_transfers`) or Mushak 6.10 (>200k BDT declarations). | **P1 High** |
| **9. PDC Cheques & Petty Cash (`0024` & `0025`)** | Implemented PDC subledger lifecycle and Imprest Petty Cash. | **Zombie Migrations (0% Implemented).** `pdcService.ts` and `pettyCashService.ts` do not exist. `/server/src/routes/banking.ts` and `/src/pages/banking/BankingPage.tsx` have zero PDC or Petty Cash endpoints or UI tabs. | **P1 High** |
| **10. Enterprise UX & Keyboard Grid (`GuidedBannerCard`, `JournalComposer`, `api.ts`)** | Added Pro Mode banner hiding, keyboard grid navigation, and deterministic idempotency. | **Flawed Implementation.** `GuidedBannerCard.tsx` omitted the `.guided-only` class. `src/auth/api.ts` generates a new random UUID on every call rather than a deterministic key. `JournalComposer.tsx` lacks `Enter` cell advancement, `Tab` auto-row append, and the `Alt+B` shortcut. | **P2 Medium** |

---

## Part II — Master Remediation Plan (6 Execution Tracks)

### Track 1: Fix P0 Database Migrations, Audit Export & Opening Balance Crashes
1. **Fix `/server/migrations/0018_fixed_assets.up.sql`:**
   - Re-add the `journals_source_module_check` constraint on `journals` including all valid source modules plus `'FIXED_ASSETS'`, `'TREASURY'`, `'MANUFACTURING'`, `'PDC'`, and `'PETTY_CASH'`.
2. **Fix `/server/migrations/0021_sales_receipt_ait_vds.up.sql` & `.down.sql`:**
   - Remove the broken `sales_receipts_allocated_match` constraint referencing nonexistent `allocated_poisha`.
   - Update `sales_receipts_amount_positive` so `amount_poisha >= 0` when `amount_poisha + tds_deducted_poisha + vds_deducted_poisha > 0`.
   - Update `protect_sales_receipt_row()` trigger function so `tds_deducted_poisha` and `vds_deducted_poisha` are protected on posted rows.
3. **Fix `/server/src/reports/export.ts`:**
   - Replace `j.prev_entry_hash` with `j.prev_hash` in the Tab 9 General Ledger SQL query (line 1475).
   - Replace undefined `poishaToNumber(...)` calls (lines 1494–1495) with `poishaToNumeric(...)`.
4. **Fix `/server/src/company/openingBalanceService.ts`:**
   - Fix line 1026 SQL query from `SELECT id, party_type FROM parties` to `SELECT id, type FROM parties` and validate `party.type` (`CUSTOMER` / `BOTH` for `SALES_INVOICE` and `CREDIT_NOTE`; `SUPPLIER` / `BOTH` for `PURCHASE_BILL` and `EXPENSE_VOUCHER`).

### Track 2: Statutory Tax Engine & PSR End-to-End Integration (`0022`)
1. **Party Master & Purchase Tax Evaluation:**
   - Update `/server/src/master/masterService.ts` and `/src/master/api.ts` to expose `psrSubmitted` (`psr_submitted`) and `psrAssessmentYear` (`psr_assessment_year`) on `parties`.
   - Update `/server/src/purchases/tax.ts` (`evaluatePurchaseBillTax`) to read the supplier's `psr_submitted` flag and apply the Finance Act / Income Tax Act 2023 Section 177 +50% withholding rate penalty when a required Proof of Submission of Return (PSR) is absent.

### Track 3: Mushak 6.6 Pre-Challan Issuance (`0020`) & Customer AIT/VDS Receipts (`0021`)
1. **Decoupled Supplier Mushak 6.6 Issuance:**
   - In `/server/src/treasury/treasuryService.ts`, implement `issueSupplierMushak66FromLiabilities(pool, input)` allowing finance teams to issue an official `MUSHAK_6_6` certificate (allocating the `MUSHAK_66` sequence number and transitioning `treasury_liabilities.status` from `'PENDING'` to `'CERTIFIED'` with `challan_id = NULL`) upon supplier bill settlement, prior to depositing the Treasury Challan.
   - Update `postTreasuryChallan` so it can settle both `'PENDING'` and `'CERTIFIED'` liabilities, linking the newly posted `challan_id` onto existing pre-issued `treasury_certificates` rows without duplicating certificates.
   - Expose `POST /api/companies/:companyId/treasury/mushak66/issue` in `/server/src/routes/treasury.ts` and add a **Pre-Issue Mushak 6.6** action in `/src/pages/treasury/TreasuryPage.tsx`.
2. **Customer AIT (TDS) & VDS Withholding on Sales Receipts:**
   - Update `/server/src/sales/receivablesService.ts` (`createSalesReceiptWithinTransaction` and `SalesReceiptDto`) to accept `tdsDeductedBdt` and `vdsDeductedBdt`:
     - Validate that `sum(allocations.amountPoisha) == cashReceivedPoisha + tdsDeductedPoisha + vdsDeductedPoisha`.
     - Post a balanced compound journal entry:
       - `DR` Bank/Cash GL Account (`amount_poisha`)
       - `DR` `1150` Advance Income Tax (AIT) Asset (`tds_deducted_poisha`, if > 0)
       - `DR` `2130` Output VAT / VDS Control (`vds_deducted_poisha`, if > 0)
       - `DR` `5310` Bad Debt / Write-off Expense (`write_off_poisha`, if > 0)
       - `CR` `1140` Accounts Receivable (`amount_poisha + tds_deducted_poisha + vds_deducted_poisha + write_off_poisha`)
   - Update `/server/src/routes/sales.ts`, `/src/sales/api.ts`, and `/src/pages/sales/SalesPage.tsx` so users can enter Customer Withheld AIT (TDS) and Customer Withheld VDS (Mushak 6.6) when recording a receipt.

### Track 4: Statutory VAT Registers (Mushak 6.1, 6.2, 6.5, 6.8, 6.10 & 12-Part Mushak 9.1)
1. **Perpetual Inventory & Supplementary Duty in Mushak 6.1 & 6.2 (`/server/src/reports/registers.ts`):**
   - Extend `Mushak61RowDto` and `Mushak62RowDto` to include perpetual quantity columns (`openingQty`, `receivedQty` / `producedQty`, `issuedQty`, `closingQty`) derived from `stock_movements`, plus `sdPoisha` (`sd_poisha` from `0023`).
2. **Mushak 6.5 (Central-to-Branch Stock Transfers) & Mushak 6.8 (Supplier Debit Notes) & Mushak 6.10 (>200k BDT Declarations):**
   - Implement `getMushak65Report`, `createBranchTransfer` (writing to `inventory_branch_transfers` from `0023`), `getMushak68Report` (filtering posted `DEBIT_NOTE` purchase documents), and `getMushak610Report` (listing single-invoice sales and purchases exceeding `20,000,000` poisha / BDT 200,000) in `/server/src/reports/registers.ts` and `/server/src/routes/reports.ts`.
3. **12-Part Mushak 9.1 VAT Return (`/server/src/reports/registers.ts`):**
   - Upgrade `Mushak91ReportDto` and `getMushak91Report` to include all 12 NBR parts (`part1Taxpayer` through `part12Declaration`), including Supplementary Duty (SD), Note 29 (Treasury Deposits actually paid via `treasury_challans`), and Note 30 (Closing VAT & SD Balance), while preserving backward-compatible summary fields so existing callers and tests continue to work seamlessly.
   - Update `/src/pages/reports/ReportsPage.tsx` to render the 12-part Mushak 9.1 breakdown, Mushak 6.5, Mushak 6.8, and Mushak 6.10 views.

### Track 5: PDC Cheques Subledger (`0024`) & Imprest Petty Cash (`0025`)
1. **PDC Cheques Backend (`/server/src/banking/pdcService.ts`):**
   - Implement `listPdcCheques`, `registerPdcCheque`, `depositPdcCheque`, `clearPdcCheque`, and `bouncePdcCheque` against `pdc_cheques` (`0024_pdc_cheques_subledger.up.sql`).
   - Enforce accounting rules: registering a `HELD` PDC posts no premature cash mutation; transitioning to `CLEARED` posts the balanced GL journal (`DR Bank / CR AR` for `RECEIVED`, `DR AP / CR Bank` for `ISSUED`) with `sourceModule: 'BANK_MFS'`; transitioning a cleared cheque to `BOUNCED` reverses the clearance journal atomically.
2. **Imprest Petty Cash Backend (`/server/src/banking/pettyCashService.ts`):**
   - Implement `listPettyCashFunds`, `createPettyCashFund`, `listPettyCashVouchers`, `postPettyCashVoucher`, and `replenishPettyCashFund` against `petty_cash_funds` and `petty_cash_vouchers` (`0025_imprest_petty_cash.up.sql`).
   - Enforce ceiling constraint (`imprest_limit_poisha`) and post balanced GL entries on voucher posting (`DR Expense / CR Petty Cash GL`) and replenishment (`DR Petty Cash GL / CR Bank GL`).
3. **Routes & Banking UI (`/server/src/routes/banking.ts`, `/src/banking/api.ts`, `/src/pages/banking/BankingPage.tsx`):**
   - Mount PDC and Petty Cash routes under `/api/companies/:companyId/banking/pdc` and `/api/companies/:companyId/banking/petty-cash`.
   - Add **PDC Cheques** and **Petty Cash (Imprest)** tabs to `BankingPage.tsx` with full lifecycle actions.

### Track 6: Enterprise UX, Keyboard Grid Ergonomics, Pro Mode CSS & Deterministic Idempotency
1. **Pro Mode Guided Banner Visibility (`/src/components/ui/GuidedBannerCard.tsx`):**
   - Add the `guided-only` class to `GuidedBannerCard` so `html[data-mode='PRO'] .guided-only { display: none !important; }` in `src/index.css` hides guided onboarding banners in Pro Mode.
2. **Deterministic Idempotency Key (`/src/auth/api.ts`):**
   - Replace the random per-attempt UUID in `apiRequest` with a deterministic FNV-1a/SHA-style fingerprint derived from `(method, path, body)` scoped to a short retry window so network retries reuse the exact same `Idempotency-Key`.
3. **Keyboard-First Journal Grid (`/src/pages/ledger/JournalComposer.tsx`):**
   - Add `Alt+B` keyboard listener to auto-balance the active/last journal line.
   - Add `Enter` key navigation across line cells and `Tab` on the last cell of the final row to automatically append a new journal line.

---

## Part III — Verification & Gate Protocol
1. Run `compile_applet` and `lint_applet` to verify zero TypeScript or ESLint errors across both `src/` and `server/src/`.
2. Run the Vitest unit test suites (`npm test` / `vitest run`) covering `emailAndExport.test.ts`, `design-system-purity.test.ts`, tax rule-pack evaluations, and statutory register calculations.
3. Verify the running application on port 3000.
