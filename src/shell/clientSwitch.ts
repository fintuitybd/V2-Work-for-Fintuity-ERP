// Pure helpers for isolating client-scoped state when switching active companies in ProductionShell.

export const CLIENT_SCOPED_SEARCH_PARAMS: readonly string[] = [
  'company',
  'document',
  'journal',
  'bill',
  'po',
  'grn',
  'run',
  'new',
  'returnId',
  'versionId',
  'periodId',
  'fiscalYearId',
  'branchId',
  'accountId',
  'partyId',
  'assetId',
  'employeeId',
];

/**
 * Keys the active page boundary on both section and active company so switching clients
 * unmounts any open in-memory draft (journal, invoice, close evidence, bill, asset) cleanly.
 */
export function sectionBoundaryKey(sectionKey: string, companyId: string | null | undefined): string {
  return `${sectionKey}:${companyId || 'none'}`;
}

/**
 * Removes client-specific entity identifiers and draft-creation query parameters on company switch,
 * while preserving safe view tabs such as `tab=TRIAL_BALANCE` or `tab=DOCUMENTS`.
 */
export function sanitizeSearchParamsOnCompanySwitch(current: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(current.toString());
  for (const key of CLIENT_SCOPED_SEARCH_PARAMS) {
    next.delete(key);
  }
  if (next.get('tab') === 'NEW') {
    next.delete('tab');
  }
  return next;
}
