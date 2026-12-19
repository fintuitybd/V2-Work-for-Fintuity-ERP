export const queryKeys = {
  company: (companyId: string) => ['company', companyId] as const,
  dashboard: {
    commandCenter: (companyId: string) => ['dashboard-snapshot', companyId] as const,
    snapshot: (companyId: string, asOf?: string) =>
      ['company', companyId, 'dashboard', 'snapshot', asOf ?? 'current'] as const,
  },
  compliance: {
    summary: (companyId: string) => ['company', companyId, 'compliance', 'summary'] as const,
  },
  sales: {
    all: (companyId: string) => ['company', companyId, 'sales'] as const,
  },
  purchases: {
    all: (companyId: string) => ['company', companyId, 'purchases'] as const,
  },
  banking: {
    all: (companyId: string) => ['company', companyId, 'banking'] as const,
  },
  accounting: {
    all: (companyId: string) => ['company', companyId, 'accounting'] as const,
  },
  search: {
    records: (companyId: string, query: string) => ['company', companyId, 'search', query] as const,
  },
} as const;
