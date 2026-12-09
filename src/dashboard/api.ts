import { apiRequest } from '../auth/api';

export type DashboardSourceState = 'ok' | 'inaccessible' | 'not_applicable' | 'error';

export interface DashboardSourceStatus {
  state: DashboardSourceState;
  error?: string;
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
