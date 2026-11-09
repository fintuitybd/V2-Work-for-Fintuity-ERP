# FINTUITY ACCOUNTING SUITE — CONSOLIDATED MASTER REMEDIATION ROADMAP
**Document ID:** `Argon_MASTER_REMEDIATION_ROADMAP.md`  
**Execution Model:** 6 Non-Overlapping Antigravity Subagents (`Gemini 3.8 Flash` / `DeepSeek v4.1 Flash`) + 1 Master Integration Gate  
**Database Migration Sequence:** `0018` $\rightarrow$ `0025` (Deterministic, Zero Collision)

---

## 1. ARCHITECTURAL & SUBAGENT ISOLATION MATRIX

Because smaller/faster coding models (`Gemini 3.8 Flash` and `DeepSeek v4.1 Flash`) fail when asked to edit too many files at once or resolve git merge conflicts across shared service files, this roadmap partitions all 24 remediation items into **6 strictly isolated Subagent Tracks**:

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│                     6-SUBAGENT ZERO-CONFLICT EXECUTION TOPOLOGY                          │
├──────────────────┬─────────────────────────────┬─────────────────────────────────────────┤
│ Subagent Track   │ Exclusive Migrations Owned  │ Exclusive Source Files Owned            │
├──────────────────┼─────────────────────────────┼─────────────────────────────────────────┤
│ SUBAGENT 1       │ 0018_fixed_assets           │ server/src/ledger/fixedAssetService.ts  │
│ Ledger & Assets  │ 0019_ledger_hash_chain      │ server/src/routes/fixedAssets.ts        │
│                  │                             │ server/src/ledger/ledgerService.ts      │
├──────────────────┼─────────────────────────────┼─────────────────────────────────────────┤
│ SUBAGENT 2       │ 0022_tax_psr_and_slabs      │ server/src/reports/export.ts            │
│ Audit Pack & Tax │                             │ src/core/tax-engine/rulePack.ts         │
│                  │                             │ server/src/purchases/tax.ts             │
│                  │                             │ server/src/reports/withholdingService.ts│
├──────────────────┼─────────────────────────────┼─────────────────────────────────────────┤
│ SUBAGENT 3       │ 0020_mushak_6_6_decoupling  │ server/src/treasury/treasuryService.ts  │
│ AR, 6.6 & Open   │ 0021_sales_receipt_ait_vds  │ server/src/sales/receivablesService.ts  │
│                  │                             │ server/src/company/openingBalanceService│
├──────────────────┼─────────────────────────────┼─────────────────────────────────────────┤
│ SUBAGENT 4       │ 0023_supplementary_duty_65  │ server/src/reports/registers.ts         │
│ Mushak 6.1–9.1   │                             │ server/src/sales/salesService.ts        │
│                  │                             │ src/pages/reports/ReportsPage.tsx       │
├──────────────────┼─────────────────────────────┼─────────────────────────────────────────┤
│ SUBAGENT 5       │ 0024_pdc_cheques_subledger  │ server/src/banking/pdcService.ts        │
│ PDC & Petty Cash │ 0025_imprest_petty_cash     │ server/src/banking/pettyCashService.ts  │
│                  │                             │ src/pages/banking/BankingPage.tsx       │
├──────────────────┼─────────────────────────────┼─────────────────────────────────────────┤
│ SUBAGENT 6       │ None (Pure Frontend UX)     │ src/pages/ledger/JournalComposer.tsx    │
│ Easy UX & Speed  │                             │ src/pages/ledger/LedgerPage.tsx         │
│                  │                             │ src/components/ui/GuidedBannerCard.tsx  │
│                  │                             │ src/auth/api.ts                         │
└──────────────────┴─────────────────────────────┴─────────────────────────────────────────┘
```

---

## 2. PHASED REMEDIATION CATALOG (P0 $\rightarrow$ P3)

### PHASE 1: P0 CRITICAL — FINANCIAL INTEGRITY, AUDITABILITY & STATUTORY BLOCKERS

| ID | Severity | Title | Root Cause & Affected Files | Exact Solution | Migration | Subagent |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`REM-P0-01`** | **P0** | **Live 9-Tab Excel Audit Pack** | `server/src/reports/export.ts:249-307` ignores `db` and returns static strings (`Apex Textiles`). | Query live company, Trial Balance, P&L, Balance Sheet, Mushak 9.1, 6.1, 6.2, VDS/TDS, AR/AP, and Fixed Assets when `Boolean(db)` is true. **Preserve synthetic fixture strictly when `db === undefined`** so `server/tests/unit/emailAndExport.test.ts:189` passes. | None | **Subagent 2** |
| **`REM-P0-02`** | **P0** | **Fixed Assets IAS 16 & 3rd Schedule Subledger** | `src/pages/ledger/FixedAssetsPanel.tsx` calls 4 endpoints missing from `server/src/`. | Create `fixed_assets`, `fixed_asset_depreciation_runs`, and `fixed_asset_disposals` referencing `periods(company_id, id)`; implement `fixedAssetService.ts` and `routes/fixedAssets.ts`. | `0018_fixed_assets.up.sql` | **Subagent 1** |
| **`REM-P0-03`** | **P0** | **PostgreSQL SHA-256 Ledger Hash Chain** | `journals` table (`0004_ledger.up.sql`) lacks `prev_hash` and `entry_hash` cryptographic seals. | Add `prev_hash`, `entry_hash`, `hash_Payload` to `journals`, attach `BEFORE UPDATE` trigger when transitioning to `POSTED`/`REVERSED`, and expose `GET /companies/:companyId/journals/verify-chain`. | `0019_ledger_hash_chain.up.sql` | **Subagent 1** |
| **`REM-P0-04`** | **P0** | **Mushak 6.6 3-Day Issuance Decoupling** | `0008_treasury_certificates.up.sql:295` requires `challan_id NOT NULL` and `protect_treasury_certificate()` blocks updating `challan_id`. | Allow `challan_id NULL` when `liability_id IS NOT NULL`, add `ISSUED_PENDING_CHALLAN` / `CHALLAN_LINKED` workflow, and update `protect_treasury_certificate()` to permit one-time linking of `challan_id`. | `0020_mushak_6_6_decoupling.up.sql` | **Subagent 3** |
| **`REM-P0-05`** | **P0** | **Commercial Rent 5% TDS (Sec 102) + 15% VDS Split** | `src/core/tax-engine/rulePack.ts:288` (`PU_COMMERCIAL_RENT`) has `tdsApplicable: false`. | Set `tdsApplicable: true`, `defaultTdsSection: 'TDS_102_RENT_5'`, regenerate `taxPack.generated.ts`, and verify dual VDS (15%) + TDS (5%) journal lines in `server/src/purchases/tax.ts`. | None | **Subagent 2** |

---

### PHASE 2: P1 HIGH — SUBLEDGER TIE-OUT & INCOME TAX ACT 2023 ENGINE

| ID | Severity | Title | Root Cause & Affected Files | Exact Solution | Migration | Subagent |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`REM-P1-01`** | **P1** | **Subledger Reversal Guard** | Direct GL reversal of Sales/Purchase journals desynchronized AR/AP. | **Already applied in `ledgerService.ts:1555-1563`** (`SUBLEDGER_REVERSAL_RESTRICTED`). Subagent 1 adds unit test & clean UI error link in `LedgerPage.tsx`. | None | **Subagent 1** |
| **`REM-P1-02`** | **P1** | **Customer AIT (TDS) & VDS on Sales Receipts** | `sales_receipts` (`0006_sales_receivables.up.sql:351`) only supports `amount_poisha + write_off_poisha`. | Add `tds_deducted_poisha`, `vds_deducted_poisha`, `ait_certificate_no`, `ait_certificate_date`; update `sales_receipts_allocated_match` check constraint and `protect_sales_receipt_row()` trigger; post `1145 Advance Income Tax` debit line in `receivablesService.ts`. | `0021_sales_receipt_ait_vds.up.sql` | **Subagent 3** |
| **`REM-P1-03`** | **P1** | **Opening Balance AR/AP & Inventory Seeding** | `openingBalanceService.ts:984-1037` posts `journal_lines` without seeding `party_opening_items`. | When `scheduleType === 'PARTY'`, resolve party by `schedule.reference` and insert into `party_opening_items` (`0005_master_data_inventory.up.sql:98`) inside the same transaction. | None | **Subagent 3** |
| **`REM-P1-04`** | **P1** | **Section 136 PSR Non-Filer +50% Penalty** | `parties` table lacks PSR verification columns; `tax.ts` uses base TDS rate only. | Add `psr_verified`, `psr_assessment_year`, `psr_acknowledgment_no` to `parties`; apply `Math.round(rateBps * 1.5)` when `psr_verified === false` on PSR-applicable sections. | `0022_tax_psr_and_slabs.up.sql` | **Subagent 2** |
| **`REM-P1-05`** | **P1** | **Section 89 Progressive Contractor TDS Slabs** | `server/src/purchases/tax.ts` applies flat rate without checking YTD supplier base. | Query YTD `purchase_withholding_liabilities` base for `(company_id, party_id)` in current fiscal year and resolve progressive slab rate from `rulePack.ts`. | `0022_tax_psr_and_slabs.up.sql` | **Subagent 2** |

---

### PHASE 3: P2 MEDIUM — NBR MUSHAK REGISTERS (6.1, 6.2, 6.5, 6.8, 6.10, 9.1) & BANKING

| ID | Severity | Title | Root Cause & Affected Files | Exact Solution | Migration | Subagent |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`REM-P2-01`** | **P2** | **Official 12-Part Mushak 9.1 Return** | `registers.ts:463-690` builds 8 simplified parts instead of NBR's 12 parts (Notes 1–60). | Expand `getVatReturnDraft` to all 12 official parts, including Note 24 (VDS Increasing), Note 26 (Debit Note Input Reduction), Note 29 (VDS Decreasing), Note 31 (Credit Note Output Reduction), and Note 35/52–60 (Net Payable & Challans). | None | **Subagent 4** |
| **`REM-P2-02`** | **P2** | **16-Column Perpetual Mushak 6.1 & 6.2** | `registers.ts:54-100` omits item opening/closing quantities and values. | Add perpetual item-ledger query joining `inventory_movements` with `purchase_documents` / `sales_documents` to compute Opening, Received/Produced, Total, Issued/Sold, and Closing stock per row. | None | **Subagent 4** |
| **`REM-P2-03`** | **P2** | **Mushak 6.5 Central-to-Branch Transfer** | No document serial or printable challan for inter-branch stock transfers. | Add `mushak65_serial` to `inventory_transfers` and render printable Mushak 6.5 modal. | `0023_supplementary_duty_65.up.sql` | **Subagent 4** |
| **`REM-P2-04`** | **P2** | **Mushak 6.8 Supplier Debit Note Print & Note 26** | `DEBIT_NOTE` in `purchase_documents` lacks printable Mushak 6.8 view. | Add Mushak 6.8 print view in `PurchasesPage.tsx` and wire to Mushak 9.1 Note 26. | None | **Subagent 4** |
| **`REM-P2-05`** | **P2** | **Mushak 6.10 (>BDT 2,00,000 Report)** | Missing statutory report for invoices >`20000000` poisha. | Implement `getMushak610Report` in `registers.ts` (Sub-form Ka & Kha) with missing-BIN warning flags. | None | **Subagent 4** |
| **`REM-P2-06`** | **P2** | **Supplementary Duty (SD) on Sales** | `sales_document_lines` lacks `sd_rate_bps` and `sd_poisha`. | Add SD columns in migration `0023`, calculate `VAT = (Base + SD) * vatRate`, and post Cr `2125 SD Payable`. | `0023_supplementary_duty_65.up.sql` | **Subagent 4** |
| **`REM-P3-01`** | **P2** | **Post-Dated Cheques (PDC) Subledger** | Cheque receipts/payments hit main bank GL before clearing. | Create `cheque_instruments` table (`1125 Cheques in Hand` / `2115 PDC Issued`) with `RECEIVED_IN_HAND` $\rightarrow$ `DEPOSITED` $\rightarrow$ `CLEARED` / `BOUNCED` state machine. | `0024_pdc_cheques_subledger.up.sql` | **Subagent 5** |
| **`REM-P3-02`** | **P2** | **Imprest Petty Cash & s.30(m) Cash Limit** | No petty cash replenishment workflow or BDT 50,000 / 1,00,000 cash disallowance guard. | Create `petty_cash_funds` & `petty_cash_vouchers` with hard cap enforcement (`PETTY_CASH_STATUTORY_LIMIT_EXCEEDED`). | `0025_imprest_petty_cash.up.sql` | **Subagent 5** |
| **`REM-P3-03`** | **P2** | **BACPS Deposit Slip & NI Act s.138 Bounce Notice** | Missing printable clearing slip and dishonor reversal automation. | Add batch BACPS slip generator and 1-click cheque bounce reversal + NI Act s.138 notice draft. | None | **Subagent 5** |

---

### PHASE 4: P2/P3 UX & PRODUCTIVITY — "EASIEST ACCOUNTING SOFTWARE"

| ID | Severity | Title | Root Cause & Affected Files | Exact Solution | Migration | Subagent |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`REM-P4-01`** | **P2** | **Zero-Mouse Voucher Grid & Combobox** | `JournalComposer.tsx` uses native `<select>` and lacks keyboard shortcuts. | Build `AccountCombobox` (`role="combobox"`), `Enter` cell progression, `Tab` auto-append row, and `Alt+B` auto-balance poisha. | None | **Subagent 6** |
| **`REM-P4-02`** | **P2** | **Multi-Select Bulk Action Bar** | Users must approve/post vouchers one by one in `LedgerPage.tsx`. | Add checkbox selection (`Shift+Click` range) and floating bulk Submit / Approve / Post / Export bar. | None | **Subagent 6** |
| **`REM-P4-03`** | **P2** | **Plain-Language Guided Mode Banners** | `.guided-only` CSS class is unused in `src/pages/*`. | Add bilingual `.guided-only` workflow explainers to `LedgerPage`, `SalesPage`, `PurchasesPage`, `TreasuryPage`, and `BankingPage`. | None | **Subagent 6** |
| **`REM-P4-06`** | **P2** | **Persistent Client Idempotency Keys** | `src/auth/api.ts` does not auto-attach `Idempotency-Key` across retries. | Generate and cache deterministic UUID idempotency keys per mutation payload in `src/auth/api.ts`. | None | **Subagent 6** |
