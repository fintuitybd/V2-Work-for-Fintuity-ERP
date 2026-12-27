import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/auth/api';
import { AuthProvider } from '../src/auth/AuthContext';
import { createTestMe } from './helpers/auth';
import { AppPreferencesProvider } from '../src/preferences/AppPreferences';
import type { BankAccount, FiscalPeriod, SetupAccount } from '../src/setup/api';
import type { Party } from '../src/masters/api';
import BankingPage from '../src/pages/banking/BankingPage';
import { statusChip } from '../src/pages/banking/bankingUi';
import { ImportPanel, MAPPING_FIELDS, templateCsv } from '../src/pages/banking/ImportPanel';
import { LineWorkbenchPanel } from '../src/pages/banking/LineWorkbenchPanel';
import {
  MfsSettlementStudioPanel,
  formatMfsWebhookError,
  walletAccountCodeForProvider,
} from '../src/pages/banking/MfsSettlementStudioPanel';
import { ReconciliationPanel } from '../src/pages/banking/ReconciliationPanel';
import { FeeRulesPanel } from '../src/pages/banking/FeeRulesPanel';
import { TransfersPanel } from '../src/pages/banking/TransfersPanel';
import { reconcileMatchType } from '../src/pages/banking/XeroReconcileFeedPanel';

const BANK: BankAccount = {
  id: '00000000-0000-4000-8000-000000000101',
  companyId: '00000000-0000-4000-8000-000000000001',
  name: 'Test Bank',
  kind: 'BANK',
  provider: 'Test Provider',
  maskedNumber: '•••• 1001',
  branch: 'Dhaka',
  currency: 'BDT',
  glAccountId: '00000000-0000-4000-8000-000000000201',
  glAccountCode: '1010',
  glAccountName: 'Test bank GL',
  openingPoisha: '0',
  openingBdt: '0.00',
  status: 'ACTIVE',
  isPrincipal: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const ACCOUNTS: SetupAccount[] = [
  {
    id: '00000000-0000-4000-8000-000000000201',
    companyId: BANK.companyId,
    code: '1010',
    nameEn: 'Test bank GL',
    nameBn: null,
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    parentId: null,
    parentCode: null,
    controlSubledger: 'BANK_MFS',
    currency: 'BDT',
    taxMapping: {},
    isActive: true,
    isControl: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: '00000000-0000-4000-8000-000000000202',
    companyId: BANK.companyId,
    code: '5820',
    nameEn: 'Bank charges',
    nameBn: null,
    accountType: 'EXPENSE',
    subCategory: 'FINANCE_COST',
    ifrsCategory: 'NA_BALANCE_SHEET',
    parentId: null,
    parentCode: null,
    controlSubledger: 'NONE',
    currency: 'BDT',
    taxMapping: {},
    isActive: true,
    isControl: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const PERIODS: FiscalPeriod[] = [
  {
    id: '00000000-0000-4000-8000-000000000301',
    companyId: BANK.companyId,
    fiscalYearId: '00000000-0000-4000-8000-000000000302',
    code: '2026-01',
    label: 'January 2026',
    startDate: '2026-01-01',
    endDate: '2026-01-31',
    status: 'OPEN',
    closedAt: null,
    lockedAt: null,
    reopenedReason: null,
  },
];

const PARTIES: Party[] = [
  {
    id: '00000000-0000-4000-8000-000000000401',
    companyId: BANK.companyId,
    code: 'CUS-001',
    nameEn: 'Test Customer',
    nameBn: null,
    type: 'CUSTOMER',
    bin: null,
    tin: null,
    addressEn: null,
    addressBn: null,
    phone: null,
    email: null,
    creditDays: 0,
    creditLimitPoisha: '0',
    creditLimitBdt: '0.00',
    isWithholdingBuyer: false,
    isGovernment: false,
    status: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

function Providers({ children }: { children: ReactNode }) {
  return createElement(AuthProvider, {
    initialMe: createTestMe(),
    children: createElement(AppPreferencesProvider, { applyDocument: false, children }),
  });
}

function RouterProviders({ children }: { children: ReactNode }) {
  const client = new QueryClient();
  return createElement(
    Providers,
    null,
    createElement(QueryClientProvider, { client }, createElement(MemoryRouter, null, children)),
  );
}

describe('banking screen render smoke', () => {
  it.each([
    ['UNMATCHED', 'Unmatched', 'মেলেনি'],
    ['PARTIALLY_MATCHED', 'Partially Matched', 'আংশিক মিলেছে'],
    ['MATCHED', 'Matched', 'মিলেছে'],
    ['CATEGORIZED', 'Categorized', 'শ্রেণিবদ্ধ'],
    ['EXCLUDED', 'Excluded', 'বাদ দেওয়া হয়েছে'],
  ])('renders the %s bank line badge in both languages', (status, english, bangla) => {
    expect(renderToString(statusChip(status, 'en-BD'))).toContain(english);
    expect(renderToString(statusChip(status, 'bn-BD'))).toContain(bangla);
  });

  it('completes partially matched lines without submitting a second exact match', () => {
    const line = { debitPoisha: '0', creditPoisha: '12500', status: 'PARTIALLY_MATCHED' } as const;
    const suggestion = { usesOtherStatementLines: false, suggestedType: 'EXACT' } as const;
    expect(reconcileMatchType(line, suggestion, 2500n, 2500n)).toBe('PARTIAL');
    expect(reconcileMatchType(line, { ...suggestion, usesOtherStatementLines: true }, 2500n, 2500n)).toBe('SPLIT');
    expect(reconcileMatchType({ ...line, status: 'UNMATCHED' }, suggestion, 12500n, 12500n)).toBe('EXACT');
  });

  it('renders the server-backed banking shell', () => {
    const html = renderToString(createElement(RouterProviders, null, createElement(BankingPage)));
    expect(html.length).toBeGreaterThan(200);
    expect(html).not.toContain('undefined');
  });

  it('renders the import, workbench, reconciliation, fee and transfer panels without throwing', () => {
    const panels = [
      createElement(ImportPanel, {
        companyId: BANK.companyId,
        bankAccountId: BANK.id,
        bankName: BANK.name,
        canPost: true,
        onImported: () => undefined,
      }),
      createElement(LineWorkbenchPanel, {
        companyId: BANK.companyId,
        bank: BANK,
        accounts: ACCOUNTS,
        parties: PARTIES,
        canPost: true,
        canApprove: true,
        canView: true,
        refreshKey: 0,
        onChanged: () => undefined,
      }),
      createElement(ReconciliationPanel, {
        companyId: BANK.companyId,
        bankAccountId: BANK.id,
        bankName: BANK.name,
        periods: PERIODS,
        periodId: PERIODS[0]!.id,
        onPeriodChange: () => undefined,
        canPrepare: true,
        canReview: true,
        canExport: true,
        refreshKey: 0,
        onChanged: () => undefined,
      }),
      createElement(FeeRulesPanel, {
        companyId: BANK.companyId,
        banks: [BANK],
        accounts: ACCOUNTS,
        selectedBankId: BANK.id,
        canManage: true,
        refreshKey: 0,
        onChanged: () => undefined,
      }),
      createElement(TransfersPanel, {
        companyId: BANK.companyId,
        banks: [BANK, { ...BANK, id: '00000000-0000-4000-8000-000000000102', name: 'Target Bank' }],
        canPost: true,
        canReverse: true,
        refreshKey: 0,
        onChanged: () => undefined,
      }),
      createElement(MfsSettlementStudioPanel, {
        companyId: BANK.companyId,
        canPost: true,
        refreshKey: 0,
        onChanged: () => undefined,
      }),
    ];
    for (const panel of panels) {
      const html = renderToString(createElement(Providers, null, panel));
      expect(html.length).toBeGreaterThan(500);
      expect(html).not.toContain('undefined');
    }
  });

  it('aligns ImportPanel template CSV and helper/mapping copy with canonical bank-perspective polarity', () => {
    const html = renderToString(
      createElement(
        Providers,
        null,
        createElement(ImportPanel, {
          companyId: BANK.companyId,
          bankAccountId: BANK.id,
          bankName: BANK.name,
          canPost: true,
          onImported: () => undefined,
        }),
      ),
    );

    expect(html.toLowerCase()).not.toContain('money in goes to debit');
    expect(html.toLowerCase()).not.toContain('money out goes to credit');
    expect(html).toContain('Bank Credit');
    expect(html).toContain('Bank Debit');
    expect(html).toContain('GL Debit');
    expect(html).toContain('GL Credit');

    const debitField = MAPPING_FIELDS.find((field) => field.key === 'debit');
    const creditField = MAPPING_FIELDS.find((field) => field.key === 'credit');
    expect(debitField?.en).toContain('Bank Credit');
    expect(debitField?.en).toContain('GL Debit');
    expect(debitField?.bn).toContain('ব্যাংক ক্রেডিট');
    expect(creditField?.en).toContain('Bank Debit');
    expect(creditField?.en).toContain('GL Credit');
    expect(creditField?.bn).toContain('ব্যাংক ডেবিট');

    const lines = templateCsv().split('\n');
    expect(lines[0]).toBe('date,description,reference,debit,credit,balance');
    const receiptCols = lines[1]!.split(',');
    const chargeCols = lines[2]!.split(',');
    expect(receiptCols[1]).toBe('Customer receipt via bank');
    expect(receiptCols[3]).toBe('');
    expect(receiptCols[4]).toBe('1250.00');
    expect(chargeCols[1]).toBe('Bank charge');
    expect(chargeCols[3]).toBe('50.00');
    expect(chargeCols[4]).toBe('');
  });

  it('renders MfsSettlementStudioPanel with canonical COA codes (1112/1113 wallets & 1120 AR, never 1210) and fail-closed webhook guidance', () => {
    const html = renderToString(
      createElement(
        Providers,
        null,
        createElement(MfsSettlementStudioPanel, {
          companyId: BANK.companyId,
          canPost: true,
          refreshKey: 0,
          onChanged: () => undefined,
        }),
      ),
    );

    expect(html).not.toContain('undefined');
    expect(html).toContain('1112');
    expect(html).toContain('1113');
    expect(html).toContain('1111');
    expect(html).toContain('1120');
    expect(html).toContain('5190');
    expect(html).not.toContain('1210');
    expect(html).not.toContain('Net Settled (1120)');
    expect(html).not.toContain('Net Wallet Settled (1120)');

    expect(walletAccountCodeForProvider('BKASH')).toBe('1112');
    expect(walletAccountCodeForProvider('NAGAD')).toBe('1113');
    expect(walletAccountCodeForProvider('SSLCOMMERZ')).toBe('1111');
    expect(walletAccountCodeForProvider('AAMARPAY')).toBe('1111');

    const sigErrEn = formatMfsWebhookError(
      new ApiError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Webhook signature verification failed'),
      'BKASH',
      'en-BD',
    );
    const sigErrBn = formatMfsWebhookError(
      new ApiError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Webhook signature verification failed'),
      'BKASH',
      'bn-BD',
    );
    expect(sigErrEn).toContain('INVALID_WEBHOOK_SIGNATURE');
    expect(sigErrEn).toContain('BKASH_WEBHOOK_SECRET');
    expect(sigErrBn).toContain('INVALID_WEBHOOK_SIGNATURE');
    expect(sigErrBn).toContain('BKASH_WEBHOOK_SECRET');

    const secretErrEn = formatMfsWebhookError(
      new ApiError(500, 'WEBHOOK_SECRET_NOT_CONFIGURED', 'Missing secret'),
      'NAGAD',
      'en-BD',
    );
    const secretErrBn = formatMfsWebhookError(
      new ApiError(500, 'MFS_WEBHOOK_SECRET_NOT_CONFIGURED', 'Missing secret'),
      'NAGAD',
      'bn-BD',
    );
    expect(secretErrEn).toContain('NAGAD_WEBHOOK_SECRET');
    expect(secretErrBn).toContain('NAGAD_WEBHOOK_SECRET');
  });
});
