import { describe, expect, it } from 'vitest';
import {
  autoAllocateFifo,
  computeDueDateFromTerms,
  normalizeNumericPaste,
  parseSpreadsheetClipboard,
  suggestCodingFromDescription,
  suggestTaxCategoryFromHsCode,
} from '../src/core/automation/entryAutomation';
import type { SetupAccount } from '../src/setup/api';

function makeAccount(
  code: string,
  nameEn: string,
  accountType: string,
  taxMapping: Record<string, string> = {},
): SetupAccount {
  return {
    id: `acc-${code}`,
    companyId: 'comp-1',
    code,
    nameEn,
    nameBn: null,
    accountType,
    subCategory: 'OPERATING_EXPENSE',
    ifrsCategory: 'OPERATING',
    parentId: null,
    parentCode: null,
    controlSubledger: 'NONE',
    currency: 'BDT',
    taxMapping,
    isActive: true,
    isControl: false,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

const SAMPLE_ACCOUNTS: SetupAccount[] = [
  makeAccount('1130', 'Inventory Merchandise', 'ASSET'),
  makeAccount('4100', 'Domestic Sales Revenue', 'REVENUE'),
  makeAccount('4120', 'Software & IT Export Revenue', 'REVENUE', { vat: 'EXPORT_ZERO' }),
  makeAccount('5240', 'Utilities & Internet', 'EXPENSE'),
  makeAccount('5250', 'Freight & Courier Expense', 'EXPENSE'),
  makeAccount('5300', 'Office & Showroom Rent', 'EXPENSE', { vat: 'STANDARD_15', tds: 'COMMERCIAL_RENT' }),
  makeAccount('5310', 'Audit, Legal & Advisory Fees', 'EXPENSE'),
  makeAccount('5320', 'Cloud & SaaS Subscriptions', 'EXPENSE'),
];

describe('Bangladesh accounting automation helpers', () => {
  it('auto-codes office rent, foreign SaaS, freight, and export sales from descriptions', () => {
    const rent = suggestCodingFromDescription('Gulshan office space monthly rent', SAMPLE_ACCOUNTS, 'PURCHASE');
    expect(rent?.accountCode).toBe('5300');
    expect(rent?.tdsNature).toBe('COMMERCIAL_RENT');
    expect(rent?.vdsLikely).toBe(true);

    const cloud = suggestCodingFromDescription('AWS Cloud hosting & Figma annual SaaS', SAMPLE_ACCOUNTS, 'PURCHASE');
    expect(cloud?.accountCode).toBe('5320');
    expect(cloud?.taxCategory).toBe('REVERSE_CHARGE');
    expect(cloud?.tdsNature).toBe('PROFESSIONAL_OR_TECHNICAL_SERVICES');

    const courier = suggestCodingFromDescription('Steadfast courier delivery charges', SAMPLE_ACCOUNTS, 'PURCHASE');
    expect(courier?.accountCode).toBe('5250');
    expect(courier?.taxCategory).toBe('PROCUREMENT_7_5');
    expect(courier?.tdsNature).toBe('TRANSPORT_OR_LOGISTICS');

    const exportSale = suggestCodingFromDescription(
      'B2B Software export development retainer',
      SAMPLE_ACCOUNTS,
      'SALES',
    );
    expect(exportSale?.accountCode).toBe('4120');
    expect(exportSale?.taxCategory).toBe('EXPORT_ZERO');
  });

  it('infers HS code tax category and due dates from credit days', () => {
    expect(suggestTaxCategoryFromHsCode('4901.99.00')).toBe('EXEMPT');
    expect(suggestTaxCategoryFromHsCode('1006.30.00')).toBe('EXEMPT');
    expect(suggestTaxCategoryFromHsCode('8471.30.00')).toBe('STANDARD_15');
    expect(computeDueDateFromTerms('2026-11-01', 30)).toBe('2026-12-01');
  });

  it('normalizes pasted Excel numbers (including Bengali digits and BDT symbols) and TSV clipboards', () => {
    expect(normalizeNumericPaste('৳ ১২,৫০০.৫০')).toBe('12500.50');
    expect(normalizeNumericPaste('BDT 3,400')).toBe('3400');

    const grid = parseSpreadsheetClipboard('Office rent\t5300\t1\t50,000\r\nInternet fiber\t5240\t1\t৳ 2,500');
    expect(grid).toEqual([
      ['Office rent', '5300', '1', '50,000'],
      ['Internet fiber', '5240', '1', '৳ 2,500'],
    ]);
  });

  it('allocates open invoices oldest-first in exact integer poisha', () => {
    const docs = [
      { id: 'inv-1', outstandingPoisha: '10000' },
      { id: 'inv-2', outstandingPoisha: '25000' },
      { id: 'inv-3', outstandingPoisha: '5000' },
    ];
    expect(autoAllocateFifo(docs, 18000n)).toEqual({
      'inv-1': 10000n,
      'inv-2': 8000n,
    });
    expect(autoAllocateFifo(docs, null)).toEqual({
      'inv-1': 10000n,
      'inv-2': 25000n,
      'inv-3': 5000n,
    });
  });
});
