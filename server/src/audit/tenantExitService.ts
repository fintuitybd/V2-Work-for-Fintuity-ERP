import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { writeAuditEvent } from '../auth/audit.ts';
import { readRoles } from '../auth/customRoles.ts';
import { effectiveRole, type Role } from '../auth/permissions.ts';
import { withReadOnlySnapshot } from '../db/transaction.ts';
import { AppError } from '../errors.ts';
import { verifyCompanyJournalHashChain, type JournalHashChainVerificationDto } from '../ledger/ledgerService.ts';
import { listIssuedReportVersions, type IssuedReportVersionSummaryDto } from '../reports/issuedEvidenceService.ts';
import { COMPANY_SCOPE } from './auditQueryService.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;

export interface TenantExitAuditContext {
  organisationId: string;
  companyId: string;
  actorUserId: string;
  sessionId: string;
  ip: string;
  userAgent: string | null;
  requestId: string;
}

export interface TenantExitManifest {
  formatVersion: 'fintuity-tenant-exit/v1';
  companyId: string;
  organisationId: string;
  generatedAt: string;
  snapshotAt: string;
  payrollPiiRedacted: boolean;
  digestScope: 'sha256-json-data-and-control-proofs';
  tableCounts: Record<string, number>;
  sectionDigests: {
    companyProfile: string;
    grants: string;
    chartAndMasters: string;
    ledgerAndSubledgers: string;
    payroll: string;
    controlProofs: string;
  };
  bundleSha256: string;
}

export interface TenantExitBundleResult {
  manifest: TenantExitManifest;
  bundleJson: string;
  filename: string;
}

function sha256Json(value: unknown): string {
  return createHash('sha256')
    .update(
      JSON.stringify(value, (_key, item) => (typeof item === 'bigint' ? item.toString() : item)),
      'utf8',
    )
    .digest('hex');
}

function sanitizeCompanyPayload(
  payload: Record<string, unknown> | null,
  companyId: string,
): Record<string, unknown> | null {
  if (!payload) return null;
  if (!Array.isArray(payload.companyIds)) return payload;
  return {
    ...payload,
    companyIds: payload.companyIds.filter((value) => value === companyId),
  };
}

async function queryRows(database: Queryable, sql: string, params: unknown[]): Promise<Record<string, unknown>[]> {
  const result = await database.query<Record<string, unknown>>(sql, params);
  return result.rows;
}

/**
 * Produce a single-snapshot, strictly company-scoped portable tenant exit bundle.
 * All reads run sequentially inside one REPEATABLE READ READ ONLY transaction so control proofs,
 * ledger totals, subledgers, issued report evidence, and scoped audit events match the
 * exact same snapshot. Payroll PII is redacted whenever includeSensitivePayrollPii is false.
 */
export async function generateScopedTenantExitBundle(
  pool: Pool,
  companyId: string,
  options: { includeSensitivePayrollPii: boolean },
  audit: TenantExitAuditContext,
): Promise<TenantExitBundleResult> {
  const snapshotResult = await withReadOnlySnapshot(pool, async (client) => {
    const nowRes = await client.query<{ snapshot_at: Date }>('SELECT now() AS snapshot_at');
    const snapshotAt = (nowRes.rows[0]?.snapshot_at ?? new Date()).toISOString();

    const companyRows = await queryRows(
      client,
      `SELECT id, organisation_id, legal_name, trade_name, entity_type, industry,
              tin, bin, rjsc_no, address, phone, email, reporting_framework,
              base_currency, timezone, status, created_at, updated_at
         FROM companies
        WHERE id = $1`,
      [companyId],
    );
    const company = companyRows[0];
    if (!company) {
      throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found.');
    }
    const organisationId = String(company.organisation_id);

    const branches = await queryRows(
      client,
      `SELECT id, company_id, code, name_en, name_bn, address, bin, is_principal, status, created_at, updated_at
         FROM branches
        WHERE company_id = $1
        ORDER BY code ASC, id ASC`,
      [companyId],
    );
    const fiscalYears = await queryRows(
      client,
      `SELECT id, company_id, label, start_date, end_date, status, created_at, updated_at
         FROM fiscal_years
        WHERE company_id = $1
        ORDER BY start_date ASC, id ASC`,
      [companyId],
    );
    const periods = await queryRows(
      client,
      `SELECT id, company_id, fiscal_year_id, code, label, start_date, end_date, status, closed_at, locked_at, created_at
         FROM periods
        WHERE company_id = $1
        ORDER BY start_date ASC, id ASC`,
      [companyId],
    );
    const companySettings = await queryRows(
      client,
      `SELECT company_id, key, value_json, updated_by, updated_at
         FROM company_settings
        WHERE company_id = $1
        ORDER BY key ASC`,
      [companyId],
    );
    const grantRows = await queryRows(
      client,
      `SELECT cm.id AS grant_id, m.user_id, u.email, u.name, m.role AS org_role,
              cm.role_override,cm.custom_role_id, cm.status, cm.granted_by, cm.revoked_at, cm.created_at
         FROM company_memberships cm
         JOIN memberships m ON m.id = cm.membership_id
         JOIN users u ON u.id = m.user_id
        WHERE cm.company_id = $1
        ORDER BY u.email ASC, cm.id ASC`,
      [companyId],
    );
    const accounts = await queryRows(
      client,
      `SELECT id, company_id, code, name_en, name_bn, account_type, sub_category, control_subledger, is_active, created_at
         FROM accounts
        WHERE company_id = $1
        ORDER BY code ASC, id ASC`,
      [companyId],
    );
    const bankAccounts = await queryRows(
      client,
      `SELECT id, company_id, name, kind, provider, masked_number, branch, currency, gl_account_id, opening_poisha, status, is_principal, created_at
         FROM bank_accounts
        WHERE company_id = $1
        ORDER BY name ASC, id ASC`,
      [companyId],
    );
    const parties = await queryRows(
      client,
      `SELECT id, company_id, code, name_en, name_bn, type, tin, bin, psr_verified, status, created_at
         FROM parties
        WHERE company_id = $1
        ORDER BY code ASC, id ASC`,
      [companyId],
    );
    const items = await queryRows(
      client,
      `SELECT id, company_id, sku, hs_code, name_en, name_bn, unit, is_stock_item, default_tax_category, status, created_at
         FROM items
        WHERE company_id = $1
        ORDER BY sku ASC, id ASC`,
      [companyId],
    );
    const warehouses = await queryRows(
      client,
      `SELECT id, company_id, branch_id, code, name_en, name_bn, address, status, created_at
         FROM warehouses
        WHERE company_id = $1
        ORDER BY code ASC, id ASC`,
      [companyId],
    );
    const fixedAssets = await queryRows(
      client,
      `SELECT id, company_id, branch_id, asset_code, name_en, name_bn, category, acquisition_date,
              cost_poisha, salvage_value_poisha, useful_life_months, months_depreciated,
              depreciation_method, depreciation_rate_bps, tax_third_schedule_rate_bps,
              accumulated_depreciation_poisha, tax_wdv_poisha, status,
              asset_account_id, accumulated_depr_account_id, depr_expense_account_id,
              disposed_at, disposal_proceeds_poisha, disposal_gain_loss_poisha, disposal_journal_id, created_at
         FROM fixed_assets
        WHERE company_id = $1
        ORDER BY asset_code ASC, id ASC`,
      [companyId],
    );
    const fixedAssetMovements = await queryRows(
      client,
      `SELECT id, company_id, asset_id, effective_date, movement_type, gross_poisha,
              accumulated_poisha, tax_wdv_poisha, months_depreciated,
              book_depreciation_poisha, tax_depreciation_poisha, journal_id, run_id, actor_user_id, policy, recorded_at
         FROM fixed_asset_movements
        WHERE company_id = $1
        ORDER BY effective_date ASC, id ASC`,
      [companyId],
    );
    const journals = await queryRows(
      client,
      `SELECT id, company_id, branch_id, journal_number, book_type, period_id,
              document_date, posting_date, source_module, source_doc_id, source_doc_ref,
              narration_en, narration_bn, currency, status,
              reversal_of_journal_id, reversed_by_journal_id, reversal_reason,
              prev_hash, entry_hash, hash_seq, hash_version, posted_at, posted_by, created_at
         FROM journals
        WHERE company_id = $1
        ORDER BY hash_seq ASC NULLS LAST, posting_date ASC, id ASC`,
      [companyId],
    );
    const journalLines = await queryRows(
      client,
      `SELECT id, company_id, journal_id, line_no, account_id, party_reference, party_name,
              cost_center, cost_center_id, project_code, debit_poisha, credit_poisha, memo, created_at
         FROM journal_lines
        WHERE company_id = $1
        ORDER BY journal_id ASC, line_no ASC, id ASC`,
      [companyId],
    );
    const salesDocuments = await queryRows(
      client,
      `SELECT id, company_id, branch_id, doc_type, status, document_no, statutory_serial, statutory_series,
              party_id, doc_date, due_date, currency, subtotal_poisha, discount_poisha, vat_poisha,
              total_sd_poisha, gross_poisha, paid_amount_poisha, created_at
         FROM sales_documents
        WHERE company_id = $1
        ORDER BY doc_date ASC, id ASC`,
      [companyId],
    );
    const salesReceipts = await queryRows(
      client,
      `SELECT id, company_id, branch_id, status, receipt_number, receipt_date, party_id,
              bank_account_id, amount_poisha, write_off_poisha, tds_deducted_poisha, vds_deducted_poisha,
              journal_id, reversal_journal_id, created_at
         FROM sales_receipts
        WHERE company_id = $1
        ORDER BY receipt_date ASC, id ASC`,
      [companyId],
    );
    const salesReceiptAllocations = await queryRows(
      client,
      `SELECT id, company_id, receipt_id, document_id, allocation_date, amount_poisha, write_off_poisha, created_at
         FROM sales_receipt_allocations
        WHERE company_id = $1
        ORDER BY allocation_date ASC, id ASC`,
      [companyId],
    );
    const purchaseDocuments = await queryRows(
      client,
      `SELECT id, company_id, branch_id, doc_type, status, document_no, supplier_invoice_no, supplier_invoice_date,
              party_id, doc_date, due_date, currency, subtotal_poisha, vat_poisha, cost_poisha,
              gross_poisha, vds_poisha, tds_poisha, net_payable_poisha, created_at
         FROM purchase_documents
        WHERE company_id = $1
        ORDER BY doc_date ASC, id ASC`,
      [companyId],
    );
    const purchasePayments = await queryRows(
      client,
      `SELECT id, company_id, branch_id, status, payment_number, payment_date, party_id,
              bank_account_id, amount_poisha, vds_poisha, tds_poisha, allocated_poisha,
              journal_id, reversal_journal_id, created_at
         FROM purchase_payments
        WHERE company_id = $1
        ORDER BY payment_date ASC, id ASC`,
      [companyId],
    );
    const bankReconciliations = await queryRows(
      client,
      `SELECT id, company_id, bank_account_id, period_id, status, assurance_level,
              closing_balance_source, confirmed_closing_balance_poisha, statement_evidence_reference,
              difference_poisha, prepared_by, prepared_at, reviewed_by, reviewed_at, locked_at, created_at
         FROM bank_reconciliations
        WHERE company_id = $1
        ORDER BY created_at ASC, id ASC`,
      [companyId],
    );
    const stockMovements = await queryRows(
      client,
      `SELECT id, company_id, command_id, movement_no, movement_type, movement_date,
              item_id, warehouse_id, quantity, unit_cost_poisha, value_poisha,
              balance_after_quantity, balance_after_value_poisha, source_type, source_ref, journal_id, created_at
         FROM stock_movements
        WHERE company_id = $1
        ORDER BY movement_date ASC, movement_no ASC, id ASC`,
      [companyId],
    );
    const stockCountSessions = await queryRows(
      client,
      `SELECT id, company_id, count_number, count_date, cutoff_at, warehouse_id, variance_account_id,
              status, total_surplus_poisha, total_shortage_poisha, net_variance_poisha,
              journal_id, reversal_journal_id, created_at
         FROM stock_count_sessions
        WHERE company_id = $1
        ORDER BY count_date ASC, id ASC`,
      [companyId],
    );
    const productionBatches = await queryRows(
      client,
      `SELECT id, company_id, batch_number, declaration_id, batch_date, finished_item_id,
              warehouse_id, batch_quantity, status, total_rm_cost_poisha, declared_rm_cost_poisha,
              total_cost_poisha, unit_cost_poisha, max_price_drift_bps, overall_price_drift_bps,
              price_drift_exceeded, price_drift_threshold_bps, variance_snapshot_status,
              journal_id, created_at
         FROM production_batches
        WHERE company_id = $1
        ORDER BY batch_date ASC, id ASC`,
      [companyId],
    );
    const treasuryChallans = await queryRows(
      client,
      `SELECT id, company_id, challan_number, status, deposit_date, bank_account_id,
              bank_branch, deposit_reference, evidence_reference, total_poisha, journal_id, reversal_journal_id, created_at
         FROM treasury_challans
        WHERE company_id = $1
        ORDER BY deposit_date ASC, id ASC`,
      [companyId],
    );
    const complianceCalendarEvents = await queryRows(
      client,
      `SELECT id, company_id, branch_id, period_id, fiscal_year_id, title_en, title_bn,
              statutory_body, category, statutory_deadline, adjusted_deadline,
              estimated_liability_poisha, status, filed_at, filing_reference, challan_id, created_at
         FROM compliance_calendar_events
        WHERE company_id = $1
        ORDER BY adjusted_deadline ASC, id ASC`,
      [companyId],
    );
    const closeRuns = await queryRows(
      client,
      `SELECT id, company_id, period_id, status, prepared_by, prepared_at, submitted_by, submitted_at,
              decided_by, decided_at, decision_reason, evidence_reference, snapshot_hash, created_at
         FROM close_runs
        WHERE company_id = $1
        ORDER BY created_at ASC, id ASC`,
      [companyId],
    );
    const payrollEmployees = options.includeSensitivePayrollPii
      ? await queryRows(
          client,
          `SELECT id, company_id, branch_id, employee_code, name_en, name_bn, worker_classification,
                  nid_number, etin, joining_date, separation_date, basic_salary_poisha, hra_poisha,
                  medical_poisha, conveyance_poisha, pf_enrolled, pf_rate_bps, payment_channel,
                  bank_name, bank_account_number, bank_routing_number, mfs_number, status, created_at
             FROM payroll_employees
            WHERE company_id = $1
            ORDER BY employee_code ASC, id ASC`,
          [companyId],
        )
      : await queryRows(
          client,
          `SELECT id, company_id, branch_id, employee_code, name_en, name_bn, worker_classification,
                  joining_date, separation_date, pf_enrolled, payment_channel, status, created_at
             FROM payroll_employees
            WHERE company_id = $1
            ORDER BY employee_code ASC, id ASC`,
          [companyId],
        );
    const payrollRuns = await queryRows(
      client,
      `SELECT id, company_id, period_id, batch_date, tax_rule_version, proration_policy,
              total_basic_poisha, total_gross_poisha, total_ot_poisha, total_bonus_poisha,
              total_tds_poisha, total_pf_employee_poisha, total_pf_employer_poisha,
              total_gratuity_poisha, net_payable_poisha, journal_id, disbursement_journal_id,
              status, payout_snapshot_status, payout_snapshot_hash, approved_by, approved_at,
              posted_by, posted_at, disbursed_by, disbursed_at, created_at
         FROM payroll_runs
        WHERE company_id = $1
        ORDER BY batch_date ASC, id ASC`,
      [companyId],
    );
    const payrollRunLines = options.includeSensitivePayrollPii
      ? await queryRows(
          client,
          `SELECT id, company_id, run_id, employee_id, period_days, eligible_days, proration_basis,
                  effective_start_date, effective_end_date, basic_poisha, hra_poisha, medical_poisha,
                  conveyance_poisha, ot_hours_scaled, ot_amount_poisha, festival_bonus_poisha,
                  gross_pay_poisha, pf_employee_poisha, pf_employer_poisha, gratuity_accrued_poisha,
                  tds_poisha, net_pay_poisha, snapshot_employee_code, snapshot_name_en,
                  snapshot_etin, snapshot_payment_channel, snapshot_bank_name,
                  snapshot_bank_account_number, snapshot_bank_routing_number, snapshot_mfs_number,
                  snapshot_status, snapshot_frozen_at
             FROM payroll_run_lines
            WHERE company_id = $1
            ORDER BY run_id ASC, id ASC`,
          [companyId],
        )
      : [];
    const trialBalanceRows = await client.query<{
      account_id: string;
      code: string;
      name_en: string;
      account_type: string;
      debit_poisha: string;
      credit_poisha: string;
    }>(
      `SELECT a.id AS account_id, a.code, a.name_en, a.account_type,
              COALESCE(SUM(jl.debit_poisha), 0)::text AS debit_poisha,
              COALESCE(SUM(jl.credit_poisha), 0)::text AS credit_poisha
         FROM accounts a
         LEFT JOIN journal_lines jl ON jl.account_id = a.id AND jl.company_id = a.company_id
         LEFT JOIN journals j ON j.id = jl.journal_id AND j.company_id = jl.company_id
        WHERE a.company_id = $1
          AND (j.id IS NULL OR j.status IN ('POSTED', 'REVERSED'))
        GROUP BY a.id, a.code, a.name_en, a.account_type
        ORDER BY a.code ASC, a.id ASC`,
      [companyId],
    );
    const rawAuditRows = await client.query<{
      id: string;
      action: string;
      entity_type: string;
      entity_id: string | null;
      actor_user_id: string | null;
      session_id: string | null;
      reason: string | null;
      request_id: string | null;
      before_json: Record<string, unknown> | null;
      after_json: Record<string, unknown> | null;
      created_at: Date;
    }>(
      `SELECT ae.id, ae.action, ae.entity_type, ae.entity_id, ae.actor_user_id,
              ae.session_id, ae.reason, ae.request_id, ae.before_json, ae.after_json, ae.created_at
         FROM audit_events ae
        WHERE ${COMPANY_SCOPE}
        ORDER BY ae.created_at ASC, ae.id ASC`,
      [companyId],
    );
    const hashChain = await verifyCompanyJournalHashChain(client, companyId);
    const issuedEvidence = await listIssuedReportVersions(client, companyId, { limit: 200 });

    const roles = new Map((await readRoles(client, companyId)).map((role) => [role.id, role]));
    const grants = grantRows.map((row) => {
      const customRole = roles.get(String(row.custom_role_id));
      return {
        grantId: row.grant_id,
        userId: row.user_id,
        email: row.email,
        name: row.name,
        orgRole: row.org_role,
        roleOverride: row.role_override,
        ...(customRole ? { customRole } : {}),
        effectiveRole:
          customRole?.name ?? effectiveRole(row.org_role as Role, (row.role_override as Role | null) ?? null),
        status: row.status,
        grantedBy: row.granted_by,
        revokedAt: row.revoked_at,
        createdAt: row.created_at,
      };
    });

    let totalDebit = 0n;
    let totalCredit = 0n;
    const accountBalances = trialBalanceRows.rows.map((row) => {
      const debit = BigInt(row.debit_poisha);
      const credit = BigInt(row.credit_poisha);
      totalDebit += debit;
      totalCredit += credit;
      return {
        accountId: row.account_id,
        code: row.code,
        nameEn: row.name_en,
        accountType: row.account_type,
        debitPoisha: debit.toString(),
        creditPoisha: credit.toString(),
        signedNetPoisha: (debit - credit).toString(),
      };
    });

    const auditEvents = rawAuditRows.rows.map((row) => ({
      id: row.id,
      action: row.action,
      entityType: row.entity_type,
      entityId: row.entity_id,
      actorUserId: row.actor_user_id,
      sessionId: row.session_id,
      reason: row.reason,
      requestId: row.request_id,
      before: sanitizeCompanyPayload(row.before_json, companyId),
      after: sanitizeCompanyPayload(row.after_json, companyId),
      createdAt: row.created_at.toISOString(),
    }));

    const companyProfile = {
      company,
      branches,
      fiscalYears,
      periods,
      companySettings,
    };

    const chartAndMasters = {
      accounts,
      bankAccounts,
      parties,
      items,
      warehouses,
      fixedAssets,
      fixedAssetMovements,
    };

    const ledgerAndSubledgers = {
      journals,
      journalLines,
      salesDocuments,
      salesReceipts,
      salesReceiptAllocations,
      purchaseDocuments,
      purchasePayments,
      bankReconciliations,
      stockMovements,
      stockCountSessions,
      productionBatches,
      treasuryChallans,
      complianceCalendarEvents,
      closeRuns,
    };

    const payroll = {
      piiRedacted: !options.includeSensitivePayrollPii,
      employees: payrollEmployees,
      runs: payrollRuns,
      runLines: payrollRunLines,
    };

    const data = {
      companyProfile,
      grants,
      chartAndMasters,
      ledgerAndSubledgers,
      payroll,
    };

    const controlProofs: {
      trialBalance: {
        debitPoisha: string;
        creditPoisha: string;
        signedNetPoisha: string;
        balanced: boolean;
        accounts: typeof accountBalances;
      };
      hashChain: JournalHashChainVerificationDto;
      issuedReportEvidence: IssuedReportVersionSummaryDto[];
      auditEvents: typeof auditEvents;
    } = {
      trialBalance: {
        debitPoisha: totalDebit.toString(),
        creditPoisha: totalCredit.toString(),
        signedNetPoisha: (totalDebit - totalCredit).toString(),
        balanced: totalDebit === totalCredit,
        accounts: accountBalances,
      },
      hashChain,
      issuedReportEvidence: issuedEvidence,
      auditEvents,
    };

    const tableCounts: Record<string, number> = {
      branches: branches.length,
      fiscalYears: fiscalYears.length,
      periods: periods.length,
      companySettings: companySettings.length,
      grants: grants.length,
      accounts: accounts.length,
      bankAccounts: bankAccounts.length,
      parties: parties.length,
      items: items.length,
      warehouses: warehouses.length,
      fixedAssets: fixedAssets.length,
      fixedAssetMovements: fixedAssetMovements.length,
      journals: journals.length,
      journalLines: journalLines.length,
      salesDocuments: salesDocuments.length,
      salesReceipts: salesReceipts.length,
      salesReceiptAllocations: salesReceiptAllocations.length,
      purchaseDocuments: purchaseDocuments.length,
      purchasePayments: purchasePayments.length,
      bankReconciliations: bankReconciliations.length,
      stockMovements: stockMovements.length,
      stockCountSessions: stockCountSessions.length,
      productionBatches: productionBatches.length,
      treasuryChallans: treasuryChallans.length,
      complianceCalendarEvents: complianceCalendarEvents.length,
      closeRuns: closeRuns.length,
      payrollEmployees: payrollEmployees.length,
      payrollRuns: payrollRuns.length,
      payrollRunLines: payrollRunLines.length,
      issuedReportEvidence: issuedEvidence.length,
      auditEvents: auditEvents.length,
    };

    const generatedAt = new Date().toISOString();
    const manifest: TenantExitManifest = {
      formatVersion: 'fintuity-tenant-exit/v1',
      companyId,
      organisationId,
      generatedAt,
      snapshotAt,
      payrollPiiRedacted: !options.includeSensitivePayrollPii,
      digestScope: 'sha256-json-data-and-control-proofs',
      tableCounts,
      sectionDigests: {
        companyProfile: sha256Json(companyProfile),
        grants: sha256Json(grants),
        chartAndMasters: sha256Json(chartAndMasters),
        ledgerAndSubledgers: sha256Json(ledgerAndSubledgers),
        payroll: sha256Json(payroll),
        controlProofs: sha256Json(controlProofs),
      },
      bundleSha256: sha256Json({ data, controlProofs }),
    };

    const bundleJson = JSON.stringify({ manifest, data, controlProofs }, (_key, item) =>
      typeof item === 'bigint' ? item.toString() : item,
    );

    const dateTag = snapshotAt.slice(0, 10).replaceAll('-', '');
    return {
      manifest,
      bundleJson,
      filename: `tenant-exit-${companyId}-${dateTag}.json`,
    };
  });

  await writeAuditEvent(pool, {
    organisationId: audit.organisationId,
    companyId: audit.companyId,
    actorUserId: audit.actorUserId,
    sessionId: audit.sessionId,
    action: 'tenant.exit_exported',
    entityType: 'company',
    entityId: companyId,
    after: {
      formatVersion: snapshotResult.manifest.formatVersion,
      snapshotAt: snapshotResult.manifest.snapshotAt,
      bundleSha256: snapshotResult.manifest.bundleSha256,
      payrollPiiRedacted: snapshotResult.manifest.payrollPiiRedacted,
      tableCounts: snapshotResult.manifest.tableCounts,
    },
    ip: audit.ip,
    userAgent: audit.userAgent,
    requestId: audit.requestId,
  });

  return snapshotResult;
}
