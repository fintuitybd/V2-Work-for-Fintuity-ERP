# ANTIGRAVITY SUBAGENT 4 — NBR MUSHAK REGISTERS (6.1, 6.2, 6.5, 6.8, 6.10) & 12-PART MUSHAK 9.1
**Target Model:** `Gemini 3.8 Flash` / `DeepSeek v4.1 Flash` on Antigravity  
**Assigned Tasks:** `REM-P2-01` (Official 12-Part Mushak 9.1 Return), `REM-P2-02` (16-Column Perpetual Mushak 6.1/6.2), `REM-P2-03` (Mushak 6.5 Central-to-Branch Transfer), `REM-P2-04` (Mushak 6.8 Debit Note Print & Note 26), `REM-P2-05` (Mushak 6.10 >BDT 2,00,000 Report), `REM-P2-06` (Supplementary Duty on Sales)  
**Exclusive Migrations Owned:** `0023_supplementary_duty_65.up.sql` / `.down.sql`

---

## 1. COPY-PASTE SYSTEM PROMPT FOR ANTIGRAVITY SUBAGENT 4

```markdown
### ROLE & FLASH MODEL EXECUTION GUARDRAILS
You are Subagent 4 working on Fintuity Accounting Suite. You own the NBR VAT & Supplementary Duty compliance upgrades (`REM-P2-01` through `REM-P2-06`).

### STRICT FILE OWNERSHIP BOUNDARIES (DO NOT VIOLATE)
- **FILES YOU MAY CREATE OR EDIT:**
  1. `server/migrations/0023_supplementary_duty_65.up.sql` and `server/migrations/0023_supplementary_duty_65.down.sql`
  2. `server/src/reports/registers.ts`
  3. `server/src/reports/types.ts`
  4. `server/src/routes/reports.ts`
  5. `server/src/sales/salesService.ts`
  6. `src/pages/reports/ReportsPage.tsx`
- **DO NOT TOUCH ANY OTHER FILES.**

### CRITICAL ANTI-HALLUCINATION RULES FOR GEMINI 3.8 FLASH
1. **Design System Purity in `src/pages/reports/ReportsPage.tsx`:**
   - `tests/design-system-purity.test.ts` scans all files in `src/pages/` and FAILS if you use raw Tailwind color classes (`bg-slate-*`, `text-gray-*`, `border-zinc-*`, `bg-indigo-*`, `bg-blue-*`, `text-emerald-*`).
   - Use ONLY Quiet Ledger classes (`ql-card`, `ql-table`, `ql-badge`, `ql-btn`, `bg-ql-surface`, `text-ql-ink`, `text-ql-ink-muted`, `border-ql-border`).
2. **Supplementary Duty Formula (VAT & SD Act 2012):**
   - `sd_poisha = (base_poisha * sd_rate_bps) / 10000n`
   - `vat_poisha = ((base_poisha + sd_poisha) * vat_rate_bps) / 10000n` (VAT is assessed on Base + SD).
```

---

## 2. STEP-BY-STEP IMPLEMENTATION BLUEPRINT

### Task 4.1: Migration `0023_supplementary_duty_65.up.sql` (`REM-P2-03`, `REM-P2-06`)
Create `server/migrations/0023_supplementary_duty_65.up.sql`:
```sql
ALTER TABLE sales_document_lines
  ADD COLUMN IF NOT EXISTS sd_rate_bps integer NOT NULL DEFAULT 0 CHECK (sd_rate_bps >= 0 AND sd_rate_bps <= 50000),
  ADD COLUMN IF NOT EXISTS sd_poisha bigint NOT NULL DEFAULT 0 CHECK (sd_poisha >= 0);

ALTER TABLE sales_documents
  ADD COLUMN IF NOT EXISTS total_sd_poisha bigint NOT NULL DEFAULT 0 CHECK (total_sd_poisha >= 0);

CREATE TABLE IF NOT EXISTS inventory_branch_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  mushak65_serial text NOT NULL,
  transfer_date date NOT NULL,
  source_warehouse_id uuid NOT NULL,
  destination_warehouse_id uuid NOT NULL,
  vehicle_no text NULL,
  notes text NULL,
  total_value_poisha bigint NOT NULL CHECK (total_value_poisha >= 0),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, id),
  UNIQUE (company_id, mushak65_serial),
  CHECK (source_warehouse_id <> destination_warehouse_id),
  FOREIGN KEY (company_id, source_warehouse_id) REFERENCES warehouses(company_id, id),
  FOREIGN KEY (company_id, destination_warehouse_id) REFERENCES warehouses(company_id, id)
);
```

### Task 4.2: Expand `getVatReturnDraft` in `server/src/reports/registers.ts` to Official 12-Part Mushak 9.1 (`REM-P2-01`)
Update `getVatReturnDraft` (`server/src/reports/registers.ts:534-690`) so `parts` outputs all **12 official NBR Mushak 9.1 parts**:
- **Part 1:** Taxpayer Identity & Return Period
- **Part 2:** Submission & Filing Metadata (Return Type, Late Filing Indicator)
- **Part 3 (Notes 1–9):** Supply — Output Tax (Zero-rated Direct/Deemed Exports, Exempt, Standard 15%, MRP-based, Specific, Trading 5%, Procurement 7.5%, Total Output VAT & SD)
- **Part 4 (Notes 10–23):** Purchase — Input Tax Credit (Zero-rated Local/Import, Exempt, Standard 15% Local/Import, Truncated/Non-rebateable Disallowed Input VAT, Total Claimable Input Tax)
- **Part 5 (Notes 24–27):** Increasing Adjustments (Note 24: VDS withheld at source on purchases, Note 25: Non-banking payment adjustment, Note 26: Supplier Debit Note Mushak 6.8 input reduction, Note 27: Other increasing adjustments)
- **Part 6 (Notes 28–33):** Decreasing Adjustments (Note 28: VDS deducted at source by customers per Mushak 6.6 received, Note 29: Advance Tax paid at import stage, Note 31: Customer Credit Note Mushak 6.7 output reduction, Note 33: Total decreasing adjustments)
- **Part 7 (Notes 34–51):** Net Tax Calculation (`Net VAT = Note 9C - Note 23B + Note 27 - Note 33`, plus SD payable, penalties/interest, and closing VAT Current Account balance)
- **Part 8 (Notes 52–57):** Adjustment of Old Current Account Balance
- **Part 9 (Notes 58–60):** Treasury Deposit Schedule (Account Codewise Challan List from `challanDeposits`)
- **Part 10:** Closing Balance Carried Forward (VAT & SD)
- **Part 11:** Refund Claim Eligibility (>BDT 50,000 or 6-month carry-forward check)
- **Part 12:** Statutory Declaration & Signatory Block

### Task 4.3: Add 16-Column Perpetual Mushak 6.1/6.2 & Mushak 6.10 (>BDT 2,00,000) (`REM-P2-02`, `REM-P2-05`)
1. In `server/src/reports/registers.ts`, enrich `VatRegisterLineDto` with `openingQty`, `openingValuePoisha`, `receivedOrProducedQty`, `receivedOrProducedValuePoisha`, `closingQty`, `closingValuePoisha` derived from `inventory_movements` up to each document date.
2. Add `getMushak610Report(database, companyId, input)` in `server/src/reports/registers.ts` querying `purchase_documents` (Sub-Form Ka) and `sales_documents` (Sub-Form Kha) where `status = 'POSTED'` and `subtotal_poisha > 20000000` (BDT 2,00,000), flagging any row where `party.bin IS NULL` with `missingBinWarning: true`.
3. Expose `GET /companies/:companyId/reports/mushak-6-10` in `server/src/routes/reports.ts` and render the tab in `src/pages/reports/ReportsPage.tsx`.

---

## 3. SUBAGENT 4 VERIFICATION COMMANDS
```bash
npm run typecheck
npx vitest run tests/design-system-purity.test.ts
```
