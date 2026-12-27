import { describe, expect, it } from 'vitest';
import { permissionsForRole, ROLES, type Role } from '../server/src/auth/permissions';
import {
  NAVIGATION_HUBS,
  NAVIGATION_SECTIONS,
  PRIMARY_HUB_KEYS,
  canAccessSection,
  getQuickCreateItems,
  hubForSection,
  resolveLegacyQueryRedirect,
  resolveNavigationPath,
  visibleNavigationHubs,
  visibleNavigationSections,
  type NavigationAccess,
} from '../src/shell/navigation';

function accessFor(role: Role, organisationPermission = false): NavigationAccess {
  const permissions = new Set(permissionsForRole(role));
  return {
    hasCompany: true,
    hasCompanyPermission: (permission) => permissions.has(permission as never),
    hasOrganisationPermission: () => organisationPermission,
  };
}

describe('role-aware navigation', () => {
  it('gives every role a Home and Account entry', () => {
    for (const role of ROLES) {
      const keys = visibleNavigationSections(accessFor(role)).map((section) => section.key);
      expect(keys).toContain('HOME');
      expect(keys).toContain('ACCOUNT');
    }
  });

  it('does not show setup or team administration to an accountant', () => {
    const keys = visibleNavigationSections(accessFor('ACCOUNTANT')).map((section) => section.key);
    expect(keys).not.toContain('SETUP');
    expect(keys).not.toContain('TEAM');
    expect(keys).toContain('LEDGER');
    expect(keys).toContain('REPORTS');
  });

  it('keeps an operator to drafts, limited reports and stock movement', () => {
    const keys = visibleNavigationSections(accessFor('OPERATOR')).map((section) => section.key);
    expect(keys).toEqual(['HOME', 'SALES', 'PURCHASES', 'INVENTORY', 'PRACTICE', 'ACCOUNT']);
    expect(keys).not.toContain('REPORTS');
    expect(keys).not.toContain('LEDGER');
    expect(keys).not.toContain('SETUP');
  });

  it('scopes a payroll operator to home, payroll, the client roster and account', () => {
    const keys = visibleNavigationSections(accessFor('PAYROLL_OPERATOR' as Role)).map((section) => section.key);
    expect(keys).toEqual(['HOME', 'PAYROLL', 'PRACTICE', 'ACCOUNT']);
    expect(keys).not.toContain('REPORTS');
    expect(keys).not.toContain('LEDGER');
    expect(keys).not.toContain('AUDIT');
    expect(keys).not.toContain('TEAM');
  });

  it('gives an auditor read-only evidence screens but no configuration', () => {
    const keys = visibleNavigationSections(accessFor('AUDITOR')).map((section) => section.key);
    expect(keys).toContain('REPORTS');
    expect(keys).toContain('CLOSE');
    expect(keys).toContain('AUDIT');
    expect(keys).toContain('LEDGER');
    expect(keys).not.toContain('MASTERS');
    expect(keys).not.toContain('SETUP');
    expect(keys).not.toContain('TEAM');
  });

  it('shows team administration only to a user with the organisation permission', () => {
    const without = visibleNavigationSections(accessFor('OWNER', false)).map((section) => section.key);
    const withPermission = visibleNavigationSections(accessFor('OWNER', true)).map((section) => section.key);
    expect(without).not.toContain('TEAM');
    expect(withPermission).toContain('TEAM');
  });

  it('rejects unknown deep links instead of pretending they are a section', () => {
    expect(resolveNavigationPath('/app/sales')?.section.key).toBe('SALES');
    expect(resolveNavigationPath('/app/sales/')?.section.key).toBe('SALES');
    expect(resolveNavigationPath('/app/sales/unknown')).toBeNull();
    expect(resolveNavigationPath('/app/not-a-screen')).toBeNull();
  });

  it('treats canonical nested routes as canonical without redirecting back to ?tab=', () => {
    expect(resolveNavigationPath('/app')).toMatchObject({ canonical: true });
    expect(resolveNavigationPath('/app')?.section.key).toBe('HOME');
    expect(resolveNavigationPath('/app/home')).toMatchObject({
      canonical: false,
      redirectTo: '/app',
    });
    expect(resolveNavigationPath('/app/sales/new')).toMatchObject({ canonical: true });
    expect(resolveNavigationPath('/app/sales/new')?.section.key).toBe('SALES');
    expect(resolveNavigationPath('/app/sales/credit-notes/new')).toMatchObject({
      canonical: true,
      subLabelEn: 'New credit note',
    });
    expect(resolveNavigationPath('/app/sales/credit-notes/new')?.section.key).toBe('SALES');
    expect(resolveNavigationPath('/app/sales/invoices/abc-123')).toMatchObject({ canonical: true });
    expect(resolveNavigationPath('/app/sales/receipts')).toMatchObject({ canonical: true });
    expect(resolveNavigationPath('/app/purchases/inbox')).toMatchObject({ canonical: true });
    expect(resolveNavigationPath('/app/purchases/bills/bill-99')?.section.key).toBe('PURCHASES');
    expect(resolveNavigationPath('/app/banking/reconcile')?.section.key).toBe('BANKING');
    expect(resolveNavigationPath('/app/banking/treasury')?.section.key).toBe('TREASURY');
    expect(resolveNavigationPath('/app/accounting')).toMatchObject({
      canonical: false,
      redirectTo: '/app/accounting/journals',
    });
    expect(resolveNavigationPath('/app/accounting/journals')).toMatchObject({ canonical: true });
    expect(resolveNavigationPath('/app/accounting/journals/j-42')?.section.key).toBe('LEDGER');
    expect(resolveNavigationPath('/app/accounting/trial-balance')?.section.key).toBe('LEDGER');
    expect(resolveNavigationPath('/app/accounting/close')?.section.key).toBe('CLOSE');
    expect(resolveNavigationPath('/app/accounting/audit')?.section.key).toBe('AUDIT');
    expect(resolveNavigationPath('/app/reports/vat-return')?.section.key).toBe('REPORTS');
    expect(resolveNavigationPath('/app/settings')).toMatchObject({
      canonical: false,
      redirectTo: '/app/settings/company',
    });
    expect(resolveNavigationPath('/app/settings/team')?.section.key).toBe('TEAM');
    expect(resolveNavigationPath('/app/settings/account')?.section.key).toBe('ACCOUNT');
    expect(resolveNavigationPath('/app/sales/unknown')).toBeNull();
    expect(resolveNavigationPath('/app/not-a-screen')).toBeNull();
  });

  it('maps legacy ?tab=, ?report=, ?document=, ?journal=, and ?run= query URLs to canonical nested paths', () => {
    expect(resolveLegacyQueryRedirect('/app/sales', '?tab=RECEIPTS')).toBe('/app/sales/receipts');
    expect(resolveLegacyQueryRedirect('/app/sales', '?document=abc-123&company=c1')).toBe(
      '/app/sales/invoices/abc-123?company=c1',
    );
    expect(resolveLegacyQueryRedirect('/app/purchases', '?tab=PAYMENTS')).toBe('/app/purchases/payments');
    expect(resolveLegacyQueryRedirect('/app/ledger', '?tab=TRIAL_BALANCE')).toBe('/app/accounting/trial-balance');
    expect(resolveLegacyQueryRedirect('/app/ledger', '?journal=j-10')).toBe('/app/accounting/journals/j-10');
    expect(resolveLegacyQueryRedirect('/app/payroll', '?run=r-5')).toBe('/app/payroll/runs/r-5');
    expect(resolveLegacyQueryRedirect('/app/reports', '?report=VAT_RETURN_DRAFT&search=mushak')).toBe(
      '/app/reports/vat-return?search=mushak',
    );
    expect(resolveLegacyQueryRedirect('/app/sales/receipts', '?search=rec')).toBeNull();
    expect(resolveLegacyQueryRedirect('/app/sales', '?company=c1')).toBeNull();
  });

  it('groups navigation into 6 primary hubs plus bottom-pinned Settings', () => {
    expect(PRIMARY_HUB_KEYS).toEqual([
      'COMMAND_CENTER',
      'SALES',
      'PURCHASES',
      'BANKING',
      'ACCOUNTING',
      'PEOPLE_REPORTS',
    ]);
    expect(NAVIGATION_HUBS.map((h) => h.key)).toEqual([
      'COMMAND_CENTER',
      'SALES',
      'PURCHASES',
      'BANKING',
      'ACCOUNTING',
      'PEOPLE_REPORTS',
      'SETTINGS',
    ]);
    expect(NAVIGATION_HUBS.find((h) => h.key === 'SETTINGS')?.pinnedBottom).toBe(true);
    expect(hubForSection('TREASURY').key).toBe('BANKING');
    expect(hubForSection('CLOSE').key).toBe('ACCOUNTING');
    expect(resolveNavigationPath('/app/practice')?.section.key).toBe('PRACTICE');
    expect(hubForSection('PRACTICE').key).toBe('PEOPLE_REPORTS');
    expect(hubForSection('PAYROLL').key).toBe('PEOPLE_REPORTS');
    expect(hubForSection('ACCOUNT').key).toBe('SETTINGS');
  });

  it('filters visibleNavigationHubs and sets defaultPath per role', () => {
    const ownerHubs = visibleNavigationHubs(accessFor('OWNER', true));
    expect(ownerHubs.map((h) => h.key)).toEqual([
      'COMMAND_CENTER',
      'SALES',
      'PURCHASES',
      'BANKING',
      'ACCOUNTING',
      'PEOPLE_REPORTS',
      'SETTINGS',
    ]);

    const payrollHubs = visibleNavigationHubs(accessFor('PAYROLL_OPERATOR' as Role));
    expect(payrollHubs.map((h) => h.key)).toEqual(['COMMAND_CENTER', 'PEOPLE_REPORTS', 'SETTINGS']);
    expect(payrollHubs.find((h) => h.key === 'PEOPLE_REPORTS')?.defaultPath).toBe('/app/payroll');
    expect(payrollHubs.find((h) => h.key === 'SETTINGS')?.defaultPath).toBe('/app/account');

    const auditorHubs = visibleNavigationHubs(accessFor('AUDITOR'));
    expect(auditorHubs.map((h) => h.key)).toEqual([
      'COMMAND_CENTER',
      'SALES',
      'PURCHASES',
      'BANKING',
      'ACCOUNTING',
      'PEOPLE_REPORTS',
      'SETTINGS',
    ]);
    expect(auditorHubs.find((h) => h.key === 'SETTINGS')?.defaultPath).toBe('/app/account');
    expect(auditorHubs.find((h) => h.key === 'ACCOUNTING')?.items.map((i) => i.key)).toEqual([
      'LEDGER',
      'INVENTORY',
      'CLOSE',
      'AUDIT',
    ]);
  });

  it('scopes getQuickCreateItems to permitted commercial and posting actions', () => {
    const ownerItems = getQuickCreateItems(accessFor('OWNER'));
    expect(ownerItems.map((i) => i.href)).toEqual([
      '/app/sales/new',
      '/app/purchases/new',
      '/app/sales/receipts',
      '/app/purchases/payments',
      '/app/accounting/journals',
    ]);

    const operatorItems = getQuickCreateItems(accessFor('OPERATOR'));
    expect(operatorItems.map((i) => i.href)).toEqual(['/app/sales/new', '/app/purchases/new']);

    expect(getQuickCreateItems(accessFor('AUDITOR'))).toEqual([]);
    expect(getQuickCreateItems(accessFor('PAYROLL_OPERATOR' as Role))).toEqual([]);

    const permissions = new Set(permissionsForRole('OWNER'));
    const smeQuick = getQuickCreateItems({
      hasCompany: true,
      hasCompanyPermission: (permission) => permissions.has(permission as never),
      hasOrganisationPermission: () => true,
      excludedSections: ['PURCHASES'],
    });
    expect(smeQuick.map((i) => i.href)).toEqual(['/app/sales/new', '/app/sales/receipts', '/app/accounting/journals']);
  });

  it('has an English and Bangla label for every exposed navigation item', () => {
    for (const section of NAVIGATION_SECTIONS) {
      expect(section.labelEn.trim().length).toBeGreaterThan(0);
      expect(section.labelBn.trim().length).toBeGreaterThan(0);
      expect(section.descriptionEn.trim().length).toBeGreaterThan(0);
      expect(section.descriptionBn.trim().length).toBeGreaterThan(0);
    }
  });

  it('never exposes a demo-only module in the production navigation', () => {
    const labels = NAVIGATION_SECTIONS.map((section) => `${section.labelEn} ${section.path}`).join(' ');
    expect(labels).not.toMatch(/secretarial|firm cockpit/i);
  });

  it('requires every permission in a companyAll rule', () => {
    const reports = NAVIGATION_SECTIONS.find((section) => section.key === 'REPORTS')!;
    const access: NavigationAccess = {
      hasCompany: true,
      hasCompanyPermission: (permission) => permission === 'VIEW_REPORTS',
      hasOrganisationPermission: () => false,
    };
    expect(canAccessSection(reports, access)).toBe(true);
    expect(
      canAccessSection(reports, {
        hasCompany: true,
        hasCompanyPermission: () => false,
        hasOrganisationPermission: () => false,
      }),
    ).toBe(false);
  });

  it('lets an organisation owner reach first-company setup before a company exists', () => {
    const setup = NAVIGATION_SECTIONS.find((section) => section.key === 'SETUP')!;
    const noCompanyOwner: NavigationAccess = {
      hasCompany: false,
      hasCompanyPermission: () => false,
      hasOrganisationPermission: (permission) => permission === 'MANAGE_USERS_AND_ORG',
    };
    expect(canAccessSection(setup, noCompanyOwner)).toBe(true);
    expect(
      canAccessSection(setup, {
        hasCompany: false,
        hasCompanyPermission: () => false,
        hasOrganisationPermission: () => false,
      }),
    ).toBe(false);
    expect(canAccessSection(setup, accessFor('OWNER'))).toBe(true);
  });

  it('hides excluded sections under service_sme pilot scope while keeping in-scope sections accessible', () => {
    const permissions = new Set(permissionsForRole('OWNER'));
    const smeAccess: NavigationAccess = {
      hasCompany: true,
      hasCompanyPermission: (permission) => permissions.has(permission as never),
      hasOrganisationPermission: () => true,
      excludedSections: ['PAYROLL', 'PURCHASES', 'TREASURY', 'INVENTORY', 'COMPLIANCE'],
    };
    const keys = visibleNavigationSections(smeAccess).map((section) => section.key);
    expect(keys).toEqual([
      'HOME',
      'SALES',
      'BANKING',
      'LEDGER',
      'MASTERS',
      'REPORTS',
      'PRACTICE',
      'CLOSE',
      'AUDIT',
      'SETUP',
      'TEAM',
      'ACCOUNT',
    ]);
    for (const excluded of ['PAYROLL', 'PURCHASES', 'TREASURY', 'INVENTORY', 'COMPLIANCE'] as const) {
      expect(
        canAccessSection(
          NAVIGATION_SECTIONS.find((s) => s.key === excluded)!,
          smeAccess,
        ),
      ).toBe(false);
    }
  });
});
