import type { Pool, PoolClient } from 'pg';
import type { Permission } from '../auth/permissions.ts';
import { formatDatabaseDate, isValidIsoDate } from '../company/dates.ts';
import { AppError } from '../errors.ts';
import { getApAgeing } from '../purchases/payablesService.ts';
import { getArAgeing } from '../sales/receivablesService.ts';
import { loadAccountBalances } from './common.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;

export type SnapshotSourceState = 'ok' | 'inaccessible' | 'not_applicable' | 'error';

export interface SnapshotSourceStatus {
  state: SnapshotSourceState;
  error?: string;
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
  receivables: () => Promise<{ arReceivableMinor: string; arOverdueMinor: string; overdueInvoicesCount: number }>;
  payables: () => Promise<{ apPayableMinor: string; apDueThisWeekMinor: string }>;
  approvals: () => Promise<{ pendingApprovalsCount: number }>;
  banking: () => Promise<{ unmatchedBankLinesCount: number }>;
  compliance: () => Promise<{ upcomingFilingsCount: number }>;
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
  runner: () => Promise<T>,
  fallback: T,
  nodeEnv?: string,
): Promise<{ data: T; status: SnapshotSourceStatus }> {
  try {
    const data = await runner();
    return { data, status: { state: 'ok' } };
  } catch (error) {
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
            const balances = await loadAccountBalances(database, companyId, monthStart, asOf, null, 'ALL');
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
          },
          status: { state: 'inaccessible' as const },
        })
      : runSection<{
          arReceivableMinor: string | null;
          arOverdueMinor: string | null;
          overdueInvoicesCount: number | null;
        }>(
          async () => {
            if (sectionOverrides?.receivables) return sectionOverrides.receivables();
            const ar = await getArAgeing(database, companyId, asOf);
            let openSum = 0n;
            let overdueSum = 0n;
            let overdueCount = 0;
            for (const row of ar.rows) {
              const outstanding = BigInt(row.outstandingPoisha);
              if (outstanding > 0n) {
                openSum += outstanding;
                if (row.daysOverdue > 0) {
                  overdueSum += outstanding;
                  overdueCount += 1;
                }
              }
            }
            return {
              arReceivableMinor: openSum.toString(),
              arOverdueMinor: overdueSum.toString(),
              overdueInvoicesCount: overdueCount,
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
            async () => {
              if (sectionOverrides?.payables) return sectionOverrides.payables();
              const ap = await getApAgeing(database, companyId, asOf);
              const weekEnd = addDays(asOf, 7);
              let totalPayable = 0n;
              let dueThisWeek = 0n;
              for (const row of ap.rows) {
                const outstanding = BigInt(row.outstandingPoisha);
                if (outstanding > 0n) {
                  totalPayable += outstanding;
                  if (row.dueDate <= weekEnd) {
                    dueThisWeek += outstanding;
                  }
                }
              }
              return {
                apPayableMinor: totalPayable.toString(),
                apDueThisWeekMinor: dueThisWeek.toString(),
              };
            },
            { apPayableMinor: null, apDueThisWeekMinor: null },
            nodeEnv,
          );

  const runApprovals = () =>
    !(canApprove || canViewReports)
      ? Promise.resolve({
          data: { pendingApprovalsCount: null as number | null },
          status: { state: 'inaccessible' as const },
        })
      : runSection<{ pendingApprovalsCount: number | null }>(
          async () => {
            if (sectionOverrides?.approvals) return sectionOverrides.approvals();
            let count = 0;
            if (canApprove && !isServiceSme) {
              const payRes = await database.query<{ cnt: number }>(
                `SELECT COUNT(*)::int AS cnt
                   FROM purchase_payment_approval_requests
                  WHERE company_id = $1 AND status = 'PENDING'`,
                [companyId],
              );
              count += payRes.rows[0]?.cnt ?? 0;
            }
            if (canViewReports) {
              const jrnRes = await database.query<{ cnt: number }>(
                `SELECT COUNT(*)::int AS cnt
                   FROM journals
                  WHERE company_id = $1 AND status = 'SUBMITTED'`,
                [companyId],
              );
              const closeRes = await database.query<{ cnt: number }>(
                `SELECT COUNT(*)::int AS cnt
                   FROM close_runs
                  WHERE company_id = $1 AND status = 'SUBMITTED'`,
                [companyId],
              );
              count += (jrnRes.rows[0]?.cnt ?? 0) + (closeRes.rows[0]?.cnt ?? 0);
            }
            return { pendingApprovalsCount: count };
          },
          { pendingApprovalsCount: null },
          nodeEnv,
        );

  const runBanking = () =>
    !(canViewReports || canPost)
      ? Promise.resolve({
          data: { unmatchedBankLinesCount: null as number | null },
          status: { state: 'inaccessible' as const },
        })
      : runSection<{ unmatchedBankLinesCount: number | null }>(
          async () => {
            if (sectionOverrides?.banking) return sectionOverrides.banking();
            const res = await database.query<{ cnt: number }>(
              `SELECT COUNT(*)::int AS cnt
                 FROM bank_statement_lines
                WHERE company_id = $1 AND status = 'UNMATCHED'`,
              [companyId],
            );
            return { unmatchedBankLinesCount: res.rows[0]?.cnt ?? 0 };
          },
          { unmatchedBankLinesCount: null },
          nodeEnv,
        );

  const runCompliance = () =>
    isServiceSme
      ? Promise.resolve({
          data: { upcomingFilingsCount: null as number | null },
          status: { state: 'not_applicable' as const },
        })
      : !canViewReports
        ? Promise.resolve({
            data: { upcomingFilingsCount: null as number | null },
            status: { state: 'inaccessible' as const },
          })
        : runSection<{ upcomingFilingsCount: number | null }>(
            async () => {
              if (sectionOverrides?.compliance) return sectionOverrides.compliance();
              const res = await database.query<{ cnt: number }>(
                `SELECT COUNT(*)::int AS cnt
                   FROM compliance_calendar_events
                  WHERE company_id = $1
                    AND status IN ('PENDING', 'PREPARED', 'OVERDUE')
                    AND adjusted_deadline <= ($2::date + INTERVAL '30 days')::date`,
                [companyId, asOf],
              );
              return { upcomingFilingsCount: res.rows[0]?.cnt ?? 0 };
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
