import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../src/auth/AuthContext';
import { createTestMe } from './helpers/auth';
import { RequireAuth } from '../src/auth/guards';
import { shouldForwardComboboxEnterToGrid } from '../src/components/ui/EntityCombobox';
import type { CloseRun } from '../src/close/api';
import { formatPoisha } from '../src/core/money';
import { getRootRecoveryCopy } from '../src/core/rootRecovery';
import {
  loadPreferredLocale,
  loadStoredPreferences,
  MARKETING_LOCALE_KEY,
  PREFERENCES_KEY,
  savePreferredLocale,
} from '../src/core/storage/preferences';
import { MarketingUiContext } from '../src/marketing/MarketingApp';
import LandingPage from '../src/marketing/pages/LandingPage';
import { text, type MarketingLocale } from '../src/marketing/content';
import LoginPage from '../src/pages/auth/LoginPage';
import ClosePage from '../src/pages/close/ClosePage';
import { computePrintPaginationMeta, ReportPrintPreviewSheet } from '../src/pages/reports/ReportPrintModal';
import { CheckList } from '../src/pages/reports/reportUi';
import { AppPreferencesProvider } from '../src/preferences/AppPreferences';
import type { VatRegisterReport } from '../src/reports/api';
import type { FiscalPeriod } from '../src/setup/api';
import { AppSidebar } from '../src/shell/AppSidebar';

function withMockStorage(initial: Record<string, string>, run: (store: Map<string, string>) => void): void {
  const store = new Map<string, string>(Object.entries(initial));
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
    run(store);
  } finally {
    if (previousWindow) {
      Object.defineProperty(globalThis, 'window', previousWindow);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
  }
}

function moneyFor(locale: 'en-BD' | 'bn-BD', numeral: 'latin' | 'bn' = locale === 'bn-BD' ? 'bn' : 'latin') {
  return (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) =>
    formatPoisha(poisha, {
      locale,
      numeral,
      grouping: 'LAKH_CRORE',
      showSymbol: options?.symbol !== false,
      showSign: Boolean(options?.sign && poisha > 0n),
    });
}

describe('Card 12 Slice 2 · UX-04 locale continuity & recovery', () => {
  it('propagates marketing Bangla choice to app/auth preferences and syncs explicit changes across boundaries', () => {
    withMockStorage({ [MARKETING_LOCALE_KEY]: 'bn-BD' }, (store) => {
      expect(loadPreferredLocale()).toBe('bn-BD');
      expect(loadStoredPreferences().locale).toBe('bn-BD');

      savePreferredLocale('en-BD');
      expect(store.get(MARKETING_LOCALE_KEY)).toBe('en-BD');
      expect(loadStoredPreferences().locale).toBe('en-BD');
    });

    withMockStorage({}, () => {
      expect(loadPreferredLocale()).toBe('en-BD');
    });
  });

  it('provides localized root recovery copy in EN and BN', () => {
    const en = getRootRecoveryCopy('en-BD');
    const bn = getRootRecoveryCopy('bn-BD');
    expect(en.title).toContain('Fintuity Accounting Suite');
    expect(en.retry).toBe('Try again');
    expect(bn.title).toContain('ফিনটুইটি');
    expect(bn.retry).toBe('আবার চেষ্টা করুন');
  });

  it('localizes RequireAuth unavailable state copy and accessible retry button', () => {
    withMockStorage({ [PREFERENCES_KEY]: JSON.stringify({ locale: 'bn-BD' }) }, () => {
      const bnErrHtml = renderToString(
        createElement(AuthProvider, {
          initialMe: null,
          initialStatus: 'error',
          children: createElement(
            MemoryRouter,
            null,
            createElement(RequireAuth, null, createElement('div', null, 'OK')),
          ),
        }),
      );
      expect(bnErrHtml).toContain('আপাতত সাইন ইন করা যাচ্ছে না। আবার চেষ্টা করুন।');
      expect(bnErrHtml).toContain('সার্ভারের সাথে সংযোগ করা যায়নি। কোনো আর্থিক তথ্য লোড করা হয়নি।');
      expect(bnErrHtml).toContain('aria-label="আবার চেষ্টা করুন"');
    });

    withMockStorage({ [PREFERENCES_KEY]: JSON.stringify({ locale: 'en-BD' }) }, () => {
      const enErrHtml = renderToString(
        createElement(AuthProvider, {
          initialMe: null,
          initialStatus: 'error',
          children: createElement(
            MemoryRouter,
            null,
            createElement(RequireAuth, null, createElement('div', null, 'OK')),
          ),
        }),
      );
      expect(enErrHtml).toContain('Sign-in is temporarily unavailable. Try again.');
      expect(enErrHtml).toContain('aria-label="Try again"');
    });
  });
});

describe('Card 12 Slice 2 · UX-05 mobile navigation dialog semantics', () => {
  it('renders mobile drawer as modal dialog when open below desktop and normal nav on desktop', () => {
    const me = createTestMe();
    const mobileHtml = renderToString(
      createElement(AuthProvider, {
        initialMe: me,
        children: createElement(AppPreferencesProvider, {
          applyDocument: false,
          children: createElement(
            MemoryRouter,
            { initialEntries: ['/app'] },
            createElement(AppSidebar, {
              currentPath: '/app',
              mobileOpen: true,
              isDesktop: false,
              rail: false,
              onClose: () => undefined,
              onToggleRail: () => undefined,
              onOpenPalette: () => undefined,
            }),
          ),
        }),
      }),
    );
    expect(mobileHtml).toContain('id="mobile-navigation-drawer"');
    expect(mobileHtml).toContain('role="dialog"');
    expect(mobileHtml).toContain('aria-modal="true"');

    const desktopHtml = renderToString(
      createElement(AuthProvider, {
        initialMe: me,
        children: createElement(AppPreferencesProvider, {
          applyDocument: false,
          children: createElement(
            MemoryRouter,
            { initialEntries: ['/app'] },
            createElement(AppSidebar, {
              currentPath: '/app',
              mobileOpen: false,
              isDesktop: true,
              rail: false,
              onClose: () => undefined,
              onToggleRail: () => undefined,
              onOpenPalette: () => undefined,
            }),
          ),
        }),
      }),
    );
    expect(desktopHtml).not.toContain('role="dialog"');
    expect(desktopHtml).not.toContain('aria-modal="true"');
  });
});

describe('Card 12 Slice 2 · UX-06 & UX-07 partial register print scope, numerals & a11y', () => {
  function sampleVatRegisterPage2(): VatRegisterReport {
    return {
      reportKey: 'VAT_SALES_REGISTER',
      titleEn: 'Mushak 6.2 VAT Sales Register',
      titleBn: 'মূসক ৬.২ বিক্রয় রেজিস্টার',
      scope: {
        companyId: 'comp-1',
        companyName: 'Padma Textile Ltd.',
        companyBin: '001234567-0101',
        branchId: null,
        branchCode: null,
        branchName: null,
        branchScope: 'ALL',
        periodId: 'per-1',
        periodCode: '2026-11',
        labelEn: 'November 2026',
        labelBn: 'নভেম্বর ২০২৬',
        from: '2026-11-01',
        to: '2026-11-30',
        asOf: null,
        comparativeFrom: null,
        comparativeTo: null,
        comparativeAsOf: null,
        comparativeLabelEn: null,
        comparativeLabelBn: null,
      },
      basis: 'POSTED_DOCUMENTS',
      reviewStatus: 'PENDING_ACCOUNTANT_REVIEW',
      template: {
        key: 'VAT_SALES_REGISTER',
        version: '1.0',
        reviewStatus: 'PENDING_ACCOUNTANT_REVIEW',
        source: 'NBR Mushak 6.2',
        labelEn: 'Mushak 6.2 Sales Register',
        labelBn: 'মূসক ৬.২ বিক্রয় রেজিস্টার',
        filingClaim: false,
      },
      checks: [
        {
          key: 'VAT_GL_CONTROL',
          labelEn: 'Output VAT agrees to GL 2120',
          labelBn: 'আউটপুট ভ্যাট জিএল ২১২০-এর সাথে মিলেছে',
          passed: false,
          blocksExport: false,
          detailEn: 'Check variance.',
          detailBn: 'পার্থক্য যাচাই করুন।',
          differencePoisha: '15000',
        },
      ],
      canExport: true,
      generatedAt: '2026-11-30T10:00:00Z',
      direction: 'SALES',
      page: 2,
      pageSize: 100,
      lineCount: 105,
      rows: Array.from({ length: 5 }, (_, idx) => ({
        documentId: `inv-${101 + idx}`,
        documentNo: `INV-2026-${101 + idx}`,
        statutorySerial: `M63-2026-${101 + idx}`,
        documentType: 'SALES_INVOICE',
        documentDate: '2026-11-28',
        partyNameEn: `Customer ${101 + idx}`,
        partyBin: '009876543-0101',
        description: 'Service supply',
        lineNo: 1,
        taxCategory: 'STANDARD_15',
        rateBps: 1500,
        basePoisha: '100000',
        vatPoisha: '15000',
        claimablePoisha: '0',
        disallowedPoisha: '0',
      })),
      totals: {
        basePoisha: '10500000',
        vatPoisha: '1575000',
        sdPoisha: '0',
        creditNoteVatPoisha: '0',
      },
      summaryByCategory: [],
    };
  }

  it('places current-page row bounds in header, separates page subtotal from full total, and eliminates literal poisha and font-mono', () => {
    const reg = sampleVatRegisterPage2();
    const metaEn = computePrintPaginationMeta(reg, 'VAT_SALES_REGISTER', 'en-BD', 'latin');
    expect(metaEn.scopeLabel).toBe('Current page only · rows 101–105 of 105');

    const metaBn = computePrintPaginationMeta(reg, 'VAT_SALES_REGISTER', 'bn-BD', 'bn');
    expect(metaBn.scopeLabel).toBe('শুধু বর্তমান পৃষ্ঠা · সারি ১০১–১০৫ (মোট ১০৫)');

    const htmlEn = renderToString(
      createElement(ReportPrintPreviewSheet, {
        report: reg,
        reportKey: 'VAT_SALES_REGISTER',
        locale: 'en-BD',
        numeral: 'latin',
        money: moneyFor('en-BD', 'latin'),
      }),
    );
    expect(htmlEn).toContain('Current page only · rows 101–105 of 105');
    expect(htmlEn).toContain('Current page subtotal (rows 101–105)');
    expect(htmlEn).toContain('Full register total (105 rows)');
    expect(htmlEn).toContain('৳ 5,000.00');
    expect(htmlEn).toContain('৳ 1,05,000.00');
    expect(htmlEn).toContain('৳ 150.00');
    expect(htmlEn).not.toContain('15000 poisha');
    expect(htmlEn).not.toContain('font-mono');

    const htmlBn = renderToString(
      createElement(ReportPrintPreviewSheet, {
        report: reg,
        reportKey: 'VAT_SALES_REGISTER',
        locale: 'bn-BD',
        numeral: 'bn',
        money: moneyFor('bn-BD', 'bn'),
      }),
    );
    expect(htmlBn).toContain('শুধু বর্তমান পৃষ্ঠা · সারি ১০১–১০৫ (মোট ১০৫)');
    expect(htmlBn).toContain('বর্তমান পৃষ্ঠার উপমোট (সারি ১০১–১০৫)');
    expect(htmlBn).toContain('সম্পূর্ণ রেজিস্টার মোট (১০৫ সারি)');
    expect(htmlBn).not.toContain('poisha');
    expect(htmlBn).not.toContain('font-mono');
  });

  it('localizes LandingPage accessible names and replaces Statutory Matrix with VAT and tax forms', () => {
    const renderLanding = (locale: MarketingLocale) =>
      renderToString(
        createElement(
          MarketingUiContext.Provider,
          {
            value: {
              locale,
              setLocale: () => undefined,
              t: (v) => text(v, locale),
            },
          },
          createElement(MemoryRouter, null, createElement(LandingPage)),
        ),
      );

    const enHtml = renderLanding('en-BD');
    expect(enHtml).toContain('VAT and tax forms');
    expect(enHtml).not.toContain('Statutory Matrix');
    expect(enHtml).toContain('aria-label="Preview of the Fintuity ERP overview dashboard"');

    const bnHtml = renderLanding('bn-BD');
    expect(bnHtml).toContain('ভ্যাট ও করের ফরম');
    expect(bnHtml).not.toContain('সংবিধিবদ্ধ ম্যাট্রিক্স');
    expect(bnHtml).toContain('aria-label="ফিনটুইটি ইআরপি ওভারভিউ ড্যাশবোর্ডের প্রিভিউ"');
    expect(bnHtml).toContain('alt="ব্যবস্থাপনা হিসাব বিন্যাসের নমুনা প্রিভিউ"');
    expect(bnHtml).toContain('aria-label="মেনু খুলুন"');
    expect(bnHtml).not.toContain('aria-label="Open menu"');
    expect(bnHtml).toContain('aria-label="ফিনটুইটি মডিউলসমূহ দেখুন"');
    expect(bnHtml).not.toContain('aria-label="Explore Fintuity modules"');
  });

  it('does not forward Enter from an open EntityCombobox selection to SpreadsheetGrid row-append', () => {
    expect(shouldForwardComboboxEnterToGrid(true, true)).toBe(false);
    expect(shouldForwardComboboxEnterToGrid(false, true)).toBe(true);
    expect(shouldForwardComboboxEnterToGrid(true, false)).toBe(true);
  });
});

describe('Card 12 Slice 2 · UX-08, UX-09, UX-10, UX-11', () => {
  it('renders plain-language ClosePage copy in EN and BN without checker/maker jargon', () => {
    const me = createTestMe();
    const period: FiscalPeriod = {
      id: 'per-1',
      companyId: me.companies[0]!.id,
      fiscalYearId: 'fy-1',
      code: '2026-11',
      label: 'November 2026',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      status: 'OPEN',
      closedAt: null,
      lockedAt: null,
      reopenedReason: null,
    };
    const run: CloseRun = {
      id: 'run-1',
      companyId: me.companies[0]!.id,
      periodId: 'per-1',
      periodCode: '2026-11',
      periodLabel: 'November 2026',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      periodStatus: 'OPEN',
      status: 'DRAFT',
      preparedBy: 'u-1',
      preparedByName: 'Rakib Hasan',
      preparedAt: '2026-11-30T10:00:00Z',
      submittedBy: null,
      submittedByName: null,
      submittedAt: null,
      decidedBy: null,
      decidedByName: null,
      decidedAt: null,
      decisionReason: null,
      evidenceReference: 'CLOSE-2026-11',
      evidenceNote: null,
      snapshotHash: 'abcdef1234567890',
      reopenedBy: null,
      reopenedByName: null,
      reopenedAt: null,
      reopenReason: null,
      checks: [],
      exceptions: [],
      createdAt: '2026-11-30T10:00:00Z',
      updatedAt: '2026-11-30T10:00:00Z',
      events: [],
    };
    withMockStorage({ [PREFERENCES_KEY]: JSON.stringify({ locale: 'en-BD' }) }, () => {
      const enHtml = renderToString(
        createElement(AuthProvider, {
          initialMe: me,
          children: createElement(AppPreferencesProvider, {
            applyDocument: false,
            children: createElement(ClosePage, { initialView: { periods: [period], runs: [run] } }),
          }),
        }),
      );
      expect(enHtml).toContain('Send period close for approval');
      expect(enHtml).toContain('Prepared by, reviewed by and activity history');
      expect(enHtml).not.toContain('Submit for checker');
      expect(enHtml).not.toContain('Maker, checker and history');
    });
    withMockStorage({ [PREFERENCES_KEY]: JSON.stringify({ locale: 'bn-BD' }) }, () => {
      const bnHtml = renderToString(
        createElement(AuthProvider, {
          initialMe: me,
          children: createElement(AppPreferencesProvider, {
            applyDocument: false,
            children: createElement(ClosePage, { initialView: { periods: [period], runs: [run] } }),
          }),
        }),
      );
      expect(bnHtml).toContain('হিসাবকাল সমাপনের জন্য অনুমোদন চান');
      expect(bnHtml).toContain('প্রস্তুতকারী, পর্যালোচক ও কাজের ইতিহাস');
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('only offers a server sandbox session when explicitly enabled', () => {
    const render = (sandboxOnly: boolean) =>
      renderToString(
        createElement(AuthProvider, {
          initialMe: null,
          children: createElement(MemoryRouter, null, createElement(LoginPage, { sandboxOnly })),
        }),
      );
    vi.stubEnv('VITE_ALLOW_SANDBOX_LOGIN', 'false');
    expect(render(false)).not.toContain('href="/sandbox"');
    expect(render(true)).toContain('The practice sandbox is unavailable');
    vi.stubEnv('VITE_ALLOW_SANDBOX_LOGIN', 'true');
    expect(render(true)).toContain('Open practice workspace');
  });

  it('renders the sandbox link, contact link and localized expired-session copy', () => {
    vi.stubEnv('VITE_ALLOW_SANDBOX_LOGIN', 'true');
    withMockStorage({ [PREFERENCES_KEY]: JSON.stringify({ locale: 'en-BD' }) }, () => {
      const enHtml = renderToString(
        createElement(AuthProvider, {
          initialMe: null,
          children: createElement(MemoryRouter, { initialEntries: ['/login?expired=1'] }, createElement(LoginPage)),
        }),
      );
      expect(enHtml).toContain('href="/sandbox"');
      expect(enHtml).toContain('Open practice sandbox');
      expect(enHtml).not.toContain('Enter the synthetic demo');
      expect(enHtml).not.toContain('Enter Live Sandbox Workspace');
      expect(enHtml).toContain('href="/contact"');
      expect(enHtml).toContain('Contact Fintuity');
      expect(enHtml).toContain('Ask your organisation owner.');
      expect(enHtml).toContain('Your session expired. Sign in again to continue.');
    });

    withMockStorage({ [PREFERENCES_KEY]: JSON.stringify({ locale: 'bn-BD' }) }, () => {
      const bnHtml = renderToString(
        createElement(AuthProvider, {
          initialMe: null,
          children: createElement(MemoryRouter, { initialEntries: ['/login?expired=1'] }, createElement(LoginPage)),
        }),
      );
      expect(bnHtml).toContain('অনুশীলন স্যান্ডবক্স খুলুন');
      expect(bnHtml).toContain('href="/contact"');
      expect(bnHtml).toContain('ফিনটুইটির সঙ্গে যোগাযোগ করুন');
      expect(bnHtml).toContain('আপনার সেশন শেষ হয়েছে। চালিয়ে যেতে আবার সাইন ইন করুন।');
    });
  });

  it('uses plain reviewer terminology in ClosePage post-submit notices without checker jargon', () => {
    const closeSource = readFileSync(resolve(process.cwd(), 'src/pages/close/ClosePage.tsx'), 'utf8');
    expect(closeSource).toContain('Close sent for reviewer approval.');
    expect(closeSource).toContain('সমাপনী পর্যালোচকের অনুমোদনের জন্য পাঠানো হয়েছে।');
    expect(closeSource).toContain('Suspense resolution sent to a different reviewer.');
    expect(closeSource).toContain('সাসপেন্স নিষ্পত্তি ভিন্ন পর্যালোচকের কাছে পাঠানো হয়েছে।');
    expect(closeSource).not.toContain('checker approval');
    expect(closeSource).not.toContain('different checker');
    expect(closeSource).not.toContain('চেকার');
  });

  it('formats CheckList differencePoisha with caller numeral preference in EN and BN', () => {
    const check = {
      key: 'CONTROL_VARIANCE',
      labelEn: 'Control balance check',
      labelBn: 'নিয়ন্ত্রণ জের পরীক্ষা',
      passed: false,
      blocksExport: true,
      detailEn: 'Control total differs from subledger.',
      detailBn: 'নিয়ন্ত্রণ মোট উপ-খতিয়ানের সাথে ভিন্ন।',
      differencePoisha: '123456',
    };
    const enBnHtml = renderToString(
      createElement(CheckList, {
        checks: [check],
        locale: 'en-BD',
        money: moneyFor('en-BD', 'bn'),
      }),
    );
    expect(enBnHtml).toContain('১,২৩৪.৫৬');

    const bnLatinHtml = renderToString(
      createElement(CheckList, {
        checks: [check],
        locale: 'bn-BD',
        money: moneyFor('bn-BD', 'latin'),
      }),
    );
    expect(bnLatinHtml).toContain('1,234.56');
  });

  it('keeps print pagination zero count and default bn-BD subtotal numerals consistent', () => {
    const emptyReg: VatRegisterReport = {
      reportKey: 'VAT_SALES_REGISTER',
      titleEn: 'Mushak 6.2 VAT Sales Register',
      titleBn: 'মূসক ৬.২ বিক্রয় রেজিস্টার',
      scope: {
        companyId: 'comp-1',
        companyName: 'Padma Textile Ltd.',
        companyBin: '001234567-0101',
        branchId: null,
        branchCode: null,
        branchName: null,
        branchScope: 'ALL',
        periodId: 'per-1',
        periodCode: '2026-11',
        labelEn: 'November 2026',
        labelBn: 'নভেম্বর ২০২৬',
        from: '2026-11-01',
        to: '2026-11-30',
        asOf: null,
        comparativeFrom: null,
        comparativeTo: null,
        comparativeAsOf: null,
        comparativeLabelEn: null,
        comparativeLabelBn: null,
      },
      basis: 'POSTED_DOCUMENTS',
      reviewStatus: 'PENDING_ACCOUNTANT_REVIEW',
      template: {
        key: 'VAT_SALES_REGISTER',
        version: '1.0',
        reviewStatus: 'PENDING_ACCOUNTANT_REVIEW',
        source: 'NBR Mushak 6.2',
        labelEn: 'Mushak 6.2 Sales Register',
        labelBn: 'মূসক ৬.২ বিক্রয় রেজিস্টার',
        filingClaim: false,
      },
      checks: [],
      canExport: true,
      generatedAt: '2026-11-30T10:00:00Z',
      direction: 'SALES',
      page: 1,
      pageSize: 100,
      lineCount: 12,
      rows: [],
      totals: {
        basePoisha: '0',
        vatPoisha: '0',
        sdPoisha: '0',
        creditNoteVatPoisha: '0',
      },
      summaryByCategory: [],
    };
    const metaLatin = computePrintPaginationMeta(emptyReg, 'VAT_SALES_REGISTER', 'bn-BD', 'latin');
    expect(metaLatin.scopeLabel).toContain('0টি');
    expect(metaLatin.scopeLabel).toContain('12');

    const page2Reg: VatRegisterReport = {
      ...emptyReg,
      page: 2,
      lineCount: 102,
      rows: [
        {
          documentId: 'doc-101',
          documentNo: 'INV-101',
          statutorySerial: 'M63-2026-101',
          documentType: 'SALES_INVOICE',
          documentDate: '2026-11-28',
          partyNameEn: 'Client A',
          partyBin: '009876543-0101',
          description: 'Service supply',
          lineNo: 1,
          taxCategory: 'STANDARD_15',
          rateBps: 1500,
          basePoisha: '100000',
          vatPoisha: '15000',
          claimablePoisha: '0',
          disallowedPoisha: '0',
        },
        {
          documentId: 'doc-102',
          documentNo: 'INV-102',
          statutorySerial: 'M63-2026-102',
          documentType: 'SALES_INVOICE',
          documentDate: '2026-11-29',
          partyNameEn: 'Client B',
          partyBin: '009876543-0102',
          description: 'Service supply',
          lineNo: 1,
          taxCategory: 'STANDARD_15',
          rateBps: 1500,
          basePoisha: '200000',
          vatPoisha: '30000',
          claimablePoisha: '0',
          disallowedPoisha: '0',
        },
      ],
      totals: {
        basePoisha: '10500000',
        vatPoisha: '1575000',
        sdPoisha: '0',
        creditNoteVatPoisha: '0',
      },
    };
    const bnDefaultHtml = renderToString(
      createElement(ReportPrintPreviewSheet, {
        report: page2Reg,
        reportKey: 'VAT_SALES_REGISTER',
        locale: 'bn-BD',
        money: moneyFor('bn-BD', 'bn'),
      }),
    );
    expect(bnDefaultHtml).toContain('বর্তমান পৃষ্ঠার উপমোট (সারি ১০১–১০২)');
    expect(bnDefaultHtml).toContain('সম্পূর্ণ রেজিস্টার মোট (১০২ সারি)');
    expect(bnDefaultHtml).not.toContain('বর্তমান পৃষ্ঠার উপমোট (সারি 101–102)');
  });
});
