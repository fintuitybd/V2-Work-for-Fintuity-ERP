# ANTIGRAVITY SUBAGENT 3 — MUSHAK 6.6 DECOUPLING, CUSTOMER AIT/VDS RECEIPTS & OPENING BALANCES
**Target Model:** `Gemini 3.8 Flash` / `DeepSeek v4.1 Flash` on Antigravity  
**Assigned Tasks:** `REM-P0-04` (Mushak 6.6 3-Day Issuance Decoupling), `REM-P1-02` (Customer AIT/VDS Withholding on Sales Receipts), `REM-P1-03` (AR/AP Subledger Seeding in Opening Balances)  
**Exclusive Migrations Owned:** `0020_mushak_6_6_decoupling.up.sql` / `.down.sql` and `0021_sales_receipt_ait_vds.up.sql` / `.down.sql`

---

## 1. COPY-PASTE SYSTEM PROMPT FOR ANTIGRAVITY SUBAGENT 3

```markdown
### ROLE & FLASH MODEL EXECUTION GUARDRAILS
You are Subagent 3 working on Fintuity Accounting Suite. You own `REM-P0-04` (Mushak 6.6 3-Day Issuance), `REM-P1-02` (Customer TDS/VDS on Sales Receipts), and `REM-P1-03` (AR/AP Opening Balance Subledger Seeding).

### STRICT FILE OWNERSHIP BOUNDARIES (DO NOT VIOLATE)
- **FILES YOU MAY CREATE OR EDIT:**
  1. `server/migrations/0020_mushak_6_6_decoupling.up.sql` and `server/migrations/0020_mushak_6_6_decoupling.down.sql`
  2. `server/migrations/0021_sales_receipt_ait_vds.up.sql` and `server/migrations/0021_sales_receipt_ait_vds.down.sql`
  3. `server/src/treasury/treasuryService.ts`
  4. `server/src/routes/treasury.ts`
  5. `server/src/sales/receivablesService.ts`
  6. `server/src/routes/sales.ts`
  7. `server/src/company/openingBalanceService.ts`
  8. `src/pages/treasury/TreasuryPage.tsx`
- **DO NOT TOUCH ANY OTHER FILES.**

### CRITICAL ANTI-HALLUCINATION RULES FOR GEMINI 3.8 FLASH
1. **Treasury Certificate Trigger Trap (`0008_treasury_certificates.up.sql:367`):**
   - There is NO `certificateService.ts`; the file is `server/src/treasury/treasuryService.ts`.
   - In `0008_treasury_certificates.up.sql`, `challan_id` is `NOT NULL`, constraint `treasury_certificates_issued_source` requires `challan_id IS NOT NULL`, AND trigger function `protect_treasury_certificate()` blocks updating `challan_id` once a certificate is created.
   - Your migration `0020` MUST update BOTH the check constraint AND `protect_treasury_certificate()` so that when the Treasury Challan is deposited later, `challan_id` can be linked from `NULL` to `NOT NULL`.
2. **Sales Receipt Check Constraint Trap (`0006_sales_receivables.up.sql:351`):**
   - `sales_receipts` has `CONSTRAINT sales_receipts_allocated_match CHECK (allocated_poisha = amount_poisha + write_off_poisha)` and trigger `protect_sales_receipt_row()`.
   - Your migration `0021` MUST replace `sales_receipts_allocated_match` with `CHECK (allocated_poisha = amount_poisha + write_off_poisha + tds_deducted_poisha + vds_deducted_poisha)` and update `protect_sales_receipt_row()`.
3. **Opening Balances Table (`0005_master_data_inventory.up.sql:98`):**
   - Never insert fake rows into `sales_documents`. Insert party opening balances into `party_opening_items` (`0005_master_data_inventory.up.sql:98`), which `receivablesService.ts` and `payablesService.ts` already query!
```

---

## 2. STEP-BY-STEP IMPLEMENTATION BLUEPRINT

### Task 3.1: Migration `0020_mushak_6_6_decoupling.up.sql` & `treasuryService.ts` (`REM-P0-04`)
Create `server/migrations/0020_mushak_6_6_decoupling.up.sql`:
```sql
ALTER TABLE treasury_certificates
  ALTER COLUMN challan_id DROP NOT NULL;

ALTER TABLE treasury_certificates
  DROP CONSTRAINT IF EXISTS treasury_certificates_issued_source;

ALTER TABLE treasury_certificates
  ADD CONSTRAINT treasury_certificates_issued_source CHECK (
    (direction = 'ISSUED' AND liability_id IS NOT NULL)
    OR (direction = 'RECEIVED')
  );

CREATE OR REPLACE FUNCTION protect_treasury_certificate()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Treasury certificates cannot be deleted; cancel and reissue with a reason';
  END IF;

  IF OLD.status = 'CANCELLED' THEN
    RAISE EXCEPTION 'Cancelled treasury certificates are immutable';
  END IF;

  IF OLD.company_id <> NEW.company_id
    OR OLD.certificate_type <> NEW.certificate_type
    OR OLD.certificate_number <> NEW.certificate_number
    OR OLD.direction <> NEW.direction
    OR OLD.party_id <> NEW.party_id
    OR OLD.original_document_id IS DISTINCT FROM NEW.original_document_id
    OR OLD.payment_id IS DISTINCT FROM NEW.payment_id
    OR OLD.liability_id IS DISTINCT FROM NEW.liability_id
    OR (OLD.challan_id IS NOT NULL AND OLD.challan_id IS DISTINCT FROM NEW.challan_id)
    OR OLD.certificate_date <> NEW.certificate_date
    OR OLD.base_poisha <> NEW.base_poisha
    OR OLD.tax_poisha <> NEW.tax_poisha
    OR OLD.created_by <> NEW.created_by
  THEN
    RAISE EXCEPTION 'Treasury certificate financial and source fields are immutable';
  END IF;

  IF NEW.status = 'CANCELLED' AND (NEW.cancellation_reason IS NULL OR length(btrim(NEW.cancellation_reason)) = 0) THEN
    RAISE EXCEPTION 'Cancelling a treasury certificate requires a reason';
  END IF;

  RETURN NEW;
END;
$$;
```
In `server/src/treasury/treasuryService.ts`:
- Allow `createTreasuryCertificate` to issue a VDS/TDS certificate directly from a `PENDING` or `DEPOSITED` liability (`liabilityId`), even when `challanId` is `NULL`.
- In `createTreasuryChallan`, when a challan is posted for liabilities that already have an issued certificate with `challan_id IS NULL`, automatically execute `UPDATE treasury_certificates SET challan_id = $1 WHERE company_id = $2 AND liability_id = ANY($3::uuid[]) AND challan_id IS NULL`.

### Task 3.2: Migration `0021_sales_receipt_ait_vds.up.sql` & `receivablesService.ts` (`REM-P1-02`)
Create `server/migrations/0021_sales_receipt_ait_vds.up.sql`:
```sql
ALTER TABLE sales_receipts
  ADD COLUMN IF NOT EXISTS tds_deducted_poisha bigint NOT NULL DEFAULT 0 CHECK (tds_deducted_poisha >= 0),
  ADD COLUMN IF NOT EXISTS vds_deducted_poisha bigint NOT NULL DEFAULT 0 CHECK (vds_deducted_poisha >= 0),
  ADD COLUMN IF NOT EXISTS ait_certificate_no text NULL,
  ADD COLUMN IF NOT EXISTS ait_certificate_date date NULL;

ALTER TABLE sales_receipts
  DROP CONSTRAINT IF EXISTS sales_receipts_allocated_match;

ALTER TABLE sales_receipts
  ADD CONSTRAINT sales_receipts_allocated_match CHECK (
    allocated_poisha = amount_poisha + write_off_poisha + tds_deducted_poisha + vds_deducted_poisha
  );
```
In `server/src/sales/receivablesService.ts` (`createSalesReceipt`):
- Accept optional `tdsDeductedBdt`, `vdsDeductedBdt`, `aitCertificateNo`, `aitCertificateDate`.
- Verify `allocatedPoisha === amountPoisha + writeOffPoisha + tdsDeductedPoisha + vdsDeductedPoisha`.
- When posting the receipt journal:
  - Dr Bank/Cash (`amountPoisha`)
  - Dr Advance Income Tax `1145` (`tdsDeductedPoisha`, if $> 0$)
  - Dr Output VAT / VDS Adjustment `2120` (`vdsDeductedPoisha`, if $> 0$)
  - Dr Bad Debt / Write-Off (`writeOffPoisha`, if $> 0$)
  - Cr Accounts Receivable `1110` (`allocatedPoisha`).

### Task 3.3: Seed `party_opening_items` in `openingBalanceService.ts` (`REM-P1-03`)
In `server/src/company/openingBalanceService.ts` inside `postOpeningBalanceBatch` (right after `postJournalWithinTransaction` at line 1037):
- Loop through `validated.lines` where `line.scheduleType === 'PARTY'` and `line.schedule?.reference`:
  - Look up the party in `parties` by `(company_id, code = line.schedule.reference)` or `(company_id, id)`.
  - If found, determine `direction = BigInt(line.debitPoisha) > 0n ? 'RECEIVABLE' : 'PAYABLE'` and `amountPoisha = BigInt(line.debitPoisha) > 0n ? BigInt(line.debitPoisha) : BigInt(line.creditPoisha)`.
  - Insert into `party_opening_items` (`company_id, party_id, direction, document_date, due_date, reference, description_en, amount_poisha, created_by`) using `ON CONFLICT (company_id, party_id, direction, reference) DO NOTHING`.

---

## 3. SUBAGENT 3 VERIFICATION COMMANDS
```bash
npm run typecheck
npm --prefix server test -- tests/unit/
```
