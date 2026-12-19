import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AuthProvider, createDemoMe } from '../src/auth/AuthContext';
import type { MeResponse } from '../src/auth/types';
import { filterPaletteRows, nextPaletteIndex } from '../src/shell/CommandPalette';
import ProductionShell from '../src/shell/ProductionShell';

function ownerMe(): MeResponse {
  return createDemoMe();
}

function auditorMe(): MeResponse {
  const me = createDemoMe();
  const permissions = ['VIEW_REPORTS', 'EXPORT_DATA'] as const;
  return {
    ...me,
    memberships: me.memberships.map((membership) => ({
      ...membership,
      role: 'AUDITOR',
      permissions: [...permissions],
    })),
    companies: me.companies.map((company) => ({
      ...company,
      role: 'AUDITOR',
      permissions: [...permissions],
    })),
  };
}

function payrollOperatorMe(): MeResponse {
  const me = createDemoMe();
  const permissions = ['VIEW_PAYROLL_PII', 'MANAGE_PAYROLL'] as const;
  return {
    ...me,
    memberships: me.memberships.map((membership) => ({
      ...membership,
      role: 'PAYROLL_OPERATOR',
      permissions: [...permissions],
    })),
    companies: me.companies.map((company) => ({
      ...company,
      role: 'PAYROLL_OPERATOR',
      permissions: [...permissions],
    })),
  };
}

function renderShell(me: MeResponse, initialPath = '/app'): string {
  return renderToString(
    createElement(AuthProvider, {
      demoModeOverride: true,
      initialMe: me,
      children: createElement(MemoryRouter, {
        initialEntries: [initialPath],
        children: createElement(ProductionShell),
      }),
    }),
  );
}

describe('production shell (Precision OS V3 6-hub shell)', () => {
  it('renders the 6-hub shell with skip link, + New quick-create trigger, and zero Terra/demo artifacts', () => {
    const html = renderShell(ownerMe());
    expect(html).toContain('Skip to main content');
    expect(html).toContain('Command Center');
    expect(html).toContain('Sales');
    expect(html).toContain('Purchases');
    expect(html).toContain('Banking');
    expect(html).toContain('Accounting');
    expect(html).toContain('People &amp; Reports');
    expect(html).toContain('Settings');
    expect(html).toContain('+ New');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-label="New quick create"');
    expect(html).toContain('⌘K');
    expect(html).toContain('BDT');
    expect(html).not.toContain('ql-terra-');
    expect(html).not.toContain('bg-slate-900');
    expect(html).not.toContain('Live ledger synced');
    expect(html).not.toContain('Switch role');
    expect(html).not.toContain('Secretarial');
    expect(html).not.toContain('Practice cockpit');
    expect(html).not.toContain('Books balanced in real time');
    expect(html).not.toContain('Ready for review');
    expect(html).not.toContain('তাৎক্ষণিক সুষম খতিয়ান');
  });

  it('hides configuration and team administration from an auditor on nested accounting and report routes', () => {
    const accountingHtml = renderShell(auditorMe(), '/app/accounting/audit');
    expect(accountingHtml).toContain('People &amp; Reports');
    expect(accountingHtml).toContain('Audit log');
    expect(accountingHtml).toContain('Close &amp; controls');
    expect(accountingHtml).not.toContain('Company setup');
    expect(accountingHtml).not.toContain('Team &amp; access');
    expect(accountingHtml).not.toContain('Master data');
    expect(accountingHtml).not.toContain('Quick create');

    const reportsHtml = renderShell(auditorMe(), '/app/reports');
    expect(reportsHtml).toContain('Reports &amp; statements');
    expect(reportsHtml).toContain('Statutory compliance');
    expect(reportsHtml).not.toContain('Company setup');
    expect(reportsHtml).not.toContain('Team &amp; access');
  });

  it('scopes payroll operator strictly to Command Center, People & Reports (/app/payroll), and Settings (/app/account)', () => {
    const html = renderShell(payrollOperatorMe(), '/app/payroll');
    expect(html).toContain('Command Center');
    expect(html).toContain('People &amp; Reports');
    expect(html).toContain('Settings');
    expect(html).toContain('href="/app/payroll"');
    expect(html).toContain('href="/app/account"');
    expect(html).not.toContain('href="/app/sales"');
    expect(html).not.toContain('href="/app/purchases"');
    expect(html).not.toContain('href="/app/banking"');
  });

  it('scopes hub breadcrumb links by role and suppresses links for forbidden URLs', () => {
    const payrollRunsHtml = renderShell(payrollOperatorMe(), '/app/payroll/runs');
    expect(payrollRunsHtml).toMatch(/<a[^>]*href="\/app\/payroll"[^>]*>People &amp; Reports<\/a>/);
    expect(payrollRunsHtml).not.toContain('href="/app/reports"');

    const payrollForbiddenHtml = renderShell(payrollOperatorMe(), '/app/sales/new');
    expect(payrollForbiddenHtml).toContain('You do not have access to this screen');
    expect(payrollForbiddenHtml).toMatch(/<span[^>]*>Sales<\/span>/);
    expect(payrollForbiddenHtml).not.toContain('href="/app/sales"');

    const auditorAccountHtml = renderShell(auditorMe(), '/app/settings/account');
    expect(auditorAccountHtml).toMatch(/<a[^>]*href="\/app\/account"[^>]*>Settings<\/a>/);
    expect(auditorAccountHtml).not.toContain('href="/app/settings/company"');
  });

  it('renders 404 NotFoundPage for unknown subpaths and handles legacy ?tab= URLs without throwing', () => {
    const unknownHtml = renderShell(ownerMe(), '/app/sales/unknown');
    expect(unknownHtml).toContain('This page does not exist');
    expect(unknownHtml).toContain('404');

    const legacyHtml = renderShell(ownerMe(), '/app/sales?tab=RECEIPTS');
    expect(legacyHtml).toContain('Sales');
    expect(legacyHtml).not.toContain('This page does not exist');

    const creditNoteNewHtml = renderShell(ownerMe(), '/app/sales/credit-notes/new');
    expect(creditNoteNewHtml).toContain('New credit note');
    expect(creditNoteNewHtml).not.toContain('This page does not exist');
  });

  it('renders cleanly when mounted inside a parent /app/* route', () => {
    const html = renderToString(
      createElement(AuthProvider, {
        demoModeOverride: true,
        initialMe: ownerMe(),
        children: createElement(MemoryRouter, {
          initialEntries: ['/app/sales/receipts'],
          children: createElement(Routes, {
            children: createElement(Route, {
              path: '/app/*',
              element: createElement(ProductionShell),
            }),
          }),
        }),
      }),
    );
    expect(html).toContain('Sales');
    expect(html).not.toContain('This page does not exist');
  });

  it('filters command palette rows and navigates keyboard index with wraparound', () => {
    const sample = [
      {
        id: '1',
        kind: 'NAVIGATION' as const,
        label: 'Sales & receivables',
        detail: 'Invoices and receipts',
        href: '/app/sales',
      },
      {
        id: '2',
        kind: 'ACTION' as const,
        label: 'New Journal',
        detail: 'Post journal entry',
        href: '/app/accounting/journals',
      },
      { id: '3', kind: 'ENTITY' as const, label: 'INV-0042', detail: 'Acme Corp', href: '/app/sales/invoices/42' },
    ];
    expect(filterPaletteRows(sample, 'journal')).toHaveLength(1);
    expect(filterPaletteRows(sample, 'journal')[0]?.id).toBe('2');
    expect(filterPaletteRows(sample, '')).toHaveLength(3);

    expect(nextPaletteIndex(0, 'ArrowDown', 3)).toBe(1);
    expect(nextPaletteIndex(2, 'ArrowDown', 3)).toBe(0);
    expect(nextPaletteIndex(0, 'ArrowUp', 3)).toBe(2);
    expect(nextPaletteIndex(1, 'Home', 3)).toBe(0);
    expect(nextPaletteIndex(0, 'End', 3)).toBe(2);
    expect(nextPaletteIndex(0, 'ArrowDown', 0)).toBe(0);
  });
});
