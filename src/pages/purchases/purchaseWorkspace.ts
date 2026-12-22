import { queryOptions, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext } from 'react';
import type { usePreferences } from '../../preferences/AppPreferences';
import { masterApi } from '../../masters/api';
import { purchaseApi } from '../../purchases/api';
import { queryKeys } from '../../query/keys';
import { setupApi } from '../../setup/api';
import type { PurchaseRefs } from './purchasesRefs';

export interface PurchaseWorkspace {
  companyId: string;
  locale: ReturnType<typeof usePreferences>['locale'];
  L: (en: string, bn: string) => string;
  refs: PurchaseRefs;
  canPost: boolean;
  canReverse: boolean;
  canApprove: boolean;
  canCreateDraft: boolean;
  canManageSettings: boolean;
  canViewReports: boolean;
}

export const PurchaseWorkspaceContext = createContext<PurchaseWorkspace | null>(null);

export function usePurchaseWorkspace() {
  const workspace = useContext(PurchaseWorkspaceContext);
  if (!workspace) throw new Error('Purchase workspace is unavailable.');
  return workspace;
}

export const purchaseKey = queryKeys.purchases.all;

async function loadReferencePages<T>(
  load: (page: number) => Promise<{ entries: T[]; total: number }>,
): Promise<T[]> {
  const first = await load(1);
  const entries = [...first.entries];
  const pageCount = Math.ceil(first.total / 100);
  for (let page = 2; page <= pageCount; page += 1) {
    const result = await load(page);
    entries.push(...result.entries);
  }
  return entries;
}

export function useChangedPurchases(companyId: string) {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: purchaseKey(companyId) });
    void client.invalidateQueries({ queryKey: queryKeys.dashboard.commandCenter(companyId) });
  };
}

export function refsOptions(companyId: string) {
  return queryOptions({
    queryKey: [...purchaseKey(companyId), 'refs'],
    enabled: Boolean(companyId),
    staleTime: 60_000,
    queryFn: async (): Promise<PurchaseRefs> => {
      const [parties, items, branches, warehouses, accounts, bankAccounts] = await Promise.all([
        loadReferencePages(async (page) => {
          const { parties, total } = await masterApi.parties(companyId, { types: ['SUPPLIER', 'BOTH'], page, pageSize: 100 });
          return { entries: parties, total };
        }),
        loadReferencePages(async (page) => {
          const { items, total } = await masterApi.items(companyId, { includeInactive: false, page, pageSize: 100 });
          return { entries: items, total };
        }),
        masterApi.branches(companyId, false),
        masterApi.warehouses(companyId, { includeInactive: false }),
        setupApi.accounts(companyId),
        setupApi.bankAccounts(companyId),
      ]);
      return {
        suppliers: parties,
        items,
        branches: branches.branches,
        warehouses: warehouses.warehouses,
        accounts: accounts.accounts,
        bankAccounts: bankAccounts.bankAccounts,
      };
    },
  });
}

export const orderOptions = (companyId: string, partyId?: string) => queryOptions({
  queryKey: [...purchaseKey(companyId), 'orders', partyId ?? null],
  queryFn: () => purchaseApi.listPurchaseOrders(companyId, partyId ? { partyId } : undefined),
});

export const grnOptions = (companyId: string, partyId?: string) => queryOptions({
  queryKey: [...purchaseKey(companyId), 'grns', partyId ?? null],
  queryFn: () => purchaseApi.listGoodsReceivedNotes(companyId, partyId ? { partyId } : undefined),
});
