-- Rollback Phase 27: Enterprise Workflows Completion

DROP TABLE IF EXISTS wppf_allocations CASCADE;
ALTER TABLE payroll_runs DROP COLUMN IF EXISTS total_gratuity_poisha;
ALTER TABLE payroll_run_lines DROP COLUMN IF EXISTS gratuity_accrued_poisha;

ALTER TABLE fiscal_years
  DROP COLUMN IF EXISTS closed_by,
  DROP COLUMN IF EXISTS closed_at,
  DROP COLUMN IF EXISTS closing_journal_id;

ALTER TABLE cheque_instruments
  DROP COLUMN IF EXISTS settlement_payment_id,
  DROP COLUMN IF EXISTS settlement_receipt_id,
  DROP COLUMN IF EXISTS target_document_id;

ALTER TABLE inventory_branch_transfers
  DROP COLUMN IF EXISTS lines_json,
  DROP COLUMN IF EXISTS journal_id,
  DROP COLUMN IF EXISTS command_id;

ALTER TABLE stock_movements
  DROP COLUMN IF EXISTS expiry_date,
  DROP COLUMN IF EXISTS batch_no;

CREATE OR REPLACE VIEW purchase_ap_open_items AS
SELECT d.company_id,
       d.id AS document_id,
       d.doc_type,
       d.document_no,
       d.supplier_invoice_no,
       d.party_id,
       d.doc_date,
       d.due_date,
       d.gross_poisha,
       COALESCE(a.allocated_poisha, 0)::bigint AS allocated_poisha,
       (d.gross_poisha - COALESCE(a.allocated_poisha, 0))::bigint AS outstanding_poisha
  FROM purchase_documents d
  LEFT JOIN (
    SELECT al.company_id, al.document_id, sum(al.amount_poisha) AS allocated_poisha
      FROM purchase_payment_allocations al
      JOIN purchase_payments p ON p.company_id = al.company_id AND p.id = al.payment_id
     WHERE p.status = 'POSTED'
     GROUP BY al.company_id, al.document_id
  ) a ON a.company_id = d.company_id AND a.document_id = d.id
 WHERE d.status = 'POSTED';

ALTER TABLE purchase_documents
  DROP COLUMN IF EXISTS paid_amount_poisha,
  DROP COLUMN IF EXISTS at_import_poisha,
  DROP COLUMN IF EXISTS ait_import_poisha,
  DROP COLUMN IF EXISTS import_vat_poisha,
  DROP COLUMN IF EXISTS sd_poisha,
  DROP COLUMN IF EXISTS rd_poisha,
  DROP COLUMN IF EXISTS cd_poisha,
  DROP COLUMN IF EXISTS assessable_value_poisha,
  DROP COLUMN IF EXISTS boe_date,
  DROP COLUMN IF EXISTS boe_number,
  DROP COLUMN IF EXISTS custom_house_code,
  DROP COLUMN IF EXISTS grn_id,
  DROP COLUMN IF EXISTS po_id,
  DROP COLUMN IF EXISTS debit_reason,
  DROP COLUMN IF EXISTS mushak_68_number,
  DROP COLUMN IF EXISTS original_document_id;

DROP TABLE IF EXISTS goods_received_note_lines CASCADE;
DROP TABLE IF EXISTS goods_received_notes CASCADE;
DROP TABLE IF EXISTS purchase_order_lines CASCADE;
DROP TABLE IF EXISTS purchase_orders CASCADE;

CREATE OR REPLACE VIEW sales_ar_open_items AS
SELECT d.company_id,
       d.id AS document_id,
       d.doc_type,
       d.document_no,
       d.statutory_serial,
       d.party_id,
       d.doc_date,
       d.due_date,
       d.gross_poisha,
       COALESCE(a.allocated_poisha, 0)::bigint AS allocated_poisha,
       COALESCE(a.write_off_poisha, 0)::bigint AS write_off_poisha,
       COALESCE(c.credited_poisha, 0)::bigint AS credited_poisha,
       (d.gross_poisha - COALESCE(a.allocated_poisha, 0) - COALESCE(a.write_off_poisha, 0)
        - COALESCE(c.credited_poisha, 0))::bigint AS outstanding_poisha
  FROM sales_documents d
  LEFT JOIN (
    SELECT al.company_id, al.document_id,
           sum(al.amount_poisha) AS allocated_poisha,
           sum(al.write_off_poisha) AS write_off_poisha
      FROM sales_receipt_allocations al
      JOIN sales_receipts r ON r.company_id = al.company_id AND r.id = al.receipt_id
     WHERE r.status = 'POSTED'
     GROUP BY al.company_id, al.document_id
  ) a ON a.company_id = d.company_id AND a.document_id = d.id
  LEFT JOIN (
    SELECT company_id, original_document_id, sum(gross_poisha) AS credited_poisha
      FROM sales_documents
     WHERE doc_type = 'CREDIT_NOTE' AND status = 'POSTED'
     GROUP BY company_id, original_document_id
  ) c ON c.company_id = d.company_id AND c.original_document_id = d.id
 WHERE d.doc_type = 'SALES_INVOICE' AND d.status = 'POSTED';

DROP TABLE IF EXISTS customer_advance_allocations CASCADE;
DROP TABLE IF EXISTS customer_advances CASCADE;

ALTER TABLE sales_documents
  DROP COLUMN IF EXISTS paid_amount_poisha,
  DROP COLUMN IF EXISTS credit_limit_override_reason,
  DROP COLUMN IF EXISTS credit_limit_override,
  DROP COLUMN IF EXISTS converted_to_invoice_id;

DROP TABLE IF EXISTS account_budgets CASCADE;
ALTER TABLE journal_lines DROP COLUMN IF EXISTS cost_center_id;
DROP TABLE IF EXISTS cost_centers CASCADE;
