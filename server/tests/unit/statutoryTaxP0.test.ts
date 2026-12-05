import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/ledger/ledgerService.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ledger/ledgerService.ts')>();
  return {
    ...actual,
    verifyCompanyJournalHashChain: vi.fn(async () => ({
      valid: true,
      checkedCount: 2,
      headHash: 'a'.repeat(64),
      brokenAtJournalId: null,
      brokenAtJournalNumber: null,
      v1Count: 0,
      v2Count: 2,
      digestCoverage: 'FULL_LINE_IDENTITY_V2' as const,
      assuranceNote: 'All 2 posted journals verified under v2 line-identity SHA-256 digests.',
    })),
  };
});

import {
  computeVatReturnBalances,
  getMushak610Report,
  getMushak621Report,
  getMushak68Report,
  getPurchaseVatRegisterReport,
  getSalesVatRegisterReport,
  getVatReturnDraft,
} from '../../src/reports/registers.ts';
import {
  computeCorporateTaxBreakdown,
  getItaSection30Audit,
  prorateScheduledTaxDepreciationPoisha,
} from '../../src/reports/incomeTaxService.ts';
import {
  allocateSalaryTdsAcrossChallans,
  computeProportionalGrossPoisha,
  generateSection177Return,
  getStatementDrillDown,
} from '../../src/reports/withholdingService.ts';
import { verifyCompanyJournalHashChain } from '../../src/ledger/ledgerService.ts';

type RecordedQuery = { sql: string; params: unknown[] };

function createMockDb(handler: (sql: string, params: unknown[]) => { rows: unknown[]; rowCount?: number }): {
  db: Pool;
  client: PoolClient;
  queries: RecordedQuery[];
} {
  const queries: RecordedQuery[] = [];
  const runQuery = vi.fn(async (sql: string, params: unknown[] = []) => {
    queries.push({ sql, params });
    const res = handler(sql, params);
    return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
  });
  const mockClient = {
    query: runQuery,
    release: vi.fn(),
  } as unknown as PoolClient;
  const db = {
    query: runQuery,
    connect: vi.fn(async () => mockClient),
  } as unknown as Pool;
  return { db, client: mockClient, queries };
}

describe('P0 Statutory VAT, Corporate Tax & Section 177 Withholding fixes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Task 1: VAT / Mushak 9.1 & Registers', () => {
    it('carries forward excess input VAT credit plus treasury deposits in Part 10 Note 65', () => {
      // Output VAT 50,000 - Input VAT 120,000 => netTaxBeforeTreasury = -70,000
      const withZeroDeposit = computeVatReturnBalances({
        outputRegister: 50_000n,
        inputRegister: 120_000n,
        vdsWithheld: 0n,
        reverseCharge: 0n,
        abnormalWastageClawback: 0n,
        debitNoteVatClawback: 0n,
        customerVdsDecreasing: 0n,
        creditVat: 0n,
        totalTreasuryDeposited: 0n,
      });
      expect(withZeroDeposit.netTaxBeforeTreasury).toBe(-70_000n);
      expect(withZeroDeposit.closingVatBalance).toBe(70_000n);

      const withTreasuryDeposit = computeVatReturnBalances({
        outputRegister: 50_000n,
        inputRegister: 120_000n,
        vdsWithheld: 0n,
        reverseCharge: 0n,
        abnormalWastageClawback: 0n,
        debitNoteVatClawback: 0n,
        customerVdsDecreasing: 0n,
        creditVat: 0n,
        totalTreasuryDeposited: 15_000n,
      });
      expect(withTreasuryDeposit.netTaxBeforeTreasury).toBe(-70_000n);
      expect(withTreasuryDeposit.closingVatBalance).toBe(85_000n);

      // Positive payable with partial deposit closes at 0n
      const payableRemaining = computeVatReturnBalances({
        outputRegister: 100_000n,
        inputRegister: 40_000n,
        vdsWithheld: 10_000n,
        reverseCharge: 0n,
        abnormalWastageClawback: 0n,
        debitNoteVatClawback: 0n,
        customerVdsDecreasing: 0n,
        creditVat: 0n,
        totalTreasuryDeposited: 30_000n,
      });
      expect(payableRemaining.netTaxBeforeTreasury).toBe(70_000n);
      expect(payableRemaining.closingVatBalance).toBe(0n);
    });

    it('includes posted DEBIT_NOTE VAT clawback in Part 5 Note 26-27 without double-counting Note 23', () => {
      // Gross purchases claimable = 15,000; Debit note claimable = 3,000 => net inputRegister = 12,000
      const res = computeVatReturnBalances({
        outputRegister: 30_000n,
        inputRegister: 12_000n,
        vdsWithheld: 0n,
        reverseCharge: 0n,
        abnormalWastageClawback: 1_000n,
        debitNoteVatClawback: 3_000n,
        customerVdsDecreasing: 0n,
        creditVat: 0n,
        totalTreasuryDeposited: 0n,
      });
      expect(res.note26And27Total).toBe(4_000n);
      expect(res.increasingTotal).toBe(4_000n);
      // 30,000 output - 15,000 gross input + 3,000 debit note clawback + 1,000 wastage = 19,000
      expect(res.netTaxBeforeTreasury).toBe(19_000n);
    });

    it('restricts salesRegisterSql to posting-eligible doc types and negates DEBIT_NOTE in purchaseRegisterSql', async () => {
      const companyId = randomUUID();
      const { db, queries } = createMockDb((sql) => {
        if (sql.includes('FROM companies WHERE id = $1')) {
          return { rows: [{ id: companyId, legal_name: 'Test Co', bin: '1234567890123' }] };
        }
        if (sql.includes('SUM(r.sign * r.base_poisha)')) {
          return {
            rows: [
              {
                base_poisha: '80000',
                sd_poisha: '0',
                vat_poisha: '12000',
                claimable_poisha: '12000',
                disallowed_poisha: '0',
                credit_base_poisha: '0',
                credit_vat_poisha: '0',
                line_count: 2,
              },
            ],
          };
        }
        if (sql.includes('GROUP BY r.tax_category, r.rate_bps')) {
          return { rows: [] };
        }
        if (sql.includes('SELECT r.document_id')) {
          return { rows: [] };
        }
        if (sql.includes('SELECT count(*)::text AS count')) {
          return { rows: [{ count: '0' }] };
        }
        return { rows: [] };
      });

      await getSalesVatRegisterReport(db, companyId, { from: '2026-11-01', to: '2026-11-30' });
      const salesAggSql = queries.find((q) => q.sql.includes('FROM sales_documents d'))?.sql ?? '';
      expect(salesAggSql).toContain("d.doc_type IN ('SALES_INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE')");

      queries.length = 0;
      const purchaseReport = await getPurchaseVatRegisterReport(db, companyId, {
        from: '2026-11-01',
        to: '2026-11-30',
      });
      const purchaseAggSql = queries.find((q) => q.sql.includes('FROM purchase_documents d'))?.sql ?? '';
      expect(purchaseAggSql).toContain("CASE WHEN d.doc_type = 'DEBIT_NOTE' THEN -1 ELSE 1 END");
      expect(purchaseAggSql).toContain('SUM(r.sign * r.claimable_poisha)');
      expect(purchaseAggSql).toContain('SUM(r.sign * r.disallowed_poisha)');
      expect(purchaseReport.totals.claimablePoisha).toBe('12000');
    });

    it('surfaces Note 26-27 DEBIT_NOTE clawback and Part 10 excess credit carry-forward in getVatReturnDraft', async () => {
      const companyId = randomUUID();
      const outputAccId = randomUUID();
      const inputAccId = randomUUID();
      const { db } = createMockDb((sql, params) => {
        if (sql.includes('code = ANY($2::text[])')) {
          const codes = params[1] as string[];
          if (codes.includes('2120')) {
            return { rows: [{ id: outputAccId, code: '2120', name_en: 'Output VAT', account_type: 'LIABILITY' }] };
          }
          return { rows: [{ id: inputAccId, code: '1140', name_en: 'Input VAT', account_type: 'ASSET' }] };
        }
        if (sql.includes('FROM companies WHERE id = $1')) {
          return { rows: [{ id: companyId, legal_name: 'VAT Co', bin: '1234567890123' }] };
        }
        if (
          sql.includes('FROM sales_documents d') &&
          sql.includes('SUM(r.sign * r.base_poisha)') &&
          !sql.includes('GROUP BY r.tax_category')
        ) {
          return {
            rows: [
              {
                base_poisha: '50000',
                sd_poisha: '0',
                vat_poisha: '7500',
                claimable_poisha: '0',
                disallowed_poisha: '0',
                credit_base_poisha: '0',
                credit_vat_poisha: '0',
                line_count: 1,
              },
            ],
            rowCount: 1,
          };
        }
        if (
          sql.includes('FROM purchase_documents d') &&
          sql.includes('SUM(r.sign * r.base_poisha)') &&
          !sql.includes('GROUP BY r.tax_category')
        ) {
          return {
            rows: [
              {
                base_poisha: '80000',
                sd_poisha: '0',
                vat_poisha: '12000',
                claimable_poisha: '12000',
                disallowed_poisha: '0',
                credit_base_poisha: '0',
                credit_vat_poisha: '0',
                line_count: 2,
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('l.credit_poisha - l.debit_poisha')) {
          return { rows: [{ balance: '7500' }], rowCount: 1 };
        }
        if (sql.includes('l.debit_poisha - l.credit_poisha')) {
          return { rows: [{ balance: '12000' }], rowCount: 1 };
        }
        if (sql.includes("d.doc_type = 'DEBIT_NOTE'") && sql.includes('SUM(t.claimable_poisha)')) {
          return { rows: [{ amount: '3000' }], rowCount: 1 };
        }
        if (sql.includes('SUM(pb.vat_rebate_clawback_poisha)')) {
          return { rows: [{ amount: '500' }], rowCount: 1 };
        }
        if (sql.includes('FROM treasury_certificates')) {
          return { rows: [{ amount: '0' }], rowCount: 1 };
        }
        if (sql.includes('FROM treasury_challans c')) {
          return {
            rows: [
              {
                id: randomUUID(),
                challan_number: 'TC-001',
                deposit_date: new Date('2026-11-25T00:00:00Z'),
                status: 'POSTED',
                total_poisha: '1000',
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('SELECT count(*)::text AS count')) {
          return { rows: [{ count: '0' }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      });

      const draft = await getVatReturnDraft(db, companyId, { from: '2026-11-01', to: '2026-11-30' });
      const part5 = draft.parts.find((p) => p.part === 5)!;
      const part7 = draft.parts.find((p) => p.part === 7)!;
      const part10 = draft.parts.find((p) => p.part === 10)!;

      // Note 26-27 = 3000 (debit note) + 500 (wastage) = 3500
      expect(part5.rows.find((r) => r.labelEn.includes('Note 26–27'))?.amountPoisha).toBe('3500');
      expect(part5.totalPoisha).toBe('3500');
      // netTaxBeforeTreasury = 7500 - 12000 + 500 = -4000 (not double-counting 3000!)
      expect(part7.rows.find((r) => r.labelEn.includes('Note 34'))?.amountPoisha).toBe('-4000');
      // Part 10 Closing VAT Balance = (-(-4000)) + 1000 = 5000
      expect(part10.rows.find((r) => r.labelEn.includes('Note 65'))?.amountPoisha).toBe('5000');
      expect(part10.totalPoisha).toBe('5000');
      expect(draft.glProof.inputVatDifferencePoisha).toBe('0');
      expect(draft.zeroVariance).toBe(true);
    });

    it('audits Mushak 6.8, 6.10, and 6.2.1 queries for status, reversal date, discount, and tax_type consistency', async () => {
      const companyId = randomUUID();
      const { db, queries } = createMockDb((sql) => {
        if (sql.includes('FROM companies WHERE id = $1')) {
          return { rows: [{ id: companyId, legal_name: 'Audit Co', bin: '1234567890123' }] };
        }
        return { rows: [] };
      });

      await getMushak68Report(db, companyId, { from: '2026-11-01', to: '2026-11-30' });
      const m68Sql = queries.find((q) => q.sql.includes('effective_return_date'))?.sql ?? '';
      expect(m68Sql).toContain('LEFT JOIN journals rj');
      expect(m68Sql).toContain('COALESCE(rj.posting_date, d.reversed_at::date, d.doc_date)');
      expect(m68Sql).toContain('COALESCE(d.supplier_bin, p.bin)');

      queries.length = 0;
      await getMushak610Report(db, companyId, { from: '2026-11-01', to: '2026-11-30' });
      const m610PurchaseSql = queries.find((q) => q.sql.includes('FROM purchase_documents d'))?.sql ?? '';
      expect(m610PurchaseSql).toContain("d.doc_type IN ('PURCHASE_BILL', 'EXPENSE_VOUCHER', 'IMPORT_BOE')");
      expect(m610PurchaseSql).not.toContain('d.subtotal_poisha - d.discount_poisha');

      queries.length = 0;
      await getMushak621Report(db, companyId, { from: '2026-11-01', to: '2026-11-30' });
      const m621Sql = queries.find((q) => q.sql.includes('FROM sales_document_lines l'))?.sql ?? '';
      expect(m621Sql).toContain(
        "LEFT JOIN sales_document_taxes t ON t.company_id = l.company_id AND t.line_id = l.id AND t.tax_type = 'VAT'",
      );
    });
  });

  describe('Task 2: ITA 2023 Corporate Income Tax, Depreciation Proration & Section 163', () => {
    it('prorates 3rd Schedule scheduled tax depreciation for sub-annual periods and preserves full-year amounts', () => {
      // 30 days out of 365
      expect(prorateScheduledTaxDepreciationPoisha(365_000n, '2026-11-01', '2026-11-30')).toBe(30_000n);
      // Full non-leap FY (2026-07-01..2027-06-30 = 365 days)
      expect(prorateScheduledTaxDepreciationPoisha(365_000n, '2026-07-01', '2027-06-30')).toBe(365_000n);
      // Full leap FY (2027-07-01..2028-06-30 = 366 days)
      expect(prorateScheduledTaxDepreciationPoisha(200_000n, '2027-07-01', '2028-06-30')).toBe(200_000n);
    });

    it('enforces ITA 2023 s.163 minimum-tax non-refundability and 3 Crore turnover tax threshold', () => {
      // Customer TDS (250k) + import AIT (50k) > regular tax (100k), gross < 3 Cr => s.163 AIT floor binds, net payable = 0 (non-refundable)
      const aitFloor = computeCorporateTaxBreakdown({
        accountingProfitBeforeTaxPoisha: 400_000n,
        grossReceiptsPoisha: 2_000_000_000n,
        corporateTaxRateBps: 2500,
        tdsDeductedByCustomersPoisha: 250_000n,
        importAitPoisha: 50_000n,
      });
      expect(aitFloor.regularCorporateTaxPoisha).toBe(100_000n);
      expect(aitFloor.section163MinimumTax.turnoverTaxPoisha).toBe(0n);
      expect(aitFloor.section163MinimumTax.minimumTaxBinding).toBe(true);
      expect(aitFloor.section163MinimumTax.bindingBasis).toBe('SECTION_163_AIT_FLOOR');
      expect(aitFloor.applicableCorporateTaxPoisha).toBe(300_000n);
      expect(aitFloor.netTaxPayablePoisha).toBe(0n);

      // Same s.163 minimum tax (300k) PLUS s.154 quarterly AIT (100k) => only the 100k s.154 excess is refundable
      const withS154 = computeCorporateTaxBreakdown({
        accountingProfitBeforeTaxPoisha: 400_000n,
        grossReceiptsPoisha: 2_000_000_000n,
        corporateTaxRateBps: 2500,
        tdsDeductedByCustomersPoisha: 250_000n,
        importAitPoisha: 50_000n,
        aitPaidUnderSection154Poisha: 100_000n,
      });
      expect(withS154.applicableCorporateTaxPoisha).toBe(300_000n);
      expect(withS154.netTaxPayablePoisha).toBe(-100_000n);

      // Gross receipts >= 3 Cr (4 Cr) => 0.60% turnover tax = 24,000,000 poisha binds over regular tax & AIT floor
      const turnoverFloor = computeCorporateTaxBreakdown({
        accountingProfitBeforeTaxPoisha: 10_000_000n,
        grossReceiptsPoisha: 4_000_000_000n,
        corporateTaxRateBps: 2750,
        tdsDeductedByCustomersPoisha: 5_000_000n,
      });
      expect(turnoverFloor.section163MinimumTax.turnoverTaxPoisha).toBe(24_000_000n);
      expect(turnoverFloor.section163MinimumTax.bindingBasis).toBe('SECTION_163_TURNOVER_TAX');
      expect(turnoverFloor.applicableCorporateTaxPoisha).toBe(24_000_000n);
      expect(turnoverFloor.netTaxPayablePoisha).toBe(19_000_000n);
    });

    it('filters petty cash by posted journal, prorates sub-annual depreciation, and preserves s.154 AIT despite 1150 settlement credits', async () => {
      const companyId = randomUUID();
      const { db, queries } = createMockDb((sql) => {
        if (sql.includes('FROM companies WHERE id = $1')) {
          return { rows: [{ id: companyId, legal_name: 'Tax Co', bin: '1234567890123' }] };
        }
        if (sql.includes('AS petty_cash_amount')) {
          return {
            rows: [
              {
                cash_payments_amount: '0',
                cash_payments_count: 0,
                cash_bills_amount: '0',
                cash_bills_count: 0,
                petty_cash_amount: '0',
                petty_cash_count: 0,
              },
            ],
          };
        }
        if (sql.includes('AS run_count')) {
          return {
            rows: [
              {
                run_count: 0,
                acct_dep: '0',
                run_tax_dep: '0',
                carrying_poisha: '1000000',
                tax_wdv_poisha: '1000000',
                scheduled_tax_dep: '365000',
                missing_history: 0,
              },
            ],
          };
        }
        if (sql.includes('AS gl_ait_1150')) {
          // 1150 debits = 500,000 (s.154) + 100,000 (customer TDS) = 600,000; prior-year settlement CR 800,000 ignored
          return {
            rows: [
              {
                customer_tds: '100000',
                advance_ait: '0',
                import_ait: '0',
                gl_ait_1150: '600000',
              },
            ],
          };
        }
        if (sql.includes('AS psr_amount')) {
          return { rows: [{ psr_amount: '0', psr_count: 0, vds_amount: '0', vds_count: 0 }] };
        }
        return { rows: [] };
      });

      const audit = await getItaSection30Audit(db, companyId, { from: '2026-11-01', to: '2026-11-30' });
      // Prorated 30/365 of 365,000 = 30,000 (not full-year 365,000)
      expect(audit.taxDepreciation3rdSchedulePoisha).toBe('30000');
      // 100,000 customer TDS + 500,000 s.154 AIT = 600,000
      expect(audit.aitSettledPoisha).toBe('600000');

      const pettySql = queries.find((q) => q.sql.includes('FROM petty_cash_vouchers v'))?.sql ?? '';
      expect(pettySql).toContain('JOIN journals j ON j.company_id = v.company_id AND j.id = v.journal_id');
      expect(pettySql).toContain("j.status = 'POSTED'");
      expect(pettySql).toContain('j.reversed_by_journal_id IS NULL');

      const depSql = queries.find((q) => q.sql.includes('AS run_count'))?.sql ?? '';
      expect(depSql).toContain('fixed_asset_balance_at($1, $3::date)');
      expect(depSql).toContain('fixed_asset_movements');
      expect(depSql).toContain("rev.movement_type = 'DEPRECIATION_REVERSAL'");
      expect(depSql).toContain('rev.effective_date <= $3::date');
      expect(depSql).toContain('a.acquisition_date <= $3::date');

      const aitSql = queries.find((q) => q.sql.includes('AS gl_ait_1150'))?.sql ?? '';
      expect(aitSql).toContain('SUM(jl.debit_poisha)');
      expect(aitSql).toContain("j.status = 'POSTED'");
      expect(aitSql).toContain('j.reversal_of_journal_id IS NULL');
      expect(aitSql).toContain("j.source_module <> 'OPENING_BALANCE'");
    });
  });

  describe('Task 3: Section 177 Withholding Return & Statement Drill-Down', () => {
    it('computes proportional grossPoisha on partial purchase settlements', () => {
      // Bill: subtotal 100,000, VAT 15,000, gross 115,000. 50% partial settlement => base 50,000 => gross 57,500
      expect(computeProportionalGrossPoisha(115_000n, 100_000n, 50_000n, 2_250n)).toBe(57_500n);
      // Two 30% / 70% splits sum exactly to 115,000
      const p1 = computeProportionalGrossPoisha(115_000n, 100_000n, 30_000n, 1_350n);
      const p2 = computeProportionalGrossPoisha(115_000n, 100_000n, 70_000n, 3_150n);
      expect(p1 + p2).toBe(115_000n);
      // Fallback when no linked bill exists
      expect(computeProportionalGrossPoisha(null, null, 50_000n, 2_500n)).toBe(52_500n);
    });

    it('splits salary TDS across multiple challans and emits UNDEPOSITED_TDS for uncovered remainder', () => {
      const challans = [
        {
          challanId: 'c1',
          challanNumber: 'TC-001',
          depositDateStr: '2026-12-10',
          bankName: 'Sonali Bank',
          remainingPoisha: 150_000n,
        },
        {
          challanId: 'c2',
          challanNumber: 'TC-002',
          depositDateStr: '2026-12-12',
          bankName: 'Sonali Bank',
          remainingPoisha: 120_000n,
        },
      ];
      const slices = allocateSalaryTdsAcrossChallans({
        grossPoisha: 5_000_000n,
        paidPoisha: 4_750_000n,
        tdsPoisha: 250_000n,
        taxPeriod: '2026-11',
        baseAnomalies: [],
        salaryChallans: challans,
      });

      expect(slices).toHaveLength(2);
      expect(slices[0]!.challanId).toBe('c1');
      expect(slices[0]!.tdsAmountPoisha).toBe(150_000n);
      expect(slices[1]!.challanId).toBe('c2');
      expect(slices[1]!.tdsAmountPoisha).toBe(100_000n);
      expect(challans[0]!.remainingPoisha).toBe(0n);
      expect(challans[1]!.remainingPoisha).toBe(20_000n);
      expect(slices.reduce((s, x) => s + x.grossAmountPoisha, 0n)).toBe(5_000_000n);
      expect(slices.reduce((s, x) => s + x.paidAmountPoisha, 0n)).toBe(4_750_000n);
      expect(slices.reduce((s, x) => s + x.depositedPoisha, 0n)).toBe(250_000n);

      // Second employee with 50,000 TDS gets 20,000 from c2 + 30,000 UNDEPOSITED_TDS
      const secondSlices = allocateSalaryTdsAcrossChallans({
        grossPoisha: 1_000_000n,
        paidPoisha: 950_000n,
        tdsPoisha: 50_000n,
        taxPeriod: '2026-11',
        baseAnomalies: ['MISSING_ETIN'],
        salaryChallans: challans,
      });
      expect(secondSlices).toHaveLength(2);
      expect(secondSlices[0]!.tdsAmountPoisha).toBe(20_000n);
      expect(secondSlices[0]!.anomalies).toEqual(['MISSING_ETIN']);
      expect(secondSlices[1]!.challanId).toBeNull();
      expect(secondSlices[1]!.tdsAmountPoisha).toBe(30_000n);
      expect(secondSlices[1]!.anomalies).toEqual(['MISSING_ETIN', 'UNDEPOSITED_TDS']);
    });

    it('derives purchase paymentDateStr from payment/bill date, deducts prior-period challan usage, and aligns drill-down hash_seq', async () => {
      const companyId = randomUUID();
      const fiscalYearId = randomUUID();
      const actorUserId = randomUUID();
      const billId = randomUUID();
      const partyId = randomUUID();
      const challanId = randomUUID();
      const runId = randomUUID();
      let insertedReturnRow: Record<string, unknown> | null = null;
      const insertedLines: Array<{ params: unknown[] }> = [];

      const { db, queries } = createMockDb((sql, params) => {
        if (sql.includes('FROM fiscal_years')) {
          return { rows: [{ id: fiscalYearId }] };
        }
        if (sql.includes('FROM withholding_tax_returns') && sql.includes('FOR UPDATE')) {
          return { rows: [] };
        }
        if (sql.includes('FROM purchase_withholding_liabilities l')) {
          return {
            rows: [
              {
                id: randomUUID(),
                base_poisha: '50000',
                rate_bps: 450,
                amount_poisha: '2250',
                status: 'PENDING',
                tax_period: '2026-12',
                economic_code: '1/1141/0010/0111',
                challan_id: null,
                deposited_at: null,
                created_at: new Date('2027-01-05T12:00:00Z'),
                effective_payment_date: new Date('2026-12-18T00:00:00Z'),
                party_id: partyId,
                party_name: 'Supplier Co',
                party_tin: '123456789012',
                party_bin: '1234567890123',
                tds_nature: 'SUPPLY_OF_GOODS',
                supplier_tin_missing: false,
                bill_id: billId,
                challan_number: null,
                deposit_date: null,
                bank_name: null,
                bill_subtotal_poisha: '100000',
                bill_gross_poisha: '115000',
              },
            ],
          };
        }
        if (sql.includes('FROM payroll_runs r')) {
          return {
            rows: [
              {
                run_id: runId,
                batch_date: new Date('2026-12-28T00:00:00Z'),
                gross_pay_poisha: '5000000',
                net_pay_poisha: '4750000',
                tds_poisha: '250000',
                employee_code: 'EMP-001',
                name_en: 'Karim Rahman',
                etin: '123456789012',
              },
            ],
          };
        }
        if (sql.includes('FROM treasury_challan_items ci')) {
          // Challan total 500,000 minus 350,000 already used in Nov => 150,000 remaining for Dec
          return {
            rows: [
              {
                challan_id: challanId,
                challan_number: 'TC-SAL-01',
                deposit_date: new Date('2026-12-10T00:00:00Z'),
                bank_name: 'Sonali Bank',
                amount_poisha: '150000',
              },
            ],
          };
        }
        if (sql.includes('INSERT INTO withholding_tax_returns')) {
          insertedReturnRow = {
            id: params[0],
            company_id: params[1],
            fiscal_year_id: params[2],
            return_type: 'MONTHLY_177',
            period_start: new Date('2026-12-01T00:00:00Z'),
            period_end: new Date('2026-12-31T00:00:00Z'),
            total_gross_paid_poisha: params[5],
            total_tds_deducted_poisha: params[6],
            total_tds_deposited_poisha: params[7],
            status: 'DRAFT',
            submission_ack_number: null,
            submitted_at: null,
            submitted_by: null,
            created_at: new Date(),
            updated_at: new Date(),
          };
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO withholding_return_lines')) {
          insertedLines.push({ params });
          return { rows: [] };
        }
        if (sql.includes('FROM withholding_tax_returns r')) {
          return { rows: insertedReturnRow ? [insertedReturnRow] : [] };
        }
        if (sql.includes('FROM withholding_return_lines')) {
          return {
            rows: insertedLines.map((l) => ({
              id: l.params[0],
              schedule_code: l.params[3],
              party_id: l.params[4],
              source_document_id: l.params[5],
              deductee_name: l.params[6],
              deductee_tin: l.params[7],
              deductee_bin: l.params[8],
              has_etin_penalty_upscale: l.params[9],
              section_code: l.params[10],
              economic_code: l.params[11],
              gross_amount_poisha: l.params[12],
              paid_amount_poisha: l.params[13],
              tds_rate_bps: l.params[14],
              tds_amount_poisha: l.params[15],
              payment_date: new Date(`${String(l.params[16])}T00:00:00Z`),
              challan_id: l.params[17],
              challan_number: l.params[18],
              challan_date: l.params[19] ? new Date(`${String(l.params[19])}T00:00:00Z`) : null,
              bank_name: l.params[20],
              anomaly_flags: l.params[21],
            })),
          };
        }
        return { rows: [] };
      });

      const ret = await generateSection177Return(db, companyId, {
        taxPeriod: '2026-12',
        actorUserId,
      });

      // Purchase line must use 2026-12-18 (effective payment date, NOT 2027-01-05 created_at) and proportional gross 57500
      const purchaseInserted = insertedLines.find((l) => l.params[3] === 'SCHED_B_GOODS')!;
      expect(purchaseInserted.params[12]).toBe('57500');
      expect(purchaseInserted.params[16]).toBe('2026-12-18');

      // Salary challan SQL must exclude other periods' withholding_return_lines
      const challanSql = queries.find((q) => q.sql.includes('FROM treasury_challan_items ci'))?.sql ?? '';
      expect(challanSql).toContain('FROM withholding_return_lines wrl');
      expect(challanSql).toContain(
        "AND NOT (wr.period_start = $2::date AND wr.period_end = $3::date AND wr.return_type = 'MONTHLY_177')",
      );

      // Remaining 150,000 deposited + 100,000 undeposited split cleanly
      expect(ret.totalDeductedPoisha).toBe('252250');
      expect(ret.totalDepositedPoisha).toBe('150000');

      // Statement drill-down aligns Level 2 ORDER BY with 0029 hash_seq
      const accId = randomUUID();
      const {
        db: drillDb,
        client: drillClient,
        queries: drillQueries,
      } = createMockDb((sql) => {
        if (sql.includes('FROM accounts')) {
          return {
            rows: [
              {
                id: accId,
                code: '2110',
                name_en: 'Trade Payables',
                sub_category: 'CURRENT_LIABILITY',
                ifrs_category: 'FINANCIAL_LIABILITIES',
                account_type: 'LIABILITY',
              },
            ],
          };
        }
        if (sql.includes('FROM journal_lines jl') && sql.includes('j.entry_hash')) {
          return {
            rows: [
              {
                journal_id: randomUUID(),
                journal_number: 'JE-2026-0001',
                posting_date: new Date('2026-11-10T00:00:00Z'),
                source_module: 'PURCHASES',
                narration_en: 'Bill',
                account_code: '2110',
                debit_poisha: '0',
                credit_poisha: '115000',
                party_reference: 'SUP-1',
                party_name: 'Supplier Co',
                line_id: randomUUID(),
                entry_hash: 'b'.repeat(64),
                prev_hash: '0'.repeat(64),
              },
            ],
          };
        }
        return { rows: [] };
      });

      const drill = await getStatementDrillDown(drillDb, companyId, {
        accountCode: '2110',
        fromDate: '2026-11-01',
        toDate: '2026-11-30',
      });
      const level2Sql = drillQueries.find((q) => q.sql.includes('j.entry_hash'))?.sql ?? '';
      expect(level2Sql).toContain(
        'ORDER BY j.hash_seq ASC NULLS LAST, j.posted_at ASC NULLS LAST, j.journal_number ASC NULLS LAST, j.id ASC',
      );
      expect(drillQueries[0]?.sql).toBe('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      expect(drillQueries.at(-1)?.sql).toBe('COMMIT');
      expect(verifyCompanyJournalHashChain).toHaveBeenCalledWith(drillClient, companyId);
      expect(drillClient.release).toHaveBeenCalledTimes(1);
      expect(drill.level2.tamperEvidentChainVerified).toBe(true);
      expect(drill.level2.digestCoverage).toBe('FULL_LINE_IDENTITY_V2');
    });
  });
});
