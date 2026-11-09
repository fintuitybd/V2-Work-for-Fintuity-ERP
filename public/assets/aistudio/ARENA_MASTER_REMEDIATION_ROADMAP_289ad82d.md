# FINTUITY ACCOUNTING SUITE — MASTER REMEDIATION ROADMAP
**Standard:** Enterprise ERP Product & Engineering Quality  
**Jurisdiction:** Bangladesh Regulatory, Tax & Statutory Standards (NBR, ITA 2023, VAT & SD Act 2012, Labour Act 2006, Companies Act 1994, IFRS/FRC)  
**Repository Working Directory:** `c:\Fintuity\Accounting Software Project - Copy`  
**Date:** November 7, 2026  
**Document Status:** Consolidated, Dependency-Aware Master Remediation Plan  

---

## 1. REMEDIATION METHODOLOGY & SEVERITY CLASSIFICATION

Every finding identified in the technical, workflow, statutory compliance, and UX audits has been evaluated and consolidated into this unified master roadmap. No duplicate tasks or contradictory instructions exist across phases.

### Classification Criteria:
- **P0 — Critical (Release Blocker):** Financial misstatement, security breach, data loss, statutory exposure, fake/mock data in production exports, or fundamental system failure (HTTP 404).
- **P1 — High (Release Blocker):** Important workflow, accounting invariant, subledger desynchronization, or material tax compliance gap.
- **P2 — Medium:** Significant UX, operational ergonomics, register completeness, or productivity improvement.
- **P3 — Low:** Minor refinement, string cleanup, or cosmetic polish.
- **LATER:** Valuable enterprise ERP capability intentionally deferred to post-MVP expansion.

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                        PHASED EXECUTION FLOW & EXIT GATES                              │
├────────────────────────────────────────────────────────────────────────────────────────┤
│ PHASE 0: STATUTORY INTEGRITY & EMERGENCY FIXES (P0 Blockers)                           │
│ Exit Gate: Zero fake export data; Fixed Assets 200 OK; Real SHA-256 DB hash chain.     │
│                                  │                                                     │
│                                  v                                                     │
│ PHASE 1: SUBLEDGER INTEGRITY & STATUTORY WITHHOLDING (P1 Blockers)                     │
│ Exit Gate: Subledger-GL sync verified; Customer TDS/VDS on receipts; PSR verification.  │
│                                  │                                                     │
│                                  v                                                     │
│ PHASE 2: BANGLADESH STATUTORY REGISTERS & COMPLIANCE CORE (P1 / P2)                    │
│ Exit Gate: NBR 12-part 9.1; 16-col 6.1/6.2; Mushak 6.5 transfers; Mushak 6.8 debits.  │
│                                  │                                                     │
│                                  v                                                     │
│ PHASE 3: OPERATIONAL CASH, BANKING & CHEQUE/PDC MANAGEMENT (P2)                        │
│ Exit Gate: Cheque/PDC contingent subledger; Petty cash imprest; BACPS clearing sheets. │
│                                  │                                                     │
│                                  v                                                     │
│ PHASE 4: ENTERPRISE UX ERGONOMICS & PRODUCTIVITY (P2 / P3)                             │
│ Exit Gate: Pure keyboard journal entry; Bulk actions; Mojibake eliminated; Stable keys │
│                                  │                                                     │
│                                  v                                                     │
│ PHASE 5: ADVANCED ERP CAPABILITIES & MULTI-BOOK SCALING (LATER)                        │
│ Exit Gate: Full O2C/P2P pipelines; Import landed costs; Parallel dual books; IVAS API. │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. CONSOLIDATED ACTION REGISTER (P0 — P3 & LATER)

```
┌────────────┬──────┬─────────────────────────────┬───────────────────────────────────────┬──────────┐
│ Item ID    │ Sev  │ Category                    │ Title                                 │ Release  │
├────────────┼──────┼─────────────────────────────┼───────────────────────────────────────┼──────────┤
│ REM-P0-01  │ P0   │ Financial Integrity         │ Fix Fabricated Data in 9-Tab Export   │ BLOCKER  │
│ REM-P0-02  │ P0   │ Core Architecture           │ Build Fixed Assets Backend & Tables   │ BLOCKER  │
│ REM-P0-03  │ P0   │ Security & Audit            │ Database Cryptographic Hash Chain     │ BLOCKER  │
│ REM-P0-04  │ P0   │ Statutory Compliance        │ Fix Mushak 6.6 Issuance DB Constraint │ BLOCKER  │
│ REM-P0-05  │ P0   │ Statutory Compliance        │ Correct Commercial Rent to s.102      │ BLOCKER  │
│ REM-P1-01  │ P1   │ Accounting Engine           │ Block Direct Subledger GL Reversals   │ BLOCKER  │
│ REM-P1-02  │ P1   │ Receivables & Tax           │ Customer Withholding (TDS/VDS) on AR  │ BLOCKER  │
│ REM-P1-03  │ P1   │ Ledger Reconciliation       │ Subledger Opening Balance Seeding     │ BLOCKER  │
│ REM-P1-04  │ P1   │ Direct Tax (ITA 2023)       │ Enforce s.136 PSR 50% TDS Upscale     │ BLOCKER  │
│ REM-P1-05  │ P1   │ Direct Tax (ITA 2023)       │ Progressive s.89 TDS Slabs (2/3/5/7%) │ BLOCKER  │
│ REM-P2-01  │ P2   │ Indirect Tax (NBR VAT)      │ Re-architect Mushak 9.1 to NBR Form   │ Non-Block│
│ REM-P2-02  │ P2   │ Indirect Tax (NBR VAT)      │ 16-Column Perpetual 6.1 & 6.2 Books   │ Non-Block│
│ REM-P2-03  │ P2   │ Logistics & VAT             │ Implement Mushak 6.5 Transfer Challan │ Non-Block│
│ REM-P2-04  │ P2   │ Payables & VAT              │ Implement Mushak 6.8 Debit Notes      │ Non-Block│
│ REM-P2-05  │ P2   │ Statutory Reporting         │ Implement Mushak 6.10 (>2 Lakh Notice)│ Non-Block│
│ REM-P2-06  │ P2   │ Invoicing & Tax             │ Supplementary Duty (SD) in Sales      │ Non-Block│
│ REM-P3-01  │ P2   │ Treasury & Banking          │ Cheque & PDC Subledger Lifecycle      │ Non-Block│
│ REM-P3-02  │ P2   │ Treasury & Cash             │ Imprest Petty Cash Workflow           │ Non-Block│
│ REM-P3-03  │ P2   │ Banking Operations          │ BACPS Deposit Slips & Dishonor Auto   │ Non-Block│
│ REM-P4-01  │ P2   │ UX & Productivity           │ Keyboard Data Entry Grid for Journals │ Non-Block│
│ REM-P4-02  │ P2   │ UX & Productivity           │ Multi-Select Bulk Actions on Tables   │ Non-Block│
│ REM-P4-03  │ P2   │ UX & Onboarding             │ Wire Guided Mode in Production Pages  │ Non-Block│
│ REM-P4-04  │ P3   │ Localization & Quality      │ Fix Corrupted UTF-8 Mojibake (Â·)     │ Non-Block│
│ REM-P4-05  │ P3   │ Responsive Design           │ Mobile Card Views for Master Tables   │ Non-Block│
│ REM-P4-06  │ P2   │ Network Reliability         │ Persist Client Idempotency Keys       │ Non-Block│
│ REM-P4-07  │ P3   │ API Hygiene                 │ Remove Non-Existent PATCH /periods    │ Non-Block│
│ REM-LAT-01 │ LATER│ Commercial Workflows        │ Formal Order-to-Cash (Quote/SO/DC)    │ Deferred │
│ REM-LAT-02 │ LATER│ Procurement Workflows       │ 3-Way Matching (PR / PO / GRN)        │ Deferred │
│ REM-LAT-03 │ LATER│ Cost Accounting             │ Landed Cost Engine for Sea Imports    │ Deferred │
│ REM-LAT-04 │ LATER│ Enterprise Reporting        │ Parallel Multi-Book General Ledger    │ Deferred │
│ REM-LAT-05 │ LATER│ Platform Extensibility      │ Open REST API & Webhook Gateway       │ Deferred │
│ REM-LAT-06 │ LATER│ Regulatory Automation       │ Direct NBR IVAS Portal Filing Gateway │ Deferred │
└────────────┴──────┴─────────────────────────────┴───────────────────────────────────────┴──────────┘
```

---

## 3. DEEP-DIVE TASK SPECIFICATIONS (PHASE 0 & PHASE 1 BLOCKERS)

### REM-P0-01: Fix Fabricated Static Mock Data in 9-Tab Excel Audit Pack Export
- **Severity:** P0 — Critical (Release Blocker)
- **Business Impact:** High exposure to fraud, professional negligence, and criminal statutory penalties if fabricated statements are submitted to NBR, FRC, or external auditors.
- **Affected Files:** `server/src/reports/export.ts` (Lines 1050–1160, 1401–1427).
- **Root Cause:** Exporter uses static hardcoded constants (`sampleGlEntries`, `taxRows`, `cashFlowConstants`) rather than querying database tables.
- **Recommended Solution:**
  1. Tab 4 (IAS 7 Cash Flows): Compute operating, investing, and financing cash flows dynamically by aggregating cash/bank GL accounts (`1110`, `1120`, `1130`) grouped by offsetting line accounts.
  2. Tab 5 (IAS 12 Tax Schedule): Aggregate accounting PBT from GL, compute permanent/temporary differences from actual depreciation and non-rebatable VAT, and query live `fixed_assets` table for Third Schedule tax depreciation.
  3. Tab 6 (VAT 9.1): Query live `sales_documents`, `purchase_documents`, and `treasury_challans` for the selected tax period.
  4. Tab 7 (WHT Schedule): Query live `purchase_withholding_liabilities` joined with `parties` and `treasury_challans`.
  5. Tab 9 (GL & Audit Trail): Query `journal_lines` joined with `journals` and `accounts` filtered by `company_id` and date range.
- **Dependencies:** REM-P0-02 (Fixed Assets table for Tab 5).
- **Regression Risks:** Export response time on large datasets. Must paginate or stream queries using cursors.
- **Verification Criteria:** Exporting the audit pack for a company with 5 posted invoices produces exact figures matching the on-screen Balance Sheet, P&L, and Trial Balance.

---

### REM-P0-02: Implement Fixed Assets Backend Service & Database Tables
- **Severity:** P0 — Critical (Release Blocker)
- **Business Impact:** Fixed Assets tab in production UI returns HTTP 404 Route Not Found, crashing the screen and preventing statutory depreciation accounting.
- **Affected Files:**
  - `server/migrations/0018_fixed_assets.up.sql` (New Migration)
  - `server/src/db/schema.ts` (Drizzle schema definitions)
  - `server/src/company/constants.ts` (Add `FIXED_ASSETS` to `JOURNAL_SOURCE_MODULES`)
  - `server/src/ledger/fixedAssetService.ts` (New Service)
  - `server/src/routes/fixedAssets.ts` (New Route Handler)
  - `server/src/app.ts` (Register `fixedAssetRoutes`)
- **Root Cause:** Commit `2f725eb` added `FixedAssetsPanel.tsx` and client API methods without implementing backend endpoints or migrations.
- **Recommended Solution:**
  1. Create migration `0018_fixed_assets.up.sql` with tables:
     - `fixed_assets`: Asset metadata, acquisition date, cost poisha, salvage value poisha, useful life months, book depreciation method (`STRAIGHT_LINE`, `REDUCING_BALANCE`), accumulated depreciation poisha, carrying amount poisha, tax WDV rate bps, tax WDV poisha, asset GL account ID, accumulated depreciation GL account ID, depreciation expense GL account ID.
     - `asset_depreciation_runs`: Fiscal period link, run date, total book depreciation poisha, total tax depreciation poisha, journal ID reference.
     - `asset_disposals`: Disposal date, sale proceeds poisha, carrying amount poisha, gain/loss poisha, statutory balancing charge poisha, capital gain poisha, journal ID reference.
  2. Implement `fixedAssetService.ts`:
     - `getFixedAssets(companyId)`: Returns registered assets and summary totals.
     - `createFixedAsset(companyId, input)`: Inserts asset; posts acquisition GL journal (`Dr Asset Account, Cr Bank/Payables`) if marked as newly purchased.
     - `runDepreciation(companyId, periodId)`: Runs monthly depreciation:
       $$\text{Monthly SL} = \frac{\text{Cost} - \text{Salvage}}{\text{Useful Life Months}}, \quad \text{Carrying Amount} \ge \text{Salvage}$$
       Absorbs integer division remainder in final month. Posts atomic GL journal (`Dr 5810 Depreciation Expense, Cr 1520 Accumulated Depreciation`). Computes parallel ITA 2023 Third Schedule tax depreciation down to 0 poisha.
     - `disposeFixedAsset(companyId, assetId, input)`: Posts 5-leg disposal journal (`Dr Bank, Dr Accum Depr, Dr Loss on Disposal / Cr Asset Cost, Cr Gain on Disposal`) and records Section 57 balancing charge.
  3. Update `journals_source_module_check` constraint to permit `'FIXED_ASSETS'`.
- **Dependencies:** None.
- **Regression Risks:** Low. Fixed assets is an additive subledger module.
- **Verification Criteria:** Creating an asset, running depreciation for June 2026, and disposing of an asset executes with HTTP 200/201, creates balanced GL journals, and updates the Fixed Assets register.

---

### REM-P0-03: Implement Database Cryptographic SHA-256 Journal Hash Chain
- **Severity:** P0 — Critical (Release Blocker)
- **Business Impact:** Absence of database hash chain invalidates statutory tamper-evidence claims and allows direct SQL modifications to go undetected.
- **Affected Files:**
  - `server/migrations/0019_journal_hash_chain.up.sql` (New Migration)
  - `server/src/ledger/ledgerService.ts` (Lines 940–1050)
  - `server/src/routes/audit.ts` (Add chain verification endpoint)
- **Root Cause:** SHA-256 chain was implemented only in client-side in-memory `ledgerEngine.ts`.
- **Recommended Solution:**
  1. Add columns to `journals`:
     ```sql
     ALTER TABLE journals ADD COLUMN prev_hash text;
     ALTER TABLE journals ADD COLUMN journal_hash text;
     ```
  2. In `server/src/ledger/ledgerService.ts` (`postJournalWithinTransaction`), inside the posting transaction:
     - Query the most recent posted journal for the company:
       ```sql
       SELECT journal_hash FROM journals 
        WHERE company_id = $1 AND status IN ('POSTED', 'REVERSED') 
        ORDER BY posted_at DESC, journal_number DESC LIMIT 1 FOR UPDATE
       ```
     - If none exists, `prev_hash = 'GENESIS_BLOCK'`.
     - Construct canonical string: `prev_hash + '|' + journal.id + '|' + journal.posting_date + '|' + sortedLinesPayload`.
     - Compute `journal_hash = crypto.createHash('sha256').update(canonicalString).digest('hex')`.
     - Update `journals` row with `prev_hash` and `journal_hash`.
  3. Add `GET /companies/:companyId/audit/verify-chain`: Walks the entire company chain from genesis block to head, re-computes hashes, and returns `{ valid: boolean, checkedCount: number, brokenAtJournalId: string | null }`.
- **Dependencies:** None.
- **Regression Risks:** Row lock contention if high volume of concurrent postings occur. The lock is held only during commit.
- **Verification Criteria:** Backdating or modifying a row directly via SQL causes `GET /audit/verify-chain` to report `valid: false` pointing to the exact tampered journal.

---

### REM-P0-04: Fix Database Constraint Blocking Mushak 6.6 Issuance within 3 Working Days
- **Severity:** P0 — Critical (Release Blocker)
- **Business Impact:** Law mandates issuing Form Mushak 6.6 within 3 working days of supplier payment under Section 49(3). Database constraint forces companies into statutory violation by requiring Treasury Challan deposit prior to certificate issuance.
- **Affected Files:**
  - `server/migrations/0020_relax_mushak66_challan_constraint.up.sql` (New Migration)
  - `server/src/treasury/certificateService.ts`
- **Root Cause:** In `0008_treasury_certificates.up.sql`:
  ```sql
  CONSTRAINT treasury_certificates_issued_source CHECK (
    direction <> 'ISSUED' OR (original_document_id IS NOT NULL AND payment_id IS NOT NULL AND challan_id IS NOT NULL)
  )
  ```
  Forces `challan_id IS NOT NULL` at certificate creation, but Treasury deposits occur monthly in batches, not per payment!
- **Recommended Solution:**
  Modify constraint to allow `challan_id IS NULL` at certificate creation, tracking deposit status via enum (`ISSUED_PENDING_DEPOSIT` $\rightarrow$ `DEPOSITED`):
  ```sql
  ALTER TABLE treasury_certificates DROP CONSTRAINT IF EXISTS treasury_certificates_issued_source;
  ALTER TABLE treasury_certificates ADD CONSTRAINT treasury_certificates_issued_source CHECK (
    direction <> 'ISSUED' OR (original_document_id IS NOT NULL AND payment_id IS NOT NULL)
  );
  ```
- **Dependencies:** None.
- **Regression Risks:** Treasury certificate could remain undeposited. Add an un-deposited certificate warning in Month-End Close pre-checks.
- **Verification Criteria:** Paying a supplier allows immediate generation of Form Mushak 6.6 with status `ISSUED_PENDING_DEPOSIT`.

---

### REM-P0-05: Correct Commercial Rent Statutory Citation from Section 109 to Section 102
- **Severity:** P0 — Critical (Release Blocker)
- **Business Impact:** Statutory confusion and non-compliance citations during NBR audits. Section 109 governs insurance surveyors; commercial rent withholding is governed by Section 102 under Income Tax Act 2023.
- **Affected Files:**
  - `server/src/compliance/rulePack.ts`
  - `server/src/sales/taxPack.generated.ts`
  - `server/src/purchases/taxPack.generated.ts`
  - `server/src/purchases/tax.ts`
  - `server/src/compliance/withholdingService.ts`
  - `src/core/ledger/seedData.ts`
- **Root Cause:** Historical mis-citation carried across tax rule packs.
- **Recommended Solution:** Replace all occurrences of statutory code `SEC_109` / `Section 109` for commercial rent with `SEC_102` / `Section 102 (House property rent)`.
- **Dependencies:** None.
- **Regression Risks:** None. Add automated test ensuring `SEC_102` is cited for rent deductions.
- **Verification Criteria:** Rent expense vouchers cite Section 102 in withholding tax schedules and deduction certificates.

---

### REM-P1-01: Guard Against Subledger Desynchronization via Direct GL Reversal
- **Severity:** P1 — High (Release Blocker)
- **Business Impact:** Allows users to reverse sales/purchase journals in GL while leaving invoices, bills, and inventory as `POSTED`, corrupting subledger-to-GL reconciliation.
- **Affected Files:** `server/src/ledger/ledgerService.ts` (Lines 1530–1668).
- **Root Cause:** `reverseJournalWithinTransaction` only checks `source_module === 'OPENING_BALANCE'`, allowing arbitrary subledger journal reversals.
- **Recommended Solution:**
  Add source module guard in `reverseJournalWithinTransaction`:
  ```typescript
  if (original.source_module !== 'MANUAL_JOURNAL' && original.source_module !== 'OPENING_BALANCE' && original.source_module !== 'IFRS_ADJUSTMENT') {
    throw new AppError(409, 'SUBLEDGER_REVERSAL_RESTRICTED',
      `Cannot reverse a ${original.source_module} journal directly from General Ledger. Please perform the reversal or cancellation from the ${original.source_module} module to maintain subledger synchronization.`);
  }
  ```
- **Dependencies:** None.
- **Regression Risks:** None. Protects data integrity.
- **Verification Criteria:** Attempting to call `POST /journals/:id/reverse` on a sales invoice journal returns `409 SUBLEDGER_REVERSAL_RESTRICTED`.

---

### REM-P1-02: Support Customer Withholding (TDS & VDS) on Sales Receipts
- **Severity:** P1 — High (Release Blocker)
- **Business Impact:** Corporate/government clients deduct TDS (ITA s.89/90) and VDS (VAT s.49). Lack of receipt withholding fields prevents closing invoices without unauthorized bad-debt write-offs.
- **Affected Files:**
  - `server/migrations/0021_sales_receipt_withholding.up.sql` (New Migration)
  - `server/src/sales/receivablesService.ts` (Lines 620–702)
  - `src/pages/sales/ReceiptsPanel.tsx`
  - `src/sales/api.ts`
- **Root Cause:** Receipt model was engineered assuming full cash/bank settlement only.
- **Recommended Solution:**
  1. Add columns to `sales_receipts`:
     - `tds_deducted_poisha bigint NOT NULL DEFAULT 0`
     - `vds_deducted_poisha bigint NOT NULL DEFAULT 0`
     - `tds_certificate_no text`
     - `vds_certificate_no text`
  2. Update `postSalesReceipt` journal posting:
     - `Debit Bank Account` = `netCashPoisha`
     - `Debit Advance Income Tax (Account 1150)` = `tdsDeductedPoisha`
     - `Debit VDS Current Account / Certificate Receivable (Account 1145)` = `vdsDeductedPoisha`
     - `Debit Bad Debt Write-Off (if any)` = `writeOffPoisha`
     - `Credit Accounts Receivable (Account 1210)` = `grossAllocationPoisha`
  3. Update `ReceiptsPanel.tsx` UI with explicit inputs for "Customer TDS Deducted" and "Customer VDS Withheld (Mushak 6.6)".
- **Dependencies:** None.
- **Regression Risks:** Low. Additive receipt allocation.
- **Verification Criteria:** Recording a receipt of BDT 90,000 cash + BDT 5,000 TDS + BDT 5,000 VDS clears a BDT 100,000 invoice with zero write-off, debits Advance Tax and VDS Receivable, and balances the GL receipt journal.

---

### REM-P1-03: Subledger Opening Balance Seeding on Batch Import
- **Severity:** P1 — High (Release Blocker)
- **Business Impact:** Opening balance import seeds GL only, causing AR, AP, and Inventory control account reconciliations to fail (`proof.agrees = false`) immediately after onboarding.
- **Affected Files:**
  - `server/src/company/openingBalanceService.ts` (Lines 950–1080)
  - `src/pages/setup/OpeningBalancesStep.tsx`
- **Root Cause:** Opening balance service only inserts into `journal_lines`.
- **Recommended Solution:**
  1. When opening balance lines target Account `1210` (AR) with a specified `party_id`, create opening item records in `sales_documents` (`doc_type = 'SALES_INVOICE'`, `status = 'POSTED'`, `is_opening_balance = true`).
  2. When lines target Account `2110` (AP) with a specified `party_id`, create opening item records in `purchase_documents` (`doc_type = 'PURCHASE_BILL'`, `status = 'POSTED'`, `is_opening_balance = true`).
  3. When lines target Account `1310` (Inventory) with `item_id` and `warehouse_id`, seed opening `stock_balances` and `stock_movements`.
- **Dependencies:** None.
- **Regression Risks:** Must avoid duplicate journal creation when opening documents are seeded.
- **Verification Criteria:** Importing an opening balance CSV with customer receivables and vendor payables results in `reconcileSubledgers()` returning `proof.agrees = true` across all control accounts.

---

### REM-P1-04: Implement Proof of Submission of Return (PSR) 50% TDS Upscale Verification
- **Severity:** P1 — High (Release Blocker)
- **Business Impact:** Failure to deduct mandated +50% TDS on suppliers who fail to submit PSR results in statutory penalties under Section 143 and disallowance of expenses under Section 55 of ITA 2023.
- **Affected Files:**
  - `server/migrations/0022_party_psr_tracking.up.sql` (New Migration)
  - `server/src/purchases/tax.ts`
  - `src/pages/masters/MasterDataPage.tsx`
- **Root Cause:** Tax engine checks only whether a 12-digit e-TIN is present; it ignores mandatory annual return submission proof (PSR) under Section 136 / Section 264.
- **Recommended Solution:**
  1. Add `psr_verified` (boolean) and `psr_acknowledgement_no` (text) to `parties` master table.
  2. In `calculatePurchaseTax()`:
     ```typescript
     const hasValidTin = Boolean(party.tin && /^\d{12}$/.test(party.tin));
     const hasValidPsr = Boolean(party.psrVerified);
     // ITA 2023 Section 136: Missing PSR mandates 50% upscale even if e-TIN is present
     const applyFiftyPercentUpscale = !hasValidTin || !hasValidPsr;
     if (applyFiftyPercentUpscale) {
       effectiveTdsRateBps = Math.round(baseTdsRateBps * 1.5);
     }
     ```
- **Dependencies:** None.
- **Regression Risks:** None. Ensures statutory deduction compliance.
- **Verification Criteria:** Invoicing a supplier with a valid e-TIN but `psr_verified = false` applies a 50% upscale to the base TDS rate (e.g. 5.00% becomes 7.50%).

---

### REM-P1-05: Progressive Section 89 TDS Slabs (2%, 3%, 5%, 7%) for Supplies & Contracts
- **Severity:** P1 — High (Release Blocker)
- **Business Impact:** Hardcoding flat 3% TDS causes under-withholding on large contracts (resulting in 2% monthly interest penalties) and over-withholding on small contracts.
- **Affected Files:**
  - `server/src/compliance/rulePack.ts`
  - `server/src/purchases/tax.ts`
  - `server/src/purchases/taxPack.generated.ts`
- **Root Cause:** Section 89 TDS is hardcoded as a flat 300 bps (3.00%).
- **Recommended Solution:**
  Implement statutory progressive transaction brackets based on cumulative annual contract value:
  - Base Value $\le \text{BDT } 50,00,000$ (50 Lakh): **2.00%** (`200 bps`)
  - $\text{BDT } 50,00,000 < \text{Value} \le \text{BDT } 2,00,00,000$ (2 Crore): **3.00%** (`300 bps`)
  - $\text{BDT } 2,00,00,000 < \text{Value} \le \text{BDT } 5,00,00,000$ (5 Crore): **5.00%** (`500 bps`)
  - $\text{Value} > \text{BDT } 5,00,00,000$ (5 Crore): **7.00%** (`700 bps`)
- **Dependencies:** None.
- **Regression Risks:** Requires party-level contract cumulative tracking.
- **Verification Criteria:** A BDT 30 Lakh purchase deducts 2% TDS; a BDT 3 Crore purchase deducts 5% TDS.

---

## 4. PHASED EXECUTION ROADMAP & EXIT GATES

```
+----------------------------------------------------------------------------------------------------+
|                                    PHASED REMEDIATION SCHEDULE                                     |
+----------------------------------------------------------------------------------------------------+
| SPRINT 1: PHASE 0 — EMERGENCY STATUTORY & FINANCIAL INTEGRITY (Weeks 1–2)                          |
| • Deliverables: REM-P0-01, REM-P0-02, REM-P0-03, REM-P0-04, REM-P0-05                             |
| • EXIT GATE 0: Audit Pack outputs real DB data; Fixed Assets 200 OK; SHA-256 chain in PostgreSQL. |
+----------------------------------------------------------------------------------------------------+
| SPRINT 2: PHASE 1 — SUBLEDGER INTEGRITY & STATUTORY WITHHOLDING (Weeks 3–4)                        |
| • Deliverables: REM-P1-01, REM-P1-02, REM-P1-03, REM-P1-04, REM-P1-05                             |
| • EXIT GATE 1: Subledger reversal blocked; Customer TDS/VDS receipt; PSR verified; s.89 slabs.    |
+----------------------------------------------------------------------------------------------------+
| SPRINT 3: PHASE 2 — STATUTORY REGISTERS & COMPLIANCE CORE (Weeks 5–6)                              |
| • Deliverables: REM-P2-01, REM-P2-02, REM-P2-03, REM-P2-04, REM-P2-05, REM-P2-06                 |
| • EXIT GATE 2: NBR 12-part 9.1 return; 16-col 6.1/6.2; Mushak 6.5 transfer; Mushak 6.8 debits.     |
+----------------------------------------------------------------------------------------------------+
| SPRINT 4: PHASE 3 — OPERATIONAL CASH, BANKING & CHEQUE/PDC (Weeks 7–8)                             |
| • Deliverables: REM-P3-01, REM-P3-02, REM-P3-03                                                    |
| • EXIT GATE 3: Cheques in Hand contingent subledger; Imprest petty cash; BACPS clearing sheets.    |
+----------------------------------------------------------------------------------------------------+
| SPRINT 5: PHASE 4 — ENTERPRISE UX ERGONOMICS & PRODUCTIVITY (Weeks 9–10)                           |
| • Deliverables: REM-P4-01, REM-P4-02, REM-P4-03, REM-P4-04, REM-P4-05, REM-P4-06, REM-P4-07      |
| • EXIT GATE 4: Pure keyboard voucher grid; Bulk actions; Mojibake eliminated; Stable retry keys.   |
+----------------------------------------------------------------------------------------------------+
| SPRINT 6+: PHASE 5 — ADVANCED ERP EXPANSION (LATER / Post-MVP)                                     |
| • Deliverables: REM-LAT-01, REM-LAT-02, REM-LAT-03, REM-LAT-04, REM-LAT-05, REM-LAT-06           |
| • EXIT GATE 5: Formal O2C/P2P; Sea import landed costs; Parallel dual books; Direct IVAS API.     |
+----------------------------------------------------------------------------------------------------+
```

---

## 5. EXIT GATES & REGRESSION VERIFICATION PROTOCOL

To ensure that remediation changes protect existing working features, each phase must satisfy an explicit Exit Gate prior to promoting code:

### Mandatory Exit Gate Checklist:
1. `npm run typecheck` exits with code `0` on both app and server workspaces.
2. `npm run lint` reports `0` errors.
3. `npm run format:check` reports clean formatting.
4. `npm run check:secrets` reports `0` high-confidence credentials.
5. `npm run check:built-security` passes all 13 CSP and script-hash rules.
6. `npm run check:bundle` passes all gzip chunk budgets.
7. `npm test` runs 100% green across unit and regression tests.
8. `TEST_DATABASE_URL=<db> npm run test:integration` passes all PostgreSQL transactional integration tests.
9. `npm run drill:backup-restore` passes disposable database dump, restore, and row-count verification.

---
*(End of Master Remediation Roadmap)*
