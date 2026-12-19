import type { Pool, PoolClient } from 'pg';
import type { Permission } from '../auth/permissions.ts';
import { formatDatabaseDate, isValidIsoDate } from '../company/dates.ts';
import { AppError } from '../errors.ts';
import { loadAccountBalances } from './common.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;
type InboxPreviewRow = DashboardInboxItem & { total: number };
const INBOX_PREVIEW_LIMIT = 8;

function extractInboxPreview(rows: InboxPreviewRow[]) {
  return {
    count: rows[0]?.total ?? 0,
    items: rows.map(({ total: _total, ...item }) => item),
  };
}

export type SnapshotSourceState = 'ok' | 'inaccessible' | 'not_applicable' | 'error';

export interface SnapshotSourceStatus {
  state: SnapshotSourceState;
  error?: string;
}

export interface DashboardInboxItem {
  id: string;
  kind: 'payment' | 'journal' | 'close' | 'bank_line' | 'invoice' | 'debit_note' | 'filing';
  label: string | null;
  labelBn: string | null;
  date: string | null;
  amountMinor: string | null;
  bankAccountId?: string;
  periodId?: string | null;
}

export interface DashboardSnapshotDto {
  asOf: string;
  generatedAt: string;
  kpis: {
    totalCashMinor: string | null;
    arReceivableMinor: string | null;
    arOverdueMinor: string | null;
    apPayableMinor: string | null;
    apDueThisWeekMinor: string | null;
    netCashFlowMtdMinor: string | null;
  };
  inbox: {
    pendingApprovalsCount: number | null;
    unmatchedBankLinesCount: number | null;
    overdueInvoicesCount: number | null;
    upcomingFilingsCount: number | null;
  };
  inboxItems: {
    approvals: DashboardInboxItem[];
    banking: DashboardInboxItem[];
    receivables: DashboardInboxItem[];
    compliance: DashboardInboxItem[];
  };
  closeProgress: {
    periodCode: string | null;
    checksPassed: number | null;
    checksTotal: number | null;
    status: string | null;
  };
  sourceStatus: {
    cash: SnapshotSourceStatus;
    receivables: SnapshotSourceStatus;
    payables: SnapshotSourceStatus;
    approvals: SnapshotSourceStatus;
    banking: SnapshotSourceStatus;
    compliance: SnapshotSourceStatus;
    close: SnapshotSourceStatus;
  };
}

export interface SnapshotSectionRunners {
  cash: () => Promise<{ totalCashMinor: string; netCashFlowMtdMinor: string }>;
  receivables: () => Promise<{
    arReceivableMinor: string;
    arOverdueMinor: string;
    overdueInvoicesCount: number;
    items?: DashboardInboxItem[];
  }>;
  payables: () => Promise<{ apPayableMinor: string; apDueThisWeekMinor: string }>;
  approvals: () => Promise<{ pendingApprovalsCount: number; items?: DashboardInboxItem[] }>;
  banking: () => Promise<{ unmatchedBankLinesCount: number; items?: DashboardInboxItem[] }>;
  compliance: () => Promise<{ upcomingFilingsCount: number; items?: DashboardInboxItem[] }>;
  close: () => Promise<{
    periodCode: string | null;
    checksPassed: number | null;
    checksTotal: number | null;
    status: string | null;
  }>;
}

export interface DashboardSnapshotOptions {
  companyId: string;
  permissions: readonly Permission[];
  pilotScopeProfile?: string;
  asOf?: string;
  nodeEnv?: string;
  sectionOverrides?: Partial<SnapshotSectionRunners>;
}

function isPoolClient(database: Queryable): database is PoolClient {
  return typeof (database as Partial<PoolClient>).release === 'function';
}

function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function safeSectionErrorMessage(error: unknown, nodeEnv?: string): string {
  if (error instanceof AppError) return error.message;
  if (nodeEnv === 'production') return 'This data source is temporarily unavailable.';
  return error instanceof Error && error.message ? error.message : 'This data source is temporarily unavailable.';
}

async function runSection<T>(
  database: Queryable,
  sectionKey: string,
  runner: () => Promise<T>,
  fallback: T,
  nodeEnv?: string,
): Promise<{ data: T; status: SnapshotSourceStatus }> {
  if (!/^[a-zA-Z0-9_]+$/.test(sectionKey)) {
    throw new Error(`Invalid snapshot section key: ${sectionKey}`);
  }
  const spName = `dashboard_snapshot_${sectionKey}`;
  const useClientSavepoint = isPoolClient(database);
  let hasSavepoint = false;

  try {
    if (useClientSavepoint) {
      try {
        await database.query(`SAVEPOINT ${spName}`);
        hasSavepoint = true;
      } catch (spError) {
        const pgCode = (spError as { code?: unknown } | null)?.code;
        if (pgCode !== '25P01') {
          throw spError;
        }
        hasSavepoint = false;
      }
    }

    const data = await runner();

    if (hasSavepoint) {
      await database.query(`RELEASE SAVEPOINT ${spName}`);
    }
    return { data, status: { state: 'ok' } };
  } catch (error) {
    if (hasSavepoint) {
      try {
        await database.query(`ROLLBACK TO SAVEPOINT ${spName}`);
        await database.query(`RELEASE SAVEPOINT ${spName}`);
      } catch {
        // Preserve the original section error rather than masking it with savepoint cleanup failure.
      }
    }
    return {
      data: fallback,
      status: { state: 'error', error: safeSectionErrorMessage(error, nodeEnv) },
    };
  }
}

export async function getDashboardSnapshot(
  database: Queryable,
  options: DashboardSnapshotOptions,
): Promise<DashboardSnapshotDto> {
  const asOf = options.asOf ?? new Date().toISOString().slice(0, 10);
  if (!isValidIsoDate(asOf)) {
    throw new AppError(400, 'INVALID_DATE', 'Use a real date in YYYY-MM-DD format.');
  }

  const { companyId, permissions, pilotScopeProfile, nodeEnv, sectionOverrides } = options;
  const canViewReports = permissions.includes('VIEW_REPORTS');
  const canApprove = permissions.includes('APPROVE_HIGH_VALUE');
  const canPost = permissions.includes('POST_TO_GL');
  const isServiceSme = pilotScopeProfile === 'service_sme';
  const monthStart = `${asOf.slice(0, 7)}-01`;

  const runCash = () =>
    !canViewReports
      ? Promise.resolve({
          data: { totalCashMinor: null as string | null, netCashFlowMtdMinor: null as string | null },
          status: { state: 'inaccessible' as const },
        })
      : runSection<{ totalCashMinor: string | null; netCashFlowMtdMinor: string | null }>(
          database,
          'cash',
          async () => {
            if (sectionOverrides?.cash) return sectionOverrides.cash();
            const bankResult = await database.query<{ gl_account_id: string }>(
              `SELECT gl_account_id
                 FROM bank_accounts
                WHERE company_id = $1 AND status = 'ACTIVE'`,
              [companyId],
            );
            const uniqueGlIds = new Set(bankResult.rows.map((row) => row.gl_account_id));
            if (uniqueGlIds.size === 0) {
              return { totalCashMinor: '0', netCashFlowMtdMinor: '0' };
            }
            const glIds = [...uniqueGlIds];
            const balances = await loadAccountBalances(
              database,
              companyId,
              monthStart,
              asOf,
              null,
              'ALL',
              undefined,
              glIds,
            );
            let totalCash = 0n;
            let netCashFlowMtd = 0n;
            for (const row of balances) {
              if (!uniqueGlIds.has(row.id)) continue;
              totalCash += row.closingDebit - row.closingCredit;
              netCashFlowMtd += row.periodDebit - row.periodCredit;
            }
            return {
              totalCashMinor: totalCash.toString(),
              netCashFlowMtdMinor: netCashFlowMtd.toString(),
            };
          },
          { totalCashMinor: null, netCashFlowMtdMinor: null },
          nodeEnv,
        );

  const runReceivables = () =>
    !canViewReports
      ? Promise.resolve({
          data: {
            arReceivableMinor: null as string | null,
            arOverdueMinor: null as string | null,
            overdueInvoicesCount: null as number | null,
            items: [] as DashboardInboxItem[],
          },
          status: { state: 'inaccessible' as const },
        })
      : runSection<{
          arReceivableMinor: string | null;
          arOverdueMinor: string | null;
          overdueInvoicesCount: number | null;
          items?: DashboardInboxItem[];
        }>(
          database,
          'receivables',
          async () => {
            if (sectionOverrides?.receivables) return sectionOverrides.receivables();
            const res = await database.query<{
              ar_receivable_minor: string;
              ar_overdue_minor: string;
              overdue_invoices_count: number;
              items: DashboardInboxItem[];
            }>(
              `WITH open_invoices AS (
                 SELECT d.id, d.document_no, d.doc_type, d.due_date,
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
                    AND (d.status = 'POSTED' OR (d.status = 'REVERSED' AND d_rev.posting_date > $2::date))
               )
               SELECT COALESCE(SUM(outstanding_poisha), 0)::bigint::text AS ar_receivable_minor,
                      COALESCE(SUM(CASE WHEN due_date < $2::date THEN outstanding_poisha ELSE 0 END), 0)::bigint::text AS ar_overdue_minor,
                      COUNT(*) FILTER (WHERE due_date < $2::date)::int AS overdue_invoices_count,
                      COALESCE((
                        SELECT jsonb_agg(jsonb_build_object(
                          'id', preview.id,
                          'kind', CASE WHEN preview.doc_type = 'DEBIT_NOTE' THEN 'debit_note' ELSE 'invoice' END,
                          'label', preview.document_no,
                          'labelBn', NULL::text,
                          'date', preview.due_date::text,
                          'amountMinor', preview.outstanding_poisha::text
                        ) ORDER BY preview.due_date, preview.id)
                          FROM (
                            SELECT id, doc_type, document_no, due_date, outstanding_poisha
                              FROM open_invoices
                             WHERE outstanding_poisha > 0 AND due_date < $2::date
                             ORDER BY due_date, id
                             LIMIT $3
                          ) preview
                      ), '[]'::jsonb) AS items
                 FROM open_invoices
                WHERE outstanding_poisha > 0`,
              [companyId, asOf, INBOX_PREVIEW_LIMIT],
            );
            const row = res.rows[0];
            return {
              arReceivableMinor: row?.ar_receivable_minor ?? '0',
              arOverdueMinor: row?.ar_overdue_minor ?? '0',
              overdueInvoicesCount: row?.overdue_invoices_count ?? 0,
              items: row?.items ?? [],
            };
          },
          { arReceivableMinor: null, arOverdueMinor: null, overdueInvoicesCount: null },
          nodeEnv,
        );

  const runPayables = () =>
    isServiceSme
      ? Promise.resolve({
          data: { apPayableMinor: null as string | null, apDueThisWeekMinor: null as string | null },
          status: { state: 'not_applicable' as const },
        })
      : !canViewReports
        ? Promise.resolve({
            data: { apPayableMinor: null as string | null, apDueThisWeekMinor: null as string | null },
            status: { state: 'inaccessible' as const },
          })
        : runSection<{ apPayableMinor: string | null; apDueThisWeekMinor: string | null }>(
            database,
            'payables',
            async () => {
              if (sectionOverrides?.payables) return sectionOverrides.payables();
              const weekEnd = addDays(asOf, 7);
              const res = await database.query<{
                ap_payable_minor: string;
                ap_due_this_week_minor: string;
              }>(
                `WITH open_bills AS (
                   SELECT d.due_date,
                          (d.gross_poisha - (COALESCE(a.allocated_poisha, 0) + COALESCE(adv.advance_allocated_poisha, 0))) AS outstanding_poisha
                     FROM purchase_documents d
                     LEFT JOIN (
                       SELECT al.company_id, al.document_id, sum(al.amount_poisha) AS allocated_poisha
                         FROM purchase_payment_allocations al
                         JOIN purchase_payments pay ON pay.company_id = al.company_id AND pay.id = al.payment_id
                        WHERE al.company_id = $1 AND pay.status = 'POSTED' AND pay.payment_date <= $2::date
                        GROUP BY al.company_id, al.document_id
                     ) a ON a.company_id = d.company_id AND a.document_id = d.id
                     LEFT JOIN (
                       SELECT saa.company_id, saa.document_id, sum(saa.amount_poisha) AS advance_allocated_poisha
                         FROM supplier_advance_allocations saa
                        WHERE saa.company_id = $1 AND saa.allocation_date <= $2::date
                        GROUP BY saa.company_id, saa.document_id
                     ) adv ON adv.company_id = d.company_id AND adv.document_id = d.id
                    WHERE d.company_id = $1
                      AND d.status = 'POSTED'
                      AND d.doc_type <> 'DEBIT_NOTE'
                      AND d.doc_date <= $2::date
                 )
                 SELECT COALESCE(SUM(outstanding_poisha), 0)::bigint::text AS ap_payable_minor,
                        COALESCE(SUM(CASE WHEN due_date <= $3::date THEN outstanding_poisha ELSE 0 END), 0)::bigint::text AS ap_due_this_week_minor
                   FROM open_bills
                  WHERE outstanding_poisha > 0`,
                [companyId, asOf, weekEnd],
              );
              const row = res.rows[0];
              return {
                apPayableMinor: row?.ap_payable_minor ?? '0',
                apDueThisWeekMinor: row?.ap_due_this_week_minor ?? '0',
              };
            },
            { apPayableMinor: null, apDueThisWeekMinor: null },
            nodeEnv,
          );

  const runApprovals = () =>
    !(canApprove || canViewReports)
      ? Promise.resolve({
          data: { pendingApprovalsCount: null as number | null, items: [] as DashboardInboxItem[] },
          status: { state: 'inaccessible' as const },
        })
      : runSection<{ pendingApprovalsCount: number | null; items?: DashboardInboxItem[] }>(
          database,
          'approvals',
          async () => {
            if (sectionOverrides?.approvals) return sectionOverrides.approvals();
            const res = await database.query<InboxPreviewRow>(
              `WITH pending AS (
                 SELECT id, 'payment' AS kind, NULL::text AS label, NULL::text AS label_bn,
                        (requested_at AT TIME ZONE 'UTC')::date AS event_date, cash_poisha::text AS amount,
                        NULL::uuid AS period_id
                   FROM purchase_payment_approval_requests
                  WHERE company_id = $1 AND $2::boolean AND status = 'PENDING'
                 UNION ALL
                 SELECT id, 'journal', COALESCE(journal_number, narration_en),
                        CASE WHEN journal_number IS NULL THEN narration_bn ELSE journal_number END,
                        posting_date, NULL::text, NULL::uuid
                   FROM journals
                  WHERE company_id = $1 AND $3::boolean AND status = 'SUBMITTED'
                 UNION ALL
                 SELECT runs.id, 'close', periods.code, periods.code,
                        (runs.submitted_at AT TIME ZONE 'UTC')::date, NULL::text, runs.period_id
                   FROM close_runs runs
                   JOIN periods ON periods.company_id = runs.company_id AND periods.id = runs.period_id
                  WHERE runs.company_id = $1 AND $3::boolean AND runs.status = 'SUBMITTED'
               )
               SELECT id, kind, label, label_bn AS "labelBn", event_date::text AS date,
                      amount AS "amountMinor", period_id AS "periodId", COUNT(*) OVER ()::int AS total
                 FROM pending
                ORDER BY event_date NULLS LAST, id
                LIMIT $4`,
              [companyId, canApprove && !isServiceSme, canViewReports, INBOX_PREVIEW_LIMIT],
            );
            const { count, items } = extractInboxPreview(res.rows);
            return { pendingApprovalsCount: count, items };
          },
          { pendingApprovalsCount: null },
          nodeEnv,
        );

  const runBanking = () =>
    !(canViewReports || canPost)
      ? Promise.resolve({
          data: { unmatchedBankLinesCount: null as number | null, items: [] as DashboardInboxItem[] },
          status: { state: 'inaccessible' as const },
        })
      : runSection<{ unmatchedBankLinesCount: number | null; items?: DashboardInboxItem[] }>(
          database,
          'banking',
          async () => {
            if (sectionOverrides?.banking) return sectionOverrides.banking();
            const res = await database.query<InboxPreviewRow>(
              `SELECT id, 'bank_line' AS kind, description AS label, NULL::text AS "labelBn",
                      value_date::text AS date, (debit_poisha - credit_poisha)::text AS "amountMinor",
                      bank_account_id AS "bankAccountId",
                      COUNT(*) OVER ()::int AS total
                 FROM bank_statement_lines
                WHERE company_id = $1 AND status = 'UNMATCHED'
                ORDER BY value_date, id
                LIMIT $2`,
              [companyId, INBOX_PREVIEW_LIMIT],
            );
            const { count, items } = extractInboxPreview(res.rows);
            // Report permission matches the bank-line read endpoints. Posting-only access retains the summary count.
            return { unmatchedBankLinesCount: count, items: canViewReports ? items : [] };
          },
          { unmatchedBankLinesCount: null },
          nodeEnv,
        );

  const runCompliance = () =>
    isServiceSme
      ? Promise.resolve({
          data: { upcomingFilingsCount: null as number | null, items: [] as DashboardInboxItem[] },
          status: { state: 'not_applicable' as const },
        })
      : !canViewReports
        ? Promise.resolve({
            data: { upcomingFilingsCount: null as number | null, items: [] as DashboardInboxItem[] },
            status: { state: 'inaccessible' as const },
          })
        : runSection<{ upcomingFilingsCount: number | null; items?: DashboardInboxItem[] }>(
            database,
            'compliance',
            async () => {
              if (sectionOverrides?.compliance) return sectionOverrides.compliance();
              const res = await database.query<InboxPreviewRow>(
                `SELECT id, 'filing' AS kind, title_en AS label, title_bn AS "labelBn",
                      adjusted_deadline::text AS date, NULL::text AS "amountMinor",
                      COUNT(*) OVER ()::int AS total
                 FROM compliance_calendar_events
                WHERE company_id = $1
                  AND status IN ('PENDING', 'PREPARED', 'OVERDUE')
                  AND adjusted_deadline <= ($2::date + INTERVAL '30 days')::date
                ORDER BY adjusted_deadline, id
                LIMIT $3`,
                [companyId, asOf, INBOX_PREVIEW_LIMIT],
              );
              const { count, items } = extractInboxPreview(res.rows);
              return { upcomingFilingsCount: count, items };
            },
            { upcomingFilingsCount: null },
            nodeEnv,
          );

  const runClose = () =>
    !canViewReports
      ? Promise.resolve({
          data: {
            periodCode: null as string | null,
            checksPassed: null as number | null,
            checksTotal: null as number | null,
            status: null as string | null,
          },
          status: { state: 'inaccessible' as const },
        })
      : runSection<{
          periodCode: string | null;
          checksPassed: number | null;
          checksTotal: number | null;
          status: string | null;
        }>(
          database,
          'close',
          async () => {
            if (sectionOverrides?.close) return sectionOverrides.close();
            const periodRows = await database.query<{
              id: string;
              code: string;
              start_date: Date;
              end_date: Date;
            }>(
              `SELECT id, code, start_date, end_date
                 FROM periods
                WHERE company_id = $1
                ORDER BY start_date ASC, end_date ASC`,
              [companyId],
            );
            if (periodRows.rows.length === 0) {
              return { periodCode: null, checksPassed: null, checksTotal: null, status: null };
            }
            const formatted = periodRows.rows.map((row) => ({
              id: row.id,
              code: row.code,
              startDate: formatDatabaseDate(row.start_date),
              endDate: formatDatabaseDate(row.end_date),
            }));
            const containing = formatted.find((p) => p.startDate <= asOf && p.endDate >= asOf);
            const started = [...formatted].reverse().find((p) => p.startDate <= asOf);
            const selected = containing ?? started ?? formatted[0]!;

            const runRows = await database.query<{
              status: string;
              checklist_json: unknown;
            }>(
              `SELECT status, checklist_json
                 FROM close_runs
                WHERE company_id = $1 AND period_id = $2
                ORDER BY created_at DESC
                LIMIT 1`,
              [companyId, selected.id],
            );
            const run = runRows.rows[0];
            if (!run) {
              return {
                periodCode: selected.code,
                checksPassed: 0,
                checksTotal: 0,
                status: 'NOT_STARTED',
              };
            }
            const checks = Array.isArray(run.checklist_json) ? run.checklist_json : [];
            let checksTotal = 0;
            let checksPassed = 0;
            for (const entry of checks) {
              if (!entry || typeof entry !== 'object') continue;
              const item = entry as { applicable?: unknown; passed?: unknown };
              if (item.applicable === false) continue;
              checksTotal += 1;
              if (item.passed === true) checksPassed += 1;
            }
            return {
              periodCode: selected.code,
              checksPassed,
              checksTotal,
              status: run.status,
            };
          },
          { periodCode: null, checksPassed: null, checksTotal: null, status: null },
          nodeEnv,
        );

  // When given a single PoolClient, run sequentially so pg never executes concurrent queries on one client.
  // Against the wrapped Pool (app.db), Promise.all executes each section in its own isolated RLS transaction.
  const [cash, receivables, payables, approvals, banking, compliance, close] = isPoolClient(database)
    ? [
        await runCash(),
        await runReceivables(),
        await runPayables(),
        await runApprovals(),
        await runBanking(),
        await runCompliance(),
        await runClose(),
      ]
    : await Promise.all([
        runCash(),
        runReceivables(),
        runPayables(),
        runApprovals(),
        runBanking(),
        runCompliance(),
        runClose(),
      ]);

  return {
    asOf,
    generatedAt: new Date().toISOString(),
    kpis: {
      totalCashMinor: cash.data.totalCashMinor,
      arReceivableMinor: receivables.data.arReceivableMinor,
      arOverdueMinor: receivables.data.arOverdueMinor,
      apPayableMinor: payables.data.apPayableMinor,
      apDueThisWeekMinor: payables.data.apDueThisWeekMinor,
      netCashFlowMtdMinor: cash.data.netCashFlowMtdMinor,
    },
    inbox: {
      pendingApprovalsCount: approvals.data.pendingApprovalsCount,
      unmatchedBankLinesCount: banking.data.unmatchedBankLinesCount,
      overdueInvoicesCount: receivables.data.overdueInvoicesCount,
      upcomingFilingsCount: compliance.data.upcomingFilingsCount,
    },
    inboxItems: {
      approvals: approvals.data.items ?? [],
      banking: banking.data.items ?? [],
      receivables: receivables.data.items ?? [],
      compliance: compliance.data.items ?? [],
    },
    closeProgress: {
      periodCode: close.data.periodCode,
      checksPassed: close.data.checksPassed,
      checksTotal: close.data.checksTotal,
      status: close.data.status,
    },
    sourceStatus: {
      cash: cash.status,
      receivables: receivables.status,
      payables: payables.status,
      approvals: approvals.status,
      banking: banking.status,
      compliance: compliance.status,
      close: close.status,
    },
  };
}
