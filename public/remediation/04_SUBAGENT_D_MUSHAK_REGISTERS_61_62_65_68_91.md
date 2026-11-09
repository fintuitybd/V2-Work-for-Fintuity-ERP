# SUBAGENT D EXECUTION PROMPT — STATUTORY MUSHAK REGISTERS (9.1, 6.1, 6.2, 6.5, 6.8, 6.10) & SUPPLEMENTARY DUTY
**Assigned Remediation Items:** `REM-P2-01`, `REM-P2-02`, `REM-P2-03`, `REM-P2-04`, `REM-P2-05`, `REM-P2-06`  
**Target Models:** Gemini 3.8 Flash / DeepSeek v4.1 Flash  
**Exclusive Migration Numbers:** `0023_mushak_65_68_and_sales_sd`  

---

## COPY-PASTE PROMPT FOR SUBAGENT D

```markdown
You are Subagent D working on the Fintuity Accounting Suite (`ledgervault`) repository.
Follow every instruction in this prompt literally.

### CRITICAL GUARDRAILS (READ FIRST — DO NOT VIOLATE)
1. **Monetary Precision:** All VAT, SD (Supplementary Duty), and base amounts MUST be stored and computed in `bigint` poisha (`100n = 1.00 BDT`).
2. **Statutory NBR VAT + SD Formula (VAT & SD Act 2012 s.15 & s.6):**
   When an item has both Supplementary Duty (`sdRateBps`) and VAT (`vatRateBps`):
   - `sdPoisha = roundHalfUp(lineBasePoisha * BigInt(sdRateBps), 10000n)`
   - **CRITICAL:** In Bangladesh VAT law, Output VAT is calculated on `(Assessable Base Value + Supplementary Duty)`:
     `vatBasePoisha = lineBasePoisha + sdPoisha`
     `vatPoisha = roundHalfUp(vatBasePoisha * BigInt(vatRateBps), 10000n)`
   - Do NOT calculate VAT on `lineBasePoisha` alone when `sdPoisha > 0n`!
3. **File Boundary:** Only edit `server/migrations/0023_*`, `server/src/sales/salesService.ts`, `server/src/sales/tax.ts`, `server/src/purchases/purchaseService.ts`, `server/src/inventory/inventoryService.ts`, `server/src/reports/registers.ts`, `server/src/reports/types.ts`, and `src/pages/reports/*`.

---

### TASK 1 (REM-P2-03, REM-P2-04, REM-P2-06): CREATE MIGRATION `0023_mushak_65_68_and_sales_sd.up.sql` & `.down.sql`

#### 1.1 Create `server/migrations/0023_mushak_65_68_and_sales_sd.up.sql`
```sql
-- 1. Add Supplementary Duty (SD) and 8-digit HS Code to sales_documents and sales_document_lines
ALTER TABLE sales_documents
  ADD COLUMN IF NOT EXISTS sd_poisha bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS vehicle_no text;

ALTER TABLE sales_document_lines
  ADD COLUMN IF NOT EXISTS hs_code text,
  ADD COLUMN IF NOT EXISTS sd_rate_bps integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sd_poisha bigint NOT NULL DEFAULT 0;

ALTER TABLE sales_documents DROP CONSTRAINT IF EXISTS sales_documents_totals_match;
ALTER TABLE sales_documents ADD CONSTRAINT sales_documents_totals_match CHECK (
  gross_poisha = subtotal_poisha + sd_poisha + vat_poisha
);

-- 2. Add DEBIT_NOTE (Mushak 6.8) to purchase_documents doc_type and mushak_68_number
ALTER TABLE purchase_documents
  ADD COLUMN IF NOT EXISTS mushak_68_number text,
  ADD COLUMN IF NOT EXISTS original_bill_id uuid;

ALTER TABLE purchase_documents DROP CONSTRAINT IF EXISTS purchase_documents_doc_type_check;
ALTER TABLE purchase_documents ADD CONSTRAINT purchase_documents_doc_type_check CHECK (
  doc_type IN ('PURCHASE_BILL', 'EXPENSE_VOUCHER', 'DEBIT_NOTE')
);

ALTER TABLE purchase_documents DROP CONSTRAINT IF EXISTS purchase_documents_original_bill_fk;
ALTER TABLE purchase_documents ADD CONSTRAINT purchase_documents_original_bill_fk
  FOREIGN KEY (company_id, original_bill_id) REFERENCES purchase_documents (company_id, id) ON DELETE RESTRICT;

-- 3. Add Mushak 6.8 sequence type to document_sequences and number_sequences
ALTER TABLE document_sequences DROP CONSTRAINT IF EXISTS doc_seq_type_check;
ALTER TABLE document_sequences ADD CONSTRAINT doc_seq_type_check CHECK (
  doc_type IN (
    'MUSHAK_6_3', 'MUSHAK_6_5', 'MUSHAK_6_6', 'MUSHAK_6_7', 'MUSHAK_6_8',
    'MUSHAK_4_3', 'CHALLAN', 'TDS_CERTIFICATE'
  )
);

-- 4. Add Mushak 6.5 metadata to stock_movements for Inter-Warehouse Transfers
ALTER TABLE stock_movements
  ADD COLUMN IF NOT EXISTS mushak_65_number text,
  ADD COLUMN IF NOT EXISTS vehicle_no text,
  ADD COLUMN IF NOT EXISTS destination_warehouse_id uuid;
```

#### 1.2 Create `server/migrations/0023_mushak_65_68_and_sales_sd.down.sql`
Reverse the constraints and drop the added columns cleanly.

---

### TASK 2 (REM-P2-01): RE-ARCHITECT MUSHAK 9.1 RETURN (`server/src/reports/registers.ts`) TO OFFICIAL NBR 12-PART STRUCTURE

In `server/src/reports/registers.ts` (`getVatReturnDraft`):
1. Ensure **zero Income Tax (TDS)** liabilities appear anywhere in Mushak 9.1 (Mushak 9.1 is strictly for VAT and Supplementary Duty under VAT & SD Act 2012 Rule 47; TDS belongs exclusively to Section 177 Withholding Return).
2. Structure `VatReturnDraftDto` to include all **12 official NBR Parts** (`Part 1` Taxpayer Info, `Part 2` Return Submission Data, `Part 3` Supply / Output Tax Notes 1–9 with SD & VAT columns, `Part 4` Purchase / Input Tax Credit Notes 10–23 distinguishing local vs import and rebatable vs non-rebatable, `Part 5` Increasing Adjustments Notes 24–27 including Note 24 Supplier VDS Withheld, Note 26 Debit Notes Mushak 6.8, and Note 27 Rule 21 Abnormal Wastage Clawback, `Part 6` Decreasing Adjustments Notes 28–33 including Note 29 Customer VDS Received Mushak 6.6 and Note 31 Credit Notes Mushak 6.7, `Part 7` Net Tax Calculation Notes 34–51, `Part 8` Account Current Adjustment Notes 52–57, `Part 9` Treasury Deposit Schedule Note 58–64 linked to `treasury_challans` with economic code `1/1133/...` or `1/1141/0010/0311`, `Part 10` Closing Balance Notes 65–66 reconciled to Account `1140`, `Part 11` Refund Claim, and `Part 12` Declaration) plus **Sub-forms (Ka, Kha, Ga, Gha, Uma, Cha, Chha)**.

---

### TASK 3 (REM-P2-02): 16-COLUMN PERPETUAL INVENTORY BOOKS FOR MUSHAK 6.1 & MUSHAK 6.2

In `server/src/reports/registers.ts` (`getVatRegisterReport`):
Add a perpetual stock-running mode (`registerMode: 'DOCUMENT_SUMMARY' | 'PERPETUAL_16_COL'`) that queries `stock_movements` joined with `items`, `parties`, `purchase_documents`, and `sales_documents` ordered chronologically (`movement_date ASC, created_at ASC`) to compute:
- Columns 1–2: SL No & Date
- Columns 3–4: Opening Balance Stock (Quantity & Value in BDT)
- Columns 5–6: Challan / Bill of Entry No & Date
- Columns 7–9: Counterparty (Supplier/Buyer) Name, Address & 13-digit BIN / NID
- Columns 10–11: Description of Goods & Quantity Received / Issued
- Columns 12–14: Assessable Value (Excl. SD & VAT), Supplementary Duty (SD), and VAT Amount
- Columns 15–16: Closing Balance Stock (Quantity & Value in BDT)

---

### TASK 4 (REM-P2-03, REM-P2-04, REM-P2-05): MUSHAK 6.5, MUSHAK 6.8 & MUSHAK 6.10

1. **Mushak 6.5 (Inter-Branch / Central Depot Transfer Challan):**
   - In `server/src/inventory/inventoryService.ts` (`postStockMovement` when `movementType === 'TRANSFER'`), allocate a gap-free `MUSHAK_6_5` serial from `document_sequences`, store `mushak_65_number` and `vehicle_no` on `stock_movements`, and return the Mushak 6.5 print payload.
2. **Mushak 6.8 (Supplier Debit Note / Purchase Return):**
   - In `server/src/purchases/purchaseService.ts`, support `docType === 'DEBIT_NOTE'` referencing `originalBillId`, allocating a `MUSHAK_6_8` serial, reversing the corresponding AP and Input VAT (`1140`), and feeding Mushak 9.1 Part 5 Note 26 (Increasing Adjustment).
3. **Mushak 6.10 (Transactions > BDT 2,00,000 Report):**
   - In `server/src/reports/registers.ts`, add `getMushak610Report(db, companyId, scopeInput)` returning all posted purchase and sales invoices where `subtotal_poisha > 20_000_000n` (`> BDT 2,00,000`) per Rule 42 of VAT Rules 2016.

---

### VERIFICATION COMMANDS FOR SUBAGENT D
Run:
1. `npm run typecheck`
2. `npm run lint`
3. `npx vitest run server/tests/unit/salesTax.test.ts server/tests/unit/reports.test.ts`
```
