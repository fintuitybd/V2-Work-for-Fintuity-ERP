import type { PilotScopeProfile } from '../config.ts';
import { AppError } from '../errors.ts';

export type PilotExclusionId = 'EXC-01' | 'EXC-02' | 'EXC-03' | 'EXC-04' | 'EXC-05' | 'EXC-06';

export interface PilotExclusionMatch {
  exclusionId: PilotExclusionId;
  moduleName: string;
}

export const SERVICE_SME_ALLOWED_REPORT_KEYS = new Set<string>([
  'TRIAL_BALANCE',
  'GENERAL_LEDGER',
  'PROFIT_AND_LOSS',
  'BALANCE_SHEET',
  'CASH_FLOW',
  'CHANGES_IN_EQUITY',
  'AR_AGEING',
  'JOURNAL_LISTING',
]);

export const EXCLUDED_UI_SECTIONS_BY_PROFILE: Record<PilotScopeProfile, readonly string[]> = {
  full: [],
  service_sme: ['PAYROLL', 'PURCHASES', 'TREASURY', 'INVENTORY', 'COMPLIANCE'],
};

const PREFIX_RULES: ReadonlyArray<{ prefix: string; exclusion: PilotExclusionMatch }> = [
  {
    prefix: '/companies/:companyId/payroll',
    exclusion: { exclusionId: 'EXC-01', moduleName: 'Payroll & Bank Disbursement' },
  },
  {
    prefix: '/companies/:companyId/fixed-assets',
    exclusion: { exclusionId: 'EXC-02', moduleName: 'Fixed Assets Register & Depreciation' },
  },
  {
    prefix: '/companies/:companyId/inventory',
    exclusion: { exclusionId: 'EXC-03', moduleName: 'Inventory, Warehouses & Mushak 4.3' },
  },
  {
    prefix: '/companies/:companyId/warehouses',
    exclusion: { exclusionId: 'EXC-03', moduleName: 'Inventory, Warehouses & Mushak 4.3' },
  },
  {
    prefix: '/companies/:companyId/reports/stock-valuation',
    exclusion: { exclusionId: 'EXC-03', moduleName: 'Inventory, Warehouses & Mushak 4.3' },
  },
  {
    prefix: '/companies/:companyId/reports/mushak-6-5',
    exclusion: { exclusionId: 'EXC-03', moduleName: 'Inventory, Warehouses & Mushak 4.3' },
  },
  {
    prefix: '/companies/:companyId/reports/mushak-6-2-1',
    exclusion: { exclusionId: 'EXC-03', moduleName: 'Inventory, Warehouses & Mushak 4.3' },
  },
  {
    prefix: '/companies/:companyId/purchases',
    exclusion: { exclusionId: 'EXC-04', moduleName: 'Purchases, AP/VDS/TDS & Treasury Challans' },
  },
  {
    prefix: '/companies/:companyId/treasury',
    exclusion: { exclusionId: 'EXC-04', moduleName: 'Purchases, AP/VDS/TDS & Treasury Challans' },
  },
  {
    prefix: '/companies/:companyId/reports/ap-ageing',
    exclusion: { exclusionId: 'EXC-04', moduleName: 'Purchases, AP/VDS/TDS & Treasury Challans' },
  },
  {
    prefix: '/companies/:companyId/reports/vat-purchase-register',
    exclusion: { exclusionId: 'EXC-04', moduleName: 'Purchases, AP/VDS/TDS & Treasury Challans' },
  },
  {
    prefix: '/companies/:companyId/reports/mushak-6-8',
    exclusion: { exclusionId: 'EXC-04', moduleName: 'Purchases, AP/VDS/TDS & Treasury Challans' },
  },
  {
    prefix: '/companies/:companyId/reports/mushak-6-10',
    exclusion: { exclusionId: 'EXC-04', moduleName: 'Purchases, AP/VDS/TDS & Treasury Challans' },
  },
  {
    prefix: '/companies/:companyId/compliance',
    exclusion: { exclusionId: 'EXC-05', moduleName: 'Statutory Filing Reliance' },
  },
  {
    prefix: '/companies/:companyId/reports/vat-return',
    exclusion: { exclusionId: 'EXC-05', moduleName: 'Statutory Filing Reliance' },
  },
  {
    prefix: '/companies/:companyId/reports/vat-sales-register',
    exclusion: { exclusionId: 'EXC-05', moduleName: 'Statutory Filing Reliance' },
  },
  {
    prefix: '/companies/:companyId/sales/vat-register',
    exclusion: { exclusionId: 'EXC-05', moduleName: 'Statutory Filing Reliance' },
  },
  {
    prefix: '/companies/:companyId/reports/withholding-register',
    exclusion: { exclusionId: 'EXC-05', moduleName: 'Statutory Filing Reliance' },
  },
  {
    prefix: '/companies/:companyId/reports/withholding',
    exclusion: { exclusionId: 'EXC-05', moduleName: 'Statutory Filing Reliance' },
  },
  {
    prefix: '/companies/:companyId/reports/corporate-tax',
    exclusion: { exclusionId: 'EXC-05', moduleName: 'Statutory Filing Reliance' },
  },
  {
    prefix: '/companies/:companyId/reports/ita-section30-audit',
    exclusion: { exclusionId: 'EXC-05', moduleName: 'Statutory Filing Reliance' },
  },
  {
    prefix: '/companies/:companyId/reports/audit-pack',
    exclusion: { exclusionId: 'EXC-05', moduleName: 'Statutory Filing Reliance' },
  },
  {
    prefix: '/companies/:companyId/banking/mfs',
    exclusion: { exclusionId: 'EXC-06', moduleName: 'MFS Webhooks & Unidentified-Payer Suspense' },
  },
  {
    prefix: '/companies/:companyId/mfs',
    exclusion: { exclusionId: 'EXC-06', moduleName: 'MFS Webhooks & Unidentified-Payer Suspense' },
  },
];

function matchesPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

export function resolveReportKeyExclusion(
  profile: PilotScopeProfile,
  reportKey: string | undefined,
): PilotExclusionMatch | null {
  if (profile !== 'service_sme') return null;
  if (reportKey && SERVICE_SME_ALLOWED_REPORT_KEYS.has(reportKey)) return null;
  if (reportKey === 'STOCK_VALUATION' || reportKey === 'MUSHAK_6_5' || reportKey === 'MUSHAK_6_2_1') {
    return { exclusionId: 'EXC-03', moduleName: 'Inventory & Stock Reports' };
  }
  if (
    reportKey === 'AP_AGEING' ||
    reportKey === 'VAT_PURCHASE_REGISTER' ||
    reportKey === 'MUSHAK_6_8' ||
    reportKey === 'MUSHAK_6_10'
  ) {
    return { exclusionId: 'EXC-04', moduleName: 'Purchases & Payables Reports' };
  }
  return { exclusionId: 'EXC-05', moduleName: 'Statutory Tax & VAT Filings' };
}

export function resolvePilotRouteExclusion(
  profile: PilotScopeProfile,
  routeUrl: string,
  params?: Record<string, string | undefined>,
): PilotExclusionMatch | null {
  if (profile !== 'service_sme') return null;
  const path = routeUrl.startsWith('/api/v1') ? routeUrl.slice('/api/v1'.length) : routeUrl;
  if (path === '/companies/:companyId/reports/export/:reportKey') {
    return resolveReportKeyExclusion(profile, params?.reportKey);
  }
  for (const rule of PREFIX_RULES) {
    if (matchesPrefix(path, rule.prefix)) {
      return rule.exclusion;
    }
  }
  return null;
}

export function createPilotExclusionError(profile: PilotScopeProfile, exclusion: PilotExclusionMatch): AppError {
  return new AppError(
    403,
    'MODULE_EXCLUDED_IN_PILOT_SCOPE',
    `${exclusion.moduleName} (${exclusion.exclusionId}) is excluded under the active ${profile} pilot scope.`,
    {
      pilotScopeProfile: profile,
      exclusionId: exclusion.exclusionId,
      module: exclusion.moduleName,
    },
  );
}
