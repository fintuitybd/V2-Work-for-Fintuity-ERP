import { createElement, type ComponentType, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AuthProvider, createDemoMe, type AuthStatus } from '../src/auth/AuthContext';
import type { MeResponse, TeamMember } from '../src/auth/types';
import { AppPreferencesProvider } from '../src/preferences/AppPreferences';
import TeamAccessPage from '../src/pages/TeamAccessPage';
import {
  CLIENT_SCOPED_SEARCH_PARAMS,
  sanitizeSearchParamsOnCompanySwitch,
  sectionBoundaryKey,
} from '../src/shell/clientSwitch';
import ProductionShell from '../src/shell/ProductionShell';

const PracticeAuthProvider = AuthProvider as ComponentType<{
  demoModeOverride?: boolean;
  initialMe?: MeResponse | null;
  initialStatus?: AuthStatus;
  children?: ReactNode;
}>;

const PracticeTeamAccessPage = TeamAccessPage as ComponentType<{
  initialMembers?: TeamMember[];
}>;

function twoClientPracticeMe(): MeResponse {
  const base = createDemoMe();
  const baseCompany = base.companies[0]!;
  return {
    ...base,
    user: {
      ...base.user,
      id: 'partner-user-id',
      name: 'Rafiq Chowdhury FCA',
      email: 'partner@practice.test',
    },
    activeCompanyId: 'client-a-id',
    companies: [
      {
        ...baseCompany,
        id: 'client-a-id',
        legalName: 'Alpha Services Client Ltd',
        tradeName: 'Alpha Services',
      },
      {
        ...baseCompany,
        id: 'client-b-id',
        legalName: 'Beta Distribution Client Ltd',
        tradeName: 'Beta Distribution',
      },
    ],
  };
}

function samplePracticeMembers(): TeamMember[] {
  return [
    {
      userId: 'partner-user-id',
      email: 'partner@practice.test',
      name: 'Rafiq Chowdhury FCA',
      role: 'OWNER',
      status: 'ACTIVE',
      companyScope: [],
      explicitScope: false,
      createdAt: '2026-07-01T00:00:00.000Z',
      lastLoginAt: '2026-11-28T06:00:00.000Z',
    },
    {
      userId: 'preparer-a-id',
      email: 'farzana@practice.test',
      name: 'Farzana Akter',
      role: 'ACCOUNTANT',
      status: 'ACTIVE',
      companyScope: [
        {
          companyId: 'client-a-id',
          legalName: 'Alpha Services Client Ltd',
          role: 'ACCOUNTANT',
          status: 'ACTIVE',
        },
      ],
      explicitScope: true,
      createdAt: '2026-07-01T00:00:00.000Z',
      lastLoginAt: '2026-11-28T05:00:00.000Z',
    },
    {
      userId: 'auditor-temp-id',
      email: 'auditor@external.test',
      name: 'Temporary External Auditor',
      role: 'AUDITOR',
      status: 'ACTIVE',
      companyScope: [
        {
          companyId: 'client-a-id',
          legalName: 'Alpha Services Client Ltd',
          role: 'AUDITOR',
          status: 'ACTIVE',
        },
        {
          companyId: 'client-b-id',
          legalName: 'Beta Distribution Client Ltd',
          role: 'AUDITOR',
          status: 'ACTIVE',
        },
      ],
      explicitScope: true,
      createdAt: '2026-07-02T00:00:00.000Z',
      lastLoginAt: '2026-11-28T05:30:00.000Z',
    },
  ];
}

function withLocaleStorage(locale: 'en-BD' | 'bn-BD', run: () => string): string {
  const store = new Map<string, string>([
    ['fintuity.marketing.locale', locale],
    ['fintuity.v2.preferences', JSON.stringify({ locale })],
  ]);
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, String(value));
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
    },
  });
  try {
    return run();
  } finally {
    if (previousWindow) {
      Object.defineProperty(globalThis, 'window', previousWindow);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
  }
}

describe('Card 15 · Two-client switch isolation and per-client grant controls', () => {
  it('strips client-scoped entity IDs and draft-open params on company switch while keeping safe view tabs', () => {
    const raw = new URLSearchParams(
      'company=client-a-id&document=doc-1&journal=j-1&new=1&tab=NEW&run=r-1&versionId=v-1&periodId=p-1&branchId=b-1',
    );
    const cleaned = sanitizeSearchParamsOnCompanySwitch(raw);
    for (const key of CLIENT_SCOPED_SEARCH_PARAMS) {
      expect(cleaned.has(key)).toBe(false);
    }
    expect(cleaned.has('tab')).toBe(false);

    const safeView = sanitizeSearchParamsOnCompanySwitch(
      new URLSearchParams('tab=TRIAL_BALANCE&company=client-a-id&periodId=p-1&branchId=b-1'),
    );
    expect(safeView.get('tab')).toBe('TRIAL_BALANCE');
    expect(safeView.has('company')).toBe(false);
    expect(safeView.has('periodId')).toBe(false);
    expect(safeView.has('branchId')).toBe(false);
  });

  it('produces distinct section boundary keys across clients so open drafts unmount on switch', () => {
    expect(sectionBoundaryKey('SALES', 'client-a-id')).toBe('SALES:client-a-id');
    expect(sectionBoundaryKey('SALES', 'client-b-id')).toBe('SALES:client-b-id');
    expect(sectionBoundaryKey('LEDGER', 'client-a-id')).not.toBe(sectionBoundaryKey('LEDGER', 'client-b-id'));
    expect(sectionBoundaryKey('CLOSE', null)).toBe('CLOSE:none');
  });

  it('renders two authorized clients in ProductionShell switcher without demo W12 FirmCockpit', () => {
    const html = renderToString(
      createElement(PracticeAuthProvider, {
        demoModeOverride: true,
        initialMe: twoClientPracticeMe(),
        children: createElement(MemoryRouter, {
          initialEntries: ['/app/close'],
          children: createElement(ProductionShell),
        }),
      }),
    );

    expect(html).toContain('Alpha Services Client Ltd');
    expect(html).toContain('Beta Distribution Client Ltd');
    expect(html).toContain('Switch company');
    expect(html).not.toContain('All 60');
    expect(html).not.toContain('Practice cockpit');
    expect(html).not.toContain('Rafiq &amp; Associates — Chartered Accountants');
  });

  it('renders per-client grant badges, revoke buttons, and inline grant controls on TeamAccessPage in EN and BN', () => {
    const me = twoClientPracticeMe();
    const members = samplePracticeMembers();

    const enHtml = withLocaleStorage('en-BD', () =>
      renderToString(
        createElement(PracticeAuthProvider, {
          demoModeOverride: true,
          initialStatus: 'authenticated',
          initialMe: me,
          children: createElement(AppPreferencesProvider, {
            applyDocument: false,
            children: createElement(PracticeTeamAccessPage, { initialMembers: members }),
          }),
        }),
      ),
    );
    expect(enHtml).toContain('Alpha Services Client Ltd');
    expect(enHtml).toContain('Beta Distribution Client Ltd');
    expect(enHtml).toContain('Grant client');
    expect(enHtml).toContain('Revoke Farzana Akter&#x27;s access to Alpha Services Client Ltd');
    expect(enHtml).toContain('Revoke Temporary External Auditor&#x27;s access to Alpha Services Client Ltd');
    expect(enHtml).not.toContain('font-mono');

    const bnHtml = withLocaleStorage('bn-BD', () =>
      renderToString(
        createElement(PracticeAuthProvider, {
          demoModeOverride: true,
          initialStatus: 'authenticated',
          initialMe: me,
          children: createElement(AppPreferencesProvider, {
            applyDocument: false,
            children: createElement(PracticeTeamAccessPage, { initialMembers: members }),
          }),
        }),
      ),
    );
    expect(bnHtml).toContain('ক্লায়েন্ট যোগ করুন');
    expect(bnHtml).toContain('Alpha Services Client Ltd-এ Farzana Akter-এর প্রবেশাধিকার প্রত্যাহার করুন');
    expect(bnHtml).not.toContain('Grant client');
    expect(bnHtml).not.toContain('font-mono');
  });
});
