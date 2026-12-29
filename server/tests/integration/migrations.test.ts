import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { buildCloseChecks } from '../../src/close/closeService.ts';
import { createLogger } from '../../src/logger.ts';
import { migrateDown, migrateUp, migrationStatus } from '../../src/migrations/runner.ts';
import { captureControlSnapshot, seedBaselineFixture } from '../helpers/baselineFixture.ts';
import { authHeaders, testConfig } from '../helpers/identity.ts';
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
      '0030_p02_client_scopes_and_payroll_roles',
      '0031_p03_posting_identity_close_and_digest_v2',
      '0032_p04_bank_reconciliation_evidence',
      '0033_p05_mfs_suspense_po_grn_and_dated_ar',
      '0034_p06_payroll_eligibility_snapshots_and_settlement',
      '0035_p07_dated_stock_count_and_production_variance',
      '0036_p07b_fixed_asset_history',
      '0037_settlement_idempotency_fingerprints',
      '0038_account_statement_metadata',
      '0039_tenant_rls_policies',
      '0040_account_period_balances',
      '0041_attachments_vault',
      '0042_enterprise_identity_mfa_sso',
      '0043_custom_roles_and_abac',
      '0044_api_keys_oauth_webhooks',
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
        'audit_event_scopes',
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
        'production_batch_ingredients',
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
        'payroll_tax_rule_versions',
        'payroll_disbursements',
        'account_period_balances',
        'attachments',
        'attachment_links',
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
    expect(second.alreadyApplied).toBe(44);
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

    const scopeRow = await database.pool.query<{ id: string; scope_kind: string; company_id: string | null }>(
      `SELECT id, scope_kind, company_id FROM audit_event_scopes WHERE audit_event_id = $1`,
      [eventId],
    );
    expect(scopeRow.rows).toHaveLength(1);
    expect(scopeRow.rows[0]).toMatchObject({ scope_kind: 'COMPANY', company_id: companyId });

    await expect(
      database.pool.query(
        `UPDATE audit_event_scopes SET scope_kind = 'ORGANISATION', company_id = NULL WHERE id = $1`,
        [scopeRow.rows[0]!.id],
      ),
    ).rejects.toMatchObject({ code: '55000' });

    await expect(
      database.pool.query(`DELETE FROM audit_event_scopes WHERE id = $1`, [scopeRow.rows[0]!.id]),
    ).rejects.toMatchObject({ code: '55000' });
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
      const applied0029 = await migrateUp({
        pool,
        nodeEnv: 'test',
        to: '0029_p0_hash_chain_immutability_and_cleanup',
      });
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
    const down = await migrateDown({ pool: database.pool, nodeEnv: 'test', steps: 44 });
    expect(down.rolledBack).toEqual([
      '0044_api_keys_oauth_webhooks',
      '0043_custom_roles_and_abac',
      '0042_enterprise_identity_mfa_sso',
      '0041_attachments_vault',
      '0040_account_period_balances',
      '0039_tenant_rls_policies',
      '0038_account_statement_metadata',
      '0037_settlement_idempotency_fingerprints',
      '0036_p07b_fixed_asset_history',
      '0035_p07_dated_stock_count_and_production_variance',
      '0034_p06_payroll_eligibility_snapshots_and_settlement',
      '0033_p05_mfs_suspense_po_grn_and_dated_ar',
      '0032_p04_bank_reconciliation_evidence',
      '0031_p03_posting_identity_close_and_digest_v2',
      '0030_p02_client_scopes_and_payroll_roles',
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
        WHERE table_schema = 'public' AND table_name IN ('organisations', 'users', 'memberships', 'companies', 'audit_events', 'audit_event_scopes', 'accounts', 'periods', 'journals', 'journal_lines', 'account_period_balances', 'items', 'stock_movements', 'stock_balances', 'sales_documents', 'sales_document_lines', 'sales_document_taxes', 'sales_tax_decisions', 'sales_document_events', 'sales_receipts', 'sales_receipt_allocations', 'purchase_documents', 'purchase_document_lines', 'purchase_document_taxes', 'purchase_tax_decisions', 'purchase_document_events', 'purchase_payments', 'purchase_payment_allocations', 'purchase_withholding_liabilities', 'purchase_payment_approval_requests', 'treasury_challans', 'treasury_challan_items', 'treasury_certificates', 'bank_statements', 'bank_statement_lines', 'bank_statement_line_matches', 'bank_gl_requests', 'bank_fee_rules', 'bank_fee_postings', 'bank_transfers', 'bank_reconciliations', 'close_runs', 'close_run_events', 'suspense_resolutions', 'demo_requests', 'bd_gazetted_holidays', 'compliance_calendar_events', 'document_sequences', 'withholding_tax_returns', 'withholding_return_lines', 'payroll_employees', 'payroll_runs', 'payroll_run_lines', 'payroll_tax_rule_versions', 'payroll_disbursements', 'mushak_43_declarations', 'mushak_43_ingredients', 'production_batches', 'production_batch_ingredients', 'mfs_webhook_events', 'fixed_assets', 'fixed_asset_depreciation_runs', 'inventory_branch_transfers', 'cheque_instruments', 'petty_cash_funds', 'petty_cash_vouchers', 'recurring_journal_templates', 'supplier_advances', 'supplier_advance_allocations', 'stock_count_sessions', 'stock_count_lines', 'cost_centers', 'account_budgets', 'customer_advances', 'customer_advance_allocations', 'purchase_orders', 'purchase_order_lines', 'goods_received_notes', 'goods_received_note_lines', 'wppf_allocations', 'attachments', 'attachment_links')`,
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
      '0030_p02_client_scopes_and_payroll_roles',
      '0031_p03_posting_identity_close_and_digest_v2',
      '0032_p04_bank_reconciliation_evidence',
      '0033_p05_mfs_suspense_po_grn_and_dated_ar',
      '0034_p06_payroll_eligibility_snapshots_and_settlement',
      '0035_p07_dated_stock_count_and_production_variance',
      '0036_p07b_fixed_asset_history',
      '0037_settlement_idempotency_fingerprints',
      '0038_account_statement_metadata',
      '0039_tenant_rls_policies',
      '0040_account_period_balances',
      '0041_attachments_vault',
      '0042_enterprise_identity_mfa_sso',
      '0043_custom_roles_and_abac',
      '0044_api_keys_oauth_webhooks',
    ]);
  }, 90_000);

  it('matches clean install schema/checksums after upgrading a populated 0028 database and preserves balances and grants', async () => {
    const cleanDb = await createTestDatabase();
    const upgradeDb = await createTestDatabase();

    try {
      const cleanFirst = await migrateUp({ pool: cleanDb.pool, nodeEnv: 'test' });
      expect(cleanFirst.applied).toHaveLength(44);
      expect(cleanFirst.alreadyApplied).toBe(0);

      const cleanStatus = await migrationStatus({ pool: cleanDb.pool, nodeEnv: 'test' });
      expect(cleanStatus).toHaveLength(44);
      expect(cleanStatus.every((row) => row.applied && row.checksumMatches)).toBe(true);

      const cleanRerun = await migrateUp({ pool: cleanDb.pool, nodeEnv: 'test' });
      expect(cleanRerun.applied).toEqual([]);
      expect(cleanRerun.alreadyApplied).toBe(44);

      const cleanSnapshot = await captureControlSnapshot(cleanDb.pool);

      const priorApply = await migrateUp({
        pool: upgradeDb.pool,
        nodeEnv: 'test',
        to: '0028_fix_schema_triggers_constraints_and_views',
      });
      expect(priorApply.applied).toHaveLength(28);
      expect(priorApply.alreadyApplied).toBe(0);

      const pool = upgradeDb.pool;
      const org = await pool.query<{ id: string }>(
        `INSERT INTO organisations (name) VALUES ('Upgrade Baseline Org') RETURNING id`,
      );
      const organisationId = org.rows[0]!.id;

      const roleUsers: Array<{ key: string; email: string; name: string; role: string }> = [
        { key: 'owner', email: 'upgrade.owner@example.test', name: 'Upgrade Owner', role: 'OWNER' },
        { key: 'controller', email: 'upgrade.controller@example.test', name: 'Upgrade Controller', role: 'CONTROLLER' },
        {
          key: 'alphaAccountant',
          email: 'upgrade.alpha.accountant@example.test',
          name: 'Alpha Accountant',
          role: 'ACCOUNTANT',
        },
        {
          key: 'alphaOperator',
          email: 'upgrade.alpha.operator@example.test',
          name: 'Alpha Operator',
          role: 'OPERATOR',
        },
        { key: 'alphaAuditor', email: 'upgrade.alpha.auditor@example.test', name: 'Alpha Auditor', role: 'AUDITOR' },
        {
          key: 'betaAccountant',
          email: 'upgrade.beta.accountant@example.test',
          name: 'Beta Accountant',
          role: 'ACCOUNTANT',
        },
      ];
      const userIds: Record<string, string> = {};
      const membershipIds: Record<string, string> = {};
      for (const spec of roleUsers) {
        const u = await pool.query<{ id: string }>(
          `INSERT INTO users (email, name, status, email_verified_at)
           VALUES ($1, $2, 'ACTIVE', now()) RETURNING id`,
          [spec.email, spec.name],
        );
        userIds[spec.key] = u.rows[0]!.id;
        const m = await pool.query<{ id: string }>(
          `INSERT INTO memberships (organisation_id, user_id, role, status)
           VALUES ($1, $2, $3, 'ACTIVE') RETURNING id`,
          [organisationId, userIds[spec.key], spec.role],
        );
        membershipIds[spec.key] = m.rows[0]!.id;
      }

      const alphaRow = await pool.query<{ id: string }>(
        `INSERT INTO companies (organisation_id, legal_name, status)
         VALUES ($1, 'Company Alpha Ltd', 'ACTIVE') RETURNING id`,
        [organisationId],
      );
      const betaRow = await pool.query<{ id: string }>(
        `INSERT INTO companies (organisation_id, legal_name, status)
         VALUES ($1, 'Company Beta Ltd', 'ACTIVE') RETURNING id`,
        [organisationId],
      );
      const alphaId = alphaRow.rows[0]!.id;
      const betaId = betaRow.rows[0]!.id;

      for (const [membershipKey, companyIds] of [
        ['controller', [alphaId, betaId]],
        ['alphaAccountant', [alphaId]],
        ['alphaOperator', [alphaId]],
        ['alphaAuditor', [alphaId]],
        ['betaAccountant', [betaId]],
      ] as const) {
        for (const companyId of companyIds) {
          await pool.query(
            `INSERT INTO company_memberships (organisation_id, company_id, membership_id, status)
             VALUES ($1, $2, $3, 'ACTIVE')`,
            [organisationId, companyId, membershipIds[membershipKey]],
          );
        }
      }

      const setupCompany = async (
        companyId: string,
        actorId: string,
        journalSpecs: Array<{
          branchKey: 'hq' | 'ctg';
          periodKey: 'jan' | 'feb';
          date: string;
          number: string;
          postedAt: string;
          debitCode: '1010' | '5000';
          creditCode: '1010' | '3000' | '4000';
          amountPoisha: string;
          narration: string;
        }>,
      ) => {
        const hq = await pool.query<{ id: string }>(
          `INSERT INTO branches (company_id, code, name_en, is_principal, created_by, updated_by)
           VALUES ($1, 'HQ', 'Head Office', true, $2, $2) RETURNING id`,
          [companyId, actorId],
        );
        const ctg = await pool.query<{ id: string }>(
          `INSERT INTO branches (company_id, code, name_en, is_principal, created_by, updated_by)
           VALUES ($1, 'CTG', 'Chattogram Branch', false, $2, $2) RETURNING id`,
          [companyId, actorId],
        );
        const branchByKey = { hq: hq.rows[0]!.id, ctg: ctg.rows[0]!.id };

        const fy = await pool.query<{ id: string }>(
          `INSERT INTO fiscal_years (company_id, label, start_date, end_date, status, created_by)
           VALUES ($1, 'FY 2026', '2026-01-01', '2026-12-31', 'OPEN', $2) RETURNING id`,
          [companyId, actorId],
        );
        const jan = await pool.query<{ id: string }>(
          `INSERT INTO periods (company_id, fiscal_year_id, code, label, start_date, end_date, status)
           VALUES ($1, $2, '2026-01', 'Jan 2026', '2026-01-01', '2026-01-31', 'OPEN') RETURNING id`,
          [companyId, fy.rows[0]!.id],
        );
        const feb = await pool.query<{ id: string }>(
          `INSERT INTO periods (company_id, fiscal_year_id, code, label, start_date, end_date, status)
           VALUES ($1, $2, '2026-02', 'Feb 2026', '2026-02-01', '2026-02-28', 'OPEN') RETURNING id`,
          [companyId, fy.rows[0]!.id],
        );
        const periodByKey = { jan: jan.rows[0]!.id, feb: feb.rows[0]!.id };

        const accounts: Record<string, string> = {};
        for (const [code, name, type, sub] of [
          ['1010', 'Cash', 'ASSET', 'CURRENT_ASSET'],
          ['3000', 'Share Capital', 'EQUITY', 'EQUITY_CAPITAL'],
          ['4000', 'Service Revenue', 'REVENUE', 'OPERATING_REVENUE'],
          ['5000', 'Office Expense', 'EXPENSE', 'OPERATING_EXPENSE'],
        ] as const) {
          const acc = await pool.query<{ id: string }>(
            `INSERT INTO accounts (company_id, code, name_en, account_type, sub_category, created_by, updated_by)
             VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING id`,
            [companyId, code, name, type, sub, actorId],
          );
          accounts[code] = acc.rows[0]!.id;
        }

        for (const j of journalSpecs) {
          const draft = await pool.query<{ id: string }>(
            `INSERT INTO journals (company_id, branch_id, period_id, document_date, posting_date, source_module, narration_en, status, created_by)
             VALUES ($1, $2, $3, $4::date, $4::date, 'MANUAL_JOURNAL', $5, 'DRAFT', $6) RETURNING id`,
            [companyId, branchByKey[j.branchKey], periodByKey[j.periodKey], j.date, j.narration, actorId],
          );
          const journalId = draft.rows[0]!.id;
          await pool.query(
            `INSERT INTO journal_lines (company_id, journal_id, line_no, account_id, debit_poisha, credit_poisha)
             VALUES ($1, $2, 1, $3, $5::bigint, 0), ($1, $2, 2, $4, 0, $5::bigint)`,
            [companyId, journalId, accounts[j.debitCode], accounts[j.creditCode], j.amountPoisha],
          );
          await pool.query(
            `UPDATE journals
                SET status = 'POSTED', journal_number = $3, posted_at = $4::timestamptz, posted_by = $5
              WHERE company_id = $1 AND id = $2`,
            [companyId, journalId, j.number, j.postedAt, actorId],
          );
        }

        return { periodByKey };
      };

      const alphaSetup = await setupCompany(alphaId, userIds.alphaAccountant!, [
        {
          branchKey: 'hq',
          periodKey: 'jan',
          date: '2026-01-10',
          number: 'JE-0001',
          postedAt: '2026-01-10T10:00:00Z',
          debitCode: '1010',
          creditCode: '3000',
          amountPoisha: '5000000',
          narration: 'Alpha opening capital HQ',
        },
        {
          branchKey: 'ctg',
          periodKey: 'jan',
          date: '2026-01-15',
          number: 'JE-0002',
          postedAt: '2026-01-15T10:00:00Z',
          debitCode: '1010',
          creditCode: '4000',
          amountPoisha: '1250050',
          narration: 'Alpha Jan service revenue CTG',
        },
        {
          branchKey: 'hq',
          periodKey: 'feb',
          date: '2026-02-05',
          number: 'JE-0003',
          postedAt: '2026-02-05T10:00:00Z',
          debitCode: '5000',
          creditCode: '1010',
          amountPoisha: '320025',
          narration: 'Alpha Feb office expense HQ',
        },
      ]);

      await setupCompany(betaId, userIds.betaAccountant!, [
        {
          branchKey: 'hq',
          periodKey: 'jan',
          date: '2026-01-12',
          number: 'JE-0001',
          postedAt: '2026-01-12T10:00:00Z',
          debitCode: '1010',
          creditCode: '3000',
          amountPoisha: '2500000',
          narration: 'Beta capital injection HQ',
        },
        {
          branchKey: 'ctg',
          periodKey: 'feb',
          date: '2026-02-14',
          number: 'JE-0002',
          postedAt: '2026-02-14T10:00:00Z',
          debitCode: '1010',
          creditCode: '4000',
          amountPoisha: '800075',
          narration: 'Beta Feb revenue CTG',
        },
      ]);

      await pool.query(
        `INSERT INTO close_runs (
           company_id, period_id, status, prepared_by, submitted_by, submitted_at,
           decided_by, decided_at, decision_reason, evidence_reference, snapshot_hash
         ) VALUES (
           $1, $2, 'APPROVED', $3, $3, '2026-02-01T09:00:00Z',
           $4, '2026-02-01T11:00:00Z', 'Pre-upgrade close approved by controller.',
           'CLOSE-PRE-0029', $5
         )`,
        [alphaId, alphaSetup.periodByKey.jan, userIds.alphaAccountant, userIds.controller, 'a'.repeat(64)],
      );
      await pool.query(
        `UPDATE periods
            SET status = 'LOCKED', closed_at = '2026-02-01T11:00:00Z', closed_by = $3,
                locked_at = '2026-02-01T11:00:00Z', locked_by = $3
          WHERE company_id = $1 AND id = $2`,
        [alphaId, alphaSetup.periodByKey.jan, userIds.controller],
      );

      // Seed legacy 0028 bank accounts + bank_reconciliations across all three pre-0032 evidence patterns
      const legacyBankAcc1 = await pool.query<{ id: string }>(
        `INSERT INTO accounts (company_id, code, name_en, account_type, sub_category, control_subledger, created_by, updated_by)
         VALUES ($1, '1051', 'Alpha Legacy Operating Bank', 'ASSET', 'CURRENT_ASSET', 'BANK_MFS', $2, $2) RETURNING id`,
        [alphaId, userIds.alphaAccountant],
      );
      const legacyBankAcc2 = await pool.query<{ id: string }>(
        `INSERT INTO accounts (company_id, code, name_en, account_type, sub_category, control_subledger, created_by, updated_by)
         VALUES ($1, '1052', 'Alpha Legacy Secondary Bank', 'ASSET', 'CURRENT_ASSET', 'BANK_MFS', $2, $2) RETURNING id`,
        [alphaId, userIds.alphaAccountant],
      );
      const legacyBank1 = await pool.query<{ id: string }>(
        `INSERT INTO bank_accounts (company_id, name, kind, gl_account_id, created_by, updated_by)
         VALUES ($1, 'Legacy Operating Bank', 'BANK', $2, $3, $3) RETURNING id`,
        [alphaId, legacyBankAcc1.rows[0]!.id, userIds.alphaAccountant],
      );
      const legacyBank2 = await pool.query<{ id: string }>(
        `INSERT INTO bank_accounts (company_id, name, kind, gl_account_id, created_by, updated_by)
         VALUES ($1, 'Legacy Secondary Bank', 'BANK', $2, $3, $3) RETURNING id`,
        [alphaId, legacyBankAcc2.rows[0]!.id, userIds.alphaAccountant],
      );
      await pool.query(
        `INSERT INTO bank_reconciliations (
           company_id, bank_account_id, period_id, status, snapshot_json, difference_poisha,
           prepared_by, prepared_at, reviewed_by, reviewed_at, locked_at, review_note, created_by
         ) VALUES
           (
             $1, $2, $4, 'LOCKED',
             '{"differenceBasis":"STATEMENT_CLOSING_BALANCE","statement":{"lineCount":2,"excludedCount":0,"closingBalancePoisha":"500000"},"blockers":[]}'::jsonb,
             0, $6, '2026-02-01T08:00:00Z', $7, '2026-02-01T10:00:00Z', '2026-02-01T11:00:00Z',
             'Pre-0032 closing-balance proved lock.', $6
           ),
           (
             $1, $2, $5, 'REVIEWED',
             '{"differenceBasis":"PERIOD_MOVEMENT","statement":{"lineCount":2,"excludedCount":2,"closingBalancePoisha":null},"blockers":[]}'::jsonb,
             0, $6, '2026-02-15T08:00:00Z', $7, '2026-02-15T10:00:00Z', NULL,
             'Pre-0032 excluded-only legacy review.', $6
           ),
           (
             $1, $3, $5, 'REVIEWED',
             '{"differenceBasis":"PERIOD_MOVEMENT","statement":{"lineCount":3,"excludedCount":0,"closingBalancePoisha":null},"blockers":[]}'::jsonb,
             0, $6, '2026-02-16T08:00:00Z', $7, '2026-02-16T10:00:00Z', NULL,
             'Pre-0032 movement-only legacy review.', $6
           )`,
        [
          alphaId,
          legacyBank1.rows[0]!.id,
          legacyBank2.rows[0]!.id,
          alphaSetup.periodByKey.jan,
          alphaSetup.periodByKey.feb,
          userIds.alphaAccountant,
          userIds.controller,
        ],
      );

      const legacyParty = await pool.query<{ id: string }>(
        `INSERT INTO parties (company_id, code, name_en, type, status, created_by, updated_by)
         VALUES ($1, 'CUST-LEGACY', 'Legacy AR Customer', 'CUSTOMER', 'ACTIVE', $2, $2)
         RETURNING id`,
        [alphaId, userIds.alphaAccountant],
      );
      const alphaBranch = await pool.query<{ id: string }>(
        `SELECT id FROM branches WHERE company_id = $1 ORDER BY code ASC LIMIT 1`,
        [alphaId],
      );
      const alphaJournal = await pool.query<{ id: string }>(
        `SELECT id FROM journals WHERE company_id = $1 ORDER BY posted_at ASC LIMIT 1`,
        [alphaId],
      );
      const legacyInvoice = await pool.query<{ id: string }>(
        `INSERT INTO sales_documents (
           company_id, branch_id, doc_type, status, document_no, statutory_serial, statutory_series,
           party_id, doc_date, due_date, narration_en, subtotal_poisha, gross_poisha,
           tax_pack_version, tax_decision_state, posted_at, posted_by, created_by
         ) VALUES (
           $1, $2, 'SALES_INVOICE', 'POSTED', 'INV-LEGACY-1', 'M63-LEGACY-0001', 'M63',
           $3, '2026-01-15', '2026-01-15', 'Pre-0033 legacy invoice', 100000, 100000,
           'bd-2026-v1', 'SUPPORTED', '2026-01-15T10:00:00Z', $4, $4
         ) RETURNING id`,
        [alphaId, alphaBranch.rows[0]!.id, legacyParty.rows[0]!.id, userIds.alphaAccountant],
      );
      const legacyReceipt = await pool.query<{ id: string }>(
        `INSERT INTO sales_receipts (
           company_id, branch_id, status, receipt_number, receipt_date,
           party_id, bank_account_id, amount_poisha, journal_id, idempotency_key, created_by
         ) VALUES (
           $1, $2, 'POSTED', 'REC-LEGACY-1', '2026-01-20',
           $3, $4, 100000, $5, 'legacy-rec-0033-1', $6
         ) RETURNING id`,
        [
          alphaId,
          alphaBranch.rows[0]!.id,
          legacyParty.rows[0]!.id,
          legacyBank1.rows[0]!.id,
          alphaJournal.rows[0]!.id,
          userIds.alphaAccountant,
        ],
      );
      const legacyAlloc = await pool.query<{ id: string }>(
        `INSERT INTO sales_receipt_allocations (
           company_id, receipt_id, document_id, amount_poisha, write_off_poisha, created_by
         ) VALUES ($1, $2, $3, 100000, 0, $4)
         RETURNING id`,
        [alphaId, legacyReceipt.rows[0]!.id, legacyInvoice.rows[0]!.id, userIds.alphaAccountant],
      );
      await pool.query(
        `INSERT INTO mfs_webhook_events (
           company_id, provider, external_trx_id, invoice_id, gross_amount_poisha,
           mdr_fee_bps, mdr_fee_poisha, net_settled_poisha, signature_verified, journal_id, raw_payload
         ) VALUES
           ($1, 'BKASH', 'LEGACY-LINKED-1', $2, 100000, 100, 1000, 99000, true, $3, '{"legacy":true}'),
           ($1, 'NAGAD', 'LEGACY-UNLINKED-1', NULL, 50000, 100, 500, 49500, true, $3, '{"legacy":false}')`,
        [alphaId, legacyInvoice.rows[0]!.id, alphaJournal.rows[0]!.id],
      );
      await pool.query(
        `INSERT INTO accounts (company_id, code, name_en, account_type, sub_category, created_by, updated_by)
         VALUES
           ($1, '5610', 'Current & Deferred Corporate Income Tax', 'EXPENSE', 'TAX_EXPENSE', $2, $2),
           ($1, '5520', 'Deferred Tax Expense', 'EXPENSE', 'TAX_EXPENSE', $2, $2)`,
        [alphaId, userIds.alphaAccountant],
      );

      const preUpgrade = await captureControlSnapshot(pool);
      expect(preUpgrade.migrations).toHaveLength(28);
      expect(preUpgrade.companyTotals.every((total) => total.signedNetPoisha === '0')).toBe(true);

      const upgrade = await migrateUp({ pool, nodeEnv: 'test' });
      expect(upgrade.applied).toEqual([
        '0029_p0_hash_chain_immutability_and_cleanup',
        '0030_p02_client_scopes_and_payroll_roles',
        '0031_p03_posting_identity_close_and_digest_v2',
        '0032_p04_bank_reconciliation_evidence',
        '0033_p05_mfs_suspense_po_grn_and_dated_ar',
        '0034_p06_payroll_eligibility_snapshots_and_settlement',
        '0035_p07_dated_stock_count_and_production_variance',
        '0036_p07b_fixed_asset_history',
        '0037_settlement_idempotency_fingerprints',
        '0038_account_statement_metadata',
        '0039_tenant_rls_policies',
        '0040_account_period_balances',
        '0041_attachments_vault',
        '0042_enterprise_identity_mfa_sso',
        '0043_custom_roles_and_abac',
        '0044_api_keys_oauth_webhooks',
      ]);
      expect(upgrade.alreadyApplied).toBe(28);

      const upgradeStatus = await migrationStatus({ pool, nodeEnv: 'test' });
      expect(upgradeStatus).toHaveLength(44);
      expect(upgradeStatus.every((row) => row.applied && row.checksumMatches)).toBe(true);

      const upgradeRerun = await migrateUp({ pool, nodeEnv: 'test' });
      expect(upgradeRerun.applied).toEqual([]);
      expect(upgradeRerun.alreadyApplied).toBe(44);

      const postUpgrade = await captureControlSnapshot(pool);
      expect(postUpgrade.migrations).toEqual(cleanSnapshot.migrations);
      expect(postUpgrade.tables).toEqual(cleanSnapshot.tables);
      expect(postUpgrade.signedBalances).toEqual(preUpgrade.signedBalances);
      expect(postUpgrade.companyTotals).toEqual(preUpgrade.companyTotals);
      expect(postUpgrade.periods).toEqual(preUpgrade.periods);
      expect(postUpgrade.closeRuns).toEqual(preUpgrade.closeRuns);
      expect(postUpgrade.grants).toEqual(preUpgrade.grants);

      const backfilledTaxAccounts = await pool.query<{ code: string; tax_classification: string }>(
        `SELECT code, tax_classification
           FROM accounts
          WHERE company_id = $1 AND code IN ('5520', '5610')
          ORDER BY code ASC`,
        [alphaId],
      );
      expect(backfilledTaxAccounts.rows).toEqual([
        { code: '5520', tax_classification: 'DEFERRED_TAX' },
        { code: '5610', tax_classification: 'CURRENT_TAX' },
      ]);

      const backfilledRecons = await pool.query<{
        bank_account_id: string;
        period_id: string;
        status: string;
        assurance_level: string;
        closing_balance_source: string;
      }>(
        `SELECT bank_account_id, period_id, status, assurance_level, closing_balance_source
           FROM bank_reconciliations
          WHERE company_id = $1
          ORDER BY prepared_at ASC`,
        [alphaId],
      );
      expect(backfilledRecons.rows).toEqual([
        {
          bank_account_id: legacyBank1.rows[0]!.id,
          period_id: alphaSetup.periodByKey.jan,
          status: 'LOCKED',
          assurance_level: 'CLOSING_BALANCE_PROVED',
          closing_balance_source: 'STATEMENT_LINES',
        },
        {
          bank_account_id: legacyBank1.rows[0]!.id,
          period_id: alphaSetup.periodByKey.feb,
          status: 'REVIEWED',
          assurance_level: 'UNPROVED',
          closing_balance_source: 'NONE',
        },
        {
          bank_account_id: legacyBank2.rows[0]!.id,
          period_id: alphaSetup.periodByKey.feb,
          status: 'REVIEWED',
          assurance_level: 'MOVEMENT_ONLY_QUALIFIED',
          closing_balance_source: 'NONE',
        },
      ]);

      const febPeriodRow = await pool.query<{ id: string; code: string; start_date: Date; end_date: Date }>(
        `SELECT id, code, start_date, end_date FROM periods WHERE company_id = $1 AND id = $2`,
        [alphaId, alphaSetup.periodByKey.feb],
      );
      const febCloseCheck = await buildCloseChecks(pool, alphaId, febPeriodRow.rows[0]!);
      const bankCheck = febCloseCheck.checks.find((check) => check.key === 'BANK_RECONCILIATION');
      expect(bankCheck).toMatchObject({
        key: 'BANK_RECONCILIATION',
        applicable: true,
        blocking: true,
        passed: false,
      });

      const postedSeqs = await pool.query<{ company_id: string; hash_seq: string | null; hash_version: number }>(
        `SELECT company_id, hash_seq::text, hash_version
           FROM journals
          WHERE status IN ('POSTED', 'REVERSED')
          ORDER BY posted_at ASC NULLS LAST, journal_number ASC NULLS LAST, id ASC`,
      );
      expect(postedSeqs.rows).toHaveLength(5);
      let prevSeq = 0n;
      for (const row of postedSeqs.rows) {
        expect(row.hash_seq).not.toBeNull();
        expect(row.hash_version).toBe(1);
        const seq = BigInt(row.hash_seq!);
        expect(seq > prevSeq).toBe(true);
        prevSeq = seq;
      }

      const backfilledAlloc = await pool.query<{ allocation_date: string }>(
        `SELECT allocation_date::text AS allocation_date FROM sales_receipt_allocations WHERE id = $1`,
        [legacyAlloc.rows[0]!.id],
      );
      expect(backfilledAlloc.rows[0]?.allocation_date).toBe('2026-01-20');

      await expect(
        pool.query(`UPDATE sales_receipt_allocations SET allocation_date = '2026-01-21' WHERE id = $1`, [
          legacyAlloc.rows[0]!.id,
        ]),
      ).rejects.toMatchObject({ code: '55000' });

      const backfilledMfs = await pool.query<{ external_trx_id: string; settlement_status: string }>(
        `SELECT external_trx_id, settlement_status
           FROM mfs_webhook_events
          WHERE company_id = $1
          ORDER BY external_trx_id ASC`,
        [alphaId],
      );
      expect(backfilledMfs.rows).toEqual([
        { external_trx_id: 'LEGACY-LINKED-1', settlement_status: 'ALLOCATED' },
        { external_trx_id: 'LEGACY-UNLINKED-1', settlement_status: 'LEGACY_UNLINKED' },
      ]);

      const supplierParty = await pool.query<{ id: string }>(
        `INSERT INTO parties (company_id, code, name_en, type, status, created_by, updated_by)
         VALUES ($1, 'SUP-LEGACY', 'Legacy PO Supplier', 'SUPPLIER', 'ACTIVE', $2, $2)
         RETURNING id`,
        [alphaId, userIds.alphaAccountant],
      );
      const legacyWarehouse = await pool.query<{ id: string }>(
        `INSERT INTO warehouses (company_id, branch_id, code, name_en, status, created_by, updated_by)
         VALUES ($1, $2, 'WH-LEGACY', 'Legacy Warehouse', 'ACTIVE', $3, $3)
         RETURNING id`,
        [alphaId, alphaBranch.rows[0]!.id, userIds.alphaAccountant],
      );
      const alphaAccounts = await pool.query<{ id: string; code: string }>(
        `SELECT id, code FROM accounts WHERE company_id = $1 AND code IN ('1010', '5000')`,
        [alphaId],
      );
      const invAccId = alphaAccounts.rows.find((r) => r.code === '1010')!.id;
      const expAccId = alphaAccounts.rows.find((r) => r.code === '5000')!.id;
      const itemA = await pool.query<{ id: string }>(
        `INSERT INTO items (company_id, sku, name_en, unit, is_stock_item, inventory_account_id, expense_account_id, created_by, updated_by)
         VALUES ($1, 'ITM-0033-A', 'Cotton Roll 0033', 'KG', true, $2, $3, $4, $4)
         RETURNING id`,
        [alphaId, invAccId, expAccId, userIds.alphaAccountant],
      );
      const itemB = await pool.query<{ id: string }>(
        `INSERT INTO items (company_id, sku, name_en, unit, is_stock_item, inventory_account_id, expense_account_id, created_by, updated_by)
         VALUES ($1, 'ITM-0033-B', 'Polyester Roll 0033', 'KG', true, $2, $3, $4, $4)
         RETURNING id`,
        [alphaId, invAccId, expAccId, userIds.alphaAccountant],
      );
      const legacyPo = await pool.query<{ id: string }>(
        `INSERT INTO purchase_orders (company_id, branch_id, po_number, po_date, party_id, status, created_by)
         VALUES ($1, $2, 'PO-LEGACY-1', '2026-01-15', $3, 'OPEN', $4)
         RETURNING id`,
        [alphaId, alphaBranch.rows[0]!.id, supplierParty.rows[0]!.id, userIds.alphaAccountant],
      );
      const legacyPoLine = await pool.query<{ id: string }>(
        `INSERT INTO purchase_order_lines (
           company_id, po_id, line_no, item_id, description_en, quantity, unit, unit_price_poisha
         ) VALUES ($1, $2, 1, $3, 'Cotton Roll 0033', 10, 'KG', 10000)
         RETURNING id`,
        [alphaId, legacyPo.rows[0]!.id, itemA.rows[0]!.id],
      );
      const legacyGrn = await pool.query<{ id: string }>(
        `INSERT INTO goods_received_notes (
           company_id, branch_id, grn_number, grn_date, po_id, party_id, warehouse_id, status, created_by
         ) VALUES ($1, $2, 'GRN-LEGACY-1', '2026-01-16', $3, $4, $5, 'RECEIVED', $6)
         RETURNING id`,
        [
          alphaId,
          alphaBranch.rows[0]!.id,
          legacyPo.rows[0]!.id,
          supplierParty.rows[0]!.id,
          legacyWarehouse.rows[0]!.id,
          userIds.alphaAccountant,
        ],
      );
      await expect(
        pool.query(
          `INSERT INTO goods_received_note_lines (
             company_id, grn_id, po_line_id, line_no, item_id, description_en,
             quantity_received, quantity_accepted, unit, unit_cost_poisha
           ) VALUES ($1, $2, $3, 1, $4, 'Polyester Roll 0033', 5, 5, 'KG', 10000)`,
          [alphaId, legacyGrn.rows[0]!.id, legacyPoLine.rows[0]!.id, itemB.rows[0]!.id],
        ),
      ).rejects.toMatchObject({ code: '23514' });
      await expect(
        pool.query(
          `INSERT INTO goods_received_note_lines (
             company_id, grn_id, po_line_id, line_no, item_id, description_en,
             quantity_received, quantity_accepted, unit, unit_cost_poisha
           ) VALUES ($1, $2, $3, 1, $4, 'Cotton Roll 0033', 5, 5, 'PCS', 10000)`,
          [alphaId, legacyGrn.rows[0]!.id, legacyPoLine.rows[0]!.id, itemA.rows[0]!.id],
        ),
      ).rejects.toMatchObject({ code: '23514' });
      await expect(
        pool.query(
          `INSERT INTO goods_received_note_lines (
             company_id, grn_id, po_line_id, line_no, item_id, description_en,
             quantity_received, quantity_accepted, unit, unit_cost_poisha
           ) VALUES ($1, $2, $3, 1, $4, 'Cotton Roll 0033', 5, 5, 'kg', 10000)`,
          [alphaId, legacyGrn.rows[0]!.id, legacyPoLine.rows[0]!.id, itemA.rows[0]!.id],
        ),
      ).resolves.toMatchObject({ rowCount: 1 });
    } finally {
      await upgradeDb.cleanup();
      await cleanDb.cleanup();
    }
  }, 120_000);

  it('seeds a reusable two-company, two-branch, two-period baseline fixture with role visibility and approved close', async () => {
    const db = await createTestDatabase();
    let app: Awaited<ReturnType<typeof buildApp>> | undefined;

    try {
      await migrateUp({ pool: db.pool, nodeEnv: 'test' });
      const config = testConfig(db.url, { AUTH_RATE_LIMIT_MAX_ATTEMPTS: '10000' });
      app = await buildApp({ config, pool: db.pool, logger: createLogger(config) });

      const fixture = await seedBaselineFixture(db.pool, app);
      expect(fixture.companies.alpha.legalName).toBe('Company Alpha Ltd');
      expect(fixture.companies.beta.legalName).toBe('Company Beta Ltd');
      expect(fixture.companies.alpha.branches.hq.isPrincipal).toBe(true);
      expect(fixture.companies.alpha.branches.ctg.isPrincipal).toBe(false);
      expect(fixture.companies.beta.branches.hq.isPrincipal).toBe(true);
      expect(fixture.companies.beta.branches.ctg.isPrincipal).toBe(false);
      expect(fixture.companies.alpha.periods.all.length).toBeGreaterThanOrEqual(2);
      expect(fixture.companies.beta.periods.all.length).toBeGreaterThanOrEqual(2);

      const snapshot = await captureControlSnapshot(db.pool);
      expect(snapshot.companies.map((company) => company.legalName)).toEqual(['Company Alpha Ltd', 'Company Beta Ltd']);
      expect(snapshot.branches).toHaveLength(4);
      expect(snapshot.companyTotals).toHaveLength(2);
      for (const total of snapshot.companyTotals) {
        expect(BigInt(total.debitPoisha) > 0n).toBe(true);
        expect(total.debitPoisha).toBe(total.creditPoisha);
        expect(total.signedNetPoisha).toBe('0');
      }

      const alphaJanPeriod = snapshot.periods.find(
        (period) => period.companyId === fixture.companies.alpha.id && period.code === '2026-01',
      );
      const alphaFebPeriod = snapshot.periods.find(
        (period) => period.companyId === fixture.companies.alpha.id && period.code === '2026-02',
      );
      const betaJanPeriod = snapshot.periods.find(
        (period) => period.companyId === fixture.companies.beta.id && period.code === '2026-01',
      );
      const betaFebPeriod = snapshot.periods.find(
        (period) => period.companyId === fixture.companies.beta.id && period.code === '2026-02',
      );
      expect(alphaJanPeriod?.status).toBe('LOCKED');
      expect(alphaFebPeriod?.status).toBe('OPEN');
      expect(betaJanPeriod?.status).toBe('OPEN');
      expect(betaFebPeriod?.status).toBe('OPEN');

      expect(snapshot.closeRuns).toHaveLength(1);
      const closeRun = snapshot.closeRuns[0]!;
      expect(closeRun.companyId).toBe(fixture.companies.alpha.id);
      expect(closeRun.periodCode).toBe('2026-01');
      expect(closeRun.status).toBe('APPROVED');
      expect(closeRun.decidedBy).toBeTruthy();
      expect(closeRun.decidedBy).not.toBe(closeRun.preparedBy);
      expect(closeRun.decidedBy).not.toBe(closeRun.submittedBy);

      const expectedVisibility: Array<{
        user: (typeof fixture.users)[keyof typeof fixture.users];
        expectedCompanies: Array<{ id: string; role: string }>;
      }> = [
        {
          user: fixture.users.owner,
          expectedCompanies: [
            { id: fixture.companies.alpha.id, role: 'OWNER' },
            { id: fixture.companies.beta.id, role: 'OWNER' },
          ],
        },
        {
          user: fixture.users.controller,
          expectedCompanies: [
            { id: fixture.companies.alpha.id, role: 'CONTROLLER' },
            { id: fixture.companies.beta.id, role: 'CONTROLLER' },
          ],
        },
        {
          user: fixture.users.alphaAccountant,
          expectedCompanies: [{ id: fixture.companies.alpha.id, role: 'ACCOUNTANT' }],
        },
        {
          user: fixture.users.alphaOperator,
          expectedCompanies: [{ id: fixture.companies.alpha.id, role: 'OPERATOR' }],
        },
        {
          user: fixture.users.alphaAuditor,
          expectedCompanies: [{ id: fixture.companies.alpha.id, role: 'AUDITOR' }],
        },
        {
          user: fixture.users.betaAccountant,
          expectedCompanies: [{ id: fixture.companies.beta.id, role: 'ACCOUNTANT' }],
        },
      ];

      for (const check of expectedVisibility) {
        const me = await app.inject({
          method: 'GET',
          url: '/api/v1/auth/me',
          headers: authHeaders(check.user.cookies),
        });
        expect(me.statusCode).toBe(200);
        const body = me.json();
        expect(
          body.companies.map((company: { id: string; role: string }) => ({ id: company.id, role: company.role })),
        ).toEqual(check.expectedCompanies);
      }

      const freshHashVersions = await db.pool.query<{ hash_version: number }>(
        `SELECT DISTINCT hash_version FROM journals WHERE status IN ('POSTED', 'REVERSED')`,
      );
      expect(freshHashVersions.rows).toEqual([{ hash_version: 2 }]);
    } finally {
      await app?.close();
      await db.cleanup();
    }
  }, 120_000);

  it('upgrades 0033 payroll runs to HISTORIC_UNKNOWN and enforces 0034 frozen snapshot immutability', async () => {
    const isolated = await createTestDatabase();
    try {
      await migrateUp({
        pool: isolated.pool,
        nodeEnv: 'test',
        to: '0033_p05_mfs_suspense_po_grn_and_dated_ar',
      });
      const pool = isolated.pool;

      const orgRes = await pool.query<{ id: string }>(
        `INSERT INTO organisations (name) VALUES ('Card06 Upgrade Org') RETURNING id`,
      );
      const organisationId = orgRes.rows[0]!.id;
      const userRes = await pool.query<{ id: string }>(
        `INSERT INTO users (email, name, status, email_verified_at)
         VALUES ('payroll.upgrade@example.test', 'Payroll Upgrade User', 'ACTIVE', now()) RETURNING id`,
      );
      const userId = userRes.rows[0]!.id;
      const companyRes = await pool.query<{ id: string }>(
        `INSERT INTO companies (organisation_id, legal_name, status)
         VALUES ($1, 'Card06 Payroll Upgrade Co', 'ACTIVE') RETURNING id`,
        [organisationId],
      );
      const companyId = companyRes.rows[0]!.id;

      const fyRes = await pool.query<{ id: string }>(
        `INSERT INTO fiscal_years (company_id, label, start_date, end_date, status)
         VALUES ($1, 'FY 2026-27', '2026-07-01', '2027-06-30', 'OPEN') RETURNING id`,
        [companyId],
      );
      const fyId = fyRes.rows[0]!.id;
      const periodRes = await pool.query<{ id: string }>(
        `INSERT INTO periods (company_id, fiscal_year_id, code, label, start_date, end_date, status)
         VALUES ($1, $2, '2026-10', 'October 2026', '2026-10-01', '2026-10-31', 'OPEN') RETURNING id`,
        [companyId, fyId],
      );
      const periodId = periodRes.rows[0]!.id;
      const period2Res = await pool.query<{ id: string }>(
        `INSERT INTO periods (company_id, fiscal_year_id, code, label, start_date, end_date, status)
         VALUES ($1, $2, '2026-11', 'November 2026', '2026-11-01', '2026-11-30', 'OPEN') RETURNING id`,
        [companyId, fyId],
      );
      const period2Id = period2Res.rows[0]!.id;

      const empRes = await pool.query<{ id: string }>(
        `INSERT INTO payroll_employees (
           company_id, employee_code, name_en, worker_classification, joining_date,
           basic_salary_poisha, hra_poisha, medical_poisha, conveyance_poisha,
           pf_enrolled, pf_rate_bps, payment_channel, bank_name, bank_account_number, bank_routing_number, status
         ) VALUES (
           $1, 'EMP-HIST-1', 'Historic Employee', 'PERMANENT', '2026-01-01',
           5000000, 2500000, 500000, 500000, true, 1000, 'BANK', 'BRAC Bank', '1234567890', '060261726', 'ACTIVE'
         ) RETURNING id`,
        [companyId],
      );
      const employeeId = empRes.rows[0]!.id;

      const historicRunRes = await pool.query<{ id: string }>(
        `INSERT INTO payroll_runs (
           company_id, period_id, batch_date, total_basic_poisha, total_gross_poisha,
           net_payable_poisha, status, approved_by, approved_at, created_by
         ) VALUES ($1, $2, '2026-10-31', 5000000, 8500000, 8000000, 'APPROVED', $3, now(), $3) RETURNING id`,
        [companyId, periodId, userId],
      );
      const historicRunId = historicRunRes.rows[0]!.id;

      const historicLineRes = await pool.query<{ id: string }>(
        `INSERT INTO payroll_run_lines (
           company_id, run_id, employee_id, basic_poisha, hra_poisha, medical_poisha,
           conveyance_poisha, gross_pay_poisha, pf_employee_poisha, pf_employer_poisha, net_pay_poisha
         ) VALUES ($1, $2, $3, 5000000, 2500000, 500000, 500000, 8500000, 500000, 500000, 8000000) RETURNING id`,
        [companyId, historicRunId, employeeId],
      );
      const historicLineId = historicLineRes.rows[0]!.id;

      const upgrade0034 = await migrateUp({
        pool,
        nodeEnv: 'test',
        to: '0034_p06_payroll_eligibility_snapshots_and_settlement',
      });
      expect(upgrade0034.applied).toEqual(['0034_p06_payroll_eligibility_snapshots_and_settlement']);

      const taxRuleCheck = await pool.query<{ version_code: string; effective_from: Date }>(
        `SELECT version_code, effective_from FROM payroll_tax_rule_versions WHERE company_id IS NULL AND version_code = 'bd-ita-2023-fa-2024'`,
      );
      expect(taxRuleCheck.rows).toHaveLength(1);

      const histRunAfter = await pool.query<{ payout_snapshot_status: string }>(
        `SELECT payout_snapshot_status FROM payroll_runs WHERE id = $1`,
        [historicRunId],
      );
      expect(histRunAfter.rows[0]?.payout_snapshot_status).toBe('HISTORIC_UNKNOWN');

      const histLineAfter = await pool.query<{ snapshot_status: string; period_days: number; eligible_days: number }>(
        `SELECT snapshot_status, period_days, eligible_days FROM payroll_run_lines WHERE id = $1`,
        [historicLineId],
      );
      expect(histLineAfter.rows[0]).toEqual({
        snapshot_status: 'HISTORIC_UNKNOWN',
        period_days: 31,
        eligible_days: 31,
      });

      const frozenRunRes = await pool.query<{ id: string }>(
        `INSERT INTO payroll_runs (
           company_id, period_id, batch_date, status, payout_snapshot_status, payout_snapshot_frozen_at,
           payout_snapshot_hash, approved_by, approved_at, created_by
         ) VALUES ($1, $2, '2026-11-30', 'APPROVED', 'FROZEN', now(), 'hash-0034-check', $3, now(), $3) RETURNING id`,
        [companyId, period2Id, userId],
      );
      const frozenLineRes = await pool.query<{ id: string }>(
        `INSERT INTO payroll_run_lines (
           company_id, run_id, employee_id, period_days, eligible_days, effective_start_date, effective_end_date,
           basic_poisha, hra_poisha, medical_poisha, conveyance_poisha, gross_pay_poisha, net_pay_poisha,
           snapshot_employee_code, snapshot_name_en, snapshot_payment_channel, snapshot_bank_account_number,
           snapshot_status, snapshot_frozen_at
         ) VALUES (
           $1, $2, $3, 30, 30, '2026-11-01', '2026-11-30',
           5000000, 2500000, 500000, 500000, 8500000, 8000000,
           'EMP-HIST-1', 'Historic Employee', 'BANK', '1234567890', 'FROZEN_AT_APPROVAL', now()
         ) RETURNING id`,
        [companyId, frozenRunRes.rows[0]!.id, employeeId],
      );
      await expect(
        pool.query(`UPDATE payroll_run_lines SET snapshot_bank_account_number = 'TAMPERED' WHERE id = $1`, [
          frozenLineRes.rows[0]!.id,
        ]),
      ).rejects.toMatchObject({ code: '55000' });
      await expect(
        pool.query(`UPDATE payroll_run_lines SET basic_poisha = 100 WHERE id = $1`, [frozenLineRes.rows[0]!.id]),
      ).rejects.toMatchObject({ code: '55000' });

      await pool.query(`UPDATE payroll_runs SET status = 'POSTED' WHERE id = $1`, [frozenRunRes.rows[0]!.id]);
      await expect(
        pool.query(`DELETE FROM payroll_run_lines WHERE id = $1`, [frozenLineRes.rows[0]!.id]),
      ).rejects.toMatchObject({ code: '55000' });
    } finally {
      await isolated.cleanup();
    }
  }, 90_000);

  it('upgrades 0034 stock counts and production batches and enforces 0035 ingredient snapshot immutability', async () => {
    const isolated = await createTestDatabase();
    try {
      await migrateUp({
        pool: isolated.pool,
        nodeEnv: 'test',
        to: '0034_p06_payroll_eligibility_snapshots_and_settlement',
      });
      const pool = isolated.pool;

      const orgRes = await pool.query<{ id: string }>(
        `INSERT INTO organisations (name) VALUES ('Card07 Upgrade Org') RETURNING id`,
      );
      const organisationId = orgRes.rows[0]!.id;
      const userRes = await pool.query<{ id: string }>(
        `INSERT INTO users (email, name, status, email_verified_at)
         VALUES ('inv.upgrade@example.test', 'Inventory Upgrade User', 'ACTIVE', now()) RETURNING id`,
      );
      const userId = userRes.rows[0]!.id;
      const companyRes = await pool.query<{ id: string }>(
        `INSERT INTO companies (organisation_id, legal_name, status)
         VALUES ($1, 'Card07 Upgrade Co', 'ACTIVE') RETURNING id`,
        [organisationId],
      );
      const companyId = companyRes.rows[0]!.id;

      const invAccRes = await pool.query<{ id: string }>(
        `INSERT INTO accounts (
           company_id, code, name_en, account_type, sub_category, ifrs_category, control_subledger, currency, is_active
         ) VALUES ($1, '1310', 'Inventory Control', 'ASSET', 'CURRENT_ASSET', 'NA_BALANCE_SHEET', 'INVENTORY', 'BDT', true)
         RETURNING id`,
        [companyId],
      );
      const cogsAccRes = await pool.query<{ id: string }>(
        `INSERT INTO accounts (
           company_id, code, name_en, account_type, sub_category, ifrs_category, control_subledger, currency, is_active
         ) VALUES ($1, '5100', 'Cost of Goods Sold', 'EXPENSE', 'COST_OF_SALES', 'OPERATING', 'NONE', 'BDT', true)
         RETURNING id`,
        [companyId],
      );
      const varAccRes = await pool.query<{ id: string }>(
        `INSERT INTO accounts (
           company_id, code, name_en, account_type, sub_category, ifrs_category, control_subledger, currency, is_active
         ) VALUES ($1, '5200', 'Inventory Variance', 'EXPENSE', 'OPERATING_EXPENSE', 'OPERATING', 'NONE', 'BDT', true)
         RETURNING id`,
        [companyId],
      );
      const whRes = await pool.query<{ id: string }>(
        `INSERT INTO warehouses (company_id, code, name_en, status)
         VALUES ($1, 'MAIN', 'Main Warehouse', 'ACTIVE') RETURNING id`,
        [companyId],
      );
      const rawARes = await pool.query<{ id: string }>(
        `INSERT INTO items (
           company_id, sku, name_en, unit, is_stock_item, default_tax_category, inventory_account_id, expense_account_id, status
         ) VALUES ($1, 'RM-0034-A', 'Raw Material A', 'kg', true, 'STANDARD_15', $2, $3, 'ACTIVE') RETURNING id`,
        [companyId, invAccRes.rows[0]!.id, cogsAccRes.rows[0]!.id],
      );
      const rawBRes = await pool.query<{ id: string }>(
        `INSERT INTO items (
           company_id, sku, name_en, unit, is_stock_item, default_tax_category, inventory_account_id, expense_account_id, status
         ) VALUES ($1, 'RM-0034-B', 'Raw Material B', 'kg', true, 'STANDARD_15', $2, $3, 'ACTIVE') RETURNING id`,
        [companyId, invAccRes.rows[0]!.id, cogsAccRes.rows[0]!.id],
      );
      const fgRes = await pool.query<{ id: string }>(
        `INSERT INTO items (
           company_id, sku, name_en, unit, is_stock_item, default_tax_category, inventory_account_id, expense_account_id, status
         ) VALUES ($1, 'FG-0034-1', 'Finished Good 1', 'Pcs', true, 'STANDARD_15', $2, $3, 'ACTIVE') RETURNING id`,
        [companyId, invAccRes.rows[0]!.id, cogsAccRes.rows[0]!.id],
      );

      const fyRes = await pool.query<{ id: string }>(
        `INSERT INTO fiscal_years (company_id, label, start_date, end_date, status)
         VALUES ($1, 'FY 2026-27', '2026-07-01', '2027-06-30', 'OPEN') RETURNING id`,
        [companyId],
      );
      const periodRes = await pool.query<{ id: string }>(
        `INSERT INTO periods (company_id, fiscal_year_id, code, label, start_date, end_date, status)
         VALUES ($1, $2, '2026-11', 'November 2026', '2026-11-01', '2026-11-30', 'OPEN') RETURNING id`,
        [companyId, fyRes.rows[0]!.id],
      );
      const journalRes = await pool.query<{ id: string }>(
        `INSERT INTO journals (
           company_id, period_id, document_date, posting_date, narration_en, source_module, status, created_by
         ) VALUES ($1, $2, '2026-11-05', '2026-11-05', 'Legacy count journal', 'INVENTORY', 'DRAFT', $3) RETURNING id`,
        [companyId, periodRes.rows[0]!.id, userId],
      );
      const countSessRes = await pool.query<{ id: string }>(
        `INSERT INTO stock_count_sessions (
           company_id, count_number, count_date, warehouse_id, variance_account_id,
           status, total_shortage_poisha, net_variance_poisha, idempotency_key, created_by
         ) VALUES ($1, 'CNT-2026-0001', '2026-11-05', $2, $3, 'POSTED', 10000, -10000, 'legacy-cnt-1', $4)
         RETURNING id`,
        [companyId, whRes.rows[0]!.id, varAccRes.rows[0]!.id, userId],
      );
      await pool.query(
        `INSERT INTO stock_count_lines (
           company_id, session_id, line_no, item_id, system_qty, counted_qty, variance_qty,
           unit_cost_poisha, variance_value_poisha, journal_id
         ) VALUES ($1, $2, 1, $3, 10, 9, -1, 10000, -10000, $4)`,
        [companyId, countSessRes.rows[0]!.id, rawARes.rows[0]!.id, journalRes.rows[0]!.id],
      );

      const declRes = await pool.query<{ id: string }>(
        `INSERT INTO mushak_43_declarations (
           company_id, declaration_number, finished_item_id, output_quantity, output_unit,
           effective_from, status, total_rm_cost_poisha, declared_price_poisha
         ) VALUES ($1, 'M43-2026-0001', $2, 1.0000, 'Pcs', '2026-07-01', 'APPROVED', 20000, 23000) RETURNING id`,
        [companyId, fgRes.rows[0]!.id],
      );
      await pool.query(
        `INSERT INTO mushak_43_ingredients (
           company_id, declaration_id, raw_item_id, net_quantity, wastage_bps, gross_quantity, unit,
           rate_per_unit_poisha, total_cost_poisha
         ) VALUES
           ($1, $2, $3, 1.0000, 0, 1.0000, 'kg', 10000, 10000),
           ($1, $2, $4, 1.0000, 0, 1.0000, 'kg', 10000, 10000)`,
        [companyId, declRes.rows[0]!.id, rawARes.rows[0]!.id, rawBRes.rows[0]!.id],
      );
      const batchRes = await pool.query<{ id: string }>(
        `INSERT INTO production_batches (
           company_id, batch_number, declaration_id, finished_item_id, warehouse_id,
           batch_date, batch_quantity, status, total_rm_cost_poisha, total_cost_poisha, unit_cost_poisha, executed_by
         ) VALUES ($1, 'PB-2026-0001', $2, $3, $4, '2026-11-05', 1.0000, 'COMPLETED', 20000, 20000, 20000, $5)
         RETURNING id`,
        [companyId, declRes.rows[0]!.id, fgRes.rows[0]!.id, whRes.rows[0]!.id, userId],
      );
      const batchId = batchRes.rows[0]!.id;
      const batchMovRes = await pool.query<{ id: string }>(
        `INSERT INTO stock_movements (
           company_id, command_id, movement_no, idempotency_key, movement_type, movement_date,
           item_id, warehouse_id, quantity, unit_cost_poisha, value_poisha, balance_after_quantity,
           balance_after_value_poisha, source_type, source_ref, source_doc_id, created_by
         ) VALUES
           ($1, $2, 1, 'legacy-mfg-key-1', 'ISSUE', '2026-11-05', $3, $5, 1.0000, 12000, 12000, 0, 0, 'MANUFACTURING', 'PB-2026-0001', $2, $6),
           ($1, $2, 2, 'legacy-mfg-key-1', 'ISSUE', '2026-11-05', $4, $5, 1.0000, 8000, 8000, 0, 0, 'MANUFACTURING', 'PB-2026-0001', $2, $6)
         RETURNING id`,
        [companyId, batchId, rawARes.rows[0]!.id, rawBRes.rows[0]!.id, whRes.rows[0]!.id, userId],
      );

      const upgrade0035 = await migrateUp({
        pool,
        nodeEnv: 'test',
        to: '0035_p07_dated_stock_count_and_production_variance',
      });
      expect(upgrade0035.applied).toEqual(['0035_p07_dated_stock_count_and_production_variance']);

      const upgradedSession = await pool.query<{ journal_id: string | null }>(
        `SELECT journal_id FROM stock_count_sessions WHERE id = $1`,
        [countSessRes.rows[0]!.id],
      );
      expect(upgradedSession.rows[0]?.journal_id).toBe(journalRes.rows[0]!.id);

      const upgradedBatch = await pool.query<{
        idempotency_key: string | null;
        declared_rm_cost_poisha: string;
        overall_price_drift_bps: number;
        max_price_drift_bps: number;
        price_drift_exceeded: boolean;
        variance_snapshot_status: string;
      }>(
        `SELECT idempotency_key, declared_rm_cost_poisha::text, overall_price_drift_bps,
                max_price_drift_bps, price_drift_exceeded, variance_snapshot_status
           FROM production_batches WHERE id = $1`,
        [batchId],
      );
      expect(upgradedBatch.rows[0]).toEqual({
        idempotency_key: 'legacy-mfg-key-1',
        declared_rm_cost_poisha: '20000',
        overall_price_drift_bps: 0,
        max_price_drift_bps: 2000,
        price_drift_exceeded: true,
        variance_snapshot_status: 'LEGACY_ESTIMATED',
      });

      const snapRes = await pool.query<{ id: string }>(
        `INSERT INTO production_batch_ingredients (
           company_id, batch_id, line_no, raw_item_id, required_net_quantity, required_gross_quantity,
           declared_unit_rate_poisha, declared_cost_poisha, actual_unit_cost_poisha, actual_cost_poisha,
           cost_variance_poisha, price_drift_bps, price_drift_exceeded, stock_movement_id
         ) VALUES (
           $1, $2, 1, $3, 1.0000, 1.0000, 10000, 10000, 12000, 12000, 2000, 2000, true, $4
         ) RETURNING id`,
        [companyId, batchId, rawARes.rows[0]!.id, batchMovRes.rows[0]!.id],
      );
      await expect(
        pool.query(`UPDATE production_batch_ingredients SET price_drift_bps = 0 WHERE id = $1`, [snapRes.rows[0]!.id]),
      ).rejects.toMatchObject({ code: '55000' });
      await expect(
        pool.query(`DELETE FROM production_batch_ingredients WHERE id = $1`, [snapRes.rows[0]!.id]),
      ).rejects.toMatchObject({ code: '55000' });
    } finally {
      await isolated.cleanup();
    }
  }, 90_000);

  it('preserves migrations, checksums, signed balances, period/close states, and grants across pg_dump and pg_restore', async () => {
    const sourceDb = await createTestDatabase();
    const restoredDb = await createTestDatabase();
    const dumpPath = path.join(tmpdir(), `ledgervault-baseline-${randomUUID()}.dump`);
    let app: Awaited<ReturnType<typeof buildApp>> | undefined;

    const binaryMajor = (candidate: string): number => {
      try {
        const out = execFileSync(candidate, ['--version'], { encoding: 'utf8' });
        const match = /(\d+)(?:\.\d+)?/.exec(out);
        return match ? Number(match[1]) : 0;
      } catch {
        return 0;
      }
    };

    const findPostgresBinary = (name: 'pg_dump' | 'pg_restore', preferredMajor: number): string => {
      const override = process.env[name.toUpperCase()]?.trim();
      if (override) {
        if (!existsSync(override)) throw new Error(`${name} override does not exist: ${override}`);
        return override;
      }
      const candidates: string[] = [];
      try {
        const locator = execFileSync(process.platform === 'win32' ? 'where' : 'which', [name], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        });
        for (const line of locator.split(/\r?\n/)) {
          if (line.trim()) candidates.push(line.trim());
        }
      } catch {
        // Ignore missing PATH entry; check standard Windows PostgreSQL locations below.
      }
      if (process.platform === 'win32') {
        for (const rootPath of ['C:\\Program Files\\PostgreSQL', 'C:\\Program Files (x86)\\PostgreSQL']) {
          if (!existsSync(rootPath)) continue;
          for (const version of readdirSync(rootPath).filter((entry) => /^\d+$/.test(entry))) {
            candidates.push(path.join(rootPath, version, 'bin', `${name}.exe`));
          }
        }
      }
      const existing = Array.from(new Set(candidates)).filter((candidate) => existsSync(candidate));
      const exact = existing.find((candidate) => binaryMajor(candidate) === preferredMajor);
      if (exact) return exact;
      throw new Error(`No ${name} binary matching PostgreSQL server major ${preferredMajor} was found.`);
    };

    try {
      await migrateUp({ pool: sourceDb.pool, nodeEnv: 'test' });
      const config = testConfig(sourceDb.url, { AUTH_RATE_LIMIT_MAX_ATTEMPTS: '10000' });
      app = await buildApp({ config, pool: sourceDb.pool, logger: createLogger(config) });

      await seedBaselineFixture(sourceDb.pool, app);
      await app.close();
      app = undefined;

      const sourceSnapshot = await captureControlSnapshot(sourceDb.pool);
      const versionResult = await sourceDb.pool.query<{ server_version_num: string }>('SHOW server_version_num');
      const serverMajor = Math.floor(Number(versionResult.rows[0]?.server_version_num ?? 0) / 10_000);
      const pgDump = findPostgresBinary('pg_dump', serverMajor);
      const pgRestore = findPostgresBinary('pg_restore', serverMajor);

      execFileSync(pgDump, ['--format=custom', '--no-owner', '--no-privileges', `--file=${dumpPath}`, sourceDb.url], {
        encoding: 'utf8',
      });
      execFileSync(
        pgRestore,
        ['--no-owner', '--no-privileges', '--exit-on-error', `--dbname=${restoredDb.url}`, dumpPath],
        { encoding: 'utf8' },
      );

      const restoredSnapshot = await captureControlSnapshot(restoredDb.pool);
      expect(restoredSnapshot).toEqual(sourceSnapshot);
    } finally {
      if (existsSync(dumpPath)) rmSync(dumpPath, { force: true });
      await app?.close();
      await restoredDb.cleanup();
      await sourceDb.cleanup();
    }
  }, 120_000);
});
