import { apiRequest } from '../auth/api';

export type DashboardSourceState = 'ok' | 'inaccessible' | 'not_applicable' | 'error';

export interface DashboardSourceStatus {
  state: DashboardSourceState;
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

export interface DashboardSnapshot {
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
  inboxItems?: {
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
    cash: DashboardSourceStatus;
    receivables: DashboardSourceStatus;
    payables: DashboardSourceStatus;
    approvals: DashboardSourceStatus;
    banking: DashboardSourceStatus;
    compliance: DashboardSourceStatus;
    close: DashboardSourceStatus;
  };
}

export const dashboardApi = {
  async snapshot(companyId: string, asOf?: string): Promise<DashboardSnapshot> {
    const query = asOf ? `?asOf=${encodeURIComponent(asOf)}` : '';
    const response = await apiRequest<{ snapshot: DashboardSnapshot }>(
      `/companies/${encodeURIComponent(companyId)}/dashboard/snapshot${query}`,
    );
    return response.snapshot;
  },
};
