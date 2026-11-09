# SUBAGENT C EXECUTION PROMPT — MUSHAK 6.6 3-DAY RULE, CUSTOMER TDS/VDS ON RECEIPTS & SUBLEDGER OPENING BALANCES
**Assigned Remediation Items:** `REM-P0-04`, `REM-P1-02`, `REM-P1-03`  
**Target Models:** Gemini 3.8 Flash / DeepSeek v4.1 Flash  
**Exclusive Migration Numbers:** `0020_mushak66_three_day_issuance`, `0021_sales_receipt_withholding`  

---

## COPY-PASTE PROMPT FOR SUBAGENT C

```markdown
You are Subagent C working on the Fintuity Accounting Suite (`ledgervault`) repository.
Follow every instruction in this prompt literally.

### CRITICAL GUARDRAILS (READ FIRST — DO NOT VIOLATE)
1. **Correct Treasury Service Path:** The treasury service is located at `server/src/treasury/treasuryService.ts` (NOT `certificateService.ts`).
2. **PostgreSQL Triggers on `treasury_certificates` (`0008_treasury_certificates.up.sql`):**
   - `treasury_certificates` has BOTH a check constraint `treasury_certificates_issued_source` AND a `BEFORE UPDATE OR DELETE` trigger `protect_treasury_certificate()`.
   - When you allow issuing a Mushak 6.6 certificate within 3 working days of supplier payment (before the monthly Treasury Challan is deposited), `challan_id` starts as `NULL`. When the Treasury Challan is later deposited, `treasuryService.ts` must update `challan_id` on the certificate—so `protect_treasury_certificate()` MUST be updated in migration `0020` to permit setting `challan_id` from `NULL` to a non-null UUID!
3. **PostgreSQL Constraint & Trigger on `sales_receipts` (`0006` & `0008`):**
   - `0006_sales_receivables.up.sql:351` defines `CONSTRAINT sales_receipts_allocated_match CHECK (allocated_poisha = amount_poisha + write_off_poisha)`.
   - `0008_treasury_certificates.up.sql:594` defines `protect_sales_receipt_row()`.
   - When adding `tds_deducted_poisha` and `vds_deducted_poisha` to `sales_receipts` in migration `0021`, you MUST update `sales_receipts_allocated_match` to `CHECK (allocated_poisha = amount_poisha + write_off_poisha + tds_deducted_poisha + vds_deducted_poisha)` and update `protect_sales_receipt_row()`!
4. **Subledger Opening Balances (`party_opening_items`):**
   - Do NOT insert fake `sales_documents` or `purchase_documents` during opening balance posting!
   - Instead, use the existing `party_opening_items` table (`0005_master_data_inventory.up.sql:98`), which `receivablesService.ts` and `payablesService.ts` already query!

---

### TASK 1 (REM-P0-04): FIX MUSHAK 6.6 3-WORKING-DAY ISSUANCE CONSTRAINT & TRIGGER

#### 1.1 Create `server/migrations/0020_mushak66_three_day_issuance.up.sql`
```sql
-- Allow issuing Form Mushak 6.6 within 3 working days of payment (VAT Act 2012 s.49(3), Rule 40(1)(cha))
-- even before the monthly batch Treasury Challan deposit occurs.

ALTER TABLE treasury_certificates DROP CONSTRAINT IF EXISTS treasury_certificates_issued_source;
ALTER TABLE treasury_certificates ADD CONSTRAINT treasury_certificates_issued_source CHECK (
  direction <> 'ISSUED'
  OR (original_document_id IS NOT NULL AND payment_id IS NOT NULL)
);

CREATE OR REPLACE FUNCTION protect_treasury_certificate()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'treasury certificates cannot be deleted' USING ERRCODE = '55000';
  END IF;
  IF OLD.status = 'CANCELLED' THEN
    RAISE EXCEPTION 'a cancelled treasury certificate is immutable' USING ERRCODE = '55000';
  END IF;

  -- Permit linking challan_id (when liability is deposited) or clearing challan_id (when challan is reversed)
  -- on an active DRAFT certificate while keeping all financial amounts immutable.
  IF OLD.status = 'DRAFT' AND NEW.status = 'DRAFT' THEN
    IF NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.certificate_type IS DISTINCT FROM OLD.certificate_type
       OR NEW.certificate_number IS DISTINCT FROM OLD.certificate_number
       OR NEW.direction IS DISTINCT FROM OLD.direction
       OR NEW.party_id IS DISTINCT FROM OLD.party_id
       OR NEW.original_document_id IS DISTINCT FROM OLD.original_document_id
       OR NEW.payment_id IS DISTINCT FROM OLD.payment_id
       OR NEW.liability_id IS DISTINCT FROM OLD.liability_id
       OR NEW.certificate_date IS DISTINCT FROM OLD.certificate_date
       OR NEW.base_poisha IS DISTINCT FROM OLD.base_poisha
       OR NEW.tax_poisha IS DISTINCT FROM OLD.tax_poisha
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
    THEN
      RAISE EXCEPTION 'treasury certificate financial fields are immutable' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status <> 'CANCELLED' THEN
    RAISE EXCEPTION 'a draft treasury certificate may only transition to CANCELLED'
      USING ERRCODE = '55000';
  END IF;
  IF NEW.company_id IS DISTINCT FROM OLD.company_id
     OR NEW.certificate_type IS DISTINCT FROM OLD.certificate_type
     OR NEW.certificate_number IS DISTINCT FROM OLD.certificate_number
     OR NEW.direction IS DISTINCT FROM OLD.direction
     OR NEW.party_id IS DISTINCT FROM OLD.party_id
     OR NEW.original_document_id IS DISTINCT FROM OLD.original_document_id
     OR NEW.payment_id IS DISTINCT FROM OLD.payment_id
     OR NEW.liability_id IS DISTINCT FROM OLD.liability_id
     OR NEW.challan_id IS DISTINCT FROM OLD.challan_id
     OR NEW.certificate_date IS DISTINCT FROM OLD.certificate_date
     OR NEW.base_poisha IS DISTINCT FROM OLD.base_poisha
     OR NEW.tax_poisha IS DISTINCT FROM OLD.tax_poisha
     OR NEW.evidence_reference IS DISTINCT FROM OLD.evidence_reference
     OR NEW.reissued_from_id IS DISTINCT FROM OLD.reissued_from_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
  THEN
    RAISE EXCEPTION 'treasury certificate financial fields are immutable'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
```

#### 1.2 Create `server/migrations/0020_mushak66_three_day_issuance.down.sql`
Restore the previous `treasury_certificates_issued_source` constraint and `protect_treasury_certificate()` function.

#### 1.3 Update `server/src/treasury/treasuryService.ts`
1. In `createCertificate` / `issueCertificate`: allow `liability.status IN ('PENDING', 'DEPOSITED')` when `liability.tax_type === 'VDS'` (so Mushak 6.6 can be issued immediately after payment within the mandatory 3 working days), setting `challan_id = liability.challan_id` (which is `NULL` while `PENDING`).
2. In `createTreasuryChallan`: when updating `purchase_withholding_liabilities` to `status = 'DEPOSITED', challan_id = $3`, also run:
   ```sql
   UPDATE treasury_certificates
      SET challan_id = $3
    WHERE company_id = $1 AND liability_id = ANY($2::uuid[]) AND status = 'DRAFT'
   ```
3. In `reverseTreasuryChallan`: clear `challan_id = NULL` on any `DRAFT` `treasury_certificates` linked to the reversed challan before clearing `challan_id` on `purchase_withholding_liabilities`.

---

### TASK 2 (REM-P1-02): CUSTOMER WITHHOLDING (TDS & VDS) ON SALES RECEIPTS

#### 2.1 Create `server/migrations/0021_sales_receipt_withholding.up.sql` & `.down.sql`
In `0021_sales_receipt_withholding.up.sql`:
```sql
ALTER TABLE sales_receipts
  ADD COLUMN IF NOT EXISTS tds_deducted_poisha bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS vds_deducted_poisha bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tds_certificate_no text,
  ADD COLUMN IF NOT EXISTS vds_certificate_no text;

ALTER TABLE sales_receipts DROP CONSTRAINT IF EXISTS sales_receipts_amounts;
ALTER TABLE sales_receipts ADD CONSTRAINT sales_receipts_amounts CHECK (
  amount_poisha >= 0
  AND write_off_poisha >= 0
  AND tds_deducted_poisha >= 0
  AND vds_deducted_poisha >= 0
  AND allocated_poisha > 0
);

ALTER TABLE sales_receipts DROP CONSTRAINT IF EXISTS sales_receipts_allocated_match;
ALTER TABLE sales_receipts ADD CONSTRAINT sales_receipts_allocated_match CHECK (
  allocated_poisha = amount_poisha + write_off_poisha + tds_deducted_poisha + vds_deducted_poisha
);

CREATE OR REPLACE FUNCTION protect_sales_receipt_row()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'sales receipts cannot be deleted' USING ERRCODE = '55000';
  END IF;
  IF OLD.status = 'REVERSED' THEN
    RAISE EXCEPTION 'a reversed sales receipt is immutable' USING ERRCODE = '55000';
  END IF;
  IF OLD.status = 'POSTED' THEN
    IF NEW.status <> 'REVERSED' THEN
      RAISE EXCEPTION 'a posted sales receipt may only transition to REVERSED' USING ERRCODE = '55000';
    END IF;
    IF NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
       OR NEW.receipt_number IS DISTINCT FROM OLD.receipt_number
       OR NEW.receipt_date IS DISTINCT FROM OLD.receipt_date
       OR NEW.party_id IS DISTINCT FROM OLD.party_id
       OR NEW.bank_account_id IS DISTINCT FROM OLD.bank_account_id
       OR NEW.amount_poisha IS DISTINCT FROM OLD.amount_poisha
       OR NEW.write_off_poisha IS DISTINCT FROM OLD.write_off_poisha
       OR NEW.tds_deducted_poisha IS DISTINCT FROM OLD.tds_deducted_poisha
       OR NEW.vds_deducted_poisha IS DISTINCT FROM OLD.vds_deducted_poisha
       OR NEW.tds_certificate_no IS DISTINCT FROM OLD.tds_certificate_no
       OR NEW.vds_certificate_no IS DISTINCT FROM OLD.vds_certificate_no
       OR NEW.reference IS DISTINCT FROM OLD.reference
       OR NEW.attachment_reference IS DISTINCT FROM OLD.attachment_reference
       OR NEW.narration_en IS DISTINCT FROM OLD.narration_en
       OR NEW.narration_bn IS DISTINCT FROM OLD.narration_bn
       OR NEW.journal_id IS DISTINCT FROM OLD.journal_id
       OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
    THEN
      RAISE EXCEPTION 'posted sales receipt fields are immutable' USING ERRCODE = '55000';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
```

#### 2.2 Update `server/src/sales/receivablesService.ts`, `src/sales/api.ts`, and `src/pages/sales/ReceiptsPanel.tsx`
1. Accept optional `tdsDeductedBdt`, `vdsDeductedBdt`, `tdsCertificateNo`, `vdsCertificateNo` in `CreateSalesReceiptInput`.
2. Verify `allocatedPoisha === amountPoisha + writeOffPoisha + tdsDeductedPoisha + vdsDeductedPoisha`.
3. In the receipt journal:
   - **DR** Bank/MFS GL Account (`bank.gl_account_id`): `amountPoisha` (if `> 0n`)
   - **DR** Advance Income Tax Asset (`code = '1150'`, or fallback to approved asset account): `tdsDeductedPoisha` (if `> 0n`)
   - **DR** VDS Receivable / VAT Current Account (`code IN ('1145', '1140')`): `vdsDeductedPoisha` (if `> 0n`)
   - **DR** Write-Off Expense Account: `writeOffPoisha` (if `> 0n`)
   - **CR** Accounts Receivable Control Account (`1210`): `allocatedPoisha`
4. If `vdsDeductedPoisha > 0n` and `vdsCertificateNo` is provided, also insert a `RECEIVED` VDS record into `treasury_certificates` so it automatically flows into Mushak 9.1 Part 6 Note 32 (Decreasing Adjustment)!
5. Add the Customer TDS Deducted (BDT), Customer VDS Withheld (BDT), and Mushak 6.6 Certificate No inputs to `src/pages/sales/ReceiptsPanel.tsx`.

---

### TASK 3 (REM-P1-03): SUBLEDGER OPENING BALANCE SEEDING (`server/src/company/openingBalanceService.ts`)

In `server/src/company/openingBalanceService.ts` inside `postOpeningBalanceBatch`:
1. After posting the opening balance journal, inspect the batch lines joined with `accounts` (`control_subledger`).
2. For any line where `account.control_subledger === 'AR'` (Debit > 0) or `account.control_subledger === 'AP'` (Credit > 0) and `line.party_reference` matches an active party code or ID in `parties`:
   - Insert an `OPEN` record into `party_opening_items` (`document_type = 'SALES_INVOICE'` for AR, `'PURCHASE_BILL'` for AP, `document_no = 'OB-' || batch.batch_code || '-' || line.line_no`, `due_date = batch.opening_date`, `amount_poisha = debit_poisha + credit_poisha`, `base_poisha = debit_poisha + credit_poisha`, `memo = line.memo`) using `ON CONFLICT (company_id, document_type, document_no) DO NOTHING`.
3. In `reverseOpeningBalanceBatch`: mark any `party_opening_items` with `document_no LIKE 'OB-' || batch.batch_code || '-%'` and `status = 'OPEN'` as `status = 'CANCELLED'`.

---

### VERIFICATION COMMANDS FOR SUBAGENT C
Run:
1. `npm run typecheck`
2. `npm run lint`
3. `npx vitest run server/tests/unit/migrations.test.ts server/tests/unit/companySetup.test.ts`
```
