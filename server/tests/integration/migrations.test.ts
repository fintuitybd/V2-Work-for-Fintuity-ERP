import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrateDown, migrateUp } from '../../src/migrations/runner.ts';
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from '../helpers/testDatabase.ts';

const databaseAvailable = Boolean(testDatabaseUrl());

describe.skipIf(!databaseAvailable)('foundation migrations against PostgreSQL', () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await createTestDatabase();
  });

  afterAll(async () => {
    await database?.cleanup();
  });

  it('applies every migration to a clean database and is idempotent', async () => {
    const first = await migrateUp({ pool: database.pool, nodeEnv: 'test' });
    expect(first.applied).toEqual([
      '0001_foundation',
      '0002_identity_sessions_invitations',
      '0003_company_setup',
      '0004_ledger',
      '0005_master_data_inventory',
      '0006_sales_receivables',
      '0007_purchases_payables',
      '0008_treasury_certificates',
      '0009_banking_reconciliation',
      '0010_reporting_branch_scope',
      '0011_close_approvals_audit',
      '0012_public_demo_requests',
      '0013_compliance_calendar',
      '0014_withholding_returns_and_sequences',
      '0015_payroll_labour_act',
      '0016_manufacturing_mushak43',
      '0017_mfs_webhooks_settlements',
      '0018_fixed_assets',
      '0019_ledger_hash_chain',
      '0020_mushak_6_6_decoupling',
      '0021_sales_receipt_ait_vds',
      '0022_tax_psr_and_slabs',
      '0023_supplementary_duty_65',
      '0024_pdc_cheques_subledger',
      '0025_imprest_petty_cash',
      '0026_recurring_accruals_advances_stockcount',
      '0027_enterprise_workflows_completion',
      '0028_fix_schema_triggers_constraints_and_views',
      '0029_p0_hash_chain_immutability_and_cleanup',
    ]);
    expect(first.alreadyApplied).toBe(0);

    const tables = await database.pool.query<{ table_name: string }>(
      `SELECT table_name
         FROM information_schema.tables
        WHERE table_schema = 'public'
        ORDER BY table_name`,
    );
    const tableNames = tables.rows.map((row) => row.table_name);
    expect(tableNames).toEqual(
      expect.arrayContaining([
        'audit_events',
        'accounts',
        'bank_accounts',
        'branches',
        'companies',
        'company_memberships',
        'company_onboarding',
        'company_settings',
        'email_verification_tokens',
        'fiscal_years',
        'invitation_companies',
        'invitations',
        'items',
        'journal_lines',
        'journals',
        'memberships',
        'number_sequences',
        'opening_balance_batches',
        'opening_balance_lines',
        'organisations',
        'parties',
        'party_opening_items',
        'password_reset_tokens',
        'periods',
        'rate_limit_counters',
        'schema_migrations',
        'sessions',
        'stock_balances',
        'stock_movements',
        'users',
        'warehouses',
        'sales_documents',
        'sales_document_lines',
        'sales_document_taxes',
        'sales_tax_decisions',
        'sales_document_events',
        'sales_receipts',
        'sales_receipt_allocations',
        'purchase_documents',
        'purchase_document_lines',
        'purchase_document_taxes',
        'purchase_tax_decisions',
        'purchase_document_events',
        'purchase_payments',
        'purchase_payment_allocations',
        'purchase_withholding_liabilities',
        'purchase_payment_approval_requests',
        'treasury_challans',
        'treasury_challan_items',
        'treasury_certificates',
        'bank_statements',
        'bank_statement_lines',
        'bank_statement_line_matches',
        'bank_gl_requests',
        'bank_fee_rules',
        'bank_fee_postings',
        'bank_transfers',
        'bank_reconciliations',
        'close_runs',
        'close_run_events',
        'suspense_resolutions',
        'demo_requests',
        'bd_gazetted_holidays',
        'compliance_calendar_events',
        'document_sequences',
        'withholding_tax_returns',
        'withholding_return_lines',
        'payroll_employees',
        'payroll_runs',
        'payroll_run_lines',
        'mushak_43_declarations',
        'mushak_43_ingredients',
        'production_batches',
        'mfs_webhook_events',
        'fixed_assets',
        'fixed_asset_depreciation_runs',
        'inventory_branch_transfers',
        'cheque_instruments',
        'petty_cash_funds',
        'petty_cash_vouchers',
        'recurring_journal_templates',
        'supplier_advances',
        'supplier_advance_allocations',
        'stock_count_sessions',
        'stock_count_lines',
        'cost_centers',
        'account_budgets',
        'customer_advances',
        'customer_advance_allocations',
        'purchase_orders',
        'purchase_order_lines',
        'goods_received_notes',
        'goods_received_note_lines',
        'wppf_allocations',
      ]),
    );

    const indexes = await database.pool.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'journals'`,
    );
    expect(indexes.rows.map((row) => row.indexname)).toEqual(
      expect.arrayContaining([
        'journals_company_date_idx',
        'journals_company_status_idx',
        'journals_company_branch_date_idx',
        'journals_company_hash_seq_idx',
      ]),
    );

    const second = await migrateUp({ pool: database.pool, nodeEnv: 'test' });
    expect(second.applied).toEqual([]);
    expect(second.alreadyApplied).toBe(29);
  });

  it('enforces status checks, foreign keys and append-only audit events', async () => {
    await expect(
      database.pool.query(`INSERT INTO organisations (name, status) VALUES ('Invalid status organisation', 'BOGUS')`),
    ).rejects.toMatchObject({ code: '23514' });

    await expect(
      database.pool.query(
        `INSERT INTO companies (organisation_id, legal_name)
         VALUES ('00000000-0000-4000-8000-000000000000', 'Orphan company')`,
      ),
    ).rejects.toMatchObject({ code: '23503' });

    const org = await database.pool.query<{ id: string }>(
      `INSERT INTO organisations (name) VALUES ('Test Organisation') RETURNING id`,
    );
    const organisationId = org.rows[0]!.id;

    const user = await database.pool.query<{ id: string }>(
      `INSERT INTO users (email, name, status) VALUES ('test.user@example.test', 'Test User', 'ACTIVE') RETURNING id`,
    );
    const userId = user.rows[0]!.id;

    const company = await database.pool.query<{ id: string }>(
      `INSERT INTO companies (organisation_id, legal_name) VALUES ($1, 'Test Company') RETURNING id`,
      [organisationId],
    );
    const companyId = company.rows[0]!.id;

    const event = await database.pool.query<{ id: string }>(
      `INSERT INTO audit_events (organisation_id, company_id, actor_user_id, action, entity_type, entity_id)
       VALUES ($1, $2, $3, 'test.created', 'company', $4)
       RETURNING id`,
      [organisationId, companyId, userId, companyId],
    );
    const eventId = event.rows[0]!.id;

    await expect(
      database.pool.query(`UPDATE audit_events SET action = 'test.tampered' WHERE id = $1`, [eventId]),
    ).rejects.toMatchObject({ code: '55000' });

    await expect(database.pool.query(`DELETE FROM audit_events WHERE id = $1`, [eventId])).rejects.toMatchObject({
      code: '55000',
    });

    await expect(
      database.pool.query(
        `INSERT INTO audit_events (company_id, action, entity_type)
         VALUES ($1, 'test.created', 'company')`,
        [companyId],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('enforces 0029 hash_seq ordering, backfill, direct-POSTED guard, and sales/purchase POSTED immutability', async () => {
    const isolated = await createTestDatabase();
    try {
      await migrateUp({
        pool: isolated.pool,
        nodeEnv: 'test',
        to: '0028_fix_schema_triggers_constraints_and_views',
      });
      const pool = isolated.pool;
      const org = await pool.query<{ id: string }>(
        `INSERT INTO organisations (name) VALUES ('P0 Trigger Org') RETURNING id`,
      );
      const organisationId = org.rows[0]!.id;
      const user = await pool.query<{ id: string }>(
        `INSERT INTO users (email, name, status) VALUES ('p0.trigger@example.test', 'Trigger Tester', 'ACTIVE') RETURNING id`,
      );
      const userId = user.rows[0]!.id;
      const company = await pool.query<{ id: string }>(
        `INSERT INTO companies (organisation_id, legal_name) VALUES ($1, 'P0 Trigger Company') RETURNING id`,
        [organisationId],
      );
      const companyId = company.rows[0]!.id;

      const fy = await pool.query<{ id: string }>(
        `INSERT INTO fiscal_years (company_id, label, start_date, end_date, status, created_by)
         VALUES ($1, 'FY 2026', '2026-01-01', '2026-12-31', 'OPEN', $2)
         RETURNING id`,
        [companyId, userId],
      );
      const period = await pool.query<{ id: string }>(
        `INSERT INTO periods (company_id, fiscal_year_id, code, label, start_date, end_date, status)
         VALUES ($1, $2, '2026-01', 'Jan 2026', '2026-01-01', '2026-01-31', 'OPEN')
         RETURNING id`,
        [companyId, fy.rows[0]!.id],
      );
      const periodId = period.rows[0]!.id;

      const cashAcc = await pool.query<{ id: string }>(
        `INSERT INTO accounts (company_id, code, name_en, account_type, sub_category)
         VALUES ($1, '1010', 'Cash', 'ASSET', 'CURRENT_ASSET')
         RETURNING id`,
        [companyId],
      );
      const revAcc = await pool.query<{ id: string }>(
        `INSERT INTO accounts (company_id, code, name_en, account_type, sub_category)
         VALUES ($1, '4000', 'Revenue', 'REVENUE', 'OPERATING_REVENUE')
         RETURNING id`,
        [companyId],
      );
      const party = await pool.query<{ id: string }>(
        `INSERT INTO parties (company_id, code, name_en, type)
         VALUES ($1, 'P-001', 'Test Party', 'BOTH')
         RETURNING id`,
        [companyId],
      );
      const partyId = party.rows[0]!.id;

      // Pre-0029 posted rows to verify deterministic backfill when 0029 applies
      const preA = await pool.query<{ id: string }>(
        `INSERT INTO journals (company_id, period_id, document_date, posting_date, source_module, narration_en, status, created_by)
         VALUES ($1, $2, '2026-01-08', '2026-01-08', 'MANUAL_JOURNAL', 'Pre A', 'DRAFT', $3)
         RETURNING id`,
        [companyId, periodId, userId],
      );
      const preB = await pool.query<{ id: string }>(
        `INSERT INTO journals (company_id, period_id, document_date, posting_date, source_module, narration_en, status, created_by)
         VALUES ($1, $2, '2026-01-09', '2026-01-09', 'MANUAL_JOURNAL', 'Pre B', 'DRAFT', $3)
         RETURNING id`,
        [companyId, periodId, userId],
      );
      for (const jId of [preA.rows[0]!.id, preB.rows[0]!.id]) {
        await pool.query(
          `INSERT INTO journal_lines (company_id, journal_id, line_no, account_id, debit_poisha, credit_poisha)
           VALUES ($1, $2, 1, $3, 5000, 0), ($1, $2, 2, $4, 0, 5000)`,
          [companyId, jId, cashAcc.rows[0]!.id, revAcc.rows[0]!.id],
        );
      }
      await pool.query(
        `UPDATE journals SET status = 'POSTED', journal_number = 'JE-0001', posted_at = '2026-01-09T01:00:00Z', posted_by = $3
          WHERE company_id = $1 AND id = $2`,
        [companyId, preB.rows[0]!.id, userId],
      );
      await pool.query(
        `UPDATE journals SET status = 'POSTED', journal_number = 'JE-0002', posted_at = '2026-01-09T02:00:00Z', posted_by = $3
          WHERE company_id = $1 AND id = $2`,
        [companyId, preA.rows[0]!.id, userId],
      );

      // Apply 0029 and verify backfill order
      const applied0029 = await migrateUp({ pool, nodeEnv: 'test' });
      expect(applied0029.applied).toEqual(['0029_p0_hash_chain_immutability_and_cleanup']);
      const backfilled = await pool.query<{ id: string; hash_seq: string }>(
        `SELECT id, hash_seq::text FROM journals WHERE company_id = $1 ORDER BY hash_seq ASC`,
        [companyId],
      );
      expect(backfilled.rows.map((r) => r.id)).toEqual([preB.rows[0]!.id, preA.rows[0]!.id]);

      // 1. Direct INSERT as POSTED or REVERSED must be rejected with 55000
      await expect(
        pool.query(
          `INSERT INTO journals (company_id, period_id, document_date, posting_date, source_module, narration_en, status, journal_number, posted_at, posted_by, created_by)
           VALUES ($1, $2, '2026-01-10', '2026-01-10', 'MANUAL_JOURNAL', 'Direct posted', 'POSTED', 'JE-DIRECT-1', now(), $3, $3)`,
          [companyId, periodId, userId],
        ),
      ).rejects.toMatchObject({ code: '55000' });

      // 2. Draft A inserted before Draft B; Draft B posted before Draft A => hash_seq follows posting order
      const draftA = await pool.query<{ id: string; hash_seq: string | null }>(
        `INSERT INTO journals (company_id, period_id, document_date, posting_date, source_module, narration_en, status, created_by)
         VALUES ($1, $2, '2026-01-10', '2026-01-10', 'MANUAL_JOURNAL', 'Draft A', 'DRAFT', $3)
         RETURNING id, hash_seq::text`,
        [companyId, periodId, userId],
      );
      expect(draftA.rows[0]!.hash_seq).toBeNull();
      const draftB = await pool.query<{ id: string; hash_seq: string | null }>(
        `INSERT INTO journals (company_id, period_id, document_date, posting_date, source_module, narration_en, status, created_by)
         VALUES ($1, $2, '2026-01-11', '2026-01-11', 'MANUAL_JOURNAL', 'Draft B', 'DRAFT', $3)
         RETURNING id, hash_seq::text`,
        [companyId, periodId, userId],
      );
      expect(draftB.rows[0]!.hash_seq).toBeNull();

      for (const jId of [draftA.rows[0]!.id, draftB.rows[0]!.id]) {
        await pool.query(
          `INSERT INTO journal_lines (company_id, journal_id, line_no, account_id, debit_poisha, credit_poisha)
           VALUES ($1, $2, 1, $3, 10000, 0), ($1, $2, 2, $4, 0, 10000)`,
          [companyId, jId, cashAcc.rows[0]!.id, revAcc.rows[0]!.id],
        );
      }

      const preATail = await pool.query<{ entry_hash: string }>(`SELECT entry_hash FROM journals WHERE id = $1`, [
        preA.rows[0]!.id,
      ]);
      const postedB = await pool.query<{ hash_seq: string; prev_hash: string; entry_hash: string }>(
        `UPDATE journals SET status = 'POSTED', journal_number = 'JE-0003', posted_at = now(), posted_by = $3
          WHERE company_id = $1 AND id = $2
         RETURNING hash_seq::text, prev_hash, entry_hash`,
        [companyId, draftB.rows[0]!.id, userId],
      );
      const postedA = await pool.query<{ hash_seq: string; prev_hash: string; entry_hash: string }>(
        `UPDATE journals SET status = 'POSTED', journal_number = 'JE-0004', posted_at = now(), posted_by = $3
          WHERE company_id = $1 AND id = $2
         RETURNING hash_seq::text, prev_hash, entry_hash`,
        [companyId, draftA.rows[0]!.id, userId],
      );
      expect(Number(postedB.rows[0]!.hash_seq)).toBeLessThan(Number(postedA.rows[0]!.hash_seq));
      expect(postedB.rows[0]!.prev_hash).toBe(preATail.rows[0]!.entry_hash);
      expect(postedA.rows[0]!.prev_hash).toBe(postedB.rows[0]!.entry_hash);

      // 3. protect_journal_rows freezes hash_seq on POSTED -> REVERSED
      const revDraft = await pool.query<{ id: string }>(
        `INSERT INTO journals (company_id, period_id, document_date, posting_date, source_module, narration_en, status, reversal_of_journal_id, reversal_reason, created_by)
         VALUES ($1, $2, '2026-01-12', '2026-01-12', 'REVERSAL', 'Rev B', 'DRAFT', $3, 'Test rev', $4)
         RETURNING id`,
        [companyId, periodId, draftB.rows[0]!.id, userId],
      );
      await pool.query(
        `INSERT INTO journal_lines (company_id, journal_id, line_no, account_id, debit_poisha, credit_poisha)
         VALUES ($1, $2, 1, $3, 0, 10000), ($1, $2, 2, $4, 10000, 0)`,
        [companyId, revDraft.rows[0]!.id, cashAcc.rows[0]!.id, revAcc.rows[0]!.id],
      );
      await pool.query(
        `UPDATE journals SET status = 'POSTED', journal_number = 'JE-0005', posted_at = now(), posted_by = $3
          WHERE company_id = $1 AND id = $2`,
        [companyId, revDraft.rows[0]!.id, userId],
      );
      await expect(
        pool.query(
          `UPDATE journals SET status = 'REVERSED', reversed_by_journal_id = $3, reversed_at = now(), reversed_by = $4, reversal_reason = 'Tamper hash_seq', hash_seq = 999999
            WHERE company_id = $1 AND id = $2`,
          [companyId, draftB.rows[0]!.id, revDraft.rows[0]!.id, userId],
        ),
      ).rejects.toMatchObject({ code: '55000' });

      // 4. sales_documents POSTED -> POSTED immutability & POSTED -> REVERSED allowance
      const sd = await pool.query<{ id: string }>(
        `INSERT INTO sales_documents (company_id, doc_type, status, party_id, doc_date, due_date, narration_en, created_by)
         VALUES ($1, 'SALES_INVOICE', 'DRAFT', $2, '2026-01-15', '2026-01-15', 'Test inv', $3)
         RETURNING id`,
        [companyId, partyId, userId],
      );
      const sdId = sd.rows[0]!.id;
      await pool.query(
        `UPDATE sales_documents
            SET status = 'POSTED', document_no = 'INV-0001', statutory_serial = 'M63-0001', statutory_series = 'M63',
                posted_at = now(), posted_by = $3, tax_pack_version = 'v1', tax_decision_state = 'SUPPORTED'
          WHERE company_id = $1 AND id = $2`,
        [companyId, sdId, userId],
      );
      await expect(
        pool.query(`UPDATE sales_documents SET approved_by = $3 WHERE company_id = $1 AND id = $2`, [
          companyId,
          sdId,
          userId,
        ]),
      ).rejects.toMatchObject({ code: '55000' });
      await expect(
        pool.query(`UPDATE sales_documents SET credit_limit_override = true WHERE company_id = $1 AND id = $2`, [
          companyId,
          sdId,
        ]),
      ).rejects.toMatchObject({ code: '55000' });
      await expect(
        pool.query(`UPDATE sales_documents SET reversal_journal_id = $3 WHERE company_id = $1 AND id = $2`, [
          companyId,
          sdId,
          revDraft.rows[0]!.id,
        ]),
      ).rejects.toMatchObject({ code: '55000' });
      await pool.query(
        `UPDATE sales_documents SET status = 'REVERSED', reversed_at = now(), reversed_by = $3, reversal_journal_id = $4
          WHERE company_id = $1 AND id = $2`,
        [companyId, sdId, userId, revDraft.rows[0]!.id],
      );

      // 5. purchase_documents POSTED -> POSTED immutability & POSTED -> REVERSED allowance
      const pd = await pool.query<{ id: string }>(
        `INSERT INTO purchase_documents (company_id, doc_type, status, supplier_invoice_no, supplier_invoice_date, party_id, doc_date, due_date, narration_en, created_by)
         VALUES ($1, 'PURCHASE_BILL', 'DRAFT', 'SUP-1', '2026-01-15', $2, '2026-01-15', '2026-01-15', 'Test bill', $3)
         RETURNING id`,
        [companyId, partyId, userId],
      );
      const pdId = pd.rows[0]!.id;
      await pool.query(
        `UPDATE purchase_documents
            SET status = 'POSTED', document_no = 'PB-0001', posted_at = now(), posted_by = $3,
                tax_pack_version = 'v1', tax_decision_state = 'SUPPORTED'
          WHERE company_id = $1 AND id = $2`,
        [companyId, pdId, userId],
      );
      await expect(
        pool.query(`UPDATE purchase_documents SET approved_by = $3 WHERE company_id = $1 AND id = $2`, [
          companyId,
          pdId,
          userId,
        ]),
      ).rejects.toMatchObject({ code: '55000' });
      await expect(
        pool.query(`UPDATE purchase_documents SET reversal_journal_id = $3 WHERE company_id = $1 AND id = $2`, [
          companyId,
          pdId,
          revDraft.rows[0]!.id,
        ]),
      ).rejects.toMatchObject({ code: '55000' });
      await pool.query(
        `UPDATE purchase_documents SET status = 'REVERSED', reversed_at = now(), reversed_by = $3, reversal_journal_id = $4
          WHERE company_id = $1 AND id = $2`,
        [companyId, pdId, userId, revDraft.rows[0]!.id],
      );
    } finally {
      await isolated.cleanup();
    }
  }, 90_000);

  it('rolls back on a development database and can reapply cleanly', async () => {
    const down = await migrateDown({ pool: database.pool, nodeEnv: 'test', steps: 29 });
    expect(down.rolledBack).toEqual([
      '0029_p0_hash_chain_immutability_and_cleanup',
      '0028_fix_schema_triggers_constraints_and_views',
      '0027_enterprise_workflows_completion',
      '0026_recurring_accruals_advances_stockcount',
      '0025_imprest_petty_cash',
      '0024_pdc_cheques_subledger',
      '0023_supplementary_duty_65',
      '0022_tax_psr_and_slabs',
      '0021_sales_receipt_ait_vds',
      '0020_mushak_6_6_decoupling',
      '0019_ledger_hash_chain',
      '0018_fixed_assets',
      '0017_mfs_webhooks_settlements',
      '0016_manufacturing_mushak43',
      '0015_payroll_labour_act',
      '0014_withholding_returns_and_sequences',
      '0013_compliance_calendar',
      '0012_public_demo_requests',
      '0011_close_approvals_audit',
      '0010_reporting_branch_scope',
      '0009_banking_reconciliation',
      '0008_treasury_certificates',
      '0007_purchases_payables',
      '0006_sales_receivables',
      '0005_master_data_inventory',
      '0004_ledger',
      '0003_company_setup',
      '0002_identity_sessions_invitations',
      '0001_foundation',
    ]);

    const remaining = await database.pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name IN ('organisations', 'users', 'memberships', 'companies', 'audit_events', 'accounts', 'periods', 'journals', 'journal_lines', 'items', 'stock_movements', 'stock_balances', 'sales_documents', 'sales_document_lines', 'sales_document_taxes', 'sales_tax_decisions', 'sales_document_events', 'sales_receipts', 'sales_receipt_allocations', 'purchase_documents', 'purchase_document_lines', 'purchase_document_taxes', 'purchase_tax_decisions', 'purchase_document_events', 'purchase_payments', 'purchase_payment_allocations', 'purchase_withholding_liabilities', 'purchase_payment_approval_requests', 'treasury_challans', 'treasury_challan_items', 'treasury_certificates', 'bank_statements', 'bank_statement_lines', 'bank_statement_line_matches', 'bank_gl_requests', 'bank_fee_rules', 'bank_fee_postings', 'bank_transfers', 'bank_reconciliations', 'close_runs', 'close_run_events', 'suspense_resolutions', 'demo_requests', 'bd_gazetted_holidays', 'compliance_calendar_events', 'document_sequences', 'withholding_tax_returns', 'withholding_return_lines', 'payroll_employees', 'payroll_runs', 'payroll_run_lines', 'mushak_43_declarations', 'mushak_43_ingredients', 'production_batches', 'mfs_webhook_events', 'fixed_assets', 'fixed_asset_depreciation_runs', 'inventory_branch_transfers', 'cheque_instruments', 'petty_cash_funds', 'petty_cash_vouchers', 'recurring_journal_templates', 'supplier_advances', 'supplier_advance_allocations', 'stock_count_sessions', 'stock_count_lines', 'cost_centers', 'account_budgets', 'customer_advances', 'customer_advance_allocations', 'purchase_orders', 'purchase_order_lines', 'goods_received_notes', 'goods_received_note_lines', 'wppf_allocations')`,
    );
    expect(remaining.rows).toEqual([]);

    const reapplied = await migrateUp({ pool: database.pool, nodeEnv: 'test' });
    expect(reapplied.applied).toEqual([
      '0001_foundation',
      '0002_identity_sessions_invitations',
      '0003_company_setup',
      '0004_ledger',
      '0005_master_data_inventory',
      '0006_sales_receivables',
      '0007_purchases_payables',
      '0008_treasury_certificates',
      '0009_banking_reconciliation',
      '0010_reporting_branch_scope',
      '0011_close_approvals_audit',
      '0012_public_demo_requests',
      '0013_compliance_calendar',
      '0014_withholding_returns_and_sequences',
      '0015_payroll_labour_act',
      '0016_manufacturing_mushak43',
      '0017_mfs_webhooks_settlements',
      '0018_fixed_assets',
      '0019_ledger_hash_chain',
      '0020_mushak_6_6_decoupling',
      '0021_sales_receipt_ait_vds',
      '0022_tax_psr_and_slabs',
      '0023_supplementary_duty_65',
      '0024_pdc_cheques_subledger',
      '0025_imprest_petty_cash',
      '0026_recurring_accruals_advances_stockcount',
      '0027_enterprise_workflows_completion',
      '0028_fix_schema_triggers_constraints_and_views',
      '0029_p0_hash_chain_immutability_and_cleanup',
    ]);
  }, 90_000);
});
