// Pure dashboard derivations.
//
// Every amount originates from a server response. These helpers only select the current period,
// aggregate already-authoritative posting-currency balances and count overdue open items. They are
// deliberately separate from React so the arithmetic and period selection can be tested.

import type { FiscalPeriod } from '../../setup/api';
import type { TrialBalance } from '../../ledger/api';
import type { BankAccount } from '../../setup/api';

export interface OverdueRowLike {
  daysOverdue: number;
  outstandingPoisha: string;
}

export interface OverdueSummary {
  overdueCount: number;
  overduePoisha: bigint;
  openCount: number;
  openPoisha: bigint;
}

export interface CashEntry {
  glAccountId: string;
  name: string;
  kind: BankAccount['kind'];
  balancePoisha: bigint;
}

export interface CashPosition {
  totalPoisha: bigint;
  entries: CashEntry[];
}

export function parsePoisha(value: string): bigint {
  if (!/^-?[0-9]+$/.test(value)) throw new Error(`Invalid poisha value: ${value}`);
  return BigInt(value);
}

export function pickCurrentPeriod(periods: readonly FiscalPeriod[], today: string): FiscalPeriod | null {
  if (periods.length === 0) return null;
  const sorted = [...periods].sort((left, right) => left.startDate.localeCompare(right.startDate) || left.endDate.localeCompare(right.endDate));
  const containing = sorted.find((period) => period.startDate <= today && period.endDate >= today);
  if (containing) return containing;
  const started = [...sorted].reverse().find((period) => period.startDate <= today);
  if (started) return started;
  return sorted[0] ?? null;
}

export function computeOverdue(rows: readonly OverdueRowLike[]): OverdueSummary {
  let overdueCount = 0;
  let overduePoisha = 0n;
  let openCount = 0;
  let openPoisha = 0n;
  for (const row of rows) {
    const outstanding = parsePoisha(row.outstandingPoisha);
    if (outstanding > 0n) {
      openCount += 1;
      openPoisha += outstanding;
      if (row.daysOverdue > 0) {
        overdueCount += 1;
        overduePoisha += outstanding;
      }
    }
  }
  return { overdueCount, overduePoisha, openCount, openPoisha };
}

/**
 * Map configured bank/cash/MFS accounts to the closing GL balance from the trial balance. Deduplicate
 * by GL account id so two bank records mapped to the same ledger account cannot double-count cash.
 */
export function computeCashPosition(
  accounts: readonly BankAccount[],
  trialBalance: Pick<TrialBalance, 'rows'> | null,
): CashPosition | null {
  if (accounts.length === 0) return null;
  const balances = new Map<string, bigint>();
  for (const row of trialBalance?.rows ?? []) {
    const debit = parsePoisha(row.closingDebitPoisha);
    const credit = parsePoisha(row.closingCreditPoisha);
    balances.set(row.accountId, debit - credit);
  }
  const seen = new Set<string>();
  const entries: CashEntry[] = [];
  let totalPoisha = 0n;
  for (const account of accounts) {
    if (seen.has(account.glAccountId)) continue;
    seen.add(account.glAccountId);
    const balancePoisha = balances.get(account.glAccountId) ?? 0n;
    entries.push({
      glAccountId: account.glAccountId,
      name: account.name,
      kind: account.kind,
      balancePoisha,
    });
    totalPoisha += balancePoisha;
  }
  return { totalPoisha, entries };
}

export type QueueSourceState = 'loaded' | 'failed' | 'inaccessible' | 'not_applicable';

export type QueueSourceKey =
  | 'periods'
  | 'fiscalYears'
  | 'salesDrafts'
  | 'purchaseDrafts'
  | 'salesRecent'
  | 'purchaseRecent'
  | 'receivables'
  | 'payables'
  | 'vat'
  | 'pnl'
  | 'balanceSheet'
  | 'pendingTreasury'
  | 'closeRuns'
  | 'suspense'
  | 'bankAccounts'
  | 'trialBalance'
  | 'paymentApprovals'
  | 'submittedJournals'
  | 'unmatchedBankLines';

export interface SourceStatusEntry {
  state: QueueSourceState;
  error?: string;
  loadedAt?: string;
}

export type DashboardSourceMap = Record<QueueSourceKey, SourceStatusEntry>;

export const PRIORITY_QUEUE_SOURCES: readonly QueueSourceKey[] = [
  'periods',
  'salesDrafts',
  'purchaseDrafts',
  'paymentApprovals',
  'submittedJournals',
  'closeRuns',
  'unmatchedBankLines',
  'suspense',
  'receivables',
  'payables',
  'vat',
];

export interface ApprovalQueueSummary {
  applicable: boolean;
  payments: number | null;
  journals: number | null;
  closeRuns: number | null;
  knownTotal: number;
  hasUnavailableSource: boolean;
  unavailableSources: Array<'payments' | 'journals' | 'closeRuns'>;
  allSourcesLoaded: boolean;
  exactTotal: number | null;
}

export interface CloseReadinessSummary {
  state: 'unavailable' | 'inaccessible' | 'not_started' | 'blocked' | 'ready';
  passedChecks: number;
  applicableChecks: number;
  blockingCount: number | null;
  percent: number | null;
}

export function deriveApprovalQueue(input: {
  canApprove: boolean;
  canViewReports: boolean;
  paymentApprovals: { state: QueueSourceState; count: number | null };
  submittedJournals: { state: QueueSourceState; count: number | null };
  closeRuns: { state: QueueSourceState; count: number | null };
}): ApprovalQueueSummary {
  const applicable = input.canApprove || input.canViewReports;
  if (!applicable) {
    return {
      applicable: false,
      payments: null,
      journals: null,
      closeRuns: null,
      knownTotal: 0,
      hasUnavailableSource: false,
      unavailableSources: [],
      allSourcesLoaded: true,
      exactTotal: 0,
    };
  }

  const unavailableSources: Array<'payments' | 'journals' | 'closeRuns'> = [];
  let payments: number | null = null;
  if (input.canApprove) {
    if (input.paymentApprovals.state === 'loaded' && input.paymentApprovals.count !== null) {
      payments = input.paymentApprovals.count;
    } else if (input.paymentApprovals.state === 'failed') {
      unavailableSources.push('payments');
    }
  }

  let journals: number | null = null;
  if (input.canViewReports) {
    if (input.submittedJournals.state === 'loaded' && input.submittedJournals.count !== null) {
      journals = input.submittedJournals.count;
    } else if (input.submittedJournals.state === 'failed') {
      unavailableSources.push('journals');
    }
  }

  let closeRuns: number | null = null;
  if (input.canViewReports) {
    if (input.closeRuns.state === 'loaded' && input.closeRuns.count !== null) {
      closeRuns = input.closeRuns.count;
    } else if (input.closeRuns.state === 'failed') {
      unavailableSources.push('closeRuns');
    }
  }

  const knownTotal = (payments ?? 0) + (journals ?? 0) + (closeRuns ?? 0);
  const hasUnavailableSource = unavailableSources.length > 0;
  return {
    applicable: true,
    payments,
    journals,
    closeRuns,
    knownTotal,
    hasUnavailableSource,
    unavailableSources,
    allSourcesLoaded: !hasUnavailableSource,
    exactTotal: hasUnavailableSource ? null : knownTotal,
  };
}

export function canShowAllClear(
  sources: Partial<DashboardSourceMap>,
  attentionItemCount: number,
): boolean {
  if (attentionItemCount > 0) return false;
  let loadedApplicableCount = 0;
  for (const key of PRIORITY_QUEUE_SOURCES) {
    const entry = sources[key];
    if (!entry) return false;
    if (entry.state === 'failed') return false;
    if (entry.state === 'loaded') loadedApplicableCount += 1;
  }
  return loadedApplicableCount > 0;
}

export function getFailedSourceKeys(sources: Partial<DashboardSourceMap>): QueueSourceKey[] {
  return (Object.entries(sources) as Array<[QueueSourceKey, SourceStatusEntry | undefined]>)
    .filter(([, entry]) => entry?.state === 'failed')
    .map(([key]) => key);
}

export function deriveCloseReadinessSummary(
  closeSourceState: QueueSourceState,
  closeRun: {
    status: string;
    checks: ReadonlyArray<{ applicable: boolean; blocking: boolean; passed: boolean }>;
  } | null,
): CloseReadinessSummary {
  if (closeSourceState === 'failed') {
    return {
      state: 'unavailable',
      passedChecks: 0,
      applicableChecks: 0,
      blockingCount: null,
      percent: null,
    };
  }
  if (closeSourceState === 'inaccessible') {
    return {
      state: 'inaccessible',
      passedChecks: 0,
      applicableChecks: 0,
      blockingCount: null,
      percent: null,
    };
  }
  if (!closeRun) {
    return {
      state: 'not_started',
      passedChecks: 0,
      applicableChecks: 0,
      blockingCount: 0,
      percent: null,
    };
  }
  const applicable = closeRun.checks.filter((check) => check.applicable);
  const passedChecks = applicable.filter((check) => check.passed).length;
  const blockingCount = applicable.filter((check) => check.blocking && !check.passed).length;
  const percent = applicable.length > 0 ? Math.round((passedChecks / applicable.length) * 100) : null;
  return {
    state: blockingCount > 0 ? 'blocked' : 'ready',
    passedChecks,
    applicableChecks: applicable.length,
    blockingCount,
    percent,
  };
}

export function fiscalYearStartFor(
  fiscalYears: readonly { id: string; startDate: string; endDate: string }[],
  period: FiscalPeriod | null,
  today: string,
): string | null {
  if (period) {
    const matching = fiscalYears.find((year) => year.id === period.fiscalYearId);
    if (matching) return matching.startDate;
  }
  const containing = fiscalYears.find((year) => year.startDate <= today && year.endDate >= today);
  if (containing) return containing.startDate;
  const sorted = [...fiscalYears].sort((left, right) => left.startDate.localeCompare(right.startDate));
  return sorted[0]?.startDate ?? period?.startDate ?? null;
}
