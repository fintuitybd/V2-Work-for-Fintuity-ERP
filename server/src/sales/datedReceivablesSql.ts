// The company and valuation date are bound parameters $1 and $2.
export const datedSalesReceivablesSql = `
SELECT d.company_id, d.id, d.document_no, d.doc_type, d.due_date,
       (d.gross_poisha - COALESCE(a.allocated_poisha, 0) - COALESCE(caa.adv_allocated_poisha, 0)
         - COALESCE(a.write_off_poisha, 0) - COALESCE(c.credited_poisha, 0)) AS outstanding_poisha
  FROM sales_documents d
  LEFT JOIN journals d_rev
    ON d_rev.company_id = d.company_id
   AND d_rev.id = d.reversal_journal_id
  LEFT JOIN (
    SELECT al.company_id, al.document_id,
           sum(al.amount_poisha) AS allocated_poisha,
           sum(al.write_off_poisha) AS write_off_poisha
      FROM sales_receipt_allocations al
      JOIN sales_receipts r
        ON r.company_id = al.company_id
       AND r.id = al.receipt_id
      LEFT JOIN journals r_rev
        ON r_rev.company_id = r.company_id
       AND r_rev.id = r.reversal_journal_id
     WHERE r.company_id = $1
       AND r.receipt_date <= $2::date
       AND al.allocation_date <= $2::date
       AND (r.status = 'POSTED' OR (r.status = 'REVERSED' AND r_rev.posting_date > $2::date))
     GROUP BY al.company_id, al.document_id
  ) a ON a.company_id = d.company_id AND a.document_id = d.id
  LEFT JOIN (
    SELECT caa_row.company_id, caa_row.document_id, sum(caa_row.amount_poisha) AS adv_allocated_poisha
      FROM customer_advance_allocations caa_row
      JOIN customer_advances ca
        ON ca.company_id = caa_row.company_id
       AND ca.id = caa_row.advance_id
     WHERE caa_row.company_id = $1
       AND ca.status <> 'REVERSED'
       AND caa_row.allocation_date <= $2::date
     GROUP BY caa_row.company_id, caa_row.document_id
  ) caa ON caa.company_id = d.company_id AND caa.document_id = d.id
  LEFT JOIN (
    SELECT cn.company_id, cn.original_document_id, sum(cn.gross_poisha) AS credited_poisha
      FROM sales_documents cn
      LEFT JOIN journals cn_rev
        ON cn_rev.company_id = cn.company_id
       AND cn_rev.id = cn.reversal_journal_id
     WHERE cn.company_id = $1
       AND cn.doc_type = 'CREDIT_NOTE'
       AND cn.doc_date <= $2::date
       AND (cn.status = 'POSTED' OR (cn.status = 'REVERSED' AND cn_rev.posting_date > $2::date))
     GROUP BY cn.company_id, cn.original_document_id
  ) c ON c.company_id = d.company_id AND c.original_document_id = d.id
 WHERE d.company_id = $1
   AND d.doc_type IN ('SALES_INVOICE', 'DEBIT_NOTE')
   AND d.doc_date <= $2::date
   AND (d.status = 'POSTED' OR (d.status = 'REVERSED' AND d_rev.posting_date > $2::date))`;
