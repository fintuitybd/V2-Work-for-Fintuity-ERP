import { useQuery, useQueryClient, queryOptions } from '@tanstack/react-query';
import { useAuth } from '../../auth/AuthContext';
import { masterApi } from '../../masters/api';
import { queryKeys } from '../../query/keys';
import { salesApi, type SalesDocument, type SalesDocumentType } from '../../sales/api';
import { setupApi } from '../../setup/api';

export const salesPaths = {
  invoices: '/app/sales/invoices',
  quotes: '/app/sales/quotes',
  orders: '/app/sales/orders',
  creditNotes: '/app/sales/credit-notes',
  receipts: '/app/sales/receipts',
  customers: '/app/sales/customers',
  ageing: '/app/sales/ageing',
  vat: '/app/sales/vat-register',
  tax: '/app/sales/tax-policy',
} as const;

export function salesDocumentPath(document: Pick<SalesDocument, 'docType' | 'id'>) {
  const routes: Record<SalesDocumentType, string> = {
    SALES_INVOICE: salesPaths.invoices,
    DEBIT_NOTE: salesPaths.invoices,
    SALES_QUOTATION: salesPaths.quotes,
    PROFORMA_INVOICE: salesPaths.orders,
    CREDIT_NOTE: salesPaths.creditNotes,
  };
  return `${routes[document.docType]}/${encodeURIComponent(document.id)}`;
}

export function salesDocumentRedirect(document: Pick<SalesDocument, 'docType' | 'id'>, pathname: string) {
  const canonical = salesDocumentPath(document);
  return pathname.replace(/\/+$/, '') === canonical ? null : canonical;
}

export function customerStatementPath(partyId: string) {
  return `${salesPaths.ageing}?${new URLSearchParams({ customer: partyId })}`;
}

export function customerStatementOptions(companyId: string, partyId: string, from: string, to: string) {
  return queryOptions({
    queryKey: [...queryKeys.sales.all(companyId), 'statement', partyId, from, to],
    queryFn: async () => (await salesApi.statement(companyId, partyId, from, to)).statement,
    enabled: Boolean(companyId && partyId && from && to),
  });
}

export function salesDocumentOptions(companyId: string, documentId: string | undefined, asOf?: string) {
  const documentKey = [...queryKeys.sales.all(companyId), 'document', documentId];
  return queryOptions({
    queryKey: asOf ? [...documentKey, asOf] : documentKey,
    queryFn: async () => (await salesApi.document(companyId, documentId!, asOf)).document,
    enabled: Boolean(companyId && documentId),
  });
}

export function useSalesReferences() {
  const auth = useAuth();
  const companyId = auth.activeCompany?.id ?? '';
  const isServiceSme = auth.pilotScopeProfile === 'service_sme';
  return useQuery({
    queryKey: [...queryKeys.sales.all(companyId), 'references', isServiceSme],
    enabled: Boolean(companyId),
    staleTime: 60_000,
    queryFn: async () => {
      const [parties, items, branches, warehouses, accounts, bankAccounts] = await Promise.all([
        masterApi.parties(companyId, { types: ['CUSTOMER', 'BOTH'], pageSize: 100 }),
        masterApi.items(companyId, { includeInactive: false, pageSize: 100 }),
        masterApi.branches(companyId, false),
        isServiceSme ? { warehouses: [] } : masterApi.warehouses(companyId, { includeInactive: false }),
        setupApi.accounts(companyId),
        setupApi.bankAccounts(companyId),
      ]);
      return {
        parties: parties.parties,
        items: items.items,
        branches: branches.branches,
        warehouses: warehouses.warehouses,
        accounts: accounts.accounts,
        bankAccounts: bankAccounts.bankAccounts,
      };
    },
  });
}

export function useSalesChanges(companyId: string) {
  const client = useQueryClient();
  return (document?: SalesDocument) => {
    if (document) client.setQueryData(salesDocumentOptions(companyId, document.id).queryKey, document);
    void client.invalidateQueries({ queryKey: queryKeys.sales.all(companyId) });
    void client.invalidateQueries({ queryKey: queryKeys.dashboard.commandCenter(companyId) });
  };
}
