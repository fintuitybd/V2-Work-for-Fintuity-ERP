import { QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DashboardInboxItem, DashboardSnapshot } from '../src/dashboard/api';
import { selectReconcileBankAccount } from '../src/pages/banking/BankingPage';
import { selectCloseRun } from '../src/pages/close/ClosePage';
import { inboxItemHref } from '../src/pages/dashboard/ActionInbox';
import DashboardPage, { dashboardSnapshotOptions } from '../src/pages/dashboard/DashboardPage';
import { loadPaymentApprovalEntries } from '../src/pages/purchases/PaymentsPanel';
import { AppPreferencesProvider } from '../src/preferences/AppPreferences';
import { createAppQueryClient } from '../src/query/queryClient';
import { resolveNavigationPath } from '../src/shell/navigation';

const companyId = 'company-1';

vi.mock('../src/auth/AuthContext', () => ({
  useAuth: () => ({
    activeCompany: { id: 'company-1', legalName: 'Test Company Ltd' },
    hasCompany: true,
    hasCompanyPermission: () => true,
    hasOrganisationPermission: () => true,
  }),
}));

const snapshot: DashboardSnapshot = {
  asOf: '2026-08-15',
  generatedAt: '2026-08-15T10:00:00.000Z',
  kpis: {
    totalCashMinor: '12345',
    arReceivableMinor: '9500',
    arOverdueMinor: '7500',
    apPayableMinor: '5000',
    apDueThisWeekMinor: '3000',
    netCashFlowMtdMinor: '-1500',
  },
  inbox: { pendingApprovalsCount: 1, unmatchedBankLinesCount: 0, overdueInvoicesCount: 1, upcomingFilingsCount: 0 },
  inboxItems: {
    approvals: [
      {
        id: 'approval-id',
        kind: 'journal',
        label: 'Month-end adjustment',
        labelBn: null,
        date: '2026-08-14',
        amountMinor: null,
      },
    ],
    banking: [],
    receivables: [],
    compliance: [],
  },
  closeProgress: { periodCode: '2026-08', checksPassed: 3, checksTotal: 5, status: 'SUBMITTED' },
  sourceStatus: {
    cash: { state: 'ok' },
    receivables: { state: 'ok' },
    payables: { state: 'ok' },
    approvals: { state: 'ok' },
    banking: { state: 'ok' },
    compliance: { state: 'ok' },
    close: { state: 'ok' },
  },
};

const client = createAppQueryClient();

afterEach(() => client.clear());

function renderDashboard() {
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(AppPreferencesProvider, {
        applyDocument: false,
        children: createElement(MemoryRouter, null, createElement(DashboardPage)),
      }),
    ),
  );
}

describe('Precision Command Center', () => {
  it('loads its complete snapshot from one company-scoped request', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ snapshot }));
    const options = dashboardSnapshotOptions(companyId);

    expect(options.queryKey).toEqual(['dashboard-snapshot', companyId]);
    expect(dashboardSnapshotOptions('').enabled).toBe(false);

    await client.fetchQuery(options);
    const html = renderDashboard();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String(fetch.mock.calls[0]?.[0])).toContain('/companies/company-1/dashboard/snapshot');
    expect(html).toContain('123.45');
    expect(html).toContain('75.00 overdue');
    expect(html).toContain('30.00 due this week');
    expect(html).toContain('Net cash flow MTD');
    expect(html).toContain('Month-end adjustment');
    expect(html).toContain('/app/accounting/journals/approval-id');
    expect(html).toContain('aria-valuenow="3"');
    expect(html).not.toMatch(/Good (morning|afternoon|evening)/);
  });

  it('renders layout-matched KPI and inbox skeletons before the snapshot arrives', () => {
    const html = renderDashboard();

    expect(html).toContain('dashboard-kpis');
    expect(html.match(/class="ql-skeleton/g)?.length).toBeGreaterThan(12);
    expect(html).not.toContain('0.00');
    expect(html).not.toContain('No items awaiting approval.');
  });

  it('renders a retryable error after one HTTP 500 without false balances or all-clear copy', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ code: 'INTERNAL_ERROR', message: 'Test internal message' }, { status: 500 }));

    await expect(client.fetchQuery(dashboardSnapshotOptions(companyId))).rejects.toMatchObject({ status: 500 });
    const html = renderDashboard();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(html).toContain('role="alert"');
    expect(html).toContain('The dashboard could not be loaded.');
    expect(html).toContain('Retry');
    expect(html).not.toContain('0.00');
    expect(html).not.toContain('Test internal message');
    expect(html).not.toContain('No items awaiting approval.');
  });

  it('keeps healthy sections visible and distinguishes a real zero from a degraded source', () => {
    client.setQueryData(dashboardSnapshotOptions(companyId).queryKey, {
      ...snapshot,
      kpis: { ...snapshot.kpis, totalCashMinor: null, netCashFlowMtdMinor: null, apPayableMinor: '0' },
      sourceStatus: { ...snapshot.sourceStatus, cash: { state: 'error', error: 'Deep provider failure' } },
    } satisfies DashboardSnapshot);

    const html = renderDashboard();

    expect(html).toContain('Some information could not be refreshed.');
    expect(html).toContain('95.00');
    expect(html).toContain('0.00');
    expect(html).toContain('Unavailable');
    expect(html).not.toContain('Deep provider failure');
  });
});

describe('record-specific inbox navigation', () => {
  const item = { label: null, labelBn: null, date: null, amountMinor: null } satisfies Omit<
    DashboardInboxItem,
    'id' | 'kind'
  >;

  it('opens the requested line in its bank account instead of the company principal bank', () => {
    const bankAccountId = 'second-bank';
    const href = inboxItemHref({ ...item, id: 'fee-19', kind: 'bank_line', bankAccountId });
    const accounts = [
      { id: 'default-bank', isPrincipal: true, status: 'ACTIVE' },
      { id: bankAccountId, isPrincipal: false, status: 'ACTIVE' },
    ] as const;

    expect(href).toBe('/app/banking/reconcile/second-bank/fee-19');
    expect(resolveNavigationPath(href)?.section.key).toBe('BANKING');
    expect(selectReconcileBankAccount(accounts, bankAccountId, bankAccountId)).toBe(bankAccountId);
    expect(selectReconcileBankAccount(accounts, '')).toBe('default-bank');
    expect(selectReconcileBankAccount(accounts, 'unavailable-bank', 'unavailable-bank')).toBe('unavailable-bank');
  });

  it('deep-links an older payment approval outside the current 100 and retries its detail request', async () => {
    const oldRequest = { id: 'older-request', reference: 'Outside the approval queue' };
    const currentQueue = Array.from({ length: 100 }, (_, index) => ({ id: `newer-request-${index}` }));
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ entries: currentQueue, total: 101, limit: 100, offset: 0 }))
      .mockResolvedValueOnce(Response.json({ message: 'Temporary failure' }, { status: 500 }))
      .mockResolvedValueOnce(Response.json({ approvalRequest: oldRequest }));

    const href = inboxItemHref({ ...item, id: oldRequest.id, kind: 'payment' });
    expect(href).toBe('/app/purchases/approvals/older-request');
    expect(resolveNavigationPath(href)?.section.key).toBe('PURCHASES');
    expect(await loadPaymentApprovalEntries(companyId)).toEqual(currentQueue);
    await expect(loadPaymentApprovalEntries(companyId, oldRequest.id)).rejects.toMatchObject({ status: 500 });
    expect(await loadPaymentApprovalEntries(companyId, oldRequest.id)).toEqual([oldRequest]);

    expect(fetch.mock.calls.map(([url]) => String(url).replace(/^.*\/companies\//, '/companies/'))).toEqual([
      '/companies/company-1/purchases/payment-approvals?status=PENDING&limit=100',
      '/companies/company-1/purchases/payment-approvals/older-request',
      '/companies/company-1/purchases/payment-approvals/older-request',
    ]);
  });

  it('selects the requested close run in its period even when another run is listed first', () => {
    const periodId = 'november';
    const href = inboxItemHref({ ...item, id: 'review-november', kind: 'close', periodId });
    const runs = [
      { id: 'prepare-december', periodId: 'december' },
      { id: 'rerun-november', periodId },
      { id: 'review-november', periodId },
    ];
    expect(href).toBe('/app/accounting/close/november/review-november');
    expect(resolveNavigationPath(href)?.section.key).toBe('CLOSE');
    expect(selectCloseRun(runs, periodId, 'review-november')).toBe(runs[2]);
    expect(selectCloseRun(runs, periodId)).toBe(runs[1]);
    expect(selectCloseRun(runs, periodId, 'prepare-december')).toBeNull();
  });
});
