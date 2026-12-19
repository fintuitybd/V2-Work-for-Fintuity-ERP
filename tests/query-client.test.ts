import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/auth/api';
import { dashboardApi } from '../src/dashboard/api';
import { registerQueryCacheReset, resetQueryCaches } from '../src/query/cacheReset';
import { queryKeys } from '../src/query/keys';
import {
  appQueryClient,
  clearQueryClientCache,
  createAppQueryClient,
  invalidateCompanyQueries,
} from '../src/query/queryClient';

describe('TanStack Query v5 client and company-scoped keys', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('configures default staleTime, gcTime, refetchOnWindowFocus and retry rules', () => {
    const client = createAppQueryClient();
    const defaults = client.getDefaultOptions().queries;

    expect(defaults?.staleTime).toBe(30_000);
    expect(defaults?.gcTime).toBe(5 * 60_000);
    expect(defaults?.refetchOnWindowFocus).toBe(false);

    const retry = defaults?.retry as (failureCount: number, error: unknown) => boolean;
    expect(typeof retry).toBe('function');

    for (const status of [400, 401, 403, 404, 409, 422]) {
      expect(retry(0, new ApiError(status, 'CLIENT_ERR', 'Client error'))).toBe(false);
    }

    expect(retry(0, new ApiError(500, 'SERVER_ERR', 'Internal error'))).toBe(true);
    expect(retry(1, new ApiError(500, 'SERVER_ERR', 'Internal error'))).toBe(false);
    expect(retry(0, new Error('Network error'))).toBe(true);
    expect(retry(1, new Error('Network error'))).toBe(false);
  });

  it('builds hierarchical company-scoped query keys', () => {
    expect(queryKeys.company('comp-1')).toEqual(['company', 'comp-1']);
    expect(queryKeys.dashboard.snapshot('comp-1')).toEqual(['company', 'comp-1', 'dashboard', 'snapshot', 'current']);
    expect(queryKeys.dashboard.snapshot('comp-1', '2026-08-15')).toEqual([
      'company',
      'comp-1',
      'dashboard',
      'snapshot',
      '2026-08-15',
    ]);
    expect(queryKeys.compliance.summary('comp-1').slice(0, 2)).toEqual(['company', 'comp-1']);
    expect(queryKeys.sales.all('comp-1').slice(0, 2)).toEqual(['company', 'comp-1']);
    expect(queryKeys.purchases.all('comp-1').slice(0, 2)).toEqual(['company', 'comp-1']);
    expect(queryKeys.banking.all('comp-1').slice(0, 2)).toEqual(['company', 'comp-1']);
    expect(queryKeys.accounting.all('comp-1').slice(0, 2)).toEqual(['company', 'comp-1']);
    expect(queryKeys.search.records('comp-1', 'invoice').slice(0, 2)).toEqual(['company', 'comp-1']);
  });

  it('removes previous company cache and invalidates company queries on company switch', async () => {
    const client = createAppQueryClient();
    const keyA = queryKeys.dashboard.snapshot('company-a');
    const keyB = queryKeys.dashboard.snapshot('company-b');

    client.setQueryData(keyA, { kpis: { totalCashMinor: '100' } });
    client.setQueryData(keyB, { kpis: { totalCashMinor: '200' } });
    const dashboardA = queryKeys.dashboard.commandCenter('company-a');
    const dashboardB = queryKeys.dashboard.commandCenter('company-b');
    client.setQueryData(dashboardA, { kpis: { totalCashMinor: '75' } });
    client.setQueryData(dashboardB, { kpis: { totalCashMinor: '125' } });

    await invalidateCompanyQueries(client, 'company-a');

    expect(client.getQueryData(keyA)).toBeUndefined();
    expect(client.getQueryState(keyB)?.isInvalidated).toBe(true);
    expect(client.getQueryData(dashboardA)).toBeUndefined();
    expect(client.getQueryState(dashboardB)?.isInvalidated).toBe(true);
  });

  it('fetches dashboard snapshot via dashboardApi.snapshot', async () => {
    const mockSnapshot = {
      asOf: '2026-08-15',
      generatedAt: '2026-08-15T10:00:00.000Z',
      kpis: {
        totalCashMinor: '1000',
        arReceivableMinor: '500',
        arOverdueMinor: '100',
        apPayableMinor: '300',
        apDueThisWeekMinor: '150',
        netCashFlowMtdMinor: '250',
      },
      inbox: {
        pendingApprovalsCount: 1,
        unmatchedBankLinesCount: 2,
        overdueInvoicesCount: 1,
        upcomingFilingsCount: 0,
      },
      closeProgress: {
        periodCode: '2026-08',
        checksPassed: 3,
        checksTotal: 5,
        status: 'DRAFT',
      },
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

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ snapshot: mockSnapshot }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const result = await dashboardApi.snapshot('comp-1', '2026-08-15');
    expect(result).toEqual(mockSnapshot);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain('/companies/comp-1/dashboard/snapshot?asOf=2026-08-15');
  });

  it('clearQueryClientCache cancels in-flight queries and clears all cached entries', () => {
    const client = createAppQueryClient();
    const key = queryKeys.dashboard.snapshot('comp-1');
    client.setQueryData(key, { kpis: { totalCashMinor: '500' } });
    const cancelSpy = vi.spyOn(client, 'cancelQueries');
    const clearSpy = vi.spyOn(client, 'clear');

    clearQueryClientCache(client);

    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(key)).toBeUndefined();
  });

  it('resetQueryCaches clears appQueryClient and supports registerQueryCacheReset unsubscribe', () => {
    const key = queryKeys.dashboard.snapshot('comp-reset');
    appQueryClient.setQueryData(key, { kpis: { totalCashMinor: '999' } });
    const cancelSpy = vi.spyOn(appQueryClient, 'cancelQueries');

    const extraListener = vi.fn();
    const unsubscribe = registerQueryCacheReset(extraListener);

    resetQueryCaches();

    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(appQueryClient.getQueryData(key)).toBeUndefined();
    expect(extraListener).toHaveBeenCalledTimes(1);

    unsubscribe();
    appQueryClient.setQueryData(key, { kpis: { totalCashMinor: '123' } });
    resetQueryCaches();

    expect(appQueryClient.getQueryData(key)).toBeUndefined();
    expect(extraListener).toHaveBeenCalledTimes(1);
  });
});
