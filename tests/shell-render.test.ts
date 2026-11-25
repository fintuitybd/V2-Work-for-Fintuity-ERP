import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AuthProvider, createDemoMe } from '../src/auth/AuthContext';
import type { MeResponse } from '../src/auth/types';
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

function renderShell(me: MeResponse): string {
  return renderToString(
    createElement(AuthProvider, {
      demoModeOverride: true,
      initialMe: me,
      children: createElement(MemoryRouter, { initialEntries: ['/app'], children: createElement(ProductionShell) }),
    }),
  );
}

describe('production shell', () => {
  it('renders the server-backed shell with a skip link, no demo persona controls, and no fake balance assurance', () => {
    const html = renderShell(ownerMe());
    expect(html).toContain('Skip to main content');
    expect(html).toContain('Sales &amp; receivables');
    expect(html).toContain('General ledger');
    expect(html).toContain('Company setup');
    expect(html).toContain('Team &amp; access');
    expect(html).not.toContain('Switch role');
    expect(html).toContain('Payroll');
    expect(html).not.toContain('Secretarial');
    expect(html).not.toContain('Practice cockpit');
    expect(html).not.toContain('Books balanced in real time');
    expect(html).not.toContain('Ready for review');
    expect(html).not.toContain('তাৎক্ষণিক সুষম খতিয়ান');
  });

  it('hides configuration and team administration from an auditor', () => {
    const html = renderShell(auditorMe());
    expect(html).toContain('Reports &amp; statements');
    expect(html).toContain('Audit log');
    expect(html).toContain('Close &amp; controls');
    expect(html).not.toContain('Company setup');
    expect(html).not.toContain('Team &amp; access');
    expect(html).not.toContain('Master data');
  });
});
